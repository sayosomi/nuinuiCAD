// @vitest-environment node
import { readFileSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, inject, it } from "vitest";
import { compileCanonicalText, regenerateCanonicalFromModel } from "@nuinuicad/nui-language/document";
import { emptyDocument, queryDslSignatureHelp, queryDslCompletion } from "@nuinuicad/nui-language";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import { evaluateWithRustFixture, fixtureFromSource, normalizeParityPayload, optionsFor } from "./evaluationParitySupport";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const parity = import.meta.env.VITE_RUN_RUST_PARITY === "1";
const run = (source: string, stagedRootScalarReferenceRoles: true = true, runtimeDisabled?: string) => {
  const fixture = fixtureFromSource(source.startsWith("nui 1") ? source : `nui 1\n${source}`, stagedRootScalarReferenceRoles);
  expect(fixture.compiled!.diagnostics).toEqual([]);
  // Internal wire regression only: the public authored gate is retired.
  if (runtimeDisabled) fixture.elements = fixture.elements.map(element =>
    element.name === runtimeDisabled ? { ...element, activity: "disabled", enabled: false } : element
  );
  const payload = evaluateElementsReferencePayload(fixture.elements, optionsFor(fixture));
  if (parity) {
    const prebuiltBinaryPath = inject("rustFixtureParityBinaryPath");
    if (typeof prebuiltBinaryPath !== "string" || !isAbsolute(prebuiltBinaryPath)) {
      throw new Error("pathDistanceRuntime parity requires the provided absolute rustFixtureParityBinaryPath");
    }
    expect(normalizeParityPayload(evaluateWithRustFixture(repoRoot, fixture, { prebuiltBinaryPath }))).toEqual(normalizeParityPayload(payload));
  }
  const result = evaluationPayloadToResult(payload);
  const named = (name: string) => result.computedGeometry.get(fixture.elements.find(e => e.name === name)!.id);
  const scalar = (name: string) => {
    const binding = fixture.compiled!.doc.bindingAnalysis!.catalog.bindings.find(b => b.name === name)!;
    return result.computedScalarBindings?.get(binding.id);
  };
  return { fixture, result, named, scalar };
};

describe("pathDistance through canonical compilation and production evaluation", () => {
  it("existing pure-point measurement operands work in construction arguments", () => {
    const { result, named } = run(`const B: point = coordinate(x:20,y:0)
const C: point = coordinate(x:70,y:0)
point Control = coordinate(x:distance(B,C), y:0)`);
    expect(result.errors).toEqual([]);
    expect(named("Control")).toMatchObject({ x:50 });
  }, 30000);

  it("existing typed-point collection operands retain their numeric selector", () => {
    const { result, named } = run(`point B = coordinate(x:20,y:0)
point C = coordinate(x:70,y:0)
const points: point[] = [B,C]
const pick: number = 1
const d: number = distance(points[0],points[pick])
point Control = coordinate(x:d,y:0)`);
    expect(result.errors).toEqual([]);
    expect(named("Control")).toMatchObject({ x:50 });
  }, 30000);

  it("#2685 resolves the same authored Bezier endpoint in pathDistance and Extract", () => {
    const { result, named, scalar } = run(`curve L = bezier(start:(0,0),startAngle:90,startLength:40,end:(100,0),endAngle:270,endLength:40)
point P = from(source: L#end)
const station: number = pathDistance(path:L, point1:P, point2:P)
extract Cut(source:L, parts:[Whole:start..P])`);
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors).toEqual([]);
    expect(scalar("station")).toEqual({ status: "ok", type: { kind: "number" }, value: { kind: "number", value: 0 } });
    expect(named("Whole")).toMatchObject({ kind: "joinedPath", start: { x: 0, y: 0 }, end: { x: 100, y: 0 } });
  }, 30000);

  it("existing joined Bezier metadata retains its segment identity", () => {
    const { result } = run(`line L = segment(start:(-10,0), end:(0,0))
arc A = arc(center:(0,10), radius:10, start:270, end:360, direction:@counterclockwise)
curve B = bezier(start:(10,10), startAngle:0, startLength:3, end:(20,10), endAngle:0, endLength:3)
line Mixed = join(paths:[L,A,B], closed:false)`);
    expect(result.errors).toEqual([]);
  }, 30000);

  it("existing pure Bezier endpoints resolve to typed point operands", () => {
    const { result, named } = run(`const C: path = bezier(start:(0,0), startAngle:90, startLength:40, end:(100,0), endAngle:270, endLength:40)
const chord: number = distance(C#start,C#end)
point Control = coordinate(x:chord,y:0)`);
    expect(result.errors).toEqual([]);
    expect(named("Control")).toMatchObject({ x:100 });
  }, 30000);

  it("accepts unique pure Bezier points and coordinate collections with dynamic selectors", () => {
    const { result, named } = run(`const C: path = bezier(start:(0,0), startAngle:90, startLength:40, end:(100,0), endAngle:270, endLength:40)
const points: point[] = [(15.625,22.5),(84.375,22.5)]
const index: number = 1
const d: number = pathDistance(point2:points[index], point1:points[0], path:C)
point Result = coordinate(x:d,y:pathDistance(path:C, point1:C#start, point2:C#start))`);
    expect(result.errors).toEqual([]);
    expect(named("Result")).toMatchObject({ x:expect.closeTo(71.03548120464426,1), y:0 });
  }, 30000);

  it("measures the 50 mm interval in either order and canonicalizes named arguments", () => {
    const { result, named } = run(`line A = segment(start: (0,0), end: (100,0))
point B = coordinate(x:20, y:0)
point C = coordinate(x:70, y:0)
const d: number = pathDistance(path: A, point1: B, point2: C)
point Result = coordinate(x: d, y: pathDistance(point2: B, path: A, point1: C))`);
    expect(result.errors).toEqual([]);
    expect(named("Result")).toMatchObject({ x:50, y:50 });
  }, 30000);

  it.each([
    [90, "counterclockwise", 5 * Math.PI], [270, "counterclockwise", 15 * Math.PI],
    [90, "clockwise", 15 * Math.PI], [270, "clockwise", 5 * Math.PI]
  ])("measures the analytic %s° arc in direction %s", (end, direction, length) => {
    const { result, named } = run(`arc A = arc(center: (0,0), radius:10, start:0, end:${end}, direction:@${direction})
const d: number = pathDistance(path:A, point1:A#start, point2:A#end)
reverse A()
point Result = coordinate(x:d, y:pathDistance(path:A, point1:A#start, point2:A#end))`);
    expect(result.errors).toEqual([]);
    expect(named("Result")).toMatchObject({ x:expect.closeTo(length, 9), y:expect.closeTo(length, 9) });
    expect(length).not.toBeCloseTo(Math.sqrt(200), 5);
  }, 30000);

  it("resolves interior arc points by coordinates", () => {
    const { named, result } = run(`arc A = arc(center:(0,0), radius:10, start:0, end:270, direction:@counterclockwise)
point B = coordinate(x:0, y:10)
point C = coordinate(x:-10, y:0)
point Result = coordinate(x:pathDistance(path:A, point1:B, point2:C), y:0)`);
    expect(result.errors).toEqual([]);
    expect(named("Result")).toMatchObject({ x:expect.closeTo(5*Math.PI, 9) });
  }, 30000);

  it("takes the shorter closed route and collapses the seam and adjacent corners", () => {
    const { result, named } = run(`line A = polyline(points:[(0,0),(30,0),(30,20),(0,20)], closed:true)
point B = coordinate(x:30, y:0)
point C = coordinate(x:0, y:0)
point D = coordinate(x:0, y:20)
point Result = coordinate(x:pathDistance(path:A, point1:B, point2:C), y:pathDistance(path:A, point1:C, point2:B))
point Seam = coordinate(x:pathDistance(path:A, point1:A#start, point2:A#end), y:pathDistance(path:A, point1:B, point2:B))
point Half = coordinate(x:pathDistance(path:A, point1:B, point2:D), y:0)`);
    expect(result.errors).toEqual([]);
    expect(named("Result")).toMatchObject({ x:30, y:30 });
    expect(named("Seam")).toMatchObject({ x:0, y:0 });
    expect(named("Half")).toMatchObject({ x:50 });
  }, 30000);

  it("supports a closed full circle and a closed joined path", () => {
    const { result, named } = run(`arc Circle = arc(center:(0,0), radius:10, start:0, end:360, direction:@counterclockwise)
point Top = coordinate(x:0, y:10)
point Result = coordinate(x:pathDistance(path:Circle, point1:Circle#start, point2:Top), y:pathDistance(path:Circle, point1:Circle#start, point2:Circle#end))
line First = segment(start:(0,0), end:(30,0))
line Rest = polyline(points:[(30,0),(30,20),(0,20),(0,0)], closed:false)
line Loop = join(paths:[First,Rest], closed:true)
point Joined = coordinate(x:pathDistance(path:Loop, point1:First#end, point2:Rest#end), y:0)`);
    expect(result.errors).toEqual([]);
    expect(named("Result")).toMatchObject({ x:expect.closeTo(5*Math.PI, 9), y:0 });
    expect(named("Joined")).toMatchObject({ x:30 });
  }, 30000);

  it("measures a nonuniform Bezier interior interval against independent Simpson integration", () => {
    // Controls (0,0),(0,40),(100,40),(100,0); endpoints at t=.25 and .75.
    const n = 10000, from = .25, h = .5/n;
    const speed = (t: number) => Math.hypot(600*t*(1-t), 120*(1-2*t));
    let integral = speed(from) + speed(.75);
    for (let i=1;i<n;i++) integral += (i%2 ? 4 : 2)*speed(from+i*h);
    integral *= h/3;
    const { result, named } = run(`curve A = bezier(start:(0,0), startAngle:90, startLength:40, end:(100,0), endAngle:270, endLength:40)
point B = coordinate(x:15.625, y:22.5)
point C = coordinate(x:84.375, y:22.5)
point Result = coordinate(x:pathDistance(path:A, point1:B, point2:C), y:pathDistance(path:A, point1:C, point2:B))`);
    expect(result.errors).toEqual([]);
    const g = named("Result"); if (g?.kind !== "point") throw new Error("missing result");
    // Existing cubic rule: 32 chords on the exact subcubic, independent of Canvas.
    expect(Math.abs(g.x-integral)).toBeLessThan(.02);
    expect(g.y).toBeCloseTo(g.x, 10);
    expect(g.x).toBeGreaterThan(68.75);
  }, 30000);

  it("measures multiple Bezier segments at their knot and mixed line/arc/Bezier joins", () => {
    const { result, named } = run(`point Mid = coordinate(x:40, y:30)
curve Wave = bezier(start:(0,0), startAngle:30, startLength:25, end:(100,0), endAngle:300, endLength:20, intermediates:[knot(point:Mid, angle:0, incoming:15, outgoing:15)])
const left: number = pathDistance(path:Wave, point1:Wave#start, point2:Mid)
const right: number = pathDistance(path:Wave, point1:Mid, point2:Wave#end)
point Knot = coordinate(x:left + right, y:Wave#length)
line L = segment(start:(-10,0), end:(0,0))
arc A = arc(center:(0,10), radius:10, start:270, end:360, direction:@counterclockwise)
curve B = bezier(start:(10,10), startAngle:0, startLength:3, end:(20,10), endAngle:0, endLength:3)
line Mixed = join(paths:[L,A,B], closed:false)
point Result = coordinate(x:pathDistance(path:Mixed, point1:L#start, point2:B#end), y:pathDistance(path:Mixed, point1:L#end, point2:A#end))`);
    expect(result.errors).toEqual([]);
    const knot = named("Knot"); if (knot?.kind !== "point") throw new Error("missing knot");
    expect(knot.x).toBeCloseTo(knot.y, 9);
    expect(named("Result")).toMatchObject({ x:expect.closeTo(20+5*Math.PI, 8), y:expect.closeTo(5*Math.PI, 8) });
  }, 30000);

  it("retains move/reverse/extract/offset prefixes and supports extended lines", () => {
    const { result, named } = run(`line L = segment(start:(0,0), end:(100,0))
const frozen: path = L
point B = coordinate(x:20, y:0)
point C = coordinate(x:70, y:0)
const before: number = pathDistance(path:L, point1:B, point2:C)
move L(from:(0,0), to:(0,10))
reverse L()
const after: number = pathDistance(path:L, point1:L#start, point2:L#end)
line O = offset(sources:[L], distance:5)
extract E(source:frozen, parts:[part:B..C])
point Result = coordinate(x:before, y:after)
point Derived = coordinate(x:pathDistance(path:O, point1:O#start, point2:O#end), y:pathDistance(path:E.part, point1:E.part#start, point2:E.part#end))
extend L#end(to:(-20,10))
point Extended = coordinate(x:pathDistance(path:L, point1:L#start, point2:L#end), y:pathDistance(path:frozen, point1:B, point2:C))`);
    expect(result.errors).toEqual([]);
    expect(named("Result")).toMatchObject({ x:50, y:100 });
    expect(named("Derived")).toMatchObject({ x:100, y:50 });
    expect(named("Extended")).toMatchObject({ x:120, y:50 });
  }, 30000);

  it("accepts onLine/intersection origins, forward dependencies, Module and collection values", () => {
    const { result, named } = run(`point Result = coordinate(x:measured, y:One.d)
module Measure(p:path, a:point, b:point) {
  const d: number = pathDistance(point2:b, path:p, point1:a)
  export { d: d }
}
line L = segment(start:(0,0), end:(100,0))
point B = onLine(from:L, distance:20)
line V = segment(start:(70,-10), end:(70,10))
point C = intersection(line1:L, line2:V)
const points: point[] = [B,C]
const paths: path[] = [L]
const measured: number = pathDistance(path:paths[0], point1:points[0], point2:points[1])
instance One = Measure(p:L, a:B, b:C)`);
    expect(result.errors).toEqual([]);
    expect(named("Result")).toMatchObject({ x:50, y:50 });
  }, 30000);

  it.each([["point1",20,5,70,0],["point2",20,0,70,5]])("identifies off-path %s and keeps a valid control", (boundary,bx,by,cx,cy) => {
    const { scalar, named } = run(`line L = segment(start:(0,0), end:(100,0))
const B: point = coordinate(x:${bx}, y:${by})
const C: point = coordinate(x:${cx}, y:${cy})
const bad: number = pathDistance(path:L, point1:B, point2:C)
point Control = coordinate(x:pathDistance(path:L, point1:L#start, point2:L#end), y:0)`);
    expect(scalar("bad")).toMatchObject({ status:"error", issueCode:`evaluation-path-distance-off-source-${boundary}` });
    expect(named("Control")).toMatchObject({ x:100 });
  }, 30000);

  it.each([
    ["[(0,0),(10,10),(0,10),(10,0)]",5,5], ["[(0,0),(10,0),(0,0)]",5,0]
  ])("rejects ambiguous crossings/backtracking even with identical input points", (points,x,y) => {
    const { scalar } = run(`line L = polyline(points:${points}, closed:false)
point P = coordinate(x:${x}, y:${y})
const bad: number = pathDistance(path:L, point1:P, point2:P)`);
    expect(scalar("bad")).toMatchObject({ status:"error", issueCode:"evaluation-path-distance-ambiguous-station-point1" });
  }, 30000);

  it("rejects degenerate paths", () => {
    const { scalar } = run(`line L = segment(start:(0,0), end:(0,0))
point P = coordinate(x:0,y:0)
const bad: number = pathDistance(path:L, point1:P, point2:P)`);
    expect(scalar("bad")).toMatchObject({ status:"error", issueCode:"evaluation-path-distance-invalid-source" });
  }, 30000);

  it("keeps typed collection arguments scoped to each Module instance", () => {
    const { result, named } = run(`module Measure(p:path, points:point[], pick:number) {
  const d: number = pathDistance(point2:points[pick], path:p, point1:points[0])
  export { d: d }
}
line L = segment(start:(0,0),end:(100,0))
const points: point[] = [(20,0),(70,0),(80,0)]
instance One = Measure(p:L, points:points, pick:1)
instance Two = Measure(p:L, points:points, pick:2)
point Result = coordinate(x:One.d,y:Two.d)`);
    expect(result.errors).toEqual([]);
    expect(named("Result")).toMatchObject({ x:50, y:60 });
  }, 30000);

  it("rejects a repeated cubic station and keeps ordinary unique endpoints", () => {
    const { scalar, named } = run(`const Loop: path = bezier(start:(0,0), startAngle:0, startLength:10, end:(0,0), endAngle:0, endLength:10)
point P = coordinate(x:0,y:0)
const bad: number = pathDistance(path:Loop,point1:P,point2:P)
line L = segment(start:(0,10),end:(100,10))
point Control = coordinate(x:pathDistance(path:L,point1:L#start,point2:L#start),y:pathDistance(path:L,point1:L#start,point2:L#end))`);
    expect(scalar("bad")).toMatchObject({status:"error",issueCode:"evaluation-path-distance-ambiguous-station-point1"});
    expect(named("Control")).toMatchObject({x:0,y:100});
  }, 30000);

  it.each(["L", "P"])("rejects a %s operand outside its inactive authored guard", guarded => {
    const line = "line L = segment(start:(0,0),end:(100,0))";
    const point = "point P = coordinate(x:20,y:0)";
    const guard = (declaration: string) => `if (false) {\n${declaration}\n}`;
    const source = `nui 1
${guarded === "L" ? guard(line) : line}
${guarded === "P" ? guard(point) : point}
point Q = coordinate(x:70,y:0)
const bad: number = pathDistance(path:L,point1:P,point2:Q)
point Control = coordinate(x:10,y:0)`;
    const compiled = compileCanonicalText(regenerateCanonicalFromModel(emptyDocument(), 1), source, { stagedRootScalarReferenceRoles: true });
    expect(compiled.status).toBe("fatal");
    expect(compiled.diagnostics).toContainEqual(expect.objectContaining({ severity: "error", code: "builtin-geometry-argument-invalid" }));
  }, 30000);

  const largeFiniteNumber = "1" + "0".repeat(308);
  it.each(["1 / 0", `${largeFiniteNumber} * ${largeFiniteNumber}`])("preserves dependency failure for nonfinite point input %s", expression => {
    const { scalar, named } = run(`line L = segment(start:(0,0),end:(100,0))
point P = coordinate(x:${expression},y:0)
const bad: number = pathDistance(path:L,point1:P,point2:L#end)
point Control = coordinate(x:pathDistance(path:L,point1:L#start,point2:L#end),y:0)`);
    expect(scalar("bad")).toMatchObject({status:"error",issueCode:"evaluation-geometry-builtin-unavailable"});
    expect(named("Control")).toMatchObject({x:100});
  }, 30000);

  it("preserves the selected inactive runtime point identity in a collection diagnostic", () => {
    const { scalar, fixture } = run(`line L = segment(start:(0,0),end:(100,0))
point P = coordinate(x:20,y:0)
point Q = coordinate(x:70,y:0)
const points: point[] = [P,Q]
const bad: number = pathDistance(path:L,point1:points[0],point2:points[1])`, true, "P");
    expect(scalar("bad")).toMatchObject({status:"error",issueCode:"evaluation-geometry-builtin-disabled",context:{kind:"geometryBuiltinTarget",targetElementId:fixture.elements.find(e => e.name === "P")!.id}});
  }, 30000);

  // Original retained acceptance regression: scalar operands must demand the
  // selected mapped occurrence through the canonical evaluation owner.
  it("selects generated typed points through the existing occurrence boundary", () => {
    const { result, named } = run(`line L = segment(start:(0,0),end:(100,0))
const seeds: point[] = [(20,0),(70,0)]
const points: point[] = for p in seeds {
  offset(from:p,dx:0,dy:0)
}
const d: number = pathDistance(path:L,point1:points[0],point2:points[1])
point Result = coordinate(x:d,y:0)`);
    expect(result.errors).toEqual([]);
    expect(named("Result")).toMatchObject({x:50});
  }, 30000);

  it("demands only selected members, reuses repeated reads, and preserves dynamic indexes", () => {
    const { result, named } = run(`line L = segment(start:(0,0),end:(100,0))
const seeds: point[] = [(0,0),(20,0),(70,0)]
const points: point[] = for p in seeds { offset(from:p,dx:0 / p#x,dy:0) }
const pick: number = if (true) { 2 } else { 1 / 0 }
const d: number = pathDistance(path:L,point1:points[1],point2:points[pick])
const repeated: number = distance(points[1],points[1])
point Result = coordinate(x:d,y:repeated)`);
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors).toEqual([]);
    expect(result.computedGeometryValues?.size).toBe(2);
    expect(named("Result")).toMatchObject({x:50,y:0});
  }, 30000);

  it("keeps a selected mapped failure bounded and leaves valid members available", () => {
    const { result, scalar, named } = run(`line L = segment(start:(0,0),end:(100,0))
const seeds: point[] = [(0,0),(20,0),(70,0)]
const points: point[] = for p in seeds { between(start:(0,0),end:p,distance:p#x) }
const bad: number = pathDistance(path:L,point1:points[0],point2:points[1])
const again: number = distance(points[0],points[0])
const healthy: number = distance(points[1],points[2])
point Control = coordinate(x:healthy,y:0)`);
    expect(scalar("bad")).toMatchObject({status:"error",issueCode:"evaluation-geometry-builtin-unavailable"});
    expect(scalar("again")).toMatchObject({status:"error",issueCode:"evaluation-geometry-builtin-unavailable"});
    expect(result.geometryValueErrors).toHaveLength(1);
    expect(named("Control")).toMatchObject({x:50});
  }, 30000);

  it("uses the shared operand continuation for distance, angle, lineDistance and lineAngle", () => {
    const { result, named } = run(`line Axis = segment(start:(0,0),end:(100,0))
const seeds: point[] = [(20,0),(70,0)]
const points: point[] = for p in seeds { offset(from:p,dx:0,dy:0) }
const lines: line[] = for p in seeds { segment(start:p,end:(p#x + 10,0)) }
const d: number = distance(points[0],points[1])
const a: number = angle(points[0],points[1])
const l: number = lineDistance(points[0],lines[1])
const la: number = lineAngle(lines[0]#start,Axis#start)
point Result = coordinate(x:d + l,y:a + la)`);
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors).toEqual([]);
    expect(named("Result")).toMatchObject({x:50,y:0});
  }, 30000);

  it("materializes mapped operands in construction expressions", () => {
    const { result, named } = run(`line L = segment(start:(0,0),end:(100,0))
const seeds: point[] = [(20,0),(70,0)]
const points: point[] = for p in seeds { offset(from:p,dx:0,dy:0) }
point Result = coordinate(x:pathDistance(path:L,point1:points[0],point2:points[1]),y:distance(points[0],points[1]))`);
    expect(result.errors).toEqual([]);
    expect(named("Result")).toMatchObject({x:50,y:50});
  }, 30000);

  it("keeps mapped occurrences and binder sources distinct across Module instances", () => {
    const { result, named } = run(`module Measure(path:path,seeds:point[],shift:number,pick:number) {
  const points: point[] = for p in seeds { offset(from:p,dx:shift + 0 / p#x,dy:0) }
  const d: number = pathDistance(path:path,point1:points[1],point2:points[pick])
  export { d: d }
}
line L = segment(start:(0,0),end:(100,0))
const seeds: point[] = [(0,0),(20,0),(70,0),(80,0)]
instance One = Measure(path:L,seeds:seeds,shift:0,pick:2)
instance Two = Measure(path:L,seeds:seeds,shift:10,pick:3)
point Result = coordinate(x:One.d,y:Two.d)`);
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors).toEqual([]);
    expect(result.computedGeometryValues?.size).toBe(4);
    expect(named("Result")).toMatchObject({x:50,y:60});
  }, 30000);

  it("does not activate dormant if, match or coalesce operands while resuming", () => {
    const { result, named } = run(`line L = segment(start:(0,0),end:(100,0))
const seeds: point[] = [(0,0),(20,0),(70,0)]
const points: point[] = for p in seeds { offset(from:p,dx:0 / p#x,dy:0) }
const present: number? = 2
const selected: number = if (true) { pathDistance(path:L,point1:points[1],point2:points[2]) } else { distance(points[0],points[0]) }
const matched: number = match present { none => distance(points[0],points[0]) some pick => distance(points[1],points[2]) }
const coalesced: number = present ?? distance(points[0],points[0])
point Result = coordinate(x:selected + matched,y:coalesced)`);
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors).toEqual([]);
    expect(result.computedGeometryValues?.size).toBe(2);
    expect(named("Result")).toMatchObject({x:100,y:2});
  }, 30000);

  it("materializes only the selected prerequisite in nested mapped collections", () => {
    const { result, named } = run(`const seeds: point[] = [(0,0),(20,0),(70,0)]
const first: point[] = for p in seeds { offset(from:p,dx:0 / p#x,dy:0) }
const second: point[] = for p in first { offset(from:p,dx:10,dy:0) }
const d: number = distance(second[1],second[2])
point Result = coordinate(x:d,y:distance(second[1],seeds[1]))`);
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors).toEqual([]);
    expect(result.computedGeometryValues?.size).toBe(4);
    expect(named("Result")).toMatchObject({x:50,y:10});
  }, 30000);

  it("refreshes the canonical mapped template in each statement-for frame", () => {
    const { fixture, result } = run(`point Origin = coordinate(x:0,y:0)
const seeds: point[] = [(0,0),(20,0)]
const steps: number[] = [0,1]
for i in steps {
  const points: point[] = for p in seeds { offset(from:p,dx:i + 0 / p#x,dy:0) }
  const d: number = distance(points[1],Origin)
  point Result = coordinate(x:d,y:0)
}`);
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors).toEqual([]);
    const templateId = fixture.elements.find(element => element.name === "Result")!.id;
    const points = result.forGroupGeneratedRows?.filter(row => row.templateElementId === templateId)
      .map(row => result.computedGeometry.get(row.generatedElementId));
    expect(points).toMatchObject([{x:20,y:0},{x:21,y:0}]);
    // Frame-local templates reuse their canonical slot, as ordinary lazy values do.
    expect(result.computedGeometryValues?.size).toBe(1);
  }, 30000);

  it("distinguishes each captured mapped snapshot when nested carry owners re-enter", () => {
    const { fixture, result, named } = run(`point Origin = coordinate(x:0,y:2)
const initial: point[] = [(1,2)]
for i in range(min:0,max:1,step:1) carry a: point[] = initial {
  for j in range(min:0,max:0,step:1) carry b: point[] = a {
    const mapped: point[] = for p in b { coordinate(x:p#x + 1,y:p#y) }
    next b = mapped
  }
  const d: number = distance(b[0],Origin)
  point Observe = coordinate(x:d,y:0)
  next a = b
}
point Result = coordinate(x:Observe[1]#x,y:0)`);
    expect(result.errors).toEqual([]);
    expect(result.geometryValueErrors).toEqual([]);
    const templateId = fixture.elements.find(element => element.name === "Observe")!.id;
    const points = result.forGroupGeneratedRows?.filter(row => row.templateElementId === templateId)
      .map(row => result.computedGeometry.get(row.generatedElementId));
    expect(points).toMatchObject([{x:2,y:0},{x:3,y:0}]);
    expect(named("Result")).toMatchObject({x:3,y:0});
    expect(result.computedGeometryValues?.size).toBe(2);
  }, 30000);

  it("keeps a failed selected point as a dependency error", () => {
    const { scalar } = run(`line L = segment(start:(0,0),end:(100,0))
point P = coordinate(x:1 / 0,y:0)
point Q = coordinate(x:70,y:0)
const points: point[] = [P,Q]
const bad: number = pathDistance(path:L,point1:points[0],point2:points[1])`);
    expect(scalar("bad")).toMatchObject({status:"error",issueCode:"evaluation-geometry-builtin-unavailable"});
  }, 30000);

  it.each([-1, 9, .5])("reports invalid dynamic collection selector %s", pick => {
    const { scalar } = run(`line L = segment(start:(0,0),end:(100,0))
const points: point[] = [(20,0),(70,0)]
const pick: number = ${pick}
const bad: number = pathDistance(path:L,point1:points[0],point2:points[pick])`);
    expect(scalar("bad")).toMatchObject({status:"error",issueCode:"evaluation-collection-index-invalid"});
  }, 30000);

  it("uses the captured prefix when a later move depends on the measurement", () => {
    const { fixture, result, named } = run(`line L = segment(start:(0,0),end:(100,0))
const d: number = pathDistance(path:L,point1:L#start,point2:L#end)
point Result = coordinate(x:pathDistance(path:L,point1:L#start,point2:L#end),y:d)
move L(from:(0,0),to:(Result#x,0))`);
    expect(result.errors).toEqual([]);
    expect(named("Result")).toMatchObject({x:100,y:100});
    expect(named("L")).toMatchObject({start:{x:100,y:0},end:{x:200,y:0}});
    const resultId = fixture.elements.find(element => element.name === "Result")!.id;
    const doc = fixture.compiled!.doc;
    const recipe = doc.transformationRecipes!.find(entry => entry.construction === "move")!;
    const position = doc.transformationNumericBindings!.find(entry => entry.recipeId === recipe.id && entry.parameterPath === "endPoint.x");
    expect(position?.binding.typedExpression).toMatchObject({ kind: "geometryProperty", elementId: resultId, property: "x" });
    expect(doc.typedDependencyGraph?.transformationPlans.find(plan => plan.recipeId === recipe.id)?.argumentDependencies)
      .toEqual([{ ownerId: resultId, stagePath: ["final"] }]);
  }, 30000);

  it("uses the typed authored recipe dependency without a typed declaration", () => {
    const { result, named } = run(`point Basis = coordinate(x:13,y:5)
line L = segment(start:(0,0),end:(100,0))
move L(from:(0,0),to:(Basis#x,0))`);
    expect(result.errors).toEqual([]);
    expect(named("L")).toMatchObject({ start: { x: 13, y: 0 }, end: { x: 113, y: 0 } });
  }, 30000);

  it("keeps an authored recipe property on its exact captured geometry stage", () => {
    const { fixture, result, named } = run(`line Drive = segment(start:(0,0),end:(10,0))
line L = segment(start:(0,0),end:(100,0))
move Drive(from:(0,0),to:(20,0))
move L(from:(0,0),to:(Drive#end#x,0))
move Drive(from:(0,0),to:(17,0))`);
    expect(result.errors).toEqual([]);
    expect(named("L")).toMatchObject({ start: { x: 30, y: 0 }, end: { x: 130, y: 0 } });
    expect(named("Drive")).toMatchObject({ start: { x: 37, y: 0 }, end: { x: 47, y: 0 } });
    const doc = fixture.compiled!.doc;
    const drive = fixture.elements.find(element => element.name === "Drive")!.id;
    const recipe = doc.transformationRecipes!.find(entry => entry.sourceStatementIndex === 4)!;
    const position = doc.transformationNumericBindings!.find(entry => entry.recipeId === recipe.id && entry.parameterPath === "endPoint.x");
    const node = position?.binding.typedExpression;
    expect(node).toMatchObject({ kind: "geometryProperty", elementId: drive, property: "endPoint.x" });
    if (node?.kind !== "geometryProperty") throw new Error("missing typed source property");
    expect(node.stagePath).not.toEqual(["final"]);
    expect(doc.typedDependencyGraph?.transformationPlans.find(plan => plan.recipeId === recipe.id)?.argumentDependencies)
      .toEqual([{ ownerId: drive, stagePath: node.stagePath }]);
  }, 30000);

  it("does not turn guarded recipe properties into eager drawable prerequisites", () => {
    const { fixture, result, named } = run(`const use: boolean = true
point Basis = coordinate(x:13,y:5)
point Dormant = coordinate(x:1/0,y:4)
line L = segment(start:(0,0),end:(100,0))
move L(from:(0,0),to:(if (use) { Basis#x } else { Dormant#x },0))`);
    expect(result.errors.map(error=>error.elementId)).toEqual([fixture.elements.find(element=>element.name==="Dormant")!.id]);
    expect(named("L")).toMatchObject({ start: { x: 13, y: 0 }, end: { x: 113, y: 0 } });
    expect(fixture.compiled!.doc.typedDependencyGraph?.transformationPlans[0]?.argumentDependencies).toEqual([]);
  }, 30000);

  it.each(["Basis.x", "L#x"])("does not admit an invalid authored recipe property %s", spelling => {
    const source = ["nui 1", "point Basis = coordinate(x:13,y:5)",
      "line L = segment(start:(0,0),end:(100,0))", `move L(from:(0,0),to:(${spelling},0))`].join("\n");
    const compiled = compileCanonicalText(regenerateCanonicalFromModel(emptyDocument(), 1), source, {
      stagedRootScalarReferenceRoles: true
    });
    expect(compiled.status).toBe("fatal");
  });

  it("retains dependency-cycle and lexical-scope failures", () => {
    for (const source of [
      `nui 1\nline L = segment(start:(0,0),end:(100,0))\npoint P = coordinate(x:pathDistance(path:L,point1:P,point2:L#end),y:0)`,
      `nui 1\nline L = segment(start:(0,0),end:(100,0))\nnamespace G {\n  point P = coordinate(x:20,y:0)\n}\nconst d: number = pathDistance(path:L,point1:P,point2:L#end)`
    ]) {
      const compiled = compileCanonicalText(regenerateCanonicalFromModel(emptyDocument(),1),source, { stagedRootScalarReferenceRoles: true });
      expect(compiled.diagnostics.some(d => d.severity === "error")).toBe(true);
    }
  });

  it("#2320 retains a Module-local map binder and rejects its old or unsupported selectors", () => {
    const authored = [
      "nui 1",
      "module Make() {",
      "  const seeds: point[] = [(0, 1), (5, 2)]",
      "  const mapped: point[] = for p in seeds { offset(from: p, dx: 10 / p#x, dy: 0) }",
      "  point Result = from(source: mapped[1])",
      "  export { Result: Result }",
      "}",
      "instance Use = Make()"
    ].join("\n");
    const { result, named } = run(authored, true);
    expect(result.errors).toEqual([]);
    expect(named("Result")).toMatchObject({ kind: "point", x: 7, y: 2 });
    for (const selector of ["p.x", "p#length"]) {
      const baseline = regenerateCanonicalFromModel(emptyDocument(), 1);
      const bad = compileCanonicalText(baseline, authored.replace("p#x", selector), { stagedRootScalarReferenceRoles: true });
      expect(bad.status).toBe("fatal");
    }
  }, 30000);

  it.each(["measurements", "errors"])("executes the reusable Human fixture %s", name => {
    const { result, scalar } = run(readFileSync(join(repoRoot,"docs/testing/path-distance",`${name}.nui`),"utf8"), true);
    expect(result.errors).toEqual([]);
    if (name === "measurements") {
      for (const [binding,value] of [["openDistance",50],["swapped",50],["arcDistance",5*Math.PI],["closedDistance",30],["seamDistance",0],["mappedDistance",50],["mappedRepeated",0]] as const) {
        expect(scalar(binding)).toMatchObject({status:"ok",value:{kind:"number",value:expect.closeTo(value,8)}});
      }
      expect(scalar("curveDistance")).toMatchObject({status:"ok",value:{kind:"number",value:expect.closeTo(71.03548120464426,1)}});
    } else {
      for (const [binding,code] of [["offFirst","off-source-point1"],["offSecond","off-source-point2"],["ambiguous","ambiguous-station-point1"]]) expect(scalar(binding)).toMatchObject({status:"error",issueCode:`evaluation-path-distance-${code}`});
      expect(scalar("healthy")).toMatchObject({status:"ok",value:{kind:"number",value:100}});
    }
  }, 30000);

  it.each([
    "pathDistance(L,P,P)", "pathDistance(path:L, point1:P)",
    "pathDistance(path:L, point1:P, point1:P, point2:P)",
    "pathDistance(path:L, point1:P, other:P)", "pathDistance(path:P, point1:P, point2:P)",
    "pathDistance(path:L, point1:1, point2:P)", "pathDistance(L, point1:P, point2:P)",
    "pathDistance(path:L, point1:Missing, point2:P)"
  ])("rejects invalid language input: %s", call => {
    const compiled = compileCanonicalText(regenerateCanonicalFromModel(emptyDocument(),1), `nui 1\nline L = segment(start:(0,0), end:(100,0))\npoint P = coordinate(x:20,y:0)\nconst d: number = ${call}`, { stagedRootScalarReferenceRoles: true });
    expect(compiled.status).toBe("fatal");
    expect(compiled.diagnostics.some(d => d.severity === "error")).toBe(true);
  });

  it("offers the builtin and its named arguments through completion", () => {
    for (const [source, labels] of [
      ["nui 1\nconst d: number = pathD", ["pathDistance"]],
      ["nui 1\nconst d: number = pathDistance(", ["path", "point1", "point2"]]
    ] as const) {
      const result = queryDslCompletion({source:{normalizedSource:source,sourceRevision:1},position:source.length});
      expect(result?.candidates.map(c => c.label)).toEqual(expect.arrayContaining(labels));
    }
  });

  it("serves signature help from the same named builtin metadata", () => {
    const source = "nui 1\nconst d: number = pathDistance(point2: ";
    const result = queryDslSignatureHelp({ source:{ normalizedSource:source, sourceRevision:1 }, position:source.length });
    expect(result?.signatures[0]).toMatchObject({ name:"pathDistance", returnType:"number", parameters:[{name:"path",type:"path"},{name:"point1",type:"point"},{name:"point2",type:"point"}] });
    expect(result?.activeParameter).toBe(2);
  });
});
