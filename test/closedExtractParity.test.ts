import { expect, it } from "vitest";
import { createRustStdioParityClient, fixtureFromSource, optionsFor } from "./evaluationParitySupport";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import { buildOutputPlan } from "../src/output/outputCore";

const source = `nui 1
layer Finish
style Fabric {
  fill: #E8A0BF,
}
namespace Motif {
  curve Outline = bezier(start: (0,0), startAngle: 90, startLength: 10, intermediates: [knot(point: (10,0), angle: 270, incoming: 10, outgoing: 10)], end: (0,0), endAngle: 90, endLength: 10)
  line Guide = segment(start: (5,-20), end: (5,20))
  point A = intersection(line1: Outline, line2: Guide, index: 0)
  point B = intersection(line1: Outline, line2: Guide, index: 1)
  extract Sides(source: Outline, parts: [RightSide: A..B, LeftSide: B..A, ReversePart: A..B])
  reverse Sides.ReversePart()
  reverse Outline()
  extract Backward(source: Outline, parts: [ReversedSource: A..B])
  line Chord = segment(start: B, end: A)
  line Fill[Fabric] in Finish = join(paths: [Sides.RightSide, Chord], closed: true)
}
group MotifSet = Motif::*
layout Sheet {
  place MotifSet(at: (10,20))
}
print Pattern(layout: Sheet, layers: [Finish], paper: a4, overlap: 0)
svg Vector(layout: Sheet, layers: [Finish], margin: 0)`;

const at = (x: number, y: number) => ({ x: expect.closeTo(x, 8), y: expect.closeTo(y, 8) });

it("#2266 preserves a closed authored Bezier's complementary directed intervals and output plans in both engines", async () => {
  const fixture = fixtureFromSource(source, true);
  const doc = fixture.compiled!.doc;
  const options = optionsFor(fixture);
  const rust = createRustStdioParityClient(process.cwd());
  try {
    for (const payload of [evaluateElementsReferencePayload(fixture.elements, options),
      await rust.evaluate(fixture.elements, options)]) {
      const evaluation = evaluationPayloadToResult(payload);
      const geometry = (name: string) => [...evaluation.computedGeometry.values()].find(item => item.name === name);
      expect(doc.diagnostics).toEqual([]);
      expect(evaluation.errors).toEqual([]);
      expect(evaluation.geometryValueErrors).toEqual([]);
      expect(geometry("A")).toMatchObject({ kind: "point", ...at(5, 7.5) });
      expect(geometry("B")).toMatchObject({ kind: "point", ...at(5, -7.5) });

      // Each full cubic has exact speed 30(1 - 2t + 2t²) and length 20.
      // Each cut is at t=1/2; paired half cubics give length 20 per side.
      const right = geometry("RightSide"), left = geometry("LeftSide");
      expect(right).toMatchObject({ kind: "joinedPath", closed: false, start: at(5, 7.5), end: at(5, -7.5),
        segments: [
          { kind: "bezier", start: at(5, 7.5), control1: at(7.5, 7.5), control2: at(10, 5), end: at(10, 0) },
          { kind: "bezier", start: at(10, 0), control1: at(10, -5), control2: at(7.5, -7.5), end: at(5, -7.5) }
        ] });
      expect(left).toMatchObject({ kind: "joinedPath", closed: false, start: at(5, -7.5), end: at(5, 7.5),
        segments: [
          { kind: "bezier", start: at(5, -7.5), control1: at(2.5, -7.5), control2: at(0, -5), end: at(0, 0) },
          { kind: "bezier", start: at(0, 0), control1: at(0, 5), control2: at(2.5, 7.5), end: at(5, 7.5) }
        ] });
      if (right?.kind !== "joinedPath" || left?.kind !== "joinedPath") throw new Error("missing extracted intervals");
      expect(Math.abs(right.length - 20)).toBeLessThan(0.01);
      expect(Math.abs(left.length - 20)).toBeLessThan(0.01);
      expect(geometry("ReversePart")).toMatchObject({ start: at(5, -7.5), end: at(5, 7.5), segments: [
        { kind: "bezier", end: at(10, 0) }, { kind: "bezier", end: at(5, 7.5) }
      ] });
      expect(geometry("ReversedSource")).toMatchObject({ start: at(5, 7.5), end: at(5, -7.5), segments: [
        { kind: "bezier", end: at(0, 0) }, { kind: "bezier", end: at(5, -7.5) }
      ] });
      expect(geometry("Fill")).toMatchObject({ kind: "joinedPath", closed: true, segments: [
        { kind: "bezier" }, { kind: "bezier" }, { kind: "line", length: 15 }
      ] });
      for (const output of [doc.document.printOutputs[0]!, doc.document.svgOutputs[0]!]) {
        const plan = buildOutputPlan({ compiledDocument: doc, output, evaluation });
        expect(plan.drawables).toMatchObject([{ name: "Fill", fill: { colorHex: expect.stringMatching(/^#e8a0bf$/i) } }]);
        expect(plan.rustPayload.drawables.map(drawable => drawable.name)).toEqual(["Fill"]);
      }
    }
  } finally {
    await rust.dispose();
  }
}, 120000);

it.each([
  { radius: 10_000_000, start: 0 },
  { radius: 10, start: 36_000_000_000 },
])("#2266 extracts an authored full circle with rounded endpoints ($radius, $start)", async ({ radius, start }) => {
  const fixture = fixtureFromSource(`nui 1
arc Ring = arc(center: (0, 0), radius: ${radius}, start: ${start}, end: ${start + 360})
point Q = coordinate(x: 0, y: ${radius})
extract Sections(source: Ring, parts: [Quarter: start..Q, Rest: Q..end, Same: start..end])`, true);
  expect(fixture.compiled!.doc.diagnostics).toEqual([]);
  const options = optionsFor(fixture);
  const rust = createRustStdioParityClient(process.cwd());
  try {
    const results = [
      evaluateElementsReferencePayload(fixture.elements, options),
      await rust.evaluate(fixture.elements, options)
    ].map(payload => evaluationPayloadToResult(payload));
    for (const [index, evaluated] of results.entries()) {
      const geometry = (name: string) => [...evaluated.computedGeometry.values()].find(item => item.name === name);
      const circle = geometry("Ring");
      if (circle?.kind !== "arcLine") throw new Error("expected the source full arc");
      expect(circle.sweepAngleDeg).toBe(360);
      expect(Math.hypot(circle.end.x - circle.start.x, circle.end.y - circle.start.y)).toBeGreaterThan(1e-9);
      const errors = evaluated.geometryValueErrors?.map(error => error.extract?.code);
      expect.soft(errors, index === 0 ? "TypeScript errors" : "Rust errors").toEqual(["zero-interval"]);
      for (const [name, sweep] of [["Quarter", 90], ["Rest", 270]] as const) {
        expect.soft(geometry(name), name).toMatchObject({
          kind: "joinedPath", closed: false, length: expect.closeTo(radius * sweep * Math.PI / 180, 6),
          segments: [{ kind: "arc", radius, sweepAngleDeg: sweep }],
        });
      }
      expect(geometry("Same")).toBeUndefined();
    }
  } finally {
    await rust.dispose();
  }
}, 120000);

it("#2266 treats an authored full-circle endpoint point and the sentinel as one station", async () => {
  const polar = (angle: number) => {
    const radians = angle * Math.PI / 180;
    return `x: ${10 * Math.cos(radians)}, y: ${10 * Math.sin(radians)}`;
  };
  const fixture = fixtureFromSource(`nui 1
arc Ring = arc(center: (0, 0), radius: 10, start: 10000000045, end: 10000000405)
point E = from(source: Ring#end)
point Q = coordinate(${polar(55)})
point Near = coordinate(${polar(325.002)})
extract Sections(source: Ring, parts: [A: E..Q, B: Q..E, C: end..Q, D: Q..end, NearPart: Near..Q, Same: E..end])`, true);
  expect(fixture.compiled!.doc.diagnostics).toEqual([]);
  const options = optionsFor(fixture);
  const rust = createRustStdioParityClient(process.cwd());
  try {
    const results = [
      evaluateElementsReferencePayload(fixture.elements, options),
      await rust.evaluate(fixture.elements, options)
    ];
    for (const [index, payload] of results.entries()) {
      const evaluated = evaluationPayloadToResult(payload);
      const geometry = (name: string) => [...evaluated.computedGeometry.values()].find(item => item.name === name);
      const arc = geometry("Ring");
      const endpoint = geometry("E");
      if (arc?.kind !== "arcLine" || endpoint?.kind !== "point") throw new Error("missing source arc or endpoint");
      expect(arc.sweepAngleDeg).toBe(360);
      expect(Math.hypot(arc.start.x - endpoint.x, arc.start.y - endpoint.y)).toBeGreaterThan(1e-9);
      expect(endpoint).toMatchObject({ x: arc.end.x, y: arc.end.y });
      const engine = index === 0 ? "TypeScript" : "Rust";
      expect.soft(evaluated.geometryValueErrors?.map(error => error.extract?.code), engine).toEqual(["zero-interval"]);
      for (const [name, sweep] of [["A", 90], ["B", 270], ["C", 90], ["D", 270], ["NearPart", 89.998]] as const) {
        expect.soft(geometry(name), `${engine} ${name}`).toMatchObject({
          kind: "joinedPath", closed: false, length: expect.closeTo(10 * sweep * Math.PI / 180, 5),
          segments: [{ kind: "arc", radius: 10, sweepAngleDeg: expect.closeTo(sweep, 5) }]
        });
      }
      expect(geometry("Same")).toBeUndefined();
    }
  } finally {
    await rust.dispose();
  }
}, 120000);


it("#2389 uses direct endpoints on a closed path without reversing the wrapped interval", async () => {
  const fixture = fixtureFromSource([
    "nui 1", "line Box = polyline(points: [(0,0),(10,0),(10,10),(0,10)], closed: true)",
    "line Guide = segment(start: (5,0), end: (10,5))",
    "extract E(source: Box, parts: [short: Guide#start..Guide#end, wrapped: Guide#end..Guide#start, zero: Guide#start..Guide#start])"
  ].join("\n"), true);
  expect(fixture.compiled!.doc.diagnostics).toEqual([]);
  const options = optionsFor(fixture);
  const rust = createRustStdioParityClient(process.cwd());
  try {
    for (const payload of [evaluateElementsReferencePayload(fixture.elements, options), await rust.evaluate(fixture.elements, options)]) {
      const result = evaluationPayloadToResult(payload);
      const get = (name: string) => [...result.computedGeometry.values()].find(value => value.name === name);
      expect(get("short")).toMatchObject({
        kind: "joinedPath", start: { x: 5, y: 0 }, end: { x: 10, y: 5 }, length: 10,
        segments: [{ end: { x: 10, y: 0 } }, { end: { x: 10, y: 5 } }]
      });
      expect(get("wrapped")).toMatchObject({
        kind: "joinedPath", start: { x: 10, y: 5 }, end: { x: 5, y: 0 }, length: 30,
        segments: [{ end: { x: 10, y: 10 } }, { end: { x: 0, y: 10 } }, { end: { x: 0, y: 0 } }, { end: { x: 5, y: 0 } }]
      });
      expect(get("zero")).toBeUndefined();
      expect(result.geometryValueErrors?.map(error => error.extract?.code)).toEqual(["zero-interval"]);
    }
  } finally {
    await rust.dispose();
  }
}, 120_000);
