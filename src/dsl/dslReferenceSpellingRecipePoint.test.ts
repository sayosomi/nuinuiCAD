import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const text = (operation: string) => [
  "nui 1", "point Anchor = coordinate(x: 91, y: 0)", "group Band {",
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
