import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const text = (operation: string) => [
  "nui 1", "point Anchor = coordinate(x: 91, y: 0)", "namespace Band {",
  "  point Anchor = coordinate(x: 22, y: 0)", "  point Q = coordinate(x: 22, y: 10)",
  "  line Edge = segment(start: (0, 0), end: (12, 0))",
  `  ${operation} // preserve`, "}"
].join("\n");

const compile = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `r-anchor:${i}`]))
  });
  return { compiled, query: (position: number) => queryDslReferenceSpellingEdits(source, compiled, position) };
};

it.each([
  ["extend Edge#end(to: VALUE)", "point"],
  ["move Edge(from: VALUE,to: Q)", "startPoint"], ["move Edge(from: Q,to: VALUE)", "endPoint"],
  ["move Edge(from: VALUE, angleDeg: 90)", "startPoint"],
  ["mirrorMove Edge(axis1: VALUE,axis2: Q)", "axisPoint1"], ["mirrorMove Edge(axis1: Q,axis2: VALUE)", "axisPoint2"]
] as const)("retains the same authored recipe point in %s", (operation, key) => {
  let recipeIdentity: unknown;
  for (const [name, direction, newText] of [
    ["Anchor", "expand", "::Band::Anchor"], ["::Band::Anchor", "shorten", "Anchor"]
  ] as const) {
    const input = text(operation.replace("VALUE", name));
    const { compiled, query } = compile(input);
    expect(compiled.diagnostics).toEqual([]);
    const recipe = compiled.sourceTransformationSpelling?.recipesByStatementIndex.get(6);
    expect(recipe).toMatchObject({
      sourceStatementId: "r-anchor:6", targets: [{ ownerId: "r-anchor:5", stagePath: [] }],
      operation: { [key]: { mode: "reference", pointId: "r-anchor:3" } }
    });
    if (recipeIdentity) expect(recipe).toEqual(recipeIdentity);
    recipeIdentity = recipe;
    const from = input.lastIndexOf(name);
    expect(query(from + 1)[direction]).toEqual({ from, to: from + name.length, expectedText: name, newText });
  }
});

it("refuses to concatenate a root qualifier with a compact argument label", () => {
  const input = text("extend Edge#end(to:Anchor)");
  const { compiled, query } = compile(input);
  expect(compiled.diagnostics).toEqual([]);
  expect(query(input.lastIndexOf("Anchor") + 1)).toEqual({});
});

it.each([
  ["extend Edge#end(to: VALUE)", "point"],
  ["move Edge(from: VALUE,to: Q)", "startPoint"], ["move Edge(from: Q,to: VALUE)", "endPoint"],
  ["move Edge(from: VALUE, angleDeg: 90)", "startPoint"],
  ["mirrorMove Edge(axis1: VALUE,axis2: Q)", "axisPoint1"], ["mirrorMove Edge(axis1: Q,axis2: VALUE)", "axisPoint2"]
] as const)("retains the exact point anchor %s inside an unused closed Module", (operation, key) => {
  const fixture = (path: string) => [
    "nui 1", "point Anchor = coordinate(x:91,y:0)", "module Piece() {", "  namespace Band {",
    "    point Anchor = coordinate(x:22,y:0)", "    point Q = coordinate(x:22,y:10)",
    "    line Edge = segment(start:(0,0),end:(12,0))", `    ${operation.replace("VALUE", path)} // keep`, "  }", "}"
  ].join("\n");
  for (const [path, direction, replacement] of [
    ["Anchor", "expand", "Band::Anchor"], ["Band::Anchor", "shorten", "Anchor"]
  ] as const) {
    const input = fixture(path);
    const { compiled, query } = compile(input);
    const from = input.lastIndexOf(path);
    const edit = query(from + 1)[direction];
    expect(edit).toEqual({ from, to: from + path.length, expectedText: path, newText: replacement });
    const changed = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
    expect(changed).toBe(fixture(replacement));
    const after = compile(changed).compiled;
    for (const candidate of [compiled, after]) {
      expect(candidate.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
      expect(candidate.sourceTransformationSpelling?.recipesByStatementIndex.get(7)).toMatchObject({
        sourceStatementId: "r-anchor:7", stageName: "$prefix:7",
        targets: [{ ownerId: "r-anchor:6", stagePath: [] }],
        operation: { [key]: { mode: "reference", pointId: "r-anchor:4" } }
      });
      const sourceBody = candidate.moduleSemanticAnalysis?.definitionsByStatementId.get("r-anchor:2")?.bodyStatements;
      expect(sourceBody?.find(statement => statement.statementIndex === 7)?.geometryReferences).toContainEqual(
        expect.objectContaining({
          parameterKey: key, reference: expect.objectContaining({
            target: expect.objectContaining({ statementId: "r-anchor:4", stagePath: ["final"] })
          })
        }));
    }
  }
});
