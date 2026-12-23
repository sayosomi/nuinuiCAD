import { projectCanvasLayerPresentation, canvasLayerVisibleElementIds } from "../model/canvasLayerPresentation";
import { describe, expect, it } from "vitest";
import { compileDslDocument, serializeDocumentToDsl } from "@nuinuicad/nui-language";
import { parseDslSnapshot } from "@nuinuicad/nui-language";
import { buildEvaluationOptions } from "./productionEvaluationContext";
import { evaluateElements } from "./evaluate";
import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";

const compile = (source: string, authored?: true) => {
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 0 }, authored);
  return compileDslDocument(source, {
    preparsed: parsed,
    stagedRootScalarReferenceRoles: authored,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `say294:${index}`]))
  });
};

describe("SAY-294 geometry value drawable materialization", () => {
  it("parses, lowers, evaluates, and preserves independent point/line/path identities", () => {
    const compiled = compile([
      "nui 1",
      "point P = coordinate(x: 1, y: 2)",
      "point P2 = from(source: P)",
      "line L = segment(start: P, end: (11, 2))",
      "line L2 = from(source: L)",
      "path B = from(source: L)",
      "const source:path = L",
      "path C = from(source: source)"
    ].join("\n"));

    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(compiled.document?.elements.map((element) => element.type)).toEqual([
      "freePoint", "materializedPoint", "line", "materializedLine", "materializedPath", "materializedPath"
    ]);
    const serialized = serializeDocumentToDsl(compiled.document!, 1);
    expect(serialized).toContain("point P2 = from(");
    expect(serialized).toContain("source: P");
    expect(serialized).toContain("path C = from(");
    expect(serialized).toContain("source: source");
    // The model serializer owns drawable/materialized statements. Immutable
    // value declarations remain source-only, so the canonical source keeps
    // the original const declaration alongside this serialized element slice.
    expect(compile([
      "nui 1",
      "const source:path = L",
      ...serialized.split("\n").slice(1)
    ].join("\n")).diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const sourceTargets = compiled.geometryInputTargetsByElementId;
    expect(sourceTargets?.get(compiled.document!.elements[1]!.id)?.get("source")).toMatchObject({
      kind: "drawable",
      elementId: compiled.document!.elements[0]!.id,
      geometryType: "point"
    });
    expect(sourceTargets?.get(compiled.document!.elements[5]!.id)?.get("source")).toMatchObject({
      kind: "geometryValue",
      geometryType: "path"
    });

    const options = buildEvaluationOptions({ compiledDocument: compiled as LastGoodDslDocument, evaluationLimitIndex: undefined });
    const result = evaluateElements(compiled.document!.elements, options);
    expect(result.errors).toEqual([]);
    expect(result.computedGeometry.get(compiled.document!.elements[1]!.id)).toMatchObject({
      kind: "point", elementId: compiled.document!.elements[1]!.id, x: 1, y: 2
    });
    expect(result.computedGeometry.get(compiled.document!.elements[3]!.id)).toMatchObject({
      kind: "line", elementId: compiled.document!.elements[3]!.id, start: { x: 1, y: 2 }, end: { x: 11, y: 2 }
    });
    expect(result.computedGeometry.get(compiled.document!.elements[4]!.id)).toMatchObject({
      kind: "line", elementId: compiled.document!.elements[4]!.id, start: { x: 1, y: 2 }, end: { x: 11, y: 2 }
    });
  });

  it("enforces directional interfaces and rejects optional geometry at the source slot", () => {
    const compiled = compile([
      "nui 1",
      "point P = coordinate(x: 1, y: 2)",
      "line L = segment(start: P, end: (11, 2))",
      "path Wide = from(source: L)",
      "line Narrow = from(source: Wide)",
      "const maybe: point? = P",
      "point Invalid = from(source: maybe)"
    ].join("\n"));
    expect(compiled.diagnostics.map((diagnostic) => diagnostic.code)).toEqual(expect.arrayContaining([
      "module-geometry-type-mismatch",
      "module-optional-value-required"
    ]));
  });

  it("resolves base, named, final, and shorthand stages without sharing recipe identity", () => {
    const compiled = compile([
      "nui 1",
      "line A = segment(start: (0, 0), end: (10, 0))",
      "const A_base: line = A",
      "move A(from: (0, 0), to: (10, 0))",
      "const A_moved: line = A",
      "line BaseCopy = from(source: A_base)",
      "line NamedCopy = from(source: A_moved)",
      "line ExplicitFinal = from(source: A_moved)",
      "line FinalCopy = from(source: A)",
      "move NamedCopy (from: (10, 0), to: (30, 0))"
    ].join("\n"));
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const evaluation = evaluateElements(
      compiled.document!.elements,
      buildEvaluationOptions({ compiledDocument: compiled as LastGoodDslDocument, evaluationLimitIndex: undefined })
    );
    expect(evaluation.errors).toEqual([]);
    const geometry = (name: string) => {
      const element = compiled.document!.elements.find((candidate) => candidate.name === name)!;
      return evaluation.computedGeometry.get(element.id)!;
    };
    expect(geometry("BaseCopy")).toMatchObject({ start: { x: 0 }, end: { x: 10 } });
    expect(geometry("NamedCopy")).toMatchObject({ start: { x: 30 }, end: { x: 40 } });
    expect(geometry("ExplicitFinal")).toMatchObject({ start: { x: 10 }, end: { x: 20 } });
    expect(geometry("FinalCopy")).toMatchObject({ start: { x: 10 }, end: { x: 20 } });
    expect(geometry("A")).toMatchObject({ start: { x: 10 }, end: { x: 20 } });
  });

  it("keeps base selected through a root immutable alias consumed by materialization", () => {
    const compiled = compile([
      "nui 1",
      "line A = segment(start: (11, 23), end: (20, 35))",
      "const A_base: line = A",
      "move A (from: (0, 0), to: (7, -3))",
      "const G: line = A_base",
      "line Material = from(source: G)"
    ].join("\n"));
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const evaluation = evaluateElements(compiled.document!.elements,
      buildEvaluationOptions({ compiledDocument: compiled as LastGoodDslDocument, evaluationLimitIndex: undefined }));
    expect(evaluation.errors).toEqual([]);
    expect(evaluation.computedGeometry.get(compiled.document!.elements[1]!.id)).toMatchObject({
      start: { x: 11, y: 23 }, end: { x: 20, y: 35 }
    });
  });

  it("reevaluates live sources and preserves concrete broad-path families", () => {
    const compileAndEvaluate = (source: string) => {
      const compiled = compile(source);
      const evaluation = evaluateElements(
        compiled.document!.elements,
        buildEvaluationOptions({ compiledDocument: compiled as LastGoodDslDocument, evaluationLimitIndex: undefined })
      );
      return { compiled, evaluation };
    };
    const first = compileAndEvaluate([
      "nui 1",
      "point P = coordinate(x: 1, y: 2)",
      "point Copy = from(source: P)",
      "arc Arc = arc(center: (0, 0), radius: 10, start: 0, end: 90)",
      "const arcSource:path = Arc",
      "path ArcCopy = from(source: Arc)",
      "path ArcValueCopy = from(source: arcSource)"
    ].join("\n"));
    const second = compileAndEvaluate([
      "nui 1",
      "point P = coordinate(x: 7, y: 8)",
      "point Copy = from(source: P)",
      "arc Arc = arc(center: (0, 0), radius: 10, start: 0, end: 90)",
      "path ArcCopy = from(source: Arc)"
    ].join("\n"));
    expect(first.compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(second.compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const firstCopy = first.compiled.document!.elements.find((element) => element.name === "Copy")!;
    const secondCopy = second.compiled.document!.elements.find((element) => element.name === "Copy")!;
    expect(first.evaluation.computedGeometry.get(firstCopy.id)).toMatchObject({ x: 1, y: 2, elementId: firstCopy.id });
    expect(second.evaluation.computedGeometry.get(secondCopy.id)).toMatchObject({ x: 7, y: 8, elementId: secondCopy.id });
    const firstArcCopy = first.compiled.document!.elements.find((element) => element.name === "ArcCopy")!;
    const arcGeometry = first.evaluation.computedGeometry.get(firstArcCopy.id)!;
    expect(arcGeometry).toMatchObject({ kind: "arcLine", elementId: firstArcCopy.id, radius: 10 });
    expect((arcGeometry as Extract<typeof arcGeometry, { kind: "arcLine" }>).center.elementId).toBe(`${firstArcCopy.id}:center`);
    const firstArcValueCopy = first.compiled.document!.elements.find((element) => element.name === "ArcValueCopy")!;
    expect(first.evaluation.computedGeometry.get(firstArcValueCopy.id)).toMatchObject({
      kind: "arcLine",
      elementId: firstArcValueCopy.id,
      radius: 10
    });
  });

  it("keeps disabled materialization unavailable while hidden materialization evaluates", () => {
    const compiled = compile([
      "nui 1",
      "point P = coordinate(x: 1, y: 2)",
      "if (false) {", "point Disabled = from(source: P)", "}",
      "layer HiddenLayer", "point Hidden in HiddenLayer = from(source: P)"
    ].join("\n"));
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const evaluation = evaluateElements(
      compiled.document!.elements,
      buildEvaluationOptions({ compiledDocument: compiled as LastGoodDslDocument, evaluationLimitIndex: undefined })
    );
    const disabled = compiled.document!.elements.find((element) => element.name === "Disabled")!;
    const hidden = compiled.document!.elements.find((element) => element.name === "Hidden")!;
    expect(evaluation.computedGeometry.has(disabled.id)).toBe(false);
    expect(evaluation.computedGeometry.get(hidden.id)).toMatchObject({ elementId: hidden.id, x: 1, y: 2 });
    expect(evaluation.effectiveVisibleElementIds).toContain(hidden.id);
    const layers=projectCanvasLayerPresentation({compiledDocument:compiled,elements:compiled.document!.elements,evaluation});
    const layer=layers.layers.find(row=>row.name==="HiddenLayer")!;
    expect(canvasLayerVisibleElementIds(evaluation.effectiveVisibleElementIds!,{...layers,hiddenLayerIds:new Set([layer.id])})).not.toContain(hidden.id);
  });

  it("projects compiled endpoint targets before materializing the selected geometry", () => {
    const compiled = compile([
      "nui 1",
      "line Head = segment(start: (2, 3), end: (12, 3))",
      "curve Bend = bezier(start: (12, 3), end: (32, 15), startAngle: 0, startLength: 6, endAngle: 0, endLength: 8)",
      "line Route = join(paths: [Head, Bend], closed: false)",
      "point RouteEnd = from(source: Route#end)",
      "point RouteStart = from(source: Route#start)",
      "const RouteAlias: path = Route",
      "point AliasPathEnd = from(source: RouteAlias#end)",
      "const EndpointAlias: point = Route#end",
      "point AliasPointCopy = from(source: EndpointAlias)",
      "line Segment = segment(start: (40, 5), end: (55, 10))",
      "point SegmentEnd = from(source: Segment#end)",
      "line Staged = segment(start: (60, 5), end: (70, 10))",
      "const Staged_base: line = Staged",
      "move Staged(from: (0, 0), to: (100, -20))",
      "const Staged_shifted: line = Staged",
      "point BaseEnd = from(source: Staged_base#end)",
      "point DrawablePoint = coordinate(x: 80, y: 9)",
      "point DrawablePointCopy = from(source: DrawablePoint)",
      "const PurePoint: point = coordinate(x: 90, y: 11)",
      "point PurePointCopy = from(source: PurePoint)",
      "path WholeRoute = from(source: Route)",
      "point OnRouteEnd = onLine(from: Route#end, ratio: 0)",
      "const EndX: number = RouteEnd#x",
      "const EndY: number = RouteEnd#y"
    ].join("\n"), true);
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const element = (name: string) => compiled.document!.elements.find((candidate) => candidate.name === name)!;
    const sourceTarget = (name: string) => compiled.geometryInputTargetsByElementId
      ?.get(element(name).id)
      ?.get("source");

    expect(sourceTarget("RouteEnd")).toMatchObject({
      kind: "drawable", geometryType: "line", pointKey: "end", stagePath: ["final"]
    });
    expect(sourceTarget("BaseEnd")).toMatchObject({
      kind: "geometryValue", geometryType: "line", pointKey: "end"
    });
    expect(sourceTarget("AliasPathEnd")).toMatchObject({
      kind: "geometryValue", geometryType: "path", pointKey: "end"
    });
    expect(sourceTarget("AliasPointCopy")).toMatchObject({ kind: "geometryValue", geometryType: "point" });

    const evaluation = evaluateElements(
      compiled.document!.elements,
      buildEvaluationOptions({ compiledDocument: compiled as LastGoodDslDocument, evaluationLimitIndex: undefined })
    );
    expect(evaluation.errors).toEqual([]);
    const geometry = (name: string) => evaluation.computedGeometry.get(element(name).id);
    expect(geometry("RouteEnd")).toMatchObject({ kind: "point", elementId: element("RouteEnd").id, x: 32, y: 15 });
    expect(geometry("RouteStart")).toMatchObject({ kind: "point", x: 2, y: 3 });
    expect(geometry("AliasPathEnd")).toMatchObject({ kind: "point", x: 32, y: 15 });
    expect(geometry("AliasPointCopy")).toMatchObject({ kind: "point", x: 32, y: 15 });
    expect(geometry("SegmentEnd")).toMatchObject({ kind: "point", x: 55, y: 10 });
    expect(geometry("BaseEnd")).toMatchObject({ kind: "point", x: 70, y: 10 });
    expect(geometry("Staged")).toMatchObject({ kind: "line", end: { x: 170, y: -10 } });
    expect(geometry("DrawablePointCopy")).toMatchObject({ kind: "point", x: 80, y: 9 });
    expect(geometry("PurePointCopy")).toMatchObject({ kind: "point", x: 90, y: 11 });
    expect(geometry("WholeRoute")).toMatchObject({ kind: "joinedPath", segments: expect.any(Array) });
    expect(geometry("OnRouteEnd")).toMatchObject({ kind: "point", x: 32, y: 15 });

    const scalarValue = (name: string) => {
      const binding = compiled.bindingAnalysis?.catalog.bindings.find(
        (candidate) => candidate.kind === "typed" && candidate.name === name
      );
      return binding && evaluation.computedScalarBindings?.get(binding.id);
    };
    expect(scalarValue("EndX")).toMatchObject({ status: "ok", value: { kind: "number", value: 32 } });
    expect(scalarValue("EndY")).toMatchObject({ status: "ok", value: { kind: "number", value: 15 } });
  });
});

it("rekeys shared polyline vertices once per materialized drawable", () => {
  const compiled = compile([
    "nui 1", "point A=coordinate(x:0,y:0)", "point B=coordinate(x:10,y:0)",
    "line Route=polyline(points:[B,A,B])", "path Copy=from(source:Route)", "path Again=from(source:Copy)"
  ].join("\n"), true);
  if (!compiled.document) throw Error("Expected a materializable polyline");
  const result = evaluateElements(compiled.document.elements,
    buildEvaluationOptions({ compiledDocument: compiled as LastGoodDslDocument, evaluationLimitIndex: undefined }));
  expect(result.errors).toEqual([]);
  const [a, b, route, copy, again] = compiled.document.elements;
  for (const owner of [copy!, again!]) {
    const path = result.computedGeometry.get(owner.id);
    if (path?.kind !== "polyline") throw Error("Missing materialized polyline");
    for (const [actual, original] of [[path.start, b!], [path.segments[0]!.start, b!], [path.segments[0]!.end, a!],
      [path.segments[1]!.start, a!], [path.segments[1]!.end, b!], [path.end, b!]] as const) {
      expect(actual).toMatchObject({ elementId: owner.id + ":" + original.id, name: owner.name + "." + original.id });
    }
  }
  expect(result.computedGeometry.get(route!.id)).toMatchObject({ start: { elementId: b!.id }, end: { elementId: b!.id } });
});
