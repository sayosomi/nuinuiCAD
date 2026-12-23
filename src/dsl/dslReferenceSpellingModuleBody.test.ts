import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const text = (initializer: string, instantiate: boolean) => [
  "nui 1", "const width: number = 90", "module Piece() {",
  "  namespace Band {", "    const width: number = 7",
  `    const result: number = ${initializer} // keep`,
  "    point A = coordinate(x:result,y:0)", "  }",
  "  export { Result: Band::result }", "}",
  ...(instantiate ? ["instance Use = Piece()", "point Probe = coordinate(x:Use.Result,y:0)"] : [])
].join("\n");

const compile = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `m1:${i}`]))
  });
  return { compiled, query: (position: number) => queryDslReferenceSpellingEdits(source, compiled, position) };
};

const semantic = (compiled: ReturnType<typeof compile>["compiled"]) => {
  const definition = compiled.moduleSemanticAnalysis?.definitions[0];
  return definition?.bodyStatements.find(statement => statement.statementId === "m1:5")
    ?.scalarExpressions[0]?.expression;
};

it.each([false, true])("edits the exact closed Module body reference (instantiated=%s)", instantiate => {
  for (const direction of ["expand", "shorten"] as const) {
    const fromText = direction === "expand" ? "width" : "Band::width";
    const newText = direction === "expand" ? "Band::width" : "width";
    const before = text(fromText, instantiate);
    const from = before.lastIndexOf(fromText);
    const { compiled, query } = compile(before);
    const edit = { from, to: from + fromText.length, expectedText: fromText, newText };
    expect(query(from + 1)).toEqual({ [direction]: edit });
    const after = before.slice(0, edit.from) + edit.newText + before.slice(edit.to);
    expect(after).toBe(text(newText, instantiate));
    for (const candidate of [compiled, compile(after).compiled]) {
      expect(candidate.diagnostics).toEqual([]);
      expect(candidate.moduleSemanticAnalysis!.instances).toHaveLength(instantiate ? 1 : 0);
      expect(semantic(candidate)?.references).toMatchObject([
        { resolution: "resolved", target: { kind: "moduleLocal", statementId: "m1:4" } }
      ]);
    }
  }
});

it("does not admit an absolute root capture in the closed Module", () => {
  const source = text("::width", false);
  const { compiled, query } = compile(source);
  expect(compiled.diagnostics.some(d => d.severity === "error")).toBe(true);
  expect(semantic(compiled)?.references[0]?.target?.kind).not.toBe("documentBinding");
  expect(query(source.lastIndexOf("::width") + 2)).toEqual({});
});

it("does not infer a compiler guard from an unfixed condition", () => {
  const source = text("if (width > 0) { width } else { 1 }", false);
  const { compiled, query } = compile(source);
  expect(compiled.diagnostics).toEqual([]);
  expect(query(source.lastIndexOf("width") + 1)).toEqual({});
});

it.each([
  ["boolean", "false", "true", "Local"],
  ["string", '"decoy"', '"face"', 'Local == "face"']
] as const)("keeps the exact closed Module %s source", (type, other, value, use) => {
  const fixture = (path: string) => [
    "nui 1", `const Source: ${type} = ${other}`, "module Picture() {", "  namespace Band {",
    `    const Source: ${type} = ${value}`, `    const Local: ${type} = ${path}`,
    `    point Result = coordinate(x:if (${use}) { 7 } else { 21 },y:0)`, "  }", "}"
  ].join("\n");
  for (const [path, direction, replacement] of [
    ["Source", "expand", "Band::Source"], ["Band::Source", "shorten", "Source"]
  ] as const) {
    const input = fixture(path);
    const source = { normalizedSource: input, sourceRevision: 1 };
    const preparsed = parseDslSnapshot(source, true);
    const compiled = compileDslDocument(input, {
      preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `module-primitive:${i}`]))
    });
    expect(compiled.diagnostics).toEqual([]);
    const original = compiled.moduleSemanticAnalysis?.definitionsByStatementId.get("module-primitive:2")
      ?.bodyStatements.find(statement => statement.statementIndex === 5)?.scalarExpressions[0]?.expression;
    expect(original).toMatchObject({
      type: { kind: type }, references: [{ target: { kind: "moduleLocal", statementId: "module-primitive:4" } }]
    });
    const from = input.lastIndexOf(path);
    const edit = queryDslReferenceSpellingEdits(source, compiled, from + 1)[direction];
    expect(edit).toEqual({ from, to: from + path.length, expectedText: path, newText: replacement });
    expect(input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to)).toBe(fixture(replacement));
  }
});

it.each(["${value}+P#x+width", "if (true) { ${value}+P#x } else { 30 }", "if (false) { ${value}+P#x } else { 30 }"])(
  "preserves one closed Module Number operand in %s", expression => {
    const fixture = (path: string) => [
      "nui 1", "const width: number = 91", "module Piece() {", "  namespace Band {",
      "    const width: number = 7", "    point P = coordinate(x:2,y:0)",
      `    const Local: number = ${expression.replace("${value}", path)} // keep`,
      "    point Result = coordinate(x:Local,y:0)", "  }", "}"
    ].join("\n");
    for (const [path, direction, replacement] of [
      ["width", "expand", "Band::width"], ["Band::width", "shorten", "width"]
    ] as const) {
      const input = fixture(path);
      const { compiled, query } = compile(input);
      const from = input.indexOf(path, input.indexOf("const Local"));
      const edit = query(from + 1)[direction];
      expect(edit).toEqual({ from, to: from + path.length, expectedText: path, newText: replacement });
      const changed = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
      expect(changed).toBe(fixture(replacement));
      for (const candidate of [compiled, compile(changed).compiled]) {
        expect(candidate.diagnostics).toEqual([]);
        const site = candidate.moduleSemanticAnalysis?.definitionsByStatementId.get("m1:2")?.bodyStatements
          .find(statement => statement.statementIndex === 6)?.scalarExpressions[0]?.expression;
        expect(site?.references[0]?.target).toMatchObject({ kind: "moduleLocal", statementId: "m1:4" });
      }
    }
  });
