import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const text = (spelling: string) => [
  "nui 1", "point A = coordinate(x:0,y:0)", "point Lower = offset(from:A,dx:90,dy:0)",
  "namespace Band {", "  point Lower = offset(from:A,dx:7,dy:2)",
  `  const Read: number = ${spelling}#input#dx // keep`,
  "  point Probe = coordinate(x:Read,y:0)", "}"
].join("\n");

const compile = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `n-input:${i}`]))
  });
  return { source, compiled, query: (position: number) => queryDslReferenceSpellingEdits(source, compiled, position) };
};

it.each([
  { spelling: "Lower", direction: "expand", replacement: "::Band::Lower" },
  { spelling: "::Band::Lower", direction: "shorten", replacement: "Lower" }
] as const)("keeps the exact dx supplier and rewrites only its receiver: $direction", ({ spelling, direction, replacement }) => {
  const input = text(spelling);
  const from = input.lastIndexOf(spelling);
  const { compiled, query } = compile(input);
  const edit = query(from + 1)[direction];
  expect(edit).toEqual({ from, to: from + spelling.length, expectedText: spelling, newText: replacement });
  expect(query(from + spelling.length + "#input#d".length)).toEqual({});
  const changed = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
  expect(changed).toBe(text(replacement));
  for (const candidate of [compiled, compile(changed).compiled]) {
    expect(candidate.diagnostics).toEqual([]);
    expect(candidate.bindingVersions?.versionsById.get("n-input:5")?.initializer).toMatchObject({
      kind: "reference", bindingId: 'binding:numeric-construction-input:["n-input:4","dx"]'
    });
  }
});

it("does not trust the lowered binding when the exact authored producer is absent", () => {
  const input = text("::Band::Lower");
  const { compiled, source } = compile(input);
  const at = input.lastIndexOf("::Band::Lower") + 2;
  expect(queryDslReferenceSpellingEdits(source, { ...compiled, numericConstructionInputReferences: new Map() }, at))
    .toEqual({});
});

it("cannot offer a spelling against an omitted/default input", () => {
  const input = text("::Band::Lower").replace("dx:7,dy:2", "dx:7").replace("#input#dx", "#input#dy");
  const at = input.lastIndexOf("::Band::Lower") + 2;
  expect(compile(input).query(at)).toEqual({});
});

it.each([false, true])("keeps the authored Module construction input with materialized=%s", materialized => {
  const fixture = (name: string) => [
    "nui 1", "module M() {", "  namespace Band {", "    point A = coordinate(x:7,y:0)",
    "    point B = offset(from:A,dx:1,dy:0)", `    point C = offset(from:${name}#input#from,dx:2,dy:0) // keep`,
    "  }", "}", ...(materialized ? ["instance P = M()"] : [])
  ].join("\n");
  for (const [name, direction, replacement] of [
    ["B", "expand", "Band::B"], ["Band::B", "shorten", "B"]
  ] as const) {
    const input = fixture(name);
    const from = input.lastIndexOf(name);
    const { compiled, query } = compile(input);
    const edit = query(from + 1)[direction];
    expect(edit).toEqual({ from, to: from + name.length, expectedText: name, newText: replacement });
    expect(query(input.lastIndexOf("#from") + 2)).toEqual({});
    const after = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
    expect(after).toBe(fixture(replacement));
    for (const candidate of [compiled, compile(after).compiled]) {
      expect(candidate.diagnostics).toEqual([]);
      expect(candidate.moduleSemanticAnalysis?.definitionsByStatementId.get("n-input:1")?.bodyStatements
        .find(row => row.statementIndex === 5)?.geometryReferences[0]).toMatchObject({
        parameterKey: "fromPoint", reference: { target: {
          kind: "constructionInput", ownerStatementId: "n-input:4", argument: "from", parameterKey: "fromPoint",
          sourceTarget: { kind: "sourceGeometry", statementId: "n-input:3", stagePath: ["final"] }
        } }
      });
    }
  }
});

it.each([false, true])("keeps the exact Module numeric input slot with materialized=%s", materialized => {
  const fixture = (name: string) => [
    "nui 1", "module M() {", "  namespace Band {", "    point A = coordinate(x:7,y:0)",
    "    point B = offset(from:A,dx:1,dy:0)", `    const Read: number = ${name}#input#dx // keep`,
    "    point C = coordinate(x:Read,y:0)", "  }", "}", ...(materialized ? ["instance P = M()"] : [])
  ].join("\n");
  for (const [name, direction, replacement] of [
    ["B", "expand", "Band::B"], ["Band::B", "shorten", "B"]
  ] as const) {
    const input = fixture(name);
    const from = input.lastIndexOf(name);
    const { compiled, query } = compile(input);
    const edit = query(from + 1)[direction];
    expect(edit).toEqual({ from, to: from + name.length, expectedText: name, newText: replacement });
    expect(query(input.lastIndexOf("#dx") + 2)).toEqual({});
    const after = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
    expect(after).toBe(fixture(replacement));
    for (const candidate of [compiled, compile(after).compiled]) {
      expect(candidate.diagnostics).toEqual([]);
      expect(candidate.moduleSemanticAnalysis?.definitionsByStatementId.get("n-input:1")?.bodyStatements
        .find(row => row.statementIndex === 5)?.scalarExpressions[0]?.expression.geometryProperties[0]).toMatchObject({
        property: "input.dx",
        target: { kind: "constructionInputScalarSlot", ownerStatementId: "n-input:4", parameterKey: "dx",
          statementId: 'module-numeric-input:["n-input:4","dx"]' }
      });
    }
  }
});

it.each([
  ["B", "expand", "Band::B"], ["Band::B", "shorten", "B"]
] as const)("keeps a generated owner, its literal occurrence and its input argument: %s", (name, direction, replacement) => {
  const fixture = (path: string) => [
    "nui 1", "point A = coordinate(x:7,y:0)", "for i in range(min:0,max:1,step:1) {",
    "  namespace Band {", "    point B = offset(from:A,dx:1,dy:i)",
    `    point C = offset(from:${path}[0]#input#from,dx:2,dy:0) // keep`, "  }", "}"
  ].join("\n");
  const input = fixture(name);
  const from = input.lastIndexOf(name);
  const { compiled, query } = compile(input);
  const edit = query(from + 1)[direction];
  expect(edit).toEqual({ from, to: from + name.length, expectedText: name, newText: replacement });
  expect(query(input.indexOf("[0]") + 1)).toEqual({});
  const after = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
  expect(after).toBe(fixture(replacement));
  for (const candidate of [compiled, compile(after).compiled]) {
    expect(candidate.diagnostics).toEqual([]);
    const semantic = candidate.moduleSemanticAnalysis ?? candidate.sourceSemanticAnalysis;
    expect(semantic?.rootGeometryReferencesByStatementId.get("n-input:5")?.[0]?.reference.target).toMatchObject({
      kind: "constructionInput", ownerStatementId: "n-input:4", argument: "from",
      sourceTarget: { kind: "sourceGeometry", statementId: "n-input:1", stagePath: ["final"] }
    });
    expect(candidate.geometryInputTargetsByElementId?.get("n-input:5")?.get("fromPoint")).toMatchObject({
      kind: "drawable", elementId: "n-input:1", stagePath: ["final"]
    });
  }
});
