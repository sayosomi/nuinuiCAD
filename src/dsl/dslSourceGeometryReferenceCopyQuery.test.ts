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

const typedCopyTarget = (compiled: ReturnType<typeof view>["compiled"], token: string) => {
  const semantic = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis!;
  const refs = [...semantic.rootGeometryReferencesByStatementId.values()].flatMap(x => x)
    .concat(semantic.definitions.flatMap(definition => definition.bodyStatements.flatMap(statement => statement.geometryReferences)));
  const matches = refs.filter(site => site.reference.source === token && site.reference.resolution === "resolved");
  expect(matches).toHaveLength(1);
  const target = matches[0]!.reference.target;
  if (target?.kind === "collectionIndex") return { kind: target.kind, collectionValueId: target.collectionValueId,
    index: target.index.ast.kind === "numberLiteral" ? target.index.ast.value : null,
    elementInterfaceType: target.elementInterfaceType, pointKey: target.pointKey, stagePath: target.stagePath };
  if (target?.kind === "recordFieldValue") return { kind: target.kind, record: target.record, field: target.field,
    valueType: target.valueType, pointKey: target.pointKey, stagePath: target.stagePath };
  throw Error("Expected a typed geometry value selector");
};

it.each(["root", "module", "example"] as const)("#3071 preserves every typed receiver in a static nested %s", scope => {
  const rows = ["nui 1", "record R(p:point,l:line,t:path)", "point Global=coordinate(x:9,y:9)",
    ...(scope === "root" ? [] : scope === "module" ? ["module M() {"] : ["example {"]),
    "namespace G {", "namespace Inner {", "point A=coordinate(x:0,y:0)", "point B=coordinate(x:10,y:0)",
    "line L=segment(start:A,end:B)", "path T=from(source:L)",
    "const Points:point[]=[A,B]", "const Lines:line[]=[L]", "const Paths:path[]=[T]",
    "const Rec:R=R(p:A,l:L,t:T)",
    "point Read=offset(from: $,dx:1,dy:0)", "}", "}", ...(scope === "root" ? [] : ["}"])];
  for (const [token, read, property] of [
    ["Points[1]", "point Read=offset(from: $,dx:1,dy:0)", undefined],
    ["Lines[0]", "path Read=from(source: $)", undefined],
    ["Paths[0]", "path Read=from(source: $)", undefined],
    ["Lines[0]#end", "point Read=offset(from: $,dx:1,dy:0)", "end"],
    ["Paths[0]#start", "point Read=offset(from: $,dx:1,dy:0)", "start"],
    ["Rec.p", "point Read=offset(from: $,dx:1,dy:0)", undefined],
    ["Rec.l", "path Read=from(source: $)", undefined],
    ["Rec.t", "path Read=from(source: $)", undefined]
  ] as const) {
    const compile = (operand: string, statement = read as string) => view(rows.map(row =>
      row.startsWith("point Read=") ? statement.replace("$",operand) : row));
    const {compiled,at} = compile(token);
    expect(compiled.diagnostics).toEqual([]);
    const full = (scope === "example" ? "" : "::") + "G::Inner::" + token;
    const expected = [
      { text: full, kind: "full" }, ...(scope === "example" ? [] : [{ text: "G::Inner::" + token, kind: "equivalent" }]),
      { text: "Inner::" + token, kind: "equivalent" }, {text:token,kind:"equivalent"},
      ...(property ? [{text:full.slice(0,-property.length-1),kind:"whole"}] : [])
    ];
    for(const caret of [0,Math.floor(token.length/2),token.length]) expect(at(token,caret)).toEqual(expected);
    expect(at(read.includes("offset") ? "from: " + token : "source: " + token)).toEqual(expected);
    const target = typedCopyTarget(compiled, token);
    for(const choice of expected) {
      const next = choice.kind === "whole" ? compile(choice.text,"path Read=from(source: $)") : compile(choice.text);
      expect(next.compiled.diagnostics).toEqual([]);
      expect(typedCopyTarget(next.compiled,choice.text)).toEqual(choice.kind==="whole" ? {...target,pointKey:undefined}:target);
    }
  }
});

it("#3071 distinguishes same-valued aliases from namesakes and follows rewritten suppliers", () => {
  const create = (reverse: boolean, input: string, fieldRef: string) => view([
    "nui 1", "record R(p:point)", "point A=coordinate(x:0,y:0)", "point B=coordinate(x:20,y:0)",
    "namespace G {", "const Points:point[]=["+(reverse?"B,A":"A,B")+"]", "const Alias:point[]=Points",
    "const Rec:R=R(p:"+(reverse?"B":"A")+")", "const AliasRec:R=Rec", "}",
    "namespace H {","const Points:point[]=[A,B]", "const Alias:point[]=Points", "const Rec:R=R(p:A)",
    "const AliasRec:R=Rec", "point Read=offset(from: "+input+",dx:1,dy:0)",
    "point Field=offset(from: "+fieldRef+",dx:1,dy:0)", "}"
  ]);
  const initial=create(false,"G::Alias[1]","G::AliasRec.p");
  const changed=create(true,"G::Alias[1]","G::AliasRec.p");
  expect(initial.compiled.diagnostics).toEqual([]);
  expect(changed.compiled.diagnostics).toEqual([]);
  for(const token of ["G::Alias[1]","G::AliasRec.p"]) {
    const choices=initial.at(token);
    expect(choices).toEqual([{text:"::"+token,kind:"full"},{text:token,kind:"equivalent"}]);
    expect(changed.at(token)).toEqual(choices);
    for(const choice of choices) {
      const next=create(true,token.endsWith("[1]")?choice.text:"G::Alias[1]",token.endsWith(".p")?choice.text:"G::AliasRec.p");
      expect(next.compiled.diagnostics).toEqual([]);
      expect(typedCopyTarget(next.compiled,choice.text)).toEqual(typedCopyTarget(initial.compiled,token));
    }
  }
  expect(typedCopyTarget(initial.compiled,"G::Alias[1]")).toMatchObject({collectionValueId:"copy:6"});
  expect(typedCopyTarget(initial.compiled,"G::AliasRec.p")).toMatchObject({record:{statementId:"copy:8"}});
  expect(initial.compiled.sourceLexicalNamespace?.geometryArraySemanticAnalysis?.valuesByStatementId.get("copy:5")?.value)
    .not.toEqual(changed.compiled.sourceLexicalNamespace?.geometryArraySemanticAnalysis?.valuesByStatementId.get("copy:5")?.value);
  expect(initial.compiled.sourceLexicalNamespace?.recordSemanticAnalysis?.valuesByStatementId.get("copy:7")?.constructor?.fields[0]?.value).toBe("A");
  expect(changed.compiled.sourceLexicalNamespace?.recordSemanticAnalysis?.valuesByStatementId.get("copy:7")?.constructor?.fields[0]?.value).toBe("B");
});

it.each(["Points[2]","Points[-1]","Points[1+0]","Points[I]","Points[(1)]","Points[0]#x","Points","Rec","Rec.n","Rec?.p",
  "Rec.p#x","Nested.inner.p","Nested.inner?.p","NoneRec.p","MissingRec.p","N.Points[0]"])("#3071 excludes unproved or out-of-contract %s", token=>{
  const {at}=view(["nui 1","point A=coordinate(x:0,y:0)","point B=coordinate(x:20,y:0)","const Points:point[]=[A,B]",
    "const I:number=1","record R(p:point,n:number)","const Rec:R=R(p:A,n:1)","record S(inner:R)",
    "const Nested:S=S(inner:Rec)","const NoneRec:R?=none","const MissingRec:R=R(p:Missing,n:1)",
    "module M() {","const Points:point[]=[(0,0)]","export { Points }","}","instance N=M()",
    "point Read=offset(from: "+token+",dx:1,dy:0)"]);
  for(const delta of [0,Math.floor(token.length/2),token.length])expect(at(token,delta)).toEqual([]);
});

it("#3071 uses the selected collection only when cardinality is proven, no parameter; #3074 keeps loop occurrence distinct",()=>{
  const {at,compiled}=view(["nui 1","record R(p:point)","module M(Points:point[],Rec:R) {",
    "point Read=offset(from: Points[0],dx:1,dy:0)","point Other=offset(from: Rec.p,dx:1,dy:0)","}"]);
  expect(compiled.diagnostics).toEqual([]);
  expect(at("Points[0]")).toEqual([]);
  expect(at("Rec.p")).toEqual([]);
  const generated=view(["nui 1","point A=coordinate(x:0,y:0)","for i in range(min:0,max:1,step:1) {",
    "line Mark=segment(start:A,end:(10,10))","}","point Read=offset(from: Mark[1]#end,dx:1,dy:0)"]);
  expect(generated.compiled.diagnostics).toEqual([]);
  expect(generated.at("Mark[1]#end").map(choice=>choice.text)).toEqual(["::Mark[1]#end","Mark[1]#end","::Mark[1]"]);
});

it("#3071 preserves the collection member's authored preprocessing stage and declines ambiguous bindings",()=>{
  const rows=["nui 1","line L=segment(start:(0,0),end:(10,0))","reverse L ()",
    "const Lines:line[]=[L]","record R(l:line)","const Rec:R=R(l:L)",
    "point Read=offset(from: Lines[0]#end,dx:1,dy:0)","path FieldRead=from(source: Rec.l)"];
  const initial=view(rows);
  expect(initial.compiled.diagnostics).toEqual([]);
  for(const token of ["Lines[0]#end","Rec.l"]){
    const choices=initial.at(token).filter(choice=>choice.kind!=="whole");
    expect(choices.map(choice=>choice.text)).toEqual(["::"+token,token]);
    for(const choice of choices){
      const candidate=view(rows.map(row=>row.replace(token,choice.text)));
      expect(candidate.compiled.diagnostics).toEqual([]);
      expect(typedCopyTarget(candidate.compiled,choice.text)).toEqual(typedCopyTarget(initial.compiled,token));
      expect(candidate.compiled.sourceLexicalNamespace?.geometryArraySemanticAnalysis?.valuesByStatementId.get("copy:3")?.value)
        .toMatchObject({kind:"literal",members:[{target:{kind:"geometry",statementId:"copy:1",stagePath:["$prefix:2"]}}]});
      expect(candidate.compiled.sourceSemanticAnalysis?.rootRecordValuesByStatementId.get("copy:5"))
        .toEqual(initial.compiled.sourceSemanticAnalysis?.rootRecordValuesByStatementId.get("copy:5"));
    }
  }
  const duplicate=view(["nui 1","point A=coordinate(x:0,y:0)","const Points:point[]=[A]","const Points:point[]=[A]",
    "record R(p:point)","const Rec:R=R(p:A)","const Rec:R=R(p:A)","point Read=offset(from: Points[0],dx:1,dy:0)",
    "point ReadRec=offset(from: Rec.p,dx:1,dy:0)"]);
  expect(duplicate.compiled.diagnostics.length).toBeGreaterThan(0);
  expect(duplicate.at("Points[0]")).toEqual([]);
  expect(duplicate.at("Rec.p")).toEqual([]);
});

const generatedDeclarationIdentity = (compiled: ReturnType<typeof view>["compiled"], head: string, part: string) => {
  const headIndex=compiled.statements.findIndex(row=>row.kind==="extract"&&row.name===head);
  expect(headIndex).toBeGreaterThanOrEqual(0);
  const memberIndex=compiled.statements.findIndex(row=>row.kind==="element"&&row.extractPart?.declarationIndex===headIndex&&row.name===part);
  expect(memberIndex).toBeGreaterThan(headIndex);
  const memberId=compiled.statementMap!.statementIdByStatementIndex!.get(memberIndex);
  return {statementIndex:memberIndex,statementId:memberId};
};
const generatedCopyTarget = (compiled: ReturnType<typeof view>["compiled"], spelling: string) => {
  const analysis=compiled.moduleSemanticAnalysis??compiled.sourceSemanticAnalysis!;
  const refs=[...analysis.rootGeometryReferencesByStatementId.values()].flatMap(x=>x)
    .concat(analysis.definitions.flatMap(def=>def.bodyStatements.flatMap(body=>body.geometryReferences)));
  const matches=refs.filter(site=>site.reference.source===spelling&&site.reference.resolution==="resolved");
  expect(matches).toHaveLength(1);
  const target=matches[0]!.reference.target;
  expect(target?.kind).toBe("sourceGeometry");
  return target;
};

it.each(["root","module","example"] as const)("#3072 copies a named generated part in nested %s, preserving its owner and stage", scope=>{
  const rows=["nui 1",...(scope==="root"?[]:[scope==="module"?"module M() {":"example {"]),
    "namespace G {","namespace Inner {","point A=coordinate(x:0,y:0)","point B=coordinate(x:50,y:0)",
    "point Mid=coordinate(x:25,y:0)","line L=segment(start:A,end:B)",
    "extract Work(source:L,parts:[Lower:start..Mid,Upper:Mid..end])",
    "transformCopy Other(startPoint:A,endPoint:B,parts:[Copy:L,Again:L,Dot:A])",
    "move Work.Lower(from:A,to:Mid)","move Other.Copy(from:A,to:Mid)","$","}","}",...(scope==="root"?[]:["}"])];
  const initial=view(rows.map(row=>row==="$"?"":row));
  expect(initial.compiled.diagnostics).toEqual([]);
  for(const [head,part] of [["Work","Lower"],["Work","Upper"],["Other","Copy"],["Other","Again"],["Other","Dot"]] as const){
    const token=part+":", spelling=head+"."+part;
    const full=(scope==="example"?"":"::")+"G::Inner::"+spelling;
    const choices=[{text:full,kind:"full"},...(scope==="example"?[]:[{text:"G::Inner::"+spelling,kind:"equivalent"}]),
      {text:"Inner::"+spelling,kind:"equivalent"},{text:spelling,kind:"equivalent"}];
    for(const caret of [0,Math.floor(part.length/2),part.length])expect(initial.at(token,caret)).toEqual(choices);
    const id=generatedDeclarationIdentity(initial.compiled,head,part);
    const compile=(ref:string)=>view(rows.map(row=>row==="$"?(part==="Dot"?"point Read=offset(from: "+ref+",dx:1,dy:0)":"path Read=from(source: "+ref+")"):row));
    const baseline=compile(spelling);
    expect(baseline.compiled.diagnostics).toEqual([]);
    const target=generatedCopyTarget(baseline.compiled,spelling);
    expect(target).toMatchObject({kind:"sourceGeometry",...id,geometryKind:part==="Dot"?"point":"line"});
    if(part==="Lower"||part==="Copy")expect(target).toMatchObject({stagePath:[expect.stringMatching(/^\$prefix:/)]});
    for(const choice of choices){
      const candidate=compile(choice.text);
      expect(candidate.compiled.diagnostics).toEqual([]);
      expect(generatedCopyTarget(candidate.compiled,choice.text)).toEqual(target);
    }
  }
  for(const [token,delta] of [["extract Work",8],["transformCopy Other",14],
    ["Lower:start",6],["parts:[Copy",2]] as const)
    expect(initial.at(token,delta)).toEqual([]);
});

it.each([false,true])("#3072 preserves namesakes and repeated inputs across part order (%s)", reverse=>{
  const rows=["nui 1","point A=coordinate(x:0,y:0)","point B=coordinate(x:50,y:0)","point Mid=coordinate(x:25,y:0)",
    "line L=segment(start:A,end:B)","namespace G {","transformCopy Other(startPoint:A,endPoint:B,parts:[Copy:L])","}",
    "namespace H {","transformCopy Other(startPoint:A,endPoint:B,parts:["+ (reverse?"Again:L,Copy:L":"Copy:L,Again:L")+"])",
    "path Read=from(source: $)","}"];
  const initial=view(rows.map(row=>row.replace("$","Other.Copy")));
  expect(initial.compiled.diagnostics).toEqual([]);
  for(const part of ["Copy","Again"]){
    const token=part+":";
    const choices=initial.at(token);
    expect(choices.map(choice=>choice.text)).toEqual(["::H::Other."+part,"H::Other."+part,"Other."+part]);
    for(const choice of choices){
      const next=view(rows.map(row=>row.replace("$",choice.text)));
      expect(next.compiled.diagnostics).toEqual([]);
      const target=generatedCopyTarget(next.compiled,choice.text);
      const receiverIndex=next.compiled.statements.reduce((last,row,index)=>row.kind==="extract"&&row.name==="Other"?index:last,-1);
      const memberIndex=next.compiled.statements.findIndex(row=>row.kind==="element"&&row.extractPart?.declarationIndex===receiverIndex&&row.name===part);
      expect(target).toMatchObject({statementIndex:memberIndex,statementId:next.compiled.statementMap!.statementIdByStatementIndex!.get(memberIndex)});
    }
  }
});

it("#3072 does not treat heads, modifiers, layers, scalar args, or ambiguous/invalid parts as geometry declaration names",()=>{
  const styled=view(["nui 1","layer Draft","style Ink {","width: 1px,","}","point A=coordinate(x:0,y:0)",
    "line L=segment(start:A,end:(10,0))","extract One[Ink] in Draft(source:L,parts:[Part[Ink] in Draft:start..end])",
    "transformCopy Two(startPoint:A,scale:2,parts:[Only[Ink] in Draft:L])"]);
  expect(styled.compiled.diagnostics).toEqual([]);
  for(const token of ["Part[Ink]","Only[Ink]"]){
    expect(styled.at(token).map(choice=>choice.text)).toEqual(token.startsWith("Part")?["::One.Part","One.Part"]:["::Two.Only","Two.Only"]);
    expect(styled.at(token,token.indexOf("Ink")+1)).toEqual([]);
  }
  for(const token of ["One[Ink]","Two(startPoint","in Draft:L","scale:2"]) expect(styled.at(token,1)).toEqual([]);
  expect(styled.at("parts:[Only",1).map(choice=>choice.text)).toEqual(["::L","L"]);
  const duplicate=view(["nui 1","line L=segment(start:(0,0),end:(10,0))","extract Work(source:L,parts:[Part:start..end,Part:start..end])"]);
  expect(duplicate.compiled.diagnostics.length).toBeGreaterThan(0);expect(duplicate.at("Part:")).toEqual([]);
  const unresolved=view(["nui 1","line L=segment(start:(0,0),end:(10,0))","extract Work(source:L,parts:[Part:start..Missing])"]);
  expect(unresolved.compiled.diagnostics.length).toBeGreaterThan(0);expect(unresolved.at("Part:")).toEqual([]);
});

const moduleGeometryCopyTarget = (compiled:ReturnType<typeof view>["compiled"], ownerName:string, token:string)=>{
  const analysis=compiled.moduleSemanticAnalysis??compiled.sourceSemanticAnalysis!;
  const owner=analysis.definitions.find(row=>row.name===ownerName);
  expect(owner).toBeDefined();
  const sites=owner!.bodyStatements.flatMap(body=>body.geometryReferences).filter(site=>
    site.reference.source===token&&(site.reference.resolution==="resolved"||site.reference.resolution==="deferred"));
  expect(sites).toHaveLength(1);
  return sites[0]!.reference.target;
};

it.each([0,1,2])("#3073 preserves internal export declarations and nominal view symbols with %i supplies", count=>{
  const rows=["nui 1","point Tip=coordinate(x:90,y:0)","module M() {",
    "namespace G {","line Edge=segment(start:(1,2),end:(10,2))","}","point Tip=coordinate(x:3,y:4)",
    "line Edge=segment(start:(100,100),end:(110,100))","const Val:point=coordinate(x:6,y:7)",
    "$exportReader","export { Alias: G::Edge, Tip, V: Val, const Pure:point=coordinate(x:2,y:3) }","}",
    "module C(src: instance M) {","namespace Inner {","point Tip=coordinate(x:8,y:8)",
    "point B=offset(from:src.Tip,dx:1,dy:0)","point E=offset(from:src.Alias#start,dx:1,dy:0)",
    "$viewReader","}","}",
    ...Array.from({length:count},(_,i)=>["instance One"+i+"=M()","instance Use"+i+"=C(src:One"+i+")","path Call"+i+"=from(source:One"+i+".Alias)"]).flat()];
  const compile=(exportReader="",viewReader="")=>view(rows.map(row=>row.replace("$exportReader",exportReader).replace("$viewReader",viewReader)));
  const initial=compile();
  expect(initial.compiled.diagnostics).toEqual([]);
  for(const [token,expected,targetName,point] of [
    ["G::Edge",["::G::Edge","G::Edge"],"Edge",false],
    ["Tip,",["::Tip","Tip"],"Tip",true],
    ["V: Val",["::Val","Val"],"Val",true]
  ] as const){
    const start=token==="V: Val"?3:0, length=token==="Tip,"?3:token.length-start;
    for(const delta of [0,Math.floor(length/2),length]){
      const choices=token==="Tip,"?initial.at("G::Edge, Tip,","G::Edge, ".length+delta):initial.at(token,start+delta);
      expect(choices.map(choice=>choice.text)).toEqual(expected);
    }
    const definition=(initial.compiled.moduleSemanticAnalysis??initial.compiled.sourceSemanticAnalysis!)!.definitions.find(row=>row.name==="M")!;
    const publicName=token==="G::Edge"?"Alias":token==="Tip,"?"Tip":"V";
    const slot=definition.exports.find(row=>row.name===publicName)!;
    for(const spelling of expected){
      const next=compile(point?"point Read=offset(from: "+spelling+",dx:1,dy:0)":"path Read=from(source: "+spelling+")");
      expect(next.compiled.diagnostics).toEqual([]);
      const target=moduleGeometryCopyTarget(next.compiled,"M",spelling);
      expect(target).toMatchObject({kind:targetName==="Val"?"geometryValue":"sourceGeometry",
        statementId:slot.exportedStatementId,statementIndex:slot.exportedStatementIndex});
    }
  }
  expect(initial.at("Alias:",1)).toEqual([]);
  expect(initial.at("V: Val",0)).toEqual([]);
  expect(initial.at("const Pure",6).map(choice=>choice.text)).toEqual(["::Pure","Pure"]);
  for(const [token,expected] of [
    ["src.Tip",[{text:"src.Tip",kind:"full"}]],
    ["src.Alias#start",[{text:"src.Alias#start",kind:"full"},{text:"src.Alias",kind:"whole"}]]
  ] as const){
    for(const caret of [0,Math.floor(token.length/2),token.length])expect(initial.at(token,caret)).toEqual(expected);
    // Replace the original consumer with a differently named independent
    // consumer to re-resolve the copied token without a duplicate hit.
    for(const choice of expected){
      const next=view(rows.map(row=>row.includes("from:"+token+",")
        ? (choice.kind==="whole"?"path Reader=from(source: "+choice.text+")":"point Reader=offset(from: "+choice.text+",dx:2,dy:0)")
        :row.replace("$exportReader","").replace("$viewReader","")));
      expect(next.compiled.diagnostics).toEqual([]);
      const target=moduleGeometryCopyTarget(next.compiled,"C",choice.text);
      const baseline=moduleGeometryCopyTarget(initial.compiled,"C",token);
      expect(target).toMatchObject({kind:"instanceViewMember",
        definitionStatementId:(baseline as {definitionStatementId:string}).definitionStatementId,
        parameterIndex:0,exportName:token==="src.Tip"?"Tip":"Alias",
        sourceSlot:(baseline as {sourceSlot:object}).sourceSlot});
      expect(target && "pointKey" in target?target.pointKey:undefined).toBe(token.endsWith("#start")&&choice.kind!=="whole"?"start":undefined);
    }
  }
  if(count)expect(initial.at("One0.Alias").map(choice=>choice.text)).toEqual(["::One0.Alias","One0.Alias"]);
});

it("#3073 excludes public alias labels, scalar exports, invalid/non-public members and unresolved view receivers",()=>{
  const base=["nui 1","module M() {","point Hidden=coordinate(x:9,y:9)","point Tip=coordinate(x:3,y:4)","const N:number=3",
    "export { Public: Tip, Number:N }","}","module C(src: instance M) {","point Read=offset(from: $,dx:1,dy:0)","}"];
  const scalar=view(base.map(row=>row.replace("$","src.Public")));
  expect(scalar.compiled.diagnostics).toEqual([]);
  for(const token of ["Public: Tip","Number:N","Number:N }","N }"])expect(scalar.at(token,token==="N }"?0:1)).toEqual([]);
  for(const token of ["src.Hidden","src.Tip","src.Number","src","Missing.Public","::src.Public","src.Public#x","src?.Public","src.Public.next"]){
    const invalid=view(base.map(row=>row.replace("$",token)));
    expect(invalid.at(token,Math.floor(token.length/2))).toEqual([]);
  }
  const outer=view(["nui 1","module M() {","point Hidden=coordinate(x:1,y:2)","point Visible=coordinate(x:2,y:3)",
    "export { Public: Visible }","}","instance One=M()","point Read=offset(from: One.Hidden,dx:1,dy:0)"]);
  expect(outer.at("One.Hidden")).toEqual([]);
});

it.each([
  ["generated",["module M() {","line L=segment(start:(0,0),end:(10,0))","point Mid=coordinate(x:5,y:0)",
    "extract Work(source:L,parts:[Part:start..Mid])"],"Work.Part",["::Work.Part","Work.Part"],"sourceGeometry"],
  ["internal instance",["module P() {","line Edge=segment(start:(0,0),end:(10,0))","export { Visible:Edge }","}",
    "module M() {","instance Seed=P()"],"Seed.Visible",["::Seed.Visible","Seed.Visible"],"deferredModuleExport"],
  ["nominal view",["module P() {","point Tip=coordinate(x:2,y:3)","export { PublicTip:Tip }","}",
    "module M(src: instance P) {"],"src.PublicTip",["src.PublicTip"],"instanceViewMember"]
] as const)("#3073 retains a direct %s export operand, never its public alias",(_mode,body,token,texts,kind)=>{
  const compile=(reader="")=>view(["nui 1",...body,reader,"export { Alias: "+token+" }","}"]);
  const initial=compile();
  expect(initial.compiled.diagnostics).toEqual([]);
  expect(initial.at("Alias:",1)).toEqual([]);
  expect(initial.at(token).map(choice=>choice.text)).toEqual(texts);
  const original=(initial.compiled.moduleSemanticAnalysis??initial.compiled.sourceSemanticAnalysis!)!.definitions
    .find(row=>row.name==="M")!.exports.find(row=>row.name==="Alias")!.sourceSlot?.geometryOperand?.target;
  expect(original?.kind).toBe(kind);
  for(const text of texts){
    const next=compile(kind==="instanceViewMember"?"point Read=offset(from: "+text+",dx:1,dy:0)":"path Read=from(source: "+text+")");
    expect(next.compiled.diagnostics).toEqual([]);
    const target=moduleGeometryCopyTarget(next.compiled,"M",text);
    if(original?.kind==="sourceGeometry")expect(target).toMatchObject({kind,statementId:original.statementId,statementIndex:original.statementIndex});
    if(original?.kind==="deferredModuleExport")expect(target).toMatchObject({kind,instanceStatementId:original.instanceStatementId,exportName:original.exportName});
    if(original?.kind==="instanceViewMember")expect(target).toMatchObject({kind,definitionStatementId:original.definitionStatementId,
      parameterIndex:original.parameterIndex,producerDefinitionStatementId:original.producerDefinitionStatementId,exportName:original.exportName});
  }
});

it("#3073 keeps public view references to aliased and direct geometry consts",()=>{
  const rows=["nui 1","module A() {","const V:point=coordinate(x:3,y:4)",
    "export { Alias: V, const Pure:point=coordinate(x:5,y:6) }","}","module B(src: instance A) {",
    "point Read=offset(from:src.Alias,dx:1,dy:0)","point Read2=offset(from:src.Pure,dx:1,dy:0)","}"];
  const initial=view(rows);expect(initial.compiled.diagnostics).toEqual([]);
  for(const token of ["src.Alias","src.Pure"]){
    const choices=initial.at(token);
    expect(choices).toEqual([{text:token,kind:"full"}]);
    const target=moduleGeometryCopyTarget(initial.compiled,"B",token);
    expect(target).toMatchObject({kind:"instanceViewMember",exportName:token.slice(4)});
  }
});

const sourceCopyTarget=(compiled:ReturnType<typeof view>["compiled"],name:string)=>{
  const index=compiled.statements.findIndex(row=>row.kind==="element"&&row.name===name);
  const id=compiled.statementMap!.statementIdByStatementIndex!.get(index)!;
  const analysis=compiled.moduleSemanticAnalysis??compiled.sourceSemanticAnalysis!;
  return (analysis.rootGeometryReferencesByStatementId.get(id)??analysis.definitions.flatMap(def=>def.bodyStatements.find(body=>body.statementId===id)?.geometryReferences??[]))[0]?.reference.target;
};

it("#3074 copies exactly one transformation target; pasted reads follow their own stage",()=>{
  const rows=["nui 1","point A=coordinate(x:0,y:0)","point B=coordinate(x:10,y:0)",
    "line L=segment(start:A,end:(10,10))","line K=segment(start:B,end:(20,10))",
    "move [L, K](from:A,to:B)","extend L#end(to:B)","reverse K()"];
  const initial=view(rows);expect(initial.compiled.diagnostics).toEqual([]);
  for(const [marker,offset,name,endpoint] of [["[L, K]",1,"L",false],["[L, K]",4,"K",false],["L#end",0,"L",true],["reverse K",8,"K",false]] as const){
    const word=endpoint?name+"#end":name;
    for(const caret of [offset,offset+word.length]){
      const choices=initial.at(marker,caret);
      expect(choices.map(row=>row.text)).toEqual(["::"+word,word,...endpoint?["::"+name]:[]]);
      for(const choice of choices){
        const read=choice.kind!=="whole"&&endpoint?"point Read=offset(from: "+choice.text+",dx:1,dy:0)":"path Read=from(source: "+choice.text+")";
        for(const slot of [5,rows.length]){
          const pasted=view([...rows.slice(0,slot),read,...rows.slice(slot)]);
          expect(pasted.compiled.diagnostics).toEqual([]);
          const provider=pasted.compiled.statements.findIndex(row=>row.name===name);
          expect(sourceCopyTarget(pasted.compiled,"Read")).toMatchObject({kind:"sourceGeometry",statementIndex:provider,
            statementId:pasted.compiled.statementMap!.statementIdByStatementIndex!.get(provider)});
          if(endpoint&&choice.kind!=="whole")expect(sourceCopyTarget(pasted.compiled,"Read")).toMatchObject({pointKey:"end"});
        }
      }
    }
  }
  expect(initial.at("move [",1)).toEqual([]);expect(initial.at("[L, K]",0)).toEqual([]);
  expect(initial.at("[L, K]",3)).toEqual([]);
  expect(initial.at("from:A",5).map(row=>row.text)).toEqual(["::A","A"]);
});

it.each(["root","namespace","module","example"])("#3074 static generated ordinal uses the exact frame and re-resolves every spelling (%s)",scope=>{
  const body=["point A=coordinate(x:0,y:0)","point B=coordinate(x:50,y:0)",
    "for i in range(min:0,max:1,step:1) {","line Mark=segment(start:A,end:(10,10))",
    "reverse Mark[0]()","extend Mark[1]#end(to:B)","}",
    "point Read=offset(from: Mark[1]#end,dx:1,dy:0)","path Whole=from(source: Mark[0])"];
  const prefix=scope==="root"?["nui 1"]:scope==="namespace"?["nui 1","namespace G {"]:
    scope==="module"?["nui 1","module M() {","namespace G {"]:["nui 1","example {","namespace G {"];
  const suffix=scope==="root"?[]:scope==="namespace"?["}"]:["}","}",...scope==="module"?["instance I=M()","instance J=M()"]:[]];
  const rows=[...prefix,...body,...suffix],initial=view(rows);
  expect(initial.compiled.diagnostics).toEqual([]);
  const base=scope==="root"?"Mark":"G::Mark",qualified=scope==="example"?[base,"Mark"]:scope==="root"?["::Mark","Mark"]:["::"+base,base,"Mark"];
  for(const [marker,offset,number,endpoint] of [["reverse Mark[0]",8,0,false],["extend Mark[1]#end",7,1,true],
    ["from: Mark[1]#end",6,1,true],["source: Mark[0]",8,0,false]] as const){
    const postfix="["+number+"]"+(endpoint?"#end":"");
    const choices=initial.at(marker,offset+1);
    expect(choices.map(row=>row.text)).toEqual([...qualified.map(name=>name+postfix),...endpoint?[qualified[0]+"["+number+"]"]:[]]);
    for(const choice of choices){
      const read=endpoint&&choice.kind!=="whole"?"point Pasted=offset(from: "+choice.text+",dx:1,dy:0)":"path Pasted=from(source: "+choice.text+")";
      const next=view([...prefix,...body,read,...suffix]);
      expect(next.compiled.diagnostics).toEqual([]);
      const provider=next.compiled.statements.findIndex(row=>row.name==="Mark");
      expect(sourceCopyTarget(next.compiled,"Pasted")).toMatchObject({kind:"forGroupOccurrence",statementIndex:provider,
        statementId:next.compiled.statementMap!.statementIdByStatementIndex!.get(provider),index:{ast:{kind:"numberLiteral",value:number}}});
      if(endpoint&&choice.kind!=="whole")expect(sourceCopyTarget(next.compiled,"Pasted")).toMatchObject({pointKey:"end"});
    }
  }
});

it.each(["2","idx","0+1","-1","(1)"])("#3074 rejects unproved index %s without altering the collection contract",token=>{
  const initial=view(["nui 1","const idx:number=1","for i in range(min:0,max:1,step:1) {",
    "line Mark=segment(start:(0,0),end:(10,10))","}","point Read=offset(from: Mark["+token+"]#end,dx:1,dy:0)"]);
  expect(initial.at("Mark["+token+"]#end")).toEqual([]);
});
it.each([
 ["point Bound=coordinate(x:2,y:0)","for i in range(min:0,max:Bound#x,step:1) {"],
 ["const Ps:number[]=[]","for i in Ps {"],
 ["point A=coordinate(x:0,y:0)","for i in range(min:0,max:1,step:1) carry Prev:point=A {"],
 ["","for i in range(min:1,max:0,step:1) {"]
])("#3074 refuses unknown or empty loop schedules (%s)",(setup,header)=>{
  const initial=view(["nui 1",setup,header,"line Mark=segment(start:(0,0),end:(10,10))",
    ...(header.includes("carry")?["next Prev=A"]:[]),"}","point Read=offset(from: Mark[0]#end,dx:1,dy:0)"]);
  expect(initial.at("Mark[0]#end")).toEqual([]);
});
it("#3074 does not guess a whole repeated owner or cross a same-name namespace",()=>{
  const body=["for i in range(min:0,max:1,step:1) {","line Mark=segment(start:(0,0),end:(10,10))","reverse Mark()","}"];
  const initial=view(["nui 1","namespace First {",...body,"}","namespace Second {",...body,
    "point Read=offset(from: Mark[1]#end,dx:1,dy:0)","}"]);
  expect(initial.compiled.diagnostics).toEqual([]);
  expect(initial.at("reverse Mark",8)).toEqual([]);
  expect(initial.at("Mark[1]#end").map(row=>row.text)).toEqual(["::Second::Mark[1]#end","Second::Mark[1]#end","Mark[1]#end","::Second::Mark[1]"]);
  expect(initial.at("line Mark",5)).toEqual([]);
});

it.each(["root","module","example"])("#3074 composes nested static range and literal branch schedules at arbitrary namespace depth (%s)",kind=>{
  const prefix=["nui 1",...(kind==="module"?["module M() {"]:kind==="example"?["example {"]:[]),"namespace A {","namespace B {","namespace C {"];
  const body=["for outer in range(min:0,max:1,step:1) {","if (false) {","} else {",
    "for inner in range(min:0,max:2,step:1) {","line Mark=segment(start:(outer*100+inner*10,0),end:(outer*100+inner*10+5,0))",
    "reverse Mark[5]()","}","}","}","point Read=offset(from: Mark[5]#end,dx:1,dy:0)"];
  const suffix=["}","}","}",...(kind==="module"?["}","instance One=M()"]:kind==="example"?["}"]:[])];
  const initial=view([...prefix,...body,...suffix]);expect(initial.compiled.diagnostics).toEqual([]);
  const paths=[...kind==="example"?[]:["::A::B::C::Mark"],"A::B::C::Mark","B::C::Mark","C::Mark","Mark"];
  expect(initial.at("reverse Mark[5]",9).map(row=>row.text)).toEqual(paths.map(path=>path+"[5]"));
  const choices=initial.at("Mark[5]#end");
  expect(choices.map(row=>row.text)).toEqual([...paths.map(path=>path+"[5]#end"),paths[0]+"[5]"]);
  for(const choice of choices){
    const after=view([...prefix,...body,choice.kind==="whole"?"path Pasted=from(source: "+choice.text+")":"point Pasted=offset(from: "+choice.text+",dx:1,dy:0)",...suffix]);
    expect(after.compiled.diagnostics).toEqual([]);
    expect(sourceCopyTarget(after.compiled,"Pasted")).toMatchObject({kind:"forGroupOccurrence",index:{ast:{kind:"numberLiteral",value:5}},
      statementIndex:after.compiled.statements.findIndex(row=>row.name==="Mark")});
  }
  const outside=view([...prefix,...body.map(row=>row.replaceAll("Mark[5]","Mark[6]")),...suffix]);
  expect(outside.at("Mark[6]#end")).toEqual([]);
});

it.each(["if (false) {","if (i>0) {"])("#3074 declines branches whose generated occurrence is inactive or not statically proved (%s)",conditional=>{
  const initial=view(["nui 1","for i in range(min:0,max:2,step:1) {",conditional,
    "line Mark=segment(start:(0,0),end:(10,10))","}","}","point Read=offset(from: Mark[0]#end,dx:1,dy:0)"]);
  expect(initial.compiled.diagnostics).toEqual([]);
  expect(initial.at("Mark[0]#end")).toEqual([]);
});

it.each(["root","module"])("#3074 accepts compiler-proven immutable literal aliases as static control values (%s)",kind=>{
 const body=["const Count:number=2","const Bound:number=Count","const Flag:boolean=true","for i in range(min:0,max:Bound,step:1) {",
 "if (Flag) {","line Mark=segment(start:(0,0),end:(10,10))","}","}","point Read=offset(from:Mark[2]#end,dx:1,dy:0)"];
 const rows=["nui 1",...(kind==="module"?["module M() {"]:[]),...body,...kind==="module"?["}"]:[]];
 const initial=view(rows);expect(initial.compiled.diagnostics).toEqual([]);
 expect(initial.at("Mark[2]#end").map(row=>row.text)).toEqual(["::Mark[2]#end","Mark[2]#end","::Mark[2]"]);
});

it.each(["transformCopy","extract"])("#3074 uses the generated head/member census for a legal repeated part (%s)",kind=>{
  const rows=["nui 1","point A=coordinate(x:0,y:0)","point Mid=coordinate(x:5,y:0)","line L=segment(start:A,end:(10,0))",
    "namespace G {","for i in range(min:0,max:1,step:1) {",
    kind==="transformCopy"?"transformCopy Work(startPoint:A,parts:[First:L,Part:L])":"extract Work(source:L,parts:[First:start..Mid,Part:Mid..end])",
    "}","point Read=offset(from: Part[1]#end,dx:1,dy:0)","}"];
  const initial=view(rows);expect(initial.compiled.diagnostics).toEqual([]);
  const choices=initial.at("Part[1]#end");
  expect(choices.map(row=>row.text)).toEqual(["::G::Part[1]#end","G::Part[1]#end","Part[1]#end","::G::Part[1]"]);
  for(const choice of choices){
    const read=choice.kind==="whole"?"path Pasted=from(source: "+choice.text+")":"point Pasted=offset(from: "+choice.text+",dx:1,dy:0)";
    const pasted=view([...rows.slice(0,-1),read,"}"]);expect(pasted.compiled.diagnostics).toEqual([]);
    expect(sourceCopyTarget(pasted.compiled,"Pasted")).toMatchObject({kind:"forGroupOccurrence",
      statementIndex:pasted.compiled.statements.findIndex(row=>row.kind==="element"&&row.name==="Part"),
      index:{ast:{kind:"numberLiteral",value:1}}});
  }
  // A bare template declaration cannot guess a member occurrence.
  expect(initial.at("Part:")).toEqual([]);
});

it.each([
  ["separate",["for i in range(min:0,max:1,step:1) {","line Mark=segment(start:A,end:(10,10))","}","for j in range(min:0,max:1,step:1) {","point Read=offset(from:Mark[1]#end,dx:1,dy:0)","}"],1,true],
  ["shared zero",["for i in range(min:0,max:1,step:1) {","line Mark=segment(start:A,end:(10,10))","point Read=offset(from:Mark[0]#end,dx:1,dy:0)","}"],0,true],
  ["shared future",["for i in range(min:0,max:1,step:1) {","line Mark=segment(start:A,end:(10,10))","point Read=offset(from:Mark[1]#end,dx:1,dy:0)","}"],1,false],
  ["partial nested",["for i in range(min:0,max:1,step:1) {","for j in range(min:0,max:1,step:1) {","line Mark=segment(start:A,end:(10,10))","}","point Read=offset(from:Mark[1]#end,dx:1,dy:0)","}"],1,true],
  ["partial future",["for i in range(min:0,max:1,step:1) {","for j in range(min:0,max:1,step:1) {","line Mark=segment(start:A,end:(10,10))","}","point Read=offset(from:Mark[3]#end,dx:1,dy:0)","}"],3,false]
] as const)("#3074 minimum completed prefix %s",(_label,body,ordinal,available)=>{
  const initial=view(["nui 1","point A=coordinate(x:0,y:0)",...body]);
  expect(initial.compiled.diagnostics).toEqual([]);
  const token=`Mark[${ordinal}]#end`;
  expect(initial.at(token).map(row=>row.text)).toEqual(available?[`::${token}`,token,`::Mark[${ordinal}]`]:[]);
});
it.each(["if (true) {","for i in range(min:0,max:1,step:1) {"])("#3074 ordinary transformation target under %s",header=>{
  const initial=view(["nui 1","point A=coordinate(x:0,y:0)","point B=coordinate(x:10,y:0)","line L=segment(start:A,end:B)",header,"move L(from:A,to:B)","}"]);
  expect(initial.compiled.diagnostics).toEqual([]);
  expect(initial.at("move L",5).map(row=>row.text)).toEqual(["::L","L"]);
});

it("#3074 conditional local transformation declaration stays exactly scoped",()=>{
  const initial=view(["nui 1","point A=coordinate(x:0,y:0)","point B=coordinate(x:10,y:0)","if (true) {","line L=segment(start:A,end:B)","move L(from:A,to:B)","}"]);
  expect(initial.compiled.diagnostics).toEqual([]);
  expect(initial.at("move L",5).map(row=>row.text)).toContain("L");
});


const independentCallerHeaders=["if (A#x == 0) {","for j in range(min:0,max:B#x,step:10) {","for j in Ns {",
  "for j in range(min:0,max:1,step:1) carry Prev:point=A {","for j in Ns carry Prev:point=A {"] as const;
it.each(["root","module","example"].flatMap(scope=>independentCallerHeaders.map(header=>({scope,header}))))("#3074 completed static provider is independent of caller-only control $scope $header",({scope,header})=>{
  const read="point Read=offset(from:Mark[1]#end,dx:1,dy:0)";
  const prefix=["nui 1",...scope==="module"?["module M() {"]:scope==="example"?["example {"]:[]];
  const body=["point A=coordinate(x:0,y:0)","point B=coordinate(x:10,y:0)",
    "for i in range(min:0,max:1,step:1) {","line Mark=segment(start:A,end:(i*10,10))","}",
    ...(header.startsWith("for j in Ns")?["const Ns:number[]=[0,1]"]:[]),header,read];
  const suffix=[...(header.includes(" carry ")?["next Prev=Read"]:[]),"}",...scope==="root"?[]:["}"],...scope==="module"?["instance Call=M()"]:[]];
  const initial=view([...prefix,...body,...suffix]);expect(initial.compiled.diagnostics).toEqual([]);
  const choices=initial.at("Mark[1]#end");
  expect(choices.map(row=>row.text)).toEqual(scope==="example"?["Mark[1]#end","Mark[1]"]:["::Mark[1]#end","Mark[1]#end","::Mark[1]"]);
  for(const choice of choices){
    const copied=choice.kind==="whole"?"path Copied=from(source: "+choice.text+")":"point Copied=offset(from: "+choice.text+",dx:1,dy:0)";
    const next=view([...prefix,...body,copied,...suffix]);expect(next.compiled.diagnostics).toEqual([]);
    expect(sourceCopyTarget(next.compiled,"Copied")).toMatchObject({kind:"forGroupOccurrence",statementIndex:next.compiled.statements.findIndex(row=>row.name==="Mark"),index:{ast:{kind:"numberLiteral",value:1}},
      ...(choice.kind==="whole"?{}:{pointKey:"end"})});
  }
});

it.each(["root","module","example"].flatMap(scope=>["const Ns:number[]=[]","const Empty:number[]=[]\nconst Ns:number[]=Empty"].map(collection=>({scope,collection}))))(
  "#3074 does not copy inside a known empty caller collection $scope $collection",({scope,collection})=>{
  const initial=view(["nui 1",...(scope==="module"?["module M() {"]:scope==="example"?["example {"]:[]),
    "point A=coordinate(x:0,y:0)","for i in range(min:0,max:1,step:1) {","line Mark=segment(start:A,end:(10,10))","}",
    ...collection.split("\n"),"for j in Ns {","point Read=offset(from:Mark[1]#end,dx:1,dy:0)","}",
    ...(scope==="root"?[]:["}"]),...(scope==="module"?["instance Call=M()"]:[])]);
  expect(initial.compiled.diagnostics).toEqual([]);
  expect(initial.at("Mark[1]#end")).toEqual([]);
});
it("#3074 completed static provider is independent of a formal collection caller",()=>{
  const initial=view(["nui 1","module M(Ns:number[]) {","point A=coordinate(x:0,y:0)",
    "for i in range(min:0,max:1,step:1) {","line Mark=segment(start:A,end:(10,10))","}",
    "for j in Ns {","point Read=offset(from:Mark[1]#end,dx:1,dy:0)","}","}","instance Call=M(Ns:[0,1])"]);
  expect(initial.compiled.diagnostics).toEqual([]);
  expect(initial.at("Mark[1]#end").map(row=>row.text)).toEqual(["::Mark[1]#end","Mark[1]#end","::Mark[1]"]);
});

it.each([
 ["inactive caller",["for i in range(min:0,max:1,step:1) {","line Mark=segment(start:A,end:(10,10))","}","if (false) {","point Read=offset(from:Mark[1]#end,dx:1,dy:0)","}"],1],
 ["unknown provider",["for i in range(min:0,max:B#x,step:10) {","line Mark=segment(start:A,end:(10,10))","}","if (A#x == 0) {","point Read=offset(from:Mark[1]#end,dx:1,dy:0)","}"],1],
 ["shared future",["for i in range(min:0,max:1,step:1) {","line Mark=segment(start:A,end:(10,10))","if (A#x == 0) {","point Read=offset(from:Mark[1]#end,dx:1,dy:0)","}","}"],1],
 ["dynamic provider branch",["for i in range(min:0,max:1,step:1) {","if (A#x == 0) {","line Mark=segment(start:A,end:(10,10))","}","}","if (A#x == 0) {","point Read=offset(from:Mark[1]#end,dx:1,dy:0)","}"],1]
] as const)("#3074 independent dynamic caller does not authorize %s",(_label,body,ordinal)=>{
 const initial=view(["nui 1","point A=coordinate(x:0,y:0)","point B=coordinate(x:10,y:0)",...body]);
 expect(initial.at(`Mark[${ordinal}]#end`)).toEqual([]);
});

it("#3074 dynamic caller cannot disambiguate duplicate completed templates",()=>{
 const loop=["for i in range(min:0,max:1,step:1) {","line Mark=segment(start:A,end:(10,10))","}"];
 const initial=view(["nui 1","point A=coordinate(x:0,y:0)",...loop,...loop,"if (A#x == 0) {","point Read=offset(from:Mark[1]#end,dx:1,dy:0)","}"]);
 expect(initial.at("Mark[1]#end")).toEqual([]);
});

it.each([
 [false,0,true],[false,1,false],[true,1,true],[true,3,false]
] as const)("#3074 completed prefix remains exact inside an independent dynamic nested consumer (inner %s, ordinal %s, available %s)",(inner,ordinal,available)=>{
 const token=`Mark[${ordinal}]#end`;
 const initial=view(["nui 1","point A=coordinate(x:0,y:0)","for i in range(min:0,max:1,step:1) {",
   ...(inner?["for j in range(min:0,max:1,step:1) {"]:[]),"line Mark=segment(start:A,end:(10,10))",...(inner?["}"]:[]),
   "if (A#x == 0) {",`point Read=offset(from:${token},dx:1,dy:0)`,"}","}"]);
 expect(initial.compiled.diagnostics).toEqual([]);
 expect(initial.at(token).map(row=>row.text)).toEqual(available?[`::${token}`,token,`::Mark[${ordinal}]`]:[]);
});

it.each(["root","module","example"].flatMap(scope=>[...independentCallerHeaders,"if (i == 1) {"].map(header=>({scope,header}))))(
  "#3074 indexed mutation uses the compiler recipe and final provider census under $scope $header",({scope,header})=>{
 const prefix=["nui 1",...scope==="module"?["module M() {"]:scope==="example"?["example {"]:[]];
 const body=["point A=coordinate(x:0,y:0)","point B=coordinate(x:10,y:0)",
   ...(header.startsWith("for j in Ns")?["const Ns:number[]=[0,1]"]:[]),"for i in range(min:0,max:1,step:1) {",
   "line Mark=segment(start:A,end:(i*10,10))",header,"reverse Mark[1]()",
   ...(header.includes(" carry ")?["next Prev=A"]:[]),"}","}","point Read=offset(from:Mark[1]#end,dx:1,dy:0)"];
 const suffix=[...scope==="root"?[]:["}"],...scope==="module"?["instance Call=M()"]:[]];
 const initial=view([...prefix,...body,...suffix]);expect(initial.compiled.diagnostics).toEqual([]);
 const choices=initial.at("reverse Mark[1]",9);
 expect(choices.map(row=>row.text)).toEqual(scope==="example"?["Mark[1]"]:["::Mark[1]","Mark[1]"]);
 for(const choice of choices){
  // A copied selector names the provider value; an absolute value spelling
  // need not be legal as a mutation header inside an anonymous loop.
  const copied=view([...prefix,...body,`path Copied=from(source: ${choice.text})`,...suffix]);
  expect(copied.compiled.diagnostics).toEqual([]);
  const provider=copied.compiled.statements.findIndex(row=>row.name==="Mark");
  expect(sourceCopyTarget(copied.compiled,"Copied")).toMatchObject({kind:"forGroupOccurrence",statementIndex:provider,
    statementId:copied.compiled.statementMap!.statementIdByStatementIndex!.get(provider),index:{ast:{kind:"numberLiteral",value:1}}});
  if(choice.text==="Mark[1]"){
   const replaced=view([...prefix,...body.map(row=>row==="reverse Mark[1]()"?`reverse ${choice.text}()`:row),...suffix]);
   expect(replaced.compiled.diagnostics).toEqual([]);
   const index=replaced.compiled.statements.findIndex(row=>row.kind==="transformation");
   expect(replaced.compiled.sourceTransformationSpelling?.recipesByStatementIndex.get(index)?.targets).toEqual([
    expect.objectContaining({ownerId:replaced.compiled.statementMap!.statementIdByStatementIndex!.get(provider),occurrenceIndex:"1",stagePath:[]})]);
  }
 }
});
it.each([
 ["inactive",["for i in range(min:0,max:1,step:1) {","line Mark=segment(start:A,end:(10,10))","if (false) {","reverse Mark[1]()","}","}"]],
 ["unknown provider",["for i in range(min:0,max:B#x,step:10) {","line Mark=segment(start:A,end:(10,10))","if (A#x == 0) {","reverse Mark[1]()","}","}"]],
 ["outside",["for i in range(min:0,max:1,step:1) {","line Mark=segment(start:A,end:(10,10))","}","if (A#x == 0) {","reverse Mark[1]()","}"]]
] as const)("#3074 indexed mutation does not infer %s",(_label,body)=>{
 const initial=view(["nui 1","point A=coordinate(x:0,y:0)","point B=coordinate(x:10,y:0)",...body]);
 expect(initial.at("reverse Mark[1]",9)).toEqual([]);
});

it.each(["root","module","example"] as const)("#3027 copies exact generated inputs in deep %s and re-resolves every offered spelling", scope=>{
  const rows=["nui 1", "point A=coordinate(x:99,y:0)", "namespace Sibling {", "point A=coordinate(x:90,y:0)","}",
    ...(scope==="root"?[]:[scope==="module"?"module M(P: point) {":"example {"]),
    "namespace Body {","namespace Inner {","point A=coordinate(x:0,y:0)","point B=coordinate(x:50,y:0)",
    "point C=coordinate(x:0,y:20)","point Mid=coordinate(x:25,y:0)","line L=segment(start:A,end:B)",
    "extract Work(source:L,parts:[Lower:L#start..Mid,Upper:Mid..L#end])",
    "transformCopy Other(startPoint:A,endPoint:C,parts:[Copy:L,Again:L,Dot:A,Tip:L#end])",
    "transformCopy Single(startPoint:A,scale:2,parts:[Only:L])",
    "move L(from:A,to:C)","}","}",...(scope==="root"?[]:["}"])];
  const initial=view(rows);
  expect(initial.compiled.diagnostics).toEqual([]);
  const prefix=(scope==="example"?"":"::")+"Body::Inner::";
  const original=initial.source.normalizedSource;
  const targets=(v:ReturnType<typeof view>,head:string,field:string,part?:string)=>{
    const headIndex=v.compiled.statements.findIndex(s=>s.kind==="extract"&&s.name===head);
    const analysis=v.compiled.moduleSemanticAnalysis??v.compiled.sourceSemanticAnalysis!;
    return v.compiled.statements.flatMap((s,i)=>{
      if(s.kind!=="element"||s.extractPart?.declarationIndex!==headIndex||part&&s.name!==part)return [];
      const construction=analysis.geometryValuesByStatementIndex.get(i)?.construction;
      if(!construction||construction.kind!=="extractInterval"&&construction.kind!=="transformCopy")return [];
      const ref=field==="source"?construction.source:construction.kind==="extractInterval"?
        field==="left"?construction.left:construction.right:field==="startPoint"?construction.startPoint:construction.endPoint;
      return ref&&typeof ref!=="string"?[ref.target]:[];
    });
  };
  for(const [head,field,token,offset,operand,part] of [
    ["Work","source","source:L",7,"L",undefined],["Work","left","Lower:L#start",6,"L#start","Lower"],
    ["Work","right","L#start..Mid",9,"Mid","Lower"],["Work","left","Upper:Mid",6,"Mid","Upper"],
    ["Work","right","Mid..L#end",5,"L#end","Upper"],["Other","startPoint","startPoint:A,endPoint:C",11,"A",undefined],
    ["Other","endPoint","endPoint:C",9,"C",undefined],["Other","source","Copy:L",5,"L","Copy"],
    ["Other","source","Again:L",6,"L","Again"],["Other","source","Dot:A",4,"A","Dot"],
    ["Other","source","Tip:L#end",4,"L#end","Tip"],["Single","source","Only:L",5,"L","Only"]
  ] as const){
    const at=original.indexOf(token)+offset;
    expect(original.slice(at,at+operand.length)).toBe(operand);
    const expected=targets(initial,head,field,part);
    expect(expected.length).toBeGreaterThan(0);
    for(const edge of [0,Math.floor(operand.length/2),operand.length]){
      const choices=queryDslSourceGeometryReferenceCopy(initial.source,initial.compiled,at+edge);
      expect(choices[0]).toEqual({text:prefix+operand,kind:"full"});
      expect(choices).toContainEqual({text:operand,kind:"equivalent"});
      for(const choice of choices.filter(c=>c.kind!=="whole")){
        const changed=original.slice(0,at)+(original[at-1]===":"&&choice.text.startsWith("::")?" ":"")+choice.text+original.slice(at+operand.length);
        const next=view(changed.split("\n"));
        expect(next.compiled.diagnostics).toEqual([]);
        expect(targets(next,head,field,part)).toEqual(expected);
      }
      if(operand.includes("#"))expect(choices.at(-1)).toEqual({text:prefix+"L",kind:"whole"});
    }
  }
  for(const label of ["source:L","startPoint:A,endPoint:C","endPoint:C","parts:[Only:L]"]){
    const at=original.indexOf(label);
    expect(queryDslSourceGeometryReferenceCopy(initial.source,initial.compiled,at)[0]).toEqual({
      text:prefix+(label.startsWith("source")||label.startsWith("parts")?"L":label.startsWith("start")?"A":"C"),kind:"full"
    });
  }
  for(const token of ["parts:[Lower","parts:[Copy","scale:2","namespace Inner"]){
    const at=original.indexOf(token);
    expect(queryDslSourceGeometryReferenceCopy(initial.source,initial.compiled,at)).toEqual([]);
  }
});

it("#3027 rejects bare endpoints, coordinates, comments and numbers without treating a sibling as the target",()=>{
  const initial=view(["nui 1","point A=coordinate(x:0,y:0)","line L=segment(start:A,end:(50,0))",
    "extract Work(source:L,parts:[Only:start..end])",
    "transformCopy Other(startPoint:(0,0),scale:2,parts:[First:L,Dot:A]) // L"]);
  expect(initial.compiled.diagnostics).toEqual([]);
  for(const [token,offset] of [["Only:start",7],["..end",3],["startPoint:(0,0)",2],["startPoint:(0,0)",12],["scale:2",6],["// L",3],["parts:[First",2]] as const)
    expect(initial.at(token,offset)).toEqual([]);
  expect(initial.at("First:L",6)).toEqual([{text:"::L",kind:"full"},{text:"L",kind:"equivalent"}]);
});

it("#3027 shared input requires all exact member targets and stage witnesses, not first synthetic part",()=>{
  const initial=view(["nui 1","point A=coordinate(x:0,y:0)","point Mid=coordinate(x:25,y:0)",
    "line L=segment(start:A,end:(50,0))","extract Work(source: L,parts:[First:start..Mid,Second:Mid..end])"]);
  expect(initial.compiled.diagnostics).toEqual([]);
  expect(initial.at("source: L",8)).toEqual([{text:"::L",kind:"full"},{text:"L",kind:"equivalent"}]);
  const compiled=initial.compiled,analysis=compiled.moduleSemanticAnalysis??compiled.sourceSemanticAnalysis!;
  const second=compiled.statements.findIndex(s=>s.kind==="element"&&s.name==="Second");
  const value=analysis.geometryValuesByStatementIndex.get(second)!;
  const construction=value.construction;
  if(construction?.kind!=="extractInterval"||construction.source.target?.kind!=="sourceGeometry")throw Error("Expected exact typed input");
  const changed={...analysis,geometryValuesByStatementIndex:new Map(analysis.geometryValuesByStatementIndex).set(second,{
    ...value,construction:{...construction,source:{...construction.source,
      target:{...construction.source.target,stagePath:["base"]}}}
  })};
  const corrupted={...compiled,...(compiled.moduleSemanticAnalysis?{moduleSemanticAnalysis:changed}:{sourceSemanticAnalysis:changed})};
  const at=initial.source.normalizedSource.indexOf("source: L")+8;
  expect(queryDslSourceGeometryReferenceCopy(initial.source,corrupted,at)).toEqual([]);
  expect(queryDslSourceGeometryReferenceCopy(initial.source,corrupted,at-8)).toEqual([]);
  // The other part's independent operand remains valid.
  const right=initial.source.normalizedSource.indexOf("start..Mid")+7;
  expect(queryDslSourceGeometryReferenceCopy(initial.source,corrupted,right)).toEqual([{text:"::Mid",kind:"full"},{text:"Mid",kind:"equivalent"}]);
});

it("#3027 keeps nominal Module geometry formals, rather than substituting an actual instance",()=>{
  const initial=view(["nui 1","module M(A:point, Rail:path) {","transformCopy Other(startPoint:A,parts:[Copy:Rail,Dot:A])","}",
    "example {","point P=coordinate(x:0,y:0)","line L=segment(start:P,end:(50,0))","instance One=M(A:P,Rail:L)","instance Two=M(A:P,Rail:L)","}"]);
  expect(initial.compiled.diagnostics).toEqual([]);
  expect(initial.at("startPoint:A",11)).toEqual([{text:"A",kind:"full"}]);
  expect(initial.at("Copy:Rail",5)).toEqual([{text:"Rail",kind:"full"}]);
  expect(initial.at("Dot:A",4)).toEqual([{text:"A",kind:"full"}]);
});

const generatedInputCompositionPrefix=["nui 1","record R(l:line)","point A=coordinate(x:0,y:0)","point B=coordinate(x:50,y:0)",
  "namespace G {","line L=segment(start:A,end:B)","const Lines:line[]=[L]","const Rec:R=R(l:L)","const idx:number=0",
  "for i in range(min:0,max:1,step:1) {","line Mark=segment(start:(i*10,0),end:(i*10+5,0))","}"];

it.each([
  ["Mark[1]","forGroupOccurrence","transformCopy Work(startPoint:A,parts:[Edge: $])"],
  ["Lines[0]","collectionIndex","transformCopy Work(startPoint:A,parts:[Edge: $])"],
  ["Rec.l","recordFieldValue","transformCopy Work(startPoint:A,parts:[Edge: $])"],
  ["Mark[1]","forGroupOccurrence","extract Work(source: $,parts:[Edge:start..end])"],
  ["Lines[0]","collectionIndex","extract Work(source: $,parts:[Edge:start..end])"],
  ["Rec.l","recordFieldValue","extract Work(source: $,parts:[Edge:start..end])"],
  ["Mark[1]#end","forGroupOccurrence","transformCopy Work(startPoint: $,parts:[Edge:L])"],
  ["Lines[0]#end","collectionIndex","transformCopy Work(startPoint: $,parts:[Edge:L])"]
] as const)("#3027 existing static %s composes without a new reference resolver (%s, %s)",(token,kind,form)=>{
  const compile=(spelling:string)=>view([...generatedInputCompositionPrefix,form.replace("$",spelling),"}"]);
  const original=compile(token);
  expect(original.compiled.diagnostics).toEqual([]);
  const targetFor=(v:ReturnType<typeof view>)=>{
    const member=v.compiled.statements.findIndex(s=>s.kind==="element"&&s.name==="Edge");
    const analysis=v.compiled.moduleSemanticAnalysis??v.compiled.sourceSemanticAnalysis!;
    const value=analysis.geometryValuesByStatementIndex.get(member)?.construction;
    const target=value?.kind==="extractInterval"?value.source.target:value?.kind==="transformCopy"?
      token.includes("#end")?value.startPoint.target:value.source.target:null;
    expect(target?.kind).toBe(kind);
    if(target?.kind==="forGroupOccurrence")return {kind:target.kind,statementId:target.statementId,statementIndex:target.statementIndex,
      ordinal:target.index?.ast.kind==="numberLiteral"?target.index.ast.value:null,stagePath:target.stagePath,pointKey:target.pointKey};
    if(target?.kind==="collectionIndex")return {kind:target.kind,collectionValueId:target.collectionValueId,
      ordinal:target.index.ast.kind==="numberLiteral"?target.index.ast.value:null,stagePath:target.stagePath,pointKey:target.pointKey};
    if(target?.kind==="recordFieldValue")return target;
    throw Error("Not an existing static reference family");
  };
  const wanted=targetFor(original);
  const choices=original.at(token,1);
  expect(choices.map(choice=>choice.text)).toEqual(["::G::"+token,"G::"+token,token,...token.includes("#end")?["::G::"+token.split("#")[0]]:[]]);
  for(const choice of choices.filter(choice=>choice.kind!=="whole")){
    const next=compile(choice.text);
    expect(next.compiled.diagnostics).toEqual([]);
    expect(targetFor(next)).toEqual(wanted);
  }
});

it.each(["if (A#x == 0) {","for j in Ns {","for j in range(min:0,max:1,step:1) carry Prev:point=A {",
  "for j in Ns carry Prev:point=A {"].flatMap(header=>[
  "transformCopy Work(startPoint:A,parts:[Edge: $])","extract Work(source: $,parts:[Edge:start..end])",
  "transformCopy Work(startPoint: $#end,parts:[Edge:L])"
].map(form=>({header,form}))))("#3027 completed static provider input composes within an independent caller $header $form",({header,form})=>{
  const token="Mark[1]";
  const compile=(spelling:string)=>view([...generatedInputCompositionPrefix,
    ...(header.startsWith("for j in Ns")?["const Ns:number[]=[0,1]"]:[]),header,
    form.replace("$",spelling),...(header.includes(" carry ")?["next Prev=A"]:[]),"}","}"]);
  const original=compile(token);
  expect(original.compiled.diagnostics).toEqual([]);
  const choices=original.at(token,1);
  const endpoint=form.includes("$#end");
  expect(choices.map(choice=>choice.text)).toEqual(endpoint?["::G::Mark[1]#end","G::Mark[1]#end","Mark[1]#end","::G::Mark[1]"]:
    ["::G::Mark[1]","G::Mark[1]","Mark[1]"]);
  for(const choice of choices.filter(choice=>choice.kind!=="whole")){
    const copied=compile(endpoint?choice.text.slice(0,-4):choice.text);
    expect(copied.compiled.diagnostics).toEqual([]);
    const index=copied.compiled.statements.findIndex(row=>row.kind==="element"&&row.name==="Edge"&&row.extractPart);
    const analysis=copied.compiled.moduleSemanticAnalysis??copied.compiled.sourceSemanticAnalysis!;
    const construction=analysis.geometryValuesByStatementIndex.get(index)?.construction;
    const target=construction?.kind==="extractInterval"?construction.source.target:construction?.kind==="transformCopy"?
      endpoint?construction.startPoint.target:construction.source.target:null;
    expect(target).toMatchObject({kind:"forGroupOccurrence",statementIndex:copied.compiled.statements.findIndex(row=>row.name==="Mark"),
      index:{ast:{kind:"numberLiteral",value:1}},...(endpoint?{pointKey:"end"}:{})});
  }
  const invalid=compile("Mark[2]");
  expect(invalid.at("Mark[2]",1)).toEqual([]);
});

it.each(["Mark[2]","Mark[idx]","Mark[0+1]","Mark[(1)]","Lines[1]","Lines[idx]","Lines[0+0]","Lines","Mark"])(
  "#3027 existing static proof still refuses unproved %s",token=>{
    const initial=view([...generatedInputCompositionPrefix,"transformCopy Work(startPoint:A,parts:[Edge: "+token+"])","}"]);
    for(const delta of [0,Math.floor(token.length/2),token.length])expect(initial.at(token,delta)).toEqual([]);
  }
);

it("#3027 composition preserves completed-prefix, static owner and unsupported family boundaries",()=>{
  for(const [token,body,allowed] of [
    ["Mark[0]",[...generatedInputCompositionPrefix.slice(0,-1),"transformCopy Work(startPoint:A,parts:[Edge: Mark[0]])","}","}"],true],
    ["Mark[1]",[...generatedInputCompositionPrefix.slice(0,-1),"transformCopy Work(startPoint:A,parts:[Edge: Mark[1]])","}","}"],false],
    ["Mark[0]",["nui 1","point A=coordinate(x:0,y:0)","for i in range(min:0,max:1,step:1) {","if (false) {",
      "line Mark=segment(start:A,end:(10,0))","}","}","transformCopy Work(startPoint:A,parts:[Edge: Mark[0]])"],false],
    ["P",["nui 1","point A=coordinate(x:0,y:0)","line L=segment(start:A,end:(50,0))",
      "for i in range(min:0,max:1,step:1) carry P:point=A {","transformCopy Work(startPoint: P,parts:[Edge:L])","next P=A","}"],false],
    ["Item",["nui 1","module M(items:point[]) {","line L=segment(start:(0,0),end:(50,0))",
      "for Item in items {","transformCopy Work(startPoint: Item,parts:[Edge:L])","}","}",
      "point A=coordinate(x:0,y:0)","instance One=M(items:[A])"],false],
    ["Lines[0]",["nui 1","module M(Lines:line[]) {","transformCopy Work(startPoint:(0,0),parts:[Edge: Lines[0]])","}"],false],
    ["Lines[0]",[...generatedInputCompositionPrefix,"if (true) {","transformCopy Work(startPoint:A,parts:[Edge: Lines[0]])",
      "path Read=from(source: Lines[0])","}","}"],false]
  ] as const){
    const initial=view([...body]);
    expect(initial.compiled.diagnostics).toEqual([]);
    const position=initial.source.normalizedSource.indexOf(token,initial.source.normalizedSource.indexOf("transformCopy Work"));
    expect(position).toBeGreaterThanOrEqual(0);
    const choices=queryDslSourceGeometryReferenceCopy(initial.source,initial.compiled,position+Math.floor(token.length/2));
    if(allowed)expect(choices.map(choice=>choice.text)).toEqual(["::G::Mark[0]","G::Mark[0]","Mark[0]"]);
    else expect(choices).toEqual([]);
    if(body.some(row=>row.startsWith("path Read")))expect(initial.at(token)).toEqual([]);
  }
  // An ambiguous collection declaration cannot be repaired by choosing the
  // first synthetic part or by looking at the current evaluated member.
  const ambiguous=view(["nui 1","point A=coordinate(x:0,y:0)","line L=segment(start:A,end:(50,0))",
    "const Lines:line[]=[L]","const Lines:line[]=[L]","transformCopy Work(startPoint:A,parts:[Edge: Lines[0]])"]);
  expect(ambiguous.at("Lines[0]")).toEqual([]);
});
