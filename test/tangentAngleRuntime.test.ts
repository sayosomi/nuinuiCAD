// @vitest-environment node
import { dirname, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, inject, it } from "vitest";
import { emptyDocument, queryDslCompletion, queryDslSignatureHelp } from "@nuinuicad/nui-language";
import { compileCanonicalText, regenerateCanonicalFromModel } from "@nuinuicad/nui-language/document";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { buildRecordImport } from "./issue1439Support";
import { evaluateWithRustFixture, evaluateWithRustOptions, fixtureFromSource, normalizeParityPayload, optionsFor } from "./evaluationParitySupport";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const parity = process.env.VITE_RUN_RUST_PARITY === "1";
const parityExecutionOptions = () => {
  const prebuiltBinaryPath = inject("rustFixtureParityBinaryPath");
  if (typeof prebuiltBinaryPath !== "string" || !isAbsolute(prebuiltBinaryPath)) {
    throw new Error("tangentAngleRuntime parity requires the provided absolute rustFixtureParityBinaryPath");
  }
  return { prebuiltBinaryPath };
};

const evaluate = (source: string) => {
  const fixture = fixtureFromSource("nui 1\n" + source, true);
  expect(fixture.compiled!.diagnostics).toEqual([]);
  const payload = evaluateElementsReferencePayload(fixture.elements, optionsFor(fixture));
  if (parity) expect(normalizeParityPayload(evaluateWithRustFixture(repoRoot, fixture, parityExecutionOptions()))).toEqual(normalizeParityPayload(payload));
  const result = evaluationPayloadToResult(payload);
  const point = (name: string) => Array.from(result.computedGeometry.values()).find(e => e.name === name);
  const scalar = (name: string) => {
    const binding = fixture.compiled!.doc.bindingAnalysis!.catalog.bindings.find(b => b.name === name)!;
    return result.computedScalarBindings?.get(binding.id);
  };
  return { result, point, scalar };
};

describe("tangentAngle on exact evaluated paths", () => {
  it("offers the named builtin and both typed arguments in Source", () => {
    for (const [normalizedSource, labels] of [
      ["nui 1\nconst d: number = tangentA", ["tangentAngle"]],
      ["nui 1\nconst d: number = tangentAngle(", ["path", "point"]]
    ] as const) {
      const source = { normalizedSource, sourceRevision: 1 };
      const result = queryDslCompletion({ source, position: normalizedSource.length });
      expect(result?.candidates.map(item => item.label)).toEqual(expect.arrayContaining(labels));
    }
    const normalizedSource = "nui 1\nconst d: number = tangentAngle(point: ";
    const help = queryDslSignatureHelp({ source: { normalizedSource, sourceRevision: 1 }, position: normalizedSource.length });
    expect(help?.signatures[0]).toMatchObject({ name:"tangentAngle", returnType:"number",
      parameters:[{name:"path",type:"path"},{name:"point",type:"point"}] });
    expect(help?.activeParameter).toBe(1);
  });
  it.each(["tangentAngle(L,P)", "tangentAngle(path:P,point:L)", "tangentAngle(path:L)"])(
    "rejects invalid Source operands: %s", call => {
      const source = `nui 1
line L = segment(start:(0,0),end:(10,0))
point P = coordinate(x:5,y:0)
const d: number = ${call}`;
      const compiled = compileCanonicalText(regenerateCanonicalFromModel(emptyDocument(),1), source,
        { stagedRootScalarReferenceRoles: true });
      expect(compiled.status).toBe("fatal");
    });
  it("reads a directed straight line at the start, interior and end, including a reversed stage", () => {
    const { result, point } = evaluate(`line L = segment(start:(0,0),end:(10,0))
point Mid = coordinate(x:5,y:0)
const First: number = tangentAngle(path:L,point:L#start)
const Interior: number = tangentAngle(point: Mid, path:L)
reverse L()
point Values = coordinate(x: First+Interior,y:tangentAngle(path:L,point:L#end))`);
    expect(result.errors).toEqual([]);
    expect(point("Values")).toMatchObject({ x:0,y:180 });
  }, 30000);
  it("uses only the directed sweep of an analytic arc", () => {
    const { result, point } = evaluate(`arc A = arc(center:(0,0),radius:10,start:0,end:180,direction:@counterclockwise)
point Top = coordinate(x:0,y:10)
const Before: number = tangentAngle(path:A,point:Top)
reverse A()
point Values = coordinate(x:Before,y:tangentAngle(path:A,point:Top))`);
    expect(result.errors).toEqual([]);
    expect(point("Values")).toMatchObject({ x:180,y:0 });
  });
  it("computes the derivative at an exact Bézier span, including the Extract wrapper", () => {
    const { result, point } = evaluate(`curve B = bezier(start:(0,0),startAngle:90,startLength:40,end:(100,0),endAngle:270,endLength:40)
extract Cut(source:B,parts:[Whole:start..end])
point Mid = coordinate(x:50,y:30)
point Values = coordinate(x:tangentAngle(path:Cut.Whole,point:Mid),y:tangentAngle(path:B,point:B#end))`);
    expect(result.errors).toEqual([]);
    expect(point("Values")).toMatchObject({ x:expect.closeTo(0,8), y:expect.closeTo(270,8) });
  });
  it("feeds a private Module Group scalar into downstream point construction", () => {
    const { result, point } = evaluate(`module Align(route:path, anchor:point) {
  namespace Draft {
    const direction: number = tangentAngle(path:route,point:anchor)
    point Tip = polar(from:anchor,angle:direction,distance:4)
  }
  export { Tip: Draft::Tip }
}
line Rail = segment(start:(0,0),end:(0,10))
point Notch = coordinate(x:0,y:3)
instance Placed = Align(route:Rail,anchor:Notch)
point Values = from(source:Placed.Tip)`);
    expect(result.errors).toEqual([]);
    expect(point("Values")).toMatchObject({ x:expect.closeTo(0,9), y:expect.closeTo(7,9) });
  });
  it("can drive rotation through a normal typed binding", () => {
    const { result, point } = evaluate(`line Rail = segment(start:(0,0),end:(0,10))
point Notch = coordinate(x:0,y:4)
line Base = segment(start:(0,0),end:(8,0))
const direction: number = tangentAngle(path:Rail,point:Notch)
transformCopy Placed(startPoint:(0,0),angleDeg:direction,parts:[Outline:Base])
point Values = from(source:Placed.Outline#end)`);
    expect(result.errors).toEqual([]);
    expect(point("Values")).toMatchObject({ x:expect.closeTo(0,9), y:expect.closeTo(8,9) });
  });
  it("reads the saved Module's public Extract and notch through an exact Group scope", async () => {
    const source = `nui 1
import "./face.nui" as faceLib
export module Ear() {
  instance FaceRef = faceLib::Face()
  namespace Draft {
    const direction: number = tangentAngle(path:FaceRef.Edge,point:FaceRef.Notch)
    point Tip = polar(from:FaceRef.Notch,angle:direction,distance:4)
    line Guide = segment(start:(0,0),end:(6,0))
    transformCopy Rotated(startPoint:(0,0),angleDeg:direction,parts:[Outline:Guide])
    point RotatedEnd = from(source:Rotated.Outline#end)
  }
  export { Tip: Draft::Tip, RotatedEnd:Draft::RotatedEnd }
}
instance E = Ear()
point Values = from(source:E.Tip)
point Turned = from(source:E.RotatedEnd)
`;
    const saved = `nui 1
export module Face() {
  namespace EdgeSource {
    namespace Details {
      line Rail = segment(start:(1,0),end:(1,10))
      point Notch = onLine(from:Rail#start,distance:3)
      extract Cut(source:Rail,parts:[Outer:start..end])
    }
  }
  export { Edge: EdgeSource::Details::Cut.Outer, Notch: EdgeSource::Details::Notch }
}
`;
    const { graph, compiled, errors } = await buildRecordImport(source, { "face.nui": saved }, undefined, true);
    expect(graph.valid, JSON.stringify([...graph.nodes.values()].flatMap(node => node.sourceDiagnostics))).toBe(true);
    expect(errors).toEqual([]);
    const elements = compiled.document!.elements;
    const options = buildEvaluationOptions({ compiledDocument: compiled });
    const payload = evaluateElementsReferencePayload(elements, options);
    if (parity) expect(normalizeParityPayload(evaluateWithRustOptions(repoRoot, elements, options, parityExecutionOptions()))).toEqual(normalizeParityPayload(payload));
    const result = evaluationPayloadToResult(payload);
    expect(result.errors).toEqual([]);
    expect(Array.from(result.computedGeometry.values()).find(e => e.name === "Values"))
      .toMatchObject({ x:expect.closeTo(1,9), y:expect.closeTo(7,9) });
    expect(Array.from(result.computedGeometry.values()).find(e => e.name === "Turned"))
      .toMatchObject({ x:expect.closeTo(0,9), y:expect.closeTo(6,9) });
  });
  it.each(["", "reverse L()"])("rejects points past a large arc endpoint in either direction (%s)", reversal => {
    const { scalar } = evaluate(`arc L = arc(center:(0,0),radius:5000000,start:0,end:90,direction:@counterclockwise)
point Outside = coordinate(x:-0.005,y:5000000)
${reversal}
const S: number = tangentAngle(path:L,point:Outside)
point Values = coordinate(x:S,y:0)`);
    expect(scalar("S")).toMatchObject({status:"error",issueCode:"evaluation-tangent-angle-off-source"});
  });
  it("rejects an exactly stationary cubic at a nonbinary parameter", () => {
    const { scalar } = evaluate(`curve L = bezier(start:(-8,1000),startAngle:0,startLength:20,end:(27,1000),endAngle:0,endLength:45)
point Station = coordinate(x:0,y:1000)
const S: number = tangentAngle(path:L,point:Station)
point Values = coordinate(x:S,y:0)`);
    expect(scalar("S")).toMatchObject({status:"error",issueCode:"evaluation-tangent-angle-unsupported-stationary"});
  });
  it.each([0, 100])("requires an exact stationary point rather than selecting a roundoff direction (translation %s)", y => {
    const { scalar } = evaluate(`curve L = bezier(start:(-1,${y}),startAngle:0,startLength:2,end:(1,${y}),endAngle:0,endLength:2)
point Mid = coordinate(x:0,y:${y})
const S: number = tangentAngle(path:L,point:Mid)
point Values = coordinate(x:S,y:0)`);
    // Near zero, the tiny evaluated end-control Y displacement is retained,
    // so the query is not exactly on the curve; at 100 it rounds to 100.
    expect(scalar("S")).toMatchObject(y === 0
      ? { status:"error", issueCode:"evaluation-tangent-angle-unsupported-stationary" }
      : { status:"ok", value:{kind:"number",value:0} });
  });
  it.each([
    ["line L = segment(start:(0,0),end:(10,0))", "(20,0)", "off-source"],
    ["arc L = arc(center:(0,0),radius:10,start:0,end:90,direction:@counterclockwise)", "(-10,0)", "off-source"],
    ["line L = segment(start:(0,0),end:(0,0))", "(0,0)", "invalid-source"],
    ["arc L = arc(center:(0,0),radius:10,start:0,end:360,direction:@counterclockwise)", "L#start", "ambiguous-station"],
    ["line L = polyline(points:[(0,0),(5,0),(5,5)],closed:false)", "(5,0)", "ambiguous-direction"],
    ["curve L = bezier(start:(0,0),startAngle:0,startLength:0.000000000000001,end:(8,5),endAngle:90,endLength:2)", "L#start", "unsupported-stationary"]
  ])("keeps errors specific for %s at %s", (path, anchor, reason) => {
    const coordinate = /^\((-?\d+),(-?\d+)\)$/.exec(anchor);
    const { scalar } = evaluate(`${path}
${coordinate ? `point TestPoint = coordinate(x:${coordinate[1]}, y:${coordinate[2]})` : ""}
const Measured: number = tangentAngle(path:L,point:${coordinate ? "TestPoint" : anchor})
point Dependent = coordinate(x:Measured,y:0)`);
    expect(scalar("Measured")).toMatchObject({ status:"error", issueCode:`evaluation-tangent-angle-${reason}` });
  });
});
