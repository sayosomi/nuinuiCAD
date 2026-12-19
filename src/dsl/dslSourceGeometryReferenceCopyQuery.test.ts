import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslSourceGeometryReferenceCopy } from "@nuinuicad/nui-language";

const view = (rows: string[]) => {
  const normalizedSource = rows.join("\n");
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, { preparsed, stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `copy:${i}`])) });
  return { compiled, at: (text: string, delta = 0) => queryDslSourceGeometryReferenceCopy(
    source, compiled, normalizedSource.lastIndexOf(text) + delta) };
};

it.each([0, 1, 3].flatMap(depth => [0, 2].map(calls => [depth, calls] as const)))(
  "owns exact private definitions and symbolic operands at depth %i with %i Example instances", (depth, calls) => {
    const groups = Array.from({ length: depth }, (_, i) => `G${i + 1}`);
    const { compiled, at } = view([
      "nui 1", "point A = coordinate(x:90,y:1)", "module M(P: point) {",
      "  group Sibling {", "    point A = coordinate(x:80,y:1)", "  }",
      ...groups.map(name => `group ${name} {`),
      "point A = coordinate(x:7,y:2)", "point Private = offset(from: A,dx:2,dy:0)",
      "point Symbol = offset(from: P,dx:1,dy:0)",
      ...groups.map(() => "}"), "}",
      ...(calls ? ["example {", "point First = coordinate(x:10,y:0)", "point Second = coordinate(x:20,y:0)",
        "instance M1 = M(P: First)", "instance M2 = M(P: Second)", "}"] : [])
    ]);
    expect(compiled.diagnostics).toEqual([]);
    const full = [...groups, "A"].join("::");
    expect(at("A = coordinate(x:7")).toContainEqual({ text: full, kind: "full" });
    expect(at("from: A")).toContainEqual({ text: full, kind: "full" });
    expect(at("from: A", 6)).toContainEqual({ text: full, kind: "full" });
    expect(at("from: P")).toEqual([{ text: "P", kind: "full" }]);
    expect(at("from: P", 6)).toEqual([{ text: "P", kind: "full" }]);
  });

it("separates endpoint and whole geometry, and excludes nongeometry", () => {
  const { at } = view(["nui 1", "group G {", "line L = segment(start:(0,0),end:(20,0))",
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
    "nui 1", "point A = coordinate(x:90,y:1)", "example {", "group G {",
    "point A = coordinate(x:7,y:2)", "point Use = offset(from: A,dx:2,dy:0)", "}", "}"
  ]);
  expect(compiled.diagnostics).toEqual([]);
  expect(at("A = coordinate(x:7")).toEqual([{ text: "G::A", kind: "full" }, { text: "A", kind: "equivalent" }]);
  expect(at("from: A")).toEqual([{ text: "G::A", kind: "full" }, { text: "A", kind: "equivalent" }]);
});

it("re-resolves each offered generated endpoint through the compiler at the same authored stage", () => {
  const template = [
    "nui 1", "module Card() {", "group Body {",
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
    { text: "Body::Copy.Edge#start", kind: "full" },
    { text: "Copy.Edge#start", kind: "equivalent" },
    { text: "Body::Copy.Edge", kind: "whole" }
  ]);
  expect(identity(compiled)).toMatchObject({ kind: "sourceGeometry", pointKey: "start", geometryKind: "line" });
  for (const choice of choices.filter(x => x.kind !== "whole")) {
    expect(identity(compile(choice.text).compiled)).toEqual(identity(compiled));
  }
});

it("does not shorten a qualified reference to a same-name parameter", () => {
  const { at, compiled } = view([
    "nui 1", "module Card(Anchor: point) {", "group Other {",
    "point Anchor = coordinate(x:7,y:2)", "}", "group Nested {",
    "point Read = offset(from:Other::Anchor,dx:1,dy:0)", "}", "}"
  ]);
  expect(compiled.diagnostics).toEqual([]);
  expect(at("from:Other")).toEqual([{ text: "Other::Anchor", kind: "full" }]);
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
