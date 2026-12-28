import { isLastGoodDslDocument, reconcileStatements } from "@nuinuicad/nui-language/document";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { evaluateElements } from "../geometry/evaluate";
import { describe, expect, it } from "vitest";
import { compileDslDocument, planDslRenameEditsResult, queryDslCompletion, createDslSemanticOccurrenceIndex } from "@nuinuicad/nui-language";
import { createModuleRuntimeContext, queryDslGeometryHoverTarget,queryDslGeometryHoverDeclarationRange,sourceOwnerByRuntimeElementId,isInsideGeneratedForGroup } from "@nuinuicad/nui-language";
import {
  analyzeMultiDocumentModuleSemantics,
  moduleDeclarationContributor,createDslHoverQueryView
} from "@nuinuicad/nui-language/workspace";
import {
  analyzeMultiDocumentSource,
  buildMultiDocumentImportGraph,
  SavedDocumentArtifactCache,
  type MultiDocumentImportGraph,
  type MultiDocumentSavedSourceLoader,
  type SavedDependencyLoadResult
} from "@nuinuicad/nui-language/workspace";
import {
  buildMultiDocumentSemanticOccurrenceIndex,
  planMultiDocumentRename,
  queryMultiDocumentDefinition,
  queryMultiDocumentReferences
} from "@nuinuicad/nui-language/workspace";
import {
  createMultiDocumentModuleIdentityResolver,
  createMultiDocumentModuleRenameDocumentProof,
  projectMultiDocumentModuleSemanticDocumentView
} from "@nuinuicad/nui-language/workspace";
import {
  documentIdFromHost,
  savedSourceFingerprintFromHost,
  type DocumentId,
  type DependencySavedSourceSnapshot,
  type RootCurrentSourceSnapshot
} from "@nuinuicad/nui-language/workspace";

const rootSource = (id: string, source: string, sourceRevision = 1): RootCurrentSourceSnapshot => ({
  kind: "root-current",
  documentId: documentIdFromHost(id),
  normalizedSource: source,
  sourceRevision
});

const savedSource = (
  id: string,
  fingerprint: string,
  source: string
): DependencySavedSourceSnapshot => ({
  kind: "dependency-saved",
  documentId: documentIdFromHost(id),
  savedSourceFingerprint: savedSourceFingerprintFromHost(fingerprint),
  normalizedSource: source
});

const loaderFrom = (
  table: ReadonlyMap<string, DependencySavedSourceSnapshot | Exclude<SavedDependencyLoadResult, { status: "loaded" }>>
): MultiDocumentSavedSourceLoader => ({
  async loadSavedDependency(importerDocumentId, relativePath) {
    const result = table.get(`${importerDocumentId}|${relativePath}`);
    if (!result) return { status: "failed", reason: "missing" };
    return "kind" in result ? { status: "loaded", snapshot: result } : result;
  }
});

const buildRoot = async (
  root: RootCurrentSourceSnapshot,
  dependencies: ReadonlyMap<string, DependencySavedSourceSnapshot>,
  rootStatementIdByStatementIndex?: ReadonlyMap<number, string>,
  cache?: SavedDocumentArtifactCache,
  authored?: true
) => {
  const graph = await buildMultiDocumentImportGraph({
    root,
    loader: loaderFrom(dependencies),
    cache,
    stagedAuthoredEndpoint: authored,
    declarationContributors: [moduleDeclarationContributor],
    rootStatementIdByStatementIndex
  });
  const analysis = analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: authored });
  const context = createModuleRuntimeContext(graph, analysis);
  const node = graph.nodes.get(root.documentId)!;
  const compiled = compileDslDocument(root.normalizedSource, {
    preparsed: node.artifact.parsed,
    sourceRevision: root.sourceRevision,
    assignedStatementIds: node.artifact.statementIdByStatementIndex,
    moduleRuntimeContext: context,
    stagedRootScalarReferenceRoles: authored
  });
  return { graph, analysis, context, compiled };
};

it("#3203 graph nominal field authority rejects unproved ordinals and stale owners",async()=>{
  const lib=savedSource("3203-library","3203-library-v1",[
    "nui 1","record Private(xs:number,other:number=5)","record Hidden(xs:number)",
    "export module Factory(){","const P:Private=Private(xs:7)","export {Public:P}","}"
  ].join("\n"));
  const root=rootSource("3203-root",[
    "nui 1",'import "./library.nui" as lib',"instance A=lib::Factory()",
    "point Marker=coordinate(x:A.Public.xs,y:0)"
  ].join("\n"));
  const {compiled,graph}=await buildRoot(root,new Map([[`${root.documentId}|./library.nui`,lib]]),undefined,undefined,true);
  expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
  const occurrence=createDslSemanticOccurrenceIndex(compiled).occurrences.find(row=>row.kind==="reference"&&row.identity.kind==="recordField");
  if(occurrence?.identity.kind!=="recordField")throw Error("Expected exact nominal field occurrence");
  const field=occurrence.identity.field;
  const resolve=createMultiDocumentModuleIdentityResolver(compiled);
  const identity=resolve(occurrence.identity);
  expect(identity?.documentId).toBe(lib.documentId);
  expect(resolve({kind:"recordField",field:{...field,fieldIndex:999}})).toBeNull();
  expect(resolve({kind:"recordField",field:{...field,recordStatementId:"unproved-nominal" as typeof field.recordStatementId}})).toBeNull();
  const view=projectMultiDocumentModuleSemanticDocumentView({compiled,source:root});
  expect(view.publicMemberDeclarations?.filter(row=>row.identity.documentId===lib.documentId&&row.identity.localIdentity.startsWith("recordField:"))).toEqual(
    expect.arrayContaining([expect.objectContaining({identity})]));
  const hidden=graph.nodes.get(lib.documentId)!.artifact.sourceLexicalNamespace.recordSemanticAnalysis?.definitionsByStatementId;
  const hiddenDefinition=[...hidden?.values()??[]].find(row=>row.name==="Hidden")!;
  const hiddenIdentity=resolve({kind:"recordField",field:hiddenDefinition.fields[0]!.identity});
  expect(view.publicMemberDeclarations?.some(row=>row.identity.localIdentity===hiddenIdentity?.localIdentity)).toBe(false);
  // Even a real graph subject cannot be borrowed by a source snapshot
  // with a different revision.
  const stale={...compiled,spans:{...compiled.spans,sourceMap:{...compiled.spans.sourceMap,sourceRevision:root.sourceRevision+1}}};
  expect(createMultiDocumentModuleIdentityResolver(stale)(occurrence.identity)).toBeNull();
});

const authoredIdsFor = (graph: MultiDocumentImportGraph<unknown>, documentId: DocumentId) => {
  const artifact = graph.nodes.get(documentId)!.artifact;
  return artifact.authoredStatementIds ?? artifact.statementIdByStatementIndex;
};

const expectAuthoredIdsEqual = (
  leftGraph: MultiDocumentImportGraph<unknown>,
  leftDocumentId: DocumentId,
  rightGraph: MultiDocumentImportGraph<unknown>,
  rightDocumentId: DocumentId
) => expect([...authoredIdsFor(leftGraph, leftDocumentId)]).toEqual([...authoredIdsFor(rightGraph, rightDocumentId)]);

const libraryText = [
  "nui 1",
  "export module Pocket() {",
  "}"
].join("\n");

const directRootText = [
  "nui 1",
  "import \"./library.nui\" as library",
  "instance use = library::Pocket()"
].join("\n");

const directFixture = async () => {
  const library = savedSource("language-library", "sha256:language-library", libraryText);
  const root = rootSource("language-root", directRootText, 2);
  const rootBundle = await buildRoot(root, new Map([[`${root.documentId}|./library.nui`, library]]));
  const savedLibraryNode = rootBundle.graph.nodes.get(library.documentId)!;
  const moduleIndex = savedLibraryNode.artifact.parsed.statements.findIndex((statement) => statement.kind === "moduleDefinition");
  const moduleId = savedLibraryNode.artifact.statementIdByStatementIndex.get(moduleIndex)!;
  const libraryRoot = rootSource("language-library", libraryText, 7);
  const libraryBundle = await buildRoot(
    libraryRoot,
    new Map(),
    new Map([[moduleIndex, moduleId]])
  );
  const rootView = projectMultiDocumentModuleSemanticDocumentView({ source: root, compiled: rootBundle.compiled });
  const libraryView = projectMultiDocumentModuleSemanticDocumentView({ source: libraryRoot, compiled: libraryBundle.compiled });
  const rootIndex = buildMultiDocumentSemanticOccurrenceIndex({ graph: rootBundle.graph, documentViews: [rootView] });
  const libraryIndex = buildMultiDocumentSemanticOccurrenceIndex({ graph: libraryBundle.graph, documentViews: [libraryView] });
  const proof = createMultiDocumentModuleRenameDocumentProof({
    graph: rootBundle.graph,
    analysis: rootBundle.analysis,
    compiledByDocument: new Map([
      [root.documentId, rootBundle.compiled],
      [libraryRoot.documentId, libraryBundle.compiled]
    ])
  });
  return { library, root, rootBundle, libraryRoot, libraryBundle, rootView, libraryView, rootIndex, libraryIndex, proof };
};

it("#1967 uses the defining saved slots for typed public names and keeps Record field identity", async () => {
  const library = savedSource("typed-export-library", "typed-export-v1", [
    "nui 1", "export record Box(x: number)", "export module Maker(n: number) {",
    "  const Hidden: number = n + 1", "  const PrivateBox: Box = Box(x: n)",
    "  const PrivateList: number[] = [n, n + 1]",
    "  export { Amount: Hidden, Data: PrivateBox, Values: PrivateList }", "}"
  ].join("\n"));
  const root = rootSource("typed-export-caller", [
    "nui 1", 'import "./library.nui" as lib', "instance M = lib::Maker(n: 9)",
    "const R: lib::Box = M.Data",
    "point A = coordinate(x: M.Amount, y: M.Data.x)",
    "point B = coordinate(x: M.Values[0], y: M.Values.length)"
  ].join("\n"));
  const { graph, compiled, analysis } = await buildRoot(root, new Map([[root.documentId + "|./library.nui", library]]),
    undefined, undefined, true);
  expect(compiled.diagnostics.filter(row => row.severity === "error")).toEqual([]);
  const view = projectMultiDocumentModuleSemanticDocumentView({ source: root, compiled });
  const index = buildMultiDocumentSemanticOccurrenceIndex({ graph, documentViews: [view] });
  for (const [selector, name] of [
    ["M.Amount", "Amount"], ["M.Data\n", "Data"], ["M.Data.x", "Data"], ["M.Values[0]", "Values"], ["M.Values.length", "Values"]
  ] as const) {
    const from = root.normalizedSource.indexOf(selector) + 2;
    const left = library.normalizedSource.indexOf(name + ":");
    expect.soft(queryMultiDocumentDefinition({ index, documentId: root.documentId, position: from + 1 }), selector)
      .toMatchObject({
        reference: { range: { from, to: from + name.length } },
        target: { source: { documentId: library.documentId }, range: { from: left, to: left + name.length } }
      });
  }
  const field = root.normalizedSource.indexOf("M.Data.x") + "M.Data.".length;
  const fieldIdentity = view.occurrences.find(row => row.kind === "reference" && row.range.from === field &&
    row.range.to === field + 1)?.identity;
  expect(fieldIdentity?.localIdentity).toMatch(/^recordField:/);
  const makerSource = rootSource(library.documentId, library.normalizedSource);
  const maker = await buildRoot(makerSource, new Map(),
    graph.nodes.get(library.documentId)?.artifact.statementIdByStatementIndex, undefined, true);
  const makerIndex = buildMultiDocumentSemanticOccurrenceIndex({
    graph: maker.graph, documentViews: [projectMultiDocumentModuleSemanticDocumentView({ source: makerSource, compiled: maker.compiled })]
  });
  for (const [name, selectors] of [
    ["Amount", ["M.Amount"]], ["Data", ["M.Data\n", "M.Data.x"]],
    ["Values", ["M.Values[0]", "M.Values.length"]]
  ] as const) {
    const offsets = selectors.map(selector => root.normalizedSource.indexOf(selector) + 2);
    const left = library.normalizedSource.indexOf(name + ":");
    const newName = "New" + name;
    const rename = planMultiDocumentRename({
      index, documentId: root.documentId, position: offsets[0]! + 1, newName,
      reverseImporters: { status: "complete", indexes: [makerIndex] },
      proveDocument: createMultiDocumentModuleRenameDocumentProof({
        graph, analysis, graphs: [maker.graph],
        compiledByDocument: new Map([[root.documentId, compiled], [library.documentId, maker.compiled]])
      })
    });
    if (rename.status !== "ok") {
      expect.soft(rename, name).toMatchObject({ status: "ok" });
      continue;
    }
    const edit = (from: number) => ({ from, to: from + name.length, expectedText: name, newText: newName });
    expect.soft(rename.plan.documents.map(document => [document.source.documentId, document.edits]), name).toEqual([
      [root.documentId, offsets.map(edit)], [library.documentId, [edit(left)]]
    ]);
  }
});

describe("#1890 coordinated public member proof", () => {
  it.each([true, false])("#3325 changes only readers of the exact saved slot in panel operands (%s)", async linked => {
    const text = [
      "nui 1", "export module Pattern() {", "  line Edge=segment(start:(0,0),end:(8,0))",
      "  export { rim: Edge }", "}"
    ].join("\n");
    const library = savedSource("sewing-lib", "sewing-v1", text);
    const source = rootSource("sewing-root", [
      "nui 1", 'import "./lib.nui" as lib', "instance item=lib::Pattern()", "line Dup=from(source:item.rim)",
      "panel P(outline:[A:" + (linked ? "item.rim" : "Dup") + "])"
    ].join("\n"));
    const caller = await buildRoot(source, new Map([[`${source.documentId}|./lib.nui`, library]]), undefined, undefined, true);
    const ownerSource = rootSource(library.documentId, text);
    const ids = caller.graph.nodes.get(library.documentId)!.artifact.statementIdByStatementIndex;
    const owner = await buildRoot(ownerSource, new Map(), ids, undefined, true);
    const indexes = [owner, caller].map(({ graph, compiled }) => {
      expect(compiled.diagnostics).toEqual([]);
      return buildMultiDocumentSemanticOccurrenceIndex({ graph, documentViews: [
        projectMultiDocumentModuleSemanticDocumentView({ source: graph.rootSource, compiled })
      ] });
    });
    const plan = planMultiDocumentRename({
      index: indexes[0], documentId: library.documentId, position: text.indexOf("rim:") + 1, newName: "Changed",
      reverseImporters: { status: "complete", indexes: [indexes[1]] },
      proveDocument: createMultiDocumentModuleRenameDocumentProof({
        graph: owner.graph, analysis: owner.analysis, graphs: [caller.graph],
        compiledByDocument: new Map([[source.documentId, caller.compiled], [library.documentId, owner.compiled]])
      })
    });
    expect(plan.status).toBe("ok");
    if (plan.status === "ok") expect(plan.plan.documents.find(doc => doc.source.documentId === source.documentId)?.edits)
      .toHaveLength(linked ? 2 : 1);
  });

  it("#1967 follows only the exact saved public slot, not a same-named foreign slot or the internal target", async () => {
    const memberText = [
      "nui 1", "export module Marker() {",
      "  namespace Inner {", "    point Hidden = coordinate(x: 2, y: 3)", "  }",
      "  export { Tip: Inner::Hidden }", "}"
    ].join("\n");
    const left = savedSource("slot-left", "left-slot-v1", memberText);
    const right = savedSource("slot-right", "right-slot-v1", memberText.replace("x: 2", "x: 8"));
    const root = rootSource("slot-caller", [
      "nui 1", 'import "./left.nui" as left', 'import "./right.nui" as right',
      "instance A = left::Marker()", "instance B = right::Marker()",
      "line Use = segment(start: A.Tip, end: B.Tip)",
      "point Again = from(source: A.Tip)"
    ].join("\n"));
    const ids = new Map([0, 1, 2, 3, 4, 5, 6].map(index => [index, `shared-slot:${index}`]));
    const cache = new SavedDocumentArtifactCache();
    for (const source of [left, right]) cache.set(analyzeMultiDocumentSource(source, {
      declarationContributors: [moduleDeclarationContributor], statementIdByStatementIndex: ids, stagedAuthoredEndpoint: true
    }), true);
    const caller = await buildRoot(root, new Map([
      [`${root.documentId}|./left.nui`, left], [`${root.documentId}|./right.nui`, right]
    ]), undefined, cache, true);
    expect(caller.compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    const callerView = projectMultiDocumentModuleSemanticDocumentView({ source: root, compiled: caller.compiled });
    const index = buildMultiDocumentSemanticOccurrenceIndex({ graph: caller.graph, documentViews: [callerView] });
    const range = (from: number) => ({ from, to: from + 3 });
    const a = root.normalizedSource.indexOf("A.Tip") + 2;
    const b = root.normalizedSource.indexOf("B.Tip") + 2;
    const again = root.normalizedSource.lastIndexOf("A.Tip") + 2;
    const slot = memberText.indexOf("Tip:");
    const leftDefinition = queryMultiDocumentDefinition({ index, documentId: root.documentId, position: a + 1 });
    const rightDefinition = queryMultiDocumentDefinition({ index, documentId: root.documentId, position: b + 1 });
    expect(leftDefinition).toMatchObject({
      identity: { documentId: left.documentId },
      target: { source: { documentId: left.documentId, savedSourceFingerprint: left.savedSourceFingerprint }, range: range(slot) }
    });
    expect(rightDefinition).toMatchObject({
      identity: { documentId: right.documentId },
      target: { source: { documentId: right.documentId, savedSourceFingerprint: right.savedSourceFingerprint }, range: range(slot) }
    });
    expect(leftDefinition?.identity.localIdentity).toBe(rightDefinition?.identity.localIdentity);
    expect(queryMultiDocumentReferences({ index, documentId: root.documentId, position: a + 1 })).toBeNull();
    const references = queryMultiDocumentReferences({
      index, documentId: root.documentId, position: a + 1, reverseImporters: { status: "complete", indexes: [] }
    });
    expect(references?.references.map(item => [item.source.documentId, item.range]))
      .toEqual([[root.documentId, range(a)], [root.documentId, range(again)]]);
    expect(queryMultiDocumentReferences({
      index, documentId: root.documentId, position: a + 1, reverseImporters: { status: "partial", indexes: [] }
    })).toEqual(references);
    expect(queryMultiDocumentReferences({
      index, documentId: root.documentId, position: a + 1, reverseImporters: { status: "incomplete", indexes: [] }
    })).toBeNull();
    const ownerSource = rootSource(left.documentId, memberText);
    const owner = await buildRoot(ownerSource, new Map(), ids, undefined, true);
    const ownerIndex = buildMultiDocumentSemanticOccurrenceIndex({
      graph: owner.graph, documentViews: [projectMultiDocumentModuleSemanticDocumentView({ source: ownerSource, compiled: owner.compiled })]
    });
    const plan = (newName: string, callerIndex = index) => planMultiDocumentRename({
      index: callerIndex, documentId: root.documentId, position: a + 1, newName,
      reverseImporters: { status: "complete", indexes: [ownerIndex] },
      proveDocument: createMultiDocumentModuleRenameDocumentProof({
        graph: caller.graph, analysis: caller.analysis, graphs: [owner.graph],
        compiledByDocument: new Map([[root.documentId, caller.compiled], [left.documentId, owner.compiled]])
      })
    });
    const result = plan("Hidden");
    expect(result).toMatchObject({ status: "ok" });
    if (result.status !== "ok") throw new Error(result.reason);
    expect(result.plan.documents.map(document => [document.source.documentId, document.edits])).toEqual([
      [root.documentId, [a, again].map(from => ({ ...range(from), expectedText: "Tip", newText: "Hidden" }))],
      [left.documentId, [{ ...range(slot), expectedText: "Tip", newText: "Hidden" }]]
    ]);
    expect(plan("Renamed", {
      ...index, occurrences: index.occurrences.filter(item => item.location.range.from !== again ||
        item.location.source.documentId !== root.documentId)
    })).toEqual({ status: "rejected", reason: "unsafe-edit-proof" });
    const dirtyRootIndex = async (source: string, revision: number) => {
      const dirty = rootSource(left.documentId, source, revision);
      const dirtyBundle = await buildRoot(dirty, new Map(), ids, undefined, true);
      return buildMultiDocumentSemanticOccurrenceIndex({
        graph: caller.graph, documentViews: [callerView,
          projectMultiDocumentModuleSemanticDocumentView({ source: dirty, compiled: dirtyBundle.compiled })]
      });
    };
    const relocated = await dirtyRootIndex(memberText.replace("Tip:", "  Tip:"), 2);
    expect(queryMultiDocumentDefinition({ index: relocated, documentId: root.documentId, position: a + 1 }))
      .toMatchObject({ identity: leftDefinition?.identity,
        target: { source: { documentId: left.documentId, sourceRevision: 2 }, range: range(slot + 2) } });
    const dirtyIndex = await dirtyRootIndex(memberText.replace("Tip:", "Moved:"), 3);
    expect(queryMultiDocumentDefinition({ index: dirtyIndex, documentId: root.documentId, position: a + 1 })).toBeNull();
    expect(queryMultiDocumentDefinition({ index: dirtyIndex, documentId: root.documentId, position: b + 1 }))
      .toEqual(rightDefinition);
  });

  it("preserves document ownership and rejects truncated or forged occurrence universes", async () => {
    const authored = true;
    const member = ".";
    const memberText = [
      "nui 1", "export module Marker() {",
      "  point Tip = coordinate(x: 2, y: 3)", "  export { Tip: Tip }", "}"
    ].join("\n");
    const ids = new Map([[0, "shared:version"], [1, "shared:module"], [2, "shared:tip"], [3, "shared:public-table"]]);
    const left = savedSource("member-left", "left-fingerprint", memberText);
    const right = savedSource("member-right", "right-fingerprint", memberText.replace("x: 2", "x: 20"));
    const cache = new SavedDocumentArtifactCache();
    for (const source of [left, right]) cache.set(analyzeMultiDocumentSource(source, {
      declarationContributors: [moduleDeclarationContributor], statementIdByStatementIndex: ids, stagedAuthoredEndpoint: authored
    }), authored);
    const root = rootSource("member-caller", [
      "nui 1", 'import "./left.nui" as left', 'import "./right.nui" as right',
      "instance A = left::Marker()", "instance B = right::Marker()",
      `const First: point = A${member}Tip`,
      `const Second: point = B${member}Tip`,
      "point Untouched = coordinate(x: 9, y: 9)"
    ].join("\n"));
    const caller = await buildRoot(root, new Map([
      [`${root.documentId}|./left.nui`, left], [`${root.documentId}|./right.nui`, right]
    ]), undefined, cache, authored);
    const definingRoot = rootSource(left.documentId, left.normalizedSource);
    const owner = await buildRoot(definingRoot, new Map(), ids, undefined, authored);
    const callerIndex = buildMultiDocumentSemanticOccurrenceIndex({
      graph: caller.graph, documentViews: [projectMultiDocumentModuleSemanticDocumentView({ source: root, compiled: caller.compiled })]
    });
    const ownerIndex = buildMultiDocumentSemanticOccurrenceIndex({
      graph: owner.graph, documentViews: [projectMultiDocumentModuleSemanticDocumentView({ source: definingRoot, compiled: owner.compiled })]
    });
    const makeProof = () => createMultiDocumentModuleRenameDocumentProof({
      graph: caller.graph, analysis: caller.analysis, graphs: [owner.graph],
      compiledByDocument: new Map([[root.documentId, caller.compiled], [left.documentId, owner.compiled]])
    });
    const use = root.normalizedSource.indexOf(`A${member}Tip`) + 1 + member.length;
    const declaration = left.normalizedSource.indexOf("Tip:");
    const doPlan = (index = callerIndex, reverseOwner = ownerIndex) => planMultiDocumentRename({
      index, documentId: root.documentId, position: use, newName: "Renamed", proveDocument: makeProof(),
      reverseImporters: { status: "complete", indexes: [reverseOwner] }
    });
    const result = doPlan();
    expect(result).toMatchObject({ status: "ok" });
    if (result.status !== "ok") throw new Error(result.reason);
    expect(result.plan.documents.map(document => [document.source.documentId, document.edits])).toEqual([
      [root.documentId, [{ from: use, to: use + 3, expectedText: "Tip", newText: "Renamed" }]],
      [left.documentId, [{ from: declaration, to: declaration + 3, expectedText: "Tip", newText: "Renamed" }]]
    ]);

    const otherUse = root.normalizedSource.indexOf(`B${member}Tip`) + 1 + member.length;
    const selected = callerIndex.occurrences.find(occurrence =>
      occurrence.location.range.from === use && occurrence.location.source.documentId === root.documentId)!;
    const forged = { ...selected, location: { ...selected.location, range: { from: otherUse, to: otherUse + 3 } } };
    // Identical token spelling and identical local statement IDs still cannot
    // justify claiming the right document's occurrence as part of the left.
    expect(doPlan({ ...callerIndex, occurrences: [...callerIndex.occurrences, forged] }))
      .toEqual({ status: "rejected", reason: "unsafe-edit-proof" });
    const widened = { ...selected, location: { ...selected.location, range: { from: use - 1 - member.length, to: use + 3 } } };
    expect(doPlan({ ...callerIndex, occurrences: callerIndex.occurrences.map(o => o === selected ? widened : o) }))
      .toEqual({ status: "rejected", reason: "unsafe-edit-proof" });
    const ownerDeclaration = ownerIndex.occurrences.find(o =>
      o.kind === "declaration" && o.location.range.from === declaration && o.identity.localIdentity === selected.identity.localIdentity)!;
    const omitted = { ...ownerIndex, occurrences: ownerIndex.occurrences.filter(o => o !== ownerDeclaration) };
    expect(doPlan(callerIndex, omitted)).toMatchObject({ status: "rejected" });
  });
});

const importedDefiningFixture = async () => {
  const cache = new SavedDocumentArtifactCache();
  const dependency = savedSource("language-defining-dependency", "sha256:language-defining-dependency", [
    "nui 1",
    "export module Helper() {",
    "}"
  ].join("\n"));
  const definingText = [
    "nui 1",
    "import \"./dependency.nui\" as dependency",
    "export module Pocket() {",
    "}",
    "instance helper = dependency::Helper()"
  ].join("\n");
  const defining = savedSource("language-defining-library", "sha256:language-defining-library", definingText);
  const root = rootSource("language-defining-root", [
    "nui 1",
    "import \"./library.nui\" as library",
    "instance use = library::Pocket()"
  ].join("\n"), 4);
  const rootBundle = await buildRoot(root, new Map([
    [`${root.documentId}|./library.nui`, defining],
    [`${defining.documentId}|./dependency.nui`, dependency]
  ]), undefined, cache);
  const savedDefiningNode = rootBundle.graph.nodes.get(defining.documentId)!;
  const definingRoot = rootSource("language-defining-library", definingText, 8);
  const definingBundle = await buildRoot(
    definingRoot,
    new Map([[`${definingRoot.documentId}|./dependency.nui`, dependency]]),
    savedDefiningNode.artifact.statementIdByStatementIndex,
    cache
  );
  expectAuthoredIdsEqual(rootBundle.graph, defining.documentId, definingBundle.graph, definingRoot.documentId);
  expectAuthoredIdsEqual(rootBundle.graph, dependency.documentId, definingBundle.graph, dependency.documentId);
  const rootView = projectMultiDocumentModuleSemanticDocumentView({ source: root, compiled: rootBundle.compiled });
  const definingView = projectMultiDocumentModuleSemanticDocumentView({ source: definingRoot, compiled: definingBundle.compiled });
  const rootIndex = buildMultiDocumentSemanticOccurrenceIndex({ graph: rootBundle.graph, documentViews: [rootView] });
  const definingIndex = buildMultiDocumentSemanticOccurrenceIndex({ graph: definingBundle.graph, documentViews: [definingView] });
  const proof = createMultiDocumentModuleRenameDocumentProof({
    graph: rootBundle.graph,
    analysis: rootBundle.analysis,
    compiledByDocument: new Map([
      [root.documentId, rootBundle.compiled],
      [definingRoot.documentId, definingBundle.compiled]
    ])
  });
  return { root, rootBundle, definingRoot, definingBundle, rootIndex, definingIndex, proof };
};

const definingPublicCollisionFixture = async () => {
  const cache = new SavedDocumentArtifactCache();
  const other = savedSource("language-defining-collision-other", "sha256:language-defining-collision-other", [
    "nui 1",
    "export module Bag() {",
    "}"
  ].join("\n"));
  const definingText = [
    "nui 1",
    "import \"./other.nui\" as other",
    "export module Pocket() {",
    "}",
    "export other::Bag"
  ].join("\n");
  const defining = savedSource("language-defining-collision-library", "sha256:language-defining-collision-library", definingText);
  const root = rootSource("language-defining-collision-root", [
    "nui 1",
    "import \"./library.nui\" as library",
    "instance use = library::Pocket()"
  ].join("\n"), 9);
  const rootBundle = await buildRoot(root, new Map([
    [`${root.documentId}|./library.nui`, defining],
    [`${defining.documentId}|./other.nui`, other]
  ]), undefined, cache);
  const savedDefiningNode = rootBundle.graph.nodes.get(defining.documentId)!;
  const definingRoot = rootSource("language-defining-collision-library", definingText, 10);
  const definingBundle = await buildRoot(
    definingRoot,
    new Map([[`${definingRoot.documentId}|./other.nui`, other]]),
    savedDefiningNode.artifact.statementIdByStatementIndex,
    cache
  );
  expectAuthoredIdsEqual(rootBundle.graph, defining.documentId, definingBundle.graph, definingRoot.documentId);
  expectAuthoredIdsEqual(rootBundle.graph, other.documentId, definingBundle.graph, other.documentId);
  const rootView = projectMultiDocumentModuleSemanticDocumentView({ source: root, compiled: rootBundle.compiled });
  const definingView = projectMultiDocumentModuleSemanticDocumentView({ source: definingRoot, compiled: definingBundle.compiled });
  const rootIndex = buildMultiDocumentSemanticOccurrenceIndex({ graph: rootBundle.graph, documentViews: [rootView] });
  const definingIndex = buildMultiDocumentSemanticOccurrenceIndex({ graph: definingBundle.graph, documentViews: [definingView] });
  const proof = createMultiDocumentModuleRenameDocumentProof({
    graph: rootBundle.graph,
    analysis: rootBundle.analysis,
    compiledByDocument: new Map([
      [root.documentId, rootBundle.compiled],
      [definingRoot.documentId, definingBundle.compiled]
    ])
  });
  return { root, rootBundle, definingRoot, definingBundle, rootIndex, definingIndex, proof };
};

const reExportFixture = async (exampleFirst = false) => {
  const cache = new SavedDocumentArtifactCache();
  const library = savedSource("language-chain-library", "sha256:language-chain-library", libraryText);
  const facade = savedSource("language-chain-facade", "sha256:language-chain-facade", [
    "nui 1",
    ...(exampleFirst ? ["example {", '  import "./demo.nui" as library', "  instance Trial = library::Pocket()", "}"] : []),
    "import \"./library.nui\" as library",
    "export library::Pocket"
  ].join("\n"));
  const root = rootSource("language-chain-root", [
    "nui 1",
    "import \"./facade.nui\" as facade",
    "instance use = facade::Pocket()"
  ].join("\n"), 3);
  const rootBundle = await buildRoot(root, new Map([
    [`${root.documentId}|./facade.nui`, facade],
    [`${facade.documentId}|./library.nui`, library]
  ]), undefined, cache);
  const savedFacadeNode = rootBundle.graph.nodes.get(facade.documentId)!;
  const savedLibraryNode = rootBundle.graph.nodes.get(library.documentId)!;
  const facadeModuleIndex = savedFacadeNode.artifact.parsed.statements.findIndex((statement) => statement.kind === "fileReExport");
  const libraryModuleIndex = savedLibraryNode.artifact.parsed.statements.findIndex((statement) => statement.kind === "moduleDefinition");
  const facadeRoot = rootSource("language-chain-facade", facade.normalizedSource, 8);
  const facadeDeps = new Map([[`${facadeRoot.documentId}|./library.nui`, library]]);
  if (exampleFirst) facadeDeps.set(`${facadeRoot.documentId}|./demo.nui`,
    savedSource("language-chain-demo", "sha256:language-chain-demo", [
      "nui 1", "export module Pocket() {", "  line Distinct = segment(start: (0, 0), end: (99, 0))", "}"
    ].join("\n")));
  const facadeBundle = await buildRoot(
    facadeRoot,
    facadeDeps,
    new Map([[facadeModuleIndex, savedFacadeNode.artifact.statementIdByStatementIndex.get(facadeModuleIndex)!]]),
    cache
  );
  const libraryRoot = rootSource("language-chain-library", libraryText, 9);
  const libraryBundle = await buildRoot(
    libraryRoot,
    new Map(),
    new Map([[libraryModuleIndex, savedLibraryNode.artifact.statementIdByStatementIndex.get(libraryModuleIndex)!]]),
    cache
  );
  const rootView = projectMultiDocumentModuleSemanticDocumentView({ source: root, compiled: rootBundle.compiled });
  const rootIndex = buildMultiDocumentSemanticOccurrenceIndex({ graph: rootBundle.graph, documentViews: [rootView] });
  const facadeIndex = buildMultiDocumentSemanticOccurrenceIndex({ graph: facadeBundle.graph });
  const libraryView = projectMultiDocumentModuleSemanticDocumentView({ source: libraryRoot, compiled: libraryBundle.compiled });
  const libraryIndex = buildMultiDocumentSemanticOccurrenceIndex({ graph: libraryBundle.graph, documentViews: [libraryView] });
  const proof = createMultiDocumentModuleRenameDocumentProof({
    graph: rootBundle.graph,
    analysis: rootBundle.analysis,
    graphs: [facadeBundle.graph],
    compiledByDocument: new Map([
      [root.documentId, rootBundle.compiled],
      [facadeRoot.documentId, facadeBundle.compiled],
      [libraryRoot.documentId, libraryBundle.compiled]
    ])
  });
  return { library, facade, root, rootBundle, facadeRoot, facadeBundle, libraryRoot, libraryBundle, rootView, rootIndex, facadeIndex, libraryIndex, proof };
};

describe("host-neutral multi-document Module language adapter", () => {
  it("projects direct imported calls and definitions through one original identity", async () => {
    const fixture = await directFixture();
    const callOffset = directRootText.lastIndexOf("Pocket") + 1;
    const definition = fixture.rootBundle.analysis.analysesByDocument
      .get(fixture.library.documentId)!.definitions.find((candidate) => candidate.name === "Pocket")!;
    const result = queryMultiDocumentDefinition({
      index: fixture.rootIndex,
      documentId: fixture.root.documentId,
      position: callOffset
    });

    expect(result).toMatchObject({ identity: definition.identity });
    expect(result?.target.source.documentId).toBe(fixture.library.documentId);
    expect(fixture.rootView.occurrences).toEqual(expect.arrayContaining([{
      kind: "reference",
      identity: definition.identity,
      range: { from: callOffset - 1, to: callOffset - 1 + "Pocket".length }
    }]));
  });

  it("#2256 projects the private record to its graph declaration and keeps the exact rename proof", async () => {
    const text = [
      "nui 1", 'import "./library.nui" as lib', "instance P = lib::Part()",
      "record seamSize(wide: number = 7)", "const S: seamSize = seamSize()"
    ].join("\n");
    const root = rootSource("2256-root", text);
    const library = savedSource("2256-library", "2256-library-v1", [
      "nui 1", "record seamSize(wide: number = 22)",
      "export module Part() {", "  point A = coordinate(x: 0, y: 0)", "  export { A: A }", "}"
    ].join("\n"));
    const dependencies = new Map([["2256-root|./library.nui", library]]);
    const cache = new SavedDocumentArtifactCache();
    const { graph, compiled, context } = await buildRoot(root, dependencies, undefined, cache);
    expect(graph.valid).toBe(true);
    expect(context.valid).toBe(true);
    expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);

    const offsets = ["record ", "const S: ", " = "].map(anchor => text.indexOf(anchor + "seamSize") + anchor.length);
    const declaration = graph.nodes.get(root.documentId)?.artifact.declarations.find(item =>
      item.family === "record" && item.declaration.range.from === offsets[0]);
    expect(declaration?.identity.documentId).toBe(root.documentId);
    const view = projectMultiDocumentModuleSemanticDocumentView({ source: root, compiled });
    const index = buildMultiDocumentSemanticOccurrenceIndex({ graph, documentViews: [view] });
    const declarations = index.occurrences.filter(item =>
      item.location.source.documentId === root.documentId && item.location.range.from === offsets[0] &&
      item.location.range.to === offsets[0]! + "seamSize".length);
    expect.soft(declarations.map(item => item.identity)).toEqual([declaration?.identity]);

    const snapshot = {
      source: { normalizedSource: text, sourceRevision: root.sourceRevision },
      semantic: { sourceRevision: root.sourceRevision, compiled }
    };
    const expectedEdits = offsets.map(from => ({
      from, to: from + "seamSize".length, expectedText: "seamSize", newText: "seamSizeRenamed"
    }));
    for (const offset of offsets) {
      expect.soft(planDslRenameEditsResult(snapshot, offset + 1, "seamSizeRenamed")).toMatchObject({
        status: "ok", plan: { edits: expectedEdits }
      });
      expect.soft(planDslRenameEditsResult(snapshot, offset + 1, "S")).toMatchObject({
        status: "rejected", rejection: { reason: "same-scope-collision", conflictingName: "S", conflictingLine: 5 }
      });
    }
    expect(planDslRenameEditsResult({
      ...snapshot, source: { ...snapshot.source, sourceRevision: root.sourceRevision + 1 }
    }, offsets[0]! + 1, "seamSizeRenamed")).toMatchObject({ status: "rejected", rejection: { reason: "unavailable" } });

    const edited = expectedEdits.reduceRight((source, edit) =>
      source.slice(0, edit.from) + edit.newText + source.slice(edit.to), text);
    const after = await buildRoot(rootSource("2256-root", edited, root.sourceRevision + 1), dependencies,
      compiled.statementMap?.statementIdByStatementIndex, cache);
    expect(after.context.valid).toBe(true);
    expect(after.compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
    const beforeRecord = compiled.sourceLexicalNamespace?.recordSemanticAnalysis?.definitionsByStatementIndex.get(3);
    expect(beforeRecord).toMatchObject({ name: "seamSize", fields: [{ name: "wide", type: { kind: "number" } }] });
    const afterRecord = after.compiled.sourceLexicalNamespace?.recordSemanticAnalysis?.definitionsByStatementIndex.get(3);
    expect(afterRecord).toMatchObject({ ...beforeRecord, name: "seamSizeRenamed",
      fields: [expect.objectContaining({ identity: beforeRecord?.fields[0]?.identity, name: "wide",
        type: { kind: "number" }, defaultInitializer: expect.objectContaining({ text: "7" }) })] });
    expect(after.compiled.moduleSemanticAnalysis?.instances[0]?.callee?.definitionIdentity)
      .toEqual(compiled.moduleSemanticAnalysis?.instances[0]?.callee?.definitionIdentity);
  });

  it("keeps non-Module defaults and exact same-file Module ownership", async () => {
    const fixture = await directFixture();
    const resolver = createMultiDocumentModuleIdentityResolver(fixture.rootBundle.compiled);
    expect(resolver({ kind: "source", statementId: "other" })).toEqual({
      documentId: fixture.root.documentId,
      localIdentity: "source:other"
    });
    const declaration = fixture.libraryBundle.analysis.root?.definitions.find((candidate) => candidate.name === "Pocket");
    expect(declaration).toBeDefined();
    if (!declaration) return;
    expect(fixture.libraryView.occurrences).toEqual(expect.arrayContaining([{
      kind: "declaration",
      identity: declaration.identity,
      range: { from: libraryText.indexOf("Pocket"), to: libraryText.indexOf("Pocket") + "Pocket".length }
    }]));

    const localText = [
      "nui 1",
      "export module Local() {",
      "}",
      "instance use = Local()"
    ].join("\n");
    const localRoot = rootSource("language-local", localText, 1);
    const localBundle = await buildRoot(localRoot, new Map());
    const localView = projectMultiDocumentModuleSemanticDocumentView({ source: localRoot, compiled: localBundle.compiled });
    const localIndex = buildMultiDocumentSemanticOccurrenceIndex({ graph: localBundle.graph, documentViews: [localView] });
    const localDefinition = localBundle.analysis.root?.definitions.find((candidate) => candidate.name === "Local");
    expect(localDefinition).toBeDefined();
    if (!localDefinition) return;
    const localCall = localText.lastIndexOf("Local") + 1;
    const localResult = queryMultiDocumentDefinition({
      index: localIndex,
      documentId: localRoot.documentId,
      position: localCall
    });
    expect(localResult).toMatchObject({ identity: localDefinition.identity });
    expect(localResult?.target.source.documentId).toBe(localRoot.documentId);

    const localPlan = planMultiDocumentRename({
      index: localIndex,
      documentId: localRoot.documentId,
      position: localCall,
      newName: "RenamedLocal",
      reverseImporters: { status: "complete", indexes: [] },
      proveDocument: createMultiDocumentModuleRenameDocumentProof({
        graph: localBundle.graph,
        analysis: localBundle.analysis,
        compiledByDocument: new Map([[localRoot.documentId, localBundle.compiled]])
      })
    });
    expect(localPlan.status).toBe("ok");
    if (localPlan.status === "ok") expect(localPlan.plan.documents[0]?.edits).toHaveLength(2);
  });

  it("fails Definition and References closed for invalid or stale semantic projection", async () => {
    const fixture = await directFixture();
    const callOffset = directRootText.lastIndexOf("Pocket") + 1;
    const invalidView = projectMultiDocumentModuleSemanticDocumentView({
      source: fixture.root,
      compiled: fixture.rootBundle.compiled,
      valid: false
    });
    const invalidIndex = buildMultiDocumentSemanticOccurrenceIndex({ graph: fixture.rootBundle.graph, documentViews: [invalidView] });
    expect(queryMultiDocumentDefinition({ index: invalidIndex, documentId: fixture.root.documentId, position: callOffset })).toBeNull();

    const staleRoot = rootSource("language-root", directRootText, fixture.root.sourceRevision + 1);
    const staleView = projectMultiDocumentModuleSemanticDocumentView({ source: staleRoot, compiled: fixture.rootBundle.compiled });
    const staleIndex = buildMultiDocumentSemanticOccurrenceIndex({ graph: fixture.rootBundle.graph, documentViews: [staleView] });
    expect(queryMultiDocumentDefinition({ index: staleIndex, documentId: fixture.root.documentId, position: callOffset })).toBeNull();
    expect(queryMultiDocumentReferences({
      index: fixture.libraryIndex,
      documentId: fixture.libraryRoot.documentId,
      position: libraryText.indexOf("Pocket") + 1,
      reverseImporters: { status: "incomplete" }
    })).toBeNull();
  });

  it("joins defining, re-export, and final imported call occurrences through the original identity", async () => {
    const fixture = await reExportFixture();
    const definition = fixture.rootBundle.analysis.analysesByDocument
      .get(fixture.library.documentId)!.definitions.find((candidate) => candidate.name === "Pocket")!;
    const callOffset = fixture.root.normalizedSource.lastIndexOf("Pocket") + 1;
    const definitionResult = queryMultiDocumentDefinition({
      index: fixture.rootIndex,
      documentId: fixture.root.documentId,
      position: callOffset
    });
    expect(definitionResult).toMatchObject({ identity: definition.identity });

    const references = queryMultiDocumentReferences({
      index: fixture.libraryIndex,
      documentId: fixture.libraryRoot.documentId,
      position: libraryText.indexOf("Pocket") + 1,
      reverseImporters: {
        status: "complete",
        indexes: [fixture.facadeIndex, fixture.rootIndex]
      }
    });
    expect(references?.identity).toEqual(definition.identity);
    expect(references?.references).toHaveLength(2);
    expect(references?.references.map((reference) => reference.source.documentId)).toEqual([
      fixture.facadeRoot.documentId,
      fixture.root.documentId
    ]);
  });

  it("plans exact direct imported Module rename edits atomically", async () => {
    const fixture = await directFixture();
    const result = planMultiDocumentRename({
      index: fixture.libraryIndex,
      documentId: fixture.libraryRoot.documentId,
      position: libraryText.indexOf("Pocket") + 1,
      newName: "Bag",
      reverseImporters: { status: "complete", indexes: [fixture.rootIndex] },
      proveDocument: fixture.proof
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.plan.documents).toHaveLength(2);
    expect(result.plan.documents.flatMap((document) => document.edits).map((edit) => [edit.expectedText, edit.newText])).toEqual([
      ["Pocket", "Bag"],
      ["Pocket", "Bag"]
    ]);
  });

  it("keeps defining-document imported Module semantics during candidate validation", async () => {
    const fixture = await importedDefiningFixture();
    const result = planMultiDocumentRename({
      index: fixture.definingIndex,
      documentId: fixture.definingRoot.documentId,
      position: fixture.definingRoot.normalizedSource.indexOf("Pocket") + 1,
      newName: "Bag",
      reverseImporters: { status: "complete", indexes: [fixture.rootIndex] },
      proveDocument: fixture.proof
    });

    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.plan.documents.flatMap((document) => document.edits).map((edit) => [edit.expectedText, edit.newText])).toEqual([
      ["Pocket", "Bag"],
      ["Pocket", "Bag"]
    ]);
  });

  it("plans exact defining, facade, and final importer edits for a re-export chain", async () => {
    const fixture = await reExportFixture();
    const result = planMultiDocumentRename({
      index: fixture.libraryIndex,
      documentId: fixture.libraryRoot.documentId,
      position: libraryText.indexOf("Pocket") + 1,
      newName: "Bag",
      reverseImporters: { status: "complete", indexes: [fixture.facadeIndex, fixture.rootIndex] },
      proveDocument: fixture.proof
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.plan.documents).toHaveLength(3);
    expect(result.plan.documents.flatMap((document) => document.edits)).toEqual(expect.arrayContaining([
      expect.objectContaining({ expectedText: "Pocket", newText: "Bag" })
    ]));
    expect(result.plan.documents.flatMap((document) => document.edits)).toHaveLength(3);
  });

  it("#2351 renames the defining Module and facade re-export without touching a homonymous example import", async () => {
    const fixture = await reExportFixture(true);
    expect(fixture.facadeBundle.graph.valid).toBe(true);
    const result = planMultiDocumentRename({
      index: fixture.libraryIndex,
      documentId: fixture.libraryRoot.documentId,
      position: libraryText.indexOf("Pocket") + 1,
      newName: "Bag",
      reverseImporters: { status: "complete", indexes: [fixture.facadeIndex, fixture.rootIndex] },
      proveDocument: fixture.proof
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("missing cross-file rename proof");
    expect(result.plan.documents).toHaveLength(3);
    const edits = result.plan.documents.flatMap(document => document.edits);
    expect(edits).toHaveLength(3);
    expect(edits).toContainEqual(expect.objectContaining({
      from: fixture.facade.normalizedSource.lastIndexOf("Pocket"), expectedText: "Pocket", newText: "Bag"
    }));
    expect(edits).not.toContainEqual(expect.objectContaining({
      from: fixture.facade.normalizedSource.indexOf("Pocket")
    }));
  });

  it("rejects a re-export candidate that collides with another public API name", async () => {
    const cache = new SavedDocumentArtifactCache();
    const library = savedSource("language-collision-library", "sha256:language-collision-library", libraryText);
    const facade = savedSource("language-collision-facade", "sha256:language-collision-facade", [
      "nui 1",
      "import \"./library.nui\" as library",
      "export module Bag() {",
      "}",
      "export library::Pocket"
    ].join("\n"));
    const root = rootSource("language-collision-root", [
      "nui 1",
      "import \"./facade.nui\" as facade",
      "instance use = facade::Pocket()"
    ].join("\n"), 5);
    const rootBundle = await buildRoot(root, new Map([
      [`${root.documentId}|./facade.nui`, facade],
      [`${facade.documentId}|./library.nui`, library]
    ]), undefined, cache);
    const savedLibraryNode = rootBundle.graph.nodes.get(library.documentId)!;
    const savedFacadeNode = rootBundle.graph.nodes.get(facade.documentId)!;
    const libraryStatementIndex = savedLibraryNode.artifact.parsed.statements.findIndex((statement) => statement.kind === "moduleDefinition");
    const facadeStatementIndex = savedFacadeNode.artifact.parsed.statements.findIndex((statement) => statement.kind === "fileReExport");
    const libraryRoot = rootSource("language-collision-library", libraryText, 6);
    const facadeRoot = rootSource("language-collision-facade", facade.normalizedSource, 7);
    const libraryBundle = await buildRoot(
      libraryRoot,
      new Map(),
      new Map([[libraryStatementIndex, savedLibraryNode.artifact.statementIdByStatementIndex.get(libraryStatementIndex)!]]),
      cache
    );
    const facadeBundle = await buildRoot(
      facadeRoot,
      new Map([[`${facadeRoot.documentId}|./library.nui`, library]]),
      new Map([[facadeStatementIndex, savedFacadeNode.artifact.statementIdByStatementIndex.get(facadeStatementIndex)!]]),
      cache
    );
    expectAuthoredIdsEqual(rootBundle.graph, library.documentId, libraryBundle.graph, libraryRoot.documentId);
    expectAuthoredIdsEqual(rootBundle.graph, library.documentId, facadeBundle.graph, library.documentId);
    expectAuthoredIdsEqual(rootBundle.graph, facade.documentId, facadeBundle.graph, facadeRoot.documentId);
    const rootView = projectMultiDocumentModuleSemanticDocumentView({ source: root, compiled: rootBundle.compiled });
    const libraryView = projectMultiDocumentModuleSemanticDocumentView({ source: libraryRoot, compiled: libraryBundle.compiled });
    const rootIndex = buildMultiDocumentSemanticOccurrenceIndex({ graph: rootBundle.graph, documentViews: [rootView] });
    const facadeIndex = buildMultiDocumentSemanticOccurrenceIndex({ graph: facadeBundle.graph });
    const libraryIndex = buildMultiDocumentSemanticOccurrenceIndex({ graph: libraryBundle.graph, documentViews: [libraryView] });
    const proof = createMultiDocumentModuleRenameDocumentProof({
      graph: rootBundle.graph,
      analysis: rootBundle.analysis,
      graphs: [facadeBundle.graph],
      compiledByDocument: new Map([
        [root.documentId, rootBundle.compiled],
        [libraryRoot.documentId, libraryBundle.compiled],
        [facadeRoot.documentId, facadeBundle.compiled]
      ])
    });
    const proofCalls: DocumentId[] = [];
    const result = planMultiDocumentRename({
      index: libraryIndex,
      documentId: libraryRoot.documentId,
      position: libraryText.indexOf("Pocket") + 1,
      newName: "Bag",
      reverseImporters: { status: "complete", indexes: [facadeIndex, rootIndex] },
      proveDocument: (input) => {
        proofCalls.push(input.source.documentId);
        return proof(input);
      }
    });

    expect(result).toEqual({ status: "rejected", reason: "unsafe-edit-proof" });
    expect(proofCalls.length).toBeGreaterThan(0);
  });

  it("rejects a defining public Module rename that collides with a public re-export", async () => {
    const fixture = await definingPublicCollisionFixture();
    const proofCalls: DocumentId[] = [];
    const result = planMultiDocumentRename({
      index: fixture.definingIndex,
      documentId: fixture.definingRoot.documentId,
      position: fixture.definingRoot.normalizedSource.indexOf("Pocket") + 1,
      newName: "Bag",
      reverseImporters: { status: "complete", indexes: [fixture.rootIndex] },
      proveDocument: (input) => {
        proofCalls.push(input.source.documentId);
        return fixture.proof(input);
      }
    });

    expect(result).toEqual({ status: "rejected", reason: "unsafe-edit-proof" });
    expect(proofCalls.length).toBeGreaterThan(0);
  });

  it("reuses defining Module safety and rejects stale, mismatched, and unproved importer occurrences", async () => {
    const fixture = await directFixture();
    const declarationIdentity = fixture.rootBundle.analysis.analysesByDocument
      .get(fixture.library.documentId)!.definitions.find((candidate) => candidate.name === "Pocket")!.identity!;
    const declarationOccurrence = fixture.libraryIndex.occurrences.find((occurrence) =>
      occurrence.kind === "declaration" && occurrence.identity.localIdentity === declarationIdentity.localIdentity
    )!;
    expect(fixture.proof({
      source: fixture.libraryRoot,
      identity: declarationIdentity,
      occurrences: [declarationOccurrence],
      newName: "Bag"
    }).status).toBe("ok");

    const collisionSource = rootSource("language-library", [
      "nui 1",
      "export module Pocket() {",
      "}",
      "module Bag() {",
      "}"
    ].join("\n"), 10);
    const collisionBundle = await buildRoot(collisionSource, new Map(), new Map([
      [1, declarationIdentity.localIdentity]
    ]));
    const collisionProof = createMultiDocumentModuleRenameDocumentProof({
      graph: fixture.rootBundle.graph,
      analysis: fixture.rootBundle.analysis,
      compiledByDocument: new Map([[collisionSource.documentId, collisionBundle.compiled]])
    });
    const collisionOccurrence = {
      ...declarationOccurrence,
      location: {
        source: {
          kind: collisionSource.kind,
          documentId: collisionSource.documentId,
          sourceRevision: collisionSource.sourceRevision
        },
        range: { from: collisionSource.normalizedSource.indexOf("Pocket"), to: collisionSource.normalizedSource.indexOf("Pocket") + "Pocket".length }
      }
    } as typeof declarationOccurrence;
    expect(collisionProof({
      source: collisionSource,
      identity: declarationIdentity,
      occurrences: [collisionOccurrence],
      newName: "Bag"
    }).status).toBe("rejected");

    const stale = rootSource("language-root", directRootText, fixture.root.sourceRevision + 1);
    const callOccurrence = fixture.rootIndex.occurrences.find((occurrence) => occurrence.kind === "reference" && occurrence.location.source.documentId === fixture.root.documentId)!;
    expect(fixture.proof({ source: stale, identity: declarationIdentity, occurrences: [callOccurrence], newName: "Bag" }).status).toBe("rejected");
    expect(fixture.proof({
      source: fixture.root,
      identity: { documentId: fixture.root.documentId, localIdentity: declarationIdentity.localIdentity },
      occurrences: [callOccurrence],
      newName: "Bag"
    }).status).toBe("rejected");
    expect(fixture.proof({
      source: fixture.root,
      identity: declarationIdentity,
      occurrences: [{ ...callOccurrence, location: { ...callOccurrence.location, range: { from: 0, to: 5 } } }],
      newName: "Bag"
    }).status).toBe("rejected");
  });

  it("preserves dynamic record fields and document-qualified Module ownership across imports", async () => {
    const library = savedSource("record-library", "sha256:record-library", [
      "nui 1",
      "record Pair(x: number)",
      "export module Provider(flag: boolean) {",
      "  const local: Pair = if (flag) { Pair(x: 7) } else { Pair(x: 9) }",
      "  const output: Pair = local",
      "  export { output: output }",
      "}"
    ].join("\n"));
    const root = rootSource("record-root", [
      "nui 1",
      "import \"./library.nui\" as library",
      "instance use = library::Provider(flag: true)",
      "const value: number = use.output.x",
      "instance other = library::Provider(flag: false)",
      "point Result = coordinate(x: value, y: other.output.x)"
    ].join("\n"));
    const bundle = await buildRoot(root, new Map([[`${root.documentId}|./library.nui`, library]]), undefined, undefined, true);

    expect(bundle.analysis.valid).toBe(true);
    expect(bundle.compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const provider = bundle.context.analysisFor(library.documentId)?.definitions.find((definition) => definition.name === "Provider");
    const dynamicRecord = provider?.recordValues.find((value) => value.value.name === "local");
    expect(dynamicRecord?.valueExpression?.kind).toBe("if");
    expect(dynamicRecord?.fieldExpressions[0]?.expression).toBeDefined();
    expect(provider?.identity?.documentId).toBe(library.documentId);
    const { compiled } = bundle;
    if (!isLastGoodDslDocument(compiled)) throw new Error("expected complete saved-import compilation");
    const options = buildEvaluationOptions({ compiledDocument: compiled, evaluationLimitIndex: compiled.document.evaluationLimitIndex });
    const evaluation = evaluateElements(compiled.document.elements, options);
    expect(evaluation.errors).toEqual([]);
    const result = compiled.document.elements.find(element => element.name === "Result");
    expect(result).toBeDefined();
    expect(evaluation.computedGeometry.get(result!.id)).toMatchObject({ kind: "point", x: 7, y: 9 });
  });

  it("rejects incomplete public reverse discovery before document proofs run", async () => {
    const fixture = await directFixture();
    for(const reverseImporters of [{status:"incomplete"},{status:"partial",indexes:[]}] as const){
      const result = planMultiDocumentRename({
        index: fixture.libraryIndex,
        documentId: fixture.libraryRoot.documentId,
        position: libraryText.indexOf("Pocket") + 1,
        newName: "Bag",
        reverseImporters,
        proveDocument: fixture.proof
      });
      expect(result).toEqual({ status: "rejected", reason: "incomplete-discovery" });
    }
  });
});

it("#2257 projects an authored Layer slot from its exact defining saved artifact, without a value export", async () => {
  const library = savedSource("layer-slot-library", "layer-slot-v1", [
    "nui 1", "export module Piece() {", "  layer Seam",
    "  line Edge in Seam = segment(start: (0, 0), end: (20, 0))",
    "  export { layer publicSeam: layer Seam, publicEdge: Edge }", "}"
  ].join("\n"));
  const root = rootSource("layer-slot-caller", [
    "nui 1", 'import "./library.nui" as lib', "instance A = lib::Piece()"
  ].join("\n"));
  const { graph, compiled, analysis } = await buildRoot(root, new Map([[root.documentId + "|./library.nui", library]]),
    undefined, undefined, true);
  expect(compiled.diagnostics).toEqual([]);
  const node = graph.nodes.get(library.documentId)!;
  const layer = node.artifact.parsed.statements.findIndex(row => row.kind === "layerDeclaration" && row.name === "Seam");
  const block = node.artifact.parsed.statements.findIndex(row => row.kind === "moduleExportBlock");
  const layerId = node.artifact.statementIdByStatementIndex.get(layer);
  const blockId = node.artifact.statementIdByStatementIndex.get(block);
  expect(layerId).toBeTruthy();
  expect(blockId).toBeTruthy();
  expect(layerId).not.toBe(blockId);
  const definition = analysis.analysesByDocument.get(library.documentId)?.definitions.find(row => row.name === "Piece");
  expect(definition?.exports.map(row => [row.name, row.kind])).toEqual([["publicEdge", "geometry"]]);
  const view = projectMultiDocumentModuleSemanticDocumentView({ source: root, compiled });
  const from = library.normalizedSource.indexOf("publicSeam:");
  expect(view.publicMemberDeclarations?.filter(row => row.sourceSlot?.name === "publicSeam")).toEqual([
    expect.objectContaining({
      source: library, range: { from, to: from + "publicSeam".length },
      identity: { documentId: library.documentId, localIdentity: expect.stringContaining(blockId!) },
      sourceSlot: { name: "publicSeam", targetStatementId: layerId }
    })
  ]);
  const wrong = projectMultiDocumentModuleSemanticDocumentView({ source: { ...root, sourceRevision: root.sourceRevision + 1 }, compiled });
  expect(wrong.publicMemberDeclarations).toEqual([]);
});

it("#2257 sends an imported Layer selector to the saved public slot, and F2 edits that slot instead of the backing Layer", async () => {
  const library = savedSource("2257-language-piece", "2257-saved-v1", [
    "nui 1", "export module Piece() {", "  layer Seam",
    "  line Seam = segment(start: (0, 0), end: (20, 0))",
    "  line Stitch in Seam = segment(start: (0, 5), end: (20, 5))",
    "  export { layer publicSeam: layer Seam, publicLine: Seam }", "}"
  ].join("\n"));
  const root = rootSource("2257-language-root", [
    "nui 1", 'import "./piece.nui" as p',
    "namespace Placed {", "  instance A = p::Piece()", "  instance B = p::Piece()", "}",
    "const Ordinary: number = Placed::A.publicLine#length", "group All=Placed::*",
    "layout L {", "  place All(at: (0, 0))", "}",
    "svg SA(layout: L, layers: [Placed::A.publicSeam], margin: 0)",
    "svg SB(layout: L, layers: [Placed::B.publicSeam], margin: 0)"
  ].join("\n"));
  const location = root.documentId + "|./piece.nui";
  const { graph, compiled, analysis } = await buildRoot(root, new Map([[location, library]]), undefined, undefined, true);
  expect(compiled.diagnostics).toEqual([]);
  const makeIndex = (source: typeof root, document: typeof compiled, ownerGraph: typeof graph) =>
    buildMultiDocumentSemanticOccurrenceIndex({
      graph: ownerGraph, documentViews: [projectMultiDocumentModuleSemanticDocumentView({ source, compiled: document })]
    });
  const index = makeIndex(root, compiled, graph);
  const definingRoot = rootSource(library.documentId, library.normalizedSource);
  const definingIds = graph.nodes.get(library.documentId)!.artifact.statementIdByStatementIndex;
  const defining = await buildRoot(definingRoot, new Map(), definingIds, undefined, true);
  const definingIndex = makeIndex(definingRoot, defining.compiled, defining.graph);
  const starts = ["Placed::A.", "Placed::B."].map(prefix => root.normalizedSource.indexOf(prefix + "publicSeam") + prefix.length);
  const left = library.normalizedSource.indexOf("publicSeam:");
  const refRange = (from: number) => ({ from, to: from + "publicSeam".length });
  const declaration = { source: { documentId: library.documentId }, range: refRange(left) };
  for (const from of starts) {
    expect(queryMultiDocumentDefinition({ index, documentId: root.documentId, position: from + 1 })).toMatchObject({
      reference: { range: refRange(from) }, target: declaration
    });
  }
  const refs = queryMultiDocumentReferences({ index, documentId: root.documentId, position: starts[0]! + 1,
    reverseImporters: { status: "complete", indexes: [definingIndex] } });
  expect(refs?.references.map(row => [row.source.documentId, row.range])).toEqual(starts.map(from => [root.documentId, refRange(from)]));
  const renamed = planMultiDocumentRename({
    index, documentId: root.documentId, position: starts[0]! + 1, newName: "publicLine",
    reverseImporters: { status: "complete", indexes: [definingIndex] },
    proveDocument: createMultiDocumentModuleRenameDocumentProof({
      graph, analysis, graphs: [defining.graph],
      compiledByDocument: new Map([[root.documentId, compiled], [library.documentId, defining.compiled]])
    })
  });
  expect(renamed, JSON.stringify(renamed)).toMatchObject({ status: "ok", plan: { documents: [
    { source: { documentId: library.documentId }, edits: [{ ...refRange(left), expectedText: "publicSeam", newText: "publicLine" }] },
    { source: { documentId: root.documentId }, edits: starts.map(from => ({ ...refRange(from), expectedText: "publicSeam", newText: "publicLine" })) }
  ] } });
  const ordinary = root.normalizedSource.indexOf("publicLine#length");
  const ordinarySlot = library.normalizedSource.indexOf("publicLine:");
  expect(queryMultiDocumentDefinition({ index, documentId: root.documentId, position: ordinary + 1 })).toMatchObject({
    target: { source: { documentId: library.documentId }, range: { from: ordinarySlot, to: ordinarySlot + 10 } }
  });
  const offer = queryDslCompletion({
    source: root, position: starts[0]! + 3, semantic: { sourceRevision: root.sourceRevision, compiled }
  });
  expect(offer?.candidates.map(row => [row.kind, row.label])).toEqual([["layer", "publicSeam"]]);
  expect(offer?.replacementRange).toEqual(refRange(starts[0]!));
});

it.each([false, true])("#2257 completes equal saved public names in their roles (Layer first=%s)", async layerFirst => {
  const table = layerFirst ? "layer Common: layer Inside, Common: Inside" : "Common: Inside, layer Common: layer Inside";
  const library = savedSource("2257-equal-saved", "2257-equal-fingerprint", [
    "nui 1", "export module Piece() {", "  layer Inside", "  point Inside = coordinate(x: 7, y: 8)",
    "  export { " + table + " }", "}"
  ].join("\n"));
  const root = rootSource("2257-equal-root", [
    "nui 1", 'import "./piece.nui" as p', "namespace Placed {", "  instance A = p::Piece()", "}",
    "layout L {", "  place Placed::A(at: (0, 0))", "}",
    "line Use = segment(start: (0, 0), end: Placed::A.Common)",
    "svg S(layout: L, layers: [Placed::A.Common], margin: 0)"
  ].join("\n"));
  const { compiled, analysis } = await buildRoot(root, new Map([[root.documentId + "|./piece.nui", library]]), undefined, undefined, true);
  expect(compiled.diagnostics).toEqual([]);
  const def = analysis.definitions.find(def => def.name === "Piece" && def.documentId === library.documentId)!;
  expect(def.sourceExportEntries).toHaveLength(2);
  const layerSlot = def.sourceExportEntries![layerFirst ? 0 : 1]!;
  const ordinarySlot = def.sourceExportEntries![layerFirst ? 1 : 0]!;
  const fromOrdinary = root.normalizedSource.indexOf(".Common") + 1;
  const fromLayer = root.normalizedSource.lastIndexOf(".Common") + 1;
  const ask = (from: number) => queryDslCompletion({
    source: root, position: from + 1, semantic: { sourceRevision: root.sourceRevision, compiled }
  });
  const ordinary = ask(fromOrdinary), layer = ask(fromLayer);
  expect(ordinary?.replacementRange).toEqual({ from: fromOrdinary, to: fromOrdinary + 6 });
  expect(ordinary?.candidates).toEqual([expect.objectContaining({
    kind: "geometry", label: "Common",
    identity: "module-export-slot:" + JSON.stringify([library.documentId, def.statementId, ordinarySlot.entryIndex])
  })]);
  expect(layer?.replacementRange).toEqual({ from: fromLayer, to: fromLayer + 6 });
  expect(layer?.candidates).toEqual([expect.objectContaining({
    kind: "layer", label: "Common",
    identity: "moduleExportSlot:" + JSON.stringify([
      library.documentId, def.statementId, layerSlot.blockStatementId, layerSlot.entryIndex, "layer"
    ])
  })]);
});

it.each([false, true])("#2393 keeps the saved shorthand slot separate from its backing; typed Layer=%s", async layer => {
  const member = "Outline";
  const memberText = [
    "nui 1", "export module Piece() {",
    ...(layer ? [
      "  layer Outline",
      "  line Stitch in Outline = segment(start: (0, 5), end: (20, 5))"
    ] : [
      "  const Outline: number = 20",
      "  point Probe = coordinate(x: Outline, y: 0)"
    ]),
    `  export { ${layer ? "layer " : ""}Outline } // keep`,
    "}"
  ].join("\n");
  const ownerId = documentIdFromHost("2393-shorthand-owner");
  const saved = savedSource(ownerId, "2393-saved-v1", memberText);
  const source = rootSource("2393-shorthand-caller", [
    "nui 1", 'import "./piece.nui" as p', "namespace Placed {", "  instance A = p::Piece()", "}",
    ...(layer ? ["layout L {", "  place Placed::A(at: (0, 0))", "}",
      "svg SA(layout: L, layers: [Placed::A.Outline], margin: 0)"] :
      ["point Result = coordinate(x: Placed::A.Outline, y: 0)"])
  ].join("\n"));
  const caller = await buildRoot(source, new Map([[source.documentId + "|./piece.nui", saved]]), undefined, undefined, true);
  expect(caller.compiled.diagnostics).toEqual([]);
  const ownerSource = rootSource(ownerId, memberText);
  const defining = await buildRoot(ownerSource, new Map(), authoredIdsFor(caller.graph, ownerId), undefined, true);
  expect(defining.compiled.diagnostics).toEqual([]);
  const buildIndex = (root: typeof source, bundle: typeof caller) => buildMultiDocumentSemanticOccurrenceIndex({
    graph: bundle.graph, documentViews: [projectMultiDocumentModuleSemanticDocumentView({ source: root, compiled: bundle.compiled })]
  });
  const index = buildIndex(source, caller);
  const ownerIndex = buildIndex(ownerSource, defining);
  const prefix = layer ? "layer " : "";
  const range = (from: number) => ({ from, to: from + member.length });
  const slot = memberText.indexOf("export { " + prefix) + "export { ".length + prefix.length;
  const declarationMarker = layer ? "layer " : "const ";
  const backing = memberText.indexOf(declarationMarker + member) + declarationMarker.length;
  const use = source.normalizedSource.indexOf("A." + member) + 2;
  const fromSlot = queryMultiDocumentDefinition({ index: ownerIndex, documentId: ownerId, position: slot + 1 });
  expect(fromSlot).toMatchObject({
    reference: { range: range(slot) }, target: { source: { documentId: ownerId }, range: range(backing) }
  });
  expect(queryMultiDocumentDefinition({ index, documentId: source.documentId, position: use + 1 })).toMatchObject({
    target: { source: { documentId: ownerId }, range: range(slot) }
  });
  const newName = "Shown";
  const result = planMultiDocumentRename({
    index, documentId: source.documentId, position: use + 1, newName,
    reverseImporters: { status: "complete", indexes: [ownerIndex] },
    proveDocument: createMultiDocumentModuleRenameDocumentProof({
      graph: caller.graph, analysis: caller.analysis, graphs: [defining.graph],
      compiledByDocument: new Map([[source.documentId, caller.compiled], [ownerId, defining.compiled]])
    })
  });
  if (result.status !== "ok") throw new Error(JSON.stringify(result));
  expect(new Map(result.plan.documents.map(item => [item.source.documentId, item.edits]))).toEqual(new Map([
    [source.documentId, [{ ...range(use), expectedText: member, newText: newName }]],
    [ownerId, [{ ...range(slot), expectedText: member, newText: `Shown: ${prefix}Outline` }]]
  ]));
});

it.each(["public", "backing"] as const)("#2398 applies a %s direct-const split across the exact saved importer graph", async role => {
  const ownerText = [
    "nui 1", "export module Piece() {", "  const Seed: number = 11",
    "  export {", "    const Cap: number = 7,",
    "    /// @ja", "    /// 幅。",
    "    const Outline: number = Seed + 9, const Shade: number = 4, // keep",
    "  }", "  point Local = coordinate(x: Outline, y: 0)", "}"
  ].join("\n");
  const ownerId = documentIdFromHost("2398-direct-owner");
  const saved = savedSource(ownerId, "2398-saved-v1", ownerText);
  const source = rootSource("2398-direct-caller", [
    "nui 1", 'import "./piece.nui" as p', "instance A = p::Piece()",
    "point Result = coordinate(x: A.Outline, y: 0)"
  ].join("\n"));
  const mirror = rootSource("2398-direct-mirror", source.normalizedSource.replace("point Result", "point Mirror"));
  const cache = new SavedDocumentArtifactCache();
  const loadOwner = (root: typeof source, dependency: typeof saved) =>
    new Map([[root.documentId + "|./piece.nui", dependency]]);
  const caller = await buildRoot(source, loadOwner(source, saved), undefined, cache, true);
  const mirrored = await buildRoot(mirror, loadOwner(mirror, saved), undefined, cache, true);
  const ownerSource = rootSource(ownerId, ownerText);
  const defining = await buildRoot(ownerSource, new Map(), authoredIdsFor(caller.graph, ownerId), undefined, true);
  expect(caller.compiled.diagnostics).toEqual([]);
  expect(defining.compiled.diagnostics).toEqual([]);
  const buildIndex = (root: typeof source, bundle: typeof caller) => buildMultiDocumentSemanticOccurrenceIndex({
    graph: bundle.graph, documentViews: [projectMultiDocumentModuleSemanticDocumentView({ source: root, compiled: bundle.compiled })]
  });
  const index = buildIndex(source, caller);
  const ownerIndex = buildIndex(ownerSource, defining);
  const mirrorIndex = buildIndex(mirror, mirrored);
  const declarationFrom = ownerText.indexOf("Outline: number");
  const localFrom = ownerText.indexOf("x: Outline") + 3;
  const references = queryMultiDocumentReferences({
    index: ownerIndex, documentId: ownerId, position: declarationFrom + 1
  });
  expect(references?.references).toMatchObject([{
    source: { documentId: ownerId }, range: { from: localFrom, to: localFrom + 7 }
  }]);
  const privateRename = planDslRenameEditsResult({
    source: ownerSource, semantic: { compiled: defining.compiled, sourceRevision: ownerSource.sourceRevision }
  }, declarationFrom + 1, "Backing");
  expect(privateRename.status).toBe("ok");
  if (privateRename.status !== "ok") throw new Error(JSON.stringify(privateRename));
  expect([...privateRename.plan.edits].reverse().reduce((text, edit) =>
    text.slice(0, edit.from) + edit.newText + text.slice(edit.to), ownerText)).toBe(ownerText
    .replace("  export {", "  const Backing: number = Seed + 9\n  export {")
    .replace("const Outline: number = Seed + 9, const Shade", "Outline: Backing, const Shade")
    .replace("x: Outline", "x: Backing"));
  const from = source.normalizedSource.indexOf("A.Outline") + 2;
  const result = planMultiDocumentRename({
    index, documentId: source.documentId, position: from + 1, newName: "Width",
    reverseImporters: { status: "complete", indexes: [ownerIndex, mirrorIndex] },
    proveDocument: createMultiDocumentModuleRenameDocumentProof({
      graph: caller.graph, analysis: caller.analysis, graphs: [defining.graph, mirrored.graph],
      compiledByDocument: new Map([[source.documentId, caller.compiled], [ownerId, defining.compiled], [mirror.documentId, mirrored.compiled]])
    })
  });
  const missing = planMultiDocumentRename({
    index, documentId: source.documentId, position: from + 1, newName: "Width",
    reverseImporters: { status: "incomplete" },
    proveDocument: createMultiDocumentModuleRenameDocumentProof({
      graph: caller.graph, analysis: caller.analysis, graphs: [defining.graph, mirrored.graph],
      compiledByDocument: new Map([[source.documentId, caller.compiled], [ownerId, defining.compiled], [mirror.documentId, mirrored.compiled]])
    })
  });
  expect(missing).toMatchObject({ status: "rejected", reason: "incomplete-discovery" });
  const dirty = compileDslDocument(ownerText.replace("Seed: number = 11", "Seed: number = 12"), {
    sourceRevision: 2, stagedRootScalarReferenceRoles: true
  });
  expect(dirty.diagnostics).toEqual([]);
  const refused = planMultiDocumentRename({
    index, documentId: source.documentId, position: from + 1, newName: "Width",
    reverseImporters: { status: "complete", indexes: [ownerIndex, mirrorIndex] },
    proveDocument: createMultiDocumentModuleRenameDocumentProof({
      graph: caller.graph, analysis: caller.analysis, graphs: [defining.graph, mirrored.graph],
      compiledByDocument: new Map([[source.documentId, caller.compiled], [ownerId, dirty], [mirror.documentId, mirrored.compiled]])
    })
  });
  expect(refused).toMatchObject({ status: "rejected", reason: "unsafe-edit-proof" });
  if (result.status !== "ok") throw new Error(JSON.stringify(result));
  const edits = new Map(result.plan.documents.map(document => [document.source.documentId, document.edits]));
  expect(edits.get(source.documentId)).toEqual([{ from, to: from + 7, expectedText: "Outline", newText: "Width" }]);
  expect(edits.get(mirror.documentId)).toEqual([{ from, to: from + 7, expectedText: "Outline", newText: "Width" }]);
  const publicOwnerAfter = [...edits.get(ownerId)!].reverse().reduce((text, edit) =>
    text.slice(0, edit.from) + edit.newText + text.slice(edit.to), ownerText);
  expect(publicOwnerAfter).toBe(ownerText
    .replace("  export {", "  const Outline: number = Seed + 9\n  export {")
    .replace("const Outline: number = Seed + 9, const Shade", "Width: Outline, const Shade"));
  const apply = (text: string, sourceEdits: readonly { from: number; to: number; newText: string }[]) =>
    [...sourceEdits].reverse().reduce((current, edit) =>
      current.slice(0, edit.from) + edit.newText + current.slice(edit.to), text);
  const ownerAfter = role === "public" ? publicOwnerAfter : apply(ownerText, privateRename.plan.edits);
  const publicName = role === "public" ? "Width" : "Outline";
  const backingName = role === "public" ? "Outline" : "Backing";
  const moved = compileDslDocument(ownerAfter, { stagedRootScalarReferenceRoles: true });
  expect(moved.diagnostics).toEqual([]);
  const reconcile = (before: typeof caller.compiled, after: typeof caller.compiled) => reconcileStatements({
    oldStatements: before.statements, newStatements: after.statements,
    oldLines: before.sourceLines, newLines: after.sourceLines,
    oldStatementIds: before.statementMap?.statementIdByStatementIndex,
    oldElementIds: before.statementMap?.elementIdByStatementIndex ?? new Map()
  }).assignedIds;
  const savedAfter = savedSource(ownerId, "2398-saved-v2", ownerAfter);
  const afterCache = new SavedDocumentArtifactCache();
  const movedIds = reconcile(defining.compiled, moved);
  afterCache.set(analyzeMultiDocumentSource(savedAfter, {
    declarationContributors: [moduleDeclarationContributor], statementIdByStatementIndex: movedIds,
    stagedAuthoredEndpoint: true
  }), true);
  const definitionAfter = rootSource(ownerId, ownerAfter, 2);
  const ownerBundle = await buildRoot(definitionAfter, new Map(), movedIds, afterCache, true);
  const backingId = (compiled: typeof caller.compiled, name: string) =>
    compiled.statementMap?.statementIdByStatementIndex?.get(compiled.statements.findIndex(
      statement => statement.kind === "typedDeclaration" && statement.name === name
    ));
  const originalId = backingId(defining.compiled, "Outline");
  expect(originalId).toBeDefined();
  expect(backingId(ownerBundle.compiled, backingName)).toBe(originalId);

  const value = (compiled: typeof caller.compiled, name: string) => {
    if (!compiled.document) throw new Error("Expected current compiled document");
    const evaluated = evaluateElements(compiled.document.elements, buildEvaluationOptions({
      compiledDocument: compiled as Parameters<typeof buildEvaluationOptions>[0]["compiledDocument"],
      evaluationLimitIndex: compiled.document.evaluationLimitIndex
    }));
    expect(evaluated.errors).toEqual([]);
    const point = compiled.document.elements.find(element => element.name === name);
    expect(point).toBeDefined();
    expect(evaluated.computedGeometry.get(point!.id)).toMatchObject({ kind: "point", x: 20, y: 0 });
  };
  const appliedImporters = await Promise.all(([[source, caller, "Result"], [mirror, mirrored, "Mirror"]] as const).map(async ([beforeSource, beforeBundle, resultName]) => {
      const afterText = role === "public" ? apply(beforeSource.normalizedSource, edits.get(beforeSource.documentId)!) :
        beforeSource.normalizedSource;
      const afterSource = rootSource(beforeSource.documentId, afterText, 2);
      const afterBundle = await buildRoot(afterSource, loadOwner(afterSource, savedAfter), undefined, afterCache, true);
      return { beforeSource, beforeBundle, resultName, afterSource, afterBundle };
    }));
  for (const { beforeSource, beforeBundle, resultName, afterSource, afterBundle } of appliedImporters) {
    value(beforeBundle.compiled, resultName);
    expect(afterBundle.compiled.diagnostics).toEqual([]);
    value(afterBundle.compiled, resultName);
    const beforeIndex = buildIndex(beforeSource, beforeBundle);
    const afterIndex = buildIndex(afterSource, afterBundle);
    const prior = queryMultiDocumentDefinition({ index: beforeIndex, documentId: beforeSource.documentId, position: from + 1 });
    expect(prior?.target).toMatchObject({ source: { documentId: ownerId }, range: {
      from: declarationFrom, to: declarationFrom + "Outline".length
    } });
    const definition = queryMultiDocumentDefinition({ index: afterIndex, documentId: afterSource.documentId, position: from + 1 });
    const publicFrom = ownerAfter.indexOf(`    ${publicName}:`) + 4;
    expect(definition?.target).toMatchObject({ source: { documentId: ownerId }, range: {
      from: publicFrom, to: publicFrom + publicName.length
    } });
    const slot = (source: typeof beforeSource, compiled: typeof beforeBundle.compiled) =>
      projectMultiDocumentModuleSemanticDocumentView({ source, compiled }).occurrences.find(row =>
        row.kind === "reference" && row.range.from === from)?.identity;
    const priorSlot = slot(beforeSource, beforeBundle.compiled);
    expect(priorSlot).toBeDefined();
    expect(slot(afterSource, afterBundle.compiled)).toEqual(priorSlot);
    const references = queryMultiDocumentReferences({
      index: afterIndex, documentId: afterSource.documentId, position: from + 1,
      reverseImporters: { status: "complete", indexes: [buildIndex(definitionAfter, ownerBundle),
        ...appliedImporters.filter(other => other.afterSource.documentId !== afterSource.documentId)
          .map(other => buildIndex(other.afterSource, other.afterBundle))] }
    });
    expect(references?.references.map(ref => [ref.source.documentId, ref.range])).toEqual([
      [source.documentId, { from, to: from + publicName.length }],
      [mirror.documentId, { from, to: from + publicName.length }]
    ]);
  }
});

it.each(["number","point","path"] as const)("#3103 saved callee %s[] retains both argument value occurrences and local rename",async type=>{
  const library=savedSource("collection-library","collection-v1",`nui 1
export module Relay(input:${type}[]) {
  const Alias:${type}[]=input
  export {out:Alias}
}`);
  const body=type==="number"?"const items:number[]=[13,21]":type==="point"
    ?"point Shape=coordinate(x:13,y:0)\nconst items:point[]=[Shape,Shape]"
    :"line Shape=segment(start:(0,0),end:(10,0))\nconst items:path[]=[Shape,Shape]";
  const text=`nui 1
import "./lib.nui" as lib
${body}
instance A=lib::Relay(input:items)
instance B=lib::Relay(input:items)
point Marker=coordinate(x: A.out.length,y:B.out.length)`;
  const root=rootSource("collection-root",text);
  const dependencies=new Map([[root.documentId+"|./lib.nui",library]]);
  const {graph,compiled}=await buildRoot(root,dependencies,undefined,undefined,true);
  expect(compiled.diagnostics).toEqual([]);
  const view=projectMultiDocumentModuleSemanticDocumentView({source:root,compiled});
  const index=buildMultiDocumentSemanticOccurrenceIndex({graph,documentViews:[view]});
  const position=text.indexOf("const items")+6;
  const declaration={from:position,to:position+5};
  const argumentsAt=[...text.matchAll(/input:items/g)].map(match=>({from:match.index+6,to:match.index+11}));
  for(const range of argumentsAt) expect(queryMultiDocumentDefinition({index,documentId:root.documentId,position:range.from+1})).toMatchObject({
    reference:{range},target:{source:{documentId:root.documentId},range:declaration}
  });
  expect(queryMultiDocumentReferences({index,documentId:root.documentId,position:position+1})).toMatchObject({
    declaration:{source:{documentId:root.documentId},range:declaration},
    references:argumentsAt.map(range=>({source:{documentId:root.documentId},range}))
  });
  const rename=planDslRenameEditsResult({source:{normalizedSource:text,sourceRevision:root.sourceRevision},
    semantic:{compiled,sourceRevision:root.sourceRevision}},position+1,"renamed");
  expect(rename.status,JSON.stringify(rename)).toBe("ok");
  if(rename.status!=="ok")return;
  const edits=rename.plan.edits;
  expect(edits.map(({from,to})=>({from,to}))).toEqual([declaration,...argumentsAt]);
  const changed=[...edits].reverse().reduce((source,edit)=>source.slice(0,edit.from)+edit.newText+source.slice(edit.to),text);
  expect(changed).toContain("input:renamed");
  const after=await buildRoot(rootSource(root.documentId,changed,2),dependencies,graph.nodes.get(root.documentId)?.artifact.statementIdByStatementIndex,undefined,true);
  expect(after.compiled.diagnostics).toEqual([]);
  for(const doc of [compiled,after.compiled]){
    if(!isLastGoodDslDocument(doc))throw new Error("missing graph compilation");
    const evaluated=evaluateElements(doc.document.elements,buildEvaluationOptions({compiledDocument:doc,evaluationLimitIndex:doc.document.evaluationLimitIndex}));
    expect(evaluated.errors).toEqual([]);
    expect([...evaluated.computedGeometry.values()].find(value=>value.name==="Marker")).toMatchObject({kind:"point",x:2,y:2});
  }
});

const diagnosticGraph2982 = (reference:string,start:string,innerName="Guide",recordType="settings::Options") => [
  "nui 1","module M() {","  point Top = coordinate(x:0,y:0)","  point Bottom = coordinate(x:0,y:10)",
  "  namespace Guide {","    point P = between(start:Top,end:Bottom,ratio:0.7)","  }",
  "  namespace Colored {",`    line ${innerName} = polar(start: ${start},angle:0,length:10)`,
  `    point Mark = between(start: Top,end: ${reference},ratio:1)`,"  }","}",
  "example {",'  import "./lib.nui" as settings',`  const Opt: ${recordType} = ${recordType}()`,"  instance I = M()","}",""
].join("\n");

describe("#2982 diagnostic graph identity independent of runtime validity",()=>{
  it.each([
    ["Guide::P","<?>","Guide",true,true],
    ["Guide::P","Top","Guide",true,false],
    ["::Guide::P","<?>","Guide",false,true],
    ["Guide::P","<?>","Different",false,true],
    ["::Guide::P","Top","Guide",false,false]
  ] as const)("saved Record stays resolved (%s/%s/%s)",async(reference,start,innerName,invalid,unfinished)=>{
    const source=diagnosticGraph2982(reference,start,innerName);
    const root=rootSource("2982-root",source,41);
    const lib=savedSource("2982-lib","v1","nui 1\nexport record Options(value: number = 7)\n");
    const {graph,analysis,context,compiled}=await buildRoot(root,new Map([["2982-root|./lib.nui",lib]]),undefined,undefined,true);
    expect(graph.valid,JSON.stringify(graph.diagnostics)).toBe(true);
    const codes=compiled.diagnostics.map(row=>row.code);
    expect.soft(codes).not.toContain("record-type-undefined");
    expect.soft(codes).not.toContain("record-constructor-undefined");
    if(invalid){
      expect(context.valid).toBe(false);
      const diagnostic=analysis.analysesByDocument.get(root.documentId)?.diagnostics.find(row=>row.message.includes("namespace/container"));
      expect(diagnostic).toBeDefined();
      expect.soft(compiled.diagnostics.some(row=>row.message.includes("namespace/container"))).toBe(true);
      expect(compiled.document).toBeNull();
    }else if(unfinished){
      expect(compiled.unassignedReferenceDraft).toBeDefined();
    }else{
      expect(compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
      expect(isLastGoodDslDocument(compiled)).toBe(true);
      if(isLastGoodDslDocument(compiled))expect(evaluateElements(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined})).errors).toEqual([]);
    }
  });
});

it.each([false,true])("#2982 private structured vacancy binding retains its dependency proof (saved=%s)",async saved=>{
  const source=["nui 1",...(saved?['import "./lib.nui" as lib']:[]),
    "point A=coordinate(x:0,y:0)","point B=coordinate(x:50,y:0)",
    "point Mid=coordinate(x:10,y:10)","point High=coordinate(x:30,y:8)",
    "curve Work=bezier(start:A,end:B,startAngle:0,endAngle:0,startLength:4,endLength:4,intermediates:[knot(point:<?>,angle:0,incoming:3,outgoing:3),knot(point:<?>,angle:15,incoming:4,outgoing:5)])"].join("\n");
  const root=rootSource("2982-root",source,43);
  const lib=savedSource("2982-lib","v1","nui 1\nexport record Options(value: number = 7)\n");
  const dependencies=new Map([["2982-root|./lib.nui",lib]]);
  const {graph,context,compiled}=await buildRoot(root,dependencies,undefined,undefined,true);
  expect(graph.valid).toBe(true);
  expect(context.valid).toBe(false);
  expect(compiled.document).toBeNull();
  expect(compiled.diagnostics.filter(row=>row.severity==="error").map(row=>row.code)).toEqual(["unassigned-geometry-reference","unassigned-geometry-reference"]);
  expect(compiled.unassignedReferenceDraft?.compiled.document).toBeTruthy();
  expect(compiled.unassignedReferenceDraft?.compiled.typedDependencyGraph).toBeTruthy();
  const invalid=await buildRoot(rootSource("2982-root",source.replace("point:<?>","point:Missing"),44),dependencies,undefined,undefined,true);
  expect(invalid.compiled.document).toBeNull();
  expect(invalid.compiled.unassignedReferenceDraft).toBeUndefined();
});

it("#2982 private draft diagnostics keep valid graph evaluation for retained Example inputs",async()=>{
  const source=["nui 1",'import "./lib.nui" as lib',"module Face(X:number) {",
    "point Pub=coordinate(x:X,y:11)","export { Point:Pub }","}","example {",
    "namespace Two {","instance Demo=Face(X:77)","}","namespace Work {","instance Demo=Face(X:88)",
    "instance Saved=lib::Other()","point A=coordinate(x:0,y:0)",
    "point Trial=offset(from:<?>,dx:Two::Demo.Point#x,dy:-2)",
    "point Dependent=offset(from:Trial,dx:0,dy:0)","}","}",""].join("\n");
  const root=rootSource("2982-root",source,45);
  const lib=savedSource("2982-lib","v1","nui 1\nexport module Other() {\n point P=coordinate(x:91,y:12)\n export { Point:P }\n}\n");
  const {context,compiled}=await buildRoot(root,new Map([["2982-root|./lib.nui",lib]]),undefined,undefined,true);
  expect(context.valid).toBe(true);
  expect(compiled.document).toBeNull();
  expect(compiled.diagnostics.filter(row=>row.severity==="error").map(row=>row.code)).toEqual(["unassigned-geometry-reference"]);
  const retained=compiled.unassignedReferenceDraft?.compiled;
  expect(retained?.document).toBeTruthy();
  expect(retained?.typedDependencyGraph).toBeTruthy();
  expect(retained?.document?.elements.some(row=>row.name==="Trial"||row.name==="Dependent")).toBe(false);
});

it("#2982 retains the exact saved public API while the local Module has a semantic error",async()=>{
  const source=diagnosticGraph2982("Guide::P","Top").replace("  instance I = M()","  instance I = M()\n  instance Extra = settings::Other()");
  const root=rootSource("2982-root",source,42);
  const lib=savedSource("2982-lib","v1","nui 1\nexport record Options(value: number = 7)\nexport module Other() {\n  point P=coordinate(x:1,y:2)\n}\n");
  const {graph,analysis,compiled}=await buildRoot(root,new Map([["2982-root|./lib.nui",lib]]),undefined,undefined,true);
  expect(graph.valid).toBe(true);
  const expected=analysis.analysesByDocument.get(root.documentId)!.diagnostics.filter(row=>row.severity==="error");
  expect(compiled.diagnostics.filter(row=>row.severity==="error").map(row=>row.code)).toEqual(expected.map(row=>row.code));
  expect(compiled.document).toBeNull();
});

it.each(["missing-name","private","renamed-saved"] as const)("#2982 real saved Record failure is not suppressed: %s",async mode=>{
  const source=diagnosticGraph2982("Guide::P","Top","Guide",mode==="missing-name"?"settings::Missing":"settings::Options");
  const root=rootSource("2982-root",source,43);
  const lib=savedSource("2982-lib","v2",mode==="private"?"nui 1\nrecord Options(value: number = 7)\n":
    mode==="renamed-saved"?"nui 1\nexport record Different(value: number = 7)\n":"nui 1\nexport record Options(value: number = 7)\n");
  const {compiled}=await buildRoot(root,new Map([["2982-root|./lib.nui",lib]]),undefined,undefined,true);
  expect(compiled.document).toBeNull();
  expect(compiled.diagnostics.some(row=>row.severity==="error"&&row.code?.includes("record"))).toBe(true);
});

it("#2982 refuses to borrow old root bytes, revision, or statement identities",async()=>{
  const source=diagnosticGraph2982("Guide::P","Top");
  const root=rootSource("2982-root",source,44);
  const lib=savedSource("2982-lib","v1","nui 1\nexport record Options(value:number=7)\n");
  const {context,graph}=await buildRoot(root,new Map([["2982-root|./lib.nui",lib]]),undefined,undefined,true);
  const ids=graph.nodes.get(root.documentId)!.artifact.statementIdByStatementIndex;
  for(const [text,revision,assigned] of [
    [source+"// different bytes\n",44,ids],[source,45,ids],[source,44,new Map([...ids].map(([index,id])=>[index,id+"-stale"]))]
  ] as const){
    const result=compileDslDocument(text,{sourceRevision:revision,assignedStatementIds:assigned,moduleRuntimeContext:context,stagedRootScalarReferenceRoles:true});
    expect(result.document).toBeNull();
    expect(result.moduleRuntimeContext).not.toBe(context);
    expect(result.diagnostics.some(row=>row.code==="record-type-undefined"||row.code==="record-constructor-undefined")).toBe(true);
  }
});

it.each([false,true])("#2982 does not lower valid saved Module numeric consumers without runtime admission (bad saved=%s)",async badSaved=>{
  const moduleText=["module M() {","  point Top=coordinate(x:0,y:0)","  point Bottom=coordinate(x:0,y:10)","  namespace Guide {",
    "    point P=between(start: Top,end: Bottom,ratio:0.7)","  }","  namespace Colored {","    line Guide=polar(start: Top,angle:0,length:10)",
    "    point Mark=between(start: Top,end: Guide::P,ratio:1)","  }","}"];
  const rootText=["nui 1",'import "./lib.nui" as lib',...(badSaved?[]:moduleText),
    "instance X=lib::Maker(n:9)","const R:lib::Box=X.Data",
    "point A=coordinate(x: X.Amount,y: X.Data.x)","point B=coordinate(x: X.Values[0],y: X.Values.length)",""].join("\n");
  const libraryText=["nui 1","export record Box(x:number)","export module Maker(n:number) {",
    "  const Hidden:number="+(badSaved?"missing+1":"n+1"),"  const PrivateBox:Box=Box(x:n)","  const PrivateList:number[]=[n,n+1]",
    "  export {Amount:Hidden,Data:PrivateBox,Values:PrivateList}","}",""].join("\n");
  const root=rootSource("2982-root",rootText,48),lib=savedSource("2982-lib","v1",libraryText);
  const {compiled,graph,analysis}=await buildRoot(root,new Map([["2982-root|./lib.nui",lib]]),undefined,undefined,true);
  expect(graph.valid).toBe(true);
  expect(analysis.valid).toBe(false);
  expect(compiled.document).toBeNull();
  expect(compiled.diagnostics.filter(row=>row.severity==="error").map(row=>row.code)).toEqual(badSaved?
    ["module-semantic-invalid"]:["module-geometry-type-mismatch"]);
  if(badSaved)expect(compiled.diagnostics[0]?.location?.source).toMatchObject({documentId:lib.documentId,kind:"dependency-saved",savedSourceFingerprint:lib.savedSourceFingerprint});
  const goodRoot=rootSource("2982-root",rootText.replace("end: Guide::P","end: ::Guide::P"),49);
  const goodLib=savedSource("2982-lib","v2",libraryText.replace("missing+1","n+1"));
  const fixed=await buildRoot(goodRoot,new Map([["2982-root|./lib.nui",goodLib]]),undefined,undefined,true);
  expect(fixed.compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
  expect(fixed.compiled.document).not.toBeNull();
});

it("#2982 preserves an independent genuine scalar error without running invalid Module execution",async()=>{
  const source=diagnosticGraph2982("Guide::P","Top").replace("example {","const Bad:number=missing+1\nconst Wrong:number=\"abc\"\nexample {");
  const root=rootSource("2982-root",source,50);
  const lib=savedSource("2982-lib","v1","nui 1\nexport record Options(value:number=7)\n");
  const {compiled,analysis}=await buildRoot(root,new Map([["2982-root|./lib.nui",lib]]),undefined,undefined,true);
  expect(compiled.document).toBeNull();
  expect(compiled.diagnostics.some(row=>row.message.includes("namespace/container"))).toBe(true);
  expect([...analysis.analysesByDocument.get(root.documentId)?.rootScalarSourceReferenceDiagnostics?.values()??[]].flat().some(row=>row.message.includes("missing"))).toBe(true);
  expect(compiled.diagnostics.some(row=>row.severity==="error"&&row.message.includes("missing"))).toBe(true);
  expect(compiled.diagnostics.some(row=>row.code==="module-scalar-type-mismatch")).toBe(true);
  expect(compiled.diagnostics.some(row=>row.code==="record-type-undefined"||row.code==="record-constructor-undefined")).toBe(false);
});

it.each([
  ["const Alpha:number=Beta+1","const Beta:number=Alpha+1"],
  ["point Alpha=offset(from: Beta,dx:1,dy:0)","point Beta=offset(from: Alpha,dx:1,dy:0)"]
] as const)("#2982 retains an independently proved root dependency cycle (%s)",async(first,second)=>{
  const source=diagnosticGraph2982("Guide::P","Top").replace("example {",first+"\n"+second+"\nexample {");
  const root=rootSource("2982-root",source,52);
  const lib=savedSource("2982-lib","v1","nui 1\nexport record Options(value:number=7)\n");
  const {compiled}=await buildRoot(root,new Map([["2982-root|./lib.nui",lib]]),undefined,undefined,true);
  expect(compiled.document).toBeNull();
  expect(compiled.diagnostics.some(row=>row.message.includes("namespace/container"))).toBe(true);
  expect(compiled.diagnostics.some(row=>row.code==="dependency-cycle"&&row.message.includes("Alpha")&&row.message.includes("Beta"))).toBe(true);
});

it.each([
  'const R:settings::Options=settings::Options(value:"wrong")',
  'const R:settings::Options=settings::Options(value:9)\n  point Bad=coordinate(x: R.missing,y:0)'
])("#2982 retains genuine Record constructor and member errors: %s",async declaration=>{
  const source=diagnosticGraph2982("Guide::P","Top").replace("const Opt: settings::Options = settings::Options()",declaration);
  const root=rootSource("2982-root",source,53);
  const lib=savedSource("2982-lib","v1","nui 1\nexport record Options(value:number=7)\n");
  const {compiled}=await buildRoot(root,new Map([["2982-root|./lib.nui",lib]]),undefined,undefined,true);
  expect(compiled.document).toBeNull();
  expect(compiled.diagnostics.some(row=>row.message.includes("namespace/container"))).toBe(true);
  expect(compiled.diagnostics.some(row=>row.code===(declaration.includes("wrong")?"module-scalar-type-mismatch":"module-record-field-unknown"))).toBe(true);
});

it.each([false,true].flatMap(saved=>[false,true].map(explicit=>({saved,explicit}))))("#3034 nested geometry default is diagnosed at the author instead of throwing (saved=$saved, explicit=$explicit)",async({saved,explicit})=>{
  const moduleText=[
    "nui 1",
    (saved?"export ":"")+"module Pattern() {",
    "  point P=coordinate(x:1,y:2)",
    "  module Read(X:number=P#x) {",
    "    point Out=coordinate(x:X,y:0)",
    "  }",
    explicit?"  instance Child=Read(X:5)":"  instance Child=Read()",
    "}",
    ...(!saved?["instance One=Pattern()"]:[])
  ].join("\n");
  const library=savedSource("3034-library","3034-saved",moduleText);
  const rootText=saved?["nui 1",'import "./lib.nui" as lib',"point P=coordinate(x:99,y:99)","instance One=lib::Pattern()"].join("\n"):moduleText;
  const root=rootSource("3034-root",rootText);
  const loaded=await buildRoot(root,saved?new Map([[root.documentId+"|./lib.nui",library]]):new Map(),undefined,undefined,true);
  const ownerId=saved?library.documentId:root.documentId;
  const owner=loaded.analysis.analysesByDocument.get(ownerId);
  expect(owner).toBeDefined();
  const diagnostic=owner!.diagnostics.find(item=>item.code==="module-geometry-reference-in-default");
  expect(diagnostic,JSON.stringify(owner!.diagnostics)).toBeDefined();
  const at=moduleText.indexOf("P#x");
  expect(diagnostic).toMatchObject({physicalSpan:{segments:[{from:at,to:at+3}]}});
  expect(diagnostic!.relatedInformation?.[0]?.physicalSpan?.segments).toEqual([
    {from:moduleText.indexOf("point P")+6,to:moduleText.indexOf("point P")+7}
  ]);
  expect(owner!.definitions.find(definition=>definition.name==="Read")?.parameters[0]?.defaultExpression?.type).toBeNull();
});


it.each([
  ["point P=coordinate(x:1,y:2)","P#x","module-geometry-reference-in-default",""],
  ["const P:point=coordinate(x:1,y:2)","P#x","module-geometry-reference-in-default",""],
  ["const P:point?=none","P?#x","module-geometry-reference-in-default",""],
  ["line P=segment(start:(1,2),end:(3,4))","P#start#x","module-geometry-reference-in-default",""],
  ["const P:number=2","P#x","module-geometry-property-reference",""],
  ["point P=coordinate(x:1,y:2)","Missing#x","module-undefined-reference",""],
  [`namespace Other {
point P=coordinate(x:1,y:2)
}`,"P#x","module-undefined-reference",""],
  ["","Later#x","module-default-parameter-order",",Later:number=2"]
])("#3034 keeps author-side failure classification for %s / %s",async(declaration,expression,code,following)=>{
  const source=["nui 1","module Pattern() {",declaration,
    "module Read(X:number="+expression+following+") {","point Out=coordinate(x:X,y:0)","}",
    "instance Child=Read()","}","instance One=Pattern()"].join("\n");
  const root=rootSource("3034-default-diagnostic",source);
  const loaded=await buildRoot(root,new Map(),undefined,undefined,true);
  const diagnostic=loaded.analysis.root!.diagnostics.find(item=>item.code===code);
  expect(diagnostic,JSON.stringify(loaded.analysis.root!.diagnostics)).toBeDefined();
  const at=source.indexOf(expression);
  expect(diagnostic?.physicalSpan?.segments).toEqual([{from:at,to:at+expression.length}]);
  expect(loaded.analysis.root!.definitions.find(definition=>definition.name==="Read")?.parameters[0]?.defaultExpression?.type).toBeNull();
});

it.each([false,true].flatMap(saved=>[false,true].flatMap(parameter=>[false,true].map(empty=>({saved,parameter,empty})))))(
  "#2982 typed iteration slots are identical in the exact graph and compiler (saved=$saved, parameter=$parameter, empty=$empty)",
  async({saved,parameter,empty})=>{
    const values=empty?"[]":"[3,4]";
    const definition=["nui 1", (saved?"export ":"")+(parameter?"module Pattern(Items:number[]) {":"module Pattern() {"),
      ...(!parameter?["  const Items:number[]="+values]:[]),
      "  namespace Origin {","    for i in Items carry Total:number=7 {","      next Total=Total+i","    }",
      "    point Result=coordinate(x:Total,y:0)","  }","}"].join("\n");
    const args=parameter?"Items:"+values:"";
    const source=saved?["nui 1",'import "./lib.nui" as lib',`instance One=lib::Pattern(${args})`].join("\n"):
      definition+"\n"+`instance One=Pattern(${args})`;
    const root=rootSource("2982-iteration-root",source);
    const lib=savedSource("2982-iteration-library","v1",definition);
    const {graph,analysis,context,compiled}=await buildRoot(root,saved?new Map([[root.documentId+"|./lib.nui",lib]]):new Map(),undefined,undefined,true);
    const declaringDocument=saved?lib.documentId:root.documentId;
    const owner=graph.nodes.get(declaringDocument)!;
    const slot=[...owner.artifact.sourceLexicalNamespace.scopeIndex.forGroupIterationSlots.values()].find(row=>row.name==="i");
    expect(slot?.valueType).toEqual({kind:"number"});
    expect(analysis.analysesByDocument.get(declaringDocument)?.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
    expect(context.valid).toBe(true);
    expect(compiled.diagnostics.filter(row=>row.severity==="error")).toEqual([]);
    expect(isLastGoodDslDocument(compiled)).toBe(true);
    if(isLastGoodDslDocument(compiled)){
      const evaluation=evaluateElements(compiled.document.elements,buildEvaluationOptions({compiledDocument:compiled,evaluationLimitIndex:undefined}));
      expect(evaluation.errors).toEqual([]);
      expect([...evaluation.computedGeometry.values()].find(row=>row.name==="Result")).toMatchObject({kind:"point",x:empty?7:14,y:0});
    }
  });

it("#3055 direct and prepared Hover keep defining documents distinct even when local statement IDs collide",async()=>{
 const saved=savedSource("3055-lib","v1",["nui 1","export module Maker() {",
   "point Public=coordinate(x:99,y:0)",
   "for i in range(min:0,max:1,step:1) {","point Generated=coordinate(x:i,y:1)","}",
   "export { Public }","}"].join("\n"));
 const raw=["nui 1",'import "./lib.nui" as lib',"point Local=coordinate(x:2,y:0)",
   "point Use=offset(from:Local,dx:1,dy:0)","instance Saved=lib::Maker()",""].join("\n");
 const root=rootSource("3055-root",raw,51),dependencies=new Map([["3055-root|./lib.nui",saved]]),cache=new SavedDocumentArtifactCache();
 const first=await buildRoot(root,dependencies,undefined,cache,true);
 const node=first.graph.nodes.get(saved.documentId)!;
 const savedIndex=node.artifact.parsed.statements.findIndex(row=>row.name==="Public");
 const localIndex=first.compiled.statements.findIndex(row=>row.name==="Local");
 const ids=new Map(first.graph.nodes.get(root.documentId)!.artifact.statementIdByStatementIndex);
 const colliding=node.artifact.statementIdByStatementIndex.get(savedIndex)!;
 ids.set(localIndex,colliding);
 const {compiled,context}=await buildRoot(root,dependencies,ids,cache,true);
 expect(context.valid,JSON.stringify(compiled.diagnostics)).toBe(true);
 expect(context.qualifiesRuntimePaths).toBe(true);
 const owners=sourceOwnerByRuntimeElementId({...compiled,statementMap:compiled.statementMap!});
 const local=[...owners.values()].find(row=>row.sourceStatementIndex===localIndex&&!row.sourceDocumentId)!;
 const remote=[...owners.values()].find(row=>row.sourceDocumentId===saved.documentId&&row.sourceStatementIndex===savedIndex)!;
 expect(local.sourceStatementId).toBe(remote.sourceStatementId);
 expect(local.runtimeElementId).not.toBe(remote.runtimeElementId);
 const source={normalizedSource:raw,sourceRevision:51},semantic={sourceRevision:51,compiled};
 const view=createDslHoverQueryView(source,compiled,semantic);
 const at=raw.indexOf("from:Local")+5,decl=raw.indexOf("point Local")+6;
 expect(queryDslGeometryHoverTarget({source,semantic,position:at+1})).toEqual({range:{from:at,to:at+5},elementId:local.runtimeElementId});
 expect(view?.geometry(at+1)).toEqual({range:{from:at,to:at+5},elementId:local.runtimeElementId});
 expect(queryDslGeometryHoverDeclarationRange({source,semantic,elementId:local.runtimeElementId})).toEqual({from:decl,to:decl+5});
 expect(view?.declarationRange(local.runtimeElementId)).toEqual({from:decl,to:decl+5});
 expect(queryDslGeometryHoverDeclarationRange({source,semantic,elementId:remote.runtimeElementId})).toBeNull();
 expect(view?.declarationRange(remote.runtimeElementId)).toBeNull();
 const generatedIndex=node.artifact.parsed.statements.findIndex(row=>row.name==="Generated");
 const generated=[...owners.values()].filter(row=>row.sourceDocumentId===saved.documentId&&row.sourceStatementIndex===generatedIndex);
 expect(generated.length).toBeGreaterThan(0);
 for(const owner of generated){
   expect(isInsideGeneratedForGroup(compiled,owner)).toBe(true);
   expect(queryDslGeometryHoverDeclarationRange({source,semantic,elementId:owner.runtimeElementId})).toBeNull();
   expect(view?.declarationRange(owner.runtimeElementId)).toBeNull();
 }
});

describe("#3325 saved sewing symbols", () => {
  const text = [
    "nui 1",
    "export fabric Cloth(weftDeg:0,weftStiffness:40,warpStiffness:60,shearStiffness:25,bend:0,densityKgM2:0.3,roughness:0.8)",
    "export module Pattern() {", "  line Edge=segment(start:(0,0),end:(8,0))",
    "  panel Local(outline:[rim: Edge], marks:[center: Edge#start])",
    "  export { cut: Local }", "}"
  ].join("\n");
  const library = savedSource("panel-lib", "v1", text);
  const source = rootSource("sewing-consumer", [
    "nui 1", 'import "./lib.nui" as lib', "instance other=lib::Pattern()", "instance item=lib::Pattern()",
    "assembly Toy(fabric:lib::Cloth,front:A) {",
    "  piece A(panel:item.cut)", "  piece B(panel:other.cut)",
    "  sew Join(a:[A.rim],b:[B.rim],match:[(A.center,B.center)])",
    "  chamber Main(parts:[A,B],pressurePa:100)", "}"
  ].join("\n"));
  const modules = new Map([[`${source.documentId}|./lib.nui`,library]]);
  it.each([
    ["cut", "cut: Local", 2], ["rim", "rim: Edge", 2],
    ["center", "center: Edge", 2], ["Cloth", "Cloth(", 1]
  ] as const)("navigates and proves edits for %s from distinct instances", async (name, site, count) => {
    const caller = await buildRoot(source, modules, undefined, undefined, true);
    const ids = caller.graph.nodes.get(library.documentId)!.artifact.statementIdByStatementIndex;
    const owner = await buildRoot(rootSource(library.documentId, text), new Map(), ids, undefined, true);
    const [declarations, readers] = [owner, caller].map(({ graph, compiled }) => {
      expect(compiled.diagnostics).toEqual([]);
      return buildMultiDocumentSemanticOccurrenceIndex({ graph, documentViews: [
        projectMultiDocumentModuleSemanticDocumentView({source: graph.rootSource, compiled})
      ] });
    });
    const position = source.normalizedSource.indexOf(name);
    const definition = queryMultiDocumentDefinition({index:readers, documentId:source.documentId,position});
    expect(definition?.target.source.documentId).toBe(library.documentId);
    expect(definition?.target.range.from).toBe(text.indexOf(site));
    const request = { index:declarations, documentId:library.documentId, position:text.indexOf(site),
      reverseImporters: { status:"complete" as const, indexes:[readers] } };
    expect(queryMultiDocumentReferences(request)?.references).toHaveLength(count);
    const proveDocument = createMultiDocumentModuleRenameDocumentProof({
      graph: owner.graph, analysis: owner.analysis, graphs:[caller.graph],
      compiledByDocument:new Map([[source.documentId,caller.compiled],[library.documentId,owner.compiled]])
    });
    const plan = planMultiDocumentRename({ ...request, newName:"Changed", proveDocument });
    expect(plan.status,JSON.stringify(plan)).toBe("ok");
    if (plan.status === "ok") {
      const edits = plan.plan.documents.find(d=> d.source.documentId === source.documentId)!.edits;
      expect(edits.map(e=>e.expectedText)).toEqual(Array(count).fill(name));
      expect(edits.every(e=>e.newText === "Changed")).toBe(true);
    }
    expect(planMultiDocumentRename({ ...request, newName:"Changed", proveDocument,
      reverseImporters:undefined }).status).toBe("rejected");
  });

  it("retains the saved fabric without a Module when editing geometry and artwork", async () => {
    const fabric = savedSource("cloth-only", "v1", text.split("\nexport module")[0]!);
    const input = rootSource("artwork", [
      "nui 1",'import "./cloth.nui" as kit',
      "line Edge=segment(start:(0,0),end:(8,0))",
      "panel Cut(outline:[rim:Edge],marks:[center:Edge#start])",
      "layer Ink","line Stroke in Ink=segment(start:(0,0),end:(8,0))","group Art = [Stroke]",
      "assembly Toy(fabric:kit::Cloth,front:A) {","  piece A(panel:Cut)","  piece B(panel:Cut)",
      "  texture Image(target:A,source:Art,layers:[Ink],order:[Stroke])",
      "  sew Join(a:[A.rim],b:[B.rim])","  chamber Body(parts:[A,B],pressurePa:100)","}"
    ].join("\n"));
    const { compiled } = await buildRoot(input, new Map([[`${input.documentId}|./cloth.nui`,fabric]]),undefined,undefined,true);
    expect(compiled.diagnostics).toEqual([]);
    const snapshot = {source:input,semantic:{compiled,sourceRevision:input.sourceRevision}};
    for (const name of ["Edge","Stroke","Ink","Art"]) {
      const positions = [...input.normalizedSource.matchAll(new RegExp(name,"g"))].map(m=>m.index!);
      expect(positions.length).toBeGreaterThan(1);
      for (const pos of positions) {
        const r = planDslRenameEditsResult(snapshot,pos,"Renamed");
        expect(r.status,name).toBe("ok");
        if (r.status === "ok") expect(r.plan.edits.map(e=>[e.from,e.expectedText,e.newText]))
          .toEqual(positions.map(from=>[from,name,"Renamed"]));
      }
    }
    expect(planDslRenameEditsResult(snapshot,input.normalizedSource.indexOf("Edge"),"Stroke").status).toBe("rejected");
  });

  it.each([["item.cut","item.","cut"],["A.rim","A.","rim"],["lib::Cloth","lib::","Cloth"]])(
    "completes %s from a current saved dependency", async (site,prefix,label) => {
      const pos = source.normalizedSource.indexOf(site);
      const current = rootSource(source.documentId,source.normalizedSource.replace(site,prefix));
      const {compiled} = await buildRoot(current,modules,undefined,undefined,true);
      const result = queryDslCompletion({source:current,position:pos+prefix.length,semantic:{compiled,sourceRevision:1}});
      expect(result?.candidates.map(c=>c.label)).toEqual([label]);
      expect(result?.requireCurrentSavedGraph).toBe(true);
    }
  );
});
