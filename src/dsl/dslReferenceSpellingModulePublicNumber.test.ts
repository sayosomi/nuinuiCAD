import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

it.each([
  ["Cut", "expand", "::Cut"], ["::Cut", "shorten", "Cut"]
] as const)("spells only the receiver of a local Module export slot: %s", (name, direction, replacement) => {
  const normalizedSource = [
    "nui 1", "module Piece() {", "  const Width: number = 7", "  export { Width }", "}",
    "instance Cut = Piece()", `const Out: number = ${name}.Width`, "point Probe = coordinate(x:Out,y:0)"
  ].join("\n");
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `pub-num:${i}`]))
  });
  expect(compiled.diagnostics).toEqual([]);
  expect(compiled.moduleSemanticAnalysis?.rootScalarExpressionsByStatementId.get("pub-num:6")?.expression.references)
    .toMatchObject([{ target: { kind: "deferredModuleScalarExport", instanceStatementId: "pub-num:5",
      exportName: "Width", exportedStatementId: "pub-num:2" } }]);
  const from = normalizedSource.lastIndexOf(name);
  const edit = queryDslReferenceSpellingEdits(source, compiled, from + 1)[direction];
  expect(edit).toEqual({ from, to: from + name.length, expectedText: name, newText: replacement });
  expect(queryDslReferenceSpellingEdits(source, compiled, normalizedSource.lastIndexOf("Width") + 1)).toEqual({});
});
