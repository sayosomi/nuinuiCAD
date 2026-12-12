import legacyStage8 from "../../test/fixtures/issue-1710/stage8.nui?raw";
import miniLib from "../../test/fixtures/issue-1710/mini_lib.nui?raw";
import { describe, expect, it } from "vitest";
import { compileDslDocument, createModuleRuntimeContext } from "@nuinuicad/nui-language";
import {
  analyzeMultiDocumentModuleSemantics,
  buildMultiDocumentImportGraph,
  documentIdFromHost,
  moduleDeclarationContributor,
  type BuildMultiDocumentImportGraphInput,
  savedSourceFingerprintFromHost
} from "@nuinuicad/nui-language/workspace";
import { prepareRustEvaluation } from "../geometry/rustEvaluationRunner";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { evaluateElementsReference } from "../geometry/evaluationEngine";
import { canvasPresentationEligibleElementIds } from "../geometry/canvasDrawingBounds";
import { canvasReferenceCopyLeavesForCandidate } from "../vscode/canvasReferenceCopy";
import { referencePickCandidateForSelectedElement, referencePickIdentityForSelectedElement } from "./referencePickCandidates";
import { exactStaleReferenceCompile, hasUnchangedStaleReferenceDependencies, proveStaleCanvasReference } from "./staleCanvasReferenceProof";

const stage8 = legacyStage8.replace("Visible.start", "Visible#start");
const rootId = documentIdFromHost("file:///workspace/stage8.nui");
const libraryId = documentIdFromHost("file:///workspace/mini_lib.nui");

const compileStage8 = async (
  normalizedSource: string, sourceRevision: number,
  retained: Pick<BuildMultiDocumentImportGraphInput, "rootStatementIdByStatementIndex" | "savedDependencyStatementIdsForDocument"> = {},
  librarySource = miniLib, authored = true
) => {
  const authoredRoles = authored ? true : undefined;
  const graph = await buildMultiDocumentImportGraph({
    ...retained,
    stagedAuthoredEndpoint: authoredRoles,
    root: { kind: "root-current", documentId: rootId, normalizedSource, sourceRevision },
    declarationContributors: [moduleDeclarationContributor],
    loader: {
      loadSavedDependency: async (importer, specifier) => importer === rootId && specifier === "./mini_lib.nui"
        ? {
          status: "loaded",
          snapshot: {
            kind: "dependency-saved", documentId: libraryId, normalizedSource: librarySource,
            savedSourceFingerprint: savedSourceFingerprintFromHost("sha256:issue-1743:" + librarySource)
          }
        } : { status: "failed", reason: "missing" }
    }
  });
  const artifact = graph.nodes.get(rootId)!.artifact;
  const context = createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: authoredRoles }));
  const compiled = compileDslDocument(normalizedSource, {
    preparsed: artifact.parsed, assignedStatementIds: artifact.statementIdByStatementIndex,
    sourceRevision, moduleRuntimeContext: context, stagedRootScalarReferenceRoles: authoredRoles
  });
  return { compiled, graph, context };
};

describe("#1743 stale Canvas reference proof", () => {
  it("resolves the same independently selected imported drawable without current evaluation", async () => {
    const old = await compileStage8(stage8, 1);
    const current = await compileStage8(stage8.replace("Visible#start", "Missing"), 2);
    const { document, statementMap, majorVersion } = old.compiled;
    if (!document || !statementMap || !majorVersion) throw new Error("expected exact compiled old Stage8");
    const evaluation = evaluateElementsReference(document.elements, buildEvaluationOptions({
      compiledDocument: { ...old.compiled, document, statementMap, majorVersion }, evaluationLimitIndex: undefined
    }));
    const oldPoint = [...evaluation.computedGeometry.values()].filter(value =>
      value.kind === "point" && value.x === 10 && value.y === 0
    );
    expect(oldPoint).toHaveLength(1);
    const oldId = oldPoint[0]!.elementId;
    // The two isolated compiles are allowed to mint different runtime IDs.
    // Identify the current selected occurrence by the authored export and
    // caller statement in the graph, not by copying the old runtime ID.
    const rootArtifact = current.graph.nodes.get(rootId)!.artifact;
    const libArtifact = current.graph.nodes.get(libraryId)!.artifact;
    const statementAt = (artifact: typeof rootArtifact, declaration: string) => {
      const index = artifact.parsed.statements.findIndex(statement =>
        artifact.source.normalizedSource.slice(statement.documentRange.from, statement.documentRange.to).trimStart().startsWith(declaration)
      );
      expect(index).toBeGreaterThanOrEqual(0);
      const id = artifact.statementIdByStatementIndex.get(index);
      expect(id).toBeDefined();
      return id!;
    };
    const exportId = statementAt(libArtifact, "export point Tip");
    const callerId = statementAt(rootArtifact, "instance N =");
    const hits = [...current.compiled.moduleMaterialization!.originByRuntimeElementId].filter(([, origin]) =>
      origin.sourceDocumentId === libraryId && origin.sourceStatementId === exportId &&
      origin.instancePath.length === 1 && origin.instancePath[0] === callerId
    );
    expect(hits).toHaveLength(1);
    const [currentId] = hits[0]!;
    const resolved = referencePickIdentityForSelectedElement(current.compiled, currentId, true);
    expect(resolved).toMatchObject({
      actualGeometryInterface: "point", reference: { base: "N::Tip", authoredMember: { receiver: "N", name: "Tip" } },
      identity: { runtimeElementId: currentId, sourceDocumentId: libraryId, sourceStatementId: exportId, instancePath: [callerId] }
    });
    expect(resolved?.identity.instancePath).toHaveLength(1);
    const candidate = referencePickCandidateForSelectedElement({
      compiled: old.compiled, evaluation, selectedElementId: oldId,
      canvasEligibleElementIds: new Set([oldId]), stagedAuthoredMembers: true
    });
    expect(canvasReferenceCopyLeavesForCandidate(candidate, true).map(leaf => leaf.sourceText))
      .toEqual(["N.Tip", "N.Tip#x", "N.Tip#y"]);
  });

  it("accepts the settled graph compile despite an exact geometry warning and rejects a mismatched snapshot", async () => {
    const { compiled, graph } = await compileStage8(stage8.replace("Visible#start", "Missing"), 2);
    expect(compiled.diagnostics).toContainEqual(expect.objectContaining({
      code: "undefined-geometry-reference", severity: "warning", exactSpanOnly: true
    }));
    expect(exactStaleReferenceCompile(compiled)).toMatchObject({ graph });
    expect(exactStaleReferenceCompile({ ...compiled, moduleRuntimeContext: undefined })).toBeNull();
    expect(exactStaleReferenceCompile({
      ...compiled, spans: { ...compiled.spans, sourceMap: { ...compiled.spans.sourceMap, sourceRevision: 1 } }
    })).toBeNull();
  });

  it.each([false, true] as const)("keeps only the unaffected dependency closure (authored separators: %s)", async authoredRoles => {
    const initial = authoredRoles ? stage8 : legacyStage8;
    const old = await compileStage8(initial, 1, {}, miniLib, authoredRoles);
    const rootIds = old.graph.nodes.get(rootId)!.artifact.statementIdByStatementIndex;
    const depIds = old.graph.nodes.get(libraryId)!.artifact.statementIdByStatementIndex;
    const ids = { rootStatementIdByStatementIndex: rootIds, savedDependencyStatementIdsForDocument: () => depIds };
    const source = initial.replace(authoredRoles ? "Visible#start" : "Visible.start", "Missing");
    const current = await compileStage8(source, 2, ids, miniLib, authoredRoles);
    const changed = await compileStage8(source.replace("x: 0, y: 0", "x: 1, y: 0"), 2, ids, miniLib, authoredRoles);
    const incompatible = await compileStage8(source, 2, ids, miniLib, !authoredRoles);
    expect(old.compiled.stagedRootScalarReferenceRoles).toBe(authoredRoles ? true : undefined);
    expect(current.compiled.stagedRootScalarReferenceRoles).toBe(old.compiled.stagedRootScalarReferenceRoles);
    expect(incompatible.compiled.stagedRootScalarReferenceRoles).not.toBe(old.compiled.stagedRootScalarReferenceRoles);
    const oldExact = exactStaleReferenceCompile(old.compiled)!;
    const currentExact = exactStaleReferenceCompile(current.compiled)!;
    const changedExact = exactStaleReferenceCompile(changed.compiled)!;
    const lineId = old.compiled.document!.elements.find(element => element.name === "Visible")!.id;
    const tipId = old.compiled.document!.elements.find(element => element.name === "Tip")!.id;
    expect(hasUnchangedStaleReferenceDependencies(oldExact, currentExact, lineId)).toBe(true);
    expect(hasUnchangedStaleReferenceDependencies(oldExact, changedExact, lineId)).toBe(false);
    expect(hasUnchangedStaleReferenceDependencies(oldExact, currentExact, tipId)).toBe(true);
    expect(hasUnchangedStaleReferenceDependencies(oldExact, changedExact, tipId)).toBe(false);
    const { document, statementMap, majorVersion } = old.compiled;
    if (!document || !statementMap || !majorVersion) throw new Error("expected old compiled graph");
    const options = buildEvaluationOptions({
      compiledDocument: { ...old.compiled, document, statementMap, majorVersion }, evaluationLimitIndex: undefined
    });
    const prepared = prepareRustEvaluation(document.elements, options);
    const evaluation = evaluateElementsReference(document.elements, options);
    const continuity = { oldCompiled: old.compiled, currentCompiled: current.compiled, oldPrepared: prepared, isCurrent: () => true };
    for (const [elementId, literal] of [
      [lineId, authoredRoles ? "Visible#start" : "Visible.start"],
      [tipId, authoredRoles ? "N.Tip" : "N::Tip"]
    ] as const) {
      const request = {
        continuity, elementId, accepted: { prepared, evaluation },
        oldCanvasEligibleElementIds: new Set([elementId])
      };
      const result = proveStaleCanvasReference(request);
      expect(result.status).toBe("unverified");
      if (result.status !== "unverified") throw Error(result.reason);
      expect(result.leaves.map(leaf => leaf.sourceText)).toContain(literal);
      expect(proveStaleCanvasReference({ ...request, continuity: { ...continuity, currentCompiled: changed.compiled } }))
        .toEqual({ status: "refused", reason: "contradicted-reference" });
      expect(proveStaleCanvasReference({ ...request, continuity: { ...continuity, currentCompiled: incompatible.compiled } }))
        .toEqual({ status: "refused", reason: "contradicted-reference" });
      expect(proveStaleCanvasReference({ ...request, continuity: { ...continuity, isCurrent: () => false } }))
        .toEqual({ status: "refused", reason: "stale-proof" });
      expect(proveStaleCanvasReference({ ...request, accepted: { ...request.accepted, prepared: { ...prepared } } }))
        .toEqual({ status: "refused", reason: "old-evaluation" });
      const unrelatedEvaluation = { ...evaluation, computedGeometry: new Map() };
      expect(proveStaleCanvasReference({ ...request, accepted: { prepared, evaluation: unrelatedEvaluation } }))
        .toEqual({ status: "refused", reason: "old-evaluation" });
      expect(proveStaleCanvasReference({ ...request, oldCanvasEligibleElementIds: new Set() }))
        .toEqual({ status: "refused", reason: "old-evaluation" });
    }
  });

  it.each([
    ["renamed line", "line Visible", "line Different", "Visible"],
    ["hidden line", "end: (80, 0))", "end: (80, 0), visible: false)", "Visible"],
    ["disabled line", "end: (80, 0))", "end: (80, 0), enabled: false)", "Visible"],
    ["invalid reference name", "line Visible =", "line Visible(visible: false) =", "Visible"],
    ["changed instance binding", "lib::Marker(origin: Base)", "lib::Marker(origin: (7, 8))", "Tip"],
    ["deleted line", "line Visible = segment(start: Base, end: (80, 0))", "// removed", "Visible"]
  ] as const)("refuses a current source contradiction: %s", async (_case, from, to, name) => {
    const old = await compileStage8(stage8, 1);
    const ids = {
      rootStatementIdByStatementIndex: old.graph.nodes.get(rootId)!.artifact.statementIdByStatementIndex,
      savedDependencyStatementIdsForDocument: () => old.graph.nodes.get(libraryId)!.artifact.statementIdByStatementIndex
    };
    const source = stage8.replace("Visible#start", "Missing").replace(from, to);
    const current = await compileStage8(source, 2, ids);
    const { document, statementMap, majorVersion } = old.compiled;
    if (!document || !statementMap || !majorVersion) throw new Error("expected an old compile");
    const oldOptions = buildEvaluationOptions({
      compiledDocument: { ...old.compiled, document, statementMap, majorVersion }, evaluationLimitIndex: undefined
    });
    const evaluation = evaluateElementsReference(document.elements, oldOptions);
    const prepared = prepareRustEvaluation(document.elements, oldOptions);
    const elementId = document.elements.find(element => element.name === name)!.id;
    const proof = proveStaleCanvasReference({
      continuity: { oldCompiled: old.compiled, currentCompiled: current.compiled, oldPrepared: prepared, isCurrent: () => true },
      elementId, accepted: { evaluation, prepared }, oldCanvasEligibleElementIds: new Set([elementId])
    });
    expect(proof).toEqual({ status: "refused", reason: "contradicted-reference" });
  });

  it("keeps two instances with the same local name distinct while a sibling caller changes", async () => {
    const original = stage8 + "\ngroup Other {\n  instance N = lib::Marker(origin: (30, 0))\n}\n";
    const old = await compileStage8(original, 1);
    const ids = {
      rootStatementIdByStatementIndex: old.graph.nodes.get(rootId)!.artifact.statementIdByStatementIndex,
      savedDependencyStatementIdsForDocument: () => old.graph.nodes.get(libraryId)!.artifact.statementIdByStatementIndex
    };
    const current = await compileStage8(original.replace("Visible#start", "Missing").replace("(30, 0)", "(31, 0)"), 2, ids);
    const { document, statementMap, majorVersion } = old.compiled;
    if (!document || !statementMap || !majorVersion) throw Error("expected old compile");
    const options = buildEvaluationOptions({
      compiledDocument: { ...old.compiled, document, statementMap, majorVersion }, evaluationLimitIndex: undefined
    });
    const evaluation = evaluateElementsReference(document.elements, options);
    const prepared = prepareRustEvaluation(document.elements, options);
    const continuity = { oldCompiled: old.compiled, currentCompiled: current.compiled, oldPrepared: prepared, isCurrent: () => true };
    for (const [x, outcome] of [[10, "unverified"], [40, "refused"]] as const) {
      const points = [...evaluation.computedGeometry.values()].filter(point =>
        point.kind === "point" && point.x === x && point.y === 0);
      expect(points).toHaveLength(1);
      const elementId = points[0]!.elementId;
      const proof = proveStaleCanvasReference({
        continuity, elementId, accepted: { evaluation, prepared },
        oldCanvasEligibleElementIds: new Set([elementId])
      });
      expect(proof.status).toBe(outcome);
      if (proof.status === "unverified") {
        expect(proof.leaves.some(leaf => leaf.sourceText === "N.Tip")).toBe(true);
        expect(proof.leaves.some(leaf => leaf.sourceText.includes("Other::"))).toBe(false);
      } else {
        expect(proof.reason).toBe("contradicted-reference");
      }
    }
  });

  it("refuses imported reference reuse after a saved export becomes private or changes", async () => {
    const old = await compileStage8(stage8, 1);
    const rootIds = old.graph.nodes.get(rootId)!.artifact.statementIdByStatementIndex;
    const depIds = old.graph.nodes.get(libraryId)!.artifact.statementIdByStatementIndex;
    const ids = { rootStatementIdByStatementIndex: rootIds, savedDependencyStatementIdsForDocument: () => depIds };
    const source = stage8.replace("Visible#start", "Missing");
    const current = await compileStage8(source, 2, ids);
    const oldExact = exactStaleReferenceCompile(old.compiled)!;
    const currentExact = exactStaleReferenceCompile(current.compiled)!;
    const tipId = old.compiled.document!.elements.find(element => element.name === "Tip")!.id;
    expect(hasUnchangedStaleReferenceDependencies(oldExact, currentExact, tipId)).toBe(true);
    for (const library of [miniLib.replace("export point Tip", "point Tip"), miniLib.replace("dx: 10", "dx: 99")]) {
      const edited = await compileStage8(source, 2, ids, library);
      const next = exactStaleReferenceCompile(edited.compiled);
      expect(next).not.toBeNull();
      expect(hasUnchangedStaleReferenceDependencies(oldExact, next!, tipId)).toBe(false);
    }
  });

  it("refuses missing compiler slot evidence even when the typed graph and authored text are identical", async () => {
    const old = await compileStage8(stage8, 1);
    const ids = {
      rootStatementIdByStatementIndex: old.graph.nodes.get(rootId)!.artifact.statementIdByStatementIndex,
      savedDependencyStatementIdsForDocument: () => old.graph.nodes.get(libraryId)!.artifact.statementIdByStatementIndex
    };
    const current = await compileStage8(stage8.replace("Visible#start", "Missing"), 2, ids);
    const oldExact = exactStaleReferenceCompile(old.compiled)!;
    const currentExact = exactStaleReferenceCompile(current.compiled)!;
    const visible = old.compiled.document!.elements.find(element => element.name === "Visible")!.id;
    expect(hasUnchangedStaleReferenceDependencies(oldExact, currentExact, visible)).toBe(true);
    const incompleteSlots = new Map(current.compiled.geometryInputTargetsByElementId);
    expect(incompleteSlots.get(visible)?.has("startPoint")).toBe(true);
    incompleteSlots.delete(visible);
    const incomplete = { ...current.compiled, geometryInputTargetsByElementId: incompleteSlots };
    expect(incomplete.typedDependencyGraph).toBe(current.compiled.typedDependencyGraph);
    expect(hasUnchangedStaleReferenceDependencies(oldExact, exactStaleReferenceCompile(incomplete)!, visible)).toBe(false);
  });

  it("refuses old failures with retained geometry and exact current provenance contradictions", async () => {
    const original = stage8 + "\nline Follower = segment(start: Probe#start, end: (140, 0))\n" +
      "for i in range(min: 0, max: 1, step: 1, showGenerated: true) {\n  point Mark = coordinate(x: i, y: 200)\n}\n";
    const old = await compileStage8(original, 1);
    const ids = {
      rootStatementIdByStatementIndex: old.graph.nodes.get(rootId)!.artifact.statementIdByStatementIndex,
      savedDependencyStatementIdsForDocument: () => old.graph.nodes.get(libraryId)!.artifact.statementIdByStatementIndex
    };
    const current = await compileStage8(original.replace("Visible#start", "Missing"), 2, ids);
    const evaluate = (compiled: typeof old.compiled) => {
      const { document, statementMap, majorVersion } = compiled;
      if (!document || !statementMap || !majorVersion) throw Error("expected exact compile");
      const options = buildEvaluationOptions({
        compiledDocument: { ...compiled, document, statementMap, majorVersion }, evaluationLimitIndex: undefined
      });
      return { document, prepared: prepareRustEvaluation(document.elements, options),
        evaluation: evaluateElementsReference(document.elements, options) };
    };
    const oldEval = evaluate(old.compiled);
    const currentEval = evaluate(current.compiled).evaluation;
    const continuity = { oldCompiled: old.compiled, currentCompiled: current.compiled, oldPrepared: oldEval.prepared, isCurrent: () => true };
    const id = (name: string) => oldEval.document.elements.find(e => e.name === name)!.id;
    const request = {
      continuity, accepted: oldEval, elementId: id("Visible"),
      oldCanvasEligibleElementIds: new Set(oldEval.evaluation.computedGeometry.keys())
    };
    const proof = proveStaleCanvasReference(request);
    expect(proof.status).toBe("unverified");
    if (proof.status !== "unverified") throw Error(proof.reason);
    expect(proof.leaves.map(leaf => leaf.sourceText)).toEqual(expect.arrayContaining(["Visible", "Visible#start", "Visible#end"]));
    expect(referencePickIdentityForSelectedElement(current.compiled, id("Visible"))?.identity.sourceDocumentId).toBe(rootId);

    // The selected old geometry is retained while the evaluation carries an
    // independently produced failure; geometry membership cannot restore trust.
    expect(currentEval.errors.map(error => error.elementId)).toEqual(expect.arrayContaining([id("Probe"), id("Follower")]));
    expect(proveStaleCanvasReference({
      ...request, accepted: { prepared: oldEval.prepared, evaluation: { ...oldEval.evaluation, errors: currentEval.errors } }
    })).toEqual({ status: "refused", reason: "old-evaluation" });
    for (const name of ["Probe", "Follower"]) {
      expect(oldEval.evaluation.computedGeometry.has(id(name))).toBe(true);
      expect(proveStaleCanvasReference({ ...request, elementId: id(name) }))
        .toEqual({ status: "refused", reason: "contradicted-reference" });
    }
    const generated = oldEval.evaluation.forGroupGeneratedRows?.[0]?.generatedElementId;
    expect(generated).toBeDefined();
    expect(proveStaleCanvasReference({ ...request, elementId: generated! }))
      .toEqual({ status: "refused", reason: "old-evaluation" });

    const wrongRootContext = { ...current.context, rootDocumentId: libraryId };
    for (const context of [wrongRootContext, { ...current.context, graph: { ...current.graph, valid: false } }]) {
      expect(proveStaleCanvasReference({ ...request,
        continuity: { ...continuity, currentCompiled: { ...current.compiled, moduleRuntimeContext: context } }
      })).toEqual({ status: "refused", reason: "invalid-compile" });
    }
  });

  it("establishes the Base contrast: old canonical leaves survive an independently compiled current rename", async () => {
    const old = await compileStage8(stage8, 1);
    const current = await compileStage8(stage8.replaceAll("Visible", "Renamed").replace("Renamed#start", "Missing"), 2);
    expect(old.graph.valid && old.context.valid).toBe(true);
    expect(current.graph.valid && current.context.valid).toBe(true);
    const { document, statementMap, majorVersion } = old.compiled;
    if (!document || !statementMap || !majorVersion) throw new Error("expected exact compiled old Stage8");
    expect(old.compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const { document: currentDocument, statementMap: currentMap, majorVersion: currentVersion } = current.compiled;
    if (!currentDocument || !currentMap || !currentVersion) throw new Error("expected a settled current compile");
    // This error is raised by geometry evaluation, not a source parse failure.
    // This independent control is not supplied as current proof input.
    const currentControl = evaluateElementsReference(currentDocument.elements, buildEvaluationOptions({
      compiledDocument: { ...current.compiled, document: currentDocument, statementMap: currentMap, majorVersion: currentVersion },
      evaluationLimitIndex: undefined
    }));
    expect(currentControl.errors.map(error => error.message).join(" ")).toContain("Missing");
    expect(current.compiled.document?.elements.some(element => element.name === "Renamed")).toBe(true);
    expect(current.compiled.document?.elements.some(element => element.name === "Visible")).toBe(false);
    const evaluation = evaluateElementsReference(document.elements, buildEvaluationOptions({
      compiledDocument: { ...old.compiled, document, statementMap, majorVersion }, evaluationLimitIndex: undefined
    }));
    expect(evaluation.errors).toEqual([]);
    const eligible = canvasPresentationEligibleElementIds({
      elements: document.elements, evaluation, showCanvasPoints: true,

    });
    const oldLine = [...evaluation.computedGeometry.values()].find(value =>
      value.kind === "line" && value.start.x === 0 && value.end.x === 80 && value.start.y === 0 && value.end.y === 0
    );
    expect(oldLine).toBeDefined();
    const oldLeaves = canvasReferenceCopyLeavesForCandidate(referencePickCandidateForSelectedElement({
      compiled: old.compiled, evaluation, selectedElementId: oldLine!.elementId, canvasEligibleElementIds: eligible, stagedAuthoredMembers: true
    }), true).map(leaf => leaf.sourceText);
    expect(oldLeaves).toEqual(expect.arrayContaining(["Visible", "Visible#start"]));
  });
});
