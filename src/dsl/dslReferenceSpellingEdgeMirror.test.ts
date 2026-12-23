import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const text = (kind: "edge" | "mirrorMove", first: string, second: string) => {
  const header = kind === "edge"
    ? `edge [${first}#end, ${second}#start](index:0)`
    : `mirrorMove [${first}, ${second}](axis1:(0,0),axis2:(0,1))`;
  return [
    "nui 1", "line First = segment(start:(0,0),end:(12,0))", "namespace Band {",
    "  line First = segment(start:(0,0),end:(12,0))",
    "  line Second = segment(start:(12,4),end:(12,-4))",
    `  ${header} // keep`, "}"
  ].join("\n");
};

const compile = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `r-pair:${i}`]))
  });
  return { compiled, source, query: (position: number) => queryDslReferenceSpellingEdits(source, compiled, position) };
};

it.each(["edge", "mirrorMove"] as const)("keeps the exact ordered %s targets", kind => {
  for (const [index, form, newText, direction] of [
    [0, "::Band::First", "First", "shorten"],
    [1, "Second", "::Band::Second", "expand"]
  ] as const) {
    const input = index === 0 ? text(kind, form, "Second") : text(kind, "First", form);
    const from = input.lastIndexOf(form);
    const { compiled, query } = compile(input);
    const edit = query(from + 1)[direction];
    expect(edit).toEqual({ from, to: from + form.length, expectedText: form, newText });
    if (kind === "edge") expect(query(from + form.length + 2)).toEqual({});
    const after = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
    expect(after).toBe(index === 0 ? text(kind, newText, "Second") : text(kind, "First", newText));
    for (const candidate of [compiled, compile(after).compiled]) {
      expect(candidate.diagnostics).toEqual([]);
      const recipe = candidate.sourceTransformationSpelling?.recipesByStatementIndex.get(5);
      expect(recipe).toMatchObject({
        id: "r-pair:5", operation: { kind }, targets: [
          { ownerId: "r-pair:3", stagePath: [] }, { ownerId: "r-pair:4", stagePath: [] }
        ]
      });
      expect(recipe?.targets.map(target => target.endpointKey))
        .toEqual(kind === "edge" ? ["end", "start"] : [undefined, undefined]);
    }
  }
});

it("does not infer the second endpoint when the first cannot resolve", () => {
  const input = text("edge", "Missing", "::Band::Second");
  const { compiled, query } = compile(input);
  expect(compiled.diagnostics.some(d => d.severity === "error")).toBe(true);
  expect(query(input.indexOf("::Band::Second") + 2)).toEqual({});
});
