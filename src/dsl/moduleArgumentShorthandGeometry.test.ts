import { describe, expect, it } from "vitest";
import { compileDslDocument } from "@nuinuicad/nui-language";
import { queryDslDefinition } from "@nuinuicad/nui-language";
import { parseDslSnapshot } from "@nuinuicad/nui-language";
import { planDslRenameEditsResult } from "@nuinuicad/nui-language";

const source = [
  "nui 1",
  "point base = coordinate(x: 0, y: 0)",
  "module Marker(base: point) {",
  "  point P = coordinate(x: base#x, y: base#y)",
  "  export { P: P }",
  "}",
  "instance marker = Marker(base)"
].join("\n");

const compile = () => {
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 0 }, true);
  return compileDslDocument(source, {
    preparsed: parsed,
    stagedRootScalarReferenceRoles: true,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `statement:geometry:${index}`]))
  });
};

const snapshot = (compiled: ReturnType<typeof compile>) => ({
  source: { normalizedSource: source, sourceRevision: 0 },
  semantic: { sourceRevision: 0, sourceText: source, compiled }
});

const applyEdits = (text: string, edits: readonly { from: number; to: number; newText: string }[]) =>
  [...edits]
    .sort((left, right) => right.from - left.from || right.to - left.to)
    .reduce((result, edit) => `${result.slice(0, edit.from)}${edit.newText}${result.slice(edit.to)}`, text);

describe("geometry Module same-name argument shorthand", () => {
  it("uses the geometry caller value as the Definition target", () => {
    const compiled = compile();
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const shorthand = source.indexOf("base", source.indexOf("instance marker"));
    const declaration = source.indexOf("base", source.indexOf("point base"));
    const result = queryDslDefinition({ ...snapshot(compiled), position: shorthand + 1 });
    expect(result?.declarationRange).toEqual({ from: declaration, to: declaration + "base".length });
  });

  it("expands shorthand when the caller geometry is renamed", () => {
    const compiled = compile();
    const declaration = source.indexOf("base", source.indexOf("point base"));
    const result = planDslRenameEditsResult(snapshot(compiled), declaration + 1, "origin");
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    const renamed = applyEdits(source, result.plan.edits);
    expect(renamed).toContain("point origin = coordinate");
    expect(renamed).toContain("Marker(base: origin)");
  });
});
