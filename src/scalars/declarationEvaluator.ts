import type { ScalarInspectionCapture } from "./scalarInspection";
// Evaluates a ScalarProgram's const declarations to their immutable value
// using the pure expression evaluator. This
// module never parses source, never re-resolves a binding name, && never
// re-derives forward/self/cycle/eligibility diagnostics.
//
// The evaluation strategy uses an on-demand resolver with stable-result
// memoization
// (`createLazyScalarProgramEvaluator`) rather than a single eager left-to-right
// sweep:
// a binding's initializer is evaluated the first time something asks for it
// (suspending on reached dependencies) rather than always in
// array order up front. This lets a caller (the per-element evaluation loop)
// ask for a specific binding's value mid-run, without re-evaluating the whole
// program. Stable results are evaluated once; transient unavailable geometry
// results remain retryable as graph predecessors become ready. A
// compiled ScalarProgram retains compiler-resolved binding identities and
// canonical dependency semantics. The runtime guard reports a selected cycle
// explicitly, while inactive lazy dependencies remain untouched.
// `evaluateScalarProgram`
// still exists with its original signature && byte-identical output (same
// map, same insertion order) - it walks `program.statements` in array order,
// pulling each value from the resolver, so callers that only need the
// whole-document result never see a difference from the prior array-order
// construction.
//
// Immutable statement-for execution and Rust evaluation are handled by their
// respective compilation/runtime paths rather than this declaration evaluator.

import type { BindingId } from "@nuinuicad/nui-language";
import {
  evaluateTypedExpression,
  geometryPresenceEvaluation,
  createTypedExpressionEvaluation,
  ScalarBindingDemand,
  GeometryMaterializationDemand,
  type GeometryMaterializationService,
  type GeometryBuiltinTargetLookupResult,
  type GeometryCollectionEndpointLookupResult,
  type ScalarEvaluationEnvironment
} from "./expressionEvaluator";
import { ascendingRangeValues, type ScalarProgram, type ScalarProgramCollection, type ScalarProgramStatement } from "@nuinuicad/nui-language";
import type { ScalarEvaluation } from "@nuinuicad/nui-language";
import { scalarValueMatchesType, type ScalarExpressionType, type ScalarType } from "@nuinuicad/nui-language";
import { isScalarExpressionTypeAssignable, scalarExpressionTypesEqual } from "@nuinuicad/nui-language";
import type {
  ScalarExpressionResolvedGeometryTarget,
  ScalarExpressionResolvedOptionalMemberTarget,
  TypedScalarGeometryPropertyReferenceNode
} from "@nuinuicad/nui-language";

type GeometryCollectionEndpointResolver = (
  target: Extract<ScalarExpressionResolvedGeometryTarget, { kind: "geometryCollectionIndex" }>,
  index: number,
  sourceOrder: number
) => GeometryCollectionEndpointLookupResult;

export type ScalarProgramEvaluation = {
  /** One entry per evaluated `declare` statement, keyed by its bindingId. */
  resultsByBindingId: ReadonlyMap<BindingId, ScalarEvaluation>;
};

export type LazyScalarProgramEvaluator = {
  /**
   * Resolves a single binding's value, evaluating its initializer on first
   * ask && caching stable results for subsequent asks (including asks made
   * recursively while resolving a different binding's initializer). A
   * transient unavailable geometry result remains retryable.
   */
  resolve: (bindingId: BindingId) => ScalarEvaluation;
  peek:(bindingId:BindingId)=>ScalarEvaluation|undefined;
  collectionResolver?: ScalarProgramCollectionResolver;
};

export type LoopMemberRecordResolver=(source:Extract<ScalarProgramCollection,{kind:"loopMemberRecord"}>,ordinal:number|null)=>ScalarProgramCollectionSnapshot|undefined;
export type ScalarProgramCollectionResolver = {
  environmentFor: (sourceOrder: number, localBindings?: ReadonlyMap<BindingId, ScalarEvaluation>, collectionCarrySnapshots?: ReadonlyMap<string, ScalarProgramCollectionSnapshot>) => Pick<ScalarEvaluationEnvironment, "lookupCollectionIndex" | "lookupCollectionLength" | "lookupCollectionLengthEvaluation" | "lookupOptionalMember" | "lookupGeometryCollectionEndpoint" | "lookupLoopMember">;
  selectMatchCollectionValue: (collectionValueId: string, localBindings?: ReadonlyMap<BindingId, ScalarEvaluation>, collectionCarrySnapshots?: ReadonlyMap<string, ScalarProgramCollectionSnapshot>) => CollectionMatchSelection | undefined;
  selectRecordIterationSource: (collectionValueId:string,sourceOrder:number,localBindings?:CollectionLocalBindings,collectionCarrySnapshots?:ReadonlyMap<string,ScalarProgramCollectionSnapshot>) => ScalarProgramCollectionSnapshot | undefined;
  recordFieldFor: (
    collectionValueId: string,
    index: number,
    field: { recordStatementId: string; fieldIndex: number; type: ScalarExpressionType; fieldPath?: readonly { recordStatementId: string; fieldIndex: number }[] },
    sourceOrder: number,
    seen?:ReadonlySet<string>,
    localBindings?:ReadonlyMap<BindingId,ScalarEvaluation>,
    collectionCarrySnapshots?:ReadonlyMap<string,ScalarProgramCollectionSnapshot>
  ) => ScalarEvaluation;
};

type CollectionLocalBindings = ReadonlyMap<BindingId, ScalarEvaluation>;
type ScalarEvaluationError = Extract<ScalarEvaluation, { status: "error" }>;
type ScalarCollectionMatch = Extract<NonNullable<ScalarProgram["collectionValues"]>[number], { kind: "match" }>;
export type ScalarProgramCollectionSnapshot = {
  valueId: string;
  localBindings: CollectionLocalBindings;
  collectionCarrySnapshots?: ReadonlyMap<string, ScalarProgramCollectionSnapshot>;
  error?: ScalarEvaluationError;
};
export type CollectionMatchSelection =
  | { kind: "selected"; valueId: string; localBindings: CollectionLocalBindings }
  | { kind: "error"; evaluation: ScalarEvaluationError };

const resultForDeclaredType = (evaluation: ScalarEvaluation, declaredType: ScalarExpressionType): ScalarEvaluation => {
  if (evaluation.status === "error") return { ...evaluation, type: declaredType };
  if (isScalarExpressionTypeAssignable(evaluation.type, declaredType) && scalarValueMatchesType(declaredType, evaluation.value)) {
    return { ...evaluation, type: declaredType };
  }
  return { status: "error", type: declaredType, issueCode: "evaluation-runtime-value-type-mismatch" };
};

const isTransientUnavailableEvaluation = (evaluation: ScalarEvaluation): boolean =>
  evaluation.status === "error" && (
    evaluation.issueCode === "evaluation-geometry-property-unavailable" ||
    evaluation.issueCode === "evaluation-geometry-builtin-unavailable" ||
    evaluation.issueCode === "evaluation-collection-property-unavailable" ||
    evaluation.issueCode === "evaluation-collection-index-unavailable" ||
    evaluation.issueCode === "evaluation-optional-member-unavailable"
  );

const recordFieldPathMatches = (
  candidate: { recordStatementId: string; fieldIndex: number; fieldPath?: readonly { recordStatementId: string; fieldIndex: number }[] },
  expected: { recordStatementId: string; fieldIndex: number; fieldPath?: readonly { recordStatementId: string; fieldIndex: number }[] }
) => {
  const actualPath = candidate.fieldPath ?? [candidate];
  const expectedPath = expected.fieldPath ?? [expected];
  return actualPath.length === expectedPath.length && actualPath.every((part, index) =>
    part.recordStatementId === expectedPath[index]!.recordStatementId && part.fieldIndex === expectedPath[index]!.fieldIndex
  );
};

/**
 * Shared runtime boundary for collection members and cardinality. The
 * collection graph is already compiler-resolved; this helper only follows
 * those IDs and evaluates the already-typed control-flow expressions through
 * the same scalar evaluator used by declarations and mutation runtime.
 */
export const createScalarProgramCollectionResolver = (
  program: Pick<ScalarProgram, "collectionValues">,
  resolveBinding: (bindingId: BindingId) => ScalarEvaluation,
  resolveGeometryProperty?: (reference: TypedScalarGeometryPropertyReferenceNode, sourceOrder: number) => ScalarEvaluation,
  resolveGeometryTarget?: (target: ScalarExpressionResolvedGeometryTarget, sourceOrder: number) => GeometryBuiltinTargetLookupResult | undefined,
  resolveExternalCollectionLength?: (collectionValueId: string, sourceOrder: number) => number | undefined,
  resolveCollectionSnapshot?: (
    collectionValueId: string,
    sourceOrder: number,
    collectionCarrySnapshots?: ReadonlyMap<string, ScalarProgramCollectionSnapshot>
  ) => ScalarProgramCollectionSnapshot | undefined,
  resolveGeometryCollectionEndpoint?: GeometryCollectionEndpointResolver,
  reads?: import("./actualReads").ActualReads,
  resolveLoopMember?:import("./expressionEvaluator").ScalarLoopMemberResolver,
  resolveLoopMemberRecord?:LoopMemberRecordResolver
): ScalarProgramCollectionResolver | undefined => {
  if (!program.collectionValues?.length && !resolveGeometryProperty && !resolveGeometryTarget && !resolveLoopMember) return undefined;
  const valuesById = new Map((program.collectionValues ?? []).map((value) => [value.valueId, value] as const));
  const contextIds = new WeakMap<object, number>();
  let nextContextId = 1;
  const traversalKey = (
    valueId: string,
    collectionCarrySnapshots?: ReadonlyMap<string, ScalarProgramCollectionSnapshot>
  ): string => {
    if (!collectionCarrySnapshots) return JSON.stringify([0, valueId]);
    let contextId = contextIds.get(collectionCarrySnapshots as object);
    if (contextId === undefined) {
      contextId = nextContextId++;
      contextIds.set(collectionCarrySnapshots as object, contextId);
    }
    return JSON.stringify([contextId, valueId]);
  };
  const collectionContext = (
    collectionValueId: string,
    sourceOrder: number,
    localBindings: CollectionLocalBindings,
    collectionCarrySnapshots?: ReadonlyMap<string, ScalarProgramCollectionSnapshot>
  ): { valueId: string; localBindings: CollectionLocalBindings; collectionCarrySnapshots?: ReadonlyMap<string, ScalarProgramCollectionSnapshot>; error?: ScalarEvaluationError } => {
    const node=valuesById.get(collectionValueId);
    let snapshot:ScalarProgramCollectionSnapshot|undefined;
    if(node?.kind==="loopMemberRecord"){
      const ordinal=node.index?evaluateTypedExpression(node.index,environmentFor(node.sourceOrder,localBindings,collectionCarrySnapshots)):undefined;
      if(ordinal?.status==="error")return {valueId:collectionValueId,localBindings,collectionCarrySnapshots,error:ordinal};
      if(node.index&&(!ordinal||ordinal.status!=="ok"||ordinal.value.kind!=="number"||!Number.isSafeInteger(ordinal.value.value)||ordinal.value.value<0))
        return {valueId:collectionValueId,localBindings,collectionCarrySnapshots,error:{status:"error",type:{kind:"number"},issueCode:"evaluation-collection-index-invalid"}};
      snapshot=resolveLoopMemberRecord?.(node,ordinal?.status==="ok"&&ordinal.value.kind==="number"?ordinal.value.value:null);
      if(!snapshot)return {valueId:collectionValueId,localBindings,collectionCarrySnapshots,error:{status:"error",type:{kind:"number"},issueCode:"evaluation-collection-index-unavailable"}};
    }else snapshot = resolveCollectionSnapshot?.(collectionValueId, sourceOrder, collectionCarrySnapshots);
    if (!snapshot) return { valueId: collectionValueId, localBindings, collectionCarrySnapshots };
    const merged = new Map(localBindings);
    reads?.collectionContext(collectionValueId, localBindings, merged);
    if (collectionCarrySnapshots||node?.kind==="loopMemberRecord") {
      // A lazy value captured this older generation together with its scalar
      // closure. When traversal enters that generation, its bindings shadow the
      // enclosing generation's bindings with the same lexical identity.
      for (const [bindingId, value] of snapshot.localBindings) merged.set(bindingId, value);
    } else {
      // Preserve the established SAY-481 merge order for the current traversal.
      for (const [bindingId, value] of snapshot.localBindings) {
        if (!merged.has(bindingId)) merged.set(bindingId, value);
      }
    }
    return {
      valueId: snapshot.valueId,
      localBindings: merged,
      collectionCarrySnapshots: snapshot.collectionCarrySnapshots ?? collectionCarrySnapshots,
      ...(snapshot.error ? { error: snapshot.error } : {})
    };
  };

  const runtimeMismatch = (type: ScalarExpressionType): ScalarEvaluationError => ({
    status: "error",
    type,
    issueCode: "evaluation-runtime-value-type-mismatch"
  });
  const resultError = (evaluation: ScalarEvaluation, type: ScalarExpressionType): ScalarEvaluationError =>
    evaluation.status === "error" ? { ...evaluation, type } : runtimeMismatch(type);
  const isEvaluationError = (value: boolean | number | ScalarEvaluation | undefined): value is ScalarEvaluationError =>
    typeof value === "object" && value !== null && value.status === "error";

  const selectMatchArm = (
    collection: ScalarCollectionMatch,
    localBindings: CollectionLocalBindings,
    collectionCarrySnapshots?: ReadonlyMap<string, ScalarProgramCollectionSnapshot>
  ): CollectionMatchSelection => {
    const staticType = collection.scrutinee.type;
    if (!staticType) return { kind: "error", evaluation: runtimeMismatch({ kind: "number" }) };
    const scrutinee = evaluateTypedExpression(collection.scrutinee, environmentFor(collection.sourceOrder, localBindings, collectionCarrySnapshots));
    if (scrutinee.status === "error") return { kind: "error", evaluation: scrutinee };
    if (!scalarExpressionTypesEqual(scrutinee.type, staticType) || !scalarValueMatchesType(staticType, scrutinee.value)) {
      return { kind: "error", evaluation: runtimeMismatch(staticType) };
    }

    let label: string;
    let presentValue: Extract<ScalarEvaluation, { status: "ok" }> | undefined;
    if (staticType.kind === "optional") {
      if (scrutinee.value.kind === "none") {
        label = "none";
      } else {
        label = "some";
        presentValue = { status: "ok", type: staticType.valueType as ScalarType, value: scrutinee.value };
      }
    } else if (staticType.kind === "choice" && scrutinee.value.kind === "choice") {
      label = scrutinee.value.value;
    } else {
      return { kind: "error", evaluation: runtimeMismatch(staticType) };
    }

    const arm = collection.arms.find((candidate) => candidate.label === label);
    if (!arm) return { kind: "error", evaluation: runtimeMismatch(staticType) };
    const bindings = new Map(localBindings);
    if (presentValue && (arm.binderId || arm.binderType)) {
      if (!arm.binderId || !arm.binderType || !scalarExpressionTypesEqual(arm.binderType, presentValue.type) ||
        !scalarValueMatchesType(arm.binderType, presentValue.value)) {
        return { kind: "error", evaluation: runtimeMismatch(staticType) };
      }
      bindings.set(arm.binderId, presentValue);
    }
    return { kind: "selected", valueId: arm.valueId, localBindings: bindings };
  };

  const rangeFor = (
    collection: Extract<ScalarProgramCollection, { kind: "range" }>,
    localBindings: CollectionLocalBindings,
    collectionCarrySnapshots?: ReadonlyMap<string, ScalarProgramCollectionSnapshot>
  ): number[] | Extract<ScalarEvaluation, { status: "error" }> => {
    const numberType = { kind: "number" } as const;
    const environment = environmentFor(collection.sourceOrder, localBindings, collectionCarrySnapshots);
    const bounds: number[] = [];
    for (const expression of [collection.min, collection.max, collection.step]) {
      const resolved = evaluateTypedExpression(expression, environment);
      if (resolved.status === "error") return resolved;
      if (resolved.value.kind !== "number") return {
        status: "error", type: numberType, issueCode: "evaluation-runtime-value-type-mismatch"
      };
      bounds.push(resolved.value.value);
    }
    const range = ascendingRangeValues(bounds[0]!, bounds[1]!, bounds[2]!);
    return "values" in range ? range.values : {
      status: "error", type: numberType, issueCode: `evaluation-range-${range.error}`
    };
  };

  const presentFor = (
    collectionValueId: string,
    sourceOrder: number,
    seen: ReadonlySet<string> = new Set(),
    localBindings: CollectionLocalBindings = new Map(),
    collectionCarrySnapshots?: ReadonlyMap<string, ScalarProgramCollectionSnapshot>
  ): boolean | ScalarEvaluation | undefined => {
    const context = collectionContext(collectionValueId, sourceOrder, localBindings, collectionCarrySnapshots);
    if (context.error) return context.error;
    if (context.valueId !== collectionValueId) return presentFor(context.valueId, sourceOrder, seen, context.localBindings, context.collectionCarrySnapshots);
    localBindings = context.localBindings;
    collectionCarrySnapshots = context.collectionCarrySnapshots;
    const key = traversalKey(collectionValueId, collectionCarrySnapshots);
    if (seen.has(key)) return undefined;
    const collection = valuesById.get(collectionValueId);
    if (!collection) return undefined;
    const nextSeen = new Set([...seen, key]);
    if (collection.kind === "none") return false;
    if(collection.kind==="loopMemberRecord")return {status:"error",type:{kind:"number"},issueCode:"evaluation-collection-index-unavailable"};
    if (collection.kind === "literal") return true;
    if (collection.kind === "range") {
      const range = rangeFor(collection, localBindings, collectionCarrySnapshots);
      return Array.isArray(range) ? true : range;
    }
    if (collection.kind === "alias" || collection.kind === "map" || collection.kind === "recordMap" || collection.kind === "recordField") {
      return presentFor(collection.kind === "alias" ? collection.targetValueId : collection.sourceValueId, sourceOrder, nextSeen, localBindings, collectionCarrySnapshots);
    }
    if (collection.kind === "coalesce") {
      const leftPresent = presentFor(collection.leftValueId, sourceOrder, nextSeen, localBindings, collectionCarrySnapshots);
      if (isEvaluationError(leftPresent)) return leftPresent;
      return leftPresent === true ? true : presentFor(collection.rightValueId, sourceOrder, nextSeen, localBindings, collectionCarrySnapshots);
    }
    if (collection.kind === "if") {
      const condition = evaluateTypedExpression(collection.condition, environmentFor(collection.sourceOrder, localBindings, collectionCarrySnapshots));
      if (condition.status === "error") return condition;
      if (condition.value.kind !== "boolean") return runtimeMismatch(condition.type);
      return presentFor(condition.value.value ? collection.thenValueId : collection.elseValueId, sourceOrder, nextSeen, localBindings, collectionCarrySnapshots);
    }
    const selected = selectMatchArm(collection, localBindings, collectionCarrySnapshots);
    return selected.kind === "error"
      ? selected.evaluation
      : presentFor(selected.valueId, sourceOrder, nextSeen, selected.localBindings, collectionCarrySnapshots);
  };

  const lengthFor = (
    collectionValueId: string,
    sourceOrder: number,
    seen: ReadonlySet<string> = new Set(),
    localBindings: CollectionLocalBindings = new Map(),
    collectionCarrySnapshots?: ReadonlyMap<string, ScalarProgramCollectionSnapshot>
  ): number | ScalarEvaluation | undefined => {
    const context = collectionContext(collectionValueId, sourceOrder, localBindings, collectionCarrySnapshots);
    if (context.error) return context.error;
    if (context.valueId !== collectionValueId) return lengthFor(context.valueId, sourceOrder, seen, context.localBindings, context.collectionCarrySnapshots);
    localBindings = context.localBindings;
    collectionCarrySnapshots = context.collectionCarrySnapshots;
    const key = traversalKey(collectionValueId, collectionCarrySnapshots);
    if (seen.has(key)) return undefined;
    const collection = valuesById.get(collectionValueId);
    if (!collection) return undefined;
    const nextSeen = new Set([...seen, key]);
    if (collection.kind === "none") return undefined;
    if(collection.kind==="loopMemberRecord")return {status:"error",type:{kind:"number"},issueCode:"evaluation-collection-index-unavailable"};
    if (collection.kind === "literal") return collection.members.length;
    if (collection.kind === "range") {
      const range = rangeFor(collection, localBindings, collectionCarrySnapshots);
      return Array.isArray(range) ? range.length : range;
    }
    if (collection.kind === "alias" || collection.kind === "map" || collection.kind === "recordMap" || collection.kind === "recordField") {
      return lengthFor(collection.kind === "alias" ? collection.targetValueId : collection.sourceValueId, sourceOrder, nextSeen, localBindings, collectionCarrySnapshots);
    }
    if (collection.kind === "if") {
      const environment = environmentFor(collection.sourceOrder, localBindings, collectionCarrySnapshots);
      const condition = evaluateTypedExpression(collection.condition, environment);
      if (condition.status === "error") return condition;
      if (condition.value.kind !== "boolean") return runtimeMismatch(condition.type);
      return lengthFor(condition.value.value ? collection.thenValueId : collection.elseValueId, sourceOrder, nextSeen, localBindings, collectionCarrySnapshots);
    }
    if (collection.kind === "coalesce") {
      const leftPresent = presentFor(collection.leftValueId, sourceOrder, nextSeen, localBindings, collectionCarrySnapshots);
      if (isEvaluationError(leftPresent)) return leftPresent;
      return leftPresent === true
        ? lengthFor(collection.leftValueId, sourceOrder, nextSeen, localBindings, collectionCarrySnapshots)
        : leftPresent === false
          ? lengthFor(collection.rightValueId, sourceOrder, nextSeen, localBindings, collectionCarrySnapshots)
          : undefined;
    }
    const selected = selectMatchArm(collection, localBindings, collectionCarrySnapshots);
    return selected.kind === "error"
      ? selected.evaluation
      : lengthFor(selected.valueId, sourceOrder, nextSeen, selected.localBindings, collectionCarrySnapshots);
  };

  const recordFieldFor = (
    collectionValueId: string,
    index: number,
    field: { recordStatementId: string; fieldIndex: number; type: ScalarExpressionType; fieldPath?: readonly { recordStatementId: string; fieldIndex: number }[] },
    sourceOrder: number,
    seen: ReadonlySet<string> = new Set(),
    localBindings: CollectionLocalBindings = new Map(),
    collectionCarrySnapshots?: ReadonlyMap<string, ScalarProgramCollectionSnapshot>
  ): ScalarEvaluation => {
    const context = collectionContext(collectionValueId, sourceOrder, localBindings, collectionCarrySnapshots);
    if (context.error) return resultError(context.error, field.type);
    if (context.valueId !== collectionValueId) return recordFieldFor(context.valueId, index, field, sourceOrder, seen, context.localBindings, context.collectionCarrySnapshots);
    localBindings = context.localBindings;
    collectionCarrySnapshots = context.collectionCarrySnapshots;
    const key = traversalKey(collectionValueId, collectionCarrySnapshots);
    if (seen.has(key)) {
      return { status: "error", type: field.type, issueCode: "evaluation-collection-index-unavailable" };
    }
    const collection = valuesById.get(collectionValueId);
    if (!collection) {
      return { status: "error", type: field.type, issueCode: "evaluation-collection-index-unavailable" };
    }
    const nextSeen = new Set([...seen, key]);
    if (collection.kind === "none") return { status: "error", type: field.type, issueCode: "evaluation-collection-index-unavailable" };
    if (collection.kind === "alias") return recordFieldFor(collection.targetValueId, index, field, sourceOrder, nextSeen, localBindings, collectionCarrySnapshots);
    if (collection.kind === "if") {
      const condition = evaluateTypedExpression(collection.condition, environmentFor(collection.sourceOrder, localBindings, collectionCarrySnapshots));
      if (condition.status === "error") return resultError(condition, field.type);
      if (condition.value.kind !== "boolean") return runtimeMismatch(field.type);
      return recordFieldFor(condition.value.value ? collection.thenValueId : collection.elseValueId, index, field, sourceOrder, nextSeen, localBindings, collectionCarrySnapshots);
    }
    if (collection.kind === "match") {
      const selected = selectMatchArm(collection, localBindings, collectionCarrySnapshots);
      return selected.kind === "error"
        ? resultError(selected.evaluation, field.type)
        : recordFieldFor(selected.valueId, index, field, sourceOrder, nextSeen, selected.localBindings, collectionCarrySnapshots);
    }
    if (collection.kind === "coalesce") {
      const leftPresent = presentFor(collection.leftValueId, sourceOrder, nextSeen, localBindings, collectionCarrySnapshots);
      if (isEvaluationError(leftPresent)) return resultError(leftPresent, field.type);
      return leftPresent === true
        ? recordFieldFor(collection.leftValueId, index, field, sourceOrder, nextSeen, localBindings, collectionCarrySnapshots)
        : leftPresent === false
          ? recordFieldFor(collection.rightValueId, index, field, sourceOrder, nextSeen, localBindings, collectionCarrySnapshots)
          : { status: "error", type: field.type, issueCode: "evaluation-collection-index-unavailable" };
    }
    if (collection.kind === "recordField") return recordFieldFor(collection.sourceValueId, index, collection.field, sourceOrder, nextSeen, localBindings, collectionCarrySnapshots);
    if (collection.kind === "recordMap") {
      const mappedField = collection.fields.find((candidate) => recordFieldPathMatches(candidate, field));
      if (!mappedField) return { status: "error", type: field.type, issueCode: "evaluation-runtime-value-type-mismatch" };
      const binderFields = new Map(collection.binderFields.map((candidate) => [candidate.bindingId, candidate] as const));
      const mapped = evaluateTypedExpression(mappedField.body, {
        ...environmentFor(sourceOrder, localBindings, collectionCarrySnapshots),
        lookupBinding: (bindingId) => {
          const local = localBindings.get(bindingId);
          if (local) return local;
          const binderField = binderFields.get(bindingId);
          return binderField
            ? recordFieldFor(collection.sourceValueId, index, binderField, sourceOrder, nextSeen, localBindings, collectionCarrySnapshots)
            : resolveBinding(bindingId);
        }
      });
      if (mapped.status === "error") return mapped;
      return scalarExpressionTypesEqual(mapped.type, mappedField.type) && scalarValueMatchesType(mapped.type, mapped.value)
        ? mapped
        : { status: "error", type: mappedField.type, issueCode: "evaluation-runtime-value-type-mismatch" };
    }
    if (collection.kind !== "literal") return { status: "error", type: field.type, issueCode: "evaluation-collection-index-unavailable" };
    const member = collection.members[index];
    if (member?.kind === "recordReference") {
      if ((field.fieldPath?.[0]?.recordStatementId ?? field.recordStatementId) !== member.typeIdentity) return { status: "error", type: field.type, issueCode: "evaluation-runtime-value-type-mismatch" };
      return recordFieldFor(member.targetValueId, 0, field, sourceOrder, nextSeen, localBindings, collectionCarrySnapshots);
    }
    if (!member || member.kind !== "record") return { status: "error", type: field.type, issueCode: "evaluation-runtime-value-type-mismatch" };
    const memberField = member.fields.find((candidate) => recordFieldPathMatches(candidate, field));
    if (!memberField) return { status: "error", type: field.type, issueCode: "evaluation-runtime-value-type-mismatch" };
    const value = localBindings.get(memberField.bindingId) ?? resolveBinding(memberField.bindingId);
    if (value.status === "error") return value;
    return scalarExpressionTypesEqual(value.type, field.type) && scalarValueMatchesType(value.type, value.value)
      ? value
      : { status: "error", type: field.type, issueCode: "evaluation-runtime-value-type-mismatch" };
  };

  const typedGeometryPropertyFor = (
    reference: Extract<ScalarExpressionResolvedOptionalMemberTarget, { kind: "geometryProperty" }>["reference"]
  ): TypedScalarGeometryPropertyReferenceNode | null => {
    if (reference.kind === "collection") return null;
    return {
      kind: "geometryProperty",
      span: { start: 0, end: 0 },
      elementNameSpan: { start: 0, end: 0 },
      propertySpan: { start: 0, end: 0 },
      elementName: "",
      elementId: "elementId" in reference ? reference.elementId : null,
      ...(reference.kind === "geometryValue" ? { geometryValueOccurrence: reference.occurrence } : {}),
      ...(reference.kind === "geometryValue" && reference.pointKey ? { geometryValuePointKey: reference.pointKey } : {}),
      ...(reference.kind === "geometryValueForBinder" ? { geometryValueBinderId: reference.binderId } : {}),
      ...(reference.kind === "forGroupOccurrence" ? {
        forGroupOccurrenceTemplateElementId: reference.templateElementId,
        forGroupOccurrenceIndex: reference.index,
        ...(reference.pointKey ? { forGroupOccurrencePointKey: reference.pointKey } : {})
      } : {}),
      ...(reference.kind === "geometryCollectionIndex" ? {
        geometryCollectionPropertyArgument: {
          kind: "geometryReference" as const,
          expectedGeometryType: "path" as const,
          target: reference.target
        },
        geometryCollectionDeclaredMemberType: reference.declaredMemberGeometryType,
        ...(reference.pointKey ? { geometryCollectionPointKey: reference.pointKey } : {}),
        ...(reference.target.stagePath ? { stagePath: reference.target.stagePath } : {})
      } : {}),
      property: reference.property,
      targetSourceOrder: reference.targetSourceOrder,
      type: reference.type
    };
  };

  const evaluateOptionalMember = (
    target: ScalarExpressionResolvedOptionalMemberTarget,
    type: ScalarExpressionType,
    sourceOrder: number,
    localBindings: CollectionLocalBindings = new Map(),
    collectionCarrySnapshots?: ReadonlyMap<string, ScalarProgramCollectionSnapshot>
  ): ScalarEvaluation => {
    const none = (): ScalarEvaluation => ({ status: "ok", type, value: { kind: "none" } });
    if (target.kind === "collectionLength") {
      const present = presentFor(target.collectionValueId, sourceOrder, new Set(), localBindings, collectionCarrySnapshots);
      if (isEvaluationError(present)) return resultError(present, type);
      if (present === false) return none();
      const externalLength = resolveExternalCollectionLength?.(target.collectionValueId, sourceOrder);
      if (present !== true && externalLength === undefined) {
        // An external geometry collection has no ScalarProgram descriptor. Its
        // length resolver is the established presence/value authority.
        if (present === undefined && resolveExternalCollectionLength) return none();
        return { status: "error", type, issueCode: "evaluation-collection-property-unavailable" };
      }
      const resolvedLength = target.collectionLength ?? externalLength ?? lengthFor(target.collectionValueId, sourceOrder, new Set(), localBindings, collectionCarrySnapshots);
      if (isEvaluationError(resolvedLength)) return resultError(resolvedLength, type);
      const length = resolvedLength;
      return typeof length === "number" && Number.isInteger(length) && length >= 0
        ? { status: "ok", type, value: { kind: "number", value: length } }
        : { status: "error", type, issueCode: "evaluation-collection-property-unavailable" };
    }
    if (target.kind === "recordField") {
      const present = presentFor(target.collectionValueId, sourceOrder, new Set(), localBindings, collectionCarrySnapshots);
      if (isEvaluationError(present)) return resultError(present, type);
      if (present === false) return none();
      if (present !== true) return { status: "error", type, issueCode: "evaluation-collection-index-unavailable" };
      const result = recordFieldFor(
        target.collectionValueId,
        0,
        target.field,
        sourceOrder,
        new Set(),
        localBindings,
        collectionCarrySnapshots
      );
      if (result.status === "error") return { ...result, type };
      return scalarValueMatchesType(type, result.value)
        ? { status: "ok", type, value: result.value }
        : { status: "error", type, issueCode: "evaluation-runtime-value-type-mismatch" };
    }

    if (target.kind === "geometryPresence") {
      if (!resolveGeometryTarget) return { status: "error", type, issueCode: "evaluation-geometry-property-unavailable" };
      return geometryPresenceEvaluation(resolveGeometryTarget(target.target, sourceOrder), type);
    }
    const receiverPresent = target.receiver.kind === "collection"
      ? presentFor(target.receiver.collectionValueId, sourceOrder, new Set(), localBindings, collectionCarrySnapshots)
      : resolveGeometryTarget?.(target.receiver.target, sourceOrder) === undefined
        ? false
        : true;
    if (isEvaluationError(receiverPresent)) return resultError(receiverPresent, type);
    if (receiverPresent === false) return none();
    const receiverRuntime = target.receiver.kind === "geometryValue"
      ? resolveGeometryTarget?.(target.receiver.target, sourceOrder)
      : undefined;
    if (receiverRuntime && receiverRuntime.kind === "unavailable") {
      return { status: "error", type, issueCode: "evaluation-geometry-property-unavailable" };
    }
    if (receiverPresent !== true || !resolveGeometryProperty) {
      return { status: "error", type, issueCode: "evaluation-geometry-property-unavailable" };
    }
    const reference = typedGeometryPropertyFor(target.reference);
    if (!reference) return { status: "error", type, issueCode: "evaluation-geometry-property-unavailable" };
    const result = resolveGeometryProperty(reference, sourceOrder);
    if (result.status === "error") return { ...result, type };
    return scalarValueMatchesType(type, result.value)
      ? { status: "ok", type, value: result.value }
      : { status: "error", type, issueCode: "evaluation-runtime-value-type-mismatch" };
  };

  const indexFor = (
    collectionValueId: string,
    index: number,
    elementType: ScalarExpressionType,
    collectionLength: number | null,
    targetSourceOrder: number,
    sourceOrder: number,
    seen: ReadonlySet<string> = new Set(),
    localBindings: CollectionLocalBindings = new Map(),
    collectionCarrySnapshots?: ReadonlyMap<string, ScalarProgramCollectionSnapshot>
  ): ScalarEvaluation => {
    const context = collectionContext(collectionValueId, sourceOrder, localBindings, collectionCarrySnapshots);
    if (context.error) return resultError(context.error, elementType);
    if (context.valueId !== collectionValueId) return indexFor(context.valueId, index, elementType, collectionLength, targetSourceOrder, sourceOrder, seen, context.localBindings, context.collectionCarrySnapshots);
    localBindings = context.localBindings;
    collectionCarrySnapshots = context.collectionCarrySnapshots;
    if (!Number.isFinite(index) || !Number.isInteger(index) || index < 0 ||
      (collectionLength !== null && index >= collectionLength)) {
      return { status: "error", type: elementType, issueCode: "evaluation-collection-index-invalid" };
    }
    const key = traversalKey(collectionValueId, collectionCarrySnapshots);
    if (seen.has(key)) {
      return { status: "error", type: elementType, issueCode: "evaluation-collection-index-unavailable" };
    }
    const collection = valuesById.get(collectionValueId);
    if (!collection) {
      return { status: "error", type: elementType, issueCode: "evaluation-collection-index-unavailable" };
    }
    const nextSeen = new Set([...seen, key]);
    if (collection.kind === "none") return { status: "error", type: elementType, issueCode: "evaluation-collection-index-unavailable" };
    if (collection.kind === "alias") return indexFor(collection.targetValueId, index, elementType, collectionLength, targetSourceOrder, sourceOrder, nextSeen, localBindings, collectionCarrySnapshots);
    if (collection.kind === "if") {
      const condition = evaluateTypedExpression(collection.condition, environmentFor(collection.sourceOrder, localBindings, collectionCarrySnapshots));
      if (condition.status === "error") return resultError(condition, elementType);
      if (condition.value.kind !== "boolean") return runtimeMismatch(elementType);
      return indexFor(condition.value.value ? collection.thenValueId : collection.elseValueId, index, elementType, collectionLength, targetSourceOrder, sourceOrder, nextSeen, localBindings, collectionCarrySnapshots);
    }
    if (collection.kind === "match") {
      const selected = selectMatchArm(collection, localBindings, collectionCarrySnapshots);
      return selected.kind === "error"
        ? resultError(selected.evaluation, elementType)
        : indexFor(selected.valueId, index, elementType, collectionLength, targetSourceOrder, sourceOrder, nextSeen, selected.localBindings, collectionCarrySnapshots);
    }
    if (collection.kind === "coalesce") {
      const leftPresent = presentFor(collection.leftValueId, sourceOrder, nextSeen, localBindings, collectionCarrySnapshots);
      if (isEvaluationError(leftPresent)) return resultError(leftPresent, elementType);
      return leftPresent === true
        ? indexFor(collection.leftValueId, index, elementType, collectionLength, targetSourceOrder, sourceOrder, nextSeen, localBindings, collectionCarrySnapshots)
        : leftPresent === false
          ? indexFor(collection.rightValueId, index, elementType, collectionLength, targetSourceOrder, sourceOrder, nextSeen, localBindings, collectionCarrySnapshots)
          : { status: "error", type: elementType, issueCode: "evaluation-collection-index-unavailable" };
    }
    if (collection.kind === "map") {
      const source = indexFor(collection.sourceValueId, index, collection.sourceElementType, null, -1, sourceOrder, nextSeen, localBindings, collectionCarrySnapshots);
      if (source.status === "error") return source;
      const mapBindings = new Map(localBindings);
      mapBindings.set(collection.binderId, source);
      const mapped = evaluateTypedExpression(collection.body, {
        ...environmentFor(sourceOrder, mapBindings, collectionCarrySnapshots),
        lookupBinding: (bindingId) => mapBindings.get(bindingId) ?? resolveBinding(bindingId)
      });
      if (mapped.status === "error") return mapped;
      return scalarExpressionTypesEqual(mapped.type, collection.resultElementType) && scalarValueMatchesType(mapped.type, mapped.value)
        ? mapped
        : { status: "error", type: collection.resultElementType, issueCode: "evaluation-runtime-value-type-mismatch" };
    }
    if (collection.kind === "recordField") {
      return recordFieldFor(collection.sourceValueId, index, collection.field, sourceOrder, nextSeen, localBindings, collectionCarrySnapshots);
    }
    if (collection.kind === "range") {
      if (elementType.kind !== "number") return runtimeMismatch(elementType);
      const range = rangeFor(collection, localBindings, collectionCarrySnapshots);
      if (!Array.isArray(range)) return resultError(range, elementType);
      const value = range[index];
      return value === undefined
        ? { status: "error", type: elementType, issueCode: "evaluation-collection-index-invalid" }
        : { status: "ok", type: elementType, value: { kind: "number", value } };
    }
    if (collection.kind === "recordMap"||collection.kind==="loopMemberRecord") {
      return { status: "error", type: elementType, issueCode: "evaluation-runtime-value-type-mismatch" };
    }
    const member = collection.members[index];
    if (!member) return { status: "error", type: elementType, issueCode: "evaluation-collection-index-invalid" };
    if (member.kind === "record" || member.kind === "recordReference") return { status: "error", type: elementType, issueCode: "evaluation-runtime-value-type-mismatch" };
    if (member.kind === "binding") reads?.readMember(localBindings, member.bindingId);
    const value = member.kind === "literal"
      ? { status: "ok" as const, type: member.type, value: member.value }
      : localBindings.get(member.bindingId) ?? resolveBinding(member.bindingId);
    if (value.status === "error") return value;
    return scalarExpressionTypesEqual(value.type, elementType) && scalarValueMatchesType(value.type, value.value)
      ? value
      : { status: "error", type: elementType, issueCode: "evaluation-runtime-value-type-mismatch" };
  };

  function environmentFor(
    sourceOrder: number,
    localBindings: CollectionLocalBindings = new Map(),
    collectionCarrySnapshots?: ReadonlyMap<string, ScalarProgramCollectionSnapshot>
  ): ScalarEvaluationEnvironment {
    const overlay=(bindings:CollectionLocalBindings|undefined)=>bindings?.size?new Map([...localBindings,...bindings]):localBindings;
    return {
      lookupBinding: (bindingId) => localBindings.get(bindingId) ?? resolveBinding(bindingId),
      ...(resolveLoopMember?{lookupLoopMember:(node,ordinal)=>resolveLoopMember(node,ordinal,sourceOrder)}:{}),
      ...(resolveGeometryProperty ? { lookupGeometryProperty: (reference) => resolveGeometryProperty(reference, sourceOrder) } : {}),
      ...(resolveGeometryTarget ? { lookupGeometryTarget: (target) => resolveGeometryTarget(target, sourceOrder) } : {}),
      ...(resolveGeometryCollectionEndpoint
        ? { lookupGeometryCollectionEndpoint: (target, index) => resolveGeometryCollectionEndpoint(target, index, sourceOrder) }
        : {}),
      lookupCollectionLength: (collectionValueId,bindings) => {
        const result = lengthFor(collectionValueId, sourceOrder, new Set(), overlay(bindings), collectionCarrySnapshots);
        return typeof result === "number" ? result : undefined;
      },
      lookupCollectionLengthEvaluation: (collectionValueId,bindings) => {
        const result = lengthFor(collectionValueId, sourceOrder, new Set(), overlay(bindings), collectionCarrySnapshots);
        return typeof result === "number" || isEvaluationError(result) ? result : undefined;
      },
      lookupCollectionIndex: (collectionValueId, index, elementType, collectionLength, targetSourceOrder,bindings) =>
        indexFor(collectionValueId, index, elementType, collectionLength, targetSourceOrder, sourceOrder, new Set(), overlay(bindings), collectionCarrySnapshots),
      lookupOptionalMember: (target, type) => evaluateOptionalMember(target, type, sourceOrder, localBindings, collectionCarrySnapshots)
    };
  }

  const selectMatchCollectionValue = (
    collectionValueId: string,
    localBindings: CollectionLocalBindings = new Map(),
    collectionCarrySnapshots?: ReadonlyMap<string, ScalarProgramCollectionSnapshot>
  ): CollectionMatchSelection | undefined => {
    const collection = valuesById.get(collectionValueId);
    if (!collection || collection.kind !== "match") return undefined;
    return selectMatchArm(collection, localBindings, collectionCarrySnapshots);
  };

  // Resolve the actual control leaf once at the Record-loop admission
  // boundary. The same canonical context, typed controller and match binder
  // machinery as collection reads is used; coalesce consumes the left
  // selection (including explicit absence) instead of re-evaluating it.
  const selectRecordIterationSource=(collectionValueId:string,sourceOrder:number,initialBindings:CollectionLocalBindings=new Map(),initialSnapshots?:ReadonlyMap<string,ScalarProgramCollectionSnapshot>):ScalarProgramCollectionSnapshot|undefined=>{
    type Selection={kind:"literal"|"none";snapshot:ScalarProgramCollectionSnapshot};
    const active=new Set<string>();
    const visit=(id:string,localBindings:CollectionLocalBindings=new Map(),snapshots?:ReadonlyMap<string,ScalarProgramCollectionSnapshot>):Selection|undefined=>{
      const context=collectionContext(id,sourceOrder,localBindings,snapshots);
      if(context.error)return undefined;
      const key=traversalKey(context.valueId,context.collectionCarrySnapshots);
      if(active.has(key))return undefined;active.add(key);
      try{
        const node=valuesById.get(context.valueId);
        if(!node)return undefined;
        const bindings=context.localBindings, inherited=context.collectionCarrySnapshots;
        const next=(valueId:string,locals=bindings)=>visit(valueId,locals,inherited);
        if(node.kind==="literal"||node.kind==="none")return {kind:node.kind,snapshot:{valueId:node.valueId,localBindings:bindings,collectionCarrySnapshots:inherited}};
        if(node.kind==="alias")return next(node.targetValueId);
        if(node.kind==="if"){
          const condition=evaluateTypedExpression(node.condition,environmentFor(node.sourceOrder,bindings,inherited));
          return condition.status==="ok"&&condition.value.kind==="boolean"?next(condition.value.value?node.thenValueId:node.elseValueId):undefined;
        }
        if(node.kind==="match"){
          const selected=selectMatchArm(node,bindings,inherited);
          return selected.kind==="selected"?next(selected.valueId,selected.localBindings):undefined;
        }
        if(node.kind==="coalesce"){
          const left=next(node.leftValueId);
          return left?.kind==="none"?next(node.rightValueId):left;
        }
        return undefined;
      }finally{active.delete(key);}
    };
    const selected=visit(collectionValueId,initialBindings,initialSnapshots);
    return selected?.kind==="literal"?selected.snapshot:undefined;
  };
  return { environmentFor, recordFieldFor, selectMatchCollectionValue,selectRecordIterationSource };
};

/**
 * Builds an on-demand resolver over `program`. Nothing is evaluated until
 * `resolve` is actually called for a given bindingId.
 */
export const createLazyScalarProgramEvaluator = (
  program: ScalarProgram,
  resolveGeometryProperty?: (reference: TypedScalarGeometryPropertyReferenceNode, sourceOrder: number,
    observeIndex?: import("./scalarInspection").ScalarInspectionFrame["observe"]) => ScalarEvaluation,
  resolveGeometryTarget?: (target: ScalarExpressionResolvedGeometryTarget, sourceOrder: number) => GeometryBuiltinTargetLookupResult | undefined,
  resolveCollectionLength?: (collectionValueId: string, sourceOrder: number) => number | undefined,
  resolveGeometryCollectionEndpoint?: GeometryCollectionEndpointResolver,
  serviceGeometryDemand?: GeometryMaterializationService,
  inspection?: ScalarInspectionCapture,
  context?: {
    actualReads?: import("./actualReads").ActualReads;
    withGeneratedReadBinding?: <T>(bindingId:BindingId,evaluate:()=>T)=>T;
    statements: ReadonlyMap<BindingId, ScalarProgramStatement>;
    resolveIterationRecord?: (valueId: string) => ScalarProgramCollectionSnapshot | undefined;
    resolveLoopMember?:import("./expressionEvaluator").ScalarLoopMemberResolver;
    resolveLoopMemberRecord?:LoopMemberRecordResolver;
    iteration?: {
      activeIterationBindingIds: ReadonlySet<BindingId>;
      lookupOutsideFrame: (bindingId: BindingId) => ScalarEvaluation;
      onStableCache?: (peek: (bindingId: BindingId) => ScalarEvaluation | undefined) => void;
    };
  }
): LazyScalarProgramEvaluator => {
  const iteration = context?.iteration;
  const reads = context?.actualReads;
  const frameId = iteration && reads?.frame();
  const endpoint = (id: BindingId) => frameId ? `binding:frame:${frameId}:${id}` : `binding:${id}`;
  const statementByBindingId = context?.statements ??
    new Map(program.statements.map(statement => [statement.bindingId, statement]));

  const cache = new Map<BindingId, ScalarEvaluation>();
  iteration?.onStableCache?.(bindingId => cache.get(bindingId));
  // Defense-in-depth only (see module comment): a compiled program is already
  // proven acyclic before it reaches this module. Guards against this new
  // on-demand resolution ever silently looping forever if that upstream
  // invariant were somehow violated, rather than letting it hang.
  const inProgressBindingIds = new Set<BindingId>();

  // Transient values are reused only during one resolve / geometry-state view.
  const requestResults = new Map<BindingId, ScalarEvaluation>();
  const frameFor = (statement: ScalarProgramStatement) => {
    const capture = inspection?.frame(statement, statement.declaration.initializer);
    const observeGeometryProperty = capture?.geometryPropertyLookup;
    const environment: ScalarEvaluationEnvironment = {
      ...(capture ? { onExpressionEvaluated: capture.observe } : {}),
      lookupBinding: reads ? id => {
        reads.read(statementByBindingId.get(id)?.iterationOwnerBindingId ? endpoint(id) : `binding:${id}`);
        return resolve(id);
      } : resolve,
      ...(resolveGeometryProperty ? { lookupGeometryProperty: (reference) => resolveGeometryProperty(reference, statement.sourceOrder) } : {}),
      ...(resolveGeometryTarget ? { lookupGeometryTarget: (target) => resolveGeometryTarget(target, statement.sourceOrder) } : {}),
      ...(resolveGeometryCollectionEndpoint
        ? { lookupGeometryCollectionEndpoint: (target, index) => resolveGeometryCollectionEndpoint(target, index, statement.sourceOrder) }
        : {}),
      ...(collectionResolver ? collectionResolver.environmentFor(statement.sourceOrder) : {}),
      ...(observeGeometryProperty && resolveGeometryProperty ? {
        lookupGeometryProperty: reference => observeGeometryProperty(reference, observeIndex =>
          resolveGeometryProperty(reference, statement.sourceOrder, observeIndex))
      } : {}),
      ...(resolveCollectionLength ? {
        lookupCollectionLength: (collectionValueId: string) =>
          resolveCollectionLength(collectionValueId, statement.sourceOrder) ??
          collectionResolver?.environmentFor(statement.sourceOrder).lookupCollectionLength?.(collectionValueId)
      } : {})
    };
    return { statement, capture, expression: createTypedExpressionEvaluation(statement.declaration.initializer, environment) };
  };

  const resolve = (bindingId: BindingId): ScalarEvaluation => {
    const statement = statementByBindingId.get(bindingId);
    const owner = statement?.iterationOwnerBindingId;
    if (iteration && (!owner || !iteration.activeIterationBindingIds.has(owner))) {
      return iteration.lookupOutsideFrame(bindingId);
    }
    if (iteration) reads?.read(endpoint(bindingId));
    const cached = cache.get(bindingId) ?? requestResults.get(bindingId);
    if (cached) return cached;
    if (!statement || (owner && !iteration)) {
      return { status: "error", type: statement?.declaration.declaredType ?? { kind: "number" },
        issueCode: "evaluation-binding-unavailable", bindingId };
    }
    if (inProgressBindingIds.has(bindingId)) {
      return { status: "error", type: statement.declaration.declaredType, issueCode: "evaluation-binding-cycle-guard", bindingId };
    }
    // Yield only an actually reached dependency. The existing expression
    // continuation retains operands, selected scopes and observer ordering.
    if (inProgressBindingIds.size) throw new ScalarBindingDemand(bindingId);
    inProgressBindingIds.add(bindingId);
    const frames = [frameFor(statement)];
    try {
      for (;;) {
        const frame = frames[frames.length - 1]!;
        const stepWithinReads=()=>reads
          ? reads.within(endpoint(frame.statement.bindingId), () => frame.expression.next())
          : frame.expression.next();
        const step=context?.withGeneratedReadBinding?context.withGeneratedReadBinding(frame.statement.bindingId,stepWithinReads):stepWithinReads();
        if (!step.done) {
          if (step.value instanceof GeometryMaterializationDemand) {
            if (!serviceGeometryDemand) throw step.value;
            serviceGeometryDemand(step.value);
            continue;
          }
          const dependency = statementByBindingId.get(step.value.bindingId)!;
          inProgressBindingIds.add(dependency.bindingId);
          frames.push(frameFor(dependency));
          continue;
        }
        const evaluation = resultForDeclaredType(step.value, frame.statement.declaration.declaredType);
        const transient = isTransientUnavailableEvaluation(evaluation);
        (transient ? requestResults : cache).set(frame.statement.bindingId, evaluation);
        if (frame.capture) inspection?.accept(frame.capture, !transient && evaluation.status === "ok");
        inProgressBindingIds.delete(frame.statement.bindingId);
        frames.pop();
        if (!frames.length) return evaluation;
      }
    } finally {
      inProgressBindingIds.clear();
      requestResults.clear();
    }
  };

  const collectionResolver = createScalarProgramCollectionResolver(
    program,
    resolve,
    resolveGeometryProperty,
    resolveGeometryTarget,
    resolveCollectionLength,
    context?.resolveIterationRecord,
    resolveGeometryCollectionEndpoint,undefined,context?.resolveLoopMember,context?.resolveLoopMemberRecord
  );

  return { resolve,peek:bindingId=>cache.get(bindingId), ...(collectionResolver ? { collectionResolver } : {}) };
};

/**
 * Walks `program.statements` in array order (already source order) && pulls
 * each statement's value from `evaluator` - a stable-result memoized resolver,
 * so anything already resolved (e.g. by a property-materialization lookup made
 * mid-run) is a free cache hit here. Transient unavailable geometry results may
 * be re-evaluated after their graph predecessors become ready. This is what
 * guarantees the returned map's shape/insertion order is always the same
 * regardless of what order (if any) callers resolved bindings in beforehand,
 * so `computedScalarBindings`'s output stays byte-identical to the original
 * eager-sweep implementation.
 */
export const finalizeScalarProgramEvaluation = (
  program: ScalarProgram,
  evaluator: LazyScalarProgramEvaluator,
  demanded:(bindingId:BindingId)=>boolean=()=>true
): ScalarProgramEvaluation => {
  const resultsByBindingId = new Map<BindingId, ScalarEvaluation>();
  for (const statement of program.statements) {
    if (statement.iterationOwnerBindingId||!demanded(statement.bindingId)) continue;
    resultsByBindingId.set(statement.bindingId, evaluator.resolve(statement.bindingId));
  }
  return { resultsByBindingId };
};

/**
 * Evaluates every declaration in `program.statements` && returns them keyed
 * by bindingId, in array order. A thin convenience wrapper for callers that
 * only need the whole-document result with no mid-run lookups of their own -
 * see `finalizeScalarProgramEvaluation` for callers that need to
 * resolve individual bindings before the whole program is walked.
 */
export const evaluateScalarProgram = (
  program: ScalarProgram
): ScalarProgramEvaluation =>
  finalizeScalarProgramEvaluation(program, createLazyScalarProgramEvaluator(program));
