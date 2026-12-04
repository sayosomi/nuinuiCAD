import { describe, expect, it } from "vitest";
import { compileDslDocument, geometryValueOccurrenceKey } from "@nuinuicad/nui-language";
import { buildEvaluationOptions } from "./productionEvaluationContext";
import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { parseDsl } from "@nuinuicad/nui-language";
import type {
  ArcLineElement,
  BezierCurveElement,
  CadElement,
  ComputedGeometry,
  ComputedJoinedPath,
  GeometryInputTarget,
  PolylineElement
} from "../types/geometry";
import { evaluateElements } from "./evaluate";
import type { ComputedGeometryValueEntry } from "./evaluationTypes";
import { evaluateJoinedPathElement } from "./joinedPathEvaluator";

const point = (id: string, x: number, y: number): CadElement => ({
  id, name: id, type: "freePoint", activity: "visible", x, y
});

const line = (id: string, startPoint: string, endPoint: string, activity: CadElement["activity"] = "visible"): CadElement => ({
  id, name: id, type: "line", activity,
  startPoint: { mode: "reference", pointId: startPoint },
  endPoint: { mode: "reference", pointId: endPoint }
});

const bezier = (
  id: string,
  startPoint: string,
  endPoint: string,
  startHandleAngleDeg = 90,
  startHandleLength = 2,
  endHandleAngleDeg = 270,
  endHandleLength = 3
): BezierCurveElement => ({
  id,
  name: id,
  type: "bezierCurve",
  activity: "visible",
  startPoint: { mode: "reference", pointId: startPoint },
  startHandleAngleDeg,
  startHandleLength,
  intermediatePoints: [],
  endPoint: { mode: "reference", pointId: endPoint },
  endHandleAngleDeg,
  endHandleLength
});

const arc = (id: string, centerPoint: string, startAngleDeg: number, endAngleDeg: number, direction: ArcLineElement["direction"]): ArcLineElement => ({
  id,
  name: id,
  type: "arcLine",
  activity: "visible",
  centerPoint: { mode: "reference", pointId: centerPoint },
  radius: 10,
  startAngleDeg,
  endAngleDeg,
  direction
});

const polyline = (id: string, points: string[]): PolylineElement => ({
  id,
  name: id,
  type: "polyline",
  activity: "visible",
  points: points.map((pointId) => ({ mode: "reference", pointId })),
  closed: false
});

const join = (id: string, pathIds: string[], closed = false): CadElement => ({
  id, name: id, type: "joinedPath", activity: "visible", pathIds, closed
});

const joined = (geometry: ComputedGeometry | undefined): ComputedJoinedPath => {
  if (!geometry || geometry.kind !== "joinedPath") throw new Error("expected joined path");
  return geometry;
};

describe("joined path construction", () => {
  it("uses the ordered canonical geometryValue target instead of the owner final geometry", () => {
    const ownerElement = line("owner", "owner-start", "owner-end");
    const tailElement = line("tail", "tail-start", "tail-end");
    const ownerResult = evaluateElements([
      point("owner-start", 100, 50),
      point("owner-end", 110, 50),
      point("tail-start", 10, 20),
      point("tail-end", 20, 20),
      ownerElement,
      tailElement
    ]);
    const ownerGeometry = ownerResult.computedGeometry.get(ownerElement.id);
    const tailGeometry = ownerResult.computedGeometry.get(tailElement.id);
    if (!ownerGeometry || !tailGeometry) throw new Error("expected source final geometry");

    const occurrence = { sourceStatementId: "immutable-path", instancePath: [] } as const;
    const target: GeometryInputTarget = { kind: "geometryValue", occurrence, geometryType: "path" };
    const tailTarget: GeometryInputTarget = { kind: "drawable", elementId: tailElement.id, geometryType: "line", stagePath: ["final"] };
    const key = geometryValueOccurrenceKey(occurrence);
    const value = {
      kind: "line" as const,
      start: { x: 10, y: 20 },
      end: { x: 0, y: 20 },
      length: 10,
      startAngleDeg: 180,
      endAngleDeg: 180,
      startTangentAngleDeg: 180,
      endTangentAngleDeg: 180
    };
    const computedGeometryValues = new Map([[key, { occurrence, value } satisfies ComputedGeometryValueEntry]]);
    const orderedTargets = [target, tailTarget] as const;
    const joinedElement = join("joined", [ownerElement.id, tailElement.id]);
    const context = {
      computedGeometry: new Map<string, ComputedGeometry>([
        [ownerElement.id, ownerGeometry], [tailElement.id, tailGeometry]
      ]),
      computedGeometryValues,
      geometryInputTargets: new Map<string, GeometryInputTarget | readonly GeometryInputTarget[]>([
        ["pathIds", orderedTargets]
      ]),
      elementsById: new Map([[ownerElement.id, ownerElement], [tailElement.id, tailElement]]),
      errors: [],
      warnings: [],
      disabledByGroupId: new Map(),
      localVariables: { localVariableValues: new Map(), localVariableNames: new Map() }
    };

    evaluateJoinedPathElement(joinedElement, context);

    expect(context.errors).toEqual([]);
    expect(computedGeometryValues.get(key)?.value).toEqual(value);
    expect(context.geometryInputTargets.get("pathIds")).toEqual(orderedTargets);
    expect(context.computedGeometry.get(ownerElement.id)).toMatchObject({ start: { y: 50 }, end: { y: 50 } });
    expect(context.computedGeometry.get(tailElement.id)).toEqual(tailGeometry);
    expect(context.computedGeometry.get("joined")).toMatchObject({
      kind: "joinedPath", pathIds: [tailElement.id],
      start: { x: 0, y: 20 }, end: { x: 20, y: 20 }, length: 20,
      segments: [
        { start: { x: 0, y: 20 }, end: { x: 10, y: 20 } },
        { start: { x: 10, y: 20 }, end: { x: 20, y: 20 } }
      ]
    });
  });

  it("uses ordered compiler-selected snapshots for root drawable joins", () => {
    const source = [
      "nui 1",
      "line L = segment(start: (0, 0), end: (10, 0))",
      "const L_base: line = L",
      "move L(from: (0, 0), to: (0, 20))",
      "const L_shifted: line = L",
      "move L(from: (0, 20), to: (0, 50))",
      "const L_finish: line = L",
      "line Tail = segment(start: (30, 20), end: (10, 20))",
      "line OnlyFinal = segment(start: (10, 50), end: (20, 50))",
      "line Shifted = join(paths: [L_shifted], closed: false)",
      "line Base = join(paths: [L_base], closed: false)",
      "line Final = join(paths: [L], closed: false)",
      "line Ordered = join(paths: [L_shifted, Tail], closed: false)",
      "line FinalOnlyTail = join(paths: [L_shifted, OnlyFinal], closed: false)"
    ].join("\n");
    const compiled = compileDslDocument(source, { assignedStatementIds: new Map(parseDsl(source).statements.map((_, index) => [index, `join:${index}`])) });
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const elements = compiled.document!.elements;
    const targetFor = (name: string) => {
      const element = elements.find((candidate) => candidate.name === name);
      if (!element) throw new Error(`missing ${name}`);
      return compiled.geometryInputTargetsByElementId?.get(element.id)?.get("pathIds");
    };
    const orderedTargets = targetFor("Ordered");
    expect(Array.isArray(orderedTargets)).toBe(true);
    if (!Array.isArray(orderedTargets)) throw new Error("expected ordered canonical path targets");
    expect(orderedTargets).toMatchObject([
      { kind: "geometryValue", occurrence: { sourceStatementId: "join:4", instancePath: [] } },
      { kind: "drawable", elementId: elements.find(candidate => candidate.name === "Tail")!.id, stagePath: ["final"] }
    ]);

    const evaluation = evaluateElements(elements, buildEvaluationOptions({
      compiledDocument: compiled as LastGoodDslDocument, evaluationLimitIndex: undefined
    }));
    expect(evaluation.errors.map((error) => error.elementName)).toContain("FinalOnlyTail");
    expect(evaluation.computedGeometry.has(elements.find((candidate) => candidate.name === "FinalOnlyTail")!.id)).toBe(false);

    const joinedByName = (name: string) => joined(evaluation.computedGeometry.get(elements.find((candidate) => candidate.name === name)!.id));
    expect(joinedByName("Shifted")).toMatchObject({ start: { x: 0, y: 20 }, end: { x: 10, y: 20 }, length: 10 });
    expect(joinedByName("Base")).toMatchObject({ start: { x: 0, y: 0 }, end: { x: 10, y: 0 }, length: 10 });
    expect(joinedByName("Final")).toMatchObject({ start: { x: 0, y: 50 }, end: { x: 10, y: 50 }, length: 10 });
    expect(joinedByName("Ordered").segments.map((segment) => [segment.start.x, segment.start.y, segment.end.x, segment.end.y]))
      .toEqual([[0, 20, 10, 20], [10, 20, 30, 20]]);
  });

  it("preserves authored order, duplicates, exact source endpoints, and reverses only the computed view", () => {
    const result = evaluateElements([
      point("a", 0, 0), point("b", 10, 0), point("near", 10 + 0.5e-9, 0), point("c", 10 + 0.5e-9, 10), point("d", 20, 0),
      line("first", "a", "b"), line("second", "near", "c"), line("backward", "d", "b"),
      join("joined", ["first", "second"]), join("reversed", ["first", "backward"]), join("duplicates", ["first", "first"])
    ]);

    expect(result.errors).toEqual([]);
    expect(joined(result.computedGeometry.get("joined"))).toMatchObject({
      pathIds: ["first", "second"],
      segments: [
        { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } },
        { start: { x: 10 + 0.5e-9, y: 0 }, end: { x: 10 + 0.5e-9, y: 10 } }
      ]
    });
    expect(joined(result.computedGeometry.get("reversed")).segments.map((segment) => [segment.start.x, segment.end.x])).toEqual([[0, 10], [10, 20]]);
    expect(joined(result.computedGeometry.get("duplicates")).pathIds).toEqual(["first", "first"]);
  });

  it("rejects an endpoint just outside the shared epsilon and lets an epsilon tie keep authored orientation", () => {
    const result = evaluateElements([
      point("a", 0, 0), point("b", 10, 0), point("inside", 10 + 0.5e-9, 0), point("outside", 10 + 1.5e-9, 0),
      point("insideEnd", 10 - 0.5e-9, 1), point("outsideEnd", 10 + 1.5e-9, 1),
      line("first", "a", "b"), line("insideLine", "inside", "insideEnd"), line("outsideLine", "outside", "outsideEnd"),
      bezier("tie", "inside", "insideEnd"),
      join("insideJoin", ["first", "insideLine"]), join("outsideJoin", ["first", "outsideLine"]), join("tieJoin", ["first", "tie"])
    ]);

    expect(result.computedGeometry.has("insideJoin")).toBe(true);
    expect(result.computedGeometry.has("outsideJoin")).toBe(false);
    const tieSource = result.computedGeometry.get("tie");
    const tieJoined = joined(result.computedGeometry.get("tieJoin"));
    if (!tieSource || tieSource.kind !== "bezierCurve") throw new Error("expected tie Bezier");
    expect(tieJoined.segments[1]).toMatchObject({
      kind: "bezier",
      start: tieSource.segments[0].start,
      control1: tieSource.segments[0].control1,
      control2: tieSource.segments[0].control2,
      end: tieSource.segments[0].end
    });
  });

  it("retries once with the first path reversed and preserves authored-first priority", () => {
    const result = evaluateElements([
      point("openStart", 10, 0), point("openZero", 0, 0), point("openNext", 20, 0), point("openEnd", 30, 0),
      point("twoStart", 10, 10), point("twoZero", 0, 10), point("twoEnd", 20, 10),
      point("reverseStart", 10, 20), point("reverseZero", 0, 20), point("reverseNext", 20, 20), point("reverseEnd", 30, 20),
      point("triangleStart", 10, 40), point("triangleZero", 0, 40), point("triangleTop", 10, 50),
      point("ambiguousStart", 0, 60), point("ambiguousEnd", 10, 60),
      point("singleStart", 50, 0), point("singleEnd", 60, 0), point("tiePathStart", 70, 0),
      point("tieEnd", 80, 0), point("tieStart", 80 - 0.5e-9, 0), point("tieFinish", 80 + 0.5e-9, 0),
      point("insideStart", 10, 30), point("insideZero", 0, 30), point("insideNext", 10 + 0.5e-9, 30), point("insideEnd", 20, 30),
      point("outsideStart", 10, 40), point("outsideZero", 0, 40), point("outsideNext", 10 + 1.5e-9, 40), point("outsideEnd", 20, 40),
      line("openA", "openStart", "openZero"), line("openB", "openStart", "openNext"), line("openC", "openNext", "openEnd"),
      line("twoA", "twoStart", "twoZero"), line("twoB", "twoStart", "twoEnd"),
      line("reverseA", "reverseStart", "reverseZero"), line("reverseB", "reverseNext", "reverseStart"), line("reverseC", "reverseEnd", "reverseNext"),
      line("triangleA", "triangleStart", "triangleZero"), line("triangleB", "triangleStart", "triangleTop"), line("triangleC", "triangleTop", "triangleZero"),
      line("ambiguousA", "ambiguousStart", "ambiguousEnd"), line("ambiguousB", "ambiguousEnd", "ambiguousStart"),
      line("single", "singleStart", "singleEnd"), line("tieFirst", "tiePathStart", "tieEnd"), line("tied", "tieStart", "tieFinish"),
      line("insideA", "insideStart", "insideZero"), line("insideB", "insideNext", "insideEnd"),
      line("outsideA", "outsideStart", "outsideZero"), line("outsideB", "outsideNext", "outsideEnd"),
      join("openThree", ["openA", "openB", "openC"]), join("two", ["twoA", "twoB"]),
      join("startToEnd", ["reverseA", "reverseB", "reverseC"]),
      join("triangle", ["triangleA", "triangleB", "triangleC"], true),
      join("ambiguous", ["ambiguousA", "ambiguousB"]), join("singleJoin", ["single"]),
      join("tieJoin", ["tieFirst", "tied"]), join("insideJoin", ["insideA", "insideB"]),
      join("outsideJoin", ["outsideA", "outsideB"])
    ]);

    expect(result.errors.map((error) => error.elementId)).toEqual(["outsideJoin"]);
    expect(joined(result.computedGeometry.get("openThree")).segments.map(({ start, end }) => [start.x, end.x]))
      .toEqual([[0, 10], [10, 20], [20, 30]]);
    expect(joined(result.computedGeometry.get("two")).segments.map(({ start, end }) => [start.x, end.x]))
      .toEqual([[0, 10], [10, 20]]);
    expect(joined(result.computedGeometry.get("startToEnd")).segments.map(({ start, end }) => [start.x, end.x]))
      .toEqual([[0, 10], [10, 20], [20, 30]]);
    expect(joined(result.computedGeometry.get("triangle"))).toMatchObject({
      start: { x: 0, y: 40 }, end: { x: 0, y: 40 }, closed: true,
      length: 20 + Math.sqrt(200), startTangentAngleDeg: 0, endTangentAngleDeg: 45
    });
    expect(joined(result.computedGeometry.get("triangle")).segments).toHaveLength(3);
    expect(joined(result.computedGeometry.get("ambiguous")).segments.map(({ start, end }) => [start.x, end.x]))
      .toEqual([[0, 10], [10, 0]]);
    expect(joined(result.computedGeometry.get("singleJoin")).segments[0])
      .toMatchObject({ start: { x: 50, y: 0 }, end: { x: 60, y: 0 } });
    expect(joined(result.computedGeometry.get("tieJoin")).segments[1])
      .toMatchObject({ start: { x: 80 - 0.5e-9, y: 0 }, end: { x: 80 + 0.5e-9, y: 0 } });
    expect(joined(result.computedGeometry.get("insideJoin")).end?.x).toBe(20);
    expect(result.computedGeometry.has("outsideJoin")).toBe(false);
    expect(result.computedGeometry.get("openA")).toMatchObject({ start: { x: 10, y: 0 }, end: { x: 0, y: 0 } });
  });

  it("retries after closure failure alone and preserves unsnapped source coordinates", () => {
    const result = evaluateElements([
      point("aStart", 0, 160), point("aEnd", 1.5e-9, 160),
      point("bStart", 0.75e-9, 160), point("bEnd", 2e-9, 160),
      line("closureA", "aStart", "aEnd"), line("closureB", "bStart", "bEnd"),
      join("open", ["closureA", "closureB"]),
      join("closed", ["closureA", "closureB"], true)
    ]);

    expect(result.errors).toEqual([]);
    const open = joined(result.computedGeometry.get("open"));
    const closed = joined(result.computedGeometry.get("closed"));
    expect(open).toMatchObject({ start: { x: 0, y: 160 }, end: { x: 2e-9, y: 160 }, closed: false });
    expect(open.length).toBeCloseTo(2.75e-9, 16);
    expect(open.segments.map(({ start, end }) => [start.x, start.y, end.x, end.y]))
      .toEqual([[0, 160, 1.5e-9, 160], [0.75e-9, 160, 2e-9, 160]]);
    expect(closed).toMatchObject({ start: { x: 1.5e-9, y: 160 }, end: { x: 2e-9, y: 160 }, closed: true });
    expect(closed.length).toBeCloseTo(2.75e-9, 16);
    expect(closed.segments.map(({ start, end }) => [start.x, start.y, end.x, end.y]))
      .toEqual([[1.5e-9, 160, 0, 160], [0.75e-9, 160, 2e-9, 160]]);
    expect(result.computedGeometry.get("closureA")).toMatchObject({
      start: { x: 0, y: 160 }, end: { x: 1.5e-9, y: 160 }
    });
    expect(result.computedGeometry.get("closureB")).toMatchObject({
      start: { x: 0.75e-9, y: 160 }, end: { x: 2e-9, y: 160 }
    });
  });

  it("reverses first Bezier, directed-arc, and multi-primitive paths without changing their sources", () => {
    const result = evaluateElements([
      point("curveStart", 10, 0), point("curveEnd", 0, 0), point("curveNext", 20, 0),
      point("arcCenter", 0, 100), point("arcTailStart", 0, 110), point("arcTailEnd", 0, 120),
      point("multiStart", 10, 200), point("multiMiddle", 10, 210), point("multiEnd", 0, 210), point("multiTailEnd", 20, 200),
      bezier("curve", "curveStart", "curveEnd", 180, 2, 180, 3),
      line("curveTail", "curveStart", "curveNext"),
      arc("directedArc", "arcCenter", 90, 0, "clockwise"),
      line("arcTail", "arcTailStart", "arcTailEnd"),
      polyline("multi", ["multiStart", "multiMiddle", "multiEnd"]),
      line("multiTail", "multiStart", "multiTailEnd"),
      join("curveJoined", ["curve", "curveTail"]),
      join("arcJoined", ["directedArc", "arcTail"]),
      join("multiJoined", ["multi", "multiTail"])
    ]);

    expect(result.errors).toEqual([]);
    const curveSource = result.computedGeometry.get("curve");
    if (!curveSource || curveSource.kind !== "bezierCurve") throw new Error("expected source Bezier");
    expect(joined(result.computedGeometry.get("curveJoined"))).toMatchObject({
      start: { x: 0, y: 0 }, end: { x: 20, y: 0 }, length: 20,
      startTangentAngleDeg: 0, endTangentAngleDeg: 180,
      segments: [
        { kind: "bezier", start: { x: 0, y: 0 }, control1: { x: 3, y: expect.closeTo(0, 10) }, control2: { x: 8, y: expect.closeTo(0, 10) }, end: { x: 10, y: 0 }, length: 10 },
        { kind: "line", start: { x: 10, y: 0 }, end: { x: 20, y: 0 }, length: 10 }
      ]
    });
    expect(curveSource.segments[0]).toMatchObject({
      start: { x: 10, y: 0 }, control1: { x: 8, y: expect.closeTo(0, 10) }, control2: { x: 3, y: expect.closeTo(0, 10) }, end: { x: 0, y: 0 }
    });

    const arcSource = result.computedGeometry.get("directedArc");
    if (!arcSource || arcSource.kind !== "arcLine") throw new Error("expected source directed arc");
    expect(joined(result.computedGeometry.get("arcJoined"))).toMatchObject({
      start: { x: 10, y: 100 }, end: { x: 0, y: 120 }, length: 10 + 5 * Math.PI,
      startTangentAngleDeg: 90, endTangentAngleDeg: 270,
      segments: [
        { kind: "arc", startAngleDeg: 0, sweepAngleDeg: 90, start: { x: 10, y: 100 }, end: { x: expect.closeTo(0, 10), y: 110 }, length: 5 * Math.PI },
        { kind: "line", start: { x: 0, y: 110 }, end: { x: 0, y: 120 }, length: 10 }
      ]
    });
    expect(arcSource).toMatchObject({ startAngleDeg: 90, sweepAngleDeg: -90 });

    const multiSource = result.computedGeometry.get("multi");
    if (!multiSource || multiSource.kind !== "polyline") throw new Error("expected source multi-primitive path");
    expect(joined(result.computedGeometry.get("multiJoined"))).toMatchObject({
      start: { x: 0, y: 210 }, end: { x: 20, y: 200 }, length: 30,
      startTangentAngleDeg: 0, endTangentAngleDeg: 180,
      segments: [
        { kind: "line", start: { x: 0, y: 210 }, end: { x: 10, y: 210 }, length: 10 },
        { kind: "line", start: { x: 10, y: 210 }, end: { x: 10, y: 200 }, length: 10 },
        { kind: "line", start: { x: 10, y: 200 }, end: { x: 20, y: 200 }, length: 10 }
      ]
    });
    expect(multiSource.segments.map(({ start, end }) => ({
      start: { x: start.x, y: start.y }, end: { x: end.x, y: end.y }
    }))).toEqual([
      { start: { x: 10, y: 200 }, end: { x: 10, y: 210 } },
      { start: { x: 10, y: 210 }, end: { x: 0, y: 210 } }
    ]);
  });

  it("reverses Bezier controls, directed arcs, broad paths, and nested joins exactly", () => {
    const result = evaluateElements([
      point("a", 0, 0), point("b", 10, 0), point("arcCenter", 0, 0),
      point("curveStart", 0, 10), point("curveEnd", 10, 0),
      point("prefixStart", -10, 0), point("nestedStart", 20, 0), point("nestedMiddle", 10, 0),
      line("first", "a", "b"), bezier("curve", "curveStart", "curveEnd"),
      arc("arc", "arcCenter", 90, 0, "clockwise"),
      polyline("broad", ["nestedStart", "nestedMiddle", "b"]),
      line("prefix", "prefixStart", "a"), line("nestedA", "nestedMiddle", "a"), line("nestedB", "nestedStart", "nestedMiddle"),
      join("curveJoin", ["first", "curve"]), join("arcJoin", ["first", "arc"]),
      join("broadJoin", ["first", "broad"]),
      join("nested", ["nestedB", "nestedA"]), join("nestedJoin", ["prefix", "nested"])
    ]);

    const curveSource = result.computedGeometry.get("curve");
    if (!curveSource || curveSource.kind !== "bezierCurve") throw new Error("expected curve");
    expect(joined(result.computedGeometry.get("curveJoin")).segments[1]).toMatchObject({
      kind: "bezier",
      start: curveSource.segments[0].end,
      control1: curveSource.segments[0].control2,
      control2: curveSource.segments[0].control1,
      end: curveSource.segments[0].start
    });

    const arcSegment = joined(result.computedGeometry.get("arcJoin")).segments[1];
    expect(arcSegment).toMatchObject({ kind: "arc", startAngleDeg: 0, sweepAngleDeg: 90 });
    expect(arcSegment.start.x).toBeCloseTo(10);
    expect(arcSegment.start.y).toBeCloseTo(0);
    expect(arcSegment.end.x).toBeCloseTo(0);
    expect(arcSegment.end.y).toBeCloseTo(10);

    const broadSource = result.computedGeometry.get("broad");
    const broadJoined = joined(result.computedGeometry.get("broadJoin"));
    if (!broadSource || broadSource.kind !== "polyline") throw new Error("expected polyline");
    expect(broadJoined.segments.slice(1)).toEqual(broadSource.segments.slice().reverse().map((segment) => ({
      kind: "line",
      start: segment.end,
      end: segment.start,
      length: segment.length
    })));
    expect(joined(result.computedGeometry.get("nestedJoin")).segments.map((segment) => [segment.start.x, segment.end.x])).toEqual([
      [-10, 0], [0, 10], [10, 20]
    ]);
  });

  it("validates open and closed continuity without synthesizing a closing segment", () => {
    const valid = evaluateElements([
      point("a", 0, 0), point("b", 10, 0), point("c", 10, 10),
      line("ab", "a", "b"), line("bc", "b", "c"), line("ca", "c", "a"),
      join("closed", ["ab", "bc", "ca"], true)
    ]);
    expect(joined(valid.computedGeometry.get("closed")).segments).toHaveLength(3);
    expect(joined(valid.computedGeometry.get("closed")).closed).toBe(true);

    const invalid = evaluateElements([
      point("a", 0, 0), point("b", 10, 0), point("c", 20, 0),
      line("ab", "a", "b"), line("bc", "b", "c"), join("closed", ["ab", "bc"], true)
    ]);
    expect(invalid.computedGeometry.has("closed")).toBe(false);
    expect(invalid.errors.at(-1)?.message).toContain("closed: true");
  });

  it("fails empty, disabled, and discontinuous dependencies while resolving later geometry", () => {
    expect(evaluateElements([join("empty", [])]).computedGeometry.has("empty")).toBe(false);
    expect(evaluateElements([
      point("a", 0, 0), point("b", 1, 0), point("c", 4, 0), point("d", 5, 0),
      line("one", "a", "b"), line("two", "c", "d"), join("bad", ["one", "two"])
    ]).computedGeometry.has("bad")).toBe(false);
    expect(evaluateElements([
      point("a", 0, 0), point("b", 1, 0), line("source", "a", "b", "disabled"), join("disabled", ["source"])
    ]).computedGeometry.has("disabled")).toBe(false);
    expect(evaluateElements([
      join("late", ["source"]), point("a", 0, 0), point("b", 1, 0), line("source", "a", "b")
    ]).computedGeometry.has("late")).toBe(true);
  });

  it("accepts path[] and rejects strict line[] covariance", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line Base = segment(start: A, end: B)",
      "const namedPaths: path[] = [Base]",
      "const namedLines: line[] = [Base]",
      "line InlineJoined = join(paths: [Base], closed: false)",
      "line NamedPathJoined = join(paths: namedPaths, closed: false)",
      "line CovariantJoined = join(paths: namedLines, closed: false)"
    ].join("\n");
    const parsed = parseDsl(source);
    const compiled = compileDslDocument(source, {
      preparsed: parsed,
      assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `joined-test:${index}`]))
    });
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.document?.elements.filter((element) => element.type === "joinedPath")).toHaveLength(3);

    const strict = `${source}\nconst strictJoined: line[] = [InlineJoined]`;
    const strictParsed = parseDsl(strict);
    const strictCompiled = compileDslDocument(strict, {
      preparsed: strictParsed,
      assignedStatementIds: new Map(strictParsed.statements.map((_, index) => [index, `joined-strict:${index}`]))
    });
    expect(strictCompiled.diagnostics.some((diagnostic) => diagnostic.message.includes("line"))).toBe(true);
  });
});
