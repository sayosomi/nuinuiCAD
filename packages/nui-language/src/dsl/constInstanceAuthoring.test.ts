import { compileCanonicalText, compileFreshCanonicalText } from "../document/canonicalDocument";
import { expect, it } from "vitest";
import {
  compileDslDocument, parseDslSnapshot, planDslRenameEditsResult, queryDslCompletion,
  queryDslDefinition, queryDslFormatting, queryDslDocumentSymbols, queryDslReferences
} from "../index";

const text = `nui 1
style Guide {
  width: 1px,
}
layer Draft
module Piece(width: number, ease: number = 0) {
  point Tip = coordinate(x: width, y: 0)
  point Hidden = coordinate(x: 1, y: 2)
  export { Tip }
}
namespace Parts {
  const   instance Base[Guide] in Draft = Piece(width: 5) // keep
}
line Edge = segment(start: (0, 0), end: Parts::Base.Tip)`;

function snapshot(normalizedSource = text) {
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, sourceRevision: 1,
    assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, "part:" + i]))
  });
  return { source, semantic: { compiled, sourceRevision: 1 } };
}

it("keeps the instance identity and exact token ranges across outline, navigation and rename", () => {
  const input = snapshot();
  const { compiled } = input.semantic;
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  const start = text.indexOf("Base");
  const use = text.lastIndexOf("Base");
  const declarationRange = { from: start, to: start + 4 };
  const referenceRange = { from: use, to: use + 4 };
  const symbols = queryDslDocumentSymbols({ source: input.source, ...parseDslSnapshot(input.source) });
  expect(symbols.find(s => s.name === "Parts")?.children).toContainEqual(expect.objectContaining({
    name: "Base", detail: "const instance", selectionRange: declarationRange
  }));
  expect(queryDslDefinition({ ...input, position: use })).toEqual({ declarationRange, referenceRange });
  expect(queryDslReferences({ ...input, position: start })?.referenceRanges).toEqual([referenceRange]);
  const result = planDslRenameEditsResult(input, use, "Other");
  expect(result.status === "ok" && result.plan.edits).toEqual(
    [declarationRange, referenceRange].map(range => ({ ...range, expectedText: "Base", newText: "Other" }))
  );
});

it.each([["const   ins", "instance"], ["Base[G", "Guide"], ["in D", "Draft"], ["= Pi", "Piece"], ["Piece(", "ease"], ["Base.T", "Tip"]])(
  "completes %s in the caller scope", (marker, label) => {
    const position = text.lastIndexOf(marker) + marker.length;
    expect(queryDslCompletion({ ...snapshot(), position })?.candidates.map(c => c.label)).toContain(label);
  }
);

it.each([
  ["Guide]", "Missing]", "undefined-drawing-style"],
  ["in Draft", "in Missing", "layer-membership-undefined"],
  ["width: 5", "width: true", "module-scalar-type-mismatch"],
  ["Base.Tip", "Base.Hidden", "module-private-member"],
  ["= Piece(", "= Missing(", "module-unresolved-callee"],
  ["Parts::Base", "Base", "invalid-source-reference"],
  ["Base[Guide]", "Base(enabled: true)", "retired-activity-moduleInstance-enabled"],
  ["Base[Guide]", "Base(visible: false)", "retired-activity-moduleInstance-visible"]
])("checks %s against ordinary instance rules", (before, after, code) => {
  for (const head of ["instance", "const instance"]) {
    const source = text.replace("const   instance", head).replace(before, after);
    const { diagnostics } = snapshot(source).semantic.compiled;
    expect(diagnostics).toContainEqual(expect.objectContaining({ code, severity: "error" }));
  }
});

it("formats the call without dropping its modifier, scope or comment", () => {
  const normalizedSource = text.replace("  const   instance", "const   instance");
  const edits = queryDslFormatting({ normalizedSource, options: { tabSize: 2, insertSpaces: true } });
  const formatted = [...edits].sort((a, b) => b.range.from - a.range.from).reduce(
    (s, { range, newText }) => s.slice(0, range.from) + newText + s.slice(range.to), normalizedSource
  );
  expect(formatted).toContain("\n  const   instance Base[Guide] in Draft = Piece(width: 5) // keep\n");
  const initial = compileFreshCanonicalText(normalizedSource, true, true);
  const revised = compileCanonicalText(initial, formatted);
  expect(initial.status).toBe("valid");
  expect(revised.status).toBe("valid");
  const index = initial.doc.statements.findIndex(s => s.kind === "moduleInstance");
  const id = initial.doc.statementMap.statementIdByStatementIndex!.get(index);
  expect(id).toBeDefined();
  expect(revised.doc.statementMap.statementIdByStatementIndex!.get(index)).toBe(id);
  expect(revised.doc.statements).toContainEqual(expect.objectContaining({
    kind: "moduleInstance", calculationOnly: true, name: "Base"
  }));
});
