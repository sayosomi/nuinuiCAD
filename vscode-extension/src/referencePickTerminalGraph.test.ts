import { compileDslDocument, createModuleRuntimeContext } from "@nuinuicad/nui-language";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";
import { evaluateElementsReference } from "../../src/geometry/evaluationEngine";
import { projectVscodeMultiDocumentCanvasRuntime } from "../../src/vscode/multiDocumentRuntimeTransport";
import { planVscodeReferencePickSourceEdit } from "../../src/vscode/referencePickSourceEdit";
import { projectReferencePickGraphSnapshot, referencePickGraphFreshness } from "../../src/vscode/referencePickGraphSnapshot";
import { referencePickTargetProofFor } from "../../src/vscode/referencePickProtocol";
import { isLastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { describe, expect, it } from "vitest";
import { analyzeMultiDocumentModuleSemantics, buildMultiDocumentImportGraph, documentIdFromHost, moduleDeclarationContributor, savedSourceFingerprintFromHost } from "@nuinuicad/nui-language/workspace";
import { buildTerminalReferencePickGraph } from "./referencePickTerminalGraph";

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
  it("rebuilds only the proven prefix with the same saved dependency identity", async () => {
    const input = await fixture();
    expect(input.originalGraph.valid).toBe(false);
    const work = await buildTerminalReferencePickGraph(input);
    expect(work?.candidateGraph.rootSource.normalizedSource).toBe(prefix);
    expect(work?.candidateGraph.valid).toBe(true);
    expect(work?.candidateGraph.dependencyFingerprints).toEqual(input.originalGraph.dependencyFingerprints);
    expect(work?.compiled.spans.sourceMap.source).toBe(prefix + hole);
  });

  it("starts an imported Pick from fresh geometry but inserts against the exact authored hole", async () => {
    const input = await fixture();
    const projection = (await buildTerminalReferencePickGraph(input))!;
    expect(projection).toBeTruthy();
    const compileGraph = (graph: typeof projection.candidateGraph) => {
      const rootArtifact = graph.nodes.get(graph.rootDocumentId)!.artifact;
      return compileDslDocument(graph.rootSource.normalizedSource, {
        preparsed: rootArtifact.parsed, sourceRevision: graph.rootSource.sourceRevision,
        assignedStatementIds: rootArtifact.statementIdByStatementIndex,
        moduleRuntimeContext: createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph))
      });
    };
    const candidate = compileGraph(projection.candidateGraph);
    expect(isLastGoodDslDocument(candidate)).toBe(true);
    if (!isLastGoodDslDocument(candidate)) throw new Error("Expected exact candidate compilation");
    const runtime = projectVscodeMultiDocumentCanvasRuntime({ graph: projection.candidateGraph, compiled: candidate, graphRevision: 5 })!;
    expect(runtime.preparedRustEvaluation.rustEligible).toBe(true);
    const evaluation = evaluateElementsReference(candidate.document.elements, buildEvaluationOptions({ compiledDocument: candidate, evaluationLimitIndex: candidate.document.evaluationLimitIndex }));
    const source = input.originalGraph.rootSource;
    const request = { type: "referencePickStartRequest" as const, requestId: 1, documentUri: String(source.documentId),
      documentVersion: 4, normalizedSourceOffset: input.normalizedSourceOffset,
      targetProof: referencePickTargetProofFor(source.normalizedSource, projection.target)! };
    const snapshot = projectReferencePickGraphSnapshot({ request, evaluation,
      semantic: { sourceDocumentUri: request.documentUri, rootDocumentId: request.documentUri, documentVersion: 4,
        graphRevision: 5, sourceRevision: source.sourceRevision, sourceText: source.normalizedSource, compiled: projection.compiled },
      terminal: { candidate, runtime, evidence: projection.evidence }
    })!;
    expect(snapshot?.terminalFrame?.candidate.sourceText).toBe(prefix);
    const candidates = snapshot.result.candidateReferences;
    expect(candidates.map(x => x.base).sort()).toEqual(["A", "R"]);
    const graphContext = { rootDocumentId: request.documentUri, graphRevision: 5, sourceRevision: source.sourceRevision, ready: false };
    expect(referencePickGraphFreshness({ ...request, graphSnapshot: snapshot }, source.normalizedSource, graphContext)).toBe("ready");
    expect(referencePickGraphFreshness({ ...request, graphSnapshot: snapshot }, source.normalizedSource, { ...graphContext, graphRevision: 6 })).toBe("stale");
    for (const reference of candidates) {
      const plan = planVscodeReferencePickSourceEdit({ source, compiled: projection.compiled, normalizedSourceOffset: request.normalizedSourceOffset,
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
