import { parseDslSourceReference, parseDslAuthoredTransformationTarget } from "./dslReferenceTokens";
import { resolveSourceLexicalPath } from "./sourceLexicalNamespaceIndex";
import type { CompiledDslDocument } from "./dslDocument";
import { exactAuthoredValueSpan, type DiagnosticSpanContext } from "./dslDiagnosticSpan";
import type { DslReferencePickTarget } from "./dslReferencePickQuery";
import { stageReferenceLayoutFor } from "./dslRootStageReferenceLayout";
import type { DslSpan, DslStatement } from "./dslTypes";
import type { DslPhysicalSpan } from "./logicalStatementSourceMap";
import type { GraphUnassignedReferenceTarget } from "./moduleUnassignedReference";
import { referencePickSourceOwnerForAnchor, type ReferencePickCurrentSourceAnchor } from "./sourceOwnership";

type StageStatement = Extract<DslStatement, { kind: "transformation" }>;
export type StageReferenceSourceSlot = GraphUnassignedReferenceTarget & {
  phase: "stageHeader" | "stagePoint";
  ordinal: number;
  parameterKey: string;
  source: string;
  state: "hole" | "occupied";
};

/** Exact parsed leaf of a stage header or named input. Both filled and
 * placeholder spellings use the same registry type and physical source
 * mapping. Neither grants stage execution or candidate authority. */
export const stageReferenceSlotsInStatement = (
  spans: DiagnosticSpanContext, statement: StageStatement
): StageReferenceSourceSlot[] => {
  const layout = stageReferenceLayoutFor(statement.construction);
  const logical = spans.logicalStatementByRangeFrom.get(statement.documentRange.from);
  if (!layout || !logical || statement.sourceRevision !== spans.sourceMap.sourceRevision ||
      logical.range.sourceRevision !== statement.sourceRevision || logical.range.to !== statement.documentRange.to) return [];
  const slot = (source: string, logicalSpan: DslSpan, parsedPhysical: DslPhysicalSpan | null | undefined,
    descriptor: typeof layout.headerArguments[number], phase: StageReferenceSourceSlot["phase"], ordinal: number
  ): StageReferenceSourceSlot | null => {
    const proof = source && exactAuthoredValueSpan(spans, statement, logicalSpan, source, parsedPhysical ?? null);
    if (!proof) return null;
    return {
      label: phase === "stageHeader" ? "target" : descriptor.label,
      parameterKey: descriptor.parameterKey, source, state: source === "<?>" ? "hole" : "occupied",
      ...proof, phase, ordinal,
      geometryInterface: descriptor.role.expectedGeometryInterface, role: descriptor.role.role,
      ...(phase === "stageHeader" ? { stageOrdinal: ordinal } : {})
    };
  };
  const singleList = layout.headerArguments.length === 1 && layout.headerArguments[0]?.role.multiplicity === "multiple";
  const headers = statement.targets.flatMap((target, ordinal) => {
    const descriptor = layout.headerArguments[singleList ? 0 : ordinal];
    const proof = descriptor && slot(target.source, target.span, statement.targetPhysicalSpans?.[ordinal], descriptor, "stageHeader", ordinal);
    return proof ? [proof] : [];
  });
  const points = layout.pointArguments.flatMap((descriptor, ordinal) => {
    const attrs = statement.attrs.filter(attr => attr.key === descriptor.label);
    const attr = attrs.length === 1 ? attrs[0] : undefined;
    const proof = attr && slot(attr.value, { start: attr.valueStart, end: attr.valueEnd }, attr.physicalSpan, descriptor, "stagePoint", ordinal);
    return proof ? [proof] : [];
  });
  return [...headers, ...points];
};

/** Protocol anchors have only physical/index facts, rather than session-local
 * IDs. Resolve the current compiler's statement ID instead of transferring
 * an identity from another process. Local anchors additionally check theirs. */
export const stageReferenceSourceForAnchor = (compiled: CompiledDslDocument, anchor: ReferencePickCurrentSourceAnchor) => {
  const owner = referencePickSourceOwnerForAnchor(compiled, anchor);
  if (owner?.statement.kind !== "transformation") return null;
  return { ...owner, statement: owner.statement, slots: stageReferenceSlotsInStatement(compiled.spans, owner.statement) };
};

export const sameStageMarkerSource = (slot: StageReferenceSourceSlot, marker: GraphUnassignedReferenceTarget) =>
  slot.state === "hole" && slot.phase === marker.phase && slot.stageOrdinal === marker.stageOrdinal &&
  slot.label === marker.label && slot.role === marker.role && slot.geometryInterface === marker.geometryInterface &&
  slot.logicalSpan.start === marker.logicalSpan.start && slot.logicalSpan.end === marker.logicalSpan.end &&
  slot.range.from === marker.range.from && slot.range.to === marker.range.to &&
  marker.physicalSpan.sourceRevision === slot.physicalSpan.sourceRevision && marker.physicalSpan.segments.length === 1 &&
  marker.physicalSpan.segments[0]?.from === slot.range.from && marker.physicalSpan.segments[0]?.to === slot.range.to;

export type StageReferenceTarget = Pick<DslReferencePickTarget, "range" | "role" | "syntax" | "expectedGeometryInterface" | "multiplicity"> & {
  sourceAnchor: ReferencePickCurrentSourceAnchor;
};

export const stageSlotMatchesTarget = (slot: StageReferenceSourceSlot, target: StageReferenceTarget) =>
  target.multiplicity === "single" && slot.role === target.role && slot.geometryInterface === target.expectedGeometryInterface &&
  (slot.phase === "stageHeader") === (target.syntax === "transformationTarget") &&
  slot.range.from === target.range.from && slot.range.to === target.range.to;

/** The completed static root has actual lowered operands, not draft marker
 * authority. Keep the admitted runtime family explicit until the same proof
 * also covers saved/nested/generated occurrences. */
export const completedRootStagePointSourceForAnchor = (
  compiled: CompiledDslDocument, anchor: ReferencePickCurrentSourceAnchor
) => {
  const owner = stageReferenceSourceForAnchor(compiled, anchor);
  if (!owner || !compiled.document || compiled.unassignedReferenceDraft ||
      compiled.graphUnassignedReferenceTargets?.size ||
      compiled.diagnostics.some(item => item.severity === "error") ||
      compiled.statements.some(statement => statement.enclosing ||
        !["version", "element", "transformation"].includes(statement.kind)) ||
      compiled.document.elements.some(element => !["freePoint", "line", "materializedPoint"].includes(element.type)) ||
      compiled.moduleMaterialization?.originByRuntimeElementId.size) return null;
  const recipes = compiled.runtimeTransformationRecipes ?? compiled.transformationRecipes ?? [];
  const matches = recipes.filter(recipe => recipe.sourceStatementId === owner.statementId);
  const recipe = matches.length === 1 ? matches[0] : undefined;
  if (!recipe || !recipe.enabled || !recipe.stageName || recipe.runtimeInstancePath?.length ||
      recipe.runtimeConditionalGuards?.length || recipe.sourceStatementIndex !== anchor.statementIndex ||
      recipe.construction !== owner.statement.construction || recipe.targets.length !== 1 ||
      recipe.targets[0]?.stagePath.length || recipe.targets[0]?.occurrenceIndex !== undefined ||
      !compiled.document.elements.some(element => element.id === recipe.targets[0]?.ownerId && element.type === "line")) return null;
  const header = owner.slots.filter(slot => slot.phase === "stageHeader" && slot.state === "occupied");
  const selector = recipe.targets[0]!;
  const plainHeader = header.length===1 ? parseDslSourceReference(header[0]!.source) : null;
  const headerReference = recipe.construction==="extend" && header.length===1
    ? parseDslAuthoredTransformationTarget(header[0]!.source)
    : plainHeader?.kind==="valid"&&!plainHeader.reference.postfix?.length ? plainHeader.reference : null;
  if (!headerReference || headerReference.occurrenceIndex !== null ||
      headerReference.postfix?.some(part=>part.kind!=="geometry") || selector.source !== header[0]!.source ||
      headerReference.property !== (selector.endpointKey ?? null) ||
      (recipe.construction === "extend") !== Boolean(selector.endpointKey) ||
      rootStageGeometryIdForPath(compiled,anchor.statementIndex,headerReference.path,"line") !== selector.ownerId) return null;
  const operation = recipe.operation;
  const operands = operation.kind === "extend" ? [operation.point] :
    operation.kind === "move" && operation.endPoint ? [operation.startPoint, operation.endPoint] :
      operation.kind === "mirrorMove" ? [operation.axisPoint1, operation.axisPoint2] : [];
  const slots = owner.slots.filter(slot => slot.phase === "stagePoint" && slot.state === "occupied");
  if (!operands.length || operands.length !== slots.length) return null;
  const pointIds = operands.map((operand, ordinal) => {
    const slot = slots.find(item => item.ordinal === ordinal);
    const resolved = slot && completedRootStagePointIdForReference(compiled, anchor.statementIndex, slot.source);
    return operand.mode === "reference" && operand.stagePath?.length === 1 && operand.stagePath[0] === "final" &&
      resolved === operand.pointId ? resolved : null;
  });
  if (pointIds.some(id => !id)) return null;
  const planMatches = compiled.typedDependencyGraph?.transformationPlans.filter(plan => plan.recipeId === recipe.id);
  const plan = planMatches?.length === 1 ? planMatches[0] : undefined;
  if (!plan || recipes[plan.recipeIndex] !== recipe || plan.statementIndex !== anchor.statementIndex ||
      plan.ownerIds.length !== 1 || plan.ownerIds[0] !== recipe.targets[0]?.ownerId ||
      plan.argumentDependencies.some(dep => dep.occurrenceIndex !== undefined || dep.stagePath.length !== 1 ||
        dep.stagePath[0] !== "final" || !pointIds.includes(dep.ownerId)) ||
      pointIds.some(id => !plan.argumentDependencies.some(dep => dep.ownerId === id)) ||
      !plan.outputStages.some(dep => dep.ownerId === recipe.targets[0]?.ownerId &&
        dep.stagePath.length === 1 && dep.stagePath[0] === recipe.stageName)) return null;
  return { ...owner, slots, recipe, plan, pointIds: pointIds as string[] };
};

export const completedRootStagePointSlotForTarget = (compiled: CompiledDslDocument, target: StageReferenceTarget) => {
  const source = completedRootStagePointSourceForAnchor(compiled, target.sourceAnchor);
  const slot = source?.slots.find(item => stageSlotMatchesTarget(item, target));
  return source && slot ? { source, slot } : null;
};

export const completedRootStagePointIdForReference = (compiled: CompiledDslDocument, statementIndex: number, source: string) => {
  const parsed = parseDslSourceReference(source);
  if (parsed.kind !== "valid" || parsed.reference.property !== null ||
      parsed.reference.occurrenceIndex !== null || parsed.reference.postfix?.length) return null;
  return rootStageGeometryIdForPath(compiled,statementIndex,parsed.reference.path,"freePoint");
};

const rootStageGeometryIdForPath = (compiled: CompiledDslDocument, statementIndex: number,
  path: Parameters<typeof resolveSourceLexicalPath>[2], type: "freePoint" | "line") => {
  const namespace = compiled.sourceLexicalNamespace;
  if(!namespace)return null;
  const resolved = resolveSourceLexicalPath(namespace, statementIndex, path);
  if (resolved.kind !== "resolved" || resolved.declaration.kind !== "geometry" ||
      resolved.declaration.statementIndex >= statementIndex) return null;
  const id = compiled.statementMap?.elementIdByStatementIndex.get(resolved.declaration.statementIndex);
  return id && compiled.statementMap?.statementIdByStatementIndex?.get(resolved.declaration.statementIndex) === resolved.declaration.statementId &&
    compiled.document?.elements.some(element => element.id === id && element.type === type) ? id : null;
};
