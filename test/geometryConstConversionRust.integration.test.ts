// @vitest-environment node
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import {
  compileDslDocument, parseDslSnapshot, verifyGeometryConstConversionSemantics,
  type GeometryConstConversionDirection
} from "@nuinuicad/nui-language";
import { evaluationPayloadToResult, type EvaluationPayload } from "../src/geometry/evaluationPayload";
import { runtimeScalarDiagnostics } from "../src/scalars/runtimeScalarDiagnostics";
import { proveGeometryConstConversion } from "../src/geometry/geometryConstConversionProof";
import { canvasLayerVisibilityKeyForName, projectCanvasLayerPresentation } from "../src/model/canvasLayerPresentation";
import { evaluateOutputPlan } from "../src/output/outputCore";
import { evaluatePreparedRust, prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { createRustStdioParityClient } from "./evaluationParitySupport";

let rust: ReturnType<typeof createRustStdioParityClient>;
beforeAll(() => {
  const path = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof path !== "string" || !path) throw new Error("expected an injected Rust stdio binary");
  rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: path });
}, 125_000);
afterAll(() => rust?.dispose());

const documentFor = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source);
  return { source, compiled: compileDslDocument(normalizedSource, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, index) => [index, `rust1624:${index}`]))
  }) };
};

const fixture = (declaration: string, consumer = "") => [
  "nui 1", "point Origin = coordinate(x: 0, y: 0)", "point Tip = coordinate(x: 3, y: 4)",
  "point Third = coordinate(x: 5, y: 1)",
  "line Baseline = segment(start: Origin, end: (10, 0))",
  "line Cross = segment(start: (4, -3), end: (4, 6))",
  "line Continuation = segment(start: (10, 0), end: (14, 3))",
  "curve Guide = bezier(start: Origin, end: (10, 0), startAngle: 90, startLength: 8, endAngle: -90, endLength: 8)",
  "arc CircleOne = arc(center: Origin, radius: 2, start: 0, end: 360)",
  "arc CircleTwo = arc(center: (10, 0), radius: 2, start: 0, end: 360)", declaration, consumer
].join("\n");

const planFor = (source: string, direction: GeometryConstConversionDirection) => {
  const input = documentFor(source);
  const plan = verifyGeometryConstConversionSemantics(input.source, input.compiled, source.indexOf("Subject"), direction);
  expect(plan.status, plan.status === "rejected" ? plan.reason : undefined).toBe("candidate");
  if (plan.status !== "candidate") throw new Error(plan.reason);
  return plan.change;
};

// Numerical expectations come from the fixture: the symmetric Guide reaches
// y=6 at t=1/2; the circle through (0,0), (3,4), (5,1) solves
// 6cx + 8cy = 25 and 10cx + 2cy = 26, independently of the evaluator.
const xy = (x: number, y: number) => ({ x: expect.closeTo(x, 9), y: expect.closeTo(y, 9) });
const point = (x: number, y: number) => ({ kind: "point", ...xy(x, y) });
const line = (x1: number, y1: number, x2: number, y2: number) =>
  ({ kind: "line", start: xy(x1, y1), end: xy(x2, y2), length: expect.closeTo(Math.hypot(x2 - x1, y2 - y1), 9) });
const arc = (x: number, y: number, radius: number) => ({
  kind: "arcLine", center: xy(x, y), start: xy(x + radius, y), end: xy(x, y + radius),
  radius: expect.closeTo(radius, 9), startAngleDeg: 0, endAngleDeg: 90, sweepAngleDeg: 90,
  length: expect.closeTo(radius * Math.PI / 2, 9)
});
const expectedGeometry = [
  point(3, 4), point(5, 7), point(4 * Math.cos(35 * Math.PI / 180), 4 * Math.sin(35 * Math.PI / 180)),
  point(1.5, 2), point(5, 0), point(4, 0), point(0, 2), point(5, 6), point(5, 6),
  line(0, 0, 3, 4), line(0, 0, 5, 0), line(0, 2, 10, 2),
  { kind: "offsetLine", closed: false, start: xy(0, -1), end: xy(10, -1), length: 10,
    segments: [line(0, -1, 10, -1)] },
  { kind: "joinedPath", closed: false, start: xy(0, 0), end: xy(14, 3), length: 15,
    segments: [line(0, 0, 10, 0), line(10, 0, 14, 3)] },
  { kind: "polyline", closed: false, start: xy(0, 0), end: xy(5, 1),
    length: expect.closeTo(5 + Math.sqrt(13), 9),
    segments: [
      { start: xy(0, 0), end: xy(3, 4), length: 5 },
      { start: xy(3, 4), end: xy(5, 1), length: expect.closeTo(Math.sqrt(13), 9) }
    ] },
  { kind: "bezierCurve", segments: [{ start: xy(0, 0), control1: xy(1, 0), control2: xy(3, 3), end: xy(3, 4) }] },
  arc(0, 0, 5), arc(79 / 34, 47 / 34, Math.hypot(79, 47) / 34)
] as const;

const checkPayload = (payload: EvaluationPayload, id: string, drawn: boolean, expected: object) => {
  expect(payload.errors).toEqual([]);
  expect(payload.geometryValueErrors ?? []).toEqual([]);
  const elements = payload.computedGeometry.filter(item => item.name === "Subject");
  const values = (payload.computedGeometryValues ?? []).filter(item => item.occurrence.sourceStatementId === id);
  expect(elements).toHaveLength(drawn ? 1 : 0);
  expect(values).toHaveLength(drawn ? 0 : 1);
  if (drawn) {
    expect(elements[0]).toMatchObject({ elementId: id, ...expected });
    expect(payload.effectiveVisibleElementIds).toContain(id);
  } else {
    expect(values[0]).toMatchObject({ occurrence: { instancePath: [], sourceStatementId: id }, value: expected });
    expect(payload.effectiveVisibleElementIds).not.toContain(id);
  }
};

const evaluateBoth = async (plan: ReturnType<typeof planFor>) => {
  const observed: EvaluationPayload[] = [];
  const result = await proveGeometryConstConversion(plan, async input => {
    const payload = await rust.evaluateInput(input);
    observed.push(payload);
    return payload;
  }, () => true);
  expect(result).toEqual({ status: "proven" });
  expect(observed).toHaveLength(2);
  return [observed[0]!, observed[1]!] as const;
};

describe("geometry/const conversion through production Rust", () => {
  const cases = [
    ["point", "point", "coordinate(x: 3, y: 4)", "line Edge = segment(start: Origin, end: Subject)"],
    ["point", "point", "offset(from: Tip, dx: 2, dy: 3)", ""],
    ["point", "point", "polar(from: Origin, angle: 35, distance: 4)", ""],
    ["point", "point", "between(start: Origin, end: Tip, ratio: 0.5)", ""],
    ["point", "point", "onLine(from: Baseline.start, ratio: 0.5)", ""],
    ["point", "point", "intersection(line1: Baseline, line2: Cross, index: 0)", ""],
    ["point", "point", "tangentOffset(line: Baseline, base: Origin, angle: 90, distance: 2)", ""],
    ["point", "point", "bezierExtremePoint(source: Guide, direction: 90, segmentIndex: 0)", ""],
    ["point", "point", "bezierBulgePoint(source: Guide, segmentIndex: 0)", ""],
    ["line", "line", "segment(start: Origin, end: Tip)", ""],
    ["line", "line", "polar(start: Origin, angle: 0, length: 5)", ""],
    ["line", "line", "commonTangent(first: CircleOne, second: CircleTwo, kind: @external, side: @left)", ""],
    ["line", "path", "offset(sources: [Baseline], distance: 1, side: @right, closed: false)", ""],
    ["line", "path", "join(paths: [Baseline, Continuation], closed: false)", ""],
    ["line", "path", "polyline(points: [Origin, Tip, Third], closed: false)", ""],
    ["curve", "path", "bezier(start: Origin, end: Tip, startAngle: 0, startLength: 1, endAngle: 90, endLength: 1)", ""],
    ["arc", "path", "arc(center: Origin, radius: 5, start: 0, end: 90)", ""],
    ["arc", "path", "through(point1: Origin, point2: Tip, point3: Third, start: 0, end: 90)", ""]
  ] as const;
  it.each(cases.map((item, index) => [...item, expectedGeometry[index]!] as const))(
    "checks the %s ⇄ %s pair for %s", async (category, type, call, consumer, expected) => {
    const drawable = fixture(`${category} Subject = ${call}`, consumer);
    const forward = planFor(drawable, "to-const");
    expect(forward.proposedSource).toBe(fixture(`const Subject: ${type} = ${call}`, consumer));
    const [before, constant] = await evaluateBoth(forward);
    checkPayload(before, "rust1624:10", true, expected);
    checkPayload(constant, "rust1624:10", false, expected);
    const backward = verifyGeometryConstConversionSemantics(
      { normalizedSource: forward.proposedSource, sourceRevision: 2 },
      forward.candidate, forward.proposedSource.indexOf("Subject"), "to-drawable"
    );
    expect(backward.status).toBe("candidate");
    if (backward.status !== "candidate") return;
    expect(backward.change.proposedSource).toBe(drawable);
    const [reverseBefore, restored] = await evaluateBoth(backward.change);
    checkPayload(reverseBefore, "rust1624:10", false, expected);
    checkPayload(restored, "rust1624:10", true, expected);
    if (consumer) for (const payload of [before, constant, reverseBefore, restored]) {
      expect(payload.computedGeometry.find(item => item.elementId === "rust1624:11")).toMatchObject(line(0, 0, 3, 4));
    }
  });

  it("proves the mandatory B1 round trip without changing published diagnostics", async () => {
    const source = [
      "nui 1", "const broken: number = missing", "point Subject = coordinate(x: 3, y: 4)",
      "line Edge = segment(start: (0, 0), end: Subject)"
    ].join("\n");
    const plan = planFor(source, "to-const");
    const reverse = planFor(plan.proposedSource, "to-drawable");
    expect(reverse.proposedSource).toBe(source);
    for (const [change, forward] of [[plan, true], [reverse, false]] as const) {
      const [before, after] = await evaluateBoth(change);
      for (const [payload, compiled, drawn] of [[before, change.before, forward], [after, change.candidate, !forward]] as const) {
        checkPayload(payload, "rust1624:2", drawn, point(3, 4));
        expect(payload.computedGeometry.find(item => item.elementId === "rust1624:3")).toMatchObject(line(0, 0, 3, 4));
        expect(compiled.bindingIssueDiagnostics).toMatchObject([{
          code: "undefined-binding", severity: "error", bindingId: "binding:rust1624:1",
          physicalSpan: { segments: [{ from: 29, to: 36 }], sourceRevision: compiled.spans.sourceMap.sourceRevision }
        }]);
        expect(compiled.bindingIssueDiagnostics).toHaveLength(1);
        expect(payload.computedScalarBindings ?? []).toEqual(drawn ? [] : [{
          bindingId: "binding:rust1624:1", evaluation: expect.objectContaining({ status: "error", issueCode: "poisoned-binding" })
        }]);
        if (!compiled.bindingAnalysis) throw new Error("missing binding analysis");
        expect(runtimeScalarDiagnostics({
          computedScalarBindings: evaluationPayloadToResult(payload).computedScalarBindings,
          bindingAnalysis: compiled.bindingAnalysis, bindingIssueDiagnostics: compiled.bindingIssueDiagnostics,
          statements: compiled.statements, spans: compiled.spans,
          elementIdByStatementIndex: compiled.statementMap.elementIdByStatementIndex,
          propertySourcesByOccurrenceKey: compiled.propertyBindings ?? new Map(),
          occurrenceKeysByBindingId: compiled.occurrenceKeysByBindingId ?? new Map(),
          numericConsumerReferencesByBindingId: compiled.numericConsumerReferencesByBindingId,
          elements: compiled.document.elements,
          freshness: { isSourceDirty: false, isEvaluationStale: false }
        })).toEqual([]);
      }
    }
  });

  it("rejects a real Rust pair when the candidate geometry alone is perturbed", async () => {
    const change = planFor(fixture("point Subject = coordinate(x: 2, y: 5)"), "to-const");
    let mutations = 0;
    const proof = await proveGeometryConstConversion(change, async input => {
      const payload = await rust.evaluateInput(input);
      for (const item of payload.computedGeometryValues ?? []) {
        if (item.occurrence.sourceStatementId === "rust1624:10" && item.value.kind === "point") {
          item.value.y += 1;
          mutations += 1;
        }
      }
      return payload;
    }, () => true);
    expect(mutations).toBe(1);
    expect(proof).toEqual({ status: "rejected", reason: "runtime-proof-failed" });
  });

  it("rejects if the snapshot goes stale after dispatch, or the transport fails", async () => {
    const plan = planFor(fixture("point Subject = coordinate(x: 2, y: 5)"), "to-const");
    let current = true;
    let requests = 0;
    expect(await proveGeometryConstConversion(plan, async input => {
      requests += 1;
      const result = await rust.evaluateInput(input);
      current = false;
      return result;
    }, () => current)).toEqual({ status: "rejected", reason: "stale" });
    expect(requests).toBe(1);
    expect(await proveGeometryConstConversion(plan, async () => { throw new Error("unavailable"); }, () => true))
      .toEqual({ status: "rejected", reason: "rust-unavailable" });
  });
});

it("preserves the independently expected print and SVG output across a geometry/const round trip", async () => {
  const original = [
    "nui 1", "point A = coordinate(x: 3, y: 4)", "layer Ink", "group Pattern in Ink {",
    "  line Edge = segment(start: (0, 0), end: (10, 10))", "}",
    "layout L {", "  place Pattern(at: (10, 20))", "}",
    "print Paper(layout: L, layers: [Ink], paper: a4, overlap: 0)",
    "svg Vector(layout: L, layers: [Ink], margin: 0)"
  ].join("\n");
  const { source, compiled } = documentFor(original);
  const forward = verifyGeometryConstConversionSemantics(source, compiled, original.indexOf("A ="), "to-const");
  expect(forward.status).toBe("candidate");
  if (forward.status !== "candidate") return;
  const { change } = forward;
  expect(change.proposedSource).toBe(original.replace("point A", "const A: point"));
  const backward = verifyGeometryConstConversionSemantics(
    { normalizedSource: change.proposedSource, sourceRevision: 2 }, change.candidate,
    change.proposedSource.indexOf("A:"), "to-drawable"
  );
  expect(backward.status).toBe("candidate");
  if (backward.status !== "candidate") return;
  expect(backward.change.proposedSource).toBe(original);

  const checkPayload = (payload: EvaluationPayload, drawn: boolean) => {
    expect(payload.errors).toEqual([]);
    expect(payload.geometryValueErrors ?? []).toEqual([]);
    const drawables = payload.computedGeometry.filter(item => item.name === "A");
    const constants = (payload.computedGeometryValues ?? []).filter(item =>
      item.occurrence.sourceStatementId === change.header.statementId);
    expect(drawables).toHaveLength(drawn ? 1 : 0);
    expect(constants).toHaveLength(drawn ? 0 : 1);
    expect(drawn ? drawables[0] : constants[0]?.value).toMatchObject(point(3, 4));
    expect(payload.computedGeometry.find(item => item.name === "Edge")).toMatchObject(line(0, 0, 10, 10));
  };
  for (const [candidate, drawn] of [[change, true], [backward.change, false]] as const) {
    const [before, after] = await evaluateBoth(candidate);
    checkPayload(before, drawn);
    checkPayload(after, !drawn);
  }
  const plans = async (artifact: typeof change.before) => {
    expect(artifact.diagnostics).toEqual([]);
    const { printOutputs, svgOutputs } = artifact.document;
    expect(printOutputs).toHaveLength(1);
    expect(svgOutputs).toHaveLength(1);
    const outputs = [printOutputs[0]!, svgOutputs[0]!];
    const built = [];
    for (const output of outputs) {
      expect(output.layers.map(layer => layer.name)).toEqual(["Ink"]);
      const plan = await evaluateOutputPlan({ compiledDocument: artifact, output, evaluate: async (elements, options) => {
        const prepared = prepareRustEvaluation(elements, options);
        expect(prepared.rustEligible).toBe(true);
        const result = await evaluatePreparedRust(prepared, frame => rust.evaluateInput(frame));
        expect(result.errors).toEqual([]);
        expect(result.geometryValueErrors ?? []).toEqual([]);
        return result;
      } });
      expect(plan.empty).toBe(false);
      expect(plan.placements).toHaveLength(1);
      expect(plan.placements[0]).toMatchObject({ at: { x: 10, y: 20 }, scale: 1, angleDeg: 0 });
      expect(plan.drawables).toHaveLength(1);
      expect(plan.drawables[0]).toMatchObject({ kind: "line", name: "Edge", start: { x: 10, y: 20 }, end: { x: 20, y: 30 } });
      if (plan.kind === "print") expect(plan.print).toMatchObject({ paper: "a4", overlapMm: 0 });
      else expect(plan.marginMm).toBe(0);
      built.push(plan);
    }
    return built;
  };
  const baseline = await plans(change.before);
  expect(await plans(change.candidate)).toEqual(baseline);
  expect(await plans(backward.change.candidate)).toEqual(baseline);
});

it.each([
  ["point", "point", "coordinate(x: 3, y: 4)", expectedGeometry[0], "line Edge = segment(start: Origin, end: Subject)"],
  ["line", "line", "segment(start: Origin, end: Tip)", expectedGeometry[9], ""],
  ["line", "path", "polyline(points: [Origin, Tip, Third], closed: false)", expectedGeometry[14], ""],
  ["arc", "path", "arc(center: Origin, radius: 5, start: 0, end: 90)", expectedGeometry[16], ""],
  ["curve", "path", "bezier(start: Origin, end: Tip, startAngle: 0, startLength: 1, endAngle: 90, endLength: 1)", expectedGeometry[15], ""]
] as const)("moves a layered %s to %s and back through real Rust", async (category, type, call, expected, consumer) => {
  const original = fixture(`${category} Subject in Ink = ${call}`, consumer).replace("nui 1", "nui 1\nlayer Ink");
  const candidate = planFor(original, "to-const");
  expect(candidate.proposedSource).toBe(original.replace(`${category} Subject in Ink`, `const Subject: ${type}`));
  const id = candidate.header.statementId;
  const [drawn, constant] = await evaluateBoth(candidate);
  checkPayload(drawn, id, true, expected);
  checkPayload(constant, id, false, expected);
  const reverse = verifyGeometryConstConversionSemantics(
    { normalizedSource: candidate.proposedSource, sourceRevision: 2 }, candidate.candidate,
    candidate.proposedSource.indexOf("Subject:"), "to-drawable"
  );
  expect(reverse.status).toBe("candidate");
  if (reverse.status !== "candidate") return;
  expect(reverse.change.proposedSource).toBe(original.replace("Subject in Ink", "Subject"));
  const [, restored] = await evaluateBoth(reverse.change);
  checkPayload(restored, id, true, expected);
  if (consumer) for (const state of [drawn, constant, restored]) {
    expect(state.computedGeometry.find(item => item.name === "Edge")).toMatchObject(line(0, 0, 3, 4));
  }
});

it("keeps the other Canvas layers and output geometry while an explicit override is lost", async () => {
  const original = [
    "nui 1", "layer Ink", "layer Base", "group G in Base {",
    "  line Subject in Ink = segment(start: (0, 5), end: (3, 9))",
    "  line Keep in Ink = segment(start: (0, 0), end: (10, 10))",
    "  line BaseEdge = segment(start: (2, 1), end: (12, 1))", "}",
    "layout L {", "  place G(at: (10, 20))", "}",
    "print Paper(layout: L, layers: [Ink], paper: a4, overlap: 0)",
    "svg InkSvg(layout: L, layers: [Ink], margin: 0)",
    "svg BaseSvg(layout: L, layers: [Base], margin: 0)"
  ].join("\n");
  const forward = planFor(original, "to-const");
  const [beforePayload, afterPayload] = await evaluateBoth(forward);
  const reverse = verifyGeometryConstConversionSemantics(
    { normalizedSource: forward.proposedSource, sourceRevision: 2 }, forward.candidate,
    forward.proposedSource.indexOf("Subject:"), "to-drawable"
  );
  expect(reverse.status).toBe("candidate");
  if (reverse.status !== "candidate") return;
  const [, restoredPayload] = await evaluateBoth(reverse.change);
  const layerKeys = (artifact: typeof forward.before, payload: EvaluationPayload) => {
    const presentation = projectCanvasLayerPresentation({
      compiledDocument: artifact, elements: artifact.document.elements, evaluation: evaluationPayloadToResult(payload)
    });
    return Object.fromEntries(artifact.document.elements.filter(element => element.type !== "group")
      .map(element => [element.name, presentation.layerIdByElementId.get(element.id)]));
  };
  const ink = canvasLayerVisibilityKeyForName("Ink"), base = canvasLayerVisibilityKeyForName("Base");
  expect(layerKeys(forward.before, beforePayload)).toEqual({ Subject: ink, Keep: ink, BaseEdge: base });
  expect(layerKeys(forward.candidate, afterPayload)).toEqual({ Keep: ink, BaseEdge: base });
  expect(layerKeys(reverse.change.candidate, restoredPayload)).toEqual({ Subject: base, Keep: ink, BaseEdge: base });
  expect(forward.before.document.sourceLayerDeclarations).toEqual(forward.candidate.document.sourceLayerDeclarations);
  expect(afterPayload.computedGeometry).toEqual(beforePayload.computedGeometry.filter(item => item.name !== "Subject"));
  expect(restoredPayload.computedGeometry).toEqual(beforePayload.computedGeometry);

  const plans = async (artifact: typeof forward.before) => Promise.all(
    [...artifact.document.printOutputs, ...artifact.document.svgOutputs].map(async output => {
      const layer = output.name === "BaseSvg" ? "Base" : "Ink";
      expect(output.layers.map(item => item.name)).toEqual([layer]);
      return evaluateOutputPlan({ compiledDocument: artifact, output, evaluate: async (elements, options) => {
        const prepared = prepareRustEvaluation(elements, options);
        expect(prepared.rustEligible).toBe(true);
        const result = await evaluatePreparedRust(prepared, frame => rust.evaluateInput(frame));
        expect(result.errors).toEqual([]);
        return result;
      } });
    })
  );
  // Keep and BaseEdge retain their original drafting placement. Only Subject
  // leaves the Ink outputs, and the separate reverse edit puts it in Base.
  const baseline = await plans(forward.before);
  const converted = await plans(forward.candidate);
  const restored = await plans(reverse.change.candidate);
  for (const i of [0, 1]) {
    expect(baseline[i]!.drawables).toMatchObject([
      { name: "Subject", start: { x: 10, y: 25 }, end: { x: 13, y: 29 } },
      { name: "Keep", start: { x: 10, y: 20 }, end: { x: 20, y: 30 } }
    ]);
    expect(converted[i]!.drawables).toEqual(baseline[i]!.drawables.slice(1));
    expect(restored[i]).toEqual(converted[i]);
  }
  expect(baseline[2]!.drawables).toMatchObject([{ name: "BaseEdge", start: { x: 12, y: 21 }, end: { x: 22, y: 21 } }]);
  expect(converted[2]).toEqual(baseline[2]);
  expect(restored[2]!.drawables.map(item => item.name)).toEqual(["Subject", "BaseEdge"]);
  expect(restored[2]!.drawables[1]).toEqual(baseline[2]!.drawables[0]);
});
