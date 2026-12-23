import { describe, expect, it } from "vitest";
import { parseDsl } from "@nuinuicad/nui-language";
import type { DslStatement } from "@nuinuicad/nui-language";
import { buildLexicalScopeIndex, scopeChain, type ResolveStatementId } from "@nuinuicad/nui-language";

// Test-local stable id stub: keyed by name (unique across every fixture
// below), never by statementIndex. This exercises the injection contract -
// the module under test must never fall back to array position on its own -
// while staying much simpler than the real src/dsl/lexicalScopeIndexAdapter.ts
// structural-path resolver, which has its own dedicated tests.
const byName: ResolveStatementId = (_index, statement) => statement.name || `${statement.kind}@${statement.line}`;

const parse = (source: string): readonly DslStatement[] => {
  const parsed = parseDsl(source);
  expect(parsed.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  return parsed.statements;
};

// For the malformed-brace-recovery fixtures below, which intentionally
// produce parser diagnostics; we only care that `enclosing` is still
// deterministically assigned, not that parsing was clean.
const parseAllowingDiagnostics = (source: string): readonly DslStatement[] => parseDsl(source).statements;

describe("buildLexicalScopeIndex", () => {
  it("builds a parent/child chain for nested groups", () => {
    const statements = parse(["namespace Outer {", "  namespace Inner {", "    const x: number = 1", "  }", "}"].join("\n"));
    const index = buildLexicalScopeIndex(statements, byName);

    const outerId = "namespace:Outer";
    const innerId = "namespace:Inner";
    expect(index.scopes.get(outerId)).toMatchObject({ kind: "namespace", parentId: index.rootScopeId });
    expect(index.scopes.get(innerId)).toMatchObject({ kind: "namespace", parentId: outerId });
    expect(index.scopes.get(outerId)?.childIds).toEqual([innerId]);
    expect(scopeChain(index, innerId)).toEqual([innerId, outerId, index.rootScopeId]);

    const declaration = index.allDeclarations[0];
    expect(declaration).toMatchObject({ scopeId: innerId, name: "x" });
    expect(index.declarationsByScope.get(innerId)).toEqual([declaration]);
  });

  it("models if/else as siblings, not parent/child", () => {
    const statements = parse(
      ["if (1) {", "  const x: boolean = true", "} else {", "  const x: boolean = false", "}"].join("\n")
    );
    const index = buildLexicalScopeIndex(statements, byName);

    const thenId = "if:element@1:then";
    const elseId = "if:element@1:else";
    const then = index.scopes.get(thenId);
    const elseScope = index.scopes.get(elseId);
    expect(then).toBeDefined();
    expect(elseScope).toBeDefined();
    expect(then?.parentId).toBe(index.rootScopeId);
    expect(elseScope?.parentId).toBe(index.rootScopeId);
    // Siblings, not parent/child of each other.
    expect(index.scopes.get(index.rootScopeId)?.childIds).toEqual([thenId, elseId]);

    const [thenDecl, elseDecl] = index.allDeclarations;
    expect(thenDecl).toMatchObject({ scopeId: thenId, name: "x" });
    expect(elseDecl).toMatchObject({ scopeId: elseId, name: "x" });
  });

  it("creates only a then scope when there is no else branch", () => {
    const statements = parse(["if (1) {", "  const x: number = 1", "}"].join("\n"));
    const index = buildLexicalScopeIndex(statements, byName);
    expect(index.scopes.has("if:element@1:then")).toBe(true);
    expect(index.scopes.has("if:element@1:else")).toBe(false);
  });

  it("records the forGroup iteration binding slot, including unnamed loops", () => {
    const named = parse(["for i in range(min: 0, max: 4, step: 1) {", "  const y: number = 1", "}"].join("\n"));
    const namedIndex = buildLexicalScopeIndex(named, byName);
    const namedScopeId = "for:element@1";
    expect(namedIndex.forGroupIterationSlots.get(namedScopeId)).toMatchObject({ name: "i", scopeId: namedScopeId });
    expect(namedIndex.declarationsByScope.get(namedScopeId)?.[0]).toMatchObject({ name: "y" });

    const unnamed = parse(["for i in range(min: 0, max: 2, step: 1) {", "}"].join("\n"));
    const unnamedByLine: ResolveStatementId = (_index, statement) => `for@${statement.line}`;
    const unnamedIndex = buildLexicalScopeIndex(unnamed, unnamedByLine);
    const unnamedScopeId = "for:for@1";
    expect(unnamedIndex.forGroupIterationSlots.get(unnamedScopeId)).toMatchObject({ name: "i" });
  });

  it("gives an empty block a sentinel entry and a real exit", () => {
    const statements = parse(["namespace A {", "}"].join("\n"));
    const index = buildLexicalScopeIndex(statements, byName);
    const scope = index.scopes.get("namespace:A");
    expect(scope?.entryStatementIndex).toBe(1); // the blockEnd is the only member
    expect(scope?.exitStatementIndex).toBe(1);
  });

  it("stays deterministic through an unclosed block", () => {
    const statements = parseAllowingDiagnostics("namespace A {");
    const index = buildLexicalScopeIndex(statements, byName);
    const scope = index.scopes.get("namespace:A");
    expect(scope).toBeDefined();
    expect(scope?.exitStatementIndex).toBe(statements.length);
  });

  it("stays deterministic through a stray closing brace", () => {
    const statements = parseAllowingDiagnostics("}");
    expect(() => buildLexicalScopeIndex(statements, byName)).not.toThrow();
    const index = buildLexicalScopeIndex(statements, byName);
    expect(index.scopeOfStatement.get(0)).toBe(index.rootScopeId);
  });

  it("stays deterministic and does not corrupt an unrelated scope when else is misused outside if/then", () => {
    const statements = parseAllowingDiagnostics(["namespace A {", "} else {", "}"].join("\n"));
    const index = buildLexicalScopeIndex(statements, byName);
    const scope = index.scopes.get("namespace:A");
    expect(scope).toBeDefined();
    // The invalid `} else {` cannot become group A's closer - only the real
    // trailing `}` does, exactly matching the parser's own recovery.
    expect(scope?.exitStatementIndex).toBe(2);
    expect(index.scopes.has("if:A:then")).toBe(false);
  });

  it("stays deterministic when a statement cannot open a block", () => {
    const statements = parseAllowingDiagnostics("point A = coordinate(x: 0,y: 0) {");
    expect(() => buildLexicalScopeIndex(statements, byName)).not.toThrow();
  });

  it("never derives a scope id from statementIndex - only from the injected resolver", () => {
    const withoutPadding = parse(["namespace Outer {", "  const x: number = 1", "}"].join("\n"));
    const withPadding = parse(
      ["const Unrelated: number = 99", "namespace Outer {", "  const x: number = 1", "}"].join("\n")
    );
    const indexA = buildLexicalScopeIndex(withoutPadding, byName);
    const indexB = buildLexicalScopeIndex(withPadding, byName);
    const scopeA = indexA.scopes.get("namespace:Outer");
    const scopeB = indexB.scopes.get("namespace:Outer");
    expect(scopeA).toBeDefined();
    expect(scopeB).toBeDefined();
    // "Outer" shifted from statementIndex 0 to 1 once the unrelated leading
    // statement was inserted, yet the scope id string stayed identical -
    // proof the id came from the resolver's output, never from position.
    expect(scopeA?.openingStatementIndex).toBe(0);
    expect(scopeB?.openingStatementIndex).toBe(1);
  });

  it("uses a module scope for direct bodies and has no drawable group scope metadata", () => {
    const statements = parse(
      [
        "namespace Outer {",
        "  module M() {",
        "    namespace Inner {",
        "      const x: number = 1",
        "    }",
        "  }",
        "}"
      ].join("\n")
    );
    const index = buildLexicalScopeIndex(statements, byName);

    expect(index.scopeOfStatement.get(1)).toBe("namespace:Outer");
    expect(index.scopes.get("module:M")).toMatchObject({ kind: "module", parentId: "namespace:Outer" });
    expect(index.scopes.get("namespace:Inner")).toMatchObject({ kind: "namespace", parentId: "module:M" });
    expect(index.allDeclarations[0]).toMatchObject({ scopeId: "namespace:Inner", name: "x" });
    expect(index.scopeMetadataById.get("module:M")?.effectiveGroupScopeId).toBeNull();
  });

  it("keeps scalar, record, and geometry-array declarations in canonical order with their value types", () => {
    const statements = parse([
      "nui 1",
      "record Config(amount: number)",
      "const scalar: number = 1",
      "const config: Config = Config(amount: 2)",
      "point A = coordinate(x: 0, y: 0)",
      "line AB = segment(start: @A, end: (10, 0))",
      "const points: point[] = [@A]",
      "const lines: line[] = [@AB]",
      "const paths: path[] = @lines"
    ].join("\n"));
    const index = buildLexicalScopeIndex(statements, byName);

    expect(index.allDeclarations.map(({ name, declaredType }) => ({ name, declaredType }))).toEqual([
      { name: "scalar", declaredType: { kind: "number" } },
      { name: "points", declaredType: { kind: "array", elementType: { kind: "point" } } },
      { name: "lines", declaredType: { kind: "array", elementType: { kind: "line" } } },
      { name: "paths", declaredType: { kind: "array", elementType: { kind: "path" } } }
    ]);
    expect(index.allDeclarations.map((declaration) => declaration.name)).not.toContain("config");
    expect(index.allDeclarations.every((declaration) => declaration.scopeId === index.rootScopeId)).toBe(true);
    expect(index.allDeclarations.every((declaration) => declaration.nameSpan !== null)).toBe(true);
    expect(index.allDeclarations.map((declaration) => declaration.bindingKind)).toEqual([
      "const",
      "const",
      "const",
      "const"
    ]);
  });

  it("nests module scopes by stable opener identity, independent of statement position", () => {
    const before = parse(["module Outer() {", "  module Inner() {", "    const x: number = 1", "  }", "}"].join("\n"));
    const after = parse(
      ["const unrelated: number = 99", "module Outer() {", "  module Inner() {", "    const x: number = 1", "  }", "}"].join("\n")
    );
    const idsBefore: ResolveStatementId = (index, statement) =>
      statement.kind === "moduleDefinition" ? (statement.name === "Outer" ? "outer-id" : "inner-id") : `s${index}`;
    const idsAfter: ResolveStatementId = (index, statement) =>
      statement.kind === "moduleDefinition" ? (statement.name === "Outer" ? "outer-id" : "inner-id") : `s${index}`;

    const beforeIndex = buildLexicalScopeIndex(before, idsBefore);
    const afterIndex = buildLexicalScopeIndex(after, idsAfter);
    expect(beforeIndex.scopes.has("module:outer-id")).toBe(true);
    expect(beforeIndex.scopes.has("module:inner-id")).toBe(true);
    expect(afterIndex.scopes.has("module:outer-id")).toBe(true);
    expect(afterIndex.scopes.has("module:inner-id")).toBe(true);
    expect(afterIndex.scopes.get("module:inner-id")?.parentId).toBe("module:outer-id");
  });

  it("maps every statement to a scope across 1000 statements", () => {
    const lines: string[] = [];
    for (let i = 0; i < 250; i += 1) {
      lines.push(`namespace G${i} {`);
      lines.push(`  const V${i}: number = ${i}`);
      lines.push(`}`);
      lines.push(`const Top${i}: number = ${i}`);
    }
    const statements = parse(lines.join("\n"));
    expect(statements.length).toBe(1000);
    const index = buildLexicalScopeIndex(statements, byName);
    expect(index.scopeOfStatement.size).toBe(1000);
    for (let i = 0; i < 250; i += 1) {
      expect(index.scopes.has(`namespace:G${i}`)).toBe(true);
    }
    expect(index.allDeclarations).toHaveLength(500);
  });
});
