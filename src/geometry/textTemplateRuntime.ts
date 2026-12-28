// Task 27: connects Task 26's compiled TextTemplateAst && Task 22's
// bare-`@binding` `text.text` property source to Task 16's expression
// evaluator && Task 20/21's scalar binding resolver, for the TS reference
// evaluation path. Mirrors propertyBindingRuntime.ts/controlBooleanRuntime.ts's
// three-step shape (re-key once per compiled document -> group/lookup by
// elementId -> resolve/materialize via a caller-supplied resolver), never
// re-parsing source || re-resolving a binding name.
//
// Two independent pieces remain only because quoted templates && plain text
// property values have different presentation behavior:
// - `text.text` bare `@name` || a compound string expression is compiled by
//   the common property frontend && routed through this physical path.
// - A quoted `"...{...}..."` value is a compiled TextTemplateAst (Task 26);
//   `evaluateElementTextTemplate` walks its segments via Task 16's
//   evaluateTypedExpression for typed holes && uses the existing local
//   numeric-expression evaluator for numeric holes, scoped to one compiled
//   hole rather than a whole-string scan.

import type { CadElement, CadElementType, ComputedGeometry, ElementId } from "../types/geometry";
import type { BindingId } from "@nuinuicad/nui-language";
import { propertyBindingOccurrenceKey, type ScalarValueSource } from "@nuinuicad/nui-language";
import type { TextRawNumericInspectionSelector, NumericArithmeticReduction, TextTemplateAst } from "@nuinuicad/nui-language";
import { evaluateTextTemplate, type EvaluateNumericExpressionHole } from "../scalars/textTemplateEvaluator";
import type { ScalarEvaluation } from "@nuinuicad/nui-language";
import type { TypedScalarExpression } from "@nuinuicad/nui-language";
import { findParameterDefinition, scalarTypeForParameterDefinition } from "@nuinuicad/nui-language";
import type { NumericExpressionError } from "@nuinuicad/nui-language";
import { evaluateNumericValue, evaluateSelectedNumericValue, normalizeNumericExpressionInput, textNumber } from "./numericExpressions";
import type { PropertyBindingRuntimeEntry } from "./propertyBindingRuntime";
import type { ScalarEvaluationEnvironment } from "../scalars/expressionEvaluator";
import type { TextTemplateCollectionLookups } from "./elementEvaluatorTypes";

export type TextTemplateRuntimeSource = {
  textTemplates: ReadonlyMap<string, TextTemplateAst>;
  elementIdByStatementIndex: ReadonlyMap<number, ElementId>;
  materializedTextTemplates?: readonly { elementId: ElementId; template: TextTemplateAst }[];
};

/**
 * Re-keys Task 26's compiled `textTemplates` (statementIndex-keyed occurrence
 * map) into an elementId-keyed map - one AST per element (`label(text:...)`
 * has exactly one `text:` attribute per statement), mirroring
 * controlBooleanRuntime.ts's buildConditionalGroupConditionsByElementId
 * shape rather than the array-based standard-property builders. Call this
 * exactly once per compiled document, never per element || per evaluation.
 */
export const buildTextTemplateEntriesByElementId = (
  source: TextTemplateRuntimeSource
): ReadonlyMap<ElementId, TextTemplateAst> => {
  const byElementId = new Map<ElementId, TextTemplateAst>();
  for (const [statementIndex, elementId] of source.elementIdByStatementIndex) {
    const ast = source.textTemplates.get(propertyBindingOccurrenceKey(statementIndex, "text"));
    if (ast) byElementId.set(elementId, ast);
  }
  for (const entry of source.materializedTextTemplates ?? []) byElementId.set(entry.elementId, entry.template);
  return byElementId;
};

/** Evaluation-only projection for Rust: spans && dependency metadata remain
 * TypeScript-only compiler/editor data, while Rust receives the compiled
 * segment content && already-resolved typed expression AST unchanged. */
export type RustTextTemplateSegment =
  | { kind: "literal"; cooked: string }
  | { kind: "hole"; holeKind: "numeric"; raw: string }
  | { kind: "hole"; holeKind: "string" | "number" | "boolean"; expression: TypedScalarExpression };

export const toRustTextTemplateSegments = (ast: TextTemplateAst): RustTextTemplateSegment[] =>
  ast.segments.map((segment): RustTextTemplateSegment => {
    if (segment.kind === "literal") return { kind: "literal", cooked: segment.cooked };
    if (segment.holeKind === "numeric") return { kind: "hole", holeKind: "numeric", raw: segment.raw };
    return { kind: "hole", holeKind: segment.holeKind, expression: segment.expression };
  });

/** Legacy physical route for the bare `text.text` property. */
const TEXT_PROPERTY_TARGETS: Readonly<Partial<Record<CadElementType, readonly string[]>>> = {
  text: ["text"]
};

export type TextPropertyBindingRuntimeSource = {
  propertyBindings: ReadonlyMap<string, ScalarValueSource>;
  elementIdByStatementIndex: ReadonlyMap<number, ElementId>;
  materializedPropertyBindings?: readonly {
    elementId: ElementId;
    parameterKey: string;
    source: ScalarValueSource;
  }[];
};

/**
 * Re-keys the already-compiled bare `text.text` binding source(s) into an
 * elementId-keyed list, exactly once per compiled document - never per
 * element, never per evaluation.
 */
export const buildTextPropertyBindingRuntimeEntries = (
  source: TextPropertyBindingRuntimeSource,
  elements: readonly CadElement[]
): PropertyBindingRuntimeEntry[] => {
  const elementsById = new Map(elements.map((element) => [element.id, element]));
  const entries: PropertyBindingRuntimeEntry[] = [];

  for (const [statementIndex, elementId] of source.elementIdByStatementIndex) {
    const element = elementsById.get(elementId);
    if (!element) continue;
    const parameterKeys = TEXT_PROPERTY_TARGETS[element.type];
    if (!parameterKeys) continue;

    for (const parameterKey of parameterKeys) {
      const value = source.propertyBindings.get(propertyBindingOccurrenceKey(statementIndex, parameterKey));
      if (!value || value.kind === "literal") continue;
      const expectedType = scalarTypeForParameterDefinition(findParameterDefinition(element, parameterKey));
      if (!expectedType) continue;
      entries.push({
        elementId,
        parameterKey,
        ...(value.kind === "binding" ? { bindingId: value.bindingId } : { expression: value.expression }),
        expectedType
      });
    }
  }

  for (const occurrence of source.materializedPropertyBindings ?? []) {
    const element = elementsById.get(occurrence.elementId);
    if (!element || !TEXT_PROPERTY_TARGETS[element.type]?.includes(occurrence.parameterKey)) continue;
    const expectedType = scalarTypeForParameterDefinition(findParameterDefinition(element, occurrence.parameterKey));
    if (!expectedType || occurrence.source.kind === "literal") continue;
    entries.push({
      elementId: occurrence.elementId,
      parameterKey: occurrence.parameterKey,
      ...(occurrence.source.kind === "binding" ? { bindingId: occurrence.source.bindingId } : { expression: occurrence.source.expression }),
      expectedType
    });
  }

  return entries;
};

export type RawTextNumericObservation = {
  selector: TextRawNumericInspectionSelector;
  record: (reduction: NumericArithmeticReduction, root: number) => void;
};
export type TextTemplateElementContext = {
  observeRawNumeric?: RawTextNumericObservation;
  computedGeometry: Map<ElementId, ComputedGeometry>;
  elementsById: Map<ElementId, CadElement>;
  localVariables?: Map<string, number>;
  localVariableNames?: Map<string, string>;
  currentElement: CadElement;
  elements?: CadElement[];
  resolveGeometryProperty?: ScalarEvaluationEnvironment["lookupGeometryProperty"];
  resolveGeometryTarget?: ScalarEvaluationEnvironment["lookupGeometryTarget"];
  collectionLookups?: TextTemplateCollectionLookups;
  serviceGeometryDemand?: import("../scalars/expressionEvaluator").GeometryMaterializationService;
};

/** Evaluation result consumed by textEvaluator.ts. */
export type TextTemplateRuntimeResult = { text?: string; error?: NumericExpressionError };

/**
 * Evaluates one element's compiled TextTemplateAst. Returns the same
 * `{text}` / `{error: NumericExpressionError}` result. textEvaluator.ts turns
 * numeric-expression-hole failures into DependencyError entries. Typed-hole
 * failures use the element's own id as `dependencyId` (mirrors evaluationContext.ts's
 * `geometryError` convention: a self-referential evaluation error, not a
 * missing geometry dependency).
 */
export const evaluateElementTextTemplate = (
  ast: TextTemplateAst,
  context: TextTemplateElementContext,
  resolveBinding: (bindingId: BindingId) => ScalarEvaluation
): TextTemplateRuntimeResult => {
  const evaluateNumericExpressionHole: EvaluateNumericExpressionHole = (raw, ordinal) => {
    const normalizedExpression = normalizeNumericExpressionInput(
      raw,
      context.elements ?? Array.from(context.elementsById.values()),
      context.currentElement
    );
    const args = {
      value: { kind: "expression" as const, expression: normalizedExpression },
      computedGeometry: context.computedGeometry,
      elementsById: context.elementsById,
      localVariables: context.localVariables,
      localVariableNames: context.localVariableNames,
      currentElement: context.currentElement,
      elements: context.elements
    };
    const observation = context.observeRawNumeric;
    // Select the existing parser for this one actual raw segment. If the
    // normalizer did more than trim, normal evaluation continues unobserved.
    const selected = observation?.selector.ordinal === ordinal && observation.selector.raw === raw &&
      normalizedExpression === raw.trim() && normalizedExpression.length === observation.selector.rootSpan.end;
    const result = selected ? evaluateSelectedNumericValue(args, observation.selector.targetSpan) : evaluateNumericValue(args);
    if (selected && "arithmeticReduction" in result && result.arithmeticReduction && result.value !== undefined && Number.isFinite(result.value)) {
      observation.record(result.arithmeticReduction as NumericArithmeticReduction, result.value);
    }
    if (result.error) {
      return { ok: false, message: result.error.message, dependencyId: result.error.dependencyId, dependencyName: result.error.dependencyName };
    }
    return { ok: true, text: textNumber(result.value ?? 0) };
  };

  const result = evaluateTextTemplate(ast, {
    lookupBinding: resolveBinding,
    lookupGeometryProperty: context.resolveGeometryProperty,
    lookupGeometryTarget: context.resolveGeometryTarget,
    ...context.collectionLookups
  }, evaluateNumericExpressionHole, textNumber, context.serviceGeometryDemand);
  if (result.status === "ok") return { text: result.text };

  if (result.error.origin === "numeric") {
    return {
      error: {
        dependencyId: result.error.dependencyId ?? context.currentElement.id,
        dependencyName: result.error.dependencyName,
        message: result.error.message
      }
    };
  }
  return {
    error: {
      dependencyId: context.currentElement.id,
      dependencyName: context.currentElement.name,
      message: result.error.message
    }
  };
};
