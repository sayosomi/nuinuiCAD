import { describe, expect, it } from "vitest";
import { compileDslDocument, createNuiLanguageSession, parseDslSnapshot } from "@nuinuicad/nui-language";

const ownerSource = [
  "nui 1",
  "line Edge = segment(start: (0, 0), end: (10, 0))",
  "module Maker() {",
  "  line Body = segment(start: (0, 0), end: (20, 0))",
  "  line Private = segment(start: (0, 1), end: (20, 1))",
  "  export { Public: Body }",
  "}",
  "instance Use = Maker()",
  "for i in range(min: 0, max: 1, step: 1) {",
  "  line Mark = segment(start: (0, i), end: (10, i))",
  "}",
  "const Alias: path = Edge"
].join("\n");

const read = (expression: string) =>
  createNuiLanguageSession(`${ownerSource}\nconst Result: number = ${expression}`, { stagedRootScalarReferenceRoles: true });

describe("#2418 effective Style editor semantics", () => {
  it.each(["Edge", "Use.Public", "Mark[1]"])("completes only the active selector for %s", receiver => {
    const line = `${receiver}#style#width`;
    const source = `${ownerSource}\nconst Result: number = ${line}`;
    const session = createNuiLanguageSession(source, { stagedRootScalarReferenceRoles: true });
    const from = source.lastIndexOf("width");
    const completion = session.completion(from + 1);
    expect(completion?.replacementRange).toEqual({ from, to: from + 5 });
    expect(completion?.candidates.map(candidate => candidate.label)).toEqual(["width"]);
  });

  it("preserves local declaration and public-slot navigation on Style receivers", () => {
    const source = `${ownerSource}\nconst Local: number = Edge#style#width\nconst FromModule: number = Use.Public#style#width`;
    const session = createNuiLanguageSession(source, { stagedRootScalarReferenceRoles: true });
    for (const [name, use, declaration] of [
      ["Edge", source.lastIndexOf("Edge#style"), source.indexOf("line Edge") + "line ".length],
      ["Public", source.lastIndexOf("Public#style"), source.indexOf("Public: Body")]
    ] as const) {
      expect(session.definition(use + 1)).toEqual({
        referenceRange: { from: use, to: use + name.length },
        declarationRange: { from: declaration, to: declaration + name.length }
      });
    }
  });

  it.each([
    "Use.Private#style#width", "Use.Unknown#style#width", "Alias#style#width",
    "Edge[1]#style#width", "Edge#style#visible", "Edge#style", "Edge#style.width", "Edge?#style#width"
  ])("rejects unsupported or unproven authored read %s", expression => {
    const source = `${ownerSource}\nconst Result: number = ${expression}`;
    const preparsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 7 }, true);
    const compiled = compileDslDocument(source, {
      preparsed, stagedRootScalarReferenceRoles: true,
      assignedStatementIds: new Map(preparsed.statements.map((_, index) => [index, `style:${index}`]))
    });
    const errors = compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error");
    expect(errors.map(diagnostic => ({ code: diagnostic.code, line: diagnostic.line }))).toEqual(
      expect.arrayContaining([expect.objectContaining({ line: source.split("\n").length })])
    );
  });

  it.each(["Use.Private", "Use.Unknown", "Alias", "Edge[1]"])("does not offer Style fields for %s", receiver => {
    const expression = `${receiver}#style#width`;
    const position = ownerSource.length + "\nconst Result: number = ".length + expression.length;
    expect(read(expression).completion(position)?.candidates.map(candidate => candidate.label) ?? []).not.toContain("width");
  });
});
