import {materializedLoopMemberTarget} from "../dsl/moduleMaterialization";
import { loopMemberReferencesForAst, resolveLoopMemberSourceTarget } from "../dsl/moduleSemanticAnalysis";
import { collectionMatchBinderPropertyMetadata } from "../dsl/moduleScalarExpression";
import { staticSourceOwnerForStatement } from "../dsl/sourceLexicalNamespaceIndex";
import { projectLocalNameOfCall } from "../dsl/dslReferenceNameSemantics";
import { classifyScalarInitializer, createScalarSourceNameLookup, scalarSourceOriginStep, unwrapScalarInitializer } from "./scalarSourceNames";
import { bezierKnotScalarArguments, parseBezierKnots } from "../dsl/dslBezierKnots";
import { constructionFor } from "../dsl/dslConstructions";
import { geometryLocalArgumentParameters, containsCallLocalArgument, hasNamedBuiltinLocalArgument, parseCallLocalArgumentExpression } from "./callLocalArgumentReferences";
// One-pass integration of Tasks 11–15 for typed declarations. Task 19
// lowering consumes this result directly && never repeats this work.
import { buildDslBindingAdapterSeeds } from "../dsl/bindingCatalogAdapter";
import { buildLexicalScopeIndexFromStatements } from "../dsl/lexicalScopeIndexAdapter";
import { isCanonicalValueBindingDeclaration, isCompilableDslStatement } from "../dsl/dslCompilationGuard";
import { exactPhysicalSpan, type DiagnosticSpanContext } from "../dsl/dslDiagnosticSpan";
import type { DslDiagnostic, DslDiagnosticPresentation, DslSpan, DslStatement } from "../dsl/dslTypes";
import type { RecordValueSemantic } from "../dsl/recordSemanticAnalysis";
import { isElementDslStatement } from "../dsl/dslParser";
import { parameterKeyForArg } from "../dsl/dslConstructions";
import { analyzeBindings, type BindingAnalysis, type InitializerReference } from "./bindingAnalysis";
import { bindingIssueDiagnosticAt } from "./bindingIssueDiagnostics";
import { bindingIdForStableStatementId, buildBindingCatalog, type Binding, type BindingId, type BindingSeed, type SourceNamespaceBindingResolver } from "./bindingCatalog";
import { resolveInitializerReferences, resolveReferencesAtSites, type BindingResolution, type InitializerResolutionRequest, type ResolvedInitializerReference } from "./bindingResolution";
import { hasGeometryBuiltinCall, resolveBuiltinGeometryArguments, type ResolveBuiltinGeometryArgumentsInput, type ResolveBuiltinGeometryArgumentsResult } from "./builtinGeometryArgumentResolution";
import { getBuiltinFunctionDefinition } from "./builtinFunctions";
import { projectDeferredBuiltinLoopOperands, projectAuthoredConstructionInput, projectAuthoredCollectionIndex, projectAuthoredPublicCollectionIndex, projectAuthoredPublicRecordCollectionField, projectAuthoredRecordFieldCollectionIndex, projectAuthoredIndexedGeometryProperty, projectAuthoredOrdinaryMember, projectAuthoredLoopMember, type ScalarExpressionAst } from "./expressionAst";
import { collectScalarExpressionReferences } from "./expressionReferenceCollector";
import { isScalarExpressionCandidateSource, parseScalarExpression } from "./expressionParser";
import { typecheckScalarExpression } from "./expressionTypecheck";
import type { ReconciledCadContainerInput } from "./containerIndex";
import type { ScalarProgramPositionMap } from "./scalarProgram";
import type { ScalarExpressionType, ScalarType } from "./types";
import type {
  ScalarExpressionResolvedCollectionIndex,
  ScalarExpressionResolvedGeometryProperty,
  ScalarExpressionResolvedOptionalMatch,
  ScalarExpressionResolvedOptionalMember,
  ScalarExpressionResolvedReference,
  TypedScalarExpression
} from "./typedExpressionAst";
import { authoredGeometryIterationPropertyResolver, resolveGeometryPropertyMetadata } from "./typedGeometryPropertyResolution";
import { findParameterDefinition, getParameterDefinitions, scalarTypeForParameterDefinition } from "../parameters/parameterDefinitions";
import { getParameterValue } from "../parameters/parameterAccess";
import { isNumericExpression } from "../geometry/numericExpressions";
import { createElementNameContext } from "../model/elementNames";
import { parseDslReferenceToken } from "../dsl/dslReferenceTokens";
import { optionalMatchBinderId } from "./optionalMatchBinder";
import { scalarExpressionTypeOfDslValueType } from "../dsl/dslValueTypes";
import { tokenizeScalarExpression } from "./expressionTokenizer";
import {
  resolveAuthoredSourceGeometryDeclaration,
  resolveSourceLexicalPath,
  type SourceLexicalNamespaceIndex,
  type SourceLexicalDeclaration
} from "../dsl/sourceLexicalNamespaceIndex";
import {
  planRecordScalarLowering,
  resolveComputedRecordSelf,
  resolveComputedRecordSelfGuarded,
  recordScalarBindingIdForPath,
  recordComputedReceiverKeyFor,
  scalarRecordFieldPaths,
  type RecordComputedReceiver,
  prepareRecordScalarExpression,
  recordScalarSourceBindingResolverFor,
  recordDefaultKeyFor,
  type ForeignRecordDefaultSlot,
  type DeferredRecordFieldProjection,
  type ExternalRecordScalarAlias,
  type RecordScalarControlFlowProjection,
  type RecordScalarFieldBindings
} from "./recordScalarLowering";

export type { DiagnosticSpanContext };

export type TypedDeclarationAnalysis = {
  bindingAnalysis: BindingAnalysis;
  typedInitializerByBindingId: ReadonlyMap<BindingId, TypedScalarExpression>;
  positionMap: ScalarProgramPositionMap;
  staticNameReferencesByStatementIndex?: ReadonlyMap<number, readonly StaticNameReference[]>;
  scalarSourceName?: ReturnType<typeof createScalarSourceNameLookup>;
  foreignRecordDefaultSlots?: readonly ForeignRecordDefaultSlot[];
  deferredRecordFieldProjections?: readonly DeferredRecordFieldProjection[];
  /** Already-proven field backing, scoped to this document compilation. */
  recordScalarFieldBindings?: RecordScalarFieldBindings;
  /** Typechecked definition-site expressions; never ordinary program slots. */
  recordDefaults?: ReadonlyMap<BindingId, {
    initializer: TypedScalarExpression;
    references: readonly InitializerReference[];
  }>;
};

export type TypedDeclarationAnalysisCompilation = {
  analysis?: TypedDeclarationAnalysis;
  diagnostics: readonly DslDiagnostic[];
};

export type AdditionalScalarInitializer = {
  bindingId: BindingId;
  raw: string;
  span: DslSpan;
  /** Lexical and diagnostic owner; runtime slot ownership stays on the binding. */
  sourceStatementIndex?: number;
  computedReceiver?: RecordComputedReceiver;
  computedSource?: DslStatement;
  /** Exact Source slice such as a value-for body or construction input, not a synthesized Record field. */
  sourceAuthoredExpression?: "valueForBody" | "valueForBound" | "numericConstructionInput" | "recordFieldArgument" | "recordFieldDefault" | "scalarCarry";
  /** A direct constructor field, not a record definition template or a projected leaf. */
  directAuthoredRecordField?: true;
  /** Prepared projected ASTs are used only for record field backing slots. */
  ast?: ScalarExpressionAst;
  /** Embedded scalar expressions may have a result type distinct from the
   * synthetic binding used to type their lexical references. */
  expectedType?: ScalarExpressionType | null;
  /** Compiler-only metadata for root record field projections. */
  recordControlFlowProjection?: RecordScalarControlFlowProjection;
};

export type PreparedScalarExpressionIssue = {
  code: string;
  span: DslSpan;
  message: string;
  presentation?: DslDiagnosticPresentation;
};

export type PreparedScalarExpressionDependency = {
  bindingId: BindingId;
  name: string;
  span: DslSpan;
};

export type PrepareScalarExpression = (input: {
  bindingId: BindingId;
  statementIndex: number;
  ast: ScalarExpressionAst;
  referenceResolutions: readonly (BindingResolution | ScalarExpressionResolvedReference)[];
  collectionIndexResolutionSpanStarts?: ReadonlySet<number>;
  /** Raw dotted-property nodes already owned as geometry builtin operands. */
  geometryPropertySpanStarts: ReadonlySet<number>;
}) => {
  ast: ScalarExpressionAst;
  references: readonly (BindingResolution | ScalarExpressionResolvedReference)[];
  issues?: readonly PreparedScalarExpressionIssue[];
  dependencies?: readonly PreparedScalarExpressionDependency[];
};

type OptionalCollectionMatchResolver = (input: {
  statementIndex: number;
  node: Extract<ScalarExpressionAst, { kind: "reference" }>;
}) => ScalarExpressionResolvedOptionalMatch | null;

export type CollectionMatchBinder = {
  name: string;
  bindingId: BindingId;
  valueType: import("../dsl/dslValueTypes").DslArrayValueType;
  collectionValueId: string;
  collectionLength: number | null;
  targetSourceOrder: number;
};

type CollectionIndexResolver = (input: {
  statementIndex: number;
  node: Extract<ScalarExpressionAst, { kind: "collectionIndex" }>;
  collectionMatchBinders?: readonly CollectionMatchBinder[];
}) => ScalarExpressionResolvedCollectionIndex | null;

type RecordFieldCollectionIndexResolver = (input: {
  statementIndex: number;
  node: Extract<ScalarExpressionAst, { kind: "recordFieldCollectionIndex" }>;
}) => ScalarExpressionResolvedCollectionIndex | null;

type AuthoredOrdinaryMemberProof = NonNullable<ReturnType<NonNullable<Parameters<typeof prepareRecordScalarExpression>[0]["authoredOrdinaryMemberProof"]>>> &
  { authoredRecordGeometry?: true; authoredGeometryBinder?: true };

type ParsedInitializer = { ast: ScalarExpressionAst; references: readonly TypedDeclarationReference[]; ordinaryMembers?: ReadonlyMap<number, AuthoredOrdinaryMemberProof> };
type StaticNameReference = NonNullable<Extract<ScalarExpressionAst, { kind: "stringLiteral" }>["staticNameReference"]>;

// The root catalog still owns dependencies and lazy branch handling. Give
// it the source reference only after Module semantics proved this exact slot.
export const projectAuthoredInitializerAccesses = (
  ast: ScalarExpressionAst,
  members: ReadonlyMap<number, { name: string; nameSpan: DslSpan; span: DslSpan; optionalGeometryMatch?:unknown }> | undefined,
  ordinaryMembers: ReadonlyMap<number, AuthoredOrdinaryMemberProof> | undefined,
  publicCollections: ReadonlyMap<number, number> | undefined,
  resolvesLocalOrdinaryMember?: (node: Extract<ScalarExpressionAst, { kind: "geometryProperty" }>) => boolean,
  rootTextValueOnly?: true,
  projectStaticName?: (call: Extract<ScalarExpressionAst, { kind: "call" }>, localBinders: ReadonlySet<string>) => Extract<ScalarExpressionAst, { kind: "stringLiteral" }> | null
): ScalarExpressionAst => {
  const localBinders = new Set<string>();
  const visit = (node: ScalarExpressionAst): ScalarExpressionAst => {
    const match=members?.get(node.span.start);
    if(match?.optionalGeometryMatch&&match.span.end===node.span.end)
      return {kind:"reference",name:match.name,nameSpan:match.nameSpan,span:match.span};
    switch (node.kind) {
      case "referenceAccess": {
        const collectionIndex = projectAuthoredCollectionIndex(node) ??
          (publicCollections?.get(node.span.start) === node.span.end ? projectAuthoredPublicCollectionIndex(node) : null);
        if (collectionIndex) return visit(collectionIndex);
        if (rootTextValueOnly) {
          const ordinary = projectAuthoredOrdinaryMember(node);
          if (ordinary && !localBinders.has(ordinary.elementName) && resolvesLocalOrdinaryMember?.(ordinary)) return visit(ordinary);
          return { ...node, receiver: visit(node.receiver), postfix: node.postfix.map(part =>
            part.kind === "index" ? { ...part, index: visit(part.index) } : part) };
        }
        const recordField = projectAuthoredRecordFieldCollectionIndex(node);
        if (recordField) return visit(recordField);
        const reference = members?.get(node.span.start);
        if (reference?.span.end === node.span.end) return { kind: "reference", ...reference };
        const ordinaryProof = ordinaryMembers?.get(node.span.start);
        if (ordinaryProof?.span.end === node.span.end) {
          const ordinary = projectAuthoredPublicRecordCollectionField(node)?.field ?? projectAuthoredOrdinaryMember(node);
          // Semantic source receipts belong to this initializer's proof,
          // not its syntax or the runtime expression wire.
          const syntaxProof = { span: ordinaryProof.span, elementName: ordinaryProof.elementName,
            elementNameSpan: ordinaryProof.elementNameSpan, property: ordinaryProof.property,
            propertySpan: ordinaryProof.propertySpan, authoredRecordGeometry: ordinaryProof.authoredRecordGeometry,
            ...(ordinaryProof.authoredGeometryBinder ? {authoredGeometryBinder:true as const} : {}) };
          if (ordinary) return visit({ ...ordinary, ...syntaxProof });
          if (ordinaryProof.authoredRecordGeometry || ordinaryProof.authoredGeometryBinder) return { kind: "geometryProperty", ...syntaxProof };
        }
        // The member/index spelling alone does not distinguish an exported
        // array from an indexed Record field; retain the exact Record proof.
        const geometry = projectAuthoredConstructionInput(node) ?? projectAuthoredIndexedGeometryProperty(node);
        if (geometry) return visit(geometry);
        const ordinary = projectAuthoredOrdinaryMember(node);
        if (ordinary && !localBinders.has(ordinary.elementName) && resolvesLocalOrdinaryMember?.(ordinary)) return visit(ordinary);
        return { ...node, receiver: visit(node.receiver), postfix: node.postfix.map(part =>
          part.kind === "index" ? { ...part, index: visit(part.index) } : part) };
      }
      case "collectionIndex": return { ...node, index: visit(node.index) };
      case "geometryProperty": return node.occurrenceIndex ? { ...node, occurrenceIndex: visit(node.occurrenceIndex) } : node;
      case "recordFieldCollectionIndex": return {
        ...node, receiver: node.receiver.occurrenceIndex
          ? { ...node.receiver, occurrenceIndex: visit(node.receiver.occurrenceIndex) }
          : node.receiver,
        index: visit(node.index)
      };
      case "unary": return { ...node, operand: visit(node.operand) };
      case "binary": return { ...node, left: visit(node.left), right: visit(node.right) };
      case "group": return { ...node, expression: visit(node.expression) };
      case "valueIf": return { ...node, condition: visit(node.condition), thenBranch: visit(node.thenBranch),
        elseBranch: node.elseBranch ? visit(node.elseBranch) : null };
      case "valueMatch": return { ...node, scrutinee: visit(node.scrutinee), arms: node.arms.map(arm => {
        const binder = arm.binder && !localBinders.has(arm.binder) ? arm.binder : undefined;
        if (binder) localBinders.add(binder);
        const expression = visit(arm.expression);
        if (binder) localBinders.delete(binder);
        return { ...arm, expression };
      }) };
      case "call": return projectStaticName?.(node, localBinders) ??
        { ...node, args: node.args.map(arg => ({ ...arg, expression: visit(arg.expression) })) };
      default: return node;
    }
  };
  return visit(ast);
};

/** Pure AST walker with no declaration-specific logic - reused as-is by
 * Task 25's conditionalGroupConditionCompiler.ts for the same purpose
 * (collecting every `@name` reference in a parsed scalar expression, in
 * source order), so there is exactly one reference-collecting traversal in
 * the scalar subsystem. */
export const collectReferences = (ast: ScalarExpressionAst): readonly { name: string; span: { start: number; end: number } }[] => {
  return collectScalarExpressionReferences(ast);
};

type TypedDeclarationReference = { name: string; span: { start: number; end: number }; lazy: boolean };

const collectTypedDeclarationReferences = (
  ast: ScalarExpressionAst,
  optionalCollectionMatchReferenceStarts: ReadonlySet<number> = new Set()
): readonly TypedDeclarationReference[] => {
  const optionalReceiverSpans: DslSpan[] = [];
  const references: TypedDeclarationReference[] = [];
  const visit = (node: ScalarExpressionAst, lazy: boolean, boundNames: ReadonlySet<string> = new Set()): void => {
    switch (node.kind) {
      case "reference":
        if (node.localArgumentDotSpan) return;
        if (!boundNames.has(node.name) && !optionalCollectionMatchReferenceStarts.has(node.span.start)) references.push({ name: node.name, span: node.span, lazy });
        return;
      case "collectionIndex":
        if (!boundNames.has(node.name)) references.push({ name: node.name, span: { start: node.span.start, end: node.nameSpan.end + 1 }, lazy });
        visit(node.index, lazy, boundNames);
        return;
      case "referenceAccess": {
        const loopMember = projectAuthoredLoopMember(node);
        if (loopMember?.ordinal) visit(loopMember.ordinal,lazy,boundNames);
        return;
      }
      case "geometryProperty":
        if (node.occurrenceIndex) visit(node.occurrenceIndex, lazy, boundNames);
        return;
      case "recordFieldCollectionIndex":
        if (node.receiver.occurrenceIndex) visit(node.receiver.occurrenceIndex, lazy, boundNames);
        visit(node.index, lazy, boundNames);
        return;
      case "optionalMember":
        optionalReceiverSpans.push(node.receiver.span);
        visit(node.receiver, lazy, boundNames);
        return;
      case "unary": visit(node.operand, lazy, boundNames); return;
      case "binary":
        visit(node.left, lazy, boundNames);
        visit(node.right, lazy || node.operator === "??", boundNames);
        return;
      case "group": visit(node.expression, lazy, boundNames); return;
      case "valueIf":
        visit(node.condition, lazy, boundNames);
        visit(node.thenBranch, true, boundNames);
        if (node.elseBranch) visit(node.elseBranch, true, boundNames);
        return;
      case "valueMatch":
        visit(node.scrutinee, lazy, boundNames);
        node.arms.forEach((arm) => visit(arm.expression, true, arm.binder ? new Set([...boundNames, arm.binder]) : boundNames));
        return;
      case "call": node.args.forEach((argument) => visit(argument.expression, lazy, boundNames)); return;
      default: return;
    }
  };
  visit(ast, false);
  return references.filter((reference) => !optionalReceiverSpans.some((span) =>
    reference.span.start >= span.start && reference.span.end <= span.end
  ));
};

/** Whether an expression needs scalar-only syntax rather than the separate
 * numeric expression evaluator used by geometry and text interpolation. */
export const containsNonNumericScalarSyntax = (ast: ScalarExpressionAst): boolean => {
  switch (ast.kind) {
    case "booleanLiteral":
    case "stringLiteral":
    case "noneLiteral":
    case "unresolvedChoiceLiteral":
      return true;
    case "unary":
      return ast.operator === "!" || containsNonNumericScalarSyntax(ast.operand);
    case "binary":
      return (
        ast.operator === "||" ||
        ast.operator === "&&" ||
        ast.operator === "==" ||
        ast.operator === "!=" ||
        ast.operator === "<" ||
        ast.operator === "<=" ||
        ast.operator === ">" ||
        ast.operator === ">=" ||
        containsNonNumericScalarSyntax(ast.left) ||
        containsNonNumericScalarSyntax(ast.right)
      );
    case "group":
      return containsNonNumericScalarSyntax(ast.expression);
    case "valueIf":
      return true;
    case "valueMatch":
      return true;
    case "collectionIndex":
      return containsNonNumericScalarSyntax(ast.index);
    case "recordFieldCollectionIndex":
      return Boolean(ast.receiver.occurrenceIndex && containsNonNumericScalarSyntax(ast.receiver.occurrenceIndex)) ||
        containsNonNumericScalarSyntax(ast.index);
    case "optionalMember":
      return true;
    case "call":
      return getBuiltinFunctionDefinition(ast.name)?.signatures.some((signature) => signature.returnType.kind === "boolean") ?? false;
    default:
      return false;
  }
};

const spanContains = (container: DslSpan, candidate: DslSpan): boolean =>
  candidate.start >= container.start && candidate.end <= container.end;

const sameSpan = (left: DslSpan, right: DslSpan): boolean =>
  left.start === right.start && left.end === right.end;

const sharedRecordControlFlowDiagnostic = (
  diagnostic: { code: string; span: DslSpan },
  projection: RecordScalarControlFlowProjection
): boolean => projection.shells.some((shell) => {
  if (shell.kind === "if") return spanContains(shell.conditionSpan, diagnostic.span);
  if (spanContains(shell.scrutineeSpan, diagnostic.span)) return true;
  if (diagnostic.code === "missing-match-case" && sameSpan(shell.span, diagnostic.span)) return true;
  return (
    (diagnostic.code === "duplicate-match-case" || diagnostic.code === "impossible-match-case") &&
    shell.caseLabelSpans.some((span) => sameSpan(span, diagnostic.span))
  );
});

const shouldEmitRecordProjectionDiagnostic = (
  bindingId: BindingId,
  diagnostic: { code: string; span: DslSpan },
  additionalInitializers: ReadonlyMap<BindingId, AdditionalScalarInitializer>
): boolean => {
  const projection = additionalInitializers.get(bindingId)?.recordControlFlowProjection;
  return !projection || projection.diagnosticOwner || !sharedRecordControlFlowDiagnostic(diagnostic, projection);
};

export const collectionIndexResolutionsFor = (
  ast: ScalarExpressionAst,
  statementIndex: number,
  resolver: CollectionIndexResolver | undefined,
  recordFieldResolver: RecordFieldCollectionIndexResolver | undefined,
  collectionMatchBindersByNodeStart: ReadonlyMap<number, readonly CollectionMatchBinder[]>
): ReadonlyMap<number, ScalarExpressionResolvedCollectionIndex> => {
  const resolutions = new Map<number, ScalarExpressionResolvedCollectionIndex>();
  const visit = (node: ScalarExpressionAst, boundNames: ReadonlySet<string> = new Set()): void => {
    if (node.kind === "collectionIndex") {
      const localCollectionBinders = collectionMatchBindersByNodeStart.get(node.span.start) ?? [];
      const local = [...localCollectionBinders].reverse().find((binder) => binder.name === node.name);
      const resolution = local
        ? {
            kind: "resolvedCollectionIndex" as const,
            collectionValueId: local.bindingId,
            collectionLength: local.collectionLength,
            targetSourceOrder: local.targetSourceOrder,
            type: scalarExpressionTypeOfDslValueType(local.valueType.elementType)
          }
        : boundNames.has(node.name)?undefined:resolver?.({ statementIndex, node, collectionMatchBinders: localCollectionBinders });
      if (resolution) resolutions.set(node.span.start, resolution);
      visit(node.index,boundNames);
      return;
    }
    if (node.kind === "recordFieldCollectionIndex") {
      const resolution = recordFieldResolver?.({ statementIndex, node });
      if (resolution) resolutions.set(node.span.start, resolution);
      if (node.receiver.occurrenceIndex) visit(node.receiver.occurrenceIndex, boundNames);
      visit(node.index, boundNames);
      return;
    }
    if (node.kind === "geometryProperty") {
      if (node.occurrenceIndex) visit(node.occurrenceIndex, boundNames);
      return;
    }
    if (node.kind === "optionalMember") return;
    if (node.kind === "unary") return visit(node.operand);
    if (node.kind === "binary") { visit(node.left); visit(node.right); return; }
    if (node.kind === "group") return visit(node.expression);
    if (node.kind === "valueIf") { visit(node.condition); visit(node.thenBranch); if (node.elseBranch) visit(node.elseBranch); return; }
    if (node.kind === "valueMatch") { visit(node.scrutinee, boundNames); node.arms.forEach((arm) => visit(arm.expression, arm.binder ? new Set([...boundNames, arm.binder]) : boundNames)); return; }
    if (node.kind === "call") {
      const definition = getBuiltinFunctionDefinition(node.name);
      const signature = definition?.signatures.find(candidate =>
        (candidate.callingStyle === "named" && node.args.every(argument => argument.kind === "named")) ||
        (candidate.callingStyle === "positional" && candidate.parameters.length === node.args.length && node.args.every(argument => argument.kind === "positional"))
      ) ?? definition?.signatures.find(candidate => candidate.callingStyle === "positional");
      node.args.forEach((argument, index) => {
        const parameterType = signature?.callingStyle === "named" && argument.kind === "named"
          ? signature.parameters.find(parameter => parameter.name === argument.name)?.type
          : signature?.parameters[index]?.type;
        // Geometry builtin operands belong to the shared geometry resolver.
        // Claiming their receiver as a scalar collection read shifts the
        // ordinary reference stream (notably for collection carries).
        if (argument.expression.kind === "collectionIndex" &&
            (parameterType === "point" || parameterType === "line" || parameterType === "path")) {
          visit(argument.expression.index, boundNames);
        } else visit(argument.expression, boundNames);
      });
    }
  };
  visit(ast);
  return resolutions;
};

const collectionIndexBaseStartsFor = (ast: ScalarExpressionAst): ReadonlySet<number> => {
  const starts = new Set<number>();
  const visit = (node: ScalarExpressionAst, boundNames: ReadonlySet<string> = new Set()): void => {
    if (node.kind === "collectionIndex") {
      starts.add(node.span.start);
      visit(node.index);
      return;
    }
    if (node.kind === "recordFieldCollectionIndex") {
      if (node.receiver.occurrenceIndex) visit(node.receiver.occurrenceIndex, boundNames);
      visit(node.index, boundNames);
      return;
    }
    if (node.kind === "geometryProperty") {
      if (node.occurrenceIndex) visit(node.occurrenceIndex, boundNames);
      return;
    }
    if (node.kind === "optionalMember") return;
    if (node.kind === "unary") return visit(node.operand);
    if (node.kind === "binary") { visit(node.left); visit(node.right); return; }
    if (node.kind === "group") return visit(node.expression);
    if (node.kind === "valueIf") { visit(node.condition); visit(node.thenBranch); if (node.elseBranch) visit(node.elseBranch); return; }
    if (node.kind === "valueMatch") { visit(node.scrutinee, boundNames); node.arms.forEach((arm) => visit(arm.expression, arm.binder ? new Set([...boundNames, arm.binder]) : boundNames)); return; }
    if (node.kind === "call") node.args.forEach((argument) => visit(argument.expression));
  };
  visit(ast);
  return starts;
};

export const referenceResolutionsForAst = (
  ast: ScalarExpressionAst,
  collectionResolutions: ReadonlyMap<number, ScalarExpressionResolvedCollectionIndex>,
  ordinary: readonly (BindingResolution | ScalarExpressionResolvedReference)[],
  optionalCollectionMatchResolutions: ReadonlyMap<number, ScalarExpressionResolvedOptionalMatch>
): readonly (BindingResolution | ScalarExpressionResolvedReference)[] => {
  const output: (BindingResolution | ScalarExpressionResolvedReference)[] = [];
  let cursor = 0;
  const visit = (node: ScalarExpressionAst, boundNames: ReadonlySet<string> = new Set()): void => {
    if (node.kind === "reference") {
      if (node.localArgumentDotSpan || boundNames.has(node.name)) return;
      const optionalCollectionMatch = optionalCollectionMatchResolutions.get(node.span.start);
      output.push(optionalCollectionMatch ?? ordinary[cursor++]!);
      return;
    }
    if (node.kind === "collectionIndex") {
      const resolved = collectionResolutions.get(node.span.start);
      if (resolved) output.push(resolved);
      else if(!boundNames.has(node.name))output.push(ordinary[cursor++]!);
      visit(node.index, boundNames);
      return;
    }
    if (node.kind === "recordFieldCollectionIndex") {
      if (node.receiver.occurrenceIndex) visit(node.receiver.occurrenceIndex, boundNames);
      output.push(collectionResolutions.get(node.span.start) ?? {
        kind: "resolvedCollectionIndex",
        collectionValueId: "",
        collectionLength: null,
        targetSourceOrder: -1,
        type: null
      });
      visit(node.index, boundNames);
      return;
    }
    if (node.kind === "geometryProperty") {
      if (node.occurrenceIndex) visit(node.occurrenceIndex, boundNames);
      return;
    }
    if(node.kind==="referenceAccess"){
      const ordinal=projectAuthoredLoopMember(node)?.ordinal;
      if(ordinal)visit(ordinal,boundNames);
      return;
    }
    if (node.kind === "optionalMember") return;
    if (node.kind === "unary") return visit(node.operand, boundNames);
    if (node.kind === "binary") { visit(node.left, boundNames); visit(node.right, boundNames); return; }
    if (node.kind === "group") return visit(node.expression, boundNames);
    if (node.kind === "valueIf") {
      visit(node.condition, boundNames);
      visit(node.thenBranch, boundNames);
      if (node.elseBranch) visit(node.elseBranch, boundNames);
      return;
    }
    if (node.kind === "valueMatch") { visit(node.scrutinee, boundNames); node.arms.forEach((arm) => visit(arm.expression, arm.binder ? new Set([...boundNames, arm.binder]) : boundNames)); return; }
    if (node.kind === "call") node.args.forEach((argument) => visit(argument.expression, boundNames));
  };
  visit(ast);
  if (cursor !== ordinary.length) throw new Error("typedDeclarationAnalysis: scalar reference resolution sequence is out of sync");
  return output;
};

const optionalCollectionMatchResolutionsForAst = (
  ast: ScalarExpressionAst,
  statementIndex: number,
  resolver: OptionalCollectionMatchResolver | undefined
): ReadonlyMap<number, ScalarExpressionResolvedOptionalMatch> => {
  const resolutions = new Map<number, ScalarExpressionResolvedOptionalMatch>();
  const visit = (node: ScalarExpressionAst, boundNames: ReadonlySet<string> = new Set()): void => {
    if (node.kind === "valueMatch") {
      let scrutinee = node.scrutinee;
      while(scrutinee.kind==="group")scrutinee=scrutinee.expression;
      if (scrutinee.kind === "reference" && !boundNames.has(scrutinee.name)) {
        const resolution = resolver?.({ statementIndex, node: scrutinee });
        if (resolution) resolutions.set(scrutinee.span.start, resolution);
      }
      visit(node.scrutinee, boundNames);
      node.arms.forEach((arm) => visit(
        arm.expression,
        arm.binder ? new Set([...boundNames, arm.binder]) : boundNames
      ));
      return;
    }
    if (node.kind === "optionalMember") return;
    if (node.kind === "unary") return visit(node.operand, boundNames);
    if (node.kind === "binary") { visit(node.left, boundNames); visit(node.right, boundNames); return; }
    if (node.kind === "group") return visit(node.expression, boundNames);
    if (node.kind === "valueIf") { visit(node.condition, boundNames); visit(node.thenBranch, boundNames); if (node.elseBranch) visit(node.elseBranch, boundNames); return; }
    if (node.kind === "collectionIndex") return visit(node.index, boundNames);
    if (node.kind === "recordFieldCollectionIndex") {
      if (node.receiver.occurrenceIndex) visit(node.receiver.occurrenceIndex, boundNames);
      visit(node.index, boundNames);
      return;
    }
    if (node.kind === "geometryProperty") { if (node.occurrenceIndex) visit(node.occurrenceIndex, boundNames); return; }
    if (node.kind === "call") node.args.forEach((argument) => visit(argument.expression, boundNames));
  };
  visit(ast);
  return resolutions;
};

const collectionMatchBindersByNodeStartForAst = (
  ast: ScalarExpressionAst,
  optionalCollectionMatchResolutions: ReadonlyMap<number, ScalarExpressionResolvedOptionalMatch>
): ReadonlyMap<number, readonly CollectionMatchBinder[]> => {
  const byNodeStart = new Map<number, readonly CollectionMatchBinder[]>();
  const visit = (node: ScalarExpressionAst, binders: readonly CollectionMatchBinder[]): void => {
    if (node.kind === "referenceAccess") {
      byNodeStart.set(node.span.start, binders);
      visit(node.receiver, binders);
      for (const part of node.postfix) if (part.kind === "index") visit(part.index, binders);
      return;
    }
    if (node.kind === "geometryProperty" || node.kind === "collectionIndex") {
      byNodeStart.set(node.span.start, binders);
      if (node.kind === "geometryProperty" && node.occurrenceIndex) visit(node.occurrenceIndex, binders);
      if (node.kind === "collectionIndex") visit(node.index, binders);
      return;
    }
    if (node.kind === "recordFieldCollectionIndex") {
      byNodeStart.set(node.span.start, binders);
      if (node.receiver.occurrenceIndex) visit(node.receiver.occurrenceIndex, binders);
      visit(node.index, binders);
      return;
    }
    if (node.kind === "valueMatch") {
      visit(node.scrutinee, binders);
      let scrutinee=node.scrutinee;
      while(scrutinee.kind==="group")scrutinee=scrutinee.expression;
      const collectionMatch = scrutinee.kind === "reference"
        ? optionalCollectionMatchResolutions.get(scrutinee.span.start)
        : undefined;
      for (const arm of node.arms) {
        const binder = collectionMatch?.kind === "resolvedOptionalCollectionMatch" && arm.label === "some" && arm.binder
          ? {
              name: arm.binder,
              bindingId: optionalMatchBinderId(node.span.start, arm.labelSpan.start, arm.binderSpan?.start ?? arm.labelSpan.end),
              valueType: collectionMatch.valueType,
              collectionValueId: collectionMatch.collectionValueId,
              collectionLength: collectionMatch.collectionLength,
              targetSourceOrder: collectionMatch.targetSourceOrder
            }
          : null;
        visit(arm.expression, binder ? [...binders.filter(outer => outer.name !== binder.name), binder] : arm.binder ? binders.filter(outer => outer.name !== arm.binder) : binders);
      }
      return;
    }
    if (node.kind === "optionalMember") return;
    if (node.kind === "unary") return visit(node.operand, binders);
    if (node.kind === "binary") { visit(node.left, binders); visit(node.right, binders); return; }
    if (node.kind === "group") return visit(node.expression, binders);
    if (node.kind === "valueIf") { visit(node.condition, binders); visit(node.thenBranch, binders); if (node.elseBranch) visit(node.elseBranch, binders); return; }
    if (node.kind === "call") node.args.forEach((argument) => visit(argument.expression, binders));
  };
  visit(ast, []);
  return byNodeStart;
};

/** Shared "why this reference isn't usable" message for a non-resolved
 * BindingResolution - same wording Task 25's conditionalGroupConditionCompiler.ts
 * && Task 26's textTemplate.ts both surface for an unresolved/forward/duplicate
 * reference inside typed-only syntax. */
export const unresolvedReferenceMessage = (name: string, resolution: BindingResolution | undefined): string => {
  if (resolution?.kind === "forward") return `"${name}" はこの位置より後で宣言されているため、まだ参照できません。`;
  if (resolution?.kind === "namespace" && resolution.reason === "forward") return `"${name}" はこの位置より後で宣言されているため、まだ参照できません。`;
  if (resolution?.kind === "duplicate") return `"${name}" は複数の宣言と一致するため一意に解決できません。`;
  if (resolution?.kind === "namespace" && resolution.reason === "ambiguous") return `"${name}" は複数の宣言と一致するため一意に解決できません。`;
  return `未定義の変数 "${name}" を参照しています。`;
};

/** Shared diagnostic mapping for source-namespace references that are not
 * usable scalar bindings. */
export const namespaceResolutionDiagnostic = (
  name: string,
  resolution: Extract<BindingResolution, { kind: "namespace" }>
): { code: string; message: string } | null => {
  if (resolution.reason === "ambiguous") return null;
  const privateMember = resolution.reason === "private"
    ? parseDslReferenceToken(name).segments.at(-1) ?? name
    : null;
  return {
    code: resolution.reason === "private"
      ? "module-private-member"
      : resolution.reason === "forward" ? "forward-binding-reference" : "scalar-namespace-type-mismatch",
    message: resolution.reason === "forward"
      ? `"${name}" はこの位置より後で宣言されているため、まだ参照できません。`
      : privateMember
        ? `module member「${privateMember}」はexportされていないため参照できません。`
        : `"${name}" は${resolution.declarationKind ?? "scalar以外の宣言"}のため、scalar expressionでは参照できません。`
  };
};

const sourceNamespaceBindingResolverFor = (
  sourceNamespace: SourceLexicalNamespaceIndex,
  typedStatementIndexes: ReadonlySet<number>,
  additionalResolver?: SourceNamespaceBindingResolver
): SourceNamespaceBindingResolver => (name, statementIndex) => {
  const additional = additionalResolver?.(name, statementIndex, sourceNamespace.scopeIndex.scopeOfStatement.get(statementIndex) ?? sourceNamespace.scopeIndex.rootScopeId);
  if (additional) return additional;
  const path = parseDslReferenceToken(name);
  const lookup = resolveSourceLexicalPath(sourceNamespace, statementIndex, path);
  if (lookup.kind === "undefined") return null;
  // Qualified paths and additional resolver decisions already have an
  // explicit owner. Only a bare ordinary declaration competes with a
  // statement-for iteration slot along the actual lexical ancestry.
  const ordinaryScope = !path.absolute && path.segments.length === 1
    ? { ordinaryScopeId: "declaration" in lookup ? lookup.declaration.scopeId : lookup.scopeId }
    : {};

  if (lookup.kind === "resolved") {
    if (
      lookup.declaration.kind === "typedDeclaration" &&
      typedStatementIndexes.has(lookup.declaration.statementIndex) &&
      lookup.declaration.statement.kind === "typedDeclaration" &&
      scalarExpressionTypeOfDslValueType(lookup.declaration.statement.valueType) !== null
    ) {
      const bindingId = bindingIdForStableStatementId(lookup.declaration.statementId);
      return { kind: "resolved", bindingId, ...ordinaryScope };
    }
    return {
      kind: "blocked",
      reason: "incompatible",
      declarationKind: lookup.declaration.kind,
      statementId: lookup.declaration.statementId,
      ...ordinaryScope
    };
  }
  if (lookup.kind === "invalidTraversal") {
    return {
      kind: "blocked",
      reason: "invalidTraversal",
      declarationKind: lookup.declaration.kind,
      statementId: lookup.declaration.statementId,
      ...ordinaryScope
    };
  }
  const declarations = lookup.declarations;
  if (
    path.segments.length === 1 &&
    declarations.every((declaration) =>
      declaration.kind === "typedDeclaration" &&
      typedStatementIndexes.has(declaration.statementIndex) &&
      declaration.statement.kind === "typedDeclaration" &&
      scalarExpressionTypeOfDslValueType(declaration.statement.valueType) !== null
    )
  ) return null;
  return { kind: "blocked", reason: lookup.kind, ...ordinaryScope };
};

const compileDiagnostic = (
  spans: DiagnosticSpanContext,
  statement: DslStatement,
  span: DslSpan,
  code: string,
  message: string,
  extra?: {
    expectedType?: ScalarType;
    actualType?: ScalarType;
    bindingId?: BindingId;
    presentation?: DslDiagnostic["presentation"];
  }
): DslDiagnostic => {
  const physicalSpan = exactPhysicalSpan(spans, statement, span);
  return {
    severity: "error",
    line: statement.line,
    column: span.start + 1,
    code,
    message,
    presentation: extra?.presentation ?? { key: `diagnostic.${code}` },
    exactSpanOnly: true,
    ...(physicalSpan ? { physicalSpan } : {}),
    ...(extra?.expectedType ? { expectedType: extra.expectedType } : {}),
    ...(extra?.actualType ? { actualType: extra.actualType } : {}),
    ...(statement.kind === "recordComputedField" && physicalSpan
      ? { navigationTarget: { kind: "sourceSpan" as const, physicalSpan } }
      : extra?.bindingId ? { bindingId: extra.bindingId, navigationTarget: { kind: "binding" as const, bindingId: extra.bindingId } } : {})
  };
};

const parseInitializerSource = (
  spans: DiagnosticSpanContext,
  statement: DslStatement,
  bindingId: BindingId,
  raw: string,
  span: DslSpan,
  rolePostfix?: true
):
  | { ok: true; value: ParsedInitializer }
  | { ok: false; diagnostics: readonly DslDiagnostic[] } => {
  const parsed = parseScalarExpression(" ".repeat(span.start) + raw, span, { rolePostfix });
  if (!parsed.ast) {
    return {
      ok: false,
      diagnostics: parsed.diagnostics.map((diagnostic) =>
        compileDiagnostic(spans, statement, diagnostic.span, diagnostic.code, diagnostic.message, { bindingId })
      )
    };
  }
  return { ok: true, value: { ast: parsed.ast, references: collectTypedDeclarationReferences(parsed.ast) } };
};

const parseInitializer = (
  spans: DiagnosticSpanContext,
  statement: Extract<DslStatement, { kind: "typedDeclaration" }>,
  bindingId: BindingId,
  rolePostfix?: true
):
  | { ok: true; value: ParsedInitializer }
  | { ok: false; diagnostics: readonly DslDiagnostic[] } => {
  const span = statement.payloadSpans.initializer;
  if (!span) {
    return {
      ok: false,
      diagnostics: [compileDiagnostic(spans, statement, statement.keywordSpan, "scalar-program-missing-initializer", "初期化式の範囲を取得できません。", { bindingId })]
    };
  }
  return parseInitializerSource(spans, statement, bindingId, statement.initializer, span, rolePostfix);
};

const positionMapFor = (
  statements: readonly DslStatement[],
  includeStatement: (statement: DslStatement, statementIndex: number) => boolean
): ScalarProgramPositionMap => {
  const sourceOrderByElementIndex: number[] = [];
  for (let sourceOrder = 0; sourceOrder < statements.length; sourceOrder += 1) {
    if (!includeStatement(statements[sourceOrder], sourceOrder)) continue;
    if (isElementDslStatement(statements[sourceOrder])) sourceOrderByElementIndex.push(sourceOrder);
  }
  return { sourceOrderByElementIndex };
};

export const analyzeTypedDeclarations = ({
  statements,
  stableStatementIdByIndex,
  reconciledContainers,
  spans,
  includeStatement: includeStatementOption,
  sourceNamespace,
  stagedRootScalarReferenceRoles,
  collectScalarSourceNames,
  additionalBindings,
  additionalBindingResolver,
  additionalGeometryResolver,
  additionalCollectionIndexResolver,
  additionalRecordFieldCollectionIndexResolver,
  additionalOptionalCollectionMatchResolver,
  guardedInitializerMembers,
  authoredScalarMembers,
  authoredOrdinaryMembers,
  authoredPublicCollections,
  authoredStaticNames,
  authoredPublicScalarSourceName,
  pendingAuthoredModuleProperties,
  additionalGeometryPropertyResolver,
  resolveGeometryStageSelection,
  additionalInitializers,
  nonProgramBindingIds,
  prepareScalarExpression,
  additionalRecordPropertyResolver,
  additionalRecordValueResolver,
  analysisOnlyMissingInitializerIndex
}: {
  analysisOnlyMissingInitializerIndex?: number;
  statements: readonly DslStatement[];
  stableStatementIdByIndex: ReadonlyMap<number, string>;
  reconciledContainers: ReconciledCadContainerInput;
  spans: DiagnosticSpanContext;
  includeStatement?: (statement: DslStatement, statementIndex: number) => boolean;
  sourceNamespace?: SourceLexicalNamespaceIndex;
  stagedRootScalarReferenceRoles?: true;
  collectScalarSourceNames?: true;
  additionalBindings?: readonly BindingSeed[];
  additionalBindingResolver?: SourceNamespaceBindingResolver;
  additionalGeometryResolver?: (input: Parameters<NonNullable<ResolveBuiltinGeometryArgumentsInput["additionalGeometryResolver"]>>[0] & {
    readonly statementIndex: number;
  }) => ReturnType<NonNullable<ResolveBuiltinGeometryArgumentsInput["additionalGeometryResolver"]>>;
  additionalCollectionIndexResolver?: CollectionIndexResolver;
  additionalRecordFieldCollectionIndexResolver?: RecordFieldCollectionIndexResolver;
  additionalOptionalCollectionMatchResolver?: OptionalCollectionMatchResolver;
  guardedInitializerMembers?: (statementIndex: number) => ReadonlyMap<number, ScalarExpressionResolvedOptionalMember> | undefined;
  authoredScalarMembers?: (statementIndex: number) => ReadonlyMap<number, { name: string; nameSpan: DslSpan; span: DslSpan; optionalGeometryMatch?:unknown }> | undefined;
  authoredOrdinaryMembers?: (statementIndex: number) => ReadonlyMap<number, AuthoredOrdinaryMemberProof> | undefined;
  authoredPublicCollections?: (statementIndex: number) => ReadonlyMap<number, number> | undefined;
  authoredStaticNames?: (statementIndex: number) => readonly import("../dsl/moduleSemanticTypes").ModuleStaticNameReference[] | undefined;
  authoredPublicScalarSourceName?: (statementIndex: number, span: DslSpan) => string | undefined;
  pendingAuthoredModuleProperties?: (statementIndex: number) => ReadonlyMap<number, Extract<ScalarExpressionResolvedGeometryProperty, { kind: "pendingAuthoredModuleProperty" }>> | undefined;
  additionalInitializers?: readonly AdditionalScalarInitializer[];
  /** Synthetic bindings used to typecheck an embedded expression but never
   * emitted as standalone scalar-program declarations. */
  nonProgramBindingIds?: ReadonlySet<BindingId>;
  prepareScalarExpression?: PrepareScalarExpression;
  additionalRecordPropertyResolver?: (input: {
    statementIndex: number;
    node: Extract<ScalarExpressionAst, { kind: "geometryProperty" }>;
  }) => import("./recordScalarLowering").AdditionalRecordScalarPropertyResolution | null;
  additionalGeometryPropertyResolver?: (input: {
    statementIndex: number;
    node: Extract<ScalarExpressionAst, { kind: "geometryProperty" }>;
    collectionMatchBinders?: readonly CollectionMatchBinder[];
  }) => import("./typedExpressionAst").ScalarExpressionResolvedGeometryProperty | null;
  resolveGeometryStageSelection?: (input: {
    elementId: string;
    useStatementIndex: number;
    members: readonly string[];
  }) => import("../dsl/transformationRecipes").TransformationStageSelection;
  additionalRecordValueResolver?: (value: RecordValueSemantic) => ExternalRecordScalarAlias | null;
}): TypedDeclarationAnalysisCompilation => {
  const includeStatement = includeStatementOption ?? ((_statement, statementIndex) =>
    isCompilableDslStatement(statements, statementIndex)
  );
  const includeBindingMetadataStatement = (statement: DslStatement, statementIndex: number): boolean =>
    includeStatement(statement, statementIndex) || isCanonicalValueBindingDeclaration(statements, statementIndex);
  const recordAnalysis = sourceNamespace?.recordSemanticAnalysis ?? null;
  const recordPlan = recordAnalysis && sourceNamespace
    ? planRecordScalarLowering({
        analysis: recordAnalysis,
        sourceNamespace,
        includeValue: (value) => {
          const statement = statements[value.statementIndex];
          return Boolean(statement && includeStatement(statement, value.statementIndex));
        },
        additionalRecordValueResolver
      })
    : null;
  const recordBindingResolver = recordAnalysis && sourceNamespace && recordPlan
    ? recordScalarSourceBindingResolverFor({ analysis: recordAnalysis, sourceNamespace, plan: recordPlan })
    : undefined;
  const combinedAdditionalBindingResolver: SourceNamespaceBindingResolver | undefined =
    additionalBindingResolver || recordBindingResolver
      ? (name, statementIndex, scopeId) =>
          additionalBindingResolver?.(name, statementIndex, scopeId)
          ?? recordBindingResolver?.(name, statementIndex, scopeId)
          ?? null
      : undefined;
  let scopeIndexCache: ReturnType<typeof buildLexicalScopeIndexFromStatements> | undefined;
  const getScopeIndex = () => scopeIndexCache ??= buildLexicalScopeIndexFromStatements(statements, stableStatementIdByIndex, includeBindingMetadataStatement);
  const recordDefaultBindings: BindingSeed[] = [];
  const recordDefaultInitializers: AdditionalScalarInitializer[] = [];
  const unavailableProgramBindings = new Set(nonProgramBindingIds);
  const recordDefaultBindingIds = new Set<BindingId>();
  const computedValidationBindingIds = new Set<BindingId>();
  const foreignRecordDefaultSlots = recordPlan?.foreignDefaultSlots ?? [];
  const deferredRecordFieldProjections = recordPlan?.deferredFieldProjections ?? [];
  const runtimeUnavailableBindings = foreignRecordDefaultSlots.length || deferredRecordFieldProjections.length
    ? new Set([...(nonProgramBindingIds ?? []), ...foreignRecordDefaultSlots.map(slot => slot.bindingId),
      ...deferredRecordFieldProjections.map(slot => slot.bindingId)])
    : nonProgramBindingIds;
  for (const definition of recordAnalysis?.definitionsByStatementIndex.values() ?? []) {
    for (const field of definition.fields) {
      const source = field.defaultInitializer;
      const type = scalarExpressionTypeOfDslValueType(field.type);
      if (!source || !type) continue;
      const scopeIndex = getScopeIndex();
      const scopeId = scopeIndex.scopeOfStatement.get(definition.statementIndex) ?? scopeIndex.rootScopeId;
      const id = recordDefaultKeyFor(definition.statementId, field.fieldIndex);
      unavailableProgramBindings.add(id);
      recordDefaultBindingIds.add(id);
      recordDefaultBindings.push({
        id,
        kind: "typed",
        name: id,
        nameSpan: null,
        statementIndex: definition.statementIndex,
        sourceOrder: field.fieldIndex,
        effectiveScopeId: scopeId,
        visibility: { kind: "typed", scopeId },
        mutability: "const",
        declaredType: type,
        declarationVersionId: id,
        resolutionMode: "preResolvedOnly"
      });
      recordDefaultInitializers.push({ bindingId: id, raw: source.text, span: source.span, sourceAuthoredExpression: "recordFieldDefault" });
    }
  }
  if (recordAnalysis) for (const definition of recordAnalysis.definitionsByStatementIndex.values()) {
    if (!definition.computedFields?.length) continue;
    const scopes = getScopeIndex();
    const scopeId = scopes.scopeOfStatement.get(definition.statementIndex) ?? scopes.rootScopeId;
    const valueStatementId = recordComputedReceiverKeyFor(definition.statementId);
    for (const { field, path, type } of scalarRecordFieldPaths(recordAnalysis, definition)) {
      const id = recordScalarBindingIdForPath(valueStatementId, path);
      computedValidationBindingIds.add(id);
      const computed = path.length === 1 ? definition.computedFields.find(candidate => candidate.fieldIndex === field.fieldIndex) : undefined;
      recordDefaultBindings.push({
        id, kind: "typed", name: computed ? `self.${computed.name}` : id, nameSpan: computed?.source.nameSpan ?? null,
        statementIndex: definition.statementIndex, sourceOrder: field.fieldIndex, effectiveScopeId: scopeId,
        visibility: { kind: "typed", scopeId }, mutability: "const", declaredType: type,
        declarationVersionId: id, resolutionMode: "preResolvedOnly"
      });
      const span = computed?.source.payloadSpans.initializer;
      if (computed && span) recordDefaultInitializers.push({
        bindingId: id, raw: computed.source.initializer, span, computedSource: computed.source,
        computedReceiver: { definition, valueStatementId, fieldPrefix: [], validationOnly: true }
      });
    }
  }
  const effectiveAdditionalBindings: BindingSeed[] = [];
  const effectiveAdditionalBindingIds = new Set<BindingId>();
  for (const binding of [...(recordPlan?.bindingSeeds ?? []), ...recordDefaultBindings, ...(additionalBindings ?? [])]) {
    // A Module export may intentionally reuse a root record field's scalar
    // backing identity. Keep one catalog binding for that identity while the
    // caller's resolver may still expose the export-qualified name.
    if (effectiveAdditionalBindingIds.has(binding.id)) continue;
    effectiveAdditionalBindingIds.add(binding.id);
    effectiveAdditionalBindings.push(binding);
  }
  const effectiveAdditionalInitializers: AdditionalScalarInitializer[] = [
    ...(recordPlan?.initializers.map((initializer) => ({
      bindingId: initializer.bindingId,
      raw: initializer.raw,
      span: initializer.span,
      ...(initializer.sourceStatementIndex === undefined ? {} : { sourceStatementIndex: initializer.sourceStatementIndex }),
      ...(initializer.computedReceiver ? { computedReceiver: initializer.computedReceiver, computedSource: initializer.computedSource } : {}),
      ...(initializer.ast ? { ast: initializer.ast } : {}),
      ...((initializer.authoredFieldArgument || initializer.authoredFieldDefault) && (initializer.fieldPath?.length ?? 1) === 1
        ? { directAuthoredRecordField: true as const } : {}),
      ...(initializer.authoredFieldArgument ? { sourceAuthoredExpression: "recordFieldArgument" as const }
        : initializer.authoredFieldDefault ? { sourceAuthoredExpression: "recordFieldDefault" as const } : {}),
      ...(initializer.recordControlFlowProjection
        ? { recordControlFlowProjection: initializer.recordControlFlowProjection }
        : {})
    })) ?? []),
    ...recordDefaultInitializers,
    ...(additionalInitializers ?? [])
  ];
  const recordPrepare: PrepareScalarExpression | undefined = recordAnalysis && sourceNamespace && recordPlan
    ? ({ bindingId, statementIndex, ast, referenceResolutions, geometryPropertySpanStarts, collectionIndexResolutionSpanStarts }) => {
        const receiver = additionalInitializerByBindingId.get(bindingId)?.computedReceiver;
        const binding = catalog.bindingsById.get(bindingId);
        const sourceIndex = binding && sourceStatementIndexFor(binding);
        const sourceId = sourceIndex === undefined ? undefined : stableStatementIdByIndex.get(sourceIndex);
        return prepareRecordScalarExpression({
          ast,
          statementIndex,
          analysis: recordAnalysis,
          sourceNamespace,
          plan: recordPlan,
          referenceResolutions,
          collectionIndexResolutionSpanStarts,
          skipPropertySpanStarts: geometryPropertySpanStarts,
          additionalPropertyResolver: node => (receiver ? resolveComputedRecordSelf(receiver, node, recordAnalysis, recordPlan) : null)
            ?? additionalRecordPropertyResolver?.({ statementIndex, node }) ?? null,
          authoredOrdinaryMemberProof: start => parsedByBindingId.get(bindingId)?.ordinaryMembers?.get(start),
          authoredOrdinaryMemberAuthority: start => sourceIndex === undefined || sourceId === undefined ? undefined : {
            statementId: sourceId, statementIndex: sourceIndex,
            read: ordinaryMembersForStatement(sourceIndex)?.get(start)?.recordFieldSource?.read
          },
          ...(receiver?{additionalOptionalMemberResolver:node=>resolveComputedRecordSelfGuarded(receiver,node,recordAnalysis,recordPlan)}:{})
        });
      }
    : undefined;
  // A caller-supplied closed frontend remains authoritative for its own
  // custom preparation. Ordinary document analysis uses the record adapter.
  const effectivePrepareScalarExpression = prepareScalarExpression ?? recordPrepare;

  const typedStatements = statements
    .map((statement, statementIndex) => ({ statement, statementIndex }))
    .filter((entry): entry is { statement: Extract<DslStatement, { kind: "typedDeclaration" }>; statementIndex: number } =>
      entry.statement.kind === "typedDeclaration" && includeBindingMetadataStatement(entry.statement, entry.statementIndex)
    );
  const hasSourceOutputStatements = statements.some((statement, statementIndex) =>
    (statement.kind === "layout" || statement.kind === "print" || statement.kind === "svg") && includeStatement(statement, statementIndex)
  );
  const elementsById = new Map(reconciledContainers.elements.map((element) => [element.id, element]));
  const hasScalarExpressionConsumers = statements.some((statement, statementIndex) => {
    if (!includeStatement(statement, statementIndex)) return false;
    if (statement.kind === "transformation") {
      return statement.attrs.some(({ key, value }) => {
        const numeric = key === "scale" || key === "angleDeg" || key === "index";
        const coordinate = ["from", "to", "axis1", "axis2"].includes(key) && value.trimStart().startsWith("(");
        if (!numeric && !coordinate) return false;
        const { tokens } = tokenizeScalarExpression(value, { start: 0, end: value.length });
        return tokens.some(token => token.kind === "reference" || token.kind === "geometryProperty" ||
          (token.kind === "literal" && token.choiceMarker));
      });
    }
    if (statement.kind !== "element" && statement.kind !== "group") return false;
    if (stagedRootScalarReferenceRoles && statement.attrs.some(attr => /\bnameOf\s*\(/u.test(attr.value))) return true;
    const elementId = reconciledContainers.elementIdByStatementIndex.get(statementIndex);
    const element = elementId ? elementsById.get(elementId) : undefined;
    if (!element) return false;
    if (element.type === "conditionalGroup" || element.type === "forGroup") return true;
    const construction = statement.kind === "element" ? constructionFor(statement.category, statement.construction) : null;
    if (statement.kind === "element" && construction) {
      const slots = geometryLocalArgumentParameters(construction, element);
      if (statement.attrs.some(arg => slots.has(arg.key) &&
          containsCallLocalArgument(parseCallLocalArgumentExpression(arg.value, undefined, stagedRootScalarReferenceRoles)))) return true;
      if (construction.construction === "bezier" && element.type === "bezierCurve") {
        const knots = statement.attrs.find(arg => arg.key === "intermediates")?.value;
        if (knots && parseBezierKnots(knots, { start: 0, end: knots.length }).knots.some(knot =>
          bezierKnotScalarArguments(knot.args).some(arg =>
            containsCallLocalArgument(parseCallLocalArgumentExpression(arg.value, undefined, stagedRootScalarReferenceRoles))))) return true;
      }
    }
    // An authored choice marker in a number input requires the scalar
    // typechecker even when the document declares no scalar bindings.
    if (statement.attrs.some(attr => attr.value.includes("@")) &&
      getParameterDefinitions(element).some(definition => {
        if (definition.kind !== "number") return false;
        const value = getParameterValue(element, definition.key) as import("../types/geometry").NumericValue;
        return isNumericExpression(value) && value.expression.includes("@");
      })) return true;
    // Construction numbers also need the canonical catalog when geometry
    // measurements are their only typed consumers (including nested coordinates
    // and intermediate handles, which are not scalar top-level attributes).
    if (statement.kind === "element" && ["point", "line", "path", "curve", "arc"].includes(statement.category) &&
      getParameterDefinitions(element).some(definition => {
        if (definition.kind !== "number") return false;
        const value = getParameterValue(element, definition.key) as import("../types/geometry").NumericValue;
        return isNumericExpression(value) && (hasGeometryBuiltinCall(value.expression) || hasNamedBuiltinLocalArgument(value.expression, stagedRootScalarReferenceRoles));
      })) return true;
    return statement.attrs.some((attr) => {
      const hasTypedNumericOperator = /[\^%]/.test(attr.value);
      const parameterKey = parameterKeyForArg(element.type, attr.key);
      const definition = findParameterDefinition(element, parameterKey);
      const expectedType = scalarTypeForParameterDefinition(definition);
      if (!expectedType) return false;
      const { tokens } = tokenizeScalarExpression(attr.value, { start: 0, end: attr.value.length });
      const hasReference = tokens.some((token) => token.kind === "reference" || token.kind === "geometryProperty");
      return hasReference || (expectedType.kind === "number"
        ? hasTypedNumericOperator
        : isScalarExpressionCandidateSource(attr.value));
    });
  });
  if (
    typedStatements.length === 0 &&
    !hasSourceOutputStatements &&
    !hasScalarExpressionConsumers &&
    effectiveAdditionalInitializers.length === 0
  ) return { diagnostics: [] };

  const missingIdentity = typedStatements.flatMap(({ statement, statementIndex }) =>
    stableStatementIdByIndex.has(statementIndex)
      ? []
      : [compileDiagnostic(spans, statement, statement.nameSpan ?? statement.keywordSpan, "missing-stable-statement-identity", "型付き宣言のstable statement identityを取得できません。")]
  );
  if (missingIdentity.length > 0) return { diagnostics: missingIdentity };

  const scopeIndex = getScopeIndex();
  const adapter = buildDslBindingAdapterSeeds({ statements, scopeIndex, stableStatementIdByIndex, reconciledContainers, sourceNamespace });
  const scalarTypedStatementIndexes = new Set(
    typedStatements
      .filter(({ statement }) => scalarExpressionTypeOfDslValueType(statement.valueType) !== null)
      .map(({ statementIndex }) => statementIndex)
  );
  const createCatalog = (additional: readonly BindingSeed[]) => buildBindingCatalog({
    scopeIndex,
    stableStatementIdByIndex,
    iterationBindings: adapter.iterationBindings,
    containerIndex: adapter.containerIndex,
    ...(additional.length ? { additionalBindings: additional } : {}),
    ...(sourceNamespace
      ? { sourceNamespaceBindingResolver: sourceNamespaceBindingResolverFor(sourceNamespace, scalarTypedStatementIndexes, combinedAdditionalBindingResolver) }
      : {})
  });
  const catalog = createCatalog(effectiveAdditionalBindings);
  // Validation slots are deliberately absent from the returned binding
  // catalog. Module/foreign-document compilation can rebuild eligibility
  // from it; an unselected default must never become a runtime declaration.
  const runtimeCatalog = recordDefaultBindingIds.size === 0 && computedValidationBindingIds.size === 0 ? catalog :
    createCatalog(effectiveAdditionalBindings.filter(binding =>
      !recordDefaultBindingIds.has(binding.id) && !computedValidationBindingIds.has(binding.id)));
  const additionalInitializerByBindingId = new Map(
    effectiveAdditionalInitializers.map((initializer) => [initializer.bindingId, initializer] as const)
  );
  const sourceStatementIndexFor = (binding: Binding): number =>
    additionalInitializerByBindingId.get(binding.id)?.sourceStatementIndex ?? binding.statementIndex;
  const diagnosticStatementFor = (binding: Binding) =>
    additionalInitializerByBindingId.get(binding.id)?.computedSource ?? statements[sourceStatementIndexFor(binding)];
  const analyzesInitializer = (bindingId: BindingId, resolutionMode: string | undefined) =>
    (analysisOnlyMissingInitializerIndex === undefined ||
      catalog.bindingsById.get(bindingId)?.statementIndex !== analysisOnlyMissingInitializerIndex) &&
    (resolutionMode !== "preResolvedOnly" || additionalInitializerByBindingId.has(bindingId));
  const isScalarTypedBinding = (binding: Binding): boolean =>
    binding.kind === "typed" && scalarExpressionTypeOfDslValueType(binding.declaredType) !== null;

  // Memoize the existing canonical semantic read map by actual Source
  // statement; the initializer only retains a view, not a second inventory.
  const ordinaryMembersByStatement = new Map<number, ReadonlyMap<number, AuthoredOrdinaryMemberProof> | undefined>();
  const ordinaryMembersForStatement = (index: number) => {
    if (!ordinaryMembersByStatement.has(index)) ordinaryMembersByStatement.set(index, authoredOrdinaryMembers?.(index));
    return ordinaryMembersByStatement.get(index);
  };
  const parsedByBindingId = new Map<BindingId, ParsedInitializer>();
  const loopMemberReferencesByBindingId=new Map<BindingId,ReturnType<typeof loopMemberReferencesForAst>>();
  const staticNameReferencesByStatementIndex = new Map<number, StaticNameReference[]>();
  const diagnostics: DslDiagnostic[] = [];
  for (const binding of catalog.bindings) {
    if (!isScalarTypedBinding(binding) || !analyzesInitializer(binding.id, binding.resolutionMode)) continue;
    const statement = diagnosticStatementFor(binding);
    if (!statement) throw new Error(`typedDeclarationAnalysis: typed binding ${binding.id} has no owner statement`);
    const additional = additionalInitializerByBindingId.get(binding.id);
    const parsed = additional?.ast
      ? { ok: true as const, value: { ast: additional.ast, references: collectTypedDeclarationReferences(additional.ast) } }
      : additional
      ? parseInitializerSource(spans, statement, binding.id, additional.raw, additional.span, additional.sourceAuthoredExpression ? stagedRootScalarReferenceRoles : undefined)
      : statement.kind === "typedDeclaration"
        ? parseInitializer(spans, statement, binding.id, stagedRootScalarReferenceRoles)
        : { ok: false as const, diagnostics: [compileDiagnostic(spans, statement, statement.keywordSpan, "scalar-program-missing-initializer", "型付きbindingの初期化式を取得できません。", { bindingId: binding.id })] };
    if (!parsed.ok) diagnostics.push(...parsed.diagnostics);
    else {
      if (additional?.computedReceiver) for (const reference of parsed.value.references) {
        if (reference.name === "self") diagnostics.push(compileDiagnostic(spans, statement, reference.span,
          "record-computed-bare-self", "計算フィールドでは self をフィールドへの参照としてのみ使用できます。"));
      }
      const members = (!additional || additional.sourceAuthoredExpression)
        ? authoredScalarMembers?.(sourceStatementIndexFor(binding)) : undefined;
      const ordinary = !additional || additional.sourceAuthoredExpression === "recordFieldArgument" || additional.sourceAuthoredExpression === "scalarCarry"
        ? ordinaryMembersForStatement(sourceStatementIndexFor(binding)) : undefined;
      const statementIndex = sourceStatementIndexFor(binding);
      const loopMemberReferences=loopMemberReferencesForAst(parsed.value.ast,access=>
        sourceNamespace?resolveLoopMemberSourceTarget(sourceNamespace,statements,stableStatementIdByIndex,statementIndex,access):null);
      loopMemberReferencesByBindingId.set(binding.id,loopMemberReferences);
      if (((!additional || additional.sourceAuthoredExpression) && stagedRootScalarReferenceRoles) || members?.size || ordinary?.size) {
        const ast = projectAuthoredInitializerAccesses(projectDeferredBuiltinLoopOperands(parsed.value.ast,loopMemberReferences), members, ordinary,
          !additional ? authoredPublicCollections?.(statementIndex) : undefined,
          stagedRootScalarReferenceRoles ? node => {
            // Root carry and iteration members have lexical binding proofs
            // even when the Module semantic pass has no source-site entry.
            const site = { statementIndex, node };
            if (additionalRecordPropertyResolver?.(site) != null) return true;
            // The first scalar pass can return a provisional collection
            // carrier for old-style Module qualification. It is not proof
            // of an authored ordinary member. Require an actual lexical
            // collection owner before asking the lowering resolver.
            const owner = sourceNamespace
              ? resolveSourceLexicalPath(sourceNamespace, statementIndex, parseDslReferenceToken(node.elementName))
              : null;
            return owner?.kind === "resolved" &&
              (owner.declaration.kind === "typedDeclaration" || owner.declaration.kind === "carry") &&
              additionalGeometryPropertyResolver?.(site)?.kind === "collection";
          } : undefined, undefined,
          sourceNamespace && !additional && stagedRootScalarReferenceRoles
            ? (call, localBinders) => {
                const named = call.name === "nameOf" ? authoredStaticNames?.(statementIndex)?.find(proof =>
                  proof.callSpan.start === call.span.start && proof.callSpan.end === call.span.end && proof.target.kind === "public") : undefined;
                if (named) return { kind: "stringLiteral", span: call.span, value: named.value };
                const projected = projectLocalNameOfCall(sourceNamespace, statementIndex, call, localBinders);
                if (projected?.staticNameReference) {
                  const references = staticNameReferencesByStatementIndex.get(statementIndex);
                  if (references) references.push(projected.staticNameReference);
                  else staticNameReferencesByStatementIndex.set(statementIndex, [projected.staticNameReference]);
                }
                return projected;
              }
            : undefined);
        parsedByBindingId.set(binding.id, { ast, references: collectTypedDeclarationReferences(ast), ...(ordinary ? { ordinaryMembers: ordinary } : {}) });
      } else parsedByBindingId.set(binding.id, parsed.value);
    }
  }
  if (diagnostics.length > 0) return { diagnostics };

  const optionalCollectionMatchResolutionByBindingId = new Map<BindingId, ReadonlyMap<number, ScalarExpressionResolvedOptionalMatch>>();
  const collectionMatchBindersByNodeStartByBindingId = new Map<BindingId, ReadonlyMap<number, readonly CollectionMatchBinder[]>>();
  for (const binding of catalog.bindings) {
    const parsed = parsedByBindingId.get(binding.id);
    if (!parsed || !isScalarTypedBinding(binding) || !analyzesInitializer(binding.id, binding.resolutionMode)) continue;
    const optionalCollectionMatches = optionalCollectionMatchResolutionsForAst(
      parsed.ast,
      sourceStatementIndexFor(binding),
      additionalOptionalCollectionMatchResolver
    );
    optionalCollectionMatchResolutionByBindingId.set(binding.id, optionalCollectionMatches);
    collectionMatchBindersByNodeStartByBindingId.set(
      binding.id,
      collectionMatchBindersByNodeStartForAst(parsed.ast, optionalCollectionMatches)
    );
  }

  const collectionIndexResolutionByBindingId = new Map<BindingId, ReadonlyMap<number, ScalarExpressionResolvedCollectionIndex>>();
  const ordinaryReferencesByBindingId = new Map<BindingId, readonly TypedDeclarationReference[]>();
  const collectionIndexBaseReferenceOccurrenceIndexesByBindingId = new Map<BindingId, ReadonlySet<number>>();
  for (const binding of catalog.bindings) {
    const parsed = parsedByBindingId.get(binding.id);
    if (!parsed || !isScalarTypedBinding(binding) || !analyzesInitializer(binding.id, binding.resolutionMode)) continue;
    collectionIndexResolutionByBindingId.set(
      binding.id,
      collectionIndexResolutionsFor(
        parsed.ast,
        sourceStatementIndexFor(binding),
        additionalCollectionIndexResolver,
        additionalRecordFieldCollectionIndexResolver,
        collectionMatchBindersByNodeStartByBindingId.get(binding.id) ?? new Map()
      )
    );
  }
  const requests: InitializerResolutionRequest[] = [];
  const inheritedRequests: InitializerResolutionRequest[] = [];
  for (const binding of catalog.bindings) {
    if (!isScalarTypedBinding(binding) || !analyzesInitializer(binding.id, binding.resolutionMode)) continue;
    const parsed = parsedByBindingId.get(binding.id);
    if (!parsed) throw new Error(`typedDeclarationAnalysis: missing parsed initializer for ${binding.id}`);
    const collectionIndexBaseStarts = collectionIndexBaseStartsFor(parsed.ast);
    const scopeId = scopeIndex.scopeOfStatement.get(sourceStatementIndexFor(binding)) ?? scopeIndex.rootScopeId;
    const optionalCollectionMatchStarts = new Set(optionalCollectionMatchResolutionByBindingId.get(binding.id)?.keys() ?? []);
    const ordinaryReferences = parsed.references.filter((reference) =>
      !collectionIndexResolutionByBindingId.get(binding.id)?.has(reference.span.start) &&
      !optionalCollectionMatchStarts.has(reference.span.start)
    );
    ordinaryReferencesByBindingId.set(binding.id, ordinaryReferences);
    const collectionIndexBaseReferenceOccurrenceIndexes = new Set<number>();
    ordinaryReferences.forEach((reference, occurrenceIndex) => {
      if (collectionIndexBaseStarts.has(reference.span.start)) collectionIndexBaseReferenceOccurrenceIndexes.add(occurrenceIndex);
    });
    collectionIndexBaseReferenceOccurrenceIndexesByBindingId.set(binding.id, collectionIndexBaseReferenceOccurrenceIndexes);
    ordinaryReferences.forEach((reference, occurrenceIndex) =>
      (sourceStatementIndexFor(binding) === binding.statementIndex ? requests : inheritedRequests).push({
      fromBindingId: binding.id,
      occurrenceIndex,
      name: reference.name,
      site: { scopeId, statementIndex: sourceStatementIndexFor(binding) }
    }));
  }
  // Selected defaults contribute edges to the consuming field slot, but their
  // names are read at immutable definition sites. Preserve the initializer
  // resolver's invariant that an owned request cannot use a foreign site.
  const inheritedSiteKey = (request: InitializerResolutionRequest) =>
    JSON.stringify([request.site.statementIndex, request.site.scopeId, request.name]);
  const inheritedResolutions = resolveReferencesAtSites(catalog, [
    ...new Map(inheritedRequests.map(request => [inheritedSiteKey(request), {
      key: inheritedSiteKey(request), name: request.name, site: request.site
    }])).values()
  ]);
  const resolved: readonly ResolvedInitializerReference[] = [
    ...resolveInitializerReferences(catalog, requests),
    ...inheritedRequests.map(request => ({
      ...request, resolution: inheritedResolutions.get(inheritedSiteKey(request))!
    }))
  ];
  const resolvedByBindingId = new Map<BindingId, BindingResolution[]>();
  for (const reference of resolved) {
    const bucket = resolvedByBindingId.get(reference.fromBindingId);
    if (bucket) bucket.push(reference.resolution);
    else resolvedByBindingId.set(reference.fromBindingId, [reference.resolution]);
  }
  const scalarSourceName = collectScalarSourceNames || stagedRootScalarReferenceRoles && statements.some(statement =>
    statement.kind === "typedDeclaration" && statement.initializer.includes("sourceName") ||
    statement.kind === "element" && statement.attrs.some(attr => attr.value.includes("sourceName"))
  ) ? createScalarSourceNameLookup(new Map(catalog.bindings.flatMap(binding => {
    const parsed = parsedByBindingId.get(binding.id);
    if (!parsed) return [];
    const additional = additionalInitializerByBindingId.get(binding.id);
    const resolved = resolvedByBindingId.get(binding.id) ?? [];
    const authored = unwrapScalarInitializer(parsed.ast);
    const fieldOwner = additional?.directAuthoredRecordField && sourceNamespace
      ? staticSourceOwnerForStatement(sourceNamespace,binding.statementIndex) : null;
    const recordField = binding.declaredType?.kind === "string" && fieldOwner?.boundary.kind === "root";
    const inputInitializer = additional?.sourceAuthoredExpression === "numericConstructionInput";
    const publicName = (!additional || recordField || inputInitializer) && (authored.kind === "reference" || authored.kind === "referenceAccess")
      ? authoredPublicScalarSourceName?.(sourceStatementIndexFor(binding), authored.span) : undefined;
    const inputSlot = (!additional || inputInitializer) && authored.kind === "geometryProperty" && !authored.occurrenceIndex &&
      authored.property.startsWith("input.")
      ? additionalRecordPropertyResolver?.({ statementIndex: binding.statementIndex, node: authored }) : undefined;
    const inputBindingId = inputSlot && !inputSlot.issue && inputSlot.resolution.kind === "resolvedType"
      ? inputSlot.resolution.bindingId : null;
    const origin = publicName !== undefined ? { kind: "name" as const, name: publicName }
      : inputBindingId ? { kind: "alias" as const, bindingId: inputBindingId }
      : recordField && additional?.sourceAuthoredExpression === "recordFieldDefault"
        ? authored.kind === "stringLiteral" ? { kind: "anonymous" as const } : undefined
      : recordField || inputInitializer
        ? classifyScalarInitializer(parsed.ast, null, node => node.kind === "reference" &&
            !node.localArgumentDotSpan && resolved.length === 1 && resolved[0]?.kind === "resolved"
          ? { kind: "alias", bindingId: resolved[0].binding.id } : undefined)
        : !additional && statements[binding.statementIndex]?.kind === "typedDeclaration"
          ? scalarSourceOriginStep(binding, parsed.ast, resolved)
          : undefined;
    return origin ? [[binding.id, origin] as const] : [];
  }))) : undefined;
  const sourceDeclarationsByStatementId: ReadonlyMap<string, SourceLexicalDeclaration> = sourceNamespace
    ? new Map(sourceNamespace.allDeclarations.map((declaration) => [declaration.statementId, declaration]))
    : new Map();
  const geometryResolutionByBindingId = new Map<BindingId, ResolveBuiltinGeometryArgumentsResult>();
  const preparedByBindingId = new Map<BindingId, ReturnType<NonNullable<PrepareScalarExpression>>>();
  for (const binding of catalog.bindings) {
    if (!isScalarTypedBinding(binding) || !analyzesInitializer(binding.id, binding.resolutionMode)) continue;
    const parsed = parsedByBindingId.get(binding.id);
    if (!parsed) throw new Error(`typedDeclarationAnalysis: missing parsed initializer for ${binding.id}`);
    const geometryResolution = resolveBuiltinGeometryArguments({
      ast: parsed.ast,
      statementIndex: sourceStatementIndexFor(binding),
      scalarReferenceResolutions: resolvedByBindingId.get(binding.id) ?? [],
      collectionIndexBaseReferenceOccurrenceIndexes: collectionIndexBaseReferenceOccurrenceIndexesByBindingId.get(binding.id),
      optionalCollectionMatchReferenceStarts: new Set(
        optionalCollectionMatchResolutionByBindingId.get(binding.id)?.keys() ?? []
      ),
      sourceDeclarationsByStatementId,
      additionalGeometryResolver: additionalGeometryResolver
        ? input => additionalGeometryResolver({ ...input, statementIndex: sourceStatementIndexFor(binding) })
        : undefined,
      resolveSourceGeometryPath: sourceNamespace
        ? (elementName) => resolveSourceLexicalPath(sourceNamespace, sourceStatementIndexFor(binding), parseDslReferenceToken(elementName))
        : undefined,
      resolveGeometryStageSelection: resolveGeometryStageSelection && sourceNamespace
        ? ({ statementId, members }) => {
            const declaration = sourceDeclarationsByStatementId.get(statementId);
            return declaration
              ? resolveGeometryStageSelection({
                  elementId: reconciledContainers.elementIdByStatementIndex.get(declaration.statementIndex) ?? statementId,
                  useStatementIndex: sourceStatementIndexFor(binding),
                  members
                })
              : { stagePath: ["final"], propertyPath: members };
          }
        : undefined
    });
    geometryResolutionByBindingId.set(binding.id, geometryResolution);
    const statement = diagnosticStatementFor(binding);
    if (!statement) continue;
    for (const issue of geometryResolution.issues) {
      if (shouldEmitRecordProjectionDiagnostic(binding.id, issue, additionalInitializerByBindingId)) {
        diagnostics.push(compileDiagnostic(spans, statement, issue.span, issue.code, issue.message, {
          bindingId: binding.id,
          presentation: issue.presentation
        }));
      }
    }
    if (effectivePrepareScalarExpression) {
      const prepared = effectivePrepareScalarExpression({
        bindingId: binding.id,
        statementIndex: sourceStatementIndexFor(binding),
        ast: parsed.ast,
        referenceResolutions: referenceResolutionsForAst(
          parsed.ast,
          collectionIndexResolutionByBindingId.get(binding.id) ?? new Map(),
          geometryResolution.references,
          optionalCollectionMatchResolutionByBindingId.get(binding.id) ?? new Map()
        ),
        collectionIndexResolutionSpanStarts: new Set(
          collectionIndexResolutionByBindingId.get(binding.id)?.keys() ?? []
        ),
        geometryPropertySpanStarts: new Set(geometryResolution.geometryPropertyTargets.keys())
      });
      preparedByBindingId.set(binding.id, prepared);
      for (const issue of prepared.issues ?? []) {
        if (shouldEmitRecordProjectionDiagnostic(binding.id, issue, additionalInitializerByBindingId)) {
          diagnostics.push(compileDiagnostic(spans, statement, issue.span, issue.code, issue.message, {
            bindingId: binding.id,
            presentation: issue.presentation
          }));
        }
      }
    }
  }

  for (const reference of resolved) {
    if (reference.resolution.kind !== "namespace") continue;
    if (geometryResolutionByBindingId.get(reference.fromBindingId)?.claimedReferenceOccurrenceIndexes.has(reference.occurrenceIndex)) continue;
    if (reference.resolution.reason === "ambiguous") continue;
    const statement = statements[reference.site.statementIndex];
    const span = ordinaryReferencesByBindingId.get(reference.fromBindingId)?.[reference.occurrenceIndex]?.span;
    if (!statement || !span) continue;
    const issue = namespaceResolutionDiagnostic(reference.name, reference.resolution);
    if (!issue) continue;
    diagnostics.push(compileDiagnostic(
      spans,
      statement,
      span,
      issue.code,
      issue.message,
      { bindingId: reference.fromBindingId }
    ));
  }

  const resolvedReferencesByBindingId = new Map<BindingId, Array<(typeof resolved)[number]>>();
  for (const reference of resolved) {
    const bucket = resolvedReferencesByBindingId.get(reference.fromBindingId);
    if (bucket) bucket.push(reference);
    else resolvedReferencesByBindingId.set(reference.fromBindingId, [reference]);
  }
  const initializerReferences: InitializerReference[] = [];
  const defaultReferencesByBindingId = new Map<BindingId, InitializerReference[]>();
  const computedValidationReferences: InitializerReference[] = [];
  for (const binding of catalog.bindings) {
    if (!isScalarTypedBinding(binding) || !analyzesInitializer(binding.id, binding.resolutionMode)) continue;
    const isDefinitionDefault = recordDefaultBindingIds.has(binding.id);
    const isValueForBody = binding.initializerLocalBinder === "valueFor";
    if (unavailableProgramBindings.has(binding.id) && !isDefinitionDefault && !isValueForBody) continue;
    const references: InitializerReference[] = isDefinitionDefault ? []
      : computedValidationBindingIds.has(binding.id) || isValueForBody ? computedValidationReferences : initializerReferences;
    if (isDefinitionDefault) defaultReferencesByBindingId.set(binding.id, references);
    const parsed = parsedByBindingId.get(binding.id);
    if (!parsed) continue;
    const normal = (resolvedReferencesByBindingId.get(binding.id) ?? []).map((reference) => ({
      name: reference.name,
      span: ordinaryReferencesByBindingId.get(binding.id)?.[reference.occurrenceIndex]?.span ?? null,
      lazy: ordinaryReferencesByBindingId.get(binding.id)?.[reference.occurrenceIndex]?.lazy ?? false,
      resolution: geometryResolutionByBindingId.get(binding.id)?.claimedReferenceOccurrenceIndexes.has(reference.occurrenceIndex)
        ? {
            kind: "namespace" as const,
            name: reference.name,
            scopeId: reference.site.scopeId,
            statementIndex: reference.site.statementIndex,
            reason: "incompatible" as const,
            declarationKind: "builtinGeometryArgument"
          }
        : reference.resolution
    }));
    const extra = (preparedByBindingId.get(binding.id)?.dependencies ?? []).map((dependency) => {
      const target = catalog.bindingsById.get(dependency.bindingId);
      if (!target) throw new Error(`typedDeclarationAnalysis: prepared dependency ${dependency.bindingId} is not in the catalog`);
      return {
        name: dependency.name,
        span: dependency.span,
        resolution: { kind: "resolved" as const, binding: target }
      };
    });
    let normalIndex = 0;
    let extraIndex = 0;
    let occurrenceIndex = 0;
    while (normalIndex < normal.length || extraIndex < extra.length) {
      const normalEntry = normal[normalIndex];
      const extraEntry = extra[extraIndex];
      const normalStart = normalEntry?.span?.start ?? Number.MAX_SAFE_INTEGER;
      const extraStart = extraEntry?.span.start ?? Number.MAX_SAFE_INTEGER;
      const entry = normalStart <= extraStart ? normalEntry! : extraEntry!;
      if (normalStart <= extraStart) normalIndex += 1;
      else extraIndex += 1;
      // A value-for binder/body is not a scalar declaration or a cycle
      // vertex, but unresolved references still need their authored diagnostic.
      if (isValueForBody && entry.resolution.kind === "resolved") continue;
      references.push({
        fromBindingId: binding.id,
        occurrenceIndex,
        name: entry.name,
        // A definition-site expression contributes runtime dependencies, but
        // never an authored reference at the consuming constructor.
        span: sourceStatementIndexFor(binding) === binding.statementIndex ? entry.span : null,
        resolution: entry.resolution.kind === "resolved"
          ? { kind: "resolved", binding: runtimeCatalog.bindingsById.get(entry.resolution.binding.id) ?? entry.resolution.binding }
          : entry.resolution,
        ...(entry && "lazy" in entry && entry.lazy ? { lazy: true } : {})
      });
      occurrenceIndex += 1;
    }
  }
  const bindingAnalysis = analyzeBindings({
    catalog: runtimeCatalog,
    initializerReferences,
    unavailableBindingIds: runtimeUnavailableBindings
  });

  if (computedValidationReferences.length > 0) {
    const validation = analyzeBindings({ catalog, initializerReferences: computedValidationReferences });
    for (const issue of validation.issues) {
      const binding = catalog.bindingsById.get(issue.bindingId);
      if (!computedValidationBindingIds.has(issue.bindingId) && binding?.initializerLocalBinder !== "valueFor") continue;
      const statement = binding && diagnosticStatementFor(binding);
      if (!statement) continue;
      diagnostics.push(bindingIssueDiagnosticAt(validation, issue, statement, spans));
    }
  }
  const typedInitializerByBindingId = new Map<BindingId, TypedScalarExpression>();
  const recordDefaults = new Map<BindingId, {
    initializer: TypedScalarExpression;
    references: readonly InitializerReference[];
  }>();
  const sourceOrderByElementId = new Map<string, number>();
  for (const [statementIndex, elementId] of reconciledContainers.elementIdByStatementIndex) sourceOrderByElementId.set(elementId, statementIndex);
  const nameContext = createElementNameContext([...reconciledContainers.elements]);
  let loopMemberElements:ReadonlyMap<string,import("../types/geometry").CadElement>|undefined;
  const loopMemberRuntimeFor:import("./typedExpressionAst").ScalarExpressionTypecheckContext["loopMemberRuntimeFor"]=source=>
    materializedLoopMemberTarget(source,loopMemberElements??=new Map(reconciledContainers.elements.map(element=>[element.id,element])),{
      statementIds:stableStatementIdByIndex,elementIds:reconciledContainers.elementIdByStatementIndex
    });
  for (const binding of catalog.bindings) {
    if (!isScalarTypedBinding(binding) || !analyzesInitializer(binding.id, binding.resolutionMode)) continue;
    const additional = additionalInitializerByBindingId.get(binding.id);
    const parsed = parsedByBindingId.get(binding.id);
    if (!parsed) throw new Error(`typedDeclarationAnalysis: no parsed initializer for ${binding.id}`);
    const prepared = preparedByBindingId.get(binding.id);
    const geometryResolution = geometryResolutionByBindingId.get(binding.id);
    const guardedMembers = !additional ? guardedInitializerMembers?.(sourceStatementIndexFor(binding)) : undefined;
    const ownedPropertySpanStarts = new Set([
      ...(guardedMembers?.keys() ?? []),
      ...(geometryResolution?.geometryPropertyTargets.keys() ?? []),
      ...(geometryResolution?.geometryEndpointTargets.keys() ?? [])
    ]);
    const loopMemberReferences=loopMemberReferencesByBindingId.get(binding.id)??new Map();
    for(const start of loopMemberReferences.keys())ownedPropertySpanStarts.add(start);
    const ownerContainerId = adapter.containerIndex.ownerContainerIdByStatementIndex.get(sourceStatementIndexFor(binding));
    const expectedInitializerType = additional && Object.hasOwn(additional, "expectedType")
      ? additional.expectedType ?? null : scalarExpressionTypeOfDslValueType(binding.declaredType);
    const geometryPropertyResolution = resolveGeometryPropertyMetadata(
      prepared?.ast ?? parsed.ast,
      reconciledContainers.elements,
      sourceOrderByElementId,
      {
        currentElement: { parentGroupId: ownerContainerId ?? undefined },
        nameContext,
        expectedInitializerType,
        pendingAuthoredModuleProperties: !additional || additional.sourceAuthoredExpression === "numericConstructionInput" || additional.sourceAuthoredExpression === "scalarCarry"
          ? pendingAuthoredModuleProperties?.(sourceStatementIndexFor(binding)) : undefined,
        authoredRecordDiagnostics: stagedRootScalarReferenceRoles && sourceNamespace ? { namespace: sourceNamespace, catalog } : undefined,
        resolveAuthoredGeometryReceiver: stagedRootScalarReferenceRoles && sourceNamespace
          ? (receiver, member) => {
              const resolved = resolveAuthoredSourceGeometryDeclaration(sourceNamespace, sourceStatementIndexFor(binding),
                parseDslReferenceToken(receiver.name), member?.name);
              return resolved ? reconciledContainers.elementIdByStatementIndex.get(resolved.statementIndex) ?? null : null;
            }
          : undefined,
        resolveAuthoredGeometryIterationProperty: stagedRootScalarReferenceRoles && sourceNamespace
          ? authoredGeometryIterationPropertyResolver(sourceNamespace, reconciledContainers.elementIdByStatementIndex,
              sourceStatementIndexFor(binding))
          : undefined,
        additionalGeometryPropertyResolver: ({ node }) => {
          const collectionMatchBinders = collectionMatchBindersByNodeStartByBindingId.get(binding.id)?.get(node.span.start) ?? [];
          const binder = [...collectionMatchBinders].reverse().find((candidate) => candidate.name === node.elementName);
          if (binder) return collectionMatchBinderPropertyMetadata({ ...binder, collectionValueId: binder.bindingId }, node);
          return additionalGeometryPropertyResolver?.({
            statementIndex: sourceStatementIndexFor(binding),
            node,
            collectionMatchBinders
          }) ?? null;
        },
        additionalScalarPropertyResolver: additionalRecordPropertyResolver
          ? ({ node }) => Boolean(additionalRecordPropertyResolver({ statementIndex: sourceStatementIndexFor(binding), node }))
          : undefined,
        currentSourceOrder: sourceStatementIndexFor(binding),
        // Authored root scalars use the same geometry dependency ordering
        // as the previous spelling; exact lexical lookup still owns the receiver.
        allowLaterAuthoredGeometryReceiver: !additional || additional.sourceAuthoredExpression === "numericConstructionInput" ? true : undefined,
        resolveStageSelection: resolveGeometryStageSelection,
        skipPropertySpanStarts: ownedPropertySpanStarts.size > 0
          ? ownedPropertySpanStarts
          : undefined
      }
    );
    const checked = typecheckScalarExpression(prepared?.ast ?? parsed.ast, {
      expectedType: expectedInitializerType,
      references: prepared?.references ?? referenceResolutionsForAst(
        parsed.ast,
        collectionIndexResolutionByBindingId.get(binding.id) ?? new Map(),
        geometryResolution?.references ?? resolvedByBindingId.get(binding.id) ?? [],
        optionalCollectionMatchResolutionByBindingId.get(binding.id) ?? new Map()
      ),
      geometryBuiltinArguments: geometryResolution?.geometryPropertyTargets,
      geometryEndpointArguments: geometryResolution?.geometryEndpointTargets,
      geometryPropertyReferences: geometryPropertyResolution.geometryPropertyReferences,
      loopMemberReferences,loopMemberRuntimeFor,
      optionalMemberReferences: guardedMembers,
      resolveSourceName: operand => operand.kind === "reference" && operand.bindingId
        ? authoredPublicScalarSourceName?.(sourceStatementIndexFor(binding), operand.span) ?? scalarSourceName?.(operand.bindingId)
        : undefined
    });
    const statement = diagnosticStatementFor(binding);
    if (!statement) throw new Error(`typedDeclarationAnalysis: no owner statement for ${binding.id}`);
    if (!recordDefaultBindingIds.has(binding.id) && !computedValidationBindingIds.has(binding.id)) typedInitializerByBindingId.set(binding.id, checked.typed);
    else if (checked.diagnostics.length === 0 && geometryPropertyResolution.issues.length === 0 && !geometryResolution?.issues.length && !prepared?.issues?.length) {
      const references = computedValidationBindingIds.has(binding.id)
        ? computedValidationReferences.filter(reference => reference.fromBindingId === binding.id)
        : defaultReferencesByBindingId.get(binding.id) ?? [];
      recordDefaults.set(binding.id, { initializer: checked.typed, references });
    }
    diagnostics.push(...checked.diagnostics.flatMap((diagnostic) =>
      shouldEmitRecordProjectionDiagnostic(binding.id, diagnostic, additionalInitializerByBindingId)
        ? [compileDiagnostic(spans, statement, diagnostic.span, diagnostic.code, diagnostic.message, {
            expectedType: diagnostic.expectedType,
            actualType: diagnostic.actualType,
            bindingId: binding.id,
            presentation: diagnostic.presentation
          })]
        : []
    ));
    diagnostics.push(...geometryPropertyResolution.issues.flatMap((issue) =>
      shouldEmitRecordProjectionDiagnostic(binding.id, { code: "geometry-property-invalid", span: issue.span }, additionalInitializerByBindingId)
        ? [compileDiagnostic(spans, statement, issue.span, "geometry-property-invalid", issue.message, {
            bindingId: binding.id,
            presentation: issue.presentation
          })]
        : []
    ));
  }
  return {
    analysis: {
      bindingAnalysis, typedInitializerByBindingId, positionMap: positionMapFor(statements, includeStatement),
      ...(staticNameReferencesByStatementIndex.size ? { staticNameReferencesByStatementIndex } : {}),
      ...(scalarSourceName ? { scalarSourceName } : {}),
      ...(foreignRecordDefaultSlots.length ? { foreignRecordDefaultSlots } : {}),
      ...(deferredRecordFieldProjections.length ? { deferredRecordFieldProjections } : {}),
      ...(recordPlan ? { recordScalarFieldBindings: {
        fieldBindingIdsByValueStatementId: recordPlan.fieldBindingIdsByValueStatementId,
        fieldBindingIdsByAccessPathByValueStatementId: recordPlan.fieldBindingIdsByAccessPathByValueStatementId
      } } : {}),
      ...(recordDefaults.size ? { recordDefaults } : {})
    },
    diagnostics
  };
};
