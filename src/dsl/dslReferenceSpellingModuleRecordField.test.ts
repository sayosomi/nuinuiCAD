import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const text = (name: string, instantiate: boolean) => [
  "nui 1", "record Pair(x: number)", "module Outer() {", "  namespace Band {",
  "    const cfg: Pair = Pair(x: 7)", `    const V: number = ${name}.x // preserve`,
  "    point Probe = coordinate(x: V, y: 0)", "  }", "}",
  ...(instantiate ? ["instance Draw = Outer()"] : [])
].join("\n");

const compile = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `m-record:${i}`]))
  });
  return { compiled, query: (position: number) => queryDslReferenceSpellingEdits(source, compiled, position) };
};

it.each([false, true])("uses the exact closed-Module nominal Record field (instance = %s)", instantiate => {
  for (const [name, direction, newText] of [
    ["cfg", "expand", "Band::cfg"], ["Band::cfg", "shorten", "cfg"],
  ] as const) {
    const input = text(name, instantiate);
    const from = input.lastIndexOf(name);
    const { compiled, query } = compile(input);
    expect(compiled.diagnostics).toEqual([]);
    const field = compiled.moduleSemanticAnalysis?.definitionsByStatementId.get("m-record:2")?.bodyStatements
      .find(statement => statement.statementId === "m-record:5");
    expect(field?.scalarExpressions[0]?.expression.references).toMatchObject([{ target: {
      kind: "recordField", record: { kind: "recordValue", statementId: "m-record:4", typeIdentity: "m-record:1" },
      field: { recordStatementId: "m-record:1", fieldIndex: 0 }, fieldName: "x"
    } }]);
    const edit = query(from + 1)[direction];
    expect(edit).toEqual({ from, to: from + name.length, expectedText: name, newText });
    expect(input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to)).toBe(text(newText, instantiate));
    expect(query(from + name.length + 2)).toEqual({});
  }
});

it("does not treat a Record parameter as a local constructor-backed value", () => {
  const input = [
    "nui 1", "record Pair(x: number)", "module Outer(cfg: Pair) {", "  namespace Band {",
    "    const V: number = cfg.x", "    point Probe = coordinate(x: V, y: 0)", "  }", "}"
  ].join("\n");
  const { compiled, query } = compile(input);
  expect(compiled.diagnostics).toEqual([]);
  expect(query(input.lastIndexOf("cfg.x") + 1)).toEqual({});
});

it.each([
  ["boolean", "false", "true", "Local"],
  ["string", '"decoy"', '"face"', 'Local == "face"']
] as const)("preserves a %s field's exact nominal Record receiver", (type, other, value, use) => {
  const fixture = (path: string) => [
    "nui 1", `record Packet(input: ${type})`, `const Model: Packet = Packet(input:${other})`,
    "module Picture() {", "  namespace Band {", `    const Model: Packet = Packet(input:${value})`,
    `    const Local: ${type} = ${path}.input`, `    point Result = coordinate(x:if (${use}) { 7 } else { 21 },y:0)`, "  }", "}"
  ].join("\n");
  for (const [path, direction, replacement] of [
    ["Model", "expand", "Band::Model"], ["Band::Model", "shorten", "Model"]
  ] as const) {
    const input = fixture(path);
    const { compiled, query } = compile(input);
    const from = input.lastIndexOf(path);
    const edit = query(from + 1)[direction];
    expect(edit).toEqual({ from, to: from + path.length, expectedText: path, newText: replacement });
    const changed = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
    expect(changed).toBe(fixture(replacement));
    expect(query(from + path.length + 2)).toEqual({});
    for (const candidate of [compiled, compile(changed).compiled]) {
      expect(candidate.diagnostics).toEqual([]);
      const body = candidate.moduleSemanticAnalysis?.definitionsByStatementId.get("m-record:3")?.bodyStatements
        .find(statement => statement.statementIndex === 6);
      expect(body?.scalarExpressions[0]?.expression.references).toMatchObject([
        { target: { kind: "recordField", record: { statementId: "m-record:5", typeIdentity: "m-record:1" },
          field: { recordStatementId: "m-record:1", fieldIndex: 0 } } }
      ]);
    }
  }
});

it.each([false, true])("spells the exact direct Record alias in a closed Module (instantiated=%s)", instantiated => {
  const fixture = (path: string) => [
    "nui 1", "record Packet(input: number)", "const Model: Packet = Packet(input:91)",
    "module Picture() {", "  namespace Band {", "    const Model: Packet = Packet(input:7)",
    `    const Local: Packet = ${path} // keep`, "    point Result = coordinate(x:Local.input,y:0)",
    "  }", "}", ...(instantiated ? ["instance Draw = Picture()"] : [])
  ].join("\n");
  for (const [path, direction, replacement] of [
    ["Model", "expand", "Band::Model"], ["Band::Model", "shorten", "Model"]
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
      const owner = candidate.moduleSemanticAnalysis?.definitionsByStatementId.get("m-record:3");
      expect(owner?.recordValues.find(record => record.value.statementIndex === 6)).toMatchObject({
        value: { statementId: "m-record:6", typeIdentity: "m-record:1" },
        target: { kind: "recordValue", statementId: "m-record:5", typeIdentity: "m-record:1" }
      });
    }
  }
});

it.each([["Cut", "expand", "::Cut"], ["::Cut", "shorten", "Cut"]] as const)(
  "keeps the public nominal Record and field slot while spelling the caller receiver: %s", (form, direction, replacement) => {
    const fixture = (receiver: string) => [
      "nui 1", "record Packet(tag: number)", "module Shape() {",
      "  const Data: Packet = Packet(tag: 7)", "  export { Data }", "}", "instance Cut = Shape()",
      `const observed: number = ${receiver}.Data.tag // keep`
    ].join("\n");
    const input = fixture(form);
    const from = input.lastIndexOf(form);
    const { compiled, query } = compile(input);
    for (const candidate of [compiled, compile(fixture(replacement)).compiled]) {
      expect(candidate.diagnostics).toEqual([]);
      const site = candidate.moduleSemanticAnalysis?.rootScalarExpressionsByStatementId.get("m-record:7");
      expect(site?.expression.references).toMatchObject([{ target: {
        kind: "recordField",
        record: { kind: "deferredModuleRecordExport", instanceStatementId: "m-record:6",
          exportedStatementId: "m-record:3", exportName: "Data" },
        field: { recordStatementId: "m-record:1", fieldIndex: 0 }, fieldName: "tag"
      } }]);
    }
    const edit = query(from + 1)[direction];
    expect(edit).toEqual({ from, to: from + form.length, expectedText: form, newText: replacement });
    expect(input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to)).toBe(fixture(replacement));
    expect(query(from + form.length + 2)).toEqual({});
  }
);
