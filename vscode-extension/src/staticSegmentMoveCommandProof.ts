import { proveFormalStaticSegmentMoveCorrespondence, sourceOwnerForRuntimeElementId, staticSourceOwnerForStatement, sourceNamedScopePath, type CompiledDslDocument, type prepareStaticSegmentOrderChange } from "@nuinuicad/nui-language";
import { isLastGoodDslDocument, type LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { proveStaticSegmentMoveCanvasRank } from "../../src/components/staticSegmentMoveCanvasOrderProof";
import type { RustEvaluationTransport } from "../../src/geometry/rustEvaluationRunner";
import { proveStaticSegmentMoveRuntime } from "../../src/geometry/staticSegmentMoveRuntimeProof";
import { proveStaticSegmentMoveFormalOutputOrder, proveStaticStageReadMoveFormalOutput } from "../../src/output/staticSegmentMoveFormalOutputProof";
import type { ElementId, EvaluationResult } from "../../src/types/geometry";

export type StaticSegmentMoveCandidate = NonNullable<ReturnType<typeof prepareStaticSegmentOrderChange>>;

export type StaticSegmentFormalAuthority = {
  before: CompiledDslDocument;
  candidate: () => Promise<LastGoodDslDocument | null>;
};

export type StaticSegmentDisplayFigure = {
  runtimeId: ElementId;
  label: string;
  /** Used only for presentation grouping, never as move authority. The
   * concrete module instance and authored declaration are proven separately. */
  relative?: { instanceId: ElementId; instanceLabel: string; ownerKey: string; label: string };
};
export type StaticSegmentDisplayPair = {
  front: StaticSegmentDisplayFigure;
  back: StaticSegmentDisplayFigure;
  moved: "front" | "back";
};
export type StaticSegmentCanvasPair = StaticSegmentDisplayPair & {
  layers: readonly [{ id: string; label: string }, { id: string; label: string }];
  fillEligible: readonly [boolean, boolean];
};
export type StaticSegmentFormalPair = StaticSegmentDisplayPair & {
  outputName: string; kind: "svg" | "print"; outputIndex: number;
  placement: string; placementIndex: number; groupId: ElementId;
};

type Proof =
  | { kind: "rejected"; stage: "stale" | "runtime" | "canvas" | "output"; detail?: string }
  | { kind: "verified"; canvas: StaticSegmentCanvasPair[]; formal: StaticSegmentFormalPair[] };

const qualifiedFigures = (document: LastGoodDslDocument, evaluation: EvaluationResult) => {
  const byId = new Map(document.document.elements.map(element => [element.id, element]));
  const figures = new Map<ElementId, StaticSegmentDisplayFigure>();
  const counts = new Map<string, number>();
  const leafCounts = new Map<string, number>();
  const instanceIdsByLabel = new Map<string, Set<ElementId>>();
  const leaves = new Map<ElementId, string>();
  for (const [id, geometry] of evaluation.computedGeometry) {
    let name = byId.get(id)?.name ?? ("name" in geometry ? geometry.name : undefined);
    const owner = sourceOwnerForRuntimeElementId(document, id);
    const statements = owner?.sourceDocumentId
      ? document.moduleRuntimeContext?.documentFor(owner.sourceDocumentId)?.statements
      : document.statements;
    const statement = owner && statements?.[owner.sourceStatementIndex];
    const part = statement?.kind === "element" ? statement.extractPart : undefined;
    if (part && statement) {
      // Canvas geometry can name several distinct generated paths "lower".
      // Recover the actual declaration and part, not the raw runtime ID.
      const declaration = statements?.[part.declarationIndex];
      if (declaration?.kind !== "extract" || declaration.declaration !== part.declaration ||
          !declaration.name || !statement.name || declaration.parts[part.partIndex]?.name !== statement.name) continue;
      name = `${declaration.name}.${statement.name}`;
    }
    if (!name) continue;
    const lexicalNames = (runtimeId: ElementId): string[] => {
      const source = sourceOwnerForRuntimeElementId(document, runtimeId);
      const artifact = source?.sourceDocumentId && document.moduleRuntimeContext?.documentFor(source.sourceDocumentId);
      const namespace = artifact ? artifact.sourceLexicalNamespace : document.sourceLexicalNamespace;
      const authored = artifact ? artifact.statements : document.statements;
      if (!source || !namespace?.namespaceTransition) return [];
      const sourceIndex = source.sourceStatementIndex;
      const sourceStatement = authored[sourceIndex];
      const enclosingIndex = sourceStatement?.kind === "element" ? sourceStatement.extractPart?.declarationIndex ?? sourceIndex : sourceIndex;
      const lexical = staticSourceOwnerForStatement(namespace, enclosingIndex);
      return lexical ? sourceNamedScopePath(authored, namespace, namespace.scopeIndex.scopeOfStatement.get(enclosingIndex), lexical.boundary.id, false) ?? [] : [];
    };
    const path = [{ id, name: [...lexicalNames(id), name].join(" › ") }];
    const visited = new Set([id]);
    for (let parent = byId.get(id)?.parentGroupId; parent; parent = byId.get(parent)?.parentGroupId) {
      if (visited.has(parent)) break;
      visited.add(parent);
      const element = byId.get(parent);
      if (element?.name) path.unshift({ id: parent, name: [...lexicalNames(parent), element.name].join(" › ") });
    }
    const label = path.map(item => item.name).join(" › ");
    const figure: StaticSegmentDisplayFigure = { runtimeId:id, label };
    const instanceIndex = path.findLastIndex(item => byId.get(item.id)?.type === "moduleInstance");
    const instance = path[instanceIndex];
    const instanceOrigin = instance && document.moduleMaterialization?.originByRuntimeElementId.get(instance.id);
    const instanceLabel = instance && instanceIndex < path.length-1 ? path.slice(0, instanceIndex+1).map(item => item.name).join(" › ") : undefined;
    if (instance && instanceLabel) {
      // Even a non-groupable occurrence can make a leaf name ambiguous.
      const key=JSON.stringify([instance.id,name]);
      leafCounts.set(key,(leafCounts.get(key) ?? 0)+1);
      leaves.set(id,name);
      const instances=instanceIdsByLabel.get(instanceLabel) ?? new Set<ElementId>();
      instances.add(instance.id); instanceIdsByLabel.set(instanceLabel,instances);
    }
    // Only collapse occurrences that the compiler proves belong to the exact
    // same authored statement in a concrete instance. Textual names alone
    // cannot establish the relationship (including extract parts).
    const provenPath = owner?.origin?.runtimeInstancePath;
    const runtimeIdentity = document.moduleMaterialization?.runtimeIdentityByElementId.get(id);
    const instanceIdentity = instance && document.moduleMaterialization?.runtimeIdentityByElementId.get(instance.id);
    if (instance && instanceLabel && owner?.kind === "moduleBody" &&
        owner.sourceDocumentId && owner.sourceIdentity?.localIdentity === owner.sourceStatementId &&
        instanceOrigin?.kind === "moduleInstance" && provenPath?.length && instanceOrigin.runtimeInstancePath &&
        runtimeIdentity?.kind === "moduleBody" && instanceIdentity?.kind === "moduleInstance" &&
        JSON.stringify(provenPath) === JSON.stringify(instanceOrigin.runtimeInstancePath) &&
        JSON.stringify(instanceIdentity.path) === JSON.stringify(provenPath) &&
        JSON.stringify(runtimeIdentity.path) === JSON.stringify([...provenPath, owner.sourceStatementId])) {
      figure.relative = { instanceId:instance.id,instanceLabel,
        ownerKey:JSON.stringify([owner.sourceDocumentId,owner.sourceStatementId,part?.declarationIndex,part?.partIndex]),
        label:path.slice(instanceIndex+1).map(item=>item.name).join(" › ") };
    }
    figures.set(id,figure);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return (id: ElementId) => {
    const figure = figures.get(id);
    if (!figure || counts.get(figure.label) !== 1) return undefined;
    const relative=figure.relative;
    if (!relative || instanceIdsByLabel.get(relative.instanceLabel)?.size !== 1) return {runtimeId:id,label:figure.label};
    const leaf=leaves.get(id)!;
    return {...figure,relative:{...relative,label:leafCounts.get(JSON.stringify([relative.instanceId,leaf]))===1?leaf:relative.label}};
  };
};

export const verifyStaticSegmentMove = async (
  plan: StaticSegmentMoveCandidate, transport: RustEvaluationTransport,
  current: () => boolean, formalAuthority: StaticSegmentFormalAuthority
): Promise<Proof> => {
  const { before, after } = plan.preconditions.snapshots;
  if (!current()) return { kind: "rejected", stage: "stale" };
  if (!isLastGoodDslDocument(before) || !isLastGoodDslDocument(after)) return { kind: "rejected", stage: "runtime" };
  const evidence = await proveStaticSegmentMoveRuntime({ before, after }, plan.preconditions, transport, current,"canvas-authoring");
  if (evidence.kind === "rejected") return { kind: "rejected", stage: evidence.reason === "stale" ? "stale" : "runtime", detail: evidence.reason };
  const moved = new Set(plan.preconditions.moved);
  const rank = proveStaticSegmentMoveCanvasRank(
    { elements: before.document.elements, evaluation: evidence.runtime.before, layers: evidence.layers.before },
    { elements: after.document.elements, evaluation: evidence.runtime.after, layers: evidence.layers.after }, moved
  );
  if (!rank) return { kind: "rejected", stage: "canvas" };
  const name = qualifiedFigures(before, evidence.runtime.before);
  const layerLabels = new Map(evidence.layers.before.layers.map(row => [row.id, row.label]));
  const canvas: StaticSegmentCanvasPair[] = [];
  for (const pair of rank.reversals) {
    const front = name(pair.behindBefore), back = name(pair.inFrontBefore);
    const [a, b] = pair.layers.map(id => layerLabels.get(id));
    if (!front || !back || !a || !b) return { kind: "rejected", stage: "canvas" };
    canvas.push({ front, back, moved: moved.has(pair.behindBefore) ? "front" : "back",
      layers: [{id:pair.layers[0],label:a},{id:pair.layers[1],label:b}], fillEligible:pair.fillEligible });
  }

  const formal: StaticSegmentFormalPair[] = [];
  const original = formalAuthority.before;
  // Compile the actual formal root even if there are no outputs. The
  // authoring projection is not a substitute for its dependency closure.
  if (!isLastGoodDslDocument(original)) return { kind: "rejected", stage: "output" };
  let projected: LastGoodDslDocument | null;
  try {
    projected = await formalAuthority.candidate();
  } catch {
    return { kind: "rejected", stage: current() ? "output" : "stale" };
  }
  if (!current()) return { kind: "rejected", stage: "stale" };
  if (!projected) return { kind: "rejected", stage: "output" };
  const count = (document: LastGoodDslDocument) => document.document.svgOutputs.length + document.document.printOutputs.length;
  if (count(original) !== count(projected)) return { kind: "rejected", stage: "output" };
  if (count(original)) {
    try {
      const correspondence = original === before && projected === after ? plan.preconditions
        : proveFormalStaticSegmentMoveCorrespondence(plan.preconditions, original, projected);
      if (correspondence.kind !== "requires-runtime-proof")
        return { kind: "rejected", stage: "output", detail: correspondence.reason };
      const clean = [evidence.runtime.before,evidence.runtime.after].every(row=>!row.errors.length&&!row.warnings.length&&!row.geometryValueErrors?.length);
      const proof = original === before && projected === after && clean ? evidence
        : await proveStaticSegmentMoveRuntime({ before: original, after: projected }, correspondence, transport, current);
      if (proof.kind === "rejected")
        return { kind: "rejected", stage: proof.reason === "stale" ? "stale" : "output", detail: proof.reason };
      const { before: a, after: b } = proof.runtime;
      if (proof.stageAffectedIds) {
        return current() && proveStaticStageReadMoveFormalOutput(
          {compiledDocument:original,evaluation:a},{compiledDocument:projected,evaluation:b},proof.stageAffectedIds
        ) ? {kind:"verified",canvas,formal} : {kind:"rejected",stage:current()?"output":"stale"};
      }
      const orders = proveStaticSegmentMoveFormalOutputOrder(
        { compiledDocument: original, evaluation: a }, { compiledDocument: projected, evaluation: b },
        new Set(correspondence.moved)
      );
      if (!orders) return { kind: "rejected", stage: "output" };
      const formalName = qualifiedFigures(original, a);
      const formalMoved=new Set(correspondence.moved);
      for (const [outputIndex,output] of orders.entries()) for (const pair of output.reversals) {
        const front = formalName(pair.behindBefore), back = formalName(pair.inFrontBefore);
        if (!front || !back) return { kind: "rejected", stage: "output" };
        const target = pair.target;
        const groupId = target.geometrySetTarget?.statementId ?? target.groupId;
        const group = target.geometrySetTarget
          ? original.sourceLexicalNamespace?.allDeclarations.find(declaration =>
              declaration.kind === "geometrySet" && declaration.statementId === groupId)?.name
          : original.document.elements.find(item => item.id === groupId)?.name;
        if (!group || !groupId) return { kind: "rejected", stage: "output" };
        formal.push({
          front, back, moved:formalMoved.has(pair.behindBefore)?"front":"back", outputName: output.outputName, kind: output.outputKind, outputIndex,
          placement: `${group} (${pair.placementIndex + 1})`,placementIndex:pair.placementIndex,groupId
        });
      }
    } catch {
      return { kind: "rejected", stage: current() ? "output" : "stale" };
    }
  }
  return current() ? { kind: "verified", canvas, formal } : { kind: "rejected", stage: "stale" };
};
