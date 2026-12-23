import { describe, expect, it } from "vitest";
import { compileDslToElements } from "@nuinuicad/nui-language";
import { documentDslRefs, serializeElementsToDsl } from "@nuinuicad/nui-language";
import { serializeElementStatementLogical } from "@nuinuicad/nui-language";
import { createCadElement } from "@nuinuicad/nui-language";
import { referenceAnchor } from "../model/pointAnchors";

// 決定論的なIDを明示して要素を組み立て、フラット出力のバイト列を固定する。
// serializer共通化後も、正規化された nui1 の参照を安定して出力する
// 回帰テスト。
const buildElements = () => {
  const result = compileDslToElements(
    [
      "point A = coordinate(x: 0,y: 0, id: p1)",
      "point inGroup = coordinate(x: 1,y: 1, id: p9)",
      "point B = offset(from: A, dx: 10, dy: -(210 / 4), id: p2)",
      "point C = polar(from: A,angle: -45,distance: 80, id: p3)",
      "line AB = segment(start: A,end: B, id: l1)",
      "line shoulder = polar(start: A,angle: -12,length: 130, id: l2)",
      "arc armhole = arc(center: A,radius: 120,start: 0,end: -90, id: a1)",
      "point D = between(start: A,end: B,ratio: 0.5, id: p4)",
      "point E = onLine(from: AB.end,distance: 20, id: p5)",
      "point X = intersection(line1: AB,line2: shoulder,index: 0,extensions: false, id: p6)",
      "point H = tangentOffset(line: armhole,base: A,angle: 90,distance: 12, id: p7)",
      "arc r = corner(end1: AB.end, end2: shoulder.start,radius: 10,index: 0, id: a2)",
      "line lower = split(source: armhole, at: D, id: l3)",
      "line seam = offset(sources: [AB, shoulder],distance: 10,side: @left,closed: false, id: l5)",
      "curve neckline = bezier(start: A,end: B,startAngle: -90,startLength: 35,endAngle: 180,endLength: 45,intermediates: [knot(point: C, angle: 45, incoming: 20, outgoing: 25)], id: c1)",
      "arc three = through(point1: A,point2: B,point3: C,start: 180,end: 270, id: a3)",
      'text label = label(text: "前中心",anchor: A,size: 4, id: t1)',
      "line sym = mirrorCopy(axis1: A,axis2: B,baseLines: [AB], id: e3)",
      "if (1) {",
      "}",
      "for i in range(min: 0, max: 4, step: 1, id: e7) {",
      "}",
      'image img = image(source: "assets/ref.png",origin: A,scale: 1,angleDeg: 0,mirrorX: false, id: e8)',
      "point hidden = coordinate(x: 5,y: 5, id: p8)"
    ].join("\n"),
    { elements: [] }
  );
  expect(
    result.diagnostics
      .filter((item) => item.severity === "error")
      .map((item) => `${item.line}: ${item.message}`)
  ).toEqual([]);
  // These five runtime element shapes are retained only as an internal
  // serializer regression fixture. Their removed bare-call source syntax is
  // intentionally not accepted by the compiler anymore.
  const legacy = (type: "edge" | "extendTrim" | "move" | "symmetricMove", id: string) =>
    createCadElement(type, result.elements, { createId: () => id });
  const edge = {
    ...legacy("edge", "e1"),
    name: "",
    endpoint1: { lineId: "l1", endpointKey: "start" as const },
    endpoint2: { lineId: "l2", endpointKey: "end" as const },
    intersectionIndex: 0
  };
  const extend = {
    ...legacy("extendTrim", "l4"),
    name: "",
    endpoint: { lineId: "l2", endpointKey: "end" as const },
    point: referenceAnchor("p5")
  };
  const move = {
    ...legacy("move", "e4"),
    name: "",
    baseLineIds: ["l1"],
    startPoint: referenceAnchor("p1"),
    endPoint: referenceAnchor("p2"),
    scale: 1,
    angleDeg: 0,
    mirrorX: false
  };
  const mirrorMove = {
    ...legacy("symmetricMove", "e5"),
    name: "",
    baseLineIds: ["l1"],
    axisPoint1: referenceAnchor("p1"),
    axisPoint2: referenceAnchor("p2")
  };
  const copy = { ...createCadElement("copyLine", result.elements, { createId: () => "e2" }), name: "cp", startPoint: referenceAnchor("p1"), endPoint: referenceAnchor("p2"), baseLineIds: ["l1"] };
  // Historical internal flat serializer oracle: construct the retired
  // model fields explicitly, never by enabling old public source.
  const elements = [{id:"g1",name:"前身頃",type:"group" as const,activity:"visible" as const},
    ...result.elements.map(e=>e.id==="p9"?{...e,parentGroupId:"g1"}:e.id==="p8"?{...e,enabled:false,activity:"disabled" as const}:e)];
  elements.splice(elements.findIndex((element) => element.id === "e3"), 0, edge, copy);
  elements.splice(elements.findIndex((element) => element.id === "l5"), 0, extend);
  const firstContainer = elements.findIndex((element) => element.type === "conditionalGroup");
  elements.splice(firstContainer, 0, move, mirrorMove);
  return elements;
};

describe("serializeElementsToDsl flat output", () => {
  it("keeps the flat id-based output canonical", () => {
    const elements = buildElements();
    const serialized = serializeElementsToDsl(elements);
    expect(serialized).toContain("transformCopy cp(");
    expect(serialized).not.toContain("copy(");
    expect(serialized).toMatchInlineSnapshot(`
      "group 前身頃 (id: g1)
      point A = coordinate(
        x: 0,
        y: 0,
        id: p1,
      )
      point inGroup = coordinate(
        x: 1,
        y: 1,
        id: p9,
        parent: g1,
      )
      point B = offset(
        from: p1,
        dx: 10,
        dy: -(210 / 4),
        id: p2,
      )
      point C = polar(
        from: p1,
        angle: -45,
        distance: 80,
        id: p3,
      )
      line AB = segment(
        start: p1,
        end: p2,
        id: l1,
      )
      line shoulder = polar(
        start: p1,
        angle: -12,
        length: 130,
        id: l2,
      )
      arc armhole = arc(
        center: p1,
        radius: 120,
        start: 0,
        end: -90,
        direction: @counterclockwise,
        id: a1,
      )
      point D = between(
        start: p1,
        end: p2,
        ratio: 0.5,
        id: p4,
      )
      point E = onLine(
        from: l1.end,
        distance: 20,
        id: p5,
      )
      point X = intersection(
        line1: l1,
        line2: l2,
        index: 0,
        extensions: false,
        id: p6,
      )
      point H = tangentOffset(
        line: a1,
        base: p1,
        angle: 90,
        distance: 12,
        id: p7,
      )
      arc r = corner(
        end1: l1.end,
        end2: l2.start,
        radius: 10,
        index: 0,
        id: a2,
      )
      line lower = split(
        source: a1,
        at: p4,
        id: l3,
      )
      extend l2.end(
        to: p5,
      )
      line seam = offset(
        sources: [l1, l2],
        distance: 10,
        side: @left,
        closed: false,
        suppressTrimWarnings: false,
        id: l5,
      )
      curve neckline = bezier(
        start: p1,
        end: p2,
        startAngle: -90,
        startLength: 35,
        endAngle: 180,
        endLength: 45,
        intermediates: [knot(point: p3, angle: 45, incoming: 20, outgoing: 25)],
        id: c1,
      )
      arc three = through(
        point1: p1,
        point2: p2,
        point3: p3,
        start: 180,
        end: 270,
        id: a3,
      )
      text label = label(
        text: "前中心",
        anchor: p1,
        size: 4,
        id: t1,
      )
      edge [l1.start, l2.end](
        index: 0,
      )
      transformCopy cp(
        startPoint: p1,
        endPoint: p2,
        scale: 1,
        angleDeg: 0,
        mirrorX: false,
        parts: [part: l1],
      )
      line sym = mirrorCopy(
        axis1: p1,
        axis2: p2,
        baseLines: [l1],
        id: e3,
      )
      move [l1](
        from: p1,
        to: p2,
        scale: 1,
        angleDeg: 0,
        mirrorX: false,
      )
      mirrorMove [l1](
        axis1: p1,
        axis2: p2,
      )
      if (1)
      for i in range(min: 0, max: 4, step: 1)
      image img = image(
        source: "assets/ref.png",
        origin: p1,
        naturalWidthPx: 1,
        naturalHeightPx: 1,
        sourceDpi: 300,
        targetPixelsPerMm: 11.811023622047244,
        scale: 1,
        angleDeg: 0,
        mirrorX: false,
        id: e8,
      )
      point hidden = coordinate(
        x: 5,
        y: 5,
        enabled: false,
        id: p8,
      )"
    `);
  });


});

describe("serializeElementStatementLogical with documentDslRefs", () => {
  const statementByName = (name: string) => {
    const elements = buildElements();
    const refs = documentDslRefs(elements);
    const element = elements.find((item) => item.name === name);
    expect(element).toBeDefined();
    return serializeElementStatementLogical(element!, refs);
  };

  it("writes name-based references without id/parent attributes", () => {
    expect(statementByName("AB")).toBe("line AB = segment(start: A, end: B)");
    expect(statementByName("B")).toBe("point B = offset(from: A, dx: 10, dy: -(210 / 4))");
    expect(statementByName("inGroup")).toBe("point inGroup = coordinate(x: 1, y: 1)");
    expect(statementByName("X")).toBe("point X = intersection(line1: AB, line2: shoulder, index: 0, extensions: false)");
    expect(statementByName("seam")).toBe("line seam = offset(sources: [AB, shoulder], distance: 10, side: @left, closed: false, suppressTrimWarnings: false)");
  });

  it("serializes exactly the four named Bezier knot fields", () => {
    expect(statementByName("neckline")).toBe(
      "curve neckline = bezier(start: A, end: B, startAngle: -90, startLength: 35, endAngle: 180, endLength: 45, intermediates: [knot(point: C, angle: 45, incoming: 20, outgoing: 25)])"
    );
  });

  it("keeps dangling references as raw id tokens without throwing", () => {
    const elements = buildElements();
    const refs = documentDslRefs(elements);
    const line = elements.find((item) => item.name === "AB");
    expect(line).toBeDefined();
    const dangling = {
      ...line!,
      startPoint: { mode: "reference", pointId: "freePoint-gone" }
    } as typeof line & object;
    expect(serializeElementStatementLogical(dangling as never, refs)).toBe("line AB = segment(start: freePoint-gone, end: B)");
  });
});

it("#2178 round-trips an explicit hyphenated point and a derived endpoint without serializing them as names", () => {
  const source = [
    "nui 1", "point = coordinate(x: 0, y: 1, id: pinned-b)",
    "point B = coordinate(x: 3, y: 4, id: pinned-c)",
    "line L = segment(start: pinned-b, end: B, id: pinned-line)",
    "point Again = offset(from: pinned-line.start, dx: 3, dy: 4, id: pinned-out)"
  ].join("\n");
  const first = compileDslToElements(source, { elements: [] });
  expect(first.diagnostics).toEqual([]);
  const output = serializeElementsToDsl(first.elements);
  expect(output.split("\n")[0]).toBe("point = coordinate(");
  expect(output).toContain("id: pinned-b,");
  expect(output).toContain("from: pinned-line.start");
  const second = compileDslToElements(output, { elements: [] });
  expect(second.diagnostics).toEqual([]);
  expect(second.elements.find(element => element.id === "pinned-line")).toMatchObject({
    startPoint: { mode: "reference", pointId: "pinned-b" }
  });
  expect(second.elements.find(element => element.id === "pinned-out")).toMatchObject({
    fromPoint: { mode: "derived", elementId: "pinned-line", pointKey: "start" }
  });
});
