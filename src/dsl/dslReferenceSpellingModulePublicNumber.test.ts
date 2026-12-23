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

it.each([
  ["Cut", "expand", "::Cut", false], ["::Cut", "shorten", "Cut", false],
  ["G::Cut", "expand", "::G::Cut", true], ["::G::Cut", "shorten", "G::Cut", true]
] as const)("retains the renamed public sourceName receiver %s (%s to %s, grouped %s)", (name, direction, replacement, grouped) => {
  const fixture = (receiver: string) => [
    "nui 1", "module Piece() {", "  const RealWidth: number = 7", "  export { Width: RealWidth }", "}",
    ...(grouped ? ["namespace G {", "  instance Cut = Piece()", "}"] : ["instance Cut = Piece()"]),
    `const Read: string? = sourceName(${receiver}.Width) // keep`
  ].join("\n");
  const compile = (normalizedSource: string) => {
    const source = { normalizedSource, sourceRevision: 1 };
    const preparsed = parseDslSnapshot(source, true);
    const compiled = compileDslDocument(normalizedSource, {
      preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `pub-name:${i}`]))
    });
    return { compiled, query: (caret: number) => queryDslReferenceSpellingEdits(source, compiled, caret) };
  };
  const input = fixture(name);
  const from = input.lastIndexOf(name);
  const { compiled, query } = compile(input);
  const edit = query(from + 1)[direction];
  expect(edit).toEqual({ from, to: from + name.length, expectedText: name, newText: replacement });
  expect(query(from + name.length + 2)).toEqual({});
  const changed = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
  expect(changed).toBe(fixture(replacement));
  const statementId = grouped ? "pub-name:8" : "pub-name:6";
  for (const checked of [compiled, compile(changed).compiled]) {
    expect(checked.diagnostics).toEqual([]);
    expect(checked.moduleSemanticAnalysis?.rootScalarExpressionsByStatementId.get(statementId)?.expression.references)
      .toMatchObject([{ target: { exportName: "Width", exportedStatementId: "pub-name:2",
        instanceStatementId: grouped ? "pub-name:6" : "pub-name:5" } }]);
    const version = checked.bindingVersions?.versionsById.get(statementId);
    expect(version?.kind === "declare" ? version.initializer : undefined).toMatchObject({
      kind: "valueMatch", arms: [expect.objectContaining({ label: "none" }),
        { label: "some", expression: { kind: "stringLiteral", value: "Width" } }]
    });
  }
});

it.each([
  ["localWidth", "expand", "::localWidth"], ["::localWidth", "shorten", "localWidth"]
] as const)("keeps the public sourceName witness through %s", (name, direction, replacement) => {
  const fixture = (receiver: string) => [
    "nui 1", "module Piece() {", "  const RealWidth: number = 7", "  export { Width: RealWidth }", "}",
    "instance Cut = Piece()", "const localWidth: number = Cut.Width",
    `const Read: string? = sourceName(${receiver}) // keep`
  ].join("\n");
  const compile = (normalizedSource: string) => {
    const source = { normalizedSource, sourceRevision: 1 };
    const preparsed = parseDslSnapshot(source, true);
    const compiled = compileDslDocument(normalizedSource, {
      preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `forwarded-name:${i}`]))
    });
    return { compiled, query: (caret: number) => queryDslReferenceSpellingEdits(source, compiled, caret) };
  };
  const input = fixture(name);
  const from = input.lastIndexOf(name);
  const { compiled, query } = compile(input);
  const edit = query(from + 2)[direction];
  expect(edit).toEqual({ from, to: from + name.length, expectedText: name, newText: replacement });
  const changed = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
  expect(changed).toBe(fixture(replacement));
  for (const checked of [compiled, compile(changed).compiled]) {
    expect(checked.diagnostics).toEqual([]);
    const version = checked.bindingVersions?.versionsById.get("forwarded-name:7");
    expect(version?.kind === "declare" ? version.initializer : undefined).toMatchObject({
      kind: "valueMatch", scrutinee: { kind: "valueIf", thenBranch: { bindingId: "binding:forwarded-name:6" } },
      arms: [expect.objectContaining({ label: "none" }), { label: "some", expression: { value: "Width" } }]
    });
  }
});
