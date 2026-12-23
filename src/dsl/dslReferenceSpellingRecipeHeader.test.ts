import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const text = (spelling: string) => [
  "nui 1", "line Edge = segment(start:(0,0),end:(12,0))", "namespace Band {",
  "  line Edge = segment(start:(0,0),end:(12,0))",
  "  move Edge(from:(0,0),to:(4,0))", `  reverse ${spelling}() // keep`, "}"
].join("\n");

const compile = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `r-header:${i}`]))
  });
  return { source, compiled, query: (position: number) => queryDslReferenceSpellingEdits(source, compiled, position) };
};

it.each([
  ["Edge", "expand", "::Band::Edge"],
  ["::Band::Edge", "shorten", "Edge"]
] as const)("keeps the selected reverse header and composed source prefix: %s", (form, direction, newText) => {
  const input = text(form);
  const from = input.lastIndexOf(form);
  const { compiled, query } = compile(input);
  const edit = query(from + 1)[direction];
  expect(edit).toEqual({ from, to: from + form.length, expectedText: form, newText });
  const changed = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
  expect(changed).toBe(text(newText));
  for (const checked of [compiled, compile(changed).compiled]) {
    expect(checked.diagnostics).toEqual([]);
    const selected = checked.sourceTransformationSpelling?.recipesByStatementIndex.get(5);
    const earlier = checked.sourceTransformationSpelling?.recipesByStatementIndex.get(4);
    const distinct = checked.statementMap?.elementIdByStatementIndex.get(1);
    expect(selected).toMatchObject({ id: "r-header:5", sourceStatementIndex: 5, stageName: "$prefix:5",
      recipeOwnerPath: [], targets: [{ ownerId: "r-header:3", stagePath: [] }] });
    expect(earlier).toMatchObject({ id: "r-header:4", sourceStatementIndex: 4, stageName: "$prefix:4",
      recipeOwnerPath: [], targets: [{ ownerId: "r-header:3", stagePath: [] }] });
    expect(selected?.targets[0]?.ownerId).not.toBe(distinct);
  }
});

it("does not offer a header edit without the selected exact root stage", () => {
  const input = text("::Band::Edge");
  const { source, compiled } = compile(input);
  const caret = input.lastIndexOf("::Band::Edge") + 2;
  const product = compiled.sourceTransformationSpelling!;
  const recipes = new Map(product.recipesByStatementIndex);
  const original = recipes.get(5)!;
  recipes.set(5, { ...original, targets: [{ ...original.targets[0]!, stagePath: ["base"] }] });
  expect(queryDslReferenceSpellingEdits(source, { ...compiled, sourceTransformationSpelling: { ...product, recipesByStatementIndex: recipes } }, caret))
    .toEqual({});
});
