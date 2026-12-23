import { describe, expect, it } from "vitest";
import { parseDsl } from "./dslParser";
import { UNASSIGNED_GEOMETRY_REFERENCE_TOKEN } from "./dslUnassignedReference";

const marked = (text: string) => parseDsl(text).statements.flatMap(statement =>
  statement.attrs.flatMap(attr => attr.unassignedReference ? [{
    name: statement.name, key: attr.key, text: attr.value,
    physical: attr.physicalSpan?.segments.map(span => text.slice(span.from, span.to)),
    ...attr.unassignedReference
  }] : []));
const fixture = "nui 1\n";
const token = UNASSIGNED_GEOMETRY_REFERENCE_TOKEN;

describe("#2561 authored single geometry slots", () => {
  it("retains exact Source in ordinary root and Group marker slots and derives the type", () => {
    const text = fixture + [
      "line S = segment(start: <?>, end: <?>)",
      "namespace G {",
      "  line L = from(source: <?>)",
      "  path M = from(source: <?>)",
      "  point E = onLine(from: <?>, distance: 2)",
      "  point Later = coordinate(x: 4, y: 5)",
      "}",
      "example {",
      "  line ExampleLine = from(source: <?>)",
      "}"
    ].join("\n");
    expect(marked(text)).toEqual([
      ["S", "start", "point", "geometry"], ["S", "end", "point", "geometry"],
      ["L", "source", "line", "geometry"], ["M", "source", "path", "geometry"],
      ["E", "from", "point", "endpoint"], ["ExampleLine", "source", "line", "geometry"]
    ].map(([name, key, geometryInterface, role]) => ({
      name, key, geometryInterface, role, kind: "unassignedReference", text: token, physical: [token]
    })));
  });

  it.each([
    "point P = coordinate(x: <?>, y: 3)",
    'text T = text(at: (0, 0), text: "<?>")',
    "line S = segment(start: <?>foo, end: (0, 0))",
    "line S = segment(start: (0, 0), end: (<?>, 2))",
    "path P = polyline(points: [<?>])",
    "path P = polyline(points: <?>)",
    "// <?>",
    "module Sample() {\n  line L = from(source: <?>)\n}"
  ])("does not classify lexically or semantically unrelated source: %s", line => {
    expect(marked(fixture + line)).toEqual([]);
  });
});

it("#2561 exposes typed current targets and the original lexical dependency without publishing incomplete execution", async () => {
  const { compileDslDocument } = await import("./dslDocument");
  const { queryDslReferencePickTarget } = await import("./dslReferencePickQuery");
  const text = [
    "nui 1", "point X = coordinate(x: 99, y: 99)", "namespace G {",
    "  line H = segment(start: (0, 0), end: (20, 0))",
    "  point X = intersection(line1: <?>, line2: <?>)",
    "  point Dep = offset(from: X, dx: 2, dy: 2)",
    "  point Tail = coordinate(x: 22, y: 22)", "}"
  ].join("\n");
  const source = { normalizedSource: text, sourceRevision: 18 };
  const compiled = compileDslDocument(text, { sourceRevision: 18 });
  expect(compiled.document).toBeNull();
  expect(compiled.diagnostics.map(item => item.code)).toEqual([
    "unassigned-geometry-reference", "unassigned-geometry-reference"
  ]);
  const owner = compiled.statements.findIndex(s => s.name === "X" && s.enclosing);
  const dependent = compiled.statements.findIndex(s => s.name === "Dep");
  expect(compiled.typedDependencyGraph?.edges.some(edge =>
    !edge.reason && edge.from.statementIndex === dependent && edge.to.statementIndex === owner)).toBe(true);
  const draft = compiled.unassignedReferenceDraft;
  expect(draft?.compiled.document?.elements.map(element => element.name)).toEqual(["X", "H", "Tail"]);
  expect(draft?.compiled.spans.sourceMap).toBe(compiled.spans.sourceMap);
  expect(draft?.excludedStatementIds).toEqual(new Set([
    compiled.statementMap?.statementIdByStatementIndex?.get(owner),
    compiled.statementMap?.statementIdByStatementIndex?.get(dependent)
  ]));
  for (const found of text.matchAll(/<\?>/g)) {
    const from = found.index!;
    const target = queryDslReferencePickTarget({ source, position: from + 1, semantic: { compiled, sourceRevision: 18 } });
    expect(target).toMatchObject({ range: { from, to: from + 3 }, multiplicity: "single",
      expectedGeometryInterface: "path", role: "geometry",
      sourceAnchor: { statementIndex: owner, statementId: compiled.statementMap?.statementIdByStatementIndex?.get(owner) }
    });
  }
});

it("#2561 never publishes an incomplete formal output or an unproved authoring draft", async () => {
  const { compileDslDocument } = await import("./dslDocument");
  const text = fixture + "line L = segment(start: <?>, end: (0, 0))";
  const output = compileDslDocument(text, { sourcePurpose: "formal-output" });
  expect(output.document).toBeNull();
  expect(output.unassignedReferenceDraft).toBeUndefined();
  expect(output.diagnostics.some(item => item.code === "unassigned-geometry-reference")).toBe(true);
  const unproved = compileDslDocument(text + "\npoint Broken = coordinate(x: , y: 0)");
  expect(unproved.document).toBeNull();
  expect(unproved.unassignedReferenceDraft).toBeUndefined();
  expect(unproved.diagnostics.some(item => item.code === "missing-attribute-value")).toBe(true);
});

describe("#2570 typed structured reference occurrences", () => {
  const top = fixture + [
    "point A = coordinate(x: 0, y: 0)",
    "point B = coordinate(x: 30, y: 0)",
    "line L = segment(start: A, end: B)"
  ].join("\n") + "\n";

  it("retains authored ordinal, exact CRLF leaves and same-text comment isolation", () => {
    const text = (top + [
      "namespace G {",
      "  // <?> is not a slot.",
      "  line W = polyline(points: [",
      "    <?>, A,",
      "    <?>,",
      "  ])",
      "}"
    ].join("\n")).replace(/\n/g, "\r\n");
    const markers = parseDsl(text).statements.flatMap(statement =>
      statement.attrs.flatMap(attribute => attribute.structuredReferenceMarkers ?? []));
    expect(markers.map(marker => marker.index)).toEqual([0, 2]);
    const normalized = text.replace(/\r\n/g, "\n");
    expect(markers.map(marker => marker.physicalSpan.segments.map(span => normalized.slice(span.from, span.to))))
      .toEqual([[token], [token]]);
    expect(markers.map(marker => marker.physicalSpan.segments[0]?.from)).toEqual(
      [...normalized.matchAll(/<\?>/g)].slice(1).map(match => match.index)
    );
  });

  it("preserves exact marked ordinals across a real format-and-reopen cycle", async () => {
    const { queryDslFormatting } = await import("./dslFormattingQuery");
    const { compileDslDocument } = await import("./dslDocument");
    const source = top + "line W=polyline(points:[<?>,A,<?>])\n";
    const format = (normalizedSource: string) =>
      [...queryDslFormatting({ normalizedSource, options: { insertSpaces: true, tabSize: 2 } })].reverse()
        .reduce((text, edit) => text.slice(0, edit.range.from) + edit.newText + text.slice(edit.range.to), normalizedSource);
    const formatted = format(source);
    expect(formatted).not.toBe(source);
    expect(format(formatted)).toBe(formatted);
    const reopened = compileDslDocument(formatted, { sourceRevision: 17 });
    expect(reopened.unassignedReferenceDraft).toBeDefined();
    expect(reopened.statements.flatMap(statement =>
      statement.attrs.flatMap(attribute => attribute.structuredReferenceMarkers?.map(marker => marker.index) ?? [])))
      .toEqual([0, 2]);
    const output = compileDslDocument(formatted, { sourceRevision: 18, sourcePurpose: "formal-output" });
    expect(output.document).toBeNull();
    expect(output.unassignedReferenceDraft).toBeUndefined();
  });

  it("retains ordinary and nominally typed linear siblings of a marked item", async () => {
    const { compileDslDocument } = await import("./dslDocument");
    const { parseDslSnapshot } = await import("./dslParser");
    const normalizedSource = top + [
      "path P = from(source: L)",
      "const LineAlias: line = L",
      "const PathAlias: path = P",
      "line W = join(paths: [<?>, L, P, LineAlias, PathAlias, <?>])"
    ].join("\n");
    const sourceRevision = 11;
    const parsed = parseDslSnapshot({ normalizedSource, sourceRevision }, true);
    const compiled = compileDslDocument(normalizedSource, { preparsed: parsed, sourceRevision,
      assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `fixture:${index}`])) });
    expect(compiled.unassignedReferenceDraft).toBeDefined();
    expect(compiled.diagnostics.map(item => item.code)).toEqual([
      "unassigned-geometry-reference", "unassigned-geometry-reference"
    ]);
  });

  it("allows an exact namespace-qualified leaf alongside a marked mirrorCopy item", async () => {
    const { compileDslDocument } = await import("./dslDocument");
    const source = top + [
      "point Axis = coordinate(x: 0, y: 40)",
      "namespace Half {",
      "  line Child = segment(start: A, end: B)",
      "}",
      "line W = mirrorCopy(axis1: A, axis2: Axis, baseLines: [<?>, Half::Child, L])"
    ].join("\n");
    const compiled = compileDslDocument(source, { sourceRevision: 12 });
    expect(compiled.unassignedReferenceDraft).toBeDefined();
    expect(compiled.diagnostics.map(item => item.code)).toEqual(["unassigned-geometry-reference"]);
  });

  it.each([
    ["line W = polyline(points: [<?>, L, <?>])", "module-geometry-type-mismatch"],
    ["line W = polyline(points: [<?>, Unknown, <?>])", "module-undefined-geometry-reference"],
    ["line W = join(paths: [<?>, Missing, L])", "module-undefined-geometry-reference"],
    ["line W = offset(sources: [<?>, A, L], distance: 2, side: @left)", "geometry-reference-type-mismatch"],
    ["curve W = bezier(start: A, end: B, startAngle: 0, endAngle: 0, startLength: 3, endLength: 3, intermediates: [knot(point: <?>, angle: true, incoming: 2, outgoing: 2)])",
      "module-scalar-type-mismatch"]
  ])("does not mistake a different invalid input for a permitted hole: %s", async (line, code) => {
    const { compileDslDocument } = await import("./dslDocument");
    const compiled = compileDslDocument(top + line);
    expect(compiled.unassignedReferenceDraft).toBeUndefined();
    expect(compiled.diagnostics.map(item => item.code), JSON.stringify(compiled.diagnostics.map(item => item.code))).toContain(code);
  });
});

it("#2570 a transformCopy with a single unfinished named value never publishes formal Output", async () => {
  const { compileDslDocument } = await import("./dslDocument");
  const source = fixture + [
    "line A = segment(start: (0,0), end: (10,0))",
    "point From = coordinate(x: 0, y: 0)",
    "transformCopy Copy(startPoint: From, parts: [Top: A, Bottom: <?>])"
  ].join("\n");
  for (const sourcePurpose of ["authoring", "formal-output"] as const) {
    const result = compileDslDocument(source, { sourcePurpose, sourceRevision: 18 });
    expect(result.document).toBeNull();
    expect(result.unassignedReferenceDraft).toBeUndefined();
    expect(result.diagnostics.find(diagnostic => diagnostic.code === "unassigned-geometry-reference")?.physicalSpan)
      .toMatchObject({ sourceRevision: 18, segments: [{ from: source.indexOf(token), to: source.indexOf(token) + 3 }] });
  }
});

it.each([
  { operation: "extend <?>(to: <?>)", expected: ["Destination", "Independent"] },
  { operation: "extend A#end(to: <?>)", expected: ["B", "Destination", "Independent"] }
])("#2570 S2b1 retains only current independent geometry and no formal Output: $operation", async ({ operation, expected }) => {
  const { compileDslDocument } = await import("./dslDocument");
  const { queryDslFormatting } = await import("./dslFormattingQuery");
  const source = [
    "nui 1", "line A = segment(start:(0,0),end:(10,0))",
    "line B = segment(start:(0,10),end:(10,10))", operation,
    "point Destination = coordinate(x:28,y:0)",
    "point Depends = offset(from:A#end,dx:0,dy:0)",
    "point Independent = coordinate(x:60,y:3)"
  ].join("\n");
  const format = (normalizedSource: string) =>
    [...queryDslFormatting({ normalizedSource, options: { insertSpaces: true, tabSize: 2 } })].reverse()
      .reduce((text, edit) => text.slice(0, edit.range.from) + edit.newText + text.slice(edit.range.to), normalizedSource);
  const text = format(source);
  expect(text).not.toBe(source);
  expect(format(text)).toBe(text);
  const parsed = parseDsl(text);
  const options = { stagedRootScalarReferenceRoles: true as const,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `stage:${index}`])) };
  const editing = compileDslDocument(text, options);
  expect(editing.document).toBeNull();
  expect(editing.unassignedReferenceDraft?.compiled.document?.elements.map(element => element.name)).toEqual(expected);
  expect(editing.diagnostics.filter(diagnostic => diagnostic.code === "unassigned-geometry-reference")).toHaveLength(text.includes("extend <?>") ? 2 : 1);
  const formal = compileDslDocument(text, { ...options, sourcePurpose: "formal-output" });
  expect(formal.document).toBeNull();
  expect(formal.unassignedReferenceDraft).toBeUndefined();
});

it.each([
  "extend [<?>](to: <?>)",
  "extend <?>(to: Missing)",
  "extend <?>(to: <?>)\nextend A#end(to: Later)",
  "line Broken = segment(start:Missing,end:(5,2))\nextend <?>(to: Later)",
  "namespace Unsafe {\n  extend <?>(to: <?>)\n}"
])("#2570 S2b1 does not grant exact stage authority to %s", async operation => {
  const { compileDslDocument } = await import("./dslDocument");
  const text = ["nui 1", "line A = segment(start:(0,0),end:(10,0))", operation,
    "point Later = coordinate(x:28,y:0)"].join("\n");
  const parsed = parseDsl(text);
  const candidate = compileDslDocument(text, { stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `stage:${index}`])) });
  expect(candidate.unassignedReferenceDraft?.rootStagePhase).toBeUndefined();
});

describe("#2570 and #2628 Text anchor marker", () => {
  it("recognizes only the exact named geometry value, not literal Text", () => {
    const source = fixture + 'text Note = label(text: "literal <?>", anchor: <?>, size: 3)';
    expect(marked(source)).toEqual([{name:"Note",key:"anchor",text:token,physical:[token],
      kind:"unassignedReference",geometryInterface:"point",role:"geometry"}]);
  });

  it("registers nested file Group anchor markers without treating literal bytes as a slot", () => {
    const source = fixture + 'namespace Outer {\n  namespace Inner {\n    text Note = label(text: "literal <?>", anchor: <?>, size: 3)\n  }\n}';
    expect(marked(source)).toEqual([{ name: "Note", key: "anchor", text: token, physical: [token],
      kind: "unassignedReference", geometryInterface: "point", role: "geometry" }]);
  });

  it.each([
    'text Note = label(text: "literal <?>", size: 3)',
    'text Note = label(text: "literal <?>", anchor: (0,0), size: 3)',
    'text Note = label(text: "literal <?>", anchor: "<?>" , size: 3)',
    'text Note = label(text: "${<?>#length}", anchor: (0,0), size: 3)',
    'text Note = label(text: "sample", anchor: (0,0), size: <?>)',
    'module M() {\n  text Note = label(text: "sample", anchor: <?>, size: 3)\n}'
  ])("does not widen Text or an unrelated optional slot: %s", statement => {
    expect(marked(fixture+statement)).toEqual([]);
  });
});

describe("#2570 Text interpolation length receiver", () => {
  const refs = (text: string) => parseDsl(text).statements.flatMap(s => s.attrs.flatMap(a => a.structuredReferenceMarkers ?? []));
  it("uses stable interpolation positions and exact receiver bytes", () => {
    const input = fixture + 'text T = label(text: "literal <?> / ${<?>#length} / ${<?>#length}", anchor: A, size: 3)';
    const markers = refs(input);
    expect(markers).toHaveLength(2);
    for (const marker of markers) {
      expect(marker).toMatchObject({ field: "lengthReceiver", geometryInterface: "path" });
      const [span] = marker.physicalSpan.segments;
      expect(input.slice(span!.from, span!.to + 7)).toBe("<?>#length");
    }
    for (const index of [0,1]) {
      const [span] = markers[index]!.physicalSpan.segments;
      const filled = input.slice(0,span!.from)+"L"+input.slice(span!.to);
      expect(refs(filled).map(marker=>marker.index)).toEqual([markers[1-index]!.index]);
    }
  });

  it("keeps the physical receiver range in a nested Group and leaves Module marking to graph ownership", () => {
    const label = 'text T = label(text: "literal <?> ${<?>#length}", anchor: A, size: 3)';
    const input = fixture + `namespace Outer {\n  namespace Inner {\n    ${label}\n  }\n}`;
    const markers = refs(input);
    expect(markers).toHaveLength(1);
    expect(markers[0]).toMatchObject({ field: "lengthReceiver", geometryInterface: "path" });
    expect(markers[0]?.physicalSpan.segments).toEqual([{
      from: input.indexOf("${<?>#length}") + 2, to: input.indexOf("${<?>#length}") + 5
    }]);
    expect(refs(fixture + `module M() {\n  namespace G {\n    ${label}\n  }\n}`)).toEqual([]);
  });

  it.each(["literal <?>", "${<?>}", "${<?>#x}", "${<?>#length + 1}"])("does not admit %s", raw => {
    expect(refs(fixture + `text T = label(text: "${raw}", anchor: A, size: 3)`)).toEqual([]);
  });
});

describe("#2570 Extract head markers", () => {
  it("keeps exact original part ordinals and maps only range fields to intentional holes", async () => {
    const { extractUnassignedSlotsFor } = await import("./dslUnassignedReference");
    const source = fixture + [
      "extract E(source: <?>, parts:[",
      "  Top: start..<?>, // retain <?> as comment",
      "  Bottom: <?>..end",
      "])"
    ].join("\n");
    const parsed = parseDsl(source);
    const index = parsed.statements.findIndex(statement => statement.kind === "extract");
    const head = parsed.statements[index];
    expect(head?.kind === "extract" && head.parts.map(part=>part.name)).toEqual(["Top","Bottom"]);
    expect(extractUnassignedSlotsFor(parsed,index).map(slot=>[
      slot.geometryInterface, slot.structuredSlot, source.slice(slot.range.from,slot.range.to)
    ])).toEqual([
      ["path",undefined,token],
      ["point",{index:0,field:"right",name:"Top"},token],
      ["point",{index:1,field:"left",name:"Bottom"},token]
    ]);
    expect(parsed.statements.flatMap(statement=>statement.kind==="element"&&statement.extractPart?[statement.extractPart.partIndex]:[]))
      .toEqual([0,1]);
  });

  it.each([
    "namespace Outer {\n namespace Inner {\n extract E(source: <?>, parts:[Top: start..<?>, Later: P..end])\n }\n}",
    "module Face() {\n namespace Inner {\n extract E(source: <?>, parts:[Top: start..<?>, Later: P..end])\n }\n}"
  ])("recognizes exact authored Extract slots inside a supported owner: %s", async statement => {
    const { extractUnassignedSlotsFor } = await import("./dslUnassignedReference");
    const parsed = parseDsl(fixture + statement);
    const index = parsed.statements.findIndex(item => item.kind === "extract");
    expect(extractUnassignedSlotsFor(parsed, index).map(slot => [
      slot.geometryInterface, slot.structuredSlot, parsed.sourceMap.source.slice(slot.range.from, slot.range.to)
    ])).toEqual([
      ["path", undefined, token],
      ["point", { index: 0, field: "right", name: "Top" }, token]
    ]);
  });

  it.each([
    'extract E(source: "<?>" , parts:[Top: start..end])',
    'extract E(source: L, parts:[Top: start.."<?>"])',
    'example {\n extract E(source: <?>, parts:[Top: start..end])\n}'
  ])("does not promise unsupported Extract marker syntax: %s", async statement => {
    const { extractUnassignedSlotsFor } = await import("./dslUnassignedReference");
    const parsed = parseDsl(fixture+statement);
    const index = parsed.statements.findIndex(item=>item.kind==="extract");
    expect(extractUnassignedSlotsFor(parsed,index)).toEqual([]);
  });
});

describe("#2570 direct angle authoring carrier", () => {
  const source = (expression: string, consumer = "point Read = coordinate(x:V+1,y:0)") =>
    ["nui 1", "point A = coordinate(x:0,y:0)", "point B = coordinate(x:40,y:0)",
      "line L = segment(start:A,end:B)", `const V: number = ${expression}`, consumer,
      "point Keep = coordinate(x:25,y:80)"].join("\n");

  it.each(["angle(<?>, B)", "angle(A, <?>)", "angle(<?>, <?>)"])("admits only intended point cells: %s", async expression => {
    const { compileFreshCanonicalText } = await import("../document/canonicalDocument");
    const { compileDslDocument } = await import("./dslDocument");
    const text = source(expression);
    const current = compileFreshCanonicalText(text, true).currentCompiled;
    expect(current.document).toBeNull();
    const draft = current.unassignedReferenceDraft?.compiled;
    expect(draft?.document?.elements.map(element => element.name)).toEqual(["A","B","L","Keep"]);
    expect([...current.graphUnassignedReferenceTargets!.values()].flat().every(slot =>
      text.slice(slot.range.from, slot.range.to) === "<?>" && slot.geometryInterface === "point")).toBe(true);
    expect(compileDslDocument(text,{sourcePurpose:"formal-output",stagedRootScalarReferenceRoles:true})
      .unassignedReferenceDraft).toBeUndefined();
  });

  it.each([
    "angle(<?>, Missing)", "angle(<?>, L)", 'angle("<?>", B)', "angle(<?>, B) + 1",
    "angle(A,<?>#length)", "angle(<?> + A,B)", "angle(<?>,)", "pathDistance(path:L,point1:<?>,point3:B)"
  ])("refuses unproved operands or sibling bindings: %s", async expression => {
    const { compileFreshCanonicalText } = await import("../document/canonicalDocument");
    expect(compileFreshCanonicalText(source(expression), true).currentCompiled.unassignedReferenceDraft).toBeUndefined();
  });

  it("refuses a retained angle operand that depends on the unfinished binding", async () => {
    const { compileFreshCanonicalText } = await import("../document/canonicalDocument");
    expect(compileFreshCanonicalText(source("angle(<?>, Read)"), true).currentCompiled.unassignedReferenceDraft).toBeUndefined();
  });

  it("refuses unproven consumers rather than removing a visible declaration", async () => {
    const { compileFreshCanonicalText } = await import("../document/canonicalDocument");
    const text = source("angle(<?>, B)", 'text Read = label(text: "value", anchor:A, size:V)');
    expect(compileFreshCanonicalText(text, true).currentCompiled.unassignedReferenceDraft).toBeUndefined();
  });
});

describe("#2570 direct pathDistance authoring carrier", () => {
  const prelude = ["nui 1", "point A = coordinate(x:0,y:0)", "point B = coordinate(x:40,y:0)",
    "line L = segment(start:A,end:B)"];
  it("uses canonical named roles and exact spans regardless of source order", async () => {
    const { compileFreshCanonicalText } = await import("../document/canonicalDocument");
    const source = [...prelude, "const Reading: number = pathDistance(point2:<?>,path:<?>,point1:<?>)"].join("\n");
    const draft = compileFreshCanonicalText(source,true).currentCompiled;
    const cells = [...draft.graphUnassignedReferenceTargets!.values()].flat();
    expect(cells.map(cell => [cell.label,cell.geometryInterface,cell.structuredSlot?.index,
      source.slice(cell.range.from,cell.range.to)])).toEqual([
      ["point2","point",2,"<?>"],["path","path",0,"<?>"],["point1","point",1,"<?>"]
    ]);
  });
  it.each([
    "const Reading: number = pathDistance(point1:A,path:A,point2:<?>)",
    "const Reading: number = pathDistance(point1:L,path:<?>,point2:B)",
    "const Reading: number = pathDistance(point1:Missing,path:<?>,point2:B)",
    "const Reading: number = pathDistance(point1:A,point1:B,path:<?>)",
    "const Reading: number = pathDistance(point1:A,point2:B,unused:<?>)",
    "const Reading: number = pathDistance(L,A,<?>)",
    "const Reading: number = pathDistance(point1:A,path:L,point2:<?>#end)",
    "const Reading: number = pathDistance(point1:A,path:L,point2:<?>) + 1",
    "example {\n const Reading: number = pathDistance(point1:A,path:L,point2:<?>)\n}",
    "module M() {\n const Reading: number = pathDistance(point1:A,path:L,point2:<?>)\n}"
  ])("does not authorize invalid or unproved path carrier: %s", async body => {
    const { compileFreshCanonicalText } = await import("../document/canonicalDocument");
    const draft = compileFreshCanonicalText([...prelude,body].join("\n"),true).currentCompiled;
    expect(draft.unassignedReferenceDraft).toBeUndefined();
    expect(draft.graphUnassignedReferenceTargets).toBeUndefined();
  });
});

describe("#2570 coordinate direct scalar geometry cells", () => {
  const source = (line: string) => ["nui 1", "point A = coordinate(x:0,y:0)",
    "point B = coordinate(x:40,y:0)", "line L = segment(start:A,end:B)", line].join("\n");
  it.each([
    "point Pending = coordinate(x:angle(<?>,B),y:5)",
    "point Pending = coordinate(x:angle(<?>, B)+1, y:5)",
    "point Pending = coordinate(x:5,y:distance(<?>,B)+3)",
    "point Pending = coordinate(x:5,y:pathDistance(point1:A,path:<?>,point2:B))",
    "point Pending = coordinate(x:5,y:pathDistance(point1:A,path:<?>,point2:B)+3)"
  ])("holds the authored point out of formal Output: %s", async line => {
    const { compileFreshCanonicalText } = await import("../document/canonicalDocument");
    const { compileDslDocument } = await import("./dslDocument");
    const text = source(line);
    const current = compileFreshCanonicalText(text,true).currentCompiled;
    expect(current.unassignedReferenceDraft?.compiled.document?.elements.map(element=>element.name)).toEqual(["A","B","L"]);
    const slots=[...current.graphUnassignedReferenceTargets!.values()].flat();
    expect(slots).toHaveLength(1);
    expect(text.slice(slots[0]!.range.from,slots[0]!.range.to)).toBe("<?>");
    expect(slots[0]!.geometryInterface).toBe(line.includes("path:<?>")?"path":"point");
    expect(current.document).toBeNull();
    const output = compileDslDocument(text,{sourcePurpose:"formal-output",stagedRootScalarReferenceRoles:true});
    expect(output.document).toBeNull();
    expect(output.unassignedReferenceDraft).toBeUndefined();
  });

  it.each([
    "point Pending = coordinate(x:angle(<?>, B), y:angle(A, <?>))",
    "point Pending = coordinate(x:if (true) { angle(<?>, B) } else { 1 }, y:5)",
    "point Pending = coordinate(x:angle(<?>, Missing), y:5)",
    "point Pending = coordinate(x:angle(<?>, L), y:5)",
    "point Pending = coordinate(x:angle(<?>, Pending), y:5)",
    "point Pending = offset(from:A,dx:angle(<?>, B),dy:5)",
    "example {\n point Pending = coordinate(x:angle(<?>, B),y:5)\n}"
  ])("does not authorize unsupported coordinate scope or shape: %s", async line => {
    const { compileFreshCanonicalText } = await import("../document/canonicalDocument");
    const compiled = compileFreshCanonicalText(source(line),true).currentCompiled;
    expect(compiled.unassignedReferenceDraft).toBeUndefined();
    expect(compiled.graphUnassignedReferenceTargets).toBeUndefined();
  });
});
