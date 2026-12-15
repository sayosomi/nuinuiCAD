import { describe, expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const fixture = (text: string) => {
  const source = { normalizedSource: ["nui 1", text].join("\n"), sourceRevision: 5 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(source.normalizedSource, { preparsed,
    assignedStatementIds: new Map(preparsed.statements.map((_, index) => [index, `typed-spelling:${index}`])) });
  return { source, compiled };
};

const use = (text: string, name: string) => {
  const { source, compiled } = fixture(text);
  const from = source.normalizedSource.lastIndexOf(name);
  expect(from).toBeGreaterThan(0);
  const edit = queryDslReferenceSpellingEdits(source, compiled, from + 1);
  return { source, compiled, from, edit, caret: from + 1 };
};

describe("typed reference spelling: declaration initializer", () => {
  it.each([
    ["::Section::width", "shorten", "width"],
    ["width", "expand", "::Section::width"]
  ] as const)("rewrites only %s and preserves the authored binding/version", (name, direction, replacement) => {
    const text = ["group Section {", "  const width: number = 7", `  const sample: number = sqrt(${name}) + 1`, "}"].join("\n");
    const { compiled, from, edit } = use(text, name);
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    expect(edit[direction]).toEqual({ from, to: from + name.length, expectedText: name, newText: replacement });
    const changed = fixture(text.replace(`sqrt(${name})`, `sqrt(${replacement})`)).compiled;
    for (const candidate of [compiled, changed]) {
      expect(candidate.diagnostics.filter(d => d.severity === "error")).toEqual([]);
      const semantic = candidate.moduleSemanticAnalysis ?? candidate.sourceSemanticAnalysis;
      expect(semantic?.rootScalarExpressionsByStatementId.get("typed-spelling:3")?.expression.references).toMatchObject([
        { target: { kind: "documentBinding", statementId: "typed-spelling:2", bindingId: "binding:typed-spelling:2" } }
      ]);
      expect(candidate.bindingVersions?.versionIdsByBindingId.get("binding:typed-spelling:2")).toEqual(["typed-spelling:2"]);
    }
  });

  it("never shortens to the distinct same-value const in the inner Group", () => {
    const { edit, compiled } = use([
      "const width: number = 7", "group Section {", "  const width: number = 7",
      "  const sample: number = ::width + 1", "}"
    ].join("\n"), "::width");
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    expect(edit).toEqual({});
  });

  it("permits a Group-qualified suffix but not a colliding bare name", () => {
    const { edit } = use([
      "group Section {", "  const width: number = 7", "}", "group Inner {", "  const width: number = 7",
      "  const sample: number = ::Section::width + 1", "}"
    ].join("\n"), "::Section::width");
    expect(edit.shorten?.newText).toBe("Section::width");
  });

  it("does not choose a nearer Module instance sharing the rooted Group name", () => {
    const { edit, compiled } = use([
      "group Section {", "  const metric: number = 7", "}",
      "module Maker() {", "  const metric: number = 99", "  export { metric }", "}",
      "group Inner {", "  instance Section = Maker()", "  const sample: number = ::Section::metric", "}"
    ].join("\n"), "::Section::metric");
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    expect(edit).toEqual({});
  });

  it("refuses stale source, compiler identity disagreement and a poisoned owner", () => {
    const { source, compiled, caret } = use("const width: number = 7\nconst sample: number = ::width", "::width");
    expect(queryDslReferenceSpellingEdits(source, compiled, caret).shorten?.newText).toBe("width");
    expect(queryDslReferenceSpellingEdits({ ...source, sourceRevision: 6 }, compiled, caret)).toEqual({});
    const graph = compiled.bindingVersions!;
    const versions = new Map(graph.versionsById);
    const owner = versions.get("typed-spelling:2")!;
    versions.set(owner.id, { ...owner, initialState: { kind: "poisoned", reason: "invalid-declaration" } });
    expect(queryDslReferenceSpellingEdits(source, { ...compiled, bindingVersions: { ...graph, versionsById: versions } }, caret)).toEqual({});
    versions.set(owner.id, { ...owner, initializer: owner.initializer?.kind === "reference"
      ? { ...owner.initializer, bindingId: owner.bindingId } : undefined });
    expect(queryDslReferenceSpellingEdits(source, { ...compiled, bindingVersions: { ...graph, versionsById: versions } }, caret)).toEqual({});
  });

  it("uses exact named fallback buckets rather than enumerating the catalog", () => {
    const { source, compiled, caret } = use("const width: number = 7\nconst sample: number = ::width", "::width");
    const analysis = compiled.bindingAnalysis!;
    const catalog = analysis.catalog;
    const bounded = { ...catalog, sourceNamespaceBindingResolver: undefined, get bindings(): never {
      throw new Error("single candidate walked global bindings");
    } };
    expect(queryDslReferenceSpellingEdits(source, { ...compiled, bindingAnalysis: { ...analysis, catalog: bounded } }, caret)
      .shorten?.newText).toBe("width");
  });

  it("does not let optional-arm binders capture a rooted scalar", () => {
    const text = "const width: number = 7\nconst maybe: number? = 1\nconst sample: number = match maybe { none => ::width some width => ::width + width }";
    const { source, compiled, edit, from } = use(text, "::width");
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    expect(edit).toEqual({});
    const first = source.normalizedSource.indexOf("::width");
    expect(queryDslReferenceSpellingEdits(source, compiled, first + 1).shorten?.newText).toBe("width");
    expect(queryDslReferenceSpellingEdits(source, compiled, from + "::width + ".length + 1)).toEqual({});
  });
});
