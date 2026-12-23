import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const text = (name: string, instantiate: boolean) => [
  "nui 1", "module Outer() {", "  namespace Band {", "    const Width: number = 7",
  "    module Inner(p: number) {", "      point P = coordinate(x:p,y:0)", "      export { P }", "    }",
  `    instance Cut = Inner(p: ${name}) // preserve`, "    point Probe = offset(from: Cut.P, dx: 0, dy: 0)",
  "  }", "}", ...(instantiate ? ["instance Draw = Outer()"] : [])
].join("\n");

it.each([false, true])("preserves caller ownership and nested formal slot (instance = %s)", instantiate => {
  for (const [name, direction, replacement] of [
    ["Width", "expand", "Band::Width"], ["Band::Width", "shorten", "Width"]
  ] as const) {
    const normalizedSource = text(name, instantiate);
    const source = { normalizedSource, sourceRevision: 1 };
    const preparsed = parseDslSnapshot(source, true);
    const compiled = compileDslDocument(normalizedSource, {
      preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `m-nested:${i}`]))
    });
    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.moduleSemanticAnalysis?.instancesByStatementId.get("m-nested:8")).toMatchObject({
      callerModuleDefinitionStatementId: "m-nested:1",
      callee: { definitionStatementId: "m-nested:4" },
      parameterBindings: [{ parameterIndex: 0, argumentLabel: "p", state: "supplied", value: {
        kind: "scalar", expression: { references: [{ target: { kind: "moduleLocal", statementId: "m-nested:3" } }] }
      } }]
    });
    const from = normalizedSource.lastIndexOf(name);
    const edit = queryDslReferenceSpellingEdits(source, compiled, from + 1)[direction];
    expect(edit).toEqual({ from, to: from + name.length, expectedText: name, newText: replacement });
    expect(normalizedSource.slice(0, edit!.from) + edit!.newText + normalizedSource.slice(edit!.to))
      .toBe(text(replacement, instantiate));
  }
});

const suppliedValues = [
  ["p", "Anchor", "geometry", "m-nested-values:4"],
  ["l", "Edge", "geometry", "m-nested-values:5"],
  ["items", "Values", "collection", "m-nested-values:6"],
  ["caption", "Label", "record", "m-nested-values:7"]
] as const;

it.each(suppliedValues)("keeps the nested Module argument %s and its caller-owned %s", (selected, name, kind, id) => {
  const fixture = (path: string) => {
    const args = suppliedValues.map(([label, value]) => `${label}: ${label === selected ? path : value}`).join(", ");
    return [
      "nui 1", "record Packet(tag: number)", "module Outer() {", "  namespace Band {",
      "    point Anchor = coordinate(x:7,y:2)", "    line Edge = segment(start:(0,0),end:(12,0))",
      "    const Values: number[] = [11,42]", "    const Label: Packet = Packet(tag:3)",
      "    module Inner(p: point, l: line, items: number[], caption: Packet) {",
      "      point PointResult = offset(from:p,dx:0,dy:0)",
      "      point ValueResult = coordinate(x:l#length+items[0]+caption.tag,y:0)",
      "      export { PointResult, ValueResult }", "    }",
      `    instance Cut = Inner(${args}) // preserve`, "  }", "}"
    ].join("\n");
  };
  const compile = (normalizedSource: string) => {
    const source = { normalizedSource, sourceRevision: 1 };
    const preparsed = parseDslSnapshot(source, true);
    const compiled = compileDslDocument(normalizedSource, {
      preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `m-nested-values:${i}`]))
    });
    return { source, compiled };
  };
  for (const [path, direction, replacement] of [
    [name, "expand", `Band::${name}`], [`Band::${name}`, "shorten", name]
  ] as const) {
    const input = fixture(path);
    const { source, compiled } = compile(input);
    const from = input.lastIndexOf(path);
    const edit = queryDslReferenceSpellingEdits(source, compiled, from + 1)[direction];
    expect(edit).toEqual({ from, to: from + path.length, expectedText: path, newText: replacement });
    const changed = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
    expect(changed).toBe(fixture(replacement));
    for (const candidate of [compiled, compile(changed).compiled]) {
      expect(candidate.diagnostics).toEqual([]);
      const instance = candidate.moduleSemanticAnalysis?.instancesByStatementId.get("m-nested-values:13");
      expect(instance).toMatchObject({
        callerModuleDefinitionStatementId: "m-nested-values:2", callee: { definitionStatementId: "m-nested-values:8" }
      });
      const ordinal = suppliedValues.findIndex(([label]) => label === selected);
      const value = kind === "collection" ? { kind, targetValueId: id }
        : { kind, reference: { target: { statementId: id } } };
      expect(instance?.parameterBindings[ordinal]).toMatchObject({
        argumentIndex: ordinal, parameterIndex: ordinal, argumentLabel: selected, state: "supplied", value
      });
    }
  }
});
