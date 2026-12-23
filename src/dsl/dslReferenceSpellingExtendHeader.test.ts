import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const text = (spelling: string, endpoint: "start" | "end") => [
  "nui 1", "line Edge = segment(start:(0,0),end:(12,0))", "namespace Band {",
  "  line Edge = segment(start:(0,0),end:(12,0))",
  `  extend ${spelling}#${endpoint}(to:(${endpoint === "end" ? 22 : -10},0)) // keep`, "}"
].join("\n");

const compile = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `r-extend:${i}`]))
  });
  return { compiled, query: (position: number) => queryDslReferenceSpellingEdits(source, compiled, position) };
};

it.each(["start", "end"] as const)("edits only the receiver and preserves extend #%s", endpoint => {
  for (const direction of ["shorten", "expand"] as const) {
    const form = direction === "shorten" ? "::Band::Edge" : "Edge";
    const newText = direction === "shorten" ? "Edge" : "::Band::Edge";
    const input = text(form, endpoint);
    const from = input.lastIndexOf(form);
    const { compiled, query } = compile(input);
    const edit = query(from + 1)[direction];
    expect(edit).toEqual({ from, to: from + form.length, expectedText: form, newText });
    expect(query(from + form.length + 2)).toEqual({});
    const changed = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
    expect(changed).toBe(text(newText, endpoint));
    for (const candidate of [compiled, compile(changed).compiled]) {
      expect(candidate.diagnostics).toEqual([]);
      expect(candidate.sourceTransformationSpelling?.recipesByStatementIndex.get(4)).toMatchObject({
        id: "r-extend:4", operation: { kind: "extend", point: { x: endpoint === "end" ? 22 : -10, y: 0 } },
        targets: [{ ownerId: "r-extend:3", stagePath: [], endpointKey: endpoint }]
      });
    }
  }
});
