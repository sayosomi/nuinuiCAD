import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const text = (name: string, local = false) => [
  "nui 1", ...(local ? [] : ["const I: number = 0"]), "for i in range(min:0,max:1,step:1) {", "  group G {",
  "    line Mark = segment(start:(0,i),end:(10,i))", ...(local ? ["    const I: number = 0"] : []),
  `    const Read: number = Mark[${name}]#length // preserve`,
  "    point Consumer = coordinate(x:Read,y:0)", "  }", "}"
].join("\n");

const compile = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `g-index:${i}`]))
  });
  return { compiled, query: (position: number) => queryDslReferenceSpellingEdits(source, compiled, position) };
};

it.each([
  ["I", "expand", "::I"], ["::I", "shorten", "I"],
] as const)("changes only the selected immutable index reference: %s", (name, direction, replacement) => {
  const input = text(name);
  const from = input.lastIndexOf(name);
  const { compiled, query } = compile(input);
  expect(compiled.diagnostics).toEqual([]);
  const edit = query(from)[direction];
  expect(edit).toEqual({ from, to: from + name.length, expectedText: name, newText: replacement });
  expect(input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to)).toBe(text(replacement));
  for (const c of [compiled, compile(text(replacement)).compiled]) {
    expect(c.bindingVersions?.versionsById.get("g-index:5")).toMatchObject({
      initializer: {
        kind: "geometryProperty", elementName: "Mark", forGroupOccurrenceTemplateElementId: "g-index:4",
        forGroupOccurrenceIndex: { kind: "reference", bindingId: "binding:g-index:1" }, property: "length"
      }
    });
  }
  expect(query(input.lastIndexOf("length") + 1)).toEqual({});
});

it("does not treat a compound index as a direct const index", () => {
  const input = text("I + 0");
  const { compiled, query } = compile(input);
  expect(compiled.diagnostics).toEqual([]);
  expect(query(input.lastIndexOf("I +"))).toEqual({});
});

it.each([
  ["Mark", "expand", "G::Mark"], ["G::Mark", "shorten", "Mark"],
] as const)("can instead spell the template without changing the proven index: %s", (name, direction, replacement) => {
  const input = text("I").replace("Mark[I]", `${name}[I]`);
  const from = input.lastIndexOf(name);
  const { compiled, query } = compile(input);
  expect(compiled.diagnostics).toEqual([]);
  const edit = query(from + 1)[direction];
  expect(edit).toEqual({ from, to: from + name.length, expectedText: name, newText: replacement });
  expect(input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to))
    .toBe(text("I").replace("Mark[I]", `${replacement}[I]`));
});

it.each(["I", "G::I"])("refuses an index tied to a loop-local binding that lacks Rust parity: %s", name => {
  const input = text(name, true);
  const { compiled, query } = compile(input);
  expect(compiled.diagnostics).toEqual([]);
  expect(query(input.lastIndexOf(name))).toEqual({});
  expect(query(input.lastIndexOf("Mark[") + 1)).toEqual({});
});
