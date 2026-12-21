// @vitest-environment node
import { expect, inject, it } from "vitest";
import { evaluateElementsReferencePayload } from "../src/geometry/evaluationEngine";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { buildRecordImport } from "./issue1439Support";
import { evaluationPayloadToResult } from "../src/geometry/evaluationPayload";
import { cubicHasSecondEndpointHit } from "../src/geometry/tangentExactPredicates";
import { createRustStdioParityClient, fixtureFromSource, normalizeParityPayload, optionsFor } from "./evaluationParitySupport";

const arc = (name: string, start: number, end: number, direction = "counterclockwise") =>
  `arc ${name} = arc(center:(100,100),radius:10,start:${start},end:${end},direction:@${direction})`;
const curve = (name: string, start: string, end: string, a: number, b: number, l = 4, r = 4) =>
  `curve ${name} = bezier(start:${start},end:${end},startAngle:${a},endAngle:${b},startLength:${l},endLength:${r})`;
const line = (name: string, start: string, end: string) => `line ${name} = segment(start:${start},end:${end})`;
const join = (parts: string, closed = false) => `line Route = join(paths:[${parts}],closed:${closed})`;
const poly = (points: string, closed = false) => `line Route = polyline(points:[${points}],closed:${closed})`;
const upper = arc("A", 0, 90);
const upwardArc = "arc A = arc(center:(1000,1000),radius:10,start:-90,end:0,direction:@counterclockwise)";
const regularCubic = curve("A","(0,0)","(100,100)",0,0,20,0);
const openLineCubic = [regularCubic,line("B","A#end","(150,110)"),join("A,B")];
const cluster = curve("A", `(${3 * (1 - 2 ** -32)},100)`, "(0,100)", 180, 0, 1, 2 ** -31);

const cases: readonly [string, string[], number, number, number | string][] = [
  ["diagonal vertex", [poly("(0,0),(3,4),(6,8)")], 3, 4, Math.atan2(4,3) * 180/Math.PI],
  ["open endpoint", [poly("(0,0),(10,0),(20,0)")], 0, 0, 0],
  ["strict straight interior", [poly("(0,0),(10,0),(10,10),(20,20)")], 15, 15, 45],
  ["ordinary corner", [poly("(0,0),(10,0),(10,10)")], 10, 0, "ambiguous-direction"],
  ["folded vertex", [poly("(0,0),(10,0),(3,0)")], 10, 0, "ambiguous-direction"],
  ["same-direction extra passage", [poly("(0,0),(10,0),(0,0),(10,0),(10,10)")], 5, 0, "ambiguous-station"],
  ["straight interior with distinct tolerance candidate", [poly("(0,0),(10,0),(20,10),(10,0.0005),(0,0.0005)")], 5, 0, "ambiguous-station"],
  ["near two intervals but exact on neither", [poly("(0,0),(10,0),(20,10),(10,0.0005),(0,0.0005)")], 5, 0.00025, "unsupported-membership"],
  ["straight interior beyond competing tolerance", [poly("(0,0),(10,0),(20,10),(10,0.002),(0,0.002)")], 5, 0, 0],
  ["near point is not exact", [poly("(0,0),(10,0),(10,10)")], 5, 0.0005, "unsupported-membership"],
  ["unambiguous off the path", [poly("(0,0),(10,0),(10,10)")], 12, 7, "off-source"],
  ["closed straight seam", [poly("(0,0),(10,0),(10,10),(-10,10),(-10,0)", true)], 0, 0, 0],
  ["same endpoints without closure", [poly("(0,0),(10,0),(10,10),(-10,10),(-10,0),(0,0)")], 0, 0, "unsupported-segments"],
  ["line to arc seam", [upper, line("B","(110,90)","A#start"), join("B,A")], 110, 100, 90],
  ["unequal line to arc endpoints", [upper, line("B","(110,90)","(110,99.9999999999)"), join("B,A")], 110, 100, "unsupported-segments"],
  ["line to arc outer straight endpoint", [upper, line("B","(110,90)","A#start"), join("B,A")], 110, 90, 90],
  ["line to arc outer arc endpoint", [upper, line("B","(110,90)","A#start"), join("B,A")], 100, 110, 180],
  ["axial arc interior", [arc("A",0,180), line("B","(110,90)","A#start"), join("B,A")], 100, 110, 180],
  ["open arc pair seam", [upper, arc("B",90,180), join("A,B")], 100, 110, 180],
  ["open arc pair outer endpoint", [upper, arc("B",90,180), join("A,B")], 110, 100, 90],
  ["same-circle non-cardinal endpoint revisited in other sweep", [arc("A",30,90),arc("B",90,20,"clockwise"),join("A,B"),"point Query = from(source:A#start)"], 0, 0, "ambiguous-station"],
  ["same-circle non-cardinal endpoint outside competing sweep", [arc("A",30,90),arc("B",90,40,"clockwise"),join("A,B"),"point Query = from(source:A#start)"], 0, 0, 120],
  ["decimal same-circle arc seam", [arc("A",0,10.1),arc("B",10.1,90),join("A,B"),"point Query = from(source:A#end)"], 0, 0, 100.1],
  ["decimal same-circle arc fold", [arc("A",0,10.1),arc("B",10.1,5,"clockwise"),join("A,B"),"point Query = from(source:A#end)"], 0, 0, "ambiguous-direction"],
  ["distinct-center arc corner", [upper,"arc B = arc(center:(90,110),radius:10,start:0,end:90,direction:@counterclockwise)",join("A,B")], 100, 110, "ambiguous-direction"],
  ["non-axial arc pair seam", [arc("A",0,45),arc("B",45,90),join("A,B"), "point Query = from(source:A#end)"], 0, 0, 135],
  ["arc pair revisits an outer endpoint", [upper,arc("B",90,45),join("A,B")], 110, 100, "ambiguous-station"],
  ["closed arc seam", [arc("A",0,180),arc("B",180,360),join("A,B",true)], 110, 100, 90],
  ["line to cubic", [line("A","(-10,100)","(0,100)"),curve("B","(0,100)","(12,110)",0,90),join("A,B")], 0, 100, 0],
  ["line to cubic with exact tiny nonzero endpoint handle", [line("A","(-10,100)","(0,100)"),curve("B","(0,100)","(10,100)",0,0,2**-48,2),join("A,B")], 0, 100, 0],
  ["cubic to cubic with exact tiny nonzero endpoint handle", [curve("A","(-10,100)","(0,100)",0,0,2,2),curve("B","(0,100)","(10,100)",0,0,2**-48,2),join("A,B")], 0, 100, 0],
  ["cubic to cubic", [curve("A","(-12,1008)","(0,1000)",270,0),curve("B","(0,1000)","(12,992)",0,270),join("A,B")], 0, 1000, 0],
  ["arc to cubic", [upper,curve("B","A#end","(80,130)",180,90,20,4),join("A,B")], 100, 110, 180],
  ["regular cubic interior midpoint with zero end handle", openLineCubic, 57.5, 50, 48.01278750418334],
  ["regular cubic interior quarter with zero end handle", openLineCubic, 24.0625, 15.625, Math.atan2(112.5,123.75)*180/Math.PI],
  ["near-only cubic interior", openLineCubic, 57.5, 50.0005, "unsupported-membership"],
  ["exact cubic interior with near other segment", [regularCubic,line("B","A#end","(15,0.0005)"),join("A,B")], 57.5, 50, "unsupported-membership"],
  ["line revisits cubic interior", [regularCubic,line("B","A#end","(15,0)"),join("A,B")], 57.5, 50, "ambiguous-station"],
  ["unique cubic interior is still stationary", [curve("A","(0,100)","(10,100)",0,0,10,10),line("B","A#end","(30,110)"),join("A,B")], 5, 100, "unsupported-stationary"],
  ["cubic interior revisits another local station", [curve("A","(0,100)","(10,100)",0,0,20,20),line("B","A#end","(30,110)"),join("A,B")], 5, 100, "ambiguous-station"],
  ["clustered cubic extra passage", [cluster,line("B","(0,100)","(5,100)"),join("A,B")], 0, 100, "ambiguous-station"],
  ["single cubic second-order start and reversed end", [curve("Route","(0,100)","(10,100)",0,0,0,0)], 0, 100, 0],
  ["single cubic diagonal second-order end and reversed start", [curve("Route","(0,0)","(10,10)",0,0,0,0)], 10, 10, 45],
  ["single cubic third-order start and reversed end", [curve("Route","(0,100)","(10,100)",0,0,0,10)], 0, 100, 0],
  ["single cubic odd interior derivative", [curve("Route","(0,100)","(10,100)",0,0,10,10)], 5, 100, 0],
  ["single cubic even interior derivative reverses sides", [curve("Route","(0,100)","(0,100)",0,180,10,10)], 7.5, 100, "ambiguous-direction"],
  ["single cubic repeat takes precedence", [curve("Route","(0,100)","(10,100)",0,0,20,20)], 5, 100, "ambiguous-station"],
  ["single cubic all controls equal", [curve("Route","(0,100)","(0,100)",0,0,0,0)], 0, 100, "invalid-source"],
  ["tiny nonzero first derivative is not stationary", [curve("Route","(0,100)","(10,100)",0,0,2**-48,7)], 0, 100, "unsupported-stationary"],
  ["unproved nonbinary stationary parameter", [curve("Route","(-8,1000)","(27,1000)",0,0,20,45)], 0, 1000, "unsupported-stationary"],
  ["stationary quadratic seam from arc", [upwardArc, curve("B", "A#end", "(1010,1100)", 90, 90, 0, 30), join("A,B")], 1010, 1000, 90],
  ["stationary third-order seam from arc", [upwardArc, curve("B", "A#end", "(1010,1100)", 90, 90, 0, 100), join("A,B")], 1010, 1000, 90],
  ["stationary seam with an arc corner", [upper, curve("B", "A#end", "(80,130)", 180, 90, 0, 4), join("A,B")], 100, 110, "ambiguous-direction"],
  ["stationary quadratic seam from line on a diagonal", [line("A", "(-10,90)", "(0,100)"), curve("B", "A#end", "(20,120)", 0, 0, 0, 0), join("A,B")], 0, 100, 45],
  ["stationary third-order seam from line", [line("A", "(-10,100)", "(0,100)"), curve("B", "A#end", "(20,100)", 0, 0, 0, 20), join("A,B")], 0, 100, 0],
  ["stationary quadratic seam from cubic", [curve("A", "(-10,100)", "(0,100)", 0, 0, 3, 3), curve("B", "A#end", "(20,100)", 0, 0, 0, 5), join("A,B")], 0, 100, 0],
  ["stationary seam on both cubics", [curve("A", "(-10,100)", "(0,100)", 0, 0, 3, 0), curve("B", "A#end", "(20,100)", 0, 0, 0, 20), join("A,B")], 0, 100, 0],
  ["stationary non-cardinal cubic pair stays unsupported", [curve("A", "(-10,90)", "(0,100)", 0, 0, 0, 0), curve("B", "A#end", "(20,120)", 0, 0, 0, 0), join("A,B")], 0, 100, "unsupported-membership"],
  ["stationary cubic revisits seam", [line("A", "(-100,1000)", "(0,1000)"), curve("B", "A#end", "(10,1000)", 0, 0, 0, 30), join("A,B")], 0, 1000, "ambiguous-station"],
  ["stationary seam next to degenerate cubic", [line("A", "(-10,100)", "(0,100)"), curve("B", "A#end", "A#end", 0, 0, 0, 0), join("A,B")], 0, 100, "invalid-source"],
  ["nearby query cannot establish a stationary seam", [line("A", "(-10,100)", "(0,100)"), curve("B", "A#end", "(20,100)", 0, 0, 0, 0), join("A,B")], 0, 100.0005, "unsupported-membership"],
  ["stationary closed line and cubic stay unsupported", [line("A", "(-10,100)", "(0,100)"), curve("B", "A#end", "A#start", 0, 0, 0, 0), join("A,B", true)], 0, 100, "unsupported-segments"],
  ["stationary three-piece seam stays unsupported", [line("A", "(-10,100)", "(0,100)"), curve("B", "A#end", "(20,100)", 0, 0, 0, 0), line("C", "B#end", "(30,100)"), join("A,B,C")], 0, 100, "unsupported-segments"],
];

it("keeps tangent station, direction and bounded uncertainty distinct with the exact Rust evaluator", async () => {
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string") throw new Error("Missing exact Rust evaluator");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    for (const [label, path, x, y, expected] of cases) for (const reverse of [false, true]) {
      const name = `${label}, reversed: ${reverse}`;
      const source = ["nui 1", ...path,
        ...(path.some(s => s.startsWith("point Query")) ? [] : [`point Query = coordinate(x:${x},y:${y})`]),
        ...(reverse ? ["reverse Route()"] : []),
        "const T: number = tangentAngle(path:Route,point:Query)",
        ...(label.startsWith("closed") ? [
          "const StartSeam: number = tangentAngle(path:Route,point:Route#start)",
          "const EndSeam: number = tangentAngle(path:Route,point:Route#end)"
        ] : []),
        ...(label === "clustered cubic extra passage" ? ["const Legacy: number = pathDistance(path:Route,point1:Query,point2:Query)"] : [])
      ].join("\n");
      const fixture = fixtureFromSource(source, true);
      expect(fixture.compiled!.diagnostics, name).toEqual([]);
      const opts = optionsFor(fixture);
      const ts = normalizeParityPayload(evaluateElementsReferencePayload(fixture.elements,opts));
      const payload = await rust.evaluate(fixture.elements,opts);
      expect(normalizeParityPayload(payload), name).toEqual(ts);
      const result = evaluationPayloadToResult(payload);
      const scalar = (binding: string) => result.computedScalarBindings?.get(
        fixture.compiled!.doc.bindingAnalysis!.catalog.bindings.find(row => row.name === binding)!.id
      );
      const tangent = scalar("T");
      expect(tangent, `${name}: ${JSON.stringify(tangent)}`).toMatchObject(typeof expected === "number"
        ? { status:"ok", value:{ kind:"number", value:expect.closeTo((expected + (reverse ? 180 : 0)) % 360, 9) } }
        : { status:"error", issueCode:`evaluation-tangent-angle-${expected}` });
      if (label.startsWith("closed")) {
        expect(scalar("StartSeam"), name).toEqual(scalar("T"));
        expect(scalar("EndSeam"), name).toEqual(scalar("T"));
      }
      if (label === "clustered cubic extra passage") expect(scalar("Legacy"), name)
        .toMatchObject({ status:"ok", value:{ kind:"number", value:0 } });
    }
  } finally { await rust.dispose(); }
}, 30_000);

it("makes exponent-range overflow uncertain rather than a false proof of a second station", () => {
  expect(cubicHasSecondEndpointHit(true,
    { x:0, y:0 }, { x:2 ** -900, y:0 }, { x:-(2 ** 900), y:0 }, { x:1, y:0 })).toBeUndefined();
});

it("reads a staged polyline from its saved Module without selecting a different occurrence", async () => {
  const source = `nui 1
import "./edge.nui" as lib
instance Ref = lib::Edge()
const A: number = tangentAngle(path:Ref.Out,point:Ref.Notch)
`;
  const saved = `nui 1
export module Edge() {
  line Route = polyline(points:[(0,0),(3,4),(6,8)],closed:false)
  point Notch = coordinate(x:3,y:4)
  reverse Route()
  export { Out: Route, Notch }
}
`;
  const { graph, compiled, errors } = await buildRecordImport(source, { "edge.nui": saved }, undefined, true);
  expect(graph.valid).toBe(true);
  expect(errors).toEqual([]);
  const opts = buildEvaluationOptions({ compiledDocument: compiled });
  const binary = inject("rustStdioParityBinaryPath" as never) as unknown;
  if (typeof binary !== "string") throw new Error("Missing exact Rust evaluator");
  const rust = createRustStdioParityClient(process.cwd(), { prebuiltBinaryPath: binary });
  try {
    const elements = compiled.document!.elements;
    const payload = await rust.evaluate(elements, opts);
    expect(normalizeParityPayload(payload)).toEqual(normalizeParityPayload(evaluateElementsReferencePayload(elements, opts)));
    const row = compiled.bindingAnalysis!.catalog.bindings.find(value => value.name === "A")!;
    expect(evaluationPayloadToResult(payload).computedScalarBindings?.get(row.id))
      .toMatchObject({ status:"ok", value:{ kind:"number", value:expect.closeTo(180 + Math.atan2(4,3) * 180/Math.PI,9) } });
  } finally { await rust.dispose(); }
});
