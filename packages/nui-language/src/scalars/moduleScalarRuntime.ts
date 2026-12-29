import {projectSelectedRecordIterationSource,type RecordIterationAuthoredArray} from "./selectedRecordIterationSource";
import { directGeometryParameterForExport } from "../dsl/moduleDirectParameterExport";
import { recordFieldCollectionIdentityFor } from "./recordFieldCollectionIdentity";
import { mapCollectionSelection, MAX_COLLECTION_SELECTION_CANDIDATES } from "./typedExpressionAst";
import { projectGeometryCollectionAliases } from "../dsl/geometryCollectionAliasProjection";
import { directScalarParameterForExport, moduleCollectionExportSourceValueIdFor } from "../dsl/moduleDirectParameterExport";
import { valueForRangeSourceId } from "../dsl/geometryArraySemantics";
import { classifyScalarInitializer, createScalarSourceNameLookup, type ScalarSourceOriginStep } from "./scalarSourceNames";
import type { DslSpan } from "../dsl/dslTypes";
import { projectAuthoredConstructionInput, projectAuthoredCollectionIndex, projectAuthoredPublicCollectionIndex, projectAuthoredPublicRecordCollectionField, projectAuthoredRecordFieldCollectionIndex, projectAuthoredIndexedGeometryProperty, projectAuthoredOrdinaryMember, scalarExpressionChildren } from "./expressionAst";
import { isRootNumericConstructionInputBinding, numericConstructionInputBindingIdFor } from "../dsl/rootNumericConstructionInputs";
import { moduleRecordFieldExpressionFor } from "./recordScalarLowering";
import { scalarExpressionCollection } from "./scalarExpressionCollection";
import { encodeIdentityTuple } from "../document/identityTuple";
import { buildDslBindingAdapterSeeds } from "../dsl/bindingCatalogAdapter";
import { isCompilableDslStatement } from "../dsl/dslCompilationGuard";
import type { DslDiagnostic, DslStatement } from "../dsl/dslTypes";
import type { DocumentId, DocumentQualifiedSemanticIdentity } from "../document/multiDocumentPrimitives";
import type { StatementIdentity } from "../document/statementIdentity";
import type {
  ModuleBodyStatementSemantic,
  ModuleDefinitionSemantic,
  ResolvedModuleScalarExport,
  ModuleInstanceSemantic,
  ModuleGeometryBuiltinArgumentSemantic,
  ModuleGeometryPropertySourceTarget,
  ModuleRecordSourceTarget,
  ModuleRecordFieldValueExpressionSemantic,
  ModuleRecordValueSemantic,
  ModuleRecordValueExpressionSemantic,
  ModuleScalarExpressionSemantic,
  ModuleScalarReference,
  ModuleScalarSourceTarget,
  ModuleGeometrySourceTarget,
  ModuleSemanticAnalysis
} from "../dsl/moduleSemanticTypes";
import { directOptionalRecordTextExpression, collectionIndexPointSelector, rootAuthoredScalarExpressionSites, geometryBuiltinArgumentSiteKey, isModuleRecordPathAliasEndpoint, unwrapModuleGeometrySourceTarget } from "../dsl/moduleSemanticTypes";
import { captureGeometryCarryProgram } from "../dsl/geometryCarryProgramCapture";
import {
  isModuleGeometryInterfaceAssignable,
  moduleGeometryInterfaceTypeOf,
  type ModuleGeometryInterfaceType
} from "../dsl/moduleGeometryInterfaces";
import { materializedLoopMemberTarget, moduleOwnerIdFor, type ModuleMaterialization } from "../dsl/moduleMaterialization";
import type { ModuleGeometryPropertyRuntimeTarget, ModuleGeometryRuntimeCompilation, ModuleParameterOccurrenceRequest, OptionalGeometryIterationSource } from "../dsl/moduleGeometryRuntime";
import { geometryInputTargetForAlias, geometryValueOccurrenceForRecordField, moduleCarryBindingIdFor, type GeometryAlias, type GeometryInputTargetSource, type RuntimeGeometryCollectionNode, type RuntimeGeometryInputTarget, type GeneratedOccurrenceAuthoredInputSite } from "../dsl/moduleGeometryRuntimeLowering";
import type {
  GeometryValueProgram,
  GeometryValueProgramEntry,
  GeometryValueProgramNode,
  GeometryValueProgramPath,
  GeometryValueProgramPoint,
  GeometryValueProgramTarget
} from "../dsl/moduleGeometryValueProgram";
import { buildLexicalScopeIndexFromStatements } from "../dsl/lexicalScopeIndexAdapter";
import type { CadElement, DrawingModifierDefinition, ElementId, GeometryInputCollectionNode, GeometryInputTarget, PointAnchor } from "../types/geometry";
import { isNumericExpression } from "../geometry/numericExpressions";
import { findParameterDefinition, scalarTypeForParameterDefinition } from "../parameters/parameterDefinitions";
import type { BindingAnalysis, InitializerReference } from "./bindingAnalysis";
import { analyzeBindings } from "./bindingAnalysis";
import {
  buildBindingCatalog,
  type Binding,
  type BindingId,
  type BindingSeed
} from "./bindingCatalog";
import { buildBindingControlMetadata, recordIterationBinderValueIdFor, type BindingControlMetadata, type BindingControlOwner, type ModuleRecordIterationAuthority, type ModuleLocalOptionalRecordIteration, type ModuleOptionalRecordCallerAuthority, type ModuleRequiredRecordCallerAuthority, type ImmutableCollectionCarry, type ImmutableForGroupPlan, type ImmutableGeometryCollectionCarry, type ImmutableGeometryCarryTargetPlan } from "./bindingVersions";
import type { LexicalScopeIndex } from "./lexicalScopeIndex";
import {
  lowerScalarProgram,
  remapTypedExpressionSourceOrders,
  type ScalarProgram,
  type ScalarProgramCollection,
  type ScalarProgramCollectionMember,
  type ScalarProgramRecordField
} from "./scalarProgram";
import type { ScalarExpressionType, ScalarType } from "./types";
import type { ScalarValue } from "./types";
import { scalarValueMatchesType } from "./types";
import { projectPublicScalarOperands } from "./publicScalarOperandProjection";
import type {
  ScalarExpressionResolvedGeometryProperty,
  ScalarExpressionResolvedGeometryTarget,
  ScalarExpressionResolvedOptionalMemberTarget,
  ScalarExpressionResolvedReference,
  TypedScalarExpression
} from "./typedExpressionAst";
import type { TextTemplateAst, TextTemplateDependency, TextTemplateSegment } from "./textTemplate";
import { scanLabelTextTemplate } from "./textTemplateScan";
import { optionalCollectionMatchPresenceProjection, typecheckScalarExpression } from "./expressionTypecheck";
import { getBuiltinFunctionDefinition } from "./builtinFunctions";
import type { BindingResolution } from "./bindingResolution";
import { collectScalarExpressionReferences } from "./expressionReferenceCollector";
import {
  transformationNumericInputs,
  type CompiledNumericBinding,
  type CompiledTransformationNumericBinding
} from "./numericBindingCompiler";
import { numericSourceForModuleSite, numericSourceForModuleValue } from "./moduleNumericRuntime";
import type { ScalarValueSource } from "./propertyBindingCompiler";
import { isScalarTypeAssignable, scalarExpressionTypesEqual } from "./scalarAssignability";
import type { ReconciledCadContainerInput } from "./containerIndex";
import type { SourceLexicalNamespaceIndex } from "../dsl/sourceLexicalNamespaceIndex";
import type { ModuleRuntimeContext } from "../dsl/moduleRuntimeContext";
import { collidingChildRootStage, type TransformationRecipe } from "../dsl/transformationRecipes";
import { effectiveElementActivityById } from "../model/elementActivity";
import { readableRecordFields, type RecordFieldIdentity, type RecordSemanticAnalysis, type RecordDefinitionSemantic } from "../dsl/recordSemanticAnalysis";
import {
  canonicalDirectRecordArrayMember,
  recordIterationLiteralMembers,
  directNumericRecordIterationValueIdFor,
  planRecordScalarLowering,
  recordScalarBindingIdFor,
  recordScalarBindingIdForPath,
  recordComputedReceiverKeyFor,
  scalarRecordFieldPaths,
  recordScalarDeclarationVersionIdFor,
  recordValueCollectionIdFor,
  recordValueCollectionIdentityFor,
  indexedRecordValueCollectionIdFor,
  recordFieldContentsCollectionIdentityFor, mappedRecordMemberValueIdFor, indexedRecordFieldContentsCollectionValueIdFor, recordFieldContentsIdForOrdinal,
  recordFieldCollectionValueIdFor,
  recordFieldContentsCollectionValueIdFor
} from "./recordScalarLowering";
import { analyzeTypedDeclarations, type TypedDeclarationAnalysis } from "./typedDeclarationAnalysis";
import { dslRequiredValueTypeOf, isDslArrayValueType, isDslGeometryValueType, isDslOptionalValueType, isDslRecordValueType, scalarExpressionTypeOfDslValueType, scalarTypeOfDslValueType, type DslNonArrayValueType, type DslValueType } from "../dsl/dslValueTypes";
import { collectionLengthForValueId, collectionSemanticCardinality, geometryArrayDeferredModuleExportId, parseGeometryArrayDeferredModuleExportId } from "../dsl/geometryArraySemanticAnalysis";
import type { GenericArrayValueSemantic, GeometryArraySemanticAnalysis } from "../dsl/geometryArraySemanticAnalysis";
import { immutableCarryCollectionValueId } from "./immutableCarryIdentity";
import { scanScalarSourceLiteral } from "./literalScanner";
import { geometryValueOccurrenceKey } from "../model/geometryValueOccurrence";
import { optionalMatchBinderId, optionalMatchProjectionBinderId, isOptionalMatchBinderId } from "./optionalMatchBinder";
import { eagerDirectPathDistanceRecipeDependencies, geometryPropertiesIn, recordMapGuardFieldProjections } from "./typedDependencyGraph";
import { parseDslSourceReference } from "../dsl/dslReferenceTokens";
import { sourceDeclaredValueTypeForDeclaration, sourceStyleIdentity } from "../dsl/sourceLexicalNamespaceIndex";
import { resolveModuleLexicalPath } from "../dsl/moduleLexicalResolution";
import { stylePaintIdentity } from "../dsl/dslModuleStyleParameterResolution";

const optionalCollectionMatchBinderType = (
  scrutinee: TypedScalarExpression
): { kind: "scalar"; type: ScalarType } | { kind: "collection"; collectionValueId: string } | null => {
  if (scrutinee.kind === "reference" && scrutinee.optionalCollectionMatch) {
    return { kind: "collection", collectionValueId: scrutinee.optionalCollectionMatch.collectionValueId };
  }
  const type = scrutinee.type?.kind === "optional" ? scalarTypeOfDslValueType(scrutinee.type.valueType) : null;
  return type ? { kind: "scalar", type } : null;
};

// Project the presence of the original optional collection/Record. This
// must not substitute the presence of a selected field or member.
const recordCollectionPresenceExpression = (
  valueId: string, span: DslSpan = { start: 0, end: 0 }
): TypedScalarExpression => ({
  kind: "optionalMember", span, receiverSpan: span, operatorSpan: span, memberSpan: span, member: "length",
  type: { kind: "optional", valueType: { kind: "number" } },
  target: { kind: "collectionLength", collectionValueId: valueId, collectionLength: null, targetSourceOrder: -1 }
});

const collectionMatchArm = (
  label: string,
  valueId: string,
  binderId: string | undefined,
  scrutinee: TypedScalarExpression,
  runtimeBinderId: (binderId: string) => string = (binderId) => binderId
) => {
  const binder = optionalCollectionMatchBinderType(scrutinee);
  return {
    label,
    valueId,
    ...(label === "some" && binderId && binder?.kind === "scalar"
      ? { binderId: runtimeBinderId(binderId), binderType: binder.type }
      : label === "some" && binderId && binder?.kind === "collection"
        ? { collectionBinderId: runtimeBinderId(binderId) }
        : {})
  };
};

export type MaterializedPropertyBindingSource = {
  elementId: ElementId;
  parameterKey: string;
  source: ScalarValueSource;
};

export type MaterializedNumericBindingSource = {
  elementId: ElementId;
  binding: CompiledNumericBinding;
};

export type MaterializedTextTemplateSource = {
  elementId: ElementId;
  template: TextTemplateAst;
};

export type MaterializedForGroupCollectionSource = {
  iterationSourceValueId: string;
  iterationSourceOrder: number;
  iterationElementValueType: DslNonArrayValueType;
  iterationElementType?: ScalarExpressionType;
  rootOptionalGeometryArgument?: {
    valueId: string;
    geometryType: OptionalGeometryIterationSource["geometryType"];
  };
  iterationRecordProjection?: Extract<CadElement, { type: "forGroup" }>["iterationRecordProjection"];
};

type LoweredRootOptionalTextHole = {
  span: DslSpan; contentSpan: DslSpan; expression: TypedScalarExpression;
  references: ReturnType<typeof lowerExpression>["references"];
};

export type MaterializedStylePaintSite = {
  styleIdentity: string;
  key: "color" | "fill";
  read: Extract<TypedScalarExpression, { kind: "geometryProperty" | "reference" | "binary" }>;
  scalarSourceName?: string;
  fallback?: NonNullable<import("../dsl/moduleSemanticTypes").ModuleStylePaintSite["fallback"]>["color"];
};

// Collection/optional projection discovery is common to the drawing scalar
// and admitted text hole. Their consumer-specific output lowering stays separate.
function* moduleBodyRecordScalarConsumers(body: ModuleBodyStatementSemantic): Iterable<ModuleScalarExpressionSemantic> {
  for (const site of body.scalarExpressions) yield site.expression;
  for (const site of body.textTemplateHoles) {
    if (directOptionalRecordTextExpression(site.expression)) yield site.expression;
  }
}

export type ModuleScalarRuntimeCompilation = {
  diagnostics: readonly DslDiagnostic[];
  bindingAnalysis: BindingAnalysis;
  scalarProgram: ScalarProgram;
  /** Public reads in root carry phases, already lowered onto runtime execution positions. */
  rootCarryScalarInitializers: ReadonlyMap<BindingId,TypedScalarExpression>;
  controlByScopeId: ReadonlyMap<string, BindingControlMetadata>;
  scalarExecutionPositionByRuntimeElementId: ReadonlyMap<ElementId, number>;
  scalarExecutionPositionByStatementIndex: ReadonlyMap<number, number>;
  /** Read-target availability at a source-only declaration between events.
   * Distinct from the integer event/control position of the consuming statement. */
  rootValueExecutionPositionForStatementIndex: (statementIndex: number, useStatementIndex: number) => number;
  scalarExecutionPositionByBindingId: ReadonlyMap<BindingId, number>;
  /** Direct runtime call owner of the actual lowered binding, including
   * parameters and frame-local binders. Forwarded caller bindings retain
   * their own owner; a reference does not make a second owned slot. */
  moduleBindingOwnerById: ReadonlyMap<BindingId, ElementId>;
  materializedPropertyBindings: readonly MaterializedPropertyBindingSource[];
  materializedNumericBindings: readonly MaterializedNumericBindingSource[];
  materializedTransformationNumericBindings: readonly CompiledTransformationNumericBinding[];
  materializedTextTemplates: readonly MaterializedTextTemplateSource[];
  materializedStylePaintSites: readonly MaterializedStylePaintSite[];
  rootOptionalTextHolesByStatementIndex: ReadonlyMap<number, readonly LoweredRootOptionalTextHole[]>;
  moduleLocalOptionalRecordIterations: readonly ModuleLocalOptionalRecordIteration[];
  moduleRecordIterationAuthority: readonly ModuleRecordIterationAuthority[];
  moduleRequiredRecordCallerAuthority: readonly ModuleRequiredRecordCallerAuthority[];
  moduleOptionalRecordCallerAuthority: readonly ModuleOptionalRecordCallerAuthority[];
  materializedForGroupCollectionSourcesByElementId: ReadonlyMap<ElementId, MaterializedForGroupCollectionSource>;
  materializedConditionalGroupConditions: readonly { elementId: ElementId; expression: TypedScalarExpression }[];
  conditionalOwnerStatementIdByElementId: ReadonlyMap<ElementId, string>;
  forGroupMutationOwnerByElementId: ReadonlyMap<ElementId, Extract<BindingControlOwner, { kind: "forGroup" }> & { elementId: ElementId }>;
  geometryValueProgram: GeometryValueProgram;
  geometryCarryOperandPrograms: ReadonlyMap<string, GeometryValueProgramNode>;
  geometryCarryPointCollectionTargets: ReadonlyMap<string, ScalarExpressionResolvedGeometryTarget>;
  geometryInputTargetsByRuntimeElementId: ReadonlyMap<ElementId, ReadonlyMap<string, GeometryInputTarget | readonly GeometryInputTarget[]>>;
  geometryInputAuthoredOccurrenceSitesByRuntimeElementId: ReadonlyMap<ElementId, ReadonlyMap<string, GeneratedOccurrenceAuthoredInputSite>>;
  /** Selected-only public export lowering. No unused public operand is
   * lowered or evaluated during ordinary compilation. */
  lowerSelectedGeneratedExportInput: (source:RuntimeGeometryInputTarget,statementIndex:number)=>{target:Extract<GeometryInputTarget,{kind:"forGroupOccurrence"}>;sourceOrder:number}|null;
  parameterOccurrenceRequests: readonly ModuleParameterOccurrenceRequest[];
  geometryCollectionNodesByValueId: ReadonlyMap<string, GeometryInputCollectionNode>;
  immutableForGroups: ReadonlyMap<string, ImmutableForGroupPlan>;
};

type BindingInfo = {
  id: BindingId;
  declarationVersionId: string;
  name: string;
  type: import("./types").ScalarExpressionType;
  bindingKind: "const";
  scopeId: string;
  sourceScopeId: string;
  contextKey: string;
  statementId: string;
  statementIndex: number;
  eventOrder?: number;
};

type InstanceContext = {
  key: string;
  path: readonly string[];
  instance: ModuleInstanceSemantic;
  instanceDocumentId?: import("../document/multiDocumentPrimitives").DocumentId;
  definitionDocumentId?: import("../document/multiDocumentPrimitives").DocumentId;
  definition: ModuleDefinitionSemantic;
  parentKey: string | null;
  scopeId: string;
  bodyScopeId: string;
  parameters: ReadonlyMap<number, BindingInfo>;
  locals: ReadonlyMap<string, BindingInfo>;
  iterations: ReadonlyMap<string, BindingInfo>;
  carries: ReadonlyMap<BindingId, BindingInfo>;
  recordValues: ReadonlyMap<string, ReadonlyMap<number, { id: BindingId }>>;
  recordValueFieldBindingsByPath: ReadonlyMap<string, ReadonlyMap<string, { id: BindingId }>>;
  recordParameters: ReadonlyMap<number, ReadonlyMap<number, { id: BindingId }>>;
  recordParameterFieldBindingsByPath: ReadonlyMap<number, ReadonlyMap<string, { id: BindingId }>>;
};

const recordFieldPathKey = (path: readonly RecordFieldIdentity[]) => JSON.stringify(
  path.map((field) => [field.recordStatementId, field.fieldIndex])
);



type RuntimeEvent =
  | { kind: "binding"; bindingId: BindingId }
  | { kind: "element"; elementId: ElementId };

const scalarTypeOf = (type: ModuleDefinitionSemantic["parameters"][number]["type"]): ScalarType | null =>
  type && (type.kind === "number" || type.kind === "string" || type.kind === "boolean" || type.kind === "choice")
    ? type
    : null;

const pathKey = (path: readonly string[]) => encodeIdentityTuple(["instance", ...path]);
export const moduleCollectionValueIdFor = (path: readonly string[], valueId: string) =>
  `module-collection:${encodeIdentityTuple([...path, valueId])}`;

type CollectionLengthLookupTarget = Extract<ModuleGeometryPropertySourceTarget, {kind:"collectionValueLength"|"collectionParameterLength"|"deferredModuleCollectionExportLength"}> & {
  /** Maximum possible selected branch length, never a runtime cardinality. */
  selectionUpperBound?: true;
};
const fieldIndexSelectionLength = (
  record: Extract<ModuleRecordSourceTarget, { kind: "recordCollectionIndex" }>,
  lookup?: (target: CollectionLengthLookupTarget) => number | undefined
): number | null => {
  const target = record.collectionTarget;
  const length = record.collectionLength ?? record.members?.length ?? (
    target.kind === "collectionParameter" ? lookup?.({ ...target, kind: "collectionParameterLength",selectionUpperBound:true }) :
    target.kind === "collectionValue" ? lookup?.({ ...target, kind: "collectionValueLength", valueId: record.collectionValueId, length: null,selectionUpperBound:true }) :
    target.kind === "deferredModuleCollectionExport" ? lookup?.({ ...target, kind: "deferredModuleCollectionExportLength",selectionUpperBound:true }) : null
  );
  return length != null && Number.isSafeInteger(length) && length >= 0 && length <= MAX_COLLECTION_SELECTION_CANDIDATES
    ? length : null;
};

const moduleRecordParameterCollectionValueIdFor = (
  path: readonly string[],
  definitionStatementId: string,
  parameterIndex: number
) => `module-record-parameter:${encodeIdentityTuple([...path, definitionStatementId, String(parameterIndex)])}`;

type ForeignSourceScalars = {
  documentId: import("../document/multiDocumentPrimitives").DocumentId;
  analysis: TypedDeclarationAnalysis;
  program: ScalarProgram;
  bindingIdByLocalId: ReadonlyMap<BindingId, BindingId>;
  sourceNamespace: SourceLexicalNamespaceIndex;
};

const foreignDocumentBindingId = (documentId: string, bindingId: BindingId) =>
  `module-document-binding:${encodeIdentityTuple([documentId, bindingId])}`;

const remapTypedExpressionBindingIds = (
  expression: TypedScalarExpression,
  bindingIdByLocalId: ReadonlyMap<BindingId, BindingId>
): TypedScalarExpression => {
    const remap = (child: TypedScalarExpression) => remapTypedExpressionBindingIds(child, bindingIdByLocalId);
    switch (expression.kind) {
    case "reference":
      return { ...expression, bindingId: expression.bindingId ? bindingIdByLocalId.get(expression.bindingId) ?? null : null };
    case "geometryProperty":
      return {
        ...expression,
        ...(expression.forGroupOccurrenceIndex
          ? { forGroupOccurrenceIndex: remap(expression.forGroupOccurrenceIndex) }
          : {})
      };
    case "optionalMember":
      return {
        ...expression,
        target: expression.target?.kind === "geometryPresence"
          ? { ...expression.target, target: (expression.target.target.kind === "forGroupOccurrence" ||
              expression.target.target.kind === "geometryCollectionIndex") && expression.target.target.index
            ? { ...expression.target.target, index: remap(expression.target.target.index) } : expression.target.target }
          : expression.target?.kind === "geometryProperty"
          ? {
              ...expression.target,
              receiver: expression.target.receiver.kind === "geometryValue"
                ? {
                    ...expression.target.receiver,
                    target: expression.target.receiver.target.kind === "forGroupOccurrence" && expression.target.receiver.target.index
                      ? { ...expression.target.receiver.target, index: remap(expression.target.receiver.target.index) }
                      : expression.target.receiver.target
                  }
                : expression.target.receiver
            }
          : expression.target
      };
    case "unary": return { ...expression, operand: remap(expression.operand) };
    case "binary": return {
      ...expression,
      left: remap(expression.left),
      right: remap(expression.right)
    };
    case "group": return { ...expression, expression: remap(expression.expression) };
    case "valueIf": return {
      ...expression,
      condition: remap(expression.condition),
      thenBranch: remap(expression.thenBranch),
      elseBranch: remap(expression.elseBranch)
    };
    case "valueMatch": return {
      ...expression,
      scrutinee: remap(expression.scrutinee),
      arms: expression.arms.map(arm => ({
        ...arm,
        // The typechecker owns the lexical match binder. It is local only
        // to this arm, not a foreign/document/receiver binding to remap.
        expression: arm.binderId
          ? remapTypedExpressionBindingIds(arm.expression, new Map([...bindingIdByLocalId, [arm.binderId, arm.binderId]]))
          : remap(arm.expression)
      }))
    };
    case "collectionIndex": return { ...expression, index: remap(expression.index), ...(expression.collectionSelection ? { collectionSelection: mapCollectionSelection(expression.collectionSelection, remap) } : {}) };
    case "call": return {
      ...expression,
      args: expression.args.map((argument) => argument.kind === "scalar"
        ? { ...argument, expression: remap(argument.expression) }
        : argument)
    };
    default: return expression;
  }
};

const remapTypedExpressionCollectionValueIds = (
  expression: TypedScalarExpression,
  collectionValueIdFor: (valueId: string) => string
): TypedScalarExpression => {
  switch (expression.kind) {
    case "collectionIndex":
      return {
        ...expression,
        collectionValueId: expression.collectionValueId
          ? collectionValueIdFor(expression.collectionValueId)
          : expression.collectionValueId,
        index: remapTypedExpressionCollectionValueIds(expression.index, collectionValueIdFor),
        ...(expression.collectionSelection ? { collectionSelection: mapCollectionSelection(expression.collectionSelection, index => remapTypedExpressionCollectionValueIds(index, collectionValueIdFor), collectionValueIdFor) } : {})
      };
    case "geometryProperty":
      return {
        ...expression,
        ...(expression.collectionValueId
          ? { collectionValueId: collectionValueIdFor(expression.collectionValueId) }
          : {}),
        ...(expression.forGroupOccurrenceIndex
          ? { forGroupOccurrenceIndex: remapTypedExpressionCollectionValueIds(expression.forGroupOccurrenceIndex, collectionValueIdFor) }
          : {})
      };
    case "optionalMember":
      return {
        ...expression,
        target: expression.target?.kind === "recordField"
          ? { ...expression.target, collectionValueId: collectionValueIdFor(expression.target.collectionValueId) }
          : expression.target?.kind === "collectionLength"
            ? { ...expression.target, collectionValueId: collectionValueIdFor(expression.target.collectionValueId) }
            : expression.target?.kind === "geometryPresence"
              ? { ...expression.target, target: expression.target.target.kind === "geometryCollectionIndex"
                ? { ...expression.target.target, collectionValueId: collectionValueIdFor(expression.target.target.collectionValueId),
                    index: expression.target.target.index ? remapTypedExpressionCollectionValueIds(expression.target.target.index, collectionValueIdFor) : null }
                : expression.target.target.kind === "forGroupOccurrence" && expression.target.target.index
                  ? { ...expression.target.target, index: remapTypedExpressionCollectionValueIds(expression.target.target.index, collectionValueIdFor) }
                  : expression.target.target }
            : expression.target?.kind === "geometryProperty"
              ? {
                  ...expression.target,
                  reference: expression.target.reference.kind === "collection"
                    ? { ...expression.target.reference, collectionValueId: collectionValueIdFor(expression.target.reference.collectionValueId) }
                    : expression.target.reference,
                  receiver: expression.target.receiver.kind === "collection"
                    ? { ...expression.target.receiver, collectionValueId: collectionValueIdFor(expression.target.receiver.collectionValueId) }
                    : expression.target.receiver
                }
              : expression.target
      };
    case "unary": return {
      ...expression,
      operand: remapTypedExpressionCollectionValueIds(expression.operand, collectionValueIdFor)
    };
    case "binary": return {
      ...expression,
      left: remapTypedExpressionCollectionValueIds(expression.left, collectionValueIdFor),
      right: remapTypedExpressionCollectionValueIds(expression.right, collectionValueIdFor)
    };
    case "group": return {
      ...expression,
      expression: remapTypedExpressionCollectionValueIds(expression.expression, collectionValueIdFor)
    };
    case "valueIf": return {
      ...expression,
      condition: remapTypedExpressionCollectionValueIds(expression.condition, collectionValueIdFor),
      thenBranch: remapTypedExpressionCollectionValueIds(expression.thenBranch, collectionValueIdFor),
      elseBranch: remapTypedExpressionCollectionValueIds(expression.elseBranch, collectionValueIdFor)
    };
    case "valueMatch": return {
      ...expression,
      scrutinee: remapTypedExpressionCollectionValueIds(expression.scrutinee, collectionValueIdFor),
      arms: expression.arms.map((arm) => ({
        ...arm,
        expression: remapTypedExpressionCollectionValueIds(arm.expression, collectionValueIdFor)
      }))
    };
    case "call": return {
      ...expression,
      args: expression.args.map((argument) => argument.kind === "scalar"
        ? { ...argument, expression: remapTypedExpressionCollectionValueIds(argument.expression, collectionValueIdFor) }
        : argument)
    };
    default: return expression;
  }
};

const collectionValueIdContainsImmutableCarry = (valueId: string): boolean => {
  if (valueId.startsWith("carry-collection:")) return true;
  const prefix = valueId.startsWith("record-field-collection:")
    ? "record-field-collection:"
    : valueId.startsWith("record-field-contents:")
      ? "record-field-contents:"
      : valueId.startsWith("record-value:")
        ? "record-value:"
        : null;
  if (!prefix) return false;
  try {
    const visit = (value: unknown): boolean => Array.isArray(value)
      ? value.some(visit)
      : typeof value === "string"
        ? collectionValueIdContainsImmutableCarry(value)
        : false;
    return visit(JSON.parse(valueId.slice(prefix.length)) as unknown);
  } catch {
    return false;
  }
};

const typedExpressionContainsImmutableCarryCollection = (expression: TypedScalarExpression): boolean => {
  if (expression.kind === "collectionIndex") {
    return (expression.collectionValueId ? collectionValueIdContainsImmutableCarry(expression.collectionValueId) : false) ||
      Boolean(expression.collectionSelection && (expression.collectionSelection.candidateValueIds.some(collectionValueIdContainsImmutableCarry) ||
        typedExpressionContainsImmutableCarryCollection(expression.collectionSelection.index))) ||
      typedExpressionContainsImmutableCarryCollection(expression.index);
  }
  if (expression.kind === "binary") {
    return typedExpressionContainsImmutableCarryCollection(expression.left) ||
      typedExpressionContainsImmutableCarryCollection(expression.right);
  }
  if (expression.kind === "unary") return typedExpressionContainsImmutableCarryCollection(expression.operand);
  if (expression.kind === "group") return typedExpressionContainsImmutableCarryCollection(expression.expression);
  if (expression.kind === "valueIf") {
    return typedExpressionContainsImmutableCarryCollection(expression.condition) ||
      typedExpressionContainsImmutableCarryCollection(expression.thenBranch) ||
      (expression.elseBranch ? typedExpressionContainsImmutableCarryCollection(expression.elseBranch) : false);
  }
  if (expression.kind === "valueMatch") {
    return typedExpressionContainsImmutableCarryCollection(expression.scrutinee) ||
      expression.arms.some((arm) => typedExpressionContainsImmutableCarryCollection(arm.expression));
  }
  if (expression.kind === "call") {
    return expression.args.some((argument) => argument.kind === "scalar" && typedExpressionContainsImmutableCarryCollection(argument.expression));
  }
  return false;
};

const typedExpressionContainsImmutableCarryProperty = (
  expression: TypedScalarExpression,
  statementIndex: number,
  sourceNamespace: SourceLexicalNamespaceIndex | undefined
): boolean => {
  if (expression.kind === "geometryProperty") {
    return sourceNamespace?.allDeclarations.some((declaration) =>
      declaration.kind === "carry" && declaration.name === expression.elementName && declaration.statementIndex <= statementIndex
    ) === true;
  }
  if (expression.kind === "binary") {
    return typedExpressionContainsImmutableCarryProperty(expression.left, statementIndex, sourceNamespace) ||
      typedExpressionContainsImmutableCarryProperty(expression.right, statementIndex, sourceNamespace);
  }
  if (expression.kind === "unary") return typedExpressionContainsImmutableCarryProperty(expression.operand, statementIndex, sourceNamespace);
  if (expression.kind === "group") return typedExpressionContainsImmutableCarryProperty(expression.expression, statementIndex, sourceNamespace);
  if (expression.kind === "valueIf") {
    return typedExpressionContainsImmutableCarryProperty(expression.condition, statementIndex, sourceNamespace) ||
      typedExpressionContainsImmutableCarryProperty(expression.thenBranch, statementIndex, sourceNamespace) ||
      (expression.elseBranch ? typedExpressionContainsImmutableCarryProperty(expression.elseBranch, statementIndex, sourceNamespace) : false);
  }
  if (expression.kind === "valueMatch") {
    return typedExpressionContainsImmutableCarryProperty(expression.scrutinee, statementIndex, sourceNamespace) ||
      expression.arms.some((arm) => typedExpressionContainsImmutableCarryProperty(arm.expression, statementIndex, sourceNamespace));
  }
  if (expression.kind === "collectionIndex") return typedExpressionContainsImmutableCarryProperty(expression.index, statementIndex, sourceNamespace) ||
    Boolean(expression.collectionSelection && typedExpressionContainsImmutableCarryProperty(expression.collectionSelection.index, statementIndex, sourceNamespace));
  if (expression.kind === "call") return expression.args.some((argument) => argument.kind === "scalar" && typedExpressionContainsImmutableCarryProperty(argument.expression, statementIndex, sourceNamespace));
  return false;
};

const typedExpressionContainsImmutableCarryBinding = (expression: TypedScalarExpression): boolean => {
  if (expression.kind === "reference") return expression.bindingId?.includes(":carry:") === true;
  if (expression.kind === "geometryProperty") return expression.geometryCarryBindingId?.includes(":carry:") === true;
  if (expression.kind === "collectionIndex") {
    return expression.collectionValueId?.startsWith("carry-collection:") === true ||
      typedExpressionContainsImmutableCarryBinding(expression.index) || Boolean(expression.collectionSelection &&
        typedExpressionContainsImmutableCarryBinding(expression.collectionSelection.index));
  }
  if (expression.kind === "binary") return typedExpressionContainsImmutableCarryBinding(expression.left) || typedExpressionContainsImmutableCarryBinding(expression.right);
  if (expression.kind === "unary") return typedExpressionContainsImmutableCarryBinding(expression.operand);
  if (expression.kind === "group") return typedExpressionContainsImmutableCarryBinding(expression.expression);
  if (expression.kind === "valueIf") return typedExpressionContainsImmutableCarryBinding(expression.condition) || typedExpressionContainsImmutableCarryBinding(expression.thenBranch) || (expression.elseBranch ? typedExpressionContainsImmutableCarryBinding(expression.elseBranch) : false);
  if (expression.kind === "valueMatch") return typedExpressionContainsImmutableCarryBinding(expression.scrutinee) || expression.arms.some((arm) => typedExpressionContainsImmutableCarryBinding(arm.expression));
  if (expression.kind === "call") return expression.args.some((argument) => argument.kind === "scalar" && typedExpressionContainsImmutableCarryBinding(argument.expression));
  return false;
};

export const moduleScalarBindingIdFor = (
  path: readonly string[],
  definitionStatementId: string,
  localStatementId: string
) => `module-binding:${encodeIdentityTuple(["local", ...path, definitionStatementId, localStatementId])}`;

export const moduleCollectionBinderIdFor = (
  path: readonly string[],
  binderId: string
) => `module-collection-binder:${encodeIdentityTuple([...path, binderId])}`;

export const moduleRecordCollectionBinderFieldIdFor = (
  path: readonly string[],
  binderId: string,
  field: RecordFieldIdentity
) => moduleRecordCollectionBinderFieldIdForPath(path, binderId, [field]);

export const moduleRecordCollectionBinderFieldIdForPath = (
  path: readonly string[],
  binderId: string,
  fieldPath: readonly RecordFieldIdentity[]
) => `module-collection-binder-field:${encodeIdentityTuple([
  ...path,
  binderId,
  ...fieldPath.flatMap((field) => [field.recordStatementId, String(field.fieldIndex)])
])}`;

export const moduleScalarDeclarationVersionIdFor = (
  path: readonly string[],
  definitionStatementId: string,
  localStatementId: string
) => `module-declaration:${encodeIdentityTuple(["local", ...path, definitionStatementId, localStatementId])}`;

export const moduleRecordScalarBindingIdFor = (
  path: readonly string[],
  recordValueStatementId: string,
  field: RecordFieldIdentity
) => `module-record-binding:${encodeIdentityTuple(["value", ...path, recordValueStatementId, field.recordStatementId, String(field.fieldIndex)])}`;

export const moduleRecordScalarBindingIdForPath = (
  path: readonly string[],
  recordValueStatementId: string,
  fieldPath: readonly RecordFieldIdentity[]
) => fieldPath.length === 1
  ? moduleRecordScalarBindingIdFor(path, recordValueStatementId, fieldPath[0]!)
  : `module-record-binding:${encodeIdentityTuple(["value", ...path, recordValueStatementId, ...fieldPath.flatMap((field) => [field.recordStatementId, String(field.fieldIndex)])])}`;

export const moduleRecordScalarDeclarationVersionIdFor = (
  path: readonly string[],
  recordValueStatementId: string,
  field: RecordFieldIdentity
) => `module-record-declaration:${encodeIdentityTuple(["value", ...path, recordValueStatementId, field.recordStatementId, String(field.fieldIndex)])}`;

export const moduleRecordScalarDeclarationVersionIdForPath = (
  path: readonly string[],
  recordValueStatementId: string,
  fieldPath: readonly RecordFieldIdentity[]
) => fieldPath.length === 1
  ? moduleRecordScalarDeclarationVersionIdFor(path, recordValueStatementId, fieldPath[0]!)
  : `module-record-declaration:${encodeIdentityTuple(["value", ...path, recordValueStatementId, ...fieldPath.flatMap((field) => [field.recordStatementId, String(field.fieldIndex)])])}`;

export const moduleRecordParameterScalarBindingIdFor = (
  path: readonly string[],
  definitionStatementId: string,
  parameterIndex: number,
  field: RecordFieldIdentity
) => `module-record-binding:${encodeIdentityTuple(["parameter", ...path, definitionStatementId, String(parameterIndex), field.recordStatementId, String(field.fieldIndex)])}`;

export const moduleRecordParameterScalarBindingIdForPath = (
  path: readonly string[],
  definitionStatementId: string,
  parameterIndex: number,
  fieldPath: readonly RecordFieldIdentity[]
) => fieldPath.length === 1
  ? moduleRecordParameterScalarBindingIdFor(path, definitionStatementId, parameterIndex, fieldPath[0]!)
  : `module-record-binding:${encodeIdentityTuple(["parameter", ...path, definitionStatementId, String(parameterIndex), ...fieldPath.flatMap((field) => [field.recordStatementId, String(field.fieldIndex)])])}`;

export const moduleRecordParameterScalarDeclarationVersionIdFor = (
  path: readonly string[],
  definitionStatementId: string,
  parameterIndex: number,
  field: RecordFieldIdentity
) => `module-record-declaration:${encodeIdentityTuple(["parameter", ...path, definitionStatementId, String(parameterIndex), field.recordStatementId, String(field.fieldIndex)])}`;

export const moduleRecordParameterScalarDeclarationVersionIdForPath = (
  path: readonly string[],
  definitionStatementId: string,
  parameterIndex: number,
  fieldPath: readonly RecordFieldIdentity[]
) => fieldPath.length === 1
  ? moduleRecordParameterScalarDeclarationVersionIdFor(path, definitionStatementId, parameterIndex, fieldPath[0]!)
  : `module-record-declaration:${encodeIdentityTuple(["parameter", ...path, definitionStatementId, String(parameterIndex), ...fieldPath.flatMap((field) => [field.recordStatementId, String(field.fieldIndex)])])}`;

/** The field binding and its declaration version share their exact encoded
 * owner tuple. A direct publication forwards that owner, not its public slot. */
const recordFieldDeclarationVersionForBinding=(bindingId:BindingId):string|undefined=>{
  for(const [binding,version] of [
    ["module-record-binding:","module-record-declaration:"],
    ["record-field-binding:","record-field-declaration:"],
    ["record-field-binding-path:","record-field-declaration-path:"]
  ] as const){
    if(bindingId.startsWith(binding))return version+bindingId.slice(binding.length);
  }
};

const scalarFieldPathsFor = (
  definition: RecordDefinitionSemantic,
  prefix: readonly RecordFieldIdentity[] = [],
  analysis?: RecordSemanticAnalysis | null
) => scalarRecordFieldPaths(analysis, definition, prefix).map(({field,path,type}) => ({field:field.identity,path,type}));

type SemanticRecordInstanceContext = {
  path: readonly string[];
  definition: ModuleDefinitionSemantic;
  instance: ModuleInstanceSemantic;
};

const recordFieldBindingIdForSemanticTarget = ({
  target,
  field,
  fieldPath = [field],
  path,
  definition,
  instance,
  moduleSemanticAnalysis,
  sourceNamespace,
  rootRecordPlan,
  moduleRuntimeContext,
  parentContext,
  visited = new Set<string>()
}: {
  target: ModuleRecordSourceTarget;
  field: RecordFieldIdentity;
  fieldPath?: readonly RecordFieldIdentity[];
  path: readonly string[];
  definition: ModuleDefinitionSemantic;
  instance: ModuleInstanceSemantic;
  moduleSemanticAnalysis: ModuleSemanticAnalysis;
  sourceNamespace: SourceLexicalNamespaceIndex;
  rootRecordPlan: ReturnType<typeof planRecordScalarLowering> | undefined;
  moduleRuntimeContext?: ModuleRuntimeContext;
  parentContext?: SemanticRecordInstanceContext;
  visited?: Set<string>;
}): BindingId | undefined => {
  if (target.kind === "recordCollectionIndex") {
    const index = target.index.ast.kind === "numberLiteral" ? target.index.ast.value : null;
    if (index === null || !Number.isInteger(index) || index < 0) return undefined;
    const member = target.members?.[index];
    return member
      ? recordFieldBindingIdForSemanticTarget({
          target: member,
          field,
          fieldPath,
          path,
          definition,
          instance,
          moduleSemanticAnalysis,
          sourceNamespace,
          rootRecordPlan,
          moduleRuntimeContext,
          parentContext,
          visited
        })
      : undefined;
  }
  if (target.kind === "recordValueForBinder") {
    return moduleRecordCollectionBinderFieldIdForPath(path, target.binderId, fieldPath);
  }
  if(target.kind==="loopMemberRecord")return undefined;
  const visitKey = `${target.kind}:${target.kind === "recordValue" ? target.statementId : target.kind === "recordParameter" ? `${target.definitionStatementId}:${target.parameterIndex}` : `${target.instanceStatementId}:${target.exportedStatementId}`}:${field.fieldIndex}`;
  if (visited.has(visitKey)) return undefined;
  visited.add(visitKey);
  if (target.kind === "recordValue") {
    const local = definition.recordValues.find((value) => value.value.statementId === target.statementId);
    if (local) {
      if (!local.value.constructor && (local.valueExpression?.kind === "coalesce" || local.valueExpression?.kind === "match" && local.valueExpression.optionalRecordMatch || local.valueExpression?.kind === "none" || isDslOptionalValueType(local.declaredValueType))) return undefined;
      if (local.value.constructor || local.valueExpression) return moduleRecordScalarBindingIdForPath(path, target.statementId, fieldPath);
      return local.target
        ? recordFieldBindingIdForSemanticTarget({ target: local.target, field, fieldPath, path, definition, instance, moduleSemanticAnalysis, sourceNamespace, rootRecordPlan, moduleRuntimeContext, parentContext, visited })
        : undefined;
    }
    const parentLocal = parentContext?.definition.recordValues.find((value) => value.value.statementId === target.statementId);
    if (parentLocal) {
      if (parentLocal.value.constructor || parentLocal.valueExpression) return moduleRecordScalarBindingIdForPath(parentContext!.path, target.statementId, fieldPath);
      return parentLocal.target
        ? recordFieldBindingIdForSemanticTarget({
            target: parentLocal.target,
            field,
            fieldPath,
            path: parentContext!.path,
            definition: parentContext!.definition,
            instance: parentContext!.instance,
            moduleSemanticAnalysis,
            sourceNamespace,
            rootRecordPlan,
            moduleRuntimeContext,
            visited
          })
        : undefined;
    }
    const fallback = rootRecordPlan?.fieldBindingIdsByAccessPathByValueStatementId.get(target.statementId)?.get(recordFieldPathKey(fieldPath))
      ?? (path.length > 0 ? moduleRecordScalarBindingIdForPath(path, target.statementId, fieldPath) : recordScalarBindingIdForPath(target.statementId, fieldPath));
    return fallback;
  }
  if (target.kind === "recordParameter") {
    const owner = definition.statementId === target.definitionStatementId
      ? { path, definition, instance }
      : parentContext?.definition.statementId === target.definitionStatementId
        ? parentContext
        : undefined;
    if (!owner) return undefined;
    const binding = owner.instance.parameterBindings.find((candidate) => candidate.parameterIndex === target.parameterIndex);
    if (binding?.value?.kind !== "record") return undefined;
    if (binding.value.reference.target) {
      return recordFieldBindingIdForSemanticTarget({
        target: binding.value.reference.target,
        field,
        fieldPath,
        path: owner.path,
        definition: owner.definition,
        instance: owner.instance,
        moduleSemanticAnalysis,
        sourceNamespace,
        rootRecordPlan,
        moduleRuntimeContext,
        parentContext,
        visited
      });
    }
    return binding.value.reference.constructor
      ? moduleRecordParameterScalarBindingIdForPath(owner.path, target.definitionStatementId, target.parameterIndex, fieldPath)
      : undefined;
  }
  const child = moduleRuntimeContext?.instanceFor(target.instanceIdentity)
    ?? moduleSemanticAnalysis.instancesByStatementId.get(target.instanceStatementId);
  const childDefinition = child?.callee && (moduleRuntimeContext?.definitionFor(child.callee.definitionIdentity)
    ?? moduleSemanticAnalysis.definitionsByStatementId.get(child.callee.definitionStatementId));
  const childSourceNamespace = moduleRuntimeContext?.documentFor(childDefinition?.documentId)?.sourceLexicalNamespace ?? sourceNamespace;
  const childAnalysis = moduleRuntimeContext?.analysisFor(childDefinition?.documentId) ?? moduleSemanticAnalysis;
  const exported = childDefinition?.exports.find((candidate) =>
    candidate.kind === "record" && candidate.name === target.exportName && candidate.exportedStatementId === target.exportedStatementId
  );
  return child && childDefinition && exported?.kind === "record"
    ? recordFieldBindingIdForSemanticTarget({
        target: exported.backingTarget,
        field,
        fieldPath,
        path: moduleRuntimeContext
          ? moduleRuntimeContext.runtimePathForInstance(child.callerModuleDefinitionStatementId === null ? [] : path, child)
          : child.callerModuleDefinitionStatementId === null ? [child.statementId] : [...path, child.statementId],
        definition: childDefinition,
        instance: child,
        moduleSemanticAnalysis: childAnalysis,
        sourceNamespace: childSourceNamespace,
        rootRecordPlan,
        moduleRuntimeContext,
        ...(child.callerModuleDefinitionStatementId === null
          ? {}
          : { parentContext: { path, definition, instance } }),
        visited
      })
    : undefined;
};

export const moduleRecordExportFieldBindingIdFor = ({
  moduleSemanticAnalysis,
  sourceNamespace,
  instanceStatementId,
  instanceIdentity,
  exportName,
  exportedStatementId,
  field,
  fieldPath,
  moduleRuntimeContext
}: {
  moduleSemanticAnalysis: ModuleSemanticAnalysis;
  sourceNamespace: SourceLexicalNamespaceIndex;
  instanceStatementId: StatementIdentity;
  instanceIdentity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
  exportName: string;
  exportedStatementId: StatementIdentity;
  field: RecordFieldIdentity;
  fieldPath?: readonly RecordFieldIdentity[];
  moduleRuntimeContext?: ModuleRuntimeContext;
}): BindingId | undefined => {
  const instance = moduleRuntimeContext?.instanceFor(instanceIdentity)
    ?? moduleSemanticAnalysis.instancesByStatementId.get(instanceStatementId);
  const definition = instance?.callee
    ? moduleRuntimeContext?.definitionFor(instance.callee.definitionIdentity)
      ?? moduleSemanticAnalysis.definitionsByStatementId.get(instance.callee.definitionStatementId)
    : undefined;
  const exported = definition?.exports.find((candidate) =>
    candidate.kind === "record" && candidate.name === exportName && candidate.exportedStatementId === exportedStatementId
  );
  if (!instance || !definition || exported?.kind !== "record") return undefined;
  const definitionSourceNamespace = moduleRuntimeContext?.documentFor(
    definition.documentId ?? instance.callee?.definitionIdentity?.documentId
  )?.sourceLexicalNamespace ?? sourceNamespace;
  const definitionAnalysis = moduleRuntimeContext?.analysisFor(
    definition.documentId ?? instance.callee?.definitionIdentity?.documentId
  ) ?? moduleSemanticAnalysis;
  const instancePath = moduleRuntimeContext
    ? moduleRuntimeContext.runtimePathForInstance([], instance)
    : [instance.statementId];
  const rootRecordPlan = sourceNamespace.recordSemanticAnalysis
    ? planRecordScalarLowering({ analysis: sourceNamespace.recordSemanticAnalysis, sourceNamespace })
    : undefined;
  return recordFieldBindingIdForSemanticTarget({
    target: exported.backingTarget,
    field,
    fieldPath,
    path: instancePath,
    definition,
    instance,
    moduleSemanticAnalysis: definitionAnalysis,
    sourceNamespace: definitionSourceNamespace,
    rootRecordPlan,
    moduleRuntimeContext
  });
};

export const moduleScalarExportBindingSeeds = (
  moduleSemanticAnalysis: ModuleSemanticAnalysis,
  sourceNamespace: SourceLexicalNamespaceIndex,
  moduleRuntimeContext?: ModuleRuntimeContext
): readonly BindingSeed[] => {
  const seenBindingIds = new Set<BindingId>();
  return moduleSemanticAnalysis.instances
    .filter((instance) => instance.callerModuleDefinitionStatementId === null && instance.callee)
    .flatMap((instance) => {
    const definition = moduleRuntimeContext?.definitionFor(instance.callee!.definitionIdentity)
      ?? moduleSemanticAnalysis.definitionsByStatementId.get(instance.callee!.definitionStatementId);
    if (!definition) return [];
    const effectiveScopeId = sourceNamespace.scopeIndex.scopeOfStatement.get(instance.statementIndex) ?? sourceNamespace.scopeIndex.rootScopeId;
    const definitionSourceNamespace = moduleRuntimeContext?.documentFor(
      definition.documentId ?? instance.callee!.definitionIdentity?.documentId
    )?.sourceLexicalNamespace ?? sourceNamespace;
    const definitionAnalysis = moduleRuntimeContext?.analysisFor(
      definition.documentId ?? instance.callee!.definitionIdentity?.documentId
    ) ?? moduleSemanticAnalysis;
    const instancePath = moduleRuntimeContext
      ? moduleRuntimeContext.runtimePathForInstance([], instance)
      : [instance.statementId];
    const rootRecordPlan = sourceNamespace.recordSemanticAnalysis
      ? planRecordScalarLowering({ analysis: sourceNamespace.recordSemanticAnalysis, sourceNamespace })
      : undefined;
    return definition.exports.flatMap((exported) => exported.kind === "scalar"
      ? (()=>{const identity=moduleScalarExportBindingIdentityFor(instancePath,definition,exported);return identity?[{
          id: identity.bindingId,
          kind: "typed" as const,
          name: `${instance.name}::${exported.name}`,
          nameSpan: null,
          statementIndex: instance.statementIndex,
          sourceOrder: 0,
          effectiveScopeId,
          visibility: { kind: "typed" as const, scopeId: effectiveScopeId },
          mutability: exported.bindingKind,
          declaredType: exported.declaredType,
          declarationVersionId: identity.versionId,
          resolutionMode: "preResolvedOnly" as const
        }]:[];})()
      : exported.kind === "record"
        ? scalarFieldPathsFor(exported.definition, [], definitionSourceNamespace.recordSemanticAnalysis).flatMap(({ field, path: fieldPath, type: declaredType }) => {
            const id = recordFieldBindingIdForSemanticTarget({
              target: exported.backingTarget,
              field,
              fieldPath,
              path: instancePath,
              definition,
              instance,
              moduleSemanticAnalysis: definitionAnalysis,
              sourceNamespace: definitionSourceNamespace,
              rootRecordPlan,
              moduleRuntimeContext
            });
            if (!id) return [];
            const declarationVersionId=exported.sourceSlot?.directParameter
              ?recordFieldDeclarationVersionForBinding(id)
              :id.startsWith("record-field-binding:")
                ?recordScalarDeclarationVersionIdFor(exported.exportedStatementId,field)
                :moduleRecordScalarDeclarationVersionIdForPath(instancePath,exported.exportedStatementId,fieldPath);
            if(!declarationVersionId)return [];
            return [{
              id,
              kind: "typed" as const,
              name: `${instance.name}::${exported.name}.${fieldPath.map(part => definitionSourceNamespace.recordSemanticAnalysis?.definitionsByStatementId.get(part.recordStatementId)?.fields[part.fieldIndex]?.name ?? "").join(".")}`,
              nameSpan: null,
              statementIndex: instance.statementIndex,
              sourceOrder: field.fieldIndex,
              effectiveScopeId,
              visibility: { kind: "typed" as const, scopeId: effectiveScopeId },
              mutability: "const" as const,
              declaredType,
              declarationVersionId,
              resolutionMode: "preResolvedOnly" as const
            }];
          })
      : []);
    })
    .filter((seed) => {
      if (seenBindingIds.has(seed.id)) return false;
      seenBindingIds.add(seed.id);
      return true;
    });
};

export const moduleParameterScalarBindingIdFor = (path: readonly string[], definitionStatementId: string, parameterIndex: string) =>
  `module-binding:${encodeIdentityTuple(["parameter", ...path, definitionStatementId, parameterIndex])}`;

export const moduleParameterScalarDeclarationVersionIdFor = (path: readonly string[], definitionStatementId: string, parameterIndex: string) =>
  `module-declaration:${encodeIdentityTuple(["parameter", ...path, definitionStatementId, parameterIndex])}`;

export const moduleScalarExportBindingIdentityFor=(
  path:readonly string[],definition:ModuleDefinitionSemantic,exported:ResolvedModuleScalarExport
):{bindingId:BindingId;versionId:string;parameterIndex?:number}|null=>{
  if(exported.sourceSlot?.directParameter){
    const parameter=directScalarParameterForExport(definition,exported.sourceSlot);
    if(!parameter||parameter.valueType?.kind!==exported.declaredType.kind)return null;
    return {bindingId:moduleParameterScalarBindingIdFor(path,definition.statementId,String(parameter.parameterIndex)),
      versionId:moduleParameterScalarDeclarationVersionIdFor(path,definition.statementId,String(parameter.parameterIndex)),parameterIndex:parameter.parameterIndex};
  }
  return {bindingId:moduleScalarBindingIdFor(path,definition.statementId,exported.exportedStatementId),
    versionId:moduleScalarDeclarationVersionIdFor(path,definition.statementId,exported.exportedStatementId)};
};

const bindingIdFor = (kind: "parameter" | "local", context: InstanceContext, discriminator: string) =>
  kind === "local"
    ? moduleScalarBindingIdFor(context.path, context.definition.statementId, discriminator)
    : moduleParameterScalarBindingIdFor(context.path, context.definition.statementId, discriminator);

const declarationVersionIdFor = (kind: "parameter" | "local", context: InstanceContext, discriminator: string) =>
  kind === "local"
    ? moduleScalarDeclarationVersionIdFor(context.path, context.definition.statementId, discriminator)
    : moduleParameterScalarDeclarationVersionIdFor(context.path, context.definition.statementId, discriminator);

const moduleScopeIdFor = (path: readonly string[], sourceScopeId: string) =>
  `module-instance-scope:${encodeIdentityTuple([...path, sourceScopeId])}`;

export const moduleIterationIdFor = (path: readonly string[], sourceOwnerId: string) =>
  `module-iteration:${encodeIdentityTuple([...path, sourceOwnerId])}`;

type AuthoredGeometryBinder = {
  binderId: BindingId;
  statementId: string;
  statementIndex: number;
};

const isAuthoredStatementForGeometryBinder = (target: AuthoredGeometryBinder) =>
  target.binderId === `binding:iteration:${target.statementId}`;

const geometryBinderIdForContext = (target: AuthoredGeometryBinder, context?: InstanceContext): BindingId | undefined => {
  if (!context || !isAuthoredStatementForGeometryBinder(target)) return target.binderId;
  const iteration = context.iterations.get(target.statementId);
  return iteration?.statementIndex === target.statementIndex ? iteration.id : undefined;
};

const remapDocumentReference = (reference: InitializerReference, bindingsById: ReadonlyMap<BindingId, Binding>): InitializerReference => {
  if (reference.resolution.kind !== "resolved") return reference;
  const binding = bindingsById.get(reference.resolution.binding.id);
  if (!binding) throw new Error(`moduleScalarRuntime: document binding ${reference.resolution.binding.id} disappeared`);
  return { ...reference, resolution: { kind: "resolved", binding } };
};

const bindingResolutionFor = (binding: Binding | undefined, name: string, statementIndex: number): BindingResolution =>
  binding
    ? { kind: "resolved", binding }
    : { kind: "undefined", name, scopeId: "module-runtime", statementIndex };

const semanticReferencesUsedByAst = (semantic: ModuleScalarExpressionSemantic, ast = semantic.ast) => {
  const astReferences = collectScalarExpressionReferences(ast);
  const collectionBaseStarts = new Set<number>();
  const collectCollectionBases = (node: ModuleScalarExpressionSemantic["ast"]): void => {
    if (node.kind === "collectionIndex") {
      collectionBaseStarts.add(node.span.start);
      collectCollectionBases(node.index);
    } else if (node.kind === "recordFieldCollectionIndex") {
      collectionBaseStarts.add(node.span.start);
      if (node.receiver.occurrenceIndex) collectCollectionBases(node.receiver.occurrenceIndex);
      collectCollectionBases(node.index);
    } else if (node.kind === "unary") collectCollectionBases(node.operand);
    else if (node.kind === "binary") { collectCollectionBases(node.left); collectCollectionBases(node.right); }
    else if (node.kind === "group") collectCollectionBases(node.expression);
    else if (node.kind === "valueIf") {
      collectCollectionBases(node.condition);
      collectCollectionBases(node.thenBranch);
      if (node.elseBranch) collectCollectionBases(node.elseBranch);
    }
    else if (node.kind === "valueMatch") {
      collectCollectionBases(node.scrutinee);
      node.arms.forEach((arm) => collectCollectionBases(arm.expression));
    }
    else if (node.kind === "call") node.args.forEach((argument) => collectCollectionBases(argument.expression));
  };
  collectCollectionBases(ast);
  return semantic.references.filter((reference) =>
    (!collectionBaseStarts.has(reference.span.start) &&
      astReferences.some((astReference) => astReference.span.start === reference.span.start))
  );
};

/** Split a compiler-resolved field path at its one indexed collection field. */
export const indexedRecordFieldPaths = (
  target: import("../dsl/moduleSemanticTypes").ModuleRecordFieldSourceTarget
) => {
  if (target.collectionIndex === undefined || !target.collectionFieldPath) return null;
  const fieldPath = target.fieldPath ?? [target.field];
  const boundary = target.collectionFieldPath.length;
  if (boundary >= fieldPath.length) return null;
  return { contents: fieldPath.slice(0, boundary), member: fieldPath.slice(boundary) };
};

type RootNumericInputSlotTargets = {
  unindexed: (elementName: string, property: string, sourceSpanStart?:number) =>
    Extract<ModuleScalarSourceTarget, { kind: "documentBinding" }> | null;
  indexed: (node: Extract<ModuleScalarExpressionSemantic["ast"], { kind: "geometryProperty" }>) =>
    ScalarExpressionResolvedGeometryProperty | null;
};

const lowerScalarPropertyAst = (
  ast: ModuleScalarExpressionSemantic["ast"],
  semantic: ModuleScalarExpressionSemantic,
  hasBinding: (target: import("../dsl/moduleSemanticTypes").ModuleRecordFieldSourceTarget) => boolean,
  rootInputTarget: RootNumericInputSlotTargets | undefined,
  rootInputReferences: Map<number, ModuleScalarReference>,
  indexedRootInputs: Map<number, ScalarExpressionResolvedGeometryProperty>
): ModuleScalarExpressionSemantic["ast"] => {
  const scalarPropertyAt = (spanStart: number) => semantic.geometryProperties.find((property) =>
    property.span.start === spanStart && (property.target?.kind === "constructionInputScalarSlot" ||
      (property.target?.kind === "recordField" && !property.target.property))
  );
  const visit = (node: ModuleScalarExpressionSemantic["ast"]): ModuleScalarExpressionSemantic["ast"] => {
    const match=semantic.references.find(ref=>ref.optionalGeometryMatch&&ref.span.start===node.span.start&&ref.span.end===node.span.end);
    if(match)return {kind:"reference",name:match.name,nameSpan:match.nameSpan,span:match.span};
    switch (node.kind) {
      case "referenceAccess": {
        const loopMember=semantic.loopMemberReferences?.find(site=>site.span.start===node.span.start&&site.span.end===node.span.end);
        if(loopMember)return {...node,postfix:node.postfix.map(part=>part.kind==="index"?{...part,index:visit(part.index)}:part)};
        const collectionIndex = projectAuthoredCollectionIndex(node);
        if (collectionIndex) return visit(collectionIndex);
        const publicIndex = projectAuthoredPublicCollectionIndex(node);
        if (publicIndex && semantic.references.some(reference => reference.target?.kind === "deferredModuleCollectionExport" &&
          reference.authoredCollectionIndexSpan?.start === node.span.start &&
          reference.authoredCollectionIndexSpan.end === node.span.end)) return visit(publicIndex);
        const recordIndex = projectAuthoredRecordFieldCollectionIndex(node);
        if (recordIndex && semantic.references.some(reference => reference.target?.kind === "recordField" &&
          reference.span.start === recordIndex.receiver.span.start && reference.span.end === recordIndex.receiver.span.end)) {
          return visit(recordIndex);
        }
        const reference = semantic.references.find(ref => (ref.authoredMember || ref.optionalGeometryMatch) && ref.span.start === node.span.start && ref.span.end === node.span.end);
        if (reference) return { kind: "reference", name: reference.name, nameSpan: reference.nameSpan, span: reference.span };
        const input = projectAuthoredConstructionInput(node);
        // The exact root slot is owned by document construction analysis.
        // Module semantic metadata alone may not carry that slot.
        if (input && rootInputTarget && (input.occurrenceIndex
            ? rootInputTarget.indexed(input)
            : rootInputTarget.unindexed(input.elementName,input.property,input.span.start))) return visit(input);
        if (input && semantic.geometryProperties.some(property => property.resolution === "resolved" &&
          (property.target?.kind === "constructionInputScalarSlot" ||
            (property.target?.kind === "forGroupOccurrenceProperty" && property.target.numericInputParameterKey !== undefined)) &&
          property.span.start === node.span.start && property.span.end === node.span.end)) return visit(input);
        const indexed = projectAuthoredIndexedGeometryProperty(node);
        if (indexed && semantic.geometryProperties.some(property => (property.target?.kind === "geometryCollectionIndexProperty" ||
            (property.target?.kind === "forGroupOccurrenceProperty" && property.target.index !== null)) &&
          property.span.start === node.span.start && property.span.end === node.span.end)) return visit(indexed);
        const sourceProperty = semantic.geometryProperties.find(property =>
          ((property.resolution === "resolved" &&
            (property.target?.kind === "sourceGeometryProperty" || property.target?.kind === "geometryValueForBinder" ||
             (property.target?.kind === "forGroupOccurrenceProperty" && property.target.index === null))) ||
           (property.resolution === "deferred" && property.authoredModuleMember && property.target?.kind === "deferredModuleExportProperty")) &&
          property.span.start === node.span.start && property.span.end === node.span.end);
        if (sourceProperty) return {
          kind: "geometryProperty", span: sourceProperty.span, elementName: sourceProperty.geometryName,
          elementNameSpan: sourceProperty.elementNameSpan, property: sourceProperty.property,
          propertySpan: sourceProperty.propertySpan
        };
        const recordGeometry = semantic.geometryProperties.find(property => property.authoredRecordGeometry &&
          property.span.start === node.span.start && property.span.end === node.span.end);
        if (recordGeometry) return {
          kind: "geometryProperty", span: recordGeometry.span, elementName: recordGeometry.geometryName,
          elementNameSpan: recordGeometry.elementNameSpan, property: recordGeometry.property,
          propertySpan: recordGeometry.propertySpan
        };
        const ordinary = projectAuthoredPublicRecordCollectionField(node)?.field ?? projectAuthoredOrdinaryMember(node);
        const proof = semantic.geometryProperties.find(property => property.authoredOrdinaryMember &&
          property.span.start === node.span.start && property.span.end === node.span.end);
        return ordinary && proof ? visit({ ...ordinary, elementName: proof.geometryName, elementNameSpan: proof.elementNameSpan,
          property: proof.property, propertySpan: proof.propertySpan }) : node;
      }
      case "geometryProperty": {
        // Keep the exact source binding chosen by the document compiler
        // alongside any Module properties or builtins in the same expression.
        const rootTarget = !node.occurrenceIndex && node.property.startsWith("input.")
          ? rootInputTarget?.unindexed(node.elementName,node.property,node.span.start)
          : null;
        if (rootTarget) {
          const nameSpan = { start: node.elementNameSpan.start, end: node.propertySpan.end };
          const name = `${node.elementName}.${node.property}`;
          rootInputReferences.set(node.span.start, { name, nameSpan, span: node.span, target: rootTarget, resolution: "resolved" });
          return { kind: "reference", span: node.span, nameSpan, name };
        }
        if (node.occurrenceIndex && node.property.startsWith("input.")) {
          const indexed = rootInputTarget?.indexed(node);
          if (indexed) {
            indexedRootInputs.set(node.span.start, indexed);
            return { ...node, occurrenceIndex: visit(node.occurrenceIndex) };
          }
        }
        const property = scalarPropertyAt(node.span.start);
        if (!property) return node.occurrenceIndex ? { ...node, occurrenceIndex: visit(node.occurrenceIndex) } : node;
        const target = property.target;
        if(target?.kind==="recordField"&&target.property&&isDslGeometryValueType(target.valueType))return node;
        // Whole-record field reads use the existing scalar collection-index
        // transport. This lets a non-optional record produced by `??` expose
        // its scalar fields without widening ScalarExpressionType with a
        // second non-scalar optional model.
        if (
          target?.kind === "recordField" &&
          ((target.record.kind === "recordValue" && (target.record.valueExpressionKind === "coalesce" || target.record.valueExpressionKind === "match" || !hasBinding(target))) || ((target.record.kind === "deferredModuleRecordExport" || target.record.kind === "recordParameter" || target.record.kind === "recordValueForBinder") && !hasBinding(target))) &&
          target.collectionIndex === undefined
        ) {
          return {
            kind: "collectionIndex",
            span: node.span,
            nameSpan: { start: node.elementNameSpan.start, end: node.propertySpan.end },
            name: node.elementName,
            index: { kind: "numberLiteral", span: node.span, value: 0 }
          };
        }
        if (target?.kind === "recordField" && target.record.kind === "recordCollectionIndex" && "valueType" in target.record.collectionTarget && target.record.collectionTarget.valueType?.kind === "array" && isDslOptionalValueType(target.record.collectionTarget.valueType.elementType)) {
          return { kind: "collectionIndex", span: node.span, nameSpan: { start: node.elementNameSpan.start, end: node.propertySpan.end }, name: node.elementName, index: { kind: "numberLiteral", span: node.span, value: 0 } };
        }
        if (target?.kind === "recordField" && target.record.kind === "recordCollectionIndex" && (!target.record.members || !hasBinding(target))) {
          return {
            kind: "collectionIndex",
            span: node.span,
            nameSpan: { start: node.elementNameSpan.start, end: node.propertySpan.end },
            name: node.elementName,
            index: node.occurrenceIndex ?? target.record.index.ast
          };
        }
        if (
          target?.kind === "recordField" &&
          target.collectionIndex !== undefined &&
          (target.record.kind === "recordValue" ||
            target.record.kind === "recordParameter" ||
            target.record.kind === "deferredModuleRecordExport")
        ) {
          if (indexedRecordFieldPaths(target)) {
            return {
              kind: "collectionIndex",
              span: node.span,
              nameSpan: { start: node.elementNameSpan.start, end: node.propertySpan.end },
              name: node.elementName,
              index: { kind: "numberLiteral", span: node.span, value: target.collectionIndex }
            };
          }
          const indexedProperty = /^(.*)\[(\d+)\]$/.exec(node.property);
          if (indexedProperty) {
            const fieldPathName = indexedProperty[1]!;
            const indexSpan = {
              start: node.propertySpan.start + fieldPathName.length + 1,
              end: node.propertySpan.end - 1
            };
            return {
              kind: "collectionIndex",
              span: node.span,
              nameSpan: { start: node.elementNameSpan.start, end: indexSpan.start - 1 },
              name: `${node.elementName}.${fieldPathName}`,
              index: { kind: "numberLiteral", span: indexSpan, value: target.collectionIndex }
            };
          }
        }
        return {
          kind: "reference",
          span: node.span,
          nameSpan: { start: node.elementNameSpan.start, end: node.propertySpan.end },
          name: `${node.elementName}.${node.property}`
        };
      }
      case "collectionIndex": return { ...node, index: visit(node.index) };
      case "recordFieldCollectionIndex": return {
        ...node,
        receiver: {
          ...node.receiver,
          ...(node.receiver.occurrenceIndex
            ? { occurrenceIndex: visit(node.receiver.occurrenceIndex) }
            : {})
        },
        index: visit(node.index)
      };
      case "unary": return { ...node, operand: visit(node.operand) };
      case "binary": return { ...node, left: visit(node.left), right: visit(node.right) };
      case "group": return { ...node, expression: visit(node.expression) };
      case "valueIf": return {
        ...node,
        condition: visit(node.condition),
        thenBranch: visit(node.thenBranch),
        elseBranch: node.elseBranch ? visit(node.elseBranch) : null
      };
      case "valueMatch": return {
        ...node,
        scrutinee: visit(node.scrutinee),
        arms: node.arms.map((arm) => ({ ...arm, expression: visit(arm.expression) }))
      };
      case "call": {
        const name = node.name === "nameOf" ? semantic.staticNames?.find(candidate =>
          candidate.callSpan.start === node.span.start && candidate.callSpan.end === node.span.end) : undefined;
        return name ? { kind: "stringLiteral", span: node.span, value: name.value }
          : { ...node, args: node.args.map((argument) => ({ ...argument, expression: visit(argument.expression) })) };
      }
      default: return node;
    }
  };
  return visit(ast);
};

const typecheckGeometryTargetFor = (
  occurrence: ModuleGeometryBuiltinArgumentSemantic
): ScalarExpressionResolvedGeometryTarget | null => {
  if (!occurrence.reference.target || (occurrence.reference.resolution !== "resolved" && occurrence.reference.resolution !== "deferred")) return null;
  const unwrapped = unwrapModuleGeometrySourceTarget(occurrence.reference.target);
  const target = unwrapped.target;
  const pointKey = unwrapped.pointKey;
  const geometryType = occurrence.endpointKey ? "path" : occurrence.expectedGeometryType;
  if (
    target.kind === "collectionIndex" &&
    isModuleGeometryInterfaceAssignable(target.elementInterfaceType, geometryType) &&
    (target.index.ast.kind === "numberLiteral"
      ? Number.isInteger(target.index.ast.value) &&
        target.index.ast.value >= 0 &&
        (target.collectionLength === null || target.index.ast.value < target.collectionLength)
      : target.index.type?.kind === "number")
  ) {
    return {
      kind: "geometryCollectionIndex",
      statementId: target.collectionValueId,
      statementIndex: target.targetSourceOrder,
      geometryType,
      collectionValueId: target.collectionValueId,
      collectionLength: target.collectionLength,
      targetSourceOrder: target.targetSourceOrder,
      index: null,
      ...(target.stagePath ? { stagePath: target.stagePath } : {})
    };
  }
  if (target.kind === "geometryCarry") {
    return {
      kind: "geometryCarry",
      bindingId: target.bindingId,
      statementId: target.statementId,
      statementIndex: target.statementIndex,
      geometryType,
      ...(pointKey ? { pointKey } : {})
    };
  }
  if (target.kind === "parameter" || target.kind === "instanceViewMember") {
    return {
      statementId: target.definitionStatementId,
      statementIndex: -1,
      geometryType,
      ...(pointKey ? { pointKey } : {})
    };
  }
  if (target.kind === "sourceGeometry") {
    return {
      statementId: target.statementId,
      statementIndex: target.statementIndex,
      geometryType,
      ...(pointKey ? { pointKey } : {})
    };
  }
  if (target.kind === "geometryValue") {
    return {
      kind: "geometryValue",
      occurrence: { sourceStatementId: target.statementId, instancePath: [] },
      statementId: target.statementId,
      statementIndex: target.statementIndex,
      geometryType,
      ...(pointKey ? { pointKey } : {})
    };
  }
  if (target.kind === "geometryValueForBinder") {
    return {
      kind: "geometryValueForBinder",
      binderId: target.binderId,
      statementId: target.statementId,
      statementIndex: -1,
      geometryType,
      ...(pointKey ? { pointKey } : {})
    };
  }
  if (target.kind === "forGroupOccurrence") {
    return {
      kind: "forGroupOccurrence",
      templateElementId: target.statementId,
      statementId: target.statementId,
      statementIndex: target.statementIndex,
      targetSourceOrder: target.statementIndex,
      index: null,
      geometryType,
      ...(pointKey ? { pointKey } : {})
    };
  }
  if (target.kind === "recordFieldValue") {
    if (target.record.kind === "recordValue") {
      return {
        statementId: target.record.statementId,
        statementIndex: target.record.statementIndex,
        geometryType: occurrence.endpointKey
          ? "path"
          : pointKey && geometryType === "point" ? "point"
          : isDslGeometryValueType(target.valueType)
          ? target.valueType.kind
          : geometryType,
        ...(pointKey ? { pointKey } : {})
      };
    }
    if (target.record.kind === "recordParameter") {
      return {
        statementId: target.record.definitionStatementId,
        statementIndex: -1,
        geometryType: isModuleRecordPathAliasEndpoint(occurrence.reference, target, pointKey, geometryType)
          ? "point"
          : occurrence.endpointKey ? "path"
            : isDslGeometryValueType(target.valueType) ? target.valueType.kind : geometryType,
        ...(pointKey ? { pointKey } : {})
      };
    }
    if (target.record.kind === "recordCollectionIndex") {
      return {
        statementId: target.record.collectionValueId,
        statementIndex: target.record.targetSourceOrder,
        geometryType: occurrence.endpointKey
          ? "path"
          : pointKey && geometryType === "point" ? "point"
          : isDslGeometryValueType(target.valueType)
          ? target.valueType.kind
          : geometryType,
        ...(pointKey ? { pointKey } : {})
      };
    }
    if (target.record.kind === "recordValueForBinder") {
      return {
        statementId: target.record.statementId,
        statementIndex: target.record.statementIndex,
        geometryType: occurrence.endpointKey
          ? "path"
          : isDslGeometryValueType(target.valueType)
          ? target.valueType.kind
          : geometryType,
        ...(pointKey ? { pointKey } : {})
      };
    }
    if(target.record.kind==="loopMemberRecord")return null;
    return {
      statementId: target.record.instanceStatementId,
      statementIndex: target.record.instanceStatementIndex,
      geometryType: occurrence.endpointKey
        ? "path"
        : isDslGeometryValueType(target.valueType)
        ? target.valueType.kind
        : geometryType,
      ...(pointKey ? { pointKey } : {})
    };
  }
  if (target.kind === "collectionIndex") return null;
  if (target.kind === "constructionInput") {
    return {
      statementId: target.ownerStatementId,
      statementIndex: target.ownerStatementIndex,
      geometryType: occurrence.endpointKey ? "path" : target.interfaceType,
      ...(pointKey ? { pointKey } : {})
    };
  }
  if (target.kind !== "deferredModuleExport") return null;
  return {
    statementId: target.instanceStatementId,
    statementIndex: target.instanceStatementIndex,
    geometryType,
    ...(pointKey ? { pointKey } : {})
  };
};

type ResolvedGeometryOperandRequest = ModuleGeometryBuiltinArgumentSemantic | {
  kind: "geometryMatch";
  reference: import("../dsl/moduleSemanticTypes").ModuleGeometryReferenceSemantic;
  expectedGeometryType: ModuleGeometryInterfaceType;
  span: { start: number; end: number };
  endpointKey?: never;
};
export const lowerExpression = (
  semantic: ModuleScalarExpressionSemantic,
  bindingForTarget: (target: ModuleScalarSourceTarget, name: string, statementIndex: number) => Binding | undefined,
  catalogBindings: ReadonlyMap<BindingId, Binding>,
  geometryPropertyForTarget?: (target: ModuleGeometryPropertySourceTarget) => ModuleGeometryPropertyRuntimeTarget | undefined,
  collectionLengthForTarget?: (target: CollectionLengthLookupTarget) => number | undefined,
  geometryBuiltinForTarget?: (occurrence: ResolvedGeometryOperandRequest) => ScalarExpressionResolvedGeometryTarget | undefined,
  collectionValueIdFor: (valueId: string) => string = (valueId: string) => valueId,
  collectionSourceOrderFor: (sourceOrder: number) => number = (sourceOrder: number) => sourceOrder,
  recordParameterCollectionForTarget?: (
    target: import("../dsl/moduleSemanticTypes").ModuleRecordFieldSourceTarget
  ) => { collectionValueId: string; targetSourceOrder: number } | undefined,
  rootInputTarget?: RootNumericInputSlotTargets,
  capturedMatchBinderIds: ReadonlyMap<BindingId, BindingId> = new Map(),
  absentOptionalGeometryParameter?: (target: { definitionStatementId:string;parameterIndex:number }) => boolean,
  scalarSourceName?: (bindingId: BindingId) => string | null | undefined,
  optionalRecordIteration?: {
    ownerId: ElementId;
    resolveAliasField: (target: import("../dsl/moduleSemanticTypes").ModuleRecordFieldSourceTarget) => Binding | undefined;
  },
  capturedScalarGeometryAliases: ReadonlyMap<BindingId,ScalarExpressionResolvedGeometryTarget> = new Map(),
  loopMemberRuntimeFor?: (source: import("../dsl/moduleSemanticTypes").LoopMemberSourceTarget) => import("../dsl/moduleSemanticTypes").LoopMemberRuntimeTarget | undefined
): { expression: TypedScalarExpression; references: InitializerReference[]; hasRootNumericInputSlot?: true;
  unavailableAuthoredGuards?: readonly { start: number; end: number }[];
  unavailableAuthoredProperties?: readonly { start: number; end: number }[];
  unavailableSourceNames?: readonly { start: number; end: number }[] } => {
  const rootInputReferences = new Map<number, ModuleScalarReference>();
  const indexedRootInputs = new Map<number, ScalarExpressionResolvedGeometryProperty>();
  const runtimeAst = lowerScalarPropertyAst(
    semantic.ast, semantic, target => Boolean(bindingForTarget(target, "", target.record.kind === "recordValue" ? target.record.statementIndex : -1)),
    rootInputTarget, rootInputReferences, indexedRootInputs
  );
  const references = semanticReferencesUsedByAst(rootInputReferences.size
    ? { ...semantic, references: [...rootInputReferences.values(), ...semantic.references.filter(reference => {
      const replacement=rootInputReferences.get(reference.span.start);
      return !replacement || replacement.span.end!==reference.span.end;
    })] }
    : semantic, runtimeAst);
  const typecheckResolutions: (BindingResolution | ScalarExpressionResolvedReference)[] = [];
  const recordFieldSelections = new Map<number, readonly string[]>();
  const checkedRecordFieldSelectors = new Map<number, TypedScalarExpression>();
  // Collection-index base references are intentionally omitted from the
  // ordinary runtime dependency list, but their semantic metadata is still
  // needed to construct the typed collection-index node.
  const semanticReferenceFor = (spanStart: number) => rootInputReferences.get(spanStart) ?? semantic.references.find((reference) => reference.span.start === spanStart);
  const geometryBuiltinFor = (spanStart: number) => semantic.geometryBuiltinArguments.find((occurrence) => occurrence.span.start === spanStart);
  const geometryBuiltinArgumentTargets = new Map<number, ScalarExpressionResolvedGeometryTarget | null>(
    semantic.geometryBuiltinArguments.map((occurrence) => [occurrence.span.start, typecheckGeometryTargetFor(occurrence)])
  );
  const geometryEndpointArgumentTargets = new Map<number, {
    endpointKey: "start" | "end";
    target: ScalarExpressionResolvedGeometryTarget | null;
  }>(semantic.geometryBuiltinArguments.flatMap((occurrence) => occurrence.endpointKey
    ? [[occurrence.span.start, {
        endpointKey: occurrence.endpointKey,
        target: typecheckGeometryTargetFor(occurrence)
      }] as const]
    : []));
  const geometryPropertyReferences = new Map<number, ScalarExpressionResolvedGeometryProperty | null>(indexedRootInputs);
  const geometryCollectionPropertyReferenceFor = (
    target: Extract<ModuleGeometryPropertySourceTarget, { kind: "geometryCollectionIndexProperty" }>,
    type: ScalarExpressionType
  ): Extract<ScalarExpressionResolvedGeometryProperty, { kind: "geometryCollectionIndex" }> => {
    const collectionValueId = collectionValueIdFor(target.collectionValueId);
    const targetSourceOrder = target.targetSourceOrder >= 0
      ? collectionSourceOrderFor(target.targetSourceOrder)
      : target.targetSourceOrder;
    return {
      kind: "geometryCollectionIndex",
      target: {
        kind: "geometryCollectionIndex",
        statementId: collectionValueId,
        statementIndex: targetSourceOrder,
        geometryType: target.elementInterfaceType === "point" ? "point" : "path",
        collectionValueId,
        collectionLength: target.collectionLength,
        targetSourceOrder,
        index: null,
        ...(target.stagePath ? { stagePath: target.stagePath } : {})
      },
      targetSourceOrder,
      declaredMemberGeometryType: target.elementInterfaceType,
      property: target.property,
      ...(target.pointKey ? { pointKey: target.pointKey } : {}),
      type
    };
  };
  const recordCollectionTargetFor = (target: import("../dsl/moduleSemanticTypes").ModuleRecordFieldSourceTarget) => {
    const fieldPath = target.fieldPath ?? [target.field];
    if (target.record.kind === "recordValue") {
      return {
        collectionValueId: collectionValueIdFor(recordValueCollectionIdFor([], target.record.statementId)),
        collectionLength: 1,
        targetSourceOrder: collectionSourceOrderFor(target.record.statementIndex),
        fieldPath
      };
    }
    if (target.record.kind === "recordCollectionIndex") {
      const record = target.record;
      const collectionId = collectionValueIdFor(record.collectionValueId);
      if (record.directOptionalRead) return {
        collectionValueId: indexedRecordValueCollectionIdFor(collectionId, record.index.ast, record.directOptionalRead.statementId),
        collectionLength: 1,
        targetSourceOrder: collectionSourceOrderFor(record.directOptionalRead.statementIndex),
        fieldPath
      };
      return {
        collectionValueId: collectionId,
        collectionLength: target.record.collectionLength,
        targetSourceOrder: collectionSourceOrderFor(target.record.targetSourceOrder),
        fieldPath
      };
    }
    if (target.record.kind === "recordParameter") {
      const recordParameter = recordParameterCollectionForTarget?.(target);
      if (!recordParameter) return null;
      return {
        collectionValueId: recordParameter.collectionValueId,
        collectionLength: 1,
        targetSourceOrder: recordParameter.targetSourceOrder,
        fieldPath
      };
    }
    if (target.record.kind === "deferredModuleRecordExport" || target.record.kind === "recordValueForBinder") {
      const recordValue = recordParameterCollectionForTarget?.(target);
      if (!recordValue) return null;
      return {
        collectionValueId: recordValue.collectionValueId,
        collectionLength: 1,
        targetSourceOrder: recordValue.targetSourceOrder,
        fieldPath
      };
    }
    return null;
  };
  const recordFieldSourceOrderFor = (target: ModuleGeometryPropertySourceTarget) =>
    target.kind === "recordField" ? recordCollectionTargetFor(target)?.targetSourceOrder : undefined;
  const geometryPropertyReferenceForRuntimeTarget = (
    target: ModuleGeometryPropertySourceTarget,
    runtimeTarget: ModuleGeometryPropertyRuntimeTarget,
    type: ScalarExpressionType
  ): ScalarExpressionResolvedGeometryProperty | null => {
    if (runtimeTarget.kind === "expression") return null;
    if(runtimeTarget.kind==="collectionIndex")return runtimeTarget.selection?{
      kind:"geometryCollectionIndex",target:runtimeTarget.selection,
      targetSourceOrder:runtimeTarget.selection.targetSourceOrder,declaredMemberGeometryType:runtimeTarget.source.target.elementInterfaceType,
      property:runtimeTarget.property,...(runtimeTarget.pointKey?{pointKey:runtimeTarget.pointKey}:{}),type
    }:null;
    if (runtimeTarget.kind === "carry") {
      return {
        kind: "geometryCarry",
        bindingId: runtimeTarget.bindingId,
        property: runtimeTarget.property,
        ...(runtimeTarget.pointKey ? { pointKey: runtimeTarget.pointKey } : {}),
        targetSourceOrder: runtimeTarget.targetSourceOrder ?? -1,
        type
      };
    }
    if (runtimeTarget.kind === "forGroupOccurrence") {
      return {
        kind: "forGroupOccurrence",
        templateElementId: runtimeTarget.templateElementId,
        property: runtimeTarget.property,
        targetSourceOrder: runtimeTarget.targetSourceOrder,
        index: null,
        ...(runtimeTarget.pointKey ? { pointKey: runtimeTarget.pointKey } : {}),
        ...(runtimeTarget.stagePath ? { stagePath: runtimeTarget.stagePath } : {}),
        type
      };
    }
    if (runtimeTarget.kind === "value") {
      const runtimeSourceOrder = runtimeTarget.targetSourceOrder !== undefined && runtimeTarget.targetSourceOrder >= 0
        ? runtimeTarget.targetSourceOrder
        : undefined;
      return {
        kind: "geometryValue",
        occurrence: runtimeTarget.occurrence,
        property: runtimeTarget.property,
        ...(runtimeTarget.pointKey ? { pointKey: runtimeTarget.pointKey } : {}),
        ...(runtimeTarget.stagePath ? { stagePath: runtimeTarget.stagePath } : {}),
        targetSourceOrder: runtimeSourceOrder ?? (
          target.kind === "recordField"
            ? recordFieldSourceOrderFor(target)
            : target.kind === "sourceGeometryProperty" || target.kind === "geometryValueProperty"
              ? collectionSourceOrderFor(target.statementIndex)
              : -1
        ) ?? -1,
        type
      };
    }
    if (runtimeTarget.kind === "binder") {
      const runtimeSourceOrder = runtimeTarget.targetSourceOrder !== undefined && runtimeTarget.targetSourceOrder >= 0
        ? runtimeTarget.targetSourceOrder
        : undefined;
      return {
        kind: "geometryValueForBinder",
        binderId: runtimeTarget.binderId,
        property: runtimeTarget.property,
        ...(runtimeTarget.pointKey ? { pointKey: runtimeTarget.pointKey } : {}),
        ...(runtimeTarget.stagePath ? { stagePath: runtimeTarget.stagePath } : {}),
        targetSourceOrder: runtimeSourceOrder ?? (
          target.kind === "geometryValueForBinder" ? collectionSourceOrderFor(target.statementIndex) : -1
        ),
        type
      };
    }
    const runtimeSourceOrder = runtimeTarget.targetSourceOrder !== undefined && runtimeTarget.targetSourceOrder >= 0
      ? runtimeTarget.targetSourceOrder
      : undefined;
    return {
      elementId: runtimeTarget.elementId,
      property: runtimeTarget.property,
      targetSourceOrder: runtimeSourceOrder ?? (
        target.kind === "recordField"
          ? recordFieldSourceOrderFor(target)
          : target.kind === "sourceGeometryProperty"
            ? collectionSourceOrderFor(target.statementIndex)
            : target.kind === "deferredModuleExportProperty"
              ? collectionSourceOrderFor(target.instanceStatementIndex)
              : -1
      ) ?? -1,
      ...(runtimeTarget.stagePath ? { stagePath: runtimeTarget.stagePath } : {}),
      type
    };
  };
  const geometryTargetForRuntimeTarget = (
    runtimeTarget: ModuleGeometryPropertyRuntimeTarget,
    receiverType: import("../dsl/dslValueTypes").DslValueType | null
  ): ScalarExpressionResolvedGeometryTarget | null => {
    if (runtimeTarget.kind === "expression") return null;
    if(runtimeTarget.kind==="collectionIndex")return runtimeTarget.selection??null;
    const unwrappedReceiverType = receiverType?.kind === "optional" ? receiverType.valueType : receiverType;
    const geometryType = isDslGeometryValueType(unwrappedReceiverType) ? unwrappedReceiverType.kind : "line";
    if (runtimeTarget.kind === "forGroupOccurrence") {
      return {
        kind: "forGroupOccurrence",
        templateElementId: runtimeTarget.templateElementId,
        statementId: runtimeTarget.templateElementId,
        statementIndex: runtimeTarget.targetSourceOrder,
        targetSourceOrder: runtimeTarget.targetSourceOrder,
        index: null,
        geometryType,
        ...(runtimeTarget.pointKey ? { pointKey: runtimeTarget.pointKey } : {}),
        ...(runtimeTarget.stagePath ? { stagePath: runtimeTarget.stagePath } : {})
      };
    }
    if (runtimeTarget.kind === "value") {
      return {
        kind: "geometryValue",
        occurrence: runtimeTarget.occurrence,
        statementId: runtimeTarget.occurrence.sourceStatementId,
        statementIndex: runtimeTarget.targetSourceOrder ?? -1,
        geometryType,
        ...(runtimeTarget.pointKey ? { pointKey: runtimeTarget.pointKey } : {}),
        ...(runtimeTarget.stagePath ? { stagePath: runtimeTarget.stagePath } : {})
      };
    }
    if (runtimeTarget.kind === "binder") {
      return {
        kind: "geometryValueForBinder",
        binderId: runtimeTarget.binderId,
        statementId: runtimeTarget.binderId,
        statementIndex: runtimeTarget.targetSourceOrder ?? -1,
        geometryType,
        ...(runtimeTarget.pointKey ? { pointKey: runtimeTarget.pointKey } : {}),
        ...(runtimeTarget.stagePath ? { stagePath: runtimeTarget.stagePath } : {})
      };
    }
    if (runtimeTarget.kind === "carry") {
      return {
        kind: "geometryCarry",
        bindingId: runtimeTarget.bindingId,
        statementId: runtimeTarget.bindingId,
        statementIndex: runtimeTarget.targetSourceOrder ?? -1,
        geometryType,
        ...(runtimeTarget.pointKey ? { pointKey: runtimeTarget.pointKey } : {})
      };
    }
    return {
      statementId: runtimeTarget.elementId,
      statementIndex: runtimeTarget.targetSourceOrder ?? -1,
      geometryType,
      ...(runtimeTarget.stagePath ? { stagePath: runtimeTarget.stagePath } : {}),
      ...(runtimeTarget.property ? {} : {})
    };
  };
  const optionalMemberReferences = new Map<number, import("./typedExpressionAst").ScalarExpressionResolvedOptionalMember | null>();
  for (const optionalMember of semantic.optionalMembers ?? []) {
    const memberType = optionalMember.memberType;
    const target = optionalMember.target;
    let optionalTarget: ScalarExpressionResolvedOptionalMemberTarget | null = null;
    let iterationFieldBinding: Binding | undefined;
    if (memberType && target) {
      if (target.kind === "collectionValueLength" || target.kind === "collectionParameterLength" || target.kind === "deferredModuleCollectionExportLength") {
        optionalTarget = {
          kind: "collectionLength",
          collectionValueId: collectionValueIdFor(target.kind === "collectionValueLength"
            ? target.valueId
            : target.kind === "collectionParameterLength"
              ? `${target.definitionStatementId}:parameter:${target.parameterIndex}`
              : geometryArrayDeferredModuleExportId(target.instanceStatementId, target.exportName)),
          collectionLength: target.kind === "collectionValueLength" && target.length !== null
            ? target.length
            : collectionLengthForTarget?.(target) ?? null,
          targetSourceOrder: target.kind === "collectionValueLength"
            ? collectionSourceOrderFor(target.statementIndex)
            : target.kind === "deferredModuleCollectionExportLength"
              ? collectionSourceOrderFor(target.instanceStatementIndex)
              : -1
        };
      } else if (target.kind === "recordField" && !target.property && target.type) {
        if (optionalRecordIteration && runtimeAst.kind === "binary" && runtimeAst.operator === "??" &&
            runtimeAst.left.span.start === optionalMember.span.start && runtimeAst.left.span.end === optionalMember.span.end &&
            target.valueType.kind === "number" && memberType.kind === "number") {
          const binding = target.record.kind === "recordValueForBinder" && target.record.statementId === optionalRecordIteration.ownerId
            ? bindingForTarget(target, optionalMember.member, optionalMember.span.start)
            : optionalRecordIteration.resolveAliasField(target);
          const slotType = binding?.declaredType;
          if (binding?.resolutionMode === "preResolvedOnly" && isDslOptionalValueType(slotType) &&
              slotType.valueType.kind === "number") iterationFieldBinding = binding;
        }
        // A frame-owned read already has its slot. Do not also attach the
        // ordinary alias singleton, which cannot represent the active member.
        const recordCollection = iterationFieldBinding ? null : recordCollectionTargetFor(target);
        if (recordCollection) {
          const fieldPath = recordCollection.fieldPath;
          const field = fieldPath[fieldPath.length - 1]!;
          optionalTarget = {
            kind: "recordField",
            collectionValueId: collectionValueIdFor(recordFieldCollectionValueIdFor(recordCollection.collectionValueId, field, fieldPath)),
            collectionLength: recordCollection.collectionLength,
            targetSourceOrder: recordCollection.targetSourceOrder,
            field: {
              recordStatementId: field.recordStatementId,
              fieldIndex: field.fieldIndex,
              type: target.type,
              ...(fieldPath.length > 1 ? { fieldPath } : {})
            }
          };
        }
      } else {
        const collectionPropertyReference = target.kind === "geometryCollectionIndexProperty"
          ? geometryCollectionPropertyReferenceFor(target, memberType)
          : null;
        const runtimeTarget = collectionPropertyReference ? undefined : geometryPropertyForTarget?.(target);
        const reference = collectionPropertyReference ?? (runtimeTarget ? geometryPropertyReferenceForRuntimeTarget(target, runtimeTarget, memberType) : null);
        const collectionReceiver = target.kind === "recordField" && !target.property ? recordCollectionTargetFor(target) : null;
        const geometryReceiver = collectionPropertyReference
          ? collectionPropertyReference.target
          : runtimeTarget ? geometryTargetForRuntimeTarget(runtimeTarget, optionalMember.receiverType) : null;
        if (reference && collectionReceiver) {
          optionalTarget = {
            kind: "geometryProperty",
            reference,
            receiver: { kind: "collection", ...collectionReceiver }
          };
        } else if (reference && geometryReceiver) {
          optionalTarget = {
            kind: "geometryProperty",
            reference,
            receiver: { kind: "geometryValue", target: geometryReceiver }
          };
        }
      }
    }
    const provenAbsent = optionalMember.authoredOperator && memberType !== null &&
      optionalMember.resolution === "resolved" && target?.kind === "parameterProperty" &&
      absentOptionalGeometryParameter?.(target);
    optionalMemberReferences.set(optionalMember.span.start, {
      receiverType: optionalMember.receiverType,
      memberType,
      target: optionalTarget,
      ...(iterationFieldBinding ? { iterationFieldBindingId: iterationFieldBinding.id } : {}),
      ...(provenAbsent ? { provenAbsent: true as const } : {})
    });
  }
  for (const property of semantic.geometryProperties) {
    if (indexedRootInputs.has(property.span.start)) continue;
    if (rootInputReferences.has(property.span.start) || property.target?.kind === "constructionInputScalarSlot" ||
        (property.target?.kind === "recordField" && !property.target.property)) continue;
    if (!property.target || !property.type) {
      geometryPropertyReferences.set(property.span.start, null);
      continue;
    }
    if (property.target.kind === "collectionValueLength" || property.target.kind === "collectionParameterLength" || property.target.kind === "deferredModuleCollectionExportLength") {
      const length = property.target.kind === "collectionValueLength" && property.target.length !== null
        ? property.target.length
        : collectionLengthForTarget?.(property.target);
      geometryPropertyReferences.set(property.span.start, {
        kind: "collection",
        collectionValueId: collectionValueIdFor(property.target.kind === "collectionValueLength"
          ? property.target.valueId
          : property.target.kind === "collectionParameterLength"
            ? `${property.target.definitionStatementId}:parameter:${property.target.parameterIndex}`
            : geometryArrayDeferredModuleExportId(property.target.instanceStatementId, property.target.exportName)),
        collectionLength: length ?? null,
        targetSourceOrder: property.target.kind === "collectionValueLength"
          ? property.target.statementIndex
          : property.target.kind === "deferredModuleCollectionExportLength"
            ? property.target.instanceStatementIndex
            : -1,
        type: property.type.kind === "number" ? property.type : { kind: "number" }
      });
      continue;
    }
    if (property.target.kind === "geometryValueForBinder") {
      if (isAuthoredStatementForGeometryBinder(property.target) && geometryPropertyForTarget) {
        const runtime = geometryPropertyForTarget(property.target);
        geometryPropertyReferences.set(property.span.start, runtime?.kind === "binder"
          ? geometryPropertyReferenceForRuntimeTarget(property.target, runtime, property.type)
          : null);
        continue;
      }
      geometryPropertyReferences.set(property.span.start, {
        kind: "geometryValueForBinder",
        binderId: capturedMatchBinderIds.get(property.target.binderId) ?? property.target.binderId,
        property: property.target.property,
        ...(property.target.pointKey ? { pointKey: property.target.pointKey } : {}),
        targetSourceOrder: -1,
        ...(property.target.stagePath ? { stagePath: property.target.stagePath } : {}),
        type: property.type
      });
      continue;
    }
    if (property.target.kind === "forGroupOccurrenceProperty") {
      geometryPropertyReferences.set(property.span.start, {
        kind: "forGroupOccurrence",
        templateElementId: property.target.statementId,
        property: property.target.property,
        targetSourceOrder: property.target.statementIndex,
        index: null,
        ...(property.target.pointKey ? { pointKey: property.target.pointKey } : {}),
        ...(property.target.stagePath ? { stagePath: property.target.stagePath } : {}),
        type: property.type
      });
      continue;
    }
    if (property.target.kind === "geometryCollectionIndexProperty") {
      geometryPropertyReferences.set(
        property.span.start,
        geometryCollectionPropertyReferenceFor(property.target, property.type)
      );
      continue;
    }
    const runtimeTarget = geometryPropertyForTarget?.(property.target);
    if(runtimeTarget?.kind==="collectionIndex"&&runtimeTarget.selection){
      geometryPropertyReferences.set(property.span.start,{kind:"geometryCollectionIndex",target:runtimeTarget.selection,
        targetSourceOrder:runtimeTarget.selection.targetSourceOrder,declaredMemberGeometryType:runtimeTarget.source.target.elementInterfaceType,
        property:runtimeTarget.property,...(runtimeTarget.pointKey?{pointKey:runtimeTarget.pointKey}:{}),type:property.type});
      continue;
    }
    if (runtimeTarget?.kind === "runtime") {
      geometryPropertyReferences.set(property.span.start, {
        elementId: runtimeTarget.elementId,
        property: runtimeTarget.property,
        targetSourceOrder: runtimeTarget.targetSourceOrder ?? (
          property.target.kind === "sourceGeometryProperty"
            ? property.target.statementIndex
            : property.target.kind === "deferredModuleExportProperty"
              ? property.target.instanceStatementIndex
              : -1
        ),
        ...(runtimeTarget.stagePath ? { stagePath: runtimeTarget.stagePath } : {}),
        type: property.type
      });
      continue;
    }
    if (runtimeTarget?.kind === "value") {
      geometryPropertyReferences.set(property.span.start, {
        kind: "geometryValue",
        occurrence: runtimeTarget.occurrence,
        property: runtimeTarget.property,
        ...(runtimeTarget.pointKey ? { pointKey: runtimeTarget.pointKey } : {}),
        ...(runtimeTarget.stagePath ? { stagePath: runtimeTarget.stagePath } : {}),
        targetSourceOrder: runtimeTarget.targetSourceOrder ?? (
          property.target.kind === "sourceGeometryProperty" || property.target.kind === "geometryValueProperty"
            ? property.target.statementIndex
            : -1
        ),
        type: property.type
      });
      continue;
    }
    if (property.target.kind === "recordField") {
      const recordCollection = recordCollectionTargetFor(property.target);
      const propertyName = property.target.property?.split(".").at(-1);
      if (recordCollection && propertyName === "length") {
        const fieldPath = recordCollection.fieldPath;
        let recordValueCollectionId: string | null = null;
        if (property.target.record.kind === "recordValue" || property.target.record.kind === "recordParameter") {
          recordValueCollectionId = recordCollection.collectionValueId;
        } else if (property.target.record.kind === "deferredModuleRecordExport") {
          recordValueCollectionId = recordCollection.collectionValueId;
        } else if (property.target.record.kind === "recordCollectionIndex") {
          const index = property.target.record.index.ast.kind === "numberLiteral"
            ? property.target.record.index.ast.value
            : null;
          const selectedRecord = index !== null && Number.isInteger(index) && index >= 0
            ? property.target.record.members?.[index]
            : undefined;
          if (selectedRecord) {
            recordValueCollectionId = collectionValueIdFor(
              recordValueCollectionIdFor([], selectedRecord.statementId)
            );
          } else if (index !== null && Number.isInteger(index) && index >= 0) {
            recordValueCollectionId = recordParameterCollectionForTarget?.(property.target)?.collectionValueId ?? null;
          }
        }
        if (recordValueCollectionId) {
          geometryPropertyReferences.set(property.span.start, {
            kind: "collection",
            collectionValueId: recordFieldContentsCollectionValueIdFor(recordValueCollectionId, fieldPath),
            collectionLength: null,
            targetSourceOrder: recordCollection.targetSourceOrder,
            type: { kind: "number" }
          });
        }
      }
      continue;
    }
  const elementId = property.target.kind === "sourceGeometryProperty"
    ? property.target.statementId
    : property.target.kind === "deferredModuleExportProperty"
      ? property.target.instanceStatementId
        : property.target.kind === "parameterProperty"
          ? property.target.definitionStatementId
          : property.target.kind === "instanceViewMemberProperty"
            ? property.target.member.definitionStatementId
            : property.target.statementId;
  const targetSourceOrder = property.target.kind === "sourceGeometryProperty"
    ? property.target.statementIndex
    : property.target.kind === "deferredModuleExportProperty"
      ? property.target.instanceStatementIndex
        : property.target.kind === "geometryValueProperty"
          ? property.target.statementIndex
          : -1;
    const targetStagePath = "stagePath" in property.target ? property.target.stagePath : undefined;
    geometryPropertyReferences.set(property.span.start, {
      elementId,
      property: property.target.property,
      targetSourceOrder,
      ...(targetStagePath ? { stagePath: targetStagePath } : {}),
      type: property.type
    });
  }
  const geometryBuiltinByCallSlot = new Map<string, ModuleGeometryBuiltinArgumentSemantic | null>();
  for (const occurrence of semantic.geometryBuiltinArguments) {
    const key = geometryBuiltinArgumentSiteKey(occurrence.builtinName, occurrence.callSpan, occurrence.argumentIndex);
    geometryBuiltinByCallSlot.set(key, geometryBuiltinByCallSlot.has(key) ? null : occurrence);
  }
  const geometryBuiltinForCallArgument = (call: Extract<TypedScalarExpression, { kind: "call" }>, argumentIndex: number) =>
    geometryBuiltinByCallSlot.get(geometryBuiltinArgumentSiteKey(call.name, call.span, argumentIndex)) ?? undefined;
  const enclosingMatchBinderIds = new Map(capturedMatchBinderIds);
  const enclosingMatchBindersAtLocalUse = new Map<number, ReadonlyMap<BindingId, BindingId>>();
  const capturedMatchBinder = (reference: ModuleScalarReference | undefined) => {
    const target = reference?.target;
    const runtimeId = target?.kind === "valueForBinder" ? capturedMatchBinderIds.get(target.binderId) : undefined;
    return target?.kind === "valueForBinder" && runtimeId ? { runtimeId, type: target.sourceElementType } : undefined;
  };
  const collectTypecheckResolutions = (
    node: ModuleScalarExpressionSemantic["ast"],
    boundNames: ReadonlySet<string> = new Set()
  ): void => {
    switch (node.kind) {
      case "referenceAccess":
        if(semantic.loopMemberReferences?.some(site=>site.span.start===node.span.start&&site.span.end===node.span.end))
          for(const part of node.postfix)if(part.kind==="index")collectTypecheckResolutions(part.index,boundNames);
        return;
      case "reference": {
        if (node.localArgumentDotSpan) {
          if (enclosingMatchBinderIds.size && semantic.localArgumentOccurrences?.has(node.span.start)) {
            enclosingMatchBindersAtLocalUse.set(node.span.start, new Map(enclosingMatchBinderIds));
          }
          return;
        }
        if (boundNames.has(node.name)) return;
        const reference = semanticReferenceFor(node.span.start);
        const capturedBinder = capturedMatchBinder(reference);
        if (capturedBinder) {
          typecheckResolutions.push({ kind: "resolvedType", bindingId: capturedBinder.runtimeId, type: capturedBinder.type });
          return;
        }
        if (reference?.optionalGeometryMatch && isDslOptionalValueType(reference.optionalGeometryMatch.valueType)) {
          const operand = reference.optionalGeometryMatch;
          const required = dslRequiredValueTypeOf(operand.valueType);
          const explicitNone = operand.target?.kind === "parameter" && absentOptionalGeometryParameter?.(operand.target);
          const target = !explicitNone && isDslGeometryValueType(required) ? geometryBuiltinForTarget?.({
            kind:"geometryMatch",reference:operand,expectedGeometryType:required.kind,span:operand.span
          }) : undefined;
          typecheckResolutions.push({ kind:"resolvedOptionalGeometryMatch",type:reference.optionalGeometryMatch.valueType,target:target??null,...(explicitNone?{explicitNone:true as const}:{}) });
          return;
        }
        if (reference?.optionalCollectionMatch) {
          typecheckResolutions.push(reference.optionalCollectionMatch);
          return;
        }
        typecheckResolutions.push(bindingResolutionFor(
          reference?.target && ["parameter", "recordField", "moduleLocal", "documentBinding", "iteration", "valueForBinder", "deferredModuleScalarExport"].includes(reference.target.kind)
            ? bindingForTarget(reference.target as ModuleScalarSourceTarget, reference.name, reference.span.start)
            : undefined,
          reference?.name ?? node.name,
          reference?.span.start ?? node.span.start
        ));
        return;
      }
      case "collectionIndex": {
        if (boundNames.has(node.name)) {
          const reference = semanticReferenceFor(node.span.start);
          if (reference?.collectionValueId) {
            typecheckResolutions.push({
              kind: "resolvedCollectionIndex",
              collectionValueId: collectionValueIdFor(reference.collectionValueId),
              collectionLength: reference.collectionLength ?? null,
              targetSourceOrder: reference.targetSourceOrder !== null && reference.targetSourceOrder !== undefined && reference.targetSourceOrder >= 0
                ? collectionSourceOrderFor(reference.targetSourceOrder) : reference.targetSourceOrder ?? -1,
              type: reference.collectionElementType ?? null
            });
          }
          collectTypecheckResolutions(node.index, boundNames);
          return;
        }
        const reference = semanticReferenceFor(node.span.start);
        const geometryPropertyTarget = semantic.geometryProperties.find((property) =>
          property.span.start === node.span.start && property.target?.kind === "recordField"
        )?.target;
        const recordFieldTarget = reference?.target?.kind === "recordField"
          ? reference.target
          : geometryPropertyTarget?.kind === "recordField"
            ? geometryPropertyTarget
            : null;
        const recordValueTarget = recordFieldTarget?.record.kind === "recordValue"
          ? recordFieldTarget.record
          : null;
        const recordCollectionTarget = recordFieldTarget?.record.kind === "recordCollectionIndex"
          ? recordFieldTarget.record
          : null;
        const recordParameterTarget = recordFieldTarget?.record.kind === "recordParameter"
          ? recordCollectionTargetFor(recordFieldTarget)
          : null;
        const deferredRecordCollectionTarget = recordFieldTarget?.record.kind === "deferredModuleRecordExport" || recordFieldTarget?.record.kind === "recordValueForBinder"
          ? recordCollectionTargetFor(recordFieldTarget)
          : null;
        const recordFieldPath = recordCollectionTarget ? recordFieldTarget!.fieldPath ?? [recordFieldTarget!.field] : null;
        const recordValueFieldPath = recordValueTarget ? recordFieldTarget!.fieldPath ?? [recordFieldTarget!.field] : null;
        const optionalRecordIndex = recordCollectionTarget && "valueType" in recordCollectionTarget.collectionTarget && recordCollectionTarget.collectionTarget.valueType?.kind === "array" && isDslOptionalValueType(recordCollectionTarget.collectionTarget.valueType.elementType);
        const recordFieldCollectionValueId = optionalRecordIndex
          ? recordFieldCollectionValueIdFor(indexedRecordValueCollectionIdFor(recordCollectionTarget.collectionValueId, recordCollectionTarget.index.ast), recordFieldTarget!.field, recordFieldPath!)
          : recordCollectionTarget && recordFieldPath
          ? `record-field-collection:${JSON.stringify(
              recordFieldPath.length === 1
                ? [recordCollectionTarget.collectionValueId, recordFieldPath[0]!.recordStatementId, recordFieldPath[0]!.fieldIndex]
                : [recordCollectionTarget.collectionValueId, "path", recordFieldPath.map((field) => [field.recordStatementId, field.fieldIndex])]
            )}`
          : null;
        const recordParameterFieldPath = recordParameterTarget?.fieldPath;
        const recordParameterFieldContentsCollectionValueId = recordParameterTarget && recordParameterFieldPath
          ? recordFieldContentsCollectionValueIdFor(recordParameterTarget.collectionValueId, recordParameterFieldPath)
          : null;
        const deferredRecordFieldContentsCollectionValueId =
          deferredRecordCollectionTarget &&
          recordFieldTarget?.collectionIndex !== undefined
            ? recordFieldContentsCollectionValueIdFor(
                deferredRecordCollectionTarget.collectionValueId,
                recordFieldTarget.fieldPath ?? [recordFieldTarget.field]
              )
            : null;
        const deferredRecordFieldCollectionValueId = deferredRecordCollectionTarget && recordFieldTarget?.collectionIndex === undefined
          ? recordFieldCollectionValueIdFor(deferredRecordCollectionTarget.collectionValueId, recordFieldTarget!.field, deferredRecordCollectionTarget.fieldPath)
          : null;
        const recordValueFieldCollectionValueId = recordValueTarget && recordValueFieldPath
          ? recordFieldCollectionValueIdFor(
              recordValueCollectionIdFor([], recordValueTarget.statementId),
              recordValueFieldPath[recordValueFieldPath.length - 1]!,
              recordValueFieldPath
            )
          : null;
        const recordValueFieldContentsCollectionValueId =
          recordValueTarget &&
          recordValueFieldPath &&
          recordFieldTarget?.collectionIndex !== undefined
            ? recordFieldContentsCollectionValueIdFor(
                collectionValueIdFor(recordValueCollectionIdFor([], recordValueTarget.statementId)),
                recordValueFieldPath
              )
            : null;
        const indexedPaths = recordFieldTarget ? indexedRecordFieldPaths(recordFieldTarget) : null;
        const indexedRecord = recordFieldTarget && indexedPaths ? recordCollectionTargetFor(recordFieldTarget) : null;
        const indexedMemberCollectionId = indexedRecord && indexedPaths
          ? recordFieldCollectionValueIdFor(
              recordFieldContentsCollectionValueIdFor(indexedRecord.collectionValueId, indexedPaths.contents),
              indexedPaths.member.at(-1)!, indexedPaths.member
            )
          : null;
        typecheckResolutions.push({
          kind: "resolvedCollectionIndex",
          collectionValueId: collectionValueIdFor(
            indexedMemberCollectionId ??
            recordFieldCollectionValueId ??
            recordValueFieldContentsCollectionValueId ??
            recordValueFieldCollectionValueId ??
            recordParameterFieldContentsCollectionValueId ??
            deferredRecordFieldContentsCollectionValueId ??
            deferredRecordFieldCollectionValueId ??
            reference?.collectionValueId ??
            ""
          ),
          collectionLength: optionalRecordIndex ? 1 : recordCollectionTarget?.collectionLength ?? (
            recordValueTarget && recordFieldTarget?.collectionIndex === undefined
              ? 1
              : reference?.collectionLength ?? null
          ),
          targetSourceOrder: (() => {
            if (recordParameterTarget) return recordParameterTarget.targetSourceOrder;
            if (deferredRecordCollectionTarget) return deferredRecordCollectionTarget.targetSourceOrder;
            if (recordValueTarget && recordFieldTarget?.collectionIndex !== undefined) {
              const record = recordParameterCollectionForTarget?.(recordFieldTarget);
              if (record) return record.targetSourceOrder;
            }
            const sourceOrder = recordCollectionTarget?.targetSourceOrder ??
              reference?.targetSourceOrder ?? -1;
            return sourceOrder >= 0 ? collectionSourceOrderFor(sourceOrder) : sourceOrder;
          })(),
          type: recordFieldTarget?.type ?? reference?.collectionElementType ?? null
        });
        collectTypecheckResolutions(node.index, boundNames);
        return;
      }
      case "recordFieldCollectionIndex": {
        const reference = semanticReferenceFor(node.span.start);
        const field = reference?.target?.kind === "recordField" ? reference.target : null;
        const fieldPath = field ? field.fieldPath ?? [field.field] : null;
        let fieldContentsValueId: string | null = null;
        if (field && fieldPath && field.record.kind === "recordCollectionIndex") {
          const occurrenceIndex = field.record.index.ast.kind === "numberLiteral" &&
            Number.isInteger(field.record.index.ast.value) &&
            field.record.index.ast.value >= 0
            ? field.record.index.ast.value
            : null;
          if (occurrenceIndex !== null) {
            const selectedRecord = field.record.members?.[occurrenceIndex];
            const recordValueId = selectedRecord
              ? collectionValueIdFor(recordValueCollectionIdFor([], selectedRecord.statementId))
              : mappedRecordMemberValueIdFor(
                  collectionValueIdFor(field.record.collectionValueId),
                  occurrenceIndex
                );
            fieldContentsValueId = recordFieldContentsCollectionValueIdFor(recordValueId, fieldPath);
          } else {
            const count = fieldIndexSelectionLength(field.record, collectionLengthForTarget);
            if (count !== null) {
              recordFieldSelections.set(node.span.start, Array.from({ length: count }, (_, ordinal) =>
                recordFieldContentsIdForOrdinal(field.record as Extract<ModuleRecordSourceTarget, { kind: "recordCollectionIndex" }>, ordinal, fieldPath, collectionValueIdFor)));
            }
            // The typed selection supplies the collection identity at runtime.
            // Never publish a separately evaluated/global selector from a relative span.
            fieldContentsValueId = null;
          }
        } else if (field && fieldPath) {
          const target = recordCollectionTargetFor(field);
          if (target) fieldContentsValueId = recordFieldContentsCollectionValueIdFor(target.collectionValueId,fieldPath);
        }
        // Collection fields of a singleton Record use the same canonical
        // owner/order as ordinary indexed reads (including captured match
        // binders). A lexical declaration index is not a runtime event.
        const fieldOwner = field && field.record.kind !== "recordCollectionIndex"
          ? recordParameterCollectionForTarget?.(field) ?? recordCollectionTargetFor(field)
          : null;
        const fieldOwnerOrder = field?.record.kind === "recordValue" && field.record.sourceLocalMatchBinderId
          ? -1
          : fieldOwner?.targetSourceOrder;
        const resolved = reference?.resolution === "resolved" && reference.collectionElementType
          ? {
              kind: "resolvedCollectionIndex" as const,
              collectionValueId: fieldContentsValueId ?? "",
              collectionLength: null,
              targetSourceOrder: fieldOwnerOrder ?? (
                reference.targetSourceOrder !== null && reference.targetSourceOrder !== undefined && reference.targetSourceOrder >= 0
                  ? collectionSourceOrderFor(reference.targetSourceOrder)
                  : reference.targetSourceOrder ?? -1),
              type: reference.collectionElementType
            }
          : null;
        if (node.receiver.occurrenceIndex) collectTypecheckResolutions(node.receiver.occurrenceIndex, boundNames);
        if (resolved) typecheckResolutions.push(resolved);
        collectTypecheckResolutions(node.index, boundNames);
        return;
      }
      case "geometryProperty":
        if (node.occurrenceIndex) collectTypecheckResolutions(node.occurrenceIndex, boundNames);
        return;
      case "call": {
        const definition = getBuiltinFunctionDefinition(node.name);
        const signature = definition?.signatures.find((candidate) =>
          (candidate.callingStyle === "named" && node.args.every(argument => argument.kind === "named")) ||
          (candidate.callingStyle === "positional" && candidate.parameters.length === node.args.length && node.args.every(argument => argument.kind === "positional"))
        );
        node.args.forEach((argument, argumentIndex) => {
          const sourceArgument = argument.expression;
          const parameterType = signature?.callingStyle === "named" && argument.kind === "named"
            ? signature.parameters.find(parameter => parameter.name === argument.name)?.type
            : signature?.parameters[argumentIndex]?.type;
          const occurrence = sourceArgument.kind === "reference" || sourceArgument.kind === "collectionIndex" || sourceArgument.kind === "geometryProperty"
            ? geometryBuiltinFor(sourceArgument.span.start)
            : undefined;
          if (parameterType && typeof parameterType === "string" && occurrence) {
            if ((sourceArgument.kind === "reference" || sourceArgument.kind === "collectionIndex") && !boundNames.has(sourceArgument.name)) {
              typecheckResolutions.push({ kind: "resolvedGeometry", target: typecheckGeometryTargetFor(occurrence) });
            }
            if (sourceArgument.kind === "collectionIndex") collectTypecheckResolutions(sourceArgument.index, boundNames);
            if (sourceArgument.kind === "geometryProperty" && sourceArgument.occurrenceIndex) collectTypecheckResolutions(sourceArgument.occurrenceIndex, boundNames);
          } else {
            collectTypecheckResolutions(sourceArgument, boundNames);
          }
        });
        return;
      }
      case "unary":
        collectTypecheckResolutions(node.operand, boundNames);
        return;
      case "binary":
        collectTypecheckResolutions(node.left, boundNames);
        collectTypecheckResolutions(node.right, boundNames);
        return;
      case "group":
        collectTypecheckResolutions(node.expression, boundNames);
        return;
      case "valueIf":
        collectTypecheckResolutions(node.condition, boundNames);
        collectTypecheckResolutions(node.thenBranch, boundNames);
        if (node.elseBranch) collectTypecheckResolutions(node.elseBranch, boundNames);
        return;
      case "valueMatch":
        collectTypecheckResolutions(node.scrutinee, boundNames);
        for (const arm of node.arms) {
          const id = arm.binder ? optionalMatchBinderId(node.span.start, arm.labelSpan.start, arm.binderSpan?.start ?? arm.labelSpan.end) : undefined;
          const added = id !== undefined && !enclosingMatchBinderIds.has(id);
          if (added) enclosingMatchBinderIds.set(id, id);
          try {
            collectTypecheckResolutions(arm.expression, arm.binder ? new Set([...boundNames, arm.binder]) : boundNames);
          } finally {
            if (added) enclosingMatchBinderIds.delete(id);
          }
        }
        return;
      default:
        return;
    }
  };
  collectTypecheckResolutions(runtimeAst);
  const inheritedAtUse = new Map<number, ReturnType<typeof lowerExpression>>();
  const checked = typecheckScalarExpression(runtimeAst, {
    resolveLocalArgument: (_name, span) => {
      const prior = semantic.localArgumentOccurrences?.get(span.start);
      if (!prior) return undefined;
      const inherited = lowerExpression(prior, bindingForTarget, catalogBindings, geometryPropertyForTarget,
        collectionLengthForTarget, geometryBuiltinForTarget, collectionValueIdFor, collectionSourceOrderFor,
        recordParameterCollectionForTarget, rootInputTarget, enclosingMatchBindersAtLocalUse.get(span.start),undefined,undefined,undefined,undefined,loopMemberRuntimeFor);
      inheritedAtUse.set(span.start, inherited);
      return inherited.expression;
    },
    expectedType: semantic.type,
    observeProjectedOperand: (owner, operand) => {
      if (recordFieldSelections.has(owner.start)) checkedRecordFieldSelectors.set(owner.start, operand);
    },
    resolveSourceName: operand => {
      if (operand.kind !== "reference" || !operand.bindingId) return undefined;
      const reference = semanticReferenceFor(operand.span.start);
      if (reference?.target?.kind === "deferredModuleScalarExport" && reference.resolution === "resolved") {
        return reference.target.exportName;
      }
      return scalarSourceName?.(operand.bindingId);
    },
    references: typecheckResolutions,
    geometryBuiltinArguments: geometryBuiltinArgumentTargets,
    geometryEndpointArguments: geometryEndpointArgumentTargets,
    geometryPropertyReferences,
    loopMemberReferences: new Map(semantic.loopMemberReferences?.map(site=>[site.span.start,site.target])),
    optionalMemberReferences
  });
  // Scalar match arms are pure: the binder aliases the exact immutable
  // receiver proven present by the selected discriminator. Preserve the
  // source binder identity in semantic metadata; use its canonical runtime
  // occurrence for reads, never resolve the authored name again.
  const scalarGeometryMatchTargets = new Map(capturedScalarGeometryAliases);
  const matchPropertyForTarget = (
    node: Extract<TypedScalarExpression,{kind:"geometryProperty"}>,
    target: ScalarExpressionResolvedGeometryTarget
  ): typeof node => {
    const rest = { ...node, elementId: null, geometryValueBinderId: undefined, targetSourceOrder: -1,
      ...(target.stagePath ? {stagePath:target.stagePath} : {}) };
    const pointKey = node.geometryValuePointKey ?? target.pointKey;
    switch(target.kind) {
      case "geometryValue": return {...rest, geometryValueOccurrence:target.occurrence,...(pointKey?{geometryValuePointKey:pointKey}:{})};
      case "geometryValueForBinder": return {...rest,geometryValueBinderId:target.binderId,...(pointKey?{geometryValuePointKey:pointKey}:{})};
      case "geometryCarry": return {...rest,geometryCarryBindingId:target.bindingId,...(pointKey?{geometryCarryPointKey:pointKey}:{})};
      case "forGroupOccurrence": return {...rest,forGroupOccurrenceTemplateElementId:target.templateElementId,
        forGroupOccurrenceIndex:target.index,targetSourceOrder:target.targetSourceOrder,...(pointKey?{forGroupOccurrencePointKey:pointKey}:{})};
      case "geometryCollectionIndex": return {...rest,geometryCollectionPropertyArgument:{kind:"geometryReference",expectedGeometryType:target.geometryType,target},
        geometryCollectionDeclaredMemberType:target.geometryType,...(pointKey?{geometryCollectionPointKey:pointKey}:{})};
      default: return {...rest,elementId:target.statementId,targetSourceOrder:target.statementIndex};
    }
  };
  const lowerGeometryProperties = (node: TypedScalarExpression): { node: TypedScalarExpression; references: InitializerReference[] } => {
    if (node.kind === "reference" && node.bindingId &&
        optionalMemberReferences.get(node.span.start)?.iterationFieldBindingId === node.bindingId) {
      return { node, references: [{
        fromBindingId: "", occurrenceIndex: 0, name: node.name, span: node.nameSpan,
        resolution: bindingResolutionFor(catalogBindings.get(node.bindingId), node.name, node.nameSpan.start)
      }] };
    }
    if(node.kind==="loopMember"){
      const index=node.index?lowerGeometryProperties(node.index):undefined;
      const runtime=loopMemberRuntimeFor?.(node.source);
      return {node:{...node,index:index?.node??null,...(runtime?{runtime}:{})},references:index?.references??[]};
    }
    if (node.kind === "optionalMember") {
      const optionalMember = semantic.optionalMembers?.find((candidate) => candidate.span.start === node.span.start);
      const resolved = optionalMember ? optionalMemberReferences.get(optionalMember.span.start) : undefined;
      return {
        node: remapTypedExpressionCollectionValueIds(
          { ...node, target: resolved?.target ?? node.target },
          collectionValueIdFor
        ),
        references: []
      };
    }
    if (node.kind === "geometryProperty") {
      const matchTarget = node.geometryValueBinderId ? scalarGeometryMatchTargets.get(node.geometryValueBinderId) : undefined;
      if (matchTarget) return {node:matchPropertyForTarget(node,matchTarget),references:[]};
      if (node.collectionValueId) {
        return { node: { ...node, collectionValueId: collectionValueIdFor(node.collectionValueId) }, references: [] };
      }
      if (node.forGroupInputBindingId && node.forGroupOccurrenceIndex) {
        const index = lowerGeometryProperties(node.forGroupOccurrenceIndex);
        return { node: { ...node, forGroupOccurrenceIndex: index.node }, references: index.references };
      }
      const semanticProperty = semantic.geometryProperties.find((property) => property.span.start === node.span.start);
      const resolved = semanticProperty?.target && geometryPropertyForTarget?.(semanticProperty.target);
      if (!resolved) return { node, references: [] };
      if (resolved.kind === "expression") {
        const lowered = lowerExpression(resolved.expression, bindingForTarget, catalogBindings, geometryPropertyForTarget, collectionLengthForTarget, geometryBuiltinForTarget, collectionValueIdFor, collectionSourceOrderFor, recordParameterCollectionForTarget, rootInputTarget, enclosingMatchBinderIds,undefined,undefined,undefined,undefined,loopMemberRuntimeFor);
        return { node: lowered.expression, references: lowered.references };
      }
      const indexedInputKey = semanticProperty?.target?.kind === "forGroupOccurrenceProperty"
        ? semanticProperty.target.numericInputParameterKey
        : undefined;
      const loweredOccurrenceIndex = resolved.kind === "forGroupOccurrence" && resolved.index
        ? resolved.loweredIndex ?? lowerExpression(resolved.index, bindingForTarget, catalogBindings, geometryPropertyForTarget, collectionLengthForTarget, geometryBuiltinForTarget, collectionValueIdFor, collectionSourceOrderFor, recordParameterCollectionForTarget, rootInputTarget, enclosingMatchBinderIds,undefined,undefined,undefined,undefined,loopMemberRuntimeFor)
        : undefined;
      return {
        node: {
          ...node,
          elementId: resolved.kind === "runtime" ? resolved.elementId : null,
          ...(resolved.kind === "forGroupOccurrence" ? {
            forGroupOccurrenceTemplateElementId: resolved.templateElementId,
            forGroupOccurrenceIndex: loweredOccurrenceIndex?.expression ?? node.forGroupOccurrenceIndex ?? null,
            ...(indexedInputKey && loweredOccurrenceIndex ? {
              forGroupInputBindingId: numericConstructionInputBindingIdFor(resolved.templateElementId, indexedInputKey)
            } : {}),
            ...(resolved.pointKey ? { forGroupOccurrencePointKey: resolved.pointKey } : {})
          } : {}),
          ...(resolved.kind === "value" ? { geometryValueOccurrence: resolved.occurrence } : {}),
          ...(resolved.kind === "binder" ? { geometryValueBinderId: enclosingMatchBinderIds.get(resolved.binderId) ?? resolved.binderId } : {}),
          ...(resolved.kind === "carry" ? {
            geometryCarryBindingId: resolved.bindingId,
            ...(resolved.pointKey ? { geometryCarryPointKey: resolved.pointKey } : {})
          } : {}),
          ...(resolved.kind === "value" && resolved.pointKey ? { geometryValuePointKey: resolved.pointKey } : {}),
          property: resolved.kind === "forGroupOccurrence" && indexedInputKey ? `input.${indexedInputKey}` : resolved.property,
          targetSourceOrder: resolved.targetSourceOrder ?? null
        },
        references: loweredOccurrenceIndex?.references ?? []
      };
    }
    if (node.kind === "collectionIndex") {
      const index = lowerGeometryProperties(node.index);
      const selector = checkedRecordFieldSelectors.get(node.span.start);
      const candidates = recordFieldSelections.get(node.span.start);
      if (selector && candidates) {
        const selected = lowerGeometryProperties(selector);
        return { node: {
          ...node, collectionValueId: null,
          collectionSelection: { index: selected.node, candidateValueIds: candidates },
          index: index.node
        }, references: [...selected.references, ...index.references] };
      }
      return {
        node: { ...node, collectionValueId: node.collectionValueId ? collectionValueIdFor(node.collectionValueId) : null, index: index.node },
        references: index.references
      };
    }
    if (node.kind === "unary") {
      const operand = lowerGeometryProperties(node.operand);
      return { node: { ...node, operand: operand.node }, references: operand.references };
    }
    if (node.kind === "binary") {
      const left = lowerGeometryProperties(node.left);
      const right = lowerGeometryProperties(node.right);
      return { node: { ...node, left: left.node, right: right.node }, references: [...left.references, ...right.references] };
    }
    if (node.kind === "group") {
      const inherited = inheritedAtUse.get(node.span.start);
      if (inherited && node.expression === inherited.expression) {
        return { node, references: inherited.references.map(reference => ({ ...reference, span: node.span })) };
      }
      const expression = lowerGeometryProperties(node.expression);
      return { node: { ...node, expression: expression.node }, references: expression.references };
    }
    if (node.kind === "valueIf") {
      const condition = lowerGeometryProperties(node.condition);
      const thenBranch = lowerGeometryProperties(node.thenBranch);
      const elseBranch = lowerGeometryProperties(node.elseBranch);
      return {
        node: { ...node, condition: condition.node, thenBranch: thenBranch.node, elseBranch: elseBranch.node },
        references: [...condition.references, ...thenBranch.references, ...elseBranch.references]
      };
    }
    if (node.kind === "valueMatch") {
      const scrutinee = lowerGeometryProperties(node.scrutinee);
      const arms = node.arms.map((arm) => {
        const id = arm.binderId;
        const added = id !== undefined && !enclosingMatchBinderIds.has(id);
        if (added) enclosingMatchBinderIds.set(id, id);
        const geometrySource = scrutinee.node.kind === "optionalMember" && scrutinee.node.target?.kind === "geometryPresence"
          ? scrutinee.node.target.target : undefined;
        const previous = id ? scalarGeometryMatchTargets.get(id) : undefined;
        if (id && geometrySource && arm.label === "some") scalarGeometryMatchTargets.set(id,geometrySource);
        try { return { arm, lowered: lowerGeometryProperties(arm.expression) }; }
        finally {
          if (id && geometrySource) {
            if (previous) scalarGeometryMatchTargets.set(id,previous); else scalarGeometryMatchTargets.delete(id);
          }
          if (added) enclosingMatchBinderIds.delete(id);
        }
      });
      return {
        node: {
          ...node,
          scrutinee: scrutinee.node,
          arms: arms.map(({ arm, lowered }) => ({ ...arm, expression: lowered.node }))
        },
        references: [scrutinee.references, ...arms.map(({ lowered }) => lowered.references)].flat()
      };
    }
    if (node.kind === "call") {
      const args = node.args.map((argument, argumentIndex) => {
        if (argument.kind === "geometryReference" || argument.kind === "geometryEndpoint") {
          if(argument.target?.kind==="loopMemberGeometry"){
            const index=argument.target.index?lowerGeometryProperties(argument.target.index):undefined;
            const runtime=loopMemberRuntimeFor?.(argument.target.source);
            return {node:{...argument,target:{...argument.target,index:index?.node??null,...(runtime?{runtime}:{})}},references:index?.references??[]};
          }
          const occurrence = geometryBuiltinForCallArgument(node, argumentIndex);
          const operand=occurrence?.reference.target?unwrapModuleGeometrySourceTarget(occurrence.reference.target):undefined;
          const binder=operand?.target.kind==="geometryValueForBinder"?operand.target.binderId:undefined;
          const bound=binder?scalarGeometryMatchTargets.get(binder):undefined;
          const loweredTarget=bound&&occurrence?{
            ...bound,geometryType:occurrence.endpointKey?"path" as const:occurrence.expectedGeometryType,
            ...(operand?.pointKey?{pointKey:operand.pointKey}:{})
          }:(occurrence?geometryBuiltinForTarget?.(occurrence):undefined);
          // The checked argument owns its typed index in the actual consumer
          // scope. Geometry-owner resolution may have separately lowered the
          // same index in the producer scope (without root input bindings).
          // Preserve only an index authored by this operand; a public export
          // can instead carry the foreign declaration's index and binding.
          const authoredIndex = argument.target &&
            (argument.target.kind === "forGroupOccurrence" || argument.target.kind === "geometryCollectionIndex") &&
            loweredTarget?.kind === argument.target.kind &&
            (operand?.target.kind === "forGroupOccurrence" || operand?.target.kind === "collectionIndex")
            ? argument.target.index : undefined;
          const loweredIndex = authoredIndex ? lowerGeometryProperties(authoredIndex) : undefined;
          const target = loweredTarget && loweredIndex &&
            (loweredTarget.kind === "forGroupOccurrence" || loweredTarget.kind === "geometryCollectionIndex")
            ? { ...loweredTarget, index: loweredIndex.node } : loweredTarget;
          return {
            node: { ...argument, target: target ?? null },
            references: loweredIndex?.references ?? [] as InitializerReference[]
          };
        }
        const lowered = lowerGeometryProperties(argument.expression);
        return { node: { ...argument, expression: lowered.node }, references: lowered.references };
      });
      return {
        node: { ...node, args: args.map((argument) => argument.node) },
        references: args.flatMap((argument) => argument.references)
      };
    }
    return { node, references: [] };
  };
  // Captured match binders already live in the enclosing evaluator frame.
  // Keep their canonical ID in the typed operand, not as a catalog dependency.
  const scalarDependencyReferences = references.filter((reference) =>
    !reference.optionalCollectionMatch && !reference.optionalGeometryMatch && !capturedMatchBinder(reference));
  const resolutions = scalarDependencyReferences.map((reference) => bindingResolutionFor(
    reference.target && ["parameter", "recordField", "moduleLocal", "documentBinding", "iteration", "valueForBinder", "deferredModuleScalarExport"].includes(reference.target.kind)
      ? bindingForTarget(reference.target as ModuleScalarSourceTarget, reference.name, reference.span.start)
      : undefined,
    reference.name,
    reference.span.start
  ));
  const initializerReferences: InitializerReference[] = scalarDependencyReferences.map((reference, index) => ({
    fromBindingId: "",
    occurrenceIndex: index,
    name: reference.name,
    span: reference.span,
    resolution: resolutions[index]
  }));
  const localValueForBinderIds = new Set(semantic.references.flatMap((reference) => {
    if (reference.target?.kind !== "valueForBinder") return [];
    const binding = bindingForTarget(reference.target, reference.name, reference.span.start);
    return binding ? [binding.id] : [];
  }));
  // The caller fills fromBindingId after the owning binding is known. Keep a
  // catalog touch here so a missing target fails at the same lowering boundary
  // rather than being rediscovered by a runtime name lookup.
  for (const resolution of resolutions) {
    if (resolution.kind === "resolved" &&
      !catalogBindings.has(resolution.binding.id) &&
      !localValueForBinderIds.has(resolution.binding.id)) {
      throw new Error(`moduleScalarRuntime: lowered reference ${resolution.binding.id} is not in the combined catalog`);
    }
  }
  const lowered = lowerGeometryProperties(checked.typed);
  const unavailableAuthoredProperties = semantic.geometryProperties.filter(property =>
    property.authoredModuleMember && (!geometryPropertyReferences.get(property.span.start) ||
      checked.diagnostics.some(diagnostic => diagnostic.span.start >= property.span.start && diagnostic.span.end <= property.span.end))
  ).map(property => property.span);
  const unavailableAuthoredGuards = (semantic.optionalMembers ?? []).filter(guard =>
    guard.authoredOperator && ((!optionalMemberReferences.get(guard.span.start)?.target &&
      !optionalMemberReferences.get(guard.span.start)?.provenAbsent &&
      !optionalMemberReferences.get(guard.span.start)?.iterationFieldBindingId) ||
      checked.diagnostics.some(diagnostic => diagnostic.span.start >= guard.span.start && diagnostic.span.end <= guard.span.end))
  ).map(guard => guard.span);
  const unavailableSourceNames = checked.diagnostics.filter(diagnostic => diagnostic.code === "source-name-unresolved")
    .map(diagnostic => diagnostic.span);
  return {
    expression: lowered.node,
    ...(unavailableSourceNames.length ? { unavailableSourceNames } : {}),
    ...(unavailableAuthoredGuards.length ? { unavailableAuthoredGuards } : {}),
    ...(unavailableAuthoredProperties.length ? { unavailableAuthoredProperties } : {}),
    ...(rootInputReferences.size || indexedRootInputs.size ? { hasRootNumericInputSlot: true as const } : {}),
    references: [...initializerReferences, ...lowered.references.map((reference, index) => ({
      ...reference,
      occurrenceIndex: initializerReferences.length + index
    }))]
  };
};

const elementForBody = (
  materialization: ModuleMaterialization,
  path: readonly string[],
  sourceStatementId: string
): { elementId: ElementId; statement: DslStatement } | undefined => {
  const entry = materialization.executionStatements.find((candidate) =>
    candidate.origin?.kind === "moduleBody" &&
    candidate.origin.sourceStatementId === sourceStatementId &&
    pathKey(candidate.runtimeInstancePath ?? candidate.instancePath) === pathKey(path)
  );
  return entry ? { elementId: entry.runtimeElementId, statement: entry.statement } : undefined;
};

const instanceElement = (
  materialization: ModuleMaterialization,
  path: readonly string[]
): ElementId | undefined => materialization.executionStatements.find((entry) =>
  entry.origin?.kind === "moduleInstance" && pathKey(entry.runtimeInstancePath ?? entry.instancePath) === pathKey(path)
)?.runtimeElementId;

const propertySourceFor = (
  element: CadElement,
  parameterKey: string,
  semantic: ModuleScalarExpressionSemantic,
  loweredExpression: TypedScalarExpression
): ScalarValueSource | undefined => {
  if (semantic.references.length === 0 && !semantic.staticNames?.length && parameterKey !== "visible") return undefined;
  const parameter = findParameterDefinition(element, parameterKey);
  const expectedType = scalarTypeForParameterDefinition(parameter);
  const loweredType = loweredExpression.type && !isDslOptionalValueType(loweredExpression.type) ? loweredExpression.type : null;
  if (!expectedType || expectedType.kind === "number" || !loweredType ||
      !isScalarTypeAssignable(loweredType, expectedType)) return undefined;
  if (loweredExpression.kind === "reference" && loweredExpression.bindingId !== null && semantic.references.length === 1) {
    const reference = semantic.references[0];
    return {
      kind: "binding",
      bindingId: loweredExpression.bindingId,
      type: loweredType,
      span: reference.span,
      nameSpan: reference.nameSpan,
      name: reference.name
    };
  }
  return { kind: "expression", expression: loweredExpression, type: loweredType, span: semantic.ast.span };
};

/**
 * Lowers Task 3 module scalar targets into the ordinary typed scalar
 * catalog/program/version graph. It deliberately receives semantic targets
 * && materialized identities; it never performs a second lexical lookup.
 */
export const compileModuleScalarRuntime = ({
  statements,
  stableStatementIdByIndex,
  moduleSemanticAnalysis,
  moduleMaterialization,
  documentBindingAnalysis,
  unavailableIterationRecordFields = [],
  documentScalarProgram,
  rootCarryScalarInitializers,
  documentScalarSourceName,
  documentRecordDefaultAnalysis,
  numericConstructionInputs,
  geometryCarryOperandValues = [],
  collectionCarryInputs = [],
  collectionCarryValues = [],
  collectionCarrySemanticValues = [],
  geometryCollectionCarryInputs = [],
  reconciledContainers,
  includeStatement,
  elements,
  sourceScopeIndex,
  sourceNamespace,
  moduleGeometryRuntime,
  moduleRuntimeContext,
  drawingModifiers,
  transformationRecipes
}: {
  statements: readonly DslStatement[];
  stableStatementIdByIndex: ReadonlyMap<number, string>;
  moduleSemanticAnalysis: ModuleSemanticAnalysis;
  moduleMaterialization: ModuleMaterialization;
  documentBindingAnalysis?: BindingAnalysis;
  unavailableIterationRecordFields?: readonly BindingId[];
  documentScalarProgram?: ScalarProgram;
  rootCarryScalarInitializers?: ReadonlyMap<BindingId,TypedScalarExpression>;
  documentScalarSourceName?: (bindingId: BindingId) => string | null | undefined;
  documentRecordDefaultAnalysis?: import("./typedDeclarationAnalysis").TypedDeclarationAnalysis;
  numericConstructionInputs?: Pick<ReturnType<typeof import("../dsl/rootNumericConstructionInputs").rootNumericConstructionInputs>, "resolveUnindexedSlot" | "occurrenceProperty" | "occurrenceTargetsForStatement">;
  geometryCarryOperandValues?: readonly import("../dsl/moduleSemanticTypes").ModuleGeometryValueSemantic[];
  collectionCarryInputs?: readonly (ImmutableCollectionCarry & {
    ownerStatementId: string;
    ownerStatementIndex: number;
    carryName: string;
  })[];
  collectionCarryValues?: readonly ScalarProgramCollection[];
  collectionCarrySemanticValues?: readonly GenericArrayValueSemantic[];
  geometryCollectionCarryInputs?: readonly (ImmutableGeometryCollectionCarry & {
    ownerDocumentId?: import("../document/multiDocumentPrimitives").DocumentId;
    ownerStatementId: string;
    ownerStatementIndex: number;
    carryName: string;
  })[];
  reconciledContainers: ReconciledCadContainerInput;
  includeStatement?: (statement: DslStatement, statementIndex: number) => boolean;
  elements: readonly CadElement[];
  /** Complete source lexical index, including inert module bodies. */
  sourceScopeIndex?: LexicalScopeIndex;
  /** Complete source namespace, including record identities and root backing fields. */
  sourceNamespace?: SourceLexicalNamespaceIndex;
  /** Task 7 stable geometry target lowering; no runtime name lookup. */
  moduleGeometryRuntime?: ModuleGeometryRuntimeCompilation;
  /** Exact graph/semantic owner for imported module source execution. */
  moduleRuntimeContext?: ModuleRuntimeContext;
  drawingModifiers?: readonly DrawingModifierDefinition[];
  transformationRecipes?: readonly TransformationRecipe[];
}): ModuleScalarRuntimeCompilation => {
  const include = includeStatement ?? ((_statement, index) => isCompilableDslStatement(statements, index));
  const baseScopeIndex = documentBindingAnalysis?.catalog.scopeIndex ?? buildLexicalScopeIndexFromStatements(statements, stableStatementIdByIndex, include);
  const adapter = buildDslBindingAdapterSeeds({
    statements,
    scopeIndex: baseScopeIndex,
    stableStatementIdByIndex,
    reconciledContainers
  });
  const baseCatalog = documentBindingAnalysis?.catalog ?? buildBindingCatalog({
    scopeIndex: baseScopeIndex,
    stableStatementIdByIndex,
    iterationBindings: adapter.iterationBindings,
    containerIndex: adapter.containerIndex
  });
  const sourceOwnedBindingsByStatementIndex = new Map<number, Binding[]>();
  const sourceLaneOrdinalByBindingId = new Map<BindingId, number>();
  const sourceLaneOrdinalByStatementIndex = new Map<number, Map<Binding["kind"], number>>();
  for (const binding of baseCatalog.bindings) {
    if (binding.catalogOrder !== "append") {
      const laneOrdinals = sourceLaneOrdinalByStatementIndex.get(binding.statementIndex) ?? new Map<Binding["kind"], number>();
      const sourceOrder = laneOrdinals.get(binding.kind) ?? 0;
      if (binding.catalogOrder === "source") sourceLaneOrdinalByBindingId.set(binding.id, sourceOrder);
      laneOrdinals.set(binding.kind, sourceOrder + 1);
      sourceLaneOrdinalByStatementIndex.set(binding.statementIndex, laneOrdinals);
    }
    if (binding.kind === "typed" && binding.resolutionMode === "preResolvedOnly" && binding.catalogOrder === "source") {
      const bucket = sourceOwnedBindingsByStatementIndex.get(binding.statementIndex) ?? [];
      bucket.push(binding);
      sourceOwnedBindingsByStatementIndex.set(binding.statementIndex, bucket);
    }
  }

  const rootRecordPlan = sourceNamespace?.recordSemanticAnalysis && sourceNamespace
    ? planRecordScalarLowering({ analysis: sourceNamespace.recordSemanticAnalysis, sourceNamespace })
    : undefined;

  const contextsByKey = new Map<string, InstanceContext>();
  type GeometryEndpointDiagnosticOwner = {
    documentId?: DocumentId;
    statementId?: StatementIdentity;
    documentStatementIndex?: number;
    rootStatementIndex?: number;
    line?: number;
  };
  const unresolvedGeometryEndpointArguments = new Map<string, {
    occurrence: ModuleGeometryBuiltinArgumentSemantic;
    owner?: GeometryEndpointDiagnosticOwner;
  }>();
  const geometryEndpointOccurrenceIds = new WeakMap<ModuleGeometryBuiltinArgumentSemantic, number>();
  let nextGeometryEndpointOccurrenceId = 0;
  const rootDocumentId = moduleRuntimeContext?.rootDocumentId ?? moduleSemanticAnalysis.documentId;
  const rootStatementIndexByIdentity = new Map(
    [...stableStatementIdByIndex].map(([statementIndex, statementId]) => [statementId, statementIndex] as const)
  );
  const expressionHasGeometryEndpoint = (
    expression: ModuleScalarExpressionSemantic | null | undefined,
    occurrence: ModuleGeometryBuiltinArgumentSemantic
  ) => expression?.geometryBuiltinArguments.some((candidate) => candidate === occurrence) ?? false;
  const recordUnresolvedGeometryEndpoint = (
    occurrence: ModuleGeometryBuiltinArgumentSemantic,
    owner?: GeometryEndpointDiagnosticOwner
  ) => {
    if (!occurrence.endpointKey || !occurrence.reference.target ||
        (occurrence.reference.resolution !== "resolved" && occurrence.reference.resolution !== "deferred")) return;
    let occurrenceId = geometryEndpointOccurrenceIds.get(occurrence);
    if (occurrenceId === undefined) {
      occurrenceId = nextGeometryEndpointOccurrenceId;
      nextGeometryEndpointOccurrenceId += 1;
      geometryEndpointOccurrenceIds.set(occurrence, occurrenceId);
    }
    unresolvedGeometryEndpointArguments.set(
      JSON.stringify([owner?.documentId ?? null, owner?.statementId ?? null, occurrenceId]),
      {
        occurrence,
        ...(owner ? { owner } : {})
      }
    );
  };
  const rootGeometryEndpointOwnerFor = (
    occurrence: ModuleGeometryBuiltinArgumentSemantic
  ): GeometryEndpointDiagnosticOwner | undefined => {
    const ownerFor = (statementId: StatementIdentity, statementIndex: number | undefined): GeometryEndpointDiagnosticOwner => ({
      ...(rootDocumentId ? { documentId: rootDocumentId } : {}),
      statementId,
      ...(statementIndex !== undefined ? { documentStatementIndex: statementIndex } : {}),
      ...(statementIndex !== undefined ? { rootStatementIndex: statementIndex } : {}),
      ...(statementIndex !== undefined ? { line: statements[statementIndex]?.line } : {})
    });
    for (const [statementId, site] of moduleSemanticAnalysis.rootScalarExpressionsByStatementId) {
      if (!expressionHasGeometryEndpoint(site.expression, occurrence)) continue;
      return ownerFor(statementId, rootStatementIndexByIdentity.get(statementId));
    }
    for (const [statementId, sites] of moduleSemanticAnalysis.rootElementScalarExpressionsByStatementId) {
      if (!sites.some((site) => expressionHasGeometryEndpoint(site.expression, occurrence))) continue;
      return ownerFor(statementId, rootStatementIndexByIdentity.get(statementId));
    }
    for (const [statementId, recordValue] of moduleSemanticAnalysis.rootRecordValuesByStatementId) {
      if (!recordValue.fieldExpressions.some((field) => expressionHasGeometryEndpoint(field.expression, occurrence))) continue;
      return ownerFor(statementId, recordValue.value.statementIndex);
    }
    for (const mapped of moduleSemanticAnalysis.mappedRecordCollectionBodies) {
      if (!mapped.fields.some((field) => expressionHasGeometryEndpoint(field.body, occurrence))) continue;
      return ownerFor(mapped.statementId, mapped.statementIndex);
    }
    return undefined;
  };
  const moduleGeometryEndpointOwnerFor = (
    occurrence: ModuleGeometryBuiltinArgumentSemantic,
    context: InstanceContext
  ) => {
    const expressionOwners: Array<{ statementId: StatementIdentity; statementIndex: number; expression: ModuleScalarExpressionSemantic | null | undefined }> = [
      ...context.definition.bodyStatements.flatMap((body) => body.scalarExpressions.map((site) => ({
        statementId: body.statementId,
        statementIndex: body.statementIndex,
        expression: site.expression
      }))),
      ...context.definition.localScalars.map((scalar) => ({
        statementId: scalar.statementId,
        statementIndex: scalar.statementIndex,
        expression: scalar.initializer
      })),
      ...(context.definition.mappedScalarCollectionBodies ?? []).map((mapped) => ({
        statementId: mapped.statementId,
        statementIndex: mapped.statementIndex,
        expression: mapped.body
      })),
      ...(context.definition.mappedRecordCollectionBodies ?? []).flatMap((mapped) => mapped.fields.map((field) => ({
        statementId: mapped.statementId,
        statementIndex: mapped.statementIndex,
        expression: field.body
      }))),
      ...context.definition.recordValues.flatMap((recordValue) => recordValue.fieldExpressions.flatMap((field) =>
        field.expression ? [{
          statementId: recordValue.value.statementId,
          statementIndex: recordValue.value.statementIndex,
          expression: field.expression
        }] : []
      )),
      ...(context.definition.immutableCarries ?? []).flatMap((carry) => [carry.initializer, carry.next].flatMap((expression) =>
        expression ? [{
          statementId: carry.statementId,
          statementIndex: carry.statementIndex,
          expression
        }] : []
      ))
    ];
    const sourceOwner = expressionOwners.find((candidate) => expressionHasGeometryEndpoint(candidate.expression, occurrence));
    if (!sourceOwner) return undefined;
    const documentId = context.definitionDocumentId ?? context.definition.documentId ??
      (moduleRuntimeContext ? undefined : rootDocumentId);
    const sourceStatements = moduleRuntimeContext?.documentFor(documentId)?.statements ??
      (documentId === rootDocumentId ? statements : undefined);
    const sourceIsRootDocument = moduleRuntimeContext
      ? documentId !== undefined && documentId === moduleRuntimeContext.rootDocumentId
      : documentId === rootDocumentId;
    return {
      ...(documentId ? { documentId } : {}),
      statementId: sourceOwner.statementId,
      documentStatementIndex: sourceOwner.statementIndex,
      ...(sourceIsRootDocument
        ? { rootStatementIndex: sourceOwner.statementIndex }
        : {}),
      ...(sourceStatements?.[sourceOwner.statementIndex]
        ? { line: sourceStatements[sourceOwner.statementIndex]!.line }
        : {})
    } satisfies GeometryEndpointDiagnosticOwner;
  };
  const allBindingInfos: BindingInfo[] = [];
  const foreignSourceScalars = new Map<import("../document/multiDocumentPrimitives").DocumentId, ForeignSourceScalars>();
  if (moduleRuntimeContext) {
    for (const document of moduleRuntimeContext.documentsById.values()) {
      if (document.documentId === moduleRuntimeContext.rootDocumentId) continue;
      const compilation = analyzeTypedDeclarations({
        statements: document.statements,
        stableStatementIdByIndex: document.statementIdByStatementIndex,
        reconciledContainers: { elementIdByStatementIndex: new Map(), elements: [] },
        spans: {
          sourceMap: moduleRuntimeContext.graph.nodes.get(document.documentId)!.artifact.parsed.sourceMap,
          logicalStatementByRangeFrom: moduleRuntimeContext.graph.nodes.get(document.documentId)!.artifact.parsed.logicalStatementByRangeFrom
        },
        // A saved dependency contributes lexical values, not its formal
        // output consumers. A layout/print/SVG fast-path trigger would
        // otherwise request a CAD container index for this source-only pass.
        includeStatement: (statement, statementIndex) =>
          statement.kind !== "layout" && statement.kind !== "print" && statement.kind !== "svg" &&
          isCompilableDslStatement(document.statements, statementIndex),
        sourceNamespace: document.sourceLexicalNamespace,
        collectScalarSourceNames: moduleSemanticAnalysis.stagedRootScalarReferenceRoles
      });
      if (!compilation.analysis) continue;
      const bindingIdByLocalId = new Map<BindingId, BindingId>();
      for (const binding of compilation.analysis.bindingAnalysis.catalog.bindings) {
        if (binding.kind !== "typed") continue;
        bindingIdByLocalId.set(binding.id, foreignDocumentBindingId(String(document.documentId), binding.id));
      }
      foreignSourceScalars.set(document.documentId, {
        documentId: document.documentId,
        analysis: compilation.analysis,
        program: lowerScalarProgram(compilation.analysis),
        bindingIdByLocalId,
        sourceNamespace: document.sourceLexicalNamespace
      });
    }
  }
  for (const foreign of foreignSourceScalars.values()) {
    for (const binding of foreign.analysis.bindingAnalysis.catalog.bindings) {
      const declaredType = scalarTypeOfDslValueType(binding.declaredType);
      if (binding.kind !== "typed" || declaredType === null || foreign.bindingIdByLocalId.get(binding.id) === undefined) continue;
      const id = foreign.bindingIdByLocalId.get(binding.id)!;
      const scopeId = baseScopeIndex.rootScopeId;
      allBindingInfos.push({
        id,
        declarationVersionId: `module-document-declaration:${encodeIdentityTuple([String(foreign.documentId), binding.id])}`,
        name: binding.name,
        type: declaredType,
        bindingKind: "const",
        scopeId,
        sourceScopeId: binding.effectiveScopeId,
        contextKey: scopeId,
        statementId: moduleRuntimeContext?.documentFor(foreign.documentId)?.statementIdByStatementIndex.get(binding.statementIndex) ?? binding.id,
        statementIndex: binding.statementIndex
      });
    }
  }
  const runtimeContextForSourceInstance = (
    current: InstanceContext | null,
    instanceStatementId: string,
    instanceDocumentId?: import("../document/multiDocumentPrimitives").DocumentId
  ): InstanceContext | undefined => {
    const sourceDocumentId = instanceDocumentId ?? current?.definitionDocumentId ?? moduleRuntimeContext?.rootDocumentId;
    const target = moduleRuntimeContext?.instanceFor(sourceDocumentId ? {
      documentId: sourceDocumentId,
      localIdentity: instanceStatementId
    } : undefined) ?? moduleSemanticAnalysis.instancesByStatementId.get(instanceStatementId);
    if (!target) return undefined;
    if (target.callerModuleDefinitionStatementId === null) {
      const path = moduleRuntimeContext
        ? moduleRuntimeContext.runtimePathForInstance([], target)
        : [instanceStatementId];
      return contextsByKey.get(pathKey(path));
    }
    let owner: InstanceContext | undefined = current ?? undefined;
    while (owner) {
      if (owner.definition.statementId === target.callerModuleDefinitionStatementId &&
          (!target.identity || owner.definitionDocumentId === target.identity.documentId)) {
        const path = moduleRuntimeContext
          ? moduleRuntimeContext.runtimePathForInstance(owner.path, target)
          : [...owner.path, instanceStatementId];
        return contextsByKey.get(pathKey(path));
      }
      owner = owner.parentKey ? contextsByKey.get(owner.parentKey) : undefined;
    }
    return undefined;
  };
  // Bind an already resolved map-binder target to one canonical source member.
  // Geometry constructions and collection-field expressions share this adapter.
  const bindRecordValueBinder = <T,>(value: T, binderId: string, source: ModuleRecordSourceTarget | null): T => {
    const visit = (node: unknown): unknown => {
      if (Array.isArray(node)) return node.map(visit);
      if (!node || typeof node !== "object") return node;
      if ("kind" in node && node.kind === "recordValueForBinder" && "binderId" in node && node.binderId === binderId) return source ?? node;
      return Object.fromEntries(Object.entries(node).map(([key, child]) => [key, visit(child)]));
    };
    return visit(value) as T;
  };

  const constructorFieldAtPath = (
    fields: readonly import("../dsl/moduleSemanticTypes").ModuleRecordConstructorFieldSemantic[],
    path: readonly RecordFieldIdentity[]
  ): import("../dsl/moduleSemanticTypes").ModuleRecordConstructorFieldSemantic | null => {
    let currentFields = fields;
    for (const [index, wanted] of path.entries()) {
      const current = currentFields.find((candidate) => candidate.field.fieldIndex === wanted.fieldIndex);
      if (!current) return null;
      if (index === path.length - 1) return current;
      if (current.valueExpression?.kind === "record" && (current.valueExpression.expression?.kind === "reference" || current.valueExpression.expression?.kind === "none")) return current;
      if (current.valueExpression?.kind !== "record" || current.valueExpression.expression?.kind !== "constructor") return null;
      currentFields = current.valueExpression.expression.constructor.fields;
    }
    return null;
  };
  const recordFieldPathsFor = (
    recordDefinition: import("../dsl/recordSemanticAnalysis").RecordDefinitionSemantic,
    recordAnalysis: import("../dsl/recordSemanticAnalysis").RecordSemanticAnalysis | undefined,
    prefix: readonly RecordFieldIdentity[] = []
  ): readonly { field: import("../dsl/recordSemanticAnalysis").RecordFieldSemantic; path: readonly RecordFieldIdentity[]; valueType: DslValueType }[] => recordDefinition.fields.flatMap((field) => {
    const path = [...prefix, field.identity];
    if (!isDslRecordValueType(field.type)) return [{ field, path, valueType: field.type }];
    const nested = recordAnalysis?.definitionsByStatementId.get(field.type.identity ?? "");
    return nested ? recordFieldPathsFor(nested, recordAnalysis, path) : [];
  });
  const recordFieldValueExpressionAt = (
    expression: ModuleRecordValueExpressionSemantic,
    fieldPath: readonly RecordFieldIdentity[],
    geometryType?: ModuleGeometryInterfaceType,
    valueType?: DslValueType
  ): ModuleRecordFieldValueExpressionSemantic | null => {
    if (expression.kind === "reference" && valueType && isDslArrayValueType(valueType)) {
      const target = expression.reference.target;
      const sourceFieldPath = [...(expression.reference.fieldProjection?.fields.map(field => field.identity) ?? []), ...fieldPath];
      const sourceId = target?.kind === "recordValue" ? target.statementId : target?.kind === "recordValueForBinder" ? target.binderId : null;
      if (sourceId) return { kind: "collection", valueType, value: {
        kind: "alias", valueType, sourceSpan: expression.span,
        targetValueId: recordFieldContentsCollectionValueIdFor(recordValueCollectionIdFor([], sourceId), sourceFieldPath)
      } };
    }
    if (expression.kind === "none" && geometryType) return { kind: "geometry", expression: { kind: "none", span: expression.span } };
    if ((expression.kind === "reference" || expression.kind === "collectionIndex") && geometryType && expression.reference.target) {
      const field = fieldPath.at(-1)!;
      return { kind: "geometry", expression: { kind: "reference", span: expression.span, reference: {
        source: expression.reference.source, span: expression.span, expectedGeometryKind: geometryType === "point" ? "point" : "line",
        role: geometryType === "point" ? "pointReference" : "lineReference", coordinate: null, resolution: "resolved",
        target: { kind: "recordFieldValue", record: expression.reference.target, field, fieldName: "", fieldPath: [...(expression.reference.fieldProjection?.fields.map(field => field.identity) ?? []), ...fieldPath],
          valueType: { kind: geometryType } }
      } } };
    }
    if (expression.kind === "constructor") {
      const field = expression.constructor.fields.find((candidate) => candidate.field.fieldIndex === fieldPath[0]?.fieldIndex);
      if (!field?.valueExpression) return null;
      if (fieldPath.length === 1) return field.valueExpression;
      if (field.valueExpression.kind !== "record" || !field.valueExpression.expression) return null;
      return recordFieldValueExpressionAt(field.valueExpression.expression, fieldPath.slice(1), geometryType, valueType);
    }
    if (expression.kind === "if") {
      const thenValue = expression.thenBranch ? recordFieldValueExpressionAt(expression.thenBranch, fieldPath, geometryType) : null;
      const elseValue: ModuleRecordFieldValueExpressionSemantic | null = expression.elseBranch
        ? recordFieldValueExpressionAt(expression.elseBranch, fieldPath, geometryType)
        : geometryType ? { kind: "geometry", expression: { kind: "none", span: expression.span } } : null;
      return thenValue?.kind === "geometry" && thenValue.expression &&
        elseValue?.kind === "geometry" && elseValue.expression && expression.condition
        ? {
            kind: "geometry",
            expression: {
              kind: "if",
              span: expression.span,
              condition: expression.condition,
              thenBranch: thenValue.expression,
              elseBranch: elseValue.expression
            }
          }
        : null;
    }
    if (expression.kind === "match") {
      if (!expression.scrutinee) return null;
      const arms = expression.arms.map((arm) => {
        const value = arm.expression ? recordFieldValueExpressionAt(arm.expression, fieldPath, geometryType) : null;
        return value?.kind === "geometry" && value.expression
          ? { label: arm.label, labelSpan: arm.labelSpan, expression: value.expression }
          : null;
      });
      return arms.every((arm) => arm !== null)
        ? {
            kind: "geometry",
            expression: {
              kind: "match",
              span: expression.span,
              scrutinee: expression.scrutinee,
              arms: arms as { label: string; labelSpan: import("../dsl/dslTypes").DslSpan; expression: import("../dsl/moduleSemanticTypes").ModuleGeometryValueExpressionSemantic }[]
            }
          }
        : null;
    }
    return null;
  };
  const contextCandidatesFor = (current: InstanceContext): InstanceContext[] => {
    const candidates: InstanceContext[] = [];
    let cursor: InstanceContext | undefined = current;
    while (cursor) {
      candidates.push(cursor);
      cursor = cursor.parentKey ? contextsByKey.get(cursor.parentKey) : undefined;
    }
    return candidates;
  };
  function recordTargetForGenericArraySourceTarget(
      target: import("../dsl/geometryArraySemanticAnalysis").GenericArraySourceTarget,
      context: InstanceContext | null
    ): ModuleRecordSourceTarget | null {
      const recordAnalysis = (context ? sourceNamespaceForContext(context) : sourceNamespace)?.recordSemanticAnalysis;
      if (target.kind === "recordValue") {
        const recordValue = recordAnalysis?.valuesByStatementId.get(target.statementId);
        return recordValue?.typeIdentity
          ? {
              kind: "recordValue",
              statementId: target.statementId,
              statementIndex: target.statementIndex,
              typeIdentity: recordValue.typeIdentity
            }
          : null;
      }
      if (target.kind === "moduleParameterValue") {
        const parameter = recordAnalysis?.moduleParameters.find((candidate) =>
          candidate.definitionStatementId === target.definitionStatementId && candidate.parameterIndex === target.parameterIndex
        );
        return parameter?.typeIdentity
          ? {
              kind: "recordParameter",
              definitionStatementId: target.definitionStatementId,
              parameterIndex: target.parameterIndex,
              typeIdentity: parameter.typeIdentity
            }
          : null;
      }
      return null;
  }

  function recordCollectionSourceFor(
    collectionValueId: string,
    context: InstanceContext | null,
    seen: ReadonlySet<string> = new Set()
  ): { value: import("../dsl/geometryArraySemantics").DslArraySemanticValue<import("../dsl/geometryArraySemanticAnalysis").GenericArraySourceTarget>; context: InstanceContext | null; sourceValueId?: string } | null {
    const key = `${pathKey(context?.path ?? [])}:${collectionValueId}`;
    if (seen.has(key)) return null;
    const nextSeen = new Set([...seen, key]);
    const deferred = parseGeometryArrayDeferredModuleExportId(collectionValueId);
    if (deferred) {
      const child = runtimeContextForSourceInstance(context, deferred.instanceStatementId);
      const exported = child?.definition.exports.find(candidate => candidate.kind === "collection" && candidate.name === deferred.exportName);
      const sourceId=child&&exported?.kind==="collection"?moduleCollectionExportSourceValueIdFor(child.definition,exported):undefined;
      return child&&sourceId?recordCollectionSourceFor(sourceId,child,nextSeen):null;
    }
    const parameterMatch = /^(.*):parameter:(\d+)$/.exec(collectionValueId);
    if (parameterMatch && context) {
      const owner = contextCandidatesFor(context).find(candidate => candidate.definition.statementId === parameterMatch[1]);
      const binding = owner?.instance.parameterBindings.find(candidate => candidate.parameterIndex === Number(parameterMatch[2]));
      const callerContext = binding?.state === "supplied" ? owner?.parentKey ? contextsByKey.get(owner.parentKey) ?? null : null : owner ?? null;
      if (binding?.value?.kind === "collectionLiteral") return { value: binding.value.value, context: callerContext };
      if (binding?.value?.kind === "collection") return recordCollectionSourceFor(binding.value.targetValueId, callerContext, nextSeen);
    }
    const analyses = [context ? sourceNamespaceForContext(context)?.geometryArraySemanticAnalysis : undefined, sourceNamespace?.geometryArraySemanticAnalysis];
    const value = analyses.map(analysis => analysis?.genericValuesByStatementId.get(collectionValueId)).find(candidate => candidate !== undefined)?.value;
    return value ? { value, context, sourceValueId: collectionValueId } : null;
  }

  function recordTargetForCollectionMember(
    collectionValueId: string,
    index: number,
    context: InstanceContext | null,
    seen: ReadonlySet<string> = new Set()
  ): ModuleRecordSourceTarget | null {
      const visitKey = `${collectionValueId}:${index}`;
      if (seen.has(visitKey)) return null;
      const nextSeen = new Set([...seen, visitKey]);
      const source = recordCollectionSourceFor(collectionValueId, context);
      if (!source) return null;
      context = source.context;
      const genericValue = source.value;
      if (genericValue.kind === "alias") {
        return recordTargetForCollectionMember(genericValue.targetValueId, index, context, nextSeen);
      }
      if (genericValue.kind === "literal") {
        const member = genericValue.members[index];
        return member ? recordTargetForGenericArraySourceTarget(member.target, context) : null;
      }
      if (genericValue.kind === "map" && genericValue.sourceElementType.kind === "record" && genericValue.resultElementType.kind === "record") {
        const body = context
          ? context.definition.mappedRecordCollectionBodies?.find((candidate) => candidate.binderId === genericValue.binderId)
          : moduleSemanticAnalysis.mappedRecordCollectionBodies.find((candidate) => candidate.binderId === genericValue.binderId);
        if (body?.expression.kind === "reference" && body.expression.reference.target?.kind === "recordValueForBinder" && !body.expression.reference.fieldProjection) {
          return recordTargetForCollectionMember(genericValue.sourceValueId, index, context, nextSeen);
        }
      }
      return null;
  }


  const foreignRecordPlans = new Map<DocumentId, ReturnType<typeof planRecordScalarLowering>>();
  const foreignRecordFieldBindingIdFor = (
    target: Extract<ModuleRecordSourceTarget, { kind: "recordValue" }>,
    fieldPath: readonly RecordFieldIdentity[]
  ): BindingId | undefined => {
    const documentId = target.identity?.documentId;
    if (!documentId) return undefined;
    const foreign = foreignSourceScalars.get(documentId);
    const namespace = foreign?.sourceNamespace;
    const analysis = namespace?.recordSemanticAnalysis;
    if (!foreign || !namespace || !analysis) return undefined;
    const declarationId = target.identity?.localIdentity ?? target.statementId;
    const value = analysis.valuesByStatementId.get(declarationId);
    if (!value?.typeIdentity) return undefined;
    // The projection path was already nominally checked by Module semantics.
    // Resolve its field slots in the owner document's local identity space.
    const localPath: RecordFieldIdentity[] = [];
    let definition = analysis.definitionsByStatementId.get(value.typeIdentity);
    for (const segment of fieldPath) {
      const localField = definition?.fields.find(candidate => candidate.fieldIndex === segment.fieldIndex);
      if (!localField) return undefined;
      localPath.push(localField.identity);
      const type = dslRequiredValueTypeOf(localField.type);
      definition = isDslRecordValueType(type) ? analysis.definitionsByStatementId.get(type.identity ?? "") : undefined;
    }
    let plan = foreignRecordPlans.get(documentId);
    if (!plan) {
      plan = planRecordScalarLowering({ analysis, sourceNamespace: namespace });
      foreignRecordPlans.set(documentId, plan);
    }
    const localId = plan.fieldBindingIdsByAccessPathByValueStatementId.get(declarationId)?.get(recordFieldPathKey(localPath));
    return localId ? foreign.bindingIdByLocalId.get(localId) : undefined;
  };

  const recordFieldBindingIdForTarget = (
    target: ModuleRecordSourceTarget,
    field: RecordFieldIdentity,
    current: InstanceContext | null,
    fieldPath: readonly RecordFieldIdentity[] = [field]
  ): BindingId | undefined => {
    if (target.kind === "recordValueForBinder") {
      return moduleRecordCollectionBinderFieldIdForPath(current?.path ?? [], target.binderId, fieldPath);
    }
    if (target.kind === "recordValue") {
      if (current) {
        for (const candidate of contextCandidatesFor(current)) {
          const fields = candidate.recordValues.get(target.statementId);
          const bindingId = fieldPath.length === 1
            ? fields?.get(field.fieldIndex)?.id
            : candidate.recordValueFieldBindingsByPath.get(target.statementId)?.get(recordFieldPathKey(fieldPath))?.id;
          if (bindingId) return bindingId;
        }
      }
      if (target.identity && target.identity.documentId !== rootDocumentId) {
        return foreignRecordFieldBindingIdFor(target, fieldPath);
      }
      return fieldPath.length === 1
        ? rootRecordPlan?.fieldBindingIdsByValueStatementId.get(target.statementId)?.get(field.fieldIndex)
          ?? recordScalarBindingIdFor(target.statementId, field)
        : rootRecordPlan?.fieldBindingIdsByAccessPathByValueStatementId.get(target.statementId)?.get(recordFieldPathKey(fieldPath));
    }
    if (target.kind === "recordParameter") {
      if (!current) return undefined;
      const owner = contextCandidatesFor(current).find((candidate) => candidate.definition.statementId === target.definitionStatementId);
      if (!owner) return undefined;
      return fieldPath.length === 1
        ? owner.recordParameters.get(target.parameterIndex)?.get(field.fieldIndex)?.id
        : owner.recordParameterFieldBindingsByPath.get(target.parameterIndex)?.get(recordFieldPathKey(fieldPath))?.id;
    }
    if (target.kind === "recordCollectionIndex") {
      const index = target.index.ast.kind === "numberLiteral" ? target.index.ast.value : null;
      if (index === null || !Number.isInteger(index) || index < 0) return undefined;
      const member = target.members?.[index] ?? recordTargetForCollectionMember(target.collectionValueId, index, current);
      return member
        ? recordFieldBindingIdForTarget(member, field, current, fieldPath)
        : undefined;
    }
    if(target.kind==="loopMemberRecord")return undefined;
    const child = runtimeContextForSourceInstance(current, target.instanceStatementId, target.instanceIdentity?.documentId);
    const exported = child?.definition.exports.find((candidate) =>
      candidate.kind === "record" && candidate.name === target.exportName && candidate.exportedStatementId === target.exportedStatementId
    );
    return exported?.kind === "record"
      ? recordFieldBindingIdForTarget(
          exported.backingTarget,
          field,
          child ?? null,
          fieldPath
        )
      : undefined;
  };
  type ModuleComputedSlot = {
    bindingId: BindingId;
    templateId: BindingId;
    receiverBindings: ReadonlyMap<BindingId, BindingId>;
  };
  const computedSlotsByContext = new Map<InstanceContext, ModuleComputedSlot[]>();
  const computedDefinitionForField = (analysis: RecordSemanticAnalysis | null | undefined, field: RecordFieldIdentity) => {
    const owner = analysis?.definitionsByStatementId.get(field.recordStatementId);
    return owner?.computedFields?.some(candidate => candidate.fieldIndex === field.fieldIndex) ? owner : null;
  };
  const registerComputedConstructorSlots = (
    context: InstanceContext, analysis: RecordSemanticAnalysis | null | undefined,
    definition: RecordDefinitionSemantic, fields: readonly import("../dsl/moduleSemanticTypes").ModuleRecordConstructorFieldSemantic[],
    fieldBindingsByPath: ReadonlyMap<string, { id: BindingId }>
  ) => {
    if (!analysis) return;
    for (const { field, path } of scalarFieldPathsFor(definition, [], analysis)) {
      const owner = computedDefinitionForField(analysis, field);
      const bindingId = fieldBindingsByPath.get(recordFieldPathKey(path))?.id;
      if (!owner || !bindingId) continue;
      const prefix = path.slice(0, -1);
      // An inline constructor owns its computed initializer. A nested
      // reference/none owns a projection from its existing Record instead;
      // registering a second template would duplicate the scalar producer.
      if (prefix.length) {
        const parent = constructorFieldAtPath(fields, prefix)?.valueExpression;
        if (parent?.kind !== "record" || parent.expression?.kind !== "constructor") continue;
      }
      const symbolicReceiverId = recordComputedReceiverKeyFor(owner.statementId);
      const receiverBindings = new Map(scalarRecordFieldPaths(analysis, owner).flatMap(({ path: memberPath }) => {
        const id = fieldBindingsByPath.get(recordFieldPathKey([...prefix, ...memberPath]))?.id;
        return id ? [[recordScalarBindingIdForPath(symbolicReceiverId, memberPath), id] as const] : [];
      }));
      const slots = computedSlotsByContext.get(context) ?? [];
      slots.push({ bindingId, templateId: recordScalarBindingIdForPath(symbolicReceiverId, [field]), receiverBindings });
      computedSlotsByContext.set(context, slots);
    }
  };
  const registerInstance = (instance: ModuleInstanceSemantic, parentPath: readonly string[], parentKey: string | null): InstanceContext | undefined => {
    if (!instance.callee) return undefined;
    const path = moduleRuntimeContext
      ? moduleRuntimeContext.runtimePathForInstance(parentPath, instance)
      : [...parentPath, instance.statementId];
    const key = pathKey(path);
    const existing = contextsByKey.get(key);
    if (existing) return existing;
    const instanceDocumentId = instance.identity?.documentId ?? instance.documentId ?? moduleRuntimeContext?.rootDocumentId;
    const definition = moduleRuntimeContext
      ? moduleRuntimeContext.definitionFor(instance.callee.definitionIdentity) ?? moduleSemanticAnalysis.definitionsByStatementId.get(instance.callee.definitionStatementId)
      : moduleSemanticAnalysis.definitionsByStatementId.get(instance.callee.definitionStatementId);
    if (!definition) return undefined;
    const definitionDocumentId = definition.identity?.documentId ?? definition.documentId ?? instance.callee.definitionIdentity?.documentId ?? moduleRuntimeContext?.rootDocumentId;
    const bodyScopeId = definition.bodyScopeId;
    const scopeId = moduleScopeIdFor(path, bodyScopeId);
    const parameters = new Map<number, BindingInfo>();
    const locals = new Map<string, BindingInfo>();
    const iterations = new Map<string, BindingInfo>();
    const carries = new Map<BindingId, BindingInfo>();
    const recordValues = new Map<string, ReadonlyMap<number, { id: BindingId }>>();
    const recordValueFieldBindingsByPath = new Map<string, ReadonlyMap<string, { id: BindingId }>>();
    const recordParameters = new Map<number, ReadonlyMap<number, { id: BindingId }>>();
    const recordParameterFieldBindingsByPath = new Map<number, ReadonlyMap<string, { id: BindingId }>>();
    const context = { key, path, instance, instanceDocumentId, definitionDocumentId, definition, parentKey, scopeId, bodyScopeId, parameters, locals, iterations, carries, recordValues, recordValueFieldBindingsByPath, recordParameters, recordParameterFieldBindingsByPath } as InstanceContext;
    contextsByKey.set(key, context);
    const definitionDocument = moduleRuntimeContext?.documentFor(definitionDocumentId);
    const definitionStatements = definitionDocument?.statements ?? statements;
    const definitionSourceNamespace = definitionDocument?.sourceLexicalNamespace ?? sourceNamespace;
    const definitionSourceScopeIndex = definitionDocument?.sourceLexicalNamespace.scopeIndex ?? sourceScopeIndex;
    const fieldNameForPath = (fieldPath: readonly RecordFieldIdentity[]) => fieldPath.map(field => {
      const owner = definitionSourceNamespace?.recordSemanticAnalysis?.definitionsByStatementId.get(field.recordStatementId);
      return owner ? readableRecordFields(owner).find(candidate => candidate.fieldIndex === field.fieldIndex)?.name ?? "" : "";
    }).join(".");
    for (const parameter of definition.parameters) {
      const type = scalarExpressionTypeOfDslValueType(parameter.valueType) ?? scalarTypeOf(parameter.type);
      if (!type) continue;
      const id = bindingIdFor("parameter", context, String(parameter.parameterIndex));
      const info: BindingInfo = {
        id,
        declarationVersionId: declarationVersionIdFor("parameter", context, String(parameter.parameterIndex)),
        name: parameter.name,
        type,
        bindingKind: "const",
        scopeId,
        sourceScopeId: bodyScopeId,
        contextKey: key,
        statementId: definition.statementId,
        statementIndex: instance.statementIndex
      };
      parameters.set(parameter.parameterIndex, info);
      allBindingInfos.push(info);
    }
    for (const parameter of definition.parameters) {
      const recordParameter = definitionSourceNamespace?.recordSemanticAnalysis?.moduleParameters.find((candidate) =>
        candidate.definitionStatementId === definition.statementId && candidate.parameterIndex === parameter.parameterIndex
      );
      if (!recordParameter?.typeIdentity) continue;
      const parameterBinding = instance.parameterBindings.find((candidate) => candidate.parameterIndex === parameter.parameterIndex);
      if (!parameterBinding || parameterBinding.state === "omitted" || parameterBinding.value?.kind !== "record") continue;
      const recordDefinition = definitionSourceNamespace?.recordSemanticAnalysis?.definitionsByStatementId.get(recordParameter.typeIdentity);
      if (!recordDefinition) continue;
      const fieldBindings = new Map<number, { id: BindingId }>();
      const fieldBindingsByPath = new Map<string, { id: BindingId }>();
      if (parameterBinding.value.reference.target) {
        for (const { field, path: fieldPath } of scalarFieldPathsFor(recordDefinition, [], definitionSourceNamespace?.recordSemanticAnalysis)) {
          const bindingId = recordFieldBindingIdForTarget(parameterBinding.value.reference.target, field, context, fieldPath);
          if (bindingId) {
            const info = { id: bindingId };
            fieldBindingsByPath.set(recordFieldPathKey(fieldPath), info);
            if (fieldPath.length === 1) fieldBindings.set(field.fieldIndex, info);
          }
        }
      } else if (parameterBinding.value.reference.constructor) {
        for (const { field, path: fieldPath, type } of scalarFieldPathsFor(recordDefinition, [], definitionSourceNamespace?.recordSemanticAnalysis)) {
          const constructorField = constructorFieldAtPath(parameterBinding.value.reference.constructor.fields, fieldPath);
          if (!constructorField && !computedDefinitionForField(definitionSourceNamespace?.recordSemanticAnalysis, field)) continue;
          const bindingId = moduleRecordParameterScalarBindingIdForPath(
            path,
            definition.statementId,
            parameter.parameterIndex,
            fieldPath
          );
          const info: BindingInfo = {
            id: bindingId,
            declarationVersionId: moduleRecordParameterScalarDeclarationVersionIdForPath(path, definition.statementId, parameter.parameterIndex, fieldPath),
            name: `${parameter.name}.${fieldNameForPath(fieldPath)}`,
            type,
            bindingKind: "const",
            scopeId,
            sourceScopeId: bodyScopeId,
            contextKey: key,
            statementId: definition.statementId,
            statementIndex: instance.statementIndex
          };
          fieldBindingsByPath.set(recordFieldPathKey(fieldPath), info);
          if (fieldPath.length === 1) fieldBindings.set(field.fieldIndex, info);
          allBindingInfos.push(info);
        }
      }
      if (parameterBinding.value.reference.constructor) registerComputedConstructorSlots(context, definitionSourceNamespace?.recordSemanticAnalysis, recordDefinition, parameterBinding.value.reference.constructor.fields, fieldBindingsByPath);
      if (fieldBindings.size > 0) recordParameters.set(parameter.parameterIndex, fieldBindings);
      if (fieldBindingsByPath.size > 0) recordParameterFieldBindingsByPath.set(parameter.parameterIndex, fieldBindingsByPath);
    }
    const generatedInputSlotIds = new Map((definition.numericConstructionInputs ?? []).flatMap(slot => {
      if (!slot.generated) return [];
      const template = elementForBody(moduleMaterialization, context.path, slot.ownerStatementId);
      return template ? [[slot.statementId, numericConstructionInputBindingIdFor(template.elementId, slot.parameterKey)] as const] : [];
    }));
    for (const local of [...definition.localScalars, ...(definition.numericConstructionInputs ?? [])]) {
      const type = scalarExpressionTypeOfDslValueType(local.type);
      if (!type) continue;
      const generatedId = generatedInputSlotIds.get(local.statementId);
      if ("generated" in local && local.generated && !generatedId) continue;
      const info: BindingInfo = {
        id: generatedId ?? bindingIdFor("local", context, local.statementId),
        declarationVersionId: declarationVersionIdFor("local", context, local.statementId),
        name: local.name,
        type,
        bindingKind: local.bindingKind,
        sourceScopeId: definitionSourceScopeIndex?.scopeOfStatement.get(local.statementIndex) ?? bodyScopeId,
        scopeId: moduleScopeIdFor(path, definitionSourceScopeIndex?.scopeOfStatement.get(local.statementIndex) ?? bodyScopeId),
        contextKey: key,
        statementId: local.statementId,
        statementIndex: local.statementIndex
      };
      locals.set(local.statementId, info);
      allBindingInfos.push(info);
    }
    for (const carry of definition.immutableCarries ?? []) {
      if (!carry.type) continue;
      const sourceScopeId = definitionSourceScopeIndex?.scopeOfStatement.get(carry.statementIndex) ?? bodyScopeId;
      const id = moduleCarryBindingIdFor(path, carry.bindingId);
      const info: BindingInfo = {
        id,
        declarationVersionId: `module-carry-declaration:${encodeIdentityTuple(["carry", ...path, carry.bindingId])}`,
        name: carry.name,
        type: carry.type,
        bindingKind: "const",
        sourceScopeId,
        scopeId: moduleScopeIdFor(path, sourceScopeId),
        contextKey: key,
        statementId: carry.statementId,
        statementIndex: carry.statementIndex
      };
      carries.set(carry.bindingId, info);
      allBindingInfos.push(info);
    }
    for (const recordValue of definition.recordValues) {
      const inlineCollection = recordValue.value.inlineCollectionMember
        ? definitionSourceNamespace?.geometryArraySemanticAnalysis?.genericValuesByStatementId.get(recordValue.value.inlineCollectionMember.collectionStatementId)
        : null;
      if (recordValue.value.inlineCollectionMember?.conditional || inlineCollection && isDslOptionalValueType(inlineCollection.valueType.elementType)) continue;
      if (!recordValue.value.typeIdentity || !recordValue.target) continue;
      const recordDefinition = definitionSourceNamespace?.recordSemanticAnalysis?.definitionsByStatementId.get(recordValue.value.typeIdentity);
      if (!recordDefinition) continue;
      const fieldBindings = new Map<number, { id: BindingId }>();
      const fieldBindingsByPath = new Map<string, { id: BindingId }>();
      if (recordValue.value.constructor) {
        for (const { field, path: fieldPath, type } of scalarFieldPathsFor(recordDefinition, [], definitionSourceNamespace?.recordSemanticAnalysis)) {
          const constructorField = constructorFieldAtPath(recordValue.fields, fieldPath);
          if (!constructorField && !computedDefinitionForField(definitionSourceNamespace?.recordSemanticAnalysis, field)) continue;
          const bindingId = moduleRecordScalarBindingIdForPath(path, recordValue.value.statementId, fieldPath);
          const info: BindingInfo = {
            id: bindingId,
            declarationVersionId: moduleRecordScalarDeclarationVersionIdForPath(path, recordValue.value.statementId, fieldPath),
            name: `${recordValue.value.name}.${fieldNameForPath(fieldPath)}`,
            type,
            bindingKind: "const",
            scopeId: moduleScopeIdFor(path, definitionSourceScopeIndex?.scopeOfStatement.get(recordValue.value.statementIndex) ?? bodyScopeId),
            sourceScopeId: definitionSourceScopeIndex?.scopeOfStatement.get(recordValue.value.statementIndex) ?? bodyScopeId,
            contextKey: key,
            statementId: recordValue.value.statementId,
            statementIndex: recordValue.value.statementIndex
          };
          fieldBindingsByPath.set(recordFieldPathKey(fieldPath), info);
          if (fieldPath.length === 1) fieldBindings.set(field.fieldIndex, info);
          allBindingInfos.push(info);
        }
      } else if (recordValue.valueExpression?.kind === "coalesce" || recordValue.valueExpression?.kind === "match" && recordValue.valueExpression.optionalRecordMatch) {
        // Constructor leaves are lazy record-map bodies, not eager declarations.
      } else if (recordValue.valueExpression?.kind === "none" || isDslOptionalValueType(recordValue.declaredValueType)) {
        // The ordinary none descriptor below represents an optional record
        // with no present branch and needs no scalar field bindings.
      } else if (recordValue.valueExpression) {
        for (const { field, path: fieldPath, type } of scalarFieldPathsFor(recordDefinition, [], definitionSourceNamespace?.recordSemanticAnalysis)) {
          const bindingId = moduleRecordScalarBindingIdForPath(path, recordValue.value.statementId, fieldPath);
          const info: BindingInfo = {
            id: bindingId,
            declarationVersionId: moduleRecordScalarDeclarationVersionIdForPath(path, recordValue.value.statementId, fieldPath),
            name: `${recordValue.value.name}.${fieldNameForPath(fieldPath)}`,
            type,
            bindingKind: "const",
            scopeId: moduleScopeIdFor(path, definitionSourceScopeIndex?.scopeOfStatement.get(recordValue.value.statementIndex) ?? bodyScopeId),
            sourceScopeId: definitionSourceScopeIndex?.scopeOfStatement.get(recordValue.value.statementIndex) ?? bodyScopeId,
            contextKey: key,
            statementId: recordValue.value.statementId,
            statementIndex: recordValue.value.statementIndex
          };
          fieldBindingsByPath.set(recordFieldPathKey(fieldPath), info);
          if (fieldPath.length === 1) fieldBindings.set(field.fieldIndex, info);
          allBindingInfos.push(info);
        }
      } else {
        for (const { field, path: fieldPath } of scalarFieldPathsFor(recordDefinition, [], definitionSourceNamespace?.recordSemanticAnalysis)) {
          const bindingId = recordFieldBindingIdForTarget(recordValue.target, field, context, fieldPath);
          if (bindingId) {
            const info = { id: bindingId };
            fieldBindingsByPath.set(recordFieldPathKey(fieldPath), info);
            if (fieldPath.length === 1) fieldBindings.set(field.fieldIndex, info);
          }
        }
      }
      if (recordValue.value.constructor) registerComputedConstructorSlots(context, definitionSourceNamespace?.recordSemanticAnalysis, recordDefinition, recordValue.fields, fieldBindingsByPath);
      if (fieldBindings.size > 0) recordValues.set(recordValue.value.statementId, fieldBindings);
      if (fieldBindingsByPath.size > 0) recordValueFieldBindingsByPath.set(recordValue.value.statementId, fieldBindingsByPath);
    }
    for (const body of definition.bodyStatements) {
      if (body.statementKind !== "element") continue;
      const statement = definitionStatements[body.statementIndex];
      if (statement?.kind !== "element" || statement.type !== "forGroup") continue;
      const sourceScopeId = definitionSourceScopeIndex?.scopeOfStatement.get(body.statementIndex) ?? bodyScopeId;
      const sourceSlot = definitionSourceScopeIndex?.forGroupIterationSlots.get(`for:${body.statementId}`);
      iterations.set(body.statementId, {
        id: moduleIterationIdFor(path, body.statementId),
        declarationVersionId: moduleIterationIdFor(path, body.statementId),
        name: sourceSlot?.name ?? "",
        type: scalarExpressionTypeOfDslValueType(sourceSlot?.valueType ?? null) ?? { kind: "number" },
        bindingKind: "const",
        sourceScopeId,
        scopeId: moduleScopeIdFor(path, sourceScopeId),
        contextKey: key,
        statementId: body.statementId,
        statementIndex: body.statementIndex
      });
    }
    for (const body of definition.bodyStatements) {
      if (body.statementKind !== "moduleInstance") continue;
      const nested = (moduleRuntimeContext?.analysisFor(definitionDocumentId) ?? moduleSemanticAnalysis).instancesByStatementId.get(body.statementId);
      if (nested) registerInstance(nested, path, key);
    }
    return context;
  };

  for (const instance of moduleSemanticAnalysis.instances) {
    if (instance.callerModuleDefinitionStatementId === null) registerInstance(instance, [], null);
  }

  let loopMemberElementsById: ReadonlyMap<ElementId,CadElement>|undefined;
  const loopMemberRoot={statementIds:stableStatementIdByIndex,elementIds:moduleMaterialization.elementIdBySourceStatementIndex};
  const loopMemberRuntimeForContext=(source:import("../dsl/moduleSemanticTypes").LoopMemberSourceTarget,context:InstanceContext|null)=>{
    const elementIndex=loopMemberElementsById??=new Map(elements.map(element=>[element.id,element]));
    if(!context)return materializedLoopMemberTarget(source,elementIndex,loopMemberRoot);
    const binder=context.iterations.get(source.binderOwnerStatementId);
    if(!binder||binder.statementIndex!==source.binderStatementIndex)return undefined;
    return materializedLoopMemberTarget(source,elementIndex,loopMemberRoot,{
      materialization:moduleMaterialization,path:context.path,
      definitionStatementId:context.definition.statementId,definitionStatementIndex:context.definition.statementIndex,
      definitionDocumentId:context.definitionDocumentId,binderId:binder.id
    });
  };
  const lowerExpressionForRuntime=(context:InstanceContext|null|undefined, ...args:Parameters<typeof lowerExpression>) => {
    const [semantic,bindingForTarget,catalogBindings,geometryPropertyForTarget,collectionLengthForTarget,geometryBuiltinForTarget,
      collectionValueIdFor,collectionSourceOrderFor,recordParameterCollectionForTarget,rootInputTarget,capturedMatchBinderIds,
      absentOptionalGeometryParameter,scalarSourceName,optionalRecordIteration,capturedScalarGeometryAliases]=args;
    return lowerExpression(semantic,bindingForTarget,catalogBindings,geometryPropertyForTarget,collectionLengthForTarget,geometryBuiltinForTarget,
      collectionValueIdFor,collectionSourceOrderFor,recordParameterCollectionForTarget,rootInputTarget,capturedMatchBinderIds,
      absentOptionalGeometryParameter,scalarSourceName,optionalRecordIteration,capturedScalarGeometryAliases,
      source=>loopMemberRuntimeForContext(source,context??null));
  };
  const effectiveActivities = effectiveElementActivityById(elements, drawingModifiers);
  const contextIsDisabled = (context: InstanceContext) => {
    const runtimeId = instanceElement(moduleMaterialization, context.path);
    return runtimeId !== undefined && effectiveActivities.get(runtimeId)?.activity === "disabled";
  };
  const disabledBindingIds = new Set(
    allBindingInfos
      .filter((info) => contextsByKey.get(info.contextKey) && contextIsDisabled(contextsByKey.get(info.contextKey)!))
      .map((info) => info.id)
  );

  const bindingInfoById = new Map(allBindingInfos.map((info) => [info.id, info] as const));
  const valueForBinderBindingFor = (target: Extract<ModuleScalarSourceTarget, { kind: "valueForBinder" }>, context: InstanceContext): Binding => ({
    id: moduleCollectionBinderIdFor(context.path, target.binderId),
    kind: "typed",
    name: target.name,
    nameSpan: null,
    statementIndex: target.statementIndex,
    effectiveScopeId: context.scopeId,
    visibility: { kind: "typed", scopeId: context.scopeId },
    mutability: "readonly",
    declaredType: target.sourceElementType,
    rank: Number.MAX_SAFE_INTEGER,
    resolutionMode: "preResolvedOnly"
  });
  const runtimeBindingIdForDocumentTarget = (target: Extract<ModuleScalarSourceTarget, { kind: "documentBinding" }>): BindingId => {
    const documentId = target.identity?.documentId;
    if (!documentId || documentId === moduleRuntimeContext?.rootDocumentId) return target.bindingId;
    return foreignSourceScalars.get(documentId)?.bindingIdByLocalId.get(target.bindingId) ?? target.bindingId;
  };
  const bindingInfoForTarget = (target: ModuleScalarSourceTarget, current: InstanceContext): BindingInfo | undefined => {
    if (target.kind === "documentBinding") return bindingInfoById.get(runtimeBindingIdForDocumentTarget(target));
    if (target.kind === "recordField") {
      const bindingId = recordFieldBindingIdForTarget(target.record, target.field, current, target.fieldPath);
      return bindingId ? bindingInfoById.get(bindingId) : undefined;
    }
    if (target.kind === "deferredModuleScalarExport") {
      const child = runtimeContextForSourceInstance(current, target.instanceStatementId, target.instanceIdentity?.documentId);
      const exported = child?.definition.exports.find((candidate) => candidate.name === target.exportName);
      if(!child||exported?.kind!=="scalar"||exported.exportedStatementId!==target.exportedStatementId)return undefined;
      const id=moduleScalarExportBindingIdentityFor(child.path,child.definition,exported);
      return id?.parameterIndex!==undefined?child.parameters.get(id.parameterIndex):id?child.locals.get(exported.exportedStatementId):undefined;
    }
    const contextCandidates: InstanceContext[] = [];
    let cursor: InstanceContext | undefined = current;
    while (cursor) {
      contextCandidates.push(cursor);
      cursor = cursor.parentKey ? contextsByKey.get(cursor.parentKey) : undefined;
    }
    if (target.kind === "parameter") {
      return contextCandidates.find((candidate) => candidate.definition.statementId === target.definitionStatementId &&
        (!target.definitionIdentity || candidate.definitionDocumentId === target.definitionIdentity.documentId))
        ?.parameters.get(target.parameterIndex);
    }
    if (target.kind === "moduleLocal") {
      const carryBindingId = target.carryBindingId;
      if (carryBindingId) {
        return contextCandidates.find((candidate) => candidate.carries.has(carryBindingId) &&
          (!target.identity || candidate.definitionDocumentId === target.identity.documentId))
          ?.carries.get(carryBindingId);
      }
      return contextCandidates.find((candidate) => candidate.locals.has(target.statementId) &&
        (!target.identity || candidate.definitionDocumentId === target.identity.documentId))
        ?.locals.get(target.statementId);
    }
    if (target.kind === "iteration") {
      return contextCandidates.find((candidate) => candidate.iterations.has(target.statementId) &&
        (!target.identity || candidate.definitionDocumentId === target.identity.documentId))
        ?.iterations.get(target.statementId);
    }
    return undefined;
  };

  const moduleBodyStatementIsReachable = (...args: readonly unknown[]): boolean => {
    void args;
    return true;
  };

  const contextIsReachable = (context: InstanceContext): boolean => {
    if (!context.parentKey) return true;
    const parent = contextsByKey.get(context.parentKey);
    if (!parent || !contextIsReachable(parent)) return false;
    const ownerBody = parent.definition.bodyStatements.find((body) => body.statementId === context.instance.statementId);
    return ownerBody ? moduleBodyStatementIsReachable(parent, ownerBody) : false;
  };

  const events: RuntimeEvent[] = [];
  const eventOrderByBindingId = new Map<BindingId, number>();
  const eventOrderByStatementIndex = new Map<number, number>();
  const eventOrderByPathAndStatementIndex = new Map<string, Map<number, number>>();
  const elementOrderById = new Map<ElementId, number>();
  const scopeExitOrderById = new Map<string, number>();
  // A source-only value after a nested invocation is authored after its
  // completed body, not merely after the caller's parameter binding event.
  const instanceCompletionByCallerPath = new Map<string, Map<number, number>>();
  const pushEvent = (event: RuntimeEvent, sourceStatementIndex?: number, runtimePath: readonly string[] = []) => {
    const order = events.length;
    events.push(event);
    // Statement indices belong to their source document and lexical instance.
    // A Module body's index must never become a root statement's event order.
    if (sourceStatementIndex !== undefined && runtimePath.length === 0 && !eventOrderByStatementIndex.has(sourceStatementIndex)) {
      eventOrderByStatementIndex.set(sourceStatementIndex, order);
    }
    if (sourceStatementIndex !== undefined) {
      const key = pathKey(runtimePath);
      const pathEvents = eventOrderByPathAndStatementIndex.get(key) ?? new Map<number, number>();
      // A record declaration can emit several field bindings. Subsequent
      // Module values must follow its final event, including a binding also
      // exposed through the nested-field view.
      pathEvents.set(sourceStatementIndex, order);
      eventOrderByPathAndStatementIndex.set(key, pathEvents);
    }
    if (event.kind === "binding") eventOrderByBindingId.set(event.bindingId, order);
    if (event.kind === "element") elementOrderById.set(event.elementId, order);
  };

  const importedRecordDefaults = new Map(
    [...foreignSourceScalars.values()].flatMap(foreign =>
      [...(foreign.analysis.recordDefaults ?? [])].map(([key, definition]) => [key, { foreign, definition }] as const))
  );
  const defaultDocumentsAtStatement = new Map<number, Set<ForeignSourceScalars["documentId"]>>();
  for (const slot of documentRecordDefaultAnalysis?.foreignRecordDefaultSlots ?? []) {
    const documentId = importedRecordDefaults.get(slot.defaultKey)?.foreign.documentId;
    if (!documentId) continue;
    const documents = defaultDocumentsAtStatement.get(slot.statementIndex) ?? new Set();
    documents.add(documentId);
    defaultDocumentsAtStatement.set(slot.statementIndex, documents);
  }
  const emittedForeignDocumentBindings = new Set<import("../document/multiDocumentPrimitives").DocumentId>();
  const emitForeignDocumentBindings = (documentId: import("../document/multiDocumentPrimitives").DocumentId | undefined) => {
    if (!documentId || emittedForeignDocumentBindings.has(documentId)) return;
    const foreign = foreignSourceScalars.get(documentId);
    if (!foreign) return;
    emittedForeignDocumentBindings.add(documentId);
    for (const binding of foreign.analysis.bindingAnalysis.catalog.bindings) {
      if (binding.kind !== "typed") continue;
      const runtimeId = foreign.bindingIdByLocalId.get(binding.id);
      if (runtimeId) pushEvent({ kind: "binding", bindingId: runtimeId });
    }
  };

  const emitRecordDefaultDependencies = (fields: readonly import("../dsl/moduleSemanticTypes").ModuleRecordConstructorFieldSemantic[]) => {
    for (const field of fields) {
      emitForeignDocumentBindings(field.defaultOrigin?.documentId);
      if (field.valueExpression?.kind === "record" && field.valueExpression.expression?.kind === "constructor") {
        emitRecordDefaultDependencies(field.valueExpression.expression.constructor.fields);
      }
    }
  };

  const emitLazyRecordDefinitionDependencies = (
    expression: ModuleRecordValueExpressionSemantic | null,
    analysis: RecordSemanticAnalysis | null | undefined
  ): void => {
    if (!expression || !analysis) return;
    if (expression.kind === "if") {
      emitLazyRecordDefinitionDependencies(expression.thenBranch, analysis);
      emitLazyRecordDefinitionDependencies(expression.elseBranch, analysis);
    } else if (expression.kind === "match") {
      for (const arm of expression.arms) emitLazyRecordDefinitionDependencies(arm.expression, analysis);
    } else if (expression.kind === "coalesce") {
      emitLazyRecordDefinitionDependencies(expression.left, analysis);
      emitLazyRecordDefinitionDependencies(expression.right, analysis);
    } else if (expression.kind === "constructor") {
      emitRecordDefaultDependencies(expression.constructor.fields);
      const definition = analysis.definitionsByStatementId.get(expression.constructor.targetTypeIdentity ?? "");
      if (!definition) return;
      for (const { field } of scalarFieldPathsFor(definition, [], analysis)) {
        const owner = computedDefinitionForField(analysis, field);
        if (!owner) continue;
        const templateKey = recordScalarBindingIdForPath(recordComputedReceiverKeyFor(owner.statementId), [field]);
        emitForeignDocumentBindings(importedRecordDefaults.get(templateKey)?.foreign.documentId);
      }
    }
  };

  const bodyRuntimeEntry = (context: InstanceContext, body: ModuleBodyStatementSemantic) =>
    elementForBody(moduleMaterialization, context.path, body.statementId);


  // Runtime control metadata is needed for both executable source statements
  // and every materialized binding, including fields lowered from source-only
  // records. Enumerating executable body statements alone misses the latter.
  // Conversely an empty lexical scope is not an execution owner: for example
  // a carry-only loop has its own canonical event-boundary proof. Do not
  // invent ordinary binding control for such scopes just because they exist.
  const bindingSourceScopeIdsByContext = new Map<string, Set<string>>();
  for (const binding of allBindingInfos) {
    const ids = bindingSourceScopeIdsByContext.get(binding.contextKey) ?? new Set<string>();
    ids.add(binding.sourceScopeId);
    bindingSourceScopeIdsByContext.set(binding.contextKey, ids);
  }
  const activeDefinitionScopeIdsByContext = new Map<string, readonly string[]>();
  const definitionScopeIdsForContext = (context: InstanceContext): readonly string[] => {
    const cached = activeDefinitionScopeIdsByContext.get(context.key);
    if (cached) return cached;
    const index = moduleRuntimeContext?.documentFor(context.definitionDocumentId)?.sourceLexicalNamespace.scopeIndex ?? sourceScopeIndex;
    const ids = new Set<string>([context.bodyScopeId]);
    for (const body of context.definition.bodyStatements) {
      // A next statement owns an authored source identity, not a separate
      // ordinary execution scope. Its operation is already represented by
      // the immutable carry phase. Let the actual bindings/drawables (or
      // the carry-only execution owner) establish the scope's runtime clock.
      if (body.statementKind === "next") continue;
      ids.add(index?.scopeOfStatement.get(body.statementIndex) ?? context.bodyScopeId);
    }
    for (const id of bindingSourceScopeIdsByContext.get(context.key) ?? []) {
      if (index?.scopes.has(id)) ids.add(id);
    }
    const result = [...ids];
    activeDefinitionScopeIdsByContext.set(context.key, result);
    return result;
  };

  const emitInstance = (context: InstanceContext) => {
    const start = events.length;
    if (!contextIsReachable(context)) {
      scopeExitOrderById.set(context.scopeId, start);
      return;
    }
    emitForeignDocumentBindings(context.definitionDocumentId);
    for (const parameter of context.instance.parameterBindings) {
      if (parameter.value?.kind === "record" && parameter.value.reference.constructor) {
        emitRecordDefaultDependencies(parameter.value.reference.constructor.fields);
      }
    }
    for (const value of context.definition.recordValues) {
      if (value.value.constructor) emitRecordDefaultDependencies(value.fields);
      else emitLazyRecordDefinitionDependencies(value.valueExpression, sourceNamespaceForContext(context)?.recordSemanticAnalysis);
    }
    for (const mapped of context.definition.mappedRecordCollectionBodies ?? []) {
      emitLazyRecordDefinitionDependencies(mapped.expression, sourceNamespaceForContext(context)?.recordSemanticAnalysis);
    }
    for (const slot of computedSlotsByContext.get(context) ?? []) {
      emitForeignDocumentBindings(importedRecordDefaults.get(slot.templateId)?.foreign.documentId);
    }
    const runtimeId = instanceElement(moduleMaterialization, context.path);
    const callerPath = context.path.slice(0, -1);
    if (runtimeId) pushEvent({ kind: "element", elementId: runtimeId }, context.instance.statementIndex, callerPath);
    for (const parameter of context.definition.parameters) {
      const info = context.parameters.get(parameter.parameterIndex);
      if (info) pushEvent({ kind: "binding", bindingId: info.id }, context.instance.statementIndex, callerPath);
    }
    for (const fields of context.recordParameters.values()) {
      for (const field of fields.values()) {
        if (bindingInfoById.get(field.id)?.contextKey === context.key) {
          pushEvent({ kind: "binding", bindingId: field.id }, context.instance.statementIndex, callerPath);
        }
      }
    }
    for (const fields of context.recordParameterFieldBindingsByPath.values()) {
      for (const field of fields.values()) {
        if (bindingInfoById.get(field.id)?.contextKey === context.key) {
          pushEvent({ kind: "binding", bindingId: field.id }, context.instance.statementIndex, callerPath);
        }
      }
    }
    const pendingRecordValues = [...context.definition.recordValues].sort((left, right) => left.value.statementIndex - right.value.statementIndex);
    const emittedRecordValues = new Set<string>();
    const emitRecordValuesThrough = (statementIndex: number) => {
      for (const recordValue of pendingRecordValues) {
        if (emittedRecordValues.has(recordValue.value.statementId) || recordValue.value.statementIndex > statementIndex) continue;
        emittedRecordValues.add(recordValue.value.statementId);
        // Aliases and pass-through values reuse the source field bindings;
        // only a constructor introduces new runtime binding events.
        if (!recordValue.value.constructor && !recordValue.valueExpression) continue;
        for (const field of context.recordValues.get(recordValue.value.statementId)?.values() ?? []) {
          if (bindingInfoById.has(field.id)) pushEvent({ kind: "binding", bindingId: field.id }, recordValue.value.statementIndex, context.path);
        }
        for (const field of context.recordValueFieldBindingsByPath.get(recordValue.value.statementId)?.values() ?? []) {
          if (bindingInfoById.has(field.id)) pushEvent({ kind: "binding", bindingId: field.id }, recordValue.value.statementIndex, context.path);
        }
      }
    };
    const numericInputsByAuthor = new Map<string, BindingInfo[]>();
    for (const slot of context.definition.numericConstructionInputs ?? []) {
      const info = context.locals.get(slot.statementId);
      if (!info) continue;
      const entries = numericInputsByAuthor.get(slot.ownerStatementId) ?? [];
      entries.push(info);
      numericInputsByAuthor.set(slot.ownerStatementId, entries);
    }
    for (const body of context.definition.bodyStatements) {
      emitRecordValuesThrough(body.statementIndex);
      if (!moduleBodyStatementIsReachable(context, body)) continue;
      for (const info of numericInputsByAuthor.get(body.statementId) ?? []) {
        pushEvent({ kind: "binding", bindingId: info.id }, body.statementIndex, context.path);
      }
      if (body.statementKind === "typedDeclaration") {
        const info = context.locals.get(body.statementId);
        if (info) pushEvent({ kind: "binding", bindingId: info.id }, body.statementIndex, context.path);
      } else if (body.statementKind === "moduleInstance") {
        const nestedPath = moduleRuntimeContext
          ? moduleRuntimeContext.runtimePathForInstance(context.path, (moduleRuntimeContext.analysisFor(context.definitionDocumentId) ?? moduleSemanticAnalysis).instancesByStatementId.get(body.statementId)!)
          : [...context.path, body.statementId];
        const nested = contextsByKey.get(pathKey(nestedPath));
        if (nested) emitInstance(nested);
      } else {
        const runtime = bodyRuntimeEntry(context, body);
        if (runtime) pushEvent({ kind: "element", elementId: runtime.elementId }, body.statementIndex, context.path);
      }
    }
    emitRecordValuesThrough(Number.MAX_SAFE_INTEGER);
    const contextEnd = Math.max(start, events.length);
    for (const sourceScopeId of definitionScopeIdsForContext(context)) {
      scopeExitOrderById.set(moduleScopeIdFor(context.path, sourceScopeId), contextEnd);
    }
    scopeExitOrderById.set(context.scopeId, contextEnd);
    const callerKey = pathKey(callerPath);
    const completions = instanceCompletionByCallerPath.get(callerKey) ?? new Map<number, number>();
    completions.set(context.instance.statementIndex, contextEnd - 1);
    instanceCompletionByCallerPath.set(callerKey, completions);
  };

  const rootRecordMapsByStatement = new Map(moduleSemanticAnalysis.mappedRecordCollectionBodies.map(value =>
    [value.statementIndex, value.expression] as const));
  for (const [statementIndex, statement] of statements.entries()) {
    if (!include(statement, statementIndex)) {
      // A geometry const itself is source-only for the ordinary drawable
      // lane, but its explicit numeric input slot is a real scalar binding
      // at that authored statement. Schedule the exact owned slot, not a
      // synthetic drawable or the const's geometry evaluation.
      for(const sourceBinding of sourceOwnedBindingsByStatementIndex.get(statementIndex)??[]){
        if(isRootNumericConstructionInputBinding(sourceBinding.id))
          pushEvent({kind:"binding",bindingId:sourceBinding.id},statementIndex);
      }
      continue;
    }
    for (const documentId of defaultDocumentsAtStatement.get(statementIndex) ?? []) emitForeignDocumentBindings(documentId);
    const mapped = rootRecordMapsByStatement.get(statementIndex);
    if (mapped) emitLazyRecordDefinitionDependencies(mapped, sourceNamespace?.recordSemanticAnalysis);
    if (statement.kind === "moduleDefinition") continue;
    if (statement.kind === "moduleInstance") {
      const statementId = stableStatementIdByIndex.get(statementIndex);
      const rootInstance = statementId
        ? moduleRuntimeContext?.instanceFor({ documentId: moduleRuntimeContext.rootDocumentId, localIdentity: statementId })
          ?? moduleSemanticAnalysis.instancesByStatementId.get(statementId)
        : undefined;
      const rootPath = rootInstance && moduleRuntimeContext
        ? moduleRuntimeContext.runtimePathForInstance([], rootInstance)
        : statementId ? [statementId] : [];
      const context = rootPath.length > 0 ? contextsByKey.get(pathKey(rootPath)) : undefined;
      if (context) emitInstance(context);
      continue;
    }
    if (statement.kind === "typedDeclaration") {
      const stableId = stableStatementIdByIndex.get(statementIndex);
      const binding = baseCatalog.bindings.find((candidate) => candidate.kind === "typed" && candidate.statementIndex === statementIndex && candidate.id === `binding:${stableId}`);
      if (statement.kind === "typedDeclaration" && binding) pushEvent({ kind: "binding", bindingId: binding.id }, statementIndex);
      if (statement.kind === "typedDeclaration") {
        const record = stableId ? moduleSemanticAnalysis.rootRecordValuesByStatementId.get(stableId) : undefined;
        if (record?.value.constructor) emitRecordDefaultDependencies(record.fields);
        else if (record) emitLazyRecordDefinitionDependencies(record.valueExpression, sourceNamespace?.recordSemanticAnalysis);
        // Source-owned record fields are pre-resolved catalog entries rather
        // than ordinary declaration bindings. They still need a source event
        // so Module dependencies observe the record constructor before a
        // later instance consumes its field.
        for (const sourceBinding of sourceOwnedBindingsByStatementIndex.get(statementIndex) ?? []) {
          pushEvent({ kind: "binding", bindingId: sourceBinding.id }, statementIndex);
        }
      }
      continue;
    }
    // Root drawable input slots are source-owned but are not declarations.
    // Emit their bindings in this same schedule before the authored drawable.
    for (const sourceBinding of sourceOwnedBindingsByStatementIndex.get(statementIndex) ?? []) {
      if (isRootNumericConstructionInputBinding(sourceBinding.id)) {
        pushEvent({ kind: "binding", bindingId: sourceBinding.id }, statementIndex);
      }
    }
    const elementId = moduleMaterialization.elementIdBySourceStatementIndex.get(statementIndex);
    if (elementId) pushEvent({ kind: "element", elementId }, statementIndex);
  }

  for (const entry of moduleMaterialization.executionStatements) {
    if (entry.runtimeIdentity) {
      const context = contextsByKey.get(pathKey(entry.runtimeInstancePath ?? entry.instancePath));
      const body = entry.runtimeIdentity.kind === "moduleBody"
        ? context?.definition.bodyStatements.find((candidate) => candidate.statementId === entry.sourceStatementId)
        : undefined;
      if (context && (!contextIsReachable(context) || (body && !moduleBodyStatementIsReachable(context, body)))) continue;
    }
    if (!elementOrderById.has(entry.runtimeElementId)) {
      pushEvent(
        { kind: "element", elementId: entry.runtimeElementId },
        entry.sourceStatementIndex,
        entry.runtimeInstancePath ?? entry.instancePath
      );
    }
  }

  for (const info of allBindingInfos) {
    info.eventOrder = eventOrderByBindingId.get(info.id);
    if (info.eventOrder === undefined) {
      info.eventOrder = eventOrderByStatementIndex.get(info.statementIndex) ?? events.length;
    }
  }
  const moduleSeeds: BindingSeed[] = allBindingInfos.flatMap<BindingSeed>((info) => info.eventOrder === undefined ? [] : [{
    id: info.id,
    kind: "typed" as const,
    name: info.name,
    nameSpan: null,
    statementIndex: info.statementIndex,
    sourceOrder: info.eventOrder,
    effectiveScopeId: info.scopeId,
    visibility: { kind: "typed", scopeId: info.scopeId } as BindingSeed["visibility"],
    mutability: "const",
    declaredType: info.type,
    declarationVersionId: info.declarationVersionId,
    resolutionMode: "preResolvedOnly"
  }]);
  const iterationSeeds = baseCatalog.bindings.filter((binding) => binding.kind === "iteration").map((binding) => ({
    id: binding.id,
    kind: "iteration" as const,
    name: binding.name,
    nameSpan: binding.nameSpan,
    statementIndex: binding.statementIndex,
    sourceOrder: 0,
    effectiveScopeId: binding.effectiveScopeId,
    visibility: binding.visibility as Extract<BindingSeed["visibility"], { kind: "iteration" }>,
    mutability: binding.mutability,
    declaredType: binding.declaredType
  }));
  const moduleIterationSeeds: BindingSeed[] = [...contextsByKey.values()].flatMap((context) =>
    [...context.iterations.values()].map((info) => ({
      id: info.id,
      kind: "iteration" as const,
      name: info.name,
      nameSpan: null,
      statementIndex: info.statementIndex,
      sourceOrder: 0,
      effectiveScopeId: info.scopeId,
      visibility: { kind: "iteration", rootScopeId: info.scopeId } as BindingSeed["visibility"],
      mutability: "readonly" as const,
      declaredType: info.type,
      resolutionMode: "preResolvedOnly" as const
    }))
  );
  const basePreResolvedSeeds: BindingSeed[] = baseCatalog.bindings
    .filter((binding) => binding.resolutionMode === "preResolvedOnly" || binding.id.includes(":carry:"))
    .map((binding) => {
      const sourceLaneOrdinal = binding.catalogOrder === "source"
        ? sourceLaneOrdinalByBindingId.get(binding.id)
        : undefined;
      if (binding.catalogOrder === "source" && sourceLaneOrdinal === undefined) {
        throw new Error(`moduleScalarRuntime: missing source-lane ordinal for ${binding.id}`);
      }
      return {
      id: binding.id,
      kind: binding.kind,
      name: binding.name,
      nameSpan: binding.nameSpan,
      statementIndex: binding.statementIndex,
      sourceOrder: sourceLaneOrdinal ?? 0,
      effectiveScopeId: binding.effectiveScopeId,
      visibility: binding.visibility,
      mutability: binding.mutability,
      declaredType: binding.declaredType,
      ...(binding.declarationVersionId ? { declarationVersionId: binding.declarationVersionId } : {}),
      resolutionMode: "preResolvedOnly" as const,
      ...(binding.catalogOrder === "source" ? { catalogOrder: "source" as const } : {})
      };
    });
  const additionalSeeds: BindingSeed[] = [];
  const moduleRecordReads = new Map<ElementId, {
    callerSourceValueId: string;
    parameterIndex: number;
    directNumericIterationValueId?: string;
    optionalMemberValueIds?: readonly string[];
    fields: Map<number, NonNullable<NonNullable<MaterializedForGroupCollectionSource["iterationRecordProjection"]>["fields"]>[number]>;
  }>();
  const requiredModuleRecordCallers = new Map<string, ModuleRequiredRecordCallerAuthority>();
  const authoredLiteralIds = new Set(documentScalarProgram?.collectionValues?.flatMap(node =>
    node.kind === "literal" ? [node.valueId] : []) ?? []);
  // Share the canonical lexical path resolver between the collection execution
  // plan and record consumer authority. Parameters compete with declarations
  // in the defining document, not in the caller or by a raw name comparison.
  const moduleIterationSourceLookup = (context: InstanceContext, statementIndex: number, rawSource: string) => {
    const namespace = sourceNamespaceForContext(context);
    const reference = parseDslSourceReference(rawSource);
    if (!namespace || reference.kind !== "valid" || reference.reference.occurrenceIndex !== null) return null;
    const sourceIds = moduleRuntimeContext?.documentFor(context.definitionDocumentId)?.statementIdByStatementIndex ?? stableStatementIdByIndex;
    return resolveModuleLexicalPath({
      sourceNamespace: namespace,
      stableStatementIdByIndex: sourceIds,
      parameterOverlays: [{
        bodyScopeId: context.definition.bodyScopeId,
        value: context.definition,
        parameters: context.definition.parameters.map(parameter => ({
          index: parameter.parameterIndex, name: parameter.name, value: parameter
        }))
      }]
    }, statementIndex, reference.reference.path);
  };
  // A single typed source receipt is consumed both when registering Record
  // readers and when installing the actual collection iteration plan. The
  // declaration or parameter's resolved semantic type, rather than its
  // surface spelling, owns the nominal Record identity.
  const moduleIterationSourceReceipt = (context:InstanceContext,statementIndex:number,rawSource:string) => {
    const namespace=sourceNamespaceForContext(context);
    const lookup=moduleIterationSourceLookup(context,statementIndex,rawSource);
    if(!namespace||!lookup)return null;
    if(lookup.kind==="resolved"){
      const declaration=lookup.declaration;
      const valueType=namespace.geometryArraySemanticAnalysis?.genericValuesByStatementId.get(declaration.statementId)?.declaredValueType ??
        sourceDeclaredValueTypeForDeclaration(declaration,context.definition.bodyStatements.find(body=>body.statementIndex===declaration.statementIndex)?.statementId);
      return {kind:"declaration" as const,declaration,
        sourceValueId:declaration.kind==="carry"?immutableCarryCollectionValueId(`binding:${declaration.statementId}`):declaration.statementId,
        sourceStatementIndex:declaration.statementIndex,valueType};
    }
    if(lookup.kind==="parameter"){
      const parameter=lookup.parameter.value;
      if(!isDslArrayValueType(parameter.valueType))return null;
      const valueType=namespace.geometryArraySemanticAnalysis?.genericModuleParametersBySlot.get(`${parameter.definitionStatementId}:${parameter.parameterIndex}`)?.valueType??parameter.valueType;
      return {kind:"parameter" as const,parameter,sourceValueId:`${parameter.definitionStatementId}:parameter:${parameter.parameterIndex}`,
        sourceStatementIndex:context.definition.statementIndex,valueType};
    }
    return null;
  };
  const optionalModuleRecordCallers = new Map<string, ModuleOptionalRecordCallerAuthority>();
  const optionalModuleRecordConsumerOwners = new Map<ElementId, ElementId>();
  const moduleRecordSeeds: BindingSeed[] = [];
  for (const context of contextsByKey.values()) {
    if (context.parentKey || !contextIsReachable(context)) continue;
    const sourceDoc = moduleRuntimeContext?.documentFor(context.definitionDocumentId);
    const defStatements = sourceDoc?.statements ?? statements;
    for (const body of context.definition.bodyStatements) {
      if (body.statementKind !== "element" || !moduleBodyStatementIsReachable(context, body)) continue;
      for (const site of body.scalarExpressions) {
        const expression = site.expression.ast;
        const optional = expression.kind === "binary" && expression.operator === "??";
        const read = optional ? expression.left : expression;
        if (site.parameterKey === null || read.kind !== "referenceAccess" || read.postfix.length !== 1 ||
            read.postfix[0]?.kind !== "member" || read.postfix[0].optional !== optional) continue;
        const target = optional
          ? site.expression.optionalMembers?.find(ref => ref.span.start === read.span.start && ref.span.end === read.span.end)?.target
          : site.expression.references.find(ref => ref.span.start === read.span.start && ref.span.end === read.span.end)?.target;
        if (target?.kind !== "recordField" || target.record.kind !== "recordValueForBinder" ||
            target.type?.kind !== "number" || (target.fieldPath?.length ?? 1) !== 1 ||
            target.field.recordStatementId !== target.record.typeIdentity) continue;
        const record = target.record;
        const loopBody = context.definition.bodyStatements.find(candidate => candidate.statementId === record.statementId);
        const loop = loopBody ? defStatements[loopBody.statementIndex] : undefined;
        const consumer = defStatements[body.statementIndex];
        if (!loopBody || loop?.kind !== "element" || loop.type !== "forGroup" ||
            consumer?.enclosing?.statementIndex !== loopBody.statementIndex ||
            loop.enclosing?.statementIndex !== context.definition.statementIndex || !loop.forSource ||
            target.record.binderId !== `binding:iteration:${loopBody.statementId}`) continue;
        const sourceReceipt = moduleIterationSourceReceipt(context, loopBody.statementIndex, loop.forSource);
        const parameter = sourceReceipt?.kind === "parameter" ? sourceReceipt.parameter : undefined;
        const value = context.instance.parameterBindings.find(binding => binding.parameterIndex === parameter?.parameterIndex)?.value;
        const source = value?.kind === "collection"
          ? sourceNamespace?.geometryArraySemanticAnalysis?.genericValuesByStatementId.get(value.targetValueId) : undefined;
        const elementType = value?.kind === "collection" && value.valueType.kind === "array"
          ? value.valueType.elementType : null;
        const nominal = optional && isDslOptionalValueType(elementType) ? elementType.valueType : elementType;
        if (!parameter || value?.kind !== "collection" || optional !== isDslOptionalValueType(elementType) ||
            nominal?.kind !== "record" || nominal.identity !== target.record.typeIdentity ||
            source?.ownerModuleDefinitionStatementIndex !== null || source.value?.kind !== "literal") continue;
        // Literal nominal arrays use the common binder field projection;
        // avoid a second frame-local scalar roster for direct field readers.
        if (recordIterationLiteralMembers(value.targetValueId, source.value,
          sourceNamespace?.recordSemanticAnalysis, nominal.identity, optional)) continue;
        let optionalMemberValueIds: string[] | undefined;
        if (optional) {
          const caller = optionalModuleRecordCallers.get(value.targetValueId);
          if (caller) {
            optionalMemberValueIds = [...caller.members.map(member => member.valueId)];
          } else {
            const members = recordIterationLiteralMembers(value.targetValueId, source.value,
              sourceNamespace?.recordSemanticAnalysis, nominal.identity, true);
            if (!members || members.some(member => member.kind === "record" && !member.value.constructor)) continue;
            const proved = members.map(member => member.kind === "none"
              ? { kind: "none" as const, valueId: recordValueCollectionIdFor([], member.statementId) }
              : { kind: member.inline ? "inline" as const : "named" as const, valueId: recordValueCollectionIdFor([], member.value.statementId) });
            optionalModuleRecordCallers.set(value.targetValueId, { sourceValueId: value.targetValueId,
              typeIdentity: nominal.identity, members: proved });
            optionalMemberValueIds = proved.map(member => member.valueId);
          }
        }
        const runtime = bodyRuntimeEntry(context, loopBody);
        const iteration = context.iterations.get(loopBody.statementId);
        if (!runtime || !iteration) continue;
        const callerSourceValueId = value.targetValueId;
        const numericIterationValueId = directNumericRecordIterationValueIdFor(callerSourceValueId);
        const useNumericIterationView = !optional && !loop.forCarries?.length &&
          authoredLiteralIds.has(numericIterationValueId);
        if (!optional && (!requiredModuleRecordCallers.has(callerSourceValueId) ||
            (useNumericIterationView && !requiredModuleRecordCallers.has(numericIterationValueId)))) {
          const sourceMembers = recordIterationLiteralMembers(callerSourceValueId, source.value,
            sourceNamespace?.recordSemanticAnalysis, nominal.identity, false);
          if (!sourceMembers || sourceMembers.some(member => member.kind !== "record")) continue;
          const members = sourceMembers.flatMap(member => member.kind === "record" ? [member.value] : []);
          requiredModuleRecordCallers.set(callerSourceValueId, {
            sourceValueId: callerSourceValueId, typeIdentity: nominal.identity,
            memberStatementIds: members.map(member => member.statementId)
          });
          if (useNumericIterationView && sourceNamespace) {
            requiredModuleRecordCallers.set(numericIterationValueId, {
              sourceValueId: numericIterationValueId, typeIdentity: nominal.identity,
              memberStatementIds: members.map(member =>
                canonicalDirectRecordArrayMember(sourceNamespace, source, member)?.statementId ?? member.statementId)
            });
          }
        }
        const bindingId = moduleRecordCollectionBinderFieldIdForPath([], iteration.id, [target.field]);
        const admitted = moduleRecordReads.get(runtime.elementId) ?? {
          callerSourceValueId, parameterIndex: parameter.parameterIndex, fields: new Map(),
          ...(useNumericIterationView ? { directNumericIterationValueId: numericIterationValueId } : {}),
          ...(optionalMemberValueIds ? { optionalMemberValueIds } : {})
        };
        if (optional) {
          const consumerRuntime = bodyRuntimeEntry(context, body);
          if (consumerRuntime) optionalModuleRecordConsumerOwners.set(consumerRuntime.elementId, loopBody.statementId);
        }
        if (admitted.fields.has(target.field.fieldIndex)) continue;
        const numberType = { kind: "number" as const };
        const type = optional ? { kind: "optional" as const, valueType: numberType } : numberType;
        admitted.fields.set(target.field.fieldIndex, { ...target.field, type, bindingId, fieldPath: [target.field] });
        moduleRecordReads.set(runtime.elementId, admitted);
        moduleRecordSeeds.push({ id: bindingId, kind: "typed", name: target.fieldName, nameSpan: null,
          statementIndex: loopBody.statementIndex, sourceOrder: 0, effectiveScopeId: iteration.scopeId,
          visibility: { kind: "typed", scopeId: iteration.scopeId }, mutability: "const",
          declaredType: type, resolutionMode: "preResolvedOnly" });
      }
    }
  }
  const additionalSeedIds = new Set<BindingId>();
  for (const seed of [...basePreResolvedSeeds, ...moduleSeeds, ...moduleIterationSeeds, ...moduleRecordSeeds]) {
    if (additionalSeedIds.has(seed.id)) continue;
    additionalSeedIds.add(seed.id);
    additionalSeeds.push(seed);
  }
  const combinedCatalog = buildBindingCatalog({
    scopeIndex: baseCatalog.scopeIndex,
    stableStatementIdByIndex,
    iterationBindings: iterationSeeds,
    additionalBindings: additionalSeeds,
    containerIndex: baseCatalog.containerIndex,
    ...(baseCatalog.sourceNamespaceBindingResolver
      ? { sourceNamespaceBindingResolver: baseCatalog.sourceNamespaceBindingResolver }
      : {})
  });
  const bindingsById = new Map(combinedCatalog.bindingsById);
  const remapForeignResolution = (
    resolution: BindingResolution,
    bindingIds: ReadonlyMap<BindingId, BindingId>
  ): BindingResolution => {
    const remap = (bindingId: BindingId) => bindingIds.get(bindingId) ?? bindingId;
    switch (resolution.kind) {
      case "resolved": {
        const binding = bindingsById.get(remap(resolution.binding.id));
        return binding ? { kind: "resolved", binding } : {
          kind: "undefined",
          name: resolution.binding.name,
          scopeId: "module-runtime-foreign",
          statementIndex: resolution.binding.statementIndex
        };
      }
      case "forward": return { ...resolution, bindingIds: resolution.bindingIds.map(remap) };
      case "self": return { ...resolution, bindingId: remap(resolution.bindingId) };
      case "duplicate": return { ...resolution, bindingIds: resolution.bindingIds.map(remap) };
      default: return resolution;
    }
  };
  const foreignReferences = [...foreignSourceScalars.values()].flatMap((foreign) =>
    foreign.analysis.bindingAnalysis.initializerReferences.map((reference) => ({
      ...reference,
      fromBindingId: foreign.bindingIdByLocalId.get(reference.fromBindingId) ?? reference.fromBindingId,
      resolution: remapForeignResolution(reference.resolution, foreign.bindingIdByLocalId)
    }))
  );
  const documentIterationBindingForTarget = (target: Extract<ModuleScalarSourceTarget, { kind: "iteration" }>) =>
    // Statement identity survives dense execution-order remapping; source
    // positions can already differ when geometry input indices are lowered.
    bindingsById.get(`binding:iteration:${target.statementId}`) ?? baseCatalog.bindings.find((binding) =>
      binding.kind === "iteration" &&
      binding.statementIndex === target.statementIndex &&
      binding.name === target.name
    );
  const resolvedBindingForContext = (target: ModuleScalarSourceTarget, context: InstanceContext): Binding | undefined => {
    if (target.kind === "documentBinding") return bindingsById.get(runtimeBindingIdForDocumentTarget(target));
    if (target.kind === "valueForBinder") {
      return valueForBinderBindingFor(target, context);
    }
    if (target.kind === "recordField" && target.record.kind === "recordValueForBinder" &&
        (target.fieldPath?.length ?? 1) === 1) {
      const authoredLoop = target.record.statementId;
      const body = context.definition.bodyStatements.find(candidate => candidate.statementId === authoredLoop);
      const runtime = body ? bodyRuntimeEntry(context, body) : null;
      const field = runtime ? moduleRecordReads.get(runtime.elementId)?.fields.get(target.field.fieldIndex) : undefined;
      if (field && field.recordStatementId === target.field.recordStatementId) return bindingsById.get(field.bindingId);
    }
    const info = bindingInfoForTarget(target, context);
    if (info) return bindingsById.get(info.id);
    if (target.kind === "recordField") {
      const bindingId = recordFieldBindingIdForTarget(target.record, target.field, context, target.fieldPath);
      return bindingId ? bindingsById.get(bindingId) : undefined;
    }
    if (target.kind === "iteration") return documentIterationBindingForTarget(target);
    return undefined;
  };

  function sourceNamespaceForContext(context: InstanceContext): SourceLexicalNamespaceIndex | undefined {
    return moduleRuntimeContext?.documentFor(context.definitionDocumentId)?.sourceLexicalNamespace ?? sourceNamespace;
  }

  // Saved and local Modules use the same defining-document scalar carry
  // semantics; retain legacy lowering inputs only when no exact Module plan
  // is present (e.g. other carry forms owned by the root compiler).
  const carryInputsByContext=new Map<string,readonly NonNullable<typeof collectionCarryInputs>[number][]>();
  const collectionCarryInputsForContext=(context:InstanceContext)=>{
    const existing=carryInputsByContext.get(context.key);if(existing)return existing;
    const local=context.definitionDocumentId===rootDocumentId?collectionCarryInputs.filter(carry=>context.definition.bodyStatements.some(body=>body.statementId===carry.ownerStatementId)):[];
    const inputs=[...new Map([...local,...context.definition.scalarCollectionCarries??[]].map(carry=>[carry.bindingId,carry])).values()];
    carryInputsByContext.set(context.key,inputs);return inputs;
  };

  const collectionValueIdFor = (
    valueId: string,
    context: InstanceContext | null
  ): string => {
    if (context && valueId.startsWith("carry-collection:")) {
      const suffix = valueId.endsWith(":initializer")
        ? ":initializer"
        : valueId.endsWith(":next")
          ? ":next"
          : "";
      const sourceBindingId = valueId.slice("carry-collection:".length, suffix ? -suffix.length : undefined);
      // Lowering may revisit an already projected collection ID while it
      // remaps the checked expression. Keep that remapping idempotent.
      if (sourceBindingId.startsWith("module-binding:")) return valueId;
      return `${immutableCarryCollectionValueId(moduleCarryBindingIdFor(context.path, sourceBindingId))}${suffix}`;
    }
    if (isOptionalMatchBinderId(valueId)) {
      return context ? moduleCollectionBinderIdFor(context.path, valueId) : valueId;
    }
    const recordValueIdentity = recordValueCollectionIdentityFor(valueId);
    if (recordValueIdentity) {
      if (recordValueIdentity.path.length === 2 && recordValueIdentity.path[0] === recordValueIdentity.statementId && /^(?:\d+|index:)/.test(recordValueIdentity.path[1]!)) {
        const sourceId = collectionValueIdFor(recordValueIdentity.statementId, context);
        return recordValueCollectionIdFor([sourceId, recordValueIdentity.path[1]!], sourceId);
      }
      if (recordValueIdentity.path.length > 0) return valueId;
      const owner = context && contextCandidatesFor(context).find((candidate) =>
        candidate.definition.recordValues.some((value) => value.value.statementId === recordValueIdentity.statementId)
      );
      if (owner) {
        return recordValueCollectionIdFor(owner.path, recordValueIdentity.statementId);
      }
      return valueId;
    }
    const fieldContents = recordFieldContentsCollectionIdentityFor(valueId);
    if (fieldContents) return recordFieldContentsCollectionValueIdFor(
      collectionValueIdFor(fieldContents.recordCollectionValueId, context), fieldContents.fieldPath
    );
    if (valueId.startsWith("record-field-collection:")) {
      try {
        const encoded = JSON.parse(valueId.slice("record-field-collection:".length)) as unknown;
        const identity = recordFieldCollectionIdentityFor(encoded);
        if (identity) {
          return recordFieldCollectionValueIdFor(
            collectionValueIdFor(identity.collectionValueId, context),
            identity.fieldPath[identity.fieldPath.length - 1]!,
            identity.fieldPath, identity.pointKey
          );
        }
      } catch {
        // The compiler only emits its own encoded field projection IDs.
      }
      return valueId;
    }
    const deferred = parseGeometryArrayDeferredModuleExportId(valueId);
    if (deferred) {
      const child = runtimeContextForSourceInstance(context, deferred.instanceStatementId);
      const exported = child?.definition.exports.find((candidate) => (candidate.kind === "collection" || candidate.kind === "record") && candidate.name === deferred.exportName);
      const sourceId=child&&exported?.kind==="collection"?moduleCollectionExportSourceValueIdFor(child.definition,exported):undefined;
      return child&&sourceId?moduleCollectionValueIdFor(child.path,sourceId)
        :child&&exported?.kind==="record"?recordTargetValueIdFor(exported.backingTarget,child)??valueId:valueId;
    }
    const parameterMatch = /^(.*):parameter:(\d+)$/.exec(valueId);
    if (parameterMatch && context) {
      const definitionStatementId = parameterMatch[1]!;
      const candidate = contextCandidatesFor(context).find((item) => item.definition.statementId === definitionStatementId);
      if (candidate) return candidate.definition.parameters[Number(parameterMatch[2])]?.recordTypeIdentity
        ? moduleRecordParameterCollectionValueIdFor(candidate.path, definitionStatementId, Number(parameterMatch[2]))
        : moduleCollectionValueIdFor(candidate.path, valueId);
    }
    if (context) {
      const analysis = sourceNamespaceForContext(context)?.geometryArraySemanticAnalysis;
      const local = analysis?.genericValuesByStatementId.get(valueId) ?? analysis?.valuesByStatementId.get(valueId);
      if (local?.ownerModuleDefinitionStatementIndex === context.definition.statementIndex) {
        return moduleCollectionValueIdFor(context.path, valueId);
      }
    }
    if (
      sourceNamespace?.geometryArraySemanticAnalysis?.genericValuesByStatementId.has(valueId) ||
      sourceNamespace?.geometryArraySemanticAnalysis?.valuesByStatementId.has(valueId)
    ) return valueId;
    if (moduleRuntimeContext) {
      for (const document of moduleRuntimeContext.documentsById.values()) {
        if (
          document.sourceLexicalNamespace.geometryArraySemanticAnalysis?.genericValuesByStatementId.has(valueId) ||
          document.sourceLexicalNamespace.geometryArraySemanticAnalysis?.valuesByStatementId.has(valueId)
        ) {
          return document.documentId === moduleRuntimeContext.rootDocumentId
            ? valueId
            : `module-document-collection:${encodeIdentityTuple([document.documentId, valueId])}`;
        }
      }
    }
    return valueId;
  };

  const recordTargetValueIdFor = (
    target: ModuleRecordSourceTarget,
    context: InstanceContext | null
  ): string | null => {
    if (target.kind === "recordValue") {
      return collectionValueIdFor(recordValueCollectionIdFor([], target.statementId), context);
    }
    if (target.kind === "recordValueForBinder" && context) {
      const owner = contextCandidatesFor(context).find(candidate => candidate.iterations.has(target.statementId));
      const loop = owner?.definition.bodyStatements.find(candidate => candidate.statementId === target.statementId);
      const statement = loop && (moduleRuntimeContext?.documentFor(owner!.definitionDocumentId)?.statements ?? statements)[loop.statementIndex];
      const receipt = owner && loop && statement?.kind === "element" && statement.type === "forGroup" && statement.forSource
        ? moduleIterationSourceReceipt(owner, loop.statementIndex, statement.forSource) : null;
      const elementType = receipt?.valueType?.kind === "array" ? receipt.valueType.elementType : null;
      const nominal = dslRequiredValueTypeOf(elementType);
      if (nominal?.kind === "record" && nominal.identity === target.typeIdentity) {
        const iteration = owner?.iterations.get(target.statementId);
        if (iteration) return recordIterationBinderValueIdFor(iteration.id);
      }
    }
    if (target.kind === "recordParameter") {
      const owner = context
        ? contextCandidatesFor(context).find((candidate) => candidate.definition.statementId === target.definitionStatementId)
        : null;
      return owner
        ? moduleRecordParameterCollectionValueIdFor(owner.path, target.definitionStatementId, target.parameterIndex)
        : null;
    }
    if (target.kind === "recordCollectionIndex") {
      const index = target.index.ast.kind === "numberLiteral" ? target.index.ast.value : null;
      const arrayType = "valueType" in target.collectionTarget ? target.collectionTarget.valueType : null;
      if (arrayType?.kind === "array" && isDslOptionalValueType(arrayType.elementType)) return indexedRecordValueCollectionIdFor(collectionValueIdFor(target.collectionValueId, context), target.index.ast);
      if ((target.members || arrayType?.kind === "array" && isDslOptionalValueType(arrayType.elementType)) && index !== null && Number.isInteger(index) && index >= 0) {
        const member = target.members?.[index] ?? recordTargetForCollectionMember(target.collectionValueId, index, context);
        return member ? recordTargetValueIdFor(member, context) : mappedRecordMemberValueIdFor(collectionValueIdFor(target.collectionValueId, context), index);
      }
      return collectionValueIdFor(target.collectionValueId, context);
    }
    if (target.kind === "deferredModuleRecordExport") {
      const child = runtimeContextForSourceInstance(context, target.instanceStatementId, target.instanceIdentity?.documentId);
      const exported = child?.definition.exports.find((candidate) =>
        candidate.kind === "record" && candidate.name === target.exportName && candidate.exportedStatementId === target.exportedStatementId
      );
      return child && exported?.kind === "record"
        ? recordTargetValueIdFor(exported.backingTarget, child)
        : null;
    }
    return null;
  };

  const scalarCollectionMemberFromLiteral = (
    sourceText: string,
    type: ScalarExpressionType
  ): ScalarProgramCollectionMember | null => {
    if (sourceText.trim() === "none") {
      return type.kind === "optional" ? { kind: "literal", type, value: { kind: "none" } } : null;
    }
    const literal = scanScalarSourceLiteral(sourceText, true);
    if (!literal) return null;
    const choiceType = type.kind === "choice"
      ? type
      : type.kind === "optional" && type.valueType.kind === "choice"
        ? type.valueType
        : null;
    const value: ScalarValue | null = literal.kind === "number"
      ? { kind: "number", value: literal.value }
      : literal.kind === "string"
        ? { kind: "string", value: literal.cooked }
        : literal.kind === "boolean"
          ? { kind: "boolean", value: literal.value }
          : choiceType && literal.kind === "choice"
            ? { kind: "choice", value: literal.raw, options: choiceType.options }
            : null;
    return value && scalarValueMatchesType(type, value) ? { kind: "literal", type, value } : null;
  };

  const recordCollectionMemberForTarget = (
    target: import("../dsl/geometryArraySemanticAnalysis").GenericArraySourceTarget,
    typeIdentity: string,
    context: InstanceContext | null
  ): ScalarProgramCollectionMember | null => {
    const analysis = (context ? sourceNamespaceForContext(context) : sourceNamespace)?.recordSemanticAnalysis;
    const definition = analysis?.definitionsByStatementId.get(typeIdentity);
    if (!definition) return null;
    let recordTarget: ModuleRecordSourceTarget | null = null;
    if (target.kind === "recordValue") {
      recordTarget = {
        kind: "recordValue",
        statementId: target.statementId,
        statementIndex: target.statementIndex,
        typeIdentity
      };
    } else if (target.kind === "moduleParameterValue") {
      recordTarget = {
        kind: "recordParameter",
        definitionStatementId: target.definitionStatementId,
        parameterIndex: target.parameterIndex,
        typeIdentity
      };
    }
    if (!recordTarget) return null;
    if(recordTarget.kind==="recordValue"&&analysis?.valuesByStatementId.get(recordTarget.statementId)?.inlineCollectionMember?.conditional){
      return {kind:"recordReference",typeIdentity,targetValueId:recordValueCollectionIdFor(context?.path??[],recordTarget.statementId)};
    }
    const fields: ScalarProgramRecordField[] = scalarFieldPathsFor(definition, [], analysis).flatMap(({ field, path: fieldPath, type }) => {
      const bindingId = recordFieldBindingIdForTarget(recordTarget!, field, context, fieldPath);
      return bindingId
        ? [{
            recordStatementId: field.recordStatementId,
            fieldIndex: field.fieldIndex,
            type,
            bindingId,
            ...(fieldPath.length > 1 ? { fieldPath } : {})
          }]
        : [];
    });
    return fields.length === scalarFieldPathsFor(definition, [], analysis).length
      ? { kind: "record", typeIdentity, fields }
      : null;
  };

  const scalarCollectionBindingForTarget = (
    target: import("../dsl/geometryArraySemanticAnalysis").GenericArraySourceTarget,
    context: InstanceContext | null
  ): BindingId | undefined => {
    if (target.kind === "scalarBinding") return context ? moduleCollectionBinderIdFor(context.path, target.bindingId) : undefined;
    if (target.kind === "moduleParameterValue") {
      return context
        ? contextCandidatesFor(context)
        .find((candidate) => candidate.definition.statementId === target.definitionStatementId)
        ?.parameters.get(target.parameterIndex)?.id
        : undefined;
    }
    if (target.kind !== "scalarValue") return undefined;
    const local = context ? contextCandidatesFor(context).map((candidate) => candidate.locals.get(target.statementId)).find(Boolean) : undefined;
    return local?.id
      ?? baseCatalog.bindingsById.get(`binding:${target.statementId}`)?.id
      ?? [...foreignSourceScalars.values()].flatMap((foreign) => {
        const localId = foreign.analysis.bindingAnalysis.catalog.bindings.find((binding) => binding.kind === "typed" && binding.statementIndex === target.statementIndex)?.id;
        return localId ? [foreign.bindingIdByLocalId.get(localId)] : [];
      }).find((bindingId): bindingId is BindingId => bindingId !== undefined);
  };

  let appendGeometryRecordFieldProjection: ((expression: ModuleScalarExpressionSemantic, context: InstanceContext | null) => void) | undefined;
  // Only ordinary scalar if-conditions with resolved members need the
  // canonical adapters that the earlier document-only collection pass lacks.
  const rootCollectionConditions = new Map<string, TypedScalarExpression>();
  const requiresRootCollectionMemberLowering = (expression: ModuleScalarExpressionSemantic) =>
    expression.references.some(({ target }) => target?.kind === "recordField") ||
    expression.optionalMembers?.some(({ target }) => target?.kind === "recordField") ||
    expression.geometryProperties.some(({ target }) => target?.kind === "geometryValueProperty") ||
    expression.geometryBuiltinArguments.some(({ reference }) => reference.target?.kind === "geometryValue");
  const buildModuleCollectionValues = (): ScalarProgramCollection[] => {
    const moduleCollectionValues: ScalarProgramCollection[] = [];
    const registeredRecordValueIds = new Set<string>();
    const registeredRecordFieldProjectionIds = new Set<string>();
    const registeredOptionalCollectionBinderIds = new Set(
      (documentScalarProgram?.collectionValues ?? []).map((value) => value.valueId)
    );
    const appendOptionalCollectionBinderAlias = (
      binderId: string,
      sourceValueId: string,
      context: InstanceContext | null
    ): void => {
      const valueId = context ? moduleCollectionBinderIdFor(context.path, binderId) : binderId;
      if (registeredOptionalCollectionBinderIds.has(valueId)) return;
      registeredOptionalCollectionBinderIds.add(valueId);
      moduleCollectionValues.push({ valueId, kind: "alias", targetValueId: collectionValueIdFor(sourceValueId, context) });
    };

    const recordMemberForValueTarget = (
      target: ModuleRecordSourceTarget,
      typeIdentity: string,
      context: InstanceContext | null
    ): ScalarProgramCollectionMember | null => {
      const analysis = (context ? sourceNamespaceForContext(context) : sourceNamespace)?.recordSemanticAnalysis;
      const definition = analysis?.definitionsByStatementId.get(typeIdentity);
      if (!definition) return null;
      const fields = scalarFieldPathsFor(definition, [], analysis).flatMap(({ field, path: fieldPath, type }) => {
        const bindingId = recordFieldBindingIdForTarget(target, field, context, fieldPath);
        return bindingId
          ? [{
              recordStatementId: field.recordStatementId,
              fieldIndex: field.fieldIndex,
              type,
              bindingId,
              ...(fieldPath.length > 1 ? { fieldPath } : {})
            }]
          : [];
      });
      return fields.length === scalarFieldPathsFor(definition, [], analysis).length
        ? { kind: "record", typeIdentity, fields }
        : null;
    };

    const appendValueCollectionCardinality = (
      value: import("../dsl/geometryArraySemantics").DslArrayLiteralValue<import("../dsl/geometryArraySemanticAnalysis").GenericArraySourceTarget>,
      valueId: string
    ): boolean => {
      const element = value.valueType.elementType;
      if (!isDslGeometryValueType(element) && (!isDslOptionalValueType(element) || element.valueType.kind !== "record")) return false;
      // Like geometry collections, this array descriptor supplies cardinality
      // and forwarding edges. Record values and their presence stay in their
      // canonical nominal singleton descriptors, never scalar record values.
      moduleCollectionValues.push({ valueId, kind: "literal", members: value.members.map((_, value) => ({
        kind: "literal", type: { kind: "number" }, value: { kind: "number", value }
      })) });
      return true;
    };

    const recordValueSemanticForTarget = (
      target: Extract<ModuleRecordSourceTarget, { kind: "recordValue" }>,
      context: InstanceContext | null
    ): ModuleRecordValueSemantic | undefined => {
      if (context) {
        for (const candidate of contextCandidatesFor(context)) {
          const recordValue = candidate.definition.recordValues.find((value) => value.value.statementId === target.statementId);
          if (recordValue) return recordValue;
        }
      }
      return moduleSemanticAnalysis.rootRecordValuesByStatementId.get(target.statementId);
    };

    const appendCanonicalRecordFieldContentsForTarget = (
      target: ModuleRecordSourceTarget,
      fieldPath: readonly RecordFieldIdentity[],
      context: InstanceContext | null,
      contextAnalysis: GeometryArraySemanticAnalysis
    ): string | null => {
      const recordValueId = recordTargetValueIdFor(target, context);
      if (!recordValueId) return null;
      const valueId = recordFieldContentsCollectionValueIdFor(recordValueId, fieldPath);
      if (registeredRecordFieldContentsIds.has(valueId)) return valueId;
      if (target.kind === "recordValue") {
        const recordValue = recordValueSemanticForTarget(target, context);
        if (recordValue?.valueExpression) {
          appendRecordFieldContentsForExpression(recordValue.valueExpression, fieldPath, valueId, context, contextAnalysis,
            executionPositionForValue(context?.path ?? [], recordValue.value.statementIndex),
            new Map((recordValue.collectionCapturedBindingIds??[]).map(id=>[id,context?moduleCollectionBinderIdFor(context.path,id):id])));
          return valueId;
        }
      }
      registeredRecordFieldContentsIds.add(valueId);

      moduleCollectionValues.push({ valueId, kind: "none" });
      return valueId;
    };

    const appendMappedRecordFieldContents = (
      mappedValue: import("../dsl/geometryArraySemantics").DslArrayMappedValue,
      mappedBody: NonNullable<ModuleDefinitionSemantic["mappedRecordCollectionBodies"]>[number],
      fieldPath: readonly RecordFieldIdentity[],
      index: number,
      context: InstanceContext | null,
      collectionValueId = collectionValueIdFor(mappedBody.statementId, context)
    ): void => {
      const contextAnalysis = (context ? sourceNamespaceForContext(context) : sourceNamespace)?.geometryArraySemanticAnalysis;
      if (!contextAnalysis) return;
      const mappedRecordValueId = mappedRecordMemberValueIdFor(collectionValueId, index);
      const canonicalValueId = recordFieldContentsCollectionValueIdFor(mappedRecordValueId, fieldPath);
      if (registeredRecordFieldContentsIds.has(canonicalValueId)) return;
      registeredRecordFieldContentsIds.add(canonicalValueId);
      // When the source has conditional length, a constant map result field
      // alone cannot prove that this ordinal actually exists in that source.
      const uncertainLength=collectionLengthForValueIdAt(mappedValue.sourceValueId,context)===undefined;
      const valueId=uncertainLength?`${canonicalValueId}:selected`:canonicalValueId;
      if(uncertainLength){
        const span=mappedValue.sourceSpan;
        const length:TypedScalarExpression={kind:"geometryProperty",span,elementNameSpan:span,propertySpan:span,
          elementName:mappedValue.sourceValueId,elementId:null,collectionValueId:collectionValueIdFor(mappedValue.sourceValueId,context),
          collectionLength:null,property:"length",targetSourceOrder:-1,type:{kind:"number"}};
        const emptyValueId=`${canonicalValueId}:out-of-range`;
        moduleCollectionValues.push({valueId:emptyValueId,kind:"literal",members:[]});
        moduleCollectionValues.push({valueId:canonicalValueId,kind:"if",condition:{kind:"binary",operator:">",span,type:{kind:"boolean"},
          left:length,right:{kind:"numberLiteral",span,type:{kind:"number"},value:index}},thenValueId:valueId,elseValueId:emptyValueId,
          sourceOrder:executionPositionForValue(context?.path??[],mappedBody.statementIndex)});
      }

      const leaf = fieldPath.at(-1)!;
      const fieldType = (context ? sourceNamespaceForContext(context) : sourceNamespace)?.recordSemanticAnalysis
        ?.definitionsByStatementId.get(leaf.recordStatementId)?.fields.find(field => field.fieldIndex === leaf.fieldIndex)?.type;
      const fieldValue = recordFieldValueExpressionAt(mappedBody.expression, fieldPath, undefined, fieldType);
      if (fieldValue?.kind === "collection" && fieldValue.value) {
        const contents = fieldValue.value.kind === "alias" ? recordFieldContentsCollectionIdentityFor(fieldValue.value.targetValueId) : null;
        const binderRecord = contents ? recordValueCollectionIdentityFor(contents.recordCollectionValueId) : null;
        if (binderRecord?.statementId === mappedBody.binderId) {
          const targetValueId = contents ? appendRecordCollectionMemberFieldContents(mappedValue.sourceValueId, index, contents.fieldPath, context, contextAnalysis, executionPositionForValue(context?.path ?? [], mappedBody.statementIndex)) : null;
          moduleCollectionValues.push(targetValueId ? { valueId, kind: "alias", targetValueId } : { valueId, kind: "none" });
        } else {
          const sourceDeclaration=contextAnalysis.genericValuesByStatementId.get(mappedValue.sourceValueId);
          const sourceStatementIndex=sourceDeclaration?.statementIndex??-1;
          const source = recordTargetForCollectionMember(mappedValue.sourceValueId, index, context) ??
            (mappedValue.sourceElementType.kind === "record" && mappedValue.sourceElementType.identity ? {
              kind:"recordCollectionIndex" as const,collectionValueId:mappedValue.sourceValueId,
              collectionLength:collectionLengthForValueIdAt(mappedValue.sourceValueId,context)??null,
              targetSourceOrder:sourceStatementIndex<0||context?sourceStatementIndex:executionPositionForValue([],sourceStatementIndex),typeIdentity:mappedValue.sourceElementType.identity,
              index:{ast:{kind:"numberLiteral" as const,span:mappedValue.sourceSpan,value:index},type:{kind:"number" as const},references:[],geometryProperties:[],geometryBuiltinArguments:[]},
              collectionTarget:{kind:"collectionValue" as const,statementId:mappedValue.sourceValueId,statementIndex:sourceStatementIndex,valueType:{kind:"array" as const,elementType:mappedValue.sourceElementType}},
              source:mappedValue.sourceValueId,referenceSpan:mappedValue.sourceSpan,nameSpan:mappedValue.sourceSpan
            }:null);
          const bindExpression = (expression: ModuleScalarExpressionSemantic): ModuleScalarExpressionSemantic =>
            bindRecordValueBinder(expression, mappedBody.binderId, source);
          const bindContents = (value: typeof fieldValue.value): NonNullable<typeof fieldValue.value> => {
            if (!value) throw new Error("mapped record field contents missing");
            if (value.kind === "literal") return { ...value, members: value.members.map(member => ({ ...member, ...(member.expression ? { expression: bindExpression(member.expression) } : {}) })) };
            if (value.kind === "if") return { ...value, ...(value.condition ? { condition: bindExpression(value.condition) } : {}), thenValue: bindContents(value.thenValue), elseValue: bindContents(value.elseValue) };
            if (value.kind === "match") return { ...value, ...(value.scrutinee ? { scrutinee: bindExpression(value.scrutinee) } : {}), arms: value.arms.map(arm => ({ ...arm, value: bindContents(arm.value) })) };
            if (value.kind === "coalesce") return { ...value, left: bindContents(value.left), right: bindContents(value.right) };
            return value;
          };
          const contents = bindContents(fieldValue.value);
          if (context) appendConditional(contents, valueId, context, contextAnalysis, mappedBody.statementIndex);
          else appendRootConditional(contents, valueId, executionPositionForValue([], mappedBody.statementIndex));
        }
        return;
      }

      const sourceTarget = mappedBody.expression.kind === "reference" &&
        mappedBody.expression.reference.target?.kind === "recordValueForBinder"
        ? recordTargetForCollectionMember(mappedValue.sourceValueId, index, context)
        : mappedBody.expression.kind === "reference" && mappedBody.expression.reference.target
          ? mappedBody.expression.reference.target
          : null;
      if (sourceTarget) {
        const sourceContentsValueId = appendCanonicalRecordFieldContentsForTarget(
          sourceTarget,
          fieldPath,
          context,
          contextAnalysis
        );
        if (sourceContentsValueId) {
          moduleCollectionValues.push({ valueId, kind: "alias", targetValueId: sourceContentsValueId });
          return;
        }
      }
      moduleCollectionValues.push({ valueId, kind: "none" });
    };

    // A mapped source can itself own a mapped field. Resolve that occurrence
    // through the same field-content producer instead of treating it as an
    // absent literal record member.
    const appendPreparedRecordMemberFieldContents = (
      target: ModuleRecordSourceTarget,
      fieldPath: readonly RecordFieldIdentity[],
      context: InstanceContext | null,
      analysis: GeometryArraySemanticAnalysis,
      sourceOrder: number,
      occurrenceId: string,
      captures: ReadonlyMap<BindingId, BindingId>
    ): string | null => {
      const semantic = target.kind === "recordValue" ? recordValueSemanticForTarget(target,context) : null;
      if (semantic?.valueExpression && semantic.collectionCapturedBindingIds?.length) {
        // A conditional literal owns its field in the matched occurrence, not
        // in an unrelated global projection of the same authored constructor.
        appendRecordFieldContentsForExpression(semantic.valueExpression,fieldPath,occurrenceId,context,analysis,sourceOrder,captures);
        return occurrenceId;
      }
      return appendCanonicalRecordFieldContentsForTarget(target,fieldPath,context,analysis);
    };

    const appendRecordCollectionMemberFieldContents = (
      collectionId: string,
      index: number,
      fieldPath: readonly RecordFieldIdentity[],
      context: InstanceContext | null,
      analysis: GeometryArraySemanticAnalysis,
      sourceOrder: number,
      seen: ReadonlySet<string> = new Set()
    ): string | null => {
      const sourceKey=encodeIdentityTuple([...(context?.path??[]),collectionId]);
      if (seen.has(sourceKey)) return null;
      const nextSeen = new Set([...seen,sourceKey]);
      const resolved=recordCollectionSourceFor(collectionId,context);
      if(!resolved)return null;
      const current=resolved.context;
      const currentAnalysis=(current?sourceNamespaceForContext(current):sourceNamespace)?.geometryArraySemanticAnalysis??analysis;
      const value=resolved.value;
      const canonicalId=collectionValueIdFor(collectionId,context);
      const projectionId= `record-field-projection:${encodeIdentityTuple([canonicalId,String(index),recordFieldPathKey(fieldPath)])}`;
      if(value.kind==="alias")return appendRecordCollectionMemberFieldContents(value.targetValueId,index,fieldPath,current,currentAnalysis,sourceOrder,nextSeen);
      if(value.kind==="map"){
        const body=(current?.definition.mappedRecordCollectionBodies??moduleSemanticAnalysis.mappedRecordCollectionBodies).find(candidate=>candidate.binderId===value.binderId);
        if(body){
          const mapId=collectionValueIdFor(resolved.sourceValueId??body.statementId,current);
          appendMappedRecordFieldContents(value,body,fieldPath,index,current,mapId);
          return recordFieldContentsCollectionValueIdFor(mappedRecordMemberValueIdFor(mapId,index),fieldPath);
        }
      }
      if(value.kind==="literal"){
        const member=value.members[index];
        const target=member?recordTargetForGenericArraySourceTarget(member.target,current):null;
        return target?appendCanonicalRecordFieldContentsForTarget(target,fieldPath,current,currentAnalysis):null;
      }
      if(registeredRecordFieldContentsIds.has(projectionId))return projectionId;
      registeredRecordFieldContentsIds.add(projectionId);
      type ArrayValue=typeof resolved.value;
      const project=(node:ArrayValue,id:string,sourceId:string,captures:ReadonlyMap<BindingId,BindingId>=new Map(),aliases:ReadonlyMap<string,string>=new Map()):void=>{
        if(node.kind==="if"){
          const thenValueId=`${id}:then`,elseValueId=`${id}:else`;
          project(node.thenValue,thenValueId,`${sourceId}:then`,captures,aliases);
          project(node.elseValue,elseValueId,`${sourceId}:else`,captures,aliases);
          if(node.condition)moduleCollectionValues.push({valueId:id,kind:"if",condition:lowerCollectionScalar(node.condition,current??undefined,captures),thenValueId,elseValueId,sourceOrder});
          return;
        }
        if(node.kind==="match"){
          if(!node.scrutinee)return;
          const lowered=lowerCollectionScalar(node.scrutinee,current??undefined,captures);
          const scrutinee=remapTypedExpressionCollectionValueIds(optionalCollectionMatchPresenceProjection(lowered),valueId=>collectionValueIdFor(valueId,current));
          const arms=node.arms.map(arm=>{
            const armId=`${id}:arm:${arm.label}`;
            const binder=arm.binderId;
            const projectedBinder=(binderId:string)=>moduleCollectionBinderIdFor([...(current?.path??[]),id],binderId);
            const nextCaptures=binder?new Map([...captures,[binder,projectedBinder(binder)]]):captures;
            const scrutineeId=node.scrutinee?.references.find(reference=>reference.optionalCollectionMatch)?.optionalCollectionMatch?.collectionValueId;
            const nextAliases=binder&&scrutineeId?new Map([...aliases,[binder,aliases.get(scrutineeId)??scrutineeId]]):aliases;
            project(arm.value,armId,`${sourceId}:arm:${arm.label}`,nextCaptures,nextAliases);
            return collectionMatchArm(arm.label,armId,binder,lowered,projectedBinder);
          });
          moduleCollectionValues.push({valueId:id,kind:"match",scrutinee,arms,sourceOrder});
          return;
        }
        if(node.kind==="coalesce"){
          const leftId=`${id}:left`,rightId=`${id}:right`;
          project(node.left,leftId,`${sourceId}:left`,captures,aliases);
          project(node.right,rightId,`${sourceId}:right`,captures,aliases);
          const scrutinee = recordCollectionPresenceExpression(`${sourceId}:left`);
          moduleCollectionValues.push({valueId:id,kind:"match",scrutinee,arms:[{label:"none",valueId:rightId},{label:"some",valueId:leftId,binderId:moduleCollectionBinderIdFor([id],"presence"),binderType:{kind:"number"}}],sourceOrder});
          return;
        }
        let fieldContents:string|null=null;
        if(node.kind==="alias")fieldContents=appendRecordCollectionMemberFieldContents(aliases.get(node.targetValueId)??node.targetValueId,index,fieldPath,current,currentAnalysis,sourceOrder,nextSeen);
        else if(node.kind==="literal"){
          const member=node.members[index];
          const target=member?recordTargetForGenericArraySourceTarget(member.target,current):null;
          if(target){
            fieldContents=appendPreparedRecordMemberFieldContents(target,fieldPath,current,currentAnalysis,sourceOrder,id,captures);
            if(fieldContents===id)return;
          }
        }else if(node.kind==="map"){
          const body=(current?.definition.mappedRecordCollectionBodies??moduleSemanticAnalysis.mappedRecordCollectionBodies).find(candidate=>candidate.binderId===node.binderId);
          if(body){appendMappedRecordFieldContents(node,body,fieldPath,index,current,sourceId);fieldContents=recordFieldContentsCollectionValueIdFor(mappedRecordMemberValueIdFor(sourceId,index),fieldPath);}
        }
        moduleCollectionValues.push(fieldContents?{valueId:id,kind:"alias",targetValueId:fieldContents}:{valueId:id,kind:"literal",members:[]});
      };
      project(value,projectionId,collectionValueIdFor(resolved.sourceValueId??collectionId,current));
      return projectionId;
    };

    const appendIndexedRecordSelection = (
      target: Extract<ModuleRecordSourceTarget, { kind: "recordCollectionIndex" }>,
      context: InstanceContext | null,
      sourceOrder: number,
      fieldProjection?: { valueId: string; fieldPath: readonly RecordFieldIdentity[]; analysis: GeometryArraySemanticAnalysis; capturedMatchBinderIds: ReadonlyMap<BindingId, BindingId> },
      selectionOwner?: string
    ): void => {
      const valueId = fieldProjection?.valueId ?? indexedRecordValueCollectionIdFor(
        collectionValueIdFor(target.collectionValueId, context), target.index.ast, selectionOwner ?? target.directOptionalRead?.statementId
      );
      if (!fieldProjection) {
        if (registeredRecordValueIds.has(valueId)) return;
        registeredRecordValueIds.add(valueId);
      }
      const index = lowerCollectionScalar(target.index, context ?? undefined, fieldProjection?.capturedMatchBinderIds);
      const span = target.index.ast.span;

      const appendCanonicalNominalSelection = (
        id: string, sourceId: string, current: InstanceContext | null, producerOrder: number
      ): boolean => {
        const analysis=(current?sourceNamespaceForContext(current):sourceNamespace)?.recordSemanticAnalysis;
        const typeIdentity=target.typeIdentity;
        const definition=analysis?.definitionsByStatementId.get(typeIdentity);
        if (!definition || !analysis || index.type?.kind!=="number") return false;
        const seedId=`${id}:selection-seed`;
        const fields=scalarFieldPathsFor(definition,[],analysis).map(({field,path:fieldPath,type})=>{
          const fieldValueId=recordFieldCollectionValueIdFor(sourceId,field,fieldPath);
          if(!registeredRecordFieldProjectionIds.has(fieldValueId)){
            registeredRecordFieldProjectionIds.add(fieldValueId);
            moduleCollectionValues.push({kind:"recordField",valueId:fieldValueId,sourceValueId:sourceId,
              field:{...field,type,...(fieldPath.length>1?{fieldPath}:{})},sourceOrder:producerOrder});
          }
          const body:TypedScalarExpression={kind:"collectionIndex",span,nameSpan:target.nameSpan,name:target.source,
            collectionValueId:fieldValueId,collectionLength:target.collectionLength,targetSourceOrder:producerOrder,index,type};
          return {...field,type,body,...(fieldPath.length>1?{fieldPath}:{})};
        });
        moduleCollectionValues.push({kind:"literal",valueId:seedId,members:[{kind:"record",typeIdentity,fields:[]}]},
          {kind:"recordMap",valueId:id,sourceValueId:seedId,sourceTypeIdentity:typeIdentity,resultTypeIdentity:typeIdentity,
            binderId:`${id}:selection-binder`,binderFields:[],fields,sourceOrder});
        return true;
      };
      // A guarded field read selects from the actual, nonoptional nominal
      // collection. Rebuilding its match arms would give the selected
      // member a new binder ID while the member still reads its original
      // producer's captured binder. Project all fields through that producer.
      const sourceType="valueType" in target.collectionTarget ? target.collectionTarget.valueType : null;
      if (!fieldProjection && (selectionOwner || target.directOptionalRead) &&
          sourceType?.kind==="array" && !isDslOptionalValueType(sourceType.elementType)) {
        const producerOrder=target.targetSourceOrder<0 ? 0 : context
          ? executionOrderForValue(context.path,target.targetSourceOrder)
          : executionPositionForValue([],target.targetSourceOrder);
        if (appendCanonicalNominalSelection(valueId,collectionValueIdFor(target.collectionValueId,context),context,producerOrder)) return;
      }
      const appendSource = (sourceId: string, id: string, current: InstanceContext | null, seen: ReadonlySet<string>,
        captures: ReadonlyMap<BindingId,BindingId>, aliases: ReadonlyMap<string,string>): void => {
        const key = `${pathKey(current?.path ?? [])}:${sourceId}`;
        if (seen.has(key)) return;
        const source = recordCollectionSourceFor(sourceId, current);
        if (source) appendValue(source.value, id, source.context, collectionValueIdFor(source.sourceValueId??sourceId,source.context), new Set([...seen, key]),captures,aliases);
      };
      const appendValue = (
        value: import("../dsl/geometryArraySemantics").DslArraySemanticValue<import("../dsl/geometryArraySemanticAnalysis").GenericArraySourceTarget>,
        id: string,
        current: InstanceContext | null,
        sourceId:string,
        seen: ReadonlySet<string>,
        captures:ReadonlyMap<BindingId,BindingId>,aliases:ReadonlyMap<string,string>
      ): void => {
        if (value.kind === "alias") { appendSource(aliases.get(value.targetValueId)??value.targetValueId, id, current, seen,captures,aliases); return; }
        if (value.kind === "none") { moduleCollectionValues.push({ valueId: id, kind: "none" }); return; }
        if (value.kind === "if") {
          appendValue(value.thenValue, `${id}:then`, current,`${sourceId}:then`, seen,captures,aliases);
          appendValue(value.elseValue, `${id}:else`, current,`${sourceId}:else`, seen,captures,aliases);
          if (value.condition) moduleCollectionValues.push({ valueId: id, kind: "if", condition: lowerCollectionScalar(value.condition, current ?? undefined,captures), thenValueId: `${id}:then`, elseValueId: `${id}:else`, sourceOrder });
          return;
        }
        if (value.kind === "match") {
          if(!value.scrutinee)return;
          const lowered=lowerCollectionScalar(value.scrutinee,current??undefined,captures);
          const scrutinee=fieldProjection
            ? remapTypedExpressionCollectionValueIds(optionalCollectionMatchPresenceProjection(lowered),valueId=>collectionValueIdFor(valueId,current))
            : optionalCollectionMatchPresenceProjection(lowered);
          const projectedBinder=(binder:string)=>moduleCollectionBinderIdFor(fieldProjection || selectionOwner || target.directOptionalRead ? [...(current?.path??[]),id] : current?.path??[],binder);
          const arms = value.arms.map(arm => {
            const armId = `${id}:arm:${arm.label}`;
            const binder=optionalMatchProjectionBinderId(value.span,arm);
            const nextCaptures=binder?new Map([...captures,[binder,projectedBinder(binder)]]):captures;
            const scrutineeId=value.scrutinee?.references.find(reference=>reference.optionalCollectionMatch)?.optionalCollectionMatch?.collectionValueId;
            const nextAliases=binder&&scrutineeId?new Map([...aliases,[binder,aliases.get(scrutineeId)??scrutineeId]]):aliases;
            appendValue(arm.value, armId, current,`${sourceId}:arm:${arm.label}`,seen,nextCaptures,nextAliases);
            return collectionMatchArm(arm.label,armId,binder,lowered,projectedBinder);
          });
          moduleCollectionValues.push({valueId:id,kind:"match",scrutinee,arms,sourceOrder});
          return;
        }
        if (value.kind === "coalesce") {
          const leftValueId=`${id}:left`,rightValueId=`${id}:right`;
          appendValue(value.left,leftValueId,current,`${sourceId}:left`,seen,captures,aliases);
          appendValue(value.right,rightValueId,current,`${sourceId}:right`,seen,captures,aliases);
          if(fieldProjection){
            const scrutinee = recordCollectionPresenceExpression(`${sourceId}:left`);
            moduleCollectionValues.push({valueId:id,kind:"match",scrutinee,arms:[{label:"none",valueId:rightValueId},{label:"some",valueId:leftValueId,binderId:moduleCollectionBinderIdFor([id],"presence"),binderType:{kind:"number"}}],sourceOrder});
          }else moduleCollectionValues.push({ valueId: id, kind: "coalesce", leftValueId, rightValueId, sourceOrder });
          return;
        }
        if (!fieldProjection && value.kind === "map" && value.resultElementType.kind === "record") {
          const producerOrder=current?executionOrderForValue(current.path,value.sourceOrder):executionPositionForValue([],value.sourceOrder);
          appendCanonicalNominalSelection(id,sourceId,current,producerOrder);
          return;
        }
        const mappedBody = fieldProjection && value.kind === "map"
          ? (current?.definition.mappedRecordCollectionBodies??moduleSemanticAnalysis.mappedRecordCollectionBodies).find(body=>body.binderId===value.binderId)
          : undefined;
        const exactLength=value.kind==="literal"?value.members.length:value.kind==="map"&&mappedBody?collectionLengthForValueIdAt(value.sourceValueId,current):undefined;
        const memberCount=exactLength??(value.kind==="map"&&mappedBody?collectionLengthForValueIdAt(value.sourceValueId,current,new Set(),true):undefined);
        if(memberCount===undefined||!Number.isSafeInteger(memberCount)||memberCount<0||
            (value.kind==="map"&&target.index.ast.kind!=="numberLiteral"&&memberCount>MAX_COLLECTION_SELECTION_CANDIDATES))return;
        // Index the ordinal scaffold through the existing checked evaluator;
        // only the selected singleton's nominal record fields are requested.
        const boundsId = `${id}:bounds`;
        const absentId = `${id}:absent`;
        moduleCollectionValues.push({ valueId: boundsId, kind: "literal", members: Array.from({length:memberCount},(_,i)=>({ kind: "literal", type: { kind: "number" }, value: { kind: "number", value: i } })) });
        moduleCollectionValues.push({ valueId: absentId, kind: "none" });
        const checkedIndex: TypedScalarExpression = { kind: "collectionIndex", span, nameSpan: target.nameSpan, name: target.source, collectionValueId: boundsId, collectionLength: memberCount, targetSourceOrder: -1, index, type: { kind: "number" } };
        const fixedOrdinal=target.index.ast.kind==="numberLiteral"&&Number.isInteger(target.index.ast.value)&&target.index.ast.value>=0?target.index.ast.value:null;
        // A fixed read needs just one field projection; still keep the same
        // checked selector so an invalid ordinal cannot masquerade as none.
        const ordinals=fixedOrdinal===null?Array.from({length:Math.max(1,memberCount)},(_,ordinal)=>ordinal):[fixedOrdinal];
        for (const [candidatePosition,i] of ordinals.entries()) {
          const member = value.kind==="literal"?value.members[i]:undefined;
          const record = member ? recordTargetForGenericArraySourceTarget(member.target, current) : null;
          let memberId:string|null=null;
          if(fieldProjection&&value.kind==="map"&&mappedBody&&i<memberCount){
            appendMappedRecordFieldContents(value,mappedBody,fieldProjection.fieldPath,i,current,sourceId);
            memberId=recordFieldContentsCollectionValueIdFor(mappedRecordMemberValueIdFor(sourceId,i),fieldProjection.fieldPath);
          }else if(record)memberId=fieldProjection?appendPreparedRecordMemberFieldContents(
            record,fieldProjection.fieldPath,current,(current?sourceNamespaceForContext(current):sourceNamespace)?.geometryArraySemanticAnalysis??fieldProjection.analysis,
            sourceOrder,`${id}:field:${i}`,captures
          ):recordTargetValueIdFor(record,current);
          let condition:TypedScalarExpression={kind:"binary",operator:"==",span,type:{kind:"boolean"},left:checkedIndex,right:{kind:"numberLiteral",span,value:i,type:{kind:"number"}}};
          if(exactLength===undefined&&value.kind==="map"){
            // The upper bound only allocates alternatives; verify actual
            // cardinality before selecting a field from a shorter map.
            const length:TypedScalarExpression={kind:"geometryProperty",span,elementNameSpan:span,propertySpan:span,elementName:value.sourceValueId,elementId:null,collectionValueId:collectionValueIdFor(value.sourceValueId,current),collectionLength:null,property:"length",targetSourceOrder:-1,type:{kind:"number"}};
            condition={kind:"binary",operator:"&&",span,type:{kind:"boolean"},left:condition,right:{kind:"binary",operator:">",span,type:{kind:"boolean"},left:length,right:{kind:"numberLiteral",span,value:i,type:{kind:"number"}}}};
          }
          moduleCollectionValues.push({ valueId: candidatePosition === 0 ? id : `${id}:index:${i}`, kind: "if",condition,
            thenValueId: memberId ?? absentId, elseValueId: candidatePosition + 1 < ordinals.length ? `${id}:index:${ordinals[candidatePosition+1]}` : absentId, sourceOrder });
        }
      };
      appendSource(target.collectionValueId,valueId,context,new Set(),fieldProjection?.capturedMatchBinderIds??new Map(),new Map());
    };

    type RecordMapDescriptor = Extract<ScalarProgramCollection, { kind: "recordMap" }>;
    const appendRecordMapWithComputedMembers = (
      base: RecordMapDescriptor,
      analysis: RecordSemanticAnalysis | null | undefined
    ): void => {
      const definition = analysis?.definitionsByStatementId.get(base.resultTypeIdentity);
      if (!analysis || !definition) {
        moduleCollectionValues.push(base);
        return;
      }

      const typeIdentity = definition.statementId;
      type FieldShape = Omit<ScalarProgramRecordField, "bindingId">;
      const keyFor = (field: FieldShape) =>
        recordFieldPathKey(field.fieldPath ?? [{ recordStatementId: field.recordStatementId, fieldIndex: field.fieldIndex }]);
      const available = new Map(base.fields.map(({ recordStatementId, fieldIndex, type, fieldPath }) => {
        const shape: FieldShape = { recordStatementId, fieldIndex, type, ...(fieldPath ? { fieldPath } : {}) };
        return [keyFor(shape), shape] as const;
      }));
      const outputShapes = scalarFieldPathsFor(definition, [], analysis).map(({ field, path, type }) => ({
        ...field, type, ...(path.length > 1 ? { fieldPath: path } : {})
      }));
      const pending = outputShapes.flatMap(shape => {
        if (available.has(keyFor(shape))) return [];
        const owner = computedDefinitionForField(analysis, shape);
        if (!owner) return [];
        const symbolicReceiverId = recordComputedReceiverKeyFor(owner.statementId);
        const templateKey = recordScalarBindingIdForPath(symbolicReceiverId, [shape]);
        const imported = importedRecordDefaults.get(templateKey);
        const template = imported?.definition ?? documentRecordDefaultAnalysis?.recordDefaults?.get(templateKey);
        const prefix = shape.fieldPath?.slice(0, -1) ?? [];
        const symbolicPaths = new Map(scalarRecordFieldPaths(analysis, owner).map(({ path }) => [
          recordScalarBindingIdForPath(symbolicReceiverId, path), recordFieldPathKey([...prefix, ...path])
        ] as const));
        const dependencies = template?.references.flatMap(reference => {
          const id = reference.resolution.kind === "resolved" ? reference.resolution.binding.id : undefined;
          const key = id ? symbolicPaths.get(id) : undefined;
          return key ? [key] : [];
        }) ?? [];
        return [{ shape, template, imported, symbolicPaths, dependencies }];
      });
      if (pending.length === 0) {
        moduleCollectionValues.push(base);
        return;
      }

      let sourceValueId = `${base.valueId}:inputs`;
      moduleCollectionValues.push({ ...base, valueId: sourceValueId });
      let remaining = pending;
      let ordinal = 0;
      while (remaining.length > 0) {
        // Use the already type-checked definition template dependencies to
        // build successive lazy maps. A binder always reads the same element
        // index in the prior map, including for nonconstant caller indexes.
        const ready = remaining.filter(field => field.template && field.dependencies.every(key => available.has(key)));
        if (ready.length === 0) break;
        const selected = new Set(ready);
        remaining = remaining.filter(field => !selected.has(field));
        const valueId = remaining.length ? `${base.valueId}:computed:${ordinal++}` : base.valueId;
        const binderId = `${valueId}:binder`;
        const prior = new Map([...available].map(([key, shape]) => [
          key, { ...shape, bindingId: `${binderId}:${key}` }
        ] as const));
        const span = { start: 0, end: 0 };
        const fields: RecordMapDescriptor["fields"][number][] = [...prior.values()].map(({ bindingId, ...shape }) => ({
          ...shape, body: { kind: "reference", bindingId, name: "member", span, nameSpan: span, type: shape.type }
        }));
        for (const { shape, template, imported, symbolicPaths } of ready) {
          if (!template) continue;
          const bindingIds = new Map(imported?.foreign.bindingIdByLocalId ?? []);
          for (const reference of template.references) {
            if (reference.resolution.kind !== "resolved") continue;
            const id = reference.resolution.binding.id;
            const key = symbolicPaths.get(id);
            const binding = key ? prior.get(key) : undefined;
            if (binding) bindingIds.set(id, binding.bindingId);
            else if (!imported) bindingIds.set(id, id);
          }
          fields.push({ ...shape, body: remapTypedExpressionBindingIds(template.initializer, bindingIds) });
          available.set(keyFor(shape), shape);
        }
        moduleCollectionValues.push({ valueId, kind: "recordMap", sourceValueId, sourceTypeIdentity: typeIdentity,
          resultTypeIdentity: typeIdentity, binderId, binderFields: [...prior.values()], fields,
          sourceOrder: base.sourceOrder });
        sourceValueId = valueId;
      }
      if (remaining.length) {
        // Missing dependencies are a compiler error, not a partially valid
        // record whose read-only fields silently disappear at runtime.
        recordDefaultDiagnostics.push({
          severity: "error", code: "record-computed-definition-unavailable",
          line: sourceNamespace?.recordSemanticAnalysis?.definitionsByStatementIndex.get(definition.statementIndex)?.statementId === definition.statementId
            ? statements[definition.statementIndex]?.line ?? 1 : 1,
          column: 1, message: "計算フィールドの定義元の型付き初期化式を取得できません。"
        });
        moduleCollectionValues.push({ valueId: base.valueId, kind: "alias", targetValueId: sourceValueId });
      }
    };

    const appendLazyRecordConstructor = (
      expression: Extract<ModuleRecordValueExpressionSemantic, { kind: "constructor" | "collectionIndex" }>,
      valueId: string, definition: RecordDefinitionSemantic, analysis: RecordSemanticAnalysis,
      sourceOrder: number, lower: (semantic: ModuleScalarExpressionSemantic | null) => TypedScalarExpression | null
    ) => {
      const typeIdentity = definition.statementId;
      const seedId = `${valueId}:constructor-seed`;
      const fields = scalarFieldPathsFor(definition, [], analysis).flatMap(({ field, path: fieldPath, type }) => {
        const body = lower(moduleRecordFieldExpressionFor(expression, { identity: field, name: "", type, fieldPath }));
        return body ? [{ ...field, type, body, ...(fieldPath.length > 1 ? { fieldPath } : {}) }] : [];
      });
      moduleCollectionValues.push({ valueId: seedId, kind: "literal", members: [{ kind: "record", typeIdentity, fields: [] }] });
      const base: RecordMapDescriptor = { valueId, kind: "recordMap", sourceValueId: seedId, sourceTypeIdentity: typeIdentity,
        resultTypeIdentity: typeIdentity, binderId: `${valueId}:constructor-binder`, binderFields: [], fields, sourceOrder };
      if (expression.kind === "constructor") appendRecordMapWithComputedMembers(base, analysis);
      else moduleCollectionValues.push(base);
    };

    const appendRecordValueExpression = (
      expression: ModuleRecordValueExpressionSemantic,
      valueId: string,
      target: Extract<ModuleRecordSourceTarget, { kind: "recordValue" }>,
      typeIdentity: string,
      context: InstanceContext | null,
      capturedMatchBinderIds: ReadonlyMap<BindingId, BindingId> = new Map()
    ): void => {
      if (registeredRecordValueIds.has(valueId)) return;
      registeredRecordValueIds.add(valueId);
      if (expression.kind === "none") {
        moduleCollectionValues.push({ valueId, kind: "none" });
        return;
      }
      if (expression.kind === "coalesce") {
        const leftValueId = `${valueId}:left`;
        const rightValueId = `${valueId}:right`;
        if (expression.left) appendRecordValueExpression(expression.left, leftValueId, target, typeIdentity, context, capturedMatchBinderIds);
        if (expression.right) appendRecordValueExpression(expression.right, rightValueId, target, typeIdentity, context, capturedMatchBinderIds);
        if (!expression.left || !expression.right) return;
        moduleCollectionValues.push({ valueId, kind: "coalesce", leftValueId, rightValueId, sourceOrder: context
          ? executionPositionForValue(context.path, target.statementIndex)
          : executionPositionForValue([], target.statementIndex) });
        return;
      }
      const lowerControlExpression = (semantic: ModuleScalarExpressionSemantic | null) => {
        if (!semantic) return null;
        appendRecordFieldProjection(semantic, context);
        return context
          ? lowerExpressionForRuntime(context,
              semantic,
              (sourceTarget) => resolvedBindingForContext(sourceTarget, context),
              bindingsById,
              (sourceTarget) => resolvedGeometryPropertyForContext(sourceTarget, context),
              (sourceTarget) => collectionLengthForTargetContext(sourceTarget, context),
              (occurrence) => resolvedGeometryBuiltinForContext(occurrence, context),
              (id) => collectionValueIdFor(id, context),
              (sourceOrder) => sourceOrder >= 0 ? executionPositionForValue(context.path, sourceOrder) : sourceOrder,
              (target) => recordParameterCollectionForTargetContext(target, context),
              undefined,
              capturedMatchBinderIds
            ).expression
          : lowerExpressionForRuntime(null,
              semantic,
              (sourceTarget) => rootBindingForTarget(sourceTarget, semantic.ast.span.start),
              bindingsById,
              rootGeometryPropertyFor,
              rootCollectionLengthFor,
              resolvedGeometryBuiltinForRoot,
              (id) => collectionValueIdFor(id, null),
              (sourceOrder) => sourceOrder >= 0 ? executionPositionForValue([], sourceOrder) : sourceOrder,
              undefined,
              undefined,
              capturedMatchBinderIds
            ).expression;
      };
      if (expression.kind === "if") {
        const thenValueId = `${valueId}:then`;
        const elseValueId = `${valueId}:else`;
        if (expression.thenBranch) appendRecordValueExpression(expression.thenBranch, thenValueId, target, typeIdentity, context, capturedMatchBinderIds);
        else moduleCollectionValues.push({ valueId: thenValueId, kind: "none" });
        if (expression.elseBranch) appendRecordValueExpression(expression.elseBranch, elseValueId, target, typeIdentity, context, capturedMatchBinderIds);
        else moduleCollectionValues.push({ valueId: elseValueId, kind: "none" });
        const condition = lowerControlExpression(expression.condition);
        if (condition) moduleCollectionValues.push({ valueId, kind: "if", condition, thenValueId, elseValueId, sourceOrder: context
          ? executionPositionForValue(context.path, target.statementIndex)
          : executionPositionForValue([], target.statementIndex) });
        return;
      }
      if (expression.kind === "match") {
        if (expression.recordScrutinee?.kind === "recordCollectionIndex") appendIndexedRecordSelection(expression.recordScrutinee, context, executionPositionForValue(context?.path ?? [], target.statementIndex));
        const arms: { label: string; valueId: string; binderId?: string }[] = [];
        for (const arm of expression.arms) {
          const armValueId = `${valueId}:arm:${arm.label}`;
          const binderId = arm.label === "some" && arm.binder
            ? optionalMatchBinderId(expression.span.start, arm.labelSpan.start, arm.binderSpan?.start ?? arm.labelSpan.end)
            : undefined;
          const captures = binderId
            ? new Map([...capturedMatchBinderIds, [binderId, moduleCollectionBinderIdFor(context?.path ?? [], binderId)]])
            : capturedMatchBinderIds;
          if (arm.expression) appendRecordValueExpression(arm.expression, armValueId, target, typeIdentity, context, captures);
          else moduleCollectionValues.push({ valueId: armValueId, kind: "none" });
          arms.push({ label: arm.label, valueId: armValueId, ...(binderId ? { binderId } : {}) });
        }
        const loweredScrutinee = lowerControlExpression(expression.scrutinee);
        const scrutinee = loweredScrutinee ? remapTypedExpressionCollectionValueIds(optionalCollectionMatchPresenceProjection(loweredScrutinee), (id) => collectionValueIdFor(id, context)) : null;
        if (scrutinee) moduleCollectionValues.push({
          valueId,
          kind: "match",
          scrutinee,
          arms: arms.map((arm) => collectionMatchArm(arm.label, arm.valueId, arm.binderId, scrutinee, (binderId) => moduleCollectionBinderIdFor(context?.path ?? [], binderId))),
          sourceOrder: context
          ? executionPositionForValue(context.path, target.statementIndex)
          : executionPositionForValue([], target.statementIndex)
        });
        return;
      }
      if (expression.kind === "reference") {
        if(expression.reference.target?.kind==="loopMemberRecord"){
          const selected=expression.reference.target,runtime=loopMemberRuntimeForContext(selected.source,context);
          const index=lowerControlExpression(selected.index);
          if(runtime&&(!selected.index||index?.type?.kind==="number"))moduleCollectionValues.push({
            kind:"loopMemberRecord",valueId,runtime,index,typeIdentity:selected.typeIdentity,sourceOrder:executionPositionForValue(context?.path??[],target.statementIndex)
          });
          return;
        }
        const targetValueId = expression.reference.target
          ? recordTargetValueIdFor(expression.reference.target, context)
          : null;
        if (!targetValueId) return;
        const source = expression.reference.target;
        if (source?.kind === "recordCollectionIndex") appendIndexedRecordSelection(source, context, executionPositionForValue(context?.path ?? [], target.statementIndex));
        moduleCollectionValues.push({ valueId, kind: "alias", targetValueId });
        return;
      }
      if (expression.kind === "constructor" || expression.kind === "collectionIndex") {
        if (expression.kind === "collectionIndex") {
          const source = expression.reference.target;
          const sourceType = source?.kind === "recordCollectionIndex" && "valueType" in source.collectionTarget
            ? source.collectionTarget.valueType : null;
          if (source?.kind === "recordCollectionIndex" && sourceType?.kind === "array" && isDslOptionalValueType(sourceType.elementType)) {
            appendIndexedRecordSelection(source, context, executionPositionForValue(context?.path ?? [], target.statementIndex));
            const targetValueId = recordTargetValueIdFor(source, context);
            if (targetValueId) moduleCollectionValues.push({ valueId, kind: "alias", targetValueId });
            return;
          }
          const index = source?.kind === "recordCollectionIndex" && source.index.ast.kind === "numberLiteral" ? source.index.ast.value : null;
          const selected = source?.kind === "recordCollectionIndex" && index !== null
            ? source.members?.[index] ?? recordTargetForCollectionMember(source.collectionValueId, index, context)
            : null;
          const selectedId = selected ? recordTargetValueIdFor(selected, context) : null;
          if (selectedId) {
            moduleCollectionValues.push({ valueId, kind: "alias", targetValueId: selectedId });
            return;
          }
          const member = recordMemberForValueTarget(target, typeIdentity, context);
          // Existing typed, initialized scalar slots are the authoritative
          // selected member. Only project a lazy singleton when those slots
          // cannot supply the nominal member's scalar leaves.
          if (member?.kind === "record" && member.fields.every(field =>
              bindingsById.has(field.bindingId) && (field.type.kind !== "optional" || initializers.get(field.bindingId)?.type != null))) {
            moduleCollectionValues.push({valueId,kind:"literal",members:[member]});
            return;
          }
          // A runtime-selected literal Record owns the same checked singleton
          // as a direct optional read. Its nested optional field cannot be
          // recovered from synthetic scalar slots with no initializer.
          const collectionSource=source?.kind === "recordCollectionIndex" ? recordCollectionSourceFor(source.collectionValueId,context) : null;
          if (source?.kind === "recordCollectionIndex" && collectionSource &&
              (collectionSource.value.kind==="map" || index===null &&
               ["literal","alias","if","match","coalesce"].includes(collectionSource.value.kind))) {
            const singletonId=indexedRecordValueCollectionIdFor(collectionValueIdFor(source.collectionValueId,context),
              source.index.ast,target.statementId);
            appendIndexedRecordSelection(source,context,executionPositionForValue(context?.path??[],target.statementIndex),undefined,target.statementId);
            moduleCollectionValues.push({valueId,kind:"alias",targetValueId:singletonId});
            return;
          }
          // Selected scalar fields already own lazy declarations. Retain those
          // producers rather than creating a second map over the same fields.
          if (member?.kind === "record" && member.fields.every(field => bindingsById.has(field.bindingId))) {
            moduleCollectionValues.push({ valueId, kind: "literal", members: [member] });
            return;
          }
        }
        // A constructor selected inside whole-record control flow has no
        // eager field declarations. Reuse the existing lazy record-map field
        // bodies, so an unselected fallback never evaluates its scalar fields.
        const owner = recordValueSemanticForTarget(target, context);
        const inlineCollection = owner?.value.inlineCollectionMember
          ? (context ? sourceNamespaceForContext(context) : sourceNamespace)?.geometryArraySemanticAnalysis?.genericValuesByStatementId.get(owner.value.inlineCollectionMember.collectionStatementId)
          : null;
        if (expression.kind === "collectionIndex" || !owner?.value.constructor || owner.value.inlineCollectionMember?.conditional || inlineCollection && isDslOptionalValueType(inlineCollection.valueType.elementType)) {
          const analysis = (context ? sourceNamespaceForContext(context) : sourceNamespace)?.recordSemanticAnalysis;
          const definition = analysis?.definitionsByStatementId.get(typeIdentity);
          if (!definition || !analysis) return;
          appendLazyRecordConstructor(expression, valueId, definition, analysis,
            executionOrderForValue(context?.path ?? [], target.statementIndex), lowerControlExpression);
          return;
        }
        const member = recordMemberForValueTarget(target, typeIdentity, context);
        if (member) moduleCollectionValues.push({ valueId, kind: "literal", members: [member] });
        return;
      }
    };

    const appendRecordValue = (
      recordValue: ModuleRecordValueSemantic,
      context: InstanceContext | null
    ): void => {
      const typeIdentity = recordValue.value.typeIdentity;
      const expression = recordValue.valueExpression;
      if (!typeIdentity) return;
      const valueId = recordValueCollectionIdFor(context?.path ?? [], recordValue.value.statementId);
      if (!expression) {
        if (!context || !recordValue.target || registeredRecordValueIds.has(valueId)) return;
        registeredRecordValueIds.add(valueId);
        const targetValueId = recordTargetValueIdFor(recordValue.target, context);
        if (targetValueId && targetValueId !== valueId) {
          moduleCollectionValues.push({ valueId, kind: "alias", targetValueId });
        }
        return;
      }
      const target: Extract<ModuleRecordSourceTarget, { kind: "recordValue" }> = recordValue.target?.kind === "recordValue"
        ? recordValue.target
        : {
            kind: "recordValue",
            statementId: recordValue.value.statementId,
            statementIndex: recordValue.value.statementIndex,
            typeIdentity
        };
      appendRecordValueExpression(
        expression,
        valueId,
        target,
        typeIdentity,
        context,
        new Map((recordValue.collectionCapturedBindingIds??[]).map(id=>[id,context?moduleCollectionBinderIdFor(context.path,id):id]))
      );
    };

    for (const context of contextsByKey.values()) {
      const recordAnalysis = sourceNamespaceForContext(context)?.recordSemanticAnalysis;
      for (const parameter of context.definition.parameters) {
        const recordParameter = recordAnalysis?.moduleParameters.find((candidate) =>
          candidate.definitionStatementId === context.definition.statementId && candidate.parameterIndex === parameter.parameterIndex
        );
        if (!recordParameter?.typeIdentity) continue;
        const valueId = moduleRecordParameterCollectionValueIdFor(
          context.path,
          parameter.definitionStatementId,
          parameter.parameterIndex
        );
        const binding = context.instance.parameterBindings.find((candidate) => candidate.parameterIndex === parameter.parameterIndex);
        if (binding?.value?.kind !== "record") {
          moduleCollectionValues.push({ valueId, kind: "none" });
          continue;
        }
        if (binding.value.reference.target) {
          const targetValueId = recordTargetValueIdFor(binding.value.reference.target, context);
          if (targetValueId) moduleCollectionValues.push({ valueId, kind: "alias", targetValueId });
          else moduleCollectionValues.push({ valueId, kind: "none" });
          continue;
        }
        const target: ModuleRecordSourceTarget = {
          kind: "recordParameter",
          definitionStatementId: parameter.definitionStatementId,
          parameterIndex: parameter.parameterIndex,
          typeIdentity: recordParameter.typeIdentity,
          ...(parameter.definitionIdentity ? { definitionIdentity: parameter.definitionIdentity } : {})
        };
        const member = recordMemberForValueTarget(target, recordParameter.typeIdentity, context);
        if (member) moduleCollectionValues.push({ valueId, kind: "literal", members: [member] });
        else moduleCollectionValues.push({ valueId, kind: "none" });
      }
    }

    for (const recordValue of moduleSemanticAnalysis.rootRecordValuesByStatementId.values()) {
      appendRecordValue(recordValue, null);
    }
    for (const context of contextsByKey.values()) {
      for (const recordValue of context.definition.recordValues) appendRecordValue(recordValue, context);
    }

    const appendRecordMap = (
      value: import("../dsl/geometryArraySemantics").DslArrayMappedValue,
      valueId: string,
      context: InstanceContext | null
    ): void => {
      if (value.sourceElementType.kind !== "record" || value.resultElementType.kind !== "record") return;
      const body = context
        ? (context.definition.mappedRecordCollectionBodies ?? []).find((candidate) => candidate.binderId === value.binderId)
        : moduleSemanticAnalysis.mappedRecordCollectionBodies.find((candidate) => candidate.binderId === value.binderId);
      if (!body) return;
      const path = context?.path ?? [];
      const binderFields: ScalarProgramRecordField[] = body.binderFields.map((field) => {
        const fieldPath = field.fieldPath ?? [field.field];
        const bindingId = moduleRecordCollectionBinderFieldIdForPath(path, body.binderId, fieldPath);
        bindingsById.set(bindingId, {
          id: bindingId,
          kind: "typed",
          name: `${value.binder}.${field.fieldName}`,
          nameSpan: null,
          statementIndex: body.statementIndex,
          effectiveScopeId: context?.scopeId ?? baseScopeIndex.rootScopeId,
          visibility: { kind: "typed", scopeId: context?.scopeId ?? baseScopeIndex.rootScopeId },
          mutability: "const",
          declaredType: field.type,
          rank: Number.MAX_SAFE_INTEGER,
          resolutionMode: "preResolvedOnly"
        });
        return {
          recordStatementId: field.field.recordStatementId,
          fieldIndex: field.field.fieldIndex,
          type: field.type,
          bindingId,
          ...(fieldPath.length > 1 ? { fieldPath } : {})
        };
      });
      const fields = body.fields.map((field) => {
        const lowered = context
          ? lowerExpressionForRuntime(context,
              field.body,
              (target) => resolvedBindingForContext(target, context),
              bindingsById,
              (target) => resolvedGeometryPropertyForContext(target, context),
              (target) => collectionLengthForTargetContext(target, context),
              (occurrence) => resolvedGeometryBuiltinForContext(occurrence, context),
              (id) => collectionValueIdFor(id, context),
              (sourceOrder) => sourceOrder >= 0 ? executionPositionForValue(context.path, sourceOrder) : sourceOrder,
              (target) => recordParameterCollectionForTargetContext(target, context)
            ).expression
          : lowerExpressionForRuntime(null,
              field.body,
              (target) => rootBindingForTarget(target, field.body.ast.span.start),
              bindingsById,
              rootGeometryPropertyFor,
              rootCollectionLengthFor,
              resolvedGeometryBuiltinForRoot,
              (id) => collectionValueIdFor(id, null),
              (sourceOrder) => sourceOrder >= 0 ? executionPositionForValue([], sourceOrder) : sourceOrder
            ).expression;
        return {
          recordStatementId: field.field.recordStatementId,
          fieldIndex: field.field.fieldIndex,
          type: field.type,
          body: lowered,
          ...(field.fieldPath && field.fieldPath.length > 1 ? { fieldPath: field.fieldPath } : {})
        };
      });
      appendRecordMapWithComputedMembers({
        valueId,
        kind: "recordMap",
        sourceValueId: collectionValueIdFor(value.sourceValueId, context),
        sourceTypeIdentity: body.sourceTypeIdentity,
        resultTypeIdentity: body.resultTypeIdentity,
        binderId: moduleCollectionBinderIdFor(path, body.binderId),
        binderFields,
        fields,
        sourceOrder: context ? executionOrderForValue(context.path, value.sourceOrder) : executionPositionForValue([], value.sourceOrder)
      }, (context ? sourceNamespaceForContext(context) : sourceNamespace)?.recordSemanticAnalysis);
    };
    function appendRecordFieldProjection(
      expression: ModuleScalarExpressionSemantic | null,
      context: InstanceContext | null
    ): void {
      if (!expression) return;
      // The field contents projection is owned by the exact double-selector
      // occurrence, not the enclosing expression (which may be if/match/call).
      // Recover that subtree before splitting references; otherwise fallback
      // record-field lowering emits a scalar field with a null array type.
      const exactFieldIndex = (reference: ModuleScalarReference) => {
        const span = reference.recordFieldCollectionIndexSpan;
        if (!span || reference.target?.kind !== "recordField" || reference.resolution !== "resolved") return null;
        const pending = [expression.ast];
        while (pending.length) {
          const node = pending.pop()!;
          if (node.span.start > span.start || node.span.end < span.end) continue;
          if (node.span.start === span.start && node.span.end === span.end) {
            const projected = node.kind === "referenceAccess" ? projectAuthoredRecordFieldCollectionIndex(node)
              : node.kind === "recordFieldCollectionIndex" ? node : null;
            if (projected) return projected;
          }
          pending.push(...scalarExpressionChildren(node));
        }
        return null;
      };
      const requiresSplit = expression.references.length > 1 || expression.references.some(reference => {
        const span = reference.recordFieldCollectionIndexSpan;
        return span && (span.start !== expression.ast.span.start || span.end !== expression.ast.span.end);
      });
      if (requiresSplit) {
        for (const reference of expression.references) {
          const fieldIndex = exactFieldIndex(reference);
          if (reference.recordFieldCollectionIndexSpan && !fieldIndex) continue;
          appendRecordFieldProjection({ ...expression,
            ...(fieldIndex ? { ast: fieldIndex, type: reference.collectionElementType ?? null } :
              { type: reference.target?.kind === "recordField" ? reference.target.type : expression.type }),
            references: [reference]
          }, context);
        }
        return;
      }
      for (const reference of expression.references) {
        const target = reference.target;
        if (target?.kind === "recordField" && target.type && !target.property) {
          const indexed = indexedRecordFieldPaths(target);
          const record = indexed ? recordParameterCollectionForTargetContext(target, context) : null;
          if (indexed && record) {
            const sourceValueId = recordFieldContentsCollectionValueIdFor(record.collectionValueId, indexed.contents);
            const field = indexed.member.at(-1)!;
            const valueId = recordFieldCollectionValueIdFor(sourceValueId, field, indexed.member);
            if (!registeredRecordFieldProjectionIds.has(valueId)) {
              registeredRecordFieldProjectionIds.add(valueId);
              moduleCollectionValues.push({ valueId, kind: "recordField", sourceValueId,
                field: { ...field, type: target.type, ...(indexed.member.length > 1 ? { fieldPath: indexed.member } : {}) },
                sourceOrder: Math.max(0, Math.floor(record.targetSourceOrder)) });
            }
            continue;
          }
        }
        if (target?.kind !== "recordField" || (target.record.kind !== "deferredModuleRecordExport" && target.record.kind !== "recordValueForBinder") || target.property || target.collectionIndex !== undefined || !target.type) continue;
        if (target.record.kind === "recordValueForBinder" && context && resolvedBindingForContext(target,context)) continue;
        const record = recordParameterCollectionForTargetContext(target, context);
        if (!record) continue;
        const fieldPath = target.fieldPath ?? [target.field];
        const valueId = recordFieldCollectionValueIdFor(record.collectionValueId, target.field, fieldPath);
        if (registeredRecordFieldProjectionIds.has(valueId)) continue;
        registeredRecordFieldProjectionIds.add(valueId);
        moduleCollectionValues.push({ valueId, kind: "recordField", sourceValueId: record.collectionValueId,
          field: { ...target.field, type: target.type, ...(fieldPath.length > 1 ? { fieldPath } : {}) },
          sourceOrder: Math.max(0, Math.floor(record.targetSourceOrder)) });
      }
      const recordValueFieldTarget = expression.references.find((candidate) =>
        candidate.target?.kind === "recordField" && candidate.target.record.kind === "recordValue"
      )?.target;
      if (recordValueFieldTarget?.kind === "recordField" &&
        recordValueFieldTarget.record.kind === "recordValue" && !recordValueFieldTarget.property) {
        const selectedRecordStatementId = recordValueFieldTarget.record.statementId;
        const fieldPath = recordValueFieldTarget.fieldPath ?? [recordValueFieldTarget.field];
        const selectedRecordValue = context
          ? context.definition.recordValues.find((candidate) => candidate.value.statementId === selectedRecordStatementId)
          : moduleSemanticAnalysis.rootRecordValuesByStatementId.get(selectedRecordStatementId);
        const selectedCollectionIndex = selectedRecordValue?.valueExpression?.kind === "collectionIndex"
          ? selectedRecordValue.valueExpression.reference.target
          : null;
        if (selectedCollectionIndex?.kind === "recordCollectionIndex") {
          const sourceValueId = collectionValueIdFor(selectedCollectionIndex.collectionValueId, context);
          const field = fieldPath[fieldPath.length - 1]!;
          const valueId = recordFieldCollectionValueIdFor(sourceValueId, field, fieldPath);
          if (registeredRecordFieldProjectionIds.has(valueId)) return;
          registeredRecordFieldProjectionIds.add(valueId);
          moduleCollectionValues.push({
            valueId,
            kind: "recordField",
            sourceValueId,
            field: {
              recordStatementId: field.recordStatementId,
              fieldIndex: field.fieldIndex,
              type: expression.type!,
              ...(fieldPath.length > 1 ? { fieldPath } : {})
            },
            sourceOrder: context
              ? Math.max(0, Math.floor(executionPositionForValue(context.path, selectedCollectionIndex.targetSourceOrder)))
              : Math.max(0, Math.floor(executionPositionForValue([], selectedCollectionIndex.targetSourceOrder)))
          });
          return;
        }
        if (recordValueFieldTarget.record.valueExpressionKind !== "coalesce" && recordValueFieldTarget.record.valueExpressionKind !== "match" &&
            (!context || resolvedBindingForContext(recordValueFieldTarget,context))) return;
        const sourceValueId = collectionValueIdFor(
          recordValueCollectionIdFor([], recordValueFieldTarget.record.statementId),
          context
        );
        const field = fieldPath[fieldPath.length - 1]!;
        const valueId = recordFieldCollectionValueIdFor(sourceValueId, field, fieldPath);
        if (registeredRecordFieldProjectionIds.has(valueId)) return;
        registeredRecordFieldProjectionIds.add(valueId);
        moduleCollectionValues.push({
          valueId,
          kind: "recordField",
          sourceValueId,
          field: {
            recordStatementId: field.recordStatementId,
            fieldIndex: field.fieldIndex,
            type: expression.type!,
            ...(fieldPath.length > 1 ? { fieldPath } : {})
          },
          sourceOrder: context
            ? Math.max(0, Math.floor(executionPositionForValue(context.path, recordValueFieldTarget.record.statementIndex)))
            : Math.max(0, Math.floor(executionPositionForValue([], recordValueFieldTarget.record.statementIndex)))
        });
        return;
      }
      const recordCollectionTarget = expression.references.find((candidate) =>
        candidate.target?.kind === "recordField" && candidate.target.record.kind === "recordCollectionIndex"
      )?.target;
      if (recordCollectionTarget?.kind === "recordField" && recordCollectionTarget.record.kind === "recordCollectionIndex") {
        const fieldPath = recordCollectionTarget.fieldPath ?? [recordCollectionTarget.field];
        const sourceType = "valueType" in recordCollectionTarget.record.collectionTarget ? recordCollectionTarget.record.collectionTarget.valueType : null;
        if (sourceType?.kind === "array" && isDslOptionalValueType(sourceType.elementType)) {
          const sourceValueId = indexedRecordValueCollectionIdFor(collectionValueIdFor(recordCollectionTarget.record.collectionValueId, context), recordCollectionTarget.record.index.ast);
          const valueId = recordFieldCollectionValueIdFor(sourceValueId, recordCollectionTarget.field, fieldPath);
          if (!registeredRecordFieldProjectionIds.has(valueId)) {
            registeredRecordFieldProjectionIds.add(valueId);
            moduleCollectionValues.push({ valueId, kind: "recordField", sourceValueId,
              field: { ...recordCollectionTarget.field, type: recordCollectionTarget.type!, ...(fieldPath.length > 1 ? { fieldPath } : {}) },
              sourceOrder: Math.max(0, Math.floor(executionPositionForValue(context?.path ?? [], recordCollectionTarget.record.targetSourceOrder))) });
          }
          return;
        }
        const requiredFieldType = dslRequiredValueTypeOf(recordCollectionTarget.valueType) ?? recordCollectionTarget.valueType;
        const recordFieldIndex = expression.ast.kind === "referenceAccess"
          ? projectAuthoredRecordFieldCollectionIndex(expression.ast)
          : expression.ast.kind === "recordFieldCollectionIndex" ? expression.ast : null;
        if (recordFieldIndex && isDslArrayValueType(requiredFieldType)) {
          const recordCollection = recordCollectionTarget.record;
          const occurrence = recordCollection.index.ast;
          const contextAnalysis = context
            ? sourceNamespaceForContext(context)?.geometryArraySemanticAnalysis
            : sourceNamespace?.geometryArraySemanticAnalysis;
          if (!contextAnalysis) return;
          const mappedValue = contextAnalysis.genericValuesByStatementId
            .get(recordCollectionTarget.record.collectionValueId)?.value;
          const mappedBody = mappedValue?.kind === "map" &&
            mappedValue.sourceElementType.kind === "record" &&
            mappedValue.resultElementType.kind === "record"
            ? context
              ? context.definition.mappedRecordCollectionBodies?.find((candidate) => candidate.binderId === mappedValue.binderId)
              : moduleSemanticAnalysis.mappedRecordCollectionBodies.find((candidate) => candidate.binderId === mappedValue.binderId)
            : undefined;
          const isMappedRecordArray = mappedValue?.kind === "map" && Boolean(mappedBody);
          const sourceCollectionId = collectionValueIdFor(recordCollectionTarget.record.collectionValueId, context);
          const indexReferenceSourceOrder = recordCollection.index.references.reduce((maximum, reference) => {
            const target = reference.target;
            return target && "statementIndex" in target
              ? Math.max(maximum, target.statementIndex)
              : maximum;
          }, -1);
          const selectorSourceBoundary = Math.max(recordCollection.targetSourceOrder, indexReferenceSourceOrder);
          const selectorSourceOrder = context
            ? executionOrderForValue(context.path, Math.max(0, selectorSourceBoundary + 1))
            : executionPositionForValue([], Math.max(0, selectorSourceBoundary));
          const appendSelectedContents = (index: number): string => {
            const expectedValueId = recordFieldContentsIdForOrdinal(recordCollection, index, fieldPath,
              valueId => collectionValueIdFor(valueId, context));

            if (isMappedRecordArray && mappedValue?.kind === "map" && mappedBody) {
              appendMappedRecordFieldContents(mappedValue, mappedBody, fieldPath, index, context);
            } else if (!registeredRecordFieldContentsIds.has(expectedValueId)) {
              // Resolve the whole collection and the selected field together.
              // Its canonical source resolver preserves the actual saved
              // instance context through an exported collection or alias.
              // Selecting a bare record target first loses that context.
              const sourceContents = appendRecordCollectionMemberFieldContents(recordCollection.collectionValueId, index, fieldPath, context, contextAnalysis, selectorSourceOrder);
              if (sourceContents !== expectedValueId) {
                registeredRecordFieldContentsIds.add(expectedValueId);
                moduleCollectionValues.push(sourceContents ? { valueId: expectedValueId, kind: "alias", targetValueId: sourceContents } : { valueId: expectedValueId, kind: "none" });
              }
            }
            return expectedValueId;
          };

          const localSelectionCount = fieldIndexSelectionLength(recordCollection, target =>
            context ? collectionLengthForTargetContext(target, context) : rootCollectionLengthFor(target));
          const memberCount = localSelectionCount;
          if (occurrence.kind === "numberLiteral" && Number.isInteger(occurrence.value) && occurrence.value >= 0) {
            if (memberCount !== null && occurrence.value >= memberCount) {
              const valueId = indexedRecordFieldContentsCollectionValueIdFor(
                sourceCollectionId,
                occurrence.value,
                fieldPath
              );
              if (!registeredRecordFieldContentsIds.has(valueId)) {
                registeredRecordFieldContentsIds.add(valueId);
                moduleCollectionValues.push({ valueId, kind: "literal", members: [] });
              }
            } else {
              appendSelectedContents(occurrence.value);
            }
            return;
          }

          // All dynamic reads select their member in the scalar consumer frame.
          // The collection program only owns the independently addressable field contents.
          if (memberCount !== null) {
            for (let index = 0; index < memberCount; index += 1) appendSelectedContents(index);
          }
          return;
        }
        if (context && isDslArrayValueType(requiredFieldType)) {
          const index = recordCollectionTarget.record.index.ast.kind === "numberLiteral"
            ? recordCollectionTarget.record.index.ast.value
            : null;
          const mappedValue = sourceNamespaceForContext(context)?.geometryArraySemanticAnalysis
            ?.genericValuesByStatementId.get(recordCollectionTarget.record.collectionValueId)?.value;
          const mappedBody = mappedValue?.kind === "map" &&
            mappedValue.sourceElementType.kind === "record" &&
            mappedValue.resultElementType.kind === "record"
            ? context.definition.mappedRecordCollectionBodies?.find((candidate) => candidate.binderId === mappedValue.binderId)
            : undefined;
          if (index !== null && Number.isInteger(index) && index >= 0 && mappedValue?.kind === "map" && mappedBody) {
            appendMappedRecordFieldContents(mappedValue, mappedBody, fieldPath, index, context);
            return;
          }
        }
        const sourceValueId = collectionValueIdFor(recordCollectionTarget.record.collectionValueId, context);
        const field = fieldPath[fieldPath.length - 1]!;
        const valueId = recordFieldCollectionValueIdFor(sourceValueId, field, fieldPath);
        if (registeredRecordFieldProjectionIds.has(valueId)) return;
        registeredRecordFieldProjectionIds.add(valueId);
        moduleCollectionValues.push({
          valueId,
          kind: "recordField",
          sourceValueId,
          field: {
            recordStatementId: field.recordStatementId,
            fieldIndex: field.fieldIndex,
            type: expression.type!,
            ...(fieldPath.length > 1 ? { fieldPath } : {})
          },
          sourceOrder: context
            ? Math.max(0, Math.floor(executionPositionForValue(context.path, recordCollectionTarget.record.targetSourceOrder)))
            : recordCollectionTarget.record.targetSourceOrder
        });
        return;
      }
      if (expression.ast.kind !== "collectionIndex") return;
      const reference = expression.references.find((candidate) => candidate.collectionValueId?.startsWith("record-field-collection:"));
      if (!reference?.collectionValueId) return;
      try {
        const encoded = JSON.parse(reference.collectionValueId.slice("record-field-collection:".length)) as unknown;
        const identity = recordFieldCollectionIdentityFor(encoded);
        if (!identity || identity.pointKey) return;
        const sourceValueId = collectionValueIdFor(identity.collectionValueId, context);
        const field = identity.fieldPath[identity.fieldPath.length - 1]!;
        const valueId = recordFieldCollectionValueIdFor(sourceValueId, field, identity.fieldPath);
        if (registeredRecordFieldProjectionIds.has(valueId)) return;
        registeredRecordFieldProjectionIds.add(valueId);
        moduleCollectionValues.push({
          valueId,
          kind: "recordField",
          sourceValueId,
          field: {
            recordStatementId: field.recordStatementId,
            fieldIndex: field.fieldIndex,
            type: expression.type!,
            ...(identity.fieldPath.length > 1 ? { fieldPath: identity.fieldPath } : {})
          },
          sourceOrder: context
            ? Math.max(0, Math.floor(executionPositionForValue(context.path, reference.targetSourceOrder ?? 0)))
            : reference.targetSourceOrder ?? 0
        });
      } catch {
        // The compiler only emits its own encoded projection IDs. Ignore a
        // malformed value defensively at this runtime boundary.
      }
    }
    // Nested constructor operands need their collection-field projections
    // registered from the same resolved Record expression that initializes
    // each scalar leaf. The direct scalar field list does not include an
    // indexed whole Record used as a constructor argument.
    const appendNestedRecordFieldProjections=(value:ModuleRecordValueSemantic,context:InstanceContext|null)=>{
      if(value.valueExpression?.kind!=="constructor")return;
      const analysis=(context?sourceNamespaceForContext(context):sourceNamespace)?.recordSemanticAnalysis;
      const definition=analysis?.definitionsByStatementId.get(value.value.typeIdentity??"");
      if(!definition)return;
      for(const {field,path,type} of scalarFieldPathsFor(definition,[],analysis)){
        if(path.length<2)continue;
        const expression=moduleRecordFieldExpressionFor(value.valueExpression,{identity:field,name:"",type,fieldPath:path});
        appendRecordFieldProjection(expression,context);
      }
    };
    const appendOptionalMemberProjection = (
      expression: ModuleScalarExpressionSemantic | null,
      context: InstanceContext | null
    ): void => {
      for (const optionalMember of expression?.optionalMembers ?? []) {
        const target = optionalMember.target;
        if (target?.kind !== "recordField" || target.property || !target.type) continue;
        if (!context && expression && projectedRootIterationAliasReads.get(expression) === target) continue;
        const fieldPath = target.fieldPath ?? [target.field];
        let sourceValueId: string | null = null;
        let sourceOrder: number | null = null;
        if (target.record.kind === "recordValue") {
          sourceValueId = collectionValueIdFor(recordValueCollectionIdFor([], target.record.statementId), context);
          sourceOrder = context
            ? Math.max(0, Math.floor(executionPositionForValue(context.path, target.record.statementIndex)))
            : Math.max(0, Math.floor(executionPositionForValue([], target.record.statementIndex)));
        } else if (target.record.kind === "recordCollectionIndex") {
          const record = target.record;
          const collectionId = collectionValueIdFor(record.collectionValueId, context);
          if (record.directOptionalRead) {
            sourceOrder = executionPositionForValue(context?.path ?? [], record.directOptionalRead.statementIndex);
            appendIndexedRecordSelection(record, context, sourceOrder);
            sourceValueId = indexedRecordValueCollectionIdFor(collectionId, record.index.ast, record.directOptionalRead.statementId);
          } else {
            sourceValueId = collectionId;
            sourceOrder = context
              ? Math.max(0, Math.floor(executionPositionForValue(context.path, record.targetSourceOrder)))
              : record.targetSourceOrder;
          }
        } else if (target.record.kind === "deferredModuleRecordExport" || context &&
            (target.record.kind === "recordParameter" || target.record.kind === "recordValueForBinder" && !resolvedBindingForContext(target,context))) {
          const recordParameter = recordParameterCollectionForTargetContext(target, context);
          if (recordParameter) {
            sourceValueId = recordParameter.collectionValueId;
            sourceOrder = Math.max(0, Math.floor(recordParameter.targetSourceOrder));
          }
        }
        if (!sourceValueId || sourceOrder === null) continue;
        const field = fieldPath[fieldPath.length - 1]!;
        const valueId = recordFieldCollectionValueIdFor(sourceValueId, field, fieldPath);
        if (registeredRecordFieldProjectionIds.has(valueId)) continue;
        registeredRecordFieldProjectionIds.add(valueId);
        moduleCollectionValues.push({
          valueId,
          kind: "recordField",
          sourceValueId,
          field: {
            recordStatementId: field.recordStatementId,
            fieldIndex: field.fieldIndex,
            type: optionalMember.memberType!,
            ...(fieldPath.length > 1 ? { fieldPath } : {})
          },
          sourceOrder
        });
      }
    };
    const appendScalarExpressionMembers = (
      value: import("../dsl/geometryArraySemantics").DslArrayLiteralValue<import("../dsl/geometryArraySemanticAnalysis").GenericArraySourceTarget>,
      valueId: string, context: InstanceContext | null, sourceOrder: number,
      capturedMatchBinderIds: ReadonlyMap<BindingId, BindingId> = new Map()
    ): boolean => {
      if (!value.members.some(member => member.expression)) return false;
      const type = scalarTypeOfDslValueType(value.valueType.elementType);
      for (const member of value.members) {
        appendRecordFieldProjection(member.expression ?? null, context);
        if (!context) appendOptionalMemberProjection(member.expression ?? null, null);
      }
      const expressions = value.members.map(member => member.expression ? lowerExpressionForRuntime(context,
        member.expression,
        target => context ? resolvedBindingForContext(target, context) : rootBindingForTarget(target, member.sourceSpan.start),
        bindingsById,
        target => context ? resolvedGeometryPropertyForContext(target, context) : rootGeometryPropertyFor(target),
        target => context ? collectionLengthForTargetContext(target, context) : rootCollectionLengthFor(target),
        occurrence => context ? resolvedGeometryBuiltinForContext(occurrence, context) : resolvedGeometryBuiltinForRoot(occurrence),
        id => collectionValueIdFor(id, context),
        order => context && order >= 0 ? executionPositionForValue(context.path, order) : order,
        target => context ? recordParameterCollectionForTargetContext(target, context) : undefined,
        undefined, capturedMatchBinderIds
      ).expression : null);
      if (type && expressions.every(expression => expression !== null)) {
        // Collection map protocol positions are integer event boundaries;
        // source-only declarations can carry a fractional execution position.
        // Keep the clock and round forward to its containing event.
        moduleCollectionValues.push(...scalarExpressionCollection(valueId, expressions, type, Math.max(0, Math.ceil(sourceOrder))));
      }
      return true;
    };
    const appendModuleScalarMap = (
      mapped: import("../dsl/geometryArraySemantics").DslArrayMappedValue,
      valueId: string,
      context: InstanceContext,
      executionOrder: number
    ): void => {
      const mappedBody = context.definition.mappedScalarCollectionBodies.find(candidate => candidate.binderId === mapped.binderId);
      if (!mappedBody || mapped.sourceElementType.kind === "record" || mapped.resultElementType.kind === "record") return;
      const runtimeBinderId = moduleCollectionBinderIdFor(context.path, mapped.binderId);
      bindingsById.set(runtimeBinderId, valueForBinderBindingFor({
        kind: "valueForBinder",
        binderId: mapped.binderId,
        statementId: mappedBody.statementId,
        statementIndex: mappedBody.statementIndex,
        name: mapped.binder,
        sourceElementType: mapped.sourceElementType
      }, context));
      let sourceValueId = collectionValueIdFor(mapped.sourceValueId, context);
      if (mapped.rangeSource) {
        if (!mappedBody.rangeBounds) return;
        const { min, max, step } = mappedBody.rangeBounds;
        sourceValueId = valueForRangeSourceId(runtimeBinderId);
        moduleCollectionValues.push({
          kind: "range", valueId: sourceValueId,
          min: lowerCollectionScalar(min, context), max: lowerCollectionScalar(max, context),
          step: lowerCollectionScalar(step, context),
          sourceOrder: executionOrder
        });
      }
      const loweredBody = lowerExpressionForRuntime(context,
        mappedBody.body,
        (target) => resolvedBindingForContext(target, context),
        bindingsById,
        (target) => resolvedGeometryPropertyForContext(target, context),
        (target) => collectionLengthForTargetContext(target, context),
        (occurrence) => resolvedGeometryBuiltinForContext(occurrence, context),
        (valueId) => collectionValueIdFor(valueId, context),
        (sourceOrder) => sourceOrder >= 0 ? executionPositionForValue(context.path, sourceOrder) : sourceOrder,
        (target) => recordParameterCollectionForTargetContext(target, context)
      );
      moduleCollectionValues.push({
        valueId,
        kind: "map",
        sourceValueId,
        sourceElementType: mapped.sourceElementType,
        resultElementType: mapped.resultElementType,
        binderId: runtimeBinderId,
        body: loweredBody.expression,
        sourceOrder: mapped.sourceOrder
      });
    };
    const appendConditional = (
      value: import("../dsl/geometryArraySemantics").DslArraySemanticValue<import("../dsl/geometryArraySemanticAnalysis").GenericArraySourceTarget>,
      valueId: string,
      context: InstanceContext,
      contextAnalysis: GeometryArraySemanticAnalysis,
      sourceOrder: number,
      sourceOrderIsRuntimePosition = false,
      capturedMatchBinderIds: ReadonlyMap<BindingId, BindingId> = new Map()
    ): void => {
      const collectionSourceOrder = sourceOrderIsRuntimePosition
        ? sourceOrder
        : executionPositionForValue(context.path, sourceOrder);
      if (value.kind === "if") {
        const thenValueId = `${valueId}:then`;
        const elseValueId = `${valueId}:else`;
        appendConditional(value.thenValue, thenValueId, context, contextAnalysis, sourceOrder, sourceOrderIsRuntimePosition, capturedMatchBinderIds);
        appendConditional(value.elseValue, elseValueId, context, contextAnalysis, sourceOrder, sourceOrderIsRuntimePosition, capturedMatchBinderIds);
        if (!value.condition) return;
        const condition = lowerExpressionForRuntime(context,
          value.condition,
          (target) => resolvedBindingForContext(target, context),
          bindingsById,
          (target) => resolvedGeometryPropertyForContext(target, context),
          (target) => collectionLengthForTargetContext(target, context),
          (occurrence) => resolvedGeometryBuiltinForContext(occurrence, context),
          (id) => collectionValueIdFor(id, context),
          (sourceOrder) => sourceOrder >= 0 ? executionPositionForValue(context.path, sourceOrder) : sourceOrder,
          (target) => recordParameterCollectionForTargetContext(target, context),
          undefined, capturedMatchBinderIds
        ).expression;
        moduleCollectionValues.push({ valueId, kind: "if", condition, thenValueId, elseValueId, sourceOrder: collectionSourceOrder });
        return;
      }
      if (value.kind === "match") {
        const arms: { label: string; valueId: string; binderId?: string }[] = [];
        for (const arm of value.arms) {
          const armValueId = `${valueId}:arm:${arm.label}`;
          const binderId = optionalMatchProjectionBinderId(value.span, arm);
          const armCaptures = binderId ? new Map([...capturedMatchBinderIds, [binderId, moduleCollectionBinderIdFor(context.path, binderId)]]) : capturedMatchBinderIds;
          appendConditional(arm.value, armValueId, context, contextAnalysis, sourceOrder, sourceOrderIsRuntimePosition, armCaptures);
          arms.push({ label: arm.label, valueId: armValueId, binderId });
        }
        if (!value.scrutinee) return;
        const loweredScrutinee = lowerExpressionForRuntime(context,
          value.scrutinee,
          (target) => resolvedBindingForContext(target, context),
          bindingsById,
          (target) => resolvedGeometryPropertyForContext(target, context),
          (target) => collectionLengthForTargetContext(target, context),
          (occurrence) => resolvedGeometryBuiltinForContext(occurrence, context),
          (id) => collectionValueIdFor(id, context),
          (sourceOrder) => sourceOrder >= 0 ? executionPositionForValue(context.path, sourceOrder) : sourceOrder,
          (target) => recordParameterCollectionForTargetContext(target, context),
          undefined, capturedMatchBinderIds
        ).expression;
        const matchBinderType = optionalCollectionMatchBinderType(loweredScrutinee);
        const scrutinee = remapTypedExpressionCollectionValueIds(
          optionalCollectionMatchPresenceProjection(loweredScrutinee),
          (id) => collectionValueIdFor(id, context)
        );
        if (matchBinderType?.kind === "collection") {
          for (const arm of arms) {
            if (arm.label === "some" && arm.binderId) {
              appendOptionalCollectionBinderAlias(arm.binderId, matchBinderType.collectionValueId, context);
            }
          }
        }
        moduleCollectionValues.push({
          valueId,
          kind: "match",
          scrutinee,
          arms: arms.map((arm) => collectionMatchArm(
            arm.label,
            arm.valueId,
            arm.binderId,
            loweredScrutinee,
            (binderId) => moduleCollectionBinderIdFor(context.path, binderId)
          )),
          sourceOrder: collectionSourceOrder
        });
        return;
      }
      if (value.kind === "coalesce") {
        const leftValueId = `${valueId}:left`;
        const rightValueId = `${valueId}:right`;
        appendConditional(value.left, leftValueId, context, contextAnalysis, sourceOrder, sourceOrderIsRuntimePosition, capturedMatchBinderIds);
        appendConditional(value.right, rightValueId, context, contextAnalysis, sourceOrder, sourceOrderIsRuntimePosition, capturedMatchBinderIds);
        moduleCollectionValues.push({
          valueId,
          kind: "coalesce",
          leftValueId,
          rightValueId,
          sourceOrder: collectionSourceOrder
        });
        return;
      }
      if (value.kind === "alias") {
        moduleCollectionValues.push({ valueId, kind: "alias", targetValueId: collectionValueIdFor(value.targetValueId, context) });
        return;
      }
      if (value.kind === "map") {
        if (value.sourceElementType.kind === "record" || value.resultElementType.kind === "record") {
          appendRecordMap(value, valueId, context);
          return;
        }
        if (value.rangeSource) {
          appendModuleScalarMap(value, valueId, context, collectionSourceOrder);
          return;
        }
        if (!value.body) return;
        const runtimeBinderId = moduleCollectionBinderIdFor(context.path, value.binderId);
        moduleCollectionValues.push({ valueId, kind: "map", sourceValueId: collectionValueIdFor(value.sourceValueId, context), sourceElementType: value.sourceElementType, resultElementType: value.resultElementType, binderId: runtimeBinderId, body: value.body, sourceOrder: value.sourceOrder });
        return;
      }
      if (value.kind === "none") {
        moduleCollectionValues.push({ valueId, kind: "none" });
        return;
      }
      if (appendValueCollectionCardinality(value, valueId)) return;
      const elementType = scalarExpressionTypeOfDslValueType(value.valueType.elementType);
      if (value.valueType.elementType.kind === "record") {
        const members = value.members.flatMap((member) => {
          const record = recordCollectionMemberForTarget(member.target, value.valueType.elementType.kind === "record" ? value.valueType.elementType.identity ?? "" : "", context);
          return record ? [record] : [];
        });
        if (members.length === value.members.length) moduleCollectionValues.push({ valueId, kind: "literal", members });
        return;
      }
      if (isDslGeometryValueType(value.valueType.elementType)) {
        // Scalar consumers need only cardinality. Geometry members stay in
        // the canonical geometry runtime; ordinal values preserve their order.
        moduleCollectionValues.push({ valueId, kind: "literal", members: value.members.map((_, index) => ({
          kind: "literal", type: { kind: "number" }, value: { kind: "number", value: index }
        })) });
        return;
      }
      if (!elementType) return;
      if (appendScalarExpressionMembers(value, valueId, context, sourceOrderIsRuntimePosition?sourceOrder:executionOrderForValue(context.path, sourceOrder), capturedMatchBinderIds)) return;
      const members: ScalarProgramCollectionMember[] = [];
      for (const member of value.members) {
        const literal = scalarCollectionMemberFromLiteral(member.sourceText, elementType);
        if (literal) members.push(literal);
        else {
          const bindingId = scalarCollectionBindingForTarget(member.target, context);
          if (!bindingId) return;
          members.push({ kind: "binding", type: elementType, bindingId });
        }
      }
      moduleCollectionValues.push({ valueId, kind: "literal", members });
    };
    const registeredRecordFieldContentsIds = new Set<string>();
    const appendRecordFieldContentsForExpression = (
      expression: ModuleRecordValueExpressionSemantic,
      fieldPath: readonly RecordFieldIdentity[],
      valueId: string,
      context: InstanceContext | null,
      contextAnalysis: GeometryArraySemanticAnalysis,
      runtimeSourceOrder: number,
      capturedMatchBinderIds: ReadonlyMap<BindingId, BindingId> = new Map()
    ): void => {
      if (registeredRecordFieldContentsIds.has(valueId)) return;
      registeredRecordFieldContentsIds.add(valueId);
      const appendNone = (id: string) => moduleCollectionValues.push({ valueId: id, kind: "none" });
      const lowerControlExpression = (semantic: ModuleScalarExpressionSemantic | null) => semantic && context
        ? lowerExpressionForRuntime(context,
            semantic,
            (target) => resolvedBindingForContext(target, context),
            bindingsById,
            (target) => resolvedGeometryPropertyForContext(target, context),
            (target) => collectionLengthForTargetContext(target, context),
            (occurrence) => resolvedGeometryBuiltinForContext(occurrence, context),
            (id) => collectionValueIdFor(id, context),
            (sourceOrder) => sourceOrder >= 0 ? executionPositionForValue(context?.path ?? [], sourceOrder) : sourceOrder,
            (target) => recordParameterCollectionForTargetContext(target, context),
            undefined, capturedMatchBinderIds
          ).expression
        : semantic ? lowerExpressionForRuntime(null,semantic,
            target => rootBindingForTarget(target, semantic.ast.span.start), bindingsById,
            rootGeometryPropertyFor, rootCollectionLengthFor, resolvedGeometryBuiltinForRoot,
            id => collectionValueIdFor(id, null), order => order >= 0 ? executionPositionForValue([], order) : order,
            undefined, undefined, capturedMatchBinderIds
          ).expression : null;

      if (expression.kind === "constructor") {
        const leaf = fieldPath.at(-1)!;
        const fieldType = (context ? sourceNamespaceForContext(context) : sourceNamespace)?.recordSemanticAnalysis
          ?.definitionsByStatementId.get(leaf.recordStatementId)?.fields.find(field => field.fieldIndex === leaf.fieldIndex)?.type;
        const fieldValue = recordFieldValueExpressionAt(expression, fieldPath, undefined, fieldType);
        if (fieldValue?.kind === "collection" && fieldValue.value) {
          if (context) appendConditional(fieldValue.value, valueId, context, contextAnalysis, runtimeSourceOrder, true, capturedMatchBinderIds);
          else appendRootConditional(fieldValue.value, valueId, runtimeSourceOrder, capturedMatchBinderIds);
        } else {
          appendNone(valueId);
        }
        return;
      }
      if (expression.kind === "reference") {
        const targetValueId = expression.reference.target
          ? recordTargetValueIdFor(expression.reference.target, context)
          : null;
        if (targetValueId) {
          moduleCollectionValues.push({
            valueId,
            kind: "alias",
            targetValueId: recordFieldContentsCollectionValueIdFor(targetValueId, fieldPath)
          });
        } else {
          appendNone(valueId);
        }
        return;
      }
      if (expression.kind === "collectionIndex") {
        const target = expression.reference.target;
        if (target?.kind === "recordCollectionIndex") {
          appendIndexedRecordSelection(target,context,runtimeSourceOrder,{valueId,fieldPath,analysis:contextAnalysis,capturedMatchBinderIds});
        } else appendNone(valueId);
        return;
      }
      if (expression.kind === "none") {
        appendNone(valueId);
        return;
      }
      if (expression.kind === "coalesce") {
        const leftValueId = `${valueId}:left`;
        const rightValueId = `${valueId}:right`;
        if (expression.left) appendRecordFieldContentsForExpression(expression.left, fieldPath, leftValueId, context, contextAnalysis, runtimeSourceOrder, capturedMatchBinderIds);
        else appendNone(leftValueId);
        if (expression.right) appendRecordFieldContentsForExpression(expression.right, fieldPath, rightValueId, context, contextAnalysis, runtimeSourceOrder, capturedMatchBinderIds);
        else appendNone(rightValueId);
        moduleCollectionValues.push({
          valueId,
          kind: "coalesce",
          leftValueId,
          rightValueId,
          sourceOrder: runtimeSourceOrder
        });
        return;
      }
      if (expression.kind === "if") {
        const thenValueId = `${valueId}:then`;
        const elseValueId = `${valueId}:else`;
        if (expression.thenBranch) appendRecordFieldContentsForExpression(expression.thenBranch, fieldPath, thenValueId, context, contextAnalysis, runtimeSourceOrder, capturedMatchBinderIds);
        else appendNone(thenValueId);
        if (expression.elseBranch) appendRecordFieldContentsForExpression(expression.elseBranch, fieldPath, elseValueId, context, contextAnalysis, runtimeSourceOrder, capturedMatchBinderIds);
        else appendNone(elseValueId);
        const condition = lowerControlExpression(expression.condition);
        if (condition) {
          moduleCollectionValues.push({
            valueId,
            kind: "if",
            condition,
            thenValueId,
            elseValueId,
            sourceOrder: runtimeSourceOrder
          });
        } else {
          appendNone(valueId);
        }
        return;
      }

      const arms: { label: string; valueId: string; binderId?: string }[] = [];
      for (const arm of expression.arms) {
        const armValueId = `${valueId}:arm:${arm.label}`;
        const binderId = arm.label === "some" && arm.binder
          ? optionalMatchBinderId(expression.span.start, arm.labelSpan.start, arm.binderSpan?.start ?? arm.labelSpan.end)
          : undefined;
        const scalarBinder = expression.scrutinee?.type?.kind === "optional" &&
          scalarTypeOfDslValueType(expression.scrutinee.type.valueType);
        const captures = binderId && scalarBinder
          ? new Map([...capturedMatchBinderIds, [binderId, moduleCollectionBinderIdFor([...(context?.path ?? []), valueId], binderId)]])
          : capturedMatchBinderIds;
        if (arm.expression) appendRecordFieldContentsForExpression(arm.expression, fieldPath, armValueId, context, contextAnalysis, runtimeSourceOrder, captures);
        else appendNone(armValueId);
        arms.push({ label: arm.label, valueId: armValueId, ...(binderId ? { binderId } : {}) });
      }
      const loweredScrutinee = lowerControlExpression(expression.scrutinee);
      if (!loweredScrutinee) {
        appendNone(valueId);
        return;
      }
      const matchBinderType = optionalCollectionMatchBinderType(loweredScrutinee);
      const scrutinee = remapTypedExpressionCollectionValueIds(
        optionalCollectionMatchPresenceProjection(loweredScrutinee),
        (id) => collectionValueIdFor(id, context)
      );
      if (matchBinderType?.kind === "collection") {
        for (const arm of arms) {
          if (arm.label === "some" && arm.binderId) {
            appendOptionalCollectionBinderAlias(arm.binderId, matchBinderType.collectionValueId, context);
          }
        }
      }
      moduleCollectionValues.push({
        valueId,
        kind: "match",
        scrutinee,
        arms: arms.map((arm) => collectionMatchArm(
          arm.label,
          arm.valueId,
          arm.binderId,
          loweredScrutinee,
          (binderId) => matchBinderType?.kind === "scalar"
            ? moduleCollectionBinderIdFor([...(context?.path ?? []), valueId], binderId)
            : moduleCollectionBinderIdFor(context?.path ?? [], binderId)
        )),
        sourceOrder: runtimeSourceOrder
      });
    };

    for (const context of contextsByKey.values()) {
      const contextAnalysis = sourceNamespaceForContext(context)?.geometryArraySemanticAnalysis;
      const recordAnalysis = sourceNamespaceForContext(context)?.recordSemanticAnalysis;
      if (!contextAnalysis || !recordAnalysis) continue;
      for (const recordValue of context.definition.recordValues) {
        const typeIdentity = recordValue.value.typeIdentity;
        const expression = recordValue.valueExpression;
        const definition = typeIdentity ? recordAnalysis.definitionsByStatementId.get(typeIdentity) : undefined;
        if (!definition) continue;
        const recordValueId = recordValueCollectionIdFor(context.path, recordValue.value.statementId);
        for (const { path: fieldPath, valueType } of recordFieldPathsFor(definition, recordAnalysis)) {
          const requiredType = dslRequiredValueTypeOf(valueType) ?? valueType;
          if (!isDslArrayValueType(requiredType)) continue;
          const valueId = recordFieldContentsCollectionValueIdFor(recordValueId, fieldPath);
          if (expression) {
            appendRecordFieldContentsForExpression(
              expression,
              fieldPath,
              valueId,
              context,
              contextAnalysis,
              executionPositionForValue(context.path, recordValue.value.statementIndex)
            );
          } else {
            const targetValueId = recordValue.target
              ? recordTargetValueIdFor(recordValue.target, context)
              : null;
            if (targetValueId) {
              moduleCollectionValues.push({
                valueId,
                kind: "alias",
                targetValueId: recordFieldContentsCollectionValueIdFor(targetValueId, fieldPath)
              });
            } else {
              moduleCollectionValues.push({ valueId, kind: "none" });
            }
          }
        }
      }
    }

    for (const context of contextsByKey.values()) {
      const contextAnalysis = sourceNamespaceForContext(context)?.geometryArraySemanticAnalysis;
      const recordAnalysis = sourceNamespaceForContext(context)?.recordSemanticAnalysis;
      if (!contextAnalysis || !recordAnalysis) continue;
      for (const parameter of context.definition.parameters) {
        const recordParameter = recordAnalysis.moduleParameters.find((candidate) =>
          candidate.definitionStatementId === context.definition.statementId && candidate.parameterIndex === parameter.parameterIndex
        );
        const definition = recordParameter?.typeIdentity
          ? recordAnalysis.definitionsByStatementId.get(recordParameter.typeIdentity)
          : undefined;
        const binding = context.instance.parameterBindings.find((candidate) => candidate.parameterIndex === parameter.parameterIndex);
        if (!definition || binding?.value?.kind !== "record") continue;
        const valueId = moduleRecordParameterCollectionValueIdFor(
          context.path,
          parameter.definitionStatementId,
          parameter.parameterIndex
        );
        const reference = binding.value.reference;
        for (const { path: fieldPath, valueType } of recordFieldPathsFor(definition, recordAnalysis)) {
          const requiredType = dslRequiredValueTypeOf(valueType) ?? valueType;
          if (!isDslArrayValueType(requiredType)) continue;
          const fieldValueId = recordFieldContentsCollectionValueIdFor(valueId, fieldPath);
          if (reference.target) {
            const targetValueId = recordTargetValueIdFor(reference.target, context);
            moduleCollectionValues.push(targetValueId
              ? {
                  valueId: fieldValueId,
                  kind: "alias",
                  targetValueId: recordFieldContentsCollectionValueIdFor(targetValueId, fieldPath)
                }
              : { valueId: fieldValueId, kind: "none" });
          } else if (reference.constructor) {
            appendRecordFieldContentsForExpression({
              kind: "constructor",
              span: reference.span,
              constructor: reference.constructor
            }, fieldPath, fieldValueId, context, contextAnalysis, executionPositionForValue(context.path, context.instance.statementIndex));
          } else {
            moduleCollectionValues.push({ valueId: fieldValueId, kind: "none" });
          }
        }
      }
    }

    for (const context of contextsByKey.values()) {
    const contextAnalysis = sourceNamespaceForContext(context)?.geometryArraySemanticAnalysis;
    if (!contextAnalysis) continue;
    for (const value of contextAnalysis.genericValues) {
      if (value.ownerModuleDefinitionStatementIndex !== context.definition.statementIndex || !value.value) continue;
      const valueId = moduleCollectionValueIdFor(context.path, value.statementId);
      if (value.value.kind === "if" || value.value.kind === "match") {
        appendConditional(value.value, valueId, context, contextAnalysis, value.statementIndex);
        continue;
      }
      if (value.value.kind === "map") {
        if (value.value.sourceElementType.kind === "record" || value.value.resultElementType.kind === "record") {
          appendRecordMap(value.value, valueId, context);
          continue;
        }
        appendModuleScalarMap(value.value, valueId, context, executionPositionForValue(context.path, value.statementIndex));
        continue;
      }
      if (value.value.kind === "alias") {
        moduleCollectionValues.push({ valueId, kind: "alias", targetValueId: collectionValueIdFor(value.value.targetValueId, context) });
        continue;
      }
      if (value.value.kind === "coalesce") {
        const leftValueId = `${valueId}:left`;
        const rightValueId = `${valueId}:right`;
        appendConditional(value.value.left, leftValueId, context, contextAnalysis, value.statementIndex);
        appendConditional(value.value.right, rightValueId, context, contextAnalysis, value.statementIndex);
        moduleCollectionValues.push({ valueId, kind: "coalesce", leftValueId, rightValueId, sourceOrder: executionPositionForValue(context.path, value.statementIndex) });
        continue;
      }
      if (value.value.kind === "none") {
        moduleCollectionValues.push({ valueId, kind: "none" });
        continue;
      }
      if (appendValueCollectionCardinality(value.value, valueId)) continue;
      const elementType = scalarExpressionTypeOfDslValueType(value.valueType.elementType);
      if (value.valueType.elementType.kind === "record") {
        const members = value.value.members.flatMap((member) => {
          const record = recordCollectionMemberForTarget(member.target, value.valueType.elementType.kind === "record" ? value.valueType.elementType.identity ?? "" : "", context);
          return record ? [record] : [];
        });
        if (members.length === value.value.members.length) moduleCollectionValues.push({ valueId, kind: "literal", members });
        continue;
      }
      if (!elementType) continue;
      if (appendScalarExpressionMembers(value.value, valueId, context, executionOrderForValue(context.path, value.statementIndex))) continue;
      const members: ScalarProgramCollectionMember[] = [];
      for (const member of value.value.members) {
        const literal = scalarCollectionMemberFromLiteral(member.sourceText, elementType);
        if (literal) {
          members.push(literal);
          continue;
        }
        const bindingId = scalarCollectionBindingForTarget(member.target, context);
        if (!bindingId) break;
        members.push({ kind: "binding", type: elementType, bindingId });
      }
      if (members.length === value.value.members.length) moduleCollectionValues.push({ valueId, kind: "literal", members });
    }
    for (const parameter of [...contextAnalysis.genericModuleParameters, ...contextAnalysis.moduleParameters].filter((candidate) => candidate.definitionStatementId === context.definition.statementId)) {
      const binding = context.instance.parameterBindings.find((candidate) => candidate.parameterIndex === parameter.parameterIndex);
      const valueId = moduleCollectionValueIdFor(context.path, `${parameter.definitionStatementId}:parameter:${parameter.parameterIndex}`);
      if (binding?.value?.kind === "collection") {
        moduleCollectionValues.push({
          valueId,
          kind: "alias",
          targetValueId: collectionValueIdFor(binding.value.targetValueId, context.parentKey ? contextsByKey.get(context.parentKey) ?? null : null)
        });
      } else if (binding?.value?.kind === "collectionLiteral") {
        const callerContext = context.parentKey ? contextsByKey.get(context.parentKey) ?? null : null;
        const literal = binding.value.value;
        if (appendValueCollectionCardinality(literal, valueId)) continue;
        if (literal.valueType.elementType.kind === "record") {
          const members = literal.members.flatMap((member) => {
            const record = recordCollectionMemberForTarget(member.target, literal.valueType.elementType.kind === "record" ? literal.valueType.elementType.identity ?? "" : "", callerContext);
            return record ? [record] : [];
          });
          if (members.length === literal.members.length) moduleCollectionValues.push({ valueId, kind: "literal", members });
          continue;
        }
        const elementType = scalarExpressionTypeOfDslValueType(literal.valueType.elementType);
        if (appendScalarExpressionMembers(literal, valueId, callerContext, executionOrderForValue(context.parentKey ? contextsByKey.get(context.parentKey)?.path ?? [] : [], context.instance.statementIndex))) continue;
        if (elementType) {
          const members: ScalarProgramCollectionMember[] = [];
          for (const member of literal.members) {
            const scalarLiteral = scalarCollectionMemberFromLiteral(member.sourceText, elementType);
            if (scalarLiteral) {
              members.push(scalarLiteral);
              continue;
            }
            const bindingId = scalarCollectionBindingForTarget(member.target, callerContext);
            if (!bindingId) break;
            members.push({ kind: "binding", type: elementType, bindingId });
          }
          if (members.length === literal.members.length) moduleCollectionValues.push({ valueId, kind: "literal", members });
        }
      } else if (binding?.state !== "supplied" || binding.value?.kind === "none") {
        // Supplied geometry literals are owned by the geometry collection
        // runtime and may have no generic argument value. Only absence emits
        // none here; a synthetic none would shadow that canonical producer.
        moduleCollectionValues.push({ valueId, kind: "none" });
      }
    }
    for (const recordValue of context.definition.recordValues) {
      appendNestedRecordFieldProjections(recordValue,context);
      for (const field of recordValue.fieldExpressions) {
        appendRecordFieldProjection(field.expression, context);
        appendOptionalMemberProjection(field.expression, context);
      }
    }
    for (const body of context.definition.bodyStatements) {
      for (const expression of moduleBodyRecordScalarConsumers(body)) {
        appendRecordFieldProjection(expression, context);
        appendOptionalMemberProjection(expression, context);
      }
    }
    for (const carry of context.definition.immutableCarries ?? []) {
      for (const expression of [carry.initializer, carry.next]) {
        if (!expression) continue;
        appendRecordFieldProjection(expression, context);
        appendOptionalMemberProjection(expression, context);
      }
    }
    }
    function appendRootConditional(
      value: import("../dsl/geometryArraySemantics").DslArraySemanticValue<import("../dsl/geometryArraySemanticAnalysis").GenericArraySourceTarget>,
      valueId: string,
      sourceOrder: number,
      capturedMatchBinderIds: ReadonlyMap<BindingId, BindingId> = new Map()
    ): void {
      if (value.kind === "if") {
        const thenValueId = `${valueId}:then`;
        const elseValueId = `${valueId}:else`;
        appendRootConditional(value.thenValue, thenValueId, sourceOrder, capturedMatchBinderIds);
        appendRootConditional(value.elseValue, elseValueId, sourceOrder, capturedMatchBinderIds);
        if (!value.condition) return;
        const requiresCanonicalCondition = !isDslGeometryValueType(value.valueType.elementType) &&
          value.valueType.elementType.kind !== "record" && requiresRootCollectionMemberLowering(value.condition);
        if (requiresCanonicalCondition) {
          appendRecordFieldProjection(value.condition, null);
          appendOptionalMemberProjection(value.condition, null);
        }
        const condition = lowerExpressionForRuntime(null,
          value.condition,
          (target) => rootBindingForTarget(target,
            requiresCanonicalCondition ? sourceOrder : value.condition?.ast.span.start ?? sourceOrder),
          bindingsById,
          rootGeometryPropertyFor,
          rootCollectionLengthFor,
          resolvedGeometryBuiltinForRoot,
          (id) => collectionValueIdFor(id, null),
          (order) => requiresCanonicalCondition && order >= 0 ? executionPositionForValue([], order) : order,
          undefined, undefined, capturedMatchBinderIds
        ).expression;
        if (requiresCanonicalCondition) rootCollectionConditions.set(valueId, condition);
        moduleCollectionValues.push({ valueId, kind: "if", condition, thenValueId, elseValueId, sourceOrder });
        return;
      }
      if (value.kind === "match") {
        const arms = value.arms.map((arm) => {
          const armValueId = `${valueId}:arm:${arm.label}`;
          const binderId = optionalMatchProjectionBinderId(value.span, arm);
          const armCaptures = binderId ? new Map([...capturedMatchBinderIds, [binderId, binderId]]) : capturedMatchBinderIds;
          appendRootConditional(arm.value, armValueId, sourceOrder, armCaptures);
          return { label: arm.label, valueId: armValueId, binderId };
        });
        if (!value.scrutinee) return;
        const scrutinee = lowerExpressionForRuntime(null,
          value.scrutinee,
          (target) => rootBindingForTarget(target, value.scrutinee?.ast.span.start ?? sourceOrder),
          bindingsById,
          rootGeometryPropertyFor,
          rootCollectionLengthFor,
          resolvedGeometryBuiltinForRoot,
          (id) => collectionValueIdFor(id, null),
          (order) => order,
          undefined, undefined, capturedMatchBinderIds
        ).expression;
        moduleCollectionValues.push({
          valueId,
          kind: "match",
          scrutinee: optionalCollectionMatchPresenceProjection(scrutinee),
          arms: arms.map((arm) => collectionMatchArm(arm.label, arm.valueId, arm.binderId, scrutinee)),
          sourceOrder
        });
        return;
      }
      if (value.kind === "coalesce") {
        const leftValueId = `${valueId}:left`;
        const rightValueId = `${valueId}:right`;
        appendRootConditional(value.left, leftValueId, sourceOrder, capturedMatchBinderIds);
        appendRootConditional(value.right, rightValueId, sourceOrder, capturedMatchBinderIds);
        moduleCollectionValues.push({ valueId, kind: "coalesce", leftValueId, rightValueId, sourceOrder });
        return;
      }
      if (value.kind === "map") {
        appendRecordMap(value, valueId, null);
        return;
      }
      if (value.kind === "alias") {
        moduleCollectionValues.push({ valueId, kind: "alias", targetValueId: collectionValueIdFor(value.targetValueId, null) });
        return;
      }
      if (value.kind === "none") {
        moduleCollectionValues.push({ valueId, kind: "none" });
        return;
      }
      if (appendValueCollectionCardinality(value, valueId)) return;
      if (value.valueType.elementType.kind === "record") {
        const members = value.members.flatMap((member) => {
          const record = recordCollectionMemberForTarget(member.target, value.valueType.elementType.kind === "record" ? value.valueType.elementType.identity ?? "" : "", null);
          return record ? [record] : [];
        });
        if (members.length === value.members.length) moduleCollectionValues.push({ valueId, kind: "literal", members });
        return;
      }
      const elementType = scalarExpressionTypeOfDslValueType(value.valueType.elementType);
      if (isDslGeometryValueType(value.valueType.elementType)) {
        // Scalar consumers need only cardinality. Geometry members stay in
        // the canonical geometry runtime; ordinal values preserve their order.
        moduleCollectionValues.push({ valueId, kind: "literal", members: value.members.map((_, index) => ({
          kind: "literal", type: { kind: "number" }, value: { kind: "number", value: index }
        })) });
        return;
      }
      if (!elementType) return;
      if (appendScalarExpressionMembers(value, valueId, null, sourceOrder, capturedMatchBinderIds)) return;
      const members: ScalarProgramCollectionMember[] = [];
      for (const member of value.members) {
        const literal = scalarCollectionMemberFromLiteral(member.sourceText, elementType);
        if (literal) members.push(literal);
        else {
          const bindingId = scalarCollectionBindingForTarget(member.target, null);
          if (!bindingId) return;
          members.push({ kind: "binding", type: elementType, bindingId });
        }
      }
      moduleCollectionValues.push({ valueId, kind: "literal", members });
    };
    const geometryCardinalityValue = (
      value: import("../dsl/geometryArraySemantics").GeometryArraySemanticValue<import("../dsl/geometryArraySemanticAnalysis").GeometryArraySourceTarget>,
      context: InstanceContext | null,
      statementIndex: number,
      captures:ReadonlyMap<BindingId,BindingId>=new Map()
    ): import("../dsl/geometryArraySemantics").DslArraySemanticValue<import("../dsl/geometryArraySemanticAnalysis").GenericArraySourceTarget> => {
      const valueType = { kind: "array" as const, elementType: { kind: value.type.elementType } };
      if (value.kind === "literal") return { kind: "literal", valueType, members: value.members.map(member => ({ ...member, elementType: valueType.elementType })) };
      if (value.kind === "map") {
        const bounds = value.rangeSource ? value.rangeBounds : undefined;
        const sourceValueId = bounds && context
          ? valueForRangeSourceId(moduleCollectionBinderIdFor(context.path, value.binderId))
          : value.sourceValueId;
        if (bounds) {
          const valueId = collectionValueIdFor(sourceValueId, context);
          if (!moduleCollectionValues.some(entry => entry.valueId === valueId)) {
            moduleCollectionValues.push({
              kind: "range", valueId,
              min: lowerCollectionScalar(bounds.min, context ?? undefined,captures),
              max: lowerCollectionScalar(bounds.max, context ?? undefined,captures),
              step: lowerCollectionScalar(bounds.step, context ?? undefined,captures),
              sourceOrder: executionPositionForValue(context?.path ?? [], statementIndex)
            });
          }
        }
        return { kind: "alias", valueType, targetValueId: sourceValueId, sourceSpan: value.sourceSpan };
      }
      if (value.kind === "if") return { ...value, valueType, thenValue: geometryCardinalityValue(value.thenValue, context, statementIndex,captures), elseValue: geometryCardinalityValue(value.elseValue, context, statementIndex,captures) };
      if (value.kind === "match") return { ...value, valueType, arms: value.arms.map(arm => {
        const id=arm.binderId;
        const armCaptures=id?new Map([...captures,[id,context?moduleCollectionBinderIdFor(context.path,id):id]]):captures;
        return {...arm,value:geometryCardinalityValue(arm.value,context,statementIndex,armCaptures)};
      }) };
      if (value.kind === "coalesce") return { ...value, valueType, left: geometryCardinalityValue(value.left, context, statementIndex,captures), right: geometryCardinalityValue(value.right, context, statementIndex,captures) };
      return { ...value, valueType };
    };
    const registeredGeometryCardinalityIds = new Set(moduleCollectionValues.map(value => value.valueId));
    const appendGeometryCardinality = (analysis: GeometryArraySemanticAnalysis | null | undefined, context: InstanceContext | null) => {
      for (const value of analysis?.values ?? []) {
        if (!value.value || value.ownerModuleDefinitionStatementIndex !== null && value.ownerModuleDefinitionStatementIndex !== context?.definition.statementIndex) continue;
        const id = collectionValueIdFor(value.statementId, context);
        if (registeredGeometryCardinalityIds.has(id)) continue;
        registeredGeometryCardinalityIds.add(id);
        const cardinality = geometryCardinalityValue(value.value, context, value.statementIndex);
        if (context && analysis) appendConditional(cardinality, id, context, analysis, value.statementIndex);
        else appendRootConditional(cardinality, id, value.statementIndex);
      }
    };
    appendGeometryCardinality(sourceNamespace?.geometryArraySemanticAnalysis, null);
    for (const context of contextsByKey.values()) appendGeometryCardinality(sourceNamespaceForContext(context)?.geometryArraySemanticAnalysis, context);

    const hasExpressionMembers = (value: import("../dsl/geometryArraySemantics").DslArraySemanticValue<import("../dsl/geometryArraySemanticAnalysis").GenericArraySourceTarget>): boolean => {
      if (value.kind === "literal") return value.members.some(member => member.expression !== undefined);
      if (value.kind === "if") return hasExpressionMembers(value.thenValue) || hasExpressionMembers(value.elseValue);
      if (value.kind === "match") return value.arms.some(arm => hasExpressionMembers(arm.value));
      if (value.kind === "coalesce") return hasExpressionMembers(value.left) || hasExpressionMembers(value.right);
      return false;
    };
    // Root nominal-record collections use the same lazy descriptors as Module
    // instances. Scalar root collections remain owned by documentScalarProgram.
    for (const value of sourceNamespace?.geometryArraySemanticAnalysis?.genericValues ?? []) {
      if (value.ownerModuleDefinitionStatementIndex !== null || !value.value) continue;
      const valueId = value.statementId;
      if (hasExpressionMembers(value.value) || value.value.kind === "if" && value.value.condition &&
          requiresRootCollectionMemberLowering(value.value.condition)) {
        appendRootConditional(value.value, valueId, value.statementIndex);
        continue;
      }
      // Root scalar collections are already owned by documentScalarProgram;
      // only nominal-record collections need the module runtime projection.
      if (value.value.kind === "none") continue;
      if (value.value.kind === "if" || value.value.kind === "match" || value.value.kind==="coalesce") {
        if (value.valueType.elementType.kind === "record") {
          appendRootConditional(value.value, valueId, value.statementIndex);
        }
        continue;
      }
      if (value.value.kind === "map" && value.value.sourceElementType.kind === "record") {
        appendRecordMap(value.value, valueId, null);
        continue;
      }
      if (value.value.kind === "literal" && appendValueCollectionCardinality(value.value, valueId)) continue;
      const rootElementType = dslRequiredValueTypeOf(value.valueType.elementType);
      if (rootElementType?.kind !== "record") continue;
      if (value.value.kind === "alias") {
        moduleCollectionValues.push({ valueId, kind: "alias", targetValueId: collectionValueIdFor(value.value.targetValueId, null) });
        continue;
      }
      if (value.value.kind !== "literal") continue;
      const members = value.value.members.flatMap((member) => {
        const record = recordCollectionMemberForTarget(member.target, value.valueType.elementType.kind === "record" ? value.valueType.elementType.identity ?? "" : "", null);
        return record ? [record] : [];
      });
      if (members.length === value.value.members.length) moduleCollectionValues.push({ valueId, kind: "literal", members });
    }
    const rootRecordAnalysis = sourceNamespace?.recordSemanticAnalysis;
    const rootCollectionAnalysis = sourceNamespace?.geometryArraySemanticAnalysis;
    if (rootRecordAnalysis && rootCollectionAnalysis) {
      for (const recordValue of moduleSemanticAnalysis.rootRecordValuesByStatementId.values()) {
        const target = recordValue.target;
        const typeIdentity = recordValue.value.typeIdentity;
        const definition = typeIdentity
          ? rootRecordAnalysis.definitionsByStatementId.get(typeIdentity)
          : undefined;
        if (!definition || target?.kind !== "recordValue") continue;
        for (const { path: fieldPath, valueType } of recordFieldPathsFor(definition, rootRecordAnalysis)) {
          const requiredType = dslRequiredValueTypeOf(valueType) ?? valueType;
          if (!isDslArrayValueType(requiredType)) continue;
          appendCanonicalRecordFieldContentsForTarget(
            target,
            fieldPath,
            null,
            rootCollectionAnalysis
          );
        }
      }
    }
    for (const recordValue of moduleSemanticAnalysis.rootRecordValuesByStatementId.values()) {
      appendNestedRecordFieldProjections(recordValue,null);
      for (const field of recordValue.fieldExpressions) {
        appendRecordFieldProjection(field.expression, null);
        appendOptionalMemberProjection(field.expression, null);
      }
    }
    for (const site of rootAuthoredScalarExpressionSites(moduleSemanticAnalysis)) {
      appendRecordFieldProjection(site.expression, null);
      appendOptionalMemberProjection(site.expression, null);
    }
    for (const sites of moduleSemanticAnalysis.rootElementScalarExpressionsByStatementId.values()) {
      for (const site of sites) {
        appendRecordFieldProjection(site.expression, null);
        appendOptionalMemberProjection(site.expression, null);
      }
    }

    for (const sites of moduleSemanticAnalysis.rootOptionalTextHolesByStatementId?.values() ?? []) {
      for (const site of sites) {
        appendRecordFieldProjection(site.expression, null);
        appendOptionalMemberProjection(site.expression, null);
      }
    }

    const appendOptionalCollectionMatchAliases = (
      semantic: ModuleScalarExpressionSemantic | null | undefined,
      context: InstanceContext | null
    ): void => {
      if (!semantic) return;
      const visit = (node: ModuleScalarExpressionSemantic["ast"]): void => {
        if (node.kind === "valueMatch") {
          const match = node.scrutinee.kind === "reference"
            ? semantic.references.find((reference) => reference.span.start === node.scrutinee.span.start)?.optionalCollectionMatch
            : undefined;
          if (match) {
            for (const arm of node.arms) {
              if (arm.label !== "some" || !arm.binder) continue;
              const binderId = optionalMatchBinderId(
                node.span.start,
                arm.labelSpan.start,
                arm.binderSpan?.start ?? arm.labelSpan.end
              );
              appendOptionalCollectionBinderAlias(binderId, match.collectionValueId, context);
            }
          }
          visit(node.scrutinee);
          node.arms.forEach((arm) => visit(arm.expression));
          return;
        }
        if (node.kind === "collectionIndex") return visit(node.index);
        if (node.kind === "geometryProperty") {
          if (node.occurrenceIndex) visit(node.occurrenceIndex);
          return;
        }
        if (node.kind === "optionalMember") return;
        if (node.kind === "unary") return visit(node.operand);
        if (node.kind === "binary") { visit(node.left); visit(node.right); return; }
        if (node.kind === "group") return visit(node.expression);
        if (node.kind === "valueIf") {
          visit(node.condition);
          visit(node.thenBranch);
          if (node.elseBranch) visit(node.elseBranch);
          return;
        }
        if (node.kind === "call") node.args.forEach((argument) => visit(argument.expression));
      };
      visit(semantic.ast);
    };
    // Root and Module scalar matches must register the same alias proof;
    // otherwise geometry member reads would refer to an unmaterialized
    // local collection even when the authored receiver is valid.
    for (const site of rootAuthoredScalarExpressionSites(moduleSemanticAnalysis))
      appendOptionalCollectionMatchAliases(site.expression, null);
    for (const sites of moduleSemanticAnalysis.rootElementScalarExpressionsByStatementId.values())
      for (const site of sites) appendOptionalCollectionMatchAliases(site.expression, null);
    for (const sites of moduleSemanticAnalysis.rootOptionalTextHolesByStatementId?.values() ?? [])
      for (const site of sites) appendOptionalCollectionMatchAliases(site.expression, null);
    for (const recordValue of moduleSemanticAnalysis.rootRecordValuesByStatementId.values())
      for (const field of recordValue.fieldExpressions) appendOptionalCollectionMatchAliases(field.expression, null);
    for (const context of contextsByKey.values()) {
      for (const parameter of context.definition.parameters) {
        appendOptionalCollectionMatchAliases(parameter.defaultExpression, context);
      }
      for (const local of context.definition.localScalars) {
        appendOptionalCollectionMatchAliases(local.initializer, context);
      }
      for (const body of context.definition.bodyStatements) {
        for (const expression of moduleBodyRecordScalarConsumers(body)) appendOptionalCollectionMatchAliases(expression, context);
      }
      for (const mapped of context.definition.mappedScalarCollectionBodies) {
        appendOptionalCollectionMatchAliases(mapped.body, context);
      }
      for (const mapped of context.definition.mappedRecordCollectionBodies ?? []) {
        mapped.fields.forEach((field) => appendOptionalCollectionMatchAliases(field.body, context));
      }
      for (const carry of context.definition.immutableCarries ?? []) {
        appendOptionalCollectionMatchAliases(carry.initializer, context);
        appendOptionalCollectionMatchAliases(carry.next, context);
      }
      for (const recordValue of context.definition.recordValues) {
        recordValue.fieldExpressions.forEach((field) => appendOptionalCollectionMatchAliases(field.expression, context));
      }
    }

    const collectionCarryValueById = new Map(collectionCarryValues.map((value) => [value.valueId, value] as const));
    const collectionCarrySemanticValueById = new Map(
      collectionCarrySemanticValues.flatMap((value) => value.value && value.ownerModuleDefinitionStatementIndex !== null
        ? [[value.statementId, value] as const]
        : [])
    );
    const registeredCollectionCarryValueIds = new Set(
      (documentScalarProgram?.collectionValues ?? []).map((value) => value.valueId)
    );
    const moduleCollectionCarryBindingIdFor = (bindingId: BindingId, context: InstanceContext): BindingId | null => {
      if (!bindingId.startsWith("binding:")) return null;
      const sourceStatementId = bindingId.slice("binding:".length);
      const local = context.definition.localScalars.find((candidate) => candidate.statementId === sourceStatementId);
      if (local) return moduleScalarBindingIdFor(context.path, context.definition.statementId, local.statementId);

      const sourceCarry = sourceNamespaceForContext(context)?.allDeclarations.find((declaration) =>
        declaration.kind === "carry" && `binding:${declaration.statementId}` === bindingId
      );
      if (!sourceCarry || sourceCarry.statement.kind !== "element") return null;
      const carryIndex = sourceCarry.statement.forCarries?.findIndex((candidate) => candidate.name === sourceCarry.name) ?? -1;
      const ownerStatementId = context.definition.bodyStatements.find((body) => body.statementIndex === sourceCarry.statementIndex)?.statementId;
      const semanticCarry = context.definition.immutableCarries?.find((candidate) =>
        candidate.statementId === ownerStatementId && candidate.carryIndex === carryIndex
      );
      return semanticCarry ? moduleCarryBindingIdFor(context.path, semanticCarry.bindingId) : null;
    };
    const projectCollectionCarryValue = (
      value: ScalarProgramCollection,
      context: InstanceContext
    ): ScalarProgramCollection | null => {
      const valueId = collectionValueIdFor(value.valueId, context);
      if (value.kind === "alias") {
        return { ...value, valueId, targetValueId: collectionValueIdFor(value.targetValueId, context) };
      }
      if (value.kind === "literal") {
        const members: ScalarProgramCollectionMember[] = [];
        for (const member of value.members) {
          if (member.kind === "literal") {
            members.push(member);
            continue;
          }
          if (member.kind !== "binding") return null;
          const bindingId = moduleCollectionCarryBindingIdFor(member.bindingId, context);
          if (!bindingId) return null;
          members.push({ ...member, bindingId });
        }
        return { ...value, valueId, members };
      }
      return null;
    };
    for (const context of contextsByKey.values()) {
      const bodyStatementIds = new Set(context.definition.bodyStatements.map((body) => body.statementId));
      for (const carry of collectionCarryInputsForContext(context)) {
        if (!bodyStatementIds.has(carry.ownerStatementId)) continue;
        for (const sourceValueId of [carry.initializerValueId, carry.nextValueId]) {
          const semanticCarry=context.definition.scalarCollectionCarries?.find(row=>row.bindingId===carry.bindingId);
          const semanticValue = [semanticCarry?.initializer,semanticCarry?.next].find(value=>value?.statementId===sourceValueId)??(context.definitionDocumentId===rootDocumentId?collectionCarrySemanticValueById.get(sourceValueId):undefined);
          if (semanticValue?.value) {
            const contextAnalysis = sourceNamespaceForContext(context)?.geometryArraySemanticAnalysis;
            const valueId = collectionValueIdFor(sourceValueId, context);
            if (contextAnalysis && !registeredCollectionCarryValueIds.has(valueId)) {
              appendConditional(
                semanticValue.value,
                valueId,
                context,
                contextAnalysis,
                executionOrderForValue(context.path, semanticValue.statementIndex),
                true
              );
              registeredCollectionCarryValueIds.add(valueId);
            }
            continue;
          }
          const sourceValue = context.definitionDocumentId===rootDocumentId?collectionCarryValueById.get(sourceValueId):undefined;
          if (!sourceValue) continue;
          const projected = projectCollectionCarryValue(sourceValue, context);
          if (!projected || registeredCollectionCarryValueIds.has(projected.valueId)) continue;
          registeredCollectionCarryValueIds.add(projected.valueId);
          moduleCollectionValues.push(projected);
        }
      }
    }
    appendGeometryRecordFieldProjection = appendRecordFieldProjection;
    if (optionalModuleRecordCallers.size) {
      const occupied = new Set([...(documentScalarProgram?.collectionValues ?? []), ...moduleCollectionValues].map(value => value.valueId));
      for (const caller of optionalModuleRecordCallers.values()) {
        for (const member of caller.members) {
          if (member.kind === "none" && !occupied.has(member.valueId)) {
            moduleCollectionValues.push({ kind: "none", valueId: member.valueId });
            occupied.add(member.valueId);
          }
        }
      }
    }
    return moduleCollectionValues;
  };
  const foreignCollectionValues: ScalarProgramCollection[] = [];
  for (const foreign of foreignSourceScalars.values()) {
    const collectionAnalysis = foreign.sourceNamespace.geometryArraySemanticAnalysis;
    if (!collectionAnalysis) continue;
    const foreignValueIdFor = (valueId: string) =>
      collectionAnalysis.genericValuesByStatementId.has(valueId)
        ? `module-document-collection:${encodeIdentityTuple([String(foreign.documentId), valueId])}`
        : valueId;
    const foreignBindingForTarget = (target: ModuleScalarSourceTarget): Binding | undefined => {
      const localBindingId = target.kind === "documentBinding"
          ? target.bindingId
          : target.kind === "moduleLocal" || target.kind === "iteration"
            ? foreign.analysis.bindingAnalysis.catalog.bindings.find((candidate) =>
              candidate.kind === "typed" && candidate.statementIndex === target.statementIndex &&
              (target.kind === "moduleLocal" || candidate.name === target.name)
            )?.id
          : undefined;
      const runtimeBindingId = localBindingId ? foreign.bindingIdByLocalId.get(localBindingId) : undefined;
      return runtimeBindingId ? bindingsById.get(runtimeBindingId) : undefined;
    };
    const foreignSourceOrderFor = (statementIndex: number): number => {
      const candidates = foreign.analysis.bindingAnalysis.catalog.bindings
        .filter((candidate) => candidate.kind === "typed")
        .sort((left, right) => left.statementIndex - right.statementIndex);
      const candidate = candidates.find((entry) => entry.statementIndex >= statementIndex) ?? candidates.at(-1);
      const runtimeBindingId = candidate ? foreign.bindingIdByLocalId.get(candidate.id) : undefined;
      return runtimeBindingId === undefined
        ? statementIndex
        : eventOrderByBindingId.get(runtimeBindingId) ?? statementIndex;
    };
    const appendForeignValue = (
      value: import("../dsl/geometryArraySemantics").DslArraySemanticValue<import("../dsl/geometryArraySemanticAnalysis").GenericArraySourceTarget>,
      valueId: string,
      sourceOrder: number
    ): void => {
      if (value.kind === "if") {
        appendForeignValue(value.thenValue, `${valueId}:then`, sourceOrder);
        appendForeignValue(value.elseValue, `${valueId}:else`, sourceOrder);
        if (!value.condition) return;
        const condition = lowerExpression(
          value.condition,
          (target) => foreignBindingForTarget(target),
          bindingsById,
          undefined,
          (target) => target.kind === "collectionValueLength"
            ? target.length ?? collectionLengthForValueId(collectionAnalysis, target.valueId) ?? undefined
            : undefined,
          undefined,
          foreignValueIdFor,
          foreignSourceOrderFor
        ).expression;
        foreignCollectionValues.push({ valueId, kind: "if", condition, thenValueId: `${valueId}:then`, elseValueId: `${valueId}:else`, sourceOrder: foreignSourceOrderFor(sourceOrder) });
        return;
      }
      if (value.kind === "match") {
        const arms: { label: string; valueId: string; binderId?: string }[] = [];
        for (const arm of value.arms) {
          const armValueId = `${valueId}:arm:${arm.label}`;
          appendForeignValue(arm.value, armValueId, sourceOrder);
          const binderId = optionalMatchProjectionBinderId(value.span, arm);
          arms.push({
            label: arm.label,
            valueId: armValueId,
            ...(binderId ? { binderId: `module-document-collection-binder:${encodeIdentityTuple([String(foreign.documentId), binderId])}` } : {})
          });
        }
        if (!value.scrutinee) return;
        const scrutinee = lowerExpression(
          value.scrutinee,
          (target) => foreignBindingForTarget(target),
          bindingsById,
          undefined,
          (target) => target.kind === "collectionValueLength"
            ? target.length ?? collectionLengthForValueId(collectionAnalysis, target.valueId) ?? undefined
            : undefined,
          undefined,
          foreignValueIdFor,
          foreignSourceOrderFor
        ).expression;
        foreignCollectionValues.push({
          valueId,
          kind: "match",
          scrutinee,
          arms: arms.map((arm) => collectionMatchArm(arm.label, arm.valueId, arm.binderId, scrutinee)),
          sourceOrder: foreignSourceOrderFor(sourceOrder)
        });
        return;
      }
      if (value.kind === "map") {
        if (value.sourceElementType.kind === "record" || value.resultElementType.kind === "record") return;
        if (value.rangeSource) {
          const mapped = moduleRuntimeContext?.analysisFor(foreign.documentId)
            ?.rootMappedScalarCollectionBodies?.get(value.binderId);
          if (!mapped?.rangeBounds) return;
          const scopeId = baseScopeIndex.rootScopeId;
          const binder: Binding = {
            id: `module-document-collection-binder:${encodeIdentityTuple([String(foreign.documentId), value.binderId])}`,
            kind: "typed", name: value.binder, nameSpan: null, statementIndex: sourceOrder,
            effectiveScopeId: scopeId, visibility: { kind: "typed", scopeId }, mutability: "readonly",
            declaredType: value.sourceElementType, rank: Number.MAX_SAFE_INTEGER, resolutionMode: "preResolvedOnly"
          };
          bindingsById.set(binder.id, binder);
          const lower = (semantic: ModuleScalarExpressionSemantic, allowBinder: boolean) => lowerExpression(
            semantic,
            target => allowBinder && target.kind === "valueForBinder" && target.binderId === value.binderId
              ? binder : foreignBindingForTarget(target),
            bindingsById, undefined,
            target => target.kind === "collectionValueLength"
              ? target.length ?? collectionLengthForValueId(collectionAnalysis, target.valueId) ?? undefined
              : undefined,
            undefined, foreignValueIdFor, foreignSourceOrderFor
          ).expression;
          const rangeId = valueForRangeSourceId(binder.id);
          foreignCollectionValues.push({
            kind: "range", valueId: rangeId,
            min: lower(mapped.rangeBounds.min, false), max: lower(mapped.rangeBounds.max, false),
            step: lower(mapped.rangeBounds.step, false), sourceOrder: foreignSourceOrderFor(sourceOrder)
          }, {
            kind: "map", valueId, sourceValueId: rangeId,
            sourceElementType: value.sourceElementType, resultElementType: value.resultElementType,
            binderId: binder.id, body: lower(mapped.body, true), sourceOrder: foreignSourceOrderFor(sourceOrder)
          });
          return;
        }
        if (!value.body) return;
        const bindingIdByLocalId = new Map<BindingId, BindingId>(foreign.bindingIdByLocalId);
        const runtimeBinderId = `module-document-collection-binder:${encodeIdentityTuple([String(foreign.documentId), value.binderId])}`;
        bindingIdByLocalId.set(value.binderId, runtimeBinderId);
        foreignCollectionValues.push({
          valueId,
          kind: "map",
          sourceValueId: foreignValueIdFor(value.sourceValueId),
          sourceElementType: value.sourceElementType,
          resultElementType: value.resultElementType,
          binderId: runtimeBinderId,
          body: remapTypedExpressionBindingIds(value.body, bindingIdByLocalId),
          sourceOrder: value.sourceOrder
        });
        return;
      }
      if (value.kind === "alias") {
        foreignCollectionValues.push({ valueId, kind: "alias", targetValueId: foreignValueIdFor(value.targetValueId) });
        return;
      }
      if (value.kind === "coalesce") {
        const leftValueId = `${valueId}:left`;
        const rightValueId = `${valueId}:right`;
        appendForeignValue(value.left, leftValueId, sourceOrder);
        appendForeignValue(value.right, rightValueId, sourceOrder);
        foreignCollectionValues.push({ valueId, kind: "coalesce", leftValueId, rightValueId, sourceOrder: foreignSourceOrderFor(sourceOrder) });
        return;
      }
      if (value.kind === "none") {
        foreignCollectionValues.push({ valueId, kind: "none" });
        return;
      }
      const elementType = scalarExpressionTypeOfDslValueType(value.valueType.elementType);
      if (!elementType) return;
      const members: ScalarProgramCollectionMember[] = [];
      for (const member of value.members) {
        const literal = scalarCollectionMemberFromLiteral(member.sourceText, elementType);
        if (literal) {
          members.push(literal);
          continue;
        }
        const target = member.target;
        if (target.kind === "scalarBinding") {
          members.push({
            kind: "binding",
            type: elementType,
            bindingId: `module-document-collection-binder:${encodeIdentityTuple([String(foreign.documentId), target.bindingId])}`
          });
          continue;
        }
        if (target.kind !== "scalarValue") return;
        const binding = foreign.analysis.bindingAnalysis.catalog.bindings.find((candidate) =>
          candidate.kind === "typed" && candidate.statementIndex === target.statementIndex
        );
        const bindingId = binding ? foreign.bindingIdByLocalId.get(binding.id) : undefined;
        if (!bindingId) return;
        members.push({ kind: "binding", type: elementType, bindingId });
      }
      foreignCollectionValues.push({ valueId, kind: "literal", members });
    };
    for (const value of collectionAnalysis.genericValues) {
      if (value.ownerModuleDefinitionStatementIndex !== null || !value.value) continue;
      appendForeignValue(value.value, foreignValueIdFor(value.statementId), value.statementIndex);
    }
  }
  const executionPositionForValue = (path: readonly string[], statementIndex: number): number => {
    if (path.length === 0) {
      const exact = eventOrderByStatementIndex.get(statementIndex);
      if (exact !== undefined) return exact;
      const next = [...eventOrderByStatementIndex.entries()]
        .filter(([candidate]) => candidate > statementIndex)
        .sort((left, right) => left[0] - right[0])[0];
      if (next) return Math.max(0, next[1] - 0.5);
      const previous = [...eventOrderByStatementIndex.entries()]
        .filter(([candidate]) => candidate < statementIndex)
        .sort((left, right) => right[0] - left[0])[0];
      return Math.max(0, previous ? previous[1] + 0.5 : statementIndex);
    }
    // Collections and their geometry consumers share the same materialized
    // Module event clock. Source-only declarations between two events are
    // available at that boundary; a statement fraction would incorrectly put
    // an earlier collection after its consumer (and cross instance clocks).
    return runtimeEventPositionForValue(path, statementIndex);
  };
  const executionOrderForValue = (path: readonly string[], statementIndex: number): number => {
    const context = contextsByKey.get(pathKey(path));
    const pathEvents = eventOrderByPathAndStatementIndex.get(pathKey(path));
    const priorParameterEvents = context
      ? [
          ...[...context.parameters.values()].map((parameter) => eventOrderByBindingId.get(parameter.id)),
          ...[...context.recordParameters.values()].flatMap((fields) =>
            [...fields.values()].map((field) => eventOrderByBindingId.get(field.id))
          ),
          ...[...context.recordParameterFieldBindingsByPath.values()].flatMap((fields) =>
            [...fields.values()].map((field) => eventOrderByBindingId.get(field.id))
          )
        ].filter((order): order is number => order !== undefined)
      : [];
    const priorPathEvents = [...(pathEvents?.entries() ?? [])]
      .filter(([sourceStatementIndex]) => sourceStatementIndex < statementIndex)
      .map(([, order]) => order);
    const lastPriorEvent = Math.max(...priorParameterEvents, ...priorPathEvents);
    // Rust evaluates a carry's next expression against binding versions whose
    // source order is strictly before this boundary. Use the next integer after
    // the last preceding Module runtime event, which is the compiler-owned
    // discrete execution order and retains the reference path's before-next
    // position without serializing a fractional source position.
    return Number.isFinite(lastPriorEvent) ? lastPriorEvent + 1 : 0;
  };
  const runtimeEventPositionForValue = (path: readonly string[], statementIndex: number): number => {
    if (path.length === 0) return executionPositionForValue(path, statementIndex);
    const pathEvents = eventOrderByPathAndStatementIndex.get(pathKey(path));
    if (pathEvents) {
      const exact = pathEvents.get(statementIndex);
      if (exact !== undefined) return exact;
    }
    const priorPathEvents = [...(pathEvents?.entries() ?? [])]
      .filter(([candidate]) => candidate < statementIndex)
      .map(([, order]) => order);
    const context = contextsByKey.get(pathKey(path));
    const priorParameterEvents = context
      ? [
          ...[...context.parameters.values()].map((parameter) => eventOrderByBindingId.get(parameter.id)),
          ...[...context.recordParameters.values()].flatMap((fields) =>
            [...fields.values()].map((field) => eventOrderByBindingId.get(field.id))
          )
        ].filter((order): order is number => order !== undefined)
      : [];
    const priorInvocationCompletions = [...(instanceCompletionByCallerPath.get(pathKey(path))?.entries() ?? [])]
      .filter(([candidate]) => candidate < statementIndex)
      .map(([, order]) => order);
    const priorEvents = [...priorPathEvents, ...priorParameterEvents, ...priorInvocationCompletions];
    if (priorEvents.length > 0) return Math.max(...priorEvents) + 0.5;
    const instanceId = instanceElement(moduleMaterialization, path);
    const instancePosition = instanceId ? elementOrderById.get(instanceId) : undefined;
    return instancePosition === undefined ? 0 : instancePosition + 0.5;
  };
  const recordFieldSourceOrderForContext = (
    target: Extract<ModuleGeometryPropertySourceTarget, { kind: "recordField" }>,
    path: readonly string[]
  ): number | undefined => {
    switch (target.record.kind) {
      case "recordValue":
      case "recordValueForBinder":
        return executionPositionForValue(path, target.record.statementIndex);
      case "recordCollectionIndex":
        return target.record.targetSourceOrder >= 0
          ? executionPositionForValue(path, target.record.targetSourceOrder)
          : target.record.targetSourceOrder;
      case "deferredModuleRecordExport":
        return executionPositionForValue(path, target.record.instanceStatementIndex);
      case "recordParameter": {
        const context = contextsByKey.get(pathKey(path));
        const fieldBindings = context?.recordParameters.get(target.record.parameterIndex);
        const orders = [...(fieldBindings?.values() ?? [])]
          .map((binding) => eventOrderByBindingId.get(binding.id))
          .filter((order): order is number => order !== undefined);
        if (orders.length > 0) return Math.min(...orders);
        return context
          ? eventOrderByPathAndStatementIndex
            .get(pathKey(context.path.slice(0, -1)))
            ?.get(context.instance.statementIndex)
          : undefined;
      }
    }
  };
  const recordParameterCollectionForTargetContext = (
    target: import("../dsl/moduleSemanticTypes").ModuleRecordFieldSourceTarget,
    context: InstanceContext | null
  ): { collectionValueId: string; targetSourceOrder: number } | undefined => {
    if (target.record.kind === "recordValue") return {
      collectionValueId: collectionValueIdFor(recordValueCollectionIdFor([], target.record.statementId), context),
      // A root record with only collection fields owns no scalar event.
      // Module values retain the instance's canonical execution position.
      targetSourceOrder: context ? executionPositionForValue(context.path, target.record.statementIndex) : -1
    };
    if (target.record.kind === "recordValueForBinder" && context) {
      const collectionValueId = recordTargetValueIdFor(target.record,context);
      return collectionValueId ? {collectionValueId,targetSourceOrder:executionPositionForValue(context.path,target.record.statementIndex)} : undefined;
    }
    if (target.record.kind === "recordCollectionIndex") {
      if (!context) return undefined;
      const valueType = dslRequiredValueTypeOf(target.valueType) ?? target.valueType;
      const index = target.record.index.ast.kind === "numberLiteral" ? target.record.index.ast.value : null;
      const collection = sourceNamespaceForContext(context)?.geometryArraySemanticAnalysis
        ?.genericValuesByStatementId.get(target.record.collectionValueId);
      const mapValue = collection?.value;
      if (
        !isDslArrayValueType(valueType) ||
        index === null || !Number.isInteger(index) || index < 0 ||
        mapValue?.kind !== "map" ||
        mapValue.sourceElementType.kind !== "record" ||
        mapValue.resultElementType.kind !== "record"
      ) return undefined;
      const mappedBody = context.definition.mappedRecordCollectionBodies?.find((candidate) =>
        candidate.binderId === mapValue.binderId
      );
      if (!mappedBody) return undefined;
      const collectionValueId = collectionValueIdFor(target.record.collectionValueId, context);
      return {
        collectionValueId: mappedRecordMemberValueIdFor(collectionValueId, index),
        targetSourceOrder: executionPositionForValue(context.path, target.record.targetSourceOrder)
      };
    }
    if (target.record.kind === "deferredModuleRecordExport") {
      const collectionValueId = recordTargetValueIdFor(target.record, context);
      const targetSourceOrder = recordFieldSourceOrderForContext(target, context?.path ?? []);
      return collectionValueId && targetSourceOrder !== undefined
        ? { collectionValueId, targetSourceOrder }
        : undefined;
    }
    const recordParameter = target.record;
    if (recordParameter.kind !== "recordParameter") return undefined;
    if (!context) return undefined;
    const owner = contextCandidatesFor(context).find((candidate) =>
      candidate.definition.statementId === recordParameter.definitionStatementId &&
      (!recordParameter.definitionIdentity || candidate.definitionDocumentId === recordParameter.definitionIdentity.documentId)
    );
    if (!owner) return undefined;
    const targetSourceOrder = recordFieldSourceOrderForContext(target, owner.path);
    if (targetSourceOrder === undefined) return undefined;
    return {
      collectionValueId: moduleRecordParameterCollectionValueIdFor(
        owner.path,
        recordParameter.definitionStatementId,
        recordParameter.parameterIndex
      ),
      targetSourceOrder
    };
  };
  // Direct geometry operands and scalar properties of the same generated
  // occurrence share its index expression's authored execution context.
  function lowerOccurrenceIndex(
    index: ModuleScalarExpressionSemantic,
    currentPath: readonly string[],
    sourceOrder: number,
    captures: ReadonlyMap<BindingId,BindingId> = new Map()
  ) {
    const context=contextsByKey.get(pathKey(currentPath));
    // A missing foreign occurrence is not a root occurrence.
    if(currentPath.length&&!context)return undefined;
    return context
      ? lowerExpressionForRuntime(context,index,(target)=>resolvedBindingForContext(target,context),bindingsById,
          target=>resolvedGeometryPropertyForContext(target,context),
          target=>collectionLengthForTargetContext(target,context),
          occurrence=>resolvedGeometryBuiltinForContext(occurrence,context),
          valueId=>collectionValueIdFor(valueId,context),
          order=>order>=0?executionPositionForValue(context.path,order):order,
          target=>recordParameterCollectionForTargetContext(target,context),undefined,captures)
      : lowerExpressionForRuntime(null,index,target=>rootBindingForTarget(target,sourceOrder),bindingsById,
          rootGeometryPropertyFor,rootCollectionLengthFor,resolvedGeometryBuiltinForRoot,
          valueId=>collectionValueIdFor(valueId,null),
          order=>order>=0?executionPositionForValue([],order):order,undefined,undefined,captures);
  }
  function foreignOccurrencePropertyIndex(
    target: Extract<ModuleGeometryPropertyRuntimeTarget,{kind:"forGroupOccurrence"}>,
    callerPath: readonly string[]
  ) {
    if(!target.index||!target.indexPath||pathKey(target.indexPath)===pathKey(callerPath))return {};
    const loweredIndex=lowerOccurrenceIndex(target.index,target.indexPath,target.targetSourceOrder);
    return loweredIndex ? {loweredIndex} : undefined;
  }
  const propertyCollectionViews=new Map<string,RuntimeGeometryCollectionNode>();
  const indexedGeometrySelectionForContext=(source:GeometryInputTargetSource, context:InstanceContext|null,
    geometryType:ModuleGeometryInterfaceType,projectionPointKey?:string):Extract<ScalarExpressionResolvedGeometryTarget,{kind:"geometryCollectionIndex"}>|undefined=>{
    const target=source.target;
    const sourceOrder=target.targetSourceOrder;
    const index=lowerExpression(target.index,
      candidate=>context?resolvedBindingForContext(candidate,context):rootBindingForTarget(candidate,sourceOrder),
      bindingsById,
      candidate=>context?resolvedGeometryPropertyForContext(candidate,context):rootGeometryPropertyFor(candidate),
      candidate=>context?collectionLengthForTargetContext(candidate,context):rootCollectionLengthFor(candidate),
      candidate=>context?resolvedGeometryBuiltinForContext(candidate,context):resolvedGeometryBuiltinForRoot(candidate),
      valueId=>collectionValueIdFor(valueId,context),
      order=>order>=0?executionPositionForValue(context?.path??[],order):order,
      candidate=>recordParameterCollectionForTargetContext(candidate,context)
    ).expression;
    if(index.type?.kind!=="number")return undefined;
    const scopedValueId=collectionValueIdFor(target.collectionValueId,context);
    let collectionValueId=scopedValueId;
    if (projectionPointKey) {
      if (!scopedValueId.startsWith("record-field-collection:") ||
          projectionPointKey !== "start" && projectionPointKey !== "end" && projectionPointKey !== "center") return undefined;
      const identity=recordFieldCollectionIdentityFor(JSON.parse(scopedValueId.slice("record-field-collection:".length)));
      if (!identity || identity.pointKey) return undefined;
      collectionValueId=recordFieldCollectionValueIdFor(identity.collectionValueId,identity.fieldPath.at(-1)!,identity.fieldPath,projectionPointKey);
    }
    // The collection leaf must carry resolved members, never another
    // unresolved index. Do not filter members and change the ordinal.
    const node: RuntimeGeometryCollectionNode | undefined = source.value ??
      (source.members.every((member): member is Exclude<GeometryAlias, {kind:"collectionIndex"}> =>
        member.kind !== "collectionIndex") ? {kind:"leaf", aliases:source.members} : undefined);
    if (!node) return undefined;
    const previous=propertyCollectionViews.get(collectionValueId);
    if(previous&&JSON.stringify(previous)!==JSON.stringify(node))return undefined;
    propertyCollectionViews.set(collectionValueId,node);
    const order=sourceOrder>=0?executionPositionForValue(context?.path??[],sourceOrder):sourceOrder;
    return {kind:"geometryCollectionIndex",
      statementId:collectionValueId,statementIndex:order,geometryType,
      collectionValueId,collectionLength:target.collectionLength,targetSourceOrder:order,index,
      ...(target.stagePath?{stagePath:target.stagePath}:{})};
  };
  const indexedPropertyForContext=(lowered:Extract<ModuleGeometryPropertyRuntimeTarget,{kind:"collectionIndex"}>,context:InstanceContext|null):ModuleGeometryPropertyRuntimeTarget|undefined=>{
    const selection=indexedGeometrySelectionForContext(lowered.source,context,lowered.source.target.elementInterfaceType==="point"?"point":"path");
    return selection?{...lowered,targetSourceOrder:selection.targetSourceOrder,selection}:undefined;
  };
  const resolvedGeometryPropertyForContext = (
    target: ModuleGeometryPropertySourceTarget,
    context: InstanceContext,
    useStatementIndex?: number
  ): ModuleGeometryPropertyRuntimeTarget | undefined => {
    if (target.kind === "geometryValueForBinder" && isAuthoredStatementForGeometryBinder(target)) {
      // Join the exact authored loop owner to its per-instance scheduler key.
      const binderId = geometryBinderIdForContext(target, context);
      if (!binderId) return undefined;
      return {
        kind: "binder", binderId, property: target.property,
        ...(target.pointKey ? { pointKey: target.pointKey } : {}),
        ...(target.stagePath ? { stagePath: target.stagePath } : {}),
        targetSourceOrder: -1
      };
    }
    if (moduleGeometryRuntime) {
      const lowered = moduleGeometryRuntime.resolvePropertyTarget(target, context.path, new Map(elements.map((element) => [element.id, element])));
      if (!lowered) return undefined;
      if (lowered.kind === "expression") return lowered;
      if(lowered.kind==="collectionIndex")return indexedPropertyForContext(lowered,context);
      if (lowered.kind === "value") {
        const recordSourceOrder = target.kind === "recordField"
          ? recordFieldSourceOrderForContext(target, context.path)
          : undefined;
        const loweredSourceOrder = lowered.targetSourceOrder !== undefined && lowered.targetSourceOrder >= 0
          ? lowered.targetSourceOrder
          : undefined;
        return {
          ...lowered,
          targetSourceOrder: loweredSourceOrder ?? recordSourceOrder ?? (
            target.kind === "sourceGeometryProperty" || target.kind === "geometryValueProperty"
              ? executionPositionForValue(context.path, target.statementIndex)
              : target.kind === "deferredModuleExportProperty" && target.optionalUseStatementIndex !== undefined
                ? executionPositionForValue(context.path, target.optionalUseStatementIndex) : -1
          )
        };
      }
      if (lowered.kind === "binder") return lowered;
      if (lowered.kind === "forGroupOccurrence") {
        const index=foreignOccurrencePropertyIndex(lowered,context.path);
        if(!index)return undefined;
        return {
          ...lowered,
          ...index,
          targetSourceOrder: lowered.targetSourceOrder >= 0
            ? executionPositionForValue(lowered.templateOwnerPath??context.path, lowered.targetSourceOrder)
            : lowered.targetSourceOrder
        };
      }
      if (lowered.kind === "carry") {
        return {
          ...lowered,
          bindingId: lowered.bindingId,
          targetSourceOrder: lowered.targetSourceOrder !== undefined && lowered.targetSourceOrder >= 0
            ? executionPositionForValue(context.path, lowered.targetSourceOrder)
            : lowered.targetSourceOrder
        };
      }
      const sourceOrder = elementOrderById.get(lowered.elementId);
      if (sourceOrder === undefined) return undefined;
      if (useStatementIndex !== undefined && target.kind === "deferredModuleExportProperty" && !target.stagePath) {
        // Compare authored positions only within the current caller. A
        // proper child occurrence already completed its own base-branch
        // recipes by the time this invocation reads the export.
        const ownerRecipes = (transformationRecipes ?? []).filter(recipe =>
          recipe.targets.some(selector => selector.ownerId === lowered.elementId && selector.stagePath.length === 0)
        );
        const callerEdges = ownerRecipes.filter(recipe =>
          recipe.construction === "edge" &&
          recipe.runtimeInstancePath?.length === context.path.length &&
          recipe.runtimeInstancePath.every((part, index) => part === context.path[index])
        );
        if (callerEdges.length > 0) {
          const preceding = callerEdges.filter(recipe => recipe.sourceStatementIndex < useStatementIndex).at(-1) ??
            ownerRecipes.filter(recipe =>
              recipe.runtimeInstancePath?.length === context.path.length + 1 &&
              context.path.every((part, index) => part === recipe.runtimeInstancePath?.[index])
            ).at(-1);
          const stage = preceding && (collidingChildRootStage(preceding, lowered.elementId, ownerRecipes) ?? preceding.stageName);
          return { ...lowered, targetSourceOrder: sourceOrder, stagePath: [stage ?? "base"] };
        }
      }
      return { ...lowered, targetSourceOrder: sourceOrder };
    }
    if (target.kind !== "sourceGeometryProperty") return undefined;
    let cursor: InstanceContext | undefined = context;
    while (cursor) {
      if (cursor.definition.bodyStatements.some((body) => body.statementId === target.statementId)) {
        const runtime = elementForBody(moduleMaterialization, cursor.path, target.statementId);
        if (runtime) {
          const sourceOrder = elementOrderById.get(runtime.elementId);
          if (sourceOrder !== undefined) return { kind: "runtime", elementId: runtime.elementId, property: target.property, targetSourceOrder: sourceOrder };
        }
      }
      cursor = cursor.parentKey ? contextsByKey.get(cursor.parentKey) : undefined;
    }
    const documentElementId = moduleMaterialization.elementIdBySourceStatementIndex.get(target.statementIndex);
    if (!documentElementId) return undefined;
    const sourceOrder = elementOrderById.get(documentElementId);
    return sourceOrder === undefined ? undefined : { kind: "runtime", elementId: documentElementId, property: target.property, targetSourceOrder: sourceOrder };
  };
  const collectionExportSourceForTarget=(child:InstanceContext,target:Extract<ModuleGeometryPropertySourceTarget,{kind:"deferredModuleCollectionExportLength"}>)=>{
    const exported=child.definition.exports.find(candidate=>candidate.name===target.exportName&&candidate.exportedStatementId===target.exportedStatementId);
    return exported?.kind==="collection"?moduleCollectionExportSourceValueIdFor(child.definition,exported):undefined;
  };
  const collectionLengthForValueIdAt = (
    valueId: string,
    context: InstanceContext | null,
    visited: ReadonlySet<string> = new Set(),
    upperBound = false
  ): number | undefined => {
    const visitKey = `${context?.key ?? "root"}:${valueId}`;
    if (visited.has(visitKey)) return undefined;
    const nextVisited = new Set([...visited, visitKey]);
    const definitionDocument = context ? moduleRuntimeContext?.documentFor(context.definitionDocumentId) : undefined;
    const analysis = definitionDocument?.sourceLexicalNamespace.geometryArraySemanticAnalysis ?? sourceNamespace?.geometryArraySemanticAnalysis;
    const byId = analysis?.genericValuesByStatementId.get(valueId) ?? analysis?.valuesByStatementId.get(valueId);
    if (byId?.value) {
      return collectionSemanticCardinality(byId.value,target=>collectionLengthForValueIdAt(target,context,nextVisited,upperBound)??null,
        upperBound?"upper-bound":"exact")??undefined;
    }
    const parameterMatch = /^(.*):parameter:(\d+)$/.exec(valueId);
    if (parameterMatch) {
      const definitionStatementId = parameterMatch[1]!;
      const parameterIndex = Number(parameterMatch[2]);
      let owner: InstanceContext | undefined = context ?? undefined;
      while (owner) {
        if (owner.definition.statementId === definitionStatementId) {
          const binding = owner.instance.parameterBindings.find((candidate) => candidate.parameterIndex === parameterIndex);
          if (binding?.value?.kind === "collectionLiteral") return binding.value.value.members.length;
          if (binding?.value?.kind !== "collection") return undefined;
          const valueOwner = binding.state === "supplied"
            ? owner.parentKey ? contextsByKey.get(owner.parentKey) ?? null : null
            : owner;
          return collectionLengthForValueIdAt(binding.value.targetValueId, valueOwner, nextVisited,upperBound);
        }
        owner = owner.parentKey ? contextsByKey.get(owner.parentKey) : undefined;
      }
      return undefined;
    }
    const deferred = parseGeometryArrayDeferredModuleExportId(valueId);
    if (deferred) {
      const child = runtimeContextForSourceInstance(context, deferred.instanceStatementId);
      const exported = child?.definition.exports.find((candidate) => candidate.kind === "collection" && candidate.name === deferred.exportName);
      const sourceId=child&&exported?.kind==="collection"?moduleCollectionExportSourceValueIdFor(child.definition,exported):undefined;
      return child&&sourceId?collectionLengthForValueIdAt(sourceId,child,nextVisited,upperBound):undefined;
    }
    return undefined;
  };
  const collectionLengthForTargetContext = (
    target: CollectionLengthLookupTarget,
    context: InstanceContext | null
  ): number | undefined => {
    if (target.kind === "collectionValueLength") {
      return target.length ?? collectionLengthForValueIdAt(target.valueId, context,new Set(),target.selectionUpperBound===true);
    }
    if (target.kind === "collectionParameterLength") {
      if (!context) return undefined;
      const candidates = contextCandidatesFor(context).filter((candidate) =>
        candidate.definition.statementId === target.definitionStatementId &&
        (!target.definitionIdentity || candidate.definitionDocumentId === target.definitionIdentity.documentId)
      );
      const owner = candidates[0];
      const binding = owner?.instance.parameterBindings.find((candidate) => candidate.parameterIndex === target.parameterIndex);
      const valueOwner = binding?.state === "supplied" ? owner?.parentKey ? contextsByKey.get(owner.parentKey) ?? null : null : owner ?? null;
      return binding?.value?.kind === "collection"
        ? collectionLengthForValueIdAt(binding.value.targetValueId, valueOwner, new Set(),target.selectionUpperBound===true)
        : binding?.value?.kind === "collectionLiteral"
          ? binding.value.value.members.length
          : undefined;
    }
    const child = runtimeContextForSourceInstance(context, target.instanceStatementId, target.instanceIdentity?.documentId);
    const sourceId=child&&collectionExportSourceForTarget(child,target);
    return child&&sourceId?collectionLengthForValueIdAt(sourceId,child,new Set(),target.selectionUpperBound===true):undefined;
  };
  const geometryInterfaceTypeForReference = (
    reference: import("../dsl/moduleSemanticTypes").ModuleGeometryReferenceSemantic,
    context?: InstanceContext
  ): ModuleGeometryInterfaceType | undefined => {
    if (reference.expectedGeometryKind === "point") return "point";
    const target = reference.target;
    if (!target) return undefined;
    if ("expectedInterfaceType" in target && target.expectedInterfaceType) return target.expectedInterfaceType;
    if (target.kind === "geometryValue") return target.declaredInterfaceType;
    if (target.kind === "geometryValueForBinder") return target.sourceElementType;
    if (target.kind === "geometryCarry") return target.geometryKind;
    if (target.kind === "parameter") {
      return moduleGeometryInterfaceTypeOf(context?.definition.parameters.find((parameter) =>
        parameter.parameterIndex === target.parameterIndex
      )?.type) ?? undefined;
    }
    if (target.kind === "sourceGeometry") {
      if (target.category === "curve" || target.category === "arc" || target.category === "path") return "path";
      if (target.category === "point") return "point";
      return target.geometryKind;
    }
    if (target.kind === "forGroupOccurrence") {
      return target.category === "point" ? "point" : target.expectedInterfaceType ?? "path";
    }
    if (target.kind === "constructionInput") return target.interfaceType;
    if (target.kind === "recordFieldValue") {
      return target.valueType.kind === "point" || target.valueType.kind === "line" || target.valueType.kind === "path"
        ? target.valueType.kind
        : undefined;
    }
    if (target.kind === "deferredModuleExport") {
      return target.expectedInterfaceType ?? target.expectedGeometryKind;
    }
    if (reference.valueType?.kind === "line" || reference.valueType?.kind === "path") return reference.valueType.kind;
    return reference.expectedGeometryKind;
  };
  const resolvedGeometryCollectionEndpointFor = (
    target: Extract<ModuleGeometrySourceTarget, { kind: "collectionIndex" }>,
    currentPath: readonly string[],
    geometryType: ModuleGeometryInterfaceType,
    index: TypedScalarExpression,
    scopedCollectionValueId: string,
    targetSourceOrder: number
  ): ScalarExpressionResolvedGeometryTarget | undefined => {
    if (!moduleGeometryRuntime) return undefined;
    if (
      target.index.ast.kind === "numberLiteral" &&
      Number.isInteger(target.index.ast.value) &&
      target.index.ast.value >= 0 &&
      target.collectionLength !== null &&
      target.index.ast.value < target.collectionLength
    ) {
      const alias = moduleGeometryRuntime.resolveGeometryArrayAliasesForValueId?.(
        target.collectionValueId,
        currentPath
      )?.[target.index.ast.value];
      if (alias?.kind === "line") {
        const statementIndex = elementOrderById.get(alias.elementId);
        if (statementIndex !== undefined) {
          return {
            statementId: alias.elementId,
            statementIndex,
            geometryType,
            ...(alias.stagePath ? { stagePath: alias.stagePath } : {})
          };
        }
      }
    }
    if (target.index.type?.kind !== "number") return undefined;
    return {
          kind: "geometryCollectionIndex",
          statementId: scopedCollectionValueId,
          statementIndex: targetSourceOrder,
          geometryType,
          collectionValueId: scopedCollectionValueId,
          collectionLength: target.collectionLength,
          targetSourceOrder,
          index,
          ...(target.stagePath ? { stagePath: target.stagePath } : {})
        };
  };
  function resolvedOccurrenceBuiltin(
    lowered: Extract<import("../dsl/moduleGeometryRuntime").ModuleGeometryBuiltinRuntimeTarget,{kind:"forGroupOccurrence"}>,
    callerPath: readonly string[],
    stagePath?: readonly string[]
  ): ScalarExpressionResolvedGeometryTarget | undefined {
    const index = lowered.index
      ? lowerOccurrenceIndex(lowered.index, lowered.indexPath ?? callerPath, lowered.targetSourceOrder)
      : null;
    if (lowered.index && !index) return undefined;
    const targetSourceOrder = lowered.targetSourceOrder >= 0
      ? executionPositionForValue(lowered.templateOwnerPath ?? callerPath, lowered.targetSourceOrder)
      : lowered.targetSourceOrder;
    return {
      kind: "forGroupOccurrence",
      templateElementId: lowered.templateElementId,
      statementId: lowered.templateElementId,
      statementIndex: lowered.targetSourceOrder,
      targetSourceOrder,
      index: index?.expression ?? null,
      geometryType: lowered.geometryType,
      ...(lowered.pointKey ? { pointKey: lowered.pointKey } : {}),
      ...(stagePath ? { stagePath } : {})
    };
  }
  const resolvedGeometryBuiltinForContext = (
    occurrence: ResolvedGeometryOperandRequest,
    context: InstanceContext,
    expectedGeometryType?: ModuleGeometryInterfaceType
  ): ScalarExpressionResolvedGeometryTarget | undefined => {
    if (!moduleGeometryRuntime || !occurrence.reference.target) return undefined;
    const resolvedGeometryType = occurrence.endpointKey
      ? "path"
      : expectedGeometryType ?? geometryInterfaceTypeForReference(occurrence.reference, context) ?? occurrence.expectedGeometryType;
    const sourceTarget = occurrence.reference.target;
    const stagePath = "stagePath" in sourceTarget ? sourceTarget.stagePath : undefined;
    if (sourceTarget.kind === "collectionIndex") {
      const loweredIndex = lowerExpressionForRuntime(context,
        sourceTarget.index,
        (target) => resolvedBindingForContext(target, context),
        bindingsById,
        (target) => resolvedGeometryPropertyForContext(target, context),
        (target) => collectionLengthForTargetContext(target, context),
        (candidate) => resolvedGeometryBuiltinForContext(candidate, context),
        (valueId) => collectionValueIdFor(valueId, context),
        (sourceOrder) => sourceOrder >= 0 ? executionPositionForValue(context.path, sourceOrder) : sourceOrder,
        (target) => recordParameterCollectionForTargetContext(target, context)
      ).expression;
      const lowered = resolvedGeometryCollectionEndpointFor(
        sourceTarget,
        context.path,
        resolvedGeometryType,
        loweredIndex,
        collectionValueIdFor(sourceTarget.collectionValueId, context),
        executionPositionForValue(context.path, sourceTarget.targetSourceOrder)
      );
      if (!lowered) {
        if ("builtinName" in occurrence) recordUnresolvedGeometryEndpoint(occurrence, moduleGeometryEndpointOwnerFor(occurrence, context));
      }
      return lowered;
    }
    const lowered = moduleGeometryRuntime.resolveBuiltinTarget(
      sourceTarget,
      context.path,
      resolvedGeometryType
    );
    if (!lowered) {
      if ("builtinName" in occurrence) recordUnresolvedGeometryEndpoint(occurrence, moduleGeometryEndpointOwnerFor(occurrence, context));
      return undefined;
    }
    if (lowered.kind === "collectionIndex") return indexedGeometrySelectionForContext(lowered.source,context,occurrence.endpointKey ? "path" : occurrence.expectedGeometryType,lowered.projectionPointKey);
    const resolvedStagePath = stagePath ?? lowered.stagePath;
    if (lowered.kind === "geometryValue") {
      return {
        kind: "geometryValue",
        occurrence: lowered.occurrence,
        statementId: lowered.occurrence.sourceStatementId,
        statementIndex: occurrence.reference.target.kind === "geometryValue"
          ? executionPositionForValue(context.path, occurrence.reference.target.statementIndex)
          : occurrence.span.start,
        geometryType: lowered.geometryType,
        ...(lowered.pointKey ? { pointKey: lowered.pointKey } : {}),
        ...(resolvedStagePath ? { stagePath: resolvedStagePath } : {})
      };
    }
    if (lowered.kind === "forGroupOccurrence") {
      return resolvedOccurrenceBuiltin(lowered, context.path, resolvedStagePath);
    }
    if (lowered.kind === "geometryCarry") {
      return {
        kind: "geometryCarry",
        bindingId: lowered.bindingId,
        statementId: lowered.bindingId,
        statementIndex: occurrence.span.start,
        geometryType: lowered.geometryType,
        ...(lowered.pointKey ? { pointKey: lowered.pointKey } : {}),
        ...(resolvedStagePath ? { stagePath: resolvedStagePath } : {})
      };
    }
    const statementIndex = elementOrderById.get(lowered.elementId);
    return statementIndex === undefined ? undefined : {
      statementId: lowered.elementId,
      statementIndex,
      geometryType: lowered.geometryType,
      ...(lowered.pointKey ? { pointKey: lowered.pointKey } : {}),
      ...(resolvedStagePath ? { stagePath: resolvedStagePath } : {})
    };
  };
  const resolvedGeometryBuiltinForRoot = (
    occurrence: ResolvedGeometryOperandRequest
  ): ScalarExpressionResolvedGeometryTarget | undefined => {
    if (!moduleGeometryRuntime || !occurrence.reference.target) return undefined;
    const sourceTarget = occurrence.reference.target;
    const resolvedGeometryType = occurrence.endpointKey
      ? "path"
      : geometryInterfaceTypeForReference(occurrence.reference) ?? occurrence.expectedGeometryType;
    const stagePath = "stagePath" in sourceTarget ? sourceTarget.stagePath : undefined;
    if (sourceTarget.kind === "collectionIndex") {
      const loweredIndex = lowerExpressionForRuntime(null,
        sourceTarget.index,
        (target) => rootBindingForTarget(target, sourceTarget.targetSourceOrder),
        bindingsById,
        rootGeometryPropertyFor,
        rootCollectionLengthFor,
        resolvedGeometryBuiltinForRoot,
        (valueId) => collectionValueIdFor(valueId, null),
        (sourceOrder) => sourceOrder >= 0 ? executionPositionForValue([], sourceOrder) : sourceOrder
      ).expression;
      const lowered = resolvedGeometryCollectionEndpointFor(
        sourceTarget,
        [],
        resolvedGeometryType,
        loweredIndex,
        sourceTarget.collectionValueId,
        moduleSemanticAnalysis.stagedRootScalarReferenceRoles && sourceTarget.targetSourceOrder >= 0
          ? executionPositionForValue([], sourceTarget.targetSourceOrder)
          : sourceTarget.targetSourceOrder
      );
      if (!lowered) {
        if ("builtinName" in occurrence) recordUnresolvedGeometryEndpoint(occurrence, rootGeometryEndpointOwnerFor(occurrence));
      }
      return lowered;
    }
    const lowered = moduleGeometryRuntime.resolveBuiltinTarget(
      sourceTarget,
      [],
      resolvedGeometryType
    );
    if (!lowered) {
      if ("builtinName" in occurrence) recordUnresolvedGeometryEndpoint(occurrence, rootGeometryEndpointOwnerFor(occurrence));
      return undefined;
    }
    if (lowered.kind === "collectionIndex") return indexedGeometrySelectionForContext(lowered.source,null,occurrence.endpointKey ? "path" : occurrence.expectedGeometryType,lowered.projectionPointKey);
    const resolvedStagePath = stagePath ?? lowered.stagePath;
    if (lowered.kind === "geometryValue") {
      return {
        kind: "geometryValue",
        occurrence: lowered.occurrence,
        statementId: lowered.occurrence.sourceStatementId,
        statementIndex: occurrence.reference.target.kind === "geometryValue"
          ? executionPositionForValue([], occurrence.reference.target.statementIndex)
          : occurrence.span.start,
        geometryType: lowered.geometryType,
        ...(lowered.pointKey ? { pointKey: lowered.pointKey } : {}),
        ...(resolvedStagePath ? { stagePath: resolvedStagePath } : {})
      };
    }
    if (lowered.kind === "forGroupOccurrence") {
      return resolvedOccurrenceBuiltin(lowered, [], resolvedStagePath);
    }
    if (lowered.kind === "geometryCarry") {
      return {
        kind: "geometryCarry",
        bindingId: lowered.bindingId,
        statementId: lowered.bindingId,
        statementIndex: occurrence.span.start,
        geometryType: lowered.geometryType,
        ...(lowered.pointKey ? { pointKey: lowered.pointKey } : {}),
        ...(resolvedStagePath ? { stagePath: resolvedStagePath } : {})
      };
    }
    const statementIndex = elementOrderById.get(lowered.elementId);
    return statementIndex === undefined ? undefined : {
      statementId: lowered.elementId,
      statementIndex,
      geometryType: lowered.geometryType,
      ...(lowered.pointKey ? { pointKey: lowered.pointKey } : {}),
      ...(resolvedStagePath ? { stagePath: resolvedStagePath } : {})
    };
  };
  const unavailableAuthoredReadDiagnostics: DslDiagnostic[] = [];
  const reportUnavailableAuthoredReads = (
    owner: { line: number; rootStatementIndex?: number },
    result: Pick<ReturnType<typeof lowerExpression>, "unavailableAuthoredGuards" | "unavailableAuthoredProperties" | "unavailableSourceNames">
  ) => {
    const report = (spans: readonly { start: number; end: number }[], code: string, message: string) => {
      for (const span of spans) unavailableAuthoredReadDiagnostics.push({
        severity: "error", line: owner.line, column: span.start + 1, code, message,
        ...(owner.rootStatementIndex === undefined ? {} : { logicalSpan: span, statementIndex: owner.rootStatementIndex })
      });
    };
    report(result.unavailableAuthoredGuards ?? [], "module-optional-member-reference",
      "optional member access を実行可能な参照先に解決できません。");
    report(result.unavailableAuthoredProperties ?? [], "module-geometry-property-reference",
      "公開図形属性を実行可能な参照先に解決できません。");
    report(result.unavailableSourceNames ?? [], "source-name-unresolved",
      "sourceName の由来をこの Module 呼び出しで確認できません。");
  };
  const rootAuthoredReadOwner = (statementIndex: number) => ({ line: statements[statementIndex]?.line ?? 1, rootStatementIndex: statementIndex });
  // Provenance belongs to a concrete runtime scalar slot, just as its
  // initializer does. Build alias edges using the already resolved AST
  // occurrences and the same caller/default context used when lowering it.
  const sourceSteps = new Map<BindingId, ScalarSourceOriginStep>();
  const captureScalarOrigin = (
    id: BindingId, expression: ModuleScalarExpressionSemantic, ownerName: string | null, caller: InstanceContext | null
  ) => {
    const step = classifyScalarInitializer(expression.ast, ownerName, operand => {
      const reference = expression.references.find(row =>
        row.span.start === operand.span.start && row.span.end === operand.span.end);
      const target = reference?.target;
      if (!target || reference?.resolution !== "resolved") return undefined;
      if (target.kind === "deferredModuleScalarExport") return { kind: "name", name: target.exportName };
      if (target.kind !== "parameter" && target.kind !== "moduleLocal" && target.kind !== "documentBinding") return undefined;
      const binding = caller ? resolvedBindingForContext(target, caller)
        : target.kind === "documentBinding" ? bindingsById.get(target.bindingId) : undefined;
      return binding ? { kind: "alias", bindingId: binding.id } : undefined;
    });
    if (step) sourceSteps.set(id, step);
  };
  for (const context of contextsByKey.values()) {
    if (contextIsDisabled(context) || !contextIsReachable(context)) continue;
    for (const parameter of context.instance.parameterBindings) {
      const id = context.parameters.get(parameter.parameterIndex)?.id;
      if (!id) continue;
      if (parameter.state === "omitted" || parameter.value?.kind === "none") {
        sourceSteps.set(id, { kind: "anonymous" });
        continue;
      }
      if (parameter.value?.kind !== "scalar") continue;
      const caller = parameter.state !== "supplied" ? context
        : context.parentKey === null ? null : contextsByKey.get(context.parentKey);
      if (caller !== undefined) captureScalarOrigin(id, parameter.value.expression, null, caller);
    }
    for (const local of context.definition.localScalars) {
      const id = context.locals.get(local.statementId)?.id;
      if (id && local.initializer) captureScalarOrigin(id, local.initializer, local.name, context);
    }
    for (const slot of context.definition.numericConstructionInputs ?? []) {
      const id = context.locals.get(slot.statementId)?.id;
      if (id) captureScalarOrigin(id, slot.initializer, null, context);
    }
  }
  const foreignOriginLookups = new Map<BindingId, () => string | null | undefined>();
  for (const foreign of foreignSourceScalars.values()) {
    const lookup = foreign.analysis.scalarSourceName;
    if (!lookup) continue;
    for (const [localId, runtimeId] of foreign.bindingIdByLocalId) {
      foreignOriginLookups.set(runtimeId, () => lookup(localId));
    }
  }
  const runtimeScalarSourceName = createScalarSourceNameLookup(sourceSteps, bindingId => {
    const foreign = foreignOriginLookups.get(bindingId);
    return foreign ? foreign() : documentScalarSourceName?.(bindingId);
  });
  const moduleInitializers = new Map<BindingId, TypedScalarExpression>();
  const selectedRecordFieldProjections = new Map<string, Extract<ScalarProgramCollection, { kind: "recordField" }>>();
  const moduleCarryNextExpressions = new Map<BindingId, TypedScalarExpression>();
  const moduleReferences: InitializerReference[] = [];
  const rootSuppliedScalarInitializers: {
    semantic: ModuleScalarExpressionSemantic;
    statementIndex: number;
    ownerBindingId: BindingId;
  }[] = [];
  const storeModuleInitializer = (ownerBindingId: BindingId, lowered: ReturnType<typeof lowerExpression>) => {
    moduleInitializers.set(ownerBindingId, lowered.expression);
    for (const reference of lowered.references) moduleReferences.push({ ...reference, fromBindingId: ownerBindingId });
  };
  const contextOptionalGeometryParameterAbsent = (context:InstanceContext, target:{definitionStatementId:string;parameterIndex:number}) => {
    if (target.definitionStatementId !== context.definition.statementId) return false;
    const binding = context.instance.parameterBindings.find(candidate => candidate.parameterIndex === target.parameterIndex);
    return Boolean(binding && isDslOptionalValueType(binding.parameterValueType) &&
      isDslGeometryValueType(dslRequiredValueTypeOf(binding.parameterValueType)) &&
      (binding.state === "omitted" || binding.value?.kind === "none"));
  };
  const lowerForContext = (
    semantic: ModuleScalarExpressionSemantic, context: InstanceContext, ownerBindingId: BindingId,
    ownerStatementIndex = context.instance.statementIndex, useStatementIndex?: number
  ) => {
    if (contextIsDisabled(context)) return;
    const lowered = lowerExpressionForRuntime(context,
      semantic,
      (target) => resolvedBindingForContext(target, context),
      bindingsById,
      (target) => resolvedGeometryPropertyForContext(target, context, useStatementIndex),
      (target) => collectionLengthForTargetContext(target, context),
      (occurrence) => resolvedGeometryBuiltinForContext(occurrence, context),
      (valueId) => collectionValueIdFor(valueId, context),
      (sourceOrder) => sourceOrder >= 0 ? executionPositionForValue(context.path, sourceOrder) : sourceOrder,
      (target) => recordParameterCollectionForTargetContext(target, context),
      undefined,
      undefined,
      target => contextOptionalGeometryParameterAbsent(context,target),
      runtimeScalarSourceName
    );
    reportUnavailableAuthoredReads({ line: statements[ownerStatementIndex]?.line ?? 1 }, lowered);
    storeModuleInitializer(ownerBindingId, lowered);
  };

  const lowerRecordConstructorFields = (
    fields: readonly import("../dsl/moduleSemanticTypes").ModuleRecordConstructorFieldSemantic[],
    prefix: readonly RecordFieldIdentity[],
    bindingForPath: (path: readonly RecordFieldIdentity[]) => BindingId | undefined,
    context: InstanceContext
  ): void => {
    for (const field of fields) {
      const fieldPath = [...prefix, field.field];
      const value = field.valueExpression;
      if (value?.kind === "scalar") {
        const bindingId = bindingForPath(fieldPath);
        if (bindingId) lowerForContext(value.expression, context, bindingId);
      } else if (value?.kind === "record" && value.expression?.kind === "constructor") {
        lowerRecordConstructorFields(value.expression.constructor.fields, fieldPath, bindingForPath, context);
      } else if (value?.kind === "record" && (value.expression?.kind === "reference" || value.expression?.kind === "collectionIndex" || value.expression?.kind === "none")) {
        const type = dslRequiredValueTypeOf(field.expectedType);
        const analysis = sourceNamespaceForContext(context)?.recordSemanticAnalysis;
        const definition = type?.kind === "record" ? analysis?.definitionsByStatementId.get(type.identity ?? "") : null;
        if (!definition) continue;
        for (const { field: leaf, path, type: scalarType } of scalarFieldPathsFor(definition, [], analysis)) {
          const bindingId = bindingForPath([...fieldPath, ...path]);
          const projectedType = isDslOptionalValueType(field.expectedType) && scalarType.kind !== "optional"
            ? { kind: "optional" as const, valueType: scalarType } : scalarType;
          const expression = moduleRecordFieldExpressionFor(value.expression, { identity: leaf, fieldPath: path, name: "", type: projectedType });
          if (bindingId && expression) lowerForContext(expression, context, bindingId);
        }
      }
    }
  };

  for (const context of contextsByKey.values()) {
    if (contextIsDisabled(context) || !contextIsReachable(context)) continue;
    for (const parameter of context.definition.parameters) {
      const info = context.parameters.get(parameter.parameterIndex);
      const binding = context.instance.parameterBindings.find((candidate) => candidate.parameterIndex === parameter.parameterIndex);
      if (!info || !binding || binding.value?.kind !== "scalar") continue;
      if (binding.state !== "supplied") {
        lowerForContext(binding.value.expression, context, info.id);
      } else if (context.parentKey !== null) {
        // The argument is authored in the parent occurrence, but initializes
        // the receiving binding in this occurrence.
        const caller = contextsByKey.get(context.parentKey);
        if (caller) lowerForContext(binding.value.expression, caller, info.id, context.instance.statementIndex);
      } else {
        // Root lowering requires the canonical root resolvers below.
        rootSuppliedScalarInitializers.push({
          semantic: binding.value.expression,
          statementIndex: context.instance.statementIndex,
          ownerBindingId: info.id
        });
      }
    }
    for (const parameter of context.definition.parameters) {
      const binding = context.instance.parameterBindings.find((candidate) => candidate.parameterIndex === parameter.parameterIndex);
      const fields = binding?.value?.kind === "record" && binding.value.reference.constructor
        ? binding.value.reference.constructor.fields
        : [];
      if (fields.length > 0) {
        lowerRecordConstructorFields(
          fields,
          [],
          (fieldPath) => fieldPath.length === 1
            ? context.recordParameters.get(parameter.parameterIndex)?.get(fieldPath[0]!.fieldIndex)?.id
            : context.recordParameterFieldBindingsByPath.get(parameter.parameterIndex)?.get(recordFieldPathKey(fieldPath))?.id,
          context
        );
      }
    }
    for (const recordValue of context.definition.recordValues) {
      if (recordValue.value.constructor) {
        lowerRecordConstructorFields(
          recordValue.fields,
          [],
          (fieldPath) => fieldPath.length === 1
            ? context.recordValues.get(recordValue.value.statementId)?.get(fieldPath[0]!.fieldIndex)?.id
            : context.recordValueFieldBindingsByPath.get(recordValue.value.statementId)?.get(recordFieldPathKey(fieldPath))?.id,
          context
        );
      } else if (recordValue.valueExpression) {
        for (const field of recordValue.fieldExpressions) {
          const fieldPath = field.fieldPath ?? [field.field];
          const info = context.recordValueFieldBindingsByPath.get(recordValue.value.statementId)?.get(recordFieldPathKey(fieldPath));
          if (info?.id && field.expression) {
            lowerForContext(field.expression, context, info.id);
          } else if (info?.id && (recordValue.valueExpression.kind === "if" || recordValue.valueExpression.kind === "match")) {
            const analysis = sourceNamespaceForContext(context)?.recordSemanticAnalysis;
            const definition = analysis?.definitionsByStatementId.get(recordValue.value.typeIdentity ?? "");
            const leaf = definition && scalarFieldPathsFor(definition, [], analysis).find(row => recordFieldPathKey(row.path) === recordFieldPathKey(fieldPath));
            if (!leaf || !computedDefinitionForField(analysis, leaf.field)) continue;
            // Computed constructor fields do not have an authored argument
            // expression. Their initializer is the field of the existing
            // selected lazy Record producer, not a second template execution.
            const sourceValueId = recordValueCollectionIdFor(context.path, recordValue.value.statementId);
            const valueId = recordFieldCollectionValueIdFor(sourceValueId, leaf.field, fieldPath);
            const type = leaf.type;
            selectedRecordFieldProjections.set(valueId, { valueId, kind: "recordField", sourceValueId,
              field: { ...leaf.field, type, ...(fieldPath.length > 1 ? { fieldPath } : {}) },
              sourceOrder: Math.max(0, Math.floor(executionPositionForValue(context.path, recordValue.value.statementIndex))) });
            const span = recordValue.valueExpression.span;
            moduleInitializers.set(info.id, { kind: "collectionIndex", span, nameSpan: span, name: recordValue.value.name,
              collectionValueId: valueId, collectionLength: 1, targetSourceOrder: -1,
              index: { kind: "numberLiteral", span, value: 0, type: { kind: "number" } }, type });
          }
        }
      }
    }
    for (const local of context.definition.localScalars) {
      const info = context.locals.get(local.statementId);
      const body = context.definition.bodyStatements.find((candidate) => candidate.statementId === local.statementId);
      if (info && local.initializer && body && moduleBodyStatementIsReachable(context, body)) {
        lowerForContext(local.initializer, context, info.id, context.instance.statementIndex, body.statementIndex);
      }
    }
    for (const slot of context.definition.numericConstructionInputs ?? []) {
      const info = context.locals.get(slot.statementId);
      const body = context.definition.bodyStatements.find((candidate) => candidate.statementId === slot.ownerStatementId);
      if (info && body && moduleBodyStatementIsReachable(context, body)) {
        lowerForContext(slot.initializer, context, info.id);
      }
    }
    for (const carry of context.definition.immutableCarries ?? []) {
      if (!carry.type || !carry.initializer || !carry.next) continue;
      const info = context.carries.get(carry.bindingId);
      if (!info) continue;
      lowerForContext(carry.initializer, context, info.id);
      const loweredNext = lowerExpressionForRuntime(context,
        carry.next,
        (target) => resolvedBindingForContext(target, context),
        bindingsById,
        (target) => resolvedGeometryPropertyForContext(target, context),
        (target) => collectionLengthForTargetContext(target, context),
        (occurrence) => resolvedGeometryBuiltinForContext(occurrence, context),
        (valueId) => collectionValueIdFor(valueId, context),
        (sourceOrder) => sourceOrder >= 0 ? executionPositionForValue(context.path, sourceOrder) : sourceOrder,
        (target) => recordParameterCollectionForTargetContext(target, context)
      );
      moduleCarryNextExpressions.set(info.id, loweredNext.expression);
    }
  }

  const materializedPropertyBindings: MaterializedPropertyBindingSource[] = [];
  const materializedNumericBindings: MaterializedNumericBindingSource[] = [];
  const materializedTransformationNumericBindings: CompiledTransformationNumericBinding[] = [];
  const materializedTextTemplates: MaterializedTextTemplateSource[] = [];
  const materializedConditionalGroupConditions: { elementId: ElementId; expression: TypedScalarExpression }[] = [];
  const lowerModuleTextTemplate = (context: InstanceContext, body: ModuleBodyStatementSemantic, runtime: { elementId: ElementId; statement: DslStatement }) => {
    if (runtime.statement.kind !== "element" || runtime.statement.type !== "text") return;
    const attr = runtime.statement.attrs.find((candidate) => candidate.key === "text");
    if (!attr) return;
    const source = " ".repeat(attr.valueStart) + attr.value;
    const scanned = scanLabelTextTemplate(source, { start: attr.valueStart, end: attr.valueEnd });
    if (!scanned || scanned.kind === "error") return;
    // Quoted literal labels need a runtime template too. Only an actual
    // interpolation needs a corresponding analyzed hole before lowering.
    if (!scanned.concatenated && body.textTemplateHoles.length === 0 &&
        scanned.segments.some(segment => segment.kind === "hole")) return;
    const segments: TextTemplateSegment[] = [];
    const dependencies: TextTemplateDependency[] = [];
    for (const segment of scanned.segments) {
      if (segment.kind === "literal") {
        segments.push(segment);
        continue;
      }
      const site = body.textTemplateHoles.find((candidate) => candidate.contentSpan.start === segment.contentSpan.start);
      if (!site) {
        if (segment.stringOperand) return;
        segments.push({
          kind: "hole",
          holeKind: "numeric",
          span: segment.span,
          contentSpan: segment.contentSpan,
          cookedInsertOffset: segment.cookedInsertOffset,
          raw: source.slice(segment.contentSpan.start, segment.contentSpan.end)
        });
        continue;
      }
      const lowered = lowerExpressionForRuntime(context,
        site.expression,
        (target) => resolvedBindingForContext(target, context),
        bindingsById,
        (target) => resolvedGeometryPropertyForContext(target, context),
        (target) => collectionLengthForTargetContext(target, context),
        (occurrence) => resolvedGeometryBuiltinForContext(occurrence, context),
        (valueId) => collectionValueIdFor(valueId, context),
        (sourceOrder) => sourceOrder >= 0 ? executionPositionForValue(context.path, sourceOrder) : sourceOrder,
        (target) => recordParameterCollectionForTargetContext(target, context),
        undefined, undefined, undefined, runtimeScalarSourceName
      );
      if (lowered.unavailableSourceNames?.length) {
        reportUnavailableAuthoredReads({ line: runtime.statement.line }, lowered);
        return;
      }
      for (const reference of lowered.references) {
        if (reference.resolution.kind !== "resolved" || reference.resolution.binding.kind !== "typed" || !reference.span) continue;
        dependencies.push({
          holeSpan: segment.span,
          bindingId: reference.resolution.binding.id,
          name: reference.name,
          span: reference.span,
          elementId: runtime.elementId
        });
      }
      const base = { span: segment.span, contentSpan: segment.contentSpan, cookedInsertOffset: segment.cookedInsertOffset } as const;
      const loweredType = lowered.expression.type;
      if (segment.stringOperand && loweredType?.kind !== "string") return;
      if (loweredType?.kind === "string" || loweredType?.kind === "number" || loweredType?.kind === "boolean") {
        segments.push({ kind: "hole", holeKind: loweredType.kind, ...base, expression: lowered.expression });
      } else {
        segments.push({ kind: "hole", holeKind: "numeric", ...base, raw: source.slice(segment.contentSpan.start, segment.contentSpan.end) });
      }
    }
    materializedTextTemplates.push({
      elementId: runtime.elementId,
      template: {
        span: scanned.span,
        quote: scanned.quote,
        raw: scanned.raw,
        segments,
        dependencies
      }
    });
  };
  for (const context of contextsByKey.values()) {
    if (!contextIsReachable(context)) continue;
    for (const body of context.definition.bodyStatements) {
      if (body.statementKind !== "transformation" || !moduleBodyStatementIsReachable(context, body)) continue;
      const recipe = (transformationRecipes ?? []).find((candidate) =>
        (candidate.sourceStatementId === body.statementId ||
          (candidate.sourceStatementId === undefined && candidate.sourceStatementIndex === body.statementIndex)) &&
        candidate.runtimeInstancePath?.length === context.path.length &&
        candidate.runtimeInstancePath.every((part, index) => part === context.path[index])
      );
      if (!recipe) continue;
      const operationInputs = transformationNumericInputs(recipe.operation);
      for (const site of body.scalarExpressions) {
        if (!site.parameterKey) continue;
        const { references, geometryProperties, geometryBuiltinArguments } = site.expression;
        const geometryOnly = references.length === 0;
        const ast = site.expression.ast;
        const directLocalMeasurement = geometryOnly && geometryProperties.length === 0 &&
          ast.kind === "call" && ast.name === "pathDistance" && geometryBuiltinArguments.length === 3 &&
          geometryBuiltinArguments.every(({ builtinName, reference }) => builtinName === "pathDistance" &&
            reference.resolution === "resolved" && reference.target?.kind === "sourceGeometry" && reference.target.stagePath?.length);
        if (geometryOnly && !directLocalMeasurement && (
          geometryProperties.length === 0 || geometryBuiltinArguments.length > 0 ||
          geometryProperties.some(property => property.resolution !== "resolved" || !property.target)
        )) continue;
        const input = operationInputs.find((candidate) => candidate.parameterPath === site.parameterKey);
        if (!input || !isNumericExpression(input.value)) continue;
        let missingRuntimeGeometry = false;
        const lowered = lowerExpressionForRuntime(context,
          site.expression,
          (target) => resolvedBindingForContext(target, context),
          bindingsById,
          (target) => {
            const resolved = resolvedGeometryPropertyForContext(target, context);
            missingRuntimeGeometry ||= !resolved;
            return resolved;
          },
          (target) => collectionLengthForTargetContext(target, context),
          (occurrence) => {
            const resolved = resolvedGeometryBuiltinForContext(occurrence, context);
            if (!directLocalMeasurement || !resolved) return resolved;
            const sourceTarget = occurrence.reference.target;
            const origin = moduleMaterialization.originByRuntimeElementId.get(resolved.statementId);
            if (sourceTarget?.kind !== "sourceGeometry" || (resolved.kind !== undefined && resolved.kind !== "drawable") ||
                origin?.kind !== "moduleBody" || origin.sourceStatementId !== sourceTarget.statementId ||
                origin.moduleDefinitionStatementId !== context.definition.statementId ||
                origin.instancePath.length !== context.path.length ||
                origin.instancePath.some((part, index) => part !== context.path[index])) return undefined;
            return resolved;
          },
          (valueId) => collectionValueIdFor(valueId, context),
          (sourceOrder) => sourceOrder >= 0 ? executionPositionForValue(context.path, sourceOrder) : sourceOrder,
          (target) => recordParameterCollectionForTargetContext(target, context)
        );
        if (directLocalMeasurement) {
          if (!eagerDirectPathDistanceRecipeDependencies(lowered.expression)) continue;
        } else if (geometryOnly) {
          // The existing recipe planner schedules eager authored # properties
          // with concrete runtime owners. Do not introduce a typed sidecar
          // when that same canonical walker cannot prove its dependencies.
          const dependencies = geometryPropertiesIn(lowered.expression);
          if (missingRuntimeGeometry || !input.value.expression.includes("#") || dependencies.length === 0 ||
              dependencies.some(dependency => !dependency.elementId || dependency.lazy)) continue;
        }
        const binding = numericSourceForModuleValue(
          input.value,
          input.parameterKey,
          { ...site, parameterKey: input.parameterKey },
          (target) => resolvedBindingForContext(target, context),
          lowered.expression
        );
        if (binding) materializedTransformationNumericBindings.push({
          recipeId: recipe.id,
          parameterPath: site.parameterKey,
          binding
        });
      }
    }
  }
  for (const context of contextsByKey.values()) {
    if (!contextIsReachable(context)) continue;
    for (const body of context.definition.bodyStatements) {
      if (!moduleBodyStatementIsReachable(context, body)) continue;
      const runtime = bodyRuntimeEntry(context, body);
      if (!runtime || (body.statementKind !== "element" && body.statementKind !== "group")) continue;
      const element = elements.find((candidate) => candidate.id === runtime.elementId);
      if (!element) continue;
      lowerModuleTextTemplate(context, body, runtime);
      for (const site of body.scalarExpressions) {
        if (site.parameterKey === null) continue;
        const optionalOwner = optionalModuleRecordConsumerOwners.get(runtime.elementId);
        const optionalLoop = optionalOwner ? { ownerId: optionalOwner, resolveAliasField: () => undefined } : undefined;
        const loweredSiteExpression = lowerExpressionForRuntime(context,
          site.expression,
          (target) => resolvedBindingForContext(target, context),
          bindingsById,
          (target) => resolvedGeometryPropertyForContext(target, context),
          (target) => collectionLengthForTargetContext(target, context),
          (occurrence) => resolvedGeometryBuiltinForContext(occurrence, context),
          (valueId) => collectionValueIdFor(valueId, context),
          (sourceOrder) => sourceOrder >= 0 ? executionPositionForValue(context.path, sourceOrder) : sourceOrder,
          (target) => recordParameterCollectionForTargetContext(target, context),
          undefined, undefined, undefined, runtimeScalarSourceName, optionalLoop
        );
        if (loweredSiteExpression.unavailableSourceNames?.length) {
          reportUnavailableAuthoredReads({ line: runtime.statement.line }, loweredSiteExpression);
          continue;
        }
        if (element.type === "conditionalGroup" && site.parameterKey === "condition") {
          materializedConditionalGroupConditions.push({ elementId: runtime.elementId, expression: loweredSiteExpression.expression });
        }
        const property = propertySourceFor(element, site.parameterKey, site.expression, loweredSiteExpression.expression);
        if (property) {
          materializedPropertyBindings.push({ elementId: runtime.elementId, parameterKey: site.parameterKey, source: property });
        }
        const numeric = numericSourceForModuleSite(
          element,
          site,
          (target) => resolvedBindingForContext(target, context),
          loweredSiteExpression.expression
        );
        if (numeric) {
          const inherited = loweredSiteExpression.references.flatMap(reference => {
            const span = reference.span;
            if (!span || !site.expression.localArgumentOccurrences?.has(span.start) ||
                reference.resolution.kind !== "resolved") return [];
            return [{
              bindingId: reference.resolution.binding.id, name: reference.name,
              span, nameSpan: span, physicalNameSpan: null, expressionStart: null, expressionEnd: null,
              site: { scopeId: "module-runtime", statementIndex: body.statementIndex }
            }];
          });
          const binding = inherited.length ? {
            ...numeric, references: [...numeric.references, ...inherited].sort((a, b) => a.span.start - b.span.start)
          } : numeric;
          materializedNumericBindings.push({ elementId: runtime.elementId, binding });
        }
      }
      // A geometry parameter can carry a coordinate anchor. When that alias
      // is consumed by a body element, keep its x/y expressions on the same
      // numeric binding path as a source-level coordinate() argument.
      if (moduleGeometryRuntime) {
        for (const referenceSite of body.geometryReferences) {
          if (!referenceSite.parameterKey || referenceSite.reference.coordinate) continue;
          const coordinate = moduleGeometryRuntime.coordinateForReference(referenceSite.reference, context.path);
          if (!coordinate) continue;
          for (const [axis, expression] of [["x", coordinate.x], ["y", coordinate.y]] as const) {
            if (!expression) continue;
            const numeric = numericSourceForModuleSite(
              element,
              { parameterKey: `${referenceSite.parameterKey}:${axis}`, span: expression.ast.span, expression },
              (target) => resolvedBindingForContext(target, context)
            );
            if (numeric) materializedNumericBindings.push({ elementId: runtime.elementId, binding: numeric });
          }
        }
      }
    }
  }

  const unresolvedForeignRecordDefaults = new Set<BindingId>();
  const recordDefaultDiagnostics: DslDiagnostic[] = [];
  for (const slot of documentRecordDefaultAnalysis?.foreignRecordDefaultSlots ?? []) {
    const found = importedRecordDefaults.get(slot.defaultKey);
    if (!found) {
      unresolvedForeignRecordDefaults.add(slot.bindingId);
      recordDefaultDiagnostics.push({
        severity: "error",
        code: "record-default-definition-unavailable",
        line: statements[slot.statementIndex]?.line ?? 1,
        column: 1,
        message: "record field default の定義元の型付き初期化式を取得できません。"
      });
      continue;
    }
    const { foreign, definition } = found;
    const owner = slot.receiverBindings
      ? { ...foreign, bindingIdByLocalId: new Map([...foreign.bindingIdByLocalId, ...slot.receiverBindings]) }
      : foreign;
    moduleInitializers.set(slot.bindingId, remapTypedExpressionBindingIds(definition.initializer, owner.bindingIdByLocalId));
    for (const reference of definition.references) moduleReferences.push({
      ...reference,
      fromBindingId: slot.bindingId,
      span: null, // An imported definition is not an authored caller occurrence.
      resolution: remapForeignResolution(reference.resolution, owner.bindingIdByLocalId)
    });
  }

  for (const [context, slots] of computedSlotsByContext) {
    if (contextIsDisabled(context) || !contextIsReachable(context)) continue;
    for (const slot of slots) {
      const imported = importedRecordDefaults.get(slot.templateId);
      const template = imported?.definition ?? documentRecordDefaultAnalysis?.recordDefaults?.get(slot.templateId);
      if (!template) {
        unresolvedForeignRecordDefaults.add(slot.bindingId);
        recordDefaultDiagnostics.push({
          severity: "error", code: "record-computed-definition-unavailable",
          line: statements[context.instance.statementIndex]?.line ?? 1, column: 1,
          message: "計算フィールドの定義元の型付き初期化式を取得できません。"
        });
        continue;
      }
      const bindingIds = new Map(imported?.foreign.bindingIdByLocalId ?? []);
      if (!imported) for (const reference of template.references) {
        if (reference.resolution.kind === "resolved") {
          const id = reference.resolution.binding.id;
          bindingIds.set(id, id);
        }
      }
      for (const [symbolic, actual] of slot.receiverBindings) bindingIds.set(symbolic, actual);
      moduleInitializers.set(slot.bindingId, remapTypedExpressionBindingIds(template.initializer, bindingIds));
      for (const reference of template.references) moduleReferences.push({
        ...reference, fromBindingId: slot.bindingId, span: null,
        resolution: remapForeignResolution(reference.resolution, bindingIds)
      });
    }
  }

  const initializers = new Map<BindingId, TypedScalarExpression>();
  for (const foreign of foreignSourceScalars.values()) {
    for (const statement of foreign.program.statements) {
      const bindingId = foreign.bindingIdByLocalId.get(statement.bindingId);
      if (bindingId) initializers.set(bindingId, remapTypedExpressionBindingIds(statement.declaration.initializer, foreign.bindingIdByLocalId));
    }
  }
  // Forwarded root-authored indexed operands may be lowered during Module
  // initializer construction, before the later root program pass.
  function rootGeometryPropertyFor(target: ModuleGeometryPropertySourceTarget): ModuleGeometryPropertyRuntimeTarget | undefined {
    if (target.kind === "geometryCarry") {
      return {
        kind: "carry",
        bindingId: target.bindingId,
        property: target.property,
        ...(target.pointKey ? { pointKey: target.pointKey } : {}),
        targetSourceOrder: executionPositionForValue([], target.statementIndex)
      };
    }
    if (!moduleGeometryRuntime) return undefined;
    const lowered = moduleGeometryRuntime.resolvePropertyTarget(
      target,
      [],
      new Map(elements.map((element) => [element.id, element]))
    );
    if (!lowered || lowered.kind === "expression") return lowered;
    if(lowered.kind==="collectionIndex")return indexedPropertyForContext(lowered,null);
    if (lowered.kind === "value") {
      const recordSourceOrder = target.kind === "recordField"
        ? recordFieldSourceOrderForContext(target, [])
        : undefined;
      const loweredSourceOrder = lowered.targetSourceOrder !== undefined && lowered.targetSourceOrder >= 0
        ? lowered.targetSourceOrder
        : undefined;
      return {
        ...lowered,
        targetSourceOrder: loweredSourceOrder ?? recordSourceOrder ?? (
          target.kind === "sourceGeometryProperty" || target.kind === "geometryValueProperty"
            ? executionPositionForValue([], target.statementIndex)
            : target.kind === "deferredModuleExportProperty" && target.optionalUseStatementIndex !== undefined
              ? executionPositionForValue([], target.optionalUseStatementIndex) : -1
        )
      };
    }
    if (lowered.kind === "binder") return lowered;
    if (lowered.kind === "forGroupOccurrence") {
      const index=foreignOccurrencePropertyIndex(lowered,[]);
      if(!index)return undefined;
      const exportedIdentity = target.kind === "deferredModuleExportProperty" ? target.exportedIdentity : undefined;
      if (target.kind === "deferredModuleExportProperty" && exportedIdentity && moduleRuntimeContext &&
          target.instanceIdentity?.documentId === moduleRuntimeContext.rootDocumentId &&
          exportedIdentity.documentId !== moduleRuntimeContext.rootDocumentId) {
        const origin = moduleMaterialization.originByRuntimeElementId.get(lowered.templateElementId);
        const caller = moduleRuntimeContext.instanceFor(target.instanceIdentity);
        const callee = caller?.callee?.definitionIdentity;
        if (caller && caller.callerModuleDefinitionStatementId === null && callee?.documentId === exportedIdentity.documentId &&
            origin?.kind === "moduleBody" && origin.sourceDocumentId === callee.documentId &&
            origin.moduleDefinitionIdentity?.documentId === callee.documentId &&
            origin.moduleDefinitionIdentity.localIdentity === callee.localIdentity) {
          const published = moduleRuntimeContext.definitionFor(callee)?.exports.find(entry =>
            entry.kind === "geometry" && entry.name === target.exportName);
          if (published?.kind !== "geometry" || published.exportedIdentity?.documentId !== exportedIdentity.documentId ||
              published.exportedIdentity.localIdentity !== exportedIdentity.localIdentity) return undefined;
          const callerPath = moduleRuntimeContext.runtimePathForInstance([], caller);
          const runtimePath = origin.runtimeInstancePath;
          if (callerPath.length !== runtimePath?.length ||
              callerPath.some((part, index) => part !== runtimePath[index])) return undefined;
          // Lowering supplies a definition-local template statement index.
          // For the already resolved caller/template use its materialized event
          // position, not a lookup into the root's unrelated authored indices.
          const order = elementOrderById.get(lowered.templateElementId);
          return order === undefined ? undefined : { ...lowered, ...index, targetSourceOrder: order };
        }
      }
      return {
        ...lowered,
        ...index,
        targetSourceOrder: lowered.targetSourceOrder >= 0
          ? executionPositionForValue(lowered.templateOwnerPath??[], lowered.targetSourceOrder)
          : lowered.targetSourceOrder
      };
    }
    if (lowered.kind === "carry") return lowered;
    const sourceOrder = elementOrderById.get(lowered.elementId);
    return sourceOrder === undefined ? undefined : { ...lowered, targetSourceOrder: sourceOrder };
  }
  function rootCollectionLengthFor(target: CollectionLengthLookupTarget): number | undefined {
    return collectionLengthForTargetContext(target,null);
  }
  const rootInputForStatement = (statementIndex: number): RootNumericInputSlotTargets | undefined =>
    numericConstructionInputs?.occurrenceTargetsForStatement(statementIndex, order=>executionPositionForValue([],order));

  function rootBindingForTarget(target: ModuleScalarSourceTarget, statementIndex: number): Binding | undefined {
    if (target.kind === "valueForBinder") {
      const scopeId = baseScopeIndex.scopeOfStatement.get(target.statementIndex) ?? baseScopeIndex.rootScopeId;
      return {
        id: target.binderId, kind: "typed", name: target.name, nameSpan: null,
        statementIndex: target.statementIndex, effectiveScopeId: scopeId, visibility: { kind: "typed", scopeId },
        mutability: "readonly", declaredType: target.sourceElementType, rank: Number.MAX_SAFE_INTEGER,
        resolutionMode: "preResolvedOnly"
      };
    }
    if (target.kind === "documentBinding") return bindingsById.get(runtimeBindingIdForDocumentTarget(target));
    if(target.kind==="moduleLocal"&&target.carryBindingId){
      const binding=bindingsById.get(target.carryBindingId);
      if(binding?.statementIndex!==target.statementIndex||
        moduleRuntimeContext&&(target.identity?.documentId!==rootDocumentId||target.identity?.localIdentity!==target.statementId))return undefined;
      return binding;
    }
    if (target.kind === "recordField") {
      const record = target.record;
      if (record.kind === "recordValue" && record.identity && record.identity.documentId !== rootDocumentId) {
        const foreignId = foreignRecordFieldBindingIdFor(record, target.fieldPath ?? [target.field]);
        return foreignId ? bindingsById.get(foreignId) : undefined;
      }
      const bindingId = record.kind === "recordValueForBinder"
        ? moduleRecordCollectionBinderFieldIdForPath([], record.binderId, target.fieldPath ?? [target.field])
        : record.kind === "recordCollectionIndex"
          ? recordFieldBindingIdForTarget(record, target.field, null, target.fieldPath)
        : record.kind === "deferredModuleRecordExport" && sourceNamespace
        ? moduleRecordExportFieldBindingIdFor({
            moduleSemanticAnalysis,
            sourceNamespace,
            instanceStatementId: record.instanceStatementId,
            instanceIdentity: record.instanceIdentity,
            exportName: record.exportName,
            exportedStatementId: record.exportedStatementId,
            field: target.field,
            fieldPath: target.fieldPath,
            moduleRuntimeContext
          })
                : record.kind === "recordValue"
          ? (() => {
              // The Module-aware document pass may have supplied an external
              // backing map for an ordinary record alias. Reuse that existing
              // catalog resolver here when rematerializing the root program;
              // this runtime layer must not resolve Module exports itself.
              const analysis = sourceNamespace?.recordSemanticAnalysis;
              const value = analysis?.valuesByStatementId.get(record.statementId);
              const definition = value?.typeIdentity
                ? analysis?.definitionsByStatementId.get(value.typeIdentity)
                : undefined;
              const fieldPath = target.fieldPath ?? [target.field];
              const pathKey = recordFieldPathKey(fieldPath);
              const leafIdentity = fieldPath.at(-1);
              if (leafIdentity?.recordStatementId !== target.field.recordStatementId || leafIdentity.fieldIndex !== target.field.fieldIndex) return undefined;
              const pathBinding = rootRecordPlan?.fieldBindingIdsByAccessPathByValueStatementId.get(record.statementId)?.get(pathKey);
              if (pathBinding) return pathBinding;
              // A nested leaf's ordinal is local to its own Record. Resolve
              // the full nominal access path before asking the existing
              // catalog for the frame-local alias binding.
              const leaf = fieldPath.at(-1);
              const field = definition && leaf?.recordStatementId === target.field.recordStatementId &&
                  leaf.fieldIndex === target.field.fieldIndex
                ? scalarRecordFieldPaths(analysis, definition).find(candidate => recordFieldPathKey(candidate.path) === pathKey)
                : undefined;
              const names = field?.path.map(part => {
                const owner = analysis?.definitionsByStatementId.get(part.recordStatementId);
                return owner && readableRecordFields(owner).find(candidate => candidate.fieldIndex === part.fieldIndex)?.name;
              });
              const sourceResolution = value && names?.length && names.every(name => name !== undefined)
                ? documentBindingAnalysis?.catalog.sourceNamespaceBindingResolver?.(
                    `${value.name}.${names.join(".")}`,
                    statementIndex,
                    baseScopeIndex.scopeOfStatement.get(statementIndex) ?? baseScopeIndex.rootScopeId
                  )
                : undefined;
              return sourceResolution?.kind === "resolved"
                ? sourceResolution.bindingId
                : (fieldPath.length > 1
                  ? rootRecordPlan?.fieldBindingIdsByAccessPathByValueStatementId.get(record.statementId)?.get(pathKey)
                  : rootRecordPlan?.fieldBindingIdsByValueStatementId.get(record.statementId)?.get(target.field.fieldIndex))
                  ?? recordScalarBindingIdForPath(record.statementId, fieldPath);
            })()
          : undefined;
      return bindingId ? bindingsById.get(bindingId) : undefined;
    }
    if (target.kind === "deferredModuleScalarExport") {
      const context = moduleRuntimeContext
        ? runtimeContextForSourceInstance(null, target.instanceStatementId, target.instanceIdentity?.documentId)
        : undefined;
      const instance = context?.instance ?? moduleSemanticAnalysis.instancesByStatementId.get(target.instanceStatementId);
      const definition = context?.definition ?? (instance?.callee
        ? moduleSemanticAnalysis.definitionsByStatementId.get(instance.callee.definitionStatementId)
        : undefined);
      const exported=definition?.exports.find(item=>item.kind==="scalar"&&item.name===target.exportName&&item.exportedStatementId===target.exportedStatementId);
      const identity=definition&&exported?.kind==="scalar"?moduleScalarExportBindingIdentityFor(context?.path??[target.instanceStatementId],definition,exported):null;
      return identity?bindingsById.get(identity.bindingId):undefined;
    }
    if (target.kind === "iteration") return documentIterationBindingForTarget(target);
    return undefined;
  }

  for (const { semantic, statementIndex, ownerBindingId } of rootSuppliedScalarInitializers) {
    const lowered = lowerExpressionForRuntime(null,
      semantic,
      target => rootBindingForTarget(target, statementIndex),
      bindingsById,
      rootGeometryPropertyFor,
      rootCollectionLengthFor,
      resolvedGeometryBuiltinForRoot,
      valueId => collectionValueIdFor(valueId, null),
      sourceOrder => sourceOrder >= 0 ? executionPositionForValue([], sourceOrder) : sourceOrder,
      target => recordParameterCollectionForTargetContext(target, null),
      rootInputForStatement(statementIndex)
    );
    reportUnavailableAuthoredReads(rootAuthoredReadOwner(statementIndex), lowered);
    storeModuleInitializer(ownerBindingId, lowered);
  }

  const statementIndexByIdentity = new Map(
    [...stableStatementIdByIndex].map(([statementIndex, statementId]) => [statementId, statementIndex] as const)
  );
  // Collection lowering runs after numeric lowering. Omit the unused named
  // Record carrier only for the exact reads that proved a live frame slot.
  const projectedRootIterationAliasReads = new WeakMap<
    ModuleScalarExpressionSemantic, import("../dsl/moduleSemanticTypes").ModuleRecordFieldSourceTarget
  >();
  const optionalIterationAliasFieldFor = (
    target: import("../dsl/moduleSemanticTypes").ModuleRecordFieldSourceTarget,
    ownerId: ElementId,
    useStatementIndex: number
  ): Binding | undefined => {
    const record = target.record;
    const fieldPath = target.fieldPath ?? [target.field];
    if (record.kind !== "recordValue" || fieldPath.length !== 1 || target.collectionIndex !== undefined ||
        (record.identity && record.identity.documentId !== rootDocumentId)) return undefined;
    const alias = sourceNamespace?.recordSemanticAnalysis?.valuesByStatementId.get(record.statementId);
    const reference = alias?.reference;
    if (!alias || alias.statementIndex !== record.statementIndex || alias.statementIndex >= useStatementIndex ||
        alias.valueExpression !== null || alias.constructor !== null || !reference || reference.iterationStatementId !== ownerId) return undefined;

    // The alias declaration already carries the canonical lexical binder
    // identity. Match it to the consumer's own direct, root iteration scope;
    // never follow another record alias or look up the initializer spelling.
    const scopeId = baseScopeIndex.scopeOfStatement.get(useStatementIndex);
    const scope = scopeId ? baseScopeIndex.scopes.get(scopeId) : undefined;
    const slot = scopeId ? baseScopeIndex.forGroupIterationSlots.get(scopeId) : undefined;
    if (!scope || scope.kind !== "forGroup" || scope.parentId !== baseScopeIndex.rootScopeId ||
        baseScopeIndex.scopeOfStatement.get(alias.statementIndex) !== scopeId ||
        !slot || stableStatementIdByIndex.get(slot.statementIndex) !== ownerId) return undefined;
    const declared = alias.declaredValueType;
    const source = reference.valueType;
    const nominalId = record.typeIdentity;
    if (alias.typeIdentity !== nominalId || reference.targetTypeIdentity !== nominalId ||
        !isDslOptionalValueType(declared) || declared.valueType.kind !== "record" || declared.valueType.identity !== nominalId ||
        !isDslOptionalValueType(source) || source.valueType.kind !== "record" || source.valueType.identity !== nominalId ||
        target.field.recordStatementId !== nominalId) return undefined;
    const binding = bindingsById.get(moduleRecordCollectionBinderFieldIdForPath([], `binding:iteration:${ownerId}`, fieldPath));
    const slotType = binding?.declaredType;
    if (binding?.resolutionMode !== "preResolvedOnly" ||
        !isDslOptionalValueType(slotType) || slotType.valueType.kind !== "number") return undefined;
    return binding;
  };
  const rootOptionalTextHolesByStatementIndex = new Map<number, readonly LoweredRootOptionalTextHole[]>();
  for (const [statementId, sites] of moduleSemanticAnalysis.rootOptionalTextHolesByStatementId ?? []) {
    const statementIndex = statementIndexByIdentity.get(statementId);
    if (statementIndex === undefined) continue;
    const loweredSites = sites.flatMap(site => {
      if (moduleRuntimeContext && !site.publicReferenceName && !site.indexedRecordField &&
          !directOptionalRecordTextExpression(site.expression)) return [];
      const lowered = lowerExpressionForRuntime(null,site.expression,
        target => rootBindingForTarget(target, statementIndex), bindingsById,
        rootGeometryPropertyFor, rootCollectionLengthFor, resolvedGeometryBuiltinForRoot,
        valueId => collectionValueIdFor(valueId, null),
        order => order >= 0 ? executionPositionForValue([], order) : order,
        undefined, undefined, undefined, undefined, runtimeScalarSourceName);
      return !lowered.expression.type || lowered.unavailableSourceNames?.length || lowered.unavailableAuthoredGuards?.length || lowered.unavailableAuthoredProperties?.length
        ? [] : [{ span: site.span, contentSpan: site.contentSpan, expression: lowered.expression, references: lowered.references }];
    });
    if (loweredSites.length) rootOptionalTextHolesByStatementIndex.set(statementIndex, loweredSites);
  }
  for (const [statementId, sites] of moduleSemanticAnalysis.rootElementScalarExpressionsByStatementId) {
    const statementIndex = statementIndexByIdentity.get(statementId);
    if (statementIndex === undefined) continue;
    const elementId = reconciledContainers.elementIdByStatementIndex.get(statementIndex);
    if (!elementId) continue;
    const element = elements.find((candidate) => candidate.id === elementId);
    if (!element) continue;
    for (const site of sites) {
      const statement = statements[statementIndex];
      const conditionMeasurement = element.type === "conditionalGroup" && site.parameterKey === "condition" &&
        site.expression.geometryBuiltinArguments.length > 0;
      const constructionMeasurement = statement?.kind === "element" &&
        ["point", "line", "path", "curve", "arc"].includes(statement.category) &&
        site.expression.geometryBuiltinArguments.length > 0;
      const mixedModuleProperty = site.expression.geometryProperties.some(property =>
        property.target?.kind === "deferredModuleExportProperty");
      // Qualified point collection identities are materialized here, not by
      // the preliminary root scalar pass or a synthetic drawable identity.
      const indexedExportedPoint = site.expression.geometryProperties.some(({ target }) =>
        target?.kind === "geometryCollectionIndexProperty" &&
        target.elementInterfaceType === "point" && parseGeometryArrayDeferredModuleExportId(target.collectionValueId) !== null);
      const existingOverlay = indexedExportedPoint || constructionMeasurement || conditionMeasurement || site.expression.optionalMembers?.length ||
        site.expression.geometryProperties.some(property => property.authoredModuleMember || property.authoredOrdinaryMember) ||
        site.expression.references.some(reference => reference.authoredMember || reference.optionalGeometryMatch || reference.collectionValueId !== undefined || reference.target?.kind === "recordField") ||
        site.expression.geometryProperties.some(property => property.target?.kind === "recordField");
      if (!site.parameterKey || (!mixedModuleProperty && !existingOverlay)) continue;
      const optionalIterationOwnerId = element.parentGroupId;
      const lowered = lowerExpressionForRuntime(null,
        site.expression,
        (target) => rootBindingForTarget(target, statementIndex),
        bindingsById,
        rootGeometryPropertyFor,
        rootCollectionLengthFor,
        resolvedGeometryBuiltinForRoot,
        (valueId) => collectionValueIdFor(valueId, null),
        (sourceOrder) => sourceOrder >= 0 ? executionPositionForValue([], sourceOrder) : sourceOrder,
        target => recordParameterCollectionForTargetContext(target,null),
        rootInputForStatement(statementIndex),
        undefined, undefined, undefined,
        optionalIterationOwnerId ? {
          ownerId: optionalIterationOwnerId,
          resolveAliasField: target => {
            const binding = optionalIterationAliasFieldFor(target, optionalIterationOwnerId, statementIndex);
            if (binding) projectedRootIterationAliasReads.set(site.expression, target);
            return binding;
          }
        } : undefined
      );
      reportUnavailableAuthoredReads(rootAuthoredReadOwner(statementIndex), lowered);
      if (conditionMeasurement) {
        if (lowered.expression.type?.kind === "boolean") materializedConditionalGroupConditions.push({ elementId, expression: lowered.expression });
        continue;
      }
      // Preserve ordinary drawable lowering unless the canonical document
      // input proof and the Module property must be composed in one tree.
      if (!existingOverlay && (!lowered.hasRootNumericInputSlot || lowered.expression.type?.kind !== "number")) continue;
      const numeric = numericSourceForModuleSite(
        element,
        lowered.hasRootNumericInputSlot ? { ...site, expression: { ...site.expression, type: lowered.expression.type } } : site,
        (target, _name, spanStart) => {
          // Numeric input slots in ordinary Source are owned by the
          // document catalog. The semantic slot and exact reflected read
          // must agree with the binding used by the runtime expression.
          if(target.kind==="moduleLocal"&&lowered.hasRootNumericInputSlot){
            const property=site.expression.geometryProperties.find(row=>row.span.start===spanStart&&
              row.target?.kind==="constructionInputScalarSlot"&&row.target.statementId===target.statementId&&row.resolution==="resolved");
            if(property?.target?.kind==="constructionInputScalarSlot"){
              const slot=rootInputForStatement(statementIndex)?.unindexed(property.geometryName,property.property,spanStart);
              const id=numericConstructionInputBindingIdFor(property.target.ownerStatementId,property.target.parameterKey);
              if(slot?.bindingId===id)return bindingsById.get(id);
            }
          }
          return rootBindingForTarget(target, statementIndex);
        },
        lowered.expression
      );
      if (numeric) materializedNumericBindings.push({
        elementId,
        binding: lowered.hasRootNumericInputSlot ? { ...numeric, hasTypedNumericInputSlot: true } : numeric
      });
    }
  }

  const moduleCollectionValues = buildModuleCollectionValues();
  const existingCollectionIds = new Set(moduleCollectionValues.map(value => value.valueId));
  const appendFieldProjection = (projection: Extract<ScalarProgramCollection, { kind: "recordField" }>) => {
    if (existingCollectionIds.has(projection.valueId)) return;
    existingCollectionIds.add(projection.valueId);
    moduleCollectionValues.push(projection);
  };
  for (const projection of selectedRecordFieldProjections.values()) appendFieldProjection(projection);
  for (const value of moduleCollectionValues) if (value.kind === "recordMap") {
    for (const projection of recordMapGuardFieldProjections(value)) appendFieldProjection(projection);
  }

  const lazyGeometryValuePrograms = new Map<string, GeometryValueProgramNode>();
  const authoredMapSourceIds=new Map<string,string>();
  const geometryMapProjectionIds=new Set<string>();
  function lowerCollectionScalar(
    expression: ModuleScalarExpressionSemantic,
    context: InstanceContext | undefined,
    captures:ReadonlyMap<BindingId,BindingId>=new Map()
  ): TypedScalarExpression { return context
    ? lowerExpressionForRuntime(context,
        expression,
        (target) => resolvedBindingForContext(target, context),
        bindingsById,
        (target) => resolvedGeometryPropertyForContext(target, context),
        (target) => collectionLengthForTargetContext(target, context),
        (occurrence) => resolvedGeometryBuiltinForContext(occurrence, context),
        (valueId) => collectionValueIdFor(valueId, context),
        (sourceOrder) => sourceOrder >= 0 ? executionPositionForValue(context.path, sourceOrder) : sourceOrder,
        (target) => recordParameterCollectionForTargetContext(target, context),undefined,captures
      ).expression
    : lowerExpressionForRuntime(null,
        expression,
        (target) => rootBindingForTarget(target, expression.ast.span.start),
        bindingsById,
        rootGeometryPropertyFor,
        rootCollectionLengthFor,
        resolvedGeometryBuiltinForRoot,
        (valueId) => collectionValueIdFor(valueId, null),
        (sourceOrder) => sourceOrder >= 0 ? executionPositionForValue([], sourceOrder) : sourceOrder,undefined,undefined,captures
      ).expression
  }

  const lowerCollectionNode = (
    node: RuntimeGeometryCollectionNode,
    captures: ReadonlyMap<BindingId, BindingId> = new Map()
  ): GeometryInputCollectionNode | null => {
    if (node.kind === "none") return { kind: "none" };
    if (node.kind === "carryReference") return {
      kind: "carryReference",
      collectionValueId: node.collectionValueId,
      geometryType: node.geometryType
    };
    if (node.kind === "leaf") {
      const targets = node.aliases.map((alias) => {
        const lowered = geometryInputTargetForAlias(alias);
        if (!lowered) return null;
        const target = lowerGeometryInputTarget(lowered);
        return target && target.kind !== "collectionIndex" && target.kind !== "collectionValue"
          ? target
          : null;
      });
      return targets.every((target) => target !== null)
        ? { kind: "leaf", targets: targets as Exclude<GeometryInputTarget, { kind: "collectionIndex" } | { kind: "collectionValue" }>[] }
        : null;
    }
    if (node.kind === "geometryValueMap") {
      if(node.authoredSourceStatementId)authoredMapSourceIds.set(geometryValueOccurrenceKey({sourceStatementId:node.sourceStatementId,instancePath:node.instancePath}),node.authoredSourceStatementId);
      const context = node.instancePath.length > 0
        ? contextsByKey.get(pathKey(node.instancePath))
        : undefined;
      const authoredId = node.authoredSourceStatementId ?? node.sourceStatementId;
      const branchPath = node.authoredSourceStatementId ? node.sourceStatementId.slice(authoredId.length + ":map".length) : "";
      geometryMapProjectionIds.add(collectionValueIdFor(authoredId,context??null)+branchPath);
      const programValue: import("../dsl/moduleSemanticTypes").ModuleGeometryValueSemantic = {
        statementId: node.sourceStatementId,
        statementIndex: node.executionPosition,
        name: node.sourceStatementId,
        declaredInterfaceType: node.declaredInterfaceType,
        ownerModuleDefinitionStatementId: context?.definition.statementId ?? null,
        ownerModuleDefinitionStatementIndex: context?.definition.statementIndex ?? null,
        exported: false,
        initializer: null,
        construction: null,
        valueExpression: node.body,
        backingTarget: null
      };
      const executionPosition = executionPositionForValue(node.instancePath, node.executionPosition);
      const program = lowerGeometryValueExpression(programValue, node.body, context, executionPosition, captures);
      if (!program) return null;
      return {
        kind: "geometryValueMap",
        source: {
          kind: node.scalarSource ? "scalar" : "value",
          valueId: node.scalarSource && context
            ? valueForRangeSourceId(moduleCollectionBinderIdFor(context.path, node.binderId))
            : collectionValueIdFor(node.sourceValueId, context ?? null)
        },
        sourceStatementId: node.sourceStatementId,
        instancePath: node.instancePath,
        binderId: node.scalarSource && context ? moduleCollectionBinderIdFor(context.path, node.binderId) : node.binderId,
        geometryType: node.geometryType,
        declaredInterfaceType: node.declaredInterfaceType,
        program,
        executionPosition
      };
    }
    if (node.kind === "if") {
      const sourceContext = node.sourcePath.length > 0 ? contextsByKey.get(pathKey(node.sourcePath)) : undefined;
      const thenBranch = lowerCollectionNode(node.thenBranch, captures);
      const elseBranch = lowerCollectionNode(node.elseBranch, captures);
      return thenBranch && elseBranch
        ? {
            kind: "if",
            condition: lowerCollectionScalar(node.condition, sourceContext, captures),
            sourceOrder: executionPositionForValue(node.sourcePath, node.sourceOrder),
            thenBranch,
            elseBranch
          }
        : null;
    }
    if (node.kind === "coalesce") {
      const leftBranch = lowerCollectionNode(node.leftBranch, captures);
      const rightBranch = lowerCollectionNode(node.rightBranch, captures);
      return leftBranch && rightBranch
        ? { kind: "coalesce", leftBranch, rightBranch }
        : null;
    }
    const sourceContext = node.sourcePath.length > 0 ? contextsByKey.get(pathKey(node.sourcePath)) : undefined;
    const lowerScrutinee = lowerCollectionScalar(node.scrutinee, sourceContext, captures);
    const binderType = optionalCollectionMatchBinderType(lowerScrutinee);
    const arms = node.arms.map((arm) => {
      const binderId = arm.binderId && binderType?.kind === "scalar"
        ? sourceContext ? moduleCollectionBinderIdFor(sourceContext.path, arm.binderId) : arm.binderId : undefined;
      const armCaptures = binderId && arm.binderId ? new Map([...captures, [arm.binderId, binderId]]) : captures;
      const value = lowerCollectionNode(arm.value, armCaptures);
      return value ? { label: arm.label, ...(binderId ? { binderId } : {}), value } : null;
    });
    return arms.every((arm) => arm !== null)
      ? {
          kind: "match",
          matchValueId: `${collectionValueIdFor(node.sourceStatementId, sourceContext ?? null)}${node.branchPath}`,
          scrutinee: remapTypedExpressionCollectionValueIds(
            optionalCollectionMatchPresenceProjection(lowerScrutinee),
            (id) => collectionValueIdFor(id, sourceContext ?? null)
          ),
          sourceOrder: executionPositionForValue(node.sourcePath, node.sourceOrder),
          arms: arms as { label: string; binderId?: string; value: GeometryInputCollectionNode }[]
        }
      : null;
  };

  const lowerGeometryValueCollection = (valueId: string, path: readonly string[]) => {
    const source = moduleGeometryRuntime?.resolveGeometryArrayCollectionForValueId?.(valueId, path);
    const value = source ? lowerCollectionNode(source) : null;
    return value ? {
      kind: "collectionValue" as const,
      collectionValueId: collectionValueIdFor(valueId,contextsByKey.get(pathKey(path))??null),
      // The source reference has already passed lexical order checking.
      // Collection selectors and selected members carry their own event order.
      targetSourceOrder: -1,
      value
    } : undefined;
  };

  const collectionHasScalarRange = (node: GeometryInputCollectionNode | null): boolean => {
    if (!node) return false;
    if (node.kind === "geometryValueMap") return node.source.kind === "scalar" ||
      node.source.kind === "node" && collectionHasScalarRange(node.source.node);
    if (node.kind === "if") return collectionHasScalarRange(node.thenBranch) || collectionHasScalarRange(node.elseBranch);
    if (node.kind === "match") return node.arms.some(arm => collectionHasScalarRange(arm.value));
    if (node.kind === "coalesce") return collectionHasScalarRange(node.leftBranch) || collectionHasScalarRange(node.rightBranch);
    return false;
  };

  const geometryCollectionInputOrder = (
    value: GeometryInputCollectionNode | null,
    path: readonly string[],
    authoredOrder: number
  ) => {
    if (authoredOrder < 0) return authoredOrder;
    const order = executionPositionForValue(path, authoredOrder);
    // A source-only range before the first executable event shares the
    // parent's clamped time zero. Preserve its proven lexical precedence.
    return path.length === 0 && order === 0 && !eventOrderByStatementIndex.has(authoredOrder) &&
      collectionHasScalarRange(value) ? -0.5 : order;
  };

  const lowerGeometryInputTarget = (
    source: RuntimeGeometryInputTarget,
    captures:ReadonlyMap<BindingId,BindingId> = new Map()
  ): GeometryInputTarget | null => {
    if (source.kind === "geometryValueMapPending") {
      const loweredSource = geometryInputTargetForAlias(source.source);
      if (!loweredSource || loweredSource.kind === "geometryValueMapPending" || loweredSource.kind === "geometryValueMap") return null;
      return {
        kind: "geometryValueMap",
        occurrence: source.occurrence,
        binderId: source.binderId,
        geometryType: source.geometryType,
        ...(source.pointKey ? { pointKey: source.pointKey } : {}),
        source: loweredSource,
        program: {
          kind: "reference",
          target: {
            kind: "geometryValueForBinder",
            binderId: "pending-geometry-map-binder",
            statementId: source.occurrence.sourceStatementId,
            statementIndex: source.executionPosition,
            geometryType: source.declaredInterfaceType
          }
        },
        executionPosition: source.executionPosition,
        declaredInterfaceType: source.declaredInterfaceType
      };
    }
    if (source.kind === "collectionValue") {
      const currentPath = source.currentPath ?? [];
      const ownerPath=source.ownerPath??currentPath;
      const value = lowerCollectionNode(source.value);
      if (!value) return null;
      return {
        kind: "collectionValue",
        collectionValueId: collectionValueIdFor(source.collectionValueId,contextsByKey.get(pathKey(ownerPath))??null),
        targetSourceOrder: geometryCollectionInputOrder(value, currentPath, source.targetSourceOrder),
        value
      };
    }
    if (source.kind === "forGroupOccurrenceSource") {
      const currentPath = source.currentPath ?? [];
      const targetSourceOrder = source.targetSourceOrder < 0 ? source.targetSourceOrder : elementOrderById.get(source.templateElementId);
      if(targetSourceOrder===undefined)return null;
      const lowered = source.index
        ? lowerOccurrenceIndex(source.index,currentPath,source.targetSourceOrder,captures)
        : undefined;
      if(source.index&&!lowered)return null;
      const loweredIndex=lowered?.expression??null;
      return {
        kind: "forGroupOccurrence",
        templateElementId: source.templateElementId,
        geometryType: source.geometryType,
        // This is the single authored-to-execution boundary. The exact
        // template is already materialized; its producer event is authoritative
        // even when the consuming input belongs to the document root.
        targetSourceOrder,
        index: loweredIndex,
        ...(source.pointKey ? { pointKey: source.pointKey } : {}),
        ...(source.stagePath ? { stagePath: source.stagePath } : {})
      };
    }
    if (source.kind !== "collectionIndex" || !("target" in source)) return source;
    const selector=collectionIndexPointSelector(source.target);
    if(!selector)return null;
    const currentPath = source.currentPath ?? [];
    const context = contextsByKey.get(pathKey(currentPath));
    const loweredIndex = context
      ? lowerExpressionForRuntime(context,
          source.target.index,
          (target) => resolvedBindingForContext(target, context),
          bindingsById,
          (target) => resolvedGeometryPropertyForContext(target, context),
          (target) => collectionLengthForTargetContext(target, context),
          (occurrence) => resolvedGeometryBuiltinForContext(occurrence, context),
          (valueId) => collectionValueIdFor(valueId, context),
          (sourceOrder) => sourceOrder >= 0 ? executionPositionForValue(context.path, sourceOrder) : sourceOrder,
          (target) => recordParameterCollectionForTargetContext(target, context),undefined,captures
        )
      : lowerExpressionForRuntime(null,
          source.target.index,
          (target) => rootBindingForTarget(target, source.target.targetSourceOrder),
          bindingsById,
          rootGeometryPropertyFor,
          rootCollectionLengthFor,
          resolvedGeometryBuiltinForRoot,
          (valueId) => collectionValueIdFor(valueId, null),
          (sourceOrder) => sourceOrder >= 0 ? executionPositionForValue([], sourceOrder) : sourceOrder,
          (target) => recordParameterCollectionForTargetContext(target, null),undefined,captures
        );
    const members = source.members.flatMap((member) => {
      const lowered = geometryInputTargetForAlias(member);
      if (!lowered) return [];
      const target = lowerGeometryInputTarget(lowered);
      return target ? [target] : [];
    });
    if (members.length !== source.members.length) return null;
    const value = source.value ? lowerCollectionNode(source.value) : null;
    if (source.value && !value) return null;
    return {
      kind: "collectionIndex",
      ...selector,
      collectionValueId: collectionValueIdFor(source.target.collectionValueId, context ?? null),
      collectionLength: source.target.collectionLength ?? (source.value || members.length === 0 ? null : members.length),
      targetSourceOrder: geometryCollectionInputOrder(value, context?.path ?? [], source.target.targetSourceOrder),
      index: loweredIndex.expression,
      members: source.value ? [] : members,
      ...(value ? { value } : {})
    };
  };

  const geometryValueProgramTargetForInput = (
    source: RuntimeGeometryInputTarget,
    context: InstanceContext | undefined,
    executionPosition: number,
    geometryType: ModuleGeometryInterfaceType,
    captures:ReadonlyMap<BindingId,BindingId> = new Map()
  ): GeometryValueProgramTarget | undefined => {
    if (source.kind === "geometryValueMapPending") {
      if (!isModuleGeometryInterfaceAssignable(source.geometryType, geometryType)) return undefined;
      return {
        kind: "geometryValue",
        occurrence: source.occurrence,
        statementId: source.occurrence.sourceStatementId,
        statementIndex: executionPosition,
        geometryType: source.geometryType,
        ...(source.pointKey ? { pointKey: source.pointKey } : {}),
        ...(source.stagePath ? { stagePath: source.stagePath } : {})
      };
    }
    const lowered = lowerGeometryInputTarget(source,captures);
    if (!lowered) return undefined;
    if (lowered.kind === "collectionIndex") {
      return { kind: "geometryInputTarget", target: lowered, geometryType };
    }
    if (lowered.kind === "drawable") {
      const statementIndex = elementOrderById.get(lowered.elementId);
      return statementIndex === undefined ? undefined : {
        statementId: lowered.elementId,
        statementIndex,
        geometryType: lowered.geometryType,
        ...(lowered.pointKey ? { pointKey: lowered.pointKey } : {}),
        ...(lowered.stagePath ? { stagePath: lowered.stagePath } : {})
      };
    }
    if (lowered.kind === "geometryValue" || lowered.kind === "geometryValueMap") {
      return {
        kind: "geometryValue",
        occurrence: lowered.occurrence,
        statementId: lowered.occurrence.sourceStatementId,
        statementIndex: executionPosition,
        geometryType: lowered.geometryType,
        ...(lowered.pointKey ? { pointKey: lowered.pointKey } : {}),
        ...(lowered.stagePath ? { stagePath: lowered.stagePath } : {})
      };
    }
    if (lowered.kind === "geometryCarry") {
      return {
        kind: "geometryCarry",
        bindingId: lowered.bindingId,
        statementId: lowered.bindingId,
        statementIndex: executionPosition,
        geometryType: lowered.geometryType,
        ...(lowered.pointKey ? { pointKey: lowered.pointKey } : {}),
        ...(lowered.stagePath ? { stagePath: lowered.stagePath } : {})
      };
    }
    if (lowered.kind === "forGroupOccurrence") {
      return {
        kind: "forGroupOccurrence",
        templateElementId: lowered.templateElementId,
        statementId: lowered.templateElementId,
        statementIndex: lowered.targetSourceOrder,
        targetSourceOrder: lowered.targetSourceOrder,
        index: lowered.index,
        geometryType: lowered.geometryType,
        ...(lowered.pointKey ? { pointKey: lowered.pointKey } : {}),
        ...(lowered.stagePath ? { stagePath: lowered.stagePath } : {})
      };
    }
    return undefined;
  };

  for (const slot of documentRecordDefaultAnalysis?.deferredRecordFieldProjections ?? []) {
    const source = moduleSemanticAnalysis.rootRecordValuesByStatementId.get(slot.recordValueStatementId)?.valueExpression;
    const identity = slot.fieldPath.at(-1);
    const semantic = source && identity ? moduleRecordFieldExpressionFor(source, {
      identity, name: slot.fieldName, type: slot.type, fieldPath: slot.fieldPath
    }) : null;
    if (!semantic) {
      unresolvedForeignRecordDefaults.add(slot.bindingId);
      recordDefaultDiagnostics.push({
        severity: "error", code: slot.selectedOperand?"record-field-projection-unavailable":"record-default-definition-unavailable",
        line: statements[slot.statementIndex]?.line ?? 1, column: 1,
        message: slot.selectedOperand?"選択したRecordのフィールドを取得できません。":"record field default を含む値のフィールドを取得できません。"
      });
      continue;
    }
    const lowered = lowerExpressionForRuntime(null,
      semantic,
      target => rootBindingForTarget(target, slot.statementIndex),
      bindingsById,
      rootGeometryPropertyFor,
      rootCollectionLengthFor,
      resolvedGeometryBuiltinForRoot,
      valueId => collectionValueIdFor(valueId, null),
      sourceOrder => sourceOrder >= 0 ? executionPositionForValue([], sourceOrder) : sourceOrder,
      target => recordParameterCollectionForTargetContext(target, null)
    );
    moduleInitializers.set(slot.bindingId, lowered.expression);
    moduleReferences.push(...lowered.references.map(reference => ({
      ...reference, fromBindingId: slot.bindingId, span: null
    })));
  }
  const documentReferences = (documentBindingAnalysis?.initializerReferences ?? []).map((reference) => remapDocumentReference(reference, bindingsById));
  // A compiled aggregate document may already include module-runtime references.
  // Preview lowers those bindings again for its ephemeral synthetic instances;
  // keep the fresh lowering for any binding it owns rather than adding duplicate
  // occurrence indexes to the rebuilt graph.
  const moduleReferenceBindingIds = new Set(moduleReferences.map((reference) => reference.fromBindingId));
  const combinedReferences = [
    ...documentReferences.filter((reference) => !moduleReferenceBindingIds.has(reference.fromBindingId)),
    ...foreignReferences,
    ...moduleReferences
  ];
  const combinedAnalysis = analyzeBindings({
    catalog: combinedCatalog,
    initializerReferences: combinedReferences,
    unavailableBindingIds: new Set([
      ...disabledBindingIds,
      ...unresolvedForeignRecordDefaults,
      // A source record field without a frame projection remains unavailable
      // after Module rematerialization; keep that eligibility boundary.
      ...unavailableIterationRecordFields,
      ...baseCatalog.bindings
        .filter((binding) => binding.kind === "typed" && binding.id.startsWith("value-for-binder:"))
        .map((binding) => binding.id)
    ])
  });
  const sourceOrderByStatementIndex = new Map(eventOrderByStatementIndex);
  let nextSourceOrder = events.length;
  for (let statementIndex = statements.length - 1; statementIndex >= 0; statementIndex -= 1) {
    const exactOrder = sourceOrderByStatementIndex.get(statementIndex);
    if (exactOrder !== undefined) nextSourceOrder = exactOrder;
    else sourceOrderByStatementIndex.set(statementIndex, nextSourceOrder);
  }
  const rootValueExecutionPositionForStatementIndex=(statementIndex:number,useStatementIndex:number)=>{
    const valueOrder=executionPositionForValue([],statementIndex);
    const useOrder=sourceOrderByStatementIndex.get(useStatementIndex);
    // Source-only values and integer ordered consumers share different clocks.
    return statementIndex>=useStatementIndex&&useOrder!==undefined?Math.max(valueOrder,useOrder):valueOrder;
  };
  // Root carry slots are intentionally absent from the ordinary scalar
  // declaration program. Their exact authored initializer/next site still
  // needs the same executable public geometry resolution before the carry
  // plan is assembled. Keep phase values separate from ordinary declarations.
  const loweredRootCarryScalarInitializers=new Map<BindingId,TypedScalarExpression>();
  for(const [bindingId,initializer] of rootCarryScalarInitializers??[]){
    const binding=bindingsById.get(bindingId);
    if(!binding)continue;
    const statementIndex=binding.statementIndex;
    const sites=[
      ...moduleSemanticAnalysis.rootCarryInitializerScalarExpressionsByStatementIndex?.get(statementIndex)??[],
      ...[moduleSemanticAnalysis.rootNonDeclarationScalarExpressionsByStatementIndex?.get(statementIndex)].filter(site=>!!site)
    ];
    const matching=sites.filter(site=>site.span.start===initializer.span.start&&site.span.end===initializer.span.end);
    if(matching.length!==1)continue;
    const semantic=matching[0]!.expression;
    if(!semantic.geometryProperties.some(property=>property.target?.kind==="deferredModuleExportProperty")&&
      !semantic.geometryBuiltinArguments.some(argument=>argument.reference.target?.kind==="deferredModuleExport"))continue;
    const lowered=lowerExpressionForRuntime(null,semantic,target=>rootBindingForTarget(target,statementIndex),bindingsById,
      rootGeometryPropertyFor,rootCollectionLengthFor,resolvedGeometryBuiltinForRoot,
      valueId=>collectionValueIdFor(valueId,null),
      sourceOrder=>sourceOrder>=0?executionPositionForValue([],sourceOrder):sourceOrder,
      target=>recordParameterCollectionForTargetContext(target,null),rootInputForStatement(statementIndex),undefined,undefined,runtimeScalarSourceName);
    reportUnavailableAuthoredReads(rootAuthoredReadOwner(statementIndex),lowered);
    const projected=projectPublicScalarOperands(initializer,lowered.expression,semantic,
      order=>rootValueExecutionPositionForStatementIndex(order,statementIndex));
    if(!projected){
      unavailableAuthoredReadDiagnostics.push({severity:"error",line:statements[statementIndex]?.line??1,
        column:initializer.span.start+1,code:"module-geometry-property-reference",
        message:"carry の公開図形参照を実行可能な型付き式に解決できません。",logicalSpan:initializer.span,statementIndex});
      continue;
    }
    loweredRootCarryScalarInitializers.set(bindingId,projected);
  }
  for (const [bindingId, initializer, statementIndex] of documentBindingAnalysis
    ? (documentBindingAnalysis as BindingAnalysis).catalog.bindings
      .filter((binding) => binding.kind === "typed")
      .map((binding) => [binding.id, documentScalarProgram?.statements.find((statement) => statement.bindingId === binding.id)?.declaration.initializer
        ?? documentRecordDefaultAnalysis?.typedInitializerByBindingId.get(binding.id), binding.statementIndex] as const)
    : []) {
    if (initializer) {
      const statementId = stableStatementIdByIndex.get(statementIndex);
      const semanticSite = statementId && (isRootNumericConstructionInputBinding(bindingId)
        ? moduleSemanticAnalysis.rootElementScalarExpressionsByStatementId.get(statementId)?.find(site =>
            site.span.start === initializer.span.start && site.span.end === initializer.span.end &&
            site.expression.geometryProperties.some(property => property.target?.kind === "deferredModuleExportProperty"))
        : moduleSemanticAnalysis.rootScalarExpressionsByStatementId.get(statementId));
      if (
        semanticSite &&
        !typedExpressionContainsImmutableCarryCollection(initializer) &&
        !typedExpressionContainsImmutableCarryProperty(initializer, statementIndex, sourceNamespace) &&
        !typedExpressionContainsImmutableCarryBinding(initializer)
      ) {
        const lowered = lowerExpressionForRuntime(null,
          semanticSite.expression,
          (target) => rootBindingForTarget(target, statementIndex),
          bindingsById,
          rootGeometryPropertyFor,
          rootCollectionLengthFor,
          resolvedGeometryBuiltinForRoot,
          (valueId) => collectionValueIdFor(valueId, null),
          (sourceOrder) => sourceOrder >= 0 ? executionPositionForValue([], sourceOrder) : sourceOrder,
          (target) => recordParameterCollectionForTargetContext(target, null),
          rootInputForStatement(statementIndex), undefined, undefined, runtimeScalarSourceName
        );
        reportUnavailableAuthoredReads(rootAuthoredReadOwner(statementIndex), lowered);
        initializers.set(bindingId, lowered.expression);
      } else {
        // A provisional front-end check must never become an executable
        // fallback if this route cannot replace it with a canonical target.
        if (semanticSite) reportUnavailableAuthoredReads(rootAuthoredReadOwner(statementIndex), {
          unavailableAuthoredGuards: (semanticSite.expression.optionalMembers ?? []).filter(guard => guard.authoredOperator).map(guard => guard.span),
          unavailableAuthoredProperties: semanticSite.expression.geometryProperties.filter(property => property.authoredModuleMember).map(property => property.span)
        });
        initializers.set(bindingId, remapTypedExpressionCollectionValueIds(
          remapTypedExpressionSourceOrders(initializer, (sourceOrder) => sourceOrder >= 0 ? executionPositionForValue([], sourceOrder) : sourceOrder),
          (valueId) => collectionValueIdFor(valueId, null)
        ));
      }
    }
  }
  for (const [bindingId, initializer] of moduleInitializers) initializers.set(bindingId, initializer);

  const geometryValueProgramEntries: GeometryValueProgramEntry[] = [];
  const geometryCarryOperandPrograms = new Map<string, GeometryValueProgramNode>();
  const geometryCarryPointCollectionTargets = new Map<string, ScalarExpressionResolvedGeometryTarget>();

  const scalarMatchAliasReference = (reference:import("../dsl/moduleSemanticTypes").ModuleGeometryReferenceSemantic,captures:ReadonlyMap<BindingId,BindingId>,seen=new Set<string>()):typeof reference => {
    const target=reference.target;
    if(target?.kind!=="geometryValueForBinder"||captures.has(target.binderId)||!target.matchSource||seen.has(target.binderId))return reference;
    seen.add(target.binderId);
    const source=scalarMatchAliasReference(target.matchSource,captures,seen);
    if(!source.target)return reference;
    return {...source,target:{...source.target,...(target.pointKey?{pointKey:target.pointKey}:{}),...(target.stagePath?{stagePath:target.stagePath}:{})}};
  };
  const lowerGeometryValueScalar = (semantic: ModuleScalarExpressionSemantic, context?: InstanceContext, captures: ReadonlyMap<BindingId, BindingId> = new Map()) => {
    const scalarGeometryAliases = new Map<BindingId,ScalarExpressionResolvedGeometryTarget>();
    for(const occurrence of [...semantic.geometryProperties,...semantic.geometryBuiltinArguments.map(arg=>arg.reference)]){
      const target=occurrence.target;
      if(target?.kind!=="geometryValueForBinder"||captures.has(target.binderId)||!target.matchSource)continue;
      const source=scalarMatchAliasReference(target.matchSource,captures);
      const request:ResolvedGeometryOperandRequest={kind:"geometryMatch",reference:source,expectedGeometryType:target.sourceElementType,span:source.span};
      const lowered=context?resolvedGeometryBuiltinForContext(request,context):resolvedGeometryBuiltinForRoot(request);
      if(lowered)scalarGeometryAliases.set(target.binderId,lowered);
    }
    appendGeometryRecordFieldProjection?.(semantic, context ?? null);
    // The immutable constructor already owns the exact semantic input
    // reference. Join that receipt to the same private document slot used
    // by ordinary numeric construction readers; do not redo name lookup.
    const rootInputs:RootNumericInputSlotTargets={
      unindexed(_name,_property,spanStart){
        const rows=semantic.geometryProperties.filter(row=>row.span.start===spanStart&&row.resolution==="resolved"&&
          row.target?.kind==="constructionInputScalarSlot");
        const target=rows.length===1?rows[0]!.target:null;
        if(target?.kind!=="constructionInputScalarSlot")return null;
        const bindingId=numericConstructionInputBindingIdFor(target.ownerStatementId,target.parameterKey);
        if(!bindingsById.has(bindingId))return null;
        return {kind:"documentBinding",bindingId,statementId:target.ownerStatementId,statementIndex:target.statementIndex};
      },
      indexed:()=>null
    };
    const lowered = context
      ? lowerExpressionForRuntime(context,
          semantic,
          (target) => resolvedBindingForContext(target, context),
          bindingsById,
          (target) => resolvedGeometryPropertyForContext(target, context),
          (target) => collectionLengthForTargetContext(target, context),
          (occurrence) => resolvedGeometryBuiltinForContext(occurrence, context),
          (valueId) => collectionValueIdFor(valueId, context),
          (sourceOrder) => sourceOrder >= 0 ? runtimeEventPositionForValue(context.path, sourceOrder) : sourceOrder,
          (target) => recordParameterCollectionForTargetContext(target, context), undefined, captures,
          target=>contextOptionalGeometryParameterAbsent(context,target),undefined,undefined,scalarGeometryAliases
        )
      : lowerExpressionForRuntime(null,
          semantic,
          (target, name, statementIndex) => rootBindingForTarget(target, statementIndex),
          bindingsById,
          rootGeometryPropertyFor,
          rootCollectionLengthFor,
          resolvedGeometryBuiltinForRoot,
          (valueId) => collectionValueIdFor(valueId, null),
          (sourceOrder) => sourceOrder >= 0 ? runtimeEventPositionForValue([], sourceOrder) : sourceOrder,
          undefined,rootInputs,captures,undefined,undefined,undefined,scalarGeometryAliases
        );
    return lowered.expression;
  };

  // A published occurrence's selector belongs to its provider instance.
  // Reuse the same typed index lowering as an ordinary geometry input;
  // retain the geometry value program's source/execution position domain.
  const geometryValueProgramOccurrenceTarget = (
    lowered: Extract<NonNullable<ReturnType<ModuleGeometryRuntimeCompilation["resolveBuiltinTarget"]>>, { kind: "forGroupOccurrence" }>,
    context: InstanceContext | undefined,
    resolvedStagePath: readonly string[] | undefined,
    captures: ReadonlyMap<BindingId, BindingId>
  ): GeometryValueProgramTarget | undefined => {
    const callerPath = context?.path ?? [];
    const index = lowered.index
      ? lowerOccurrenceIndex(lowered.index, lowered.indexPath ?? callerPath, lowered.targetSourceOrder, captures)
      : undefined;
    if (lowered.index && !index) return undefined;
    return {
      kind: "forGroupOccurrence",
      templateElementId: lowered.templateElementId,
      statementId: lowered.templateElementId,
      statementIndex: lowered.targetSourceOrder,
      targetSourceOrder: lowered.targetSourceOrder >= 0
        ? executionPositionForValue(lowered.templateOwnerPath ?? callerPath, lowered.targetSourceOrder)
        : lowered.targetSourceOrder,
      index: index?.expression ?? null,
      geometryType: lowered.geometryType,
      ...(lowered.pointKey ? { pointKey: lowered.pointKey } : {}),
      ...(resolvedStagePath ? { stagePath: resolvedStagePath } : {})
    };
  };

  const lowerLoopMemberGeometryTarget=(
    target:Extract<ModuleGeometrySourceTarget,{kind:"loopMemberGeometry"}>,context:InstanceContext|undefined,
    captures:ReadonlyMap<BindingId,BindingId>
  ):Extract<ScalarExpressionResolvedGeometryTarget,{kind:"loopMemberGeometry"}>|undefined=>{
    const runtime=loopMemberRuntimeForContext(target.source,context??null);
    if(!runtime)return undefined;
    const index=target.index?lowerGeometryValueScalar(target.index,context,captures):null;
    if(target.index&&index?.type?.kind!=="number")return undefined;
    return {kind:"loopMemberGeometry",source:target.source,runtime,index,
      statementId:target.source.binderOwnerStatementId,statementIndex:target.source.binderStatementIndex,
      geometryType:target.interfaceType};
  };
  const lowerGeometryValuePoint = (
    reference: import("../dsl/moduleSemanticTypes").ModuleGeometryReferenceSemantic,
    context: InstanceContext | undefined,
    executionPosition: number,
    captures: ReadonlyMap<BindingId, BindingId> = new Map()
  ): GeometryValueProgramPoint | undefined => {
    if (reference.coordinate?.x && reference.coordinate.y) {
      return {
        kind: "coordinate",
        x: lowerGeometryValueScalar(reference.coordinate.x, context, captures),
        y: lowerGeometryValueScalar(reference.coordinate.y, context, captures)
      };
    }
    if (reference.target?.kind === "geometryValueForBinder") {
      const alias=scalarMatchAliasReference(reference,captures);
      if(alias!==reference)return lowerGeometryValuePoint(alias,context,executionPosition,captures);
      const binderId = captures.get(reference.target.binderId) ?? geometryBinderIdForContext(reference.target, context);
      if (!binderId) return undefined;
      return {
        kind: "target",
        target: {
          kind: "geometryValueForBinder",
          binderId,
          statementId: reference.target.statementId,
          statementIndex: executionPosition,
          geometryType: reference.target.pointKey ? "point" : reference.target.sourceElementType,
          ...(reference.target.pointKey ? {pointKey:reference.target.pointKey} : {}),
          ...(reference.target.stagePath ? { stagePath: reference.target.stagePath } : {})
        }
      };
    }
    if(reference.target?.kind==="loopMemberGeometry"){
      const target=lowerLoopMemberGeometryTarget(reference.target,context,captures);
      return target?{kind:"target",target}:undefined;
    }
    if (!reference.target || !moduleGeometryRuntime) return undefined;
    const path = context?.path ?? [];
    if (reference.target.kind === "collectionIndex") {
      const indexed = moduleGeometryRuntime.resolveGeometryCollectionIndexPoint(reference.target, path) ??
        (reference.target.collectionValueId.startsWith("carry-collection:")
          ? { kind: "collectionIndex" as const, target: reference.target, members: [], currentPath: path }
          : null);
      if (!indexed) return undefined;
      if ("mode" in indexed) return lowerGeometryValueAnchor(indexed, executionPosition);
      const target = geometryValueProgramTargetForInput(indexed, context, executionPosition, "point",captures);
      return target ? { kind: "target", target } : undefined;
    }
    const stagePath = "stagePath" in reference.target ? reference.target.stagePath : undefined;
    if (reference.target.kind === "recordFieldValue") {
      const input = moduleGeometryRuntime.resolveInputTarget?.(reference.target, path);
      const selected = input ? geometryValueProgramTargetForInput(input, context, executionPosition, "point",captures) : null;
      if (selected) return { kind: "target", target: selected };
    }
    const lowered = moduleGeometryRuntime.resolveBuiltinTarget(reference.target, path, "point");
    if (!lowered) {
      // A tuple passed as a point has no drawable target. Its operands
      // still belong to the occurrence where the tuple was authored.
      if (reference.resolution !== "resolved" && reference.resolution !== "deferred") return undefined;
      if (stagePath?.length && (stagePath.length !== 1 || stagePath[0] !== "final")) return undefined;
      const inherited = moduleGeometryRuntime.coordinateAliasForReference?.(reference, path);
      if (inherited) {
        const caller = inherited.path.length ? contextsByKey.get(pathKey(inherited.path)) : undefined;
        if ((inherited.path.length && !caller) || !inherited.coordinate.x || !inherited.coordinate.y) return undefined;
        return {
          kind: "coordinate",
          x: lowerGeometryValueScalar(inherited.coordinate.x, caller),
          y: lowerGeometryValueScalar(inherited.coordinate.y, caller)
        };
      }
      return undefined;
    }
    if (lowered.kind === "collectionIndex") {
      const selected = geometryValueProgramTargetForInput({...lowered.source,currentPath:path}, context, executionPosition, "point", captures);
      return selected ? {kind:"target",target:selected} : undefined;
    }
    const resolvedStagePath = stagePath ?? lowered.stagePath;
    if (lowered.kind === "geometryValue") {
      return {
        kind: "target",
        target: {
          kind: "geometryValue",
          occurrence: lowered.occurrence,
          statementId: lowered.occurrence.sourceStatementId,
          statementIndex: reference.target.kind === "geometryValue"
            ? executionPositionForValue(path, reference.target.statementIndex)
            : executionPosition,
          geometryType: lowered.geometryType,
          ...(lowered.pointKey ? { pointKey: lowered.pointKey } : {}),
          ...(resolvedStagePath ? { stagePath: resolvedStagePath } : {})
        }
      };
    }
    if (lowered.kind === "forGroupOccurrence") {
      const selected = geometryValueProgramOccurrenceTarget(lowered, context, resolvedStagePath, captures);
      return selected ? { kind: "target", target: selected } : undefined;
    }
    if (lowered.kind === "geometryCarry") {
      return {
        kind: "target",
        target: {
          kind: "geometryCarry",
          bindingId: lowered.bindingId,
          statementId: lowered.bindingId,
          statementIndex: executionPosition,
          geometryType: lowered.geometryType,
          ...(lowered.pointKey ? { pointKey: lowered.pointKey } : {}),
          ...(resolvedStagePath ? { stagePath: resolvedStagePath } : {})
        }
      };
    }
    const targetSourceOrder = elementOrderById.get(lowered.elementId);
    if (targetSourceOrder === undefined) return undefined;
    return {
      kind: "target",
      target: {
        statementId: lowered.elementId,
        statementIndex: targetSourceOrder,
        geometryType: lowered.geometryType,
        ...(lowered.pointKey ? { pointKey: lowered.pointKey } : {}),
        ...(resolvedStagePath ? { stagePath: resolvedStagePath } : {})
      }
    };
  };

  const lowerGeometryValuePath = (
    reference: import("../dsl/moduleSemanticTypes").ModuleGeometryReferenceSemantic,
    context: InstanceContext | undefined,
    executionPosition: number,
    captures: ReadonlyMap<BindingId, BindingId> = new Map()
  ): GeometryValueProgramPath | undefined => {
    const target = reference.target;
    const declaredInterfaceType = geometryInterfaceTypeForReference(reference, context) ?? reference.expectedGeometryKind;
    if (reference.target?.kind === "geometryValueForBinder") {
      const alias=scalarMatchAliasReference(reference,captures);
      if(alias!==reference)return lowerGeometryValuePath(alias,context,executionPosition,captures);
      const binderId = captures.get(reference.target.binderId) ?? geometryBinderIdForContext(reference.target, context);
      if (!binderId) return undefined;
      return {
        kind: "target",
        target: {
          kind: "geometryValueForBinder",
          binderId,
          statementId: reference.target.statementId,
          statementIndex: executionPosition,
          geometryType: reference.target.pointKey ? "point" : reference.target.sourceElementType,
          ...(reference.target.pointKey ? {pointKey:reference.target.pointKey} : {}),
          ...(reference.target.stagePath ? { stagePath: reference.target.stagePath } : {})
        }
      };
    }
    if(target?.kind==="loopMemberGeometry"){
      const lowered=lowerLoopMemberGeometryTarget(target,context,captures);
      return lowered?{kind:"target",target:lowered}:undefined;
    }
    if (!target || !moduleGeometryRuntime) return undefined;
    const path = context?.path ?? [];
    if (target.kind === "collectionIndex") {
      const indexed = moduleGeometryRuntime.resolveGeometryCollectionIndexLine(target, path) ??
        (target.collectionValueId.startsWith("carry-collection:")
          ? { kind: "collectionIndex" as const, target, members: [], currentPath: path }
          : null);
      if (!indexed) return undefined;
      const indexedProgramTarget = geometryValueProgramTargetForInput(indexed, context, executionPosition, declaredInterfaceType,captures);
      return indexedProgramTarget ? { kind: "target", target: indexedProgramTarget } : undefined;
    }
    const stagePath = "stagePath" in target ? target.stagePath : undefined;
    if (target.kind === "recordFieldValue") {
      const input = moduleGeometryRuntime.resolveInputTarget?.(target, path);
      const selected = input ? geometryValueProgramTargetForInput(input, context, executionPosition, declaredInterfaceType,captures) : null;
      if (selected) return { kind: "target", target: selected };
    }
    const lowered = moduleGeometryRuntime.resolveBuiltinTarget(target, path, declaredInterfaceType);
    if (!lowered) return undefined;
    if (lowered.kind === "collectionIndex") {
      const selected = geometryValueProgramTargetForInput({...lowered.source,currentPath:path}, context, executionPosition, declaredInterfaceType, captures);
      return selected ? {kind:"target",target:selected} : undefined;
    }
    const resolvedStagePath = stagePath ?? lowered.stagePath;
    if (lowered.kind === "geometryValue") {
      return {
        kind: "target",
        target: {
          kind: "geometryValue",
          occurrence: lowered.occurrence,
          statementId: lowered.occurrence.sourceStatementId,
          statementIndex: target.kind === "geometryValue"
            ? executionPositionForValue(path, target.statementIndex)
            : executionPosition,
          geometryType: lowered.geometryType,
          ...(resolvedStagePath ? { stagePath: resolvedStagePath } : {})
        }
      };
    }
    if (lowered.kind === "forGroupOccurrence") {
      const selected = geometryValueProgramOccurrenceTarget(lowered, context, resolvedStagePath, captures);
      return selected ? { kind: "target", target: selected } : undefined;
    }
    if (lowered.kind === "geometryCarry") {
      return {
        kind: "target",
        target: {
          kind: "geometryCarry",
          bindingId: lowered.bindingId,
          statementId: lowered.bindingId,
          statementIndex: executionPosition,
          geometryType: lowered.geometryType,
          ...(resolvedStagePath ? { stagePath: resolvedStagePath } : {})
        }
      };
    }
    const targetSourceOrder = elementOrderById.get(lowered.elementId);
    if (targetSourceOrder === undefined) return undefined;
    return {
      kind: "target",
      target: {
        statementId: lowered.elementId,
        statementIndex: targetSourceOrder,
        geometryType: lowered.geometryType,
        ...(resolvedStagePath ? { stagePath: resolvedStagePath } : {})
      }
    };
  };

  const lowerGeometryValueAnchor = (
    anchor: PointAnchor,
    executionPosition: number
  ): GeometryValueProgramPoint | undefined => {
    if (anchor.mode === "coordinate") {
      if (typeof anchor.x !== "number" || typeof anchor.y !== "number") return undefined;
      const numberLiteral = (value: number): TypedScalarExpression => ({
        kind: "numberLiteral",
        span: { start: 0, end: 0 },
        value,
        type: { kind: "number" }
      });
      return { kind: "coordinate", x: numberLiteral(anchor.x), y: numberLiteral(anchor.y) };
    }
    if (!moduleGeometryRuntime) return undefined;
    if (anchor.mode === "geometryValue") {
      return {
        kind: "target",
        target: {
          kind: "geometryValue",
          occurrence: anchor.occurrence,
          statementId: anchor.occurrence.sourceStatementId,
          statementIndex: executionPosition,
          geometryType: "point",
          ...(anchor.pointKey ? { pointKey: anchor.pointKey } : {})
        }
      };
    }
    const elementId = anchor.mode === "reference" ? anchor.pointId : anchor.elementId;
    const statementIndex = elementOrderById.get(elementId);
    if (statementIndex === undefined) return undefined;
    return {
      kind: "target",
      target: {
        statementId: elementId,
        statementIndex,
        geometryType: "point",
        ...(anchor.mode === "derived" ? { pointKey: anchor.pointKey } : {})
      }
    };
  };

  const lowerGeometryValueExpression = (
    value: import("../dsl/moduleSemanticTypes").ModuleGeometryValueSemantic,
    expression: import("../dsl/moduleSemanticTypes").ModuleGeometryValueExpressionSemantic,
    context: InstanceContext | undefined,
    executionPosition: number,
    captures: ReadonlyMap<BindingId, BindingId> = new Map()
  ): GeometryValueProgramNode | undefined => {
    if (expression.kind === "reference") {
      const lowered = expression.reference.expectedGeometryKind === "point"
        ? lowerGeometryValuePoint(expression.reference, context, executionPosition, captures)
        : lowerGeometryValuePath(expression.reference, context, executionPosition, captures);
      return lowered?.kind === "target" ? { kind: "reference", target: lowered.target } : undefined;
    }
    if (expression.kind === "construction") {
      return addGeometryValueProgramEntry(
        { ...value, valueExpression: null, construction: expression.construction },
        context,
        false, captures
      );
    }
    if (expression.kind === "none") {
      return { kind: "none" };
    }
    if (expression.kind === "coalesce") {
      const left = lowerGeometryValueExpression(value, expression.left, context, executionPosition, captures);
      const right = lowerGeometryValueExpression(value, expression.right, context, executionPosition, captures);
      return left && right ? { kind: "coalesce", left, right } : undefined;
    }
    if (expression.kind === "if") {
      // A conditional public value observes the exact materialized Group
      // guard, rather than independently resolving (or guessing) its branch.
      const guard = value.conditionalExportGuard;
      const condition = guard
        ? (() => {
            if (!context) return null;
            const owner = elementForBody(moduleMaterialization, context.path, guard.guardStatementId);
            return owner?.statement.kind === "element" && owner.statement.type === "conditionalGroup"
              ? materializedConditionalGroupConditions.find(candidate => candidate.elementId === owner.elementId)?.expression ?? null
              : null;
          })()
        : expression.condition ? lowerGeometryValueScalar(expression.condition, context, captures) : null;
      const thenBranch = expression.thenBranch
        ? lowerGeometryValueExpression(value, expression.thenBranch, context, executionPosition, captures)
        : undefined;
      const elseBranch: GeometryValueProgramNode = expression.elseBranch
        ? lowerGeometryValueExpression(value, expression.elseBranch, context, executionPosition, captures) ?? { kind: "none" as const }
        : { kind: "none" as const };
      return condition && thenBranch
        ? { kind: "if", condition, thenBranch, elseBranch }
        : undefined;
    }
    const geometryScrutinee = expression.geometryScrutinee;
    const explicitNone = geometryScrutinee?.target?.kind === "parameter" && context &&
      contextOptionalGeometryParameterAbsent(context,geometryScrutinee.target);
    const loweredGeometryScrutinee = geometryScrutinee && !explicitNone
      ? geometryScrutinee.expectedGeometryKind === "point"
        ? lowerGeometryValuePoint(geometryScrutinee, context, executionPosition, captures)
        : lowerGeometryValuePath(geometryScrutinee, context, executionPosition, captures)
      : undefined;
    const scrutinee: TypedScalarExpression | null = geometryScrutinee
      ? explicitNone ? {kind:"noneLiteral",span:geometryScrutinee.span,type:{kind:"optional",valueType:{kind:"boolean"}}}
      : loweredGeometryScrutinee?.kind === "target" && loweredGeometryScrutinee.target.kind !== "geometryInputTarget"
        ? { kind: "optionalMember", span: geometryScrutinee.span, receiverSpan: geometryScrutinee.span,
            operatorSpan: {start: geometryScrutinee.span.end,end: geometryScrutinee.span.end},
            memberSpan: {start: geometryScrutinee.span.end,end: geometryScrutinee.span.end}, member: "presence",
            target: { kind: "geometryPresence", target: loweredGeometryScrutinee.target },
            type: { kind: "optional", valueType: { kind: "boolean" } } }
        : null
      : expression.scrutinee ? lowerGeometryValueScalar(expression.scrutinee, context, captures) : null;
    const arms = expression.arms.flatMap((arm) => {
      const binder = arm.label === "some" && arm.binder && scrutinee &&
        (geometryScrutinee || optionalCollectionMatchBinderType(scrutinee)?.kind === "scalar")
        ? optionalMatchBinderId(expression.span.start, arm.labelSpan.start, arm.binderSpan?.start ?? arm.labelSpan.end)
        : undefined;
      const binderId = binder ? moduleCollectionBinderIdFor([...(context?.path ?? []), value.statementId], binder) : undefined;
      const armCaptures = binder && binderId ? new Map([...captures, [binder, binderId]]) : captures;
      const lowered = arm.expression
        ? lowerGeometryValueExpression(value, arm.expression, context, executionPosition, armCaptures)
        : undefined;
      return lowered ? [{ label: arm.label, ...(binderId ? geometryScrutinee ? { geometryBinderId: binderId } : { binderId } : {}), expression: lowered }] : [];
    });
    return scrutinee && arms.length === expression.arms.length ? { kind: "match", scrutinee: remapTypedExpressionCollectionValueIds(optionalCollectionMatchPresenceProjection(scrutinee),
      id => collectionValueIdFor(id, context ?? null)), arms } : undefined;
  };

  const appendRecordGeometryValuePrograms = ({
    recordTarget,
    recordValueExpression,
    recordDefinition,
    recordAnalysis,
    context,
    statementId,
    statementIndex,
    executionPath,
    lazy = false
  }: {
    recordTarget: ModuleRecordSourceTarget;
    recordValueExpression: ModuleRecordValueExpressionSemantic;
    recordDefinition: import("../dsl/recordSemanticAnalysis").RecordDefinitionSemantic;
    recordAnalysis: import("../dsl/recordSemanticAnalysis").RecordSemanticAnalysis | undefined;
    context?: InstanceContext;
    statementId: string;
    statementIndex: number;
    executionPath?: readonly string[];
    lazy?: boolean;
  }) => {
    const path = context?.path ?? [];
    let selectedTarget = recordTarget;
    let selectedExpression = recordValueExpression;
    if (recordValueExpression.kind === "collectionIndex" && recordValueExpression.reference.target?.kind === "recordCollectionIndex") {
      const indexed = recordValueExpression.reference.target;
      if (indexed.index.ast.kind !== "numberLiteral" && indexed.collectionLength !== null) {
        // Register each possible producer on the existing lazy value path.
        // The selected member alone evaluates its construction and source.
        for (let index = 0; index < indexed.collectionLength; index += 1) {
          const member = { ...indexed, index: { ...indexed.index,
            ast: { kind: "numberLiteral" as const, span: indexed.index.ast.span, value: index },
            references: [], geometryProperties: [], geometryBuiltinArguments: [] } };
          appendRecordGeometryValuePrograms({
            recordTarget: member,
            recordValueExpression: { ...recordValueExpression, reference: { ...recordValueExpression.reference, target: member } },
            recordDefinition, recordAnalysis, context, statementId, statementIndex, executionPath, lazy: true
          });
        }
        return;
      }
      const index = indexed.index.ast.kind === "numberLiteral" ? indexed.index.ast.value : null;
      let collectionId = indexed.collectionValueId;
      let collection = recordCollectionSourceFor(collectionId, context ?? null);
      const seen = new Set<string>();
      while (collection?.value.kind === "alias") {
        const key = `${pathKey(collection.context?.path ?? [])}:${collectionId}`;
        if (seen.has(key)) return;
        seen.add(key);
        collectionId = collection.value.targetValueId;
        collection = recordCollectionSourceFor(collectionId, collection.context);
      }
      const mapped = collection?.value;
      const bodies = collection?.context?.definition.mappedRecordCollectionBodies ?? moduleSemanticAnalysis.mappedRecordCollectionBodies;
      const body = mapped?.kind === "map" ? bodies.find(candidate => candidate.binderId === mapped.binderId) : null;
      if (mapped?.kind === "map" && body && index !== null) {
        const sourceContext = collection?.context ?? null;
        const source = recordTargetForCollectionMember(mapped.sourceValueId, index, sourceContext) ?? {
          ...indexed, members: undefined, collectionValueId: mapped.sourceValueId, typeIdentity: body.sourceTypeIdentity
        };
        selectedExpression = bindRecordValueBinder(body.expression, body.binderId, source);
        selectedTarget = { ...indexed, collectionValueId: collectionId, members: undefined };
        if (source.kind === "recordCollectionIndex") {
          const sourceDefinition = recordAnalysis?.definitionsByStatementId.get(body.sourceTypeIdentity);
          if (sourceDefinition) appendRecordGeometryValuePrograms({
            recordTarget: source,
            recordValueExpression: { kind: "collectionIndex", span: recordValueExpression.span, reference: {
              ...recordValueExpression.reference, target: source, typeIdentity: body.sourceTypeIdentity
            } },
            recordDefinition: sourceDefinition, recordAnalysis, context: sourceContext ?? undefined,
            statementId, statementIndex, executionPath, lazy
          });
        }
      }
    }
    const hasWholeRecordCoalesce = (expression: ModuleRecordValueExpressionSemantic | null): boolean => !!expression &&
      (expression.kind === "coalesce" ||
        (expression.kind === "if" && (hasWholeRecordCoalesce(expression.thenBranch) || hasWholeRecordCoalesce(expression.elseBranch))) ||
        (expression.kind === "match" && expression.arms.some(arm => hasWholeRecordCoalesce(arm.expression))));
    const needsRecordControl = hasWholeRecordCoalesce(selectedExpression);
    for (const { field, path: fieldPath, valueType } of recordFieldPathsFor(recordDefinition, recordAnalysis)) {
      // An optional record field uses the same canonical occurrence/program
      // as an ordinary geometry field. Keep an explicit none producer instead
      // of implicitly treating a missing runtime value as absence.
      const requiredType = dslRequiredValueTypeOf(valueType);
      if (!isDslGeometryValueType(requiredType)) continue;
      const fieldValue = recordFieldValueExpressionAt(selectedExpression, fieldPath, requiredType.kind);
      if (!needsRecordControl && (fieldValue?.kind !== "geometry" || !fieldValue.expression ||
          (fieldValue.expression.kind === "reference" && !isDslOptionalValueType(valueType)))) continue;
      const occurrence = geometryValueOccurrenceForRecordField(selectedTarget, fieldPath, path);
      const virtualValue: import("../dsl/moduleSemanticTypes").ModuleGeometryValueSemantic = {
        statementId: occurrence.sourceStatementId,
        statementIndex,
        name: `${statementId}.${field.name}`,
        declaredInterfaceType: requiredType.kind,
        ownerModuleDefinitionStatementId: context?.definition.statementId ?? null,
        ownerModuleDefinitionStatementIndex: context?.definition.statementIndex ?? null,
        exported: false,
        initializer: null,
        construction: null,
        valueExpression: fieldValue?.kind === "geometry" ? fieldValue.expression : null,
        backingTarget: null
      };
      const executionPosition = runtimeEventPositionForValue(executionPath ?? path, statementIndex);
      const project = (expression: ModuleRecordValueExpressionSemantic, recordId: string, captures: ReadonlyMap<BindingId, BindingId> = new Map()): GeometryValueProgramNode | undefined => {
        // Do not invent a separate value-selection path for nested control.
        // The already-lowered Record collection is the authority for branch
        // identity and presence, including the outer if or match.
        const control = hasWholeRecordCoalesce(expression)
          ? moduleCollectionValues.find(value => value.valueId === recordId)
          : undefined;
        if (expression.kind === "coalesce") {
          if (control?.kind !== "coalesce" || !expression.left || !expression.right) return undefined;
          const leftId = control.leftValueId;
          const left = project(expression.left, leftId, captures);
          const right = project(expression.right, control.rightValueId, captures);
          if (!left || !right) return undefined;
          const scrutinee = recordCollectionPresenceExpression(leftId, expression.span);
          return { kind: "match", scrutinee, arms: [
            { label: "some", expression: left },
            { label: "none", expression: right }
          ] };
        }
        if (control?.kind === "if" && expression.kind === "if") {
          const thenBranch = expression.thenBranch ? project(expression.thenBranch, control.thenValueId, captures) : { kind: "none" as const };
          const elseBranch = expression.elseBranch ? project(expression.elseBranch, control.elseValueId, captures) : { kind: "none" as const };
          return thenBranch && elseBranch ? { kind: "if", condition: control.condition, thenBranch, elseBranch } : undefined;
        }
        if (control?.kind === "match" && expression.kind === "match") {
          const arms = expression.arms.flatMap(arm => {
            const selected = control.arms.find(candidate => candidate.label === arm.label);
            const binder = arm.label === "some" && arm.binder
              ? optionalMatchBinderId(expression.span.start, arm.labelSpan.start, arm.binderSpan?.start ?? arm.labelSpan.end)
              : undefined;
            const armCaptures = binder && selected?.binderId ? new Map([...captures, [binder, selected.binderId]]) : captures;
            const projection = arm.expression && selected ? project(arm.expression, selected.valueId, armCaptures) : undefined;
            return projection ? [{ label: arm.label, ...(selected?.binderId ? { binderId: selected.binderId } : {}), expression: projection }] : [];
          });
          return arms.length === expression.arms.length ? { kind: "match", scrutinee: control.scrutinee, arms } : undefined;
        }
        const field = recordFieldValueExpressionAt(expression, fieldPath, requiredType.kind);
        return field?.kind === "geometry" && field.expression
          ? lowerGeometryValueExpression(virtualValue, field.expression, context, executionPosition, captures)
          : undefined;
      };
      const construction = project(selectedExpression, recordValueCollectionIdFor(path, statementId));
      if (!construction) continue;
      if (geometryValueProgramEntries.some(entry => geometryValueOccurrenceKey(entry.occurrence) === geometryValueOccurrenceKey(occurrence))) continue;
      if (lazy) lazyGeometryValuePrograms.set(geometryValueOccurrenceKey(occurrence), construction);
      geometryValueProgramEntries.push({
        sourceStatementId: occurrence.sourceStatementId,
        sourceStatementIndex: statementIndex,
        declaredInterfaceType: requiredType.kind,
        occurrence,
        sourceExecutionPosition: executionPosition,
        executionPosition,
        construction,
        ...(lazy ? { lazy: true } : {})
      });
    }
  };

  const addGeometryValueProgramEntry = (
    value: import("../dsl/moduleSemanticTypes").ModuleGeometryValueSemantic,
    context?: InstanceContext,
    emit = true,
    captures: ReadonlyMap<BindingId, BindingId> = new Map()
  ): GeometryValueProgramNode | undefined => {
    const path = context?.path ?? [];
    const collectionCaptures = value.inlineCollectionCapturedBindings?.map(id => [id, context ? moduleCollectionBinderIdFor(path, id) : id] as const) ?? [];
    if (collectionCaptures.length) captures = new Map([...captures, ...collectionCaptures]);
    const executionPosition = runtimeEventPositionForValue(path, value.statementIndex);
    if (value.valueExpression) {
      const inlineCaptures=value.inlineMatchCapturedBindings?.map(id=>[id,value.inlineMatchCaptureGeometryOwner
        ?moduleCollectionBinderIdFor([...path,value.inlineMatchCaptureGeometryOwner],id):id] as const)??[];
      const expression = lowerGeometryValueExpression(value, value.valueExpression, context, executionPosition, inlineCaptures.length?new Map([...captures,...inlineCaptures]):captures);
      if (!expression) return undefined;
      if (emit) {
        geometryValueProgramEntries.push({
          sourceStatementId: value.statementId,
          sourceStatementIndex: value.statementIndex,
          declaredInterfaceType: value.declaredInterfaceType,
          occurrence: { sourceStatementId: value.statementId, instancePath: [...path] },
          sourceExecutionPosition: executionPosition,
          executionPosition,
          construction: expression,
          ...(value.inlineMatchScrutinee ? {lazy:true as const, inlineCaptureBindingIds: inlineCaptures.map(([,id])=>id)}:value.inlineLoopMemberOperand?{lazy:true as const}:{})
        });
      }
      return expression;
    }
    if (value.initializer) {
      const lowered = value.initializer.expectedGeometryKind === "point"
        ? lowerGeometryValuePoint(value.initializer, context, executionPosition, captures)
        : lowerGeometryValuePath(value.initializer, context, executionPosition, captures);
      if (!lowered) return undefined;
      const construction: GeometryValueProgramNode = lowered.kind === "target"
        ? { kind: "reference", target: lowered.target }
        : { kind: "coordinate", x: lowered.x, y: lowered.y };
      if (emit) {
        geometryValueProgramEntries.push({
          sourceStatementId: value.statementId,
          sourceStatementIndex: value.statementIndex,
          declaredInterfaceType: value.declaredInterfaceType,
          occurrence: { sourceStatementId: value.statementId, instancePath: [...path] },
          sourceExecutionPosition: executionPosition,
          executionPosition,
          construction
        });
      }
      return construction;
    }
    if (!value.construction) return undefined;
    const construction = value.construction.kind === "extractInterval"
      ? (() => {
          const source = lowerGeometryValuePath(value.construction.source, context, executionPosition, captures);
          const left = typeof value.construction.left === "string" ? value.construction.left : lowerGeometryValuePoint(value.construction.left, context, executionPosition, captures);
          const right = typeof value.construction.right === "string" ? value.construction.right : lowerGeometryValuePoint(value.construction.right, context, executionPosition, captures);
          return source && left && right ? { kind: "extractInterval" as const, source, left, right } : null;
        })()
      : value.construction.kind === "coordinate"
      ? value.construction.x && value.construction.y
        ? {
            kind: "coordinate" as const,
            x: lowerGeometryValueScalar(value.construction.x, context, captures),
            y: lowerGeometryValueScalar(value.construction.y, context, captures)
          }
        : null
      : value.construction.kind === "offsetPoint"
        ? (() => {
            const from = lowerGeometryValuePoint(value.construction.from, context, executionPosition, captures);
            const dx = value.construction.dx ? lowerGeometryValueScalar(value.construction.dx, context, captures) : null;
            const dy = value.construction.dy ? lowerGeometryValueScalar(value.construction.dy, context, captures) : null;
            return from && dx && dy ? { kind: "offsetPoint" as const, from, dx, dy } : null;
          })()
      : value.construction.kind === "polarPoint"
        ? (() => {
            const from = lowerGeometryValuePoint(value.construction.from, context, executionPosition, captures);
            const angleDeg = value.construction.angle ? lowerGeometryValueScalar(value.construction.angle, context, captures) : null;
            const distance = value.construction.distance ? lowerGeometryValueScalar(value.construction.distance, context, captures) : null;
            return from && angleDeg && distance ? { kind: "polarPoint" as const, from, angleDeg, distance } : null;
          })()
      : value.construction.kind === "between"
        ? (() => {
            const start = lowerGeometryValuePoint(value.construction.start, context, executionPosition, captures);
            const end = lowerGeometryValuePoint(value.construction.end, context, executionPosition, captures);
            const placement = lowerGeometryValueScalar(value.construction.placement.value, context, captures);
            return start && end && placement
              ? { kind: "between" as const, start, end, placement: { kind: value.construction.placement.kind, value: placement } }
              : null;
          })()
      : value.construction.kind === "onLine"
        ? (() => {
            const line = lowerGeometryValuePath(value.construction.line, context, executionPosition, captures);
            const placement = lowerGeometryValueScalar(value.construction.placement.value, context, captures);
            return line && placement
              ? { kind: "onLine" as const, line, endpointKey: value.construction.endpointKey, placement: { kind: value.construction.placement.kind, value: placement } }
              : null;
          })()
      : value.construction.kind === "intersection"
        ? (() => {
            const line1 = lowerGeometryValuePath(value.construction.line1, context, executionPosition, captures);
            const line2 = lowerGeometryValuePath(value.construction.line2, context, executionPosition, captures);
            const index = value.construction.index ? lowerGeometryValueScalar(value.construction.index, context, captures) : null;
            const extensions = value.construction.extensions ? lowerGeometryValueScalar(value.construction.extensions, context, captures) : null;
            return line1 && line2 && index && extensions
              ? { kind: "intersection" as const, line1, line2, index, extensions }
              : null;
          })()
      : value.construction.kind === "commonTangent"
        ? (() => {
            const first = lowerGeometryValuePath(value.construction.first, context, executionPosition, captures);
            const second = lowerGeometryValuePath(value.construction.second, context, executionPosition, captures);
            const tangentKind = value.construction.tangentKind
              ? lowerGeometryValueScalar(value.construction.tangentKind, context, captures)
              : null;
            const side = value.construction.side
              ? lowerGeometryValueScalar(value.construction.side, context, captures)
              : null;
            return first && second && tangentKind && side
              ? { kind: "commonTangent" as const, first, second, tangentKind, side }
              : null;
          })()
      : value.construction.kind === "tangentOffset"
        ? (() => {
            const line = lowerGeometryValuePath(value.construction.line, context, executionPosition, captures);
            const base = lowerGeometryValuePoint(value.construction.base, context, executionPosition, captures);
            const angleDeg = value.construction.angle ? lowerGeometryValueScalar(value.construction.angle, context, captures) : null;
            const curveSide = value.construction.curveSide ? lowerGeometryValueScalar(value.construction.curveSide, context, captures) : null;
            const distance = value.construction.distance ? lowerGeometryValueScalar(value.construction.distance, context, captures) : null;
            return line && base && distance
              ? { kind: "tangentOffset" as const, line, base, angleDeg, curveSide, distance }
              : null;
          })()
      : value.construction.kind === "bezierExtremePoint"
        ? (() => {
            const source = lowerGeometryValuePath(value.construction.source, context, executionPosition, captures);
            const segmentIndex = value.construction.segmentIndex ? lowerGeometryValueScalar(value.construction.segmentIndex, context, captures) : null;
            const direction = value.construction.direction ? lowerGeometryValueScalar(value.construction.direction, context, captures) : null;
            return source && segmentIndex && direction
              ? { kind: "bezierExtremePoint" as const, source, segmentIndex, direction }
              : null;
          })()
      : value.construction.kind === "bezierBulgePoint"
        ? (() => {
            const source = lowerGeometryValuePath(value.construction.source, context, executionPosition, captures);
            const segmentIndex = value.construction.segmentIndex ? lowerGeometryValueScalar(value.construction.segmentIndex, context, captures) : null;
            return source && segmentIndex
              ? { kind: "bezierBulgePoint" as const, source, segmentIndex }
              : null;
          })()
      : value.construction.kind === "segment"
        ? (() => {
            const start = lowerGeometryValuePoint(value.construction.start, context, executionPosition, captures);
            const end = lowerGeometryValuePoint(value.construction.end, context, executionPosition, captures);
            return start && end ? { kind: "segment" as const, start, end } : null;
          })()
      : value.construction.kind === "polarLine"
        ? (() => {
            const start = lowerGeometryValuePoint(value.construction.start, context, executionPosition, captures);
            const angleDeg = value.construction.angle ? lowerGeometryValueScalar(value.construction.angle, context, captures) : null;
            const length = value.construction.length ? lowerGeometryValueScalar(value.construction.length, context, captures) : null;
            return start && angleDeg && length ? { kind: "polarLine" as const, start, angleDeg, length } : null;
          })()
      : value.construction.kind === "arc"
          ? (() => {
            const center = lowerGeometryValuePoint(value.construction.center, context, executionPosition, captures);
            const radius = value.construction.radius ? lowerGeometryValueScalar(value.construction.radius, context, captures) : null;
            const startAngleDeg = value.construction.start ? lowerGeometryValueScalar(value.construction.start, context, captures) : null;
            const endAngleDeg = value.construction.end ? lowerGeometryValueScalar(value.construction.end, context, captures) : null;
            const direction = value.construction.direction ? lowerGeometryValueScalar(value.construction.direction, context, captures) : null;
            return center && radius && startAngleDeg && endAngleDeg && direction
              ? { kind: "arc" as const, center, radius, startAngleDeg, endAngleDeg, direction }
              : null;
            })()
            : value.construction.kind === "through"
            ? (() => {
              const point1 = lowerGeometryValuePoint(value.construction.point1, context, executionPosition, captures);
              const point2 = lowerGeometryValuePoint(value.construction.point2, context, executionPosition, captures);
              const point3 = lowerGeometryValuePoint(value.construction.point3, context, executionPosition, captures);
              const startAngleDeg = value.construction.start ? lowerGeometryValueScalar(value.construction.start, context, captures) : null;
              const endAngleDeg = value.construction.end ? lowerGeometryValueScalar(value.construction.end, context, captures) : null;
              return point1 && point2 && point3 && startAngleDeg && endAngleDeg
                ? { kind: "through" as const, point1, point2, point3, startAngleDeg, endAngleDeg }
                : null;
            })()
            : value.construction.kind === "bezier"
              ? (() => {
                const start = lowerGeometryValuePoint(value.construction.start, context, executionPosition, captures);
                const end = lowerGeometryValuePoint(value.construction.end, context, executionPosition, captures);
                const startAngleDeg = value.construction.startAngle ? lowerGeometryValueScalar(value.construction.startAngle, context, captures) : null;
                const startLength = value.construction.startLength ? lowerGeometryValueScalar(value.construction.startLength, context, captures) : null;
                const endAngleDeg = value.construction.endAngle ? lowerGeometryValueScalar(value.construction.endAngle, context, captures) : null;
                const endLength = value.construction.endLength ? lowerGeometryValueScalar(value.construction.endLength, context, captures) : null;
                const intermediates = value.construction.intermediates.flatMap((intermediate) => {
                  const point = lowerGeometryValuePoint(intermediate.point, context, executionPosition, captures);
                  const angleDeg = intermediate.angle ? lowerGeometryValueScalar(intermediate.angle, context, captures) : null;
                  const incomingLength = intermediate.incomingLength ? lowerGeometryValueScalar(intermediate.incomingLength, context, captures) : null;
                  const outgoingLength = intermediate.outgoingLength ? lowerGeometryValueScalar(intermediate.outgoingLength, context, captures) : null;
                  return point && angleDeg && incomingLength && outgoingLength
                    ? [{ point, angleDeg, incomingLength, outgoingLength }]
                    : [];
                });
                return start && end && startAngleDeg && startLength && endAngleDeg && endLength && intermediates.length === value.construction.intermediates.length
                  ? { kind: "bezier" as const, start, end, startAngleDeg, startLength, endAngleDeg, endLength, intermediates }
                  : null;
              })()
              : value.construction.kind === "transformCopy"
                ? (() => {
                    const startPoint = lowerGeometryValuePoint(value.construction.startPoint, context, executionPosition, captures);
                    const endPoint = value.construction.endPoint
                      ? lowerGeometryValuePoint(value.construction.endPoint, context, executionPosition, captures)
                      : null;
                    const scale = value.construction.scale ? lowerGeometryValueScalar(value.construction.scale, context, captures) : null;
                    const angleDeg = value.construction.angleDeg ? lowerGeometryValueScalar(value.construction.angleDeg, context, captures) : null;
                    const mirrorX = value.construction.mirrorX ? lowerGeometryValueScalar(value.construction.mirrorX, context, captures) : null;
                    const operand = value.construction.source;
                    const source = operand.expectedGeometryKind === "point"
                      ? lowerGeometryValuePoint(operand, context, executionPosition, captures)
                      : lowerGeometryValuePath(operand, context, executionPosition, captures);
                    return startPoint && endPoint !== undefined && scale && angleDeg && mirrorX && source?.kind === "target"
                      ? { kind: "transformCopy" as const, startPoint, endPoint, scale, angleDeg, mirrorX, source }
                      : null;
                  })()
                : value.construction.kind === "mirrorCopy"
                  ? (() => {
                      const axis1 = lowerGeometryValuePoint(value.construction.axis1, context, executionPosition, captures);
                      const axis2 = lowerGeometryValuePoint(value.construction.axis2, context, executionPosition, captures);
                      const baseLines = value.construction.baseLines.flatMap((source) => {
                        const lowered = lowerGeometryValuePath(source, context, executionPosition, captures);
                        return lowered ? [lowered] : [];
                      });
                      return axis1 && axis2 && baseLines.length === value.construction.baseLines.length
                        ? { kind: "mirrorCopy" as const, axis1, axis2, baseLines }
                        : null;
                    })()
              : value.construction.kind === "offsetPath"
                ? (() => {
                    const reference = value.construction.collection;
                    const collection = reference ? lowerGeometryValueCollection(reference.targetValueId, path) : undefined;
                    const sources = value.construction.sources.flatMap((source) => {
                      const lowered = lowerGeometryValuePath(source, context, executionPosition, captures);
                      return lowered ? [lowered] : [];
                    });
                    const distance = value.construction.distance ? lowerGeometryValueScalar(value.construction.distance, context, captures) : null;
                    const side = value.construction.side ? lowerGeometryValueScalar(value.construction.side, context, captures) : null;
                    const closed = value.construction.closed ? lowerGeometryValueScalar(value.construction.closed, context, captures) : null;
                    const suppressTrimWarnings = value.construction.suppressTrimWarnings
                      ? lowerGeometryValueScalar(value.construction.suppressTrimWarnings, context, captures)
                      : null;
                    return distance && side && closed && suppressTrimWarnings && (!reference || collection) && sources.length === value.construction.sources.length
                      ? { kind: "offsetPath" as const, sources, ...(collection ? { collection } : {}), distance, side, closed, suppressTrimWarnings }
                      : null;
                  })()
              : value.construction.kind === "joinedPath"
                ? (() => {
                    const reference = value.construction.collection;
                    const collection = reference ? lowerGeometryValueCollection(reference.targetValueId, path) : undefined;
                    const paths = value.construction.paths.flatMap((source) => {
                      const lowered = lowerGeometryValuePath(source, context, executionPosition, captures);
                      return lowered ? [lowered] : [];
                    });
                    const closed = value.construction.closed ? lowerGeometryValueScalar(value.construction.closed, context, captures) : null;
                    return closed && (!reference || collection) && paths.length === value.construction.paths.length
                      ? { kind: "joinedPath" as const, paths, ...(collection ? { collection } : {}), closed }
                      : null;
                  })()
              : (() => {
                const reference = value.construction.collection;
                const collection = reference ? lowerGeometryValueCollection(reference.targetValueId, path) : undefined;
                const points = value.construction.points.flatMap((point) => {
                  const lowered = lowerGeometryValuePoint(point, context, executionPosition, captures);
                  return lowered ? [lowered] : [];
                });
                const closed = value.construction.closed ? lowerGeometryValueScalar(value.construction.closed, context, captures) : null;
                return closed && (!reference || collection) && points.length === value.construction.points.length
                  ? { kind: "polyline" as const, points, ...(collection ? { collection } : {}), closed }
                  : null;
              })();
    if (!construction) return;
    if (!emit) return construction;
    geometryValueProgramEntries.push({
      sourceStatementId: value.statementId,
      sourceStatementIndex: value.statementIndex,
      declaredInterfaceType: value.declaredInterfaceType,
      occurrence: { sourceStatementId: value.statementId, instancePath: [...path] },
      sourceExecutionPosition: executionPosition,
      executionPosition,
      construction,
      ...(collectionCaptures.length || value.inlineCollectionConditionalMember ? {lazy:true as const} : {})
    });
    return construction;
  };

  const addGeometryMapProgramEntries = (
    value: import("../dsl/geometryArraySemanticAnalysis").GeometryArrayValueSemantic,
    context?: InstanceContext
  ) => {
    if (value.value?.kind !== "map" || !moduleGeometryRuntime) return;
    const mappedValue = value.value;
    const body = mappedValue.body ?? context?.definition.mappedGeometryCollectionBodies?.find((candidate) => candidate.statementId === value.statementId)?.body;
    if (!body) return;
    const path = context?.path ?? [];
    const aliases = moduleGeometryRuntime.resolveGeometryArrayAliasesForValueId?.(mappedValue.sourceValueId, path);
    if (!aliases) return;
    const virtualValue: import("../dsl/moduleSemanticTypes").ModuleGeometryValueSemantic = {
      statementId: value.statementId,
      statementIndex: value.statementIndex,
      name: value.name,
      declaredInterfaceType: mappedValue.resultElementType,
      ownerModuleDefinitionStatementId: context?.definition.statementId ?? null,
      ownerModuleDefinitionStatementIndex: context?.definition.statementIndex ?? null,
      initializer: null,
      construction: null,
      valueExpression: body,
      backingTarget: null
      ,
      exported: false
    };
    const executionPosition = runtimeEventPositionForValue(path, value.statementIndex);
    aliases.forEach((_alias: GeometryAlias, memberIndex: number) => {
      const occurrence = {
        sourceStatementId: value.statementId,
        instancePath: [...path],
        mappedMemberIndex: memberIndex
      };
      const expression = lowerGeometryValueExpression(virtualValue, body, context, executionPosition);
      if (!expression) return;
      lazyGeometryValuePrograms.set(geometryValueOccurrenceKey(occurrence), expression);
      geometryValueProgramEntries.push({
        sourceStatementId: value.statementId,
        sourceStatementIndex: value.statementIndex,
        declaredInterfaceType: mappedValue.resultElementType,
        occurrence,
        sourceExecutionPosition: executionPosition,
        executionPosition,
        construction: expression,
        lazy: true
      });
    });
  };

  // A drawable input can lower a mapped geometry construction immediately.
  // Initialize every construction lowering helper before visiting inputs.
  const geometryInputTargetsByRuntimeElementId = new Map<ElementId, ReadonlyMap<string, GeometryInputTarget | readonly GeometryInputTarget[]>>();
  const geometryInputAuthoredOccurrenceSitesByRuntimeElementId = new Map<ElementId, ReadonlyMap<string, GeneratedOccurrenceAuthoredInputSite>>();
  const parameterOccurrenceRequests = (moduleGeometryRuntime?.parameterOccurrenceSources ?? []).flatMap(request => {
    const target = lowerGeometryInputTarget(request.target);
    return target?.kind === "forGroupOccurrence" ? [{ ...request, target }] : [];
  });
  const isTargetList = (source: RuntimeGeometryInputTarget | readonly RuntimeGeometryInputTarget[]): source is readonly RuntimeGeometryInputTarget[] => Array.isArray(source);
  for (const [elementId, sources] of moduleGeometryRuntime?.geometryInputTargetSourcesByRuntimeElementId ?? []) {
    const targets = new Map<string, GeometryInputTarget | readonly GeometryInputTarget[]>();
    const authoredOccurrenceSites = new Map<string, GeneratedOccurrenceAuthoredInputSite>();
    for (const [parameterKey, source] of sources) {
      if (isTargetList(source)) {
        const lowered = source.flatMap((item) => {
          const target = lowerGeometryInputTarget(item);
          return target ? [target] : [];
        });
        if (lowered.length === source.length) {
          targets.set(parameterKey, lowered);
          for(const [index,item] of source.entries()){
            if(item.kind==="forGroupOccurrenceSource"&&item.authoredSite&&lowered[index]?.kind==="forGroupOccurrence"){
              authoredOccurrenceSites.set(JSON.stringify([parameterKey,index]),{...item.authoredSite,wireMember:{parameterKey,index},loweredTarget:lowered[index],loweredParameterTargets:lowered});
            }
          }
        }
      } else {
        const lowered = lowerGeometryInputTarget(source);
        if (lowered) {
          targets.set(parameterKey, lowered);
          // A successful singleton lowering preserves the exact target slot;
          // a list requires a separate complete member map, never a guess at
          // its ordinal after filtering or expansion.
          if (source.kind === "forGroupOccurrenceSource" && source.authoredSite && lowered.kind === "forGroupOccurrence") {
            authoredOccurrenceSites.set(parameterKey, {...source.authoredSite,loweredTarget:lowered});
          }
        }
      }
    }
    if (targets.size > 0) geometryInputTargetsByRuntimeElementId.set(elementId, targets);
    if (authoredOccurrenceSites.size > 0) geometryInputAuthoredOccurrenceSitesByRuntimeElementId.set(elementId, authoredOccurrenceSites);
  }
  for (const [elementId, targets] of moduleGeometryRuntime?.geometryInputTargetsByRuntimeElementId ?? []) {
    if (geometryInputTargetsByRuntimeElementId.has(elementId)) continue;
    geometryInputTargetsByRuntimeElementId.set(elementId, targets);
  }

  for (const value of moduleSemanticAnalysis.geometryValues) {
    if (value.ownerModuleDefinitionStatementId !== null) continue;
    addGeometryValueProgramEntry(value);
  }
  // The selected member is always an actual typed collection target. Use
  // the same #3315 lowering (including selector, instance path, stage and
  // index binding), without the scalar builtin fixed-alias optimization.
  const pointCarryCollectionIdsByDocument = new Map<string|undefined, Set<string>>();
  for (const carry of geometryCollectionCarryInputs) {
    const documentId = carry.ownerDocumentId ?? rootDocumentId;
    const ids = pointCarryCollectionIdsByDocument.get(documentId) ?? new Set<string>();
    ids.add(carry.collectionValueId);
    pointCarryCollectionIdsByDocument.set(documentId, ids);
  }
  const pointCarryCollectionTarget = (
    reference: import("../dsl/moduleSemanticTypes").ModuleGeometryReferenceSemantic,
    context: InstanceContext | undefined
  ): ScalarExpressionResolvedGeometryTarget | undefined => {
    const source = reference.target;
    if (source?.kind !== "collectionIndex" || reference.expectedGeometryKind !== "point") return undefined;
    const selector = collectionIndexPointSelector(source);
    if (!selector || (source.elementInterfaceType !== "point" && !selector.pointKey)) return undefined;
    const path = context?.path ?? [];
    const collection = moduleGeometryRuntime?.resolveGeometryArrayCollectionForValueId?.(source.collectionValueId, path);
    if (!collection && !pointCarryCollectionIdsByDocument.get(context?.definitionDocumentId ?? rootDocumentId)?.has(source.collectionValueId)) return undefined;
    const input = lowerGeometryInputTarget({
      kind: "collectionIndex", target: source, currentPath: path, members: [],
      ...(collection ? { value: collection } : {})
    });
    if (input?.kind !== "collectionIndex" || input.index.type?.kind !== "number" || input.pointKey !== selector.pointKey) return undefined;
    return {
      kind: "geometryCollectionIndex",
      statementId: input.collectionValueId,
      statementIndex: input.targetSourceOrder,
      collectionValueId: input.collectionValueId,
      collectionLength: input.collectionLength,
      targetSourceOrder: input.targetSourceOrder,
      index: input.index,
      geometryType: source.elementInterfaceType,
      ...selector
    };
  };
  for (const value of geometryCarryOperandValues) {
    if (value.declaredInterfaceType === "point" && value.initializer?.target?.kind === "collectionIndex") {
      const target = pointCarryCollectionTarget(value.initializer, undefined);
      if (target) {
        geometryCarryPointCollectionTargets.set(value.statementId, target);
        continue;
      }
    }
    const construction = addGeometryValueProgramEntry(value, undefined, false);
    if (construction) geometryCarryOperandPrograms.set(value.statementId, construction);
  }
  for (const recordValue of moduleSemanticAnalysis.rootRecordValuesByStatementId.values()) {
    if (!recordValue.target || !recordValue.valueExpression || !recordValue.value.typeIdentity) continue;
    const recordAnalysis = sourceNamespace?.recordSemanticAnalysis ?? undefined;
    const recordDefinition = recordAnalysis?.definitionsByStatementId.get(recordValue.value.typeIdentity);
    if (!recordDefinition) continue;
    appendRecordGeometryValuePrograms({
      recordTarget: recordValue.target,
      recordValueExpression: recordValue.valueExpression,
      recordDefinition,
      recordAnalysis,
      statementId: recordValue.value.statementId,
      statementIndex: recordValue.value.statementIndex
    });
  }
  for (const context of contextsByKey.values()) {
    if (contextIsDisabled(context) || !contextIsReachable(context)) continue;
    for (const value of context.definition.localGeometryValues) addGeometryValueProgramEntry(value, context);
    for (const exported of context.definition.exports) {
      if (exported.kind !== "geometry" || !exported.sourceSlot) continue;
      const slot = exported.sourceSlot;
      if (exported.backingTarget?.kind !== "collectionIndex" &&
          !(exported.backingTarget?.kind === "parameter" && directGeometryParameterForExport(context.definition, slot))) continue;
      const read = slot.geometryOperand;
      if (!read) continue;
      const position = runtimeEventPositionForValue(context.path, exported.exportedStatementIndex);
      const target = read.expectedGeometryKind === "point"
        ? lowerGeometryValuePoint(read, context, position)
        : lowerGeometryValuePath(read, context, position);
      if (target?.kind !== "target") continue;
      geometryValueProgramEntries.push({
        sourceStatementId: exported.exportedStatementId,
        sourceStatementIndex: exported.exportedStatementIndex,
        declaredInterfaceType: exported.interfaceType,
        occurrence: { sourceStatementId: exported.exportedStatementId, instancePath: [...context.path] },
        sourceExecutionPosition: position,
        executionPosition: position,
        construction: { kind: "reference", target: target.target }
      });
    }
    const recordAnalysis = sourceNamespaceForContext(context)?.recordSemanticAnalysis ?? undefined;
    for (const recordValue of context.definition.recordValues) {
      if (!recordValue.target || !recordValue.valueExpression || !recordValue.value.typeIdentity) continue;
      const recordDefinition = recordAnalysis?.definitionsByStatementId.get(recordValue.value.typeIdentity);
      if (!recordDefinition) continue;
      appendRecordGeometryValuePrograms({
        recordTarget: recordValue.target,
        recordValueExpression: recordValue.valueExpression,
        recordDefinition,
        recordAnalysis,
        context,
        statementId: recordValue.value.statementId,
        statementIndex: recordValue.value.statementIndex
      });
    }
    for (const parameter of context.definition.parameters) {
    const recordAnalysis = sourceNamespaceForContext(context)?.recordSemanticAnalysis ?? undefined;
      const recordParameter = recordAnalysis?.moduleParameters.find((candidate) =>
        candidate.definitionStatementId === parameter.definitionStatementId && candidate.parameterIndex === parameter.parameterIndex
      );
      if (!recordParameter?.typeIdentity) continue;
      const binding = context.instance.parameterBindings.find((candidate) => candidate.parameterIndex === parameter.parameterIndex);
      if (binding?.value?.kind !== "record" || !binding.value.reference.constructor) continue;
      const recordDefinition = recordAnalysis?.definitionsByStatementId.get(recordParameter.typeIdentity);
      if (!recordDefinition) continue;
      appendRecordGeometryValuePrograms({
        recordTarget: {
          kind: "recordParameter",
          definitionStatementId: parameter.definitionStatementId,
          parameterIndex: parameter.parameterIndex,
          typeIdentity: recordParameter.typeIdentity,
          ...(parameter.definitionIdentity ? { definitionIdentity: parameter.definitionIdentity } : {})
        },
        recordValueExpression: {
          kind: "constructor",
          span: binding.value.reference.span,
          constructor: binding.value.reference.constructor
        },
        recordDefinition,
        recordAnalysis,
        context,
        statementId: parameter.definitionStatementId,
        statementIndex: context.instance.statementIndex,
        executionPath: context.path.slice(0, -1)
      });
    }
    const source = context.definitionDocumentId && moduleRuntimeContext
      ? moduleRuntimeContext.documentFor(context.definitionDocumentId)?.sourceLexicalNamespace.geometryArraySemanticAnalysis
      : sourceNamespace?.geometryArraySemanticAnalysis;
    for (const value of source?.values ?? []) {
      if (value.ownerModuleDefinitionStatementIndex === context.definition.statementIndex) addGeometryMapProgramEntries(value, context);
    }
  }
  for (const value of sourceNamespace?.geometryArraySemanticAnalysis?.values ?? []) {
    if (value.ownerModuleDefinitionStatementIndex === null) addGeometryMapProgramEntries(value);
  }
  geometryValueProgramEntries.sort((left, right) =>
    left.executionPosition - right.executionPosition ||
    left.sourceStatementIndex - right.sourceStatementIndex ||
    left.occurrence.instancePath.join("\u0000").localeCompare(right.occurrence.instancePath.join("\u0000"))
  );
  const geometryValueProgram: GeometryValueProgram = geometryValueProgramEntries;

  const geometryCollectionNodesByValueId = new Map<string, GeometryInputCollectionNode>();
  for(const [valueId,source] of propertyCollectionViews){
    const node=lowerCollectionNode(source);
    if(node)geometryCollectionNodesByValueId.set(valueId,node);
  }
  const registerGeometryCollectionNode = (
    valueId: string,
    currentPath: readonly string[],
    context: InstanceContext | null
  ) => {
    const runtimeNode = moduleGeometryRuntime?.resolveGeometryArrayCollectionForValueId?.(valueId, currentPath);
    if (!runtimeNode) return;
    const lowered = lowerCollectionNode(runtimeNode);
    if (!lowered) return;
    geometryCollectionNodesByValueId.set(collectionValueIdFor(valueId, context), lowered);
  };
  for (const value of moduleSemanticAnalysis.geometryValues) {
    if (value.ownerModuleDefinitionStatementId === null) {
      registerGeometryCollectionNode(value.statementId, [], null);
    }
  }
  for (const value of sourceNamespace?.geometryArraySemanticAnalysis?.values ?? []) {
    if (value.ownerModuleDefinitionStatementIndex === null) {
      registerGeometryCollectionNode(value.statementId, [], null);
    }
  }
  for (const context of contextsByKey.values()) {
    if (contextIsDisabled(context) || !contextIsReachable(context)) continue;
    const contextCollectionAnalysis = sourceNamespaceForContext(context)?.geometryArraySemanticAnalysis;
    for (const parameter of contextCollectionAnalysis?.moduleParameters ?? []) {
      if (parameter.definitionStatementId !== context.definition.statementId) continue;
      registerGeometryCollectionNode(
        `${parameter.definitionStatementId}:parameter:${parameter.parameterIndex}`,
        context.path,
        context
      );
    }
    for (const value of context.definition.localGeometryValues) {
      registerGeometryCollectionNode(value.statementId, context.path, context);
    }
    const source = sourceNamespaceForContext(context)?.geometryArraySemanticAnalysis;
    for (const value of source?.values ?? []) {
      if (value.ownerModuleDefinitionStatementIndex === context.definition.statementIndex) {
        registerGeometryCollectionNode(value.statementId, context.path, context);
      }
    }
  }
  for(const [index,value] of moduleCollectionValues.entries()){
    if(value.kind==="alias"&&geometryMapProjectionIds.has(value.valueId))moduleCollectionValues[index]={...value,geometryMapCardinality:true};
  }
  projectGeometryCollectionAliases(geometryCollectionNodesByValueId, moduleCollectionValues);
  for (const context of contextsByKey.values()) {
    if (context.path.length !== 1 || contextIsDisabled(context) || !contextIsReachable(context)) continue;
    for (const exported of context.definition.exports) {
      if (exported.kind !== "collection") continue;
      const sourceValueId=moduleCollectionExportSourceValueIdFor(context.definition,exported);
      if(!sourceValueId)continue;
      const runtimeValueId = moduleCollectionValueIdFor(context.path, sourceValueId);
      const node = geometryCollectionNodesByValueId.get(runtimeValueId);
      if (node) {
        const exportValueId = geometryArrayDeferredModuleExportId(context.instance.statementId, exported.name);
        geometryCollectionNodesByValueId.set(exportValueId, node);
        // Exported geometry collections use the same canonical authority
        // edge as ordinary aliases, including the exact instance owner.
        if (![...(documentScalarProgram?.collectionValues ?? []), ...moduleCollectionValues].some(value => value.valueId === exportValueId)) {
          moduleCollectionValues.push({ valueId: exportValueId, kind: "alias", targetValueId: runtimeValueId });
        }
      }
    }
  }

  const replaceLazyGeometryMapPrograms = (target: GeometryInputTarget): GeometryInputTarget => {
    if (target.kind === "geometryValueMap") {
      return {
        ...target,
        program: lazyGeometryValuePrograms.get(geometryValueOccurrenceKey(target.occurrence)) ?? target.program,
        source: target.source.kind === "rangeNumber" ? target.source : replaceLazyGeometryMapPrograms(target.source as GeometryInputTarget) as Exclude<GeometryInputTarget, { kind: "collectionIndex" | "geometryValueMap" }>
      };
    }
    const replaceCollectionNode = (node: GeometryInputCollectionNode): GeometryInputCollectionNode => {
      if (node.kind === "capturedMatch") throw new Error("Runtime collection scope cannot be emitted by compiler");
      if (node.kind === "none") return node;
      if (node.kind === "carryReference") return node;
      if (node.kind === "leaf") return { kind: "leaf", targets: node.targets.map(replaceLazyGeometryMapPrograms) as Exclude<GeometryInputTarget, { kind: "collectionIndex" | "collectionValue" }>[] };
      if (node.kind === "geometryValueMap") return {
        ...node,
        source: node.source.kind === "node"
          ? { ...node.source, node: replaceCollectionNode(node.source.node) }
          : node.source,
        program: replaceLazyProgramsInGeometryValueProgram(node.program) as GeometryValueProgramNode
      };
      if (node.kind === "if") return { ...node, thenBranch: replaceCollectionNode(node.thenBranch), elseBranch: replaceCollectionNode(node.elseBranch) };
      if (node.kind === "coalesce") return { ...node, leftBranch: replaceCollectionNode(node.leftBranch), rightBranch: replaceCollectionNode(node.rightBranch) };
      return { ...node, arms: node.arms.map((arm) => ({ ...arm, value: replaceCollectionNode(arm.value) })) };
    };
    if (target.kind === "collectionValue") return { ...target, value: replaceCollectionNode(target.value) };
    if (target.kind === "collectionIndex") return { ...target, members: target.members.map(replaceLazyGeometryMapPrograms), ...(target.value ? { value: replaceCollectionNode(target.value) } : {}) };
    return target;
  };
  const replaceLazyProgramsInGeometryValueProgram = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(replaceLazyProgramsInGeometryValueProgram);
    if (!value || typeof value !== "object") return value;
    const record = value as Record<string, unknown>;
    if (record.kind === "geometryInputTarget" && record.target && typeof record.target === "object") {
      return {
        ...record,
        target: replaceLazyGeometryMapPrograms(record.target as GeometryInputTarget)
      };
    }
    return Object.fromEntries(Object.entries(record).map(([key, nested]) => [
      key,
      replaceLazyProgramsInGeometryValueProgram(nested)
    ]));
  };
  for (const entry of geometryValueProgramEntries) {
    entry.construction = replaceLazyProgramsInGeometryValueProgram(entry.construction) as GeometryValueProgramNode;
  }
  for (const [collectionValueId, value] of geometryCollectionNodesByValueId) {
    const replaced = replaceLazyGeometryMapPrograms({
      kind: "collectionValue", collectionValueId, targetSourceOrder: -1, value
    });
    if (replaced.kind === "collectionValue") geometryCollectionNodesByValueId.set(collectionValueId, replaced.value);
  }
  for (const [elementId, targets] of geometryInputTargetsByRuntimeElementId) {
    const replaced = new Map<string, GeometryInputTarget | readonly GeometryInputTarget[]>();
    for (const [parameterKey, target] of targets) {
      replaced.set(parameterKey, Array.isArray(target)
        ? target.map((item) => replaceLazyGeometryMapPrograms(item))
        : replaceLazyGeometryMapPrograms(target as GeometryInputTarget));
    }
    geometryInputTargetsByRuntimeElementId.set(elementId, replaced);
  }

  const sourceOrderByBindingId = new Map<BindingId, number>();
  for (const [bindingId, order] of eventOrderByBindingId) sourceOrderByBindingId.set(bindingId, order);
  const documentCollectionValues = (documentScalarProgram?.collectionValues ?? []).map((value): ScalarProgramCollection => {
    if (value.kind === "alias") return { ...value, targetValueId: collectionValueIdFor(value.targetValueId, null) };
    if (value.kind === "map") return {
      ...value,
      sourceValueId: collectionValueIdFor(value.sourceValueId, null),
      body: remapTypedExpressionCollectionValueIds(value.body, (valueId) => collectionValueIdFor(valueId, null))
    };
    if (value.kind === "recordMap") return {
      ...value,
      sourceValueId: collectionValueIdFor(value.sourceValueId, null),
      fields: value.fields.map((field) => ({
        ...field,
        body: remapTypedExpressionCollectionValueIds(field.body, (valueId) => collectionValueIdFor(valueId, null))
      }))
    };
    if (value.kind === "recordField") return {
      ...value,
      sourceValueId: collectionValueIdFor(value.sourceValueId, null)
    };
    if (value.kind === "range") {
      const remap = (expression: TypedScalarExpression) => remapTypedExpressionCollectionValueIds(
        remapTypedExpressionSourceOrders(expression, (order) => order >= 0 ? executionPositionForValue([], order) : order),
        (valueId) => collectionValueIdFor(valueId, null)
      );
      return {
        ...value, min: remap(value.min), max: remap(value.max), step: remap(value.step),
        sourceOrder: executionPositionForValue([], value.sourceOrder)
      };
    }
    if (value.kind === "if") {
      return {
        ...value,
        condition: rootCollectionConditions.get(value.valueId) ?? remapTypedExpressionCollectionValueIds(
          remapTypedExpressionSourceOrders(value.condition, (sourceOrder) => sourceOrder >= 0 ? executionPositionForValue([], sourceOrder) : sourceOrder),
          (valueId) => collectionValueIdFor(valueId, null)
        ),
        sourceOrder: executionPositionForValue([], value.sourceOrder)
      };
    }
    if (value.kind === "match") {
      return {
        ...value,
        scrutinee: remapTypedExpressionCollectionValueIds(
          remapTypedExpressionSourceOrders(value.scrutinee, (sourceOrder) => sourceOrder >= 0 ? executionPositionForValue([], sourceOrder) : sourceOrder),
          (valueId) => collectionValueIdFor(valueId, null)
        ),
        sourceOrder: executionPositionForValue([], value.sourceOrder)
      };
    }
    return value;
  });
  // Root scalar collection compilation can publish a nominal roster before
  // the shared Record runtime has resolved nested fields. The latter owns
  // that complete member shape. Retain ordinary scalar collections, but
  // replace a partial nominal roster only when the exact ordinal identities
  // and every already-published field agree.
  const canonicalNominalCollections = new Map(moduleCollectionValues.map(value=>[value.valueId,value] as const));
  const completeDocumentCollectionValues=documentCollectionValues.map(value=>{
    const canonical=canonicalNominalCollections.get(value.valueId);
    if(value.kind!=="literal"||canonical?.kind!=="literal"||
        value.members.length!==canonical.members.length) return value;
    const sameNominalMembers=value.members.every((member,index)=>{
      const complete=canonical.members[index];
      return member.kind==="record"&&complete?.kind==="record"&&member.typeIdentity===complete.typeIdentity&&
        member.fields.every(field=>complete.fields.some(candidate=>candidate.bindingId===field.bindingId&&
          recordFieldPathKey(candidate.fieldPath??[candidate])===recordFieldPathKey(field.fieldPath??[field])&&
          scalarExpressionTypesEqual(candidate.type,field.type)));
    });
    return sameNominalMembers?canonical:value;
  });
  const scalarProgram = lowerScalarProgram({
    bindingAnalysis: combinedAnalysis,
    typedInitializerByBindingId: initializers,
    positionMap: documentBindingAnalysis?.catalog ? { sourceOrderByElementIndex: [] } : { sourceOrderByElementIndex: [] },
    sourceOrderByBindingId,
    collectionValues: [
      ...completeDocumentCollectionValues,
      ...moduleCollectionValues.filter((value) =>
        !completeDocumentCollectionValues.some((documentValue) => documentValue.valueId === value.valueId)
      ),
      ...foreignCollectionValues
    ].map(value=>value.kind==="alias"&&geometryMapProjectionIds.has(value.valueId)?{...value,geometryMapCardinality:true as const}:value)
  });
  // A Module carry's loop boundary is also the boundary for every owner-chain
  // entry produced below. Clamp it before control metadata is qualified so
  // BindingVersionGraph, the Module owner projection, and the immutable carry
  // plan all transport one canonical execution boundary.
  for (const context of contextsByKey.values()) {
    if (!contextIsReachable(context)) continue;
    const definitionScopeIndex = moduleRuntimeContext?.documentFor(context.definitionDocumentId)?.sourceLexicalNamespace.scopeIndex ?? sourceScopeIndex;
    for (const carry of context.definition.immutableCarries ?? []) {
      if (!carry.type || !carry.initializer || !carry.next) continue;
      const binding = context.carries.get(carry.bindingId);
      if (!binding || !moduleInitializers.has(binding.id) || !moduleCarryNextExpressions.has(binding.id)) continue;
      const loopScopeId = `for:${carry.statementId}`;
      const parameterBindingIds = new Set([
        ...[...context.parameters.values()].map((parameter) => parameter.id),
        ...[...context.recordParameters.values()].flatMap((fields) => [...fields.values()].map((field) => field.id)),
        ...[...context.recordParameterFieldBindingsByPath.values()].flatMap((fields) => [...fields.values()].map((field) => field.id))
      ]);
      const isInsideLoopScope = (statementIndex: number): boolean => {
        let scopeId = definitionScopeIndex?.scopeOfStatement.get(statementIndex);
        while (scopeId) {
          if (scopeId === loopScopeId) return true;
          scopeId = definitionScopeIndex?.scopes.get(scopeId)?.parentId ?? undefined;
        }
        return false;
      };
      const firstPostLoopBindingOrder = allBindingInfos
        .filter((local) => local.contextKey === context.key && !parameterBindingIds.has(local.id) &&
          local.statementIndex > carry.statementIndex && !isInsideLoopScope(local.statementIndex))
        .map((local) => local.eventOrder)
        .filter((order): order is number => order !== undefined)
        .sort((left, right) => left - right)[0];
      if (firstPostLoopBindingOrder === undefined) continue;
      const qualifiedLoopScopeId = moduleScopeIdFor(context.path, loopScopeId);
      scopeExitOrderById.set(
        qualifiedLoopScopeId,
        Math.min(scopeExitOrderById.get(qualifiedLoopScopeId) ?? firstPostLoopBindingOrder, firstPostLoopBindingOrder)
      );
    }
  }
  for (const context of contextsByKey.values()) {
    if (!contextIsReachable(context)) continue;
    const definitionScopeIndex = moduleRuntimeContext?.documentFor(context.definitionDocumentId)?.sourceLexicalNamespace.scopeIndex ?? sourceScopeIndex;
    const parameterBindingIds = new Set([
      ...[...context.parameters.values()].map((parameter) => parameter.id),
      ...[...context.recordParameters.values()].flatMap((fields) => [...fields.values()].map((field) => field.id)),
      ...[...context.recordParameterFieldBindingsByPath.values()].flatMap((fields) => [...fields.values()].map((field) => field.id))
    ]);
    for (const carry of collectionCarryInputsForContext(context)) {
      const body = context.definition.bodyStatements.find((candidate) => candidate.statementId === carry.ownerStatementId);
      if (!body || body.statementKind !== "element") continue;
      const loopScopeId = `for:${carry.ownerStatementId}`;
      const isInsideLoopScope = (statementIndex: number): boolean => {
        let scopeId = definitionScopeIndex?.scopeOfStatement.get(statementIndex);
        while (scopeId) {
          if (scopeId === loopScopeId) return true;
          scopeId = definitionScopeIndex?.scopes.get(scopeId)?.parentId ?? undefined;
        }
        return false;
      };
      const firstPostLoopBindingOrder = allBindingInfos
        .filter((candidate) => candidate.contextKey === context.key && !parameterBindingIds.has(candidate.id) &&
          candidate.statementIndex > carry.ownerStatementIndex && !isInsideLoopScope(candidate.statementIndex))
        .map((candidate) => candidate.eventOrder)
        .filter((order): order is number => order !== undefined)
        .sort((left, right) => left - right)[0];
      if (firstPostLoopBindingOrder === undefined) continue;
      const qualifiedLoopScopeId = moduleScopeIdFor(context.path, loopScopeId);
      scopeExitOrderById.set(
        qualifiedLoopScopeId,
        Math.min(scopeExitOrderById.get(qualifiedLoopScopeId) ?? firstPostLoopBindingOrder, firstPostLoopBindingOrder)
      );
    }
  }
  const controlByScopeId = new Map<string, BindingControlMetadata>();
  const conditionalOwnerStatementIdByElementId = new Map<ElementId, string>();
  const forGroupMutationOwnerByElementId = new Map<ElementId, Extract<BindingControlOwner, { kind: "forGroup" }> & { elementId: ElementId }>();
  const sourceControls = sourceScopeIndex
    ? buildBindingControlMetadata(sourceScopeIndex, stableStatementIdByIndex, sourceOrderByStatementIndex)
    : new Map<string, BindingControlMetadata>();
  const sourceControlsByDocument = new Map<DocumentId, ReadonlyMap<string, BindingControlMetadata>>();
  if (moduleRuntimeContext) {
    for (const document of moduleRuntimeContext.documentsById.values()) {
      const sourceOrder = document.documentId === moduleRuntimeContext.rootDocumentId
        ? sourceOrderByStatementIndex
        : new Map([...document.statementIdByStatementIndex.keys()].map((statementIndex) => [statementIndex, statementIndex] as const));
      sourceControlsByDocument.set(document.documentId, buildBindingControlMetadata(
        document.sourceLexicalNamespace.scopeIndex,
        document.statementIdByStatementIndex,
        sourceOrder
      ));
    }
  }
  const sourceControlsForDocument = (documentId: DocumentId | undefined) =>
    (documentId ? sourceControlsByDocument.get(documentId) : undefined) ?? sourceControls;
  const sourceScopeOfInstance = (context: InstanceContext) =>
    moduleRuntimeContext?.documentFor(context.instanceDocumentId)?.sourceLexicalNamespace.scopeIndex.scopeOfStatement.get(context.instance.statementIndex)
      ?? sourceScopeIndex?.scopeOfStatement.get(context.instance.statementIndex);
  const qualifyOwner = (
    owner: BindingControlOwner,
    path: readonly string[],
    iterations: ReadonlyMap<string, BindingInfo>,
    qualify: boolean
  ): BindingControlOwner => {
    if (!qualify) return owner;
    return owner.kind === "forGroup"
      ? {
          ...owner,
          ownerStatementId: moduleOwnerIdFor(path, owner.ownerStatementId),
          scopeId: moduleScopeIdFor(path, owner.scopeId),
          exitSourceOrder: scopeExitOrderById.get(moduleScopeIdFor(path, owner.scopeId)) ?? owner.exitSourceOrder,
          ...(iterations.get(owner.ownerStatementId)?.id
            ? { iterationBindingId: iterations.get(owner.ownerStatementId)!.id }
            : {})
        }
      : {
          ...owner,
          ownerStatementId: moduleOwnerIdFor(path, owner.ownerStatementId),
          scopeId: moduleScopeIdFor(path, owner.scopeId),
          exitSourceOrder: scopeExitOrderById.get(moduleScopeIdFor(path, owner.scopeId)) ?? owner.exitSourceOrder
        };
  };
  // A concrete Module invocation inherits the entire caller execution
  // chain, not just the immediate call site's lexical owners. Cache by
  // materialized path so arbitrarily nested definitions share the same
  // canonical outer-to-inner composition without requalifying ancestors.
  const invocationControls=new Map<string,readonly BindingControlOwner[]>();
  const invocationOwnerChainFor=(context:InstanceContext):readonly BindingControlOwner[]=>{
    const pending:InstanceContext[]=[];
    const seen=new Set<string>();
    let current:InstanceContext|undefined=context;
    while(current&&!invocationControls.has(current.key)){
      if(seen.has(current.key))throw Error("moduleScalarRuntime: cyclic materialized invocation control");
      seen.add(current.key);
      pending.push(current);
      current=current.parentKey?contextsByKey.get(current.parentKey):undefined;
    }
    let inherited=current?invocationControls.get(current.key)!:[];
    for(const call of pending.reverse()){
      const parent=call.parentKey?contextsByKey.get(call.parentKey):undefined;
      const sourceScope=sourceScopeOfInstance(call);
      const local=sourceScope?sourceControlsForDocument(call.instanceDocumentId).get(sourceScope)?.ownerChain??[]:[];
      inherited=[...inherited,...(parent?local.map(owner=>qualifyOwner(owner,parent.path,parent.iterations,true)):local)];
      invocationControls.set(call.key,inherited);
    }
    return inherited;
  };
  const controlForContextScope = (context: InstanceContext, sourceScopeId: string): BindingControlMetadata => {
    const sourceControl=sourceControlsForDocument(context.definitionDocumentId).get(sourceScopeId);
    const ownerChain=[
      ...invocationOwnerChainFor(context),
      ...(sourceControl?.ownerChain??[]).map(owner=>qualifyOwner(owner,context.path,context.iterations,true))
    ];
    const owner=ownerChain.at(-1);
    const scopeId=moduleScopeIdFor(context.path,sourceScopeId);
    return {
      scopeId,
      scopeExitSourceOrder:scopeExitOrderById.get(scopeId)??sourceControl?.scopeExitSourceOrder??events.length,
      ownerChain,
      kind:owner?.kind??"linear"
    };
  };
  // Every module binding uses its source lexical scope qualified by the call
  // path. The document control map is rebuilt by dslDocument && merged
  // separately; materialized module owners use the explicit qualified IDs.
  for (const context of contextsByKey.values()) {
    if (!contextIsReachable(context)) continue;
    for (const sourceScopeId of definitionScopeIdsForContext(context)) {
      controlByScopeId.set(moduleScopeIdFor(context.path, sourceScopeId), controlForContextScope(context, sourceScopeId));
    }
    const rootExit = scopeExitOrderById.get(context.scopeId) ?? events.length;
    if (!controlByScopeId.has(context.scopeId)) {
      const ownerChain=invocationOwnerChainFor(context);
      controlByScopeId.set(context.scopeId, {
        scopeId: context.scopeId,
        scopeExitSourceOrder: rootExit,
        ownerChain,
        kind: ownerChain.at(-1)?.kind??"linear"
      });
    }
  }
  const immutableForGroups = new Map<string, ImmutableForGroupPlan>();
  for (const context of contextsByKey.values()) {
    if (!contextIsReachable(context)) continue;
    for (const carry of context.definition.immutableCarries ?? []) {
      if (!carry.type || !carry.initializer || !carry.next) continue;
      const binding = context.carries.get(carry.bindingId);
      const initializer = binding ? moduleInitializers.get(binding.id) : undefined;
      const nextExpression = binding ? moduleCarryNextExpressions.get(binding.id) : undefined;
      if (!binding || !initializer || !nextExpression) continue;
      const ownerStatementId = moduleOwnerIdFor(context.path, carry.statementId);
      const owner = [...controlByScopeId.values()]
        .flatMap((control) => control.ownerChain)
        .find((candidate): candidate is Extract<BindingControlOwner, { kind: "forGroup" }> =>
          candidate.kind === "forGroup" && candidate.ownerStatementId === ownerStatementId
        );
      const fallbackScopeId = moduleScopeIdFor(context.path, `for:${carry.statementId}`);
      const fallbackExitSourceOrder = scopeExitOrderById.get(fallbackScopeId)
        ?? executionOrderForValue(context.path, carry.statementIndex);
      const executionOwner = owner
        ? {
            scopeId: owner.scopeId,
            exitSourceOrder: owner.exitSourceOrder,
            ...(owner.entrySourceOrder !== undefined ? { entrySourceOrder: owner.entrySourceOrder } : {}),
            iterationBindingId: moduleIterationIdFor(context.path, carry.statementId)
          }
        : {
            scopeId: fallbackScopeId,
            exitSourceOrder: Math.max(0, Math.floor(fallbackExitSourceOrder)),
            entrySourceOrder: executionPositionForValue(context.path, carry.statementIndex) - 0.5,
            iterationBindingId: moduleIterationIdFor(context.path, carry.statementId)
          };
      const existing = immutableForGroups.get(ownerStatementId);
      immutableForGroups.set(ownerStatementId, {
        ownerStatementId,
        executionOwner: existing?.executionOwner ?? executionOwner,
        carries: [
          ...(existing?.carries ?? []),
          {
            bindingId: binding.id,
            nextBindingId: moduleCarryBindingIdFor(
              context.path,
              `binding:next:${carry.statementId}:${carry.nextStatementIndex}`
            ),
            initializer,
            declaredType: carry.type,
            nextExpression,
            nextSourceOrder: executionOrderForValue(context.path, carry.nextStatementIndex)
          }
        ],
        ...(existing?.geometryCarries ? { geometryCarries: existing.geometryCarries } : {}),
        ...(existing?.collectionCarries ? { collectionCarries: existing.collectionCarries } : {}),
        ...(existing?.geometryCollectionCarries ? { geometryCollectionCarries: existing.geometryCollectionCarries } : {})
      });
    }
    for (const carry of geometryCollectionCarryInputs) {
      if ((carry.ownerDocumentId ?? rootDocumentId) !== (context.definitionDocumentId ?? rootDocumentId)) continue;
      const body = context.definition.bodyStatements.find((candidate) => candidate.statementId === carry.ownerStatementId);
      if (!body || body.statementKind !== "element") continue;
      const sourceStatement = moduleRuntimeContext?.documentFor(context.definitionDocumentId)?.statements[carry.ownerStatementIndex]
        ?? statements[carry.ownerStatementIndex];
      if (
        sourceStatement?.kind !== "element" ||
        sourceStatement.type !== "forGroup" ||
        !sourceStatement.forCarries?.some((candidate) => candidate.name === carry.carryName)
      ) continue;
      const sourceForContext = (source: ImmutableGeometryCollectionCarry["initializer"]) =>
        source.kind === "value"
          ? { kind: "value" as const, valueId: collectionValueIdFor(source.valueId, context) }
          : source;
      const ownerStatementId = moduleOwnerIdFor(context.path, carry.ownerStatementId);
      const owner = [...controlByScopeId.values()]
        .flatMap((control) => control.ownerChain)
        .find((candidate): candidate is Extract<BindingControlOwner, { kind: "forGroup" }> =>
          candidate.kind === "forGroup" && candidate.ownerStatementId === ownerStatementId
        );
      const fallbackScopeId = moduleScopeIdFor(context.path, `for:${carry.ownerStatementId}`);
      const fallbackExitSourceOrder = scopeExitOrderById.get(fallbackScopeId)
        ?? executionOrderForValue(context.path, carry.ownerStatementIndex);
      const executionOwner = owner
        ? {
            scopeId: owner.scopeId,
            exitSourceOrder: owner.exitSourceOrder,
            ...(owner.entrySourceOrder !== undefined ? { entrySourceOrder: owner.entrySourceOrder } : {}),
            iterationBindingId: moduleIterationIdFor(context.path, carry.ownerStatementId)
          }
        : {
            scopeId: fallbackScopeId,
            exitSourceOrder: Math.max(0, Math.floor(fallbackExitSourceOrder)),
            entrySourceOrder: executionPositionForValue(context.path, carry.ownerStatementIndex) - 0.5,
            iterationBindingId: moduleIterationIdFor(context.path, carry.ownerStatementId)
          };
      const bindingId = moduleCarryBindingIdFor(context.path, carry.bindingId);
      const projectedCarry: ImmutableGeometryCollectionCarry = {
        bindingId,
        collectionValueId: collectionValueIdFor(carry.collectionValueId, context),
        initializer: sourceForContext(carry.initializer),
        next: sourceForContext(carry.next),
        declaredType: carry.declaredType,
        nextSourceOrder: executionOrderForValue(context.path, carry.nextSourceOrder)
      };
      const existing = immutableForGroups.get(ownerStatementId);
      const geometryCollectionCarries = [...(existing?.geometryCollectionCarries ?? [])]
        .filter((candidate) => candidate.bindingId !== bindingId);
      geometryCollectionCarries.push(projectedCarry);
      immutableForGroups.set(ownerStatementId, {
        ownerStatementId,
        executionOwner: existing?.executionOwner ?? executionOwner,
        carries: existing?.carries ?? [],
        ...(existing?.geometryCarries ? { geometryCarries: existing.geometryCarries } : {}),
        ...(existing?.collectionCarries ? { collectionCarries: existing.collectionCarries } : {}),
        geometryCollectionCarries
      });
    }
  }
  const capturedCarryGeometryValues = new Set<string>();
  const moduleGeometryTargetFor = (
    context: InstanceContext,
    reference: import("../dsl/moduleSemanticTypes").ModuleGeometryReferenceSemantic,
    expectedGeometryType: ModuleGeometryInterfaceType
  ): ScalarExpressionResolvedGeometryTarget | undefined => {
    if (!reference.target || !moduleGeometryRuntime) return undefined;
    if (expectedGeometryType === "point" && reference.target.kind === "collectionIndex") {
      return pointCarryCollectionTarget(reference, context);
    }
    return resolvedGeometryBuiltinForContext({
      builtinName: "immutable-carry",
      callSpan: reference.span,
      argumentIndex: 0,
      span: reference.span,
      expectedGeometryType: reference.expectedGeometryKind,
      reference
    }, context, expectedGeometryType);
  };
  for (const context of contextsByKey.values()) {
    if (!contextIsReachable(context)) continue;
    for (const carry of context.definition.immutableCarries ?? []) {
      if (carry.type || !carry.geometryInitializer || (!carry.geometryNext && !carry.geometryNextExpression)) continue;
      if (!isDslGeometryValueType(carry.valueType)) continue;
      const expectedGeometryType = carry.valueType.kind;
      const initializerTarget = moduleGeometryTargetFor(context, carry.geometryInitializer, expectedGeometryType);
      let nextTarget: ImmutableGeometryCarryTargetPlan | undefined = carry.geometryNext
        ? moduleGeometryTargetFor(context, carry.geometryNext, expectedGeometryType)
        : undefined;
      const nextProgramId = `geometry-carry-next:${encodeURIComponent(carry.bindingId)}:root`;
      const selectedReference = carry.geometryNextExpression?.kind === "reference" &&
        expectedGeometryType === "point" && carry.geometryNextExpression.reference.target?.kind === "collectionIndex"
        ? pointCarryCollectionTarget(carry.geometryNextExpression.reference, context) : undefined;
      if (selectedReference) nextTarget = selectedReference;
      const nextProgram = carry.geometryNextExpression && !selectedReference
        ? lowerGeometryValueExpression({
            statementId: nextProgramId, statementIndex: carry.nextStatementIndex, name: carry.name,
            declaredInterfaceType: expectedGeometryType, ownerModuleDefinitionStatementId: context.definition.statementId,
            ownerModuleDefinitionStatementIndex: context.definition.statementIndex, exported: false,
            initializer: null, construction: null, valueExpression: carry.geometryNextExpression, backingTarget: null
          }, carry.geometryNextExpression, context, executionPositionForValue(context.path, carry.nextStatementIndex))
        : nextTarget ? { kind: "reference" as const, target: nextTarget } : undefined;
      if (nextProgram) {
        const captured = captureGeometryCarryProgram(nextProgram, geometryValueProgram,
          carry.statementIndex, context.path,
          moduleRuntimeContext?.documentFor(context.definitionDocumentId)?.statements ?? statements, capturedCarryGeometryValues);
        nextTarget = captured.kind === "reference" && captured.target.kind !== "geometryInputTarget"
          ? captured.target
          : {
              kind: "geometryValueConstruction", sourceStatementId: nextProgramId,
              sourceStatementIndex: carry.nextStatementIndex, occurrence: { sourceStatementId: nextProgramId, instancePath: context.path },
              geometryType: expectedGeometryType, construction: captured
            };
      }
      if (!initializerTarget || !nextTarget) continue;
      const ownerStatementId = moduleOwnerIdFor(context.path, carry.statementId);
      const owner = [...controlByScopeId.values()]
        .flatMap((control) => control.ownerChain)
        .find((candidate): candidate is Extract<BindingControlOwner, { kind: "forGroup" }> =>
          candidate.kind === "forGroup" && candidate.ownerStatementId === ownerStatementId
        );
      const definitionScopeIndex = moduleRuntimeContext?.documentFor(context.definitionDocumentId)?.sourceLexicalNamespace.scopeIndex ?? sourceScopeIndex;
      const loopScopeId = `for:${carry.statementId}`;
      const isInsideLoopScope = (statementIndex: number): boolean => {
        let scopeId = definitionScopeIndex?.scopeOfStatement.get(statementIndex);
        while (scopeId) {
          if (scopeId === loopScopeId) return true;
          scopeId = definitionScopeIndex?.scopes.get(scopeId)?.parentId ?? undefined;
        }
        return false;
      };
      const firstPostLoopBindingOrder = [...context.locals.values()]
        .filter((local) => local.statementIndex > carry.statementIndex && !isInsideLoopScope(local.statementIndex))
        .map((local) => eventOrderByBindingId.get(local.id))
        .filter((order): order is number => order !== undefined)
        .sort((left, right) => left - right)[0];
      const executionExitSourceOrder = firstPostLoopBindingOrder === undefined ? undefined : firstPostLoopBindingOrder - 0.5;
      const executionOwner = owner
        ? {
            scopeId: owner.scopeId,
            exitSourceOrder: executionExitSourceOrder === undefined ? owner.exitSourceOrder : Math.min(owner.exitSourceOrder, executionExitSourceOrder),
            ...(owner.entrySourceOrder !== undefined ? { entrySourceOrder: owner.entrySourceOrder } : {}),
            iterationBindingId: moduleIterationIdFor(context.path, carry.statementId)
          }
        : {
            scopeId: moduleScopeIdFor(context.path, loopScopeId),
            exitSourceOrder: scopeExitOrderById.get(moduleScopeIdFor(context.path, loopScopeId))
              ?? executionOrderForValue(context.path, carry.statementIndex),
            entrySourceOrder: executionOrderForValue(context.path, carry.statementIndex),
            iterationBindingId: moduleIterationIdFor(context.path, carry.statementId)
          };
      // Geometry and scalar carry targets use the same stable ordinal-based
      // Source binding; the spelling must not affect materialized identity.
      const bindingId = moduleCarryBindingIdFor(context.path, carry.bindingId);
      const existing = immutableForGroups.get(ownerStatementId);
      immutableForGroups.set(ownerStatementId, {
        ownerStatementId,
        executionOwner: existing?.executionOwner ?? executionOwner,
        carries: existing?.carries ?? [],
        ...(existing?.collectionCarries ? { collectionCarries: existing.collectionCarries } : {}),
        ...(existing?.geometryCollectionCarries ? { geometryCollectionCarries: existing.geometryCollectionCarries } : {}),
        geometryCarries: [
          ...(existing?.geometryCarries ?? []).filter((candidate) => candidate.bindingId !== bindingId),
          {
            bindingId,
            declaredType: carry.valueType,
            initializerTarget,
            nextTarget,
            nextSourceOrder: executionOrderForValue(context.path, carry.nextStatementIndex)
          }
        ]
      });
    }
  }
  const moduleCollectionValueIds = new Set([
    ...(documentScalarProgram?.collectionValues ?? []).map((value) => value.valueId),
    ...moduleCollectionValues.map((value) => value.valueId)
  ]);
  for (const context of contextsByKey.values()) {
    if (!contextIsReachable(context)) continue;
    for (const carry of collectionCarryInputsForContext(context)) {
      const body = context.definition.bodyStatements.find((candidate) => candidate.statementId === carry.ownerStatementId);
      if (!body || body.statementKind !== "element") continue;
      const sourceStatement = moduleRuntimeContext?.documentFor(context.definitionDocumentId)?.statements[carry.ownerStatementIndex]
        ?? statements[carry.ownerStatementIndex];
      if (
        sourceStatement?.kind !== "element" ||
        sourceStatement.type !== "forGroup" ||
        !sourceStatement.forCarries?.some((candidate) => candidate.name === carry.carryName)
      ) continue;
      const collectionValueId = collectionValueIdFor(carry.collectionValueId, context);
      const initializerValueId = collectionValueIdFor(carry.initializerValueId, context);
      const nextValueId = collectionValueIdFor(carry.nextValueId, context);
      if (!moduleCollectionValueIds.has(initializerValueId) || !moduleCollectionValueIds.has(nextValueId)) continue;

      const ownerStatementId = moduleOwnerIdFor(context.path, carry.ownerStatementId);
      const owner = [...controlByScopeId.values()]
        .flatMap((control) => control.ownerChain)
        .find((candidate): candidate is Extract<BindingControlOwner, { kind: "forGroup" }> =>
          candidate.kind === "forGroup" && candidate.ownerStatementId === ownerStatementId
        );
      const fallbackScopeId = moduleScopeIdFor(context.path, `for:${carry.ownerStatementId}`);
      const fallbackExitSourceOrder = scopeExitOrderById.get(fallbackScopeId)
        ?? executionOrderForValue(context.path, carry.ownerStatementIndex);
      const executionOwner = owner
        ? {
            scopeId: owner.scopeId,
            exitSourceOrder: owner.exitSourceOrder,
            ...(owner.entrySourceOrder !== undefined ? { entrySourceOrder: owner.entrySourceOrder } : {}),
            iterationBindingId: moduleIterationIdFor(context.path, carry.ownerStatementId)
          }
        : {
            scopeId: fallbackScopeId,
            exitSourceOrder: Math.max(0, Math.floor(fallbackExitSourceOrder)),
            entrySourceOrder: executionPositionForValue(context.path, carry.ownerStatementIndex) - 0.5,
            iterationBindingId: moduleIterationIdFor(context.path, carry.ownerStatementId)
          };
      const bindingId = moduleCarryBindingIdFor(context.path, carry.bindingId);
      const projectedCarry: ImmutableCollectionCarry = {
        bindingId,
        collectionValueId,
        initializerValueId,
        nextValueId,
        declaredType: carry.declaredType,
        nextSourceOrder: executionOrderForValue(context.path, carry.nextSourceOrder)
      };
      const existing = immutableForGroups.get(ownerStatementId);
      const collectionCarries = [...(existing?.collectionCarries ?? [])]
        .filter((candidate) => candidate.bindingId !== bindingId);
      collectionCarries.push(projectedCarry);
      immutableForGroups.set(ownerStatementId, {
        ownerStatementId,
        executionOwner: existing?.executionOwner ?? executionOwner,
        carries: existing?.carries ?? [],
        ...(existing?.geometryCarries ? { geometryCarries: existing.geometryCarries } : {}),
        collectionCarries,
        ...(existing?.geometryCollectionCarries ? { geometryCollectionCarries: existing.geometryCollectionCarries } : {})
      });
    }
  }
  // A carried collection is published by a validated immutable-for plan,
  // not a scalar-program literal/alias node. Root collection iteration uses
  // the same union of materialized collection nodes and final carry values.
  // Build the iteration metadata only after all Module carry plans exist.
  const materializedCollectionValueIds = new Set([
    ...(scalarProgram.collectionValues ?? []).map((value) => value.valueId),
    ...geometryCollectionNodesByValueId.keys(),
    ...[...immutableForGroups.values()].flatMap(plan=>[...plan.collectionCarries??[],...plan.geometryCollectionCarries??[]].map(carry=>carry.collectionValueId))
  ]);
  const moduleLocalOptionalRecordIterations: ModuleLocalOptionalRecordIteration[] = [];
  const explicitNoneIterationMembers: ScalarProgramCollection[] = [];
  const moduleRecordIterationAuthority: ModuleRecordIterationAuthority[] = [];
  const usedRequiredModuleRecordCallers = new Set<string>();
  const materializedForGroupCollectionSourcesByElementId = new Map<ElementId, MaterializedForGroupCollectionSource>();
  const recordIterationDeclarations = new Map<string,RecordIterationAuthoredArray>();
  const addRecordIterationDeclarations=(context:InstanceContext|null)=>{
    const namespace=context?sourceNamespaceForContext(context):sourceNamespace;
    for(const source of namespace?.geometryArraySemanticAnalysis?.genericValues??[]){
      if(source.ownerModuleDefinitionStatementIndex!==(context?.definition.statementIndex??null))continue;
      const valueId=collectionValueIdFor(source.statementId,context);
      recordIterationDeclarations.set(valueId,{valueId,source,path:context?.path??[],records:namespace?.recordSemanticAnalysis});
    }
  };
  addRecordIterationDeclarations(null);
  for(const context of contextsByKey.values())addRecordIterationDeclarations(context);
  for (const entry of moduleMaterialization.executionStatements) {
    if (entry.type !== "forGroup" || entry.runtimeIdentity?.kind !== "moduleBody") continue;
    const context = contextsByKey.get(pathKey(entry.runtimeInstancePath ?? entry.instancePath));
    if (!context || !contextIsReachable(context)) continue;
    const body = context.definition.bodyStatements.find((candidate) => candidate.statementId === entry.sourceStatementId);
    if (!body || !moduleBodyStatementIsReachable(context, body)) continue;
    if (entry.statement.kind !== "element" || entry.statement.type !== "forGroup" || !entry.statement.forSource) continue;

    const iterationNamespace = sourceNamespaceForContext(context);
    if (!iterationNamespace) continue;
    const sourceReceipt=moduleIterationSourceReceipt(context,entry.sourceStatementIndex,entry.statement.forSource);
    if(!sourceReceipt)continue;
    const {valueType,sourceValueId,sourceStatementIndex}=sourceReceipt;
    let rootOptionalGeometryArgument: MaterializedForGroupCollectionSource["rootOptionalGeometryArgument"];
    if(sourceReceipt.kind==="parameter"&&isDslArrayValueType(valueType)){
      const parameter=sourceReceipt.parameter;
      const optionalElement = isDslOptionalValueType(valueType.elementType) ? valueType.elementType.valueType : undefined;
      if (!context.parentKey && isDslGeometryValueType(optionalElement) &&
          (optionalElement.kind === "point" || context.definitionDocumentId === context.instanceDocumentId)) {
        const binding = context.instance.parameterBindings.find((candidate) => candidate.parameterIndex === parameter.parameterIndex);
        if (binding?.value?.kind === "collection") {
          rootOptionalGeometryArgument = {
            valueId: collectionValueIdFor(binding.value.targetValueId, null),
            geometryType: optionalElement.kind
          };
        }
      }
    }
    if (!isDslArrayValueType(valueType)) continue;

    const iterationSourceValueId = collectionValueIdFor(sourceValueId, context);
    if (!materializedCollectionValueIds.has(iterationSourceValueId)) continue;
    const iterationElementType = scalarExpressionTypeOfDslValueType(valueType.elementType);
    const recordRead = moduleRecordReads.get(entry.runtimeElementId);
    let wholeRecordNominal: typeof valueType.elementType | undefined;
    const nominal = recordRead?.optionalMemberValueIds ? dslRequiredValueTypeOf(valueType.elementType) : valueType.elementType;
    const typeIdentity = nominal?.kind === "record" ? nominal.identity : undefined;
    const iteration = context.iterations.get(body.statementId);
    // A whole Record alias and a direct field read share the selected loop
    // binder. Derive the actual ordered source from its typed declaration.
    // Legacy direct-field authority is retained during migration and will
    // be removed once all its consumers use the same frame.
    let canonicalFrameInstalled=false;
    const frameNominal=dslRequiredValueTypeOf(valueType.elementType);
    if (iteration && !recordRead && frameNominal?.kind==="record" && frameNominal.identity) {
      const nominalId=frameNominal.identity,optional=isDslOptionalValueType(valueType.elementType);
      const binder=recordIterationBinderValueIdFor(iteration.id);
      const graph=scalarProgram.collectionValues??[];
      if (graph.some(value=>value.kind==="alias"&&value.targetValueId===binder||value.kind==="recordField"&&value.sourceValueId===binder)) {
        const selectedProjection=!optional?projectSelectedRecordIterationSource(graph,recordIterationDeclarations,iterationSourceValueId,nominalId):null;
        if(selectedProjection){scalarProgram.collectionValues=selectedProjection;canonicalFrameInstalled=true;}
        const selectedSource=canonicalFrameInstalled?null:recordCollectionSourceFor(sourceValueId,context);
        const sourceAnalysis=selectedSource?.context?sourceNamespaceForContext(selectedSource.context)?.recordSemanticAnalysis:sourceNamespace?.recordSemanticAnalysis;
        if(selectedSource?.sourceValueId&&selectedSource.value.kind==="literal"){
          const members=recordIterationLiteralMembers(selectedSource.sourceValueId,selectedSource.value,sourceAnalysis,nominalId,optional);
          const refs=members?.map(member=>({
            kind:"recordReference" as const,typeIdentity:nominalId,
            targetValueId:recordValueCollectionIdFor(selectedSource.context?.path??[],member.kind==="none"?member.statementId:member.value.statementId),
            origin:member.kind==="none"?"none" as const:member.inline?"inline" as const:"named" as const,
            explicitNone:member.kind==="none"
          }));
          const actualSource=collectionValueIdFor(selectedSource.sourceValueId,selectedSource.context);
          if(refs?.every(member=>member.explicitNone||materializedCollectionValueIds.has(member.targetValueId))&&graph.some(value=>value.valueId===actualSource)){
            for(const member of refs){
              if(member.explicitNone&&!materializedCollectionValueIds.has(member.targetValueId)){
                explicitNoneIterationMembers.push({kind:"none",valueId:member.targetValueId});
                materializedCollectionValueIds.add(member.targetValueId);
              }
            }
            scalarProgram.collectionValues=graph.map(value=>value.valueId===actualSource?{
              valueId:actualSource,kind:"literal",members:refs.map(({kind,typeIdentity,targetValueId,origin})=>({kind,typeIdentity,targetValueId,origin}))
            }:value);
            canonicalFrameInstalled=true;
          }
        }
      }
    }
    if (!canonicalFrameInstalled && iteration && !context.parentKey && context.definitionDocumentId === context.instanceDocumentId &&
        sourceReceipt.kind === "declaration" && sourceReceipt.declaration.statement.kind === "typedDeclaration" &&
        sourceReceipt.declaration.statement.enclosing?.statementIndex === context.definition.statementIndex &&
        entry.statement.enclosing?.statementIndex === context.definition.statementIndex &&
        sourceReceipt.declaration.statementIndex < body.statementIndex &&
        isDslOptionalValueType(valueType.elementType) && valueType.elementType.valueType.kind === "record") {
      const localSource = iterationNamespace.geometryArraySemanticAnalysis?.genericValuesByStatementId.get(sourceValueId);
      const nominal = localSource && dslRequiredValueTypeOf(localSource.valueType.elementType);
      const nominalId = nominal?.kind === "record" ? nominal.identity : undefined;
      const localRecords = iterationNamespace.recordSemanticAnalysis;
      const authoredStatements = moduleRuntimeContext?.documentFor(context.definitionDocumentId)?.statements ?? statements;
      if (nominalId && localSource?.value?.kind === "literal" && localRecords) {
        const aliases = [...localRecords.valuesByStatementId.values()].filter(alias =>
          authoredStatements[alias.statementIndex]?.enclosing?.statementIndex === body.statementIndex &&
          alias.reference?.iterationStatementId === body.statementId && alias.reference.targetTypeIdentity === nominalId &&
          alias.typeIdentity === nominalId && isDslOptionalValueType(alias.declaredValueType) &&
          alias.declaredValueType.valueType.kind === "record" && alias.declaredValueType.valueType.identity === nominalId &&
          alias.constructor === null && alias.valueExpression === null);
        const receipt = recordIterationLiteralMembers(sourceValueId, localSource.value, localRecords, nominalId, true);
        const members = receipt?.map(member => {
          const valueId = recordValueCollectionIdFor(context.path, member.kind === "none" ? member.statementId : member.value.statementId);
          return member.kind === "none" ? { valueId, explicitNone: true }
            : member.inline && member.value.constructor && materializedCollectionValueIds.has(valueId)
              ? { valueId, explicitNone: false } : undefined;
        });
        if (aliases.length === 1 && members && members.every(member => member !== undefined)) {
          const alias = aliases[0]!;
          const aliasValueId = recordValueCollectionIdFor(context.path, alias.statementId);
          const graph = scalarProgram.collectionValues ?? [];
          const leftAliasIds = new Set(graph.filter(value => value.kind === "alias" && value.targetValueId === aliasValueId).map(value => value.valueId));
          if (graph.some(value => value.kind === "coalesce" && leftAliasIds.has(value.leftValueId))) {
            wholeRecordNominal = localSource.valueType.elementType;
            for (const member of members) {
              if (!member.explicitNone || materializedCollectionValueIds.has(member.valueId)) continue;
              explicitNoneIterationMembers.push({ valueId: member.valueId, kind: "none" });
              materializedCollectionValueIds.add(member.valueId);
            }
            moduleLocalOptionalRecordIterations.push({
              elementId: entry.runtimeElementId, ownerId: moduleOwnerIdFor(context.path, body.statementId),
              iterationBindingId: iteration.id, instancePath: context.path, definitionId: context.definition.statementId,
              authoredLoopId: body.statementId, sourceStatementId: sourceValueId, sourceValueId: iterationSourceValueId,
              source: entry.statement.forSource, sourceOrder: executionPositionForValue(context.path, sourceStatementIndex),
              aliasStatementId: alias.statementId, aliasValueId,
              typeIdentity: nominalId, memberValueIds: members.map(member => member.valueId)
            });
          }
        }
      }
    }
    const fields = typeIdentity && recordRead && iteration ? [...recordRead.fields.values()] : undefined;
    if (fields && typeIdentity && recordRead && iteration) {
      if (!recordRead.optionalMemberValueIds) {
        usedRequiredModuleRecordCallers.add(recordRead.callerSourceValueId);
        if (recordRead.directNumericIterationValueId) usedRequiredModuleRecordCallers.add(recordRead.directNumericIterationValueId);
      }
      moduleRecordIterationAuthority.push({
        elementId: entry.runtimeElementId, ownerId: moduleOwnerIdFor(context.path, body.statementId),
        iterationBindingId: iteration.id, parameterValueId: iterationSourceValueId,
        instancePath: context.path, definitionId: context.definition.statementId,
        parameterIndex: recordRead.parameterIndex, authoredLoopId: body.statementId,
        callerSourceValueId: recordRead.callerSourceValueId, source: entry.statement.forSource,
        sourceOrder: executionPositionForValue(context.path, sourceStatementIndex),
        typeIdentity, numericFields: fields.map(field => field.fieldIndex)
      });
    }
    materializedForGroupCollectionSourcesByElementId.set(entry.runtimeElementId, {
      iterationSourceValueId: recordRead?.directNumericIterationValueId ?? iterationSourceValueId,
      iterationSourceOrder: executionPositionForValue(context.path, sourceStatementIndex),
      iterationElementValueType: wholeRecordNominal ?? valueType.elementType,
      ...(fields && typeIdentity ? { iterationRecordProjection: { typeIdentity, fields, ...(recordRead?.optionalMemberValueIds ? { optionalMemberValueIds: recordRead.optionalMemberValueIds } : {}) } } : {}),
      ...(iterationElementType ? { iterationElementType } : {}),
      ...(rootOptionalGeometryArgument ? { rootOptionalGeometryArgument } : {})
    });
  }
  if (explicitNoneIterationMembers.length) {
    scalarProgram.collectionValues = [...scalarProgram.collectionValues ?? [], ...explicitNoneIterationMembers];
  }
  // Project the compiler-owned Module loop boundary after carry overrides
  // have been applied, so runtime owner joins and the graph's owner snapshot
  // are derived from the same control metadata.
  for (const context of contextsByKey.values()) {
    if (!contextIsReachable(context)) continue;
    for (const body of context.definition.bodyStatements) {
      if (!moduleBodyStatementIsReachable(context, body) || body.statementKind !== "element") continue;
      const runtime = bodyRuntimeEntry(context, body);
      if (!runtime) continue;
      const sourceStatement = moduleRuntimeContext?.documentFor(context.definitionDocumentId)?.statements[body.statementIndex] ?? statements[body.statementIndex];
      const sourceOwnerKind = sourceStatement?.kind === "element" ? sourceStatement.type : null;
      if (sourceOwnerKind !== "conditionalGroup" && sourceOwnerKind !== "forGroup") continue;
      const qualifiedOwnerId = moduleOwnerIdFor(context.path, body.statementId);
      const owner = [...controlByScopeId.values()]
        .flatMap((control) => control.ownerChain)
        .find((candidate) => candidate.ownerStatementId === qualifiedOwnerId &&
          candidate.kind === (sourceOwnerKind === "forGroup" ? "forGroup" : "conditionalBranch"));
      if (sourceOwnerKind === "conditionalGroup") {
        if (owner?.kind === "conditionalBranch") conditionalOwnerStatementIdByElementId.set(runtime.elementId, owner.ownerStatementId);
        continue;
      }

      const immutableForGroup = immutableForGroups.get(qualifiedOwnerId);
      const immutableExecutionOwner = immutableForGroup?.ownerStatementId === qualifiedOwnerId
        ? immutableForGroup.executionOwner
        : undefined;
      // Keep ordinary control metadata authoritative when it exists. The
      // canonical immutable-for plan supplies the same qualified loop owner
      // only for carry-only loops without an ordinary control owner; downstream
      // owner validation still checks consistency when both sources exist.
      const projectedOwner = owner?.kind === "forGroup"
        ? owner
        : immutableExecutionOwner
          ? {
              kind: "forGroup" as const,
              ownerStatementId: qualifiedOwnerId,
              ...immutableExecutionOwner
            }
          : undefined;
      if (projectedOwner) {
        forGroupMutationOwnerByElementId.set(runtime.elementId, { ...projectedOwner, elementId: runtime.elementId });
      }
    }
  }

  const scalarExecutionPositionByRuntimeElementId = new Map<ElementId, number>();
  const lastScalarExecutionPositionByExecutionUnit = new Map<number, number>();
  for (const entry of moduleMaterialization.executionStatements) {
    const scalarExecutionPosition = elementOrderById.get(entry.runtimeElementId);
    if (scalarExecutionPosition !== undefined) {
      scalarExecutionPositionByRuntimeElementId.set(entry.runtimeElementId, scalarExecutionPosition);
      lastScalarExecutionPositionByExecutionUnit.set(entry.executionUnitStatementIndex, scalarExecutionPosition);
      continue;
    }

    if (!entry.runtimeIdentity) {
      throw new Error(`moduleScalarRuntime: missing scalar execution position for root element ${entry.runtimeElementId}`);
    }
    const context = contextsByKey.get(pathKey(entry.runtimeInstancePath ?? entry.instancePath));
    const body = entry.runtimeIdentity.kind === "moduleBody"
      ? context?.definition.bodyStatements.find((candidate) => candidate.statementId === entry.sourceStatementId)
      : undefined;
    if (!context || (contextIsReachable(context) && (!body || moduleBodyStatementIsReachable(context, body)))) {
      throw new Error(`moduleScalarRuntime: missing scalar execution position for reachable materialized element ${entry.runtimeElementId}`);
    }

    // Unreachable materialized placeholders must not advance the scalar
    // cursor into a later concrete module instance before their conditional
    // owner has been evaluated. Reuse only the latest position already seen
    // in this execution unit; borrowing from another unit would change the
    // mutation timeline for the placeholder.
    const lastScalarExecutionPosition = lastScalarExecutionPositionByExecutionUnit.get(entry.executionUnitStatementIndex);
    if (lastScalarExecutionPosition === undefined) {
      throw new Error(
        `moduleScalarRuntime: unreachable materialized element ${entry.runtimeElementId} has no prior scalar execution position in execution unit ${entry.executionUnitStatementIndex}`
      );
    }
    scalarExecutionPositionByRuntimeElementId.set(entry.runtimeElementId, lastScalarExecutionPosition);
  }

  const materializedStylePaintSites: MaterializedStylePaintSite[] = [];
  const appendStylePaintSite = (site: import("../dsl/moduleSemanticTypes").ModuleStylePaintSite, context?: InstanceContext) => {
    if (site.ownerDefinitionStatementId !== context?.definition.statementId) return;
    const read = lowerCollectionScalar(site.expression, context);
    const optionalStringBinding = (node: TypedScalarExpression) => node.kind === "reference" &&
      node.bindingId !== null && node.type?.kind === "optional" && node.type.valueType.kind === "string";
    const optionalPaint = !site.fallback && read.type?.kind === "optional" && read.type.valueType.kind === "string" &&
      ((read.kind === "reference" && optionalStringBinding(read)) ||
        (read.kind === "binary" && read.operator === "??" && optionalStringBinding(read.left) && optionalStringBinding(read.right)));
    const donorPaint = read.kind === "geometryProperty" && !!read.type &&
      (read.property === "style.color" || read.property === "style.fill") &&
      (!!read.elementId || !!read.forGroupOccurrenceTemplateElementId) && read.targetSourceOrder !== null;
    if (!optionalPaint && !donorPaint) {
      const source = context && moduleRuntimeContext?.documentFor(context.definitionDocumentId);
      const owner = (source?.statements ?? statements)[site.statementIndex];
      const physicalSpan = owner?.payloadPhysicalSpans?.value;
      const range = physicalSpan?.segments.length === 1 ? physicalSpan.segments[0] : undefined;
      unavailableAuthoredReadDiagnostics.push({
        severity: "error", code: site.expression.ast.kind === "reference" ? "style-const-unresolved" : "module-geometry-property-reference",
        message: "実効Styleを実行可能な参照先に解決できません。",
        line: owner?.line ?? 1, column: site.expression.ast.span.start + 1,
        ...(source?.sourceIdentity.kind === "dependency-saved"
          ? { exactSpanOnly: true, ...(range ? { location: { source: source.sourceIdentity, range } } : {}) }
          : { statementIndex: site.statementIndex, logicalSpan: site.expression.ast.span })
      });
      return;
    }
    const authored = sourceStyleIdentity(site.ownerStatementId, context?.definitionDocumentId ?? rootDocumentId);
    const scalarSourceName = read.kind === "reference" && read.bindingId !== null
      ? runtimeScalarSourceName(read.bindingId) : undefined;
    materializedStylePaintSites.push({
      styleIdentity: context ? stylePaintIdentity(authored, context.path) : authored,
      key: site.key,
      read,
      ...(scalarSourceName ? { scalarSourceName } : {}),
      ...(site.fallback ? { fallback: site.fallback.color } : {})
    });
  };
  for (const site of moduleSemanticAnalysis.stylePaintSites ?? []) appendStylePaintSite(site);
  for (const context of contextsByKey.values()) {
    const analysis = moduleRuntimeContext?.analysisFor(context.definitionDocumentId) ?? moduleSemanticAnalysis;
    for (const site of analysis.stylePaintSites ?? []) appendStylePaintSite(site, context);
  }

  const diagnostics: DslDiagnostic[] = recordDefaultDiagnostics.concat(unavailableAuthoredReadDiagnostics, [...unresolvedGeometryEndpointArguments.values()].map(({ occurrence, owner }) => {
    const statement = owner?.documentStatementIndex === undefined
      ? undefined
      : moduleRuntimeContext?.documentFor(owner.documentId)?.statements[owner.documentStatementIndex] ??
        (owner.documentId === rootDocumentId ? statements[owner.documentStatementIndex] : undefined);
    const reference = occurrence.reference.source || "geometry endpoint";
    return {
      severity: "error",
      line: owner?.line ?? statement?.line ?? 1,
      column: 1,
      code: "builtin-geometry-target-unavailable",
      message: `組み込み関数「${occurrence.builtinName}」のgeometry endpoint「${reference}」を実行可能なtargetへ解決できません。直接参照できる対応済みのpath endpoint、または対応済みのModule exportを指定してください。`,
      ...(owner?.rootStatementIndex !== undefined
        ? { logicalSpan: occurrence.span, statementIndex: owner.rootStatementIndex }
        : {})
    };
  }));

  // Use the same resolved materialization and scope objects used for
  // lowering, rather than interpreting the spelling of generated binding IDs.
  const instanceIdByContextKey = new Map(
    moduleMaterialization.executionStatements.flatMap(entry => entry.origin?.kind === "moduleInstance"
      ? [[pathKey(entry.runtimeInstancePath ?? entry.instancePath), entry.runtimeElementId] as const] : [])
  );
  const instanceIdByScopeId = new Map<string, ElementId>();
  const moduleBindingOwnerById = new Map<BindingId, ElementId>();
  for (const context of contextsByKey.values()) {
    const owner = instanceIdByContextKey.get(context.key);
    if (owner === undefined) continue;
    instanceIdByScopeId.set(context.scopeId, owner);
    for (const info of context.iterations.values()) instanceIdByScopeId.set(info.scopeId, owner);
    // Geometry and collection carries are executable slots even when absent
    // from the scalar catalog. Join their existing compiled loop plan.
    for(const body of context.definition.bodyStatements){
      const plan=immutableForGroups.get(moduleOwnerIdFor(context.path,body.statementId));
      if(!plan)continue;
      for(const carry of [...plan.carries,...(plan.geometryCarries??[]),...(plan.collectionCarries??[]),...(plan.geometryCollectionCarries??[])])
        moduleBindingOwnerById.set(carry.bindingId,owner);
    }
  }
  for (const info of bindingInfoById.values()) {
    const owner = instanceIdByContextKey.get(info.contextKey);
    if (owner === undefined) continue; // Foreign source/root slot, not a call-local slot.
    instanceIdByScopeId.set(info.scopeId, owner);
    moduleBindingOwnerById.set(info.id, owner);
  }
  // Synthetic collection/record frame binders are admitted by the actual
  // materialized scope at their lowering site, not a parameter's alias name.
  for (const binding of bindingsById.values()) {
    const owner = instanceIdByScopeId.get(binding.effectiveScopeId);
    if (owner !== undefined && !moduleBindingOwnerById.has(binding.id)) moduleBindingOwnerById.set(binding.id, owner);
  }

  const geometryFrameOwnersFor = (sourceStatementIndex:number, instancePath:readonly string[]) => {
    const context=contextsByKey.get(pathKey(instancePath));
    const declarationDocument=moduleRuntimeContext?.documentFor(context?.definitionDocumentId);
    const scopeIndex=declarationDocument?.sourceLexicalNamespace.scopeIndex??sourceScopeIndex;
    const sourceScopeId=scopeIndex?.scopeOfStatement.get(sourceStatementIndex);
    return sourceScopeId
      ? context ? controlForContextScope(context,sourceScopeId) : sourceControls.get(sourceScopeId)
      : undefined;
  };
  const indicesBySourceIds = new Map<ReadonlyMap<number, string>, ReadonlyMap<string, number>>();
  const sourceIndexFor = (sourceIds: ReadonlyMap<number, string>, id: string) => {
    let index = indicesBySourceIds.get(sourceIds);
    if (!index) {
      index = new Map([...sourceIds].map(([statementIndex, statementId]) => [statementId, statementIndex]));
      indicesBySourceIds.set(sourceIds, index);
    }
    return index.get(id);
  };
  const attachCollectionFrameOwners = (node:GeometryInputCollectionNode):GeometryInputCollectionNode => {
    if(node.kind==="geometryValueMap"){
      const context=contextsByKey.get(pathKey(node.instancePath));
      const definitionDocument=moduleRuntimeContext?.documentFor(context?.definitionDocumentId);
      const sourceIds=definitionDocument?.statementIdByStatementIndex??stableStatementIdByIndex;
      const authoredId=authoredMapSourceIds.get(geometryValueOccurrenceKey({sourceStatementId:node.sourceStatementId,instancePath:node.instancePath}))??node.sourceStatementId;
      const index=sourceIndexFor(sourceIds,authoredId);
      const frameOwnerIds=index===undefined?[]:geometryFrameOwnersFor(index,node.instancePath)?.ownerChain
        .filter(owner=>owner.kind==="forGroup").map(owner=>owner.ownerStatementId)??[];
      return {...node,...(node.source.kind==="node"?{source:{...node.source,node:attachCollectionFrameOwners(node.source.node)}}:{}),
        ...(frameOwnerIds.length?{frameOwnerIds}:{})};
    }
    if(node.kind==="if")return {...node,thenBranch:attachCollectionFrameOwners(node.thenBranch),elseBranch:attachCollectionFrameOwners(node.elseBranch)};
    if(node.kind==="match")return {...node,arms:node.arms.map(arm=>({...arm,value:attachCollectionFrameOwners(arm.value)}))};
    if(node.kind==="coalesce")return {...node,leftBranch:attachCollectionFrameOwners(node.leftBranch),rightBranch:attachCollectionFrameOwners(node.rightBranch)};
    return node;
  };
  for(const [id,node] of geometryCollectionNodesByValueId)geometryCollectionNodesByValueId.set(id,attachCollectionFrameOwners(node));
  return {
    diagnostics,
    bindingAnalysis: combinedAnalysis,
    scalarProgram,
    rootCarryScalarInitializers:loweredRootCarryScalarInitializers,
    moduleBindingOwnerById,
    controlByScopeId,
    scalarExecutionPositionByRuntimeElementId,
    scalarExecutionPositionByStatementIndex: sourceOrderByStatementIndex,
    rootValueExecutionPositionForStatementIndex,
    scalarExecutionPositionByBindingId: sourceOrderByBindingId,
    materializedPropertyBindings,
    materializedNumericBindings,
    materializedTransformationNumericBindings,
    materializedTextTemplates,
    materializedStylePaintSites,
    rootOptionalTextHolesByStatementIndex,
    moduleLocalOptionalRecordIterations,
    moduleRecordIterationAuthority,
    moduleRequiredRecordCallerAuthority: [...requiredModuleRecordCallers.values()].filter(caller => usedRequiredModuleRecordCallers.has(caller.sourceValueId)),
    moduleOptionalRecordCallerAuthority: [...optionalModuleRecordCallers.values()],
    materializedForGroupCollectionSourcesByElementId,
    materializedConditionalGroupConditions,
    conditionalOwnerStatementIdByElementId,
    forGroupMutationOwnerByElementId,
    geometryValueProgram: geometryValueProgram.map(entry => {
      const control = geometryFrameOwnersFor(entry.sourceStatementIndex, entry.occurrence.instancePath);
      const frameOwnerIds = control?.ownerChain.filter(owner => owner.kind === "forGroup").map(owner => owner.ownerStatementId) ?? [];
      // The canonical execution chain includes both lexical owners and every
      // materialized caller's owners, for every immutable construction kind.
      const frameLocal = frameOwnerIds.length > 0;
      const conditionalLocal = control?.ownerChain.some(owner => owner.kind === "conditionalBranch");
      return capturedCarryGeometryValues.has(geometryValueOccurrenceKey(entry.occurrence)) || frameLocal || conditionalLocal
        ? { ...entry, lazy: true, ...(frameOwnerIds.length ? { frameOwnerIds } : {}) } : entry;
    }),
    geometryCarryOperandPrograms,
    geometryCarryPointCollectionTargets,
    geometryInputTargetsByRuntimeElementId,
    geometryInputAuthoredOccurrenceSitesByRuntimeElementId,
    lowerSelectedGeneratedExportInput: (source,statementIndex)=>{
      if(source.kind!=="forGroupOccurrenceSource"||!source.index||!source.currentPath?.length)return null;
      const lowered=lowerGeometryInputTarget(source);
      const sourceOrder=runtimeEventPositionForValue(source.currentPath,statementIndex);
      return lowered?.kind==="forGroupOccurrence"&&lowered.index&&Number.isFinite(sourceOrder)&&sourceOrder>lowered.targetSourceOrder
        ?{target:lowered,sourceOrder}:null;
    },
    parameterOccurrenceRequests,
    geometryCollectionNodesByValueId,
    immutableForGroups
  };
};
