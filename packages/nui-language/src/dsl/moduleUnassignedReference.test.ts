import { expect, it, vi } from "vitest";
import {
  analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost,
  moduleDeclarationContributor, savedSourceFingerprintFromHost
} from "../workspace-entry";
import { createModuleRuntimeContext } from "./moduleRuntimeContext";
import { importedUnassignedModuleGeometryEdges, resolveModuleUnassignedArguments } from "./moduleUnassignedReference";

it("#2561 S2 resolves only the exact imported saved signature and authored marker ranges", async () => {
  const normalizedSource = [
    "nui 1", 'import "./one.nui" as contract', 'import "./two.nui" as other',
    "module Part(a: path, b: point, c: line) {", "}",
    "instance Local = Part(a: <?>, b: <?>, c: <?>)",
    "instance First = contract::Part(a: <?>, b: <?>, c: <?>)",
    "instance Second = other::Part(a: <?>, b: <?>, c: <?>)",
    "point FromFirst = offset(from: First.Mark, dx: 1, dy: 2)",
    "point FromSecond = offset(from: Second.Mark, dx: 1, dy: 2)"
  ].join("\n");
  const id = (key: string) => documentIdFromHost(`file:///marker/${key}.nui`);
  const graph = await buildMultiDocumentImportGraph({
    root: { kind: "root-current", documentId: id("main"), sourceRevision: 25, normalizedSource },
    declarationContributors: [moduleDeclarationContributor],
    loader: { loadSavedDependency: async (_importer, path) => {
      if (path !== "./one.nui" && path !== "./two.nui") return { status: "failed", reason: "missing" };
      const one = path === "./one.nui";
      const key = one ? "one" : "two";
      return { status: "loaded", snapshot: {
        kind: "dependency-saved", documentId: id(key), savedSourceFingerprint: savedSourceFingerprintFromHost(key),
        normalizedSource: "nui 1\nexport module Part(" +
          (one ? "a: point, b: line, c: path" : "a: line, b: path, c: point") + ") {\npoint Mark = coordinate(x: 1, y: 2)\nexport { Mark }\n}"
      } };
    } }
  });
  const analysis = analyzeMultiDocumentModuleSemantics(graph);
  const context = createModuleRuntimeContext(graph, analysis);
  const parsed = graph.nodes.get(graph.rootDocumentId)!.artifact.parsed;
  const idOf = (name: string) => graph.nodes.get(graph.rootDocumentId)!.artifact.statementIdByStatementIndex
    .get(parsed.statements.findIndex(statement => statement.name === name));
  expect(importedUnassignedModuleGeometryEdges(context)).toEqual([
    expect.objectContaining({ consumerId: idOf("FromFirst"), producerId: idOf("First"), exportName: "Mark" }),
    expect.objectContaining({ consumerId: idOf("FromSecond"), producerId: idOf("Second"), exportName: "Mark" })
  ]);
  const cases = [
    ["Local", "main", ["path", "point", "line"]],
    ["First", "one", ["point", "line", "path"]],
    ["Second", "two", ["line", "path", "point"]]
  ] as const;
  for (const [name, library, kinds] of cases) {
    const index = parsed.statements.findIndex(statement => statement.kind === "moduleInstance" && statement.name === name);
    const resolved = resolveModuleUnassignedArguments(parsed, context, index);
    expect(resolved.map(entry => entry.geometryInterface)).toEqual(kinds);
    expect(resolved.map(entry => entry.definitionId.documentId)).toEqual(kinds.map(() => id(library)));
    expect(resolved.map(entry => normalizedSource.slice(entry.range.from, entry.range.to))).toEqual(["<?>", "<?>", "<?>"]);
    const stale = { ...parsed, sourceRevision: parsed.sourceRevision + 1 };
    expect(resolveModuleUnassignedArguments(stale, context, index)).toEqual([]);
  }
});

it("#2561 S2 projects an incomplete saved instance and exact consumers without materializing a fake argument", async () => {
  const { compileDslDocument } = await import("./dslDocument");
  const { queryDslReferencePickTarget } = await import("./dslReferencePickQuery");
  const text = [
    "nui 1", 'import "./part.nui" as contract', "point A = coordinate(x: 0, y: 0)",
    "instance Draft = contract::Part(a: <?>)", "point Dep = offset(from: Draft.Mark, dx: 1, dy: 2)",
    "point Transitive = offset(from: Dep, dx: 2, dy: 3)", "instance Sibling = contract::Part(a: A)",
    "point KeepSibling = offset(from: Sibling.Mark, dx: 3, dy: 4)", "point Tail = coordinate(x: 80, y: 90)"
  ].join("\n");
  const graph = await buildMultiDocumentImportGraph({
    root: { kind: "root-current", documentId: documentIdFromHost("file:///preview/main.nui"),
      sourceRevision: 26, normalizedSource: text },
    declarationContributors: [moduleDeclarationContributor],
    loader: { loadSavedDependency: async () => ({ status: "loaded", snapshot: {
      kind: "dependency-saved", documentId: documentIdFromHost("file:///preview/part.nui"),
      savedSourceFingerprint: savedSourceFingerprintFromHost("part-fp"),
      normalizedSource: "nui 1\nexport module Part(a: point) {\npoint Mark = offset(from: a, dx: 1, dy: 2)\nexport { Mark }\n}"
    } }) }
  });
  const semantic = analyzeMultiDocumentModuleSemantics(graph);
  const context = createModuleRuntimeContext(graph, semantic);
  const root = graph.nodes.get(graph.rootDocumentId)!.artifact;
  const base = compileDslDocument(text, { preparsed: root.parsed, sourceRevision: 26,
    assignedStatementIds: root.statementIdByStatementIndex, moduleRuntimeContext: context });
  expect(base.document).toBeNull();
  const draft = base.unassignedReferenceDraft;
  const from = text.indexOf("<?>");
  const target = queryDslReferencePickTarget({ source: { normalizedSource: text, sourceRevision: 26 },
    position: from + 3, semantic: { compiled: base, sourceRevision: 26 } });
  expect(target).toMatchObject({ range: { from, to: from + 3 }, expectedGeometryInterface: "point", multiplicity: "single" });
  expect(draft).toBeDefined();
  const excluded = root.parsed.statements.filter((_, index) => draft?.excludedStatementIds.has(root.statementIdByStatementIndex.get(index)!));
  expect(excluded.map(item => item.name)).toEqual(["Draft", "Dep", "Transitive"]);
  expect(draft?.compiled.document?.elements.map(item => item.name)).toEqual(["A", "Sibling", "Mark", "KeepSibling", "Tail"]);
  expect(draft?.compiled.spans.sourceMap).toBe(root.parsed.sourceMap);
  expect(draft?.compiled.moduleRuntimeContext?.graph.dependencyFingerprints).toBe(graph.dependencyFingerprints);
});

it.each([false, true])("#2561 S2 keeps the exact same-file Module Example occurrences and removes the body/export closure (%s)", async exported => {
  const { compileDslDocument } = await import("./dslDocument");
  const { queryDslReferencePickTarget } = await import("./dslReferencePickQuery");
  const text = [
    "nui 1", "module Part(dx: number) {", "  point A = coordinate(x: dx, y: 0)",
    "  point B = coordinate(x: dx + 20, y: 0)", "  line Internal = segment(start: <?>, end: <?>)",
    "  path Derived = from(source: Internal)", "  point Transitive = onLine(from: Derived#start, distance: 4)",
    "  line Guide = segment(start: A, end: B)", exported ? "  export { Out: Derived, Guide }" : "  export { Guide }", "}",
    "module Other(dx: number) {", "  point A = coordinate(x: dx, y: 0)", "}",
    "example {", "  instance Demo = Part(dx: 0)", "  instance Sibling = Part(dx: 40)",
    "  instance Foreign = Other(dx: 80)", "  point A = coordinate(x: 120, y: 0)",
    ...(exported ? ["  path Use = from(source: Demo.Out)", "  path Still = from(source: Demo.Guide)"] : []), "}"
  ].join("\n");
  const id = documentIdFromHost("file:///preview/same.nui");
  const graph = await buildMultiDocumentImportGraph({
    root: { kind: "root-current", documentId: id, sourceRevision: 27, normalizedSource: text },
    declarationContributors: [moduleDeclarationContributor],
    loader: { loadSavedDependency: async () => ({ status: "failed", reason: "missing" }) }
  });
  const root = graph.nodes.get(id)!.artifact;
  const context = createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph));
  const base = compileDslDocument(text, { preparsed: root.parsed, sourceRevision: 27,
    assignedStatementIds: root.statementIdByStatementIndex, moduleRuntimeContext: context });
  expect(base.document).toBeNull();
  const draft = base.unassignedReferenceDraft;
  expect(draft).toBeDefined();
  expect(root.parsed.statements.filter((_, index) => draft?.excludedStatementIds.has(root.statementIdByStatementIndex.get(index)!))
    .map(item => item.name)).toEqual(["Internal", "Derived", "Transitive", ...(exported ? ["Use"] : [])]);
  expect(draft?.compiled.document?.elements.map(item => item.name)).toEqual([
    "Demo", "A", "B", "Guide", "Sibling", "A", "B", "Guide", "Foreign", "A", "A", ...(exported ? ["Still"] : [])
  ]);
  if (exported) {
    expect(base.moduleSemanticAnalysis?.definitions[0]?.exports.map(item => [item.name, item.sourceSlot?.entryIndex]))
      .toEqual([["Out", 0], ["Guide", 1]]);
    expect(draft?.compiled.moduleSemanticAnalysis?.definitions[0]?.exports.map(item => [item.name, item.sourceSlot?.entryIndex]))
      .toEqual([["Guide", 1]]);
  }
  const from = text.indexOf("<?>");
  expect(queryDslReferencePickTarget({ source: { normalizedSource: text, sourceRevision: 27 },
    position: from + 3, semantic: { compiled: base, sourceRevision: 27 } })).toMatchObject({
    range: { from, to: from + 3 }, expectedGeometryInterface: "point", multiplicity: "single"
  });
});

it.each([
  { unrelated: "", draft: true },
  { unrelated: "point Bad = between(start: IndependentLine,end: bottom,ratio:0.5)", draft: false },
  { unrelated: "point Bad = offset(from: Missing,dx:1,dy:2)", draft: false }
])("#2954 holds only the exact rejected lexical consumer of a withheld producer: $unrelated", async ({unrelated,draft})=>{
  const {compileDslDocument}=await import("./dslDocument");
  const normalizedSource=[
    "nui 1", "module Shape() {",
    "point top = coordinate(x:0,y:10)", "point bottom = coordinate(x:0,y:0)",
    "line IndependentLine = segment(start:top,end:bottom)",
    "namespace Work {",
    "point Dep = between(start:top,end:bottom,ratio:0.5)",
    "line top = polar(start:<?>,angle:0,length:10)",
    unrelated, "point Tail = coordinate(x:21,y:22)",
    "}", "}", "example {", "instance Demo = Shape()", "}"
  ].join("\n");
  const id=documentIdFromHost("file:///preview/rejected.nui");
  const graph=await buildMultiDocumentImportGraph({
    root:{kind:"root-current",documentId:id,sourceRevision:55,normalizedSource},
    declarationContributors:[moduleDeclarationContributor],
    loader:{loadSavedDependency:async()=>({status:"failed",reason:"missing"})}
  });
  const root=graph.nodes.get(id)!.artifact;
  const context=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}));
  const options={preparsed:root.parsed,sourceRevision:55,assignedStatementIds:root.statementIdByStatementIndex,
    stagedRootScalarReferenceRoles:true as const,moduleRuntimeContext:context};
  const authored=compileDslDocument(normalizedSource,options);
  expect(authored.document).toBeNull();
  expect(!!authored.unassignedReferenceDraft).toBe(draft);
  expect(authored.diagnostics.some(x=>x.code==="module-geometry-type-mismatch")).toBe(true);
  if(draft){
    const projection=authored.unassignedReferenceDraft!;
    expect(projection.withheldSourceDiagnostics?.map(x=>x.code)).toEqual(["module-geometry-type-mismatch"]);
    const excluded=root.parsed.statements.filter((_,i)=>projection.excludedStatementIds.has(root.statementIdByStatementIndex.get(i)!));
    expect(excluded.map(item=>item.name)).toEqual(["Dep","top"]);
    expect(projection.compiled.document?.elements.map(x=>x.name)).toContain("IndependentLine");
    expect(projection.compiled.document?.elements.map(x=>x.name)).toContain("Tail");
  }
  const formal=compileDslDocument(normalizedSource,{...options,sourcePurpose:"formal-output"});
  expect(formal.document).toBeNull();
  expect(formal.unassignedReferenceDraft).toBeUndefined();
});

it.each(["root", "module", "saved"] as const)("#3250 canonical retained transformation distinguishes changed recipe or reader in %s", async mode => {
  const { compileDslDocument } = await import("./dslDocument");
  const { projectUnassignedAuthoredStatements } = await import("./dslUnassignedReferenceProjection");
  const { projectAuthoringRootOnSavedGraph } = await import("../document/multiDocumentImportGraph");
  const { projectStatementIndexMap } = await import("./exampleSourceProjection");
  const { canonicalRetainedTransformationGraphMatches, canonicalTransformationStageIdentity } = await import("./moduleSegmentMoveProof");
  const { transformationStageKey } = await import("./transformationRecipes");
  const rootId = documentIdFromHost("file:///stage/main.nui");
  const source = ["nui 1", ...(mode === "saved" ? ['import "./lib.nui" as lib'] : []),
    ...(mode === "root" ? [] : ["module Shape(dx:number) {"]),
    "line Base=segment(start:(0,0),end:(200,0))", "point Cut40=coordinate(x:40,y:0)",
    "point Cut100=coordinate(x:100,y:0)", "point Unrelated=offset(from:Cut40,dx:1,dy:1)",
    "extract E(source:Base,parts:[lower:start..Cut40,upper:Cut40..Cut100,])", "move E.upper(from:(0,0),to:(0,10))",
    "path Dependent=from(source:E.upper)", ...(mode === "root" ? [] : ["}","example {","instance One=Shape(dx:0)",
      ...(mode === "saved" ? ["instance Other=lib::Mark()"] : []),"}"])].join("\n");
  const compile = async (normalizedSource: string, revision: number, ids?: ReadonlyMap<number, string>) => {
    const graph = await buildMultiDocumentImportGraph({
      root: { kind:"root-current", documentId:rootId, sourceRevision:revision, normalizedSource },
      declarationContributors:[moduleDeclarationContributor], stagedAuthoredEndpoint:true,
      rootStatementIdByStatementIndex:ids,
      loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{kind:"dependency-saved",
        documentId:documentIdFromHost("file:///stage/lib.nui"), savedSourceFingerprint:savedSourceFingerprintFromHost("lib-1"),
        normalizedSource:"nui 1\nexport module Mark() {\npoint Fixed=coordinate(x:31,y:41)\n}"}})}
    });
    const artifact=graph.nodes.get(rootId)!.artifact;
    const context=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}));
    const compiled=compileDslDocument(normalizedSource,{preparsed:artifact.parsed,sourceRevision:revision,
      assignedStatementIds:artifact.statementIdByStatementIndex,stagedRootScalarReferenceRoles:true,moduleRuntimeContext:context});
    return {graph,artifact,compiled};
  };
  const {graph,artifact,compiled:before}=await compile(source,21);
  expect(before.document).toBeTruthy();
  const omittedIndex=artifact.parsed.statements.findIndex(statement=>statement.kind === "element" && statement.name === "Unrelated");
  const omitted=artifact.statementIdByStatementIndex.get(omittedIndex)!;
  const retained=projectUnassignedAuthoredStatements(artifact.parsed,artifact.statementIdByStatementIndex,new Set([omitted]))!;
  const ids=projectStatementIndexMap(artifact.statementIdByStatementIndex,retained.indexes)!;
  const projectedGraph=projectAuthoringRootOnSavedGraph(graph,retained.parsed,ids,[moduleDeclarationContributor])!;
  const projectedContext=createModuleRuntimeContext(projectedGraph,analyzeMultiDocumentModuleSemantics(projectedGraph));
  const after=compileDslDocument(source,{preparsed:retained.parsed,sourceRevision:21,assignedStatementIds:ids,
    stagedRootScalarReferenceRoles:true,moduleRuntimeContext:projectedContext});
  expect(after.document).toBeTruthy();
  const priorRecipe=(before.runtimeTransformationRecipes??before.transformationRecipes)![0]!;
  const nextRecipe=(after.runtimeTransformationRecipes??after.transformationRecipes)![0]!;
  expect(priorRecipe.stageName).not.toBe(nextRecipe.stageName);
  const stage=(compiled:typeof before,recipe:typeof priorRecipe)=>canonicalTransformationStageIdentity(compiled)?.get(
    transformationStageKey(recipe.targets[0]!.ownerId,recipe.targets[0]!.occurrenceIndex,[recipe.stageName!]));
  expect(stage(before,priorRecipe)).toBeDefined();
  expect(stage(before,priorRecipe)).toEqual(stage(after,nextRecipe));
  expect(canonicalRetainedTransformationGraphMatches(before,after)).toBe(true);
  const retainedSource=source.split("\n").filter(line=>!line.startsWith("point Unrelated")).join("\n");
  for(const changedSource of [retainedSource.replace("to:(0,10)","to:(0,20)"),
    retainedSource.replace("move E.upper","move E.lower"),retainedSource.replace("source:E.upper","source:E.lower")]) {
    const {compiled:changed}=await compile(changedSource,22,ids);
    expect(changed.document).toBeTruthy();
    expect(canonicalRetainedTransformationGraphMatches(before,changed)).toBe(false);
  }
  const forged={...after,typedDependencyGraph:{...after.typedDependencyGraph!,
    transformationPlans:after.typedDependencyGraph!.transformationPlans.map(plan=>({...plan,recipeId:"forged"}))}};
  expect(canonicalRetainedTransformationGraphMatches(before,forged)).toBe(false);
  expect(canonicalTransformationStageIdentity(forged)).toBeNull();
});


it.each([false,true])("#3250 independent retained stage in a dormant or instantiated definition (%s)",async instantiated=>{
  const {compileDslDocument}=await import("./dslDocument");
  const source=["nui 1", "module Hole() {", "point A=coordinate(x:1,y:2)",
    "point Unrelated=offset(from:<?>,dx:1,dy:1)", "}", "module Independent() {",
    "line Base=segment(start:(0,0),end:(200,0))", "point Cut40=coordinate(x:40,y:0)", "point Cut100=coordinate(x:100,y:0)",
    "extract E(source:Base,parts:[lower:start..Cut40,upper:Cut40..Cut100,])", "move E.upper(from:(0,0),to:(0,10))",
    "path Dependent=from(source:E.upper)", "}", "example {","instance One=Hole()",
    ...(instantiated?["instance Two=Independent()"]:[]),"}"].join("\n");
  const id=documentIdFromHost("file:///stage/dormant.nui");
  const graph=await buildMultiDocumentImportGraph({root:{kind:"root-current",documentId:id,sourceRevision:21,normalizedSource:source},
    stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],loader:{loadSavedDependency:async()=>({status:"failed",reason:"missing"})}});
  const artifact=graph.nodes.get(id)!.artifact;
  const context=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}));
  const compiled=compileDslDocument(source,{preparsed:artifact.parsed,sourceRevision:21,assignedStatementIds:artifact.statementIdByStatementIndex,stagedRootScalarReferenceRoles:true,moduleRuntimeContext:context});
  const draft=compiled.unassignedReferenceDraft?.compiled;
  expect(draft?.document).toBeTruthy();
  expect(draft?.document?.elements.filter(e=>e.name==="Dependent")).toHaveLength(instantiated?1:0);
});

it.each([1,2])("#3250 lost exact owner in one of %s live instances rejects", async count=>{
  const {compileDslDocument}=await import("./dslDocument");
  const ownership=await import("./sourceOwnership");
  const source=["nui 1", "module Hole() {", "point A=coordinate(x:1,y:2)", "point Unrelated=offset(from:<?>,dx:1,dy:1)", "}",
    "module Independent() {", "line Base=segment(start:(0,0),end:(200,0))", "point Cut40=coordinate(x:40,y:0)", "point Cut100=coordinate(x:100,y:0)",
    "extract E(source:Base,parts:[lower:start..Cut40,upper:Cut40..Cut100,])", "move E.upper(from:(0,0),to:(0,10))",
    "path Dependent=from(source:E.upper)", "}", "example {","instance One=Hole()","instance Two=Independent()",...(count===2?["instance Three=Independent()"]:[]),"}"].join("\n");
  const id=documentIdFromHost("file:///stage/main.nui");
  const graph=await buildMultiDocumentImportGraph({root:{kind:"root-current",documentId:id,sourceRevision:21,normalizedSource:source},
    stagedAuthoredEndpoint:true,declarationContributors:[moduleDeclarationContributor],loader:{loadSavedDependency:async()=>({status:"failed",reason:"missing"})}});
  const artifact=graph.nodes.get(id)!.artifact;
  const context=createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true}));
  const options={preparsed:artifact.parsed,sourceRevision:21,assignedStatementIds:artifact.statementIdByStatementIndex,stagedRootScalarReferenceRoles:true as const,moduleRuntimeContext:context};
  expect(compileDslDocument(source,options).unassignedReferenceDraft?.compiled.document).toBeTruthy();
  const original=ownership.authoredRuntimeSourceOccurrences;
  let hits=0;
  const spy=vi.spyOn(ownership,"authoredRuntimeSourceOccurrences").mockImplementation((document,index,documentId)=>{
    const rows=original(document,index,documentId);
    if(rows?.length!==count||!document.moduleMaterialization)return rows;
    hits++;
    const missing=rows[0]!.owner.runtimeElementId;
    const originByRuntimeElementId=new Map(document.moduleMaterialization.originByRuntimeElementId);
    originByRuntimeElementId.delete(missing);
    return original({...document,moduleMaterialization:{...document.moduleMaterialization,originByRuntimeElementId,
      executionStatements:document.moduleMaterialization.executionStatements.filter(row=>row.runtimeElementId!==missing)}},index,documentId);
  });
  try{
    expect(compileDslDocument(source,options).unassignedReferenceDraft).toBeUndefined();
    expect(hits).toBeGreaterThan(0);
  }finally{spy.mockRestore();}
});

it.each(["empty", "marker", "invalid-left", "two-empty", "malformed-right", "formal", "saved"] as const)(
  "#3242 admits only the proved current authoring interval vacancy and withholds its staged dependency closure: %s", async mode => {
    const { compileDslDocument } = await import("./dslDocument");
    const rootId = documentIdFromHost("file:///extract-draft/main.nui");
    const libId = documentIdFromHost("file:///extract-draft/lib.nui");
    const interval = mode === "marker" ? "lower:start..Cut,upper:Cut..<?>" :
      mode === "invalid-left" ? "lower:..Cut,upper:Cut.." :
      mode === "two-empty" ? "lower:start..,upper:Cut.." :
      mode === "malformed-right" ? "lower:start..Cut,upper:Cut..(89,3)" :
      "lower:start..Cut,upper:Cut..";
    const body = [
      "line Base=segment(start:(0,0),end:(200,0))", "point Cut=coordinate(x:40,y:0)",
      "point Independent=coordinate(x:100,y:0)", "extract F(source:Base,parts:[whole:start..end])",
      `extract E(source:Base,parts:[${interval}])`,
      "move E.upper(from:(0,0),to:(0,10))", "path Dependent=from(source:E.upper)"
    ];
    const source = mode === "saved" ? 'nui 1\nimport "./lib.nui" as lib\ninstance Use=lib::Shape()' :
      ["nui 1", ...body].join("\n");
    const library = ["nui 1", "export module Shape() {", ...body, "}"].join("\n");
    const graph = await buildMultiDocumentImportGraph({
      root: { kind:"root-current", documentId:rootId, normalizedSource:source, sourceRevision:12 },
      ...(mode==="formal" ? { rootPurpose:"formal-output" as const } : {}),
      declarationContributors:[moduleDeclarationContributor],
      loader:{loadSavedDependency:async()=>({status:"loaded",snapshot:{
        kind:"dependency-saved",documentId:libId,savedSourceFingerprint:savedSourceFingerprintFromHost("extract-source"),
        normalizedSource:library
      }})}
    });
    const artifact=graph.nodes.get(rootId)!.artifact;
    const compiled=compileDslDocument(source,{
      preparsed:artifact.parsed,sourceRevision:12,assignedStatementIds:artifact.statementIdByStatementIndex,
      moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph)),
      ...(mode==="formal"?{sourcePurpose:"formal-output" as const}:{})
    });
    expect(compiled.document).toBeNull();
    if(mode!=="empty"&&mode!=="marker"){
      expect(compiled.unassignedReferenceDraft).toBeUndefined();
      expect(graph.valid).toBe(false);
      return;
    }
    expect(graph.valid).toBe(true);
    const draft=compiled.unassignedReferenceDraft;
    expect(draft?.compiled.document?.elements.map(e=>e.name)).toEqual(["Base","Cut","Independent","whole","lower"]);
    const excluded=artifact.parsed.statements.filter((_,index)=>draft?.excludedStatementIds.has(artifact.statementIdByStatementIndex.get(index)!));
    expect(excluded.map(s=>s.kind==="transformation"?s.construction:s.name)).toEqual(["upper","move","Dependent"]);
    expect(compiled.diagnostics.map(d=>d.code)).toEqual(["unassigned-geometry-reference"]);
    expect(draft?.compiled.diagnostics).toEqual([]);
  }
);
