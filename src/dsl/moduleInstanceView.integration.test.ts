import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildOutputPlan } from "../output/outputCore";
import { expect, inject, it } from "vitest";
import { compileDslDocument, createModuleRuntimeContext, parseDsl, projectModuleDemand, queryDslFormatting, resolveSourceLexicalPath } from "@nuinuicad/nui-language";
import {
  analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph,
  buildMultiDocumentSemanticOccurrenceIndex, createMultiDocumentModuleRenameDocumentProof,
  planMultiDocumentRename, projectMultiDocumentModuleSemanticDocumentView, queryMultiDocumentDefinition,
  documentIdFromHost, moduleDeclarationContributor, savedSourceFingerprintFromHost,
  type DependencySavedSourceSnapshot, type MultiDocumentSavedSourceLoader,
  type RootCurrentSourceSnapshot, type SavedDependencyLoadResult
} from "@nuinuicad/nui-language/workspace";
import { RustEvaluationProcess } from "../node/rustEvaluationProcess";
import { type EvaluationPayload } from "../geometry/evaluationPayload";
import { evaluatePreparedRust, prepareRustEvaluation } from "../geometry/rustEvaluationRunner";
import { evaluateElements } from "../geometry/evaluate";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";

const rootSource = (id: string, normalizedSource: string): RootCurrentSourceSnapshot => ({
  kind: "root-current",
  documentId: documentIdFromHost(id),
  normalizedSource,
  sourceRevision: 1
});

const savedSource = (id: string, fingerprint: string, normalizedSource: string): DependencySavedSourceSnapshot => ({
  kind: "dependency-saved",
  documentId: documentIdFromHost(id),
  savedSourceFingerprint: savedSourceFingerprintFromHost(fingerprint),
  normalizedSource
});

const loaderFrom = (entries: ReadonlyMap<string, DependencySavedSourceSnapshot>): MultiDocumentSavedSourceLoader => ({
  async loadSavedDependency(importerDocumentId, validatedRelativePath): Promise<SavedDependencyLoadResult> {
    const snapshot = entries.get(`${importerDocumentId}|${validatedRelativePath}`);
    return snapshot ? { status: "loaded", snapshot } : { status: "failed", reason: "missing" };
  }
});

const compileImported = async (
  root: RootCurrentSourceSnapshot,
  dependencies: ReadonlyMap<string, DependencySavedSourceSnapshot>,
  rootStatementIdByStatementIndex?: ReadonlyMap<number, string>
) => {
  const graph = await buildMultiDocumentImportGraph({
    root,
    ...(rootStatementIdByStatementIndex ? { rootStatementIdByStatementIndex } : {}),
    loader: loaderFrom(dependencies),
    declarationContributors: [moduleDeclarationContributor]
  });
  const semantics = analyzeMultiDocumentModuleSemantics(graph);
  const context = createModuleRuntimeContext(graph, semantics);
  const rootNode = graph.nodes.get(root.documentId)!;
  const compiled = compileDslDocument(root.normalizedSource, {
    preparsed: rootNode.artifact.parsed,
    sourceRevision: root.sourceRevision,
    assignedStatementIds: rootNode.artifact.statementIdByStatementIndex,
    moduleRuntimeContext: context
  });
  return { graph, semantics, context, compiled };
};

const evaluateCompiled = (compiled: ReturnType<typeof compileDslDocument>) => {
  if (!compiled.document || !compiled.statementMap || compiled.majorVersion === null) {
    throw new Error("expected a compiled document");
  }
  return evaluateElements(
    compiled.document.elements,
    buildEvaluationOptions({
      compiledDocument: { ...compiled, document: compiled.document, statementMap: compiled.statementMap, majorVersion: compiled.majorVersion },
      evaluationLimitIndex: compiled.document.evaluationLimitIndex
    })
  );
};

it("#2524 accepts authored nominal public geometry views", async () => {
 const producer = savedSource("producer2524","sha256:producer2524", `nui 1
export module Producer(x: number) {
 point Base = coordinate(x: x, y: 0)
 point End = coordinate(x: x + 10, y: 0)
 line BackingLine = segment(start: Base, end: End)
 curve BackingPath = bezier(start: (x, 20), end: (x + 10, 20), startAngle: 0, startLength: 2, endAngle: 180, endLength: 2)
 point Hidden = coordinate(x: x, y: 99)
 point Extra = coordinate(x: x, y: 50)
 export { PublicPoint: Base, PublicLine: BackingLine, PublicPath: BackingPath, Unused: Extra }
}`);
 const consumer = savedSource("consumer2524","sha256:consumer2524", `nui 1
import "./producer.nui" as producer
export module Consumer(face: instance producer::Producer) {
 point ProbePoint = offset(from: face.PublicPoint, dx: 1, dy: 2)
 point ProbeLine = offset(from: face.PublicLine#end, dx: 3, dy: 4)
 point ProbePath = offset(from: face.PublicPath#start, dx: 5, dy: 6)
 const seam: number = pathDistance(path: face.PublicLine, point1: face.PublicLine#start, point2: face.PublicLine#end) + face.PublicLine#length
 point ProbeDistance = offset(from: face.PublicPoint, dx: seam, dy: 8)
 line Printed = segment(start: ProbePoint, end: ProbeDistance)
}`);
 const source = `nui 1
import "./producer.nui" as prod
import "./producer.nui" as prodAgain
import "./consumer.nui" as con
namespace G {
 instance P1 = prod::Producer(x: 10)
 instance P2 = prodAgain::Producer(x: 100)
}
namespace Result {
 instance C1 = con::Consumer(face: G::P1)
 instance C2 = con::Consumer(face: G::P2)
}
group ResultSet = Result::*
layout Sheet {
 place ResultSet(at: (0, 0))
}
svg Vector(layout: Sheet, layers: [default], margin: 0)
print Paper(layout: Sheet, layers: [default], paper: a4, overlap: 0)`;
 const compile = async (src: string, producerSource = producer) => {
  const root = rootSource("root2524", src);
  return compileImported(root, new Map([[root.documentId+"|./producer.nui", producerSource], [root.documentId+"|./consumer.nui",consumer], [consumer.documentId+"|./producer.nui", producerSource]]));
 };
 const { compiled, graph } = await compile(source);
 expect(graph.diagnostics).toEqual([]);
 expect(compiled.diagnostics.filter(d=>d.severity==="error")).toEqual([]);
 expect(compiled.document).not.toBeNull();
 // #2941: a calculation-only saved Producer reached through an instance
 // view demands just the resolved public member of the exact selected call.
 const materialized=compiled.moduleMaterialization!;
 const elements=compiled.document!.elements;
 const callId=(name:string)=>materialized.executionStatements.find(entry=>
   entry.origin?.kind==="moduleInstance"&&entry.statement.name===name)!.runtimeElementId;
 const memberId=(call:string,name:string)=>elements.find(element=>element.name===name&&
   materialized.instanceBaseGeometrySnapshots.find(snapshot=>snapshot.instanceId===call)!.descendantIds.includes(element.id))!.id;
 const p1=callId("P1"),p2=callId("P2"),c1=callId("C1");
 const demand=projectModuleDemand(compiled.typedDependencyGraph!,materialized.instanceBaseGeometrySnapshots,
   new Set([p1,p2]),[`element:${memberId(c1,"ProbePoint")}`]);
 if(demand.status!=="projected")throw Error(JSON.stringify(demand));
 expect(demand.endpointIds.has(`element:${memberId(p1,"Base")}`)).toBe(true);
 for(const [call,name] of [[p1,"Hidden"],[p1,"Extra"],[p1,"BackingLine"],[p2,"Base"]] as const)
   expect(demand.endpointIds.has(`element:${memberId(call,name)}`),name).toBe(false);
 const root = rootSource("root2524", source);
 const rootIndex = buildMultiDocumentSemanticOccurrenceIndex({ graph, documentViews: [
   projectMultiDocumentModuleSemanticDocumentView({ source: root, compiled })
 ] });
 const argumentUse = source.indexOf("face: G::P1") + "face: G::".length;
 const instanceDeclaration = source.indexOf("instance P1") + "instance ".length;
 expect(queryMultiDocumentDefinition({ index: rootIndex, documentId: root.documentId, position: argumentUse })?.target)
   .toMatchObject({ source: { documentId: root.documentId }, range: { from: instanceDeclaration, to: instanceDeclaration + 2 } });

 const consumerRoot = rootSource("consumer2524", consumer.normalizedSource);
 const consumerGraph = await compileImported(consumerRoot, new Map([[consumerRoot.documentId+"|./producer.nui", producer]]));
 expect(consumerGraph.compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
 const consumerIndex = buildMultiDocumentSemanticOccurrenceIndex({ graph: consumerGraph.graph, documentViews: [
   projectMultiDocumentModuleSemanticDocumentView({ source: consumerRoot, compiled: consumerGraph.compiled })
 ] });
 for (const [needle, token, declaration] of [
   ["producer::Producer", "Producer", "Producer(x:"],
   ["face.PublicPoint", "PublicPoint", "PublicPoint: Base"]
 ]) {
   const use = consumerRoot.normalizedSource.indexOf(needle) + needle.length - token.length;
   const from = producer.normalizedSource.indexOf(declaration);
   expect(queryMultiDocumentDefinition({ index: consumerIndex, documentId: consumerRoot.documentId, position: use })?.target)
     .toMatchObject({ source: { documentId: producer.documentId }, range: { from, to: from + token.length } });
 }
 const producerRoot = rootSource("producer2524", producer.normalizedSource);
 const producerGraph = await compileImported(producerRoot, new Map(),
   consumerGraph.graph.nodes.get(producer.documentId)!.artifact.statementIdByStatementIndex);
 const producerIndex = buildMultiDocumentSemanticOccurrenceIndex({ graph: producerGraph.graph, documentViews: [
   projectMultiDocumentModuleSemanticDocumentView({ source: producerRoot, compiled: producerGraph.compiled })
 ] });
 const rename = planMultiDocumentRename({
   index: consumerIndex,
   documentId: consumerRoot.documentId,
   position: consumerRoot.normalizedSource.indexOf("face.PublicPoint") + "face.".length,
   newName: "Corner",
   reverseImporters: { status: "complete", indexes: [producerIndex] },
   proveDocument: createMultiDocumentModuleRenameDocumentProof({
     graph: consumerGraph.graph,
     analysis: consumerGraph.semantics,
     graphs: [producerGraph.graph],
     compiledByDocument: new Map([
       [producerRoot.documentId, producerGraph.compiled],
       [consumerRoot.documentId, consumerGraph.compiled]
     ])
   })
 });
 expect(rename.status).toBe("ok");
 if (rename.status === "ok") {
   const producerEdits = rename.plan.documents.find(document => document.source.documentId === producerRoot.documentId)!.edits;
   expect(producerEdits.map(edit => producerRoot.normalizedSource.slice(edit.from, edit.to))).toEqual(["PublicPoint"]);
   const consumerEdits = rename.plan.documents.find(document => document.source.documentId === consumerRoot.documentId)!.edits;
   expect(consumerEdits.map(edit => consumerRoot.normalizedSource.slice(edit.from, edit.to))).toEqual(["PublicPoint", "PublicPoint"]);
 }
 const renameDefinition = planMultiDocumentRename({
   index: consumerIndex,
   documentId: consumerRoot.documentId,
   position: consumerRoot.normalizedSource.indexOf("producer::Producer") + "producer::".length,
   newName: "ProducerRenamed",
   reverseImporters: { status: "complete", indexes: [producerIndex] },
   proveDocument: createMultiDocumentModuleRenameDocumentProof({
     graph: consumerGraph.graph, analysis: consumerGraph.semantics,
     graphs: [producerGraph.graph],
     compiledByDocument: new Map([
       [producerRoot.documentId, producerGraph.compiled],
       [consumerRoot.documentId, consumerGraph.compiled]
     ])
   })
 });
 expect(renameDefinition.status).toBe("ok");
 if (renameDefinition.status === "ok") {
   expect(renameDefinition.plan.documents.map(document => document.edits.map(edit => edit.expectedText)))
     .toEqual([["Producer"], ["Producer"]]);
 }
 // A whole instance cannot be substituted by an equally shaped different type,
 // including one with the same declaration name in another saved document.
 const lookalike = savedSource("lookalike2524", "sha256:lookalike2524", producer.normalizedSource);
 const wrongSource = source.replace('import "./producer.nui" as prod', 'import "./producer.nui" as prod\nimport "./lookalike.nui" as other')
   .replace("P1 = prod::Producer", "P1 = other::Producer");
 const wrongRoot = rootSource("root2524", wrongSource);
 const wrong = await compileImported(wrongRoot, new Map([
   [wrongRoot.documentId+"|./producer.nui", producer], [wrongRoot.documentId+"|./lookalike.nui", lookalike],
   [wrongRoot.documentId+"|./consumer.nui", consumer], [consumer.documentId+"|./producer.nui",producer]
 ]));
 expect(wrong.semantics.root?.diagnostics.map(diagnostic => diagnostic.code)).toContain("module-instance-view-invalid-argument");
 for (const authored of ["face.Hidden", "face.Missing"]) {
   const invalid = rootSource("consumer2524", consumer.normalizedSource.replace("face.PublicPoint", authored));
   const output = await compileImported(invalid, new Map([[invalid.documentId+"|./producer.nui", producer]]));
   expect(output.semantics.root?.diagnostics.some(diagnostic => diagnostic.code === "module-instance-view-invalid-member")).toBe(true);
 }
 for (const expression of ["G::P1.PublicPoint", "prod::Producer", "G::Missing", "G::P1[0]"]) {
   const output = await compile(source.replace("face: G::P1", `face: ${expression}`));
   expect(output.semantics.root?.diagnostics.map(diagnostic => diagnostic.code)).toContain("module-instance-view-invalid-argument");
 }
 const ambiguous = await compile(source.replace("instance P2 = prodAgain::Producer(x: 100)",
   "instance P1 = prodAgain::Producer(x: 60)\n instance P2 = prodAgain::Producer(x: 100)"));
 expect(ambiguous.graph.diagnostics).toEqual([]);
 const badArtifact = ambiguous.graph.nodes.get(ambiguous.graph.rootDocumentId)!.artifact;
 const badCall = badArtifact.parsed.statements.findIndex(statement => statement.kind === "moduleInstance" && statement.name === "C1");
 const ambiguousLookup = resolveSourceLexicalPath(badArtifact.sourceLexicalNamespace, badCall,
   { absolute: false, segments: ["G", "P1"] }, { authoredRolePath: true });
 expect(ambiguousLookup.kind).toBe("ambiguous");
 if (ambiguousLookup.kind === "ambiguous") {
   expect(ambiguousLookup.declarations.map(declaration => declaration.kind)).toEqual(["moduleInstance", "moduleInstance"]);
 }
 expect(ambiguous.semantics.valid).toBe(false);
 expect(ambiguous.compiled.document).toBeNull();
 // This dependency really declares and evaluates a named instance, but an
 // import gives access to a Module definition, not to that remote instance.
 const producerWithRemote = savedSource("producer2524", "sha256:producer2524-remote",
   producer.normalizedSource + "\ninstance Remote = Producer(x: 200)");
 const remote = await compile(source.replace("face: G::P1", "face: prod::Remote"), producerWithRemote);
 expect(remote.graph.diagnostics).toEqual([]);
 const remoteOwner = remote.semantics.analysesByDocument.get(producerWithRemote.documentId)?.instances
   .find(instance => instance.name === "Remote");
 expect(remoteOwner?.calleeResolution).toBe("resolved");
 expect(remoteOwner?.identity?.documentId).toBe(producerWithRemote.documentId);
 const { compiled: foreignSource } = await compileImported(
   rootSource("producer2524", producerWithRemote.normalizedSource), new Map());
 const foreignBase = foreignSource.document!.elements.find(element => element.name === "Base")!;
 expect(evaluateCompiled(foreignSource).computedGeometry.get(foreignBase.id)).toMatchObject({ kind: "point", x: 200, y: 0 });
 expect(remote.semantics.root?.diagnostics.map(diagnostic => diagnostic.code))
   .toContain("module-instance-view-invalid-argument");
 const wrongMember = rootSource("consumer2524", consumer.normalizedSource.replace("face.PublicPoint, dx: 1", "face.PublicLine, dx: 1"));
 const wrongMemberOutput = await compileImported(wrongMember, new Map([[wrongMember.documentId+"|./producer.nui", producer]]));
 expect(wrongMemberOutput.semantics.root?.diagnostics.some(diagnostic => diagnostic.code === "module-geometry-type-mismatch")).toBe(true);
 const formatted = [...queryDslFormatting({ normalizedSource: consumer.normalizedSource, options: { tabSize: 2, insertSpaces: true } })]
   .sort((left,right)=>right.range.from-left.range.from)
   .reduce((text, edit) => text.slice(0, edit.range.from) + edit.newText + text.slice(edit.range.to), consumer.normalizedSource);
 expect(formatted).toContain("face: instance producer::Producer");
 expect(parseDsl(formatted).diagnostics).toEqual([]);

 const explicitBody = consumer.normalizedSource
   .replace("face: instance producer::Producer", "p: point, l: line, q: path")
   .replaceAll("face.PublicPoint", "p").replaceAll("face.PublicLine", "l").replaceAll("face.PublicPath", "q");
 const explicitSource = (text: string) => text.replaceAll(/face: (G::P\d+)/g,
   (_, path: string) => `p: ${path}.PublicPoint, l: ${path}.PublicLine, q: ${path}.PublicPath`);
 const explicit = savedSource("consumer2524", "sha256:consumer2524-explicit", explicitBody);
 const compileExplicit = (text: string, producerSource = producer) => {
   const explicitRoot = rootSource("root2524", explicitSource(text));
   return compileImported(explicitRoot, new Map([
     [explicitRoot.documentId+"|./producer.nui", producerSource], [explicitRoot.documentId+"|./consumer.nui", explicit],
     [explicit.documentId+"|./producer.nui", producerSource]
   ]));
 };
 const { compiled: control } = await compileExplicit(source);
 expect(control.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
 const controlPrepared = prepareRustEvaluation(control.document!.elements, buildEvaluationOptions({
   compiledDocument: { ...control, document: control.document!, statementMap: control.statementMap!, majorVersion: control.majorVersion! },
   evaluationLimitIndex: control.document!.evaluationLimitIndex
 }));
 const prepared = prepareRustEvaluation(compiled.document!.elements, buildEvaluationOptions({
   compiledDocument: { ...compiled, document: compiled.document!, statementMap: compiled.statementMap!, majorVersion: compiled.majorVersion! },
   evaluationLimitIndex: compiled.document!.evaluationLimitIndex
 }));
 const edges = prepared.input.scalarExpressionPayload!.conditionalDependencyGraph!.edges;
 const origins = compiled.moduleMaterialization!.originByRuntimeElementId;
 const idFor = (name: string) => compiled.document!.elements.filter(element => element.name === name).map(element => element.id);
 for (const [consumerSlot, producerSlot] of [["ProbePoint", "Base"], ["ProbeLine", "BackingLine"], ["ProbePath", "BackingPath"]]) {
   idFor(consumerSlot).forEach((probe, i) => {
     const source = idFor(producerSlot)[i]!;
     const producerPath = origins.get(source)!.runtimeInstancePath!;
     const own = edges.filter(edge => edge.from.id === probe);
     expect(own.filter(edge => edge.to.kind === "geometry-stage").map(edge => edge.to.id)).toEqual([source + "\0*\0final"]);
     const occurrence = own.filter(edge => edge.to.kind === "module-occurrence");
     expect(occurrence).toHaveLength(1);
     expect(occurrence[0]!.to.id).toContain(producerPath.at(-1));
     expect(own.some(edge => idFor("Extra").some(extra => edge.to.id.startsWith(extra)))).toBe(false);
   });
 }
 expect(compiled.moduleMaterialization!.executionStatements.filter(row => row.origin?.kind === "moduleInstance")).toHaveLength(4);
 expect(prepared.input.elements.length).toBe(controlPrepared.input.elements.length);
 expect(Object.keys(prepared.input).sort()).toEqual(Object.keys(controlPrepared.input).sort());
 expect(edges.length).toBe(controlPrepared.input.scalarExpressionPayload!.conditionalDependencyGraph!.edges.length);
 const path = process.env.NUINUICAD_RUST_EVALUATION_BINARY ?? inject("rustStdioParityBinaryPath" as never);
 if (typeof path !== "string") throw new Error("#2524 requires the real Rust stdio evaluator");
 const engine = new RustEvaluationProcess(path);
 try {
   const rust = await evaluatePreparedRust(prepared, async request => await engine.request(request) as EvaluationPayload);
   const rustControl = await evaluatePreparedRust(controlPrepared, async request => await engine.request(request) as EvaluationPayload);
   expect(rustControl.errors).toEqual([]);
   for (const [current, baseline] of [[evaluateCompiled(compiled), evaluateCompiled(control)], [rust, rustControl]]) {
     for (const name of ["ProbePoint", "ProbeLine", "ProbePath", "ProbeDistance"]) {
       const values = (document: typeof compiled, result: typeof rust) => document.document!.elements
         .filter(element => element.name === name)
         .map(element => {
           const point = result.computedGeometry.get(element.id);
           return point?.kind === "point" ? [point.x, point.y] : null;
         });
       expect(values(compiled, current)).toEqual(values(control, baseline));
     }
   }
   // The calculation-only runtime consumes the saved nominal view without
   // evaluating unrelated public or private members of either concrete call.
   const sparseOptions={...buildEvaluationOptions({
     compiledDocument:{...compiled,document:compiled.document!,statementMap:compiled.statementMap!,majorVersion:compiled.majorVersion!},
     evaluationLimitIndex:compiled.document!.evaluationLimitIndex
   }),calculationOnlyModuleIds:new Set([p1,p2])};
   const sparseNative=await evaluatePreparedRust(prepareRustEvaluation(elements,sparseOptions),
     async request=>await engine.request(request) as EvaluationPayload);
   const sparseReference=evaluateElements(elements,sparseOptions);
   for(const result of [sparseNative,sparseReference]){
     expect(result.errors).toEqual([]);
     for(const call of [p1,p2])for(const name of ["Hidden","Extra"])
       expect(result.computedGeometry.has(memberId(call,name))).toBe(false);
     for(const name of ["ProbePoint","ProbeLine","ProbePath","ProbeDistance"])
       for(const id of idFor(name))expect(result.computedGeometry.get(id)).toEqual(rust.computedGeometry.get(id));
   }
   // Change only what the producer publishes as Unused. The effect must be
   // real in each evaluator, not a stale document or an unapplied edit.
   const producerWithExtraEdit = savedSource("producer2524", "sha256:producer2524-extra-edit",
     producer.normalizedSource.replace("point Extra = coordinate(x: x, y: 50)",
       "point Extra = coordinate(x: x, y: 80)"));
   const { compiled: editedView } = await compile(source, producerWithExtraEdit);
   const { compiled: editedControl } = await compileExplicit(source, producerWithExtraEdit);
   const graphShape = (document: typeof compiled, input: typeof prepared.input) => {
     const graph = input.scalarExpressionPayload!.conditionalDependencyGraph!.edges;
     const extraIds = document.document!.elements.filter(element => element.name === "Extra").map(element => element.id);
     const probes = document.document!.elements.filter(element => /^Probe/.test(element.name));
     return {
       elements: input.elements.length,
       occurrences: document.moduleMaterialization!.executionStatements.filter(row => row.origin?.kind === "moduleInstance").length,
       edgeCount: graph.length,
       outgoing: probes.map(probe => graph.filter(edge => edge.from.id === probe.id).map(edge => edge.to.kind).sort()),
       extraDirectEdges: graph.filter(edge => probes.some(probe => probe.id === edge.from.id) &&
         extraIds.some(extra => edge.to.id.startsWith(extra))).length
     };
   };
   const baselineGraphShape = graphShape(compiled, prepared.input);
   expect(baselineGraphShape.extraDirectEdges).toBe(0);
   for (const [edited, before, beforeRust] of [[editedView, compiled, rust], [editedControl, control, rustControl]] as const) {
     expect(edited.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
     const editedPrepared = prepareRustEvaluation(edited.document!.elements, buildEvaluationOptions({
       compiledDocument: { ...edited, document: edited.document!, statementMap: edited.statementMap!, majorVersion: edited.majorVersion! },
       evaluationLimitIndex: edited.document!.evaluationLimitIndex
     }));
     expect(graphShape(edited, editedPrepared.input)).toEqual(baselineGraphShape);
     const editedRust = await evaluatePreparedRust(editedPrepared, async request => await engine.request(request) as EvaluationPayload);
     for (const [current, baseline] of [[evaluateCompiled(edited), evaluateCompiled(before)], [editedRust, beforeRust]]) {
       expect(current.errors).toEqual([]);
       const coordinates = (document: typeof compiled, result: typeof rust, name: string) => document.document!.elements
         .filter(element => element.name === name).map(element => {
           const point = result.computedGeometry.get(element.id);
           return point?.kind === "point" ? [point.x, point.y] : null;
         });
       expect(coordinates(before, baseline, "Extra")).toEqual([[10, 50], [100, 50]]);
       expect(coordinates(edited, current, "Extra")).toEqual([[10, 80], [100, 80]]);
       for (const name of ["ProbePoint", "ProbeLine", "ProbePath", "ProbeDistance"]) {
         expect(coordinates(edited, current, name)).toEqual(coordinates(before, baseline, name));
       }
     }
   }
   const compiledOutputDocument = { ...compiled, document: compiled.document!, statementMap: compiled.statementMap!, majorVersion: compiled.majorVersion! };
   const controlOutputDocument = { ...control, document: control.document!, statementMap: control.statementMap!, majorVersion: control.majorVersion! };
   const normalizeOutput = (plan: ReturnType<typeof buildOutputPlan>) => ({
     placements: plan.placements.map(({ origin, at, scale, angleDeg, mirror }) => ({ origin, at, scale, angleDeg, mirror })),
     drawables: plan.drawables.map(drawable => Object.fromEntries(Object.entries(drawable).filter(([key]) => key !== "elementId"))),
     renderedBounds: plan.renderedBounds,
     bounds: plan.bounds,
     dimensions: plan.svg,
     pages: plan.rustPayload.kind === "print" ? plan.rustPayload.pages : undefined,
     paper: plan.rustPayload.kind === "print" ? plan.rustPayload.paper : undefined
   });
   const output = compiled.document!.svgOutputs[0]!;
   const outputPlan = buildOutputPlan({
     compiledDocument: compiledOutputDocument,
     output,
     evaluation: rust
   });
   expect(outputPlan.drawables.map(drawable => drawable.name)).toEqual(["Printed", "Printed"]);
   expect(normalizeOutput(outputPlan)).toEqual(normalizeOutput(buildOutputPlan({
     compiledDocument: controlOutputDocument, output: control.document!.svgOutputs[0]!, evaluation: rustControl
   })));
   const directory = mkdtempSync(join(tmpdir(), "nui2524-svg-"));
   try {
     const file = join(directory, "view.svg");
     expect(await engine.exportOutput({ path: file, payload: outputPlan.rustPayload })).toEqual({ exported: true });
     const svg = new DOMParser().parseFromString(readFileSync(file, "utf8"), "image/svg+xml");
     expect(svg.querySelector("parsererror")).toBeNull();
     expect(svg.querySelectorAll("path, line")).toHaveLength(2);
     const printPlan = buildOutputPlan({
       compiledDocument: compiledOutputDocument,
       output: compiled.document!.printOutputs[0]!,
       evaluation: rust
     });
     expect(printPlan.drawables.map(drawable => drawable.name)).toEqual(["Printed", "Printed"]);
     expect(normalizeOutput(printPlan)).toEqual(normalizeOutput(buildOutputPlan({
       compiledDocument: controlOutputDocument, output: control.document!.printOutputs[0]!, evaluation: rustControl
     })));
     const pdf = join(directory, "view.pdf");
     expect(await engine.exportOutput({ path: pdf, payload: printPlan.rustPayload })).toEqual({ exported: true });
     expect(readFileSync(pdf).subarray(0, 5).toString()).toBe("%PDF-");
   } finally { rmSync(directory, { recursive: true, force: true }); }
   for (const result of [evaluateCompiled(compiled), rust]) {
     expect(result.errors).toEqual([]);
     for (const [name, coords] of Object.entries({ ProbePoint: [[11, 2], [101, 2]], ProbeLine: [[23, 4], [113, 4]], ProbePath: [[15, 26], [105, 26]], ProbeDistance: [[30, 8], [120, 8]] })) {
       const probes = compiled.document!.elements.filter(element => element.name === name);
       expect(probes.map(element => {
         const point = result.computedGeometry.get(element.id);
         return point?.kind === "point" ? [point.x, point.y] : null;
       })).toEqual(coords);
     }
   }
 } finally { engine.dispose(); }

});

it("#2524 parses an instance view only as a Module parameter type", () => {
  const text = "nui 1\nmodule Consumer(face: instance lib::Face) {\n}";
  const parsed = parseDsl(text);
  expect(parsed.diagnostics).toEqual([]);
  const consumer = parsed.statements.find(statement => statement.kind === "moduleDefinition");
  expect(consumer?.parameters[0]).toMatchObject({
    instanceViewReference: { name: "lib::Face" },
    valueType: null,
    recordTypeReference: null
  });
  for (const invalid of ["instance lib::Face?", "instance lib::Face[]", "instance lib::Face = none"]) {
    expect(parseDsl(`nui 1\nmodule Consumer(face: ${invalid}) {\n}`).diagnostics).not.toEqual([]);
  }
});
