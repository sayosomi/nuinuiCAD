// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RustEvaluationProcess } from "../src/node/rustEvaluationProcess";
import { afterAll, beforeAll, describe, expect, inject, it, vi } from "vitest";
import {
  compileDslDocument, parseDslSnapshot, verifyGeometryConstConversionSemantics,
  type GeometryConstConversionDirection
} from "@nuinuicad/nui-language";
import { evaluationPayloadToResult, type EvaluationPayload } from "../src/geometry/evaluationPayload";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { runtimeScalarDiagnostics } from "../src/scalars/runtimeScalarDiagnostics";
import { verifyNativeEvaluationPayload, verifiedNativeScheduleForPayload, needsNativeScheduleReceipt } from "../src/node/nativeRuntimePublication";
import { successfulFormalFrameMatchesAuthoring } from "../src/geometry/extractFailureIsolation";
import * as scheduleCensus from "../src/geometry/runtimeScheduleCensus";
import { proveGeometryConstConversion as runGeometryConstConversion } from "../src/geometry/geometryConstConversionProof";
import { evaluateOutputPlan } from "../src/output/outputCore";
import { canvasLayerVisibleElementIds, projectCanvasLayerPresentation } from "../src/model/canvasLayerPresentation";
import { evaluatePreparedRust, prepareRustEvaluation } from "../src/geometry/rustEvaluationRunner";
import { createRustStdioParityClient } from "./evaluationParitySupport";

import {
  completedGeometryConstLedger, geometryConstConstructionInventory, geometryConstRustEvidence,
  verifyGeometryConstConversionLedger
} from "../packages/nui-language/test-support/geometryConstConversionLedger";
const successfulNativeCandidates=new Set<Parameters<typeof runGeometryConstConversion>[0]>();
const proveGeometryConstConversion:typeof runGeometryConstConversion=async(...args)=>{
  const result=await runGeometryConstConversion(...args);
  if(result.status==="proven")successfulNativeCandidates.add(args[0]);
  return result;
};
const conversionReceipts = new Set<string>();
afterAll(() => verifyGeometryConstConversionLedger(geometryConstConstructionInventory(),
  completedGeometryConstLedger, new Map([[geometryConstRustEvidence, conversionReceipts]]), true));

let rust: ReturnType<typeof createRustStdioParityClient>;
beforeAll(() => {
  const path = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof path !== "string" || !path) throw new Error("expected an injected Rust stdio binary");
  rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: path });
}, 125_000);
afterAll(() => rust?.dispose());

const documentFor = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  return { source, compiled: compileDslDocument(normalizedSource, {
    preparsed, stagedRootScalarReferenceRoles: true, assignedStatementIds: new Map(preparsed.statements.map((_, index) => [index, `rust1624:${index}`]))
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

it.each([
  ["point", "coordinate(x: 3, y: 4)", "line Edge in Cut = segment(start: (0, 0), end: Subject)", point(3, 4), line(0, 0, 3, 4)],
  ["line", "segment(start: (0, 0), end: (3, 4))", "line Edge in Cut = from(source: Subject)", line(0, 0, 3, 4), line(0, 0, 3, 4)],
  ["path", "polyline(points: [Origin, Tip, Third], closed: false)", "line Edge in Cut = segment(start: (0, 0), end: Subject#end)",
    expectedGeometry[14], line(0, 0, 5, 1)]
] as const)("#2165 keeps a %s annotation out of real TS and Rust evaluation", async (type, initializer, edge, expected, expectedEdge) => {
  const frames = [];
  for (const clause of ["", " in GuideLayer"]) {
    const header = clause || " ".repeat(" in GuideLayer".length);
    const source = fixture(`const Subject: ${type}${header} = ${initializer}`, edge)
      .replace("nui 1", "nui 1\nlayer GuideLayer\nlayer Cut");
    const { compiled } = documentFor(source);
    expect(compiled.diagnostics).toEqual([]);
    if (!compiled.document || !compiled.statementMap) throw new Error("expected a current good document");
    const { document, statementMap } = compiled;
    const index = compiled.statements.findIndex(item => item.kind === "typedDeclaration" && item.name === "Subject");
    const id = statementMap.statementIdByStatementIndex!.get(index)!;
    expect(statementMap.elementIdByStatementIndex.has(index)).toBe(false);
    expect(document.sourceLayerMembershipsByElementId?.has(id)).toBe(false);
    const own = document.sourceLayerMembershipsBySourceStatementId?.get(id);
    if (clause) {
      const layer = compiled.sourceLexicalNamespace!.layerDeclarations.find(item => item.name === "GuideLayer")!;
      expect(own).toEqual({ layerName: "GuideLayer", layerIdentity: layer.statementId, explicit: true });
    } else {
      expect(own).toBeUndefined();
    }
    const edgeElement = document.elements.find(item => item.name === "Edge")!;
    expect(document.sourceLayerMembershipsByElementId?.get(edgeElement.id)?.layerName).toBe("Cut");
    const options = buildEvaluationOptions({
      compiledDocument: { ...compiled, document, statementMap }, evaluationLimitIndex: document.evaluationLimitIndex
    });
    const prepared = prepareRustEvaluation(document.elements, options);
    expect(prepared.rustEligible).toBe(true);
    frames.push(prepared.input);
    for (const result of [evaluateElementsReferencePayload(document.elements, options), await rust.evaluateInput(prepared.input)]) {
      checkPayload(result, id, false, expected);
      expect(result.computedGeometry.find(item => item.elementId === edgeElement.id)).toMatchObject(expectedEdge);
    }
  }
  expect(frames[1]).toEqual(frames[0]);
});

it("#2165 keeps the const's source Layer out of both output filters", async () => {
  const source = [
    "nui 1", "layer GuideLayer", "layer Cut",
    "const Anchor: point in GuideLayer = coordinate(x: 3, y: 4)",
    "group Pattern_geometry = Pattern::*", "namespace Pattern {",
    "  point Guide in GuideLayer = coordinate(x: 99, y: 100)",
    "  line Edge in Cut = segment(start: (0, 0), end: Anchor)",
    "}",
    "layout L {", "  place Pattern_geometry(at: (10, 20))", "}",
    "print Printed(layout: L, layers: [Cut], paper: a4, overlap: 0)",
    "svg Vector(layout: L, layers: [Cut], margin: 0)"
  ].join("\n");
  const { compiled } = documentFor(source);
  expect(compiled.diagnostics).toEqual([]);
  if (!compiled.document || !compiled.statementMap) throw new Error("expected a current good document");
  const { document, statementMap } = compiled;
  const outputs = [...document.printOutputs, ...document.svgOutputs];
  expect(outputs).toHaveLength(2);
  for (const output of outputs) {
    const plan = await evaluateOutputPlan({
      compiledDocument: { ...compiled, document, statementMap }, output,
      evaluate: (elements, options) => {
        const prepared = prepareRustEvaluation(elements, options);
        expect(prepared.rustEligible).toBe(true);
        return evaluatePreparedRust(prepared, input => rust.evaluateInput(input));
      }
    });
    expect(plan.drawables).toEqual([
      expect.objectContaining({ kind: "line", name: "Edge", start: { x: 10, y: 20 }, end: { x: 13, y: 24 } })
    ]);
  }
});

const expectDefaultStylePaint = (payload: EvaluationPayload, elementId: string) => {
  const result = evaluationPayloadToResult(payload);
  expect(result.effectiveDrawingModifierStrokes?.has(elementId)).toBe(false);
  expect(result.effectiveDrawingModifierResolutions?.get(elementId)).toEqual({
    visible: { value: true, winner: null },
    widthPx: { value: 1, winner: null },
    lineType: { value: "solid", winner: null },
    color: { value: { kind: "themeRole", role: "foreground" }, winner: null },
    fill: { value: null, winner: null },
    fillOpacity: { value: 1, winner: null },
    background: { value: { kind: "none" }, winner: null }
  });
};

it("#2386 keeps const Style source-only in actual Rust, Canvas, print and SVG", async () => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string") throw new Error("expected a provisioned Rust executable");
  const exporter = new RustEvaluationProcess(binary);
  const directory = mkdtempSync(join(tmpdir(), "n2386-"));
  const results: { payload: EvaluationPayload; svg: string; wire: ReturnType<typeof prepareRustEvaluation>["input"] }[] = [];
  try {
    for (const styled of [true, false]) {
      const selector = "[Guide, Accent]";
      // Keep initializer offsets fixed so the entire runtime packet is comparable.
      const mark = styled ? selector : " ".repeat(selector.length);
      const source = [
        "nui 1",
        "style Guide {", "  width: 9px,", "}",
        "style Accent {", "  color: #BC3142,", "}",
        "style Own {", "  width: 2px,", "  color: #386A96,", "}",
        "layer Ink", "layout L {", "  place Pattern_geometry(at: (10, 20))", "}",
        "group Pattern_geometry = Pattern::*", "namespace Pattern {",
        `  const Anchor: point${mark} in Ink = coordinate(x: 3, y: 4)`,
        `  const Beam: line${mark} = segment(start: (0, 0), end: Anchor)`,
        "  const Tail: line = segment(start: (3, 4), end: (9, 4))",
        `  const Route: path${mark} = join(paths: [Beam, Tail], closed: false)`,
        "  const Measured: number = Anchor#x + Beam#length + Route#length",
        "  line Edge in Ink = segment(start: (0, 0), end: Anchor)",
        "  path Piece[Own] in Ink = from(source: Route)",
        "}",
        "print Printed(layout: L, layers: [Ink], paper: a4, overlap: 0)",
        "svg Vector(layout: L, layers: [Ink], margin: 0)"
      ].join("\n");
      const { compiled } = documentFor(source);
      expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
      expect(compiled.diagnostics.filter(d => d.code === "unused-drawing-style")).toHaveLength(styled ? 0 : 2);
      if (!compiled.document || !compiled.statementMap) throw new Error("missing evaluated document");
      const accepted = { ...compiled, document: compiled.document, statementMap: compiled.statementMap };
      const evaluate = async (elements: Parameters<typeof prepareRustEvaluation>[0], options: Parameters<typeof prepareRustEvaluation>[1]) => {
        const prepared = prepareRustEvaluation(elements, options);
        expect(prepared.rustEligible).toBe(true);
        const payload = await rust.evaluateInput(prepared.input);
        expect(payload.errors).toEqual([]);
        expect(payload.geometryValueErrors ?? []).toEqual([]);
        return payload;
      };
      const options = buildEvaluationOptions({
        compiledDocument: accepted, evaluationLimitIndex: accepted.document.evaluationLimitIndex
      });
      const payload = await evaluate(accepted.document.elements, options);
      const reference = evaluateElementsReferencePayload(accepted.document.elements, options);
      const valueByName = (name: string, result: EvaluationPayload) => {
        const index = accepted.statements.findIndex(statement => statement.name === name);
        const id = accepted.statementMap.statementIdByStatementIndex?.get(index);
        return result.computedGeometryValues?.find(entry => entry.occurrence.sourceStatementId === id)?.value;
      };
      const edge = accepted.document.elements.find(element => element.name === "Edge")!;
      const piece = accepted.document.elements.find(element => element.name === "Piece")!;
      const ink = accepted.sourceLexicalNamespace?.layerDeclarations.find(layer => layer.name === "Ink");
      if (!ink) throw new Error("missing Ink declaration");
      const assignment = { layerName: "Ink", layerIdentity: ink.statementId, explicit: true };
      const membership = accepted.document.sourceLayerMembershipsByElementId;
      expect(membership?.get(edge.id)).toEqual(assignment);
      expect(membership?.get(piece.id)).toEqual(assignment);
      for (const name of ["Anchor", "Beam", "Tail", "Route"]) {
        const index = accepted.statements.findIndex(statement => statement.name === name);
        const id = accepted.statementMap.statementIdByStatementIndex?.get(index);
        if (!id) throw new Error(`no authored const ID for ${name}`);
        expect(accepted.statementMap.elementIdByStatementIndex.has(index)).toBe(false);
        expect(membership?.has(id)).toBe(false);
        if (name === "Anchor") {
          expect(accepted.document.sourceLayerMembershipsBySourceStatementId?.get(id)).toEqual(assignment);
        }
      }
      const measured = accepted.bindingAnalysis?.catalog.bindings.find(binding => binding.name === "Measured");
      if (!measured) throw new Error("missing Measured binding");
      for (const result of [payload, reference]) {
        expect(result.errors).toEqual([]);
        expect(evaluationPayloadToResult(result).computedScalarBindings?.get(measured.id)).toEqual({
          status: "ok", type: { kind: "number" }, value: { kind: "number", value: 19 }
        });
        const computedIds = new Set(result.computedGeometry.map(geometry => geometry.elementId));
        expect(result.effectiveVisibleElementIds.filter(id => computedIds.has(id)).sort()).toEqual([edge.id, piece.id].sort());
        expectDefaultStylePaint(result, edge.id);
        expect(valueByName("Anchor", result)).toMatchObject(point(3, 4));
        expect(valueByName("Beam", result)).toMatchObject(line(0, 0, 3, 4));
        expect(valueByName("Route", result)).toMatchObject({
          kind: "joinedPath", start: xy(0, 0), end: xy(9, 4), length: 11
        });
        expect(result.computedGeometry.map(entry => entry.name).sort()).toEqual(["Edge", "Piece"]);
        expect(result.computedGeometry.find(entry => entry.name === "Edge")).toMatchObject(line(0, 0, 3, 4));
      }
      const evaluation = evaluationPayloadToResult(payload);
      const presentation = projectCanvasLayerPresentation({
        compiledDocument: accepted, elements: accepted.document.elements, evaluation, sourceVisibility: true
      });
      const inkRow = presentation.layers.find(layer => layer.name === "Ink");
      expect(inkRow?.sourceTarget).toMatchObject({ kind: "declaration", statementId: ink.statementId });
      expect(new Map([...presentation.layerIdByElementId].filter(([id]) => id === edge.id || id === piece.id)))
        .toEqual(new Map([[edge.id, inkRow!.id], [piece.id, inkRow!.id]]));
      const evaluatedVisibleDrawables = new Set(payload.effectiveVisibleElementIds.filter(id => evaluation.computedGeometry.has(id)));
      const visible = canvasLayerVisibleElementIds(evaluatedVisibleDrawables, presentation);
      expect([...visible].sort()).toEqual([edge.id, piece.id].sort());
      expect(edge.modifierSourceIdentities ?? []).toEqual([]);
      expect(evaluation.effectiveDrawingModifierStrokes?.get(piece.id)).toMatchObject({
        widthPx: 2, color: { kind: "fixed", hex: "#386a96" }
      });
      const outputFor = (output: typeof accepted.document.svgOutputs[number] | typeof accepted.document.printOutputs[number]) =>
        evaluateOutputPlan({
          compiledDocument: accepted, output,
          evaluate: async (elements, options) => evaluationPayloadToResult(await evaluate(elements, options))
        });
      const svg = await outputFor(accepted.document.svgOutputs[0]!);
      const print = await outputFor(accepted.document.printOutputs[0]!);
      for (const plan of [svg, print]) {
        expect(plan.drawables.map(entry => entry.name).sort()).toEqual(["Edge", "Piece"]);
        expect(plan.drawables.find(entry => entry.name === "Edge")).toMatchObject({ kind: "line", start: xy(10, 20), end: xy(13, 24),
          stroke: { widthMm: expect.closeTo(25.4 / 96, 9), style: "solid", colorHex: "#31322f" }
        });
      }
      const svgPath = join(directory, `${styled}.svg`);
      expect(await exporter.exportOutput({ path: svgPath, payload: svg.rustPayload })).toEqual({ exported: true });
      const emitted = readFileSync(svgPath, "utf8");
      expect(emitted).toContain("<svg ");
      // Edge is one stroke; the joined Piece is emitted as two line segments.
      expect(emitted.match(/<(?:line|path) /g)).toHaveLength(3);
      expect(emitted.toLowerCase()).toContain('stroke="#31322f"');
      expect(emitted.toLowerCase()).toContain("#386a96");
      expect(emitted.toLowerCase()).not.toContain("#bc3142");
      results.push({ payload, svg: emitted, wire: prepareRustEvaluation(accepted.document.elements, options).input });
    }
    expect(results[1]?.payload).toEqual(results[0]?.payload);
    expect(results[1]?.svg).toBe(results[0]?.svg);
    expect(results[1]?.wire).toEqual(results[0]?.wire);
  } finally {
    exporter.dispose();
    rmSync(directory, { recursive: true, force: true });
  }
}, 60_000);

it("#2386 keeps an exported Module const Style out of the caller's actual Rust paint", async () => {
  const source = [
    "nui 1", "module Shape() {",
    "  style Inside {", "    width: 8px,", "  }",
    "  export { const Anchor: point[Inside] = coordinate(x: 3, y: 4) }",
    "}",
    "instance Use = Shape()", "line Edge = segment(start: (0, 0), end: Use.Anchor)"
  ].join("\n");
  const { compiled } = documentFor(source);
  expect(compiled.diagnostics).toEqual([]);
  if (!compiled.document || !compiled.statementMap) throw new Error("missing valid Module snapshot");
  const accepted = { ...compiled, document: compiled.document, statementMap: compiled.statementMap };
  const options = buildEvaluationOptions({ compiledDocument: accepted, evaluationLimitIndex: accepted.document.evaluationLimitIndex });
  const prepared = prepareRustEvaluation(accepted.document.elements, options);
  expect(prepared.rustEligible).toBe(true);
  const edge = accepted.document.elements.find(element => element.name === "Edge")!;
  expect(edge.modifierSourceIdentities ?? []).toEqual([]);
  for (const payload of [
    evaluateElementsReferencePayload(accepted.document.elements, options),
    await rust.evaluateInput(prepared.input)
  ]) {
    expect(payload.errors).toEqual([]);
    expect(payload.geometryValueErrors ?? []).toEqual([]);
    expect(payload.computedGeometry.map(item => item.name)).toEqual(["Edge"]);
    expect(payload.computedGeometry[0]).toMatchObject(line(0, 0, 3, 4));
    expect(payload.effectiveVisibleElementIds).toContain(edge.id);
    expectDefaultStylePaint(payload, edge.id);
  }
});

describe("geometry/const conversion through production Rust", () => {
  const cases = [
    ["point", "point", "coordinate(x: 3, y: 4)", "line Edge = segment(start: Origin, end: Subject)"],
    ["point", "point", "offset(from: Tip, dx: 2, dy: 3)", ""],
    ["point", "point", "polar(from: Origin, angle: 35, distance: 4)", ""],
    ["point", "point", "between(start: Origin, end: Tip, ratio: 0.5)", ""],
    ["point", "point", "onLine(from: Baseline#start, ratio: 0.5)", ""],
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
    const role = category + "." + call.slice(0,call.indexOf("("));
    conversionReceipts.add(role + "/to-const");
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
    conversionReceipts.add(role + "/to-drawable");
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
    expect(proof).toEqual({ status: "rejected", reason: "runtime-proof-failed", changed: true });
  });

  it.each(["missing-candidate", "unsupported-shape", "unattributed-issue"] as const)(
    "#2388 keeps an incomplete actual Rust proof generic: %s", async mode => {
      const change = planFor(fixture("point Subject = coordinate(x: 2, y: 5)"), "to-const");
      expect(change.header).toMatchObject({construction:"coordinate", expectedText:"point Subject"});
      expect(await proveGeometryConstConversion(change, input => rust.evaluateInput(input), () => true))
        .toEqual({status:"proven"});
      let perturbations = 0;
      let calls = 0;
      const proof = await proveGeometryConstConversion(change, async input => {
        const payload = await rust.evaluateInput(input);
        const call = ++calls;
        if (mode === "missing-candidate" && call === 2) {
          const values = payload.computedGeometryValues ?? [];
          const relevant = values.filter(item => item.occurrence.sourceStatementId === change.header.statementId);
          expect(relevant).toHaveLength(1);
          expect(relevant[0]?.value.kind).toBe("point");
          payload.computedGeometryValues = values.filter(item=>item!==relevant[0]);
          perturbations++;
        } else if (mode === "unsupported-shape" && call === 1) {
          const i = payload.computedGeometry.findIndex(item => item.elementId === change.pairs[0]?.drawableId);
          const existing = payload.computedGeometry[i]!;
          expect(existing.kind).toBe("point");
          payload.computedGeometry[i] = {
            kind:"text", elementId:existing.elementId, name:existing.name, anchor:null, text:"control", fontSize:3
          };
          perturbations++;
        } else if (mode === "unattributed-issue" && call === 2) {
          expect(payload.errors).toEqual([]);
          payload.errors.push({elementId:"unattributed",elementName:"unattributed",missingDependencyId:"missing"});
          perturbations++;
        }
        return payload;
      }, () => true);
      // Malformed first publication rejects immediately before running a candidate.
      expect(calls).toBe(mode==="unsupported-shape"?1:2);
      expect(perturbations).toBe(1);
      expect(proof).toEqual({status:"rejected",reason:"runtime-proof-failed"});
    }
  );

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
    "nui 1", "point A = coordinate(x: 3, y: 4)", "layer Ink", "group Pattern_geometry = Pattern::*", "apply Pattern_geometry(layer: Ink)", "namespace Pattern {",
    "  line Edge = segment(start: (0, 0), end: (10, 10))", "}",
    "layout L {", "  place Pattern_geometry(at: (10, 20))", "}",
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

it("#2166 retains explicit Ink through a real round trip without silently changing the explicit output set", async () => {
  const original = [
    "nui 1", "layer Base", "layer Ink", "group Pattern_geometry = [Pattern::BaseEdge,Pattern::InkEdge]", "apply Pattern_geometry(layer: Base)", "namespace Pattern {",
    "  line BaseEdge = segment(start: (0, 15), end: (10, 15))",
    "  line Subject in Ink = segment(start: (0, 0), end: (3, 4))",
    "  line InkEdge in Ink = segment(start: (10, 0), end: Subject#end)",
    "}", "layout Sheet {", "  place Pattern_geometry(at: (10, 20))", "}",
    "print InkPrint(layout: Sheet, layers: [Ink], paper: a4, overlap: 0)",
    "svg InkVector(layout: Sheet, layers: [Ink], margin: 0)",
    "print BasePrint(layout: Sheet, layers: [Base], paper: a4, overlap: 0)",
    "svg BaseVector(layout: Sheet, layers: [Base], margin: 0)"
  ].join("\n");
  const forward = planFor(original, "to-const");
  expect(forward.proposedSource).toBe(original.replace("line Subject", "const Subject: line"));
  const replaced = verifyGeometryConstConversionSemantics(
    { normalizedSource: forward.proposedSource, sourceRevision: 2 }, forward.candidate,
    forward.proposedSource.indexOf("Subject"), "to-drawable"
  );
  expect(replaced.status).toBe("candidate");
  if (replaced.status !== "candidate") throw new Error("missing exact backward proof");
  expect(replaced.change.proposedSource).toBe(original);
  const [before, constant] = await evaluateBoth(forward);
  const [, restored] = await evaluateBoth(replaced.change);
  for (const [artifact, payload, drawn] of [
    [forward.before, before, true], [forward.candidate, constant, false], [replaced.change.candidate, restored, true]
  ] as const) {
    checkPayload(payload, forward.header.statementId, drawn, line(0, 0, 3, 4));
    expect(payload.computedGeometry.find(item => item.name === "InkEdge")).toMatchObject(line(10, 0, 3, 4));
    expect(payload.computedGeometry.find(item => item.name === "BaseEdge")).toMatchObject(line(0, 15, 10, 15));
    const evaluation = evaluationPayloadToResult(payload);
    const initialPresentation = projectCanvasLayerPresentation({
      compiledDocument: artifact, elements: artifact.document.elements, evaluation, sourceVisibility: true
    });
    const inkRow = initialPresentation.layers.find(layer => layer.name === "Ink")!;
    expect(inkRow.sourceVisible).toBe(true);
    const presentation = projectCanvasLayerPresentation({
      compiledDocument: artifact, elements: artifact.document.elements, evaluation, sourceVisibility: true,
      viewOverrides: new Map([[inkRow.id, { rowId:inkRow.id, sourceVisible: true, visible: false }]])
    });
    const displayIds = canvasLayerVisibleElementIds(new Set(evaluation.computedGeometry.keys()), presentation);
    const names = [...evaluation.computedGeometry].filter(([id]) => displayIds.has(id)).map(([, item]) => item.name);
    expect(names).toContain("BaseEdge");
    expect(names).not.toContain("InkEdge");
    expect(names).not.toContain("Subject");
    for (const output of [...artifact.document.printOutputs, ...artifact.document.svgOutputs]) {
      const ink = output.layers[0]?.name === "Ink";
      const plan = await evaluateOutputPlan({ compiledDocument: artifact, output, evaluate: async (elements, options) => {
        const prepared = prepareRustEvaluation(elements, options);
        expect(prepared.rustEligible).toBe(true);
        const e = await evaluatePreparedRust(prepared, frame => rust.evaluateInput(frame));
        expect(e.errors).toEqual([]);
        return e;
      } });
      expect(plan.placements).toHaveLength(1);
      expect(plan.drawables.map(item => item.name).sort()).toEqual(ink ? ["InkEdge"] : ["BaseEdge"]);
      expect(plan.drawables.find(item => item.name === (ink ? "InkEdge" : "BaseEdge"))).toMatchObject(
        ink ? { kind: "line", start: xy(20, 20), end: xy(13, 24) } : { kind: "line", start: xy(10, 35), end: xy(20, 35) }
      );
      expect(plan.drawables.find(item=>item.name==="Subject")).toBeUndefined();
    }
  }
}, 90_000);


it.each([
  ["point", "point", "coordinate(x: 3, y: 4)", "line Edge = segment(start: (0, 0), end: Subject)", point(3, 4)],
  ["line", "path", "polyline(points: [Origin, Tip, Third], closed: false)", "", expectedGeometry[14]],
  ["arc", "path", "arc(center: Origin, radius: 5, start: 0, end: 90)", "", arc(0, 0, 5)],
  ["curve", "path", "bezier(start: Origin, end: Tip, startAngle: 0, startLength: 1, endAngle: 90, endLength: 1)", "", expectedGeometry[15]]
] as const)("#2166 preserves explicit Ink on the %s ⇄ const %s Rust round trip", async (category, type, initializer, consumer, expected) => {
  const source = fixture(`${category} Subject in Ink = ${initializer}`, consumer).replace("nui 1", "nui 1\nlayer Ink");
  const forward = planFor(source, "to-const");
  expect(forward.before.diagnostics).toEqual([]);
  expect(forward.proposedSource).toBe(source.replace(`${category} Subject`, `const Subject: ${type}`));
  const reverse = verifyGeometryConstConversionSemantics(
    { normalizedSource: forward.proposedSource, sourceRevision: 2 }, forward.candidate,
    forward.proposedSource.indexOf("Subject"), "to-drawable"
  );
  expect(reverse.status).toBe("candidate");
  if (reverse.status !== "candidate") throw new Error("missing exact reverse proof");
  expect(reverse.change.proposedSource).toBe(source);
  for (const [plan, drawnBefore] of [[forward, true], [reverse.change, false]] as const) {
    const [before, after] = await evaluateBoth(plan);
    for (const [artifact, payload, drawn] of [[plan.before, before, drawnBefore], [plan.candidate, after, !drawnBefore]] as const) {
      const ink = artifact.sourceLexicalNamespace!.layerDeclarations.find(layer => layer.name === "Ink")!;
      const assignment = { explicit: true, layerName: "Ink", layerIdentity: ink.statementId };
      expect(artifact.document.sourceLayerMembershipsBySourceStatementId?.get(plan.header.statementId)).toEqual(assignment);
      expect(artifact.document.sourceLayerMembershipsByElementId?.get(plan.header.statementId)).toEqual(drawn ? assignment : undefined);
      checkPayload(payload, plan.header.statementId, drawn, expected);
      if (consumer) {
        expect(payload.computedGeometry.find(item => item.name === "Edge")).toMatchObject(line(0, 0, 3, 4));
      }
    }
  }
});

it.each([[true, true], [false, true], [true, false], [false, false]] as const)(
  "#2166 keeps the Ink=%s and Base=%s Canvas controls independent in a real round trip", async (ink, base) => {
    const source = [
      "nui 1", "layer Ink", "layer Base", "group G_geometry = [G::BaseEdge,G::InkEdge]", "apply G_geometry(layer: Base)", "namespace G {",
      "  line Subject in Ink = segment(start: (0, 0), end: (3, 4))",
      "  line InkEdge in Ink = segment(start: (10, 0), end: Subject#end)",
      "  line BaseEdge = segment(start: (0, 15), end: (10, 15))", "}"
    ].join("\n");
    const forward = planFor(source, "to-const");
    const reverse = verifyGeometryConstConversionSemantics(
      { normalizedSource: forward.proposedSource, sourceRevision: 2 }, forward.candidate,
      forward.proposedSource.indexOf("Subject"), "to-drawable"
    );
    expect(reverse.status).toBe("candidate");
    if (reverse.status !== "candidate") throw new Error("missing exact reverse proof");
    expect(reverse.change.proposedSource).toBe(source);
    for (const [plan, drawnBefore] of [[forward, true], [reverse.change, false]] as const) {
      const [before, after] = await evaluateBoth(plan);
      for (const [artifact, payload, drawn] of [[plan.before, before, drawnBefore], [plan.candidate, after, !drawnBefore]] as const) {
        checkPayload(payload, plan.header.statementId, drawn, line(0, 0, 3, 4));
        expect(payload.computedGeometry.find(item => item.name === "InkEdge")).toMatchObject(line(10, 0, 3, 4));
        expect(payload.computedGeometry.find(item => item.name === "BaseEdge")).toMatchObject(line(0, 15, 10, 15));
        const evaluation = evaluationPayloadToResult(payload);
        const initialPresentation = projectCanvasLayerPresentation({
          compiledDocument: artifact, elements: artifact.document.elements, evaluation, sourceVisibility: true
        });
        const inkRow = initialPresentation.layers.find(layer => layer.name === "Ink")!;
        const baseRow = initialPresentation.layers.find(layer => layer.name === "Base")!;
        expect(inkRow.sourceVisible).toBe(true);
        expect(baseRow.sourceVisible).toBe(true);
        const presentation = projectCanvasLayerPresentation({
          compiledDocument: artifact, elements: artifact.document.elements, evaluation, sourceVisibility: true,
          viewOverrides: new Map([[inkRow.id, { rowId:inkRow.id, sourceVisible: true, visible: ink }], [baseRow.id, { rowId:baseRow.id, sourceVisible: true, visible: base }]])
        });
        for (const [name, row] of [["InkEdge", inkRow], ["BaseEdge", baseRow], ...(drawn ? [["Subject", inkRow] as const] : [])] as const) {
          const element = artifact.document.elements.find(element => element.name === name)!;
          expect(presentation.layerIdByElementId.get(element.id)).toBe(row.id);
        }
        const visible = canvasLayerVisibleElementIds(new Set(evaluation.computedGeometry.keys()), presentation);
        const names = [...evaluation.computedGeometry].filter(([id]) => visible.has(id)).map(([, item]) => item.name).sort();
        expect(names).toEqual([...(base ? ["BaseEdge"] : []), ...(ink ? ["InkEdge"] : []), ...(ink && drawn ? ["Subject"] : [])]);
      }
    }
  }
);

it.each([
  ["point", "point", "coordinate(x: 3, y: 4)", "segment(start: (1, 2), end: Subject)", point(3, 4), "[First, Last]"],
  ["line", "line", "segment(start: (0, 0), end: (3, 4))", "segment(start: (1, 2), end: Subject#end)", line(0, 0, 3, 4), "[First, Last]"],
  ["line", "path", "join(paths: [Base], closed: false)", "segment(start: (1, 2), end: Subject#end)",
    { kind: "joinedPath", start: xy(0, 0), end: xy(3, 4), length: 5 }, "[First, Last]"],
  ["line", "path", "join(paths: [Base], closed: false)", "segment(start: (1, 2), end: Subject#end)",
    { kind: "joinedPath", start: xy(0, 0), end: xy(3, 4), length: 5 }, ""]
] as const)("#2387 preserves %s %s values, authored vs inherited paint and selected output through actual Rust", async (category, type, initializer, consumer, expected, selectors) => {
  const original = [
    "nui 1", "style First {", "  color: #AF2311,", "  width: 5px,", "}",
    "style Last {", "  color: #3A729B,", "  width: 2px,", "}",
    "style Wrapper {", "  color: #572C83,", "  width: 4px,", "}",
    "style Own {", "  color: #1A682B,", "  width: 1px,", "}",
    "layer Ink", "group Pattern_geometry = [Pattern::Base,Pattern::Frame,Pattern::Consumer]", "apply Pattern_geometry(style: Wrapper)", "namespace Pattern {",
    "  line Base in Ink = segment(start: (0, 0), end: (3, 4))",
    "  line Frame in Ink = segment(start: (0, 0), end: (20, 20))",
    `  ${category} Subject${selectors ? selectors.replace("[","[Wrapper, ") : "[Wrapper]"} in Ink = ${initializer}`,
    `  line Consumer[Own] in Ink = ${consumer}`,
    "}", "layout L {", "  place Pattern_geometry(at: (10, 20))", "}",
    "print Print(layout: L, layers: [Ink], paper: a4, overlap: 0)",
    "svg Vector(layout: L, layers: [Ink], margin: 0)"
  ].join("\n");
  const forward = planFor(original, "to-const");
  expect(forward.proposedSource).toBe(original.replace(`${category} Subject`, `const Subject: ${type}`));
  const inverse = verifyGeometryConstConversionSemantics(
    { normalizedSource: forward.proposedSource, sourceRevision: 2 }, forward.candidate,
    forward.proposedSource.indexOf("Subject"), "to-drawable"
  );
  if (inverse.status !== "candidate") throw new Error(inverse.reason);
  expect(inverse.change.proposedSource).toBe(original);
  const [before, constant] = await evaluateBoth(forward);
  const [, restored] = await evaluateBoth(inverse.change);
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string") throw new Error("expected a provisioned Rust executable");
  const exporter = new RustEvaluationProcess(binary);
  const directory = mkdtempSync(join(tmpdir(), "n2387-"));
  const controls = [
    { name: "Base", from: [0, 0], to: [3, 4], hex: "#572c83", px: 4 },
    { name: "Consumer", from: [1, 2], to: [3, 4], hex: "#1a682b", px: 1 },
    { name: "Frame", from: [0, 0], to: [20, 20], hex: "#572c83", px: 4 }
  ] as const;
  // Frame guarantees the same 20×20 mm geometry bounds and stroke padding
  // in all three exports; placement and SVG's inverted Y are independent.
  const mm = 25.4 / 96;
  const pad = 2 * mm;
  const svgRecord = ({ from, to, hex, px }: (typeof controls)[number] | {
    from: readonly [number, number]; to: readonly [number, number]; hex: string; px: number;
  }) => {
    const round = (n: number) => String(Math.round(n * 1000) / 1000);
    const pair = ([x, y]: readonly [number, number]) => `${round(x + pad)} ${round(20 + pad - y)}`;
    return [`M ${pair(from)} L ${pair(to)}`, hex, round(px * mm)].join("|");
  };
  const expectedControls = controls.map(svgRecord).sort();
  try {
    for (const [artifact, payload, drawn, stage] of [
      [forward.before, before, true, "before"], [forward.candidate, constant, false, "constant"],
      [inverse.change.candidate, restored, true, "restored"]
    ] as const) {
      const id = forward.header.statementId;
      const color = selectors ? "#3a729b" : "#572c83";
      const options = buildEvaluationOptions({ compiledDocument: artifact, evaluationLimitIndex: artifact.document.evaluationLimitIndex });
      for (const engine of [payload, evaluateElementsReferencePayload(artifact.document.elements, options)]) {
        checkPayload(engine, id, drawn, expected);

        const result = evaluationPayloadToResult(engine);
        const ink = artifact.sourceLexicalNamespace!.layerDeclarations.find(d => d.name === "Ink")!;
        expect(artifact.document.sourceLayerMembershipsByElementId?.has(id)).toBe(drawn);
        const presentation = projectCanvasLayerPresentation({
          compiledDocument: artifact, elements: artifact.document.elements, evaluation: result, sourceVisibility: true
        });
        const visible = canvasLayerVisibleElementIds(new Set(engine.effectiveVisibleElementIds), presentation);
        const names = engine.computedGeometry.filter(e => visible.has(e.elementId)).map(e => e.name).sort();
        expect(names).toEqual(drawn ? ["Base", "Consumer", "Frame", "Subject"] : ["Base", "Consumer", "Frame"]);
        if (drawn) {
          expect(artifact.document.sourceLayerMembershipsByElementId?.get(id)).toMatchObject({ layerIdentity: ink.statementId });
          expect(result.effectiveDrawingModifierStrokes?.get(id)).toMatchObject({
            widthPx: selectors ? 2 : 4, color: { kind: "fixed", hex: color }
          });
        } else expect(result.effectiveDrawingModifierStrokes?.get(id)).toBeUndefined();
        for (const { name, from, to, px, hex } of controls) {
          const geometry = engine.computedGeometry.find(e => e.name === name)!;
          expect(geometry).toMatchObject(line(from[0], from[1], to[0], to[1]));
          expect(result.effectiveDrawingModifierStrokes?.get(geometry.elementId)).toMatchObject({
            widthPx: px, color: { kind: "fixed", hex }
          });
        }
      }
      for (const output of [...artifact.document.printOutputs, ...artifact.document.svgOutputs]) {
        const plan = await evaluateOutputPlan({ compiledDocument: artifact, output, evaluate: async (elements, opts) => {
          const prepared = prepareRustEvaluation(elements, opts);
          expect(prepared.rustEligible).toBe(true);
          const result = await evaluatePreparedRust(prepared, input => rust.evaluateInput(input));
          expect(result.errors).toEqual([]);
          return result;
        } });
        expect(plan.placements[0]).toMatchObject({ at: { x: 10, y: 20 }, scale: 1, angleDeg: 0 });
        expect(plan.drawables.map(d => d.name).sort()).toEqual(["Base", "Consumer", "Frame"]);
        for (const { name, from, to, hex, px } of controls) {
          expect(plan.drawables.find(d => d.name === name)).toMatchObject({
            start: xy(10 + from[0], 20 + from[1]), end: xy(10 + to[0], 20 + to[1]),
            stroke: { colorHex: hex, widthMm: expect.closeTo(mm * px, 9) }
          });
        }
        expect(plan.drawables.find(d=>d.name==="Subject")).toBeUndefined();
        if (plan.kind === "svg") {
          const file = join(directory, `${stage}.svg`);
          expect(await exporter.exportOutput({ path: file, payload: plan.rustPayload })).toEqual({ exported: true });
          const emitted = readFileSync(file, "utf8");
          const extent = 20 + 2 * pad;
          const size = /width="([0-9.]+)mm" height="([0-9.]+)mm" viewBox="0 0 ([0-9.]+) ([0-9.]+)"/.exec(emitted);
          expect(size?.slice(1).map(Number)).toEqual(Array.from({ length: 4 }, () => expect.closeTo(extent, 3)));
          const tags = [...emitted.matchAll(/<(?:path|line) [^>]*>/g)];
          const records = tags.map(([tag]) => {
            expect(tag).toMatch(/fill="none"/);
            const attributes = ["d", "stroke", "stroke-width"].map(attribute =>
              new RegExp(` ${attribute}="([^"]+)"`).exec(tag)?.[1]);
            expect(attributes.every(Boolean)).toBe(true);
            return attributes.join("|");
          }).sort();
          expect(records).toEqual([...expectedControls].sort());
        }
      }
    }
  } finally {
    exporter.dispose();
    rmSync(directory, { recursive: true, force: true });
  }
}, 60_000);

it.each(["duplicate drawable","missing unrelated drawable","tiny unrelated change","scalar change","nonzero erased","pre-mutation change","downstream tiny change","version change","unrelated consumer identity"] as const)(
  "#2948 refuses a corrupted or changed native publication: %s",async mode=>{
    const source=fixture("point Subject = coordinate(x: 0.0000000001, y: 4)")+
      "\nconst Tiny: number = 1\npoint Mark = coordinate(x: Tiny, y: 0)\npoint Downstream = offset(from: Subject, dx: 1, dy: 2)\nline Consumer = segment(start: Origin, end: Subject)";
    const plan=planFor(source,"to-const");
    expect(await proveGeometryConstConversion(plan,rust.evaluateInput,()=>true)).toEqual({status:"proven"});
    let calls=0,perturbations=0;
    const proof=await proveGeometryConstConversion(plan,async input=>{
      const payload=await rust.evaluateInput(input);
      if(++calls!==2)return payload;
      const point=payload.computedGeometry.find(row=>row.kind==="point"&&row.name==="Origin");
      if(mode==="duplicate drawable"&&point){payload.computedGeometry.push({...point});perturbations++;}
      if(mode==="missing unrelated drawable"&&point){payload.computedGeometry=payload.computedGeometry.filter(row=>row!==point);perturbations++;}
      if(mode==="tiny unrelated change"&&point?.kind==="point"){point.x+=1e-10;perturbations++;}
      if(mode==="scalar change"){
        const scalar=payload.computedScalarBindings?.find(row=>row.evaluation.status==="ok"&&row.evaluation.value.kind==="number");
        if(scalar?.evaluation.status==="ok"&&scalar.evaluation.value.kind==="number"){
          scalar.evaluation.value.value+=1e-10;perturbations++;
        }
      }
      if(mode==="pre-mutation change"){
        const row=payload.preMutationGeometry?.find(row=>row.name==="Origin");
        if(row?.kind==="point"){row.x+=100;perturbations++;}
      }
      if(mode==="downstream tiny change"){
        const row=payload.computedGeometry.find(row=>row.name==="Downstream");
        if(row?.kind==="point"){row.x+=1e-10;perturbations++;}
      }
      if(mode==="version change"){
        const version=payload.computedScalarBindingVersions?.find(row=>row.evaluation?.status==="ok"&&row.evaluation.value.kind==="number");
        if(version?.evaluation?.status==="ok"&&version.evaluation.value.kind==="number"){version.evaluation.value.value+=0.0000000001;perturbations++;}
      }
      if(mode==="unrelated consumer identity"){
        const row=payload.computedGeometry.find(row=>row.name==="Consumer");
        if(row?.kind==="line"){row.startPointId="forged";perturbations++;}
      }
      if(mode==="nonzero erased"){
        const value=payload.computedGeometryValues?.find(row=>row.occurrence.sourceStatementId===plan.header.statementId)?.value;
        if(value?.kind==="point"){value.x=0;perturbations++;}
      }
      return payload;
    },()=>true);
    expect(perturbations).toBe(1);
    expect(proof).toMatchObject({status:"rejected",reason:"runtime-proof-failed"});
  }
);

it("#2948 refuses unrelated paint changes in a formal output", async () => {
  const source = [
    "nui 1", "point Subject = coordinate(x: 3, y: 4)", "style Guide {", "  width: 2px,", "}",
    "layer Ink", "namespace Pattern {", "  line Edge[Guide] in Ink = segment(start: (0, 0), end: (10, 10))", "}",
    "group Pattern_geometry = Pattern::*", "layout L {", "  place Pattern_geometry(at: (10, 20))", "}",
    "svg Vector(layout: L, layers: [Ink], margin: 0)"
  ].join("\n");
  const change = planFor(source, "to-const");
  expect(await proveGeometryConstConversion(change, rust.evaluateInput, () => true)).toEqual({status:"proven"});
  let calls=0, mutations=0;
  const proof = await proveGeometryConstConversion(change, async input => {
    const payload=await rust.evaluateInput(input);
    if (++calls===2) {
      const edge=payload.computedGeometry.find(row=>row.name==="Edge");
      const stroke=payload.effectiveDrawingModifierStrokes?.find(row=>row.elementId===edge?.elementId);
      expect(stroke?.stroke.widthPx).toBe(2);
      if (stroke) { stroke.stroke.widthPx=3; mutations++; }
    }
    return payload;
  },()=>true);
  expect(mutations).toBe(1);
  expect(proof).toMatchObject({status:"rejected",reason:"runtime-proof-failed"});
});

it.each([
  ["point Subject = coordinate(x: 3, y: 4)","line Consumer = polyline(points: [Origin, Subject, Third], closed: false)"],
  ["point Subject = coordinate(x: 3, y: 4)","point Consumer = from(source: Subject)"],
  ["line Subject = segment(start: Origin, end: (10, 0))","line Consumer = from(source: Subject)"],
  ["line Subject = join(paths: [Baseline], closed: false)","path Consumer = from(source: Subject)"],
  ["arc Subject = arc(center: Origin, radius: 3, start: 0, end: 90)","path Consumer = from(source: Subject)"],
  ["arc Subject = through(point1: Origin, point2: Tip, point3: Third, start: 0, end: 90)","path Consumer = from(source: Subject)"],
  ["line Subject = polyline(points: [Origin, Tip, Third], closed: false)","path Consumer = from(source: Subject)"],
  ["line Subject = offset(sources: [Baseline], distance: 1, side: @right, closed: false)","path Consumer = from(source: Subject)"],
  ["point Subject = coordinate(x: 3, y: 4)","curve Consumer = bezier(start: Origin, end: Tip, intermediates: [knot(angle: 0, point: Subject, incoming: 1, outgoing: 2)])"],
  ["point Subject = coordinate(x: 3, y: 4)","arc Consumer = arc(center: Subject, radius: 2, start: 0, end: 90)"],
  ["point Subject = coordinate(x: 3, y: 4)","curve Consumer = bezier(start: Origin, end: Subject, startAngle: 0, startLength: 1, endAngle: 90, endLength: 1)"],
  ["line Subject = segment(start: Origin, end: (10, 0))","line Consumer = join(paths: [Subject, Continuation], closed: false)"],
  ["line Subject = segment(start: (10, 0), end: Origin)","line Consumer = join(paths: [Subject, Continuation], closed: false)"],
  ["line Subject = segment(start: Origin, end: (10, 0))","line Consumer = offset(sources: [Subject], distance: 1, side: @right, closed: false)"]
] as const)("#2948 keeps the converted operand's exact consumer geometry: %s %s",async(declaration,consumer)=>{
  const source=fixture(declaration,consumer);
  const forward=planFor(source,"to-const");
  expect(await proveGeometryConstConversion(forward,rust.evaluateInput,()=>true)).toEqual({status:"proven"});
  const backward=verifyGeometryConstConversionSemantics(
    {normalizedSource:forward.proposedSource,sourceRevision:2},forward.candidate,
    forward.proposedSource.indexOf("Subject"),"to-drawable");
  expect(backward.status).toBe("candidate");
  if(backward.status!=="candidate")throw Error(backward.reason);
  expect(backward.change.proposedSource).toBe(source);
  expect(await proveGeometryConstConversion(backward.change,rust.evaluateInput,()=>true)).toEqual({status:"proven"});
});


it("#3040 reuses only a complete successful Canvas frame across the inert failure policy",async()=>{
  const source=["nui 1","point Subject=coordinate(x:3,y:4)","module Pattern() {",
    " point Other=coordinate(x:20,y:30)"," export { Other }","}","instance One=Pattern()"].join("\n");
  const plan=planFor(source,"to-const"),before=plan.before;
  const prepare=(purpose?:"canvas-authoring")=>prepareRustEvaluation(before.document.elements,buildEvaluationOptions({
    compiledDocument:before,evaluationLimitIndex:before.document.evaluationLimitIndex,purpose}));
  const canvas=prepare("canvas-authoring"),formal=prepare();
  const payload=await rust.evaluateInput(canvas.input);
  expect(payload.errors).toEqual([]);
  expect(canvas.input.moduleMaterialization?.extractFailureIsolation).toBeDefined();
  expect(successfulFormalFrameMatchesAuthoring(formal.input,canvas.input,payload)).toBe(true);
  expect(await rust.evaluateInput(formal.input)).toEqual(payload);
  expect(successfulFormalFrameMatchesAuthoring({...formal.input,evaluationLimitIndex:0},canvas.input,payload)).toBe(false);
  expect(successfulFormalFrameMatchesAuthoring(formal.input,canvas.input,{...payload,errors:[{elementId:"other",message:"failure"} as never]})).toBe(false);
  let reused=0,fresh=0;
  expect(await proveGeometryConstConversion(plan,async input=>{
    if(successfulFormalFrameMatchesAuthoring(input,canvas.input,payload)){reused++;return payload;}
    fresh++;return rust.evaluateInput(input);
  },()=>true)).toEqual({status:"proven"});
  expect({reused,fresh}).toEqual({reused:1,fresh:1});
});

it("#3040 native condition census does not recalculate geometry and rejects jointly omitted active rows",async()=>{
  const source=["nui 1","point Subject=coordinate(x:3,y:4)","const Choice:boolean=true",
    "if (Choice) {"," point Active=coordinate(x:20,y:30)","}",
    "style Guide {"," width: 2px,","}","line Rail[Guide]=segment(start:(0,0),end:(10,0))","move Rail(from:(0,0),to:(2,0))",
    "line Rail2=segment(start:(0,2),end:(10,2))","line Mirrored=mirrorCopy(axis1:(0,0),axis2:(0,10),baseLines:[Rail,Rail2])"].join("\n");
  const plan=planFor(source,"to-const");
  const spy=vi.spyOn(scheduleCensus,"verifyRuntimeScheduleCensus");
  try {
    expect(await proveGeometryConstConversion(plan,rust.evaluateInput,()=>true)).toEqual({status:"proven"});
    expect(spy).not.toHaveBeenCalled();
    for(const omit of ["active", "trace", "scalar", "false branch", "forged scalar branch", "stage", "stage owner", "mirror group", "modifier", "forged style"] as const){
      const proof=await proveGeometryConstConversion(plan,async input=>{
        const result=await rust.evaluateInput(input);
        if(omit==="trace")result.conditionEvaluationTraces=[];
        else if(omit==="stage"){
          expect(result.transformationStageGeometry?.length).toBeGreaterThan(0);
          result.transformationStageGeometry=[];
        }else if(omit==="stage owner"){
          result.transformationStageGeometry![0]!.geometry.elementId="forged";
        }else if(omit==="forged style"){
          const owner=result.computedGeometry.find(row=>row.name==="Rail")!.elementId;
          const resolution=result.effectiveDrawingModifierResolutions!.find(row=>row.elementId===owner)!;
          const stroke=result.effectiveDrawingModifierStrokes!.find(row=>row.elementId===owner)!;
          resolution.resolution.widthPx.value=3;stroke.stroke.widthPx=3;
        }else if(omit==="mirror group"){
          expect(result.mirrorCopyPreviews?.[0]?.preview.groups).toHaveLength(2);
          result.mirrorCopyPreviews![0]!.preview.groups.pop();
        }else if(omit==="modifier"){
          expect(result.effectiveDrawingModifierResolutions?.length).toBeGreaterThan(0);
          result.effectiveDrawingModifierResolutions!.pop();
        }else if(omit==="scalar"){
          result.computedScalarBindings=[];result.computedScalarBindingVersions=[];
        }else{
          const id=result.computedGeometry.find(row=>row.name==="Active")!.elementId;
          result.computedGeometry=result.computedGeometry.filter(row=>row.elementId!==id);
          result.preMutationGeometry=result.preMutationGeometry?.filter(row=>row.elementId!==id);
          result.effectiveEnabledElementIds=result.effectiveEnabledElementIds.filter(key=>key!==id);
          if(omit==="false branch"||omit==="forged scalar branch"){
            const trace=result.conditionEvaluationTraces![0]!.trace;
            const falseResult={status:"ok" as const,type:{kind:"boolean" as const},value:{kind:"boolean" as const,value:false}};
            trace.finalEvaluation=falseResult;trace.nodes[trace.rootNodeIndex]!.evaluation=falseResult;
            result.conditionInactiveElementIds=[id];
            if(omit==="forged scalar branch"){
              const binding=result.computedScalarBindings!.find(row=>row.evaluation.status==="ok"&&row.evaluation.value.kind==="boolean")!;
              binding.evaluation=falseResult;
              for(const version of result.computedScalarBindingVersions??[])if(version.bindingId===binding.bindingId)version.evaluation=falseResult;
            }
          }
        }
        return result;
      },()=>true);
      expect(proof).toMatchObject({status:"rejected",reason:"runtime-proof-failed"});
    }
  }finally{spy.mockRestore();}
});

it.each(["range","collection","conditional-range"] as const)("#3040 independently enumerates nested %s occurrences without TS geometry evaluation",async outer=>{
  const source=["nui 1","point Subject=coordinate(x:3,y:4)",...(outer!=="collection"?["const N:number=2","for i in range(min:0,max:N,step:1){"]:
    ["const Values:number[]=[0,1,2]","for i in Values {"])," point P=coordinate(x:i,y:9)",
    " for j in range(min:0,max:i,step:1){",...(outer==="conditional-range"?["  if (j==0) {","   point Q=coordinate(x:i,y:j)","  } else {","   point R=coordinate(x:i,y:j+1)","  }"]:["  point Q=coordinate(x:i,y:j)"])," }","}"].join("\n");
  const plan=planFor(source,"to-const");
  const spy=vi.spyOn(scheduleCensus,"verifyRuntimeScheduleCensus");
  try{
    expect(await proveGeometryConstConversion(plan,rust.evaluateInput,()=>true)).toEqual({status:"proven"});
    expect(spy).not.toHaveBeenCalled();
    const proof=await proveGeometryConstConversion(plan,async input=>{
      const result=await rust.evaluateInput(input),row=result.forGroupGeneratedRows!.at(-1)!;
      result.forGroupGeneratedRows!.pop();
      result.computedGeometry=result.computedGeometry.filter(item=>item.elementId!==row.generatedElementId);
      result.preMutationGeometry=result.preMutationGeometry?.filter(item=>item.elementId!==row.generatedElementId);
      result.effectiveEnabledElementIds=result.effectiveEnabledElementIds.filter(id=>id!==row.generatedElementId);
      result.effectiveVisibleElementIds=result.effectiveVisibleElementIds.filter(id=>id!==row.generatedElementId);
      result.effectiveDrawingModifierResolutions=result.effectiveDrawingModifierResolutions?.filter(item=>item.elementId!==row.generatedElementId);
      return result;
    },()=>true);
    expect(proof).toMatchObject({status:"rejected",reason:"runtime-proof-failed"});
    expect(spy).not.toHaveBeenCalled();
  }finally{spy.mockRestore();}
});

it("#3040 enumerates concrete Module loop instances with independent bounds",async()=>{
  const source=["nui 1","point Subject=coordinate(x:3,y:4)","module M(N:number) {",
    "for i in range(min:0,max:N,step:1){"," point P=coordinate(x:i,y:9)","}",
    "point A=coordinate(x:N,y:2)","export { A }","}","instance One=M(N:2)","instance Two=M(N:1)"].join("\n");
  const plan=planFor(source,"to-const"),spy=vi.spyOn(scheduleCensus,"verifyRuntimeScheduleCensus");
  try{
    expect(await proveGeometryConstConversion(plan,rust.evaluateInput,()=>true)).toEqual({status:"proven"});
    expect(spy).not.toHaveBeenCalled();
  }finally{spy.mockRestore();}
});

it.each(["conditional","range"] as const)("#3040 rejects otherwise complete native %s roster from a different computed scalar initializer",async mode=>{
  const source=["nui 1","point Subject=coordinate(x:3,y:4)","const N:number=1+1",
    ...(mode==="conditional"?["if (N>1) {"," point Active=coordinate(x:20,y:30)","}"]:
      ["for i in range(min:0,max:N,step:1){"," point Active=coordinate(x:i,y:30)","}"])].join("\n");
  const plan=planFor(source,"to-const"),different=planFor(source.replace("1+1","1+0"),"to-const");
  const spy=vi.spyOn(scheduleCensus,"verifyRuntimeScheduleCensus");
  try{
    expect(await proveGeometryConstConversion(plan,rust.evaluateInput,()=>true)).toEqual({status:"proven"});
    expect(spy).not.toHaveBeenCalled();
    const proof=await proveGeometryConstConversion(plan,async input=>{
      const compiled=input.elements.some(row=>row.name==="Subject")?different.before:different.candidate;
      return rust.evaluateInput(prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({
        compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex})).input);
    },()=>true);
    expect(proof).toMatchObject({status:"rejected",reason:"runtime-proof-failed"});
    expect(spy).not.toHaveBeenCalled();
  }finally{spy.mockRestore();}
});

it.each(["conditional","range"] as const)("#3040 permits geometry-dependent %s control only from the actual native request",async mode=>{
  const source=["nui 1","point Subject=coordinate(x:3,y:4)","point Ref=coordinate(x:2,y:0)",
    ...(mode==="conditional"?["if (Ref#x>1) {"," point Active=coordinate(x:20,y:30)","}"]:
      ["for i in range(min:0,max:Ref#x,step:1){"," point Active=coordinate(x:i,y:30)","}"])].join("\n");
  const plan=planFor(source,"to-const"),different=planFor(source.replace("x:2,y:0","x:1,y:0"),"to-const");
  const spy=vi.spyOn(scheduleCensus,"verifyRuntimeScheduleCensus");
  const process=new RustEvaluationProcess(inject("rustStdioParityBinaryPath" as never) as unknown as string);
  const custody=(input:Parameters<typeof rust.evaluateInput>[0],payload:EvaluationPayload)=>verifyNativeEvaluationPayload(process,input,payload);
  try{
    expect(await proveGeometryConstConversion(plan,async input=>process.request(input) as Promise<EvaluationPayload>,()=>true,custody)).toEqual({status:"proven"});
    expect(spy).not.toHaveBeenCalled();
    const proof=await proveGeometryConstConversion(plan,async input=>{
      const compiled=input.elements.some(row=>row.name==="Subject")?different.before:different.candidate;
      return process.request(prepareRustEvaluation(compiled.document.elements,buildEvaluationOptions({
        compiledDocument:compiled,evaluationLimitIndex:compiled.document.evaluationLimitIndex})).input) as Promise<EvaluationPayload>;
    },()=>true,custody);
    expect(proof).toMatchObject({status:"rejected",reason:"runtime-proof-failed"});
    expect(spy).toHaveBeenCalled();
    const prepared=prepareRustEvaluation(plan.before.document.elements,buildEvaluationOptions({compiledDocument:plan.before,
      evaluationLimitIndex:plan.before.document.evaluationLimitIndex}));
    const valid=await process.request(prepared.input) as EvaluationPayload;
    expect(custody(prepared.input,valid)).toBe(true);
    expect(custody(prepared.input,structuredClone(valid))).toBe(false);
    valid.computedGeometry=[];
    expect(custody(prepared.input,valid)).toBe(false);
  }finally{process.dispose();spy.mockRestore();}
});

it.each(["unconditional","generated","jointly missing generated roster"] as const)("#2948 independently verifies %s publications in a dynamic document",async mode=>{
  const source="nui 1\npoint Other = coordinate(x: 20, y: 30)\npoint Subject = coordinate(x: 3, y: 4)\nfor i in range(min: 0, max: 1, step: 1) {\n point Repeated = coordinate(x: i, y: 9)\n}";
  const plan=planFor(source,"to-const");
  expect(await proveGeometryConstConversion(plan,rust.evaluateInput,()=>true)).toEqual({status:"proven"});
  let mutations=0;
  const proof=await proveGeometryConstConversion(plan,async input=>{
    const result=await rust.evaluateInput(input);
    const generated=result.forGroupGeneratedRows?.at(-1);
    const other=result.computedGeometry.find(row=>mode==="unconditional"?row.name==="Other":row.elementId===generated?.generatedElementId);
    if(other){
      const id=other.elementId;
      result.computedGeometry=result.computedGeometry.filter(row=>row!==other);
      result.preMutationGeometry=result.preMutationGeometry?.filter(row=>row.elementId!==id);
      if(mode==="jointly missing generated roster"){
        result.forGroupGeneratedRows=result.forGroupGeneratedRows?.filter(row=>row.generatedElementId!==id);
        result.evaluatedElementIds=result.evaluatedElementIds.filter(key=>key!==id);
        result.effectiveEnabledElementIds=result.effectiveEnabledElementIds.filter(key=>key!==id);
        result.effectiveVisibleElementIds=result.effectiveVisibleElementIds.filter(key=>key!==id);
      }
      mutations++;
    }
    return result;
  },()=>true);
  expect(mutations).toBeGreaterThan(0);
  expect(proof).toMatchObject({status:"rejected",reason:"runtime-proof-failed"});
});

it.each(["stage","mirror","instance"] as const)("#2948 retains the independent %s publication, not only final geometry",async channel=>{
  const source=[
    "nui 1","point Subject = coordinate(x: 3, y: 4)",
    "line Rail = segment(start: (1, 2), end: (10, 2))",
    "const Earlier: line = Rail",
    "move Rail(from: (0, 0), to: (5, 0))",
    "line Mirror = mirrorCopy(axis1: (0, 0), axis2: (0, 10), baseLines: [Rail])",
    "module Pattern() {","  point Other = coordinate(x: 20, y: 30)","  export { Other }","}",
    "instance One = Pattern()"
  ].join("\n");
  const plan=planFor(source,"to-const");
  expect(await proveGeometryConstConversion(plan,rust.evaluateInput,()=>true)).toEqual({status:"proven"});
  let calls=0,mutations=0;
  const proof=await proveGeometryConstConversion(plan,async input=>{
    const result=await rust.evaluateInput(input);
    if(++calls!==2)return result;
    if(channel==="stage"){
      const row=result.transformationStageGeometry?.find(row=>row.geometry.kind==="line");
      if(row?.geometry.kind==="line"){row.geometry.start.x+=1;mutations++;}
    }else if(channel==="mirror"){
      const row=result.mirrorCopyPreviews?.[0]?.preview.groups[0]?.segments[0];
      if(row){row.start.x+=1;mutations++;}
    }else{
      const row=result.instanceBaseGeometry?.flatMap(row=>row.geometry).find(row=>row.kind==="point"&&row.name==="Other");
      if(row?.kind==="point"){row.x+=1;mutations++;}
    }
    return result;
  },()=>true);
  expect(mutations).toBe(1);
  expect(proof).toMatchObject({status:"rejected",reason:"runtime-proof-failed"});
});

it.each([
  ["const seed:point=coordinate(x:1,y:2)","const side:choice(left,right)=@right","for i in range(min:0,max:1,step:1) carry prev:point=seed {"," next prev=match side { @left => coordinate(x:1/0,y:9) @right => coordinate(x:i,y:8) }","}","point Q=from(source:prev)"],
  ["point Seed=coordinate(x:0,y:0)","for i in range(min:0,max:2,step:1) carry last:point=Seed {"," point P=coordinate(x:i,y:0)"," next last=last","}","point Out=from(source:last)"],
  ["for i in range(min:0,max:2,step:1) {"," line L=segment(start:(i*100,0),end:(i*100+10,0))"," line K=segment(start:(i*100,20),end:(i*100+10,20))"," move [L[1],K[1]](from:(0,0),to:(0,10))","}"],
  ["module M(dx:number) {"," point P=coordinate(x:dx,y:0)"," export { P }","}","for i in range(min:0,max:2,step:1) {"," instance One=M(dx:i)","}"],
  ["module M(dx:number) {"," const C:number=dx*2"," point P=coordinate(x:C,y:0)"," export { P }","}","for i in range(min:0,max:2,step:1) {"," for j in range(min:0,max:i,step:1) {","  instance One=M(dx:i*10+j)"," }","}"],
  ["for i in range(min:0,max:2,step:1) {"," line L=segment(start:(i*100,0),end:(i*100+10,0))"," line K=segment(start:(i*100,20),end:(i*100+10,20))"," move [L[1],K[2]](from:(0,0),to:(0,10))","}"],
  ['const Thread:string="#6F2F00"',"style Ink {"," fill: Thread,","}","for i in range(min:0,max:1,step:1) {"," line Edge[Ink]=segment(start:(0,i),end:(20,i))","}","style Derived {",' color: Edge[1]#style#fill ?? "#000000",',"}","line Relay[Derived]=segment(start:(0,3),end:(20,3))"],
  ["for i in range(min:1,max:3,step:1) carry sum:number=0 {"," const K:number=sum+i"," point P=coordinate(x:K,y:i)"," next sum=K","}"],
  ["for i in range(min:0,max:2,step:1) carry x:number=0 {"," const K:number=i*2"," for j in range(min:0,max:1,step:1) carry a:number=x {","  next a=K+a+j"," }"," next x=a","}","point Q=coordinate(x:x,y:0)"],
  ["for i in range(min:0,max:2,step:1) carry sum:number=0 {"," if(i>0) {","  const K:number=i*2","  point P=coordinate(x:K,y:i)"," } else {","  const V:number=7","  point Q=coordinate(x:V,y:i)"," }"," next sum=sum+i","}"],
  ["for i in range(min:1,max:3,step:1) {"," const K:number=i*2"," for j in range(min:0,max:K,step:1) {"," point P=coordinate(x:i,y:j)"," }","}"],
  ["point A=coordinate(x:99,y:0)","for i in range(min:1,max:3,step:1) carry prev:point=A {"," const Snapshot:point=prev"," point P=coordinate(x:i,y:2)"," point Q=from(source:Snapshot)"," next prev=P","}"],
  ["const seed:point[]=[(99,0)]","for i in range(min:0,max:2,step:1) carry a:point[]=seed carry b:point[]=seed {"," const mapped:point[]=for n in range(min:i*10,max:i*10,step:1) { coordinate(x:n,y:0) }"," next a=mapped"," next b=a","}","line Selected=segment(start:a[0],end:b[0])"],
  ["module M(dx:number,flip:boolean=false) {"," for i in range(min:1,max:2,step:1) {"," line L=segment(start:(dx+20*i,0),end:(dx+20*i,8))"," if (flip && i==2) {"," reverse L()"," }"," }","}","instance Off=M(dx:0)","instance On=M(dx:100,flip:true)"],
  ["const Values:number[]=[2,4,6]","for i in Values carry sum:number=0 {"," const K:number=sum+i"," point P=coordinate(x:K,y:i)"," next sum=K","}"],
  ["for i in range(min:1,max:3,step:1) {"," line L=segment(start:(i,0),end:(i,5))"," line Mirrored=mirrorCopy(axis1:(0,0),axis2:(0,10),baseLines:[L[i-1]])","}"],
  ["for i in range(min:0,max:2,step:1) {"," point P=coordinate(x:i,y:i)","}","module M(p:point) {"," point A=from(source:p)"," export { A }","}","instance One=M(p:P[1])"],
  ["const Yes:boolean=true","if(Yes){"," const K:number=2"," point Q=coordinate(x:K,y:1)","} else {"," const M:number=4"," point R=coordinate(x:M,y:2)","}"],
  ["record Sample(value:number)","const items:Sample[]=[Sample(value:7),Sample(value:23)]","for item in items carry count:number=0 {"," point Out=coordinate(x:item.value,y:2)"," next count=count+1","}"],
  ["const sides:choice(left,right)[]=[@left,@right]","for side in sides carry a:number[]=[0] {"," const selected:number[]=match side { @left => [11,12] @right => [21,22,23] }"," next a=selected","}","const Value:number=a[0]","point Q=coordinate(x:Value,y:1)"],
  ["for i in range(min:0,max:1,step:1) carry outer:number[]=[1] {"," for j in range(min:0,max:0,step:1) carry inner:number[]=outer {"," next inner=[2]"," }"," next outer=inner","}","const Value:number=outer[0]","point Q=coordinate(x:Value,y:1)"],
  ["const points:point[]=[(1,2),(3,4)]","const mapped:point[]=for item in points { coordinate(x:item#x+10,y:item#y) }","line Selected=segment(start:mapped[0],end:mapped[1])"],
  ["point Seed=coordinate(x:0,y:0)","const points:point[]=[(1,2)]","const mapped:point[]=for p in points { p }","for p in mapped carry last:point=Seed {"," next last=p","}","point Out=from(source:last)"],
  ["for i in range(min:0,max:2,step:1) {"," line L=segment(start:(i*100,0),end:(i*100+10,0))"," const saved:line=L[i]"," move L[1](from:(0,0),to:(0,10))"," line A=from(source:saved)"," line B=from(source:L[i])"," move L(from:(0,0),to:(0,20))","}"],
  ["point A=coordinate(x:0,y:0)","point B=coordinate(x:2,y:0)","const items:point?[]=[A,none,B]","for item in items {"," const selected:point=item ?? B"," point Mark=from(source:selected)","}"]
])("#3046 converts through verified dynamic frame receipts instead of whole TS geometry",async(...body)=>{
  const source=["nui 1","point Subject=coordinate(x:3,y:4)",...body].join("\n");
  const plan=planFor(source,"to-const");
  const spy=vi.spyOn(scheduleCensus,"verifyRuntimeScheduleCensus");
  const process=new RustEvaluationProcess(inject("rustStdioParityBinaryPath" as never) as unknown as string,{scheduleReceipt:true});
  try{
    expect(await proveGeometryConstConversion(plan,input=>process.request(input) as Promise<EvaluationPayload>,()=>true,
      (input,payload)=>verifyNativeEvaluationPayload(process,input,payload),
      (input,payload)=>verifiedNativeScheduleForPayload(process,input,payload)),body.join("\n")).toEqual({status:"proven"});
    expect(spy,body.join("\n")).not.toHaveBeenCalled();
  }finally{spy.mockRestore();process.dispose();}
});

it("#3046 replays the successful const conversion ledger through the genuine native schedule path",async()=>{
  const process=new RustEvaluationProcess(inject("rustStdioParityBinaryPath" as never) as unknown as string,{scheduleReceipt:needsNativeScheduleReceipt});
  const spy=vi.spyOn(scheduleCensus,"verifyRuntimeScheduleCensus");
  const failures:{index:number;direction:string;source:string;result:unknown;fallback:number}[]=[];
  try{
    let index=0;
    for(const plan of successfulNativeCandidates){
      spy.mockClear();
      const result=await runGeometryConstConversion(plan,input=>process.request(input) as Promise<EvaluationPayload>,()=>true,
        (input,payload)=>verifyNativeEvaluationPayload(process,input,payload),(input,payload)=>verifiedNativeScheduleForPayload(process,input,payload));
      if(result.status!=="proven"||spy.mock.calls.length)failures.push({index,direction:plan.direction,
        source:plan.before.spans.sourceMap.source,result,fallback:spy.mock.calls.length});
      index++;
    }
    expect(successfulNativeCandidates.size).toBeGreaterThan(60);
    expect(failures).toEqual([]);
  }finally{spy.mockRestore();process.dispose();}
},120_000);
