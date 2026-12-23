import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const text = (name: string, index: string, instantiate: boolean) => [
  "nui 1", "const cfg: number[] = [99, 98]", "module Outer() {", "  namespace Band {",
  "    const cfg: number[] = [7, 8]", "    const i: number = 0",
  `    const V: number = ${name}[${index}] // preserve`,
  "    point Probe = coordinate(x: V, y: 0)", "  }", "}",
  ...(instantiate ? ["instance Draw = Outer()"] : [])
].join("\n");

const compile = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `m-list:${i}`]))
  });
  return { compiled, query: (position: number) => queryDslReferenceSpellingEdits(source, compiled, position) };
};

it.each([false, true])("keeps the exact Module-local collection and index (instance = %s)", instantiate => {
  for (const [name, direction, newText] of [
    ["cfg", "expand", "Band::cfg"], ["Band::cfg", "shorten", "cfg"],
  ] as const) {
    for (const index of ["0", "1"]) {
      const input = text(name, index, instantiate);
      const from = input.lastIndexOf(name);
      const { compiled, query } = compile(input);
      expect(compiled.diagnostics).toEqual([]);
      const field = compiled.moduleSemanticAnalysis?.definitionsByStatementId.get("m-list:2")?.bodyStatements
        .find(statement => statement.statementId === "m-list:6");
      expect(field?.scalarExpressions[0]?.expression.references).toMatchObject([{
        target: { kind: "collectionValue", statementId: "m-list:4", statementIndex: 4 },
        collectionValueId: "m-list:4", collectionLength: 2
      }]);
      const edit = query(from + 1)[direction];
      expect(edit).toEqual({ from, to: from + name.length, expectedText: name, newText });
      expect(input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to)).toBe(text(newText, index, instantiate));
      expect(query(from + name.length + 2)).toEqual({});
    }
  }
});

it.each([false, true])("changes only the Module collection receiver for the proven computed index (instance=%s)", instantiate => {
  for (const [name, direction, replacement] of [
    ["cfg", "expand", "Band::cfg"], ["Band::cfg", "shorten", "cfg"]
  ] as const) {
    const input = text(name, "i+0", instantiate);
    const start = input.lastIndexOf(name);
    const { compiled, query } = compile(input);
    for (const candidate of [compiled, compile(text(replacement, "i+0", instantiate)).compiled]) {
      expect(candidate.diagnostics).toEqual([]);
      const entry = candidate.moduleSemanticAnalysis?.definitionsByStatementId.get("m-list:2")?.bodyStatements
        .find(statement => statement.statementIndex === 6);
      expect(entry?.scalarExpressions[0]?.expression.references).toMatchObject([
        { target: { kind: "collectionValue", statementId: "m-list:4" }, collectionLength: 2 },
        { target: { kind: "moduleLocal", statementId: "m-list:5" } }
      ]);
    }
    const edit = query(start + 1)[direction];
    expect(edit).toEqual({ from: start, to: start + name.length, expectedText: name, newText: replacement });
    expect(input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to)).toBe(text(replacement, "i+0", instantiate));
    expect(query(input.lastIndexOf("i+0"))).toEqual({});
  }
});

it("does not edit an unavailable or different computed Module collection index", () => {
  for (const input of [
    text("cfg", "i+0", true).replace("i: number = 0", "i: number = 5"),
    text("cfg", "i+1", true)
  ]) {
    expect(compile(input).query(input.lastIndexOf("cfg[") + 1)).toEqual({});
  }
});

it.each(["base", "index"] as const)("can select the Module collection %s independently", selected => {
  const base = selected === "base";
  const name = base ? "cfg" : "i";
  for (const [path, direction, replacement] of [
    [name, "expand", `Band::${name}`], [`Band::${name}`, "shorten", name]
  ] as const) {
    const input = text(base ? path : "cfg", base ? "i" : path, false).replace("i: number = 0", "i: number = 1");
    const { compiled, query } = compile(input);
    const from = input.indexOf(path, input.indexOf("const V:"));
    const edit = query(from + (path.length === 1 ? 0 : 1))[direction];
    expect(edit).toEqual({ from, to: from + path.length, expectedText: path, newText: replacement });
    const changed = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
    expect(changed).toBe(text(base ? replacement : "cfg", base ? "i" : replacement, false).replace("i: number = 0", "i: number = 1"));
    for (const candidate of [compiled, compile(changed).compiled]) {
      expect(candidate.diagnostics).toEqual([]);
      const body = candidate.moduleSemanticAnalysis?.definitionsByStatementId.get("m-list:2")?.bodyStatements
        .find(statement => statement.statementIndex === 6);
      expect(body?.scalarExpressions[0]?.expression.references).toMatchObject([
        { target: { kind: "collectionValue", statementId: "m-list:4" } },
        { target: { kind: "moduleLocal", statementId: "m-list:5" } }
      ]);
    }
  }
});

it("does not borrow a direct index from an out-of-range local literal", () => {
  const input = text("cfg", "i", false).replace("i: number = 0", "i: number = 2");
  const { query } = compile(input);
  expect(query(input.indexOf("cfg[i]") + 1)).toEqual({});
  expect(query(input.indexOf("cfg[i]") + 4)).toEqual({});
});

it.each([false, true])("changes only the receiver of Module-local collection length (instance = %s)", instantiate => {
  const fixture = (name: string) => text(name, "0", instantiate).replace(`${name}[0]`, `${name}.length`);
  for (const [path, direction, replacement] of [
    ["cfg", "expand", "Band::cfg"], ["Band::cfg", "shorten", "cfg"]
  ] as const) {
    const input = fixture(path);
    const { compiled, query } = compile(input);
    const from = input.lastIndexOf(path);
    const edit = query(from + 1)[direction];
    expect(edit).toEqual({ from, to: from + path.length, expectedText: path, newText: replacement });
    const changed = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
    expect(changed).toBe(fixture(replacement));
    expect(query(from + path.length + 3)).toEqual({});
    for (const candidate of [compiled, compile(changed).compiled]) {
      expect(candidate.diagnostics).toEqual([]);
      const body = candidate.moduleSemanticAnalysis?.definitionsByStatementId.get("m-list:2")?.bodyStatements
        .find(statement => statement.statementIndex === 6);
      expect(body?.scalarExpressions[0]?.expression.geometryProperties).toMatchObject([
        { target: { kind: "collectionValueLength", statementId: "m-list:4", length: 2 } }
      ]);
    }
  }
});

it.each([false, true])("spells exactly the selected source of a Module collection alias (instance = %s)", instantiate => {
  const fixture = (path: string) => [
    "nui 1", "const cfg: number[] = [99,98]", "module Picture() {", "  namespace Band {",
    "    const cfg: number[] = [7,8]", `    const Local: number[] = ${path} // keep`,
    "    point Result = coordinate(x:Local[1],y:0)", "  }", "}", ...(instantiate ? ["instance Draw = Picture()"] : [])
  ].join("\n");
  for (const [path, direction, replacement] of [
    ["cfg", "expand", "Band::cfg"], ["Band::cfg", "shorten", "cfg"]
  ] as const) {
    const input = fixture(path);
    const { compiled, query } = compile(input);
    const from = input.lastIndexOf(path);
    const edit = query(from + 1)[direction];
    expect(edit).toEqual({ from, to: from + path.length, expectedText: path, newText: replacement });
    const changed = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
    expect(changed).toBe(fixture(replacement));
    for (const candidate of [compiled, compile(changed).compiled]) {
      expect(candidate.diagnostics).toEqual([]);
      const arrays = candidate.sourceLexicalNamespace?.geometryArraySemanticAnalysis;
      expect(arrays?.genericValuesByStatementIndex.get(5)).toMatchObject({
        statementId: "m-list:5", ownerModuleDefinitionStatementIndex: 2,
        value: { kind: "alias", targetValueId: "m-list:4" }
      });
    }
  }
});
