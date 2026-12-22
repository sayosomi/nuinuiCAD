import {
  atan2Degrees360, bindingIdForStableStatementId, moduleScalarBindingIdFor,
  moduleScalarDeclarationVersionIdFor, wholeMeasurementCheckedSourceFor, wholeMeasurementSourceOwnerFor, typedDependencyEndpointId, sourceOwnerForRuntimeElementId,
  type CompiledDslDocument, type DslReferencePickTarget,
  type ScalarExpressionResolvedGeometryTarget, type WholeMeasurementSourceOwner, type ScalarEvaluation, type ScalarExpressionType,
  effectiveElementActivityById, activityAllowsDrawing, activityAllowsEvaluation, canonicalTransformationStageIdentity,
  isPointElement, isLineLikeElement, geometryValueOccurrenceKey, transformationStageKey, scalarValueMatchesType, scalarExpressionTypesEqual, dslValueTypesEqual
} from "@nuinuicad/nui-language";
import type { EvaluationResult, ComputedGeometry, ComputedGeometryValue } from "../types/geometry";
import type { PreparedRustEvaluation } from "../geometry/rustEvaluationRunner";
import { pathDistance } from "../geometry/extractPathInterval";
import { referencePickLocalValueStageAt, referencePickSourceIdentityAtTarget, type ReferencePickCandidate } from "../model/referencePickCandidates";
import { referencePickReferenceKey, referencePickAuthoredText } from "./referencePickProtocol";
import { resolveDocumentGeometryTarget } from "../geometry/scalarProgramEvaluation";
import { materializePropertyBoundElement } from "../geometry/propertyBindingRuntime";

type DrawableTarget = Extract<ScalarExpressionResolvedGeometryTarget, { kind?: "drawable" }>;
type OperandReceipt = {
  ordinal: number;
  documentId: string;
  sourceStatementId: string;
  runtimeTarget: DrawableTarget;
  expectedInterface: "point" | "path";
};
type MeasurementTupleOccurrence = {
  sourceInstancePath: readonly string[];
  runtimeInstancePath: readonly string[];
  bindingId: string;
  declarationId: string;
  sourceOrder: number;
  operands: readonly OperandReceipt[];
};
export type MeasurementOccurrenceReceipt = MeasurementTupleOccurrence & { expectedValue: number };
type MeasurementTupleReceipt = {
  source: WholeMeasurementSourceOwner;
  documentId: string;
  definitionId?: string;
  occurrences: readonly MeasurementTupleOccurrence[];
};
export type MeasurementExecutionReceipt = Omit<MeasurementTupleReceipt, "occurrences"> & { occurrences: readonly MeasurementOccurrenceReceipt[] };

const record = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
const samePath = (a: readonly string[] | undefined, b: readonly string[] | undefined) =>
  a !== undefined && b !== undefined && a.length === b.length && a.every((part, index) => part === b[index]);
const isPath = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every(part => typeof part === "string");

const checkedRuntimeTarget = (value: unknown): DrawableTarget | null => {
  const target = record(value);
  if (!target || (target.kind !== undefined && target.kind !== "drawable") ||
      typeof target.statementId !== "string" || !Number.isInteger(target.statementIndex) ||
      (target.geometryType !== "point" && target.geometryType !== "line" && target.geometryType !== "path") ||
      (target.pointKey !== undefined && typeof target.pointKey !== "string") || !isPath(target.stagePath)) return null;
  return { ...(target.kind === "drawable" ? { kind: "drawable" as const } : {}), statementId: target.statementId,
    statementIndex: target.statementIndex as number, geometryType: target.geometryType,
    ...(typeof target.pointKey === "string" ? { pointKey: target.pointKey } : {}), stagePath: target.stagePath };
};

const measurementOperandValueResolver = (prepared: PreparedRustEvaluation,evaluation: EvaluationResult) => {
  const runtime = {
    computedGeometry: evaluation.computedGeometry, baseTransformationGeometry: evaluation.preMutationGeometry,
    transformationStageGeometry: evaluation.transformationStageGeometry,
    elementsById: new Map(prepared.input.elements.map(element => [element.id, element])),
    activities: new Map()
  };
  return (operand: OperandReceipt,sourceOrder:number): ComputedGeometry | ComputedGeometryValue | null => {
    const target = operand.runtimeTarget;
    if (!evaluation.effectiveEnabledElementIds?.has(target.statementId)) return null;
    const value = resolveDocumentGeometryTarget(runtime,target,sourceOrder);
    if (!value || value.kind==="unavailable" ||
        (operand.expectedInterface==="point" ? value.kind!=="point" : value.kind==="point"))return null;
    return value as ComputedGeometry | ComputedGeometryValue;
  };
};

const checkedValue = (
  source: WholeMeasurementSourceOwner,
  operands: readonly OperandReceipt[],
  prepared: PreparedRustEvaluation,
  evaluation: EvaluationResult,
  sourceOrder: number
): number | null => {
  const resolve = measurementOperandValueResolver(prepared,evaluation);
  const values = new Map<number, ComputedGeometry | ComputedGeometryValue>();
  for (const operand of operands) {
    const value = resolve(operand,sourceOrder);
    if (!value) return null;
    values.set(operand.ordinal,value);
  }
  const first = values.get(source.builtin === "pathDistance" ? 1 : 0);
  const second = values.get(source.builtin === "pathDistance" ? 2 : 1);
  if (first?.kind !== "point" || second?.kind !== "point") return null;
  if (source.builtin === "pathDistance") {
    const path = values.get(0);
    const result = path && pathDistance(path, first, second);
    return result?.ok && Number.isFinite(result.distance) ? result.distance : null;
  }
  const result = source.builtin === "angle" ? atan2Degrees360(second.y-first.y, second.x-first.x)
    : Math.hypot(second.x-first.x, second.y-first.y);
  return Number.isFinite(result) ? result : null;
};

/** Both native static schedules are compiler-owned: the versioned runtime
 * and the ordinary immutable scalar program. The latter publishes a
 * binding, not a fabricated runtime version; its stable authored declaration
 * identity comes from the canonical catalog and actual program statement. */
const measurementBindingPublicationPlan = (
  compiled:CompiledDslDocument,prepared:PreparedRustEvaluation,bindingId:string
) => {
  const versions=prepared.input.bindingVersions?.versions;
  if(versions){
    const matches=versions.filter(version=>version.bindingId===bindingId),version=matches[0];
    if(matches.length!==1||!version||typeof version.versionId!=="string"||typeof version.sourceOrder!=="number")return null;
    const canonical=compiled.bindingVersions?.versionsById.get(version.versionId);
    if(!canonical||canonical.bindingId!==bindingId||canonical.sourceOrder!==version.sourceOrder||
       canonical.initializer!==version.initializer||canonical.declaredType!==version.declaredType)return null;
    return {declarationId:canonical.id,sourceOrder:canonical.sourceOrder,initializer:canonical.initializer,
      declaredType:canonical.declaredType,linear:canonical.control.kind==="linear"};
  }
  const binding=compiled.bindingAnalysis?.catalog.bindingsById.get(bindingId);
  const declarationId=binding && compiled.statementMap?.statementIdByStatementIndex?.get(binding.statementIndex);
  const program=prepared.input.scalarProgram;
  const matches=program?.statements.filter(statement=>statement.bindingId===bindingId);
  const statement=matches?.[0];
  if(!binding||binding.kind!=="typed"||binding.mutability!=="const"||!declarationId||
     bindingId!==bindingIdForStableStatementId(declarationId)||!statement||matches?.length!==1||
     program!==compiled.scalarProgram||statement.scopeId!==binding.effectiveScopeId||statement.iterationOwnerBindingId||
     !binding.declaredType||!dslValueTypesEqual(binding.declaredType,statement.declaration.declaredType))return null;
  return {declarationId,sourceOrder:statement.sourceOrder,initializer:statement.declaration.initializer,
    declaredType:statement.declaration.declaredType,linear:true};
};

/** A native result may be internally valid (for example number? with a
 * present number) while claiming the wrong authored declaration type. Bind
 * the status, actual type and value to the independently checked compiler
 * declaration, not merely to the result's own type tag. */
const checkedScalarPublication = (
  actual:ScalarEvaluation|undefined,declaredType:ScalarExpressionType,
  equal:(a:ScalarExpressionType,b:ScalarExpressionType)=>boolean=scalarExpressionTypesEqual
):Extract<ScalarEvaluation,{status:"ok"}>|null =>
  actual?.status==="ok"&&equal(actual.type,declaredType)&&scalarValueMatchesType(declaredType,actual.value)&&
  (actual.value.kind!=="number"||Number.isFinite(actual.value.value))?actual:null;

/** Exact checked whole-scalar read receipt. The real Rust lowering, source
 * operand identity, selected stage/accessor, and every executing occurrence
 * must agree. It is not itself authorization to mutate Source. */
export const measurementExecutionReceiptFor = (
  compiled: CompiledDslDocument, statementIndex: number,
  prepared: PreparedRustEvaluation, evaluation: EvaluationResult
): MeasurementExecutionReceipt | null => {
  const checked = wholeMeasurementCheckedSourceFor(compiled, statementIndex);
  if (!checked || !prepared.rustEligible) return null;
  const { source, context, documentId, definition, args, calls } = checked;
  const ownerId = source.sourceAnchor.statementId;
  const occurrences: Omit<MeasurementOccurrenceReceipt, "operands" | "expectedValue" | "sourceOrder">[] = [];
  const origins = compiled.moduleMaterialization?.originByRuntimeElementId;
  if (definition) {
    if (!origins) return null;
    const materializedCalls = [...origins.values()].filter(origin => origin.kind === "moduleInstance" &&
      origin.moduleDefinitionIdentity?.documentId === documentId &&
      origin.moduleDefinitionIdentity.localIdentity === definition.statementId);
    if (!calls.length || materializedCalls.length !== calls.length) return null;
    for (const instance of calls) {
      const runtimeInstancePath = context.runtimePathForInstance([], instance);
      const sourceInstancePath = [instance.statementId];
      const actual = materializedCalls.filter(origin => origin.sourceIdentity?.documentId === documentId &&
        origin.sourceIdentity.localIdentity === instance.statementId &&
        samePath(origin.instancePath, sourceInstancePath) && samePath(origin.runtimeInstancePath, runtimeInstancePath));
      if (actual.length !== 1) return null;
      occurrences.push({ sourceInstancePath, runtimeInstancePath,
        bindingId: moduleScalarBindingIdFor(runtimeInstancePath, definition.statementId, ownerId),
        declarationId: moduleScalarDeclarationVersionIdFor(runtimeInstancePath, definition.statementId, ownerId) });
    }
  } else {
    occurrences.push({ sourceInstancePath: [], runtimeInstancePath: [],
      bindingId: bindingIdForStableStatementId(ownerId), declarationId: ownerId });
  }
  const receipts: MeasurementOccurrenceReceipt[] = [];
  for (const occurrence of occurrences) {
    const version=measurementBindingPublicationPlan(compiled,prepared,occurrence.bindingId);
    const initializer = record(version?.initializer);
    const builtin = record(initializer?.target);
    const lowered = initializer?.args;
    if (version?.declarationId !== occurrence.declarationId || typeof version.sourceOrder !== "number" ||
        version.declaredType.kind!=="number" || initializer?.kind !== "call" || builtin?.kind !== "builtin" || builtin.name !== source.builtin ||
        !Array.isArray(lowered) || lowered.length !== source.slots.length) return null;
    const operands: OperandReceipt[] = [];
    for (const slot of source.slots) {
      const arg = args.get(slot.ordinal);
      const authored = arg?.reference.target;
      const expectedInterface = slot.target.expectedGeometryInterface;
      const actual = record(lowered[slot.ordinal]);
      const runtimeTarget = checkedRuntimeTarget(actual?.target);
      if (authored?.kind !== "sourceGeometry" || (expectedInterface !== "path" && expectedInterface !== "point") ||
          actual?.kind !== "geometryReference" || actual.expectedGeometryType !== expectedInterface ||
          !runtimeTarget || !samePath(authored.stagePath, runtimeTarget.stagePath) ||
          authored.pointKey !== runtimeTarget.pointKey || !prepared.input.elements.some(element => element.id === runtimeTarget.statementId)) return null;
      if (definition) {
        const origin = origins?.get(runtimeTarget.statementId);
        if (origin?.kind !== "moduleBody" || origin.sourceIdentity?.documentId !== documentId ||
            origin.sourceIdentity.localIdentity !== authored.statementId || origin.sourceStatementIndex !== authored.statementIndex ||
            origin.moduleDefinitionIdentity?.documentId !== documentId || origin.moduleDefinitionIdentity.localIdentity !== definition.statementId ||
            !samePath(origin.instancePath, occurrence.sourceInstancePath) || !samePath(origin.runtimeInstancePath, occurrence.runtimeInstancePath)) return null;
      } else if (compiled.sourceElementsByStatementIndex.get(authored.statementIndex)?.id !== runtimeTarget.statementId ||
          origins?.has(runtimeTarget.statementId)) return null;
      operands.push({ ordinal: slot.ordinal, documentId, sourceStatementId: authored.statementId, runtimeTarget, expectedInterface });
    }
    const expectedValue = checkedValue(source, operands, prepared, evaluation, version.sourceOrder);
    const actual = checkedScalarPublication(evaluation.computedScalarBindings?.get(occurrence.bindingId),version.declaredType);
    if (expectedValue === null || !actual || actual.value.kind !== "number" ||
        Math.abs(expectedValue - actual.value.value) > 1e-10) return null;
    receipts.push({ ...occurrence, operands, expectedValue, sourceOrder: version.sourceOrder });
  }
  return { source, documentId, ...(definition ? { definitionId: definition.statementId } : {}), occurrences: receipts };
};

export type MeasurementReplacementProposal = {
  replacement: string;
  ordinal: number;
  occurrences: readonly MeasurementOccurrenceReceipt[];
  candidateIds: ReadonlySet<string>;
};

/** Reuse ordinary source-anchored candidates. A spelling survives only if
 * every authorized occurrence has one real runtime owner/stage/accessor and
 * the entire proposed tuple is feasible. */
type Representative = {candidateId:string;operand:OperandReceipt;occurrence:MeasurementTupleOccurrence;replacement:string};
const measurementCandidateRows = (
  compiled:CompiledDslDocument,receipt:MeasurementTupleReceipt,target:DslReferencePickTarget,
  candidates:readonly ReferencePickCandidate[],prepared:PreparedRustEvaluation,evaluation:EvaluationResult
) => {
  const byReference = new Map<string, Representative[]>();
  const slot = receipt.source.slots.find(slot=>slot.target.range.from===target.range.from && slot.target.range.to===target.range.to);
  if (!slot || target.sourceAnchor.statementId!==receipt.source.sourceAnchor.statementId ||
      target.sourceAnchor.sourceRevision!==receipt.source.sourceAnchor.sourceRevision)return byReference;
  const resolve=measurementOperandValueResolver(prepared,evaluation);
  for (const candidate of candidates) {
    const origin = compiled.moduleMaterialization?.originByRuntimeElementId.get(candidate.elementId);
    const mapOwner = compiled.statementMap?.byElementId.get(candidate.elementId);
    const sourceId = receipt.definitionId ? origin?.sourceStatementId :
      mapOwner === undefined ? undefined : compiled.statementMap?.statementIdByStatementIndex?.get(mapOwner.statementIndex);
    const sourceIndex = sourceId === undefined ? undefined : compiled.statementMap?.statementIndexByStatementId?.get(sourceId);
    if (sourceIndex === undefined || !sourceId) continue;
    if (receipt.definitionId ? origin?.kind !== "moduleBody" || origin.sourceIdentity?.documentId !== receipt.documentId ||
        origin.sourceIdentity.localIdentity !== sourceId || origin.moduleDefinitionIdentity?.documentId !== receipt.documentId ||
        origin.moduleDefinitionIdentity.localIdentity !== receipt.definitionId :
      origin || compiled.sourceElementsByStatementIndex.get(sourceIndex)?.id !== candidate.elementId) continue;
    const occurrence = receipt.occurrences.filter(o => receipt.definitionId
      ? samePath(o.sourceInstancePath, origin?.instancePath) && samePath(o.runtimeInstancePath, origin?.runtimeInstancePath)
      : o.sourceInstancePath.length === 0);
    if (occurrence.length !== 1) continue;
    const stagePath = referencePickLocalValueStageAt(compiled, target, sourceId, sourceIndex);
    if (!stagePath) continue;
    for (const option of candidate.options) {
      if ((slot.target.expectedGeometryInterface === "point" ? option.kind !== "point" : option.kind !== "geometry") ||
          option.reference.occurrenceIndex !== undefined) continue;
      const expectedInterface = slot.target.expectedGeometryInterface;
      if (expectedInterface !== "point" && expectedInterface !== "path") continue;
      const identity = referencePickSourceIdentityAtTarget(compiled, target, option.reference);
      if (identity?.declarationStatementId !== sourceId || identity.moduleInstanceStatementIds.length ||
          (identity.declarationDocumentId !== undefined && identity.declarationDocumentId !== receipt.documentId)) continue;
      const key = referencePickReferenceKey(option.reference);
      const replacement = referencePickAuthoredText(option.reference, undefined, compiled.stagedRootScalarReferenceRoles);
      const operand: OperandReceipt = { ordinal: slot.ordinal, documentId: receipt.documentId, sourceStatementId: sourceId,
        runtimeTarget: { statementId: candidate.elementId, statementIndex: sourceIndex, geometryType:
          candidate.actualGeometryInterface === "point" ? "point" : "line", stagePath,
          ...(option.reference.pointKey === undefined ? {} : { pointKey: option.reference.pointKey }) }, expectedInterface };
      const value=resolve(operand,occurrence[0]!.sourceOrder);
      const bodyTarget:DrawableTarget={statementId:operand.runtimeTarget.statementId,statementIndex:operand.runtimeTarget.statementIndex,
        geometryType:operand.runtimeTarget.geometryType,stagePath:operand.runtimeTarget.stagePath};
      const body=resolve({...operand,runtimeTarget:bodyTarget,expectedInterface:
        candidate.actualGeometryInterface==="point"?"point":"path"},occurrence[0]!.sourceOrder);
      // The actual evaluated frame must also be the one presented by the
      // existing candidate generator, not a similarly shaped final stage.
      if(!value || body!==candidate.geometry || (option.kind==="point" &&
        (value.kind!=="point" || value.x!==option.point.x || value.y!==option.point.y)))continue;
      const rows = byReference.get(key) ?? [];
      rows.push({ candidateId: candidate.elementId, operand, occurrence: occurrence[0]!, replacement });
      byReference.set(key, rows);
    }
  }
  for(const [key,rows] of byReference) {
    if(rows.length!==receipt.occurrences.length || new Set(rows.map(row=>row.occurrence.bindingId)).size!==receipt.occurrences.length ||
       new Set(rows.map(row=>row.operand.sourceStatementId)).size!==1 || new Set(rows.map(row=>row.replacement)).size!==1) byReference.delete(key);
  }
  return byReference;
};

export const measurementReplacementProposals = (
  compiled: CompiledDslDocument, receipt: MeasurementExecutionReceipt, target: DslReferencePickTarget,
  prepared: PreparedRustEvaluation, evaluation: EvaluationResult, candidates: readonly ReferencePickCandidate[]
): ReadonlyMap<string, MeasurementReplacementProposal> => {
  const slot = receipt.source.slots.find(slot => slot.target.range.from === target.range.from && slot.target.range.to === target.range.to);
  const result = new Map<string, MeasurementReplacementProposal>();
  if (!slot || target.sourceAnchor.statementId !== receipt.source.sourceAnchor.statementId ||
      target.sourceAnchor.sourceRevision !== receipt.source.sourceAnchor.sourceRevision) return result;
  for (const [key, rows] of measurementCandidateRows(compiled,receipt,target,candidates,prepared,evaluation)) {
    const occurrences: MeasurementOccurrenceReceipt[] = [];
    for (const row of rows) {
      const operands = row.occurrence.operands.map(operand => operand.ordinal === slot.ordinal ? row.operand : operand);
      const expectedValue = checkedValue(receipt.source, operands, prepared, evaluation, row.occurrence.sourceOrder);
      if (expectedValue !== null) occurrences.push({ ...row.occurrence, operands, expectedValue });
    }
    if (occurrences.length === rows.length) result.set(key, {
      replacement: rows[0]!.replacement, ordinal: slot.ordinal, occurrences,
      candidateIds: new Set(rows.map(row => row.candidateId))
    });
  }
  return result;
};

/** An authored replacement changes exactly one slot, and keeps every
 * independent occurrence/binding version and retained operand identity. */
const measurementReplacementIdentityMatches = (
  before: MeasurementTupleReceipt,
  proposal: {replacement:string;ordinal:number;occurrences:readonly MeasurementTupleOccurrence[]},
  after: MeasurementTupleReceipt
):boolean => {
  if (before.documentId!==after.documentId || before.definitionId!==after.definitionId ||
    before.source.builtin!==after.source.builtin || before.source.sourceAnchor.statementId!==after.source.sourceAnchor.statementId ||
    before.source.sourceAnchor.scopeId!==after.source.sourceAnchor.scopeId ||
    before.source.slots.length!==after.source.slots.length || proposal.occurrences.length!==after.occurrences.length ||
    !before.source.slots.every(slot=>{
      const next=after.source.slots.find(candidate=>candidate.ordinal===slot.ordinal);
      return next?.source===(slot.ordinal===proposal.ordinal?proposal.replacement:slot.source) &&
        next.target.expectedGeometryInterface===slot.target.expectedGeometryInterface;
    })) return false;
  return proposal.occurrences.every(expected=>{
    const matches=after.occurrences.filter(actual=>actual.bindingId===expected.bindingId);
    const actual=matches[0];
    return matches.length===1 && !!actual && actual.declarationId===expected.declarationId &&
      samePath(actual.sourceInstancePath,expected.sourceInstancePath) && samePath(actual.runtimeInstancePath,expected.runtimeInstancePath) &&
      actual.operands.length===expected.operands.length && expected.operands.every(operand=>{
        const next=actual.operands.find(candidate=>candidate.ordinal===operand.ordinal);
        return next?.documentId===operand.documentId && next.sourceStatementId===operand.sourceStatementId &&
          next.expectedInterface===operand.expectedInterface && next.runtimeTarget.statementId===operand.runtimeTarget.statementId &&
          next.runtimeTarget.pointKey===operand.runtimeTarget.pointKey && samePath(next.runtimeTarget.stagePath,operand.runtimeTarget.stagePath);
      });
  });
};

export const measurementReplacementMatches = (
  before: MeasurementTupleReceipt, proposal: MeasurementReplacementProposal, after: MeasurementExecutionReceipt
):boolean => measurementReplacementIdentityMatches(before,proposal,after) && proposal.occurrences.every(expected=>{
  const actual=after.occurrences.find(actual=>actual.bindingId===expected.bindingId);
  return !!actual && Math.abs(actual.expectedValue-expected.expectedValue)<=1e-10;
});

/** Static dependency closure from the canonical runtime graph, not a read
 * of source names or a geometry-equality heuristic. Dynamic control closure
 * is outside this static completion proof. */
const affectedRuntimeFromSeeds=(compiled:CompiledDslDocument,seeds:{
  bindings?:readonly string[];versions?:readonly string[];elements?:readonly string[];
})=>{
  const graph=compiled.typedDependencyGraph;
  if(!graph)return null;
  const bindings=new Set(seeds.bindings),versions=new Set(seeds.versions),elements=new Set(seeds.elements);
  const stages=new Set<string>(),values=new Set<string>();
  const queue=[...bindings].map(id=>`binding:${id}`).concat([...versions].map(id=>`version:${id}`),[...elements].map(id=>`element:${id}`));
  const seen = new Set(queue);
  for (let i = 0; i < queue.length; i++) {
    for (const edge of graph.reverseByEndpointId.get(queue[i]!) ?? []) {
      if (edge.reason) return null;
      if (edge.requiredness === "conditional") {
        if (edge.activation?.guards.some(guard => guard.staticSelection === "unselected")) continue;
        if (!edge.activation?.guards.every(guard => guard.staticSelection === "selected")) return null;
      }
      const key = typedDependencyEndpointId(edge.from);
      if (seen.has(key)) continue;
      seen.add(key); queue.push(key);
      if (edge.from.kind === "binding") bindings.add(edge.from.id);
      else if (edge.from.kind === "version") { versions.add(edge.from.id); bindings.add(edge.from.bindingId); }
      else if (edge.from.kind === "element") elements.add(edge.from.id);
      else if (edge.from.kind === "geometry-stage") { elements.add(edge.from.ownerId); stages.add(edge.from.id); }
      else if (edge.from.kind === "geometry-value") values.add(edge.from.id);
    }
  }
  return { bindings, versions, elements, stages, values };
};

const measurementAffectedRuntime=(compiled:CompiledDslDocument,receipt:MeasurementExecutionReceipt)=>
  affectedRuntimeFromSeeds(compiled,{bindings:receipt.occurrences.map(o=>o.bindingId),versions:receipt.occurrences.map(o=>o.declarationId)});

/** Only the actual static dependent closure may change after a shared
 * measurement replacement. All unaffected publications remain identical. */
export const measurementRetainedEvaluationMatches = (
  beforeCompiled: CompiledDslDocument, beforeReceipt: MeasurementExecutionReceipt, beforePrepared:PreparedRustEvaluation,before: EvaluationResult,
  afterCompiled: CompiledDslDocument, afterReceipt: MeasurementExecutionReceipt, afterPrepared:PreparedRustEvaluation,after: EvaluationResult,
  equal: (a: unknown, b: unknown) => boolean
): boolean => {
  const a = measurementAffectedRuntime(beforeCompiled, beforeReceipt);
  const b = measurementAffectedRuntime(afterCompiled, afterReceipt);
  if (!a || !b || before.errors.length || after.errors.length || before.geometryValueErrors?.length || after.geometryValueErrors?.length) return false;
  // Affected scalar rows may change value, not their independently
  // declared type or validity. Retained unpublished rows still use the
  // existing exact key census; no synthetic publication is required.
  const checkAffected=(compiled:CompiledDslDocument,prepared:PreparedRustEvaluation,evaluation:EvaluationResult,affected:ReadonlySet<string>)=>
    prepared.rustEligible&&[...evaluation.computedScalarBindings??[]].every(([id,actual])=>{
      if(!affected.has(id))return true;
      const plan=measurementBindingPublicationPlan(compiled,prepared,id);
      return !!plan&&!!checkedScalarPublication(actual,plan.declaredType,equal);
    });
  if(!checkAffected(beforeCompiled,beforePrepared,before,a.bindings)||
     !checkAffected(afterCompiled,afterPrepared,after,b.bindings))return false;
  const retainMap = <K extends string, V>(
    old: ReadonlyMap<K,V> | undefined, next: ReadonlyMap<K,V> | undefined, oldAffected: ReadonlySet<string>, nextAffected: ReadonlySet<string>
  ) => {
    if (!old || !next) return old === next;
    if (old.size !== next.size || [...old.keys()].some(key => !next.has(key))) return false;
    return [...old].every(([key,value]) => oldAffected.has(key) && nextAffected.has(key) || equal(value,next.get(key)));
  };
  return retainMap(before.computedGeometry, after.computedGeometry, a.elements, b.elements) &&
    retainMap(before.preMutationGeometry, after.preMutationGeometry, a.elements, b.elements) &&
    retainMap(before.transformationStageGeometry, after.transformationStageGeometry, a.stages, b.stages) &&
    retainMap(before.computedGeometryValues, after.computedGeometryValues, a.values, b.values) &&
    retainMap(before.computedScalarBindings, after.computedScalarBindings, a.bindings, b.bindings) &&
    equal(before.evaluatedElementIds, after.evaluatedElementIds) &&
    equal(before.effectiveEnabledElementIds, after.effectiveEnabledElementIds) &&
    equal(before.effectiveVisibleElementIds, after.effectiveVisibleElementIds);
};

export type MeasurementDraftReceipt = MeasurementTupleReceipt & {
  excludedStatementIds: ReadonlySet<string>;
  /** Positional native checkpoint keys of the execution-only root. */
  stageIdentity?: ReadonlyMap<string,string>;
};

/** Use the original authored lexical/index facts and only the projected
 * current execution geometry. The omitted scalar never becomes a drawable
 * or a formal Source document. */
export const measurementDraftCandidateCompiled = (compiled: CompiledDslDocument): CompiledDslDocument | null => {
  const draft=compiled.unassignedReferenceDraft;
  if(!draft?.measurementSource || compiled.document!==null || !draft.compiled.document)return null;
  return {...compiled,document:draft.compiled.document,
    moduleMaterialization:draft.compiled.moduleMaterialization,moduleGeometryRuntime:draft.compiled.moduleGeometryRuntime};
};

export const measurementDraftTupleReceiptFor = (
  compiled:CompiledDslDocument,prepared:PreparedRustEvaluation,evaluation:EvaluationResult
):MeasurementDraftReceipt|null=>{
  const draft=compiled.unassignedReferenceDraft;
  const proof=draft?.measurementSource;
  const execution=draft?.compiled;
  const context=compiled.moduleRuntimeContext;
  const index=proof && compiled.statementMap?.statementIndexByStatementId?.get(proof.scalarId);
  const source=index!==undefined && wholeMeasurementSourceOwnerFor(compiled,index);
  if(!draft||!proof||!execution?.document||!context?.graph.valid||!source||!prepared.rustEligible||
     compiled.document!==null||context.rootDocumentId!==proof.documentId||source.builtin!==proof.builtin||
     source.sourceAnchor.scopeId!==proof.scopeId||source.sourceAnchor.statementId!==proof.scalarId||
     !draft.excludedStatementIds.has(proof.scalarId)|| source.slots.filter(slot=>slot.state==="hole").length!==proof.slots.length ||
     source.slots.filter(slot=>slot.state==="occupied").length!==proof.fixedOperands.length||evaluation.errors.length)return null;
  const origins=execution.moduleMaterialization?.originByRuntimeElementId;
  const calls=[...(origins?.values()??[])].filter(origin=>origin.kind==="moduleInstance" &&
    origin.moduleDefinitionIdentity?.documentId===proof.documentId && origin.moduleDefinitionIdentity.localIdentity===proof.definitionId);
  if(proof.definitionId?(calls.length!==proof.calls.length||!proof.calls.length):proof.calls.length!==0)return null;
  const resolve=measurementOperandValueResolver(prepared,evaluation);
  const occurrences:MeasurementTupleOccurrence[]=[];
  for(const call of proof.definitionId?proof.calls:[undefined]){
    const sourceInstancePath=call?[call.instanceId]:[],runtimeInstancePath=call?.runtimeInstancePath??[];
    if(call){
      const actual=calls.filter(origin=>origin.sourceIdentity?.documentId===proof.documentId &&
        origin.sourceIdentity.localIdentity===call.instanceId && samePath(origin.instancePath,sourceInstancePath) &&
        samePath(origin.runtimeInstancePath,runtimeInstancePath));
      if(actual.length!==1)return null;
    }
    const bindingId=proof.definitionId?moduleScalarBindingIdFor(runtimeInstancePath,proof.definitionId,proof.scalarId):bindingIdForStableStatementId(proof.scalarId);
    const declarationId=proof.definitionId?moduleScalarDeclarationVersionIdFor(runtimeInstancePath,proof.definitionId,proof.scalarId):proof.scalarId;
    if(prepared.input.bindingVersions?.versions.some(version=>version.bindingId===bindingId) ||
       prepared.input.scalarProgram?.statements.some(statement=>statement.bindingId===bindingId)||
       evaluation.computedScalarBindings?.has(bindingId))return null;
    const operands:OperandReceipt[]=[];
    for(const fixed of proof.fixedOperands){
      const authoredIndex=compiled.statementMap?.statementIndexByStatementId?.get(fixed.sourceStatementId);
      if(authoredIndex===undefined)return null;
      let runtimeId:string|undefined;
      if(proof.definitionId){
        const hits=[...(origins??[])].filter(([,origin])=>origin.kind==="moduleBody" &&
          origin.sourceIdentity?.documentId===proof.documentId && origin.sourceIdentity.localIdentity===fixed.sourceStatementId &&
          origin.moduleDefinitionIdentity?.documentId===proof.documentId && origin.moduleDefinitionIdentity.localIdentity===proof.definitionId &&
          samePath(origin.instancePath,sourceInstancePath) && samePath(origin.runtimeInstancePath,runtimeInstancePath));
        const projectedIndex=execution.statementMap?.statementIndexByStatementId?.get(fixed.sourceStatementId);
        if(hits.length!==1||projectedIndex===undefined||hits[0]?.[1].sourceStatementIndex!==projectedIndex)return null;
        runtimeId=hits[0]?.[0];
      }else{
        runtimeId=compiled.sourceElementsByStatementIndex.get(authoredIndex)?.id;
        const projectedIndex=execution.statementMap?.statementIndexByStatementId?.get(fixed.sourceStatementId);
        if(!runtimeId||origins?.has(runtimeId)||projectedIndex===undefined||
           execution.sourceElementsByStatementIndex.get(projectedIndex)?.id!==runtimeId)return null;
      }
      const slot=source.slots.find(slot=>slot.ordinal===fixed.ordinal);
      if(!runtimeId||!fixed.stagePath||slot?.state!=="occupied"||slot.source!==fixed.source||
         slot.target.expectedGeometryInterface!==fixed.geometryInterface||
         !prepared.input.elements.some(element=>element.id===runtimeId))return null;
      const operand:OperandReceipt={ordinal:fixed.ordinal,documentId:proof.documentId,sourceStatementId:fixed.sourceStatementId,
        runtimeTarget:{statementId:runtimeId,statementIndex:authoredIndex,geometryType:
          fixed.geometryInterface==="point"&&!fixed.pointKey?"point":"line",stagePath:fixed.stagePath,
          ...(fixed.pointKey?{pointKey:fixed.pointKey}:{})},expectedInterface:fixed.geometryInterface};
      if(!resolve(operand,index))return null;
      operands.push(operand);
    }
    occurrences.push({sourceInstancePath,runtimeInstancePath,bindingId,declarationId,sourceOrder:index,operands});
  }

  const stageIdentity=proof.definitionId?undefined:canonicalTransformationStageIdentity(execution);
  if(!proof.definitionId&&!stageIdentity)return null;
  return {source,documentId:proof.documentId,...(proof.definitionId?{definitionId:proof.definitionId}:{}),occurrences,
    excludedStatementIds:draft.excludedStatementIds,...(stageIdentity?{stageIdentity}:{})};
};

export type MeasurementDraftProposal = {
  replacement:string;
  ordinal:number;
  occurrences:readonly MeasurementTupleOccurrence[];
  candidateIds:ReadonlySet<string>;
  completion?:MeasurementReplacementProposal;
};

/** Evaluate partial-tuple existence by testing the common path/point
 * incidence in every occurrence. Fixed roles are preserved; no independent
 * choice per occurrence and no Cartesian search over both point slots. */
export const measurementDraftReplacementProposals = (
  candidateCompiled:CompiledDslDocument,receipt:MeasurementDraftReceipt,target:DslReferencePickTarget,
  prepared:PreparedRustEvaluation,evaluation:EvaluationResult,catalogs:ReadonlyMap<number,readonly ReferencePickCandidate[]>
):ReadonlyMap<string,MeasurementDraftProposal>=>{
  const selected=receipt.source.slots.find(slot=>slot.target.range.from===target.range.from && slot.target.range.to===target.range.to);
  const result=new Map<string,MeasurementDraftProposal>();
  if(!selected)return result;
  const rowsByOrdinal=new Map(receipt.source.slots.map(slot=>[slot.ordinal,
    measurementCandidateRows(candidateCompiled,receipt,slot.target,catalogs.get(slot.ordinal)??[],prepared,evaluation)]));
  const resolve=measurementOperandValueResolver(prepared,evaluation);
  type Choice=ReadonlyMap<string,OperandReceipt>;
  const catalogChoices=new Map([...rowsByOrdinal].map(([ordinal,byKey])=>[ordinal,new Map([...byKey].map(
    ([key,rows])=>[key,new Map(rows.map(row=>[row.occurrence.bindingId,row.operand])) as Choice]))]));
  const fixedChoices=new Map<number,Choice>();
  for(const slot of receipt.source.slots){
    if(slot.ordinal===selected.ordinal || slot.state==="hole")continue;
    const entries=receipt.occurrences.flatMap(occurrence=>{
      const operand=occurrence.operands.find(operand=>operand.ordinal===slot.ordinal);
      return operand?[[occurrence.bindingId,operand] as const]:[];
    });
    if(entries.length!==receipt.occurrences.length)return result;
    fixedChoices.set(slot.ordinal,new Map(entries));
  }
  const choicesFor=(ordinal:number,selectedChoice:Choice):readonly Choice[]=>
    ordinal===selected.ordinal?[selectedChoice]:fixedChoices.has(ordinal)?[fixedChoices.get(ordinal)!]:
      [...catalogChoices.get(ordinal)?.values()??[]];
  const valueByOperand=new Map<OperandReceipt,ComputedGeometry | ComputedGeometryValue | null>();
  const valueFor=(operand:OperandReceipt|undefined,sourceOrder:number)=>{
    if(!operand)return null;
    if(!valueByOperand.has(operand))valueByOperand.set(operand,resolve(operand,sourceOrder));
    return valueByOperand.get(operand)??null;
  };
  const available=(choice:Choice,point:boolean)=>receipt.occurrences.every(o=>{
    const value=valueFor(choice.get(o.bindingId),o.sourceOrder);
    return !!value && (point?value.kind==="point":value.kind!=="point");
  });
  const membership=new Map<Choice,Map<Choice,boolean>>();
  const onPath=(path:Choice,point:Choice)=>{
    const byPoint=membership.get(path)??new Map<Choice,boolean>();
    if(!membership.has(path))membership.set(path,byPoint);
    if(!byPoint.has(point))byPoint.set(point,receipt.occurrences.every(o=>{
      const geometry=valueFor(path.get(o.bindingId),o.sourceOrder);
      const position=valueFor(point.get(o.bindingId),o.sourceOrder);
      return !!geometry && position?.kind==="point" && pathDistance(geometry,position,position).ok;
    }));
    return byPoint.get(point)===true;
  };
  for(const [key,rows] of rowsByOrdinal.get(selected.ordinal)??[]){
    const selectedChoice=catalogChoices.get(selected.ordinal)?.get(key);
    if(!selectedChoice)continue;
    const feasible=receipt.source.builtin==="pathDistance"
      ? choicesFor(0,selectedChoice).some(path=>choicesFor(1,selectedChoice).some(point=>onPath(path,point)) &&
          choicesFor(2,selectedChoice).some(point=>onPath(path,point)))
      : choicesFor(0,selectedChoice).some(point=>available(point,true)) && choicesFor(1,selectedChoice).some(point=>available(point,true));
    if(!feasible)continue;
    const occurrences=receipt.occurrences.map(occurrence=>({...occurrence,operands:[
      ...occurrence.operands.filter(operand=>operand.ordinal!==selected.ordinal),selectedChoice.get(occurrence.bindingId)!
    ]}));
    const candidateIds=new Set(rows.map(row=>row.candidateId));
    let completion:MeasurementReplacementProposal|undefined;
    if(occurrences.every(occurrence=>occurrence.operands.length===receipt.source.slots.length)){
      const complete:MeasurementOccurrenceReceipt[]=[];
      for(const occurrence of occurrences){
        const expectedValue=checkedValue(receipt.source,occurrence.operands,prepared,evaluation,occurrence.sourceOrder);
        if(expectedValue!==null)complete.push({...occurrence,expectedValue});
      }
      if(complete.length!==occurrences.length)continue;
      completion={replacement:rows[0]!.replacement,ordinal:selected.ordinal,occurrences:complete,candidateIds};
    }
    result.set(key,{replacement:rows[0]!.replacement,ordinal:selected.ordinal,occurrences,candidateIds,...(completion?{completion}:{})});
  }
  return result;
};

/** Check that a second partial projection changed only the selected authored
 * operand, retained every fixed identity and withheld the same closure. */
export const measurementDraftTransitionMatches = (
  before:MeasurementDraftReceipt,proposal:MeasurementDraftProposal,after:MeasurementDraftReceipt,
  beforeEvaluation:EvaluationResult,afterEvaluation:EvaluationResult,equal:(a:unknown,b:unknown)=>boolean
):boolean => {
  if(proposal.completion || !equal(before.excludedStatementIds,after.excludedStatementIds) ||
    !measurementReplacementIdentityMatches(before,proposal,after))return false;
  return !beforeEvaluation.errors.length && !afterEvaluation.errors.length &&
    equal(beforeEvaluation.computedGeometry,afterEvaluation.computedGeometry)&&
    equal(beforeEvaluation.preMutationGeometry,afterEvaluation.preMutationGeometry)&&
    equal(beforeEvaluation.transformationStageGeometry,afterEvaluation.transformationStageGeometry)&&
    equal(beforeEvaluation.computedGeometryValues,afterEvaluation.computedGeometryValues)&&
    equal(beforeEvaluation.computedScalarBindings,afterEvaluation.computedScalarBindings)&&
    equal(beforeEvaluation.effectiveVisibleElementIds,afterEvaluation.effectiveVisibleElementIds)&&
    equal(beforeEvaluation.effectiveEnabledElementIds,afterEvaluation.effectiveEnabledElementIds)&&
    equal(beforeEvaluation.evaluatedElementIds,afterEvaluation.evaluatedElementIds);
};

/** A release is a required publication, not merely permission for an extra
 * result row. The compiler's completed runtime plan supplies the census;
 * evaluator status/geometry rows must independently agree with that census. */
const measurementReleasePublicationsMatch = (
  completed:CompiledDslDocument,prepared:PreparedRustEvaluation,
  affected:NonNullable<ReturnType<typeof measurementAffectedRuntime>>,
  excludedOwner:(id:string)=>boolean,before:EvaluationResult,after:EvaluationResult,
  equal:(a:unknown,b:unknown)=>boolean
):boolean=>{
  if(!prepared.rustEligible || !completed.document || !after.evaluatedElementIds ||
    !after.effectiveEnabledElementIds || !after.effectiveVisibleElementIds)return false;
  const input=prepared.input;
  const elements=new Map(input.elements.map(element=>[element.id,element]));
  const gates=(input.propertyBindings??[]).filter(entry=>entry.parameterKey==="enabled"||entry.parameterKey==="visible");
  const released=input.elements.filter(element=>excludedOwner(element.id));
  if(released.some(element=>!affected.elements.has(element.id)))return false;
  const relevant=new Set<string>();
  for(const {id} of released){
    let element=elements.get(id);
    if(!element)return false;
    while(element){
      if(relevant.has(element.id))break;
      relevant.add(element.id);
      if(element.type==="forGroup")return false;
      if(!element.parentGroupId)break;
      element=elements.get(element.parentGroupId);
      if(!element)return false;
    }
  }
  // Gate expressions are evaluated by the existing typed property
  // materializer using the actual immutable native binding publications. A
  // deferred/mutable/dynamic binding without a linear version is not proof.
  const resolveBinding=(id:string):ScalarEvaluation=>{
    const binding=measurementBindingPublicationPlan(completed,prepared,id);
    const actual=binding?.linear&&checkedScalarPublication(after.computedScalarBindings?.get(id),binding.declaredType,equal);
    if(actual)return actual;
    return {status:"error",type:{kind:"boolean"},issueCode:"missing-release-gate-binding"};
  };
  const gated=[];
  for(const element of input.elements){
    const entries=relevant.has(element.id)?gates.filter(gate=>gate.elementId===element.id):[];
    const materialized=materializePropertyBoundElement(element,entries,resolveBinding);
    if(!materialized.ok)return false;
    gated.push(materialized.element);
  }
  const activities=effectiveElementActivityById(gated,input.drawingModifiers);
  const geometryMatches=(id:string,value:ComputedGeometry|undefined)=>{
    const element=elements.get(id);
    return !!element && !!value && value.elementId===id && value.name===element.name &&
      (isPointElement(element) ? value.kind==="point"&&Number.isFinite(value.x)&&Number.isFinite(value.y) :
        element.type==="text"?value.kind==="text"&&typeof value.text==="string"&&Number.isFinite(value.fontSize)&&
          (value.anchor===null||Number.isFinite(value.anchor.x)&&Number.isFinite(value.anchor.y)):
        isLineLikeElement(element)&&value.kind!=="point"&&value.kind!=="text"&&value.kind!=="image"&&Number.isFinite(value.length));
  };
  for(const {id} of released){
    const element=elements.get(id),activity=activities.get(id)?.activity;
    if(!element||!activity)return false;
    // A retained conditional controller must publish the same proven branch
    // as the execution-only projection. A newly released controlling branch
    // requires a separate activation proof. Native visibility and condition
    // inactivity are independent receipts (inactive children may be visible).
    let inactive=false;
    for(let child=element;child.parentGroupId;){
      const parent=elements.get(child.parentGroupId);
      if(!parent)return false;
      if(parent.type==="conditionalGroup"){
        const prior=before.conditionEvaluationTraces?.get(parent.id);
        const next=after.conditionEvaluationTraces?.get(parent.id);
        if(!prior||!next||!equal(prior,next)||prior.finalEvaluation.status!=="ok"||prior.finalEvaluation.value.kind!=="boolean")return false;
        if((child.conditionalBranch??"then")!==(prior.finalEvaluation.value.value?"then":"else"))inactive=true;
      }
      child=parent;
    }
    const enabled=activityAllowsEvaluation(activity)&&!inactive;
    if(!after.evaluatedElementIds.has(id)||!after.conditionInactiveElementIds||after.conditionInactiveElementIds.has(id)!==inactive ||
       after.effectiveEnabledElementIds.has(id)!==enabled ||
       after.effectiveVisibleElementIds.has(id)!==activityAllowsDrawing(activity))return false;
    const geometry=after.computedGeometry.get(id),capture=after.preMutationGeometry?.get(id);
    if(!enabled){if(geometry||capture)return false;continue;}
    if(!geometryMatches(id,geometry)||!geometryMatches(id,capture))return false;
    const plans=completed.typedDependencyGraph?.transformationPlans.filter(plan=>plan.ownerIds.includes(id))??[];
    if(!plans.length&&!equal(geometry,capture))return false;
  }
  for(const id of affected.bindings){
    if(before.computedScalarBindings?.has(id))continue;
    const binding=measurementBindingPublicationPlan(completed,prepared,id);
    if(!binding)return false;
    if(!checkedScalarPublication(after.computedScalarBindings?.get(id),binding.declaredType,equal))return false;
  }
  for(const id of affected.values){
    const entry=input.geometryValueProgram?.find(entry=>geometryValueOccurrenceKey(entry.occurrence)===id);
    if(!entry)return false;
    const key=geometryValueOccurrenceKey(entry.occurrence);
    if(before.computedGeometryValues?.has(key))continue;
    const actual=after.computedGeometryValues?.get(key);
    if(entry.lazy||!actual||!equal(actual.occurrence,entry.occurrence)||
       (entry.declaredInterfaceType==="point")!==(actual.value.kind==="point"))return false;
  }
  for(const plan of completed.typedDependencyGraph?.transformationPlans??[]){
    for(const stage of plan.outputStages){
      const key=transformationStageKey(stage.ownerId,stage.occurrenceIndex,stage.stagePath);
      if(!affected.stages.has(key)||before.transformationStageGeometry?.has(key))continue;
      if(!geometryMatches(stage.ownerId,after.transformationStageGeometry?.get(key)))return false;
    }
  }
  return true;
};

/** Completing the last hole may release only the authored withheld closure
 * independently reached from the real completed scalar bindings. Retained
 * geometry and values cannot change during that release. */
const draftReleaseRetentionMatches=(
  previous:{excludedStatementIds:ReadonlySet<string>;stageIdentity?:ReadonlyMap<string,string>},
  beforeEvaluation:EvaluationResult,completed:CompiledDslDocument,
  affected:NonNullable<ReturnType<typeof affectedRuntimeFromSeeds>>,prepared:PreparedRustEvaluation,after:EvaluationResult,
  equal:(a:unknown,b:unknown)=>boolean
):boolean=>{
  if(!completed.statementMap||beforeEvaluation.errors.length||after.errors.length||
     beforeEvaluation.geometryValueErrors?.length||after.geometryValueErrors?.length)return false;
  const excludedOwner=(id:string)=>{
    const owner=sourceOwnerForRuntimeElementId({...completed,statementMap:completed.statementMap!},id);
    return !!owner&&previous.excludedStatementIds.has(owner.sourceStatementId);
  };
  const releasedElement=(id:string)=>affected.elements.has(id)&&excludedOwner(id);
  const retain=<K extends string,V>(old:ReadonlyMap<K,V>|undefined,next:ReadonlyMap<K,V>|undefined,
    release:(key:K)=>boolean)=>{
    if(!next)return !old;
    return [...old??[]].every(([key,value])=>next.has(key)&&equal(value,next.get(key)))&&
      [...next.keys()].every(key=>!!old?.has(key)||release(key));
  };
  const retainSet=(old:ReadonlySet<string>|undefined,next:ReadonlySet<string>|undefined)=>{
    if(!old||!next)return old===next;
    return [...old].every(id=>next.has(id))&&[...next].every(id=>old.has(id)||releasedElement(id));
  };
  let retainedStages:boolean;
  if(previous.stageIdentity){
    const finalIdentity=canonicalTransformationStageIdentity(completed);
    if(!finalIdentity)return false;
    const project=(map:EvaluationResult["transformationStageGeometry"],identity:ReadonlyMap<string,string>)=>{
      if(!map)return null;
      const result=new Map<string,ComputedGeometry>();
      for(const [key,value] of map){
        const canonical=identity.get(key);
        if(!canonical||result.has(canonical))return null;
        result.set(canonical,value);
      }
      return result;
    };
    const old=project(beforeEvaluation.transformationStageGeometry,previous.stageIdentity),next=project(after.transformationStageGeometry,finalIdentity);
    const allowed=new Set([...affected.stages].map(key=>finalIdentity.get(key)).filter((key):key is string=>!!key));
    retainedStages=!!old&&!!next&&retain(old,next,key=>allowed.has(key));
  }else retainedStages=retain(beforeEvaluation.transformationStageGeometry,after.transformationStageGeometry,key=>affected.stages.has(key));
  return retainedStages&&measurementReleasePublicationsMatch(completed,prepared,affected,excludedOwner,beforeEvaluation,after,equal)&&
    retain(beforeEvaluation.computedGeometry,after.computedGeometry,releasedElement)&&
    retain(beforeEvaluation.preMutationGeometry,after.preMutationGeometry,releasedElement)&&
    retain(beforeEvaluation.computedGeometryValues,after.computedGeometryValues,key=>affected.values.has(key))&&
    retain(beforeEvaluation.computedScalarBindings,after.computedScalarBindings,key=>affected.bindings.has(key))&&
    retainSet(beforeEvaluation.evaluatedElementIds,after.evaluatedElementIds)&&
    retainSet(beforeEvaluation.effectiveEnabledElementIds,after.effectiveEnabledElementIds)&&
    retainSet(beforeEvaluation.effectiveVisibleElementIds,after.effectiveVisibleElementIds)&&
    retainSet(beforeEvaluation.conditionInactiveElementIds,after.conditionInactiveElementIds);
};


export const measurementDraftCompletionRetentionMatches = (
  before:MeasurementDraftReceipt,beforeEvaluation:EvaluationResult,
  completed:CompiledDslDocument,receipt:MeasurementExecutionReceipt,prepared:PreparedRustEvaluation,after:EvaluationResult,
  equal:(a:unknown,b:unknown)=>boolean
):boolean=>{
  const affected=measurementAffectedRuntime(completed,receipt);
  return !!affected&&draftReleaseRetentionMatches(before,beforeEvaluation,completed,affected,prepared,after,equal);
};

/** A different obligation can release its static owner while the exact
 * measurement remains unpublished. Reuse the same required publication and
 * retained-result census from canonical runtime seeds, never native claims. */
export const measurementContinuingDraftReleaseMatches=(
  beforeCompiled:CompiledDslDocument,beforeExcluded:ReadonlySet<string>,before:EvaluationResult,
  completed:CompiledDslDocument,afterExcluded:ReadonlySet<string>,prepared:PreparedRustEvaluation,after:EvaluationResult,
  equal:(a:unknown,b:unknown)=>boolean
):boolean=>{
  if(!beforeCompiled.document||!completed.document||!completed.statementMap||
     [...afterExcluded].some(id=>!beforeExcluded.has(id)))return false;
  const releasedSourceIds=new Set([...beforeExcluded].filter(id=>!afterExcluded.has(id)));
  const ownerFor=(id:string)=>sourceOwnerForRuntimeElementId({...completed,statementMap:completed.statementMap!},id);
  const released=completed.document.elements.filter(element=>{
    const owner=ownerFor(element.id);
    return !!owner&&releasedSourceIds.has(owner.sourceStatementId);
  });
  if(!released.length||released.some(element=>!prepared.input.elements.some(candidate=>candidate.id===element.id)))return false;
  const affected=affectedRuntimeFromSeeds(completed,{elements:released.map(element=>element.id)});
  if(!affected)return false;
  // Every released authored source owner must be represented by the new
  // executable graph. A scalar dependent reached through the ordinary
  // drawable is required independently of native results.
  for(const id of releasedSourceIds){
    const index=completed.statementMap.statementIndexByStatementId?.get(id);
    const statement=index===undefined?undefined:completed.statements[index];
    if(!statement)return false;
    if(statement.kind==="element"){
      if(!released.some(element=>ownerFor(element.id)?.sourceStatementId===id))return false;
    }else if(statement.kind==="typedDeclaration"&&statement.valueType?.kind==="number"){
      const definition=completed.moduleSemanticAnalysis?.definitions.find(candidate=>
        candidate.localScalars.some(scalar=>scalar.statementId===id&&scalar.statementIndex===index));
      if(definition){
        const calls=[...(completed.moduleMaterialization?.originByRuntimeElementId.values()??[])].filter(origin=>
          origin.kind==="moduleInstance"&&origin.moduleDefinitionIdentity?.documentId===completed.moduleRuntimeContext?.rootDocumentId&&
          origin.moduleDefinitionIdentity?.localIdentity===definition.statementId);
        if(!calls.length||calls.some(origin=>!origin.runtimeInstancePath||
           !affected.bindings.has(moduleScalarBindingIdFor(origin.runtimeInstancePath,definition.statementId,id))))return false;
      }else if(!affected.bindings.has(bindingIdForStableStatementId(id)))return false;
    }else return false;
  }
  const stageIdentity=completed.moduleMaterialization?undefined:canonicalTransformationStageIdentity(beforeCompiled);
  if(!completed.moduleMaterialization&&!stageIdentity)return false;
  return draftReleaseRetentionMatches({excludedStatementIds:releasedSourceIds,...(stageIdentity?{stageIdentity}:{})},
    before,completed,affected,prepared,after,equal);
};
