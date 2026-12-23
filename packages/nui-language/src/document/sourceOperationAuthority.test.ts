import { describe, expect, it } from "vitest";
import { compileDslDocument } from "../dsl/dslDocument";
import { selectMultiDocumentSemanticOccurrenceAt } from "./multiDocumentLanguageQueries";
import { createModuleRuntimeContext } from "../dsl/moduleRuntimeContext";
import {
  analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, moduleDeclarationContributor,
  documentIdFromHost, savedSourceFingerprintFromHost, queryAuthoredSourceOperationOwner, querySourceIdentifierOperation, querySourceTypedElementOperation,
  buildMultiDocumentSemanticOccurrenceIndex, projectMultiDocumentModuleSemanticDocumentView,
  queryMultiDocumentDefinition, queryMultiDocumentReferences, planMultiDocumentRename, createMultiDocumentModuleRenameDocumentProof
} from "../workspace-entry";

const local = [
  "nui 1",
  'import "./library.nui" as lib',
  "module Maker() {",
  "  point P = coordinate(x: 1, y: 2)",
  "  export { P }",
  "}",
  "instance Local = Maker()",
  "instance Remote = lib::Maker()",
  "point Root = coordinate(x: 3, y: 4)",
  "point Shift = offset(from: Root, dx: 5, dy: 6)"
].join("\n");
const saved = [
  "nui 1",
  "export module Maker() {",
  "  point P = coordinate(x: 10, y: 20)",
  "  export { P }",
  "}"
].join("\n");
const rootId = documentIdFromHost("root");
const libraryId = documentIdFromHost("library");
const fixture = async (text = local) => {
  const root = { kind: "root-current" as const, documentId: rootId, normalizedSource: text, sourceRevision: 7 };
  const dependency = { kind: "dependency-saved" as const, documentId: libraryId, normalizedSource: saved,
    savedSourceFingerprint: savedSourceFingerprintFromHost("saved-1") };
  const graph = await buildMultiDocumentImportGraph({
    root, declarationContributors: [moduleDeclarationContributor],
    loader: { loadSavedDependency: async () => ({ status: "loaded", snapshot: dependency }) }
  });
  const artifact = graph.nodes.get(rootId)!.artifact;
  const compiled = compileDslDocument(text, {
    preparsed: artifact.parsed, assignedStatementIds: artifact.statementIdByStatementIndex,
    sourceRevision: root.sourceRevision, moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph))
  });
  expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
  return { root, dependency, graph, compiled };
};

describe("#2944 exact authored source owner", () => {
  it("proves root and saved statements separately even when their names coincide", async () => {
    const { root, dependency, compiled, graph } = await fixture();
    const rootFrom = local.indexOf("Root,");
    const range = { from: rootFrom, to: rootFrom + 4 };
    const rootResult = queryAuthoredSourceOperationOwner({ compiled, source: root, range, expectedText: "Root" });
    expect(rootResult).toEqual({ status: "ready", owner: {
      source: { kind: "root-current", documentId: rootId, sourceRevision: 7 },
      statement: { documentId: rootId, localIdentity: graph.nodes.get(rootId)!.artifact.statementIdByStatementIndex.get(9) },
      statementIndex: 9, range, expectedText: "Root"
    } });
    const savedFrom = saved.indexOf("P =");
    const savedRange = { from: savedFrom, to: savedFrom + 1 };
    expect(queryAuthoredSourceOperationOwner({ compiled, source: dependency, range: savedRange, expectedText: "P" })).toEqual({
      status: "ready", owner: {
        source: { kind: "dependency-saved", documentId: libraryId, savedSourceFingerprint: dependency.savedSourceFingerprint },
        statement: { documentId: libraryId, localIdentity: graph.nodes.get(libraryId)!.artifact.statementIdByStatementIndex.get(2) },
        statementIndex: 2, range: savedRange, expectedText: "P"
      }
    });
  });

  it("refuses different content at the same revision, old revision, other document, shifted range and wrong owner independently", async () => {
    const { root, compiled, graph } = await fixture();
    const from = local.indexOf("Root,");
    const range = { from, to: from + 4 };
    const input = { compiled, source: root, range, expectedText: "Root" };
    expect(queryAuthoredSourceOperationOwner(input).status).toBe("ready");
    expect(queryAuthoredSourceOperationOwner({ ...input, source: { ...root, normalizedSource: local.replace("dy: 6", "dy: 9") } }))
      .toEqual({ status: "stale", reason: "content" });
    expect(queryAuthoredSourceOperationOwner({ ...input, source: { ...root, sourceRevision: 6 } }))
      .toEqual({ status: "stale", reason: "revision" });
    expect(queryAuthoredSourceOperationOwner({ ...input, source: { ...root, documentId: documentIdFromHost("another") } }))
      .toEqual({ status: "missing", reason: "document" });
    expect(queryAuthoredSourceOperationOwner({ ...input, range: { from: from + 1, to: from + 5 } }))
      .toEqual({ status: "stale", reason: "range" });
    expect(queryAuthoredSourceOperationOwner({ ...input, expectedStatement: {
      documentId: rootId, localIdentity: graph.nodes.get(rootId)!.artifact.statementIdByStatementIndex.get(8)!
    } })).toEqual({ status: "stale", reason: "owner" });
    expect(queryAuthoredSourceOperationOwner({ ...input, expectedStatement: {
      documentId: libraryId, localIdentity: graph.nodes.get(rootId)!.artifact.statementIdByStatementIndex.get(9)!
    } })).toEqual({ status: "stale", reason: "owner" });
  });

  it("reports conflicting compiler identity rather than choosing the first projection", async () => {
    const { root, compiled } = await fixture();
    const from = local.indexOf("Root,");
    const ids = new Map(compiled.statementMap!.statementIdByStatementIndex).set(9, "forged");
    expect(queryAuthoredSourceOperationOwner({
      compiled: { ...compiled, statementMap: { ...compiled.statementMap!, statementIdByStatementIndex: ids } },
      source: root, range: { from, to: from + 4 }, expectedText: "Root"
    })).toEqual({ status: "ambiguous", reason: "owner" });
  });
  it("uses the parser-projected direct export substatement, not its enclosing physical table", async () => {
    const text = [
      "nui 1", "module Maker() {", "  const Seed: number = 7", "  export {",
      "    const Cap: number = Seed + 5,", "  }", "}", "instance Local = Maker()"
    ].join("\n");
    const { root, compiled, graph } = await fixture(text);
    const from = text.indexOf("Seed +");
    const id = graph.nodes.get(rootId)!.artifact.statementIdByStatementIndex.get(3)!;
    const result = queryAuthoredSourceOperationOwner({
      compiled, source: root, range: { from, to: from + 4 }, expectedText: "Seed"
    });
    expect(result).toMatchObject({ status: "ready", owner: {
      statementIndex: 3, statement: { documentId: rootId, localIdentity: id }
    } });
    const tableId = graph.nodes.get(rootId)!.artifact.statementIdByStatementIndex.get(4)!;
    expect(queryAuthoredSourceOperationOwner({
      compiled, source: root, range: { from, to: from + 4 }, expectedText: "Seed",
      expectedStatement: { documentId: rootId, localIdentity: tableId }
    })).toEqual({ status: "stale", reason: "owner" });
  });

  it("refuses saved source version or content changes even if the root is unchanged", async () => {
    const { dependency, compiled } = await fixture();
    const from = saved.indexOf("P =");
    const input = { compiled, source: dependency, range: { from, to: from + 1 }, expectedText: "P" };
    expect(queryAuthoredSourceOperationOwner(input).status).toBe("ready");
    expect(queryAuthoredSourceOperationOwner({ ...input, source: {
      ...dependency, savedSourceFingerprint: savedSourceFingerprintFromHost("saved-2")
    } })).toEqual({ status: "stale", reason: "revision" });
    expect(queryAuthoredSourceOperationOwner({ ...input, source: {
      ...dependency, normalizedSource: saved.replace("20", "30")
    } })).toEqual({ status: "stale", reason: "content" });
  });

});

describe("#2944 shared identifier occurrence", () => {
  it("uses the same canonical identity as Definition, References and Rename for same-spelled local and saved Modules", async () => {
    const { root, dependency, compiled, graph } = await fixture();
    const libraryRoot = { kind: "root-current" as const, documentId: libraryId, normalizedSource: saved, sourceRevision: 8 };
    const libraryGraph = await buildMultiDocumentImportGraph({
      root: libraryRoot, declarationContributors: [moduleDeclarationContributor],
      rootStatementIdByStatementIndex: graph.nodes.get(libraryId)!.artifact.statementIdByStatementIndex,
      loader: { loadSavedDependency: async () => ({ status: "failed", reason: "missing" }) }
    });
    const artifact = libraryGraph.nodes.get(libraryId)!.artifact;
    const libCompiled = compileDslDocument(saved, {
      preparsed: artifact.parsed, assignedStatementIds: artifact.statementIdByStatementIndex, sourceRevision: 8,
      moduleRuntimeContext: createModuleRuntimeContext(libraryGraph, analyzeMultiDocumentModuleSemantics(libraryGraph))
    });
    const index = buildMultiDocumentSemanticOccurrenceIndex({
      graph, documentViews: [projectMultiDocumentModuleSemanticDocumentView({ source: root, compiled })]
    });
    const libraryIndex = buildMultiDocumentSemanticOccurrenceIndex({
      graph: libraryGraph, documentViews: [projectMultiDocumentModuleSemanticDocumentView({ source: libraryRoot, compiled: libCompiled })]
    });
    const proof = createMultiDocumentModuleRenameDocumentProof({
      graph, analysis: compiled.moduleRuntimeContext!.analysis,
      compiledByDocument: new Map([[rootId, compiled], [libraryId, libCompiled]])
    });
    for (const [fragment, owner, ownerText] of [
      ["Local = Maker", root, local], ["Remote = lib::Maker", dependency, saved]
    ] as const) {
      const from = local.indexOf(fragment) + fragment.length - "Maker".length;
      const declaredFrom = ownerText.indexOf("module Maker") + "module ".length;
      const expectedIdentity = { documentId: owner.documentId,
        localIdentity: graph.nodes.get(owner.documentId)!.artifact.statementIdByStatementIndex.get(owner === root ? 2 : 1) };
      const result = querySourceIdentifierOperation({ compiled, source: root, position: from + 1 });
      expect(result).toMatchObject({ status: "ready", identifier: {
        occurrenceKind: "reference", identity: expectedIdentity,
        occurrence: { source: { documentId: rootId }, range: { from, to: from + 5 }, expectedText: "Maker" },
        declaration: { source: { documentId: owner.documentId }, range: { from: declaredFrom, to: declaredFrom + 5 }, expectedText: "Maker" }
      } });
      const query = { index, position: from + 1, documentId: rootId,
        reverseImporters: { status: "complete" as const, indexes: [libraryIndex] } };
      expect(queryMultiDocumentDefinition(query)?.identity).toEqual(expectedIdentity);
      expect(queryMultiDocumentReferences(query)?.identity).toEqual(expectedIdentity);
      expect(planMultiDocumentRename({ ...query, newName: owner === root ? "NewLocal" : "NewRemote", proveDocument: proof }))
        .toMatchObject({ status: "ok", plan: { identity: expectedIdentity } });
    }
  });

  it("also resolves ordinary geometry references without a Module or import", async () => {
    const text = "nui 1\npoint A = coordinate(x: 2, y: 3)\npoint B = offset(from: A, dx: 4, dy: 5)";
    const { root, compiled, graph } = await fixture(text);
    const from = text.indexOf("from: A") + "from: ".length;
    const index = buildMultiDocumentSemanticOccurrenceIndex({
      graph, documentViews: [projectMultiDocumentModuleSemanticDocumentView({ source: root, compiled })]
    });
    const existing = queryMultiDocumentDefinition({ index, documentId: rootId, position: from });
    expect(existing?.target.range).toEqual({ from: text.indexOf("A ="), to: text.indexOf("A =") + 1 });
    expect(querySourceIdentifierOperation({ compiled, source: root, position: from })).toMatchObject({
      status: "ready", identifier: { identity: existing?.identity, occurrence: { statementIndex: 2 }, declaration: { statementIndex: 1 } }
    });
  });

  it("distinguishes missing and ambiguous occurrence selection and rejects stale current input", async () => {
    const { root, compiled, graph } = await fixture();
    const from = local.indexOf("Local = Maker") + "Local = ".length;
    const index = buildMultiDocumentSemanticOccurrenceIndex({
      graph, documentViews: [projectMultiDocumentModuleSemanticDocumentView({ source: root, compiled })]
    });
    const selection = selectMultiDocumentSemanticOccurrenceAt(index, rootId, from + 1);
    if (selection.status !== "ready") throw new Error("fixture must resolve");
    const forged = { ...selection.occurrence, identity: { documentId: libraryId, localIdentity: "not-local" } };
    expect(selectMultiDocumentSemanticOccurrenceAt({ ...index, occurrences: [...index.occurrences, forged] }, rootId, from + 1))
      .toEqual({ status: "ambiguous" });
    expect(querySourceIdentifierOperation({ compiled, source: root, position: local.indexOf("dx: 5") + 4 }))
      .toEqual({ status: "missing", reason: "identifier" });
    expect(querySourceIdentifierOperation({ compiled, source: { ...root, sourceRevision: 6 }, position: from + 1 }))
      .toEqual({ status: "stale", reason: "document" });
  });
});

describe("#2944 typed source position", () => {
  it("proves root and Module-body expression sites without inventing declaration identities", async () => {
    const text = local.replace("  export { P }", "  point Q = coordinate(x: P#x + 4, y: P#y)\n  export { P }") +
      "\npoint Expr = coordinate(x: Root#x + 4, y: Root#y)";
    const { root, compiled, graph } = await fixture(text);
    const ids = graph.nodes.get(rootId)!.artifact.statementIdByStatementIndex;
    for (const [expression, index, moduleDefinitionId] of [
      ["P#x + 4", 4, ids.get(2)!], ["Root#x + 4", 11, null]
    ] as const) {
      const from = text.indexOf(expression);
      const input = {
        compiled, source: root, statement: { documentId: rootId, localIdentity: ids.get(index)! },
        kind: "scalar" as const, parameterKey: "x", range: { from, to: from + expression.length },
        expectedText: expression
      };
      const result = querySourceTypedElementOperation(input);
      expect(result).toMatchObject({ status: "ready", typed: {
        owner: { statementIndex: index, statement: input.statement, range: input.range },
        moduleDefinitionId, physicalSpan: { sourceRevision: 7, segments: [input.range] },
        typed: { kind: "scalar", site: { parameterKey: "x" } }
      } });
      if (result.status !== "ready") throw new Error("typed site must be ready");
      expect(result.typed).not.toHaveProperty("identity");
      const subexpr = expression.slice(0, -4);
      expect(querySourceTypedElementOperation({ ...input, expectedText: subexpr, range: { from, to: from + subexpr.length } }))
        .toEqual({ status: "stale", reason: "typed-site" });
      expect(querySourceTypedElementOperation({ ...input, statement: { documentId: rootId, localIdentity: ids.get(3)! } }))
        .toEqual({ status: "stale", reason: "owner" });
      expect(querySourceTypedElementOperation({ ...input, parameterKey: "missing" }))
        .toEqual({ status: "missing", reason: "typed-site" });
    }
    const from = text.indexOf("from: Root") + "from: ".length;
    expect(querySourceTypedElementOperation({
      compiled, source: root, statement: { documentId: rootId, localIdentity: ids.get(10)! },
      kind: "geometry", parameterKey: "fromPoint", range: { from, to: from + 4 }, expectedText: "Root"
    })).toMatchObject({ status: "ready", typed: {
      owner: { statementIndex: 10 }, typed: { kind: "geometry", site: { parameterKey: "fromPoint" } }
    } });
  });
  it("preserves the exact multiline physical segments of an existing typed source expression", async () => {
    const text = "nui 1\npoint A = coordinate(x: 2, y: 3)\npoint B = coordinate(\n  x: A#x +\n    4,\n  y: A#y\n)";
    const { root, compiled, graph } = await fixture(text);
    const from = text.indexOf("A#x +");
    const to = text.indexOf("4,") + 1;
    const result = querySourceTypedElementOperation({
      compiled, source: root, statement: { documentId: rootId, localIdentity: graph.nodes.get(rootId)!.artifact.statementIdByStatementIndex.get(2)! },
      kind: "scalar", parameterKey: "x", range: { from, to }, expectedText: text.slice(from, to)
    });
    expect(result).toMatchObject({ status: "ready", typed: {
      physicalSpan: { sourceRevision: 7, segments: [{ from, to: from + 5 }, { from: to - 1, to }] },
      owner: { statementIndex: 2, range: { from, to } }
    } });
  });

});
