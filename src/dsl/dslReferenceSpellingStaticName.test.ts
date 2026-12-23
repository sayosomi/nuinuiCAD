import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const text = (spelling: string, direct = true) => [
  "nui 1", "const Width: number = 90", "namespace Band {", "  const Width: number = 7",
  `  const Name: string = nameOf(${spelling})${direct ? "" : ' + "!"'} // keep`,
  `  const Origin: string? = sourceName(${spelling})`, "}"
].join("\n");

const compile = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `n-name:${i}`]))
  });
  return { compiled, query: (position: number) => queryDslReferenceSpellingEdits(source, compiled, position) };
};

it.each([
  { spelling: "Width", direction: "expand", replacement: "::Band::Width" },
  { spelling: "::Band::Width", direction: "shorten", replacement: "Width" }
] as const)("keeps the folded local name and declaration: $direction", ({ spelling, direction, replacement }) => {
  const before = text(spelling);
  const from = before.indexOf("nameOf(") + "nameOf(".length;
  const { compiled, query } = compile(before);
  const edit = query(from + 1)[direction];
  expect(edit).toEqual({ from, to: from + spelling.length, expectedText: spelling, newText: replacement });
  expect(query(before.indexOf("nameOf(") + 1)).toEqual({});
  const changed = before.slice(0, edit!.from) + edit!.newText + before.slice(edit!.to);
  expect(changed).toBe(text(replacement).replace(`sourceName(${replacement})`, `sourceName(${spelling})`));
  for (const candidate of [compiled, compile(changed).compiled]) {
    expect(candidate.diagnostics).toEqual([]);
    expect(candidate.bindingVersions?.versionsById.get("n-name:4")?.initializer)
      .toMatchObject({ kind: "stringLiteral", value: "Width" });
    expect(candidate.staticNameReferencesByStatementIndex?.get(4))
      .toMatchObject([{ statementId: "n-name:3" }]);
  }
});

it("does not reuse the direct initializer proof for a compound expression", () => {
  const input = text("::Band::Width", false);
  const { compiled, query } = compile(input);
  expect(compiled.diagnostics).toEqual([]);
  expect(query(input.indexOf("::Band::Width") + 2)).toEqual({});
});

it("preserves the existing ordinary sourceName route", () => {
  const input = text("::Band::Width");
  const { query } = compile(input);
  expect(query(input.lastIndexOf("::Band::Width") + 2).shorten?.newText).toBe("Width");
});

it.each(["nameOf", "sourceName"] as const)("keeps the closed Module %s operand and its reported name", call => {
  const fixture = (path: string) => [
    "nui 1", "const Width: number = 91", "module Picture() {", "  namespace Band {",
    "    const Width: number = 7", `    const Local: ${call === "nameOf" ? "string" : "string?"} = ${call}(${path}) // keep`,
    "  }", "}"
  ].join("\n");
  for (const [path, direction, replacement] of [
    ["Width", "expand", "Band::Width"], ["Band::Width", "shorten", "Width"]
  ] as const) {
    const input = fixture(path);
    const { compiled, query } = compile(input);
    const from = input.lastIndexOf(path);
    const edit = query(from + 1)[direction];
    expect(edit).toEqual({ from, to: from + path.length, expectedText: path, newText: replacement });
    const changed = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
    expect(changed).toBe(fixture(replacement));
    expect(query(input.indexOf(`${call}(`) + 1)).toEqual({});
    for (const candidate of [compiled, compile(changed).compiled]) {
      expect(candidate.diagnostics).toEqual([]);
      const expression = candidate.moduleSemanticAnalysis?.definitionsByStatementId.get("n-name:2")?.bodyStatements
        .find(stmt => stmt.statementIndex === 5)?.scalarExpressions[0]?.expression;
      if (call === "nameOf") expect(expression?.staticNames).toMatchObject([
        { value: "Width", target: { kind: "local", statementId: "n-name:4" } }
      ]);
      else expect(expression?.references).toMatchObject([
        { target: { kind: "moduleLocal", statementId: "n-name:4" } }
      ]);
    }
  }
});

it.each([["Edge", "expand", "::Band::Edge"], ["::Band::Edge", "shorten", "Edge"]] as const)(
  "keeps the folded name and exact named drawable behind %s", (form, direction, replacement) => {
    const fixture = (value: string) => [
      "nui 1", "line Edge = segment(start: (0, 0), end: (20, 0))", "namespace Band {",
      "  line Edge = segment(start: (0, 0), end: (20, 0))", `  const Read: string = nameOf(${value}) // keep`, "}"
    ].join("\n");
    const before = fixture(form);
    const from = before.indexOf("nameOf(") + "nameOf(".length;
    const { compiled, query } = compile(before);
    const edit = query(from + 1)[direction];
    expect(edit).toEqual({ from, to: from + form.length, expectedText: form, newText: replacement });
    const edited = before.slice(0, edit!.from) + edit!.newText + before.slice(edit!.to);
    expect(edited).toBe(fixture(replacement));
    for (const candidate of [compiled, compile(edited).compiled]) {
      expect(candidate.diagnostics).toEqual([]);
      expect(candidate.bindingVersions?.versionsById.get("n-name:4")?.initializer).toMatchObject({
        kind: "stringLiteral", value: "Edge"
      });
      expect(candidate.staticNameReferencesByStatementIndex?.get(4)).toMatchObject([{ statementId: "n-name:3" }]);
    }
  }
);
