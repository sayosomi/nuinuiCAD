import { compileDslDocument, createModuleRuntimeContext, queryDslReferencePickTarget } from "@nuinuicad/nui-language";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";
import { evaluateElementsReference } from "../../src/geometry/evaluationEngine";
import { projectVscodeMultiDocumentCanvasRuntime } from "../../src/vscode/multiDocumentRuntimeTransport";
import { planVscodeReferencePickSourceEdit } from "../../src/vscode/referencePickSourceEdit";
import { projectReferencePickGraphSnapshot, referencePickGraphFreshness } from "../../src/vscode/referencePickGraphSnapshot";
import { proveTemporarilyCompletedExtract } from "../../src/vscode/referencePickExtractProjectionProof";
import { referencePickTargetProofFor } from "../../src/vscode/referencePickProtocol";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { describe, expect, it } from "vitest";
import { analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost, moduleDeclarationContributor, savedSourceFingerprintFromHost } from "@nuinuicad/nui-language/workspace";
import { buildTerminalReferencePickGraph, buildTemporaryExtractReferencePickGraph } from "./referencePickTerminalGraph";

const prefix = `nui 1
import "./lib.nui" as lib
instance N = lib::Probe(x: 5)
line A = segment(start: (0, 0), end: (20, 0))
path R = from(source: A)
point B = coordinate(x: 4, y: 0)
`;
const hole = "point Out = tangentOffset(line: , base: B, distance: 3)";
const declarationContributors = [moduleDeclarationContributor];
const fixture = async (text = prefix + hole, hasDependency = true) => {
  const graph = await buildMultiDocumentImportGraph({
    root: { kind: "root-current", documentId: documentIdFromHost("file:///pattern.nui"), sourceRevision: 21, normalizedSource: text },
    declarationContributors,
    loader: { loadSavedDependency: async () => hasDependency ? { status: "loaded", snapshot: {
      kind: "dependency-saved", documentId: documentIdFromHost("file:///lib.nui"),
      savedSourceFingerprint: savedSourceFingerprintFromHost("saved-lib-1"),
      normalizedSource: "nui 1\nexport module Probe(x: number) {\n  point A = coordinate(x: x, y: 0)\n}\n"
    } } : { status: "failed", reason: "missing" } }
  });
  return { originalGraph: graph, normalizedSourceOffset: text.indexOf("line: ,") + "line: ".length, declarationContributors };
};

describe("#2545 terminal graph projection", () => {
  it("uses the ordinary withheld graph for the terminal typed blank", async () => {
    const input=await fixture();
    expect(input.originalGraph.valid).toBe(true);
    expect(await buildTerminalReferencePickGraph(input)).toBeNull();
  });

  it("starts an imported Pick from the exact common draft graph and writes the canonical authored hole", async () => {
    const input=await fixture();
    const compileGraph = (graph: typeof input.originalGraph) => {
      const rootArtifact = graph.nodes.get(graph.rootDocumentId)!.artifact;
      return compileDslDocument(graph.rootSource.normalizedSource, {
        preparsed: rootArtifact.parsed, sourceRevision: graph.rootSource.sourceRevision,
        assignedStatementIds: rootArtifact.statementIdByStatementIndex,
        moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph))
      });
    };
    const authored=compileGraph(input.originalGraph);
    const candidate=authored.unassignedReferenceDraft?.compiled;
    if(!candidate||!isLastGoodDslDocument(candidate))throw Error("Expected canonical private execution projection");
    expect(candidate.moduleRuntimeContext?.graph.dependencyFingerprints).toEqual(input.originalGraph.dependencyFingerprints);
    const runtime=projectVscodeMultiDocumentCanvasRuntime({graph:input.originalGraph,compiled:authored,graphRevision:5})!;
    expect(runtime.preparedRustEvaluation.rustEligible).toBe(true);
    const evaluation = evaluateElementsReference(candidate.document.elements, buildEvaluationOptions({ compiledDocument: candidate, evaluationLimitIndex: candidate.document.evaluationLimitIndex }));
    const source = input.originalGraph.rootSource;
    const request = { type: "referencePickStartRequest" as const, requestId: 1, documentUri: String(source.documentId),
      documentVersion: 4, normalizedSourceOffset: input.normalizedSourceOffset,
      targetProof: referencePickTargetProofFor(source.normalizedSource,queryDslReferencePickTarget({source,position:input.normalizedSourceOffset,semantic:{compiled:authored,sourceRevision:source.sourceRevision}})!)! };
    const snapshot = projectReferencePickGraphSnapshot({ request, evaluation,
      semantic: { sourceDocumentUri: request.documentUri, rootDocumentId: request.documentUri, documentVersion: 4,
        graphRevision: 5, sourceRevision: source.sourceRevision, sourceText: source.normalizedSource, compiled: authored }
    })!;
    expect(snapshot?.terminalFrame).toBeUndefined();expect(snapshot.result.status).toBe("started");
    const candidates = snapshot.result.candidateReferences;
    expect(candidates.map(x => x.base).sort()).toEqual(["A", "R"]);
    const graphContext = { rootDocumentId: request.documentUri, graphRevision: 5, sourceRevision: source.sourceRevision, ready: true };
    expect(referencePickGraphFreshness({ ...request, graphSnapshot: snapshot }, source.normalizedSource, graphContext)).toBe("ready");
    expect(referencePickGraphFreshness({ ...request, graphSnapshot: snapshot }, source.normalizedSource, { ...graphContext, graphRevision: 6 })).toBe("stale");
    for (const reference of candidates) {
      const plan = planVscodeReferencePickSourceEdit({ source, compiled: authored, requiresGraphDraftValidation:true, normalizedSourceOffset: request.normalizedSourceOffset,
        targetProof: request.targetProof, references: [reference], allowedCandidateReferences: candidates });
      expect(plan).not.toBeNull();
      const { range, replacement } = plan!;
      expect(range).toEqual({ from: input.normalizedSourceOffset, to: input.normalizedSourceOffset });
      const completed = source.normalizedSource.slice(0, range.from) + replacement + source.normalizedSource.slice(range.to);
      expect(completed).toBe(prefix + hole.replace("line: ,", `line: ${reference.base},`));
      const completedGraph = (await fixture(completed)).originalGraph;
      const compiled = compileGraph(completedGraph);
      expect(completedGraph.valid).toBe(true);
      expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    }
  });

  it("rejects an unresolved saved import and additional authored statements", async () => {
    expect(await buildTerminalReferencePickGraph(await fixture(undefined, false))).toBeNull();
    expect(await buildTerminalReferencePickGraph(await fixture(prefix + hole + "\npoint D = coordinate(x: 1, y: 2)"))).toBeNull();
  });
});


describe("#1897 private temporary Extract graph", () => {
  it.each([false,true])("binds the exact private candidate and rejects altered graph/source proofs (saved=%s)", async saved => {
    const text = ["nui 1", ...(saved ? ['import "./lib.nui" as lib', "instance N = lib::Probe(x: 5)"] : []),
      "line A = segment(start: (0,0), end: (20,0))", "point Cut = coordinate(x: 8, y: 0)",
      "point Other = coordinate(x: 15, y: 0)", "extract E(source: A, parts:[a: start..Cut, b: Cut..,])",
      "move E.b(from: (0,0), to: (0,3))"].join("\n");
    const input = await fixture(text);
    const offset = text.indexOf("Cut..,") + "Cut..".length;
    const projection = await buildTemporaryExtractReferencePickGraph({ ...input, normalizedSourceOffset: offset });
    if (!projection) throw Error("Missing exact temporary Extract graph");
    const graph = projection.candidateGraph, artifact = graph.nodes.get(graph.rootDocumentId)!.artifact;
    const candidate = compileDslDocument(graph.rootSource.normalizedSource, {
      preparsed: artifact.parsed, sourceRevision: graph.rootSource.sourceRevision,
      assignedStatementIds: artifact.statementIdByStatementIndex,
      moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph))
    });
    if (!isLastGoodDslDocument(candidate)) throw Error("Expected valid private execution");
    const evidence = { originalGraph: input.originalGraph, candidateGraph: graph };
    const candidateSnapshot = { source: graph.rootSource, compiled: candidate };
    expect(proveTemporarilyCompletedExtract({ target: projection.target, currentCompiled: projection.compiled,
      canvasSnapshot: candidateSnapshot, graphEvidence: evidence })).not.toBeNull();
    expect(proveTemporarilyCompletedExtract({ target: projection.target, currentCompiled: projection.compiled,
      canvasSnapshot: candidateSnapshot, graphEvidence: {...evidence, candidateGraph: {...graph}} })).toBeNull();
    const ordinary = projectVscodeMultiDocumentCanvasRuntime({graph, compiled:candidate, graphRevision:5});
    if (!saved) expect(ordinary).toBeNull();
    const runtime = projectVscodeMultiDocumentCanvasRuntime({ graph, compiled: candidate, graphRevision: 5, privatePickRecovery: true });
    if (!runtime) throw Error("Missing private recovery runtime");
    const evaluation = evaluateElementsReference(candidate.document.elements, buildEvaluationOptions({
      compiledDocument: candidate, evaluationLimitIndex: undefined }));
    expect(evaluation.errors).toEqual([]);
    const source = input.originalGraph.rootSource;
    const request = { type: "referencePickStartRequest" as const, requestId: 2, documentUri: String(source.documentId),
      documentVersion: 4, mode: "target-bound" as const, normalizedSourceOffset: offset,
      targetProof: referencePickTargetProofFor(text, projection.target)! };
    const semantic = { sourceDocumentUri: request.documentUri, rootDocumentId: request.documentUri, documentVersion:4,
      graphRevision:5, sourceRevision:source.sourceRevision, sourceText:text, compiled:projection.compiled };
    const terminal = { kind: "temporary-extract" as const, candidate, runtime, temporaryExtractGraphEvidence: evidence };
    expect(projectReferencePickGraphSnapshot({ request, semantic, evaluation, terminal: { ...terminal,
      temporaryExtractGraphEvidence: undefined } })).toBeNull();
    const snapshot = projectReferencePickGraphSnapshot({ request, semantic, evaluation, terminal });
    expect(snapshot?.terminalFrame?.recoveryKind).toBe("temporary-extract");
    expect(snapshot?.result.candidateReferences).toContainEqual({ base: "Other" });
    expect(snapshot?.result.candidateReferences.some(r => r.base.startsWith("E::"))).toBe(false);
    const context = { rootDocumentId: request.documentUri, graphRevision:5, sourceRevision:source.sourceRevision, ready:false };
    expect(referencePickGraphFreshness({ ...request, graphSnapshot:snapshot! }, text, context)).toBe("ready");
    const altered = { ...snapshot!, terminalFrame: {...snapshot!.terminalFrame!, candidate: {
      ...snapshot!.terminalFrame!.candidate, sourceText: text.slice(0, offset) + "Other" + text.slice(offset) }}};
    expect(referencePickGraphFreshness({ ...request, graphSnapshot:altered }, text, context)).toBe("stale");
    expect(referencePickGraphFreshness({ ...request, graphSnapshot:snapshot! }, text, {...context,graphRevision:6})).toBe("stale");
  });
});

describe("#3242 exact Module occurrence proof for a temporary Extract", () => {
  const moduleSource = (calls: string[] = ["instance A=Shape(dx:0)", "instance B=Shape(dx:300)"], extra: string[] = []) => [
    "nui 1", "module Shape(dx:number) {",
    "line Base=segment(start:(dx,0),end:(dx+200,0))",
    "point Cut=coordinate(x:dx+40,y:0)",
    "point Other=coordinate(x:dx+100,y:0)",
    ...extra,
    "extract E(source:Base,parts:[a:start..Cut,b:Cut..,])",
    "move E.b(from:(0,0),to:(0,3))", "path Dependent=from(source:E.b)",
    "}", ...(calls.length?["example {",...calls,"}"]:[])
  ].join("\n");
  const privateCandidate=async(text:string)=>{
    const input=await fixture(text), offset=text.indexOf("Cut..,")+"Cut..".length;
    const projection=await buildTemporaryExtractReferencePickGraph({...input,normalizedSourceOffset:offset});
    if(!projection)throw Error("Missing private Extract projection");
    const graph=projection.candidateGraph, artifact=graph.nodes.get(graph.rootDocumentId)!.artifact;
    const candidate=compileDslDocument(graph.rootSource.normalizedSource,{preparsed:artifact.parsed,
      sourceRevision:graph.rootSource.sourceRevision,assignedStatementIds:artifact.statementIdByStatementIndex,
      moduleRuntimeContext:createModuleRuntimeContext(graph,analyzeMultiDocumentModuleSemantics(graph))});
    const proof=(compiled= candidate)=>proveTemporarilyCompletedExtract({
      target:projection.target,currentCompiled:projection.compiled,
      canvasSnapshot:{source:graph.rootSource,compiled},
      graphEvidence:{originalGraph:input.originalGraph,candidateGraph:graph}
    });
    return {candidate,proof,projection};
  };
  it("requires the full independent occurrence census, without accepting a forged inverse or origin",async()=>{
    const {candidate,proof}=await privateCandidate(moduleSource());
    expect(proof()).not.toBeNull();
    const map=candidate.moduleMaterialization!;
    const otherIndex=candidate.statements.findIndex(s=>s.kind==="element"&&s.name==="Other");
    const matching=map.executionStatements.filter(row=>row.sourceStatementIndex===otherIndex);
    expect(matching).toHaveLength(2);
    const first=matching[0]!,second=matching[1]!;
    // Deleting both forward and reverse rows is still invalid: the authored
    // static-call census requires both materializations.
    const withoutOrigin=new Map(map.originByRuntimeElementId);withoutOrigin.delete(second.runtimeElementId);
    expect(proof({...candidate,moduleMaterialization:{...map,originByRuntimeElementId:withoutOrigin,
      executionStatements:map.executionStatements.filter(row=>row!==second)}})).toBeNull();
    expect(proof({...candidate,moduleMaterialization:{...map,
      executionStatements:[...map.executionStatements,first]}})).toBeNull();
    expect(proof({...candidate,moduleMaterialization:{...map,
      executionStatements:map.executionStatements.map(row=>row===first?{...row,runtimeInstancePath:second.runtimeInstancePath}:row)}})).toBeNull();
    const statementMap=candidate.statementMap!;
    const wrongInverse=new Map(statementMap.byElementId);
    wrongInverse.set("forged-root", {...statementMap.byElementId.values().next().value, statementIndex:otherIndex} as never);
    expect(proof({...candidate,statementMap:{...statementMap,byElementId:wrongInverse}})).toBeNull();
  });
  it("rejects an unmaterialized definition rather than claiming a root candidate",async()=>{
    const {proof}=await privateCandidate(moduleSource([]));
    expect(proof()).toBeNull();
  });
  it("does not fill a second syntax hole while proving the requested right-boundary",async()=>{
    const {proof,candidate}=await privateCandidate(moduleSource(undefined,["point Unrelated=from(source: <?>)"]));
    expect(candidate.diagnostics.some(d=>d.severity==="error")).toBe(true);
    expect(proof()).toBeNull();
  });
});
