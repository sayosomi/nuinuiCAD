import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const text = (first: string, second: string) => [
  "nui 1", "line First = segment(start:(0,0),end:(12,0))", "namespace Band {",
  "  line First = segment(start:(0,0),end:(12,0))", "  line Second = segment(start:(0,2),end:(12,2))",
  `  move [${first}, ${second}](from:(0,0),to:(4,0),scale:1,angleDeg:0) // keep`, "}"
].join("\n");
const compile = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `r-move:${i}`]))
  });
  return { compiled, query: (position: number) => queryDslReferenceSpellingEdits(source, compiled, position) };
};

it.each([
  { index: 0, name: "First", direction: "shorten" },
  { index: 1, name: "Second", direction: "expand" }
] as const)("rewrites only the header member at $index", ({ index, name, direction }) => {
  const absolute = `::Band::${name}`;
  const old = direction === "expand" ? name : absolute;
  const next = direction === "expand" ? absolute : name;
  const before = index === 0 ? text(old, "Second") : text("First", old);
  const from = before.lastIndexOf(old);
  const { compiled, query } = compile(before);
  const edit = query(from + 1)[direction];
  expect(edit).toEqual({ from, to: from + old.length, expectedText: old, newText: next });
  const after = before.slice(0, edit!.from) + edit!.newText + before.slice(edit!.to);
  expect(after).toBe(index === 0 ? text(next, "Second") : text("First", next));
  for (const candidate of [compiled, compile(after).compiled]) {
    expect(candidate.diagnostics).toEqual([]);
    const recipe = candidate.sourceTransformationSpelling?.recipesByStatementIndex.get(5);
    expect(recipe).toMatchObject({
      id: "r-move:5", sourceStatementIndex: 5,
      operation: { kind: "move", scale: 1, angleDeg: 0 },
      targets: [{ ownerId: "r-move:3", stagePath: [] }, { ownerId: "r-move:4", stagePath: [] }]
    });
  }
});

it("does not infer a later member's ordinal when an earlier target was invalid", () => {
  const input = text("Missing", "::Band::Second");
  const { compiled, query } = compile(input);
  expect(compiled.diagnostics.some(d => d.severity === "error")).toBe(true);
  expect(query(input.lastIndexOf("::Band::Second") + 2)).toEqual({});
});
