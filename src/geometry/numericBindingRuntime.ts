// Runtime materialization for compiled typed occurrences inside general
// numeric expressions. The numeric-expression compiler owns non-typed
// untyped numeric syntax;
// this module replaces only compiler-proven BindingId slots before that
// parser runs.  It never inserts a typed value into a name map || resolves a
// typed name at runtime.
import type { CadElement, DependencyError, ElementId, NumericValue } from "../types/geometry";
import type { BindingId } from "@nuinuicad/nui-language";
import type { CompiledNumericBinding } from "@nuinuicad/nui-language";
import type { CompiledTransformationNumericBinding } from "@nuinuicad/nui-language";
import { propertyBindingOccurrenceKey } from "@nuinuicad/nui-language";
import type { ScalarEvaluation } from "@nuinuicad/nui-language";
import { evaluateTypedExpression, evaluateTypedExpressionWithGeometryDemands, type GeometryMaterializationService } from "../scalars/expressionEvaluator";
import type { GeometryBuiltinTargetLookupResult } from "../scalars/expressionEvaluator";
import type {
  ScalarExpressionResolvedGeometryTarget,
  ScalarExpressionResolvedOptionalMemberTarget,
  ScalarExpressionType,
  TypedScalarExpression
} from "@nuinuicad/nui-language";
import { getParameterValue, setParameterValue } from "@nuinuicad/nui-language";
import { isNumericExpression } from "./numericExpressions";
import { geometryError } from "./evaluationContext";
import { numericLiteralForExpression } from "@nuinuicad/nui-language";
import type { ScalarInspectionFrame } from "../scalars/scalarInspection";
import { runtimeIssueMessage } from "../scalars/runtimeIssueMessages";
import {
  traceSelectedLegacySplices, type MaterializedLegacyArithmeticOperator, type SelectedLegacySpliceRequest
} from "./numericSelectedLegacySplice";

export type NumericBindingRuntimeEntry = {
  elementId: ElementId;
  parameterKey: string;
  expression: string;
  typedExpression?: TypedScalarExpression;
  references: readonly {
    bindingId: BindingId;
    name: string;
    expressionStart: number;
    expressionEnd: number;
  }[];
};

export type TransformationNumericBindingRuntimeEntry = NumericBindingRuntimeEntry & {
  recipeId: string;
  /** Exact compiled operation path, for example `endPoint.x`. */
  parameterPath: string;
};

export type NumericBindingRuntimeSource = {
  numericBindings: ReadonlyMap<string, CompiledNumericBinding>;
  elementIdByStatementIndex: ReadonlyMap<number, ElementId>;
  materializedNumericBindings?: readonly {
    elementId: ElementId;
    binding: CompiledNumericBinding;
  }[];
};

const spliceReferences = (binding: CompiledNumericBinding): NumericBindingRuntimeEntry["references"] =>
  binding.references.flatMap(reference => {
    if (reference.expressionStart === null) {
      if (!binding.typedExpression) throw new Error("Typed-only numeric reference has no typed expression");
      return [];
    }
    return [{
      bindingId: reference.bindingId, name: reference.name,
      expressionStart: reference.expressionStart, expressionEnd: reference.expressionEnd
    }];
  });

/** Re-keys a source-statement occurrence exactly once.  The entry retains
 * both canonical element identity && parameter path; expression equality is
 * only an additional fail-closed integrity check, never an identity lookup. */
export const buildNumericBindingRuntimeEntries = (
  source: NumericBindingRuntimeSource,
  elements: readonly CadElement[]
): NumericBindingRuntimeEntry[] => {
  const elementsById = new Map(elements.map((element) => [element.id, element]));
  const entries: NumericBindingRuntimeEntry[] = [];
  const bindingsByStatementIndex = new Map<number, CompiledNumericBinding[]>();
  for (const [key, binding] of source.numericBindings) {
    const separator = key.indexOf(":");
    if (separator < 0) continue;
    const statementIndex = Number(key.slice(0, separator));
    // The compiler occurrence key is an identity/integrity boundary. Do not
    // accept a numeric prefix or parameter spelling that only normalizes to it.
    if (key !== propertyBindingOccurrenceKey(statementIndex, binding.parameterKey)) continue;
    const bucket = bindingsByStatementIndex.get(statementIndex);
    if (bucket) bucket.push(binding);
    else bindingsByStatementIndex.set(statementIndex, [binding]);
  }
  for (const [statementIndex, elementId] of source.elementIdByStatementIndex) {
    if (!elementsById.has(elementId)) continue;
    for (const binding of bindingsByStatementIndex.get(statementIndex) ?? []) {
      entries.push({
        elementId,
        parameterKey: binding.parameterKey,
        expression: binding.expression,
        ...(binding.typedExpression ? { typedExpression: binding.typedExpression } : {}),
        references: spliceReferences(binding)
      });
    }
  }
  for (const occurrence of source.materializedNumericBindings ?? []) {
    if (!elementsById.has(occurrence.elementId)) continue;
    const binding = occurrence.binding;
    entries.push({
      elementId: occurrence.elementId,
      parameterKey: binding.parameterKey,
      expression: binding.expression,
      ...(binding.typedExpression ? { typedExpression: binding.typedExpression } : {}),
      references: spliceReferences(binding)
    });
  }
  return entries;
};

export const buildTransformationNumericBindingRuntimeEntries = (
  bindings: readonly CompiledTransformationNumericBinding[]
): TransformationNumericBindingRuntimeEntry[] => bindings.map(({ recipeId, parameterPath, binding }) => ({
  recipeId,
  parameterPath,
  elementId: recipeId,
  parameterKey: binding.parameterKey,
  expression: binding.expression,
  ...(binding.typedExpression ? { typedExpression: binding.typedExpression } : {}),
  references: spliceReferences(binding)
}));

export const groupNumericBindingRuntimeEntriesByElement = (
  entries: readonly NumericBindingRuntimeEntry[]
): ReadonlyMap<ElementId, NumericBindingRuntimeEntry[]> => {
  const result = new Map<ElementId, NumericBindingRuntimeEntry[]>();
  for (const entry of entries) {
    const bucket = result.get(entry.elementId);
    if (bucket) bucket.push(entry);
    else result.set(entry.elementId, [entry]);
  }
  return result;
};

type NumericBindingResolveFn = (bindingId: BindingId) => ScalarEvaluation;
type NumericBindingGeometryResolveFn = (
  reference: Extract<TypedScalarExpression, { kind: "geometryProperty" }>
) => ScalarEvaluation;
type NumericBindingGeometryTargetResolveFn = (
  target: ScalarExpressionResolvedGeometryTarget
) => GeometryBuiltinTargetLookupResult | undefined;
type NumericBindingOptionalMemberResolveFn = (
  target: ScalarExpressionResolvedOptionalMemberTarget,
  type: ScalarExpressionType
) => ScalarEvaluation;

export type NumericMaterializationResult =
  | { ok: true; element: CadElement; legacyArithmeticOperator?: MaterializedLegacyArithmeticOperator }
  | { ok: false; errors: DependencyError[] };

const mappingFailure = (element: CadElement, parameterKey: string) =>
  geometryError(element, `"${element.name}" の "${parameterKey}" の数値式を正準の型付き参照へ対応付けられません。`);

const evaluationFailure = (
  element: CadElement,
  entry: NumericBindingRuntimeEntry,
  evaluation: ScalarEvaluation,
  elements?: readonly CadElement[]
): DependencyError => {
  const issueCode = evaluation.status === "error"
    ? evaluation.issueCode
    : evaluation.value.kind === "number" && !Number.isFinite(evaluation.value.value)
      ? "evaluation-non-finite-result"
      : "evaluation-runtime-value-type-mismatch";
  const context = evaluation.status === "error" ? evaluation.context : undefined;
  const bindingId = evaluation.status === "error" ? evaluation.bindingId : undefined;
  const target = bindingId === undefined && context?.kind === "geometryBuiltinTarget"
    ? elements?.find((candidate) => candidate.id === context.targetElementId)
    : undefined;
  const missingDependencyId = bindingId ?? (context?.kind === "geometryBuiltinTarget"
    ? context.targetElementId
    : entry.expression);

  return {
    elementId: element.id,
    elementName: element.name,
    missingDependencyId,
    ...(target ? { missingDependencyName: target.name } : {}),
    message: `${element.name} の数値式を評価できません。${runtimeIssueMessage(issueCode, context, elements)}`
  };
};

export const materializeNumericBindingElement = (
  element: CadElement,
  entries: readonly NumericBindingRuntimeEntry[] | undefined,
  resolveBinding: NumericBindingResolveFn,
  resolveGeometryProperty?: NumericBindingGeometryResolveFn,
  resolveGeometryTarget?: NumericBindingGeometryTargetResolveFn,
  resolveOptionalMember?: NumericBindingOptionalMemberResolveFn,
  elements?: readonly CadElement[],
  collectionLookup?: Pick<Parameters<typeof evaluateTypedExpression>[1],
    "lookupCollectionIndex" | "lookupCollectionLength" | "lookupCollectionLengthEvaluation" | "lookupGeometryCollectionEndpoint">,
  canonicalSourceElement?: CadElement,
  serviceGeometryDemand?: GeometryMaterializationService,
  inspection?: {
    frame: (entry: NumericBindingRuntimeEntry, node: TypedScalarExpression) => ScalarInspectionFrame | undefined;
    applied: (frame: ScalarInspectionFrame, value: ScalarEvaluation) => void;
  },
  selectedLegacySplice?: SelectedLegacySpliceRequest
): NumericMaterializationResult => {
  if (!entries?.length) return { ok: true, element };
  let materialized = element;
  const errors: DependencyError[] = [];
  const selectedTarget = selectedLegacySplice?.runtimeElementId === element.id &&
    selectedLegacySplice.sourceRevision === selectedLegacySplice.target.sourceRevision &&
    (canonicalSourceElement ?? element).id === selectedLegacySplice.target.elementId
    ? selectedLegacySplice.target : undefined;
  let selectedEntrySeen = false;
  let legacyArithmeticOperator: MaterializedLegacyArithmeticOperator | undefined;
  for (const entry of entries) {
    const selectedSlot = selectedTarget && entry.parameterKey === selectedTarget.key;
    const selectedEntry = selectedSlot && !selectedEntrySeen &&
      entry.elementId === selectedTarget.elementId && entry.expression === selectedTarget.expression;
    if (selectedSlot) {
      selectedEntrySeen = true;
      legacyArithmeticOperator = undefined;
    }
    let entryFailed = false;
    // Generated clones may remap normalized geometry tokens. Validate typed
    // sidecars against their canonical source template; resolved operands use
    // the current frame map rather than reparsing the clone's spelling.
    const value = getParameterValue(entry.typedExpression && canonicalSourceElement
      ? canonicalSourceElement : materialized, entry.parameterKey) as NumericValue | undefined;
    if (!value || !isNumericExpression(value) || value.expression !== entry.expression) {
      errors.push(mappingFailure(materialized, entry.parameterKey));
      return { ok: false, errors };
    }
    if (entry.typedExpression) {
      const frame = inspection?.frame(entry, entry.typedExpression);
      const evaluation = evaluateTypedExpressionWithGeometryDemands(entry.typedExpression, {
        ...collectionLookup,
        ...(frame ? { onExpressionEvaluated: frame.observe } : {}),
        lookupBinding: resolveBinding,
        ...(resolveGeometryProperty ? { lookupGeometryProperty: resolveGeometryProperty } : {}),
        ...(resolveGeometryTarget ? { lookupGeometryTarget: resolveGeometryTarget } : {}),
        ...(resolveOptionalMember ? { lookupOptionalMember: resolveOptionalMember } : {})
      }, serviceGeometryDemand);
      if (evaluation.status !== "ok" || evaluation.type.kind !== "number" || evaluation.value.kind !== "number" || !Number.isFinite(evaluation.value.value)) {
        errors.push(evaluationFailure(materialized, entry, evaluation, elements));
        continue;
      }
      materialized = setParameterValue(materialized, entry.parameterKey, evaluation.value.value);
      if (frame && Object.is(getParameterValue(materialized, entry.parameterKey), evaluation.value.value)) {
        inspection?.applied(frame, evaluation);
      }
      continue;
    }
    let expression = value.expression;
    const spliceTrace = selectedEntry && selectedTarget ? traceSelectedLegacySplices(selectedTarget) : undefined;
    // Keep the ordinary splice walk free of selected-reference checks. The
    // selected walk records the same validated replacement, never a second lookup.
    if (spliceTrace) {
      for (const reference of [...entry.references].reverse()) {
        const evaluation = resolveBinding(reference.bindingId);
        const evaluatedValue = evaluation.status === "ok" ? evaluation.value : null;
        if (evaluation.status !== "ok" || evaluation.type.kind !== "number" || evaluatedValue?.kind !== "number" || !Number.isFinite(evaluatedValue.value)) {
          errors.push(evaluationFailure(materialized, entry, evaluation, elements));
          entryFailed = true;
          break;
        }
        if (expression.slice(reference.expressionStart, reference.expressionEnd) !== reference.name) {
          errors.push(mappingFailure(materialized, entry.parameterKey));
          return { ok: false, errors };
        }
        const literal = numericLiteralForExpression(evaluatedValue.value);
        if (literal === null) {
          errors.push(evaluationFailure(materialized, entry, evaluation, elements));
          entryFailed = true;
          break;
        }
        expression = `${expression.slice(0, reference.expressionStart)}${literal}${expression.slice(reference.expressionEnd)}`;
        spliceTrace.applied(reference.expressionStart, reference.expressionEnd, literal.length,
          reference.bindingId, evaluatedValue.value, literal);
      }
    } else {
      for (const reference of [...entry.references].reverse()) {
        const evaluation = resolveBinding(reference.bindingId);
        const evaluatedValue = evaluation.status === "ok" ? evaluation.value : null;
        if (evaluation.status !== "ok" || evaluation.type.kind !== "number" || evaluatedValue?.kind !== "number" || !Number.isFinite(evaluatedValue.value)) {
          errors.push(evaluationFailure(materialized, entry, evaluation, elements));
          entryFailed = true;
          break;
        }
        if (expression.slice(reference.expressionStart, reference.expressionEnd) !== reference.name) {
          errors.push(mappingFailure(materialized, entry.parameterKey));
          return { ok: false, errors };
        }
        const literal = numericLiteralForExpression(evaluatedValue.value);
        if (literal === null) {
          errors.push(evaluationFailure(materialized, entry, evaluation, elements));
          entryFailed = true;
          break;
        }
        expression = `${expression.slice(0, reference.expressionStart)}${literal}${expression.slice(reference.expressionEnd)}`;
      }
    }
    if (entryFailed) continue;
    materialized = setParameterValue(materialized, entry.parameterKey, { kind: "expression", expression });
    const projected = spliceTrace?.finish(expression);
    if (projected && selectedTarget) {
      const applied = getParameterValue(materialized, entry.parameterKey) as NumericValue | undefined;
      if (applied && isNumericExpression(applied) && applied.expression === expression) {
        legacyArithmeticOperator = { runtimeElementId: element.id, key: selectedTarget.key, expression, ...projected };
      }
    }
  }
  if (errors.length > 0) return { ok: false, errors };
  return legacyArithmeticOperator
    ? { ok: true, element: materialized, legacyArithmeticOperator }
    : { ok: true, element: materialized };
};
