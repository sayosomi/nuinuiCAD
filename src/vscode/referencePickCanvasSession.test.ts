import { projectCanvasLayerPresentation, canvasLayerVisibleElementIds } from "../model/canvasLayerPresentation";
import { indexLocalPickIdentities } from "./referencePickLocalIdentity";
import pickExample from "../../test/fixtures/issue-1760/pick.nui?raw";
import { describe, expect, it } from "vitest";
import { compileDslDocument, createModuleRuntimeContext, parseDslReferenceToken, resolveSourceLexicalPath, type CompiledDslDocument } from "@nuinuicad/nui-language";
import { parseDslSnapshot } from "@nuinuicad/nui-language";
import { queryDslReferencePickTarget } from "@nuinuicad/nui-language";
import { reconcileStatements } from "@nuinuicad/nui-language/document";
import {
  analyzeMultiDocumentModuleSemantics,
  buildMultiDocumentImportGraph,
  documentIdFromHost,
  moduleDeclarationContributor,
  savedSourceFingerprintFromHost
} from "@nuinuicad/nui-language/workspace";
import { evaluateElements } from "../geometry/evaluate";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { hitTestReferencePickPoints } from "../model/referencePickHitTest";
import { referencePickCandidates, referencePickSourceIdentityAtTarget } from "../model/referencePickCandidates";
import { referencePickDraftKey } from "../model/referencePickSession";
import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import type { EvaluationResult } from "../types/geometry";
import {
  cancelVscodeReferencePickCanvasSession,
  confirmVscodeReferencePickCanvasSession,
  moveVscodeReferencePickCanvasDraft,
  removeVscodeReferencePickCanvasDraft,
  referencePickCanvasResultMatchesSession,
  referencePickHoverForCanvasOption,
  referencePickSelectedText,
  selectVscodeReferencePickCanvasDraft,
  selectVscodeReferencePickCanvasNumericProperty,
  startVscodeReferencePickCanvasSession,
  type VscodeReferencePickCanvasSnapshot
} from "./referencePickCanvasSession";
import {
  referencePickSeedReferences,
  referencePickTargetProofFor,
  type VscodeReferencePickStartRequest
} from "./referencePickProtocol";
import { projectIncompleteReferencePickCandidate } from "./referencePickCandidateProjection";
import { planVscodeReferencePickSourceEdit } from "./referencePickSourceEdit";

const HOST_REVISION = 93;
const CANVAS_REVISION = 1093;
const DOCUMENT_URI = "file:///pick.nui";
const DOCUMENT_VERSION = 7;

const compile = (
  source: string,
  sourceRevision = HOST_REVISION,
  statementIdPrefix = "host-pick",
  previous?: CompiledDslDocument,
  authored?: true
): CompiledDslDocument => {
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision }, authored);
  let nextId = 0;
  const reconciled = reconcileStatements({
    oldStatements: previous?.statements ?? [],
    oldLines: previous?.sourceLines ?? [],
    oldElementIds: previous?.statementMap?.elementIdByStatementIndex ?? new Map(),
    oldStatementIds: previous?.statementMap?.statementIdByStatementIndex ?? new Map(),
    newStatements: parsed.statements,
    newLines: source.split("\n")
  }, {
    createId: (type) => `${statementIdPrefix}:${type}:${++nextId}`,
    createStatementId: (kind) => `${statementIdPrefix}:${kind}:${++nextId}`
  });
  return compileDslDocument(source, {
    preparsed: parsed,
    stagedRootScalarReferenceRoles: authored,
    assignedElementIds: reconciled.assignedIds,
    assignedStatementIds: reconciled.assignedIds
  });
};

const compileStaged = (source: string, revision = HOST_REVISION, prefix?: string) =>
  compile(source, revision, prefix, undefined, true);

const evaluate = (compiled: CompiledDslDocument): EvaluationResult => {
  if (!compiled.document || !compiled.statementMap) throw new Error("fixture did not compile");
  return evaluateElements(compiled.document.elements, buildEvaluationOptions({
    compiledDocument: compiled as LastGoodDslDocument, evaluationLimitIndex: compiled.document.evaluationLimitIndex
  }));
};

it("maps independent local compilers by authored owner and nested generated occurrence",()=>{
  const source=["nui 1", "point First = coordinate(x: -5, y: 0)",
    "for i in range(min: 0, max: 1, step: 1) {",
    "  for j in range(min: 0, max: 1, step: 1) {",
    "    point P = coordinate(x: i * 10 + j, y: 5)", "  }", "}",
    "point Last = coordinate(x: 16, y: 0)"].join("\n");
  const host=compileStaged(source,HOST_REVISION,"host"),local=compileStaged(source,CANVAS_REVISION,"local");
  const hEval=evaluate(host),lEval=evaluate(local);
  const h=indexLocalPickIdentities(host,hEval),l=indexLocalPickIdentities(local,lEval);
  expect(hEval.errors).toEqual([]);expect(lEval.errors).toEqual([]);
  expect(hEval.forGroupGeneratedRows).toHaveLength(4);expect(lEval.forGroupGeneratedRows).toHaveLength(4);
  const mapped=new Set<string>();
  for(const row of hEval.forGroupGeneratedRows!){
    const key=h?.keyFor(row.generatedElementId);
    expect(key).toBeTruthy();
    const id=l?.uniqueIdFor(key!);
    expect(id).toBeTruthy();expect(id).not.toBe(row.generatedElementId);
    const p=hEval.computedGeometry.get(row.generatedElementId),q=lEval.computedGeometry.get(id!);
    expect(p?.kind).toBe("point");expect(q?.kind).toBe("point");
    if(p?.kind!=="point"||q?.kind!=="point")throw Error("Expected generated point");
    expect([p.x,p.y]).toEqual([q.x,q.y]);mapped.add(id!);
  }
  expect(mapped.size).toBe(4);
  expect(indexLocalPickIdentities(local,{...lEval,forGroupGeneratedRows:[...lEval.forGroupGeneratedRows!,lEval.forGroupGeneratedRows![0]!]})).toBeNull();
});

it("maps identical authored Module children by independent call path, not geometry name",()=>{
  const source=["nui 1", "module Maker(base: point) {",
    "  point P = offset(from: base, dx: 2, dy: 1)", "  export { P }", "}",
    "point A = coordinate(x: 0, y: 0)", "point B = coordinate(x: 10, y: 0)",
    "instance One = Maker(base: A)", "instance Two = Maker(base: B)"].join("\n");
  const host=compileStaged(source,HOST_REVISION,"host"),local=compileStaged(source,CANVAS_REVISION,"local");
  const hEval=evaluate(host),lEval=evaluate(local);
  const h=indexLocalPickIdentities(host,hEval),l=indexLocalPickIdentities(local,lEval);
  expect(hEval.errors).toEqual([]);expect(lEval.errors).toEqual([]);
  const hostPoints=[...hEval.computedGeometry.values()].filter(p=>p.kind==="point"&&p.name==="P");
  expect(hostPoints).toHaveLength(2);
  const mapped=new Set<string>();
  for(const p of hostPoints){
    const key=h?.keyFor(p.elementId);expect(key).toBeTruthy();
    const id=l?.uniqueIdFor(key!);expect(id).toBeTruthy();expect(id).not.toBe(p.elementId);
    const q=lEval.computedGeometry.get(id!);
    if(p.kind!=="point"||q?.kind!=="point")throw Error("Expected point in Module call");
    expect([p.x,p.y]).toEqual([q.x,q.y]);mapped.add(id!);
  }
  expect(mapped.size).toBe(2);
});

const setup = (source: string, fragment: string, compiled = compile(source)) => {
  if (!compiled.document || !compiled.statementMap) throw new Error("fixture did not compile");
  const start = source.indexOf(fragment);
  const labelSeparator = fragment.indexOf(": ");
  const position = start + (labelSeparator >= 0 ? labelSeparator + 3 : 1);
  const target = queryDslReferencePickTarget({
    source: { normalizedSource: source, sourceRevision: HOST_REVISION },
    position,
    semantic: { sourceRevision: HOST_REVISION, sourceText: source, compiled }
  });
  if (!target) throw new Error(`missing target: ${fragment}`);
  const proof = referencePickTargetProofFor(source, target);
  if (!proof) throw new Error(`missing proof: ${fragment}`);
  const request: VscodeReferencePickStartRequest & { targetProof: NonNullable<VscodeReferencePickStartRequest["targetProof"]> } = {
    type: "referencePickStartRequest",
    requestId: 44,
    documentUri: DOCUMENT_URI,
    documentVersion: DOCUMENT_VERSION,
    normalizedSourceOffset: position,
    targetProof: proof
  };
  return { compiled, evaluation: evaluate(compiled), request, target };
};

const startSession = ({
  source,
  compiled,
  evaluation,
  request,
  sourceRevision = HOST_REVISION,
  authoritativeDocumentUri = DOCUMENT_URI,
  authoritativeDocumentVersion = DOCUMENT_VERSION
}: ReturnType<typeof setup> & {
  source: string;
  sourceRevision?: number;
  authoritativeDocumentUri?: string;
  authoritativeDocumentVersion?: number;
}) => startVscodeReferencePickCanvasSession({
  request,
  authoritativeDocumentUri,
  authoritativeDocumentVersion,
  source: { normalizedSource: source, sourceRevision },
  compiled,
  evaluation,
  evaluationIsCurrent: true
});

const dualAuthorityFixture = (
  currentSource: string,
  canvasSource: string,
  normalizedSourceOffset: number,
  reconcileFromCanvas = false,
  authored?: true
) => {
  const canvasCompiled = compile(canvasSource, CANVAS_REVISION, "shared-pick", undefined, authored);
  const currentCompiled = reconcileFromCanvas
    ? compile(currentSource, HOST_REVISION, "inserted-pick", canvasCompiled, authored)
    : compile(currentSource, HOST_REVISION, "shared-pick", undefined, authored);
  const target = queryDslReferencePickTarget({
    source: { normalizedSource: currentSource, sourceRevision: HOST_REVISION },
    position: normalizedSourceOffset,
    semantic: {
      sourceRevision: HOST_REVISION,
      sourceText: currentSource,
      compiled: currentCompiled
    }
  });
  if (!target) throw new Error("fixture did not produce a current Source target");
  const targetProof = referencePickTargetProofFor(currentSource, target);
  if (!targetProof) throw new Error("fixture did not produce a current Source proof");
  const request: VscodeReferencePickStartRequest & { targetProof: NonNullable<VscodeReferencePickStartRequest["targetProof"]> } = {
    type: "referencePickStartRequest",
    requestId: 144,
    documentUri: DOCUMENT_URI,
    documentVersion: DOCUMENT_VERSION,
    normalizedSourceOffset,
    targetProof
  };
  const canvasEvaluation = evaluate(canvasCompiled);
  const canvasSnapshot: VscodeReferencePickCanvasSnapshot = {
    source: {
      normalizedSource: canvasSource,
      sourceRevision: CANVAS_REVISION
    },
    compiled: canvasCompiled,
    evaluation: canvasEvaluation
  };
  return {
    currentSource,
    currentCompiled,
    canvasEvaluation,
    canvasSnapshot,
    request
  };
};

const startWithCanvasSnapshot = (
  fixture: ReturnType<typeof dualAuthorityFixture>
) => startVscodeReferencePickCanvasSession({
  request: fixture.request,
  authoritativeDocumentUri: DOCUMENT_URI,
  authoritativeDocumentVersion: DOCUMENT_VERSION,
  source: {
    normalizedSource: fixture.currentSource,
    sourceRevision: HOST_REVISION
  },
  compiled: fixture.currentCompiled,
  evaluation: fixture.canvasEvaluation,
  evaluationIsCurrent: false,
  candidateSnapshot: fixture.canvasSnapshot
});

const withCanvasStatementIds = (
  fixture: ReturnType<typeof dualAuthorityFixture>,
  update: (ids: Map<number, string>) => void
): ReturnType<typeof dualAuthorityFixture> => {
  const statementMap = fixture.canvasSnapshot.compiled.statementMap;
  if (!statementMap?.statementIdByStatementIndex) throw new Error("fixture has no statement identity map");
  const statementIdByStatementIndex = new Map(statementMap.statementIdByStatementIndex);
  update(statementIdByStatementIndex);
  return {
    ...fixture,
    canvasSnapshot: {
      ...fixture.canvasSnapshot,
      compiled: {
        ...fixture.canvasSnapshot.compiled,
        statementMap: {
          ...statementMap,
          statementIdByStatementIndex
        }
      }
    }
  };
};

describe("VS Code Canvas reference pick session bridge", () => {
  it("starts target-bound picks for qualified local aliases with the candidate's initial selection", () => {
    const source = `nui 1
namespace Outer {
  point Anchor = coordinate(x: 0, y: 0)
  point Other = coordinate(x: 10, y: 0)
  namespace Inner {
    line Qualified = segment(start: Outer::Anchor, end: Outer::Other)
    line Short = segment(start: Anchor, end: Other)
  }
}
line RootQualified = segment(start: Outer::Anchor, end: Outer::Other)
`;
    const compiled = compile(source);
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const evaluation = evaluate(compiled);
    expect(evaluation.errors).toEqual([]);

    let requestId = 400;
    const startAt = (slot: "start" | "end", reference: string, lastOccurrence = false) => {
      const fragment = `${slot}: ${reference}`;
      const fragmentStart = lastOccurrence ? source.lastIndexOf(fragment) : source.indexOf(fragment);
      if (fragmentStart < 0) throw new Error(`missing Source target: ${fragment}`);
      const position = fragmentStart + fragment.indexOf(": ") + 2;
      const target = queryDslReferencePickTarget({
        source: { normalizedSource: source, sourceRevision: HOST_REVISION },
        position,
        semantic: { sourceRevision: HOST_REVISION, sourceText: source, compiled }
      });
      if (!target) throw new Error(`missing Source query target: ${fragment}`);
      const targetProof = referencePickTargetProofFor(source, target);
      if (!targetProof) throw new Error(`missing Source proof: ${fragment}`);
      const identity = resolveSourceLexicalPath(
        compiled.sourceLexicalNamespace!,
        target.sourceAnchor.statementIndex,
        parseDslReferenceToken(reference)
      );
      if (identity.kind !== "resolved") throw new Error(`Source reference did not resolve: ${fragment}`);
      const seeds = referencePickSeedReferences(targetProof);
      if (!seeds) throw new Error(`Source protocol rejected legal seed: ${fragment}`);
      const request: VscodeReferencePickStartRequest & { targetProof: NonNullable<VscodeReferencePickStartRequest["targetProof"]> } = {
        type: "referencePickStartRequest",
        requestId: requestId++,
        documentUri: DOCUMENT_URI,
        documentVersion: DOCUMENT_VERSION,
        normalizedSourceOffset: position,
        targetProof,
        initialDraftReferences: seeds
      };
      const candidates = referencePickCandidates({ compiled, evaluation, target });
      const started = startVscodeReferencePickCanvasSession({
        request,
        authoritativeDocumentUri: DOCUMENT_URI,
        authoritativeDocumentVersion: DOCUMENT_VERSION,
        source: { normalizedSource: source, sourceRevision: HOST_REVISION },
        compiled,
        evaluation,
        evaluationIsCurrent: true
      });
      return { fragment, target, targetProof, identity: identity.declaration.statementId, seeds, candidates, started };
    };

    const qualifiedOther = startAt("end", "Outer::Other");
    const shortOther = startAt("end", "Other");
    const qualifiedAnchor = startAt("start", "Outer::Anchor");
    const shortAnchor = startAt("start", "Anchor");
    const rootQualified = startAt("end", "Outer::Other", true);

    // All five requests use the same exact compiled Source and Evaluation.
    // The root control is on RootQualified, while the nested requests bind in
    // Outer.Inner. Seeds and target proofs come through the production query
    // and protocol path used by the Source command.
    expect(qualifiedOther.targetProof.oldText).toBe("Outer::Other");
    expect(shortOther.targetProof.oldText).toBe("Other");
    expect(qualifiedAnchor.targetProof.oldText).toBe("Outer::Anchor");
    expect(shortAnchor.targetProof.oldText).toBe("Anchor");
    expect(rootQualified.targetProof.oldText).toBe("Outer::Other");
    expect(qualifiedOther.identity).toBe(shortOther.identity);
    expect(qualifiedAnchor.identity).toBe(shortAnchor.identity);
    expect(rootQualified.identity).toBe(qualifiedOther.identity);
    expect(rootQualified.target.sourceAnchor.scopeId).toBe(compiled.sourceLexicalNamespace!.scopeIndex.rootScopeId);
    expect(qualifiedOther.target.sourceAnchor.scopeId).not.toBe(rootQualified.target.sourceAnchor.scopeId);
    expect(qualifiedOther.seeds).toEqual([{ base: "Outer::Other" }]);
    expect(shortOther.seeds).toEqual([{ base: "Other" }]);
    expect(qualifiedAnchor.seeds).toEqual([{ base: "Outer::Anchor" }]);
    expect(shortAnchor.seeds).toEqual([{ base: "Anchor" }]);
    expect(rootQualified.candidates.flatMap((candidate) => candidate.options.map((option) => option.reference.base)))
      .toContain("Outer::Other");
    expect(qualifiedOther.candidates.flatMap((candidate) => candidate.options.map((option) => option.reference.base)))
      .toContain("Other");
    expect(qualifiedAnchor.candidates.flatMap((candidate) => candidate.options.map((option) => option.reference.base)))
      .toContain("Anchor");

    expect.soft([
      qualifiedOther.started.result.status,
      shortOther.started.result.status,
      qualifiedAnchor.started.result.status,
      shortAnchor.started.result.status
    ]).toEqual(["started", "started", "started", "started"]);
    expect.soft(qualifiedOther.started.session?.draft.draftReferences).toEqual([{ base: "Other" }]);
    expect(shortOther.started.session?.draft.draftReferences).toEqual([{ base: "Other" }]);
    expect.soft(qualifiedAnchor.started.session?.draft.draftReferences).toEqual([{ base: "Anchor" }]);
    expect(shortAnchor.started.session?.draft.draftReferences).toEqual([{ base: "Anchor" }]);

    expect(rootQualified.started.result.status).toBe("started");
    expect(rootQualified.started.session?.draft.draftReferences).toEqual([{ base: "Outer::Other" }]);

    if (!qualifiedOther.started.session || !qualifiedAnchor.started.session ||
      qualifiedOther.started.result.status !== "started") {
      throw new Error("qualified alias sessions did not start");
    }
    const confirmed = confirmVscodeReferencePickCanvasSession(qualifiedOther.started.session);
    if (confirmed.result?.resultKind !== "geometry") throw new Error("qualified alias confirmation missing");
    const edit = planVscodeReferencePickSourceEdit({
      source: { normalizedSource: source, sourceRevision: HOST_REVISION },
      compiled,
      normalizedSourceOffset: qualifiedOther.started.session.request.normalizedSourceOffset,
      targetProof: qualifiedOther.targetProof,
      references: confirmed.result.references,
      allowedCandidateReferences: qualifiedOther.started.result.candidateReferences,
      allowedNumericCandidates: qualifiedOther.started.result.numericCandidates
    });
    expect(confirmed.result.references).toEqual([{ base: "Other" }]);
    expect(edit).toEqual({
      range: qualifiedOther.targetProof.range,
      replacement: "Other",
      caretNormalizedOffset: qualifiedOther.targetProof.range.from + "Other".length
    });
    expect(source.slice(qualifiedOther.targetProof.range.from, qualifiedOther.targetProof.range.to)).toBe("Outer::Other");
    expect(source).toContain("start: Outer::Anchor");

    const canceled = cancelVscodeReferencePickCanvasSession(qualifiedAnchor.started.session);
    expect(canceled.result.status).toBe("canceled");
    expect(canceled.result.targetProof?.oldText).toBe("Outer::Anchor");
    expect(source.slice(qualifiedAnchor.targetProof.range.from, qualifiedAnchor.targetProof.range.to)).toBe("Outer::Anchor");
  });

  it("normalizes compiler-proven imported Module export aliases without merging instances", async () => {
    const source = `nui 1
import "./library.nui" as lib
instance First = lib::Maker()
instance Second = lib::Maker()
namespace Outer {
  namespace Inner {
    line Qualified = segment(start: ::First.P, end: (20, 0))
    line Short = segment(start: First.P, end: (30, 0))
    line Distinct = segment(start: ::Second.P, end: (40, 0))
  }
}
`;
    const libraryUri = "file:///library.nui";
    const graph = await buildMultiDocumentImportGraph({
      stagedAuthoredEndpoint: true,
      root: {
        kind: "root-current",
        documentId: documentIdFromHost(DOCUMENT_URI),
        normalizedSource: source,
        sourceRevision: HOST_REVISION
      },
      loader: {
        async loadSavedDependency(_importer, importPath) {
          return importPath === "./library.nui"
            ? {
                status: "loaded" as const,
                snapshot: {
                  kind: "dependency-saved" as const,
                  documentId: documentIdFromHost(libraryUri),
                  savedSourceFingerprint: savedSourceFingerprintFromHost("sha256:reference-pick-module-alias"),
                  normalizedSource: `nui 1
export module Maker() {
  point P = coordinate(x: 5, y: 0)
  export { P: P }
}
`
                }
              }
            : { status: "failed" as const, reason: "missing" as const };
        }
      },
      declarationContributors: [moduleDeclarationContributor]
    });
    const analysis = analyzeMultiDocumentModuleSemantics(graph, { stagedRootScalarReferenceRoles: true });
    const moduleRuntimeContext = createModuleRuntimeContext(graph, analysis);
    const rootNode = graph.nodes.get(graph.rootDocumentId);
    if (!rootNode) throw new Error("missing Module alias root source");
    const compiled = compileDslDocument(source, {
      preparsed: rootNode.artifact.parsed,
      stagedRootScalarReferenceRoles: true,
      sourceRevision: HOST_REVISION,
      assignedStatementIds: rootNode.artifact.statementIdByStatementIndex,
      moduleRuntimeContext
    });
    expect(graph.valid).toBe(true);
    expect(analysis.valid).toBe(true);
    expect(moduleRuntimeContext.valid).toBe(true);
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const evaluation = evaluate(compiled);
    expect(evaluation.errors).toEqual([]);

    let requestId = 1700;
    const startAt = (token: string) => {
      const fragment = `start: ${token}`;
      const offset = source.indexOf(fragment) + "start: ".length;
      const target = queryDslReferencePickTarget({
        source: { normalizedSource: source, sourceRevision: HOST_REVISION },
        position: offset,
        semantic: { sourceRevision: HOST_REVISION, sourceText: source, compiled }
      });
      if (!target) throw new Error(`missing imported Module target for ${token}`);
      const targetProof = referencePickTargetProofFor(source, target);
      if (!targetProof) throw new Error(`missing imported Module proof for ${token}`);
      const seeds = referencePickSeedReferences(targetProof, true);
      if (!seeds) throw new Error(`Source protocol rejected imported Module seed ${token}`);
      const request: VscodeReferencePickStartRequest & {
        targetProof: NonNullable<VscodeReferencePickStartRequest["targetProof"]>;
      } = {
        type: "referencePickStartRequest",
        requestId: requestId++,
        documentUri: DOCUMENT_URI,
        documentVersion: DOCUMENT_VERSION,
        normalizedSourceOffset: offset,
        targetProof,
        initialDraftReferences: seeds
      };
      const candidates = referencePickCandidates({ compiled, evaluation, target, stagedAuthoredMembers: true });
      const started = startVscodeReferencePickCanvasSession({
        request,
        authoritativeDocumentUri: DOCUMENT_URI,
        authoritativeDocumentVersion: DOCUMENT_VERSION,
        source: { normalizedSource: source, sourceRevision: HOST_REVISION },
        compiled,
        evaluation,
        evaluationIsCurrent: true
      });
      return { target, targetProof, seeds, candidates, started };
    };

    const qualified = startAt("::First.P");
    const short = startAt("First.P");
    const distinct = startAt("::Second.P");
    const moduleExportTargetFor = (target: typeof qualified.target, sourceText: string) =>
      compiled.moduleSemanticAnalysis?.rootGeometryReferencesByStatementId
        .get(target.sourceAnchor.statementId)
        ?.find((site) => site.reference.source === sourceText)?.reference.target;
    const qualifiedExport = moduleExportTargetFor(qualified.target, "::First.P");
    const shortExport = moduleExportTargetFor(short.target, "First.P");
    const distinctExport = moduleExportTargetFor(distinct.target, "::Second.P");
    const qualifiedIdentity = referencePickSourceIdentityAtTarget(compiled, qualified.target, qualified.seeds[0]!);
    const shortIdentity = referencePickSourceIdentityAtTarget(compiled, short.target, short.seeds[0]!);
    const distinctIdentity = referencePickSourceIdentityAtTarget(compiled, qualified.target, distinct.seeds[0]!);

    if (!qualifiedExport || qualifiedExport.kind !== "deferredModuleExport" ||
        !shortExport || shortExport.kind !== "deferredModuleExport" ||
        !distinctExport || distinctExport.kind !== "deferredModuleExport") {
      throw new Error("compiler did not resolve each imported Module export reference");
    }
    expect(shortExport).toMatchObject({
      instanceStatementId: qualifiedExport.instanceStatementId,
      exportName: "P"
    });
    expect(distinctExport.instanceStatementId).not.toBe(qualifiedExport.instanceStatementId);

    const materializedCandidateFor = (fixture: typeof qualified, referenceBase: string) => {
      const candidate = fixture.candidates.find((entry) =>
        entry.options.some((option) => option.reference.base === referenceBase)
      );
      return candidate
        ? compiled.moduleMaterialization?.originByRuntimeElementId.get(candidate.elementId)
        : undefined;
    };
    const first = { base: "First::P", authoredMember: { receiver: "First", name: "P" } };
    const second = { base: "Second::P", authoredMember: { receiver: "Second", name: "P" } };
    const firstOrigin = materializedCandidateFor(qualified, first.base);
    const secondOrigin = materializedCandidateFor(qualified, second.base);
    expect(firstOrigin?.instancePath).toContain(qualifiedExport.instanceStatementId);
    expect(secondOrigin?.instancePath).toContain(distinctExport.instanceStatementId);
    expect(firstOrigin?.instancePath).not.toEqual(secondOrigin?.instancePath);

    expect(qualified.targetProof.oldText).toBe("::First.P");
    expect(short.targetProof.oldText).toBe("First.P");
    expect(qualifiedIdentity).not.toBeNull();
    expect(shortIdentity).toEqual(qualifiedIdentity);
    expect(distinctIdentity).not.toEqual(qualifiedIdentity);
    expect(qualified.candidates.flatMap((candidate) => candidate.options.map((option) => option.reference)))
      .toEqual(expect.arrayContaining([first, second]));
    expect(qualified.started.result.status).toBe("started");
    expect(qualified.started.session?.draft.draftReferences).toEqual([first]);
    expect(short.started.result.status).toBe("started");
    expect(short.started.session?.draft.draftReferences).toEqual([first]);
    expect(distinct.started.result.status).toBe("started");
    expect(distinct.started.session?.draft.draftReferences).toEqual([second]);

    if (!qualified.started.session || qualified.started.result.status !== "started") {
      throw new Error("imported Module alias did not start");
    }
    const confirmed = confirmVscodeReferencePickCanvasSession(qualified.started.session);
    expect(confirmed.result?.resultKind).toBe("geometry");
    if (confirmed.result?.resultKind !== "geometry") throw new Error("imported Module alias confirmation missing");
    const edit = planVscodeReferencePickSourceEdit({
      source: { normalizedSource: source, sourceRevision: HOST_REVISION },
      compiled,
      normalizedSourceOffset: qualified.started.session.request.normalizedSourceOffset,
      targetProof: qualified.targetProof,
      references: confirmed.result.references,
      allowedCandidateReferences: qualified.started.result.candidateReferences,
      allowedNumericCandidates: qualified.started.result.numericCandidates
    });
    expect(confirmed.result.references).toEqual([first]);
    expect(edit).toMatchObject({ range: qualified.targetProof.range, replacement: "First.P" });
    expect(source.slice(qualified.targetProof.range.from, qualified.targetProof.range.to)).toBe("::First.P");
  });

  it("keeps target-bound seeds distinct under lexical shadowing", () => {
    const source = `nui 1
namespace Outer {
  point Other = coordinate(x: 0, y: 0)
  namespace Inner {
    point Other = coordinate(x: 10, y: 0)
    line OuterSlot = segment(start: Outer::Other, end: (30, 0))
    line QualifiedInnerSlot = segment(start: Outer::Inner::Other, end: (40, 0))
    line ShortInnerSlot = segment(start: Other, end: (50, 0))
  }
}
`;
    const compiled = compile(source);
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const evaluation = evaluate(compiled);
    expect(evaluation.errors).toEqual([]);
    const startAt = (reference: string) => {
      const fragment = `start: ${reference}`;
      const position = source.indexOf(fragment) + fragment.indexOf(": ") + 2;
      const target = queryDslReferencePickTarget({
        source: { normalizedSource: source, sourceRevision: HOST_REVISION },
        position,
        semantic: { sourceRevision: HOST_REVISION, sourceText: source, compiled }
      });
      if (!target) throw new Error(`missing shadowing target: ${fragment}`);
      const targetProof = referencePickTargetProofFor(source, target);
      if (!targetProof) throw new Error(`missing shadowing proof: ${fragment}`);
      const seeds = referencePickSeedReferences(targetProof);
      if (!seeds) throw new Error(`missing shadowing seeds: ${fragment}`);
      const request: VscodeReferencePickStartRequest & { targetProof: NonNullable<VscodeReferencePickStartRequest["targetProof"]> } = {
        type: "referencePickStartRequest",
        requestId: 500 + position,
        documentUri: DOCUMENT_URI,
        documentVersion: DOCUMENT_VERSION,
        normalizedSourceOffset: position,
        targetProof,
        initialDraftReferences: seeds
      };
      return startVscodeReferencePickCanvasSession({
        request,
        authoritativeDocumentUri: DOCUMENT_URI,
        authoritativeDocumentVersion: DOCUMENT_VERSION,
        source: { normalizedSource: source, sourceRevision: HOST_REVISION },
        compiled,
        evaluation,
        evaluationIsCurrent: true
      });
    };

    const outer = startAt("Outer::Other");
    const qualifiedInner = startAt("Outer::Inner::Other");
    const shortInner = startAt("Other");
    expect(outer.result.status).toBe("started");
    expect(outer.session?.draft.draftReferences).toEqual([{ base: "Outer::Other" }]);
    expect(qualifiedInner.result.status).toBe("started");
    expect(qualifiedInner.session?.draft.draftReferences).toEqual([{ base: "Other" }]);
    expect(shortInner.result.status).toBe("started");
    expect(shortInner.session?.draft.draftReferences).toEqual([{ base: "Other" }]);
    expect(outer.session?.draft.draftReferences).not.toEqual(qualifiedInner.session?.draft.draftReferences);
  });

  it("removes, reselects, and confirms canonicalized multiple Source references in the exact slot", () => {
    const source = `nui 1
namespace Outer {
  line Seam = segment(start: (0, 0), end: (10, 0))
  namespace Inner {
    line Other = segment(start: (0, 10), end: (10, 10))
    line Use = offset(sources: [Outer::Seam, Outer::Inner::Other], distance: 1, side: @left, closed: false, suppressTrimWarnings: false)
  }
}
`;
    const fixture = setup(source, "[Outer::Seam, Outer::Inner::Other]");
    const seeds = referencePickSeedReferences(fixture.request.targetProof);
    expect(seeds).toEqual([{ base: "Outer::Seam" }, { base: "Outer::Inner::Other" }]);
    const started = startSession({
      source,
      ...fixture,
      request: { ...fixture.request, initialDraftReferences: seeds ?? [] }
    });
    expect(started.result.status).toBe("started");
    if (!started.session || started.result.status !== "started") throw new Error("multiple target did not start");
    expect(started.session.draft.draftReferences).toEqual([{ base: "Seam" }, { base: "Other" }]);

    const otherOption = started.session.candidates.flatMap((candidate) =>
      candidate.options.map((option) => ({ candidate, option }))
    ).find(({ option }) => option.reference.base === "Other");
    if (!otherOption) throw new Error("canonical shadowing candidate missing");
    const removed = removeVscodeReferencePickCanvasDraft(
      started.session,
      referencePickDraftKey({ base: "Other" })
    );
    expect(removed.draft.draftReferences).toEqual([{ base: "Seam" }]);
    const reselected = selectVscodeReferencePickCanvasDraft(
      removed,
      referencePickHoverForCanvasOption(otherOption.candidate, otherOption.option)
    );
    expect(reselected.draft.draftReferences).toEqual([{ base: "Seam" }, { base: "Other" }]);

    const confirmed = confirmVscodeReferencePickCanvasSession(reselected);
    if (confirmed.result?.resultKind !== "geometry") throw new Error("multiple confirmation missing");
    const edit = planVscodeReferencePickSourceEdit({
      source: { normalizedSource: source, sourceRevision: HOST_REVISION },
      compiled: fixture.compiled,
      normalizedSourceOffset: fixture.request.normalizedSourceOffset,
      targetProof: fixture.request.targetProof,
      references: confirmed.result.references,
      allowedCandidateReferences: started.result.candidateReferences
    });
    expect(confirmed.result.references).toEqual([{ base: "Seam" }, { base: "Other" }]);
    expect(edit?.range).toEqual(fixture.request.targetProof.range);
    expect(edit?.replacement).toBe("[Seam, Other]");
    expect(source.slice(fixture.request.targetProof.range.from, fixture.request.targetProof.range.to))
      .toBe("[Outer::Seam, Outer::Inner::Other]");

    const canceled = cancelVscodeReferencePickCanvasSession(started.session);
    expect(canceled.result.status).toBe("canceled");
    expect(canceled.result.targetProof).toEqual(fixture.request.targetProof);
    expect(source).toContain("sources: [Outer::Seam, Outer::Inner::Other]");
  });

  it("starts a valid fixed generated endpoint value read with its exact occurrence", () => {
    const reference = "G[1].end";
    const source = `nui 1
for j in range(min: 0, max: 1, step: 1) {
  line G = segment(start: (j * 20, 0), end: (j * 20 + 10, 0))
}
line H = segment(start: ${reference}, end: (10, 20))
`;
    const fixture = setup(source, `start: ${reference}`);
    const seeds = referencePickSeedReferences(fixture.request.targetProof);
    expect(fixture.target.role).toBe("geometry");
    expect(fixture.target.expectedGeometryInterface).toBe("point");
    expect(fixture.compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(fixture.evaluation.errors).toEqual([]);
    const lineId = fixture.compiled.document?.elements.find((element) => element.name === "H")?.id;
    const generatedLineId = fixture.compiled.document?.elements.find((element) => element.name === "G")?.id;
    const evaluatedLine = lineId ? fixture.evaluation.computedGeometry.get(lineId) : undefined;
    expect(evaluatedLine?.kind).toBe("line");
    if (evaluatedLine?.kind === "line") expect(evaluatedLine.start).toMatchObject({ x: 30, y: 0 });
    expect(fixture.request.targetProof.oldText).toBe(reference);
    expect(seeds).toEqual([{ base: "G", occurrenceIndex: "1", pointKey: "end" }]);
    const generatedRows = fixture.evaluation.forGroupGeneratedRows?.filter((row) =>
      row.templateElementId === generatedLineId
    ) ?? [];
    expect(generatedRows.map((row) => row.iterationIndex)).toEqual([0, 1]);
    if (!generatedLineId) throw new Error("fixture is missing the generated line template");
    const generatedStatementIndex = [...fixture.compiled.statementMap!.elementIdByStatementIndex.entries()]
      .find(([, elementId]) => elementId === generatedLineId)?.[0];
    if (generatedStatementIndex === undefined) throw new Error("fixture is missing the generated source position");
    expect(generatedStatementIndex).toBeLessThan(fixture.target.sourceAnchor.statementIndex);
    const secondRow = generatedRows.find((row) => row.iterationIndex === 1);
    expect(secondRow).toBeDefined();
    const evaluatorCandidate = referencePickCandidates({
      compiled: fixture.compiled,
      evaluation: fixture.evaluation,
      target: fixture.target
    }).find((candidate) => candidate.elementId === secondRow?.generatedElementId);
    const evaluatorEndpoint = evaluatorCandidate?.options.find((option) =>
      option.kind === "point" && option.reference.base === "G" &&
      option.reference.occurrenceIndex === 1 && option.reference.pointKey === "end"
    );
    expect(evaluatorEndpoint).toMatchObject({
      kind: "point",
      point: { x: 30, y: 0 },
      reference: { base: "G", occurrenceIndex: 1, pointKey: "end" }
    });
    const request: VscodeReferencePickStartRequest & { targetProof: NonNullable<VscodeReferencePickStartRequest["targetProof"]> } = {
      ...fixture.request,
      initialDraftReferences: seeds ?? []
    };
    const started = startSession({ source, ...fixture, request });

    expect(started.result.status).toBe("started");
    expect(started.result.targetProof).toEqual(request.targetProof);
    if (!started.session) throw new Error("session did not start for a valid fixed generated endpoint");
    const sessionCandidate = started.session.candidates.find((candidate) =>
      candidate.elementId === secondRow?.generatedElementId
    );
    const sessionEndpoint = sessionCandidate?.options.find((option) =>
      option.kind === "point" && option.reference.base === "G" &&
      option.reference.occurrenceIndex === 1 && option.reference.pointKey === "end"
    );
    expect(sessionEndpoint).toMatchObject({
      kind: "point",
      point: { x: 30, y: 0 },
      reference: { base: "G", occurrenceIndex: 1, pointKey: "end" }
    });
    if (!sessionCandidate || !sessionEndpoint || sessionEndpoint.kind !== "point") {
      throw new Error("session did not retain the exact generated endpoint candidate");
    }
    const selected = selectVscodeReferencePickCanvasDraft(
      started.session,
      referencePickHoverForCanvasOption(sessionCandidate, sessionEndpoint)
    );
    expect(selected.draft.draftReferences).toEqual([{ base: "G", occurrenceIndex: 1, pointKey: "end" }]);
    expect(confirmVscodeReferencePickCanvasSession(selected).result).toMatchObject({
      status: "confirmed",
      resultKind: "geometry",
      references: [{ base: "G", occurrenceIndex: 1, pointKey: "end" }]
    });
  });

  it("keeps a compiler-valid expression-index generated endpoint explicitly unavailable", () => {
    const reference = "G[i].end";
    const source = `nui 1
const i: number = 1
for j in range(min: 0, max: 1, step: 1) {
  line G = segment(start: (j * 20, 0), end: (j * 20 + 10, 0))
}
line H = segment(start: ${reference}, end: (10, 20))
`;
    const fixture = setup(source, `start: ${reference}`);
    const seeds = referencePickSeedReferences(fixture.request.targetProof);
    expect(fixture.compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(fixture.evaluation.errors).toEqual([]);
    const lineId = fixture.compiled.document?.elements.find((element) => element.name === "H")?.id;
    const evaluatedLine = lineId ? fixture.evaluation.computedGeometry.get(lineId) : undefined;
    expect(evaluatedLine?.kind).toBe("line");
    if (evaluatedLine?.kind === "line") expect(evaluatedLine.start).toMatchObject({ x: 30, y: 0 });
    expect(fixture.request.targetProof.oldText).toBe(reference);
    expect(seeds).toEqual([{ base: "G", occurrenceIndex: "i", pointKey: "end" }]);
    const request: VscodeReferencePickStartRequest & { targetProof: NonNullable<VscodeReferencePickStartRequest["targetProof"]> } = {
      ...fixture.request,
      initialDraftReferences: seeds ?? []
    };
    const started = startSession({ source, ...fixture, request });

    expect(started.result.status).toBe("rejected");
    expect(started.session).toBeNull();
  });

  it("does not offer a generated endpoint when its authored drawable is hidden", () => {
    const reference = "G[1].end";
    const source = `nui 1
layer HiddenLayer
for j in range(min: 0, max: 1, step: 1) {
  line G in HiddenLayer = segment(start: (j * 20, 0), end: (j * 20 + 10, 0))
}
line H = segment(start: ${reference}, end: (10, 20))
`;
    const fixture = setup(source, `start: ${reference}`);
    expect(fixture.compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(fixture.evaluation.errors).toEqual([]);
    const generatedLineId = fixture.compiled.document?.elements.find((element) => element.name === "G")?.id;
    const generatedRows = fixture.evaluation.forGroupGeneratedRows?.filter((row) =>
      row.templateElementId === generatedLineId
    ) ?? [];
    expect(generatedRows.map((row) => row.iterationIndex)).toEqual([0, 1]);
    for (const row of generatedRows) {
      expect(fixture.evaluation.effectiveVisibleElementIds?.has(row.generatedElementId)).toBe(true);
    }
    const candidates = referencePickCandidates({
      compiled: fixture.compiled,
      evaluation: fixture.evaluation,
      target: fixture.target
    });
    const layers=projectCanvasLayerPresentation({compiledDocument:fixture.compiled,elements:fixture.compiled.document!.elements,evaluation:fixture.evaluation});
    const hidden=layers.layers.find(row=>row.name==="HiddenLayer")!;
    const visible=canvasLayerVisibleElementIds(new Set(candidates.map(c=>c.elementId)),{...layers,hiddenLayerIds:new Set([hidden.id])});
    const references = candidates.filter(candidate=>visible.has(candidate.elementId)).flatMap((candidate) => candidate.options.map((option) => option.reference));
    expect(references).not.toContainEqual({ base: "G", occurrenceIndex: 1, pointKey: "end" });
    const seeds = referencePickSeedReferences(fixture.request.targetProof);
    const started = startSession({
      source,
      ...fixture,
      request: { ...fixture.request, initialDraftReferences: seeds ?? [] }
    });

    expect(started.result.status).toBe("started");
    expect(started.session).not.toBeNull();
  });

  it("rejects a future generated endpoint seed instead of selecting occurrence zero", () => {
    const reference = "G[1].end";
    const source = `nui 1
for j in range(min: 0, max: 1, step: 1) {
  line G = segment(start: (j * 20, 0), end: (j * 20 + 10, 0))
}
line H = segment(start: ${reference}, end: (10, 20))
`;
    const fixture = setup(source, `start: ${reference}`);
    expect(fixture.compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(fixture.evaluation.errors).toEqual([]);
    const candidates = referencePickCandidates({
      compiled: fixture.compiled,
      evaluation: fixture.evaluation,
      target: fixture.target
    });
    const references = candidates.flatMap((candidate) => candidate.options.map((option) => option.reference));
    expect(references).toContainEqual({ base: "G", occurrenceIndex: 0, pointKey: "end" });
    expect(references).toContainEqual({ base: "G", occurrenceIndex: 1, pointKey: "end" });
    expect(references).not.toContainEqual({ base: "G", occurrenceIndex: 2, pointKey: "end" });
    const started = startSession({
      source,
      ...fixture,
      request: {
        ...fixture.request,
        initialDraftReferences: [{ base: "G", occurrenceIndex: "2", pointKey: "end" }]
      }
    });

    expect(started.result.status).toBe("rejected");
    expect(started.session).toBeNull();
  });

  it("rejects a pinned value candidate authority after its source prefix or upstream recipe changes (#1567)", () => {
    const canvasSource = `nui 1
line L = segment(start: (0, 0), end: (100, 0))
move L(from: (0, 0), to: (10, 0))
point P = from(source: L#end)
reverse L()`;
    for (const currentSource of [
      canvasSource.replace("to: (10, 0)", "to: (20, 0)"),
      canvasSource.replace("point P = from(source: L#end)\nreverse L()", "reverse L()\npoint P = from(source: L#end)")
    ]) {
      const fixture = dualAuthorityFixture(currentSource, canvasSource, currentSource.indexOf("L#end") + 1, true, true);
      expect(startWithCanvasSnapshot(fixture).result.status).toBe("stale");
    }
  });

  it("retains pinned value picking when only the target reference is being edited (#1567)", () => {
    const canvasSource = `nui 1
line L = segment(start: (0, 0), end: (100, 0))
point P = from(source: L#end)
reverse L()`;
    const currentSource = canvasSource.replace("source: L#end", "source: ");
    const fixture = dualAuthorityFixture(currentSource, canvasSource, currentSource.indexOf("source: ") + "source: ".length, true, true);
    const started = startWithCanvasSnapshot(fixture);
    expect(started.result.status).toBe("started");
    expect(started.session?.candidates.flatMap(candidate => candidate.options))
      .toContainEqual(expect.objectContaining({ reference: { base: "L", pointKey: "end" }, point: expect.objectContaining({ x: 100, y: 0 }) }));
  });
  it("uses coherent Canvas candidates for zero-width numeric targets while keeping the current Source target", () => {
    const declarationSource = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line Base = segment(start: A, end: B)",
      "const X: number = "
    ].join("\n");
    const declarationCanvasSource = declarationSource.replace(
      "const X: number = ",
      "const X: number = Base#length"
    );
    const declarationPosition = declarationSource.length;
    const declaration = startWithCanvasSnapshot(
      dualAuthorityFixture(declarationSource, declarationCanvasSource, declarationPosition, false, true)
    );
    expect(declaration.result.status).toBe("started");
    if (declaration.result.status !== "started") return;
    expect(declaration.result.candidateReferences).toContainEqual({ base: "Base" });
    expect(declaration.session?.target!.sourceAnchor.sourceRevision).toBe(HOST_REVISION);

    const coordinateSource = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line Base = segment(start: A, end: B)",
      "point P = coordinate(x: 0, y: )"
    ].join("\n");
    const coordinateCanvasSource = coordinateSource.replace("y: )", "y: Base#length)");
    const coordinatePosition = coordinateSource.indexOf("y: )") + "y: ".length;
    const coordinate = startWithCanvasSnapshot(
      dualAuthorityFixture(coordinateSource, coordinateCanvasSource, coordinatePosition, false, true)
    );
    expect(coordinate.result.status).toBe("started");
    if (coordinate.result.status !== "started") return;
    expect(coordinate.result.candidateReferences).toContainEqual({ base: "Base" });
    expect(coordinate.session?.target!.sourceAnchor.sourceRevision).toBe(HOST_REVISION);
  });

  it("restores an existing numeric property selection into the shared Pick draft", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line Base = segment(start: A, end: B)",
      "point P = offset(from: A, dx: Base#length, dy: 0)"
    ].join("\n");
    const host = setup(source, "Base#length", compileStaged(source));
    const started = startSession({
      source,
      ...host,
      request: {
        ...host.request,
        initialNumericPropertyDraft: { reference: { base: "Base" }, property: "length" }
      }
    });

    expect(started.result.status).toBe("started");
    if (started.result.status !== "started" || !started.session) return;
    expect(started.session.draft.numericProperty).toMatchObject({
      stage: "draft",
      selectedGeometry: { reference: { base: "Base" } },
      draft: { reference: { base: "Base" }, property: "length" }
    });
  });

  it("preserves strict and broad Module candidate semantics from the pinned Canvas snapshot", () => {
    const currentSource = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 20, y: 0)",
      "line Straight = segment(start: A, end: B)",
      "curve Curve = bezier(start: A, end: B, startAngle: 0, startLength: 5, endAngle: 180, endLength: 5)",
      "module M(straight: line, broad: path) {",
      "}",
      "instance X = M(straight: Straight, broad: )"
    ].join("\n");
    const canvasSource = currentSource.replace("broad: )", "broad: Curve)");
    const position = currentSource.lastIndexOf("broad:") + "broad:".length;
    const started = startWithCanvasSnapshot(
      dualAuthorityFixture(currentSource, canvasSource, position)
    );

    expect(started.result.status).toBe("started");
    if (started.result.status !== "started") return;
    expect(started.result.candidateReferences).toEqual(
      expect.arrayContaining([{ base: "Straight" }, { base: "Curve" }])
    );
    expect(started.result.candidateReferences).not.toContainEqual({ base: "A" });
  });

  it("fails closed when the Canvas snapshot cannot be reconciled or is stale", () => {
    const currentSource = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line Base = segment(start: A, end: B)",
      "const X: number = "
    ].join("\n");
    const currentPosition = currentSource.length;
    const missingTargetCanvasSource = currentSource.slice(0, currentSource.lastIndexOf("\n"));
    const unmappable = startWithCanvasSnapshot(
      dualAuthorityFixture(currentSource, missingTargetCanvasSource, currentPosition, false, true)
    );
    expect(unmappable.session).toBeNull();
    expect(unmappable.result.status).toBe("stale");

    const candidateSource = currentSource.replace(
      "const X: number = ",
      "const X: number = Base#length"
    );
    const staleFixture = dualAuthorityFixture(currentSource, candidateSource, currentPosition, false, true);
    const staleSnapshot = {
      ...staleFixture.canvasSnapshot,
      source: {
        ...staleFixture.canvasSnapshot.source,
        sourceRevision: CANVAS_REVISION + 1
      }
    };
    const stale = startVscodeReferencePickCanvasSession({
      request: staleFixture.request,
      authoritativeDocumentUri: DOCUMENT_URI,
      authoritativeDocumentVersion: DOCUMENT_VERSION,
      source: {
        normalizedSource: staleFixture.currentSource,
        sourceRevision: HOST_REVISION
      },
      compiled: staleFixture.currentCompiled,
      evaluation: staleFixture.canvasEvaluation,
      evaluationIsCurrent: false,
      candidateSnapshot: staleSnapshot
    });
    expect(stale.session).toBeNull();
    expect(stale.result.status).toBe("stale");
  });

  it("accepts an appended incomplete Source target using only the reconciled Canvas namespace as candidate authority", () => {
    const canvasSource = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line Base = segment(start: A, end: B)"
    ].join("\n");
    const currentSource = `${canvasSource}\npoint New = offset(from: A, dx: 0, dy: )`;
    const position = currentSource.indexOf("dy: )") + "dy: ".length;
    const started = startWithCanvasSnapshot(
      dualAuthorityFixture(currentSource, canvasSource, position)
    );

    expect(started.result.status).toBe("started");
    expect(started.session?.target!.sourceAnchor.sourceRevision).toBe(HOST_REVISION);
    if (started.result.status !== "started") return;
    expect(started.result.candidateReferences).toContainEqual({ base: "Base" });
  });

  it.each(["edge (index: )", "extend (to: )", "move (from: , to: )", "mirrorMove (axis1: , axis2: )", "reverse ()"])(
    "starts an appended transformation template against the coherent Canvas: %s", (header) => {
      const canvasSource = "nui 1\nline A = segment(start: (0, 0), end: (10, 0))\nline B = segment(start: (10, -10), end: (10, 10))";
      const currentSource = `${canvasSource}\n${header}`;
      const position = canvasSource.length + 1 + header.indexOf("(");
      const started = startWithCanvasSnapshot(dualAuthorityFixture(currentSource, canvasSource, position));
      expect(started.result.status).toBe("started");
      expect(started.session?.target!.syntax).toBe("transformationTarget");
      if (started.result.status !== "started") return;
      expect(started.result.candidateReferences).toContainEqual(header.startsWith("edge") || header.startsWith("extend")
        ? { base: "A", pointKey: "end" } : { base: "A" });
    }
  );

  const middleTransformationFixture = (header = "reverse ()", before = "") => {
    const canvasSource = [
      "nui 1",
      "line A = segment(start: (0, 0), end: (10, 0))",
      "line B = segment(start: (10, 0), end: (20, 0))"
    ].join("\n");
    const currentSource = canvasSource.replace("line B =", `${before}${header}\nline B =`);
    const position = currentSource.indexOf(header) + (header.includes(", ]") ? header.indexOf("]") : header.indexOf("("));
    return dualAuthorityFixture(currentSource, canvasSource, position, true);
  };

  it.each(["edge (index: )", "extend (to: )", "move (from: , to: )", "mirrorMove (axis1: , axis2: )", "reverse ()", "reverse  ()", "move [A, ](from: , to: )"])(
    "starts a middle transformation template using reconciled Canvas candidates: %s", (header) => {
      const fixture = middleTransformationFixture(header);
      expect(fixture.currentCompiled.statementMap?.statementIdByStatementIndex?.get(3))
        .toBe(fixture.canvasSnapshot.compiled.statementMap?.statementIdByStatementIndex?.get(2));
      const started = startWithCanvasSnapshot(fixture);

      expect(started.result.status).toBe("started");
      expect(started.session?.target!.sourceAnchor).toMatchObject({ sourceRevision: HOST_REVISION, statementIndex: 2 });
      expect(started.session?.target!.syntax).toBe("transformationTarget");
      if (started.result.status !== "started") return;
      const endpoint = header.startsWith("edge") || header.startsWith("extend");
      expect(started.result.candidateReferences).toContainEqual(endpoint
        ? { base: "A", pointKey: "end" } : { base: "A" });
      expect(started.result.candidateReferences.some((reference) => reference.base === "B")).toBe(false);
    }
  );

  it("preserves the inserted target's lexical scope at a Canvas index occupied by the closing brace", () => {
    const canvasSource = [
      "nui 1",
      "namespace G {",
      "  line A = segment(start: (0, 0), end: (10, 0))",
      "}",
      "line B = segment(start: (10, 0), end: (20, 0))"
    ].join("\n");
    const currentSource = canvasSource.replace("\n}", "\n  reverse ()\n}");
    const fixture = dualAuthorityFixture(currentSource, canvasSource, currentSource.indexOf("reverse (") + "reverse ".length, true);
    const started = startWithCanvasSnapshot(fixture);
    expect(started.result.status).toBe("started");
    if (started.result.status !== "started") return;
    expect(started.result.candidateReferences).toContainEqual({ base: "A" });
    expect(started.result.candidateReferences.some((reference) => reference.base === "B")).toBe(false);
    expect(started.session?.target!.sourceAnchor.scopeId).toMatch(/^namespace:/);

    const namespace = fixture.canvasSnapshot.compiled.sourceLexicalNamespace!;
    const scopeOfStatement = new Map(namespace.scopeIndex.scopeOfStatement);
    scopeOfStatement.set(2, "root");
    const mismatchedScope = {
      ...fixture,
      canvasSnapshot: {
        ...fixture.canvasSnapshot,
        compiled: {
          ...fixture.canvasSnapshot.compiled,
          sourceLexicalNamespace: { ...namespace, scopeIndex: { ...namespace.scopeIndex, scopeOfStatement } }
        }
      }
    };
    expect(startWithCanvasSnapshot(mismatchedScope).result.status).toBe("stale");
  });

  it("retains current Source proof for middle insertion confirmation, cancellation and revision guards", () => {
    const fixture = middleTransformationFixture();
    const started = startWithCanvasSnapshot(fixture);
    if (!started.session || started.result.status !== "started") throw new Error("session did not start");
    expect(cancelVscodeReferencePickCanvasSession(started.session).result.status).toBe("canceled");
    expect(fixture.currentSource).toContain("reverse ()\nline B");
    const candidate = started.session.candidates.find((entry) => entry.options.some((option) => option.reference.base === "A"))!;
    const option = candidate.options.find((entry) => entry.reference.base === "A")!;
    const selected = selectVscodeReferencePickCanvasDraft(started.session, referencePickHoverForCanvasOption(candidate, option));
    const confirmed = confirmVscodeReferencePickCanvasSession(selected);
    if (confirmed.result?.resultKind !== "geometry") throw new Error("geometry result missing");
    expect(confirmed.result.references).toEqual([{ base: "A" }]);
    const editInput = {
      source: { normalizedSource: fixture.currentSource, sourceRevision: HOST_REVISION },
      compiled: fixture.currentCompiled,
      normalizedSourceOffset: fixture.request.normalizedSourceOffset,
      targetProof: confirmed.result.targetProof,
      references: confirmed.result.references,
      allowedCandidateReferences: started.result.candidateReferences
    };
    const plan = planVscodeReferencePickSourceEdit(editInput)!;
    expect(plan).not.toBeNull();
    expect(fixture.currentSource.slice(0, plan.range.from) + plan.replacement + fixture.currentSource.slice(plan.range.to))
      .toBe(fixture.currentSource.replace("reverse ()", "reverse A()"));
    expect(planVscodeReferencePickSourceEdit({ ...editInput, source: { ...editInput.source, sourceRevision: HOST_REVISION + 1 } })).toBeNull();
    expect(startWithCanvasSnapshot({ ...fixture, request: { ...fixture.request, documentVersion: DOCUMENT_VERSION - 1 } }).result.status).toBe("stale");
  });

  it("continues to reanchor an edit to an existing transformation by its reconciled identity", () => {
    const canvasSource = [
      "nui 1",
      "line A = segment(start: (0, 0), end: (10, 0))",
      "reverse A()",
      "line B = segment(start: (10, 0), end: (20, 0))"
    ].join("\n");
    const currentSource = canvasSource.replace("reverse A()", "reverse  ()");
    const fixture = dualAuthorityFixture(currentSource, canvasSource, currentSource.indexOf("reverse  ()") + "reverse ".length, true);
    expect(fixture.currentCompiled.statementMap?.statementIdByStatementIndex?.get(2))
      .toBe(fixture.canvasSnapshot.compiled.statementMap?.statementIdByStatementIndex?.get(2));
    const started = startWithCanvasSnapshot(fixture);
    expect(started.result.status).toBe("started");
    if (started.result.status !== "started") return;
    expect(started.result.candidateReferences).toContainEqual({ base: "A" });
    expect(started.result.candidateReferences.some((reference) => reference.base === "B")).toBe(false);
  });

  it("rejects changed or mismatched existing statements around a middle insertion", () => {
    for (const index of [1, 2]) {
      const fixture = middleTransformationFixture();
      for (const update of [
        (ids: Map<number, string>) => { ids.delete(index); },
        (ids: Map<number, string>) => { ids.set(index, "wrong-identity"); },
        (ids: Map<number, string>) => { ids.set(index, ids.get(index === 1 ? 2 : 1)!); }
      ]) {
        const rejected = startWithCanvasSnapshot(withCanvasStatementIds(fixture, update));
        expect(rejected.result.status).toBe("stale");
        expect(rejected.session).toBeNull();
      }
    }

    for (const name of ["A", "B"]) {
      const fixture = middleTransformationFixture();
      const currentSource = fixture.currentSource.replace(`line ${name} = segment(start: (`, `line ${name} = segment(start: (1 + `);
      const changed = dualAuthorityFixture(currentSource, fixture.canvasSnapshot.source.normalizedSource,
        currentSource.indexOf("reverse (") + "reverse ".length, true);
      expect(startWithCanvasSnapshot(changed).result.status).toBe("stale");
    }
  });

  it("rejects ambiguous middle insertions and stale Canvas revisions", () => {
    const multiple = middleTransformationFixture("reverse ()", "reverse A()\n");
    expect(startWithCanvasSnapshot(multiple).result.status).toBe("stale");

    const fixture = middleTransformationFixture();
    fixture.canvasSnapshot.source = { ...fixture.canvasSnapshot.source, sourceRevision: CANVAS_REVISION + 1 };
    expect(startWithCanvasSnapshot(fixture).result.status).toBe("stale");
  });

  it("keeps the production identity fixture ID-less for the nui 1 version statement", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "line Base = segment(start: A, end: (10, 0))"
    ].join("\n");
    const compiled = compile(source, HOST_REVISION, "production-pick");
    const statementIds = compiled.statementMap?.statementIdByStatementIndex;

    expect(statementIds?.get(0)).toBeUndefined();
    expect(statementIds?.get(1)).toBeDefined();
    expect(statementIds?.get(2)).toBeDefined();
    expect([...statementIds?.keys() ?? []]).not.toContain(0);
  });

  it("starts warm-pinned geometry-list picking with a production-style ID-less version prefix", () => {
    const canvasSource = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line Base = segment(start: A, end: B)",
      "line Existing = offset(sources: [Base], distance: 1, side: @right, closed: false, suppressTrimWarnings: false)"
    ].join("\n");
    const currentSource = [
      canvasSource,
      "line New = offset(",
      "  sources: ",
      "  distance: ",
      ")"
    ].join("\n");
    const position = currentSource.indexOf("sources: ") + "sources: ".length;
    const started = startWithCanvasSnapshot(
      dualAuthorityFixture(currentSource, canvasSource, position)
    );

    expect(started.result.status).toBe("started");
    if (started.result.status !== "started") return;
    expect(started.result.candidateReferences).toContainEqual({ base: "Base" });
  });

  it("starts warm-pinned numeric picking for the production Copy Line scale hole", () => {
    const canvasSource = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line Base = segment(start: A, end: B)",
      "transformCopy Copies_Copy(startPoint: A, endPoint: B, scale: 1, angleDeg: 0, parts: [Copy: Base])"
    ].join("\n");
    const currentSource = [
      canvasSource,
      "transformCopy New(",
      "  startPoint: ",
      "  endPoint: ",
      "  scale: ",
      "  angleDeg: ",
      "  parts: [part: ],",
      ")"
    ].join("\n");
    const position = currentSource.lastIndexOf("scale: ") + "scale: ".length;
    const fixture = dualAuthorityFixture(currentSource, canvasSource, position);
    expect(fixture.request.targetProof).toMatchObject({ role: "numericPropertyBase" });
    const started = startWithCanvasSnapshot(fixture);

    expect(started.result.status).toBe("started");
    if (started.result.status !== "started") return;
    expect(started.result.numericCandidates).toEqual(
      expect.arrayContaining([{
        reference: { base: "Base" },
        properties: expect.arrayContaining(["length"])
      }])
    );
  });

  it("keeps one-sided and different shared-prefix identities stale", () => {
    const canvasSource = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "line Base = segment(start: A, end: (10, 0))"
    ].join("\n");
    const currentSource = `${canvasSource}\npoint New = offset(from: A, dx: 0, dy: )`;
    const position = currentSource.indexOf("dy: ") + "dy: ".length;
    const fixture = dualAuthorityFixture(currentSource, canvasSource, position);
    const pointIndex = 1;

    const oneSided = startWithCanvasSnapshot(withCanvasStatementIds(fixture, (ids) => {
      ids.delete(pointIndex);
    }));
    expect(oneSided.session).toBeNull();
    expect(oneSided.result.status).toBe("stale");

    const different = startWithCanvasSnapshot(withCanvasStatementIds(fixture, (ids) => {
      ids.set(pointIndex, "different-reconciler-identity");
    }));
    expect(different.session).toBeNull();
    expect(different.result.status).toBe("stale");
  });

  it("keeps a changed ID-less prefix statement stale despite matching statement shape", () => {
    const currentSource = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "line Base = segment(start: A, end: (10, 0))",
      "point New = offset(from: A, dx: 0, dy: )"
    ].join("\n");
    const canvasSource = [
      "nui 01",
      "point A = coordinate(x: 0, y: 0)",
      "line Base = segment(start: A, end: (10, 0))"
    ].join("\n");
    const position = currentSource.indexOf("dy: ") + "dy: ".length;
    const changedPrefix = startWithCanvasSnapshot(
      dualAuthorityFixture(currentSource, canvasSource, position)
    );

    expect(changedPrefix.session).toBeNull();
    expect(changedPrefix.result.status).toBe("stale");
  });

  it("fails closed when an ID-less source continuity range is invalid", () => {
    const canvasSource = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "line Base = segment(start: A, end: (10, 0))"
    ].join("\n");
    const currentSource = `${canvasSource}\npoint New = offset(from: A, dx: 0, dy: )`;
    const position = currentSource.indexOf("dy: ") + "dy: ".length;
    const fixture = dualAuthorityFixture(currentSource, canvasSource, position);
    const currentVersion = fixture.currentCompiled.statements[0];
    if (!currentVersion) throw new Error("version statement missing");
    const invalidRange = {
      ...fixture,
      currentCompiled: {
        ...fixture.currentCompiled,
        statements: fixture.currentCompiled.statements.map((statement, index) =>
          index === 0
            ? { ...statement, documentRange: { ...statement.documentRange, from: -1 } }
            : statement
        )
      }
    };

    const started = startWithCanvasSnapshot(invalidRange);
    expect(started.session).toBeNull();
    expect(started.result.status).toBe("stale");
  });

  it("matches document/version proof across independent Host and Webview compiler sessions", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line Straight = segment(start: A, end: B)",
      "curve Curve = bezier(start: A, end: B, startAngle: 0, startLength: 5, endAngle: 180, endLength: 5)",
      "module M(straight: line) {",
      "}",
      "instance X = M(straight: Straight)"
    ].join("\n");
    const host = setup(source, "straight: Straight");
    const canvasCompiled = compile(source, CANVAS_REVISION, "canvas-pick");
    const canvasEvaluation = evaluate(canvasCompiled);
    const started = startSession({
      source,
      ...host,
      compiled: canvasCompiled,
      evaluation: canvasEvaluation,
      sourceRevision: CANVAS_REVISION
    });

    expect(started.session).not.toBeNull();
    expect(started.result.status).toBe("started");
    if (started.result.status === "started") {
      expect(started.result.candidateReferences).toContainEqual({ base: "Straight" });
      expect(started.result.candidateReferences).not.toContainEqual({ base: "Curve" });
    }

    expect(startSession({
      source,
      ...host,
      compiled: canvasCompiled,
      evaluation: canvasEvaluation,
      sourceRevision: CANVAS_REVISION,
      authoritativeDocumentVersion: DOCUMENT_VERSION + 1
    }).result.status).toBe("stale");
    expect(startSession({
      source,
      ...host,
      compiled: canvasCompiled,
      evaluation: canvasEvaluation,
      sourceRevision: CANVAS_REVISION,
      authoritativeDocumentUri: "file:///other.nui"
    }).result.status).toBe("stale");

    const staleProof = startSession({
      source,
      ...host,
      compiled: canvasCompiled,
      evaluation: canvasEvaluation,
      sourceRevision: CANVAS_REVISION,
      request: {
        ...host.request,
        targetProof: { ...host.request.targetProof, oldText: "Other" }
      }
    });
    expect(staleProof.session).toBeNull();
    expect(staleProof.result.status).toBe("stale");
  });

  it("revalidates restored draft references against the current candidates", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line Straight = segment(start: A, end: B)",
      "module M(straight: line) {",
      "}",
      "instance X = M(straight: Straight)"
    ].join("\n");
    const host = setup(source, "straight: Straight");
    const canvasCompiled = compile(source, CANVAS_REVISION, "canvas-restore");
    const canvasEvaluation = evaluate(canvasCompiled);
    const restored = startSession({
      source,
      ...host,
      compiled: canvasCompiled,
      evaluation: canvasEvaluation,
      sourceRevision: CANVAS_REVISION,
      request: {
        ...host.request,
        requestId: host.request.requestId + 1,
        initialDraftReferences: [{ base: "Straight" }]
      }
    });

    expect(restored.result.status).toBe("started");
    expect(restored.session?.draft.draftReferences).toEqual([{ base: "Straight" }]);

    const missing = startSession({
      source,
      ...host,
      compiled: canvasCompiled,
      evaluation: canvasEvaluation,
      sourceRevision: CANVAS_REVISION,
      request: {
        ...host.request,
        requestId: host.request.requestId + 2,
        initialDraftReferences: [{ base: "Missing" }]
      }
    });
    expect(missing.session).toBeNull();
    expect(missing.result.status).toBe("rejected");
  });

  it("seeds a multiple draft, toggles candidates, and confirms without mutating Source", () => {
    const source = [
      "nui 1",
      "line A = segment(start: (0, 0), end: (10, 0))",
      "line B = segment(start: (0, 10), end: (10, 10))",
      "line C = segment(start: (0, 20), end: (10, 20))",
      "line Seam = offset(sources: [A, B], distance: 1, side: @left, closed: false, suppressTrimWarnings: false)"
    ].join("\n");
    const setupResult = setup(source, "[A, B]");
    const started = startSession({ source, ...setupResult });
    if (!started.session) throw new Error("session did not start");
    expect(started.session.draft.draftReferences).toEqual([{ base: "A" }, { base: "B" }]);

    const optionFor = (base: string) => {
      for (const candidate of started.session!.candidates) {
        const option = candidate.options.find((entry) => entry.reference.base === base);
        if (option) return { candidate, option };
      }
      throw new Error(`missing candidate: ${base}`);
    };
    const c = optionFor("C");
    let session = selectVscodeReferencePickCanvasDraft(
      started.session,
      referencePickHoverForCanvasOption(c.candidate, c.option)
    );
    const b = optionFor("B");
    session = selectVscodeReferencePickCanvasDraft(
      session,
      referencePickHoverForCanvasOption(b.candidate, b.option)
    );
    const confirmed = confirmVscodeReferencePickCanvasSession(session);

    expect(source).toContain("sources: [A, B]");
    if (confirmed.result?.resultKind !== "geometry") throw new Error("geometry result missing");
    expect(confirmed.result.references).toEqual([{ base: "A" }, { base: "C" }]);
  });

  it("projects ordered draft controls and confirms the exact retained reference order", () => {
    const source = [
      "nui 1",
      "line A = segment(start: (0, 0), end: (10, 0))",
      "line B = segment(start: (0, 10), end: (10, 10))",
      "line C = segment(start: (0, 20), end: (10, 20))",
      "line Seam = offset(sources: [A, B], distance: 1, side: @left, closed: false, suppressTrimWarnings: false)"
    ].join("\n");
    const setupResult = setup(source, "[A, B]");
    const started = startSession({ source, ...setupResult });
    if (!started.session) throw new Error("session did not start");

    let session = selectVscodeReferencePickCanvasDraft(
      started.session,
      referencePickHoverForCanvasOption(
        started.session.candidates.find((candidate) => candidate.options.some((option) => option.reference.base === "C"))!,
        started.session.candidates.flatMap((candidate) => candidate.options).find((option) => option.reference.base === "C")!
      )
    );
    session = moveVscodeReferencePickCanvasDraft(session, '["C",null]', 0);
    session = removeVscodeReferencePickCanvasDraft(session, '["A",null]');

    expect(session.draft.draftReferences).toEqual([{ base: "C" }, { base: "B" }]);
    const confirmed = confirmVscodeReferencePickCanvasSession(session);
    expect(confirmed.result).toMatchObject({
      status: "confirmed",
      resultKind: "geometry",
      references: [{ base: "C" }, { base: "B" }]
    });
  });

  it("moves from numeric geometry selection to a property chooser and explicit confirmation", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line Base = segment(start: A, end: B)",
      "point P = offset(from: A, dx: 20, dy: 0)"
    ].join("\n");
    const setupResult = setup(source, "20");
    const started = startSession({ source, ...setupResult });
    if (!started.session || started.result.status !== "started") throw new Error("session did not start");
    expect(started.result.numericCandidates).toContainEqual({
      reference: { base: "Base" },
      properties: expect.arrayContaining([
        "length",
        "startAngleDeg",
        "endAngleDeg",
        "startPoint.x",
        "startPoint.y",
        "endPoint.x",
        "endPoint.y"
      ])
    });

    const candidate = started.session.candidates.find(c => c.options.some(o => o.reference.base === "Base"));
    const option = candidate?.options.find((entry) => entry.kind === "numericProperty");
    if (!candidate || !option || option.kind !== "numericProperty") throw new Error("numeric candidate missing");
    let session = selectVscodeReferencePickCanvasDraft(
      started.session,
      referencePickHoverForCanvasOption(candidate, option)
    );
    expect(session.draft.numericProperty?.stage).toBe("propertySelection");
    expect(confirmVscodeReferencePickCanvasSession(session).result).toBeNull();

    session = selectVscodeReferencePickCanvasNumericProperty(session, "length");
    const confirmed = confirmVscodeReferencePickCanvasSession(session);
    expect(confirmed.result).toMatchObject({
      status: "confirmed",
      resultKind: "numericProperty",
      reference: { base: "Base" },
      property: "length"
    });
  });

  it("keeps numeric options with one canonical base reference exact across selection", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 20, y: 0)",
      "line Base = segment(start: A, end: B)",
      "point P = offset(from: A, dx: Base#length, dy: 0)"
    ].join("\n");
    const setupResult = setup(source, "Base#length", compileStaged(source));
    const started = startSession({ source, ...setupResult });
    if (!started.session) throw new Error("session did not start");
    const candidate = started.session.candidates.find((item) => item.options.some((option) =>
      option.kind === "numericProperty" && option.reference.base === "Base"
    ));
    if (!candidate) throw new Error("numeric candidate missing");
    const startOption = candidate.options.find((option) =>
      option.kind === "numericProperty" &&
      option.subgeometry.kind === "point" &&
      option.subgeometry.anchor.pointKey === "start"
    );
    const endOption = candidate.options.find((option) =>
      option.kind === "numericProperty" &&
      option.subgeometry.kind === "point" &&
      option.subgeometry.anchor.pointKey === "end"
    );
    if (!startOption || !endOption || startOption.kind !== "numericProperty" || endOption.kind !== "numericProperty") {
      throw new Error("endpoint numeric options missing");
    }

    const selectedStart = selectVscodeReferencePickCanvasDraft(
      started.session,
      referencePickHoverForCanvasOption(candidate, startOption)
    );
    expect(selectedStart.draft.numericProperty?.properties).toEqual([
      "startPoint.x", "startPoint.y", "startAngleDeg"
    ]);
    const rejectedEndProperty = selectVscodeReferencePickCanvasNumericProperty(selectedStart, "endPoint.x");
    expect(rejectedEndProperty.draft.numericProperty?.stage).toBe("propertySelection");
    expect(rejectedEndProperty.draft.numericProperty?.draft).toBeNull();

    const selectedEnd = selectVscodeReferencePickCanvasDraft(
      selectedStart,
      referencePickHoverForCanvasOption(candidate, endOption)
    );
    expect(selectedEnd.draft.numericProperty?.properties).toEqual([
      "endPoint.x", "endPoint.y", "endAngleDeg"
    ]);
    const confirmed = confirmVscodeReferencePickCanvasSession(
      selectVscodeReferencePickCanvasNumericProperty(selectedEnd, "endPoint.x")
    );
    expect(confirmed.result).toMatchObject({
      resultKind: "numericProperty",
      reference: { base: "Base" },
      property: "endPoint.x"
    });
  });

  it("keeps every numeric geometry candidate and exposes its actual computed properties", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line Base = segment(start: A, end: B)",
      "arc Arc = arc(center: A, radius: 10, start: 0, end: 90)",
      "point P = offset(from: A, dx: Arc#radius, dy: 0)"
    ].join("\n");
    const setupResult = setup(source, "Arc#radius", compileStaged(source));
    const started = startSession({ source, ...setupResult });
    if (!started.session || started.result.status !== "started") throw new Error("session did not start");
    const base = started.result.numericCandidates?.find((candidate) => candidate.reference.base === "Base");
    const arc = started.result.numericCandidates?.find((candidate) => candidate.reference.base === "Arc");
    expect(base?.properties).toContain("length");
    expect(base?.properties).not.toContain("radius");
    expect(arc?.properties).toContain("radius");
    expect(referencePickCanvasResultMatchesSession(started.session, started.result)).toBe(true);
  });

  it("rejects numeric confirmations and allowlists with unsupported geometry-property pairs", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line Base = segment(start: A, end: B)",
      "point P = offset(from: A, dx: 20, dy: 0)"
    ].join("\n");
    const setupResult = setup(source, "20");
    const started = startSession({ source, ...setupResult });
    if (!started.session || started.result.status !== "started") throw new Error("session did not start");

    expect(referencePickCanvasResultMatchesSession(started.session, {
      ...started.result,
      numericCandidates: [{ reference: { base: "Base" }, properties: ["startHandleLength"] }]
    })).toBe(false);
    expect(referencePickCanvasResultMatchesSession(started.session, {
      type: "referencePickResult",
      requestId: setupResult.request.requestId,
      documentUri: setupResult.request.documentUri,
      documentVersion: setupResult.request.documentVersion,
      targetProof: setupResult.request.targetProof,
      status: "confirmed",
      resultKind: "numericProperty",
      reference: { base: "Base" },
      property: "startHandleLength"
    })).toBe(false);
  });

  it("retargets an existing numeric property through the property chooser", () => {
    const source = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "point B = coordinate(x: 10, y: 0)",
      "line Base = segment(start: A, end: B)",
      "arc Arc = arc(center: A, radius: 10, start: 0, end: 90)",
      "point P = offset(from: A, dx: Arc#radius, dy: 0)"
    ].join("\n");
    const setupResult = setup(source, "Arc#radius", compileStaged(source));
    const started = startSession({ source, ...setupResult });
    if (!started.session) throw new Error("session did not start");
    const base = started.session.candidates.find((candidate) => candidate.options.some((option) => option.reference.base === "Base"));
    const option = base?.options.find((entry) => entry.kind === "numericProperty");
    if (!base || !option || option.kind !== "numericProperty") throw new Error("numeric candidate missing");
    let selected = selectVscodeReferencePickCanvasDraft(
      started.session,
      referencePickHoverForCanvasOption(base, option)
    );
    expect(selected.draft.numericProperty?.stage).toBe("propertySelection");
    expect(selected.draft.numericProperty?.draft).toBeNull();
    selected = selectVscodeReferencePickCanvasNumericProperty(selected, "length");
    expect(confirmVscodeReferencePickCanvasSession(selected).result).toMatchObject({
      resultKind: "numericProperty",
      reference: { base: "Base" },
      property: "length"
    });
  });
});

it("starts target-bound Pick from a nested group right bound and commits only that Source slot", () => {
  const sourceText = `nui 1
namespace Lines {
  line Base = segment(start: (0, 0), end: (200, 0))
  point Cut40 = coordinate(x: 40, y: 0)
  point Cut100 = coordinate(x: 100, y: 0)
  extract E(
    source: Base,
    parts: [
      lower: start..Cut40,
      upper: Cut40..,
    ],
  )
  move E.upper(from: (0, 0), to: (0, 10))
  path Downstream = from(source: E.upper)
  const Branch: number = if (true) {
    1
  } else {
    2
  }
}
namespace Curves {
  line Sleeve = segment(start: (0, 20), end: (200, 20))
  namespace Details {
    point Notch = coordinate(x: 20, y: 20)
  }
}
namespace Labels {
  point LabelAnchor = coordinate(x: 10, y: -10)
}`;
  const currentCompiled = compileStaged(sourceText, HOST_REVISION, "nested-extract");
  const source = { normalizedSource: sourceText, sourceRevision: HOST_REVISION };
  const normalizedSourceOffset = sourceText.indexOf("upper: Cut40..,") + "upper: Cut40..".length;
  const target = queryDslReferencePickTarget({
    source,
    position: normalizedSourceOffset,
    semantic: { sourceText, sourceRevision: HOST_REVISION, compiled: currentCompiled }
  });
  expect(target).not.toBeNull();
  if (!target) throw new Error("nested extract target missing");
  expect(target.range).toEqual({ from: normalizedSourceOffset, to: normalizedSourceOffset });
  expect(sourceText.slice(normalizedSourceOffset - 2, normalizedSourceOffset)).toBe("..");
  const targetProof = referencePickTargetProofFor(sourceText, target);
  if (!targetProof) throw new Error("nested extract target proof missing");
  const request: VscodeReferencePickStartRequest & { targetProof: NonNullable<VscodeReferencePickStartRequest["targetProof"]> } = {
    type: "referencePickStartRequest",
    requestId: 1565,
    documentUri: DOCUMENT_URI,
    documentVersion: DOCUMENT_VERSION,
    normalizedSourceOffset,
    targetProof
  };
  const candidate = projectIncompleteReferencePickCandidate({ source, compiled: currentCompiled, request });
  expect(candidate).not.toBeNull();
  if (!candidate) throw new Error("nested extract candidate projection failed");
  const temporarySource = sourceText.slice(0, normalizedSourceOffset) + "end" + sourceText.slice(normalizedSourceOffset);
  expect(candidate.spans.sourceMap.source).toBe(temporarySource);
  expect(candidate.document).not.toBeNull();
  expect([...candidate.diagnostics, ...(candidate.bindingIssueDiagnostics ?? [])].filter(d => d.severity === "error")).toEqual([]);

  const evaluation = evaluate(candidate);
  expect(evaluation.errors).toEqual([]);
  const candidateSnapshot: VscodeReferencePickCanvasSnapshot = {
    source: { normalizedSource: temporarySource, sourceRevision: candidate.spans.sourceMap.sourceRevision },
    compiled: candidate,
    evaluation
  };
  const started = startVscodeReferencePickCanvasSession({
    request,
    authoritativeDocumentUri: DOCUMENT_URI,
    authoritativeDocumentVersion: DOCUMENT_VERSION,
    source,
    compiled: currentCompiled,
    evaluation,
    evaluationIsCurrent: false,
    candidateSnapshot
  });
  expect(started.result).toMatchObject({ status: "started", sessionMode: "target-bound" });
  if (started.result.status !== "started" || !started.session) throw new Error("nested target-bound Pick did not start");
  const names = started.session.candidates.flatMap(item => item.options.map(option => option.reference.base));
  expect(names).toContain("Cut100");
  expect(names.some(name => name.startsWith("E::"))).toBe(false);
  expect(names).not.toContain("Downstream");

  const cut100 = started.session.candidates.find(item => item.options.some(option => option.reference.base === "Cut100"))!;
  const cut100Option = cut100.options.find(option => option.reference.base === "Cut100")!;
  const hits = hitTestReferencePickPoints({
    candidates: started.session.candidates,
    screen: { x: 100, y: 0 },
    worldToScreen: point => point
  });
  expect(hits.some(hit => hit.candidateElementId === cut100.elementId)).toBe(true);

  const canceled = cancelVscodeReferencePickCanvasSession(started.session);
  expect(canceled.result.status).toBe("canceled");
  expect(sourceText).toBe(source.normalizedSource);

  const selected = selectVscodeReferencePickCanvasDraft(started.session, referencePickHoverForCanvasOption(cut100, cut100Option));
  const confirmed = confirmVscodeReferencePickCanvasSession(selected).result;
  expect(confirmed).toMatchObject({ status: "confirmed", resultKind: "geometry", references: [{ base: "Cut100" }] });
  if (!confirmed || confirmed.resultKind !== "geometry") throw new Error("Cut100 confirmation missing");
  const edit = planVscodeReferencePickSourceEdit({
    source,
    compiled: currentCompiled,
    normalizedSourceOffset,
    targetProof: confirmed.targetProof,
    references: confirmed.references,
    allowedCandidateReferences: started.result.candidateReferences
  });
  expect(edit).toEqual({
    range: { from: normalizedSourceOffset, to: normalizedSourceOffset },
    replacement: "Cut100",
    caretNormalizedOffset: normalizedSourceOffset + "Cut100".length
  });
  if (!edit) throw new Error("confirmed Source edit plan missing");
  const committed = sourceText.slice(0, edit.range.from) + edit.replacement + sourceText.slice(edit.range.to);
  expect(committed).toBe(sourceText.replace("upper: Cut40..,", "upper: Cut40..Cut100,"));
  expect(committed).toContain("lower: start..Cut40,");
  expect(committed).toContain("move E.upper(from: (0, 0), to: (0, 10))");
  expect(committed).toContain("path Downstream = from(source: E.upper)");

  const undone = committed.slice(0, edit.range.from) + committed.slice(edit.range.from + edit.replacement.length);
  expect(undone).toBe(sourceText);
  const redone = undone.slice(0, edit.range.from) + edit.replacement + undone.slice(edit.range.to);
  expect(redone).toBe(committed);
});

it("#1897 rejects a retired prefix snapshot even for an otherwise valid target", () => {
  const text = "nui 1\npoint A = coordinate(x: 0, y: 0)\npoint P = offset(from: A, dx: 0, dy: 0)";
  const { compiled, evaluation, request } = setup(text, "from: A");
  const source = { normalizedSource: text, sourceRevision: HOST_REVISION };
  const start = startVscodeReferencePickCanvasSession({ request, source, compiled, evaluation,
    authoritativeDocumentUri: DOCUMENT_URI, authoritativeDocumentVersion: DOCUMENT_VERSION,
    evaluationIsCurrent: true, candidateSnapshot: { source, compiled, evaluation, browseOnly: true } });
  expect(start.session).toBeNull();
  expect(start.result.status).toBe("rejected");
});

it("#1897 result validation rejects legacy edit, clipboard and Browse receipts", () => {
  const text = "nui 1\npoint A = coordinate(x: 0, y: 0)\npoint P = offset(from: A, dx: 0, dy: 0)";
  const active = startSession({ source: text, ...setup(text, "from: A") });
  if (!active.session || active.result.status !== "started") throw Error("Expected valid target session");
  expect(referencePickCanvasResultMatchesSession(active.session, active.result)).toBe(true);
  expect(referencePickCanvasResultMatchesSession(active.session, { ...active.result, status: "copy", reference: { base: "A" } })).toBe(false);
  expect(referencePickCanvasResultMatchesSession(active.session, { ...active.result, status: "explicit-edit", reference: { base: "A" } })).toBe(false);
  expect(referencePickCanvasResultMatchesSession(active.session, { ...active.result, sessionMode: "browse" })).toBe(false);
  expect(referencePickCanvasResultMatchesSession(active.session, { ...active.result, browseReferences: [] })).toBe(false);
});

it.each(['no target', 'incomplete offset', 'extract source', 'extract left', 'multiple holes', 'unrelated diagnostic'])("#1897 rejects legacy targetless requests with %s even with coherent pinned Canvas", kind => {
  const canvasText = 'nui 1\npoint A = coordinate(x: 10, y: 20)\nline L = segment(start: (0,0), end: (50,0))';
  const canvasCompiled = compile(canvasText);
  const suffix = ({ 'no target': '', 'incomplete offset': '\npoint P = offset(from: , dx: , dy: )', 'extract source': '\nextract E(source: , parts: [a: start..end])', 'extract left': '\nextract E(source: L, parts: [a: ..end])', 'multiple holes': '\nextract E(source: , parts: [a: .., b: ..])', 'unrelated diagnostic': '\nconst bad: number = !' } as Record<string, string>)[kind]!;
  const text = canvasText + suffix;
  const compiled = compile(text, HOST_REVISION + 1, 'current', canvasCompiled);
  const result = startVscodeReferencePickCanvasSession({ request: { type: 'referencePickStartRequest', requestId: 1590, documentUri: DOCUMENT_URI, documentVersion: DOCUMENT_VERSION, normalizedSourceOffset: 0, mode: 'browse', targetProof: null }, authoritativeDocumentUri: DOCUMENT_URI, authoritativeDocumentVersion: DOCUMENT_VERSION, source: { normalizedSource: text, sourceRevision: HOST_REVISION + 1 }, compiled, evaluation: evaluate(canvasCompiled), evaluationIsCurrent: false, candidateSnapshot: { source: { normalizedSource: canvasText, sourceRevision: HOST_REVISION }, compiled: canvasCompiled, evaluation: evaluate(canvasCompiled) } });
  expect(result.result).toMatchObject({ status: "rejected" });
  expect(result.session).toBeNull();
  expect(compiled.spans.sourceMap.source).toBe(text);
});

it.each([['x', false], ['y', false], ['y', true]] as const)("picks actual point#%s and preserves one operand (nested=%s)", (property, nested) => {
  const points = 'point tip = coordinate(x: 10, y: 20)\npoint other = coordinate(x: 40, y: 50)';
  const source = nested
    ? `nui 1\nrecord seamSize(box: number)\nconst S: seamSize = seamSize(box: 6.3)\nnamespace ear {\n${points}\nnamespace box {\nconst bottom_y: number = tip#${property} - S.box\n}\n}`
    : `nui 1\n${points}\nconst bottom_y: number = tip#${property} - 6.3`;
  const input = setup(source, `tip#${property}`, compileStaged(source));
  expect(input.compiled.diagnostics.filter(d => d.severity === 'error')).toEqual([]);
  expect(input.evaluation.errors).toEqual([]);
  const started = startSession({ source, ...input, request: { ...input.request, initialNumericPropertyDraft: { reference: { base: 'tip' }, property } } });
  expect(started.session?.draft.numericProperty).toMatchObject({ stage: 'draft', draft: { reference: { base: 'tip' }, property } });
  const candidate = started.session!.candidates.find(c => c.options.some(o => o.kind === 'numericProperty' && o.reference.base === 'other'))!;
  const option = candidate.options.find(o => o.kind === 'numericProperty')!;
  expect(option).toMatchObject({ properties: ['x', 'y'], point: { x: 40, y: 50 }, subgeometry: { kind: 'body' } });
  const hits = hitTestReferencePickPoints({ candidates: started.session!.candidates, screen: { x: 40, y: 50 }, worldToScreen: p => p });
  expect(hits.some(h => h.candidateElementId === candidate.elementId && h.option.kind === 'numericProperty')).toBe(true);
  let selected = selectVscodeReferencePickCanvasDraft(started.session!, referencePickHoverForCanvasOption(candidate, option));
  selected = selectVscodeReferencePickCanvasNumericProperty(selected, property);
  const confirmed = confirmVscodeReferencePickCanvasSession(selected).result!;
  expect(confirmed).toMatchObject({ status: 'confirmed', resultKind: 'numericProperty', reference: { base: 'other' }, property });
  if (confirmed.resultKind !== 'numericProperty' || started.result.status !== 'started') throw new Error('numeric result missing');
  const plan = planVscodeReferencePickSourceEdit({ source: { normalizedSource: source, sourceRevision: HOST_REVISION }, compiled: input.compiled, normalizedSourceOffset: input.request.normalizedSourceOffset, targetProof: input.request.targetProof, references: [], allowedCandidateReferences: started.result.candidateReferences, allowedNumericCandidates: started.result.numericCandidates, numericProperty: { reference: confirmed.reference, property: confirmed.property },requiresGraphDraftValidation:true })!;
  expect(source.slice(0, plan.range.from) + plan.replacement + source.slice(plan.range.to)).toBe(source.replace(`tip#${property}`, `other#${property}`));
});

it("#1760 confirms a bound endpoint with the normal Canvas Pick session and guarded Source edit", () => {
  const source = pickExample
    .replace("first.start", "first#start")
    .replace("first.length", "first#length")
    .replace("Sample::BC", "Sample.BC");
  const fixture = setup(source, "from: first#start", compileStaged(source));
  const started = startSession({ ...fixture, source });
  if (started.result.status !== "started" || !started.session) throw new Error("reference pick did not start");
  const trial = fixture.compiled.document!.elements.find(element => element.name === "Trial")!;
  const candidate = started.session.candidates.find(item => item.elementId === trial.id);
  const option = candidate?.options.find(item => item.kind === "point" && item.reference.base === "second" && item.reference.pointKey === "end");
  if (!candidate || !option) throw new Error("missing second#end");
  const selected = selectVscodeReferencePickCanvasDraft(started.session, referencePickHoverForCanvasOption(candidate, option));
  const result = confirmVscodeReferencePickCanvasSession(selected).result;
  if (result?.resultKind !== "geometry") throw new Error("missing confirmed endpoint");
  const edit = planVscodeReferencePickSourceEdit({
    source: { normalizedSource: source, sourceRevision: HOST_REVISION },
    compiled: fixture.compiled,
    normalizedSourceOffset: fixture.request.normalizedSourceOffset,
    targetProof: fixture.request.targetProof,
    references: result.references,
    allowedCandidateReferences: started.result.candidateReferences
  });
  expect(edit?.replacement).toBe("second#end");
  expect(source.slice(edit!.range.from, edit!.range.to)).toBe("first#start");
  const revised = source.slice(0, edit!.range.from) + edit!.replacement + source.slice(edit!.range.to);
  const compiled = compileStaged(revised);
  expect(compiled.diagnostics).toEqual([]);
  const evaluation = evaluate(compiled);
  expect(evaluation.errors).toEqual([]);
  const edges = compiled.document!.elements.filter(element => element.name === "Edge");
  expect(edges.map(edge => evaluation.computedGeometry.get(edge.id))).toEqual([
    expect.objectContaining({ x: 21, y: 2 }), expect.objectContaining({ x: 21, y: 2 })
  ]);
  expect(cancelVscodeReferencePickCanvasSession(started.session).result.status).toBe("canceled");
});

describe("#1772 exact ordinary point identity under a shadow", () => {
  const fixture = (operation: "segment" | "transformCopy", shadow = true) => {
    const fragment = operation === "segment" ? "start: A" : "startPoint: A";
    const text = `nui 1
namespace Ear {
  namespace Detail {
    point Mark = coordinate(x: 12, y: 4)
  }
  point Notch = coordinate(x: 10, y: 0)
}
point A = coordinate(x: 0, y: 20)
point B = coordinate(x: 30, y: 20)
line Base = segment(start: (0, 20), end: (30, 20))
namespace Face {
  point Notch = coordinate(x: 8, y: 20)
  ${operation === "segment"
    ? `line ${shadow ? "Ear" : "EarCopy"} = segment(start: A, end: B)`
    : `line ${shadow ? "Ear" : "EarCopy"} = segment(start: (0, 70), end: (30, 70))
  transformCopy Copied(startPoint: A, endPoint: B, parts: [Part: Base], mirrorX: true)
  path Result = from(source: Copied.Part)`}
}`;
    return { text, fragment };
  };

  const setupPoint = (text: string, fragment: string) => {
    const compiled = compileStaged(text);
    const normalizedSourceOffset = text.indexOf(fragment) + fragment.indexOf(": ") + 2;
    const source = { normalizedSource: text, sourceRevision: HOST_REVISION };
    const target = queryDslReferencePickTarget({ source, position: normalizedSourceOffset,
      semantic: { sourceRevision: HOST_REVISION, sourceText: text, compiled } });
    if (!target) throw new Error(`missing point target: ${fragment}: ${JSON.stringify(compiled.diagnostics)}`);
    const targetProof = referencePickTargetProofFor(text, target)!;
    const request: VscodeReferencePickStartRequest & {
      targetProof: NonNullable<VscodeReferencePickStartRequest["targetProof"]>;
    } = {
      type: "referencePickStartRequest", requestId: 1772, documentUri: DOCUMENT_URI, documentVersion: DOCUMENT_VERSION,
      normalizedSourceOffset, targetProof, initialDraftReferences: referencePickSeedReferences(targetProof) ?? undefined
    };
    return { compiled, evaluation: evaluate(compiled), request, target };
  };

  it.each(["segment", "transformCopy"] as const)("selects the legal absolute Source point in %s", operation => {
    const { text, fragment } = fixture(operation);
    const anchor = text.indexOf(fragment) + fragment.indexOf(": ") + 2;
    const sourceStart = setupPoint(text, fragment);
    const { compiled, evaluation, request, target } = sourceStart;
    expect(compiled.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    expect(evaluation.errors).toEqual([]);

    const namespace = compiled.sourceLexicalNamespace!;
    // Pick is not the oracle: use the authored declaration and the compiler's
    // lexical table, then verify the manual spelling's actual evaluated effect.
    const rootNotch = namespace.allDeclarations.find(d => d.kind === "geometry" && d.name === "Notch" && d.statementIndex < target.sourceAnchor.statementIndex &&
      d.statement.kind === "element" && d.statement.documentRange.from < text.indexOf("point A"));
    const rootId = compiled.statementMap!.elementIdByStatementIndex.get(rootNotch!.statementIndex);
    expect(rootId).toBeTruthy();
    expect(evaluation.computedGeometry.get(rootId!)).toMatchObject({ kind: "point", x: 10, y: 0 });
    const rel = resolveSourceLexicalPath(namespace, target.sourceAnchor.statementIndex, { absolute: false, segments: ["Ear", "Notch"] });
    expect(rel.kind !== "resolved" || rel.declaration.statementId !== rootNotch!.statementId).toBe(true);
    const abs = resolveSourceLexicalPath(namespace, target.sourceAnchor.statementIndex, { absolute: true, segments: ["Ear", "Notch"] });
    expect(abs).toMatchObject({ kind: "resolved", declaration: { statementId: rootNotch!.statementId } });
    const manualText = text.slice(0, anchor) + "::Ear::Notch" + text.slice(anchor + 1);
    const manual = compile(manualText, HOST_REVISION + 1, "host-pick", compiled, true);
    expect(manual.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    const manualEvaluation = evaluate(manual);
    expect(manualEvaluation.errors).toEqual([]);
    const targetElementId = operation === "segment"
      ? compiled.statementMap!.elementIdByStatementIndex.get(target.sourceAnchor.statementIndex)!
      : compiled.document!.elements.find(e => e.name === "Result")!.id;
    expect(manualEvaluation.computedGeometry.get(targetElementId)).toBeDefined();
    expect(manualEvaluation.computedGeometry.get(targetElementId)).not.toEqual(evaluation.computedGeometry.get(targetElementId));
    if (operation === "segment") {
      expect(manualEvaluation.computedGeometry.get(targetElementId)).toMatchObject({ start: { x: 10, y: 0 }, end: { x: 30, y: 20 } });
    }

    const browse = referencePickCandidates({ compiled, evaluation, target: null });
    expect(browse.find(c => c.elementId === rootId)?.options).toEqual(expect.arrayContaining([
      expect.objectContaining({ reference: { base: "Ear::Notch" } })
    ]));
    const normal = fixture(operation, false);
    const normalStarted = startSession({ ...setupPoint(normal.text, normal.fragment), source: normal.text });
    expect(normalStarted.session?.candidates.flatMap(c => c.options.map(o => o.reference.base))).toContain("Ear::Notch");

    const started = startSession({ ...sourceStart, source: text });
    expect(started.result.status).toBe("started");
    expect(started.session?.draft.draftReferences).toEqual([{ base: "A" }]);
    const matching = started.session!.candidates.filter(c => c.options.some(o => o.reference.base === "::Ear::Notch"));
    expect(matching.map(c => c.elementId)).toEqual([rootId]);
    expect(started.session?.candidates.flatMap(c => c.options.map(o => o.reference.base))).toEqual(expect.arrayContaining(["Notch", "::Ear::Detail::Mark"]));
    const picked = matching[0]!;
    const point = picked.options.find(o => o.reference.base === "::Ear::Notch")!;
    const selected = selectVscodeReferencePickCanvasDraft(started.session!, referencePickHoverForCanvasOption(picked, point));
    const canceled = cancelVscodeReferencePickCanvasSession(selected);
    expect(canceled.result).toMatchObject({ status: "canceled" });
    expect(confirmVscodeReferencePickCanvasSession(canceled.session).result).toBeNull();
    const confirmed = confirmVscodeReferencePickCanvasSession(selected).result;
    expect(confirmed).toMatchObject({ status: "confirmed", resultKind: "geometry", references: [{ base: "::Ear::Notch" }] });
    if (confirmed?.resultKind !== "geometry" || started.result.status !== "started") throw new Error("expected geometry confirmation");
    const edit = planVscodeReferencePickSourceEdit({
      source: { normalizedSource: text, sourceRevision: HOST_REVISION }, compiled,
      normalizedSourceOffset: request.normalizedSourceOffset, targetProof: confirmed.targetProof,
      references: confirmed.references, allowedCandidateReferences: started.result.candidateReferences
    });
    expect(edit).toMatchObject({ range: { from: anchor, to: anchor + 1 }, replacement: "::Ear::Notch" });
    const edited = compile(text.slice(0, edit!.range.from) + edit!.replacement + text.slice(edit!.range.to), HOST_REVISION + 1, "host-pick", compiled, true);
    expect(edited.diagnostics.filter(d => d.severity === "error")).toEqual([]);
    expect(evaluate(edited).computedGeometry.get(targetElementId)).toEqual(manualEvaluation.computedGeometry.get(targetElementId));

    const absoluteSeed = startSession({ ...setupPoint(manualText, fragment.replace(": A", ": ::Ear::Notch")), source: manualText });
    expect(absoluteSeed.session?.draft.draftReferences).toEqual([{ base: "::Ear::Notch" }]);
  });
});

it("#2320 preserves an authored transformation seed and writes the published public member", () => {
  const source = [
    "nui 1", "module Maker() {",
    "  line Edge = segment(start: (0, 5), end: (10, 5))",
    "  line Private = segment(start: (0, 10), end: (10, 10))", "  export { Edge: Edge }", "}",
    "instance Use = Maker()", "line A = segment(start: (0, 0), end: (20, 0))",
    "extend A#end(to: (25, 0))"
  ].join("\n");
  const compileAuthored = (normalizedSource: string) => {
    const preparsed = parseDslSnapshot({ normalizedSource, sourceRevision: HOST_REVISION }, true);
    return compileDslDocument(normalizedSource, {
      preparsed, stagedRootScalarReferenceRoles: true,
      assignedStatementIds: new Map(preparsed.statements.map((_, index) => [index, `writable-pick:${index}`]))
    });
  };
  const fixture = setup(source, "A#end", compileAuthored(source));
  const started = startSession({ source, ...fixture });
  expect(started.result.status).toBe("started");
  if (started.result.status !== "started") throw new Error("expected a live Pick session");
  expect(started.session?.draft.draftReferences).toContainEqual({ base: "A", pointKey: "end" });
  const member = { base: "Use::Edge", authoredMember: { receiver: "Use", name: "Edge" }, pointKey: "end" };
  expect(started.result.candidateReferences).toContainEqual(member);
  expect(started.result.candidateReferences.some(reference => reference.base.includes("Private"))).toBe(false);
  const plan = planVscodeReferencePickSourceEdit({
    source: { normalizedSource: source, sourceRevision: HOST_REVISION }, compiled: fixture.compiled,
    targetProof: fixture.request.targetProof, normalizedSourceOffset: fixture.request.normalizedSourceOffset,
    allowedCandidateReferences: started.result.candidateReferences, requiresGraphDraftValidation:true, references: [{ base: member.base, pointKey: "end" }]
  });
  expect(plan?.replacement).toBe("Use.Edge#end");
  const patched = source.slice(0, plan!.range.from) + plan!.replacement + source.slice(plan!.range.to);
  const resolved = compileAuthored(patched);
  expect(resolved.diagnostics).toEqual([]);
  expect(resolved.runtimeTransformationRecipes?.[0]?.targets[0]?.ownerId)
    .toBe(resolved.document?.elements.find(element => element.name === "Edge")?.id);
  const reopened = startSession({ source: patched, ...setup(patched, "Use.Edge#end", resolved) });
  expect(reopened.result.status).toBe("started");
  expect(reopened.session?.draft.draftReferences).toEqual([member]);
  expect(referencePickSelectedText(reopened.session!)).toBe("Use.Edge#end");

  const browsing = startSession({ source: patched, ...setup(patched, "Use.Edge#end", resolved),
    request: { ...fixture.request, mode: "browse" }
  });
  expect(browsing.result.status).toBe("rejected");
  expect(browsing.session).toBeNull();
  // The normal Canvas reference inventory remains capable of describing this public member.
  const selected = referencePickCandidates({ compiled: resolved, evaluation: evaluate(resolved), target: null,
    stagedAuthoredMembers: resolved.stagedRootScalarReferenceRoles }).flatMap(candidate => candidate.options)
    .find(option => option.reference.base === "Use::Edge" && option.reference.pointKey === "end");
  expect(selected?.reference).toEqual(member);

  const numericSource = patched + "\npoint Numeric = coordinate(x: Use.Edge#length, y: 15)";
  const numeric = setup(numericSource, "Use.Edge#length", compileAuthored(numericSource));
  const seeded = startSession({ source: numericSource, ...numeric, request: {
    ...numeric.request, initialNumericPropertyDraft: { reference: { base: "Use::Edge" }, property: "length" }
  } });
  expect(seeded.result.status).toBe("started");
  expect(referencePickSelectedText(seeded.session!)).toBe("Use.Edge#length");
});

it.each(["root","module"] as const)("#2997 S2 proves every old immutable value occurrence before dropping its UI seed (%s)",async scope=>{
  const body=["namespace Box {","point Other=coordinate(x:7,y:5)","const Old:point=coordinate(x:2,y:5)",
    "point Out=offset(from: Old,dx:1,dy:2)","}"];
  const source=["nui 1",...(scope==="module"?["module M() {",...body,"}","example {","instance First=M()","instance Second=M()","}"]:body)].join("\n");
  const graph=await buildMultiDocumentImportGraph({stagedAuthoredEndpoint:true,root:{
    kind:"root-current",documentId:documentIdFromHost(DOCUMENT_URI),normalizedSource:source,sourceRevision:HOST_REVISION},
    loader:{async loadSavedDependency(){return {status:"failed",reason:"missing"};}},declarationContributors:[moduleDeclarationContributor]});
  const analysis=analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true});
  const context=createModuleRuntimeContext(graph,analysis),root=graph.nodes.get(graph.rootDocumentId)!;
  const compiled=compileDslDocument(source,{preparsed:root.artifact.parsed,stagedRootScalarReferenceRoles:true,
    sourceRevision:HOST_REVISION,assignedStatementIds:root.artifact.statementIdByStatementIndex,moduleRuntimeContext:context});
  const fixture=setup(source,"from: Old",compiled);
  const input={source,...fixture,request:{...fixture.request,initialDraftReferences:[{base:"Old"}]}};
  const started=startSession(input);
  expect(started.result.status).toBe("started");
  expect(started.session?.draft.draftReferences).toEqual([]);
  expect(started.session?.candidates.flatMap(row=>row.options).map(option=>option.reference)).toContainEqual({base:"Other"});
  const values=fixture.evaluation.computedGeometryValues!;
  expect(values.size).toBe(scope==="module"?2:1);
  for(const key of values.keys()){
    const incomplete=new Map(values);incomplete.delete(key);
    expect(startSession({...input,evaluation:{...fixture.evaluation,computedGeometryValues:incomplete}}).session).toBeNull();
    const forged=new Map(values);const row=forged.get(key)!;forged.set(key,{...row,value:{kind:"point",x:99,y:99}});
    expect(startSession({...input,evaluation:{...fixture.evaluation,computedGeometryValues:forged}}).session).toBeNull();
  }
  for(const [key,row] of fixture.evaluation.computedGeometry){
    if(row.kind!=="point")continue;
    const forged=new Map(fixture.evaluation.computedGeometry);
    forged.set(key,{...row,x:999,y:999});
    expect(startSession({...input,evaluation:{...fixture.evaluation,computedGeometry:forged}}).session).toBeNull();
  }
  expect(startVscodeReferencePickCanvasSession({request:input.request,authoritativeDocumentUri:DOCUMENT_URI,
    authoritativeDocumentVersion:DOCUMENT_VERSION,source:{normalizedSource:source,sourceRevision:HOST_REVISION},
    compiled,evaluation:fixture.evaluation,evaluationIsCurrent:true,immutableValuePublicationProof:null}).session).toBeNull();
  expect(startSession({...input,request:{...input.request,initialDraftReferences:[{base:"Unrelated"}]}}).session).toBeNull();
  expect(startVscodeReferencePickCanvasSession({request:input.request,authoritativeDocumentUri:DOCUMENT_URI,
    authoritativeDocumentVersion:DOCUMENT_VERSION,source:{normalizedSource:source,sourceRevision:HOST_REVISION},
    compiled,evaluation:fixture.evaluation,evaluationIsCurrent:false}).session).toBeNull();
});

it("#2997 S4 keeps a proven immutable list member as a movable/removable draft entry, never a drawing candidate",async()=>{
  const source=["nui 1","point P=coordinate(x:0,y:0)","point Q=coordinate(x:10,y:10)",
    "const Old:point=coordinate(x:10,y:0)","const Result:path=polyline(points: [P, Old, Q],closed:false)","path Out=from(source:Result)"].join("\n");
  const graph=await buildMultiDocumentImportGraph({stagedAuthoredEndpoint:true,root:{
    kind:"root-current",documentId:documentIdFromHost(DOCUMENT_URI),normalizedSource:source,sourceRevision:HOST_REVISION},
    loader:{async loadSavedDependency(){return {status:"failed",reason:"missing"};}},declarationContributors:[moduleDeclarationContributor]});
  const analysis=analyzeMultiDocumentModuleSemantics(graph,{stagedRootScalarReferenceRoles:true});
  const context=createModuleRuntimeContext(graph,analysis),root=graph.nodes.get(graph.rootDocumentId)!;
  const compiled=compileDslDocument(source,{preparsed:root.artifact.parsed,stagedRootScalarReferenceRoles:true,
    sourceRevision:HOST_REVISION,assignedStatementIds:root.artifact.statementIdByStatementIndex,moduleRuntimeContext:context});
  const fixture=setup(source,"points: [P, Old, Q]",compiled);
  const seeds=[{base:"P"},{base:"Old"},{base:"Q"}];
  const started=startSession({source,...fixture,request:{...fixture.request,initialDraftReferences:seeds}});
  expect(started.session?.draft.draftReferences).toEqual(seeds);
  expect(started.session?.retainedImmutableReferences).toEqual([{base:"Old"}]);
  expect(started.session?.candidates.some(row=>row.options.some(option=>option.reference.base==="Old"))).toBe(false);
  if(!started.session)throw Error("Expected mixed-list session");
  expect(confirmVscodeReferencePickCanvasSession(started.session).result).toMatchObject({resultKind:"geometry",references:seeds});
  const key=referencePickDraftKey({base:"Old"});
  const moved=moveVscodeReferencePickCanvasDraft(started.session,key,2);
  expect(confirmVscodeReferencePickCanvasSession(moved).result).toMatchObject({resultKind:"geometry",references:[{base:"P"},{base:"Q"},{base:"Old"}]});
  const removed=removeVscodeReferencePickCanvasDraft(started.session,key);
  expect(confirmVscodeReferencePickCanvasSession(removed).result).toMatchObject({resultKind:"geometry",references:[{base:"P"},{base:"Q"}]});
  const forged={...started.session,draft:{...started.session.draft,draftReferences:[{base:"P"},{base:"Forged"}]}};
  expect(confirmVscodeReferencePickCanvasSession(forged).result).toBeNull();
  const invalidFrame={...fixture.evaluation,computedGeometryValues:new Map()};
  expect(startSession({source,...fixture,evaluation:invalidFrame,request:{...fixture.request,initialDraftReferences:seeds}}).session).toBeNull();
});
