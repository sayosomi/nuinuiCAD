import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const text = (form: string, binder = "i") => [
  "nui 1", "const width: number = 7", `for ${binder} in range(min:0,max:2,step:1) {`,
  `  const chosen: number = ${form} // keep`,
  "  point Probe = coordinate(x:chosen,y:0)", "}"
].join("\n");

const compile = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `c-for:${i}`]))
  });
  return { compiled, query: (position: number) => queryDslReferenceSpellingEdits(source, compiled, position) };
};

it.each([
  ["width", "expand", "::width"],
  ["::width", "shorten", "width"]
] as const)("keeps the exact root const and statement-for scope: %s", (form, direction, newText) => {
  const source = text(form);
  const from = source.lastIndexOf(form);
  const { compiled, query } = compile(source);
  const edit = query(from + 1)[direction];
  expect(edit).toEqual({ from, to: from + form.length, expectedText: form, newText });
  const after = source.slice(0, edit!.from) + edit!.newText + source.slice(edit!.to);
  expect(after).toBe(text(newText));
  for (const checked of [compiled, compile(after).compiled]) {
    expect(checked.diagnostics).toEqual([]);
    const semantic = checked.moduleSemanticAnalysis ?? checked.sourceSemanticAnalysis;
    expect(checked.bindingVersions?.versionsById.get("c-for:3")).toMatchObject({
      scopeId: "for:c-for:2", initializer: { kind: "reference", bindingId: "binding:c-for:1" }
    });
    expect(semantic?.rootScalarExpressionsByStatementId.get("c-for:3")?.expression.references)
      .toMatchObject([{ target: { kind: "documentBinding", statementId: "c-for:1" } }]);
  }
});

it("cannot rewrite through the same-name iteration variable", () => {
  const qualified = text("::width", "width");
  const bare = text("width", "width");
  const outer = compile(qualified);
  const local = compile(bare);
  expect(outer.compiled.diagnostics).toEqual([]);
  expect(local.compiled.diagnostics).toEqual([]);
  expect(outer.compiled.bindingVersions?.versionsById.get("c-for:3")?.initializer)
    .toMatchObject({ kind: "reference", bindingId: "binding:c-for:1" });
  expect(local.compiled.bindingVersions?.versionsById.get("c-for:3")?.initializer)
    .not.toMatchObject({ kind: "reference", bindingId: "binding:c-for:1" });
  expect(outer.query(qualified.lastIndexOf("::width") + 2)).toEqual({});
  expect(local.query(bare.lastIndexOf("width") + 2)).toEqual({});
});

const collectionText = (form: string, binder = "i") => text(form, binder).replace(
  `for ${binder} in range(min:0,max:2,step:1)`,
  `const items: number[] = [1, 2]\nfor ${binder} in items`
);

it.each([
  ["width", "expand", "::width"], ["::width", "shorten", "width"]
] as const)("keeps the outer immutable const in a collection for body: %s", (form, direction, replacement) => {
  const source = collectionText(form);
  const { compiled, query } = compile(source);
  const from = source.lastIndexOf(form);
  const edit = query(from + 2)[direction];
  expect(edit).toEqual({ from, to: from + form.length, expectedText: form, newText: replacement });
  const after = source.slice(0, edit!.from) + edit!.newText + source.slice(edit!.to);
  expect(after).toBe(collectionText(replacement));
  for (const candidate of [compiled, compile(after).compiled]) {
    expect(candidate.diagnostics).toEqual([]);
    expect(candidate.sourceElementsByStatementIndex.get(3)).toMatchObject({
      iterationSourceValueId: "c-for:2", variableName: "i", iterationElementValueType: { kind: "number" }
    });
    expect(candidate.bindingVersions?.versionsById.get("c-for:4")).toMatchObject({
      scopeId: "for:c-for:3", initializer: { kind: "reference", bindingId: "binding:c-for:1" }
    });
  }
});

it("keeps an outer name qualified when a collection iteration binder has that name", () => {
  const source = collectionText("::width", "width");
  const { compiled, query } = compile(source);
  expect(compiled.diagnostics).toEqual([]);
  expect(compiled.bindingVersions?.versionsById.get("c-for:4")?.initializer)
    .toMatchObject({ kind: "reference", bindingId: "binding:c-for:1" });
  expect(query(source.lastIndexOf("::width") + 2)).toEqual({});
});
