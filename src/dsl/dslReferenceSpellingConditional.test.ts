import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const text = (form: string, branch: "then" | "else", shadow = false) => [
  "nui 1", "const width: number = 7", "const gate: boolean = true", "if (gate) {",
  ...(shadow ? ["  const width: number = 90"] : []),
  `  const chosen: number = ${branch === "then" ? form : "width"} // first`,
  "  point A = coordinate(x:chosen,y:0)", "} else {",
  `  const alternative: number = ${branch === "else" ? form : "width"} // second`,
  "  point B = coordinate(x:alternative,y:0)", "}"
].join("\n");

const compile = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `c-branch:${i}`]))
  });
  return { compiled, query: (position: number) => queryDslReferenceSpellingEdits(source, compiled, position) };
};

it.each(["then", "else"] as const)("keeps the immutable outer binding in the %s branch", branch => {
  for (const direction of ["expand", "shorten"] as const) {
    const spelling = direction === "expand" ? "width" : "::width";
    const replacement = direction === "expand" ? "::width" : "width";
    const input = text(spelling, branch);
    const prefix = branch === "then" ? "chosen: number = " : "alternative: number = ";
    const from = input.indexOf(prefix) + prefix.length;
    const { compiled, query } = compile(input);
    const edit = query(from + 1)[direction];
    expect(edit).toEqual({ from, to: from + spelling.length, expectedText: spelling, newText: replacement });
    const changed = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
    expect(changed).toBe(text(replacement, branch));
    for (const candidate of [compiled, compile(changed).compiled]) {
      expect(candidate.diagnostics).toEqual([]);
      const id = branch === "then" ? "c-branch:4" : "c-branch:7";
      const analysis = candidate.moduleSemanticAnalysis ?? candidate.sourceSemanticAnalysis;
      expect(candidate.bindingVersions?.versionsById.get(id)).toMatchObject({
        scopeId: `if:c-branch:3:${branch}`, initializer: { kind: "reference", bindingId: "binding:c-branch:1" }
      });
      expect(analysis?.rootScalarExpressionsByStatementId.get(id)?.expression.references).toMatchObject([
        { target: { kind: "documentBinding", statementId: "c-branch:1" } }
      ]);
    }
  }
});

it("does not shorten an absolute outer name through a branch-local shadow", () => {
  const input = text("::width", "then", true);
  const { compiled, query } = compile(input);
  expect(compiled.diagnostics).toEqual([]);
  expect(query(input.indexOf("::width") + 2)).toEqual({});
  const unqualified = compile(text("width", "then", true)).compiled;
  expect(unqualified.bindingVersions?.versionsById.get("c-branch:5")?.initializer)
    .toMatchObject({ kind: "reference", bindingId: "binding:c-branch:4" });
  expect(compile(text("width", "then", true)).query(text("width", "then", true).indexOf("width // first") + 1)).toEqual({});
});

it.each([
  ["boolean", "true", "Value", "expand", "::Value"],
  ["boolean", "true", "::Value", "shorten", "Value"],
  ["string", '"ink"', "Value", "expand", "::Value"],
  ["string", '"ink"', "::Value", "shorten", "Value"]
] as const)("retains the authored %s reference when spelling %s %s (%s)", (type, literal, path, direction, replacement) => {
  const fixture = (receiver: string) => [
    "nui 1", `const Value: ${type} = ${literal}`, "const Gate: boolean = true", "if (Gate) {",
    `  const Selected: ${type} = ${receiver} // keep`,
    `  const Render: number = if (${type === "boolean" ? "Selected" : 'Selected == "ink"'}) { 9 } else { 33 }`,
    "  point Mark = coordinate(x: Render, y: 0)", "}"
  ].join("\n");
  const input = fixture(path);
  const from = input.lastIndexOf(path);
  const { compiled, query } = compile(input);
  const edit = query(from + 2)[direction];
  expect(edit).toEqual({ from, to: from + path.length, expectedText: path, newText: replacement });
  const after = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
  expect(after).toBe(fixture(replacement));
  for (const candidate of [compiled, compile(after).compiled]) {
    expect(candidate.diagnostics).toEqual([]);
    expect(candidate.bindingVersions?.versionsById.get("c-branch:4")).toMatchObject({
      scopeId: "if:c-branch:3:then", initializer: { kind: "reference", bindingId: "binding:c-branch:1", type: { kind: type } }
    });
  }
});
