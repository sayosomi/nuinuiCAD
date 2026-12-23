import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const text = (form: string, wrongRecord = false) => [
  "nui 1", "record Packet(tag: number)", "module M(p: Packet) {",
  "  const Pick: number = p.tag", "  export { Pick }", "}",
  "const Value: Packet = Packet(tag:90)", "namespace Band {",
  ...(wrongRecord ? ["  record Other(tag: number)", "  const Value: Other = Other(tag:7)"]
    : ["  const Value: Packet = Packet(tag:7)"]),
  `  instance Cut = M(p: ${form}) // keep`,
  "  point Probe = coordinate(x:Cut.Pick,y:0)", "}"
].join("\n");
const compile = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `m2-record:${i}`]))
  });
  return { compiled, query: (position: number) => queryDslReferenceSpellingEdits(source, compiled, position) };
};

it.each([
  ["Value", "expand", "::Band::Value"],
  ["::Band::Value", "shorten", "Value"]
] as const)("keeps the exact nominal argument and formal slot: %s", (form, direction, newText) => {
  const input = text(form);
  const from = input.lastIndexOf(form);
  const { compiled, query } = compile(input);
  const edit = query(from + 1)[direction];
  expect(edit).toEqual({ from, to: from + form.length, expectedText: form, newText });
  const after = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
  expect(after).toBe(text(newText));
  for (const candidate of [compiled, compile(after).compiled]) {
    expect(candidate.diagnostics).toEqual([]);
    const semantic = candidate.moduleSemanticAnalysis!;
    const typeIdentity = semantic.definitions[0]?.parameters[0]?.recordTypeIdentity;
    expect(typeIdentity).toBeTruthy();
    expect(semantic.instances[0]?.parameterBindings[0]).toMatchObject({
      argumentIndex: 0, parameterIndex: 0, argumentLabel: "p", state: "supplied",
      value: { kind: "record", reference: { resolution: "resolved", typeIdentity,
        target: { kind: "recordValue", statementId: "m2-record:8", typeIdentity } } }
    });
  }
});

it("does not treat a same-shaped but nominally different record as the argument", () => {
  const input = text("::Band::Value", true);
  const { compiled, query } = compile(input);
  expect(compiled.diagnostics.some(diagnostic => diagnostic.severity === "error")).toBe(true);
  expect(query(input.indexOf("::Band::Value") + 2)).toEqual({});
});

it.each([["Value", "expand", "::Value"], ["::Value", "shorten", "Value"]] as const)(
  "retains the exact root constructor-backed nominal argument: %s", (form, direction, replacement) => {
    const fixture = (path: string) => [
      "nui 1", "record Packet(tag: number)", "module M(p: Packet) {", "  const Pick: number = p.tag",
      "  export { Pick }", "}", "const Value: Packet = Packet(tag: 7)", `instance Cut = M(p: ${path}) // keep`
    ].join("\n");
    const before = fixture(form);
    const from = before.lastIndexOf(form);
    const { compiled, query } = compile(before);
    for (const candidate of [compiled, compile(fixture(replacement)).compiled]) {
      expect(candidate.diagnostics).toEqual([]);
      const typeIdentity = candidate.moduleSemanticAnalysis?.definitions[0]?.parameters[0]?.recordTypeIdentity;
      expect(typeIdentity).toBeTruthy();
      expect(candidate.moduleSemanticAnalysis?.instances[0]?.parameterBindings[0]).toMatchObject({
        argumentIndex: 0, parameterIndex: 0, argumentLabel: "p", state: "supplied",
        value: { kind: "record", reference: { resolution: "resolved", typeIdentity,
          target: { kind: "recordValue", statementId: "m2-record:6", typeIdentity } } }
      });
    }
    const edit = query(from + 1)[direction];
    expect(edit).toEqual({ from, to: from + form.length, expectedText: form, newText: replacement });
    expect(before.slice(0, edit!.from) + edit!.newText + before.slice(edit!.to)).toBe(fixture(replacement));
  }
);
