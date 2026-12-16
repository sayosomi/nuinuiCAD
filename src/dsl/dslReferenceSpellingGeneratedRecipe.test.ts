import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const fixture = (path: string, suffix: string) => [
  "nui 1", "for i in range(min:0,max:2,step:1) {", "  group Band {",
  "    line Mark = segment(start:(0,i),end:(7,i))", `    reverse ${path}${suffix}() // keep`, "  }", "}"
].join("\n");
const compile = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `generated-recipe:${i}`]))
  });
  return { compiled, query: (caret: number) => queryDslReferenceSpellingEdits(source, compiled, caret) };
};

it.each(["", "[1]"] as const)("retains the bulk or exact indexed role %s of the generated reverse", suffix => {
  for (const [path, direction, replacement] of [
    ["Mark", "expand", "Band::Mark"], ["Band::Mark", "shorten", "Mark"]
  ] as const) {
    const input = fixture(path, suffix);
    const { compiled, query } = compile(input);
    const from = input.lastIndexOf(path);
    const edit = query(from + 1)[direction];
    expect(edit).toEqual({ from, to: from + path.length, expectedText: path, newText: replacement });
    if (suffix) expect(query(from + path.length + 1)).toEqual({});
    const changed = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
    expect(changed).toBe(fixture(replacement, suffix));
    for (const candidate of [compiled, compile(changed).compiled]) {
      expect(candidate.diagnostics).toEqual([]);
      expect(candidate.sourceTransformationSpelling?.recipesByStatementIndex.get(4)).toMatchObject({
        sourceStatementId: "generated-recipe:4", construction: "reverse", stageName: "$prefix:4",
        targets: [{ ownerId: "generated-recipe:3", stagePath: [], ...(suffix ? { occurrenceIndex: "1" } : {}) }]
      });
    }
  }
});

it("does not offer a rewrite for an index outside the exact simple range", () => {
  const input = fixture("Band::Mark", "[9]");
  expect(compile(input).query(input.lastIndexOf("Band::Mark") + 2)).toEqual({});
});
