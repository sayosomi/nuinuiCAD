import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const text = (op: string) => [
  "nui 1", "line Edge = segment(start:(0,0),end:(9,0))", "namespace G {",
  "  line Edge = segment(start:(0,0),end:(9,0))", `  ${op} // preserve`, "}"
].join("\n");

it.each([
  ["move", "move VALUE(from:(0,0),to:(7,2))"], ["mirrorMove", "mirrorMove VALUE(axis1:(0,0),axis2:(0,1))"]
] as const)("retains the exact single authored %s target", (kind, op) => {
  for (const [name, direction, newText] of [
    ["Edge", "expand", "::G::Edge"], ["::G::Edge", "shorten", "Edge"]
  ] as const) {
    const normalizedSource = text(op.replace("VALUE", name));
    const source = { normalizedSource, sourceRevision: 1 };
    const preparsed = parseDslSnapshot(source, true);
    const compiled = compileDslDocument(normalizedSource, {
      preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `r-one:${i}`]))
    });
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.sourceTransformationSpelling?.recipesByStatementIndex.get(4)).toMatchObject({
      sourceStatementId: "r-one:4", operation: { kind }, targets: [{ ownerId: "r-one:3", stagePath: [] }]
    });
    const from = normalizedSource.lastIndexOf(name);
    const edit = queryDslReferenceSpellingEdits(source, compiled, from + 1)[direction];
    expect(edit).toEqual({ from, to: from + name.length, expectedText: name, newText });
    expect(normalizedSource.slice(0, edit!.from) + edit!.newText + normalizedSource.slice(edit!.to))
      .toBe(text(op.replace("VALUE", newText)));
  }
});
