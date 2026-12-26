import { describe, expect, it } from "vitest";
import {
  compileDslDocument,
  layoutElementTree,
  parseDslDocument,
  queryDslFormatting,
  serializeDocumentToDsl,
  type ImmutableGeometryCarryTargetPlan
} from "@nuinuicad/nui-language";
import {
  propertyBindingOccurrenceKey
} from "@nuinuicad/nui-language";
import { geometryValueOccurrenceKey } from "@nuinuicad/nui-language";
import { TEXT_TEMPLATE_HOLE_TYPE_MISMATCH_CODE } from "@nuinuicad/nui-language";
import {
  emptyDocument,
  expectSemanticallyEqualDocuments,
  roundTrip
} from "@nuinuicad/nui-language";
import { documentDslRefs } from "@nuinuicad/nui-language";
import { resolveTypedDependencyGraphRuntime } from "@nuinuicad/nui-language";
import sampleFixture from "./__fixtures__/sample.nui?raw";

it("#1831 passes the same numeric inputs to the CAD model with or without source-only annotations", () => {
  const plain = [
    "nui 1",
    "namespace G {",
    "  point P = coordinate(x: 5, y: 0)",
    "}",
    "group Geometry = G::*",
    "layout L(scale: 2) {",
    "  place Geometry(at: (1, -2))",
    "}",
    "print Output(layout: L, layers: [default], paper: a4, overlap: 3)"
  ].join("\n");
  const annotated = plain
    .replace("x: 5,", "x: 5(step: 0.1, max: 10),")
    .replace("scale: 2)", "scale: 2(min: 1))")
    .replace("(1, -2)", "(1(step: 0.5), -2(step: 1, max: 0))")
    .replace("overlap: 3)", "overlap: 3(step: 0.1))");
  const options = { assignedStatementIds: new Map([[1, "group"], [2, "point"], [4, "set"], [5, "layout"], [6, "place"], [8, "print"]]) };
  const control = compileDslDocument(plain, options);
  const candidate = compileDslDocument(annotated, options);
  expect(control.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
  expect(candidate.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
  expect(candidate.document?.elements.find(element => element.name === "P")).toMatchObject({ x: 5, y: 0 });
  expect(candidate.document?.layouts).toEqual(control.document?.layouts);
  const printValues = (document: typeof control.document) => document?.printOutputs?.map(output => ({
    ...output, layers: output.layers.map(layer => ({ ...layer, sourceSpan: null }))
  }));
  expect(printValues(candidate.document)).toEqual(printValues(control.document));
});

it("#1831 diagnoses malformed options on real geometry and output attributes", () => {
  const source = [
    "nui 1",
    "namespace G {",
    "  point P = coordinate(x: 5(step: 0), y: 0)",
    "}",
    "group Geometry = G::*",
    "layout L(scale: 2(min: 3, max: 1)) {",
    "  place Geometry(at: (1, 2(step: 0)))",
    "}",
    "print Output(layout: L, layers: [default], paper: a4, overlap: 3(max: bad))"
  ].join("\n");
  const errors = compileDslDocument(source).diagnostics.filter(diagnostic => diagnostic.code === "invalid-number-literal-options");
  expect(new Set(errors.map(diagnostic => diagnostic.line))).toEqual(new Set([3, 6, 7, 9]));
});

it.each(["", "(step: 0.1)"])("#1831 Style uses literal const values and keeps domains (%s)", suffix => {
  const source = [
    "nui 1",
    `const W: number = 1.5${suffix}`,
    `const Opacity: number = 0.5${suffix}`,
    "style S {", "  width: W,", "  fillOpacity: Opacity,", "}",
    "line Edge [S] = segment(start: (0, 0), end: (10, 0))"
  ].join("\n");
  const compiled = compileDslDocument(source);
  expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
  expect(compiled.document?.modifiers).toEqual([{
    name: "S",
    widthPx: 1.5,
    fillOpacity: 0.5,
    sourceIdentity: expect.any(String),
    scalarSources: {
      widthPx: { name: "W", identity: expect.any(String) },
      fillOpacity: { name: "Opacity", identity: expect.any(String) }
    }
  }]);
  const invalid = source.replace("1.5", "-1.5").replace("0.5", "1.5");
  expect(compileDslDocument(invalid).diagnostics.map(d => d.code)).toEqual(expect.arrayContaining([
    "style-const-invalid-width", "style-const-invalid-fill-opacity"
  ]));
});

it.each(["", "(step: 1)"])("#1831 preserves output's decimal fast path (%s)", suffix => {
  const compiled = compileDslDocument([
    "nui 1", "namespace G {", "  point P = coordinate(x: 0, y: 0)", "}",
    "group Geometry = G::*", `layout L(scale: 1e2${suffix}) {`, `  place Geometry(at: (0, 0), scale: 2.${suffix})`, "}"
  ].join("\n"));
  expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
  expect(compiled.document?.layouts[0]).toMatchObject({ scale: 100, placements: [{ scale: 2 }] });
});

it.each(["5(step: 1)6", "5(step: 1).2"])("#1831 rejects extra numeric tokens after a suffix (%s)", expression => {
  const source = ["nui 1", "namespace G {", `  point P = coordinate(x: ${expression}, y: 0)`, "}",
    "group Geometry = G::*", `layout L(scale: ${expression}) {`, "  place Geometry(at: (0, 0))", "}"].join("\n");
  expect(new Set(compileDslDocument(source).diagnostics.filter(d => d.code === "invalid-number-literal-options").map(d => d.line)))
    .toEqual(new Set([3, 6]));
});

it("#1831 rejects suffixes on nonnumeric tokens and leaves quoted/comment lookalikes untouched", () => {
  const valid = compileDslDocument([
    "nui 1",
    'const Caption: string = "5(step: 0)" // 5(step: 0)',
    'text T = label(text: "fixed 5(step: 0)", anchor: none, size: 3)'
  ].join("\n"), { assignedStatementIds: new Map([[1, "caption"], [2, "string-bad"]]) });
  expect(valid.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  expect(valid.document?.elements.find(e => e.name === "T")).toMatchObject({ text: "fixed 5(step: 0)" });
  const invalid = compileDslDocument([
    "nui 1", "style ColorBad {", "  color: #123456(step: 1),", "}"
  ].join("\n"));
  expect(invalid.diagnostics.find(d => d.code === "style-color-fixed-invalid")?.severity).toBe("error");
});

describe("dslDocument round-trip matrix", () => {
  it("round-trips freePoint via coordinate literal", () => {
    const { document, parsed } = roundTrip("point A = coordinate(x: 12.5,y: -30)");
    expectSemanticallyEqualDocuments(document, { ...document, elements: parsed.elements });
  });

  it("round-trips offsetPoint via name reference and expression", () => {
    const { document, parsed } = roundTrip(["point A = coordinate(x: 0,y: 0)", "point B = offset(from: A, dx: 12, dy: -(12 * 2))"].join("\n"));
    expectSemanticallyEqualDocuments(document, { ...document, elements: parsed.elements });
  });

  it("round-trips polarOffsetPoint", () => {
    const { document, parsed } = roundTrip(["point A = coordinate(x: 0,y: 0)", "point B = polar(from: A,angle: 45,distance: 10)"].join("\n"));
    expectSemanticallyEqualDocuments(document, { ...document, elements: parsed.elements });
  });

  it("round-trips divisionPoint by ratio and by distance", () => {
    const { document, parsed } = roundTrip(
      ["point A = coordinate(x: 0,y: 0)", "point B = coordinate(x: 100,y: 0)", "point M1 = between(start: A,end: B,ratio: 0.5)", "point M2 = between(start: A,end: B,distance: 30)"].join("\n")
    );
    expectSemanticallyEqualDocuments(document, { ...document, elements: parsed.elements });
  });

  it("round-trips lineDivisionPoint via derived endpoint anchor", () => {
    const { document, parsed } = roundTrip(
      ["point A = coordinate(x: 0,y: 0)", "point B = coordinate(x: 100,y: 0)", "line AB = segment(start: A,end: B)", "point M = onLine(from: AB.end,distance: 10)"].join("\n")
    );
    expectSemanticallyEqualDocuments(document, { ...document, elements: parsed.elements });
  });

  it("round-trips intersectionPoint by qualified line ids", () => {
    const { document, parsed } = roundTrip(
      [
        "point A = coordinate(x: 0,y: 0)",
        "point B = coordinate(x: 100,y: 0)",
        "point C = coordinate(x: 0,y: 100)",
        "point D = coordinate(x: 100,y: 100)",
        "line AB = segment(start: A,end: B)",
        "line CD = segment(start: C,end: D)",
        "point X = intersection(line1: AB,line2: CD,index: 0,extensions: true)"
      ].join("\n")
    );
    expectSemanticallyEqualDocuments(document, { ...document, elements: parsed.elements });
  });

  it("round-trips lineTangentOffsetPoint", () => {
    const { document, parsed } = roundTrip(
      ["point A = coordinate(x: 0,y: 0)", "arc c = arc(center: A,radius: 50,start: 0,end: 180)", "point H = tangentOffset(line: c,base: A,angle: 30,distance: 5)"].join("\n")
    );
    expectSemanticallyEqualDocuments(document, { ...document, elements: parsed.elements });
  });

  it("keeps multi-token numeric expressions intact across a round-trip", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 100, y: 0)",
      "line AB = segment(start: A, end: B)",
      "point Polar = polar(from: A, angle: 0, distance: 1)",
      "line Length = polar(start: A, angle: 0, length: 1)",
      "arc Arc = arc(center: A, radius: 1, start: 0, end: 90)",
      "point Tail = tangentOffset(line: AB, base: A, angle: 0, distance: 1)",
      "if (true) {",
      "  point ConditionalPoint = coordinate(x: 0, y: 0)",
      "}"
    ].join("\n");
    const initialResult = compileDslDocument(source, { stagedRootScalarReferenceRoles: true });
    expect(initialResult.diagnostics).toEqual([]);
    expect(initialResult.document).not.toBeNull();
    const initial = initialResult.document!;
    const baseLine = initial.elements.find((element) => element.name === "AB" && element.type === "line")!;
    const expression = (value: string) => ({ kind: "expression" as const, expression: value });
    const elements = initial.elements.map((element) => {
      if (element.name === "Polar" && element.type === "polarOffsetPoint") {
        return { ...element, angleDeg: expression("1 + 2"), distance: expression("sqrt(9) + 1") };
      }
      if (element.name === "Length" && element.type === "angleLengthLine") {
        return { ...element, length: expression("- (2 * 3)") };
      }
      if (element.name === "Arc" && element.type === "arcLine") {
        return { ...element, radius: expression("10 / 2"), endAngleDeg: expression("45 + 45") };
      }
      if (element.name === "Tail" && element.type === "lineTangentOffsetPoint") {
        return { ...element, distance: expression(`- (${baseLine.id}.length / 5)`) };
      }
      if (element.type === "conditionalGroup") {
        return { ...element, condition: expression(`${baseLine.id}.length > 0 &&  2 > 1`) };
      }
      return element;
    });
    const document = { ...initial, elements };
    const serialized = serializeDocumentToDsl(document, 1, { stagedAuthoredEndpoints: true });
    const compiled = compileDslDocument(serialized, { stagedRootScalarReferenceRoles: true });

    expect(serialized).toContain("angle: 1 + 2");
    expect(serialized).toContain("distance: sqrt(9) + 1");
    expect(serialized).toContain("length: - (2 * 3)");
    expect(serialized).toContain("radius: 10 / 2");
    expect(serialized).toContain("AB#length > 0  and");
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const compiledTail = compiled.document!.elements.find((element) => element.name === "Tail");
    const compiledCondition = compiled.document!.elements.find((element) => element.type === "conditionalGroup");
    expect(compiledTail).toMatchObject({
      distance: { kind: "expression", expression: expect.stringContaining(" / 5)") }
    });
    expect(compiledCondition).toMatchObject({
      condition: { kind: "expression", expression: expect.stringContaining(" and   2 > 1") }
    });
  });

  it("round-trips line via segment() and angleLengthLine via polar()", () => {
    const { document, parsed } = roundTrip(
      ["point A = coordinate(x: 0,y: 0)", "point B = coordinate(x: 100,y: 0)", "line AB = segment(start: A,end: B)", "line shoulder = polar(start: A,angle: -12,length: 130)"].join("\n")
    );
    expectSemanticallyEqualDocuments(document, { ...document, elements: parsed.elements });
  });

  it("round-trips arcLine, threePointArcLine, cornerRadiusArcLine", () => {
    const { document, parsed } = roundTrip(
      [
        "point A = coordinate(x: 0,y: 0)",
        "point B = coordinate(x: 50,y: 50)",
        "point C = coordinate(x: 100,y: 0)",
        "line AB = segment(start: A,end: B)",
        "line BC = segment(start: B,end: C)",
        "arc simple = arc(center: A,radius: 30,start: 0,end: 90)",
        "arc three = through(point1: A,point2: B,point3: C,start: 0,end: 180)",
        "arc corner = corner(end1: AB.end, end2: BC.start,radius: 10,index: 0)"
      ].join("\n")
    );
    expectSemanticallyEqualDocuments(document, { ...document, elements: parsed.elements });
  });

  it("round-trips edge and extendTrim", () => {
    const { document, parsed } = roundTrip(
      [
      "point A = coordinate(x: 0,y: 0)",
      "point B = coordinate(x: 100,y: 0)",
      "point C = coordinate(x: 150,y: 0)",
      "line AB = segment(start: A,end: B)",
      "line BC = segment(start: B,end: C)",
      "edge [AB.end, BC.start](index: 0)",
      "line AB_joined = from(source: AB)",
      "line BC_joined = from(source: BC)",
      "extend AB.end(to: C)",
      "line AB_extended = from(source: AB)"
    ].join("\n")
    );
    expectSemanticallyEqualDocuments(document, { ...document, elements: parsed.elements });
  });

  it("round-trips bezierCurve with intermediate points", () => {
    const { document, parsed } = roundTrip(
      [
        "point A = coordinate(x: 0,y: 0)",
        "point B = coordinate(x: 100,y: 0)",
        "point C = coordinate(x: 50,y: 30)",
        "curve neckline = bezier(start: A,end: B,startAngle: -90,startLength: 35,endAngle: 180,endLength: 45,intermediates: [knot(point: C, angle: 45, incoming: 20, outgoing: 25)])"
      ].join("\n")
    );
    expectSemanticallyEqualDocuments(document, { ...document, elements: parsed.elements });
  });

  it("round-trips offsetLine, splitLine", () => {
    const { text, document, parsed } = roundTrip(
      [
        "point A = coordinate(x: 0,y: 0)",
        "point B = coordinate(x: 100,y: 0)",
        "point C = coordinate(x: 50,y: 0)",
        "line AB = segment(start: A,end: B)",
        "line seam = offset(sources: [AB],distance: 10,side: @left,closed: false,suppressTrimWarnings: true)",
        "line lower = split(source: AB, at: C)"
      ].join("\n")
    );
    expectSemanticallyEqualDocuments(document, { ...document, elements: parsed.elements });
    expect(text).toContain("suppressTrimWarnings: true");
  });

  it("round-trips symmetricCopyLine, move, symmetricMove", () => {
    const { document, parsed, text } = roundTrip(
      [
      "point A = coordinate(x: 0,y: 0)",
      "point B = coordinate(x: 100,y: 0)",
      "line AB = segment(start: A,end: B)",
      "line sym = mirrorCopy(axis1: A,axis2: B,baseLines: [AB])",
      "move AB(from: A, to: B, scale: 1, angleDeg: 0, mirrorX: false)",
      "line AB_moved = from(source: AB)",
      "mirrorMove AB(axis1: A, axis2: B)",
      "line AB_mirrored = from(source: AB)"
    ].join("\n")
    );
    expectSemanticallyEqualDocuments(document, { ...document, elements: parsed.elements });
    expect(text).toContain("mirrorCopy(");
  });

  it("round-trips image", () => {
    const { document, parsed } = roundTrip(
      'image img = image(source: "assets/ref.png",origin: (0, 0),scale: 1,angleDeg: 0,mirrorX: false)'
    );
    expectSemanticallyEqualDocuments(document, { ...document, elements: parsed.elements });
  });

  it("round-trips text with quoted body and derived anchor", () => {
    const { document, parsed } = roundTrip(["point A = coordinate(x: 0,y: 0)", 'text label = label(text: "前中心",anchor: A,size: 4)'].join("\n"));
    expectSemanticallyEqualDocuments(document, { ...document, elements: parsed.elements });
  });

  it("round-trips text containing a newline as an escaped single DSL line", () => {
    const { text, parsed } = roundTrip(["point A = coordinate(x: 0,y: 0)", 'text label = label(text: "一行目\\n二行目",anchor: A,size: 4)'].join("\n"));
    expect(text).toContain('text: "一行目\\n二行目"');
    expect(parsed.elements.find((element) => element.name === "label")).toMatchObject({
      type: "text",
      text: "一行目\n二行目"
    });
  });

});

describe("dslDocument nesting", () => {
  it("round-trips nested groups", () => {
    const source = [
      "namespace 前身頃 {",
      "  point A = coordinate(x: 0,y: 0)",
      "  namespace 襟 {",
      "    point B = coordinate(x: 1,y: 1)",
      "  }",
      "  point C = coordinate(x: 2,y: 2)",
      "}"
    ].join("\n");
    const { document, parsed } = roundTrip(source);
    expectSemanticallyEqualDocuments(document, { ...document, elements: parsed.elements });
    expect(parsed.elements.map((element) => element.type)).toEqual(["freePoint", "freePoint", "freePoint"]);
  });

  it("round-trips if/else branches", () => {
    const source = ["if (true) {", "  point A = coordinate(x: 0,y: 0)", "} else {", "  point B = coordinate(x: 1,y: 1)", "}"].join("\n");
    const { document, parsed } = roundTrip(source);
    expectSemanticallyEqualDocuments(document, { ...document, elements: parsed.elements });
  });

  it("round-trips for blocks", () => {
    const source = ["for i in range(min: 0, max: 2, step: 1) {", "  point P = coordinate(x: i * 10,y: 0)", "}"].join("\n");
    const { document, parsed } = roundTrip(source);
    expectSemanticallyEqualDocuments(document, { ...document, elements: parsed.elements });
  });

  it("round-trips deeply nested group/if/for combinations", () => {
    const source = [
      "namespace 外 {",
      "  if (true) {",
      "    for i in range(min: 0, max: 1, step: 1) {",
      "      point P = coordinate(x: i,y: 0)",
      "    }",
      "  } else {",
      "    point Q = coordinate(x: 0,y: 0)",
      "  }",
      "}"
    ].join("\n");
    const { document, parsed } = roundTrip(source);
    expectSemanticallyEqualDocuments(document, { ...document, elements: parsed.elements });
  });
});

describe("dslDocument unnamed elements", () => {
  it("round-trips unnamed elements at the root", () => {
    const source = ["point = coordinate(x: 0,y: 0)", "point = coordinate(x: 5,y: 5)"].join("\n");
    const { document, parsed } = roundTrip(source);
    expect(parsed.elements.map((element) => element.name)).toEqual(["", ""]);
    expectSemanticallyEqualDocuments(document, { ...document, elements: parsed.elements });
  });

  it("rejects unnamed legacy Group blocks, while unnamed drawables remain valid", () => {
    const compiled = compileDslDocument("nui 1\ngroup {\n  point A = coordinate(x:0,y:0)\n}");
    expect(compiled.diagnostics.map(d=>d.code)).toContain("namespace-group-block-retired");
    expect(compiled.document).toBeNull();
  });
});

describe("dslDocument legacy palette syntax", () => {
  it("rejects top-level color statements", () => {
    const parsed = parseDslDocument(["nui 1", 'color main ("#112233", name: "本体")'].join(String.fromCharCode(10)));
    expect(parsed.diagnostics.some((item) => item.severity === "error")).toBe(true);
    expect(parsed.document).toBeNull();
  });
});

describe("dslDocument canonical blocks", () => {
  it("adds a trailing comma to every argument in canonical multi-line calls", () => {
    const compiled = compileDslDocument("nui 1\npoint A = coordinate(\n  x: 0,\n  y: 0\n)");
    expect(compiled.diagnostics.filter((item) => item.severity === "error")).toEqual([]);
    expect(serializeDocumentToDsl(compiled.document!, 1)).toContain(
      "point A = coordinate(\n  x: 0,\n  y: 0,\n)"
    );
  });

});

describe("dslDocument layoutElementTree ElementTreeRow shape", () => {
  it("bakes a container's `{` onto its own header row and emits multi-line vertical-call rows for regular elements", () => {
    const source = ["nui 1", "if (true) {", "  point A = coordinate(x: 0, y: 0)", "  point B = coordinate(x: 1, y: 1)", "}"].join("\n");
    const compiled = compileDslDocument(source);
    const document = compiled.document!;
    const refs = documentDslRefs(document.elements);
    const rows = layoutElementTree(document.elements, refs, document.evaluationLimitIndex);

    // There is no separate "blockStart" row: a container's own header
    // row carries its `{` on its last physical line.
    expect(rows.map((row) => row.role)).toEqual(["statement", "statement", "statement", "blockEnd"]);

    const groupRow = rows[0];
    expect(groupRow.lines).toEqual(["if (true) {"]);
    expect(groupRow.argKeys).toEqual([null]);

    // Regular (non-container) elements now serialize as vertical calls:
    // header line, one arg per line, closing `)` line.
    const pointARow = rows[1];
    expect(pointARow.lines).toEqual(["  point A = coordinate(", "    x: 0,", "    y: 0,", "  )"]);
    expect(pointARow.argKeys).toEqual([null, "x", "y", null]);

    expect(rows[2].lines).toEqual(["  point B = coordinate(", "    x: 1,", "    y: 1,", "  )"]);
    expect(rows.find((row) => row.role === "blockEnd")!.lines).toEqual(["}"]);
  });
});

describe("dslDocument idempotence", () => {
  it("is a fixed point for a rich hand-written namespace Source", () => {
    const first = parseDslDocument(sampleFixture);
    expect(first.diagnostics.filter(item => item.severity === "error")).toEqual([]);
    expect(() => serializeDocumentToDsl(first.document!, 1)).toThrow("正規Source");
    const options = { insertSpaces: true, tabSize: 2 };
    const edits = queryDslFormatting({ normalizedSource: sampleFixture, options });
    const canonical = [...edits].sort((a,b)=>b.range.from-a.range.from)
      .reduce((text,edit)=>text.slice(0,edit.range.from)+edit.newText+text.slice(edit.range.to),sampleFixture);
    const second = parseDslDocument(canonical);
    expect(second.diagnostics.filter(item=>item.severity==="error")).toEqual([]);
    expect(queryDslFormatting({ normalizedSource: canonical, options })).toEqual([]);
    expectSemanticallyEqualDocuments(first.document!,second.document!);
  });

  it("is a fixed point for an empty document", () => {
    const canonical = serializeDocumentToDsl(emptyDocument(), 1);
    const parsed = parseDslDocument(canonical);
    expect(parsed.diagnostics.filter((item) => item.severity === "error")).toEqual([]);
    expect(serializeDocumentToDsl(parsed.document!, 1)).toBe(canonical);
  });

  it("rejects the retired flat Group source rather than synthesizing parent fallback", () => {
    const candidate = compileDslDocument("nui 1\ngroup G (id: g1) {\n}\npoint B = coordinate(x:2,y:2,parent:g1)");
    expect(candidate.document).toBeNull();
    expect(candidate.diagnostics.map(d=>d.code)).toContain("namespace-group-block-retired");
  });
});

describe("dslDocument version handling", () => {
  it("rejects a missing nui header", () => {
    const parsed = parseDslDocument("point A = coordinate(x: 0, y: 0)");
    expect(parsed.document).toBeNull();
    expect(parsed.diagnostics.some((item) => item.message.includes("nui"))).toBe(true);
  });

  it("rejects an empty document", () => {
    const parsed = parseDslDocument("");
    expect(parsed.document).toBeNull();
    expect(parsed.diagnostics.some((item) => item.severity === "error")).toBe(true);
  });

  it("accepts nui 1 as the only supported major version", () => {
    const v1 = compileDslDocument("nui 1\npoint A = coordinate(x: 0, y: 0)");
    expect(v1.document).not.toBeNull();
    expect(v1.majorVersion).toBe(1);
  });

  it.each([2, 3, 4, 5])("rejects unsupported major version %s and lists supported major 1", (major) => {
    const parsed = parseDslDocument(`nui ${major}\npoint A = coordinate(x: 0, y: 0)`);
    expect(parsed.document).toBeNull();
    expect(parsed.diagnostics.some((item) => item.message.includes(`未対応のDSLバージョンです: ${major}(対応: 1)`))).toBe(true);
  });

  it("rejects a non-numeric version", () => {
    const parsed = parseDslDocument("nui abc");
    expect(parsed.document).toBeNull();
    expect(parsed.diagnostics.some((item) => item.message.includes("不正なDSLバージョン"))).toBe(true);
  });

  it("rejects a duplicate nui statement and leaves majorVersion unresolved", () => {
    const compiled = compileDslDocument(["nui 1", "nui 1", "point A = coordinate(x: 0, y: 0)"].join("\n"));
    expect(compiled.document).toBeNull();
    expect(compiled.majorVersion).toBeNull();
    expect(compiled.diagnostics.some((item) => item.message.includes("先頭に1つだけ"))).toBe(true);
  });

  it("accepts a valid nui 1 header with a leading comment", () => {
    const parsed = parseDslDocument(["// comment before header is not allowed to precede nui", "nui 1", "point A = coordinate(x: 0, y: 0)"].join("\n"));
    // comments do not produce statements, so nui 1 is still the first statement
    expect(parsed.document).not.toBeNull();
  });

  it("keeps majorVersion resolved even when an unrelated body statement is fatal", () => {
    // A valid nui 1 header, but the body has a known-fatal DivisionPlacement
    // conflict (both distance and ratio given) unrelated to the header itself.
    const compiled = compileDslDocument(
      [
        "nui 1",
        "point A = coordinate(x: 0, y: 0)",
        "point B = coordinate(x: 10, y: 0)",
        "point Both = between(start: A, end: B, distance: 4, ratio: 0.25)"
      ].join("\n")
    );
    expect(compiled.document).toBeNull();
    expect(compiled.majorVersion).toBe(1);
    expect(compiled.diagnostics.some((item) => item.severity === "error")).toBe(true);
  });

  it("serializes the current major without regenerating the removed nui 4 header", () => {
    const serialized = serializeDocumentToDsl(emptyDocument(), 1);
    expect(serialized.startsWith("nui 1")).toBe(true);
    expect(serialized).not.toContain("nui 4");
  });
});

describe("compileDslDocument facade", () => {
  it("matches parseDslDocument output (wrapper equivalence, IDs are per-parse)", () => {
    const compiled = compileDslDocument(sampleFixture);
    const parsed = parseDslDocument(sampleFixture);
    expectSemanticallyEqualDocuments(parsed.document!, compiled.document!);
    expect(parsed.diagnostics).toEqual(compiled.diagnostics);
  });

  it("returns a null statementMap alongside error diagnostics", () => {
    const compiled = compileDslDocument("point A = coordinate(x: 0, y: 0)");
    expect(compiled.document).toBeNull();
    expect(compiled.statementMap).toBeNull();
    expect(compiled.statements.length).toBeGreaterThan(0);
    expect(compiled.sourceLines).toEqual(["point A = coordinate(x: 0, y: 0)"]);
  });

  it("builds statement line ranges, else lines, and indent depths for the sample fixture", () => {
    const compiled = compileDslDocument(sampleFixture);
    expect(compiled.diagnostics.filter((item) => item.severity === "error")).toEqual([]);
    const map = compiled.statementMap!;
    const document = compiled.document!;

    const infoOf = (name: string) => {
      const element = document.elements.find((item) => item.name === name);
      expect(element, name).toBeDefined();
      const info = map.byElementId.get(element!.id);
      expect(info, name).toBeDefined();
      return info!;
    };

    const nsIndex = compiled.statements.findIndex(statement => statement.kind === "namespace" && statement.name === "前身頃");
    expect(map.statements[nsIndex]).toMatchObject({ line: 12, range: { startLine: 12, endLine: 45 }, indentDepth: 0 });
    expect(map.elementIdByStatementIndex.has(nsIndex)).toBe(false);
    const conditional = document.elements.find((item) => item.type === "conditionalGroup");
    expect(conditional).toBeDefined();
    expect(map.byElementId.get(conditional!.id)).toMatchObject({
      line: 27,
      range: { startLine: 27, endLine: 37 },
      elseLine: 32,
      indentDepth: 1
    });
    expect(infoOf("C")).toMatchObject({ line: 28, endLine: 31, indentDepth: 2 });
    expect(infoOf("D")).toMatchObject({ line: 33, endLine: 36, indentDepth: 2 });
    const loop = document.elements.find((item) => item.type === "forGroup");
    expect(loop).toBeDefined();
    expect(map.byElementId.get(loop!.id)).toMatchObject({ range: { startLine: 39, endLine: 44 }, indentDepth: 1 });
    expect(infoOf("after")).toMatchObject({ line: 54, endLine: 57, range: { startLine: 54, endLine: 54 }, indentDepth: 0 });

    // 全要素がstatementMapに載る(無名要素含む)。
    expect(map.byElementId.size).toBe(document.elements.length);
    const unnamed = document.elements.find((item) => item.name === "" && item.type === "freePoint");
    expect(map.byElementId.get(unnamed!.id)).toMatchObject({ line: 47 });
  });

  it("keys non-element statements and records section ends for the sample fixture", () => {
    const compiled = compileDslDocument(sampleFixture);
    const map = compiled.statementMap!;

    expect(map.byKey.get("version")).toMatchObject({ line: 1 });
    expect(map.byKey.has("atStop")).toBe(false);

    expect(map.sectionEnds).toEqual({ version: 1, layers: 7, elements: 57 });
  });

  it("rejects a trailing stop instead of adding a statement-map boundary", () => {
    const source = ["nui 1", "point A = coordinate(x: 0, y: 0)", "stop"].join("\n");
    const compiled = compileDslDocument(source);
    expect(compiled.document).toBeNull();
    expect(compiled.statementMap).toBeNull();
    expect(compiled.diagnostics.some((item) => item.message.includes("有効な構文ではありません"))).toBe(true);
  });

  it("injects assignedElementIds while letting explicit id= win", () => {
    const source = ["nui 1", "", "point A = coordinate(x: 0, y: 0)", "point B = coordinate(x: 1, y: 1, id: pinned-b)"].join("\n");
    const baseline = compileDslDocument(source);
    expect(baseline.document!.elements.map((item) => item.name)).toEqual(["A", "B"]);

    // 文index: 0=version, 1=A, 2=B
    const compiled = compileDslDocument(source, {
      assignedElementIds: new Map([
        [1, "assigned-a"],
        [2, "assigned-b-ignored"]
      ])
    });
    expect(compiled.document!.elements.map((item) => item.id)).toEqual(["assigned-a", "pinned-b"]);
    expect(compiled.statementMap!.elementIdByStatementIndex.get(1)).toBe("assigned-a");
    expect(compiled.statementMap!.elementIdByStatementIndex.get(2)).toBe("pinned-b");
  });
});

describe("dslDocument golden fixture", () => {
  it("parses the sample fixture without diagnostics and preserves key structure", () => {
    const parsed = parseDslDocument(sampleFixture);
    expect(parsed.diagnostics.filter((item) => item.severity === "error")).toEqual([]);
    const document = parsed.document!;
    expect(document.elements.some(element => element.name === "前身頃")).toBe(false);
    expect(document.requiresAuthoredSource).toBe(true);
    expect(document.evaluationLimitIndex).toBeUndefined();
  });
});

describe("nui 1 retired enabled/visible syntax", () => {
  it.each(["visible","enabled"] as const)("rejects authored %s and keeps ordinary geometry active", key => {
    const source = `nui 1\npoint A = coordinate(x:0,y:0, ${key}:false)`;
    const invalid = parseDslDocument(source);
    expect(invalid.diagnostics.map(d=>d.code)).toContain(`retired-activity-element-${key}`);
    expect(invalid.document).toBeNull();
    const good = compileDslDocument("nui 1\npoint A = coordinate(x:0,y:0)");
    expect(good.document?.elements[0]).toMatchObject({activity:"visible"});
    expect(serializeDocumentToDsl(good.document!,1)).not.toContain(key + ":");
  });
});

describe("nui 1 typed declaration wiring", () => {
  it("accepts const declarations with no diagnostics, staying out of document.elements", () => {
    // 型付き宣言のidentityはstatement reconcilerが供給する。直接compilerを
    // 呼ぶこの単体テストでも、その契約を明示して渡す。
    const compiled = compileDslDocument(
      ["nui 1", "const x: number = 1", "const 表示する: boolean = true", "point A = coordinate(x: 0, y: 0)"].join("\n"),
      {
        assignedStatementIds: new Map([
          [1, "test:typed:x"],
          [2, "test:typed:visible"]
        ])
      }
    );
    expect(compiled.diagnostics.filter((item) => item.severity === "error")).toEqual([]);
    expect(compiled.majorVersion).toBe(1);
    expect(compiled.document!.elements).toMatchObject([{ name: "A" }]);
    const declarations = compiled.statements.filter((item) => item.kind === "typedDeclaration");
    expect(declarations).toHaveLength(2);
  });
});

describe("Task 22 property binding wiring", () => {
  it("accepts schema-typed property bindings without a property-name allowlist", () => {
    const compiled = compileDslDocument(
      [
        "nui 1",
        'const パス: string = "x.png"',
        'image IMG = image(source: パス, origin: (0, 0), naturalWidthPx: 1, naturalHeightPx: 1, sourceDpi: 300, targetPixelsPerMm: 11.811023622047244, scale: 1, angleDeg: 0, mirrorX: false)'
      ].join("\n"),
      { assignedStatementIds: new Map([[1, "test:path"]]) }
    );
    expect(compiled.document).not.toBeNull();
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.propertyBindings?.get(propertyBindingOccurrenceKey(2, "sourcePath"))).toMatchObject({
      kind: "binding", type: { kind: "string" }, name: "パス"
    });
  });

});

describe("Task 26 text template wiring", () => {
  it("stores a compiled template on compiled.textTemplates for a typed string hole", () => {
    const compiled = compileDslDocument(
      ["nui 1", 'const ラベル: string = "前身頃"', 'text T = label(text: "${ラベル}を2枚カット", anchor: none, size: 3)'].join("\n"),
      { assignedStatementIds: new Map([[1, "test:label"]]) }
    );
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.document).not.toBeNull();
    const template = compiled.textTemplates?.get(propertyBindingOccurrenceKey(2, "text"));
    expect(template).toBeDefined();
    expect(template?.segments.some((segment) => segment.kind === "hole" && segment.holeKind === "string")).toBe(true);
  });

  it("still compiles textTemplates for a document with no typed declaration at all, unlike propertyBindings/bindingAnalysis", () => {
    const compiled = compileDslDocument(
      ["nui 1", 'text T = label(text: "cost \\{5\\} yen", anchor: none, size: 3)'].join("\n")
    );
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.document).not.toBeNull();
    expect(compiled.bindingAnalysis).toBeUndefined();
    expect(compiled.propertyBindings).toBeUndefined();
    const template = compiled.textTemplates?.get(propertyBindingOccurrenceKey(1, "text"));
    expect(template).toBeDefined();
    expect(template?.segments).toEqual([
      expect.objectContaining({ kind: "literal", cooked: "cost {5} yen" })
    ]);
  });

  it("accepts a boolean hole and stores the compiled boolean template", () => {
    const compiled = compileDslDocument(
      ["nui 1", "const 表示する: boolean = true", 'text T = label(text: "flag ${表示する}", anchor: none, size: 3)'].join("\n"),
      { assignedStatementIds: new Map([[1, "test:flag"]]) }
    );
    expect(compiled.document).not.toBeNull();
    expect(compiled.diagnostics.some((diagnostic) => diagnostic.code === TEXT_TEMPLATE_HOLE_TYPE_MISMATCH_CODE)).toBe(false);
    const template = compiled.textTemplates?.get(propertyBindingOccurrenceKey(2, "text"));
    expect(template).toBeDefined();
    expect(template?.segments.some((segment) => segment.kind === "hole" && segment.holeKind === "boolean")).toBe(true);
  });

  it("keeps the last-good document (null) and surfaces unterminated-interpolation for an unclosed hole", () => {
    const compiled = compileDslDocument(
      ["nui 1", 'text T = label(text: "prefix ${oops", anchor: none, size: 3)'].join("\n")
    );
    expect(compiled.document).toBeNull();
    expect(compiled.diagnostics).toEqual(
      expect.arrayContaining([expect.objectContaining({ severity: "error", code: "unterminated-interpolation" })])
    );
  });

});

describe("Task 36 typed dependency graph wiring", () => {
  it("schedules a root pure geometry carry seed by its resolved occurrence", () => {
    const compiled = compileDslDocument([
      "nui 1",
      "for i in range(min: 0, max: 1, step: 1) carry route: path = Seed {",
      "  next route = Seed",
      "}",
      "const CarryLength: number = route#length",
      "const Seed: path = segment(start: (0, 0), end: (3, 4))",
      "path Use = from(source: route)"
    ].join("\n"), {
      stagedRootScalarReferenceRoles: true,
      assignedElementIds: new Map([[1, "say493:loop"], [6, "say493:use"]]),
      assignedStatementIds: new Map([
        [1, "say493:loop"],
        [4, "say493:carry-length"],
        [5, "say493:seed"],
        [6, "say493:use"]
      ])
    });
    const loop = compiled.document?.elements.find((element) => element.type === "forGroup");
    const plan = [...(compiled.bindingVersions?.immutableForGroups?.values() ?? [])]
      .find((candidate) => candidate.geometryCarries?.length);
    const carry = plan?.geometryCarries?.[0];
    const graph = compiled.typedDependencyGraph;
    if (!loop || !plan || !carry || carry.initializerTarget.kind !== "geometryValue" || !graph) {
      throw new Error(`expected compiled root loop, geometry carry plan, and dependency graph: ${JSON.stringify({ diagnostics: compiled.diagnostics, loop, plan, graph: Boolean(graph) })}`);
    }

    const occurrenceId = geometryValueOccurrenceKey(carry.initializerTarget.occurrence);
    const seedEntries = compiled.geometryValueProgram?.filter((entry) =>
      geometryValueOccurrenceKey(entry.occurrence) === occurrenceId
    ) ?? [];
    expect(seedEntries).toHaveLength(1);
    expect(seedEntries[0]?.occurrence).toEqual(carry.initializerTarget.occurrence);
    expect(seedEntries[0]?.sourceStatementIndex).toBeGreaterThan(
      compiled.statementMap?.byElementId.get(loop.id)?.statementIndex ?? -1
    );
    expect(compiled.document?.elements.some((element) => element.name === "Seed")).toBe(false);

    const prerequisite = graph.edges.find((edge) =>
      edge.kind === "geometry" && edge.from.kind === "element" && edge.from.id === loop.id &&
      edge.to.kind === "geometry-value" && edge.to.id === occurrenceId
    );
    expect(prerequisite).toMatchObject({ requiredness: "required" });
    const dependencyOrder = resolveTypedDependencyGraphRuntime(graph, new Map()).dependencyOrder;
    expect(dependencyOrder.indexOf(`geometry-value:${occurrenceId}`)).toBeGreaterThanOrEqual(0);
    expect(dependencyOrder.indexOf(`element:${loop.id}`)).toBeGreaterThanOrEqual(0);
    expect(dependencyOrder.indexOf(`geometry-value:${occurrenceId}`)).toBeLessThan(
      dependencyOrder.indexOf(`element:${loop.id}`)
    );
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
  });

  it("retains typed if and exhaustive match geometry carry targets in the canonical plan", () => {
    const compiled = compileDslDocument([
      "nui 1",
      "point Seed = coordinate(x: 1, y: 2)",
      "point Alternate = coordinate(x: 7, y: 9)",
      "const chooseSeed: boolean = true",
      "const side: choice(left, right) = @right",
      "for i in range(min: 0, max: 0, step: 1) carry conditional: point = Seed carry selected: point = Seed {",
      "  next conditional = if (chooseSeed) { Seed } else { Alternate }",
      "  next selected = match side { @left => Alternate @right => Seed }",
      "}",
      "point Use = from(source: selected)"
    ].join("\n"), {
      assignedElementIds: new Map([[1, "say496:seed"], [2, "say496:alternate"], [5, "say496:loop"], [9, "say496:use"]]),
      assignedStatementIds: new Map([
        [1, "say496:seed"],
        [2, "say496:alternate"],
        [3, "say496:choose"],
        [4, "say496:side"],
        [5, "say496:loop"],
        [9, "say496:use"]
      ])
    });
    const loop = compiled.document?.elements.find((element) => element.id === "say496:loop");
    const plan = [...(compiled.bindingVersions?.immutableForGroups?.values() ?? [])]
      .find((candidate) => candidate.ownerStatementId === "say496:loop");
    const conditional = plan?.geometryCarries?.[0];
    const selected = plan?.geometryCarries?.[1];
    const graph = compiled.typedDependencyGraph;
    if (!loop || !plan || !conditional || !selected || !graph) {
      throw new Error(`expected conditional geometry carry descriptors: ${JSON.stringify({ diagnostics: compiled.diagnostics, plan, graph: Boolean(graph) })}`);
    }

    expect(conditional.nextTarget).toMatchObject({
      kind: "if",
      condition: { type: { kind: "boolean" } },
      thenTarget: { statementId: "say496:seed" },
      elseTarget: { statementId: "say496:alternate" }
    });
    expect(selected.nextTarget).toMatchObject({
      kind: "match",
      scrutinee: { type: { kind: "choice", options: ["left", "right"] } },
      arms: [
        { label: "left", target: { statementId: "say496:alternate" } },
        { label: "right", target: { statementId: "say496:seed" } }
      ]
    });
    expect(conditional.nextSourceOrder).toBeGreaterThanOrEqual(0);
    expect(selected.nextSourceOrder).toBeGreaterThanOrEqual(0);
    const guardedTargetEdges = graph.edges.filter((edge) =>
      edge.from.kind === "element" && edge.from.id === loop.id &&
      edge.activation?.guards.some((guard) => guard.controllerId.includes("geometry-carry"))
    );
    expect(guardedTargetEdges.map((edge) => edge.to.kind === "geometry-stage" ? edge.to.ownerId : edge.to.id)).toEqual(
      expect.arrayContaining(["say496:seed", "say496:alternate"])
    );
    expect(guardedTargetEdges.every((edge) => edge.requiredness === "conditional")).toBe(true);
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
  });

  it("keeps accepted construction leaves in direct, if, and choice-match carry plans", () => {
    const compiled = compileDslDocument([
      "nui 1",
      "const seed: point = coordinate(x: 1, y: 2)",
      "const choose: boolean = true",
      "const side: choice(left, right) = @right",
      "for i in range(min: 0, max: 0, step: 1) carry direct: point = seed carry branch: point = seed carry selected: point = seed {",
      "  next direct = coordinate(x: 3, y: 4)",
      "  next branch = if (choose) { coordinate(x: 5, y: 6) } else { seed }",
      "  next selected = match side { @left => coordinate(x: 7, y: 8) @right => coordinate(x: 9, y: 10) }",
      "}",
      "point Use = from(source: selected)"
    ].join("\n"), {
      assignedElementIds: new Map([[4, "say496:construction-loop"], [9, "say496:construction-use"]]),
      assignedStatementIds: new Map([
        [1, "say496:construction-seed"],
        [2, "say496:construction-choose"],
        [3, "say496:construction-side"],
        [4, "say496:construction-loop"],
        [9, "say496:construction-use"]
      ])
    });
    const carries = [...(compiled.bindingVersions?.immutableForGroups?.values() ?? [])]
      .flatMap((plan) => plan.geometryCarries ?? []);
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(carries).toHaveLength(3);
    expect(carries.map((carry) => carry.nextTarget.kind)).toEqual(["geometryValueConstruction", "if", "match"]);
    const direct = carries[0]?.nextTarget;
    const conditional = carries[1]?.nextTarget;
    const matched = carries[2]?.nextTarget;
    expect(direct).toMatchObject({ kind: "geometryValueConstruction", geometryType: "point", construction: { kind: "coordinate" } });
    expect(conditional).toMatchObject({
      kind: "if",
      thenTarget: { kind: "geometryValueConstruction", geometryType: "point", construction: { kind: "coordinate" } },
      elseTarget: { kind: "geometryValue", geometryType: "point" }
    });
    expect(matched).toMatchObject({
      kind: "match",
      arms: [
        { label: "left", target: { kind: "geometryValueConstruction", construction: { kind: "coordinate" } } },
        { label: "right", target: { kind: "geometryValueConstruction", construction: { kind: "coordinate" } } }
      ]
    });
    type ConstructionTarget = Extract<ImmutableGeometryCarryTargetPlan, { kind: "geometryValueConstruction" }>;
    const leaves = carries.flatMap((carry) => {
      const visit = (target: ImmutableGeometryCarryTargetPlan): ConstructionTarget[] => {
        if (target.kind === "if") return [...visit(target.thenTarget), ...visit(target.elseTarget)];
        if (target.kind === "match") return target.arms.flatMap((arm) => visit(arm.target));
        return target.kind === "geometryValueConstruction" ? [target] : [];
      };
      return visit(carry.nextTarget);
    });
    expect(leaves).toHaveLength(4);
    for (const leaf of leaves) {
      expect(leaf.sourceStatementId).toBe(leaf.occurrence.sourceStatementId);
      expect(leaf.occurrence.instancePath).toEqual([]);
      expect(Number.isFinite(leaf.sourceStatementIndex)).toBe(true);
      expect(leaf.construction.kind).toBe("coordinate");
    }
  });

  it("keeps immutable geometry cycle diagnostics", () => {
    const cycle = compileDslDocument([
      "nui 1",
      "const A: path = B",
      "const B: path = A"
    ].join("\n"), {
      assignedStatementIds: new Map([[1, "say493:cycle-a"], [2, "say493:cycle-b"]])
    });
    expect(cycle.diagnostics.map((diagnostic) => diagnostic.code)).toContain("dependency-cycle");
    expect(cycle.typedDependencyGraph?.cycles.length).toBeGreaterThan(0);
  });

  it("keeps static missing and resolved forward initializer navigation on the compiled document", () => {
    const compiled = compileDslDocument(
      ["nui 1", "const missing: number = unknown", "const late: number = later", "const later: number = 1"].join("\n"),
      { assignedStatementIds: new Map([[1, "test:missing"], [2, "test:late"], [3, "test:later"]]) }
    );

    expect(compiled.document).not.toBeNull();
    expect(compiled.typedDependencyGraph?.edges).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "initializer", reason: "missing", span: expect.any(Object) }),
      expect.objectContaining({ kind: "initializer", reason: undefined, span: expect.any(Object) })
    ]));
  });

  it("deduplicates repeated initializer targets while retaining an invalid target reason", () => {
    const compiled = compileDslDocument(
      ["nui 1", "const bad: number = missing", "const use: number = bad + bad"].join("\n"),
      { assignedStatementIds: new Map([[1, "test:bad"], [2, "test:use"]]) }
    );
    const edges = compiled.typedDependencyGraph?.edges.filter((edge) =>
      edge.kind === "initializer" && edge.from.kind === "binding" && edge.from.id === "binding:test:use"
    );

    expect(edges).toHaveLength(1);
    expect(edges?.[0]).toMatchObject({ to: { id: "binding:test:bad" }, reason: "invalid" });
  });

  it("activates selected lazy geometry edges for cycles without requiring unselected branches", () => {
    const compile = (condition: "true" | "false") => compileDslDocument(
      [
        "nui 1",
        `const gate: number = if (${condition}) { A#length } else { 10 }`,
        "line A = segment(start: (0, 0), end: (gate, 0))"
      ].join("\n"),
      { stagedRootScalarReferenceRoles: true, assignedStatementIds: new Map([[1, "test:gate"], [2, "test:a"]]) }
    );

    const selected = compile("true");
    expect(selected.diagnostics.map((diagnostic) => diagnostic.code)).toContain("dependency-cycle");
    expect(selected.typedDependencyGraph?.edges).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: "geometry-property",
        requiredness: "conditional",
        activation: expect.objectContaining({
          guards: expect.arrayContaining([
            expect.objectContaining({ branch: "then", staticSelection: "selected" })
          ])
        })
      })
    ]));

    const unselected = compile("false");
    expect(unselected.diagnostics.map((diagnostic) => diagnostic.code)).not.toContain("dependency-cycle");
    expect(unselected.typedDependencyGraph?.edges).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: "geometry-property",
        requiredness: "conditional",
        activation: expect.objectContaining({
          guards: expect.arrayContaining([
            expect.objectContaining({ branch: "then", staticSelection: "unselected" })
          ])
        })
      })
    ]));
    const runtimeProjection = unselected.typedDependencyGraph
      ? resolveTypedDependencyGraphRuntime(unselected.typedDependencyGraph, new Map())
      : undefined;
    expect(runtimeProjection?.cycles).toEqual([]);
  });

  it("scopes lazy controller ids by their dependency source endpoint", () => {
    const compiled = compileDslDocument([
      "nui 1",
      "const flagA: boolean = false",
      "const flagB: boolean = true",
      "const valueA: number = if (flagA) { LaterA#length } else { 0 }",
      "const valueB: number = if (flagB) { LaterB#length } else { 0 }",
      "line ConsumerA = segment(start: (0, 0), end: (valueA, 1))",
      "line ConsumerB = segment(start: (0, 0), end: (valueB, 1))",
      "line LaterA = segment(start: (0, 0), end: (20, 0))",
      "line LaterB = segment(start: (0, 0), end: (10, 0))"
    ].join("\n"), {
      stagedRootScalarReferenceRoles: true,
      assignedStatementIds: new Map([
        [1, "test:flag-a"],
        [2, "test:flag-b"],
        [3, "test:value-a"],
        [4, "test:value-b"],
        [5, "test:consumer-a"],
        [6, "test:consumer-b"],
        [7, "test:later-a"],
        [8, "test:later-b"]
      ])
    });
    const graph = compiled.typedDependencyGraph;
    expect(graph).toBeDefined();
    const guardedEdges = graph?.edges.filter((edge) =>
      edge.from.kind === "binding" &&
      (edge.from.name === "valueA" || edge.from.name === "valueB") &&
      edge.activation?.guards.some((guard) => guard.controllerExpression)
    ) ?? [];
    expect(guardedEdges).toHaveLength(2);

    const localStarts = guardedEdges.map((edge) => edge.activation!.guards[0]!.controllerExpression!.span.start);
    expect(localStarts[0]).toBe(localStarts[1]);

    const controllerIdsBySource = new Map<string, Set<string>>();
    for (const edge of guardedEdges) {
      const ids = controllerIdsBySource.get(edge.from.id) ?? new Set<string>();
      for (const guard of edge.activation!.guards) ids.add(guard.controllerId);
      controllerIdsBySource.set(edge.from.id, ids);
    }
    expect(controllerIdsBySource.size).toBe(2);
    expect([...controllerIdsBySource.values()].every((ids) => ids.size === 1)).toBe(true);
    expect(new Set([...controllerIdsBySource.values()].map((ids) => [...ids][0]))).toHaveLength(2);
  });

  it("scopes same-element numeric controller ids by parameter occurrence", () => {
    const compiled = compileDslDocument([
      "nui 1",
      "const flagX: boolean = false",
      "const flagY: boolean = true",
      "point P = coordinate(x: if (flagX) { LaterX#length } else { 0 }, y: if (flagY) { LaterY#length } else { 0 })",
      "line LaterX = segment(start: (0, 0), end: (20, 0))",
      "line LaterY = segment(start: (0, 0), end: (10, 0))"
    ].join("\n"), {
      stagedRootScalarReferenceRoles: true,
      assignedStatementIds: new Map([
        [1, "test:flag-x"],
        [2, "test:flag-y"],
        [3, "test:p"],
        [4, "test:later-x"],
        [5, "test:later-y"]
      ])
    });
    const point = compiled.document?.elements.find((element) => element.name === "P");
    const numericKeys = [...(compiled.numericBindings ?? [])]
      .map(([key]) => key)
      .filter((key) => key.endsWith(":x") || key.endsWith(":y"));
    const xKey = numericKeys.find((key) => key.endsWith(":x"));
    const yKey = numericKeys.find((key) => key.endsWith(":y"));
    expect(point).toBeDefined();
    expect(xKey).toBeDefined();
    expect(yKey).toBeDefined();
    expect(xKey).not.toBe(yKey);

    const guardedEdges = compiled.typedDependencyGraph?.edges.filter((edge) =>
      edge.kind === "geometry-property" &&
      edge.from.kind === "element" &&
      edge.from.id === point?.id &&
      edge.to.kind === "geometry-stage" &&
      edge.activation?.guards.some((guard) => guard.controllerExpression)
    ) ?? [];
    const xEdges = guardedEdges.filter((edge) => edge.to.kind === "geometry-stage" && edge.to.name.startsWith("LaterX."));
    const yEdges = guardedEdges.filter((edge) => edge.to.kind === "geometry-stage" && edge.to.name.startsWith("LaterY."));
    expect(xEdges).toHaveLength(1);
    expect(yEdges).toHaveLength(1);
    expect(xEdges[0]!.from.id).toBe(yEdges[0]!.from.id);
    expect(xEdges[0]!.activation!.guards[0]!.controllerExpression!.span.start)
      .toBe(yEdges[0]!.activation!.guards[0]!.controllerExpression!.span.start);
    expect(new Set(xEdges.map((edge) => edge.activation!.guards[0]!.controllerId))).toHaveLength(1);
    expect(new Set(yEdges.map((edge) => edge.activation!.guards[0]!.controllerId))).toHaveLength(1);
    expect(xEdges[0]!.activation!.guards[0]!.controllerId)
      .not.toBe(yEdges[0]!.activation!.guards[0]!.controllerId);
  });

  it("keeps conditionalGroup lazy geometry dependencies free of legacy duplicates", () => {
    const source = [
      "nui 1",
      "const chooseLater: boolean = false",
      "if (if (chooseLater) { Later#length > 0 } else { false }) {",
      "  point Inside = coordinate(x: 1, y: 1)",
      "}",
      "line Later = segment(start: (0, 0), end: (10, 0))"
    ].join("\n");
    const options = {
      stagedRootScalarReferenceRoles: true as const,
      assignedStatementIds: new Map([
        [1, "test:choose-later"],
        [2, "test:conditional-group"],
        [3, "test:inside"],
        [5, "test:later"]
      ])
    };
    const compiled = compileDslDocument(source, options);
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const conditional = compiled.document?.elements.find((element) => element.type === "conditionalGroup");
    const later = compiled.document?.elements.find((element) => element.name === "Later");
    expect(conditional).toBeDefined();
    expect(later).toBeDefined();
    const dependencyEdges = compiled.typedDependencyGraph?.edges.filter((edge) =>
      edge.from.kind === "element" &&
      edge.from.id === conditional?.id &&
      edge.to.kind === "geometry-stage" &&
      edge.to.ownerId === later?.id
    ) ?? [];
    expect(dependencyEdges).toHaveLength(1);
    expect(dependencyEdges[0]).toMatchObject({ kind: "geometry-property", requiredness: "conditional" });
    expect(dependencyEdges[0]!.activation?.guards).toHaveLength(1);
    expect(dependencyEdges[0]!.activation?.guards[0]?.branch).toBe("then");
    expect(compiled.typedDependencyGraph?.edges.some((edge) =>
      edge.from.kind === "element" &&
      edge.from.id === conditional?.id &&
      edge.to.kind === "geometry-stage" &&
      edge.to.ownerId === later?.id &&
      edge.kind === "geometry" &&
      edge.requiredness === "required"
    )).toBe(false);

    const invalidSource = source.replace("Later#length", "Missing#length");
    const invalid = compileDslDocument(invalidSource, options);
    const issue = invalid.diagnostics.find((diagnostic) => diagnostic.code === "geometry-property-invalid");
    const from = invalidSource.indexOf("Missing#length");
    expect(issue?.physicalSpan?.segments, JSON.stringify(invalid.diagnostics)).toEqual([{ from, to: from + "Missing".length }]);
  });

  it("classifies numeric coalescing fallback geometry as a lazy dependency", () => {
    for (const maybeValue of ["5", "none"]) {
      const compiled = compileDslDocument([
        "nui 1",
        `const maybe: number? = ${maybeValue}`,
        "point P = coordinate(x: maybe ?? Later#length, y: 0)",
        "line Later = segment(start: (0, 0), end: (10, 0))"
      ].join("\n"), {
        stagedRootScalarReferenceRoles: true,
        assignedStatementIds: new Map([
          [1, `test:maybe-${maybeValue}`],
          [2, `test:p-${maybeValue}`],
          [3, `test:later-${maybeValue}`]
        ])
      });
      expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
      const point = compiled.document?.elements.find((element) => element.name === "P");
      const later = compiled.document?.elements.find((element) => element.name === "Later");
      const fallbackEdges = compiled.typedDependencyGraph?.edges.filter((edge) =>
        edge.from.kind === "element" &&
        edge.from.id === point?.id &&
        edge.to.kind === "geometry-stage" &&
        edge.to.ownerId === later?.id &&
        edge.kind === "geometry-property"
      ) ?? [];
      expect(fallbackEdges).toHaveLength(1);
      expect(fallbackEdges[0]).toMatchObject({ requiredness: "conditional" });
      expect(fallbackEdges[0]!.activation?.guards[0]).toMatchObject({ branch: "right" });
      expect(fallbackEdges[0]!.activation?.guards[0]?.controllerExpression).toBeDefined();
    }
  });

  it("lowers immutable point properties from numeric consumers into typed geometry-value dependencies", () => {
    const compiled = compileDslDocument([
      "nui 1",
      "point Probe = coordinate(x: P#x, y: P#y)",
      "const P: point = coordinate(x: 11, y: 23)"
    ].join("\n"), {
      stagedRootScalarReferenceRoles: true,
      assignedStatementIds: new Map([
        [1, "say445:probe"],
        [2, "say445:point"]
      ])
    });
    const probe = compiled.document?.elements.find((element) => element.name === "Probe");
    const probeIndex = compiled.statements.findIndex((statement) => statement.kind === "element" && statement.name === "Probe");
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(probe).toBeDefined();
    const numericBinding = (parameterKey: "x" | "y") =>
      compiled.numericBindings?.get(propertyBindingOccurrenceKey(probeIndex, parameterKey));
    for (const property of ["x", "y"] as const) {
      const binding = numericBinding(property);
      expect(binding?.references).toEqual([]);
      expect(binding?.typedExpression).toMatchObject({
        kind: "geometryProperty",
        elementId: null,
        property,
        geometryValueOccurrence: { sourceStatementId: "say445:point", instancePath: [] }
      });
      const expression = binding?.typedExpression;
      if (expression?.kind !== "geometryProperty" || !expression.geometryValueOccurrence || !probe) {
        throw new Error(`expected compiler-resolved immutable P#${property} geometry property`);
      }
      const occurrenceId = geometryValueOccurrenceKey(expression.geometryValueOccurrence);
      expect(compiled.typedDependencyGraph?.edges).toContainEqual(expect.objectContaining({
        kind: "geometry-property",
        from: expect.objectContaining({ kind: "element", id: probe.id }),
        to: expect.objectContaining({ kind: "geometry-value", id: occurrenceId }),
        span: expect.any(Object),
        requiredness: "required"
      }));
      expect(compiled.geometryValueProgram?.some((entry) =>
        geometryValueOccurrenceKey(entry.occurrence) === occurrenceId
      )).toBe(true);
    }
  });

  it("projects typed numeric binding activation with authored source spans", () => {
    const source = [
      "nui 1",
      "const flag: boolean = false",
      "point P = coordinate(x: if (flag) { later } else { 0 }, y: 0)",
      "const later: number = P#x"
    ].join("\n");
    const compiled = compileDslDocument(source, {
      stagedRootScalarReferenceRoles: true,
      assignedStatementIds: new Map([
        [1, "test:flag"],
        [2, "test:p"],
        [3, "test:later"]
      ])
    });
    expect(compiled.document).not.toBeNull();
    const point = compiled.document?.elements.find((element) => element.name === "P");
    const flag = compiled.bindingAnalysis?.catalog.bindings.find((binding) => binding.name === "flag");
    const later = compiled.bindingAnalysis?.catalog.bindings.find((binding) => binding.name === "later");
    expect(point).toBeDefined();
    expect(flag).toBeDefined();
    expect(later).toBeDefined();

    const numericEdges = compiled.typedDependencyGraph?.edges.filter((edge) =>
      edge.kind === "numeric-expression" && edge.from.kind === "element" && edge.from.id === point?.id
    ) ?? [];
    const flagEdges = numericEdges.filter((edge) => edge.to.kind === "binding" && edge.to.id === flag?.id);
    const laterEdges = numericEdges.filter((edge) => edge.to.kind === "binding" && edge.to.id === later?.id);
    expect(flagEdges).toHaveLength(1);
    expect(flagEdges[0]).toMatchObject({ requiredness: "required" });
    expect(laterEdges).toHaveLength(1);
    expect(laterEdges[0]).toMatchObject({
      requiredness: "conditional",
      activation: {
        guards: [expect.objectContaining({ branch: "then", controllerExpression: expect.any(Object) })]
      }
    });
    const numericSource = [...(compiled.numericBindings ?? [])].find(([key]) => key.endsWith(":x"))?.[1];
    const authoredLaterReference = numericSource?.references.find((reference) => reference.bindingId === later?.id);
    expect(authoredLaterReference).toBeDefined();
    expect(laterEdges[0]?.span).toEqual(authoredLaterReference?.span);
    expect(numericEdges.filter((edge) => edge.to.kind === "binding" && edge.to.id === later?.id && edge.requiredness === "required")).toHaveLength(0);
    const numericKey = [...(compiled.numericBindings ?? [])].find(([key]) => key.endsWith(":x"))?.[0];
    expect(numericKey).toBeDefined();
    expect(laterEdges[0]?.activation?.guards[0]?.controllerId).toContain(numericKey ?? "");
  });
});

it("#2310 keeps lexical Layer membership after formatting without source visibility gates", () => {
  const source = [
    "nui 1",
    "layer Mark",
    "line RootLine in Mark = segment(start: (0, 0), end: (10, 0))",
    "namespace Front {",
    "  layer Mark",
    "  line GroupLine in Mark = segment(start: (0, 5), end: (10, 5))",
    "}"
  ].join("\n");
  const compiled = compileDslDocument(source);
  expect(compiled.diagnostics).toEqual([]);
  expect(() => serializeDocumentToDsl(compiled.document!,1)).toThrow("正規Source");
  const regenerated = [...queryDslFormatting({normalizedSource:source,options:{insertSpaces:true,tabSize:2}})].sort((a,b)=>b.range.from-a.range.from).reduce((text,edit)=>text.slice(0,edit.range.from)+edit.newText+text.slice(edit.range.to),source);
  expect(regenerated).toContain("\nlayer Mark\n");
  expect(regenerated).toContain("\n  layer Mark\n");
  const reopened = compileDslDocument(regenerated);
  expect(reopened.diagnostics).toEqual([]);
  const marks = reopened.sourceLexicalNamespace?.layerDeclarations.filter(layer => layer.name === "Mark");
  expect(marks).toHaveLength(2);
  const index = reopened.sourceLexicalNamespace!;
  const rootLine = reopened.statements.findIndex(statement => statement.name === "RootLine");
  const groupLine = reopened.statements.findIndex(statement => statement.name === "GroupLine");
  expect(index.layerMembershipsByStatementIndex.get(rootLine)?.layerIdentity).toBe(marks?.[0]?.statementId);
  expect(index.layerMembershipsByStatementIndex.get(groupLine)?.layerIdentity).toBe(marks?.[1]?.statementId);
});

it.each([
  'text T=label(text:"outer\nbody",anchor:(0,0),size:3)',
  'text T=label(text:"${\n 3\n}\nbody",anchor:(0,0),size:3)',
  'text T=label(text:"${\n 3\n}\npoint literally printed!",anchor:(0,0),size:3)',
  'text T=label(text:"${\n 3\n}\ntext literally printed!",anchor:(0,0),size:3)',
  'text T=label(text:"${\n 3\n}\n\nworld",anchor:(0,0),size:3)',
  'text T=label(text:"${\n 3\n}\ntext literal\nworld",anchor:(0,0),size:3)',
  'text T=label(text:"escaped $\\{\nbody",anchor:(0,0),size:3)',
  'const Literal:string="ordinary ${\n 3\n}"',
  "text T=label(text:\"${\n  'A\nB'}\",anchor:(0,0),size:3)"
])("#2924 physical line breaks outside actual label interpolation remain invalid: %s",fragment=>{
  const source=["nui 1",fragment,"point Later=coordinate(x:1,y:2)"].join("\n");
  const compiled=compileDslDocument(source);
  expect(compiled.diagnostics.some(row=>row.code==="physical-newline-in-string")).toBe(true);
  expect(compiled.statements.some(row=>row.name==="Later")).toBe(true);
});

it("#2924 unclosed multiline hole cannot swallow a later named declaration",()=>{
  const source=["nui 1",'text T=label(text:"${',"  1 +","point Later=coordinate(x:1,y:2)"].join("\n");
  const compiled=compileDslDocument(source);
  expect(compiled.diagnostics.some(row=>row.code==="unterminated-interpolation")).toBe(true);
  expect(compiled.statements.some(row=>row.name==="Later")).toBe(true);
});

it.each(["}","} // namespace end","} /* namespace end */"])("#2924 malformed interpolation does not consume its namespace closer %s",closer=>{
  const source=["nui 1","namespace G {",'text Bad=label(text:"${',"  1 +",closer,"","point Outside=coordinate(x:1,y:2)"].join("\n");
  const compiled=compileDslDocument(source);
  expect(compiled.diagnostics.some(row=>row.code==="unterminated-interpolation")).toBe(true);
  expect(compiled.statements.some(row=>row.kind==="blockEnd")).toBe(true);
  expect(compiled.statements.find(row=>row.name==="Outside")?.enclosing).toBeNull();
});

it("#2924 closed but ill-typed multiline hole is still diagnosed by the typed template checker",()=>{
  const source=["nui 1",'text T=label(text:"${'," 1 + true",'}",anchor:(0,0),size:3)',"point Later=coordinate(x:0,y:0)"].join("\n");
  const compiled=compileDslDocument(source);
  expect(compiled.diagnostics.some(row=>row.code==="physical-newline-in-string")).toBe(false);
  expect(compiled.diagnostics.some(row=>row.severity==="error")).toBe(true);
  expect(compiled.statements.some(row=>row.name==="Later")).toBe(true);
});

it.each([[["if(true) {"]],[["if(true) { // comment"]],[["if (true) { /* comment */"]],[["if(true)","{"]]] )("#2924 preserves a following conditional block after an open hole %j",(header)=>{
  const source=["nui 1",'text Bad=label(text:"${'," 1 +",...header,"point Inside=coordinate(x:1,y:2)","}","point Outside=coordinate(x:0,y:0)"].join("\n");
  const compiled=compileDslDocument(source);
  expect(compiled.diagnostics.some(row=>row.code==="unterminated-interpolation")).toBe(true);
  expect(compiled.statements.some(row=>row.kind==="element"&&row.type==="conditionalGroup")).toBe(true);
  expect(compiled.statements.find(row=>row.name==="Inside")?.enclosing).not.toBeNull();
  expect(compiled.statements.find(row=>row.name==="Outside")?.enclosing).toBeNull();
});


it.each(["if(true) {","point Fake=coordinate(x:1,y:2)","layer Fake","} // still literal"])("#2924 quarantines declaration-shaped forbidden literal lines %s",body=>{
  const source=["nui 1",'text T=label(text:"${'," 3","}",body,'tail",anchor:(0,0),size:3)',"point Later=coordinate(x:1,y:2)"].join("\n");
  const compiled=compileDslDocument(source);
  expect(compiled.diagnostics.map(row=>row.code)).toContain("physical-newline-in-string");
  expect(compiled.diagnostics.map(row=>row.code)).not.toContain("unterminated-interpolation");
  expect(compiled.statements.map(row=>row.name).filter(Boolean)).toEqual(["Later"]);
  expect(compiled.statements.find(row=>row.name==="Later")?.enclosing).toBeNull();
});
it("#2924 ordinary unfinished string does not gain label-hole diagnostics",()=>{
  const source=["nui 1",'const Literal:string="${',"point Later=coordinate(x:1,y:2)"].join("\n");
  const compiled=compileDslDocument(source);
  expect(compiled.diagnostics.map(row=>row.code)).toContain("physical-newline-in-string");
  expect(compiled.diagnostics.map(row=>row.code)).not.toContain("unterminated-interpolation");
  expect(compiled.statements.find(row=>row.name==="Later")?.enclosing).toBeNull();
});

it.each([
  ["extend AB#end(to: (30,0))",[]],
  ["move G::AB(from: (0,0), to: (10,0))",[]],
  ["point P in draft = coordinate(x:1,y:2)",[]],
  ["example [Guide] {",["point Inside=coordinate(x:1,y:2)","}"]],
] as const)("#2924 recovers full independent statement %s after unfinished hole",(header,tail)=>{
  const start=["nui 1","layer draft","style Guide {","strokeWidth: 1","}","line AB=segment(start:(0,0),end:(5,0))","namespace G {","line AB=segment(start:(0,0),end:(5,0))","}"];
  const end=[header,...tail,"point Later=coordinate(x:1,y:2)"];
  const error=['text T=label(text:"${'," 1 +"];
  const clean=compileDslDocument([...start,...end].join("\n"));
  const broken=compileDslDocument([...start,...error,...end].join("\n"));
  const identity=(result:typeof clean)=>result.statements.map(row=>[row.kind,row.name,row.enclosing]);
  expect(broken.diagnostics.map(row=>row.code)).toContain("unterminated-interpolation");
  expect(identity(broken)).toEqual(identity(clean));
});


it.each([['tail" + "suffix",anchor:(0,0),size:3)'],['tail" +','"suffix",anchor:(0,0),size:3)']].map(tail=>({tail})))
("#2924 quarantines a forbidden literal body inside a concatenation",({tail})=>{
  const source=["nui 1",'text T=label(text:"${'," 3","}","point Fake=coordinate(x:1,y:2)",...tail,"point Later=coordinate(x:1,y:2)"].join("\n");
  const compiled=compileDslDocument(source);
  expect(compiled.diagnostics.map(row=>row.code)).toEqual(["physical-newline-in-string"]);
  expect(compiled.statements.map(row=>row.name).filter(Boolean)).toEqual(["Later"]);
});
