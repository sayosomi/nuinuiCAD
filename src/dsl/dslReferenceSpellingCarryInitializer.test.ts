import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const text = (init: string, next: string) => [
  "nui 1", "const Seed: number = 90", "namespace Band {", "  const Seed: number = 7",
  `  for i in range(min:0,max:2,step:1) carry total: number = ${init} {`,
  `    next total = ${next}`, "  }", "  point Probe = coordinate(x:total,y:0)", "}"
].join("\n");

const compile = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `c-in:${i}`]))
  });
  return { compiled, query: (position: number) => queryDslReferenceSpellingEdits(source, compiled, position) };
};

it.each(["initializer", "nextExpression"] as const)("preserves the exact %s source and immutable carry owner", role => {
  for (const [name, direction, newText] of [
    ["Seed", "expand", "::Band::Seed"], ["::Band::Seed", "shorten", "Seed"],
  ] as const) {
    const source = role === "initializer" ? text(name, "total + 1") : text("0", name);
    const from = source.lastIndexOf(name);
    const { compiled, query } = compile(source);
    expect(compiled.diagnostics).toEqual([]);
    const plan = compiled.bindingVersions?.immutableForGroups?.get("c-in:4");
    expect(plan?.carries[0]).toMatchObject({
      bindingId: "binding:c-in:4:carry:0:total", nextBindingId: "binding:next:c-in:4:5",
      [role]: { kind: "reference", bindingId: "binding:c-in:3" }
    });
    const edit = query(from + 1)[direction];
    expect(edit).toEqual({ from, to: from + name.length, expectedText: name, newText });
    const changed = source.slice(0, edit!.from) + edit!.newText + source.slice(edit!.to);
    expect(changed).toBe(role === "initializer" ? text(newText, "total + 1") : text("0", newText));
  }
});

it("does not treat the incoming carry itself as an outer const", () => {
  const source = text("Seed", "total");
  const { compiled, query } = compile(source);
  expect(compiled.diagnostics).toEqual([]);
  expect(compiled.bindingVersions?.immutableForGroups?.get("c-in:4")?.carries[0]?.nextExpression)
    .toMatchObject({ kind: "reference", bindingId: "binding:c-in:4:carry:0:total" });
  expect(query(source.indexOf("= total\n") + 3)).toEqual({});
});

it.each(["initializer", "nextExpression"] as const)("preserves %s of a numeric collection loop", role => {
  for (const [name, direction, newText] of [
    ["Seed", "expand", "::Band::Seed"], ["::Band::Seed", "shorten", "Seed"]
  ] as const) {
    const fixture = (spelling: string) => text(
      role === "initializer" ? spelling : "0", role === "nextExpression" ? spelling : "total + i"
    ).replace(
      "  for i in range(min:0,max:2,step:1)", "  const items: number[] = [1, 2, 3]\n  for i in items"
    );
    const input = fixture(name);
    const { compiled, query } = compile(input);
    const from = input.lastIndexOf(name);
    const edit = query(from + 2)[direction];
    expect(edit).toEqual({ from, to: from + name.length, expectedText: name, newText });
    const output = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
    expect(output).toBe(fixture(newText));
    for (const candidate of [compiled, compile(output).compiled]) {
      expect(candidate.diagnostics).toEqual([]);
      expect(candidate.bindingVersions?.immutableForGroups?.get("c-in:5")?.carries[0]).toMatchObject({
        bindingId: "binding:c-in:5:carry:0:total", nextBindingId: "binding:next:c-in:5:6",
        [role]: { kind: "reference", bindingId: "binding:c-in:3" }
      });
      expect(candidate.sourceElementsByStatementIndex.get(5)).toMatchObject({
        iterationSource: "items", iterationSourceValueId: "c-in:4", iterationElementValueType: { kind: "number" }
      });
    }
  }
});
