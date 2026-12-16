import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const fixture = (receiver: string, access: string) => [
  "nui 1", "module Provider(items: number[]) {", "  const ordinary: number[] = items",
  "  export { Reads: ordinary }", "}", "instance A = Provider(items: [3, 20, 9])",
  "instance Decoy = Provider(items: [8])", `const Read: number = ${receiver}.Reads${access} // keep`,
  "point Mark = coordinate(x: Read, y: 0)"
].join("\n");

const compile = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `public-collection:${i}`]))
  });
  return { compiled, query: (caret: number) => queryDslReferenceSpellingEdits(source, compiled, caret) };
};

it.each([".length", "[1]"] as const)("preserves the exact instance and public collection behind %s", access => {
  for (const [receiver, direction, replacement] of [
    ["A", "expand", "::A"], ["::A", "shorten", "A"]
  ] as const) {
    const input = fixture(receiver, access);
    const from = input.lastIndexOf(`${receiver}.Reads`);
    const { compiled, query } = compile(input);
    const edit = query(from)[direction];
    expect(edit).toEqual({ from, to: from + receiver.length, expectedText: receiver, newText: replacement });
    expect(query(from + receiver.length + 2)).toEqual({});
    expect(query(input.lastIndexOf(access) + 1)).toEqual({});
    const after = input.slice(0, edit!.from) + edit!.newText + input.slice(edit!.to);
    expect(after).toBe(fixture(replacement, access));
    for (const checked of [compiled, compile(after).compiled]) {
      expect(checked.diagnostics).toEqual([]);
      const semantic = checked.moduleSemanticAnalysis?.rootScalarExpressionsByStatementId.get("public-collection:7")?.expression;
      const declaration = access === "[1]" ? semantic?.references[0]?.target : semantic?.geometryProperties[0]?.target;
      expect(declaration).toMatchObject({
        instanceStatementId: "public-collection:5", exportedStatementId: "public-collection:2", exportName: "Reads"
      });
      const binding = checked.bindingVersions?.versionsById.get("public-collection:7");
      expect(binding?.kind === "declare" ? binding.initializer : undefined).toMatchObject({
        collectionValueId: "module-collection:19:public-collection:519:public-collection:2",
        ...(access === "[1]" ? { kind: "collectionIndex", index: { kind: "numberLiteral", value: 1 } }
          : { kind: "geometryProperty", property: "length", collectionLength: 3 })
      });
    }
  }
});
