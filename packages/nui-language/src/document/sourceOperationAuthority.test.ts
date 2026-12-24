import { describe, expect, it } from "vitest";
import { queryAuthoredSourceDeclarationNameOwner,createAuthoredSourceOperationOwnerLookup } from "./sourceOperationAuthority";
import { compileDslDocument } from "../dsl/dslDocument";
import { prepareSourceSemanticGraphCandidate } from "./sourceSemanticRenameCandidate";
import { selectMultiDocumentSemanticOccurrenceAt } from "./multiDocumentLanguageQueries";
import { createModuleRuntimeContext } from "../dsl/moduleRuntimeContext";
import {
  analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, moduleDeclarationContributor,
  documentIdFromHost, savedSourceFingerprintFromHost, queryAuthoredSourceOperationOwner, querySourceIdentifierOperation, querySourceTypedElementOperation, captureSourceOperationReceipt, withCurrentSourceOperationReceipt,
  queryRuntimeDeclarationFacts, type SourceOperationSelection,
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
const fixture = async (text = local, revision = 7, savedText = saved, fingerprint = "saved-1", documentId = rootId, identities?: { root: ReadonlyMap<number, string>; saved: ReadonlyMap<number, string> }) => {
  const root = { kind: "root-current" as const, documentId, normalizedSource: text, sourceRevision: revision };
  const dependency = { kind: "dependency-saved" as const, documentId: libraryId, normalizedSource: savedText,
    savedSourceFingerprint: savedSourceFingerprintFromHost(fingerprint) };
  const graph = await buildMultiDocumentImportGraph({
    root, declarationContributors: [moduleDeclarationContributor],
    rootStatementIdByStatementIndex: identities?.root, savedDependencyStatementIdsForDocument: () => identities?.saved,
    loader: { loadSavedDependency: async () => ({ status: "loaded", snapshot: dependency }) }
  });
  const artifact = graph.nodes.get(documentId)!.artifact;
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

  it("#2946 indexed authored owner has the same positive and negative results for root, saved and projected ranges",async()=>{
    const {root,dependency,compiled,graph}=await fixture();
    for(const source of [root,dependency]){
      const ownerAt=createAuthoredSourceOperationOwnerLookup(compiled,source);
      const text=source.normalizedSource;
      for(const match of text.matchAll(/[A-Za-z_][A-Za-z_0-9]*/g)){
        const range={from:match.index,to:match.index+match[0].length};
        const site={range,expectedText:match[0]};
        expect(ownerAt(site)).toEqual(queryAuthoredSourceOperationOwner({compiled,source,...site}));
      }
      const wrong={range:{from:0,to:3},expectedText:"nui",expectedStatement:{documentId:source.documentId,localIdentity:"not-the-owner"}};
      expect(ownerAt(wrong)).toEqual(queryAuthoredSourceOperationOwner({compiled,source,...wrong}));
    }
    const stale={...root,sourceRevision:root.sourceRevision+1};
    expect(createAuthoredSourceOperationOwnerLookup(compiled,stale)({range:{from:0,to:3},expectedText:"nui"}))
      .toEqual(queryAuthoredSourceOperationOwner({compiled,source:stale,range:{from:0,to:3},expectedText:"nui"}));
    const text=["nui 1","module Maker() {","const Seed: number = 7","export {","const Cap: number = Seed + 5,","}","}","instance Local=Maker()"].join("\n");
    const projected=await fixture(text);
    const from=text.indexOf("Seed +"),site={range:{from,to:from+4},expectedText:"Seed"};
    const result=createAuthoredSourceOperationOwnerLookup(projected.compiled,projected.root)(site);
    expect(result).toMatchObject({status:"ready",owner:{statementIndex:3}});
    expect(result).toEqual(queryAuthoredSourceOperationOwner({compiled:projected.compiled,source:projected.root,...site}));
    const wrong=graph.nodes.get(rootId)!.artifact.statementIdByStatementIndex.get(8)!;
    const rootFrom=local.indexOf("Root,");
    const mismatch={range:{from:rootFrom,to:rootFrom+4},expectedText:"Root",expectedStatement:{documentId:rootId,localIdentity:wrong}};
    expect(createAuthoredSourceOperationOwnerLookup(compiled,root)(mismatch)).toEqual({status:"stale",reason:"owner"});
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

describe("#2944 revalidation at candidate and confirmation", () => {
  const currentText = local + "\npoint Expr = coordinate(x: Root#x + 4, y: Root#y)";
  const selectionFor = (kind: "identifier" | "typed-element", f: Awaited<ReturnType<typeof fixture>>): SourceOperationSelection => {
    const text = f.root.normalizedSource;
    if (kind === "identifier") return { kind, position: text.indexOf("Remote = lib::Maker") + "Remote = lib::".length + 1 };
    const expression = "Root#x + 4";
    const from = text.indexOf(expression);
    return {
      kind, slotKind: "scalar", parameterKey: "x",
      statement: { documentId: f.root.documentId, localIdentity: f.graph.nodes.get(f.root.documentId)!.artifact.statementIdByStatementIndex.get(10)! },
      range: { from, to: from + expression.length }, expectedText: expression
    };
  };

  it.each(["identifier", "typed-element"] as const)("refuses stale %s receipts before either action, and fresh latest succeeds", async kind => {
    const original = await fixture(currentText);
    const captured = captureSourceOperationReceipt({ source: original.root, compiled: original.compiled }, selectionFor(kind, original));
    if (captured.status !== "ready") throw new Error(JSON.stringify(captured));
    const newerSaved = await fixture(currentText, 7, saved.replace("20", "21"), "saved-2");
    const sameFingerprintChangedBytes = await fixture(currentText, 7, saved.replace("20", "21"), "saved-1", rootId, {
      root: original.graph.nodes.get(rootId)!.artifact.statementIdByStatementIndex,
      saved: original.graph.nodes.get(libraryId)!.artifact.statementIdByStatementIndex
    });
    const onlyFingerprintChanged = await fixture(currentText, 7, saved, "saved-2", rootId, {
      root: original.graph.nodes.get(rootId)!.artifact.statementIdByStatementIndex,
      saved: original.graph.nodes.get(libraryId)!.artifact.statementIdByStatementIndex
    });
    const newRevision = await fixture(currentText, 8);
    const revisedText = await fixture(currentText.replace("dy: 6", "dy: 7"));
    const otherDoc = await fixture(currentText, 7, saved, "saved-1", documentIdFromHost("other-root"));
    const replay = await fixture(currentText, 7, saved, "saved-1", rootId, {
      root: original.graph.nodes.get(rootId)!.artifact.statementIdByStatementIndex,
      saved: original.graph.nodes.get(libraryId)!.artifact.statementIdByStatementIndex
    });
    const corrupted = kind === "identifier"
      ? { ...captured.receipt, selection: { kind, position: currentText.indexOf("Local = Maker") + "Local = ".length + 1 } as const }
      : { ...captured.receipt, selection: { ...selectionFor(kind, original), statement: {
        documentId: rootId, localIdentity: original.graph.nodes.get(rootId)!.artifact.statementIdByStatementIndex.get(9)!
      } } as SourceOperationSelection };
    let candidateCalls = 0;
    let confirmationCalls = 0;
    let editedText = currentText;
    const run = (f: typeof original, receipt = captured.receipt, phase: "candidate" | "confirmation" = "candidate") =>
      withCurrentSourceOperationReceipt({ compiled: f.compiled, source: f.root }, receipt, () => {
        if (phase === "candidate") {
          candidateCalls++;
          const next = f.root.normalizedSource.replace("dy: 6", "dy: 8");
          return prepareSourceSemanticGraphCandidate(next, f.compiled, f.compiled.statementMap!.statementIdByStatementIndex);
        }
        confirmationCalls++;
        editedText = f.root.normalizedSource.replace("dy: 6", "dy: 8");
        return null;
      });
    for (const phase of ["candidate", "confirmation"] as const) {
      for (const [scenario, reason] of [
        [newerSaved, "saved-graph"], [sameFingerprintChangedBytes, "saved-graph"], [onlyFingerprintChanged, "saved-graph"], [newRevision, "document"],
        [revisedText, "document"], [otherDoc, "document"]
      ] as const) {
        expect(run(scenario, captured.receipt, phase)).toEqual({ status: "stale", reason });
      }
      expect(run(original, corrupted, phase)).toMatchObject({ status: "stale" });
      if (kind === "typed-element" && captured.receipt.selection.kind === "typed-element") {
        const { range } = captured.receipt.selection;
        const shifted = { ...captured.receipt, selection: {
          ...captured.receipt.selection, range: { from: range.from, to: range.to - 4 },
          expectedText: currentText.slice(range.from, range.to - 4)
        } };
        expect(run(original, shifted, phase)).toEqual({ status: "stale", reason: "typed-site" });
      }
    }
    expect({ candidateCalls, confirmationCalls, editedText }).toEqual({ candidateCalls: 0, confirmationCalls: 0, editedText: currentText });
    // An independently reconstructed identical graph remains usable.
    const before = run(replay);
    expect(before).toMatchObject({ status: "ready", value: { context: { valid: true } } });
    // Saved source changes after candidate creation but before confirmation.
    expect(run(newerSaved, captured.receipt, "confirmation")).toEqual({ status: "stale", reason: "saved-graph" });
    expect(confirmationCalls).toBe(0);
    const fresh = captureSourceOperationReceipt({ source: newerSaved.root, compiled: newerSaved.compiled }, selectionFor(kind, newerSaved));
    if (fresh.status !== "ready") throw new Error(JSON.stringify(fresh));
    expect(run(newerSaved, fresh.receipt)).toMatchObject({ status: "ready", value: { context: { valid: true } } });
    expect(run(newerSaved, fresh.receipt, "confirmation")).toEqual({ status: "ready", value: null });
    expect({ candidateCalls, confirmationCalls, editedText }).toEqual({
      candidateCalls: 2, confirmationCalls: 1, editedText: currentText.replace("dy: 6", "dy: 8")
    });
  });
  it("uses the same gate for a local current graph with no saved dependencies", async () => {
    const text = "nui 1\npoint A = coordinate(x: 2, y: 3)\npoint B = coordinate(x: A#x + 4, y: A#y)";
    const f = await fixture(text);
    const current = { compiled: f.compiled, source: f.root };
    const from = text.indexOf("A#x + 4");
    const id = f.graph.nodes.get(rootId)!.artifact.statementIdByStatementIndex.get(2)!;
    for (const selection of [
      { kind: "identifier", position: from },
      { kind: "typed-element", slotKind: "scalar", parameterKey: "x", expectedText: "A#x + 4",
        range: { from, to: from + 7 }, statement: { documentId: rootId, localIdentity: id } }
    ] as const) {
      const capture = captureSourceOperationReceipt(current, selection);
      if (capture.status !== "ready") throw new Error(JSON.stringify(capture));
      expect(withCurrentSourceOperationReceipt(current, capture.receipt, resolved => resolved.kind))
        .toEqual({ status: "ready", value: selection.kind });
    }
  });

  it("refuses mixed genuine compiler analysis and saved graph even when the root is unchanged", async () => {
    const expression = "Remote.P#x + 4";
    const text = local + "\npoint Expr = coordinate(x: " + expression + ", y: Remote.P#y)";
    const old = await fixture(text);
    const rootIds = old.graph.nodes.get(rootId)!.artifact.statementIdByStatementIndex;
    const newer = await fixture(text, 7, saved.replace("20", "21"), "saved-2", rootId, {
      root: rootIds,
      saved: new Map([...old.graph.nodes.get(libraryId)!.artifact.statementIdByStatementIndex].map(([index, id]) => [index, "new:" + id]))
    });
    const from = text.indexOf(expression);
    const selections: SourceOperationSelection[] = [
      { kind: "identifier", position: from + "Remote.".length },
      { kind: "typed-element", slotKind: "scalar", parameterKey: "x",
        statement: { documentId: rootId, localIdentity: rootIds.get(10)! },
        range: { from, to: from + expression.length }, expectedText: expression }
    ];
    for (const selection of selections) {
      const original = { source: old.root, compiled: old.compiled };
      const current = { source: newer.root, compiled: newer.compiled };
      const before = captureSourceOperationReceipt(original, selection);
      const after = captureSourceOperationReceipt(current, selection);
      if (before.status !== "ready" || after.status !== "ready") throw new Error(JSON.stringify({ before, after }));
      const mixed = { source: old.root, compiled: { ...newer.compiled, moduleRuntimeContext: old.compiled.moduleRuntimeContext } };
      const swappedAnalysis = { source: old.root, compiled: { ...old.compiled, moduleSemanticAnalysis: newer.compiled.moduleSemanticAnalysis,
        sourceSemanticAnalysis: newer.compiled.sourceSemanticAnalysis } };
      expect(queryAuthoredSourceOperationOwner({
        ...mixed, range: { from, to: from + expression.length }, expectedText: expression
      })).toEqual({ status: "stale", reason: "graph" });
      expect(captureSourceOperationReceipt(mixed, selection)).toMatchObject({ status: "stale" });
      let candidateCalls = 0;
      let confirmationCalls = 0;
      for (const forged of [mixed, swappedAnalysis]) {
        expect(withCurrentSourceOperationReceipt(forged, before.receipt, () => ++candidateCalls)).toMatchObject({ status: "stale" });
        expect(withCurrentSourceOperationReceipt(forged, before.receipt, () => ++confirmationCalls)).toMatchObject({ status: "stale" });
      }
      expect(candidateCalls).toBe(0);
      expect(confirmationCalls).toBe(0);
      expect(withCurrentSourceOperationReceipt(current, after.receipt, () => ++confirmationCalls))
        .toEqual({ status: "ready", value: 1 });
    }
  });

});

describe("#2963 declaration / materialization facts", () => {
  it("retains exact separate document and lexical owners for multiple same-named occurrences", async () => {
    const { compiled } = await fixture();
    const points = compiled.document!.elements.filter(element => element.type === "freePoint" && element.name === "P");
    expect(points).toHaveLength(2);
    const facts = points.map(point => queryRuntimeDeclarationFacts(compiled, point.id));
    expect(facts.map(result => result.status)).toEqual(["ready", "ready"]);
    const ready = facts.flatMap(result => result.status === "ready" ? [result.facts] : []);
    expect(ready.map(result => result.owner.statement.documentId)).toEqual([rootId, libraryId]);
    expect(ready.map(result => result.lexicalScopes.map(scope => scope.kind))).toEqual([
      ["module", "root"], ["module", "root"]
    ]);
    expect(ready.map(result => result.owner.range.from)).toEqual([local.indexOf("P ="), saved.indexOf("P =")]);
    expect(points[0]!.id).not.toEqual(points[1]!.id);
    expect(queryRuntimeDeclarationFacts(compiled, "forged")).toEqual({ status: "missing", reason: "statement" });
  });
});

it.each([
  "transformCopy C(startPoint: (0,0), endPoint: (20,0), parts: [First: L, Second: L])",
  "extract C(source: L, parts: [First: start..end, Second: start..end])"
])("proves each generated name without loosening equal statement envelope proof: %s", async declaration => {
  const text = [
    "nui 1", 'import "./library.nui" as lib',
    "instance Remote = lib::Maker()", "line L = segment(start: (0,0), end: (10,0))",
    declaration
  ].join("\n");
  const { root, compiled } = await fixture(text);
  const members = ["First", "Second"].map(name => compiled.document!.elements.find(element => element.name === name)!);
  const facts = members.map(member => queryRuntimeDeclarationFacts(compiled, member.id));
  expect(facts.every(result => result.status === "ready")).toBe(true);
  if (facts[0]?.status !== "ready" || facts[1]?.status !== "ready") throw Error("Missing named part facts");
  expect(facts[0].facts.owner.statement).not.toEqual(facts[1].facts.owner.statement);
  for (const [i, name] of ["First", "Second"].entries()) {
    const result = facts[i]!;
    if (result.status !== "ready") throw Error("Missing named member");
    const { owner } = result.facts;
    const from = text.indexOf(name + ":");
    expect(owner.range).toEqual({ from, to: from + name.length });
    const input = { compiled, source: root, expectedText: name, range: owner.range, expectedStatement: owner.statement };
    expect(queryAuthoredSourceOperationOwner(input)).toEqual({ status: "ambiguous", reason: "statement" });
    expect(queryAuthoredSourceDeclarationNameOwner(input).status).toBe("ready");
    const other = facts[1 - i]!;
    if (other.status !== "ready") throw Error("Missing sibling member");
    expect(queryAuthoredSourceDeclarationNameOwner({ ...input, expectedStatement: other.facts.owner.statement })).toEqual({
      status: "stale", reason: "owner"
    });
    const forged = [...compiled.statements];
    const original = forged[owner.statementIndex]!;
    const sibling = other.facts.owner.statementIndex;
    forged[sibling] = { ...forged[sibling]!, namePhysicalSpan: original.namePhysicalSpan };
    expect(queryAuthoredSourceDeclarationNameOwner({ ...input, compiled: { ...compiled, statements: forged } })).toEqual({
      status: "ambiguous", reason: "range"
    });

  }
});
