import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

it.each(["boolean", "string"] as const)("does not change the supplied %s value when making its argument explicit", type => {
  const fixture = (argument: string) => [
    "nui 1", `const arg: ${type} = ${type === "boolean" ? "true" : '"ink"'}`,
    `module Marker(arg: ${type}) {`,
    `  const Read: number = if (${type === "boolean" ? "arg" : 'arg == "ink"'}) { 7 } else { 33 }`,
    "  export { Read }", "}", `instance Sample = Marker(${argument}) // keep`,
    "point Mark = coordinate(x: Sample.Read, y: 0)"
  ].join("\n");
  const compile = (normalizedSource: string) => {
    const source = { normalizedSource, sourceRevision: 1 };
    const parsed = parseDslSnapshot(source, true);
    const compiled = compileDslDocument(normalizedSource, {
      preparsed: parsed, assignedStatementIds: new Map(parsed.statements.map((_, i) => [i, `scalar-short:${i}`]))
    });
    return { compiled, query: (caret: number) => queryDslReferenceSpellingEdits(source, compiled, caret) };
  };
  for (const [argument, direction, replacement] of [
    ["arg", "expand", "arg: ::arg"], ["arg: ::arg", "shorten", "arg"]
  ] as const) {
    const source = fixture(argument);
    const from = source.indexOf(argument, source.indexOf("instance Sample"));
    const { compiled, query } = compile(source);
    const edit = query(from + argument.lastIndexOf("arg") + 1)[direction];
    expect(edit).toEqual({ from, to: from + argument.length, expectedText: argument, newText: replacement });
    const after = source.slice(0, edit!.from) + edit!.newText + source.slice(edit!.to);
    expect(after).toBe(fixture(replacement));
    for (const candidate of [compiled, compile(after).compiled]) {
      expect(candidate.diagnostics).toEqual([]);
      expect(candidate.moduleSemanticAnalysis?.instancesByStatementId.get("scalar-short:6")?.parameterBindings[0])
        .toMatchObject({
          parameterName: "arg", parameterIndex: 0, argumentLabel: "arg", state: "supplied",
          parameterValueType: { kind: type }, value: { kind: "scalar", expression: {
            type: { kind: type }, references: [{ target: { kind: "documentBinding", statementId: "scalar-short:1",
              bindingId: "binding:scalar-short:1" } }]
          } }
        });
    }
  }
});

it.each(["number?", "number = 30"] as const)("preserves an explicitly supplied shorthand for %s without rewriting omissions", parameterType => {
  const fixture = (argument: string) => [
    "nui 1", "const arg: number = 7", `module Marker(arg: ${parameterType}) {`,
    `  const Read: number = ${parameterType.endsWith("?") ? "arg ?? 33" : "arg"}`,
    "  export { Read }", "}", `instance Sample = Marker(${argument}) // keep`,
    "point Mark = coordinate(x: Sample.Read, y: 0)"
  ].join("\n");
  const compile = (normalizedSource: string) => {
    const source = { normalizedSource, sourceRevision: 1 };
    const parsed = parseDslSnapshot(source, true);
    const compiled = compileDslDocument(normalizedSource, {
      preparsed: parsed, assignedStatementIds: new Map(parsed.statements.map((_, i) => [i, `optional-short:${i}`]))
    });
    return { compiled, query: (caret: number) => queryDslReferenceSpellingEdits(source, compiled, caret) };
  };
  for (const [argument, direction, replacement] of [
    ["arg", "expand", "arg: ::arg"], ["arg: ::arg", "shorten", "arg"]
  ] as const) {
    const source = fixture(argument);
    const from = source.indexOf(argument, source.indexOf("instance Sample"));
    const { compiled, query } = compile(source);
    const edit = query(from + argument.lastIndexOf("arg") + 1)[direction];
    expect(edit).toEqual({ from, to: from + argument.length, expectedText: argument, newText: replacement });
    const after = source.slice(0, edit!.from) + edit!.newText + source.slice(edit!.to);
    expect(after).toBe(fixture(replacement));
    for (const candidate of [compiled, compile(after).compiled]) {
      expect(candidate.diagnostics).toEqual([]);
      expect(candidate.moduleSemanticAnalysis?.instancesByStatementId.get("optional-short:6")?.parameterBindings[0])
        .toMatchObject({
          parameterName: "arg", parameterIndex: 0, argumentLabel: "arg", state: "supplied", usesDefault: false,
          value: { kind: "scalar", expression: { references: [{ target: { kind: "documentBinding",
            statementId: "optional-short:1" } }] } }
        });
    }
  }
  const empty = fixture("");
  expect(compile(empty).query(empty.indexOf("Marker()", empty.indexOf("instance Sample")) + "Marker(".length)).toEqual({});
});

const groupCall = (argument: string, dependent = false) => [
  "nui 1", "const base: number = 90",
  `module Marker(base: number${dependent ? ", extra: number" : ""}) {`,
  `  const Read: number = ${dependent ? "base + extra" : "base"}`, "  export { Read }", "}",
  "namespace Band {", "  const base: number = 7",
  `  instance Sample = Marker(${argument}${dependent ? ", extra: .base * 2" : ""}) // keep`,
  "  point Mark = coordinate(x: Sample.Read, y: 0)", "}"
].join("\n");

const compileGroupCall = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const parsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed: parsed, assignedStatementIds: new Map(parsed.statements.map((_, i) => [i, `group-short:${i}`]))
  });
  return { compiled, query: (caret: number) => queryDslReferenceSpellingEdits(source, compiled, caret) };
};

it.each([
  ["base", "expand", "base: ::Band::base"], ["base: ::Band::base", "shorten", "base"],
  ["base: Band::base", "shorten", "base"]
] as const)("keeps the Group-local binding in same-name shorthand %s", (argument, direction, replacement) => {
  const input = groupCall(argument);
  const from = input.indexOf(argument, input.indexOf("instance Sample"));
  const { compiled, query } = compileGroupCall(input);
  const edit = query(from + argument.lastIndexOf("base") + 2)[direction];
  expect(edit).toEqual({ from, to: from + argument.length, expectedText: argument, newText: replacement });
  const rewritten = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
  expect(rewritten).toBe(groupCall(replacement));
  for (const candidate of [compiled, compileGroupCall(rewritten).compiled]) {
    expect(candidate.diagnostics).toEqual([]);
    expect(candidate.moduleSemanticAnalysis?.instancesByStatementId.get("group-short:8")?.parameterBindings[0])
      .toMatchObject({ parameterName: "base", parameterIndex: 0, value: { kind: "scalar", expression: {
        references: [{ target: { kind: "documentBinding", statementId: "group-short:7" } }]
      } } });
  }
});

it("keeps the explicit label of a Group argument consumed by a later .base", () => {
  const input = groupCall("base: ::Band::base", true);
  const { compiled, query } = compileGroupCall(input);
  expect(compiled.diagnostics).toEqual([]);
  const from = input.indexOf("::Band::base");
  expect(query(from + "::Band::".length + 1)).toEqual({
    shorten: { from, to: from + "::Band::base".length, expectedText: "::Band::base", newText: "base" }
  });
});

const nestedShorthand = (argument: string) => [
  "nui 1", "const base: number = 91", "module Outer() {", "  namespace Band {", "    const base: number = 7",
  "    module Inner(base: number, extra: number = 0) {", "      point Result = coordinate(x:base+extra,y:0)",
  "      export { Result }", "    }", `    instance Cut = Inner(${argument})`, "  }", "}"
].join("\n");

it.each([
  ["base", "expand", "base: Band::base"],
  ["base: Band::base", "shorten", "base"]
] as const)("spells nested local shorthand %s without capturing root", (argument, direction, replacement) => {
  const input = nestedShorthand(argument);
  const { compiled, query } = compileGroupCall(input);
  expect(compiled.diagnostics).toEqual([]);
  const from = input.indexOf(argument, input.indexOf("instance Cut"));
  const edit = query(from + argument.lastIndexOf("base") + 1)[direction];
  expect(edit).toEqual({ from, to: from + argument.length, expectedText: argument, newText: replacement });
  const edited = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
  expect(edited).toBe(nestedShorthand(replacement));
  for (const candidate of [compiled, compileGroupCall(edited).compiled]) {
    expect(candidate.diagnostics).toEqual([]);
    const instance = candidate.moduleSemanticAnalysis?.instancesByStatementId.get("group-short:9");
    expect(instance).toMatchObject({
      callerModuleDefinitionStatementId: "group-short:2", callee: { definitionStatementId: "group-short:5" }
    });
    expect(instance?.parameterBindings[0]).toMatchObject({
      parameterName: "base", parameterIndex: 0,
      value: { kind: "scalar", expression: { references: [{ target: { kind: "moduleLocal", statementId: "group-short:4" } }] } }
    });
  }
});

it("keeps the explicit nested argument slot consumed by a later .base", () => {
  const argument = "base: Band::base, extra: .base * 2";
  const input = nestedShorthand(argument);
  const from = input.lastIndexOf("Band::base");
  const { compiled, query } = compileGroupCall(input);
  expect(compiled.diagnostics).toEqual([]);
  expect(query(from + 1)).toEqual({
    shorten: { from, to: from + "Band::base".length, expectedText: "Band::base", newText: "base" }
  });
});

it.each([
  ["Anchor", "point", "geometry", "    point Anchor = coordinate(x:7,y:2)", "offset(from:Anchor,dx:0,dy:0)"],
  ["Edge", "line", "geometry", "    line Edge = segment(start:(0,0),end:(12,0))", "coordinate(x:Edge#length,y:0)"],
  ["Values", "number[]", "collection", "    const Values: number[] = [11,42]", "coordinate(x:Values[0],y:0)"],
  ["Label", "Packet", "record", "    const Label: Packet = Packet(tag:3)", "coordinate(x:Label.tag,y:0)"],
  ["Flag", "boolean", "scalar", "    const Flag: boolean = true", "coordinate(x:if (Flag) { 7 } else { 90 },y:0)"],
  ["Ink", "string", "scalar", '    const Ink: string = "face"', 'coordinate(x:if (Ink == "face") { 7 } else { 90 },y:0)']
] as const)("retains nested %s's exact %s slot in shorthand", (name, type, kind, declaration, geometry) => {
  const fixture = (argument: string) => [
    "nui 1", "record Packet(tag: number)", "module Outer() {", "  namespace Band {", declaration,
    `    module Inner(${name}: ${type}) {`, `      point Result = ${geometry}`,
    "      export { Result }", "    }", `    instance Cut = Inner(${argument}) // keep`, "  }", "}"
  ].join("\n");
  for (const [argument, direction, replacement] of [
    [name, "expand", `${name}: Band::${name}`], [`${name}: Band::${name}`, "shorten", name]
  ] as const) {
    const input = fixture(argument);
    const { compiled, query } = compileGroupCall(input);
    const from = input.indexOf(argument, input.indexOf("instance Cut"));
    const edit = query(from + argument.lastIndexOf(name) + 1)[direction];
    expect(edit).toEqual({ from, to: from + argument.length, expectedText: argument, newText: replacement });
    const edited = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
    expect(edited).toBe(fixture(replacement));
    for (const candidate of [compiled, compileGroupCall(edited).compiled]) {
      expect(candidate.diagnostics).toEqual([]);
      const instance = candidate.moduleSemanticAnalysis?.instancesByStatementId.get("group-short:9");
      const binding = instance?.parameterBindings[0];
      const id = "group-short:4";
      const expectedValue = kind === "scalar"
        ? { kind, expression: { references: [{ target: { statementId: id } }] } }
        : kind === "collection" ? { kind, targetValueId: id } : { kind, reference: { target: { statementId: id } } };
      expect(binding).toMatchObject({ parameterName: name, parameterIndex: 0, state: "supplied", value: expectedValue });
    }
  }
});
