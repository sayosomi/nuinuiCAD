import { sourceOwnerForRuntimeElementId, type CompiledDslDocument } from "@nuinuicad/nui-language";
import type { ComputedGeometry, ElementId, EvaluationResult } from "../types/geometry";

/** Display-only geometry. It is carried separately from every evaluation result. */
export type CanvasErrorShape = Exclude<ComputedGeometry, { kind: "image" | "text" }>;

type Occurrence = {
  key: string;
  proofs: readonly string[];
  name: string;
};

type OwnedShape = {
  shape: CanvasErrorShape;
  proofs: readonly string[];
};

export type CanvasShapeHistory = {
  rootDocumentId: string;
  sourceRevision: number;
  shapes: ReadonlyMap<string, OwnedShape>;
};

type CanvasShapeSource = {
  rootDocumentId: string;
  sourceRevision: number;
  occurrences: ReadonlyMap<ElementId, Occurrence>;
  loopProofs: ReadonlyMap<ElementId, string>;
  proofs: ReadonlySet<string>;
};

export const canvasShapeSourceFor = (
  compiled: CompiledDslDocument,
  rootDocumentId: string
): CanvasShapeSource | null => {
  const { statementMap, document, moduleRuntimeContext, moduleMaterialization } = compiled;
  const sourceRevision = compiled.spans.sourceMap.sourceRevision;
  if (!statementMap || !document || statementMap.sourceRevision !== sourceRevision) return null;
  const occurrences = new Map<ElementId, Occurrence>();
  const loopProofs = new Map<ElementId, string>();
  const byKey = new Map<string, ElementId[]>();
  const dependencyFingerprints = [...(moduleRuntimeContext?.graph.dependencyFingerprints ?? [])].sort();

  for (const element of document.elements) {
    const owner = sourceOwnerForRuntimeElementId({ statementMap, moduleRuntimeContext, moduleMaterialization }, element.id);
    if (!owner) continue;
    let key: string;
    if (owner.kind === "ordinary") {
      if (owner.statement.sourceRevision !== sourceRevision ||
        statementMap.statementIdByStatementIndex?.get(owner.sourceStatementIndex) !== owner.sourceStatementId) continue;
      key = JSON.stringify([rootDocumentId, owner.sourceStatementId, element.type]);
    } else {
      const identity = moduleMaterialization?.runtimeIdentityByElementId.get(element.id);
      if (!identity || identity.kind !== owner.kind || !identity.path.length || !owner.origin) continue;
      key = JSON.stringify([
        rootDocumentId, owner.sourceDocumentId ?? rootDocumentId, owner.sourceStatementId, element.type,
        identity.path, owner.origin.runtimeInstancePath ?? owner.origin.instancePath,
        owner.source?.kind === "dependency-saved" ? owner.source.savedSourceFingerprint : null,
        dependencyFingerprints
      ]);
    }
    const sameKey = byKey.get(key) ?? [];
    sameKey.push(element.id);
    byKey.set(key, sameKey);
    occurrences.set(element.id, { key, proofs: [key], name: element.name });
    // Literal range iterations have stable index/value correspondence. A
    // collection or computed range needs per-iteration provenance beyond the
    // row's numeric index, so it cannot retain a shape through an edit.
    if (element.type === "forGroup" && !element.iterationSource &&
      typeof element.min === "number" && typeof element.max === "number" && typeof element.step === "number") {
      loopProofs.set(element.id, JSON.stringify([key, element.variableName, element.min, element.max, element.step]));
    }
  }

  for (const ids of byKey.values()) {
    if (ids.length === 1) continue;
    for (const id of ids) {
      occurrences.delete(id);
      loopProofs.delete(id);
    }
  }
  return {
    rootDocumentId,
    sourceRevision,
    occurrences,
    loopProofs,
    proofs: new Set([...occurrences.values()].map(occurrence => occurrence.key).concat([...loopProofs.values()]))
  };
};

/** Advance source continuity even when the current evaluation has not run. */
export const pruneCanvasShapeHistory = (
  previous: CanvasShapeHistory | null | undefined,
  source: CanvasShapeSource
): CanvasShapeHistory => {
  const { rootDocumentId, sourceRevision } = source;
  const continuous = previous?.rootDocumentId === rootDocumentId &&
    (sourceRevision === previous.sourceRevision || sourceRevision === previous.sourceRevision + 1);
  return {
    rootDocumentId,
    sourceRevision,
    shapes: new Map(continuous ? [...previous.shapes].filter(([, entry]) =>
      entry.proofs.every(proof => source.proofs.has(proof))) : [])
  };
};

export const reconcileCanvasErrorShapes = (
  previous: CanvasShapeHistory | null | undefined,
  source: CanvasShapeSource,
  evaluation: Pick<EvaluationResult, "computedGeometry" | "errors" | "forGroupGeneratedRows" | "calculationOnlyElementIds">
): { history: CanvasShapeHistory; retained: readonly CanvasErrorShape[] } => {
  const candidateShapes = pruneCanvasShapeHistory(previous, source);
  const occurrences = new Map(source.occurrences);
  const generatedKeys = new Map<string, ElementId[]>();
  const rows = evaluation.forGroupGeneratedRows ?? [];
  const generatedIdCounts = new Map<ElementId, number>();
  for (const { generatedElementId } of rows) {
    generatedIdCounts.set(generatedElementId, (generatedIdCounts.get(generatedElementId) ?? 0) + 1);
  }
  for (const row of rows) {
    const template = source.occurrences.get(row.templateElementId);
    const path = row.occurrencePath.map(step => source.loopProofs.get(step.templateForGroupId));
    if (!template || source.occurrences.has(row.generatedElementId) || generatedIdCounts.get(row.generatedElementId) !== 1 ||
      !path.length || path.some(proof => !proof)) continue;
    const key = JSON.stringify([template.key, path, row.occurrencePath.map(step => step.iterationIndex), row.variableValue]);
    const matches = generatedKeys.get(key) ?? [];
    matches.push(row.generatedElementId);
    generatedKeys.set(key, matches);
    occurrences.set(row.generatedElementId, {
      key, proofs: [...template.proofs, ...path.filter((proof): proof is string => proof !== undefined)],
      name: row.elementName
    });
  }
  for (const ids of generatedKeys.values()) {
    if (ids.length > 1) for (const id of ids) occurrences.delete(id);
  }

  const failed = new Set(evaluation.errors.map(error => error.elementId));
  const shapes = new Map<string, OwnedShape>();
  const retained: CanvasErrorShape[] = [];
  for (const [id, occurrence] of occurrences) {
    if(evaluation.calculationOnlyElementIds?.has(id))continue;
    const shape = evaluation.computedGeometry.get(id);
    if (shape && shape.kind !== "image" && shape.kind !== "text" && !failed.has(id)) {
      shapes.set(occurrence.key, { shape, proofs: occurrence.proofs });
      continue;
    }
    const last = candidateShapes.shapes.get(occurrence.key);
    if (!last) continue;
    shapes.set(occurrence.key, last);
    if (!shape && failed.has(id)) retained.push({ ...last.shape, elementId: id, name: occurrence.name });
  }
  return { history: { ...candidateShapes, shapes }, retained };
};
