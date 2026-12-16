import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";
import { compileFormalOutputFor, isLastGoodDslDocument } from "@nuinuicad/nui-language/document";

const text = (form: string, shadow = false) => [
  "nui 1", "const width: number = 7", "example {",
  ...(shadow ? ["  const width: number = 90"] : []),
  `  const chosen: number = ${form} // keep`,
  "  point Trial = coordinate(x:chosen,y:0)", "}",
  "point Formal = coordinate(x:width,y:0)"
].join("\n");

const compile = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `c-example:${i}`]))
  });
  return { compiled, query: (position: number) => queryDslReferenceSpellingEdits(source, compiled, position) };
};

it.each([
  ["width", "expand", "::width"],
  ["::width", "shorten", "width"]
] as const)("spells the immutable outer const without changing formal output: %s", (form, direction, replacement) => {
  const input = text(form);
  const prefix = "chosen: number = ";
  const from = input.indexOf(prefix) + prefix.length;
  const { compiled, query } = compile(input);
  const edit = query(from + 1)[direction];
  expect(edit).toEqual({ from, to: from + form.length, expectedText: form, newText: replacement });
  const changed = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
  expect(changed).toBe(text(replacement));
  for (const candidate of [compiled, compile(changed).compiled]) {
    expect(candidate.diagnostics).toEqual([]);
    const semantic = candidate.moduleSemanticAnalysis ?? candidate.sourceSemanticAnalysis;
    expect(semantic?.rootScalarExpressionsByStatementId.get("c-example:3")?.expression.references)
      .toMatchObject([{ target: { kind: "documentBinding", statementId: "c-example:1" } }]);
    expect(candidate.bindingVersions?.versionsById.get("c-example:3")).toMatchObject({
      scopeId: "example:c-example:2", initializer: { kind: "reference", bindingId: "binding:c-example:1" }
    });
    const formal = compileFormalOutputFor(candidate);
    if (!isLastGoodDslDocument(formal)) throw new Error("missing formal output");
    expect(formal.document.elements.map(element => element.name)).toEqual(["Formal"]);
    expect(candidate.document?.elements.some(element => element.name === "Trial")).toBe(true);
  }
});

it("does not shorten an absolute reference through an Example-local shadow", () => {
  const input = text("::width", true);
  const { compiled, query } = compile(input);
  expect(compiled.diagnostics).toEqual([]);
  expect(query(input.indexOf("::width") + 2)).toEqual({});
  const local = compile(text("width", true)).compiled;
  expect(local.bindingVersions?.versionsById.get("c-example:4")?.initializer)
    .toMatchObject({ kind: "reference", bindingId: "binding:c-example:3" });
});

it.each([
  ["boolean", "true", "Value", "expand", "::Value"],
  ["boolean", "true", "::Value", "shorten", "Value"],
  ["string", '"ink"', "Value", "expand", "::Value"],
  ["string", '"ink"', "::Value", "shorten", "Value"]
] as const)("changes only an Example-local use of the immutable %s reference", (type, literal, path, direction, replacement) => {
  const fixture = (receiver: string) => [
    "nui 1", `const Value: ${type} = ${literal}`, "example {",
    `  const Selected: ${type} = ${receiver} // keep`,
    `  const Render: number = if (${type === "boolean" ? "Selected" : 'Selected == "ink"'}) { 9 } else { 33 }`,
    "  point Trial = coordinate(x: Render, y: 0)", "}", "point Formal = coordinate(x: 2, y: 0)"
  ].join("\n");
  const input = fixture(path);
  const from = input.lastIndexOf(path);
  const { compiled, query } = compile(input);
  const edit = query(from + 2)[direction];
  expect(edit).toEqual({ from, to: from + path.length, expectedText: path, newText: replacement });
  const changed = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
  expect(changed).toBe(fixture(replacement));
  for (const candidate of [compiled, compile(changed).compiled]) {
    expect(candidate.diagnostics).toEqual([]);
    expect(candidate.bindingVersions?.versionsById.get("c-example:3")).toMatchObject({
      scopeId: "example:c-example:2", initializer: { kind: "reference", bindingId: "binding:c-example:1", type: { kind: type } }
    });
    const formal = compileFormalOutputFor(candidate);
    if (!isLastGoodDslDocument(formal)) throw new Error("missing formal output");
    expect(formal.document.elements.map(element => element.name)).toEqual(["Formal"]);
  }
});
