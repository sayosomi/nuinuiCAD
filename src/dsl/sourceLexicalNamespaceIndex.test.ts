import { describe, expect, it } from "vitest";
import { compileDslDocument } from "@nuinuicad/nui-language";
import { buildSourceLexicalNamespaceIndex } from "@nuinuicad/nui-language";
import { resolveSourceLexicalPath } from "@nuinuicad/nui-language";
import { parseDslReferenceToken } from "@nuinuicad/nui-language";
import { parseDsl } from "@nuinuicad/nui-language";

const parseWithStableIds = (source: string) => {
  const parsed = parseDsl(source);
  const stableIds = new Map(parsed.statements.map((_, index) => [index, `stable-${index}`]));
  return { parsed, stableIds };
};

describe("source lexical namespace index", () => {
  it("#2040 resolves three same-name declarations in their separate selector contexts", () => {
    const source = [
      "nui 1",
      "style Outline {", "  width: 2px,", "}",
      "layer Outline",
      "line Outline[Outline] in Outline = segment(start: (0, 0), end: (30, 0))",
      "line Copy = segment(start: Outline#start, end: (0, -10))"
    ].join("\n");
    const { parsed, stableIds } = parseWithStableIds(source);
    const index = buildSourceLexicalNamespaceIndex(parsed.statements, stableIds);
    expect(parsed.diagnostics).toEqual([]);
    expect.soft(index.diagnostics).toEqual([]);
    expect(index.allDeclarations.filter(item => item.name === "Outline").map(item => [item.kind, item.statementId]))
      .toEqual([["style", "stable-1"], ["layer", "stable-4"], ["geometry", "stable-5"]]);
    const lineIndex = parsed.statements.findIndex(stmt => stmt.kind === "element" && stmt.name === "Outline");
    const copyIndex = parsed.statements.findIndex(stmt => stmt.kind === "element" && stmt.name === "Copy");
    expect.soft(index.styleSelectorsByStatementIndex.get(lineIndex)?.[0]?.declaration?.statementId).toBe("stable-1");
    expect.soft(index.layerMembershipsByStatementIndex.get(lineIndex)).toMatchObject({ layerIdentity: "stable-4", explicit: true });
    expect.soft(resolveSourceLexicalPath(index, copyIndex, { absolute: false, segments: ["Outline"] }))
      .toMatchObject({ kind: "resolved", declaration: { kind: "geometry", statementId: "stable-5" } });
    const compiled = compileDslDocument(source, { preparsed: parsed, assignedStatementIds: stableIds });
    expect.soft(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  });

  it("#2040 distinguishes inaccessible drawing declarations from wrong-kind and missing names", () => {
    const source = [
      "nui 1",
      "style HiddenStyle {", "  width: 2px,", "}",
      "layer HiddenLayer",
      "module M(HiddenStyle: number, HiddenLayer: number, Wrong: number) {",
      "  point Hidden[HiddenStyle] in HiddenLayer = coordinate(x: 0, y: 0)",
      "  point NotDrawing[Wrong] in Wrong = coordinate(x: 0, y: 1)",
      "  point Unknown[Missing] in Missing = coordinate(x: 0, y: 2)",
      "}"
    ].join("\n");
    const { parsed, stableIds } = parseWithStableIds(source);
    expect(parsed.diagnostics).toEqual([]);
    const diagnostics = buildSourceLexicalNamespaceIndex(parsed.statements, stableIds).diagnostics;
    const outcomes = diagnostics.map(item => [item.line, item.code, item.physicalSpan?.segments.map(span => source.slice(span.from, span.to)).join("")]);
    expect(outcomes).toEqual([
      [7, "style-reference-inaccessible", "HiddenStyle"],
      [8, "style-reference-not-style", "Wrong"],
      [9, "undefined-drawing-style", "Missing"],
      [7, "layer-membership-inaccessible", "HiddenLayer"],
      [8, "layer-membership-not-layer", "Wrong"],
      [9, "layer-membership-undefined", "Missing"]
    ]);
  });

  it("resolves exact Style declarations in lexical scope, including Group headers and forward references", () => {
    const source = [
      "nui 1", "style Guide {", "  width: 1px,", "}",
      "group Outer[Guide] {",
      "  point A[Guide] = coordinate(x: 0, y: 0)",
      "  style Guide {", "    width: 2px,", "  }",
      "  group Inner[Guide] {",
      "    style Guide {", "      width: 3px,", "    }",
      "    point B[Guide] = coordinate(x: 0, y: 1)", "  }", "}",
      "point C[Guide] = coordinate(x: 0, y: 2)"
    ].join("\n");
    const { parsed, stableIds } = parseWithStableIds(source);
    const index = buildSourceLexicalNamespaceIndex(parsed.statements, stableIds);
    expect(parsed.diagnostics).toEqual([]);
    expect(index.diagnostics).toEqual([]);
    const idsByDefinitionLine = new Map([[2, "stable-1"], [7, "stable-6"], [11, "stable-10"]]);
    expect(index.styleDeclarations.map(item => [item.statement.line, item.statementId])).toEqual([...idsByDefinitionLine]);
    expect([...index.styleSelectorsByStatementIndex].map(([statementIndex, selectors]) =>
      [parsed.statements[statementIndex]?.name, selectors[0]?.declaration?.statementId]
    )).toEqual([
      ["Outer", "stable-1"], ["A", "stable-6"], ["Inner", "stable-6"], ["B", "stable-10"], ["C", "stable-1"]
    ]);
  });

  it("ignores a non-Style shadow but keeps a closed Module boundary and caller Style", () => {
    const source = [
      "nui 1", "style Guide {", "  width: 1px,", "}",
      "namespace Outer {", "  point Guide = coordinate(x: 0, y: 0)",
      "  point A[Guide] = coordinate(x: 1, y: 0)", "}",
      "module Shape() {", "  point B[Guide] = coordinate(x: 2, y: 0)", "}",
      "instance Use[Guide] = Shape()"
    ].join("\n");
    const { parsed, stableIds } = parseWithStableIds(source);
    const index = buildSourceLexicalNamespaceIndex(parsed.statements, stableIds);
    expect(parsed.diagnostics).toEqual([]);
    expect(index.diagnostics.map(item => [item.line, item.code])).toEqual([
      [10, "style-reference-inaccessible"]
    ]);
    const pointIndex = parsed.statements.findIndex(statement => statement.name === "A");
    expect(index.styleSelectorsByStatementIndex.get(pointIndex)?.[0]?.declaration?.statementId).toBe("stable-1");
    for (const item of index.diagnostics) {
      const from = source.indexOf("[Guide]", source.split("\n").slice(0, item.line - 1).join("\n").length) + 1;
      expect(item.physicalSpan?.segments).toEqual([{ from, to: from + "Guide".length }]);
    }
    const instanceIndex = parsed.statements.findIndex(statement => statement.kind === "moduleInstance");
    expect(index.styleSelectorsByStatementIndex.get(instanceIndex)?.[0]?.declaration?.statementId).toBe("stable-1");
  });

  it("indexes module, group, geometry, and typed declarations in their enclosing lexical scopes", () => {
    const { parsed, stableIds } = parseWithStableIds(
      [
        "nui 1",
        "module M() {",
        "  point M = coordinate(x: 0, y: 0)",
        "  namespace Body {",
        "  }",
        "}",
        "const M: number = 1"
      ].join("\n")
    );
    const index = buildSourceLexicalNamespaceIndex(parsed.statements, stableIds);

    expect(index.allDeclarations.map((declaration) => declaration.kind)).toEqual([
      "moduleDefinition",
      "geometry",
      "group",
      "typedDeclaration"
    ]);
    expect(index.declarationsByScope.get("module:stable-1")?.map((declaration) => declaration.name)).toEqual([
      "M",
      "Body"
    ]);
    expect(index.allDeclarations.find((declaration) => declaration.name === "M" && declaration.kind === "geometry")?.statementId).toBe(
      "stable-2"
    );
  });

  it("reports module-related same-scope collisions without duplicating geometry or scalar owners", () => {
    const source = [
      "nui 1",
      "module M() {",
      "  point M = coordinate(x: 0, y: 0)",
      "}",
      "const M: number = 1",
      "instance M = M()"
    ].join("\n");
    const { parsed, stableIds } = parseWithStableIds(source);
    const index = buildSourceLexicalNamespaceIndex(parsed.statements, stableIds);

    expect(index.collisions).toHaveLength(2);
    expect(index.diagnostics).toHaveLength(2);
    expect(index.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: "source-namespace-collision", line: 5 }),
        expect.objectContaining({ code: "source-namespace-collision", line: 6 })
      ])
    );
  });

  it("rejects Drawing Profile syntax without registering declarations", () => {
    const source = [
      "nui 1",
      "profile Print",
      "profile Print"
    ].join("\n");
    const { parsed, stableIds } = parseWithStableIds(source);
    const index = buildSourceLexicalNamespaceIndex(parsed.statements, stableIds);

    expect(index.collisions).toHaveLength(0);
    expect(index.allDeclarations.some((declaration) => declaration.name === "Print")).toBe(false);
    expect(parsed.diagnostics.filter((diagnostic) => diagnostic.code === "unknown-dsl-keyword")).toHaveLength(2);

    const compiled = compileDslDocument(source, { preparsed: parsed, assignedStatementIds: stableIds });
    expect(compiled.document).toBeNull();
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.code === "unknown-dsl-keyword")).toHaveLength(2);
  });

  it("reports duplicate geometry declarations inside an inert module body", () => {
    const source = [
      "nui 1",
      "module M() {",
      "  point A = coordinate(x: 0, y: 0)",
      "  point A = coordinate(x: 1, y: 1)",
      "}"
    ].join("\n");
    const { parsed, stableIds } = parseWithStableIds(source);
    const compiled = compileDslDocument(source, { preparsed: parsed, assignedStatementIds: stableIds });

    expect(compiled.diagnostics).toEqual([expect.objectContaining({ code: "source-namespace-collision", line: 4 })]);
  });

  it("reports group/geometry collisions inside an inert module body", () => {
    const source = [
      "nui 1",
      "module M() {",
      "  namespace A {",
      "  }",
      "  point A = coordinate(x: 0, y: 0)",
      "}"
    ].join("\n");
    const { parsed, stableIds } = parseWithStableIds(source);
    const compiled = compileDslDocument(source, { preparsed: parsed, assignedStatementIds: stableIds });

    expect(compiled.diagnostics).toEqual([expect.objectContaining({ code: "source-namespace-collision", line: 5 })]);
  });

  it("reports duplicate typed declarations inside an inert module body", () => {
    const source = [
      "nui 1",
      "module M() {",
      "  const A: number = 1",
      "  const A: number = 2",
      "}"
    ].join("\n");
    const { parsed, stableIds } = parseWithStableIds(source);
    const compiled = compileDslDocument(source, { preparsed: parsed, assignedStatementIds: stableIds });

    expect(compiled.diagnostics).toEqual([expect.objectContaining({ code: "source-namespace-collision", line: 4 })]);
    expect(compiled.bindingAnalysis).toBeUndefined();
  });

  it("indexes anonymous conditional and for containers without treating them as named collisions", () => {
    const source = [
      "nui 1",
      "module A() {",
      "}",
      "if (true) {",
      "}",
      "for i in range(min: 0, max: 0, step: 1) {",
      "}",
      "instance A = A()"
    ].join("\n");
    const { parsed, stableIds } = parseWithStableIds(source);
    const compiled = compileDslDocument(source, { preparsed: parsed, assignedStatementIds: stableIds });

    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.code === "source-namespace-collision")).toEqual([
      expect.objectContaining({ line: 8 })
    ]);
    expect(compiled.sourceLexicalNamespace?.allDeclarations.map((declaration) => declaration.kind)).toEqual([
      "moduleDefinition",
      "moduleInstance"
    ]);
  });

  it("allows equal names in different lexical scopes and exposes the index through document compilation", () => {
    const source = [
      "nui 1",
      "module M() {",
      "  namespace G {",
      "    point X = coordinate(x: 0, y: 0)",
      "  }",
      "}",
      "namespace G {",
      "  point X = coordinate(x: 1, y: 1)",
      "}"
    ].join("\n");
    const { parsed, stableIds } = parseWithStableIds(source);
    const compiled = compileDslDocument(source, { preparsed: parsed, assignedStatementIds: stableIds });

    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.code === "source-namespace-collision")).toEqual([]);
    expect(compiled.sourceLexicalNamespace?.allDeclarations.map((declaration) => declaration.name)).toEqual([
      "M",
      "G",
      "X",
      "G",
      "X"
    ]);
    expect(compiled.statementMap?.statementIdByStatementIndex?.get(1)).toBe("stable-1");
    expect(compiled.statementMap?.statementIdByStatementIndex?.get(3)).toBe("stable-3");
    expect(compiled.statementMap?.elementIdByStatementIndex.has(3)).toBe(false);
    expect(compiled.document?.elements.map((element) => element.name)).toEqual(["G", "X"]);
  });

  it("does not add a second diagnostic to the existing CAD geometry namespace owner", () => {
    const source = [
      "nui 1",
      "namespace G {",
      "}",
      "point G = coordinate(x: 0, y: 0)"
    ].join("\n");
    const { parsed, stableIds } = parseWithStableIds(source);
    const compiled = compileDslDocument(source, { preparsed: parsed, assignedStatementIds: stableIds });

    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.message.includes("同名の要素"))).toHaveLength(1);
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.code === "source-namespace-collision")).toEqual([]);
  });

  it("keeps regular root duplicates with their existing diagnostic owners", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point A = coordinate(x: 1, y: 1)",
      "const Scalar: number = 1",
      "const Scalar: number = 2"
    ].join("\n");
    const { parsed, stableIds } = parseWithStableIds(source);
    const compiled = compileDslDocument(source, { preparsed: parsed, assignedStatementIds: stableIds });

    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.message.includes("同名の要素"))).toHaveLength(1);
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.code === "source-namespace-collision")).toEqual([]);
  });

  it("keeps module source statements out of runtime geometry and scalar analysis", () => {
    const source = [
      "nui 1",
      "module M() {",
      "  point Hidden = coordinate(x: 0, y: 0)",
      "  const hidden: number = 1",
      "}",
      "point Root = coordinate(x: 1, y: 1)"
    ].join("\n");
    const { parsed, stableIds } = parseWithStableIds(source);
    const compiled = compileDslDocument(source, { preparsed: parsed, assignedStatementIds: stableIds });

    expect(compiled.diagnostics).toEqual([]);
    expect(compiled.document?.elements.map((element) => element.name)).toEqual(["Root"]);
    expect(compiled.bindingAnalysis).toBeUndefined();
    expect(compiled.sourceLexicalNamespace?.allDeclarations.map((declaration) => declaration.name)).toEqual([
      "M",
      "Hidden",
      "hidden",
      "Root"
    ]);
  });

  it("retains source-only identities for module const and nested module statements", () => {
    const source = [
      "nui 1",
      "module Outer() {",
      "  const value: number = 1",
      "  module Inner() {",
      "  }",
      "  instance Instance = Inner()",
      "}"
    ].join("\n");
    const { parsed, stableIds } = parseWithStableIds(source);
    const compiled = compileDslDocument(source, { preparsed: parsed, assignedStatementIds: stableIds });
    const statementMap = compiled.statementMap!;
    const sourceOnlyKinds = new Set(["typedDeclaration", "moduleDefinition", "moduleInstance"]);

    for (const [statementIndex, statement] of parsed.statements.entries()) {
      if (!sourceOnlyKinds.has(statement.kind)) continue;
      expect(statementMap.statementIdByStatementIndex?.get(statementIndex)).toBe(`stable-${statementIndex}`);
      expect(statementMap.elementIdByStatementIndex.has(statementIndex)).toBe(false);
    }
  });

  it("uses one collision namespace across scalar, geometry, group, module definition, and module instance kinds", () => {
    const source = [
      "nui 1",
      "point X = coordinate(x: 0, y: 0)",
      "const X: number = 1",
      "namespace G {",
      "}",
      "point G = coordinate(x: 1, y: 1)",
      "module M() {",
      "}",
      "const M: number = 2",
      "instance I = M()",
      "point I = coordinate(x: 2, y: 2)"
    ].join("\n");
    const { parsed, stableIds } = parseWithStableIds(source);
    const index = buildSourceLexicalNamespaceIndex(parsed.statements, stableIds);
    const collisions = index.collisions.map(({ name, declarations }) => [
      name,
      declarations.map((declaration) => declaration.kind)
    ]);

    expect(collisions).toEqual(expect.arrayContaining([
      ["X", ["geometry", "typedDeclaration"]],
      ["G", ["group", "geometry"]],
      ["M", ["moduleDefinition", "typedDeclaration"]],
      ["I", ["moduleInstance", "geometry"]]
    ]));
  });

  it("uses the nearer lexical declaration even when it is written later", () => {
    const { parsed, stableIds } = parseWithStableIds([
      "nui 1",
      "const X: number = 1",
      "namespace G {",
      "  const before: number = 0",
      "  point X = coordinate(x: 0, y: 0)",
      "  const after: number = 0",
      "}"
    ].join("\n"));
    const index = buildSourceLexicalNamespaceIndex(parsed.statements, stableIds);

    const before = resolveSourceLexicalPath(index, 3, parseDslReferenceToken("X"));
    const after = resolveSourceLexicalPath(index, 5, parseDslReferenceToken("X"));

    expect(before).toMatchObject({ kind: "resolved", declaration: { kind: "geometry", name: "X", statementId: "stable-4" } });
    expect(after).toMatchObject({ kind: "resolved", declaration: { kind: "geometry", name: "X", statementId: "stable-4" } });
  });

  it("resolves later same-scope declarations declaratively", () => {
    const { parsed, stableIds } = parseWithStableIds([
      "nui 1",
      "namespace G {",
      "  const use: number = 0",
      "  point Later = coordinate(x: 0, y: 0)",
      "}"
    ].join("\n"));
    const index = buildSourceLexicalNamespaceIndex(parsed.statements, stableIds);
    const lookup = resolveSourceLexicalPath(index, 2, parseDslReferenceToken("G::Later"));

    expect(lookup).toMatchObject({ kind: "resolved", declaration: { kind: "geometry", statementId: "stable-3" } });
  });

  it("resolves nested qualified group paths and rejects traversal through a non-container", () => {
    const { parsed, stableIds } = parseWithStableIds([
      "nui 1",
      "const Scalar: number = 1",
      "namespace Outer {",
      "  namespace Inner {",
      "    point P = coordinate(x: 0, y: 0)",
      "  }",
      "}",
      "point Use = offset(from: Outer::,Inner::P, dx: 0, dy: 0)"
    ].join("\n"));
    const index = buildSourceLexicalNamespaceIndex(parsed.statements, stableIds);

    expect(resolveSourceLexicalPath(index, 7, parseDslReferenceToken("Outer::Inner::P"))).toMatchObject({
      kind: "resolved",
      declaration: { kind: "geometry", name: "P", statementId: "stable-4" }
    });
    expect(resolveSourceLexicalPath(index, 7, parseDslReferenceToken("Scalar::member"))).toMatchObject({
      kind: "invalidTraversal",
      declaration: { kind: "typedDeclaration", statementId: "stable-1" },
      segment: "member"
    });
  });

  it("distinguishes qualified missing, resolved, and ambiguous intermediate results", () => {
    const { parsed, stableIds } = parseWithStableIds([
      "nui 1",
      "namespace G {",
      "  const before: number = 0",
      "  point Later = coordinate(x: 0, y: 0)",
      "}",
      "namespace A {",
      "}",
      "namespace A {",
      "}",
      "point Use = coordinate(x: 0, y: 0)"
    ].join("\n"));
    const index = buildSourceLexicalNamespaceIndex(parsed.statements, stableIds);

    expect(resolveSourceLexicalPath(index, 9, parseDslReferenceToken("G::Missing"))).toEqual({ kind: "undefined" });
    expect(resolveSourceLexicalPath(index, 2, parseDslReferenceToken("G::Later"))).toMatchObject({
      kind: "resolved",
      declaration: { statementId: "stable-3" }
    });
    expect(resolveSourceLexicalPath(index, 9, parseDslReferenceToken("A::member"))).toMatchObject({ kind: "ambiguous" });
  });

  it("lets a scalar consumer fail on an inner geometry instead of selecting an outer scalar", () => {
    const source = [
      "nui 1",
      "const X: number = 5",
      "namespace G {",
      "  point X = coordinate(x: 0, y: 0)",
      "  const Value: number = X",
      "}"
    ].join("\n");
    const { parsed, stableIds } = parseWithStableIds(source);
    const compiled = compileDslDocument(source, { preparsed: parsed, assignedStatementIds: stableIds });

    expect(compiled.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "scalar-namespace-type-mismatch", message: expect.stringContaining("geometry") })
    ]));
    expect(compiled.diagnostics).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "undefined-binding", message: expect.stringContaining("X") })
    ]));
  });

  it("lets a geometry consumer fail on an inner scalar instead of selecting an outer geometry", () => {
    const source = [
      "nui 1",
      "point X = coordinate(x: 0, y: 0)",
      "namespace G {",
      "  const X: number = 1",
      "  point Use = offset(from: X, dx: 0, dy: 0)",
      "}"
    ].join("\n");
    const { parsed, stableIds } = parseWithStableIds(source);
    const compiled = compileDslDocument(source, { preparsed: parsed, assignedStatementIds: stableIds });

    expect(compiled.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "invalid-source-reference", message: expect.stringContaining("geometryではありません") })
    ]));
    expect(compiled.document).toBeNull();
  });

  it("keeps a qualified typed scalar result in the canonical namespace", () => {
    const source = [
      "nui 1",
      "namespace G {",
      "  const use: number = G::X",
      "  const X: number = 1",
      "}"
    ].join("\n");
    const { parsed, stableIds } = parseWithStableIds(source);
    const compiled = compileDslDocument(source, { preparsed: parsed, assignedStatementIds: stableIds });
    const reference = compiled.bindingAnalysis?.initializerReferences.find((candidate) => candidate.name === "G::X");

    expect(reference?.resolution).toMatchObject({ kind: "resolved", binding: { name: "X" } });
    expect(compiled.diagnostics).not.toEqual(expect.arrayContaining([expect.objectContaining({ code: "forward-binding-reference" })]));
    expect(compiled.diagnostics).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "undefined-binding", message: expect.stringContaining("G::X") })
    ]));
  });

  it("keeps a qualified typed scalar ambiguity in the canonical namespace", () => {
    const source = [
      "nui 1",
      "namespace G {",
      "  const X: number = 1",
      "  const X: number = 2",
      "  const use: number = G::X",
      "}"
    ].join("\n");
    const { parsed, stableIds } = parseWithStableIds(source);
    const compiled = compileDslDocument(source, { preparsed: parsed, assignedStatementIds: stableIds });
    const reference = compiled.bindingAnalysis?.initializerReferences.find((candidate) => candidate.name === "G::X");

    expect(reference?.resolution).toMatchObject({ kind: "namespace", reason: "ambiguous" });
    expect(compiled.diagnostics).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "undefined-binding", message: expect.stringContaining("G::X") })
    ]));
  });
});

it("#2320 keeps generated extract members out of authored lexical paths", () => {
  const { parsed, stableIds } = parseWithStableIds([
    "nui 1",
    "point A = coordinate(x: 0, y: 0)",
    "point B = coordinate(x: 30, y: 0)",
    "line L = segment(start: A, end: B)",
    "extract E(source: L, parts: [whole: start..end])",
    "namespace G {",
    "  point P = coordinate(x: 4, y: 5)",
    "}",
    "point Use = coordinate(x: 1, y: 2)"
  ].join("\n"));
  expect(parsed.diagnostics).toEqual([]);
  const index = buildSourceLexicalNamespaceIndex(parsed.statements, stableIds);
  const use = parsed.statements.findIndex(statement => statement.name === "Use");
  const resolve = (name: string) => resolveSourceLexicalPath(
    index, use, parseDslReferenceToken(name), { authoredRolePath: true }
  );
  expect(resolve("E")).toMatchObject({ kind: "resolved", declaration: { kind: "extract", statementId: "stable-4" } });
  expect(resolve("E::whole")).toMatchObject({
    kind: "invalidTraversal", declaration: { kind: "extract", statementId: "stable-4" }, segment: "whole", segmentIndex: 1
  });
  expect(resolve("::G::P")).toMatchObject({
    kind: "resolved", declaration: { kind: "geometry", statementId: "stable-7" }
  });
});
