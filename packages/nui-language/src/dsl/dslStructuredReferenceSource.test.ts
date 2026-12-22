import { describe, expect, it } from "vitest";
import { compileDslDocument } from "./dslDocument";
import { parseDslSnapshot } from "./dslParser";
import { queryDslReferencePickTarget } from "./dslReferencePickQuery";
import { occupiedStructuredSource, structuredReferenceSource } from "./dslStructuredReferenceSource";

describe("structured geometry member ownership", () => {
  it.each([
    ["line W = polyline(points: [A,\n <?>, B,\n <?>,])", "points", "point", [1, 3]],
    ["line W = join(paths: [<?>,\n L, <?>])", "paths", "path", [0, 2]],
    ["curve W = bezier(start:A,end:B,startAngle:0,endAngle:0,startLength:3,endLength:3,intermediates:[\n" +
      " knot(angle:15, point:<?>, incoming:2, outgoing:3),\n knot(point:<?>,angle:0,incoming:2,outgoing:3)])",
      "intermediates", "point", [0, 1]]
  ] as const)("checks local sibling identity across logical lines in %s", (body, key, geometry, ordinals) => {
    const text = ["nui 1", "point A=coordinate(x:0,y:0)", "point B=coordinate(x:5,y:0)",
      "line L=segment(start:A,end:B)", body].join("\n");
    const source = { normalizedSource: text, sourceRevision: 7 };
    const parsed = parseDslSnapshot(source, true);
    const compiled = compileDslDocument(text, { preparsed: parsed, sourceRevision: 7,
      assignedStatementIds: new Map(parsed.statements.map((_, i) => [i, "member-" + i])) });
    const index = compiled.statements.findIndex(item => item.name === "W");
    const statement = compiled.statements[index];
    if (statement?.kind !== "element") throw Error("Missing owner");
    const attr = statement.attrs.find(item => item.key === key)!;
    const markers = attr.structuredReferenceMarkers!;
    expect(markers.map(marker => marker.index)).toEqual(ordinals);
    const offset = text.indexOf("<?>");
    const query = (position: number, candidate = compiled) => queryDslReferencePickTarget({
      source, position, semantic: { compiled: candidate, sourceRevision: 7 }
    });
    for (const position of [offset, offset + 1, offset + 3]) {
      expect(query(position)).toMatchObject({ range: { from: offset, to: offset + 3 },
        multiplicity: "single", expectedGeometryInterface: geometry });
    }
    const sibling = markers[1]!;
    for (const changed of [{ ...sibling, index: 0 }, { ...sibling, span: markers[0]!.span },
      { ...sibling, physicalSpan: { ...sibling.physicalSpan, sourceRevision: 8 } }]) {
      const attrs = statement.attrs.map(item => item === attr ? { ...item, structuredReferenceMarkers: [markers[0]!, changed] } : item);
      const statements = compiled.statements.map(item => item === statement ? { ...statement, attrs } : item);
      expect(query(offset, { ...compiled, statements })).toBeNull();
    }
  });

  it.each([
    ["polyline(points: [A,\n B, C])", "points", "B", "point"],
    ["polyline(points: vertices, closed: false)", "points", "vertices", "point"],
    ["join(paths: [L, R])", "paths", "R", "path"],
    ["mirrorCopy(axis1:A,axis2:C,baseLines: [L, R])", "baseLines", "R", "path"],
    ["offset(sources: [L, R],distance:2,side:@left)", "sources", "R", "path"],
    ["offset(sources: R,distance:2,side:@left)", "sources", "R", "path"],
    ["bezier(start:A,end:C,startAngle:0,endAngle:0,startLength:2,endLength:2,intermediates:[\n" +
      " knot(angle:15, point: B, incoming:2, outgoing:3)])", "intermediates", "B", "point"]
  ] as const)("requires the occupied %s owner to agree with the physical argument", (call, key, selected, geometry) => {
    const knot = key === "intermediates";
    const text = ["nui 1", "point A=coordinate(x:0,y:0)", "point B=coordinate(x:10,y:0)",
      "point C=coordinate(x:20,y:10)", "line L=segment(start:A,end:B)", "line R=segment(start:B,end:C)",
      ...(selected === "vertices" ? ["const vertices: point[] = [A, B, C, B]"] : []),
      (knot ? "curve" : "line") + " W=" + call].join("\n");
    const source = { normalizedSource: text, sourceRevision: 7 };
    const parsed = parseDslSnapshot(source, true);
    const compiled = compileDslDocument(text, { preparsed: parsed, sourceRevision: 7,
      assignedStatementIds: new Map(parsed.statements.map((_, i) => [i, "occupied-" + i])) });
    expect(compiled.document).not.toBeNull();
    const owner = compiled.statements.find(item => item.name === "W");
    if (owner?.kind !== "element") throw Error("Missing owner");
    const attr = owner.attrs.find(item => item.key === key)!;
    const from = text.lastIndexOf(selected);
    const position = from + (selected.length > 1 ? 1 : 0);
    const query = (statement = owner) => queryDslReferencePickTarget({
      source, position, semantic: { compiled: { ...compiled,
        statements: compiled.statements.map(item => item === owner ? statement : item) }, sourceRevision: 7 }
    });
    expect(query()).toMatchObject({ expectedGeometryInterface: geometry, multiplicity: knot ? "single" : "multiple",
      range: knot || !call.includes("[") ? { from, to: from + selected.length } : { from: text.indexOf("["), to: text.indexOf("]") + 1 } });
    expect(attr.physicalSpan).toBeDefined();
    for (const changed of [{ ...attr, keyStart: attr.keyStart + 1 },
      { ...attr, value: attr.value.replace(selected, "A") }, { ...attr, valueStart: attr.valueStart + 1 },
      { ...attr, physicalSpan: { ...attr.physicalSpan!, sourceRevision: 8 } },
      { ...attr, physicalSpan: { ...attr.physicalSpan!, segments: [{ from: position - 1, to: position }] } }]) {
      expect(query({ ...owner, attrs: owner.attrs.map(item => item === attr ? changed : item) })).toBeNull();
    }
    expect(query({ ...owner, attrs: [...owner.attrs, attr] })).toBeNull();
    expect(query({ ...owner, payloadPhysicalSpans: { ...owner.payloadPhysicalSpans, [key]: null } })).toBeNull();
    const payloadSpans = { ...owner.payloadSpans };
    delete payloadSpans[key];
    expect(query({ ...owner, payloadSpans })).toBeNull();
  });

  it("does not treat a bare point as an inline point collection or path shorthand", () => {
    const text = "nui 1\npoint A=coordinate(x:0,y:0)\nline W=polyline(points:A)";
    const parsed = parseDslSnapshot({ normalizedSource: text, sourceRevision: 7 }, true);
    const owner = parsed.statements.find(item => item.name === "W");
    if (owner?.kind !== "element") throw Error("Missing polyline");
    expect(structuredReferenceSource(owner, "points", "A", { start: 0, end: 1 }, true)).toBeNull();
    const compiled = compileDslDocument(text, { preparsed: parsed, sourceRevision: 7,
      assignedStatementIds: new Map(parsed.statements.map((_, i) => [i, "invalid-" + i])) });
    const map = compiled.spans.sourceMap;
    const logical = map.statements.find(item => item.range.from === owner.documentRange.from)!;
    // Whole-argument targeting never makes a bare name an editable array member.
    expect(occupiedStructuredSource(owner, "points", logical, map)?.entries).toEqual([]);
  });

  it("keeps the single path spelling exception separate from marker arrays", () => {
    const parsed = parseDslSnapshot({ normalizedSource: "nui 1\nline W=join(paths:L)", sourceRevision: 1 }, true);
    const statement = parsed.statements.find(item => item.name === "W");
    if (statement?.kind !== "element") throw Error("Missing join");
    const read = (text: string, single = false) =>
      structuredReferenceSource(statement, "paths", text, { start: 0, end: text.length }, single);
    expect(read("L")).toBeNull();
    expect(read("L", true)?.entries).toHaveLength(1);
    expect(read("[A,,B]")).toBeNull();
    expect(read("[A, B")).toBeNull();
    expect(read("[A, B,]")?.entries.map(item => item.leaf)).toEqual([{ start: 1, end: 2 }, { start: 4, end: 5 }]);
  });
});
