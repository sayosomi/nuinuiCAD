import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const text = (name: string) => [
  "nui 1", "style Ink {", "  width: 4px,", "}", "line Edge = segment(start:(0,0),end:(10,0))",
  "namespace Band {", "  line Edge[Ink] = segment(start:(0,0),end:(10,0))",
  `  const Read: number = ${name}#style#width // preserve`, "  point Probe = coordinate(x:Read,y:0)", "}"
].join("\n");

it.each([
  ["Edge", "expand", "::Band::Edge"], ["::Band::Edge", "shorten", "Edge"]
] as const)("spells only the direct drawable receiver of effective width: %s", (name, direction, replacement) => {
  const normalizedSource = text(name);
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `n-style:${i}`]))
  });
  expect(compiled.diagnostics).toEqual([]);
  const from = normalizedSource.lastIndexOf(name);
  const edit = queryDslReferenceSpellingEdits(source, compiled, from + 1)[direction];
  expect(edit).toEqual({ from, to: from + name.length, expectedText: name, newText: replacement });
  expect(normalizedSource.slice(0, edit!.from) + edit!.newText + normalizedSource.slice(edit!.to)).toBe(text(replacement));
  expect(queryDslReferenceSpellingEdits(source, compiled, normalizedSource.lastIndexOf("width") + 1)).toEqual({});
  expect(compiled.bindingVersions?.versionsById.get("n-style:7")).toMatchObject({
    initializer: { kind: "geometryProperty", elementId: "n-style:6", property: "style.width", stagePath: ["final"] }
  });
});

it.each([
  ["Use", "expand", "::Use"], ["::Use", "shorten", "Use"],
] as const)("retains the exact public drawable and its effective Style: %s", (name, direction, replacement) => {
  const normalizedSource = [
    "nui 1", "module Maker() {", "  style Ink {", "    width: 4px,", "  }",
    "  line Body[Ink] = segment(start:(0,0),end:(10,0))", "  export { Public: Body }", "}",
    "instance Use = Maker()", `const Read: number = ${name}.Public#style#width`, "point Probe = coordinate(x:Read,y:0)"
  ].join("\n");
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `style-use:${i}`]))
  });
  expect(compiled.diagnostics).toEqual([]);
  const from = normalizedSource.lastIndexOf(name);
  const edit = queryDslReferenceSpellingEdits(source, compiled, from + 1)[direction];
  expect(edit).toEqual({ from, to: from + name.length, expectedText: name, newText: replacement });
  expect(queryDslReferenceSpellingEdits(source, compiled, normalizedSource.lastIndexOf("Public#") + 2)).toEqual({});
  const version = compiled.bindingVersions?.versionsById.get("style-use:9");
  const node = version?.kind === "declare" ? version.initializer : undefined;
  expect(node).toMatchObject({ kind: "geometryProperty", property: "style.width" });
  const owner = node?.kind === "geometryProperty" && node.elementId
    ? compiled.moduleMaterialization?.originByRuntimeElementId.get(node.elementId) : undefined;
  expect(owner).toMatchObject({ sourceStatementId: "style-use:5", instancePath: ["style-use:8"] });
});
