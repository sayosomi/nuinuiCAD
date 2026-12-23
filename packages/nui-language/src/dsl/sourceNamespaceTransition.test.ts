import { describe, expect, it } from "vitest";
import { parseDslSnapshot } from "./dslParser";
import { buildSourceLexicalNamespaceIndex, lexicalReferencePathToDeclaration, resolveSourceLexicalPath, resolveSourceLexicalPathSegments } from "./sourceLexicalNamespaceIndex";

const parse = (source: string, transition?: true) => {
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 9 }, true, transition);
  const ids = new Map(parsed.statements.map((_, index) => [index, String(index)]));
  const index = buildSourceLexicalNamespaceIndex(parsed.statements, ids, { namespaceTransition: parsed.namespaceTransition });
  return { parsed, index };
};

describe("internal lexical namespace transition", () => {
  it("keeps new syntax internal, without reserving the spelling in existing public nui1", () => {
    const source = "nui 1\nnamespace A {\npoint P = coordinate(x: 1, y: 2)\n}";
    expect(parse(source).parsed.diagnostics.length).toBeGreaterThan(0);
    expect(parse("nui 1\npoint namespace = coordinate(x: 1, y: 2)").parsed.diagnostics).toEqual([]);
    const { parsed } = parse(source, true);
    expect(parsed.diagnostics).toEqual([]);
    const namespace = parsed.statements.find(s => s.kind === "namespace")!;
    expect(namespace.name).toBe("A");
    expect(namespace.attrs).toEqual([]);
    expect(namespace.namePhysicalSpan?.segments.map(s => source.slice(s.from, s.to)).join("")).toBe("A");
  });

  it.each(["namespace G in draft {", "namespace G[guide] {", "namespace G(a: 1) {", "namespace G"])("rejects a non-lexical namespace header: %s", header => {
    const { parsed } = parse("nui 1\n" + header, true);
    expect(parsed.diagnostics.some(d => d.code === "invalid-namespace-header")).toBe(true);
  });

  it.each([0, 1, 2, 3, 4, 5])("uses defining-root lookup, no fallback, canonical path segments at depth %i", depth => {
    const names = Array.from({ length: depth }, (_, i) => "N" + i);
    const source = [
      "nui 1", "point P = coordinate(x: 99, y: 0)", "module M() {",
      "point P = coordinate(x: 1, y: 0)", ...names.map(n => "namespace " + n + " {"),
      "point Leaf = coordinate(x: 5, y: 0)", ...names.map(() => "}"),
      "namespace Shadow {", "point P = coordinate(x: 2, y: 0)",
      "point Use = coordinate(x: 3, y: 0)", "}", "}",
      "point File = coordinate(x: 4, y: 0)"
    ].join("\n");
    const { parsed, index } = parse(source, true);
    expect(parsed.diagnostics).toEqual([]);
    expect(index.collisions).toEqual([]);
    const use = parsed.statements.findIndex(s => s.name === "Use");
    const file = parsed.statements.findIndex(s => s.name === "File");
    const root = resolveSourceLexicalPath(index, use, { absolute: true, segments: ["P"] });
    const relative = resolveSourceLexicalPath(index, use, { absolute: false, segments: ["P"] });
    const fileRoot = resolveSourceLexicalPath(index, file, { absolute: true, segments: ["P"] });
    expect(root.kind === "resolved" && root.declaration.statement.line).toBe(4);
    expect(relative.kind === "resolved" && relative.declaration.statement.line).toBe(7 + 2 * depth);
    expect(fileRoot.kind === "resolved" && fileRoot.declaration.statement.line).toBe(2);
    const segments = [...names, "Leaf"];
    const leaf = resolveSourceLexicalPathSegments(index, use, { absolute: true, segments });
    expect(leaf.lookup.kind).toBe("resolved");
    expect(leaf.segments.map(s => s.name)).toEqual(segments);
    expect(leaf.segments.slice(0,-1).every(s => s.kind === "namespace")).toBe(true);
    expect(resolveSourceLexicalPath(index, use, { absolute: true, segments: ["File"] }).kind).toBe("undefined");
    expect(resolveSourceLexicalPath(index, use, { absolute: false, moduleBody: true, segments: ["module", "P"] }).kind).toBe("undefined");
    if (root.kind !== "resolved") throw new Error("missing root declaration");
    expect(lexicalReferencePathToDeclaration(index, use, root.declaration.statementId)?.path).toEqual({ absolute: true, segments: ["P"] });
  });

  it("detects collisions on a lexical namespace rather than selecting a random declaration", () => {
    const { parsed, index } = parse("nui 1\nnamespace A {\n}\nnamespace A {\n}\npoint Use = coordinate(x: 1, y: 0)", true);
    const use = parsed.statements.findIndex(s => s.name === "Use");
    expect(index.collisions).toHaveLength(1);
    expect(resolveSourceLexicalPath(index, use, { absolute: false, segments: ["A"] }).kind).toBe("ambiguous");
  });
});
