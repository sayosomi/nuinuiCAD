import { projectDeferredBuiltinLoopOperands } from "./expressionAst";
import { loopMemberReferencesForAst } from "../dsl/moduleSemanticAnalysis";
// Compiles every condition that the shared scalar parser can represent into a
// typed boolean expression. Syntax outside that parser remains on the
// migration-era numeric path until the final cleanup task.
//
// Unlike src/scalars/propertyBindingCompiler.ts (Task 22), this module does
// not route through ParameterDefinition.kind/SCALAR_ELIGIBLE_PARAMETER_KINDS
// at all: `condition`'s ParameterDefinition intentionally stays `kind:
// "number"` (its literal/UI shape is unchanged), && the whole
// attribute value here is a full expression - not a single `@name` token -
// so Task 22's bare-reference-only compiler cannot represent it.

import type { CadElement, ElementId } from "../types/geometry";
import type { DslDiagnostic, DslSpan, DslStatement } from "../dsl/dslTypes";
import type { DslStatementInclusion } from "../dsl/dslCompilationGuard";
import { exactPhysicalSpan, type DiagnosticSpanContext } from "../dsl/dslDiagnosticSpan";
import type { BindingAnalysis } from "./bindingAnalysis";
import { resolveReferencesAtSites, type SiteReferenceRequest } from "./bindingResolution";
import { parseScalarExpression } from "./expressionParser";
import { typecheckScalarExpression } from "./expressionTypecheck";
import { propertyBindingOccurrenceKey } from "./propertyBindingCompiler";
import { unresolvedReferenceMessage } from "./typedDeclarationAnalysis";
import type { TypedScalarExpression, ScalarExpressionResolvedGeometryProperty } from "./typedExpressionAst";
import type { ScalarExpressionAst } from "./expressionAst";
import type { TransformationStageSelection } from "../dsl/transformationRecipes";
import { collectScalarExpressionReferences } from "./expressionReferenceCollector";
import { resolveGeometryPropertyMetadata } from "./typedGeometryPropertyResolution";
import { createElementNameContext } from "../model/elementNames";
import { prepareRecordScalarExpressionFromCatalog } from "./recordScalarLowering";

export const CONDITIONAL_GROUP_CONDITION_UNRESOLVED_CODE = "conditional-group-condition-unresolved";
export const CONDITIONAL_GROUP_CONDITION_INVALID_CODE = "conditional-group-condition-invalid";
export const CONDITIONAL_GROUP_CONDITION_TYPE_MISMATCH_CODE = "conditional-group-condition-type-mismatch";

export type CompileConditionalGroupConditionsInput = {
  statements: readonly DslStatement[];
  elementIdByStatementIndex: ReadonlyMap<number, ElementId>;
  elements: readonly CadElement[];
  bindingAnalysis: BindingAnalysis;
  spans: DiagnosticSpanContext;
  includeStatement?: DslStatementInclusion;
  canonicalConditionsByElementId?: ReadonlyMap<ElementId, TypedScalarExpression>;
  canonicalFailedStatements?: ReadonlySet<number>;
  authoredGeometryForStatement?: (statementIndex: number) =>
    Pick<NonNullable<Parameters<typeof resolveGeometryPropertyMetadata>[3]>, "resolveAuthoredGeometryReceiver">;
  resolveLoopMember?: (statementIndex:number,access:import("./expressionAst").AuthoredLoopMemberAccess)=>import("../dsl/moduleSemanticTypes").LoopMemberSourceTarget|null;
  loopMemberRuntimeFor?: import("./typedExpressionAst").ScalarExpressionTypecheckContext["loopMemberRuntimeFor"];
  additionalGeometryPropertyResolver?: (input: {
    statementIndex: number;
    node: Extract<ScalarExpressionAst, { kind: "geometryProperty" }>;
  }) => ScalarExpressionResolvedGeometryProperty | null;
  resolveGeometryStageSelection?: (input: { elementId: ElementId; useStatementIndex: number; members: readonly string[] }) => TransformationStageSelection;
};

export type ConditionalGroupConditionCompilation = {
  sourcesByOccurrenceKey: ReadonlyMap<string, TypedScalarExpression>;
  diagnostics: readonly DslDiagnostic[];
};

/** Exact-span-or-nothing (Task 48) - see typedDeclarationAnalysis.ts's
 * compileDiagnostic. No navigationTarget: a conditionalGroup.condition
 * occurrence that failed to resolve has no separate resolved-index entry to
 * jump to (Task 45's own consumer rows already fall back to a whole-element
 * jump for this same reason - "no Task 43 span index of its own"). */
const diagnosticAt = (
  spans: DiagnosticSpanContext,
  statement: DslStatement,
  span: DslSpan,
  code: string,
  message: string,
  presentation?: DslDiagnostic["presentation"]
): DslDiagnostic => {
  const physicalSpan = exactPhysicalSpan(spans, statement, span);
  return {
    severity: "error",
    line: statement.line,
    column: span.start + 1,
    code,
    message,
    presentation: presentation ?? { key: `diagnostic.${code}` },
    exactSpanOnly: true,
    ...(physicalSpan ? { physicalSpan } : {})
  };
};

export const compileConditionalGroupConditions = ({
  statements,
  elementIdByStatementIndex,
  elements,
  bindingAnalysis,
  spans,
  includeStatement,
  canonicalConditionsByElementId,
  canonicalFailedStatements,
  authoredGeometryForStatement,
  additionalGeometryPropertyResolver,
  resolveLoopMember,
  loopMemberRuntimeFor,
  resolveGeometryStageSelection
}: CompileConditionalGroupConditionsInput): ConditionalGroupConditionCompilation => {
  const elementsById = new Map(elements.map((element) => [element.id, element]));
  const diagnostics: DslDiagnostic[] = [];
  const sourcesByOccurrenceKey = new Map<string, TypedScalarExpression>();
  const sourceOrderByElementId = new Map<ElementId, number>();
  for (const [sourceOrder, elementId] of elementIdByStatementIndex) sourceOrderByElementId.set(elementId, sourceOrder);
  const nameContext = createElementNameContext([...elements]);

  statements.forEach((statement, statementIndex) => {
    if (includeStatement && !includeStatement(statement, statementIndex)) return;
    if (statement.kind !== "element" || statement.type !== "conditionalGroup") return;
    const elementId = elementIdByStatementIndex.get(statementIndex);
    if (!elementId || !elementsById.has(elementId)) return;

    const attr = statement.attrs.find((item) => item.key === "condition");
    if (!attr) return;
    // The Module-aware root semantic pass already lowered this exact runtime
    // condition; retain its authored source slot for editor consumers without
    // interpreting its geometry arguments as scalar references a second time.
    const canonical = canonicalConditionsByElementId?.get(elementId);
    if (canonical?.type?.kind === "boolean") {
      sourcesByOccurrenceKey.set(propertyBindingOccurrenceKey(statementIndex, "condition"), canonical);
      return;
    }
    if (canonicalFailedStatements?.has(statementIndex)) return;

    const span: DslSpan = { start: attr.valueStart, end: attr.valueEnd };
    const authored = Boolean(authoredGeometryForStatement);
    const parsed = parseScalarExpression(" ".repeat(attr.valueStart) + attr.value, span, { rolePostfix: authored });
    if (!parsed.ast) return; // Not scalar-expression syntax: numeric evaluation owns it.
    const loopMemberReferences=loopMemberReferencesForAst(parsed.ast,access=>resolveLoopMember?.(statementIndex,access)??null);
    const ast = projectDeferredBuiltinLoopOperands(parsed.ast,loopMemberReferences);

    const references = collectScalarExpressionReferences(ast, { authoredReceiversAreBoundSeparately: authored });
    const occurrenceKey = propertyBindingOccurrenceKey(statementIndex, "condition");
    const scopeId = bindingAnalysis.catalog.scopeIndex.scopeOfStatement.get(statementIndex)
      ?? bindingAnalysis.catalog.scopeIndex.rootScopeId;
    const requestKey = (index: number) => `${occurrenceKey}:${index}`;
    const requests: SiteReferenceRequest[] = references.map((reference, index) => ({
      key: requestKey(index),
      name: reference.name,
      site: { scopeId, statementIndex }
    }));
    const resolutions = resolveReferencesAtSites(bindingAnalysis.catalog, requests);
    const resolutionAt = (index: number) => resolutions.get(requestKey(index));

    // Typed candidate: every reference must resolve to a usable typed
    // binding, || this occurrence fails closed with a diagnostic.
    let hasReferenceDiagnostic = false;
    references.forEach((reference, index) => {
      const resolution = resolutionAt(index);
      if (!resolution || resolution.kind !== "resolved") {
        diagnostics.push(diagnosticAt(
          spans, statement, reference.span, CONDITIONAL_GROUP_CONDITION_UNRESOLVED_CODE,
          unresolvedReferenceMessage(reference.name, resolution),
          { key: "diagnostic.conditional-group-condition-unresolved", parameters: { name: reference.name } }
        ));
        hasReferenceDiagnostic = true;
        return;
      }
      const entry = bindingAnalysis.entriesById.get(resolution.binding.id);
      if (entry?.status.kind === "invalid") {
        diagnostics.push(diagnosticAt(
          spans, statement, reference.span, CONDITIONAL_GROUP_CONDITION_INVALID_CODE,
          `"${reference.name}" は無効な宣言のため参照できません。`,
          { key: "diagnostic.conditional-group-condition-invalid", parameters: { name: reference.name } }
        ));
        hasReferenceDiagnostic = true;
      }
    });
    if (hasReferenceDiagnostic) return;

    const prepared = prepareRecordScalarExpressionFromCatalog({
      ast,
      statementIndex,
      catalog: bindingAnalysis.catalog,
      resolveAuthoredRecordMembers: authored,
      referenceResolutions: references.map((_, index) => resolutionAt(index)!)
    });
    if (prepared.issues.length > 0) {
      diagnostics.push(...prepared.issues.map((issue) =>
        diagnosticAt(spans, statement, issue.span, CONDITIONAL_GROUP_CONDITION_INVALID_CODE, issue.message, issue.presentation)
      ));
      return;
    }

    const element = elementsById.get(elementId);
    const geometryResolution = resolveGeometryPropertyMetadata(
      prepared.ast,
      elements,
      sourceOrderByElementId,
      {
        currentElement: element,
        nameContext,
        currentSourceOrder: statementIndex,
        ...(authored ? authoredGeometryForStatement?.(statementIndex) : undefined),
        // Conditions use the dependency graph, so a lexically proven later
        // receiver is valid; its branch guard still governs the edge.
        allowLaterAuthoredGeometryReceiver: authored ? true : undefined,
        allowDirectAuthoredCollectionLength: authored ? true : undefined,
        additionalGeometryPropertyResolver: additionalGeometryPropertyResolver
          ? ({ node }) => additionalGeometryPropertyResolver({ statementIndex, node })
          : undefined,
        skipPropertySpanStarts:new Set(loopMemberReferences.keys()),
        resolveStageSelection: resolveGeometryStageSelection
      }
    );
    if (geometryResolution.issues.length > 0) {
      diagnostics.push(...geometryResolution.issues.map((issue) =>
        diagnosticAt(spans, statement, issue.span, "geometry-property-invalid", issue.message, issue.presentation)
      ));
      return;
    }

    const checked = typecheckScalarExpression(prepared.ast, {
      expectedType: { kind: "boolean" },
      references: prepared.references,
      geometryPropertyReferences: geometryResolution.geometryPropertyReferences,
      loopMemberReferences, loopMemberRuntimeFor
    });
    if (checked.diagnostics.length > 0) {
      diagnostics.push(...checked.diagnostics.map((diagnostic) =>
        diagnosticAt(spans, statement, diagnostic.span, CONDITIONAL_GROUP_CONDITION_TYPE_MISMATCH_CODE, diagnostic.message, diagnostic.presentation)
      ));
      return;
    }
    if (checked.type === null || checked.type.kind !== "boolean") {
      // Defensive: every silent-null source (unresolved reference, null
      // declaredType) was already diagnosed above, so this should be
      // unreachable - kept fail-closed rather than assumed impossible.
      diagnostics.push(diagnosticAt(
        spans, statement, span, CONDITIONAL_GROUP_CONDITION_TYPE_MISMATCH_CODE,
        "条件式はboolean型である必要があります。"
      ));
      return;
    }

    sourcesByOccurrenceKey.set(occurrenceKey, checked.typed);
  });

  return { sourcesByOccurrenceKey, diagnostics };
};
