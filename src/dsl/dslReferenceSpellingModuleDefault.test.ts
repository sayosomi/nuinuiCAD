import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const text = (signature: string) => [
  "nui 1", "const x: number = 90", "module Outer(x: number) {",
  "  group Band {", "    const x: number = 7",
  `    module Inner(${signature}) { // keep`, "    }", "  }", "}"
].join("\n");

const compile = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `m1-default:${i}`]))
  });
  return { compiled, query: (position: number) => queryDslReferenceSpellingEdits(source, compiled, position) };
};

const selectedDefault = (compiled: ReturnType<typeof compile>["compiled"], name: string) =>
  compiled.moduleSemanticAnalysis?.definitionsByStatementId.get("m1-default:5")
    ?.parameters.find(parameter => parameter.name === name)?.defaultExpression?.references[0];

it.each([
  { fromText: "x", direction: "expand", newText: "Band::x" },
  { fromText: "Band::x", direction: "shorten", newText: "x" }
] as const)("keeps the declaration-site Group binding: $direction", ({ fromText, direction, newText }) => {
  const before = text(`value: number = ${fromText}, spare: number = 2`);
  const from = before.indexOf("value: number = ") + "value: number = ".length;
  const { compiled, query } = compile(before);
  expect(query(from)).toEqual({ [direction]: { from, to: from + fromText.length, expectedText: fromText, newText } });
  expect(query(before.indexOf("value:") + 1)).toEqual({});
  const edit = query(from)[direction]!;
  const updated = before.slice(0, edit.from) + edit.newText + before.slice(edit.to);
  expect(updated).toBe(text(`value: number = ${newText}, spare: number = 2`));
  for (const candidate of [compiled, compile(updated).compiled]) {
    expect(candidate.diagnostics).toEqual([]);
    expect(selectedDefault(candidate, "value")).toMatchObject({
      resolution: "resolved", target: { kind: "moduleLocal", statementId: "m1-default:4" }
    });
  }
});

it.each([
  ["earlier", "x: number = 2, value: number = Band::x", "value"],
  ["later", "value: number = Band::x, x: number = 2", "value"],
  ["self", "x: number = Band::x", "x"]
] as const)("does not shorten through an own %s parameter", (_kind, signature, name) => {
  const source = text(signature);
  const { compiled, query } = compile(source);
  expect(compiled.diagnostics).toEqual([]);
  expect(selectedDefault(compiled, name)?.target).toMatchObject({ kind: "moduleLocal", statementId: "m1-default:4" });
  expect(query(source.lastIndexOf("Band::x") + 1)).toEqual({});
  const changed = compile(text(signature.replace("Band::x", "x"))).compiled;
  expect(selectedDefault(changed, name)?.target?.kind).not.toBe("moduleLocal");
});

it("does not offer a spelling for an earlier own parameter without an alternate", () => {
  const source = text("x: number = 2, value: number = x");
  const { compiled, query } = compile(source);
  expect(compiled.diagnostics).toEqual([]);
  expect(selectedDefault(compiled, "value")?.target).toMatchObject({ kind: "parameter", parameterIndex: 0 });
  expect(query(source.indexOf("= x)") + 2)).toEqual({});
});

it.each([
  ["boolean", "false", "true"],
  ["string", '"decoy"', '"face"']
] as const)("preserves the declaration-site %s default and its formal slot", (type, decoy, value) => {
  const fixture = (path: string) => [
    "nui 1", `const Source: ${type} = ${decoy}`, "module Picture() {", "  group Band {",
    `    const Source: ${type} = ${value}`, `    module Inner(value: ${type} = ${path}) { // keep`,
    "    }", "  }", "}"
  ].join("\n");
  for (const [path, direction, replacement] of [
    ["Source", "expand", "Band::Source"], ["Band::Source", "shorten", "Source"]
  ] as const) {
    const input = fixture(path);
    const { compiled, query } = compile(input);
    const from = input.lastIndexOf(path);
    const edit = query(from + 1)[direction];
    expect(edit).toEqual({ from, to: from + path.length, expectedText: path, newText: replacement });
    const edited = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
    expect(edited).toBe(fixture(replacement));
    for (const candidate of [compiled, compile(edited).compiled]) {
      expect(candidate.diagnostics).toEqual([]);
      expect(candidate.moduleSemanticAnalysis?.definitionsByStatementId.get("m1-default:5")?.parameters[0]).toMatchObject({
        parameterIndex: 0, name: "value", valueType: { kind: type }, defaultExpression: {
          references: [{ target: { kind: "moduleLocal", statementId: "m1-default:4" } }]
        }
      });
    }
  }
});
