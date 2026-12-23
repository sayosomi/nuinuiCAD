import { expect, it } from "vitest";
import { compileDslDocument, parseDslSnapshot, queryDslReferenceSpellingEdits } from "@nuinuicad/nui-language";

const text = (p: string, l: string, pointType = "point") => [
  "nui 1", `module M(p: ${pointType}, l: line) {`, "  point P = coordinate(x:0,y:0)", "  export { P }", "}",
  "point Anchor = coordinate(x:90,y:0)", "namespace Front {", "  point Anchor = coordinate(x:7,y:2)",
  "  line Edge = segment(start:(0,0),end:(12,0))",
  `  instance Cut = M(p: ${p}, l: ${l}) // keep`, "}"
].join("\n");
const compile = (normalizedSource: string) => {
  const source = { normalizedSource, sourceRevision: 1 };
  const preparsed = parseDslSnapshot(source, true);
  const compiled = compileDslDocument(normalizedSource, {
    preparsed, assignedStatementIds: new Map(preparsed.statements.map((_, i) => [i, `m2-geometry:${i}`]))
  });
  return { compiled, query: (position: number) => queryDslReferenceSpellingEdits(source, compiled, position) };
};
const bindings = (compiled: ReturnType<typeof compile>["compiled"]) => {
  expect(compiled.diagnostics).toEqual([]);
  return compiled.moduleSemanticAnalysis?.instances[0]?.parameterBindings?.map(binding => ({
    parameterIndex: binding.parameterIndex, argumentIndex: binding.argumentIndex, state: binding.state,
    target: binding.value?.kind === "geometry" ? binding.value.reference.target : null
  }));
};
it.each([
  { name: "Anchor", label: "p", id: "m2-geometry:7", kind: "point" },
  { name: "Edge", label: "l", id: "m2-geometry:8", kind: "line" }
])("changes only the checked $kind argument path", ({ name, label, id, kind }) => {
  for (const direction of ["expand", "shorten"] as const) {
    const absolute = `::Front::${name}`;
    const old = direction === "expand" ? name : absolute;
    const replacement = direction === "expand" ? absolute : name;
    const source = label === "p" ? text(old, "Edge") : text("Anchor", old);
    const from = source.lastIndexOf(old);
    const { compiled, query } = compile(source);
    const current = bindings(compiled)!;
    expect(current).toHaveLength(2);
    expect(current[label === "p" ? 0 : 1]?.target).toMatchObject({
      kind: "sourceGeometry", statementId: id, geometryKind: kind
    });
    const edit = query(from + 1)[direction];
    expect(edit).toEqual({ from, to: from + old.length, expectedText: old, newText: replacement });
    const edited = source.slice(0, edit!.from) + edit!.newText + source.slice(edit!.to);
    expect(edited).toBe(label === "p" ? text(replacement, "Edge") : text("Anchor", replacement));
    expect(bindings(compile(edited).compiled)).toEqual(current);
  }
});
it("does not rewrite a coordinate, optional slot, or the argument label", () => {
  const coord = text("(0,0)", "Edge");
  expect(compile(coord).query(coord.lastIndexOf("(0,0)") + 1)).toEqual({});
  const optional = text("::Front::Anchor", "Edge", "point?");
  const checked = compile(optional);
  expect(checked.compiled.diagnostics).toEqual([]);
  expect(checked.query(optional.lastIndexOf("::Front::Anchor") + 3)).toEqual({});
  const explicit = text("Anchor", "Edge");
  expect(compile(explicit).query(explicit.lastIndexOf("p: Anchor"))).toEqual({});
});

it("does not turn a compact argument colon into a triple-colon token", () => {
  const source = text("Anchor", "Edge").replace("p: Anchor", "p:Anchor");
  const { compiled, query } = compile(source);
  expect(compiled.diagnostics).toEqual([]);
  expect(query(source.lastIndexOf("Anchor") + 1)).toEqual({});
  expect(compile(source.replace("p:Anchor", "p:::Front::Anchor")).compiled.diagnostics)
    .toEqual(expect.arrayContaining([expect.objectContaining({ severity: "error" })]));
});

it.each([
  { name: "Anchor", label: "p", id: "m2-geometry:5", kind: "point" },
  { name: "Edge", label: "l", id: "m2-geometry:6", kind: "line" }
])("preserves the exact root supplied $kind and the neighboring argument", ({ name, label, id, kind }) => {
  const fixture = (path: string) => [
    "nui 1", "module M(p: point, l: line) {", "  point P = coordinate(x: 0, y: 0)", "  export { P }", "}",
    "point Anchor = coordinate(x: 7, y: 2)", "line Edge = segment(start: (0, 0), end: (12, 0))",
    `instance Cut = M(p: ${label === "p" ? path : "Anchor"}, l: ${label === "l" ? path : "Edge"}) // keep`
  ].join("\n");
  for (const direction of ["expand", "shorten"] as const) {
    const old = direction === "expand" ? name : `::${name}`;
    const replacement = direction === "expand" ? `::${name}` : name;
    const source = fixture(old);
    const from = source.lastIndexOf(old);
    const { compiled, query } = compile(source);
    const initial = bindings(compiled);
    expect(initial?.[label === "p" ? 0 : 1]?.target).toMatchObject({
      kind: "sourceGeometry", statementId: id, geometryKind: kind, stagePath: ["final"]
    });
    expect(bindings(compile(fixture(replacement)).compiled)).toEqual(initial);
    const edit = query(from + 1)[direction];
    expect(edit).toEqual({ from, to: from + old.length, expectedText: old, newText: replacement });
    expect(source.slice(0, edit!.from) + edit!.newText + source.slice(edit!.to)).toBe(fixture(replacement));
  }
});
