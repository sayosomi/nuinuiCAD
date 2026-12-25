import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits, queryDslSourceGeometryReferenceCopy } from "@nuinuicad/nui-language";

const view = (rows: string[]) => {
  const normalizedSource = rows.join("\n");
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, { preparsed, stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `copy:${i}`])) });
  return { source, compiled, at: (text: string, delta = 0) => queryDslSourceGeometryReferenceCopy(
    source, compiled, normalizedSource.lastIndexOf(text) + delta) };
};

it.each([0, 1, 3].flatMap(depth => [0, 2].map(calls => [depth, calls] as const)))(
  "owns exact private definitions and symbolic operands at depth %i with %i Example instances", (depth, calls) => {
    const groups = Array.from({ length: depth }, (_, i) => `G${i + 1}`);
    const { compiled, at } = view([
      "nui 1", "point A = coordinate(x:90,y:1)", "module M(P: point) {",
      "  namespace Sibling {", "    point A = coordinate(x:80,y:1)", "  }",
      ...groups.map(name => `namespace ${name} {`),
      "point A = coordinate(x:7,y:2)", "point Private = offset(from: A,dx:2,dy:0)",
      "point Symbol = offset(from: P,dx:1,dy:0)",
      ...groups.map(() => "}"), "}",
      ...(calls ? ["example {", "point First = coordinate(x:10,y:0)", "point Second = coordinate(x:20,y:0)",
        "instance M1 = M(P: First)", "instance M2 = M(P: Second)", "}"] : [])
    ]);
    expect(compiled.diagnostics).toEqual([]);
    const full = "::"+[...groups, "A"].join("::");
    expect(at("A = coordinate(x:7")).toContainEqual({ text: full, kind: "full" });
    expect(at("from: A")).toContainEqual({ text: full, kind: "full" });
    expect(at("from: A", 6)).toContainEqual({ text: full, kind: "full" });
    expect(at("from: P")).toContainEqual({ text: "P", kind: "full" });
    expect(at("from: P", 6)).toContainEqual({ text: "P", kind: "full" });
  });

it("separates endpoint and whole geometry, and excludes nongeometry", () => {
  const { at } = view(["nui 1", "namespace G {", "line L = segment(start:(0,0),end:(20,0))",
    "point Q = offset(from: L#end,dx:2,dy:0)", "}"]);
  expect(at("from: L#end")).toEqual([
    { text: "::G::L#end", kind: "full" }, { text: "G::L#end", kind: "equivalent" },
    { text: "L#end", kind: "equivalent" }, { text: "::G::L", kind: "whole" }
  ]);
  expect(at("dx:2")).toEqual([]);
});

it("uses only the typed line list item beneath the caret, or the singleton key", () => {
  const { at, compiled } = view([
    "nui 1", "line L = segment(start:(0,0),end:(20,0))", "line M = segment(start:(0,2),end:(20,2))",
    "line One = mirrorCopy(axis1:(0,0),axis2:(0,10),baseLines: [L])",
    "line Two = mirrorCopy(axis1:(0,0),axis2:(0,10),baseLines: [L, M])"
  ]);
  expect(compiled.diagnostics).toEqual([]);
  expect(at("baseLines: [L])")).toContainEqual({ text: "::L", kind: "full" });
  expect(at("baseLines: [L, M]")).toEqual([]);
  expect(at("[L, M]", 1)).toContainEqual({ text: "::L", kind: "full" });
  expect(at("[L, M]", 4)).toContainEqual({ text: "::M", kind: "full" });
});

it("uses the Example geometry and never substitutes the homonymous root", () => {
  const { at, compiled } = view([
    "nui 1", "point A = coordinate(x:90,y:1)", "example {", "namespace G {",
    "point A = coordinate(x:7,y:2)", "point Use = offset(from: A,dx:2,dy:0)", "}", "}"
  ]);
  expect(compiled.diagnostics).toEqual([]);
  expect(at("A = coordinate(x:7")).toEqual([{ text: "G::A", kind: "full" }, { text: "A", kind: "equivalent" }]);
  expect(at("from: A")).toEqual([{ text: "G::A", kind: "full" }, { text: "A", kind: "equivalent" }]);
});

it("re-resolves each offered generated endpoint through the compiler at the same authored stage", () => {
  const template = [
    "nui 1", "module Card() {", "namespace Body {",
    "point A = coordinate(x:0,y:0)", "point B = coordinate(x:20,y:0)",
    "line Base = segment(start:A,end:B)",
    "transformCopy Copy(startPoint:A, endPoint:B, parts:[Edge:Base])",
    "point Read = onLine(from: $,distance:2)", "}", "}"
  ];
  const compile = (operand: string) => view(template.map(line => line.replace("$", operand)));
  const { at, compiled } = compile("Copy.Edge#start");
  const identity = (model: typeof compiled) => {
    expect(model.diagnostics).toEqual([]);
    return model.moduleSemanticAnalysis?.definitions[0]?.bodyStatements.flatMap(body => body.geometryReferences)
      .find(site => site.reference.source.endsWith(".Edge#start"))?.reference.target;
  };
  const choices = at("from: Copy.Edge");
  expect(choices).toEqual([
    { text: "::Body::Copy.Edge#start", kind: "full" },
    { text: "Body::Copy.Edge#start", kind: "equivalent" },
    { text: "Copy.Edge#start", kind: "equivalent" },
    { text: "::Body::Copy.Edge", kind: "whole" }
  ]);
  expect(identity(compiled)).toMatchObject({ kind: "sourceGeometry", pointKey: "start", geometryKind: "line" });
  for (const choice of choices.filter(x => x.kind !== "whole")) {
    expect(identity(compile(choice.text).compiled)).toEqual(identity(compiled));
  }
});

it("does not shorten a qualified reference to a same-name parameter", () => {
  const { at, compiled } = view([
    "nui 1", "module Card(Anchor: point) {", "namespace Other {",
    "point Anchor = coordinate(x:7,y:2)", "}", "namespace Nested {",
    "point Read = offset(from:Other::Anchor,dx:1,dy:0)", "}", "}"
  ]);
  expect(compiled.diagnostics).toEqual([]);
  expect(at("from:Other")).toEqual([{ text: "::Other::Anchor", kind: "full" }, {text:"Other::Anchor",kind:"equivalent"}]);
});

it("rejects unresolved, duplicate, and empty authored list keys instead of counting one surviving member", () => {
  for (const items of ["L, Missing", "L, L", ""]) {
    const { at } = view([
      "nui 1", "line L = segment(start:(0,0),end:(20,0))",
      `line Mirrored = mirrorCopy(axis1:(0,0),axis2:(0,10),baseLines:[${items}])`
    ]);
    expect(at("baseLines")).toEqual([]);
  }
});

it("ignores vector expressions, numeric properties, comments, coordinates, holes, and unresolved references", () => {
  const valid = view([
    "nui 1", "point A = coordinate(x:1,y:2)", "text Note = label(text:\"label\",anchor:A - (-5,5),size:3.5)",
    "line L = segment(start:A,end:(20,0)) // comment A", "const Length: number = L#length"
  ]);
  expect(valid.compiled.diagnostics).toEqual([]);
  expect(valid.at("start:A", 6)).toContainEqual({ text: "::A", kind: "full" });
  for (const token of ["Note = label", "anchor:A", "A - (-5,5)", "comment A", "(20,0)", "L#length"]) expect(valid.at(token)).toEqual([]);
  for (const input of ["<?>", "Missing"]) {
    const invalid = view(["nui 1", `line L = segment(start:${input},end:(20,0))`]);
    expect(invalid.at("start:")).toEqual([]);
    expect(invalid.at(input)).toEqual([]);
  }
});

it("declines numeric indexed repetition and geometry declared inside a for block", () => {
  const { at, compiled } = view([
    "nui 1", "const I: number = 0", "for i in range(min:0,max:1,step:1) {", "namespace G {",
    "line Mark = segment(start:(0,i),end:(10,i))", "const Read: number = Mark[I + 0]#length",
    "point Consumer = coordinate(x:Read,y:0)", "}", "}"
  ]);
  expect(compiled.diagnostics).toEqual([]);
  expect(at("Mark =")).toEqual([]);
  expect(at("Mark[I + 0]")).toEqual([]);
});

it("recompiles the same-name sibling counterexample and refuses the shorter wrong geometry", () => {
  const fixture = [
    "nui 1", "point Same = coordinate(x:90,y:0)", "module Closed() {", "namespace Outer {",
    "point Same = coordinate(x:70,y:0)", "namespace Good {", "point Same = coordinate(x:5,y:0)", "}",
    "namespace Other {", "point Same = coordinate(x:33,y:0)", "point Read = offset(from:$,dx:4,dy:0)", "}", "}", "}"
  ];
  const compile = (ref: string) => view(fixture.map(row => row.replace("$", ref)));
  const { at, compiled } = compile("Good::Same");
  const lookup = (model: typeof compiled) => {
    expect(model.diagnostics).toEqual([]);
    return model.moduleSemanticAnalysis?.definitions[0]?.bodyStatements.flatMap(body => body.geometryReferences)
      .find(slot => slot.reference.source.endsWith("Same"))?.reference.target;
  };
  expect(at("from:Good")).toEqual([
    { text: "::Outer::Good::Same", kind: "full" }, {text:"Outer::Good::Same",kind:"equivalent"}, { text: "Good::Same", kind: "equivalent" }
  ]);
  expect(lookup(compiled)).toMatchObject({ kind: "sourceGeometry", statementId: "copy:6" });
  expect(lookup(compile("Outer::Good::Same").compiled)).toEqual(lookup(compiled));
  expect(lookup(compile("Same").compiled)).toMatchObject({ kind: "sourceGeometry", statementId: "copy:9" });
});

it("copies schema-owned named operands in builtins and immutable constructions", () => {
  const { at, compiled } = view([
    "nui 1", "point A = coordinate(x:0,y:0)", "point B = coordinate(x:20,y:0)",
    "line L = segment(start:A,end:B)",
    "const D: number = pathDistance(path:L,point1:A,point2:B)",
    "const Origin: point = onLine(from:L#end,distance:5)"
  ]);
  expect(compiled.diagnostics).toEqual([]);
  for (const [token, delta, expected] of [
    ["path:L", 0, "::L"], ["path:L", 5, "::L"], ["point1:A", 0, "::A"],
    ["point2:B", 0, "::B"], ["from:L#end", 0, "::L#end"], ["from:L#end", 5, "::L#end"]
  ] as const) expect.soft(at(token, delta)).toContainEqual({ text: expected, kind: "full" });
  expect(at("distance:5")).toEqual([]);
});

it("copies a typed line parameter endpoint as a symbolic authored reference", () => {
  const { at, compiled } = view([
    "nui 1", "module M(L: line) {", "namespace G {",
    "point A = onLine(from:L#end,distance:5)", "}", "}",
    "line One = segment(start:(0,0),end:(20,0))", "line Two = segment(start:(0,5),end:(30,5))",
    "example {", "instance A = M(L:One)", "instance B = M(L:Two)", "}"
  ]);
  expect(compiled.diagnostics).toEqual([]);
  expect.soft(at("from:L#end")).toEqual([{ text: "L#end", kind: "full" }, { text: "L", kind: "whole" }]);
  expect(at("from:L#end", 5)).toEqual([{ text: "L#end", kind: "full" }, { text: "L", kind: "whole" }]);
});

it("projects ordinary point-list items and individual inline Module geometry-array items", () => {
  const { at, compiled } = view([
    "nui 1", "point A = coordinate(x:0,y:0)", "point B = coordinate(x:20,y:0)",
    "line L = segment(start:A,end:B)", "line N = segment(start:(0,5),end:(30,5))",
    "line Outline = polyline(points:[A, B],closed:false)",
    "module M(Edges: line[]) {", "point C = coordinate(x:1,y:2)", "}",
    "example {", "instance Single = M(Edges: [L])", "instance Multiple = M(Edges: [L, N])", "}"
  ]);
  expect(compiled.diagnostics).toEqual([]);
  expect.soft(at("[A, B]", 1)).toContainEqual({ text: "::A", kind: "full" });
  expect.soft(at("[A, B]", 4)).toContainEqual({ text: "::B", kind: "full" });
  expect.soft(at("points:")).toEqual([]);
  expect.soft(at("Edges: [L])")).toContainEqual({ text: "::L", kind: "full" });
  expect.soft(at("Edges: [L])", 8)).toContainEqual({ text: "::L", kind: "full" });
  expect.soft(at("Edges: [L, N])")).toEqual([]);
  expect.soft(at("[L, N]", 1)).toContainEqual({ text: "::L", kind: "full" });
  expect(at("[L, N]", 4)).toContainEqual({ text: "::N", kind: "full" });
});

it("uses caller-local geometry for a typed literal, never a homonymous root or a callee's private line", () => {
  const { at, compiled } = view([
    "nui 1", "line L = segment(start:(0,0),end:(20,0))",
    "module M(Edges: line[]) {", "line L = segment(start:(0,2),end:(30,2))", "}",
    "example {", "namespace Caller {", "line L = segment(start:(0,3),end:(40,3))",
    "instance Use = M(Edges: [L])", "}", "}"
  ]);
  expect(compiled.diagnostics).toEqual([]);
  for (const offset of [0, 8]) {
    expect(at("Edges: [L]", offset)).toEqual([
      { text: "Caller::L", kind: "full" }, { text: "L", kind: "equivalent" }
    ]);
  }
});

it("keeps a proved module-root marker distinct from shadowed names and Group paths", () => {
  const { source, at, compiled } = view([
    "nui 1", "point Anchor = coordinate(x:90,y:0)", "module M() {",
    "point Anchor = coordinate(x:3,y:4)", "namespace G {", "point Anchor = coordinate(x:8,y:1)",
    "point Out = offset(from: ::Anchor,dx:1,dy:2)", "}", "}"
  ]);
  expect(compiled.diagnostics).toEqual([]);
  expect(at("from: ::")).toEqual([{ text: "::Anchor", kind: "full" }]);
  expect(at("::Anchor", 2)).toEqual([{ text: "::Anchor", kind: "full" }]);
  expect(queryDslReferenceSpellingEdits(source, compiled, source.normalizedSource.indexOf("::Anchor") + 2)).toEqual({});
});

it("copies Module-root line and path operands without copying their shadowing Group names", () => {
  const { at, compiled } = view([
    "nui 1", "module M() {",
    "line Edge = segment(start:(0,0),end:(10,0))", "path Track = from(source:Edge)",
    "namespace G {", "line Edge = segment(start:(0,4),end:(10,4))", "path Track = from(source:Edge)",
    "path ReadEdge = from(source: ::Edge)", "path ReadTrack = from(source: ::Track)", "}", "}"
  ]);
  expect(compiled.diagnostics).toEqual([]);
  for (const target of ["Edge", "Track"]) {
    const token = `::${target}`;
    expect(at(`source: ${token}`)).toEqual([{ text: token, kind: "full" }]);
    expect(at(token, "::".length)).toEqual([{ text: token, kind: "full" }]);
  }
});

it.each(["point", "line", "path"] as const)("#3075 rebinds %s inputs without narrowing", type => {
  const point = type === "point";
  const key = point ? "from" : "source";
  const call = (value: string) => point ? `offset(from: ${value},dx:1,dy:0)` : `from(source: ${value})`;
  for (const declaration of point ? ["point B", "const B: point"] : [`${type} B`]) {
    const read = (supplier: string, operand: string) => view(["nui 1",
      ...["A", "Other"].map((name, i) => point ? `point ${name}=coordinate(x:${i},y:0)`
        : `line ${name}=segment(start:(0,0),end:(10,${i}))`),
      `${declaration} = ${call(supplier)}`, `${type} C = ${call(operand)}`]);
    const token = `B#input#${key}`;
    const initial = read("A", token);
    expect(initial.compiled.diagnostics).toEqual([]);
    const choices = [{text:"::" + token,kind:"full"}, {text:token,kind:"equivalent"}];
    expect(initial.at(key + ": " + token)).toEqual(choices);
    for (const offset of [0, 3, token.length]) expect(initial.at(token, offset)).toEqual(choices);
    for (const {text} of choices) for (const supplier of ["A", "Other"]) {
      const {compiled} = read(supplier, text);
      expect(compiled.diagnostics).toEqual([]);
      const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis!;
      const reference = analysis.rootGeometryReferencesByStatementId.get("copy:4")?.find(site =>
        site.reference.source === text)?.reference;
      expect(reference?.target).toMatchObject({kind:"constructionInput", ownerStatementId:"copy:3",
        argument:key, parameterKey:point ? "fromPoint" : "source", interfaceType:type,
        sourceTarget:{kind:"sourceGeometry",statementId:supplier === "A" ? "copy:1" : "copy:2"}});
    }
  }
});

it("#3075 keeps the qualified receiver despite a same-name local and an inline supplier", () => {
  const {compiled,at} = view(["nui 1", "namespace G {", "line B=segment(start:(0,0),end:(1,0))", "}",
    "namespace H {", "line B=segment(start:(2,0),end:(3,0))",
    "point Read=offset(from: G::B#input#start,dx:1,dy:0)", "}"]);
  expect(compiled.diagnostics).toEqual([]);
  expect(at("G::B#input#start")).toEqual([{text:"::G::B#input#start",kind:"full"},
    {text:"G::B#input#start",kind:"equivalent"}]);
});

it.each(["B#input", "B#input#missing", "B#input#dx", "Alias#input#from", "B[0]#input#from", "B[i]#input#from",
  "B#input#from#x", "One.B#input#from"])("#3075 refuses %s", token => {
  const {at} = view(["nui 1","point A=coordinate(x:1,y:2)","point B=offset(from:A,dx:1,dy:0)",
    "const Alias: point=B","module M() {","point P=coordinate(x:0,y:0)","point B=offset(from:P,dx:1,dy:0)","export { B }","}","instance One=M()",
    `point Read=offset(from: ${token},dx:1,dy:0)`]);
  for (const delta of [0, token.length]) expect(at(token, delta)).toEqual([]);
});

it.each([
  ["line", "segment(start:A,end:(4,0))", "start"],
  ["path", "arc(center:A,radius:5,start:0,end:90)", "center"]
])("#3075 resolves a Module-local pure %s owner and excludes the root namesake", (type, call, key) => {
  const token = `B#input#${key}`;
  const rows = ["nui 1", "point A=coordinate(x:1,y:1)", `const B: ${type}=${call}`,
    "module M() {", "namespace G {", "point A=coordinate(x:2,y:2)", `const B: ${type}=${call}`,
    `point C=offset(from: ${token},dx:1,dy:0)`, "}", "}", "instance One=M()"];
  const {compiled,at} = view(rows);
  expect(compiled.diagnostics).toEqual([]);
  const choices = at(token);
  expect(choices.map(choice => choice.text)).toEqual(["::G::"+token,"G::"+token,token]);
  for (const {text} of choices) {
    const next = view(rows.map(row => row.replace(token, text))).compiled;
    expect(next.diagnostics).toEqual([]);
    const body = next.moduleSemanticAnalysis!.definitions[0].bodyStatements.find(statement => statement.statementIndex === 7);
    expect(body?.geometryReferences.find(site => site.reference.source === text)?.reference.target)
      .toMatchObject({kind:"constructionInput",ownerStatementId:"copy:6",argument:key,interfaceType:"point"});
  }
});

it("#3075 retains the declared path slot of a pure construction across processing stages", () => {
  const read = (token: string) => view(["nui 1", "line L=segment(start:(0,0),end:(10,0))",
    "reverse L ()", "line Axis=segment(start:(5,-1),end:(5,1))",
    "const Cross: point=intersection(line1:L,line2:Axis,index:0,extensions:false)",
    `path Read=from(source: ${token})`]);
  const token = "Cross#input#line1";
  const initial = read(token);
  expect(initial.compiled.diagnostics).toEqual([]);
  expect(initial.at(token).map(choice => choice.text)).toEqual(["::"+token,token]);
  for (const {text} of initial.at(token)) {
    const {compiled} = read(text);
    const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis!;
    expect(analysis.rootGeometryReferencesByStatementId.get("copy:5")?.[0].reference.target)
      .toMatchObject({kind:"constructionInput",ownerStatementId:"copy:4",interfaceType:"path",parameterKey:"line1Id",
        sourceTarget:{kind:"sourceGeometry",statementId:"copy:1",stagePath:["$prefix:2"]}});
  }
});

it("#3075 drops an invalidated supplier and rejects stale snapshots", () => {
  const token = "B#input#from";
  const read = (supplier: string) => view(["nui 1", "point A=coordinate(x:1,y:2)",
    `point B=offset(from:${supplier},dx:1,dy:0)`, `const C: point=offset(from: ${token},dx:1,dy:0)`]);
  const {source,compiled,at} = read("A");
  expect(at(token).map(choice => choice.text)).toEqual(["::"+token,token]);
  const invalid = read("Z");
  expect(invalid.at(token)).toEqual([]);
  for (const stale of [invalid.source, {...source,sourceRevision:2}]) {
    expect(queryDslSourceGeometryReferenceCopy(stale,compiled,source.normalizedSource.indexOf(token))).toEqual([]);
  }
});
