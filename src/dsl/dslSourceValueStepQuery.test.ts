import { describe, expect, it } from "vitest";
import { compileDslDocument, createModuleRuntimeContext } from "@nuinuicad/nui-language";
import {
  analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost,
  moduleDeclarationContributor, savedSourceFingerprintFromHost
} from "@nuinuicad/nui-language/workspace";
import { parseDslSnapshot } from "@nuinuicad/nui-language";
import { queryDslSourceValueStep, queryDslSourceValueStepIntent } from "@nuinuicad/nui-language";

const compile = (source: string, revision = 1) => {
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: revision });
  return compileDslDocument(source, {
    preparsed: parsed,
    assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `source-step:${index}`]))
  });
};

const query = (
  source: string,
  token: string,
  direction: 1 | -1 = 1,
  selection: "caret" | "after" | "exact" | "partial" = "caret",
  occurrence = 0,
  revision = 1
) => {
  let start = -1;
  let from = 0;
  for (let index = 0; index <= occurrence; index += 1) {
    start = source.indexOf(token, from);
    from = start + 1;
  }
  expect(start).toBeGreaterThanOrEqual(0);
  const span = selection === "after"
    ? { start: start + token.length, end: start + token.length }
    : selection === "exact"
      ? { start, end: start + token.length }
      : selection === "partial"
        ? { start, end: start + Math.max(1, token.length - 1) }
        : { start, end: start };
  return queryDslSourceValueStep({
    source: { normalizedSource: source, sourceRevision: revision },
    semantic: { sourceRevision: revision, compiled: compile(source, revision) },
    selections: [span],
    direction
  });
};

describe("DSL Source Value Step query", () => {
  it("steps exact element literals in single- and multi-line statements", () => {
    const single = ["nui 1", "point A = coordinate(x: 1.5, y: 0)"].join("\n");
    expect(query(single, "1.5")).toMatchObject({
      edit: { expectedText: "1.5", newText: "2.5" }
    });

    const multiline = [
      "nui 1",
      "point A = coordinate(",
      "  x: 1 + 2,",
      "  y: 0",
      ")"
    ].join("\n");
    const plan = query(multiline, "2");
    expect(plan).toMatchObject({ edit: { expectedText: "2", newText: "3" } });
    expect(plan?.edit.from).toBe(multiline.indexOf("2"));
  });

  it("steps typed declaration values through compiler binding identity", () => {
    const source = [
      "nui 1",
      "const count: number(step: 0.5) = 1.50",
      "const flag: boolean = true",
      "const side: choice(right, left) = @right",
      "const later: number(step: 0.5) = 2.00"
    ].join("\n");
    expect(query(source, "1.50")).toMatchObject({ edit: { newText: "2" } });
    expect(query(source, "true")).toMatchObject({ edit: { newText: "false" } });
    const choiceStart = source.indexOf("@right");
    expect(query(source, "@right")).toMatchObject({
      edit: {
        from: choiceStart,
        to: choiceStart + "@right".length,
        expectedText: "@right",
        newText: "@left"
      },
      selection: { start: choiceStart, end: choiceStart + "@left".length }
    });
    expect(query(source, "2.00")).toMatchObject({ edit: { newText: "2.5" } });
  });

  it("does not treat an ordinary bare reference matching a choice option as a literal", () => {
    const source = [
      "nui 1",
      "const right: choice(right, left) = @right",
      "const current: choice(right, left) = right"
    ].join("\n");

    expect(query(source, "right", 1, "caret", 4)).toBeNull();
  });

  it("steps only current split style tokens and leaves fixed colors non-steppable", () => {
    const source = [
      "nui 1",
      "style Guide {",
      "  ",
      "  width: 1.5px,",
      "  lineType: solid,",
      "  color: foreground",
      "}",
      "style Fixed {",
      "  color: #336699,",
      "}"
    ].join("\n");
    expect(query(source, "1.5")).toMatchObject({ edit: { expectedText: "1.5", newText: "1.6" } });
    expect(query(source, "solid", -1)).toMatchObject({ edit: { newText: "dotted" } });
    expect(query(source, "foreground", -1)).toMatchObject({ edit: { newText: "error" } });
    expect(query(source, "#336699")).toBeNull();
    const unit = source.indexOf("px") + 1;
    expect(queryDslSourceValueStep({
      source: { normalizedSource: source, sourceRevision: 1 },
      semantic: { sourceRevision: 1, compiled: compile(source) },
      selections: [{ start: unit, end: unit }],
      direction: 1
    })).toBeNull();
  });

  it("accepts an after-value caret or exact selection and rejects partial or multiple selections", () => {
    const source = ["nui 1", "const flag: boolean = true"].join("\n");
    expect(query(source, "true", 1, "after")).toMatchObject({ edit: { newText: "false" } });
    expect(query(source, "true", 1, "exact")).toMatchObject({ edit: { newText: "false" } });
    expect(query(source, "true", 1, "partial")).toBeNull();
    const position = source.indexOf("true");
    expect(queryDslSourceValueStep({
      source: { normalizedSource: source, sourceRevision: 1 },
      semantic: { sourceRevision: 1, compiled: compile(source) },
      selections: [{ start: position, end: position }, { start: position, end: position }],
      direction: 1
    })).toBeNull();
  });

  it("fails closed for stale semantics but not for an unrelated current diagnostic", () => {
    const source = [
      "nui 1",
      "style Guide {",
      "  lineType: solid",
      "}",
      "point Broken = coordinate(x: nope, y: 0)"
    ].join("\n");
    expect(query(source, "solid")).toMatchObject({ edit: { newText: "dashed" } });
    const position = source.indexOf("solid");
    expect(queryDslSourceValueStep({
      source: { normalizedSource: source, sourceRevision: 2 },
      semantic: { sourceRevision: 1, compiled: compile(source, 1) },
      selections: [{ start: position, end: position }],
      direction: 1
    })).toBeNull();

    const elementSource = [
      "nui 1",
      "point A = coordinate(x: 1, y: 0)",
      "point Broken = coordinate(x: nope, y: 0)"
    ].join("\n");
    expect(query(elementSource, "1", 1, "caret", 1)).toMatchObject({ edit: { newText: "2" } });
  });
});

describe("#1830 Source Value Step intent", () => {
  it.each([false, true])("does not infer metadata absence before resolving the definition graph (explicit=%s)", async explicit => {
    const annotation = explicit ? "number(step: 0.1)" : "number";
    const source = [
      "nui 1",
      'import "./lib.nui" as lib',
      "const Plain: number = 33",
      "instance Item = lib::M(width: 41)",
      "const S: lib::R = lib::R(width: 42)",
      "record Outer(nested: lib::R)",
      "const Wrapped: Outer = Outer(nested: lib::R(width: 43))"
    ].join("\n");
    const dependency = `nui 1\nexport module M(width: ${annotation}) {\n}\nexport record R(width: ${annotation})`;
    const rootDocumentId = documentIdFromHost("file:///value-step/root.nui");
    const graph = await buildMultiDocumentImportGraph({
      root: { kind: "root-current", documentId: rootDocumentId, normalizedSource: source, sourceRevision: 1 },
      loader: { async loadSavedDependency() {
        return { status: "loaded", snapshot: { kind: "dependency-saved", documentId: documentIdFromHost("file:///value-step/lib.nui"),
          savedSourceFingerprint: savedSourceFingerprintFromHost("value-step-graph"), normalizedSource: dependency } };
      } },
      declarationContributors: [moduleDeclarationContributor]
    });
    expect(graph.valid).toBe(true);
    const node = graph.nodes.get(rootDocumentId)!;
    const compiled = compileDslDocument(source, {
      preparsed: node.artifact.parsed, sourceRevision: 1, assignedStatementIds: node.artifact.statementIdByStatementIndex,
      moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph))
    });
    expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    const at = (token: string, current: ReturnType<typeof compile>) => {
      const start = source.indexOf(token);
      return queryDslSourceValueStepIntent({
        source: { normalizedSource: source, sourceRevision: 1 },
        semantic: { sourceRevision: 1, compiled: current },
        selections: [{ start, end: start }], direction: 1
      });
    };
    const standalone = compile(source);
    expect(at("33", standalone).kind).toBe("native");
    expect(at("41", standalone)).toEqual({ kind: "none", needsGraph: true });
    expect(at("42", standalone)).toEqual({ kind: "none", needsGraph: true });
    expect(at("43", standalone)).toEqual({ kind: "none", needsGraph: true });
    expect(at("41", compiled).kind).toBe(explicit ? "noop" : "native");
    expect(at("42", compiled).kind).toBe(explicit ? "noop" : "native");
    expect(at("43", compiled).kind).toBe(explicit ? "noop" : "native");
  });

  const matrix = [
    { lines: ["module M() {", '  text L = label(text: "Size + 42 + cm", size: 11, steps: [fontSize: 0.1])', "}"], token: "42", kind: "none" },
    { lines: ["module M() {", '  text L = label(text: "Size + 42 + cm", size: 11, steps: [fontSize: 0.1])', "}"], token: "11", kind: "noop" },
    { lines: ["module M() {", '  text L = label(text: "Size + 42 + cm", size: 11)', "}"], token: "42", kind: "none" },
    { lines: ["module M() {", '  text L = label(text: "Size + 42 + cm", size: 11)', "}"], token: "11", kind: "native" },
    { lines: ["const N: number? = 42"], token: "42", kind: "native" },
    { lines: ["record R(width: number?)", "const N: R = R(width: 42)"], token: "42", kind: "native" },
    { lines: ["module M(width: number?) {", "}", "instance N = M(width: 42)"], token: "42", kind: "native" },
    { lines: ["record R(width: number)", "record S(r: R)", "const N: S = S(r: R(width: 42))"], token: "42", kind: "native" },
    { lines: ["record R(width: number(step: 0.1))", "record S(r: R)", "const N: S = S(r: R(width: 42))"], token: "42", kind: "noop" },
    { lines: ["module M() {", "  point P = coordinate(x: 41, y: 42, steps: [x: 0.1])", "}"], token: "42", kind: "native" },
    { lines: ["module M() {", "  point P = coordinate(x: 41, y: 42, steps: [x: 0.1])", "}"], token: "41", kind: "noop" },
    { lines: ["const N: boolean = true"], token: "true", kind: "edit", replacement: "false" },
    { lines: ["const N: choice(left, right) = @left"], token: "@left", kind: "edit", replacement: "@right" },
    { lines: ["const N: number = 4.25"], token: "4.25", kind: "native" },
    { lines: ["const N: number(max: 4) = 4"], token: "= 4", offset: 2, kind: "noop" },
    { lines: ["const N: number(step: 0.1) = 4"], token: "= 4", offset: 2, kind: "edit", replacement: "4.1" },
    { lines: ["const N: number(step: 0.1) = 4"], token: "0.1", kind: "none" },
    { lines: ["const N: number = 2 // 42"], token: "42", kind: "none" },
    { lines: ['const N: string = "42"'], token: "42", kind: "none" },
    { lines: ["point P = coordinate(x: 4, y: -2, steps: [x: 0.1])"], token: "x: 4", offset: 3, kind: "edit", replacement: "4.1" },
    { lines: ["point P = coordinate(x: 4, y: -2, steps: [x: 0.1])"], token: "-2", kind: "native" },
    { lines: ["point P = coordinate(x: 4, y: -2, steps: [x: 0.1])"], token: "0.1", kind: "none" },
    { lines: ["style S {", "  width: 1.5px,", "}"], token: "1.5", kind: "native" },
    { lines: ["style S {", "  color: #336699,", "}"], token: "336699", kind: "none" },
    { lines: ["record R(width: number)", "const V: R = R(width: 42)"], token: "42", kind: "native" },
    { lines: ["record R(width: number(step: 0.1))", "const V: R = R(width: 42)"], token: "42", kind: "noop" },
    { lines: ["module M(width: number) {", "  const N: number = 17", "}", "instance V = M(width: 42)"], token: "42", kind: "native" },
    { lines: ["module M(width: number(step: 0.1)) {", "}", "instance V = M(width: 42)"], token: "42", kind: "noop" },
    { lines: ["for i in range(min: 0, max: 15, step: 1) {", "}"], token: "15", kind: "native" },
    { lines: ["for i in range(min: 0, max: 2, step: 1) carry carryValue: number = 21 {", "  next carryValue = 22", "}"], token: "21", kind: "native" },
    { lines: ["for i in range(min: 0, max: 2, step: 1) carry carryValue: number = 21 {", "  next carryValue = 22", "}"], token: "22", kind: "native" },
    { lines: ["group G {", "}", "layout L(scale: 2.4) {", "  place G(at: (7, 8), scale: 3.2)", "}", "svg V(layout: L, layers: [default], margin: 18)", "print P(layout: L, layers: [default], paper: a4, orientation: portrait, overlap: 19)"], token: "2.4", kind: "native" },
    { lines: ["group G {", "}", "layout L {", "  place G(at: (7, 8), scale: 3.2)", "}"], token: "7", kind: "native" },
    { lines: ["group G {", "}", "layout L {", "  place G(at: (7, 8))", "}", "svg V(layout: L, layers: [default], margin: 18)"], token: "18", kind: "native" }
  ];
  it.each(matrix)("classifies $token as $kind in $lines", ({ lines, token, offset = 0, kind, replacement }) => {
    const source = ["nui 1", ...lines].join("\n");
    const compiled = compile(source);
    expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    const start = source.indexOf(token) + offset;
    const intent = queryDslSourceValueStepIntent({
      source: { normalizedSource: source, sourceRevision: 1 },
      semantic: { sourceRevision: 1, compiled }, selections: [{ start, end: start }], direction: 1
    });
    expect(intent.kind).toBe(kind);
    if (replacement) expect(intent).toMatchObject({ plan: { edit: { newText: replacement } } });
  });
});
