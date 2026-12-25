import { expect, it, vi } from "vitest";
import * as callParser from "../src/dsl/dslCallParser";
import * as scalarParser from "../src/scalars/expressionParser";
import { compileFreshCanonicalText } from "../src/document-entry";
import { canConvertOffsetToCoordinateAt, planCoordinateOffsetConversion } from "../src/dsl/dslCoordinateOffsetConversionQuery";
import { geometryConstConversionDirectionAt, verifyGeometryConstConversionSemantics } from "../src/dsl/dslGeometryConstConversionQuery";

const fixture = [
  "nui 1",
  "point Base = coordinate(x: 1, y: 2)",
  "point Target = offset(from: Base, dx: 3, dy: 4)",
  "const Value: point = coordinate(x: 7, y: 8)",
  "const Alias: point = Value",
  "const Scalar: number = 5"
].join("\n");
const compile = (text = fixture) => {
  const result = compileFreshCanonicalText(text, true);
  if (result.status === "fatal") throw new Error(JSON.stringify(result.diagnostics));
  const compiled = result.doc;
  expect(compiled.diagnostics).toEqual([]);
  return { source: { normalizedSource: text, sourceRevision: compiled.spans.sourceMap.sourceRevision }, compiled };
};

it("#2620 projects all three directions without parsing either call or scalar contents", () => {
  const { source, compiled } = compile();
  const parseCalls = [
    vi.spyOn(callParser, "parseDslCallStatement"),
    vi.spyOn(callParser, "parseDslConstructionInvocation"),
    vi.spyOn(scalarParser, "parseScalarExpression")
  ];
  try {
    const caretFor = (name: string) => fixture.indexOf(name);
    const offset = caretFor("point Target");
    const coordinate = caretFor("point Base");
    expect(canConvertOffsetToCoordinateAt(source, compiled, offset, offset)).toBe(true);
    expect(canConvertOffsetToCoordinateAt(source, compiled, coordinate, coordinate)).toBe(false);
    expect(canConvertOffsetToCoordinateAt(source, compiled, offset, coordinate)).toBe(false);
    for (const [name, expected] of [
      ["point Base", "to-const"], ["point Target", "to-const"], ["const Value", "to-drawable"],
      ["const Alias", null], ["const Scalar", null]
    ] as const) {
      const caret = caretFor(name);
      expect(geometryConstConversionDirectionAt(source, compiled, caret, caret), name).toBe(expected);
    }
    expect(parseCalls.map(spy => spy.mock.calls.length)).toEqual([0, 0, 0]);
    // Positive control: the same spies observe the intentionally deferred work.
    expect(planCoordinateOffsetConversion(source, compiled, offset, offset, "to-coordinate").status).toBe("planned");
    expect(verifyGeometryConstConversionSemantics(source, compiled, caretFor("const Value"), "to-drawable").status).toBe("candidate");
    for (const spy of parseCalls) expect(spy).toHaveBeenCalled();
  } finally {
    for (const spy of parseCalls) spy.mockRestore();
  }
});

it("#2620 only admits a single best authored caret hit, including either selection direction", () => {
  const { source, compiled } = compile();
  const caret = fixture.indexOf("point Target");
  const terminal = fixture.indexOf("const Value") - 1;
  expect(canConvertOffsetToCoordinateAt(source, compiled, terminal, terminal)).toBe(true);
  expect(canConvertOffsetToCoordinateAt(source, compiled, terminal + 1, terminal + 1)).toBe(false);
  const overlap = (to: number) => ({
    ...compiled,
    statements: compiled.statements.map(statement => statement.kind === "element" && statement.name === "Base"
      ? { ...statement, physicalSpan: { ...statement.physicalSpan,
          segments: [{ from: fixture.indexOf("point Base"), to }] } } : statement)
  });
  // A final boundary may coincide with another declaration's first position.
  // Synthetic spans distinguish the rank from an equal-priority identity tie.
  expect(canConvertOffsetToCoordinateAt(source, overlap(caret), caret, caret + 1)).toBe(true);
  expect(canConvertOffsetToCoordinateAt(source, overlap(caret), caret + 1, caret)).toBe(true);
  expect(canConvertOffsetToCoordinateAt(source, overlap(caret + 1), caret, caret + 2)).toBe(false);
  expect(canConvertOffsetToCoordinateAt(source, overlap(caret + 1), caret + 2, caret)).toBe(false);
});

it("#2620 omits inverse conversion when a scalar consumer uses an offset input that would be retired", () => {
  const text = fixture + "\nconst Dependent: number = Target#input#dx";
  const { source, compiled } = compile(text);
  const caret = text.indexOf("point Target");
  expect(canConvertOffsetToCoordinateAt(source, compiled, caret, caret)).toBe(false);
});

it("#2620 distinguishes a supported endpoint from a valid but unsupported construction-input base", () => {
  const text = [
    "nui 1",
    "point A = coordinate(x: 0, y: 0)",
    "line Edge = segment(start: A, end: (5, 0))",
    "point Endpoint = offset(from: Edge#end, dx: 1, dy: 0)",
    "point B = offset(from: A, dx: 1, dy: 0)",
    "point C = offset(from: B#input#from, dx: 2, dy: 0)"
  ].join("\n");
  const { source, compiled } = compile(text);
  const endpoint = text.indexOf("point Endpoint"), c = text.indexOf("point C");
  expect(canConvertOffsetToCoordinateAt(source, compiled, endpoint, endpoint)).toBe(true);
  expect(planCoordinateOffsetConversion(source, compiled, endpoint, endpoint, "to-coordinate").status).toBe("planned");
  expect(canConvertOffsetToCoordinateAt(source, compiled, c, c)).toBe(false);
  expect(planCoordinateOffsetConversion(source, compiled, c, c, "to-coordinate")).toEqual({ status: "rejected", reason: "base" });
});

it.each(["instance", "const instance"])("preserves mixed exports during a root conversion with %s", kind => {
  const text = `nui 1
module M(){
 const Size:number=5
 const V:point=coordinate(x:Size,y:2)
 export {V,Size}
}
${kind} I=M()
point Base=coordinate(x:10,y:20)
point Subject=coordinate(x:Base#x+3,y:Base#y+4)`;
  const { source, compiled } = compile(text);
  const at = text.indexOf("Subject");
  const result = planCoordinateOffsetConversion(source, compiled, at, at, "to-offset");
  expect(result.status).toBe("planned");
  if (result.status !== "planned") throw Error(JSON.stringify(result));
  expect(result.plan.candidate.spans.sourceMap.source).toBe(
    text.replace("coordinate(x:Base#x+3,y:Base#y+4)", "offset(from: Base, dx:3,dy:4)")
  );

  const graph = compiled.typedDependencyGraph!;
  const dependency = graph.edges.find(edge => edge.from.kind === "geometry-value" && edge.to.kind === "binding");
  if (dependency?.to.kind !== "binding") throw Error("Missing V → Size dependency");
  expect(dependency.to).toMatchObject({ name: "I::Size", statementIndex: 6 });
  for (const change of [{ id: "different" }, { statementIndex: 2 }, { name: "Size" }]) {
    const changed = { ...dependency, to: { ...dependency.to, ...change } };
    const edges = graph.edges.map(edge => edge === dependency ? changed : edge);
    const stale = { ...compiled, typedDependencyGraph: { ...graph, edges } };
    expect(planCoordinateOffsetConversion(source, stale, at, at, "to-offset"))
      .toEqual({ status: "rejected", reason: "proof" });
  }
});
