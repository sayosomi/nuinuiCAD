import type { ModuleScalarExpressionSemantic, ModuleScalarExpressionSite, ModuleScalarSourceTarget } from "../dsl/moduleSemanticTypes";
import type { CadElement, NumericValue } from "../types/geometry";
import { getParameterValue } from "../parameters/parameterAccess";
import { isNumericExpression } from "../geometry/numericExpressions";
import { tokenizeScalarExpression } from "./expressionTokenizer";
import { collectScalarExpressionReferences } from "./expressionReferenceCollector";
import type { Binding } from "./bindingCatalog";
import type { CompiledNumericBinding, CompiledNumericBindingReference } from "./numericBindingCompiler";
import type { TypedScalarExpression } from "./typedExpressionAst";

const scalarValueExpression = (element: CadElement, parameterKey: string): Extract<NumericValue, { kind: "expression" }> | undefined => {
  const value = getParameterValue(element, parameterKey) as NumericValue | undefined;
  return value !== undefined && isNumericExpression(value) ? value : undefined;
};

const semanticReferencesUsedByAst = (semantic: ModuleScalarExpressionSemantic) => {
  const astReferences = collectScalarExpressionReferences(semantic.ast);
  return semantic.references.filter((reference) =>
    reference.authoredMember || astReferences.some((astReference) => astReference.span.start === reference.span.start)
  );
};

/**
 * Compiles canonical scalar occurrences in a materialized numeric value,
 * including module-owned iteration bindings.
 */
export const numericSourceForModuleSite = (
  element: CadElement,
  site: ModuleScalarExpressionSite,
  bindingForTarget: (target: ModuleScalarSourceTarget, name: string, statementIndex: number) => Binding | undefined,
  loweredExpression?: TypedScalarExpression
): CompiledNumericBinding | undefined => {
  // Source record position selects the already-compiled stable slot. Runtime
  // payloads carry that slot id, never the source array position as identity.
  const intermediate = site.parameterKey?.match(/^intermediates:(\d+):(.+)$/);
  const slot = intermediate && element.type === "bezierCurve" ? element.intermediatePoints[Number(intermediate[1])] : undefined;
  const parameterKey = intermediate
    ? slot ? `intermediate:${slot.id}:${intermediate[2]}` : undefined
    : site.parameterKey;
  if (!parameterKey) return undefined;
  const value = scalarValueExpression(element, parameterKey);
  return value
    ? numericSourceForModuleValue(value, parameterKey, site, bindingForTarget, loweredExpression)
    : undefined;
};

/** Module transformation arguments are recipe values rather than element
 * properties. Feed their already-lowered NumericValue through the same
 * semantic-target to canonical-BindingId path as ordinary numeric sites. */
export const numericSourceForModuleValue = (
  value: Extract<NumericValue, { kind: "expression" }>,
  parameterKey: string,
  site: ModuleScalarExpressionSite,
  bindingForTarget: (target: ModuleScalarSourceTarget, name: string, statementIndex: number) => Binding | undefined,
  loweredExpression?: TypedScalarExpression
): CompiledNumericBinding | undefined => {
  // Materialized references retain the semantic target selected by Module
  // analysis, including its canonical iteration BindingId.
  let runtimeReady = true;
  if (!value || site.expression.type?.kind !== "number") return undefined;
  const hasTypedNumericInputSlot = loweredExpression?.type?.kind === "number" &&
    site.expression.geometryProperties.some(({ target }) => target?.kind === "constructionInputScalarSlot" ||
      (target?.kind === "forGroupOccurrenceProperty" && target.numericInputParameterKey !== undefined));

  const { tokens } = tokenizeScalarExpression(value.expression, { start: 0, end: value.expression.length },
    { rolePostfix: site.expression.authoredReferenceRoles });
  const matches = tokens.filter((token) => token.kind === "reference");
  const references = semanticReferencesUsedByAst(site.expression);

  const compiledReferences: CompiledNumericBindingReference[] = [];
  const usedMatchIndexes = new Set<number>();
  for (const reference of references) {
    if(reference.optionalGeometryMatch){
      // The typed presence read owns the immutable geometry identity;
      // the authored scrutinee is not a scalar source-splice binding.
      if(loweredExpression?.type?.kind!=="number")return undefined;
      continue;
    }
    if (reference.recordFieldCollectionIndexSpan && reference.resolution === "resolved" &&
        reference.target?.kind === "recordField" && reference.collectionElementType) {
      // The canonical typed expression owns both selectors and the field.
      // Its normalized receiver/field name is not an authored scalar token.
      if (loweredExpression?.type?.kind !== "number") return undefined;
      continue;
    }
    if (reference.authoredCollectionIndexSpan && reference.target?.kind === "deferredModuleCollectionExport") {
      // The collection operand is a typed dependency, not a scalar binding
      // or a legacy token to splice; the index's own bindings are still visited.
      if (loweredExpression?.type?.kind !== "number") return undefined;
      continue;
    }
    if (site.expression.geometryProperties.some(read => (read.authoredOrdinaryMember ||
        (read.authoredRecordGeometry && read.resolution === "resolved" && read.target?.kind === "recordField" &&
          reference.target?.kind === "recordField" && read.target.property === reference.target.property)) &&
        read.span.start === reference.span.start && read.span.end === reference.span.end)) {
      // The typed operand owns the exact Record field, including a geometry
      // read through it. Its normalized name is not a legacy token to splice.
      if (loweredExpression?.type?.kind !== "number") return undefined;
      continue;
    }
    if (reference.authoredMember) {
      // This member is an already-lowered binding dependency, never a
      // legacy token eligible for numeric string splicing.
      const target = reference.target;
      const binding = target?.kind === "deferredModuleScalarExport"
        ? bindingForTarget(target, reference.name, reference.span.start) : undefined;
      if (!binding || binding.kind !== "typed" || loweredExpression?.type?.kind !== "number") return undefined;
      compiledReferences.push({
        bindingId: binding.id, name: reference.name, span: reference.span, nameSpan: reference.nameSpan, physicalNameSpan: null,
        expressionStart: null, expressionEnd: null,
        site: { scopeId: "module-runtime", statementIndex: reference.span.start }
      });
      continue;
    }
    const matchIndex = matches.findIndex((candidate, index) =>
      !usedMatchIndexes.has(index) && candidate.name === reference.name
    );
    if (matchIndex < 0) {
      // The semantic slot has a normalized reference name, which is not a
      // literal token in authored #input# source. Retain only its exact typed
      // dependency; never splice the normalized name into the source.
      const slot = hasTypedNumericInputSlot ? site.expression.geometryProperties.find(property =>
        property.resolution === "resolved" && property.target?.kind === "constructionInputScalarSlot" &&
        property.span.start === reference.span.start && property.span.end === reference.span.end
      )?.target : undefined;
      if (slot?.kind !== "constructionInputScalarSlot" ||
          reference.target?.kind !== "moduleLocal" || reference.target.statementId !== slot.statementId) return undefined;
      const binding = bindingForTarget(reference.target, reference.name, reference.span.start);
      if (!binding || binding.kind !== "typed") return undefined;
      compiledReferences.push({
        bindingId: binding.id, name: reference.name, span: reference.span, nameSpan: reference.nameSpan, physicalNameSpan: null,
        expressionStart: null, expressionEnd: null,
        site: { scopeId: "module-runtime", statementIndex: reference.span.start }
      });
      continue;
    }
    usedMatchIndexes.add(matchIndex);
    const match = matches[matchIndex];
    if (!match) return undefined;
    const target = reference.target;
    if (!target || (target.kind !== "parameter" && target.kind !== "moduleLocal" && target.kind !== "documentBinding" && target.kind !== "iteration" && target.kind !== "deferredModuleScalarExport")) {
      runtimeReady = false;
      continue;
    }
    const binding = bindingForTarget(target as ModuleScalarSourceTarget, reference.name, reference.span.start);
    if (!binding || (binding.kind !== "typed" && binding.kind !== "iteration")) {
      runtimeReady = false;
      continue;
    }
    compiledReferences.push({
      bindingId: binding.id,
      name: reference.name,
      span: reference.span,
      nameSpan: reference.nameSpan,
      physicalNameSpan: null,
      expressionStart: match.nameSpan.start,
      expressionEnd: match.nameSpan.end,
      site: { scopeId: "module-runtime", statementIndex: reference.span.start }
    });
  }

  if (runtimeReady && loweredExpression && loweredExpression.type?.kind !== "number") return undefined;
  if (!runtimeReady || !loweredExpression) {
    // A geometry property with a generated occurrence index is evaluated by
    // the typed path. Its index may be a module for-group iteration binding,
    // which is intentionally not a legacy numeric source-splice reference.
    // Keep the typed expression even when that is the only dependency.
    if (loweredExpression && (site.expression.geometryProperties.length > 0 ||
        site.expression.references.some(reference => reference.collectionValueId !== undefined))) {
      return {
        parameterKey,
        expression: value.expression,
        references: compiledReferences,
        typedExpression: loweredExpression,
        ...(hasTypedNumericInputSlot ? { hasTypedNumericInputSlot: true as const } : {})
      };
    }
    return compiledReferences.length === 0
      ? undefined
      : { parameterKey, expression: value.expression, references: compiledReferences };
  }
  return {
    parameterKey,
    expression: value.expression,
    references: compiledReferences,
    ...(loweredExpression ? { typedExpression: loweredExpression } : {}),
    ...(hasTypedNumericInputSlot ? { hasTypedNumericInputSlot: true as const } : {})
  };
};
