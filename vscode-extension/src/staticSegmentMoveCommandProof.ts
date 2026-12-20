import { proveFormalStaticSegmentMoveCorrespondence, sourceOwnerForRuntimeElementId, type CompiledDslDocument, type prepareStaticSegmentOrderChange } from "@nuinuicad/nui-language";
import { isLastGoodDslDocument, type LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import { proveStaticSegmentMoveCanvasRank } from "../../src/components/staticSegmentMoveCanvasOrderProof";
import type { RustEvaluationTransport } from "../../src/geometry/rustEvaluationRunner";
import { proveStaticSegmentMoveRuntime } from "../../src/geometry/staticSegmentMoveRuntimeProof";
import { proveStaticSegmentMoveFormalOutputOrder } from "../../src/output/staticSegmentMoveFormalOutputProof";
import type { ElementId, EvaluationResult } from "../../src/types/geometry";

export type StaticSegmentMoveCandidate = NonNullable<ReturnType<typeof prepareStaticSegmentOrderChange>>;

export type StaticSegmentFormalAuthority = {
  before: CompiledDslDocument;
  candidate: () => Promise<LastGoodDslDocument | null>;
};

type DisplayPair = { front: string; back: string };
type CanvasPair = DisplayPair & { layers: readonly [string, string]; fillCanAffectOverlap: boolean };
type FormalPair = DisplayPair & { outputName: string; kind: "svg" | "print"; placement: string };

type Proof =
  | { kind: "rejected"; stage: "stale" | "runtime" | "canvas" | "output"; detail?: string }
  | { kind: "verified"; canvas: CanvasPair[]; formal: FormalPair[] };

const qualifiedLabels = (document: LastGoodDslDocument, evaluation: EvaluationResult) => {
  const byId = new Map(document.document.elements.map(element => [element.id, element]));
  const labels = new Map<ElementId, string>();
  const counts = new Map<string, number>();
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
    const path = [name];
    const visited = new Set([id]);
    for (let parent = byId.get(id)?.parentGroupId; parent; parent = byId.get(parent)?.parentGroupId) {
      if (visited.has(parent)) break;
      visited.add(parent);
      const owner = byId.get(parent);
      if (owner?.name) path.unshift(owner.name);
    }
    const label = path.join(" › ");
    labels.set(id, label);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return (id: ElementId) => {
    const name = labels.get(id);
    return name && counts.get(name) === 1 ? name : undefined;
  };
};

export const verifyStaticSegmentMove = async (
  plan: StaticSegmentMoveCandidate, transport: RustEvaluationTransport,
  current: () => boolean, formalAuthority: StaticSegmentFormalAuthority
): Promise<Proof> => {
  const { before, after } = plan.preconditions.snapshots;
  if (!current()) return { kind: "rejected", stage: "stale" };
  if (!isLastGoodDslDocument(before) || !isLastGoodDslDocument(after)) return { kind: "rejected", stage: "runtime" };
  const evidence = await proveStaticSegmentMoveRuntime({ before, after }, plan.preconditions, transport, current);
  if (evidence.kind === "rejected") return { kind: "rejected", stage: evidence.reason === "stale" ? "stale" : "runtime", detail: evidence.reason };
  const moved = new Set(plan.preconditions.moved);
  const rank = proveStaticSegmentMoveCanvasRank(
    { elements: before.document.elements, evaluation: evidence.runtime.before, layers: evidence.layers.before },
    { elements: after.document.elements, evaluation: evidence.runtime.after, layers: evidence.layers.after }, moved
  );
  if (!rank) return { kind: "rejected", stage: "canvas" };
  const name = qualifiedLabels(before, evidence.runtime.before);
  const layerLabels = new Map(evidence.layers.before.layers.map(row => [row.id, row.label]));
  const canvas: CanvasPair[] = [];
  for (const pair of rank.reversals) {
    const front = name(pair.behindBefore), back = name(pair.inFrontBefore);
    const [a, b] = pair.layers.map(id => layerLabels.get(id));
    if (!front || !back || !a || !b) return { kind: "rejected", stage: "canvas" };
    canvas.push({ front, back, layers: [a, b], fillCanAffectOverlap: pair.fillEligible.some(Boolean) });
  }

  const formal: FormalPair[] = [];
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
      const proof = original === before && projected === after ? evidence
        : await proveStaticSegmentMoveRuntime({ before: original, after: projected }, correspondence, transport, current);
      if (proof.kind === "rejected")
        return { kind: "rejected", stage: proof.reason === "stale" ? "stale" : "output", detail: proof.reason };
      const { before: a, after: b } = proof.runtime;
      const orders = proveStaticSegmentMoveFormalOutputOrder(
        { compiledDocument: original, evaluation: a }, { compiledDocument: projected, evaluation: b },
        new Set(correspondence.moved)
      );
      if (!orders) return { kind: "rejected", stage: "output" };
      const formalName = qualifiedLabels(original, a);
      for (const output of orders) for (const pair of output.reversals) {
        const front = formalName(pair.behindBefore), back = formalName(pair.inFrontBefore);
        if (!front || !back) return { kind: "rejected", stage: "output" };
        const group = original.document.elements.find(item => item.id === pair.groupId)?.name;
        if (!group) return { kind: "rejected", stage: "output" };
        formal.push({
          front, back, outputName: output.outputName, kind: output.outputKind,
          placement: `${group} (${pair.placementIndex + 1})`
        });
      }
    } catch {
      return { kind: "rejected", stage: current() ? "output" : "stale" };
    }
  }
  return current() ? { kind: "verified", canvas, formal } : { kind: "rejected", stage: "stale" };
};
