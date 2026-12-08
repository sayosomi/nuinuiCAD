// @vitest-environment node
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import {
  compileDslDocument, parseDslSnapshot, verifyGeometryConstConversionSemantics,
  type GeometryConstConversionDirection
} from "@nuinuicad/nui-language";
import { proveGeometryConstConversion } from "../src/geometry/geometryConstConversionProof";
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

describe("geometry/const conversion through production Rust", () => {
  it.each([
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
  ])("checks the %s ⇄ %s pair for %s", async (category, type, call, consumer) => {
    const drawable = fixture(`${category} Subject = ${call}`, consumer);
    const forward = planFor(drawable, "to-const");
    expect(forward.proposedSource).toBe(fixture(`const Subject: ${type} = ${call}`, consumer));
    expect(await proveGeometryConstConversion(forward, rust.evaluateInput, () => true)).toEqual({ status: "proven" });
    const backward = verifyGeometryConstConversionSemantics(
      { normalizedSource: forward.proposedSource, sourceRevision: 2 },
      forward.candidate, forward.proposedSource.indexOf("Subject"), "to-drawable"
    );
    expect(backward.status).toBe("candidate");
    if (backward.status !== "candidate") return;
    expect(backward.change.proposedSource).toBe(drawable);
    expect(await proveGeometryConstConversion(backward.change, rust.evaluateInput, () => true)).toEqual({ status: "proven" });
  });

  it("proves the mandatory B1 round trip without changing published diagnostics", async () => {
    const source = [
      "nui 1", "const broken: number = missing", "point Subject = coordinate(x: 3, y: 4)",
      "line Edge = segment(start: (0, 0), end: Subject)"
    ].join("\n");
    const plan = planFor(source, "to-const");
    expect(plan.candidate.bindingIssueDiagnostics).toMatchObject([{
      code: "undefined-binding", bindingId: "binding:rust1624:1", physicalSpan: { segments: [{from: 29, to: 36}] }
    }]);
    expect(await proveGeometryConstConversion(plan, rust.evaluateInput, () => true)).toEqual({ status: "proven" });
    const reverse = planFor(plan.proposedSource, "to-drawable");
    expect(reverse.proposedSource).toBe(source);
    expect(await proveGeometryConstConversion(reverse, rust.evaluateInput, () => true)).toEqual({ status: "proven" });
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
