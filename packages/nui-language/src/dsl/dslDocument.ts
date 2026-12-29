import { moduleRecordAliasCycles } from "./moduleRecordAliasDependencies";
import {hasAuthoredRecordIterationSource,projectSelectedRecordIterationSource,type RecordIterationAuthoredArray} from "../scalars/selectedRecordIterationSource";
import { emptyExtractRightDiagnosticSourceFor } from "./dslGeneratedReferenceSource";
import { hasGeometryBuiltinCall } from "../scalars/builtinGeometryArgumentResolution";
import { optionalMatchProjectionBinderId } from "../scalars/optionalMatchBinder";
import { projectGeometryCollectionAliases, attachGeometryCollectionLeafAuthority, collectGeometryRecordFieldViews } from "./geometryCollectionAliasProjection";
import { numericStaticTargetForGeometryValueStatement } from "./dslPureGeometryConstruction";
import { numericVacancySlotsFor,numericVacancyDiagnosticSourceFor } from "./dslNumericVacancySource";
import { isOrdinaryBlankReferenceArgument } from "./dslConstructionArgumentSource";
import { staticSourceOwnerForStatement } from "./sourceLexicalNamespaceIndex";
import { isStaticNamedAuthoredScope } from "./sourceOwnership";
import { compileGeometrySetEffectiveAttributes } from "./geometrySetEffectiveAttributes";
import { geometrySetPublicMemberDiagnostics } from "./geometrySetRuntimeSelection";
import { readableRecordFields } from "./recordSemanticAnalysis";
import { independentCompilerDiagnostics, type IndependentDiagnosticContext } from "./independentCompilerDiagnostics";
import { createGraphExternalNamespaceResolver } from "../document/multiDocumentImportGraph";
import { numericGeometryPropertySupportedByStaticTarget, numericGeometryStaticTargetForElementInDocument } from "../geometry/numericGeometryProperties";
import { documentRecordTypeIdentity } from "./recordSemanticAnalysis";
import {
  createElementNameContext,
  elementQualifiedNameParts,
  resolveElementName,
  type ElementNameContext
} from "../model/elementNames";
import type {
  CadElement,
  CadElementType,
  DrawingModifierBackground,
  DrawingModifierFill,
  DrawingModifierDefinition,
  ElementId,
  Layout,
  PrintOutput,
  SvgOutput,
  PointAnchor
} from "../types/geometry";
import type { ForGroupElement, GeometryInputCollectionNode, GeometryInputTarget } from "../model/cadDocumentTypes";
import { collectTransformationPrefixDeclarationsForSource, compileDslToElements, isPublicOutputLayerDiagnostic } from "./dslCompiler";
import { graphRootBezierKnotOwner } from "./moduleExecutionCompiler";
import { resolveTransformationStageSelection, type TransformationRecipe } from "./transformationRecipes";
import {
  buildRootScalarExecutionOrder,
  lowerScalarProgram,
  remapTypedExpressionSourceOrders,
  remapGeometryInputTargetSourceOrders
} from "../scalars/scalarProgram";
import { analyzeTypedDeclarations, type TypedDeclarationAnalysis } from "../scalars/typedDeclarationAnalysis";
import { resolveReferencesAtSites } from "../scalars/bindingResolution";
import { bindingIssuesToDiagnostics } from "../scalars/bindingIssueDiagnostics";
import { optionalCollectionMatchPresenceProjection } from "../scalars/expressionTypecheck";
import { exactPhysicalSpan, type DiagnosticSpanContext } from "./dslDiagnosticSpan";
import { compilePropertyBindings, propertyBindingOccurrenceKey, type ScalarValueSource } from "../scalars/propertyBindingCompiler";
import {
  compileNumericBindings,
  type CompiledNumericBinding,
  type CompiledTransformationNumericBinding,
  type NumericBindingConsumerReference
} from "../scalars/numericBindingCompiler";
import { compileConditionalGroupConditions } from "../scalars/conditionalGroupConditionCompiler";
import {
  buildBindingControlMetadata,
  buildBindingVersionGraph,
  geometryCollectionCarrySourceIdFor,
  rootIterationRecordAliasValueId,
  recordIterationBinderValueIdFor,
  type ImmutableGeometryCarryTargetPlan,
  type BindingVersionGraph
} from "../scalars/bindingVersions";
import { createRecordIterationFrameResolver, createRecordIterationMemberSourceResolver, recordIterationSourceAuthorityFor, recordIterationSourceProofIds, type RecordIterationSourceAuthority } from "../scalars/recordIterationFrame";
import { compileTextTemplates, type TextTemplateAst } from "../scalars/textTemplate";
import { projectLocalNameOfCall } from "./dslReferenceNameSemantics";
import { buildTypedDependencyGraph, typedDependencyEndpointId, type TypedDependencyGraph } from "../scalars/typedDependencyGraph";
import { compileImmutableCarries, type ImmutableCarryCompilation } from "../scalars/immutableCarryCompiler";
import { captureGeometryCarryProgram, isLoopLocalGeometryValue } from "./geometryCarryProgramCapture";
import { immutableCarryCollectionValueId } from "../scalars/immutableCarryIdentity";
import type { ScalarExpressionResolvedGeometryProperty, ScalarExpressionResolvedGeometryTarget, TypedScalarExpression } from "../scalars/typedExpressionAst";
import { formatNumericValueForDsl } from "./dslExpressionFormat";
import { isCompilableDslStatement, isCanonicalValueBindingDeclaration, isInUnloweredModuleSubtree, type DslStatementInclusion } from "./dslCompilationGuard";
import { compileDslLayerVisibilityValues, compileDslNamedLayerVisibilitySettings, moduleLayerVisibilityControl, compileDslPublicLayerVisibility, findDslLayerBooleanControl, listDslPublicLayerVisibilitySlots, type DslLayerVisibilityValue, type DslNamedLayerVisibilitySetting, type DslPublicLayerVisibilityConfiguration, type DslPublicLayerVisibilitySlot } from "./dslLayerVisibility";
import { compilePropertyReferenceSyntax } from "./dslPropertyReferenceSyntax";
import { buildPlacementRefsByStatementIndex } from "./dslPrintLayoutPlacementIndex";
import { constructionGeometryInputMetadata, geometryConstInitializerType, projectNumericConstructionInputReferences, type NumericConstructionInputSourceReference } from "./dslConstructionInputMetadata";
import { rootNumericConstructionInputs } from "./rootNumericConstructionInputs";
import { isGeometryDeclarationCategory } from "./dslConstructions";
import { dslRequiredValueTypeOf, isDslArrayValueType, isDslGeometryValueType, isDslOptionalValueType, isDslRecordValueType, isDslValueTypeAssignable, nominalRecordTypeOfDslValueType, scalarExpressionTypeOfDslValueType, scalarTypeOfDslValueType, type DslArrayValueType } from "./dslValueTypes";
import { collectionLengthForValueId, collectionValueSemanticForStatement, geometryArrayDeferredModuleExportId, geometryArrayModuleOwnerIndexOf, moduleParameterByName } from "./geometryArraySemanticAnalysis";
import type { GenericArraySourceTarget, GenericArrayValueSemantic, GeometryArrayValueSemantic } from "./geometryArraySemanticAnalysis";
import { valueForRangeBoundBindingId, valueForRangeBoundNames, type DslArrayMappedValue, type DslArraySemanticValue } from "./geometryArraySemantics";
import {
  buildSourceLexicalNamespaceIndex,
  isSourceStyleSelectorDiagnostic,
  sourceStyleIdentity,
  sourceDeclaredValueTypeForDeclaration,
  resolveAuthoredSourceGeometryDeclaration,
  resolveSourceLexicalDeclaration,
  resolveSourceLexicalPath,
  resolveSourcePublicModuleMemberReceiver,
  resolveSourcePublicStringConst,
  type SourceLexicalNamespaceIndex
} from "./sourceLexicalNamespaceIndex";
import { resolveModuleLexicalDeclaration } from "./moduleLexicalResolution";
import { isModuleGeometryInterfaceAssignable, moduleGeometryInterfaceTypeOfElement } from "./moduleGeometryInterfaces";
import { isDerivedPointKeyForGeometryCategory } from "../model/pointAnchors";
import { analyzeModuleSemantics, EXAMPLE_OCCURRENCE_INACCESSIBLE, isMaterializedForGroupTemplate, resolveLoopMemberSourceTarget } from "./moduleSemanticAnalysis";
import { collectionIndexPointSelector, rootAuthoredScalarExpressionSites, isInlineGeometryOperand, unwrapModuleGeometrySourceTarget, type ModuleGeometrySourceTarget, type ModuleScalarExpressionSemantic, type ModuleScalarSourceTarget, type ModuleSemanticAnalysis } from "./moduleSemanticTypes";
import { analyzeSewingAssemblies, type SewingAssembly } from "./sewingAssembly";
import type { ModuleRuntimeContext } from "./moduleRuntimeContext";
import { sourceDiagnosticGraphRootDiagnostics, sourceOperationGraphDocument } from "../document/sourceOperationAuthority";
import { sameDocumentSourceSnapshot } from "../document/multiDocumentPrimitives";
import {materializedLoopMemberTarget,type ModuleMaterialization} from "./moduleMaterialization";
import type { ModuleGeometryRuntimeCompilation } from "./moduleGeometryRuntime";
import { geometryAliasForSourceElement, geometryValueOccurrenceForRecordField, propertyForAlias } from "./moduleGeometryRuntimeLowering";
import { geometryValueOccurrenceKey } from "../model/geometryValueOccurrence";
import { parseGeometryArrayExpression } from "./geometryArrayExpression";
import { parseRecordConstructorFields } from "./recordSemanticAnalysis";
import { buildRootGeometryValueProgram } from "./moduleGeometryValueProgram";
import { compileModuleScalarRuntime, indexedRecordFieldPaths, lowerExpression, moduleRecordCollectionBinderFieldIdForPath, moduleRecordExportFieldBindingIdFor, moduleScalarExportBindingIdentityFor, moduleScalarExportBindingSeeds, type ModuleScalarRuntimeCompilation } from "../scalars/moduleScalarRuntime";
import {
  canonicalDirectRecordArrayMember,
  recordIterationLiteralMembers,
  directNumericRecordIterationValueIdFor,
  recordDefaultKeyFor,
  recordFieldContentsCollectionValueIdFor,
  recordFieldCollectionValueIdFor,
  recordFieldPathKey,
  recordScalarBindingIdFor,
  recordScalarBindingIdForPath,
  recordValueCollectionIdFor
} from "../scalars/recordScalarLowering";
import {
  UNASSIGNED_GEOMETRY_REFERENCE_CODE, UNASSIGNED_GEOMETRY_REFERENCE_TOKEN,
  extractUnassignedSlotsFor, transformCopyUnassignedSlotsFor, unassignedReferenceBindingInput, unassignedReferenceForOrdinaryArgument
} from "./dslUnassignedReference";
import {
  isUnassignedReferenceBindingDiagnostic, projectUnassignedReferenceDraft,
  type UnassignedReferenceDraft
} from "./dslUnassignedReferenceProjection";
import { projectGraphUnassignedReferenceDraft } from "./moduleUnassignedReferenceProjection";
import { isSavedRootAngleMarkerOwner, projectScalarGeometryUnassignedReference } from "./dslAngleUnassignedReference";
import { geometryMeasurementSourcesInStatement } from "./dslScalarGeometryCall";
import { authoredReferenceSlotOwnerFor } from "./dslUnassignedReference";
import { rootStageUnassignedDiagnostic, projectRootStageUnassignedReference } from "./dslRootStageUnassignedReference";
import { projectModuleStagePointDraft } from "./moduleStagePointUnassignedReferenceProjection";
import { measurementDraftSourceFor,parameterMeasurementSourceFor } from "./dslMeasurementDraftSource";
import { resolveGraphUnassignedReferences, isExactExtractDraftRoster, pureConstructionGraphDraftSlotsFor, unassignedSlotBlankDiagnosticMatches, aggregateMarkerDiagnosticMatches, type GraphUnassignedReferenceTarget } from "./moduleUnassignedReference";
import { MISSING_ATTRIBUTE_VALUE_CODE } from "./dslArgScanner";
import { isElementDslStatement, parseDsl, parseDslSnapshot, isTransformationAuthoringDiagnostic } from "./dslParser";
import { modifierConstReference, modifierPublicColorReference, modifierStylePaintRead } from "./dslModifierAuthoring";
import { projectSourceWithoutExample, projectStatementIndexMap } from "./exampleSourceProjection";
import type { SourceRevision } from "./logicalStatementSourceMap";
import { createStatementIdentity, type StatementIdentity } from "../document/statementIdentity";
import type { BindingAnalysis } from "../scalars/bindingAnalysis";
import { bindingIdForStableStatementId, type Binding, type BindingId, type BindingSeed, type SourceNamespaceBindingResolver } from "../scalars/bindingCatalog";
import { scopeChain } from "../scalars/lexicalScopeIndex";
import type { ScalarProgram, ScalarProgramCollection, ScalarProgramCollectionMember, ScalarProgramPositionMap } from "../scalars/scalarProgram";
import type { ScalarExpressionType, ScalarType, ScalarValue } from "../scalars/types";
import { scalarValueMatchesType } from "../scalars/types";
import { scanScalarSourceLiteral } from "../scalars/literalScanner";
import type {
  MaterializedNumericBindingSource,
  MaterializedPropertyBindingSource
} from "../scalars/moduleScalarRuntime";
import {
  documentDslRefs,
  flatRefs,
  serializedStatementLines,
  serializeTransformationRecipeLines,
  type DslLayerMembershipForSerialization,
  type DslSerializerRefs
} from "./dslSerializer";
import { serializeElementStatementBlock, type SerializedStatement } from "./dslSerializeElement";
import type { DslDiagnostic, DslEnclosing, DslSpan, DslStatement, ParseDslResult } from "./dslTypes";
import type { DslValueType } from "./dslValueTypes";
import { makeAuthoredNumericExpression } from "../geometry/numericExpressions";
import { geometryArrayCoordinateAnchor } from "./geometryArrayCoordinate";
import { formatDslModelIdToken, formatDslReferencePath, parseDslReferenceToken, parseDslAuthoredConstructionInputReference, parseDslAuthoredEndpointReference, parseDslAuthoredGeometryOperandReference, parseDslSourceReference } from "./dslReferenceTokens";
import { DSL_INDENT, formatDslName, splitDslList } from "./dslTokens";
import { parseScalarExpression } from "../scalars/expressionParser";
import type { ScalarExpressionAst } from "../scalars/expressionAst";
import {
  isSupportedDslMajorVersion,
  NEW_DOCUMENT_DSL_MAJOR_VERSION,
  SUPPORTED_DSL_MAJOR_VERSIONS,
  type DslMajorVersion
} from "./dslVersion";

export {
  NEW_DOCUMENT_DSL_MAJOR_VERSION,
  SUPPORTED_DSL_MAJOR_VERSIONS,
  type DslMajorVersion
} from "./dslVersion";

// `nui 1` 文書全体のcompile / serializeファサード。`.nui` のsourceTextを唯一の
// 正として扱い、ここではテキストと構造化データの往復だけを担う。

export type DslDocumentData = {
  elements: CadElement[];
  /** Source-owned layer declarations and resolved memberships retained for canonical model serialization. */
  sourceLayerVisibilityValues?: ReadonlyMap<number, DslLayerVisibilityValue>;
  sourceNamedLayerVisibilitySettings?: readonly DslNamedLayerVisibilitySetting[];
  sourcePublicLayerVisibilityConfigurations?: readonly DslPublicLayerVisibilityConfiguration[];
  sourcePublicLayerVisibilitySlots?: readonly DslPublicLayerVisibilitySlot[];
  sourceLayerBindingControls?: readonly {
    sourceBindingId: BindingId;
    bindingId: BindingId;
    name: string;
    sourceOffset?: number;
    impact: "nonLayer" | "unknown";
  }[];
  /** Namespace and collection declarations are Source-only and cannot be regenerated from drawables. */
  requiresAuthoredSource?: true;
  sourceDefaultLayerVisibilityLiteral?: boolean;
  sourceLayerDeclarations?: readonly {
    identity: string;
    name: string;
    scopeKind: string;
    groupElementId?: ElementId;
    visibilityLiteral?: boolean;
  }[];
  /** Resolved explicit Group/drawable assignments and omitted drawable defaults, including Module bodies. */
  sourceLayerMembershipsBySourceStatementId?: ReadonlyMap<string, DslLayerMembershipForSerialization>;
  sourceLayerMembershipsByElementId?: ReadonlyMap<ElementId, DslLayerMembershipForSerialization>;
  /** Compiler-owned geometry references used to serialize materialized source slots. */
  geometryInputTargetsByElementId?: ReadonlyMap<ElementId, ReadonlyMap<string, GeometryInputTarget | readonly GeometryInputTarget[]>>;
  /** Declarative transformation clauses kept separate from drawable elements. */
  transformationRecipes?: import("./transformationRecipes").TransformationRecipe[];
  /** Runtime definitions include the originating documents of materialized Modules. */
  modifiers?: DrawingModifierDefinition[];
  /** Owned by the authored root/Group tree, never inferred from runtime definitions. */
  sourceStylePlacements?: readonly { identity: string; scopeKind: string; groupElementId?: ElementId }[];
  layouts: Layout[];
  printOutputs: PrintOutput[];
  svgOutputs: SvgOutput[];
  /** Optional host-owned evaluation slice; nui1 source never supplies this. */
  evaluationLimitIndex: number | undefined;
};

export type SerializeDslDocumentOptions = {
  headerComment?: string;
  stagedAuthoredEndpoints?: true;
  /** Keep the supplied element order && legacy ID references instead of nesting blocks. */
  preserveElementOrder?: boolean;
};

export type ParseDslDocumentResult = {
  document: DslDocumentData | null;
  diagnostics: DslDiagnostic[];
};

// ==== StatementMap(文⇄行対応) ====

export type LineRange = {
  /** 1-based・両端含む。 */
  startLine: number;
  endLine: number;
};

export type StatementInfo = {
  statementIndex: number;
  kind: DslStatement["kind"];
  /** 文自身の行(1-based)。 */
  line: number;
  /** 文ヘッダー自身の最終物理行。ブロック全体の終端とは別。 */
  endLine: number;
  /** ブロックを開く文は開き行〜対応する `}` 行。それ以外は line..line。 */
  range: LineRange;
  /** conditionalGroup ブロックの `} else {` 行(あれば)。 */
  elseLine?: number;
  /** Independent structural source lines. Never inferred from a header. */
  openBraceLine?: number;
  elseBraceLine?: number;
  closeBraceLine?: number;
  sourceRevision: SourceRevision;
  /** 正準インデント深さ(ブロックスタック深さ)。 */
  indentDepth: number;
  enclosing: DslEnclosing | null;
};

export type StatementMap = {
  sourceRevision: SourceRevision;
  /** パース結果の全文と並行(index一致)。 */
  statements: StatementInfo[];
  byElementId: Map<ElementId, StatementInfo>;
  elementIdByStatementIndex: Map<number, ElementId>;
  /** Reconciler-owned Source identities, including lexically scoped Styles. */
  statementIdByStatementIndex?: Map<number, string>;
  /** Reverse lookup for a current reconciler-owned statement identity. */
  statementIndexByStatementId?: Map<string, number>;
  /** Current physical statement range by reconciler-owned source identity. */
  statementRangeById: Map<StatementIdentity, StatementInfo>;
  /**
   * 非要素文のキー: `layout:<id>` / `print:<id>` / `svg:<id>` / `version`。
   */
  byKey: Map<string, StatementInfo>;
  /** 各セクションが存在する場合の最終行(セクション新設時の挿入アンカー)。 */
  sectionEnds: {
    version?: number;
    modifiers?: number;
    layers?: number;
    elements?: number;
    layouts?: number;
    outputs?: number;
  };
};

export type CompiledDslDocument = {
  /** Resolved source topology. Geometry and physical values still require evaluation. */
  sewingAssemblies?: readonly SewingAssembly[];
  /** Partial bindings for read-only measurement. Never export these. */
  sewingInspection?: readonly SewingAssembly[];
  /** Interpretation of this exact Source, even when semantic analysis is unavailable. */
  namespaceTransition?: true;
  /** Parser mode of this exact Source, even when diagnostics prevent semantic analysis. */
  stagedRootScalarReferenceRoles?: true;
  document: DslDocumentData | null;
  /**
   * 先頭のversion文だけから決まる。要素文など本文側の他のエラーとは独立。
   * nullになるのはheader自体が欠落・重複・不正・未対応の場合だけで、本文の
   * 無関係なエラーでdocumentがnullになっても、正しいheaderがあればここは
   * 値を保つ。
   */
  majorVersion: DslMajorVersion | null;
  statements: DslStatement[];
  /** エラー診断がある場合は null。 */
  statementMap: StatementMap | null;
  /** 改行正規化済みソースの行配列。 */
  sourceLines: string[];
  diagnostics: DslDiagnostic[];
  /** Host-neutral transformation recipes retained even when another source diagnostic makes the document facade unavailable. */
  transformationRecipes?: import("./transformationRecipes").TransformationRecipe[];
  /** Runtime-expanded recipes retained for production evaluation; source text never serializes this list. */
  runtimeTransformationRecipes?: import("./transformationRecipes").TransformationRecipe[];
  /** Task 48: this exact compile's span-projection context, so a later
   * diagnostic producer working from this compiled document (e.g.
   * runtimeScalarDiagnostics.ts, once an evaluation result arrives) can
   * project an exact physicalSpan without re-parsing. Always present -
   * depends only on the initial parse, not on how far compilation got. */
  spans: DiagnosticSpanContext;
  /** Exact-current source element products retained even when unrelated diagnostics make `document` fatal. */
  sourceElementsByStatementIndex: ReadonlyMap<number, CadElement>;
  scalarProgram?: ScalarProgram;
  bindingAnalysis?: BindingAnalysis;
  scalarProgramPositionMap?: ScalarProgramPositionMap;
  /** Borrowed exact-current validation templates; never a runtime catalog. */
  recordDefinitionScalarTemplates?: TypedDeclarationAnalysis["recordDefaults"];
  /** Task 22 compiled property binding sources, keyed by propertyBindingOccurrenceKey. */
  propertyBindings?: ReadonlyMap<string, ScalarValueSource>;
  /** Task 48: Task 22's property binding sources grouped by bindingId - see
   * propertyBindingCompiler.ts's own field doc. */
  occurrenceKeysByBindingId?: ReadonlyMap<BindingId, readonly string[]>;
  /** Compiled typed occurrences within every canonical number parameter. */
  numericBindings?: ReadonlyMap<string, CompiledNumericBinding>;
  /** Compiled scalar inputs for transformation operation paths, keyed by the
   * stable recipe identity plus its exact operation parameter path. */
  transformationNumericBindings?: readonly CompiledTransformationNumericBinding[];
  /** Borrowed authored recipe lookup and final ordered source numeric sidecars.
   * Materialized instances remain in the existing independent runtime arrays. */
  sourceTransformationSpelling?: {
    recipesByStatementIndex: ReadonlyMap<number, TransformationRecipe>;
    numericBindings: readonly CompiledTransformationNumericBinding[];
  };
  /** Task 61 numeric consumers grouped by binding id, retaining the
   * compiler-owned occurrence key and exact `@name` reference span. */
  numericConsumerReferencesByBindingId?: ReadonlyMap<BindingId, readonly NumericBindingConsumerReference[]>;
  /** Source-output declaration identities used by StatementMap and bindings. */
  layoutIdsByStatementIndex?: Map<number, string>;
  outputIdsByStatementIndex?: Map<number, string>;
  /**
   * Task 25 compiled typed boolean conditions for `conditionalGroup.condition`,
   * keyed by propertyBindingOccurrenceKey(statementIndex, "condition"). A
   * separate map from `propertyBindings` because the value here is a full
   * `TypedScalarExpression` AST, not a single-binding `ScalarValueSource` -
   * `condition` accepts an arbitrary boolean expression, not just a bare
   * `@name` reference.
   */
  conditionalGroupConditions?: ReadonlyMap<string, TypedScalarExpression>;
  /**
   * Task 26 compiled `label(text: ...)` templates, keyed by
   * propertyBindingOccurrenceKey(statementIndex, "text"). Present for every
   * nui 1 document with a canonical text occurrence, independent of whether
   * the document has any typed declaration at all - unlike propertyBindings/
   * conditionalGroupConditions above, this does not gate on `scalarAnalysis`.
   */
  textTemplates?: ReadonlyMap<string, TextTemplateAst>;
  /** Local static name reads from scalar initializers; compiler/editor only. */
  staticNameReferencesByStatementIndex?: ReadonlyMap<number, NonNullable<TextTemplateAst["staticNameReferences"]>>;
  /** Evaluation-neutral declaration and immutable-carry execution graph. */
  bindingVersions?: BindingVersionGraph;
  /** Proven provisional execution, kept separate from current Source and formal output. */
  /** Current exact authored geometry slots in an import or Example graph, never formal-output authority. */
  graphUnassignedReferenceTargets?: ReadonlyMap<number, readonly GraphUnassignedReferenceTarget[]>;
  unassignedReferenceDraft?: UnassignedReferenceDraft;
  /** Task 36 static dependency graph for this exact compile attempt. */
  typedDependencyGraph?: TypedDependencyGraph;
  /** Task 2 source-only lexical declarations, including inert module bodies. */
  sourceLexicalNamespace?: SourceLexicalNamespaceIndex;
  /** Exact authored numeric input member sites for Hover and Definition. */
  numericConstructionInputReferences?: ReadonlyMap<number, NumericConstructionInputSourceReference>;
  /** Exact source receipts for immutable geometry carry reads. */
  sourceCarryReferenceSites?: readonly {statementIndex:number;span:DslSpan;bindingId:BindingId}[];
  /** Local exact source-phase proof for selected point carry operands. A
   * saved graph snapshot does not own the compiler's root seed/next sites. */
  sourceGeometryCarryOperands?: readonly import("./moduleSemanticTypes").ModuleGeometryValueSemantic[];
  /** Compiler-owned authored collection carry expressions, not runtime values. */
  sourceCarryCollectionValues?: readonly (GenericArrayValueSemantic | GeometryArrayValueSemantic)[];
  /** Source-only semantic projection used by host-neutral Definition Query. */
  sourceSemanticAnalysis?: ModuleSemanticAnalysis;
  /** Task 3 source-only module semantic result; never contains runtime geometry || instance IDs. */
  moduleSemanticAnalysis?: ModuleSemanticAnalysis;
  /** Exact graph/semantic owner used by imported module runtime products. */
  moduleRuntimeContext?: ModuleRuntimeContext;
  /** Task 5 runtime expansion && source-origin mapping; never persisted as source. */
  moduleMaterialization?: ModuleMaterialization;
  /** Compiler-owned Module geometry lowering for exact current runtime consumers. */
  moduleGeometryRuntime?: ModuleGeometryRuntimeCompilation;
  /** Root geometry consumers whose source target is an immutable carry. */
  geometryInputTargetsByElementId?: ReadonlyMap<ElementId, ReadonlyMap<string, GeometryInputTarget | readonly GeometryInputTarget[]>>;
  /** Compiled immutable geometry values; never part of document.elements. */
  geometryValueProgram?: import("./moduleGeometryValueProgram").GeometryValueProgram;
  /** Source-derived scalar order for materialized runtime occurrences. */
  scalarExecutionPositionByRuntimeElementId?: ReadonlyMap<ElementId, number>;
  /** Direct materialized occurrences; runtime builders consume these without re-resolution. */
  materializedPropertyBindings?: readonly MaterializedPropertyBindingSource[];
  materializedNumericBindings?: readonly MaterializedNumericBindingSource[];
  materializedTextTemplates?: readonly import("../scalars/moduleScalarRuntime").MaterializedTextTemplateSource[];
  moduleConditionalOwnerStatementIdByElementId?: ReadonlyMap<ElementId, string>;
  moduleForGroupExecutionOwnerByElementId?: ReadonlyMap<ElementId, Extract<import("../scalars/bindingVersions").BindingControlOwner, { kind: "forGroup" }> & { elementId: ElementId }>;
  materializedConditionalGroupConditions?: readonly { elementId: ElementId; expression: TypedScalarExpression }[];
  /**
   * Task 48: `bindingAnalysis.issues` (duplicate-binding/binding-cycle/
   * self-initialization/undefined-binding/forward-binding-reference) adapted
   * to `DslDiagnostic` for the gutter/Problems popover. Deliberately kept
   * OUT of `diagnostics`/the pass-fail gate below: today, a document whose
   * only problem is a BindingIssue still compiles successfully (the
   * offending binding is excluded from the scalar program via the existing
   * program-eligibility mechanism; every other element/binding evaluates
   * normally) - appending these into the gating `diagnostics` array would
   * turn that per-binding degradation into a whole-document compile failure,
   * a real behavior change this task must not make. Display-only surfaces
   * merge this array with `diagnostics` themselves.
   */
  bindingIssueDiagnostics?: readonly DslDiagnostic[];
};

export type CompileDslDocumentOptions = {
  namespaceTransition?: true;
  skipScalarGeometryUnassignedDraft?: true;
  assignedIntermediateIds?: ReadonlyMap<number, readonly string[]>;
  /** Internal slice gate for #2320 root scalar declarations; remove at cutover. */
  stagedRootScalarReferenceRoles?: true;
  /** 文index(全文配列基準)→ 継承させる実行時要素ID(statementReconciler の出力)。 */
  assignedElementIds?: ReadonlyMap<number, ElementId>;
  /** Superset of assignedElementIds; typed declarations require this opaque identity. */
  assignedStatementIds?: ReadonlyMap<number, string>;
  /** 同じsourceを事前parseした結果。指定時はdocument compile内の再parseを省く。 */
  preparsed?: ParseDslResult;
  sourcePurpose?: "authoring" | "formal-output";
  sourceRevision?: SourceRevision;
  /** Optional exact multi-document graph/semantic context for this root. */
  moduleRuntimeContext?: ModuleRuntimeContext;
};

const versionDiagnostic = (
  line: number,
  message: string,
  code: string,
  parameters?: Readonly<Record<string, string | number | boolean>>
): DslDiagnostic => ({
  severity: "error",
  line,
  column: 1,
  message,
  code,
  presentation: {
    key: `diagnostic.${code}`,
    ...(parameters ? { parameters } : {})
  }
});

/** Attach the code-derived presentation identity at the document boundary for
 * legacy producers that already expose a stable code but do not need any
 * semantic parameters. Parameterized producers attach their richer sidecar at
 * their own construction site. */
const withDiagnosticPresentation = (diagnostic: DslDiagnostic): DslDiagnostic =>
  diagnostic.presentation || diagnostic.code === undefined
    ? diagnostic
    : { ...diagnostic, presentation: { key: `diagnostic.${diagnostic.code}` } };

const serializeDrawingModifierProperties = (
  properties: {
    visible?: boolean;
    widthPx?: number;
    lineType?: string;
    color?: { kind: "themeRole"; role: string } | { kind: "fixed"; hex: string };
    fill?: DrawingModifierFill;
    background?: DrawingModifierBackground;
    fillOpacity?: number;
  }
): string[] => {
  const lines: string[] = [];
  if (properties.visible !== undefined) lines.push(`${DSL_INDENT}visible: ${properties.visible},`);
  if (properties.widthPx !== undefined) lines.push(`${DSL_INDENT}width: ${properties.widthPx}px,`);
  if (properties.lineType) lines.push(`${DSL_INDENT}lineType: ${properties.lineType},`);
  if (properties.color) {
    const color = properties.color.kind === "themeRole"
      ? properties.color.role
      : properties.color.hex.toLowerCase();
    lines.push(`${DSL_INDENT}color: ${color},`);
  }
  const appendOptionalPaint = (key: "fill" | "background", paint: DrawingModifierFill | undefined) => {
    if (!paint) return;
    const spelling = paint.kind === "themeRole" ? paint.role : paint.kind === "fixed" ? paint.hex.toLowerCase() : "none";
    lines.push(`${DSL_INDENT}${key}: ${spelling},`);
  };
  appendOptionalPaint("fill", properties.fill);
  if (properties.fillOpacity !== undefined) lines.push(`${DSL_INDENT}fillOpacity: ${properties.fillOpacity},`);
  if (properties.background?.kind === "autoContrast") {
    lines.push(`${DSL_INDENT}background: autoContrast(${JSON.stringify(properties.background.foreground)}),`);
  } else {
    appendOptionalPaint("background", properties.background);
  }
  return lines;
};

export const serializeDrawingModifierLines = (
  modifiers: readonly DrawingModifierDefinition[]
): string[] => modifiers.flatMap((modifier) => {
  const lines = [`style ${formatDslName(modifier.name)} {`];
  lines.push(...serializeDrawingModifierProperties(modifier));
  lines.push("}");
  return lines;
});

// ==== layout / print / svg source declarations ====

const resolveGroupToken = (
  elements: CadElement[],
  groupId: ElementId,
  context: ElementNameContext
): string => {
  const target = context.elementsById.get(groupId);
  if (!target || !target.name.trim()) return formatDslModelIdToken(groupId);
  const resolution = resolveElementName({ token: target.name, elements, context });
  if (resolution.status === "resolved" && resolution.element.id === groupId) {
    return formatDslName(target.name);
  }
  return formatDslReferencePath({
    absolute: false,
    segments: elementQualifiedNameParts(target, elements, context)
  });
};

const sourceReference = (name: string) => {
  const bareName = name.startsWith("@") ? name.slice(1) : name;
  return formatDslReferencePath(parseDslReferenceToken(bareName));
};

const resolveElementReferenceToken = (
  elements: CadElement[],
  elementId: ElementId,
  context: ElementNameContext
) => {
  const element = context.elementsById.get(elementId);
  if (!element) return formatDslModelIdToken(elementId);
  return formatDslReferencePath({
    absolute: false,
    segments: elementQualifiedNameParts(element, elements, context)
  });
};

const serializeSourceOutputLines = (data: DslDocumentData, stagedAuthoredGeometry?: true): string[] => {
  const nameContext = createElementNameContext(data.elements);
  const numeric = (value: Parameters<typeof formatNumericValueForDsl>[0]) =>
    formatNumericValueForDsl(value, data.elements, undefined, nameContext, stagedAuthoredGeometry);
  const lines: string[] = [];
  for (const layout of data.layouts) {
    if (layout.scale === 1) {
      lines.push(`layout ${formatDslName(layout.name)} {`);
    } else {
      lines.push(`layout ${formatDslName(layout.name)}(`);
      lines.push(`${DSL_INDENT}scale: ${numeric(layout.scale)},`);
      lines.push(") {");
    }
    for (const placement of layout.placements) {
      if(placement.geometrySetTarget)throw Error("Group集合の配置は正規Sourceから編集する必要があります。");
      const groupToken = resolveGroupToken(data.elements, placement.groupId, nameContext);
      const placeIndent = DSL_INDENT.repeat(2);
      const args = [
        ...(placement.origin.kind === "point"
          ? [`origin: ${sourceReference(resolveElementReferenceToken(data.elements, placement.origin.pointId, nameContext))},`]
          : []),
        `at: (${numeric(placement.at.x)}, ${numeric(placement.at.y)}),`,
        ...(placement.scale !== undefined ? [`scale: ${numeric(placement.scale)},`] : []),
        `angle: ${numeric(placement.angleDeg)},`,
        `mirror: ${placement.mirror},`
      ];
      lines.push(`${DSL_INDENT}place ${sourceReference(groupToken)}(`);
      lines.push(...args.map((line) => `${placeIndent}${line}`));
      lines.push(`${placeIndent})`);
    }
    lines.push("}");
  }
  const layersText = (layers: PrintOutput["layers"]) => `[${layers.map(layer => {
    if (layer.kind === "allByName") return `all ${formatDslName(layer.name)}`;
    if (!layer.publicLayer) return sourceReference(layer.reference);
    const parsed = parseDslAuthoredGeometryOperandReference(layer.reference);
    const member = parsed?.postfix?.length === 1 ? parsed.postfix[0] : undefined;
    if (!parsed || member?.kind !== "member" || member.optional || member.name !== layer.publicLayer.slotName) {
      return layer.reference;
    }
    return `${formatDslReferencePath(parsed.path)}.${formatDslName(member.name)}`;
  }).join(", ")}]`;
  for (const output of data.printOutputs) {
    lines.push(`print ${formatDslName(output.name)}(`);
    lines.push(`${DSL_INDENT}layout: ${sourceReference(data.layouts.find((layout) => layout.id === output.layoutId)?.name ?? output.layoutId)},`);
    lines.push(`${DSL_INDENT}layers: ${layersText(output.layers)},`);
    lines.push(`${DSL_INDENT}paper: ${output.paper},`);
    lines.push(`${DSL_INDENT}orientation: ${output.orientation},`);
    lines.push(`${DSL_INDENT}overlap: ${numeric(output.overlap)},`);
    lines.push(")");
  }
  for (const output of data.svgOutputs) {
    lines.push(`svg ${formatDslName(output.name)}(`);
    lines.push(`${DSL_INDENT}layout: ${sourceReference(data.layouts.find((layout) => layout.id === output.layoutId)?.name ?? output.layoutId)},`);
    lines.push(`${DSL_INDENT}layers: ${layersText(output.layers)},`);
    lines.push(`${DSL_INDENT}margin: ${numeric(output.margin)},`);
    lines.push(")");
  }
  return lines;
};

export type SourceOutputBlock = { layoutId: string; lines: string[] };

/** Structural source-output plan used by the existing statement patch bridge.
 * It preserves source declaration order while keeping output declarations as
 * independent blocks; no runtime preview/export model is involved. */
export const planSourceOutputSection = (data: DslDocumentData, stagedAuthoredGeometry?: true): {
  blocks: SourceOutputBlock[];
  activeSourceOutputLine: string | null;
} => {
  const lines = serializeSourceOutputLines(data, stagedAuthoredGeometry);
  const blocks: SourceOutputBlock[] = [];
  let cursor = 0;
  const takeBlock = (matches: (line: string) => boolean, id: string, close: string) => {
    const start = lines.findIndex((line, index) => index >= cursor && matches(line));
    if (start < 0) return;
    const end = lines.findIndex((line, index) => index >= start && line.trim() === close);
    if (end < 0) return;
    blocks.push({ layoutId: id, lines: lines.slice(start, end + 1) });
    cursor = end + 1;
  };
  for (const layout of data.layouts) {
    const header = `layout ${formatDslName(layout.name)}`;
    takeBlock((line) => line === `${header} {` || line === `${header}(`, layout.id, "}");
  }
  for (const output of data.printOutputs) takeBlock((line) => line === `print ${formatDslName(output.name)}(`, output.id, ")");
  for (const output of data.svgOutputs) takeBlock((line) => line === `svg ${formatDslName(output.name)}(`, output.id, ")");
  return { blocks, activeSourceOutputLine: null };
};

// ==== 要素ツリー(ブレースブロック) ====

type BlockFrame = {
  elementId: ElementId;
  kind: "group" | "conditionalGroup" | "forGroup";
  branch: "then" | "else";
};

const containerKind = (type: CadElementType): BlockFrame["kind"] | null =>
  type === "group" || type === "conditionalGroup" || type === "forGroup" ? type : null;

export type ElementTreeRow = {
  /** この文の(インデント済み)物理行群。縦型callは header/引数行.../close の複数行。 */
  lines: string[];
  /** lines と並行。各行が担う引数キー名(header/close/構造行はnull)。 */
  argKeys: (string | null)[];
  /** 正準インデント深さ(blockEnd/blockElse は開き文と同じ深さ)。 */
  depth: number;
  role: "statement" | "blockEnd" | "blockElse";
  /** statement 行はその要素、blockEnd / blockElse 行は対応する開き要素のID。 */
  elementId?: ElementId;
  /** ,parent:/,branch: フォールバックで出力されたトップレベル文。 */
  fallback?: boolean;
};

// container(group/if/for)ヘッダの `{` は独立した blockStart 行を合成せず、
// ヘッダ自身の最終物理行に直接乗せる(確定仕様1.3: v2正準形はヘッダ行末尾に
// `{`)。P5 containerStatement は常に1行ヘッダ(close: null)を返すため、
// その1行の末尾に " {" を足すだけでよい。
const statementRows = (
  statement: SerializedStatement,
  depth: number,
  appendBrace: boolean
): { lines: string[]; argKeys: (string | null)[] } => {
  const indent = DSL_INDENT.repeat(depth);
  if (!statement.close) {
    return { lines: [`${indent}${statement.header}${appendBrace ? " {" : ""}`], argKeys: [null] };
  }
  const argIndent = `${indent}${DSL_INDENT}`;
  return {
    lines: [
      `${indent}${statement.header}`,
      ...statement.args.map((arg) =>
        `${argIndent}${arg.text}${statement.argumentSeparator === "comma" ? "," : ""}`
      ),
      `${indent}${statement.close}${appendBrace ? " {" : ""}`
    ],
    argKeys: [null, ...statement.args.map((arg) => arg.key), null]
  };
};

// 非連続な親子配置(並べ替え禁止の帰結として通常のブロック表現が不可能な
// 場合),の過渡期フォールバック用: ,parent:/,branch: を呼び出しの引数として
// 差し込む(呼び出し本体を持たない header は
// expression(...) 呼び出しへ開き直す)。Phase 5で `parent=` パース受理ごと
// このフォールバック自体を削除する想定。
export const withFallbackParentArgs = (
  statement: SerializedStatement,
  parentToken: string,
  branch: "then" | "else"
): SerializedStatement => {
  const extra = [
    { key: "parent", text: `parent: ${parentToken}` },
    ...(branch === "else" ? [{ key: "branch", text: "branch: else" }] : [])
  ];
  if (statement.close) return { ...statement, args: [...statement.args, ...extra] };
  const equalsIndex = statement.header.indexOf("=");
  const before = statement.header.slice(0, equalsIndex).trimEnd();
  const value = statement.header.slice(equalsIndex + 1).trim();
  return {
    header: `${before} = expression(`,
    args: [{ key: "value", text: `value: ${value}` }, ...extra],
    close: ")",
    ...(statement.argumentSeparator ? { argumentSeparator: statement.argumentSeparator } : {}),
  };
};

// 要素配列の正準ブロック構造を行レコード列として構築する。全体シリアライズと
// 行パッチ(src/document/textPatch.ts)がこの単一の構造計算を共有することで、
// パッチ結果が常にシリアライザ産テキストと構造的に一致する。
export const layoutElementTree = (
  elements: CadElement[],
  refs: DslSerializerRefs,
  evaluationLimitIndex: number | undefined
): ElementTreeRow[] => {
  void evaluationLimitIndex;
  const lines: ElementTreeRow[] = [];
  const stack: BlockFrame[] = [];

  const closeTo = (depth: number) => {
    while (stack.length > depth) {
      const frame = stack.pop()!;
      lines.push({
        lines: [`${DSL_INDENT.repeat(stack.length)}}`],
        argKeys: [null],
        depth: stack.length,
        role: "blockEnd",
        elementId: frame.elementId
      });
    }
  };

  for (const element of elements) {
    const parentId = element.parentGroupId;
    const desiredBranch: "then" | "else" = element.conditionalBranch === "else" ? "else" : "then";
    const targetIdx = parentId ? stack.findIndex((frame) => frame.elementId === parentId) : -1;

    // 非連続な親子配置(並べ替え禁止の帰結として通常のブロック表現が
    // 不可能な場合)は、過渡期のフォールバックとして ,parent:/,branch:
    // 引数付きのトップレベル文で無損失に出力する。Phase 1c以降は
    // テキストが正準になりブレースが構造を強制するため、この分岐へは
    // 到達しなくなる想定(Phase 5で `parent=` パース受理ごと削除)。
    let fallback = Boolean(parentId) && targetIdx === -1;
    if (!fallback && targetIdx >= 0) {
      const top = stack[targetIdx];
      if (top.kind === "conditionalGroup" && top.branch === "else" && desiredBranch === "then") {
        fallback = true;
      }
    }

    if (fallback) {
      closeTo(0);
      const parentToken = refs.token(parentId!, element);
      const statement = withFallbackParentArgs(serializeElementStatementBlock(element, refs), parentToken, desiredBranch);
      const rows = statementRows(statement, 0, false);
      lines.push({
        lines: rows.lines,
        argKeys: rows.argKeys,
        depth: 0,
        role: "statement",
        elementId: element.id,
        fallback: true
      });
    } else {
      closeTo(targetIdx + 1);
      if (targetIdx >= 0) {
        const top = stack[targetIdx];
        if (top.kind === "conditionalGroup" && top.branch === "then" && desiredBranch === "else") {
          lines.push({
            lines: [`${DSL_INDENT.repeat(targetIdx)}} else {`],
            argKeys: [null],
            depth: targetIdx,
            role: "blockElse",
            elementId: top.elementId
          });
          top.branch = "else";
        }
      }
      const kind = containerKind(element.type);
      const rows = statementRows(serializeElementStatementBlock(element, refs), stack.length, Boolean(kind));
      lines.push({
        lines: rows.lines,
        argKeys: rows.argKeys,
        depth: stack.length,
        role: "statement",
        elementId: element.id
      });
      if (kind) {
        stack.push({ elementId: element.id, kind, branch: "then" });
      }
    }

  }

  closeTo(0);
  return lines;
};

const serializeElementTree = (
  elements: CadElement[],
  refs: DslSerializerRefs,
  evaluationLimitIndex: number | undefined,
  stylesByGroupId: ReadonlyMap<ElementId, readonly DrawingModifierDefinition[]>
): string[] => {
  const elementsById = new Map(elements.map((element) => [element.id, element]));
  return layoutElementTree(elements, refs, evaluationLimitIndex).flatMap((row) => {
    const element = row.elementId ? elementsById.get(row.elementId) : undefined;
    const layerLines = row.role === "statement" && !row.fallback && element
      ? (refs.layerDeclarationLinesForGroup?.(element) ?? []).map((line) =>
          `${DSL_INDENT.repeat(row.depth + 1)}${line}`
        )
      : [];
    const styleLines = row.role === "statement" && !row.fallback && element
      ? serializeDrawingModifierLines(stylesByGroupId.get(element.id) ?? []).map(line => `${DSL_INDENT.repeat(row.depth + 1)}${line}`)
      : [];
    return [...row.lines, ...layerLines, ...styleLines];
  });
};

// ==== ファサード ====

// preserveElementOrder(フラット出力)専用: group/if/for は v2 文法上
// 常に `{`/`}` ブロックを要求するため、子を入れ子にせず id=/parent= の
// フラット属性だけで表現する場合でも、ヘッダ直後に空ブロックを添える。
const serializedFlatStatementLines = (element: CadElement, statement: SerializedStatement): string[] =>
  containerKind(element.type)
    ? [`${statement.header} {`, "}"]
    : serializedStatementLines(statement, "");

const serializeFlatElementTree = (
  elements: CadElement[],
  refs: DslSerializerRefs,
  evaluationLimitIndex: number | undefined
) => {
  const lines: string[] = [];
  void evaluationLimitIndex;
  for (const element of elements) {
    lines.push(...serializedFlatStatementLines(element, serializeElementStatementBlock(element, refs)));
  }
  return lines;
};

const serializeLayerDeclarationLine = (name: string, visibility?: boolean) =>
  `layer ${formatDslName(name)}${visibility === undefined ? "" : `(visible: ${visibility})`}`;

export const serializeDocumentToDsl = (
  data: DslDocumentData,
  majorVersion: DslMajorVersion,
  options: SerializeDslDocumentOptions = {}
): string => {
  options = { ...options, stagedAuthoredEndpoints: true };
  if (data.requiresAuthoredSource) throw Error("名前空間・Group集合・apply は正規Sourceから編集する必要があります。");
  if(data.elements.some(element=>element.type==="group"||element.enabled===false||element.visible===false||
    element.activity==="disabled"||element.activity==="hidden")||
    data.transformationRecipes?.some(recipe=>!recipe.enabled)||
    data.sourceLayerDeclarations?.some(layer=>layer.scopeKind==="group"||layer.visibilityLiteral!==undefined)||
    data.sourceDefaultLayerVisibilityLiteral!==undefined||data.sourceNamedLayerVisibilitySettings?.length)
    throw Error("廃止されたgroup・enabled・visibleを含むモデルは現在のnui Sourceに再生成できません。");
  const sourceLayerDeclarations = data.sourceLayerDeclarations ?? [];
  // Flat legacy serialization places children outside their group lexical
  // scope. Preserve layer lookup by serializing grouped documents as nested
  // blocks whenever a group owns a source layer.
  const preserveElementOrder = options.preserveElementOrder &&
    !sourceLayerDeclarations.some((layer) => layer.scopeKind === "group") &&
    !data.sourceStylePlacements?.some(style => style.groupElementId);
  const layerDeclarationLinesByGroupId = new Map<ElementId, string[]>();
  for (const layer of sourceLayerDeclarations) {
    if (layer.scopeKind !== "group" || !layer.groupElementId) continue;
    layerDeclarationLinesByGroupId.set(layer.groupElementId, [
      ...(layerDeclarationLinesByGroupId.get(layer.groupElementId) ?? []),
      serializeLayerDeclarationLine(layer.name, layer.visibilityLiteral)
    ]);
  }
  const refs = preserveElementOrder
    ? flatRefs(data.geometryInputTargetsByElementId, data.sourceLayerMembershipsByElementId, options.stagedAuthoredEndpoints)
    : documentDslRefs(
        data.elements,
        data.geometryInputTargetsByElementId,
        data.sourceLayerMembershipsByElementId,
        layerDeclarationLinesByGroupId,
        options.stagedAuthoredEndpoints
      );
  const styleById = new Map(data.modifiers?.map(style => [style.sourceIdentity, style]));
  const rootStyles: DrawingModifierDefinition[] = (data.modifiers ?? []).filter(style => !style.sourceIdentity);
  const stylesByGroupId = new Map<ElementId, DrawingModifierDefinition[]>();
  for (const placement of data.sourceStylePlacements ?? []) {
    const style = styleById.get(placement.identity);
    if (!style) continue;
    if (placement.scopeKind === "root") rootStyles.push(style);
    else if (placement.groupElementId) {
      const entries = stylesByGroupId.get(placement.groupElementId);
      if (entries) entries.push(style);
      else stylesByGroupId.set(placement.groupElementId, [style]);
    }
  }
  const sections: string[][] = [
    [`nui ${majorVersion}`, ...(options.headerComment ? [`// ${options.headerComment}`] : [])],
    serializeDrawingModifierLines(rootStyles),
    [
      ...(data.sourceDefaultLayerVisibilityLiteral === undefined ? [] : [
        serializeLayerDeclarationLine("default", data.sourceDefaultLayerVisibilityLiteral)
      ]),
      ...(data.sourceNamedLayerVisibilitySettings ?? []).map(setting =>
        `layer all ${formatDslName(setting.name)}(visible: ${setting.visibility})`),
      ...sourceLayerDeclarations.filter((layer) => layer.scopeKind === "root")
        .map((layer) => serializeLayerDeclarationLine(layer.name, layer.visibilityLiteral))
    ],
    preserveElementOrder
      ? serializeFlatElementTree(data.elements, refs, data.evaluationLimitIndex)
      : serializeElementTree(data.elements, refs, data.evaluationLimitIndex, stylesByGroupId),
    (data.transformationRecipes ?? []).flatMap((recipe) => serializeTransformationRecipeLines(
      recipe,
      "",
      refs,
      data.elements.find((element) => element.id === recipe.targets[0]?.ownerId)
    )),
    serializeSourceOutputLines(data, options.stagedAuthoredEndpoints)
  ];
  return sections
    .filter((section) => section.length > 0)
    .map((section) => section.join("\n"))
    .join("\n\n");
};

type VersionValidation = {
  diagnostics: DslDiagnostic[];
  unsupportedMajor: number | null;
  /**
   * 先頭のversion文だけで決まる。文書全体のエラー有無とは独立。missing/
   * duplicate/invalid/unsupported headerのときだけnull。
   */
  majorVersion: DslMajorVersion | null;
};

const validateVersionStatements = (
  statements: DslStatement[],
  includeStatement: DslStatementInclusion = () => true
): VersionValidation => {
  const diagnostics: DslDiagnostic[] = [];
  let unsupportedMajor: number | null = null;
  let majorVersion: DslMajorVersion | null = null;
  const versionStatements = statements.filter(
    (statement, statementIndex) => statement.kind === "version" && includeStatement(statement, statementIndex)
  );
  const firstStatement = statements[0];

  if (!firstStatement) {
    diagnostics.push(versionDiagnostic(
      1,
      "文書が空です。先頭に `nui 1` が必要です。",
      "missing-version-declaration"
    ));
  } else if (firstStatement.kind !== "version") {
    diagnostics.push(versionDiagnostic(
      firstStatement.line,
      "文書の先頭は `nui <バージョン>` である必要があります。",
      "version-declaration-not-first"
    ));
  } else {
    const value = Number(firstStatement.value.trim());
    if (!Number.isInteger(value) || value <= 0) {
      diagnostics.push(versionDiagnostic(
        firstStatement.line,
        `不正なDSLバージョンです: ${firstStatement.value}`,
        "invalid-dsl-version",
        { version: firstStatement.value }
      ));
    } else if (!isSupportedDslMajorVersion(value)) {
      unsupportedMajor = value;
      diagnostics.push(
        versionDiagnostic(
          firstStatement.line,
          `未対応のDSLバージョンです: ${value}(対応: ${SUPPORTED_DSL_MAJOR_VERSIONS.join(", ")})`,
          "unsupported-dsl-version",
          { version: String(value), supported: SUPPORTED_DSL_MAJOR_VERSIONS.join(", ") }
        )
      );
    } else {
      majorVersion = value;
    }
  }
  for (const extra of versionStatements.slice(1)) {
    diagnostics.push(versionDiagnostic(
      extra.line,
      "`nui` は文書の先頭に1つだけ書けます。",
      "duplicate-version-declaration"
    ));
  }
  // 重複headerは(先頭が有効でも)どのmajorが正なのか曖昧なため、確定させない。
  if (versionStatements.length > 1) majorVersion = null;
  return { diagnostics, unsupportedMajor, majorVersion };
};

/**
 * ファイル読込境界用。コンパイラと同じversion検証を使い、先頭の有効な
 * version指令が現在未対応のmajorかだけを返す。
 */
export const unsupportedDslMajorVersion = (source: string): number | null =>
  validateVersionStatements(parseDsl(source).statements).unsupportedMajor;

/**
 * Source-output declarations are validated in their authored order.
 * Source-output declarations are kept as authored source blocks.
 * Numeric references are compiled against the same source namespace.
 * The source bridge does not silently reorder geometry statements.
 * 本文statementをprintLayoutセクションより前へ黙って並び替えるため、
 * Source declarations remain in authored order after normalization.
 * 変わりうる。
 */
const validateSourceOutputPlacement = (): DslDiagnostic[] => [];



export const buildStatementMap = (
  statements: DslStatement[],
  lastLine: number,
  elementIdByStatementIndex: Map<number, ElementId>,
  layoutIdsByStatementIndex: Map<number, string> | undefined,
  outputIdsByStatementIndex: Map<number, string> | undefined,
  assignedStatementIds?: ReadonlyMap<number, string>,
  includeStatement: DslStatementInclusion = () => true
): StatementMap => {
  const infos: StatementInfo[] = [];
  const stack: StatementInfo[] = [];
  const byKey = new Map<string, StatementInfo>();
  const setFirst = (key: string, info: StatementInfo) => {
    if (!byKey.has(key)) byKey.set(key, info);
  };
  const placementRefByStatementIndex = buildPlacementRefsByStatementIndex(statements, layoutIdsByStatementIndex);

  statements.forEach((statement, statementIndex) => {
    if (statement.kind === "blockEnd") {
      const info: StatementInfo = {
        statementIndex,
        kind: statement.kind,
        line: statement.line,
        endLine: statement.endLine,
        range: { startLine: statement.line, endLine: statement.line },
        indentDepth: Math.max(0, stack.length - 1),
        enclosing: statement.enclosing,
        sourceRevision: statement.sourceRevision
      };
      const top = stack.pop();
      if (top) {
        top.range.endLine = statement.line;
        top.closeBraceLine = statement.line;
      }
      infos.push(info);
      return;
    }
    if (statement.kind === "blockElse") {
      const info: StatementInfo = {
        statementIndex,
        kind: statement.kind,
        line: statement.line,
        endLine: statement.endLine,
        range: { startLine: statement.line, endLine: statement.line },
        indentDepth: Math.max(0, stack.length - 1),
        enclosing: statement.enclosing,
        sourceRevision: statement.sourceRevision
      };
      const top = stack.at(-1);
      if (top) {
        top.elseLine = statement.line;
        top.elseBraceLine = statement.line;
      }
      infos.push(info);
      return;
    }

    const included = includeStatement(statement, statementIndex);
    const info: StatementInfo = {
      statementIndex,
      kind: statement.kind,
      line: statement.line,
      endLine: statement.endLine,
      range: { startLine: statement.line, endLine: statement.line },
      indentDepth: stack.length,
      enclosing: statement.enclosing,
      sourceRevision: statement.sourceRevision,
      openBraceLine: statement.openBraceLine
    };
    infos.push(info);
    if (statement.opensBlock) stack.push(info);

    if (!included) return;
    switch (statement.kind) {
      case "modifierDefinition":
        byKey.set(`modifier:${statement.name}`, info);
        break;
      case "layout": {
        const layoutId = layoutIdsByStatementIndex?.get(statementIndex) ?? statement.name;
        if (layoutId) byKey.set(`layout:${layoutId}`, info);
        break;
      }
      case "print": {
        const outputId = outputIdsByStatementIndex?.get(statementIndex) ?? statement.name;
        if (outputId) byKey.set(`print:${outputId}`, info);
        break;
      }
      case "svg": {
        const outputId = outputIdsByStatementIndex?.get(statementIndex) ?? statement.name;
        if (outputId) byKey.set(`svg:${outputId}`, info);
        break;
      }
      case "place": {
        const ref = placementRefByStatementIndex.get(statementIndex);
        if (ref) byKey.set(`place:${ref.layoutId}:${ref.placementIndex}`, info);
        break;
      }
      case "version":
        setFirst("version", info);
        break;
      default:
        break;
    }
  });

  // 未閉鎖ブロックはエラー診断付きでここへは来ない前提だが、防御的に文末で閉じる。
  for (const open of stack) open.range.endLine = lastLine;

  const byElementId = new Map<ElementId, StatementInfo>();
  for (const [statementIndex, elementId] of elementIdByStatementIndex) {
    const info = infos[statementIndex];
    if (info) byElementId.set(elementId, info);
  }
  const statementIdByStatementIndex = assignedStatementIds
    ? new Map<number, string>(assignedStatementIds)
    : undefined;
  if (statementIdByStatementIndex) {
    for (const [statementIndex, elementId] of elementIdByStatementIndex) {
      statementIdByStatementIndex.set(statementIndex, elementId);
    }
  }
  const statementIndexByStatementId = statementIdByStatementIndex
    ? (() => {
        const indexes = new Map<string, number>();
        const duplicates = new Set<string>();
        for (const [statementIndex, statementId] of statementIdByStatementIndex) {
          if (duplicates.has(statementId)) continue;
          if (indexes.has(statementId)) {
            indexes.delete(statementId);
            duplicates.add(statementId);
            continue;
          }
          indexes.set(statementId, statementIndex);
        }
        return indexes;
      })()
    : undefined;
  const statementRangeById = new Map<StatementIdentity, StatementInfo>();
  for (const [statementIndex, statementId] of statementIdByStatementIndex ?? []) {
    const info = infos[statementIndex];
    if (info && !statementRangeById.has(statementId)) statementRangeById.set(statementId, info);
  }

  const sectionEnds: StatementMap["sectionEnds"] = {};
  for (const info of infos) {
    const statement = statements[info.statementIndex];
    if (!includeStatement(statement, info.statementIndex)) continue;
    if (statement.kind === "version") {
      sectionEnds.version = Math.max(sectionEnds.version ?? 0, info.line);
    } else if (statement.kind === "layerDeclaration" && !statement.enclosing) {
      sectionEnds.layers = Math.max(sectionEnds.layers ?? 0, info.line);
    } else if (statement.kind === "modifierDefinition") {
      sectionEnds.modifiers = Math.max(sectionEnds.modifiers ?? 0, info.range.endLine, info.endLine);
    } else if (
      statement.kind === "group" ||
      statement.kind === "element" ||
      statement.kind === "typedDeclaration"
    ) {
      // 単一行の複数行call(例: 複数行coordinate())はブロックを開かないため
      // range.endLineは更新されない - info.endLine(文自体の最終物理行)との
      // maxを取る。
      sectionEnds.elements = Math.max(sectionEnds.elements ?? 0, info.range.endLine, info.endLine);
    } else if (statement.kind === "layout") {
      sectionEnds.layouts = Math.max(sectionEnds.layouts ?? 0, info.range.endLine);
    } else if (statement.kind === "print" || statement.kind === "svg") {
      sectionEnds.outputs = Math.max(sectionEnds.outputs ?? 0, info.range.endLine);
    }
  }

  return {
    sourceRevision: statements[0]?.sourceRevision ?? 0,
    statements: infos,
    byElementId,
    elementIdByStatementIndex,
    ...(statementIdByStatementIndex ? { statementIdByStatementIndex } : {}),
    ...(statementIndexByStatementId ? { statementIndexByStatementId } : {}),
    statementRangeById,
    byKey,
    sectionEnds
  };
};

const sourceElementsFor = (compiled: {
  elements: readonly CadElement[];
  elementIdsByStatementIndex?: ReadonlyMap<number, ElementId>;
}): ReadonlyMap<number, CadElement> => {
  const elementsById = new Map(compiled.elements.map((element) => [element.id, element]));
  return new Map(
    [...(compiled.elementIdsByStatementIndex ?? [])].flatMap(([statementIndex, elementId]) => {
      const element = elementsById.get(elementId);
      return element ? [[statementIndex, element] as const] : [];
    })
  );
};

// 文書全体を1回のパースでコンパイルし、文⇄行対応(StatementMap)と診断を返す。
// statementReconciler の照合結果は options.assignedElementIds で注入できる。
export const compileDslDocument = (
  source: string,
  options: CompileDslDocumentOptions = {}
): CompiledDslDocument => {
  const compiled = compileDslDocumentInternal(source, options);
  if (!compiled.document || !compiled.statements.some(s => s.kind === "sewing" && s.operation === "assembly")) return compiled;
  const { assemblies, diagnostics, inspection } = analyzeSewingAssemblies({
    statements: compiled.statements, sourceText: source, sourceLexicalNamespace: compiled.sourceLexicalNamespace,
    moduleSemanticAnalysis: compiled.moduleSemanticAnalysis, graph: compiled.moduleRuntimeContext?.graph,
    documentId: compiled.moduleRuntimeContext?.rootDocumentId,
  });
  return diagnostics.length
    ? { ...compiled, document: null, statementMap: null, diagnostics: [...compiled.diagnostics, ...diagnostics],
        // Sewing contributes no drawable or evaluation inputs. Keep the exact
        // pre-output program available to Canvas without publishing an assembly.
        ...(compiled.statementMap && !compiled.unassignedReferenceDraft && !compiled.diagnostics.some(d => d.severity === "error")
          ? { sewingInspection: inspection, unassignedReferenceDraft: { compiled, excludedStatementIds: new Set<string>(), sewingOnly: true as const } }
          : {}) }
    : { ...compiled, sewingAssemblies: assemblies };
};

/** All source edit/candidate consumers retain the originating interpretation. */
export const sourceInterpretationFor = (compiled: CompiledDslDocument) => ({
  namespaceTransition: compiled.namespaceTransition,
  stagedRootScalarReferenceRoles: compiled.stagedRootScalarReferenceRoles ??
    (compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis)?.stagedRootScalarReferenceRoles
});

const compileDslDocumentInternal = (
  source: string,
  options: CompileDslDocumentOptions,
  unassignedGraphBindingOnly = false,
  preferLegacyDocumentMeasurement = false,
  privateDiagnosticBindingProjection = false
): CompiledDslDocument => {
  options = { ...options, namespaceTransition:true };
  const compiled = compileDslDocumentCore(source, options, unassignedGraphBindingOnly, preferLegacyDocumentMeasurement, privateDiagnosticBindingProjection);
  return options.namespaceTransition ? { ...compiled, namespaceTransition: true } : compiled;
};

const compileDslDocumentCore = (
  source: string,
  options: CompileDslDocumentOptions,
  unassignedGraphBindingOnly: boolean,
  preferLegacyDocumentMeasurement: boolean,
  privateDiagnosticBindingProjection: boolean
): CompiledDslDocument => {
  options = { ...options, stagedRootScalarReferenceRoles: true,
    ...(options.moduleRuntimeContext?.graph.rootPurpose==="formal-output"?{sourcePurpose:"formal-output" as const}:{}) };
  const normalized = source.replace(/\r\n/g, "\n");
  const sourceLines = normalized.split("\n");
  const authored = options.preparsed ?? parseDslSnapshot(
    { normalizedSource: normalized, sourceRevision: options.sourceRevision ?? 0 }, options.stagedRootScalarReferenceRoles, options.namespaceTransition
  );
  if (authored.namespaceTransition !== options.namespaceTransition ||
      (options.moduleRuntimeContext && options.moduleRuntimeContext.graph.nodes.get(options.moduleRuntimeContext.rootDocumentId)?.artifact.parsed.namespaceTransition !== authored.namespaceTransition)) {
    return { document: null, majorVersion: null, statementMap: null, statements: authored.statements, sourceLines,
      spans: { sourceMap: authored.sourceMap, logicalStatementByRangeFrom: authored.logicalStatementByRangeFrom },
      sourceElementsByStatementIndex: new Map(), diagnostics: [
      versionDiagnostic(1, "Source の名前空間解釈が一致しません。", "namespace-transition-mismatch")
    ] };
  }
  // A numeric measurement marker in a live formal Source parameter is
  // never a construction value. The canonical AST marker/source owner
  // decides the formal fence, independently of authoring draft admission.
  // Example-only declarations are not live formal receivers.
  if(options.sourcePurpose==="formal-output"&&!unassignedGraphBindingOnly&&normalized.includes(UNASSIGNED_GEOMETRY_REFERENCE_TOKEN)){
    const root=options.moduleRuntimeContext?.documentFor(options.moduleRuntimeContext.rootDocumentId);
    const markers=authored.statements.flatMap((statement,index)=>{
      if(statement.kind!=="element"||!statement.attrs.some(attr=>attr.value.includes(UNASSIGNED_GEOMETRY_REFERENCE_TOKEN)))return [];
      const owner=authoredReferenceSlotOwnerFor(authored.statements,statement);
      const definitionId=owner?.kind==="module"?root?.statementIdByStatementIndex.get(owner.definitionIndex):undefined;
      const live=owner?.kind==="file"||!!definitionId&&root?.moduleSemanticAnalysis.instances.some(instance=>
        instance.callee?.definitionIdentity?.localIdentity===definitionId&&
        instance.callee.definitionIdentity.documentId===root.documentId&&
        authoredReferenceSlotOwnerFor(authored.statements,authored.statements[instance.statementIndex]!)?.kind==="file");
      if(!live)return [];
      return geometryMeasurementSourcesInStatement(authored,statement).flatMap(call=>call.slots.filter(slot=>
        slot.source===UNASSIGNED_GEOMETRY_REFERENCE_TOKEN).map(slot=>({index,statement,slot,label:call.site.kind==="parameter"?call.site.label:call.builtin})));
    });
    if(markers.length){
      const analysis=compileDslDocumentInternal(normalized,{...options,preparsed:authored,skipScalarGeometryUnassignedDraft:true},true,true);
      return {...analysis,document:null,unassignedReferenceDraft:undefined,
        diagnostics:[...analysis.diagnostics,...markers.map(({index,statement,slot,label})=>rootStageUnassignedDiagnostic(
          {...slot,label},index,statement.line))]};
    }
  }
  const rootStage = normalized.includes(UNASSIGNED_GEOMETRY_REFERENCE_TOKEN) && projectRootStageUnassignedReference(
    authored, options, (preparsed, projected) => compileDslDocument(normalized, { ...projected, preparsed })
  );
  if (rootStage) {
    const phase = rootStage.draft.rootStagePhase!;
    const graphTargets = new Map<number, readonly GraphUnassignedReferenceTarget[]>([[rootStage.statementIndex, phase.slots]]);
    if (rootStage.ordinarySlots) graphTargets.set(rootStage.ordinarySlots.index, rootStage.ordinarySlots.slots);
    const graph = options.moduleRuntimeContext;
    const root = graph?.documentFor(graph.rootDocumentId);
    const projected = rootStage.draft.compiled;
    return {
      ...projected,
      // The execution projection may retain other recipes whose positional
      // indexes differ from authored Source. Its recipes are never Source
      // identity evidence; retain them only inside the draft.
      transformationRecipes: undefined,
      runtimeTransformationRecipes: undefined,
      document: null,
      statements: authored.statements,
      statementMap: buildStatementMap(authored.statements, sourceLines.length,
        new Map([...rootStage.sourceElements].map(([index, element]) => [index, element.id])),
        undefined, undefined, rootStage.stableIds),
      sourceElementsByStatementIndex: rootStage.sourceElements,
      sourceLexicalNamespace: rootStage.namespace,
      moduleSemanticAnalysis: root?.moduleSemanticAnalysis,
      moduleRuntimeContext: graph,
      ...(graph ? { graphUnassignedReferenceTargets: graphTargets } : {}),
      unassignedReferenceDraft: rootStage.draft,
      diagnostics: [...graphTargets].flatMap(([index, slots]) =>
        slots.map(slot => rootStageUnassignedDiagnostic(slot, index, authored.statements[index]!.line)))
    };
  }
  const moduleStage = normalized.includes(UNASSIGNED_GEOMETRY_REFERENCE_TOKEN) && projectModuleStagePointDraft(
    authored, options, (preparsed, projected) => compileDslDocument(normalized, { ...projected, preparsed })
  );
  if (moduleStage) {
    const context = options.moduleRuntimeContext!;
    const projected = moduleStage.draft.compiled;
    return {
      ...projected,
      // Projected recipe indexes belong to the execution draft, never to the
      // authored Source view used for caret ownership.
      transformationRecipes: undefined,
      runtimeTransformationRecipes: undefined,
      document: null, statements: authored.statements,
      statementMap: buildStatementMap(authored.statements, sourceLines.length, new Map(),
        undefined, undefined, moduleStage.ids),
      sourceElementsByStatementIndex: new Map(),
      sourceLexicalNamespace: moduleStage.namespace,
      moduleSemanticAnalysis: context.documentFor(context.rootDocumentId)?.moduleSemanticAnalysis,
      moduleRuntimeContext: context,
      graphUnassignedReferenceTargets: new Map([[moduleStage.statementIndex, [moduleStage.marker]]]),
      unassignedReferenceDraft: moduleStage.draft,
      diagnostics: [rootStageUnassignedDiagnostic(moduleStage.marker, moduleStage.statementIndex,
        authored.statements[moduleStage.statementIndex]!.line)]
    };
  }
  const wholeDocumentMeasurement = !preferLegacyDocumentMeasurement && !options.skipScalarGeometryUnassignedDraft && !unassignedGraphBindingOnly &&
    options.sourcePurpose!=="formal-output" && options.moduleRuntimeContext &&
    authored.statements.some((statement,index)=>{
      if(statement.kind!=="typedDeclaration"||!statement.initializer.includes(UNASSIGNED_GEOMETRY_REFERENCE_TOKEN))return false;
      const proof=measurementDraftSourceFor(authored,options.moduleRuntimeContext!,index);
      return !!proof&&!proof.definitionId;
    });
  const parameterGraphDraft=!!(!preferLegacyDocumentMeasurement&&!options.skipScalarGeometryUnassignedDraft&&
    options.sourcePurpose!=="formal-output"&&!unassignedGraphBindingOnly&&options.moduleRuntimeContext&&normalized.includes(UNASSIGNED_GEOMETRY_REFERENCE_TOKEN)&&
    authored.statements.some((statement,index)=>statement.kind==="element"&&
      statement.attrs.some(attr=>attr.value.includes(UNASSIGNED_GEOMETRY_REFERENCE_TOKEN))&&
      parameterMeasurementSourceFor(authored,options.moduleRuntimeContext!,index)));
  // The legacy document carrier is an import-free source/execution
  // projection. On a saved graph, the current graph authority owns numeric
  // parameter admission, including the existing distance route.
  const markedCoordinate = options.moduleRuntimeContext && options.moduleRuntimeContext.graph.nodes.size>1
    ? -1 : authored.statements.findIndex(item => {
    if (item.kind !== "element" || item.construction !== "coordinate" ||
      !item.attrs.some(attr=>attr.value.includes(UNASSIGNED_GEOMETRY_REFERENCE_TOKEN))||
      !geometryMeasurementSourcesInStatement(authored,item).some(call=>call.site.kind==="parameter"&&
        (call.site.parameterKey==="x"||call.site.parameterKey==="y")&&!call.dynamic&&
        call.slots.some(slot=>slot.source===UNASSIGNED_GEOMETRY_REFERENCE_TOKEN))) return false;
    for (let parent = item.enclosing; parent;) {
      const owner = authored.statements[parent.statementIndex];
      if (parent.branch !== "then" || !isStaticNamedAuthoredScope(owner)) return false;
      parent = owner.enclosing;
    }
    return true;
  });
  const legacyScalarDraft = ():CompiledDslDocument|undefined => {
    if (!options.skipScalarGeometryUnassignedDraft && (markedCoordinate >= 0 ||
        options.sourcePurpose !== "formal-output" && authored.statements.some(item => item.kind === "typedDeclaration" &&
          /^(?:angle|pathDistance)\s*\(/u.test(item.initializer) && item.initializer.includes(UNASSIGNED_GEOMETRY_REFERENCE_TOKEN)))) {
      // Only the audited saved-graph scalar owner may replace the direct-root
      // analysis probe. Other marker types retain their existing behavior.
      const savedContext = options.moduleRuntimeContext && options.moduleRuntimeContext.graph.nodes.size > 1 &&
        authored.statements.some(isSavedRootAngleMarkerOwner) ? options.moduleRuntimeContext : undefined;
      const base = compileDslDocument(normalized, { ...options, preparsed: authored, moduleRuntimeContext: savedContext,
        skipScalarGeometryUnassignedDraft: true });
      const draft = projectScalarGeometryUnassignedReference(authored, options, base,
        (preparsed, projected) => compileDslDocument(normalized, { ...projected, preparsed }));
      if (draft) return {
        ...base,
        document: null,
        statementMap: buildStatementMap(authored.statements, sourceLines.length,
          new Map([...base.sourceElementsByStatementIndex].map(([index, element]) => [index, element.id])),
          undefined, undefined, draft.ids),
        moduleSemanticAnalysis: options.moduleRuntimeContext?.documentFor(options.moduleRuntimeContext.rootDocumentId)?.moduleSemanticAnalysis,
        moduleRuntimeContext: options.moduleRuntimeContext,
        graphUnassignedReferenceTargets: draft.targets,
        unassignedReferenceDraft: draft.draft,
        diagnostics: [...draft.targets].flatMap(([index, slots]) =>
          slots.map(slot => rootStageUnassignedDiagnostic(slot, index, authored.statements[index]!.line)))
      };
      if (markedCoordinate >= 0) return { ...base, document: null, diagnostics: [...base.diagnostics, {
        code: UNASSIGNED_GEOMETRY_REFERENCE_CODE, severity: "error", line: authored.statements[markedCoordinate]!.line,
        column: 1, statementIndex: markedCoordinate, message: "座標式の幾何参照が未指定です。"
      }] };
    }
    return undefined;
  };
  if(!wholeDocumentMeasurement&&!parameterGraphDraft){const draft=legacyScalarDraft();if(draft)return draft;}
  const extractHeadMarkers = (normalized.includes(UNASSIGNED_GEOMETRY_REFERENCE_TOKEN) ||
    authored.diagnostics.some(diagnostic=>diagnostic.code==="extract-point-boundary-required")) ? (() => {
    // The draft projection keeps the Extract head and its original ordinals.
    // An omitted generated interval no longer owns a runtime input or
    // diagnostic in that execution-only projection. The authored parse
    // still contains its member and receives the exact marker diagnostic.
    const liveExtractOrdinals = new Map<number, Set<number>>();
    for (const item of authored.statements) {
      if (item.kind !== "element" || item.extractPart?.declaration !== "extract") continue;
      const { declarationIndex, partIndex } = item.extractPart;
      const parts = liveExtractOrdinals.get(declarationIndex) ?? new Set<number>();
      parts.add(partIndex);
      liveExtractOrdinals.set(declarationIndex, parts);
    }
    return authored.statements.flatMap((statement, statementIndex) => {
      if (statement.kind !== "extract") return [];
      const slots = statement.declaration === "extract"
        ? extractUnassignedSlotsFor(authored, statementIndex).filter(slot =>
          !slot.structuredSlot || liveExtractOrdinals.get(statementIndex)?.has(slot.structuredSlot.index))
        : transformCopyUnassignedSlotsFor(authored, statementIndex);
      return slots.map(slot => ({ slot, statementIndex, line: statement.line }));
    });
  })() : [];
  const graphDraftContext = options.moduleRuntimeContext;
  const ordinaryBlankOwners=new Set(authored.statements.flatMap((statement,index)=>statement.kind==="element"&&
    statement.attrs.some(attr=>isOrdinaryBlankReferenceArgument(statement,attr.key))?[index]:[]));
  const numericVacancyOwners=new Set(authored.statements.flatMap((_,index)=>numericVacancySlotsFor(authored,index,graphDraftContext).length?[index]:[]));
  const graphDraftAllowed = options.sourcePurpose !== "formal-output" && !unassignedGraphBindingOnly && graphDraftContext;
  if (graphDraftAllowed &&
      (!graphDraftContext.valid || wholeDocumentMeasurement || parameterGraphDraft || authored.unassignedReferenceStatementIndexes?.length || extractHeadMarkers.length || ordinaryBlankOwners.size || numericVacancyOwners.size ||
        normalized.includes(UNASSIGNED_GEOMETRY_REFERENCE_TOKEN) && authored.statements.some(statement =>
          statement.kind === "moduleInstance" ? statement.arguments.some(argument => argument.value.includes(UNASSIGNED_GEOMETRY_REFERENCE_TOKEN)) :
          statement.kind === "element" && statement.attrs.some(attribute =>
            !!unassignedReferenceForOrdinaryArgument(statement,attribute)))) &&
      (!graphDraftContext.isolatedRootTransformCopyDiagnostic || extractHeadMarkers.length||numericVacancyOwners.size)) {
    const extractHeadOwners = new Set(extractHeadMarkers.map(marker => marker.statementIndex));
    const root = graphDraftContext.documentFor(graphDraftContext.rootDocumentId);
    if (root?.source.kind === "root-current" && root.source.normalizedSource === normalized &&
        root.source.sourceRevision === authored.sourceRevision && root.statements === authored.statements) {
      const targets = new Map<number, readonly GraphUnassignedReferenceTarget[]>();
      for (const [index, statement] of authored.statements.entries()) {
        if (!numericVacancyOwners.has(index)&&(statement.kind === "moduleInstance" ? !statement.arguments.some(arg => arg.value.includes(UNASSIGNED_GEOMETRY_REFERENCE_TOKEN))
          : statement.kind === "extract" ? !extractHeadOwners.has(index)
            : statement.kind === "typedDeclaration" ? !statement.initializer.includes(UNASSIGNED_GEOMETRY_REFERENCE_TOKEN)&&!pureConstructionGraphDraftSlotsFor(authored,graphDraftContext,index).length
              : statement.kind !== "element" || !statement.attrs.some(attr => attr.value.includes(UNASSIGNED_GEOMETRY_REFERENCE_TOKEN))&&!ordinaryBlankOwners.has(index))) continue;
        const slots = resolveGraphUnassignedReferences(authored, graphDraftContext, index,preferLegacyDocumentMeasurement);
        if (slots.length) targets.set(index, slots);
      }
      const exactExampleSlot = [...targets.values()].some(slots => slots.some(slot => slot.authoredExampleStatementId));
      const exactCoordinateDistance = [...targets.values()].some(slots => slots.some(slot => slot.coordinateDistanceFixedPointId));
      const exampleConstructions=[...targets].every(([index,slots])=>{
        const statement=authored.statements[index];
        const extract=isExactExtractDraftRoster(authored,index,slots);
        return (extract || statement?.kind==="element" || slots.every(slot=>slot.pureConstruction||slot.numericVacancy)) &&
          slots.every(slot=>slot.authoredExampleStatementId&&!slot.phase&&!slot.parameterMeasurement&&
            (extract ? slot.ordinaryExampleCandidatesOnly
              : slot.structuredSlot?.field===undefined||slot.structuredSlot.field==="point"));
      });
      if (targets.size && (!(exactExampleSlot || exactCoordinateDistance) ||
          (targets.size === 1 && [...targets.values()][0]?.length === 1 || exampleConstructions&&!exactCoordinateDistance))) {
        // Only the graph-proved Example endpoint borrows an ordinary
        // marker during this private dependency binding pass. The authored
        // parse and unsupported diagnostic path never see this annotation.
        const exampleEnd = targets.size === 1 ? targets.entries().next().value : undefined;
        const exampleEndSlot = exampleEnd?.[1].length === 1 ? exampleEnd[1][0] : undefined;
        const bindEnd = exampleEndSlot?.label === "end" && exampleEndSlot.ordinaryExampleCandidatesOnly === true &&
          exampleEnd !== undefined && !authored.unassignedReferenceStatementIndexes?.includes(exampleEnd[0]);
        const bindingAuthored = bindEnd ? {
          ...authored,
          unassignedReferenceStatementIndexes: [exampleEnd[0]],
          statements: authored.statements.map((statement, index) =>
            index === exampleEnd[0] && statement.kind === "element" ? {
              ...statement,
              attrs: statement.attrs.map(attr => {
                const segment = attr.physicalSpan?.segments[0];
                return attr.key === "end" && attr.value === UNASSIGNED_GEOMETRY_REFERENCE_TOKEN &&
                  segment?.from === exampleEndSlot.range.from && segment?.to === exampleEndSlot.range.to ? {
                    ...attr, unassignedReference: { kind: "unassignedReference" as const, role: "geometry" as const, geometryInterface: "point" as const }
                  } : attr;
              })
            } : statement)
        } : authored;
        const blankExtractDiagnostic = (diagnostic: DslDiagnostic) => {
          const blank = emptyExtractRightDiagnosticSourceFor(authored, diagnostic);
          return !!blank && !!targets.get(blank.headIndex)?.some(slot=>unassignedSlotBlankDiagnosticMatches(authored,blank.headIndex,slot,diagnostic));
        };
        const hasBlankExtract = bindingAuthored.diagnostics.some(blankExtractDiagnostic);
        const privateBindingAuthored=numericVacancyOwners.size||hasBlankExtract?{...bindingAuthored,diagnostics:bindingAuthored.diagnostics.filter(diagnostic=>
          !blankExtractDiagnostic(diagnostic)&&![...numericVacancyOwners].some(index=>targets.get(index)?.some(slot=>slot.numericVacancy&&
            numericVacancyDiagnosticSourceFor(authored,index,diagnostic)?.range.from===slot.range.from)))}:bindingAuthored;
        const base = compileDslDocumentInternal(normalized, { ...options, preparsed: privateBindingAuthored,
          ...(numericVacancyOwners.size||hasBlankExtract?{assignedStatementIds:root.statementIdByStatementIndex}:{}),
          ...(wholeDocumentMeasurement||parameterGraphDraft?{skipScalarGeometryUnassignedDraft:true as const}:{}) }, true);
        // Projection omits the unfinished owner. Do not thereby hide a
        // second error authored in one of its already-filled arguments.
        const invalidExactOwner = (exactExampleSlot || exactCoordinateDistance) && [...targets].some(([index, slots]) => {
          const statement = authored.statements[index]!;
          return [...base.diagnostics, ...base.bindingIssueDiagnostics ?? []].some(diagnostic => {
            if (diagnostic.severity !== "error" || diagnostic.line < statement.line ||
                diagnostic.line > statement.endLine) return false;
            const span = diagnostic.physicalSpan;
            if(slots.some(slot=>unassignedSlotBlankDiagnosticMatches(authored,index,slot,diagnostic)||aggregateMarkerDiagnosticMatches(authored,slot,diagnostic)))return false;
            return !((diagnostic.code === UNASSIGNED_GEOMETRY_REFERENCE_CODE || diagnostic.code === "invalid-source-reference") &&
              span?.sourceRevision === authored.sourceRevision && span.segments.length > 0 &&
              span.segments.every(segment => slots.some(slot => segment.from >= slot.range.from && segment.to <= slot.range.to)));
          });
        });
        const draft = !invalidExactOwner && projectGraphUnassignedReferenceDraft(authored, base, graphDraftContext, targets, options,
          (preparsed, projectedOptions) => compileDslDocument(preparsed.sourceMap.source, { ...projectedOptions, preparsed }));
        if (draft) {
          const projectedMap = draft.compiled.statementMap;
          const originalElements = new Map<number, ElementId>();
          const sourceElementsByStatementIndex = new Map<number, CadElement>();
          for (const [index, id] of root.statementIdByStatementIndex) {
            const projectedIndex = projectedMap?.statementIndexByStatementId?.get(id);
            if (projectedIndex === undefined) continue;
            const elementId = projectedMap?.elementIdByStatementIndex.get(projectedIndex);
            const element = draft.compiled.sourceElementsByStatementIndex.get(projectedIndex);
            if (elementId) originalElements.set(index, elementId);
            if (element) sourceElementsByStatementIndex.set(index, element);
          }
          return {
            ...base,
            document: null,
            statements: authored.statements,
            statementMap: buildStatementMap([...authored.statements], sourceLines.length, originalElements,
              undefined, undefined, root.statementIdByStatementIndex),
            sourceElementsByStatementIndex,
            sourceLexicalNamespace: {
              ...root.sourceLexicalNamespace,
              ...(base.sourceLexicalNamespace?.geometryArraySemanticAnalysis ? {
                geometryArraySemanticAnalysis: base.sourceLexicalNamespace.geometryArraySemanticAnalysis
              } : {})
            },
            moduleSemanticAnalysis: root.moduleSemanticAnalysis,
            moduleRuntimeContext: graphDraftContext,
            graphUnassignedReferenceTargets: targets,
            unassignedReferenceDraft: draft,
            diagnostics: [
              ...base.diagnostics.filter(item => item.severity !== "error"),
              ...draft.withheldSourceDiagnostics ?? [],
              ...[...targets].flatMap(([statementIndex, slots]) => slots.map(slot => ({
                severity: "error" as const,
                code: UNASSIGNED_GEOMETRY_REFERENCE_CODE,
                message: `引数「${slot.label}」の参照が未指定です。`,
                line: authored.statements[statementIndex]!.line,
                column: 1,
                statementIndex,
                logicalSpan: slot.logicalSpan,
                physicalSpan: slot.physicalSpan,
                exactSpanOnly: true as const,
                presentation: { key: `diagnostic.${UNASSIGNED_GEOMETRY_REFERENCE_CODE}`,
                  parameters: { parameter: slot.label } }
              })))
            ]
          };
        }
      }
    }
  }
  if(wholeDocumentMeasurement||parameterGraphDraft){
    // Unsupported reader/control composition keeps the existing legacy
    // contract. It is never granted generic authority by the fallback.
    return compileDslDocumentInternal(normalized,{...options,preparsed:authored},false,true);
  }
  // Remove a proved Example before binding its editor-only slot markers.
  const projection = options.sourcePurpose === "formal-output" && !options.moduleRuntimeContext
    ? projectSourceWithoutExample(authored)
    : null;
  if (projection) {
    return compileDslDocument(normalized, {
      ...options,
      preparsed: projection.parsed,
      assignedIntermediateIds: projectStatementIndexMap(options.assignedIntermediateIds, projection.indexes),
      assignedElementIds: projectStatementIndexMap(options.assignedElementIds, projection.indexes),
      assignedStatementIds: projectStatementIndexMap(options.assignedStatementIds, projection.indexes)
    });
  }
  const incomplete = unassignedReferenceBindingInput(authored);
  if (incomplete) {
    // The incomplete Source binding pass retains the normal analysis routes,
    // including valid graph materialization. Only the diagnostic publication
    // purpose is inherited: a private dependency witness is not the public
    // diagnostic-only compilation of the authored document.
    const analysis = compileDslDocumentInternal(normalized,{...options,preparsed:incomplete.parsed},false,false,
      unassignedGraphBindingOnly||privateDiagnosticBindingProjection);
    const draft = projectUnassignedReferenceDraft(authored, analysis, incomplete.seeds, options,
      (preparsed, projectedOptions) => compileDslDocument(normalized, { ...projectedOptions, preparsed }));
    return {
      ...analysis,
      ...(draft ? { unassignedReferenceDraft: draft } : {}),
      // The incomplete binding input cannot be used as a complete document.
      document: null,
      statements: authored.statements,
      diagnostics: analysis.diagnostics.map(item =>
        isUnassignedReferenceBindingDiagnostic(item) ? { ...item, code: UNASSIGNED_GEOMETRY_REFERENCE_CODE } : item)
    };
  }
  const unprovenExample = options.sourcePurpose === "formal-output"
    ? authored.statements.find((statement) => statement.kind === "example")
    : undefined;
  const parsed = unprovenExample ? {
    ...authored,
    diagnostics: [...authored.diagnostics, versionDiagnostic(
      unprovenExample.line, "example の境界を確定できません。", "example-unproven-boundary"
    )]
  } : authored;
  const includeStatement: DslStatementInclusion = (_statement, statementIndex) =>
    isCompilableDslStatement(parsed.statements, statementIndex);
  const versionValidation = validateVersionStatements(parsed.statements, includeStatement);
  const sourceOutputPlacementDiagnostics = validateSourceOutputPlacement();

  // Carry compiler-proven root knot ownership into every compilation pass.
  // The initial structural and lexical passes intentionally do not materialize
  // Modules; ordinary root files still need the same identity authority.
  const rootBezierKnotOwners = new Map<number, string>();
  const knotGraph = options.moduleRuntimeContext?.graph;
  if(knotGraph?.rootSource.normalizedSource===normalized && knotGraph.rootSource.sourceRevision===parsed.sourceRevision){
    const sourceIds=options.assignedStatementIds??options.assignedElementIds;
    parsed.statements.forEach((statement,index)=>{
      const owner=graphRootBezierKnotOwner(options.moduleRuntimeContext,statement,index,sourceIds?.get(index));
      if(owner)rootBezierKnotOwners.set(index,owner);
    });
  }
  let compiled = compileDslToElements(normalized, {
    elements: [],
    mode: "document",
    preparsed: parsed,
    stagedRootScalarReferenceRoles: options.stagedRootScalarReferenceRoles,
    assignedIntermediateIds: options.assignedIntermediateIds,
    rootBezierKnotOwners,
    assignedElementIds: options.assignedStatementIds ?? options.assignedElementIds,
    majorVersion: versionValidation.majorVersion ?? NEW_DOCUMENT_DSL_MAJOR_VERSION
  });
  const hasTypedDeclarations = parsed.statements.some(
    (statement, statementIndex) => statement.kind === "typedDeclaration" && isCanonicalValueBindingDeclaration(parsed.statements, statementIndex)
  );
  // layout/place/output numeric fields resolve `@name` against typed const
  // bindings the same way element fields do (Task 53), so a document with a
  // layout/output declarations but zero typedDeclaration/set statements of its own
  // must still run scalar analysis - otherwise an unresolved `@name` inside
  // at all && silently produces no diagnostic. `place` is covered by its
  // enclosing layout declaration.
  const hasSourceOutputStatements = parsed.statements.some(
    (statement, statementIndex) => (statement.kind === "layout" || statement.kind === "print" || statement.kind === "svg") && includeStatement(statement, statementIndex)
  );
  const hasModuleStatements = parsed.statements.some(
    (statement) => statement.kind === "moduleDefinition" || statement.kind === "moduleInstance"
  );
  const hasGeometryValueStatements = parsed.statements.some(
    (statement) => statement.kind === "typedDeclaration" && isDslGeometryValueType(dslRequiredValueTypeOf(statement.valueType))
  );
  const hasMaterializationStatements = parsed.statements.some(
    (statement) => statement.kind === "element" && statement.construction === "from"
  );
  const isGeometryCarryStatement = (statement: DslStatement) =>
    statement.kind === "element" && statement.type === "forGroup" &&
      statement.forCarries?.some((carry) => {
        const valueType = dslRequiredValueTypeOf(carry.valueType);
        return isDslGeometryValueType(valueType) ||
          (isDslArrayValueType(valueType) && isDslGeometryValueType(valueType.elementType));
      });
  const hasGeometryCarryStatements = parsed.statements.some(isGeometryCarryStatement);
  const hasRecordValueControlFlowStatements = parsed.statements.some(
    (statement) => statement.kind === "typedDeclaration" && nominalRecordTypeOfDslValueType(dslRequiredValueTypeOf(statement.valueType)) !== null &&
      /^(?:if\s*\(|match\b)/.test(statement.initializer.trim())
  );
  const hasNonScalarOptionalOrCoalescingStatements = parsed.statements.some((statement) => {
    if (statement.kind !== "typedDeclaration") return false;
    const requiredType = dslRequiredValueTypeOf(statement.valueType);
    const isNonScalar = requiredType?.kind === "array" ||
      isDslGeometryValueType(requiredType) ||
      isDslRecordValueType(requiredType);
    return Boolean(isNonScalar && (statement.valueType?.kind === "optional" || statement.initializer.includes("??")));
  });
  const containsOptionalMember = (ast: ScalarExpressionAst | null): boolean => {
    if (!ast) return false;
    switch (ast.kind) {
      case "optionalMember": return true;
      case "referenceAccess": return ast.postfix.some(part => part.kind === "index" ? containsOptionalMember(part.index) : part.optional)
        || containsOptionalMember(ast.receiver);
      case "unary": return containsOptionalMember(ast.operand);
      case "binary": return containsOptionalMember(ast.left) || containsOptionalMember(ast.right);
      case "group": return containsOptionalMember(ast.expression);
      case "valueIf": return containsOptionalMember(ast.condition) || containsOptionalMember(ast.thenBranch) || containsOptionalMember(ast.elseBranch);
      case "valueMatch": return containsOptionalMember(ast.scrutinee) || ast.arms.some((arm) => containsOptionalMember(arm.expression));
      case "collectionIndex": return containsOptionalMember(ast.index);
      case "geometryProperty": return Boolean(ast.occurrenceIndex && containsOptionalMember(ast.occurrenceIndex));
      case "recordFieldCollectionIndex": return Boolean(ast.receiver.occurrenceIndex && containsOptionalMember(ast.receiver.occurrenceIndex)) || containsOptionalMember(ast.index);
      case "call": return ast.args.some((argument) => containsOptionalMember(argument.expression));
      default: return false;
    }
  };
  const hasOptionalMemberStatements = parsed.statements.some((statement) =>
    statement.kind === "typedDeclaration" && containsOptionalMember(parseScalarExpression(statement.initializer, { start: 0, end: statement.initializer.length }, {
      rolePostfix: options.stagedRootScalarReferenceRoles
    }).ast)
  );
  const containsCollectionIndex = (ast: ScalarExpressionAst | null): boolean => {
    if (!ast) return false;
    switch (ast.kind) {
      case "collectionIndex": return true;
      case "recordFieldCollectionIndex": return true;
      case "referenceAccess":
        // The authored member-index chain may not be representable by the
        // legacy parser. Geometry (#) property access alone is not evidence
        // of a generic collection-program read: it already has an ordinary
        // geometry evaluator and must not force ordered execution.
        return ast.postfix.some(part=>part.kind==="member")&&ast.postfix.some(part=>part.kind==="index") ||
          containsCollectionIndex(ast.receiver) ||
          ast.postfix.some(part=>part.kind==="index"&&containsCollectionIndex(part.index));
      case "unary": return containsCollectionIndex(ast.operand);
      case "binary": return containsCollectionIndex(ast.left) || containsCollectionIndex(ast.right);
      case "group": return containsCollectionIndex(ast.expression);
      case "valueIf": return containsCollectionIndex(ast.condition) || containsCollectionIndex(ast.thenBranch) || containsCollectionIndex(ast.elseBranch);
      case "valueMatch": return containsCollectionIndex(ast.scrutinee) || ast.arms.some((arm) => containsCollectionIndex(arm.expression));
      case "call": return ast.args.some((argument) => containsCollectionIndex(argument.expression));
      default: return false;
    }
  };
  const sourceHasCollectionIndex = (source:string):boolean => {
    const span={start:0,end:source.length};
    return containsCollectionIndex(parseScalarExpression(source,span).ast) ||
      Boolean(options.stagedRootScalarReferenceRoles&&containsCollectionIndex(parseScalarExpression(source,span,{rolePostfix:true}).ast));
  };
  const hasGenericCollectionIndexStatements = parsed.statements.some((statement) =>
    statement.kind === "typedDeclaration" && statement.initializer
      ? sourceHasCollectionIndex(statement.initializer)
      : false
  );
  const hasGeometryCollectionIndexStatements = parsed.statements.some((statement, statementIndex) =>
    isElementDslStatement(statement) && includeStatement(statement, statementIndex) && statement.attrs.some((attribute) => {
      const sources = [attribute.value, ...splitDslList(attribute.value)];
      return sources.some((source) =>
        sourceHasCollectionIndex(source) ||
        Boolean(options.stagedRootScalarReferenceRoles && parseDslAuthoredGeometryOperandReference(source)?.occurrenceRange)
      );
    })
  );
  const hasCollectionControlFlowStatements = parsed.statements.some((statement) => {
    if (statement.kind !== "typedDeclaration" || statement.valueType?.kind !== "array") return false;
    const parsedCollection = parseGeometryArrayExpression(statement.initializer, undefined, options.stagedRootScalarReferenceRoles);
    return parsedCollection.expression?.kind === "if" || parsedCollection.expression?.kind === "match";
  });
  const hasCompilableGeometryStatements = parsed.statements.some(
    (statement, statementIndex) => isElementDslStatement(statement) && includeStatement(statement, statementIndex)
  );
  const hasStyleConstReferences = parsed.statements.some(statement => statement.kind === "modifierProperty" &&
    modifierConstReference(statement.property.key, statement.property.value) !== null);
  const hasSourceStyleStatements = parsed.statements.some(statement =>
    statement.kind === "modifierDefinition" || (statement.modifierNames?.length ?? 0) > 0 ||
    (statement.kind === "extract" && statement.parts.some(part => part.modifierNames.length > 0))
  );
  const hasSourceNamespaceStatements = hasSourceStyleStatements || parsed.statements.some(
    (statement, statementIndex) =>
      (statement.kind === "typedDeclaration" && isCanonicalValueBindingDeclaration(parsed.statements, statementIndex)) ||
      (includeStatement(statement, statementIndex) &&
        (statement.kind === "recordDefinition" || statement.kind === "example" || statement.kind === "namespace" || statement.kind === "geometrySet" || statement.kind === "geometrySetApply" ||
          statement.kind === "import" ||
          statement.kind === "extract" || statement.kind === "layerDeclaration" ||
          statement.kind === "group" ||
          statement.kind === "moduleDefinition" ||
          statement.kind === "moduleInstance" ||
          statement.kind === "sewing" ||
          statement.kind === "layout" ||
          statement.kind === "print" ||
          statement.kind === "svg" ||
          (statement.kind === "element" &&
            (isGeometryDeclarationCategory(statement.category) ||
              statement.type === "conditionalGroup" ||
              statement.type === "forGroup"))))
  );
  const hasSourceLayerStatements = parsed.statements.some(
    (statement) => statement.kind === "layerDeclaration"
  );
  const hasModuleBodyGeometryExports = parsed.statements.some(statement =>
    statement.kind === "moduleExportBlock" && statement.entries.some(entry => entry.moduleBodyPath)
  );
  const hasModuleDrawableStatements = parsed.statements.some(
    (statement, statementIndex) =>
      statement.kind === "element" && isGeometryDeclarationCategory(statement.category) &&
      isInUnloweredModuleSubtree(parsed.statements, statementIndex)
  );
  const stableStatementIdByIndex =
    (hasTypedDeclarations || hasSourceOutputStatements || hasModuleStatements || hasSourceNamespaceStatements)
    ? new Map<number, string>(options.assignedStatementIds ?? options.assignedElementIds ?? [])
    : undefined;
  if (stableStatementIdByIndex) {
    for (const [statementIndex, elementId] of compiled.elementIdsByStatementIndex ?? []) {
      stableStatementIdByIndex.set(statementIndex, elementId);
    }
    // Standalone parse/compile callers do not have a prior reconciled
    // snapshot. Allocate opaque internal identities for source declarations;
    // canonicalDocument supplies the reconciler-owned identity on the normal
    // edit path, so this fallback never becomes a user-visible name || source
    // namespace.
    parsed.statements.forEach((statement, statementIndex) => {
      if ((statement.kind === "layout" || statement.kind === "print" || statement.kind === "svg" || statement.kind === "place") && !stableStatementIdByIndex.has(statementIndex)) {
        stableStatementIdByIndex.set(statementIndex, createStatementIdentity(statement.kind));
      }
      if ((statement.kind === "namespace" || statement.kind === "geometrySet" || statement.kind === "geometrySetApply" || statement.kind === "extract" || statement.kind === "layerDeclaration" || statement.kind === "modifierDefinition" || statement.kind === "example" ||
          statement.kind === "sewing" || statement.kind === "moduleExportBlock" || statement.kind === "next") && !stableStatementIdByIndex.has(statementIndex)) {
        stableStatementIdByIndex.set(statementIndex, createStatementIdentity(statement.kind));
      }
      if (statement.kind === "transformation" && !stableStatementIdByIndex.has(statementIndex)) {
        stableStatementIdByIndex.set(statementIndex, createStatementIdentity("transformation"));
      }
      if (
        (hasSourceLayerStatements || hasModuleDrawableStatements || hasSourceStyleStatements || hasModuleBodyGeometryExports) &&
        !stableStatementIdByIndex.has(statementIndex) &&
        (
          statement.kind === "moduleDefinition" ||
          statement.kind === "moduleInstance" ||
          statement.kind === "typedDeclaration" ||
          statement.kind === "recordDefinition" ||
          statement.kind === "group" ||
          (statement.kind === "element" && (
            isGeometryDeclarationCategory(statement.category) ||
            statement.type === "conditionalGroup" ||
            statement.type === "forGroup"
          ))
        )
      ) {
        stableStatementIdByIndex.set(
          statementIndex,
          createStatementIdentity(statement.kind === "element" ? statement.type ?? "element" : statement.kind)
        );
      }
    });
  }
  // Source authoring needs reconciler-owned identity even when a draft has
  // errors. This map describes exact current source, never valid geometry;
  // document remains null at both error gates below.
  const currentSourceStatementMap = () => buildStatementMap(
    parsed.statements,
    sourceLines.length,
    compiled.elementIdsByStatementIndex ?? new Map(),
    compiled.layoutIdsByStatementIndex,
    compiled.outputIdsByStatementIndex,
    stableStatementIdByIndex,
    includeStatement
  );
  const sourceNamespaceRequiresIdentity = (statement: DslStatement) =>
    statement.kind === "namespace" || statement.kind === "geometrySet" || statement.kind === "geometrySetApply" || statement.kind === "extract" || statement.kind === "layerDeclaration" || statement.kind === "modifierDefinition" || statement.kind === "example" ||
    statement.kind === "recordDefinition" ||
    statement.kind === "moduleDefinition" ||
    statement.kind === "moduleInstance" ||
    statement.kind === "transformation" ||
    statement.kind === "sewing" ||
    statement.kind === "layout" ||
    statement.kind === "print" ||
    statement.kind === "svg" ||
    statement.kind === "group" ||
    statement.kind === "typedDeclaration" ||
    (statement.kind === "element" &&
      (isGeometryDeclarationCategory(statement.category) ||
        statement.type === "conditionalGroup" ||
        statement.type === "forGroup"));
  const sourceNamespaceHasCompleteIdentity =
    stableStatementIdByIndex !== undefined &&
    (hasStyleConstReferences || options.assignedStatementIds !== undefined || options.assignedElementIds !== undefined || stableStatementIdByIndex?.size !== 0) &&
    parsed.statements.every(
      (statement, statementIndex) => !sourceNamespaceRequiresIdentity(statement) || stableStatementIdByIndex.has(statementIndex)
    );
  // A structurally valid source graph owns its declarations even when a
  // Module body does not typecheck. Borrow only the exact root and analysis
  // pair; materialization/authoring authority remains a separate gate.
  const bindingGraphContext = options.moduleRuntimeContext;
  const graphRootProof = bindingGraphContext && bindingGraphContext.graph.valid &&
    bindingGraphContext.analysis.graph === bindingGraphContext.graph &&
    bindingGraphContext.rootDocumentId === bindingGraphContext.graph.rootDocumentId &&
    bindingGraphContext.documentsById.size === bindingGraphContext.graph.nodes.size
      ? sourceOperationGraphDocument(bindingGraphContext,bindingGraphContext.rootDocumentId) : undefined;
  const graphRoot = graphRootProof?.status === "ready" ? graphRootProof.document : undefined;
  const graphNamespace = graphRoot?.source.kind === "root-current" && bindingGraphContext &&
    sameDocumentSourceSnapshot(graphRoot.source,bindingGraphContext.graph.rootSource) &&
    graphRoot.source.normalizedSource === normalized && parsed.sourceMap.source===normalized && graphRoot.source.sourceRevision === parsed.sourceRevision &&
    graphRoot.statements.length === parsed.statements.length &&
    stableStatementIdByIndex && [...graphRoot.statementIdByStatementIndex].every(([index, id]) => stableStatementIdByIndex.get(index) === id)
      ? graphRoot.sourceLexicalNamespace : undefined;
  // Keep exact authored diagnostics separate from the materialization
  // context. The graph may still prove a saved Module, Record, or namespace
  // while a different expression in this root fails typechecking.
  const diagnosticGraphRoot = !unassignedGraphBindingOnly && !privateDiagnosticBindingProjection && graphNamespace && bindingGraphContext && !bindingGraphContext.valid &&
    !bindingGraphContext.isolatedRootTransformCopyDiagnostic ? graphRoot : undefined;
  const diagnosticGraphRootDiagnostics = diagnosticGraphRoot&&bindingGraphContext ? sourceDiagnosticGraphRootDiagnostics(bindingGraphContext,diagnosticGraphRoot) : undefined;
  const initialBaseSourceLexicalNamespace = sourceNamespaceHasCompleteIdentity
    ? graphNamespace ?? buildSourceLexicalNamespaceIndex(parsed.statements, stableStatementIdByIndex!, {
        namespaceTransition: parsed.namespaceTransition,
        stagedAuthoredEndpoint: options.stagedRootScalarReferenceRoles
      })
    : undefined;
  const moduleTransformationStageDeclarationsByOwnerId = initialBaseSourceLexicalNamespace && stableStatementIdByIndex
    ? collectTransformationPrefixDeclarationsForSource({
        statements: parsed.statements,
        stableStatementIdByIndex,
        sourceNamespace: initialBaseSourceLexicalNamespace,
        stagedAuthoredEndpoint: options.stagedRootScalarReferenceRoles
      })
    : new Map<ElementId, readonly import("./transformationRecipes").TransformationStageDeclaration[]>();
  const resolveGeometryArrayStageSelection = initialBaseSourceLexicalNamespace
    ? ({ statementIndex, statementId, members, useStatementIndex }: { statementIndex: number; statementId: string; useStatementIndex: number; members: readonly string[] }) => {
        const moduleStageDeclarations = moduleTransformationStageDeclarationsByOwnerId.get(statementId);
        const ownerId = moduleStageDeclarations?.length
          ? statementId
          : compiled.elementIdsByStatementIndex?.get(statementIndex) ?? statementId;
        return resolveTransformationStageSelection({
          ownerId,
          members,
          recipes: compiled.runtimeTransformationRecipes ?? compiled.transformationRecipes ?? [],
          stageDeclarations: moduleStageDeclarations,
          useStatementIndex
        });
      }
    : undefined;
  const baseSourceLexicalNamespace = initialBaseSourceLexicalNamespace && resolveGeometryArrayStageSelection
    ? buildSourceLexicalNamespaceIndex(parsed.statements, stableStatementIdByIndex!, {
        namespaceTransition: parsed.namespaceTransition,
        stagedAuthoredEndpoint: options.stagedRootScalarReferenceRoles,
        resolveGeometryStageSelection: resolveGeometryArrayStageSelection,
        ...(graphNamespace && options.moduleRuntimeContext ? {
          recordSemanticAnalysis: graphNamespace.recordSemanticAnalysis ?? undefined,
          externalNamespaceResolver: createGraphExternalNamespaceResolver(options.moduleRuntimeContext.graph, options.moduleRuntimeContext.rootDocumentId),
          recordTypes: { resolveExternalDefinition: (member: import("./sourceLexicalNamespaceIndex").SourceLexicalExternalNamespaceMember) => {
            const entry = member.value as import("../document/multiDocumentPublicApi").MultiDocumentPublicApiEntry;
            return entry.family === "record" ? graphNamespace.recordSemanticAnalysis?.definitionsByStatementId.get(
              documentRecordTypeIdentity(entry.identity.documentId, entry.identity.localIdentity)) ?? null : null;
          } }
        } : {})
      })
    : initialBaseSourceLexicalNamespace;
  const sourceLexicalNamespace = baseSourceLexicalNamespace;
  const hasOptionalRecordCollectionMembers = sourceLexicalNamespace?.geometryArraySemanticAnalysis?.genericValues.some(value =>
    isDslOptionalValueType(value.valueType.elementType) && dslRequiredValueTypeOf(value.valueType.elementType)?.kind === "record"
  ) ?? false;
  const hasNominalRecordCollectionValueFor = sourceLexicalNamespace?.geometryArraySemanticAnalysis?.genericValues.some((value) => {
    if (value.valueType.elementType.kind !== "record" || !value.value) return false;
    const visit = (candidate: DslArraySemanticValue<GenericArraySourceTarget>): boolean => {
      if (candidate.kind === "map") return candidate.sourceElementType.kind === "record" || candidate.resultElementType.kind === "record";
      if (candidate.kind === "if") return visit(candidate.thenValue) || visit(candidate.elseValue);
      if (candidate.kind === "match") return candidate.arms.some((arm) => visit(arm.value));
      return false;
    };
    return visit(value.value);
  }) ?? false;
  const moduleRuntimeContext = (() => {
    const candidate = options.moduleRuntimeContext;
    if (unassignedGraphBindingOnly || !(candidate?.valid || candidate?.isolatedRootTransformCopyDiagnostic) ||
        !stableStatementIdByIndex || !sourceLexicalNamespace) return undefined;
    const root = candidate.documentFor(candidate.rootDocumentId);
    if (!root || root.source.kind !== "root-current" ||
        root.source.normalizedSource !== normalized ||
        root.source.sourceRevision !== parsed.sourceRevision ||
        root.statements.length !== parsed.statements.length) return undefined;
    for (const [statementIndex, statementId] of root.statementIdByStatementIndex) {
      if (stableStatementIdByIndex.get(statementIndex) !== statementId) return undefined;
    }
    return candidate;
  })();
  // Parsed annotations keep their authored name; consumers use the canonical
  // lexical/public-catalog lookup until the semantic owner has attached an ID.
  // Once an ID exists, never fall back to a same-named definition.
  const recordDefinitionForValueType = (
    type: import("./dslValueTypes").DslRecordTypeReference, statementIndex = 0,
    document?: import("./moduleRuntimeContext").ModuleRuntimeDocument
  ) => {
    const namespace = document?.sourceLexicalNamespace ?? sourceLexicalNamespace;
    const records = namespace?.recordSemanticAnalysis;
    if (!records || !namespace) return undefined;
    if (type.identity !== undefined) return records.definitionsByStatementId.get(type.identity);
    const lookup = resolveSourceLexicalPath(namespace, statementIndex, parseDslReferenceToken(type.name), {
      ...(moduleRuntimeContext ? { externalNamespaceResolver: createGraphExternalNamespaceResolver(moduleRuntimeContext.graph, document?.documentId ?? moduleRuntimeContext.rootDocumentId) } : {})
    });
    if (lookup.kind === "resolved" && lookup.declaration.kind === "recordDefinition") return records.definitionsByStatementIndex.get(lookup.declaration.statementIndex);
    if (lookup.kind === "external") {
      const entry = lookup.member.value as import("../document/multiDocumentPublicApi").MultiDocumentPublicApiEntry;
      return entry.family === "record" ? records.definitionsByStatementId.get(documentRecordTypeIdentity(entry.identity.documentId, entry.identity.localIdentity)) : undefined;
    }
    return undefined;
  };
  const independentPreflightDiagnostics = hasModuleStatements && moduleRuntimeContext
    ? new Set<DslDiagnostic>() : undefined;
  if (sourceLexicalNamespace && stableStatementIdByIndex) {
    // The first compile establishes reconciler-owned element identities &&
    // structural metadata. Re-run the same compiler with the source
    // namespace attached so ordinary geometry consumers select source
    // declarations before the legacy materialized-name fallback. Module
    // export members are still handled by the later module runtime path.
    const lexicalContext: IndependentDiagnosticContext = {
      elements: [],
      mode: "document",
      preparsed: parsed,
      stagedRootScalarReferenceRoles: options.stagedRootScalarReferenceRoles,
      assignedIntermediateIds: options.assignedIntermediateIds,
      rootBezierKnotOwners,
      assignedElementIds: options.assignedStatementIds ?? options.assignedElementIds ?? compiled.elementIdsByStatementIndex,
      stableStatementIdByIndex,
      majorVersion: versionValidation.majorVersion ?? NEW_DOCUMENT_DSL_MAJOR_VERSION,
      ...(independentPreflightDiagnostics ? { [independentCompilerDiagnostics]: independentPreflightDiagnostics } : {}),
      sourceLexicalResolution: {
        sourceNamespace: sourceLexicalNamespace,
        documentId: moduleRuntimeContext?.rootDocumentId,
        elementIdByStatementIndex: compiled.elementIdsByStatementIndex ?? new Map(),
        deferLineCollections: true
      }
    };
    compiled = compileDslToElements(normalized, lexicalContext);
  }
  // Task 48: the one parse-time span index every typed-variable diagnostic
  // producer - including ones that run later, against this exact compiled
  // document, from outside compileDslDocument itself (runtimeScalarDiagnostics.ts) -
  // projects an exact physicalSpan through. Built once here, never re-parsed,
  // never re-scanned per diagnostic; always available, even on the earliest
  // error return below, since it depends only on `parsed`.
  const spans: DiagnosticSpanContext = { sourceMap: parsed.sourceMap, logicalStatementByRangeFrom: parsed.logicalStatementByRangeFrom };
  const immutableCarryCompilation: ImmutableCarryCompilation | undefined = sourceLexicalNamespace && stableStatementIdByIndex
    ? compileImmutableCarries({
        statements: parsed.statements,
        stableStatementIdByIndex,
        sourceNamespace: sourceLexicalNamespace
      })
    : undefined;
  const sourceCarryReferenceSites: NonNullable<CompiledDslDocument["sourceCarryReferenceSites"]>[number][] = [];
  const geometryCarryNextConstructionId = (bindingId: string, branchPath: readonly string[]) =>
    `geometry-carry-next:${encodeURIComponent(bindingId)}:${branchPath.length ? branchPath.map(encodeURIComponent).join("/") : "root"}`;
  const geometryCarrySeedOperandId = (bindingId: string) =>
    `geometry-carry-seed:${encodeURIComponent(bindingId)}`;
  const geometryCarryOperandConstructionRequests: NonNullable<Parameters<typeof analyzeModuleSemantics>[0]["geometryCarryOperandConstructions"]>[number][] = [];
  for (const declaration of immutableCarryCompilation?.declarations ?? []) {
    if (!includeStatement(parsed.statements[declaration.ownerStatementIndex]!, declaration.ownerStatementIndex)) continue;
    const valueType = dslRequiredValueTypeOf(declaration.valueType);
    if (!valueType || !isDslGeometryValueType(valueType)) continue;
    // Only the selected member of a point-valued indexed operand uses this
    // additional seed semantic site; all existing seed forms retain their
    // established owner. Resolution, not this syntactic admission, proves
    // which collection and point selector the target denotes.
    if (valueType.kind === "point" && !declaration.fieldPath &&
        geometryArrayModuleOwnerIndexOf(parsed.statements, declaration.ownerStatementIndex) === null) {
      const seed = parseScalarExpression(" ".repeat(declaration.initializerSpan.start) + declaration.initializer,
        declaration.initializerSpan, { rolePostfix: options.stagedRootScalarReferenceRoles }).ast;
      if (seed?.kind === "collectionIndex" ||
          (seed?.kind === "referenceAccess" && seed.postfix.some(part => part.kind === "index"))) {
        geometryCarryOperandConstructionRequests.push({
          statementId: geometryCarrySeedOperandId(declaration.bindingId),
          statementIndex: declaration.ownerStatementIndex,
          span: declaration.initializerSpan, expectedInterfaceType: "point"
        });
      }
    }
    const next = immutableCarryCompilation?.nexts.find((candidate) =>
      candidate.ownerStatementIndex === declaration.ownerStatementIndex &&
      candidate.carryName === (declaration.fieldPath ? declaration.name.slice(0, declaration.name.indexOf(".")) : declaration.name) &&
      (candidate.fieldPath?.join(".") ?? "") === (declaration.fieldPath?.join(".") ?? "")
    );
    if (!next) continue;
    const parsedNext = parseScalarExpression(" ".repeat(next.expressionSpan.start) + next.expression, next.expressionSpan,
      { rolePostfix: options.stagedRootScalarReferenceRoles });
    if (!parsedNext.ast) continue;
    const collect = (node: ScalarExpressionAst, branchPath: readonly string[]) => {
      if (node.kind === "group") {
        collect(node.expression, branchPath);
      } else if (node.kind === "valueIf") {
        if (node.elseBranch) {
          collect(node.thenBranch, [...branchPath, "if:then"]);
          collect(node.elseBranch, [...branchPath, "if:else"]);
        }
      } else if (node.kind === "valueMatch") {
        for (const arm of node.arms) collect(arm.expression, [...branchPath, `match:${arm.label}`]);
      } else if (node.kind === "call" || node.kind === "collectionIndex" || node.kind === "geometryProperty" || node.kind === "reference" || node.kind === "referenceAccess") {
        // Flattened record carry fields already use the canonical record/carry
        // projection below; the Module geometry resolver sees the record owner.
        if (declaration.fieldPath && node.kind !== "call" && node.kind !== "collectionIndex" &&
            !(node.kind === "referenceAccess" && node.postfix.some(part => part.kind === "index"))) return;
        geometryCarryOperandConstructionRequests.push({
          statementId: geometryCarryNextConstructionId(declaration.bindingId, branchPath),
          statementIndex: next.statementIndex,
          span: node.span,
          expectedInterfaceType: valueType.kind
        });
      }
    };
    collect(parsedNext.ast, []);
  }
  const rootImmutableCarryBindingIds = new Set(
    (immutableCarryCompilation?.bindings ?? [])
      .filter((binding) => includeStatement(parsed.statements[binding.statementIndex]!, binding.statementIndex))
      .map((binding) => binding.id)
  );
  const rootImmutableCarryBindings = (immutableCarryCompilation?.bindings ?? []).filter((binding) => rootImmutableCarryBindingIds.has(binding.id));
  const rootImmutableCarryInitializers = (immutableCarryCompilation?.initializers ?? []).filter((initializer) => rootImmutableCarryBindingIds.has(initializer.bindingId));
  const projectCompilerDiagnostic = (diagnostic: DslDiagnostic): DslDiagnostic => {
    const { logicalSpan, statementIndex, ...publicDiagnostic } = diagnostic;
    if (logicalSpan === undefined || statementIndex === undefined) return publicDiagnostic;
    const statement = parsed.statements[statementIndex];
    const physicalSpan = statement ? exactPhysicalSpan(spans, statement, logicalSpan) : null;
    return {
      ...publicDiagnostic,
      exactSpanOnly: true as const,
      ...(physicalSpan ? { physicalSpan } : {})
    };
  };
  const projectedIndependentDiagnostics = independentPreflightDiagnostics
    ? new Set<DslDiagnostic>() : undefined;
  const projectedCompilerDiagnostics = compiled.diagnostics.map(diagnostic => {
    const projected = withDiagnosticPresentation(projectCompilerDiagnostic(diagnostic));
    if (independentPreflightDiagnostics?.has(diagnostic)) projectedIndependentDiagnostics?.add(projected);
    return projected;
  });
  const projectedNamespaceDiagnostics = (sourceLexicalNamespace?.diagnostics ?? []).map(diagnostic => {
    const projected = withDiagnosticPresentation(diagnostic);
    if (independentPreflightDiagnostics && isSourceStyleSelectorDiagnostic(diagnostic)) {
      projectedIndependentDiagnostics?.add(projected);
    }
    return projected;
  });
  const baseDiagnostics = [
    ...versionValidation.diagnostics.map(withDiagnosticPresentation),
    ...sourceOutputPlacementDiagnostics.map(withDiagnosticPresentation),
    ...projectedNamespaceDiagnostics.filter(isSourceStyleSelectorDiagnostic),
    ...projectedCompilerDiagnostics,
    ...projectedNamespaceDiagnostics.filter(item => !isSourceStyleSelectorDiagnostic(item))
  ];

  const carryCollectionIdForDeclaration = (declaration: ImmutableCarryCompilation["declarations"][number]) =>
    immutableCarryCollectionValueId(declaration.bindingId);
  const carryCollectionDeclarationForPath = (statementIndex: number, path: readonly string[], carryCompilation = immutableCarryCompilation) =>
    carryCompilation?.declarations.find((candidate) =>
      candidate.ownerStatementIndex === statementIndex &&
      candidate.fieldPath?.join(".") === path.join(".") &&
      isDslArrayValueType(dslRequiredValueTypeOf(candidate.valueType))
    ) ?? null;
  const carryCollectionDiagnostics: DslDiagnostic[] = [];
  const immutableCarryCollectionValues: GenericArrayValueSemantic[] = [];
  const sourceCarryCollectionValues: (GenericArrayValueSemantic | GeometryArrayValueSemantic)[] = [];
  const immutableCarryCollectionControlFlowValues: {
    valueId: string;
    statementIndex: number;
    ownerModuleDefinitionStatementIndex: number | null;
    source: string;
    value: NonNullable<GenericArrayValueSemantic["value"]>;
  }[] = [];
  const collectionSemanticAnalysis = sourceLexicalNamespace?.geometryArraySemanticAnalysis;
  for (const declaration of immutableCarryCompilation?.declarations ?? []) {
    const declarationType = declaration.valueType;
    const valueType = dslRequiredValueTypeOf(declarationType);
    if (
      !declarationType ||
      !valueType ||
      !isDslArrayValueType(valueType)
    ) continue;
    const ownerModuleDefinitionStatementIndex = geometryArrayModuleOwnerIndexOf(parsed.statements, declaration.ownerStatementIndex);
    const next = immutableCarryCompilation?.nexts.find((candidate) =>
      candidate.ownerStatementIndex === declaration.ownerStatementIndex &&
      candidate.carryName === (declaration.fieldPath ? declaration.name.slice(0, declaration.name.indexOf(".")) : declaration.name) &&
      (candidate.fieldPath?.join(".") ?? "") === (declaration.fieldPath?.join(".") ?? "")
    );
    if (!next) continue;
    const collectionValueId = carryCollectionIdForDeclaration(declaration);
    const expressions = [
      {
        valueId: `${collectionValueId}:initializer`,
        statementIndex: declaration.ownerStatementIndex,
        raw: declaration.initializer,
        span: declaration.initializerSpan
      },
      {
        valueId: `${collectionValueId}:next`,
        statementIndex: next.statementIndex,
        raw: next.expression,
        span: next.expressionSpan
      }
    ];
    for (const expressionSource of expressions) {
      const parsedExpression = parseGeometryArrayExpression(expressionSource.raw, undefined, options.stagedRootScalarReferenceRoles);
      const expressionKind = parsedExpression.expression?.kind;
      const isCollectionControlFlow = expressionKind === "if" || expressionKind === "match" || expressionKind === "coalesce" || expressionKind === "none";
      if (
        !parsedExpression.expression ||
        parsedExpression.diagnostics.length > 0
      ) continue;
      // Geometry operands have their own existing typed array resolver.
      // Retain its exact authored phase for Source, independent of runtime
      // expansion. In particular, a direct named collection or a literal's
      // member is not an independently declared runtime binding.
      if (isDslGeometryValueType(valueType.elementType)) {
        // Conditional geometry operands already have an exact analyzed
        // phase in the collection graph. Publish that same authority to
        // Source rather than resolving the phase again from text.
        const phase = collectionSemanticAnalysis?.valuesByStatementId.get(expressionSource.valueId);
        if (phase?.carrySource) {
          if (phase.statementIndex === expressionSource.statementIndex &&
              phase.carrySource.raw === expressionSource.raw &&
              phase.carrySource.span.start === expressionSource.span.start &&
              phase.carrySource.span.end === expressionSource.span.end &&
              phase.value) sourceCarryCollectionValues.push(phase);
          continue;
        }
        const resolved = collectionSemanticAnalysis?.resolveGeometryArrayExpressionAt({
          statementIndex: expressionSource.statementIndex,
          statementId: expressionSource.valueId,
          expectedValueType: declarationType,
          expression: parsedExpression.expression,
          expressionOffset: expressionSource.span.start
        });
        if (resolved?.value && resolved.diagnostics.length === 0) sourceCarryCollectionValues.push({
          statementId: expressionSource.valueId,
          statementIndex: expressionSource.statementIndex,
          name: declaration.name,
          type: { kind: "geometryArray", elementType: valueType.elementType.kind },
          declaredValueType: declarationType,
          ownerModuleDefinitionStatementIndex,
          exported: false,
          value: resolved.value
        });
        // Source projection only. Geometry carry execution plans retain
        // their established owner and are not fed to scalar lowering.
        continue;
      }
      const runtimeSemantic = isCollectionControlFlow || (ownerModuleDefinitionStatementIndex !== null && (expressionKind === "literal" || expressionKind === "reference"));
      if (!runtimeSemantic && expressionKind !== "reference") continue;
      const resolved = collectionSemanticAnalysis?.resolveGenericArrayExpressionAt({
        statementIndex: expressionSource.statementIndex,
        statementId: expressionSource.valueId,
        expectedValueType: declarationType,
        expression: parsedExpression.expression,
        expressionOffset: expressionSource.span.start
      });
      if (!resolved?.value || resolved.diagnostics.length > 0) continue;
      const semantic: GenericArrayValueSemantic = {
        statementId: expressionSource.valueId,
        statementIndex: expressionSource.statementIndex,
        name: declaration.name,
        valueType: resolved.value.valueType,
        declaredValueType: declarationType,
        ownerModuleDefinitionStatementIndex,
        exported: false,
        value: resolved.value
      };
      sourceCarryCollectionValues.push(semantic);
      if (!runtimeSemantic) continue;
      immutableCarryCollectionValues.push(semantic);
      if (resolved.value.kind === "if" || resolved.value.kind === "match" || resolved.value.kind === "coalesce" ||
          (ownerModuleDefinitionStatementIndex !== null && resolved.value.kind === "literal")) {
        immutableCarryCollectionControlFlowValues.push({
          valueId: expressionSource.valueId,
          statementIndex: expressionSource.statementIndex,
          ownerModuleDefinitionStatementIndex,
          source: `${" ".repeat(expressionSource.span.start)}${expressionSource.raw}`,
          value: resolved.value
        });
      }
    }
  }
  const hasImmutableCarryCollectionControlFlow = immutableCarryCollectionControlFlowValues.length > 0;

  // Geometry-valued carries reuse the existing geometry-array semantic graph.
  // The loop plan only adds a stable carry collection identity; its sources
  // remain ordinary geometry collection nodes or existing collection IDs.
  let moduleScalarCompilation: ModuleScalarRuntimeCompilation | undefined;
  const geometryCollectionNodesByValueId = new Map<string, GeometryInputCollectionNode>(
    compiled.moduleGeometryRuntime?.geometryCollectionNodesByValueId ?? []
  );
  const geometryArraySemanticForValueId = (valueId: string) =>
    sourceLexicalNamespace?.geometryArraySemanticAnalysis?.genericValuesByStatementId.get(valueId) ??
    sourceLexicalNamespace?.geometryArraySemanticAnalysis?.valuesByStatementId.get(valueId);
  const geometryTargetForArrayMember = (target: GenericArraySourceTarget): Exclude<GeometryInputTarget, { kind: "collectionIndex" } | { kind: "collectionValue" }> | null => {
    if (target.kind === "coordinate") {
      const anchor = geometryArrayCoordinateAnchor(target);
      return anchor?.mode === "geometryValue"
        ? { kind: "geometryValue", occurrence: anchor.occurrence, geometryType: "point" }
        : anchor?.mode === "coordinate" ? { kind: "coordinate", anchor } : null;
    }
    if (target.kind === "geometryCarry") return {
      kind: "geometryCarry", bindingId: target.bindingId, geometryType: target.interfaceType,
      ...(target.pointKey ? { pointKey: target.pointKey } : {})
    };
    if (target.kind === "geometry") {
      const elementId = compiled.elementIdsByStatementIndex?.get(target.statementIndex);
      return elementId
        ? {
            kind: "drawable",
            elementId,
            geometryType: target.interfaceType,
            ...(target.pointKey ? { pointKey: target.pointKey } : {}),
            ...(target.stagePath ? { stagePath: target.stagePath } : {})
          }
        : null;
    }
    if (target.kind === "geometryValue") {
      return {
        kind: "geometryValue",
        occurrence: { sourceStatementId: target.statementId, instancePath: [] },
        geometryType: target.interfaceType,
        ...(target.pointKey ? { pointKey: target.pointKey } : {}),
        ...(target.stagePath ? { stagePath: target.stagePath } : {})
      };
    }
    return null;
  };
  const geometryCollectionNodeForValueId = (valueId: string, seen = new Set<string>()): GeometryInputCollectionNode | null => {
    const existing = geometryCollectionNodesByValueId.get(valueId);
    const compiledRuntimeNode = moduleScalarCompilation?.geometryCollectionNodesByValueId.get(valueId);
    if (seen.has(valueId)) return existing ?? compiledRuntimeNode ?? null;
    if (compiledRuntimeNode) {
      geometryCollectionNodesByValueId.set(valueId, compiledRuntimeNode);
      return compiledRuntimeNode;
    }
    const semantic = geometryArraySemanticForValueId(valueId);
    const value = semantic?.value;
    const nextSeen = new Set([...seen, valueId]);
    let node: GeometryInputCollectionNode | null = null;
    if (value?.kind === "none") node = { kind: "none" };
    else if (value?.kind === "alias") {
      if (value.targetValueId.startsWith("carry-collection:")) {
        const carryBindingId = value.targetValueId.slice("carry-collection:".length);
        const geometryType = "type" in value ? value.type.elementType : null;
        node = carryBindingId && geometryType &&
          (carryBindingId.startsWith("binding:") || carryBindingId.startsWith("module-binding:"))
          ? {
              kind: "carryReference",
              collectionValueId: value.targetValueId,
              geometryType
            }
          : null;
      } else {
        node = geometryCollectionNodeForValueId(value.targetValueId, nextSeen);
      }
    } else if (value?.kind === "literal") {
      const targets = value.members.map((member) => geometryTargetForArrayMember(member.target)).filter(
        (target): target is NonNullable<typeof target> => target !== null
      );
      node = targets.length === value.members.length
        ? { kind: "leaf", targets }
        : null;
    }
    if (node) {
      geometryCollectionNodesByValueId.set(valueId, node);
      return node;
    }
    if (existing) return existing;
    return null;
  };
  const optionalGeometryIterationSources = new Map<string, import("./moduleGeometryRuntime").OptionalGeometryIterationSource>();
  const optionalGeometryIterationSourceFor = (
    valueId: string,
    geometryType: import("./moduleGeometryRuntime").OptionalGeometryIterationSource["geometryType"],
    seen = new Set<string>(),
    sources = optionalGeometryIterationSources
  ): import("./moduleGeometryRuntime").OptionalGeometryIterationSource | null => {
    const prepared = sources.get(valueId);
    if (prepared) return prepared.geometryType === geometryType ? prepared : null;
    if (seen.has(valueId)) return null;
    const semantic = sourceLexicalNamespace?.geometryArraySemanticAnalysis?.genericValuesByStatementId.get(valueId);
    const element = semantic?.valueType.elementType;
    if (!isDslOptionalValueType(element) || element.valueType.kind !== geometryType) return null;
    const value = semantic?.value;
    if (!value) return null;
    const source: import("./moduleGeometryRuntime").OptionalGeometryIterationSource | null = value.kind === "alias"
      ? optionalGeometryIterationSourceFor(value.targetValueId, geometryType, new Set([...seen, valueId]), sources)
      : value.kind === "literal" ? {
          geometryType,
          members: value.members.map(member => {
            if (member.target.kind === "scalarValue" && member.sourceText.trim() === "none" &&
                isDslOptionalValueType(member.elementType) && member.elementType.valueType.kind === geometryType) {
              return { kind: "none" };
            }
            const target = geometryTargetForArrayMember(member.target);
            if (target?.kind === "coordinate" && geometryType === "point") return { kind: "some", target };
            if ((target?.kind === "drawable" || target?.kind === "geometryValue") && target.geometryType === geometryType) {
              return { kind: "some", target };
            }
            return { kind: "unavailable" };
          })
        } : null;
    if (source) sources.set(valueId, source);
    return source;
  };
  type GeometryCollectionCarrySourceResolution = {
    source: import("../scalars/bindingVersions").ImmutableGeometryCollectionSource;
    valueType: DslArrayValueType;
  };
  // The parameter and ordinary declaration must compete in the same
  // lexical scope walk. A parameter shadows file-root declarations, while
  // a nearer namespace/carry declaration shadows the parameter.
  const carryCollectionLexicalSource = (
    namespace: import("./sourceLexicalNamespaceIndex").SourceLexicalNamespaceIndex,
    statements: readonly DslStatement[],
    statementIds: ReadonlyMap<number, string>,
    statementIndex: number,
    path: ReturnType<typeof parseDslReferenceToken>,
    allowModuleParameter: boolean
  ) => {
    const parameter = allowModuleParameter && !path.absolute && path.segments.length === 1
      ? moduleParameterByName(statements, statementIds, statementIndex, path.segments[0]!) : null;
    const lookup = parameter
      ? resolveModuleLexicalDeclaration({
          sourceNamespace: namespace, stableStatementIdByIndex: statementIds,
          parameterOverlays: [{
            bodyScopeId: `module:${parameter.definitionStatementId}`, value: parameter.parameter,
            parameters: [{ index: parameter.parameterIndex, name: parameter.parameter.name, value: parameter.parameter }]
          }]
        }, statementIndex, path.segments[0]!)
      : resolveSourceLexicalPath(namespace, statementIndex, path);
    return { parameter, lookup };
  };
  const geometryCollectionSourceForRaw = (
    raw: string,
    statementIndex: number,
    seen = new Set<string>(),
    expectedType?: DslArrayValueType,
    document?: import("./moduleRuntimeContext").ModuleRuntimeDocument,
    carryCompilation = immutableCarryCompilation,
    carrySourceId?: string
  ): GeometryCollectionCarrySourceResolution | null => {
    const namespace = document?.sourceLexicalNamespace ?? sourceLexicalNamespace;
    if (!namespace) return null;
    const phase = carrySourceId ? namespace.geometryArraySemanticAnalysis?.valuesByStatementId.get(carrySourceId) : undefined;
    const phaseType = dslRequiredValueTypeOf(phase?.declaredValueType);
    if (phase) {
      if (phase.carrySource?.raw !== raw || phase.statementIndex !== statementIndex || !phase.value ||
          !isDslArrayValueType(phaseType) || !isDslGeometryValueType(phaseType.elementType)) return null;
      return { source: { kind: "value", valueId: phase.statementId }, valueType: phaseType };
    }
    const parsedReference = parseDslSourceReference(raw.trim());
    if (parsedReference.kind === "valid" && parsedReference.reference.occurrenceIndex === null) {
      const path = parsedReference.reference.path;
      const propertyPath = parsedReference.reference.property?.split(".").filter(Boolean) ?? [];
      const statementIds = document?.statementIdByStatementIndex ?? stableStatementIdByIndex;
      if (!statementIds) return null;
      const { parameter, lookup } = carryCollectionLexicalSource(
        namespace, document?.statements ?? parsed.statements, statementIds, statementIndex, path, true
      );
      if (lookup.kind === "parameter") {
        const parameterType = parameter?.parameter.valueType;
        return parameter && propertyPath.length === 0 && isDslArrayValueType(parameterType) && isDslGeometryValueType(parameterType.elementType)
          ? { source: { kind: "value", valueId: `${parameter.definitionStatementId}:parameter:${parameter.parameterIndex}` }, valueType: parameterType }
          : null;
      }
      if (lookup.kind === "resolved" && lookup.declaration.kind === "carry") {
        const carry = lookup.declaration.statement.kind === "element"
          ? lookup.declaration.statement.forCarries?.find((candidate) => candidate.name === lookup.declaration.name)
          : undefined;
        const valueType = dslRequiredValueTypeOf(carry?.valueType);
        const field = carryCollectionDeclarationForPath(lookup.declaration.statementIndex, [...path.segments.slice(1), ...propertyPath], carryCompilation);
        const fieldType = dslRequiredValueTypeOf(field?.valueType);
        if (field && fieldType && isDslArrayValueType(fieldType) && isDslGeometryValueType(fieldType.elementType)) {
          return { source: { kind: "value", valueId: carryCollectionIdForDeclaration(field) }, valueType: fieldType };
        }
        if (valueType && isDslArrayValueType(valueType) && isDslGeometryValueType(valueType.elementType)) {
          return { source: { kind: "value", valueId: immutableCarryCollectionValueId(`binding:${lookup.declaration.statementId}`) }, valueType };
        }
      }
      if (lookup.kind === "invalidTraversal" && lookup.declaration.kind === "carry") {
        const field = carryCollectionDeclarationForPath(lookup.declaration.statementIndex, [...path.segments.slice(1), ...propertyPath], carryCompilation);
        const fieldType = dslRequiredValueTypeOf(field?.valueType);
        if (field && fieldType && isDslArrayValueType(fieldType) && isDslGeometryValueType(fieldType.elementType)) {
          return { source: { kind: "value", valueId: carryCollectionIdForDeclaration(field) }, valueType: fieldType };
        }
      }
      if (lookup.kind === "invalidTraversal" && (lookup.declaration.kind === "typedDeclaration" || lookup.declaration.kind === "recordValue") && (path.segments.length > 1 || propertyPath.length > 0)) {
        const sourceStatement = lookup.declaration.statement as Extract<DslStatement, { kind: "typedDeclaration" }>;
        const recordType = dslRequiredValueTypeOf(sourceStatement.valueType);
        if (recordType?.kind === "record") {
          const recordDefinition = recordDefinitionForValueType(recordType, lookup.declaration.statementIndex, document);
          if (recordDefinition) {
            let currentDefinition = recordDefinition;
            let currentRaw = sourceStatement.initializer;
            let currentSpan = sourceStatement.payloadSpans.initializer!;
            const fieldPath = [...path.segments.slice(1), ...propertyPath];
            for (const [index, fieldName] of fieldPath.entries()) {
              const field = parseRecordConstructorFields({ initializer: currentRaw, initializerSpan: currentSpan, definition: currentDefinition })?.fields.find((candidate) => candidate.fieldName === fieldName);
              if (!field) break;
              currentRaw = field.value;
              currentSpan = field.valueSpan;
              const fieldType = field.expectedType;
              if (index === fieldPath.length - 1 && isDslArrayValueType(fieldType) && isDslGeometryValueType(fieldType.elementType)) {
                return geometryCollectionSourceForRaw(currentRaw, lookup.declaration.statementIndex, new Set([...seen, path.segments.join(".")]), expectedType, document, carryCompilation);
              }
              const nested = dslRequiredValueTypeOf(fieldType);
              if (!nested || nested.kind !== "record") break;
              currentDefinition = namespace.recordSemanticAnalysis?.definitionsByStatementId.get(nested.identity ?? "") ?? currentDefinition;
            }
          }
        }
      }
      if (lookup.kind === "resolved" && (lookup.declaration.kind === "typedDeclaration" || lookup.declaration.kind === "recordValue")) {
        const semantic = namespace.geometryArraySemanticAnalysis?.genericValuesByStatementId.get(lookup.declaration.statementId) ??
          namespace.geometryArraySemanticAnalysis?.valuesByStatementId.get(lookup.declaration.statementId);
        const semanticValueType = semantic ? ("valueType" in semantic ? semantic.valueType : semantic.declaredValueType) : null;
        const semanticRequiredType = semanticValueType ? dslRequiredValueTypeOf(semanticValueType) : null;
        if (semantic && semanticRequiredType?.kind === "array" && isDslGeometryValueType(semanticRequiredType.elementType)) {
          // Keep the compiled value identity even when the node is a deferred
          // value-for map; the Module runtime installs its path-specific node.
          return { source: { kind: "value", valueId: semantic.statementId }, valueType: semanticRequiredType };
        }
        // A record field collection uses the same authored collection
        // expression as the record constructor. Resolve that expression and
        // lower it through the ordinary geometry-array owner.
        const sourceStatement = lookup.declaration.statement as Extract<DslStatement, { kind: "typedDeclaration" }>;
        const recordType = dslRequiredValueTypeOf(sourceStatement.valueType);
        if (recordType?.kind === "record" && (path.segments.length > 1 || propertyPath.length > 0)) {
          const recordDefinition = recordDefinitionForValueType(recordType, lookup.declaration.statementIndex, document);
          if (recordDefinition) {
            let currentDefinition = recordDefinition;
            let currentRaw = sourceStatement.initializer;
            let currentSpan = sourceStatement.payloadSpans.initializer!;
            const fieldPath = [...path.segments.slice(1), ...propertyPath];
            for (const [index, fieldName] of fieldPath.entries()) {
              const field = parseRecordConstructorFields({ initializer: currentRaw, initializerSpan: currentSpan, definition: currentDefinition })?.fields.find((candidate) => candidate.fieldName === fieldName);
              if (!field) break;
              currentRaw = field.value;
              currentSpan = field.valueSpan;
              const fieldType = field.expectedType;
              if (index === fieldPath.length - 1) {
                if (isDslArrayValueType(fieldType) && isDslGeometryValueType(fieldType.elementType)) {
                  return geometryCollectionSourceForRaw(currentRaw, lookup.declaration.statementIndex, new Set([...seen, path.segments.join(".")]), expectedType, document, carryCompilation);
                }
                break;
              }
              const nested = dslRequiredValueTypeOf(fieldType);
              if (!nested || nested.kind !== "record") break;
              currentDefinition = namespace.recordSemanticAnalysis?.definitionsByStatementId.get(nested.identity ?? "") ?? currentDefinition;
            }
          }
        }
      }
      if (lookup.kind === "resolved") {
        const semantic = namespace.geometryArraySemanticAnalysis?.genericValuesByStatementId.get(lookup.declaration.statementId) ??
          namespace.geometryArraySemanticAnalysis?.valuesByStatementId.get(lookup.declaration.statementId);
        const semanticValueType = semantic ? ("valueType" in semantic ? semantic.valueType : semantic.declaredValueType) : null;
        const semanticRequiredType = semanticValueType ? dslRequiredValueTypeOf(semanticValueType) : null;
        if (semantic && semanticRequiredType?.kind === "array" && isDslGeometryValueType(semanticRequiredType.elementType)) {
          return { source: { kind: "value", valueId: semantic.statementId }, valueType: semanticRequiredType };
        }
      }
    }
    // The legacy inline source produces root runtime element identities.
    // Never apply those identities to a different defining document.
    if (document) return null;
    const parsedArray = parseGeometryArrayExpression(raw.trim(), undefined, options.stagedRootScalarReferenceRoles);
    if (parsedArray.expression?.kind !== "literal") return null;
    const geometryElementTypeFor = (
      geometryType: "point" | "line" | "path",
      pointKey?: string
    ): import("./dslValueTypes").DslGeometryValueType => ({ kind: pointKey ? "point" : geometryType });
    type GeometryCollectionLiteralTarget = Exclude<GeometryInputTarget, { kind: "collectionIndex" } | { kind: "collectionValue" }>;
    const targets: Array<{ target: GeometryCollectionLiteralTarget; elementType: import("./dslValueTypes").DslGeometryValueType } | null> = parsedArray.expression.members.map((member) => {
      const reference = parseDslSourceReference(member.text);
      if (reference.kind !== "valid" || reference.reference.occurrenceIndex !== null) return null;
      const lookup = resolveSourceLexicalPath(namespace, statementIndex, reference.reference.path);
      if (lookup.kind === "resolved" && lookup.declaration.kind === "geometry") {
        const elementId = compiled.elementIdsByStatementIndex?.get(lookup.declaration.statementIndex);
        const geometryStatement = lookup.declaration.statement as Extract<DslStatement, { kind: "element" }>;
        const selection = resolveGeometryArrayStageSelection?.({
          statementIndex: lookup.declaration.statementIndex,
          statementId: lookup.declaration.statementId,
          useStatementIndex: statementIndex,
          members: reference.reference.property?.split(".") ?? []
        });
        const property = selection?.propertyPath.join(".") ?? reference.reference.property;
        const pointKey = property === "start" || property === "end"
          ? property
          : undefined;
        const geometryType = geometryStatement.category === "point" ? "point" as const : geometryStatement.category === "line" ? "line" as const : "path" as const;
        return elementId
          ? { target: { kind: "drawable" as const, elementId, geometryType, ...(pointKey ? { pointKey } : {}), ...(selection?.stagePath ? { stagePath: selection.stagePath } : {}) }, elementType: geometryElementTypeFor(geometryType, pointKey) }
          : null;
      }
      if (lookup.kind === "resolved" && lookup.declaration.kind === "carry") {
        const carry = lookup.declaration.statement.kind === "element"
          ? lookup.declaration.statement.forCarries?.find((candidate) => candidate.name === lookup.declaration.name)
          : undefined;
        const valueType = dslRequiredValueTypeOf(carry?.valueType);
        const pointKey = reference.reference.property === "start" || reference.reference.property === "end"
          ? reference.reference.property
          : undefined;
        return valueType && isDslGeometryValueType(valueType)
          ? { target: { kind: "geometryCarry" as const, bindingId: `binding:${lookup.declaration.statementId}`, geometryType: valueType.kind, ...(pointKey ? { pointKey } : {}) }, elementType: geometryElementTypeFor(valueType.kind, pointKey) }
          : null;
      }
      if (lookup.kind === "resolved" && (lookup.declaration.kind === "typedDeclaration" || lookup.declaration.kind === "recordValue")) {
        const sourceStatement = lookup.declaration.statement as Extract<DslStatement, { kind: "typedDeclaration" }>;
        const valueType = dslRequiredValueTypeOf(sourceStatement.valueType);
        if (!isDslGeometryValueType(valueType)) return null;
        const pointKey = reference.reference.property === "start" || reference.reference.property === "end"
          ? reference.reference.property
          : undefined;
        return { target: { kind: "geometryValue" as const, occurrence: { sourceStatementId: lookup.declaration.statementId, instancePath: [] }, geometryType: valueType.kind as "point" | "line" | "path", ...(pointKey ? { pointKey } : {}) }, elementType: geometryElementTypeFor(valueType.kind, pointKey) };
      }
      return null;
    });
    if (targets.some((target) => target === null)) return null;
    const resolvedTargets = targets as Array<NonNullable<(typeof targets)[number]>>;
    if (expectedType && resolvedTargets.some((target) => !isDslValueTypeAssignable(
      { kind: "array", elementType: target.elementType },
      expectedType
    ))) return null;
    const literalType = expectedType ?? (resolvedTargets[0]
      ? { kind: "array" as const, elementType: resolvedTargets[0].elementType }
      : null);
    return literalType
      ? { source: { kind: "node", node: { kind: "leaf", targets: resolvedTargets.map((target) => target.target) } }, valueType: literalType }
      : null;
  };

  // missing-attribute-value ("well-formed but currently-empty named value" -
  // see dslArgScanner.ts) is deliberately excluded from the fatal gate here,
  // matching dslValueSpans.ts's existing carve-out for the same code: an
  // intentionally-blank `key:` (typed by hand, || spliced in as a
  // command-line creation draft) still yields a compiled document with an
  // ordinary element-level diagnostic, the same way an unresolved reference
  // does, instead of discarding the whole document back to its last-good
  // state. Every other error-severity diagnostic - actual syntax errors,
  // type errors, etc. - keeps making the document fatal. A missing record
  // constructor field is allowed through this gate so scalar projections can
  // still report independent control-flow diagnostics; the final diagnostic
  // gate below still rejects the document.
  const isEarlyFatalDiagnostic = (item: DslDiagnostic) =>
    item.severity === "error" &&
    item.code !== MISSING_ATTRIBUTE_VALUE_CODE &&
    item.code !== "record-constructor-missing-field" &&
    // The preliminary lexical pass has no final Module authority. Only the
    // materialized pass can publish the selector; if it cannot run, its
    // predecessor's diagnostic remains in the final error set.
    !(hasModuleStatements && (item.code === "output-public-layer-reference-unavailable" ||
      item.code === "layer-visibility-public-target-incomplete" ||
      item.code === "style-public-color-reference-unavailable")) &&
    !isTransformationAuthoringDiagnostic(item, parsed.statements) &&
    !(hasModuleStatements && item.code?.includes("transformation"));
  const earlyFatalDiagnostics = baseDiagnostics.filter(isEarlyFatalDiagnostic);
  const exactCurrentModuleRootAnalysis = moduleRuntimeContext?.analysisFor(moduleRuntimeContext.rootDocumentId);
  const canFinalizeModuleDiagnostics = Boolean(
    hasModuleStatements &&
    moduleRuntimeContext &&
    graphNamespace &&
    sourceNamespaceHasCompleteIdentity &&
    stableStatementIdByIndex &&
    sourceLexicalNamespace &&
    exactCurrentModuleRootAnalysis &&
    !exactCurrentModuleRootAnalysis.diagnostics.some((diagnostic) =>
      diagnostic.severity === "error" && !diagnostic.isolatedExtractPart
    )
  );
  const canDeferIndependentFatal = earlyFatalDiagnostics.length > 0 &&
    earlyFatalDiagnostics.every((item) => projectedIndependentDiagnostics?.has(item) === true) &&
    canFinalizeModuleDiagnostics;
  const rejectPreflight = (independentDiagnostics: readonly DslDiagnostic[]=[]): CompiledDslDocument => {
    // An incomplete Style value must not erase the owning Module's
    // source-only declaration/type authority. This is a single semantic
    // pass over the existing parsed snapshot, not candidate compilation
    // or runtime evaluation. A saved graph retains its own authority.
    const sourceStyleAnalysis=!diagnosticGraphRoot&&hasModuleStatements&&sourceLexicalNamespace&&stableStatementIdByIndex&&
      parsed.statements.some(statement=>statement.kind==="modifierDefinition")
      ?analyzeModuleSemantics({statements:parsed.statements,stableStatementIdByIndex,
        sourceNamespace:sourceLexicalNamespace,spans,stagedRootScalarReferenceRoles:options.stagedRootScalarReferenceRoles,
        logicalTextByStatementIndex:new Map(parsed.statements.flatMap((statement,index)=>{
          const logical=parsed.logicalStatementByRangeFrom.get(statement.documentRange.from);
          return logical?[[index,logical.logicalText] as const]:[];
        }))}):undefined;
    return {
      document: null,
      ...(options.stagedRootScalarReferenceRoles ? { stagedRootScalarReferenceRoles: true as const } : {}),
      majorVersion: versionValidation.majorVersion,
      statements: parsed.statements,
      statementMap: versionValidation.majorVersion === 1 && parsed.statements.some((statement) => statement.kind === "transformation" || statement.kind === "extract" || statement.kind === "example")
        ? currentSourceStatementMap() : null,
      sourceLines,
      diagnostics: [...(hasModuleStatements && earlyFatalDiagnostics.length
        ? baseDiagnostics.filter(item => item.code !== "output-public-layer-reference-unavailable" &&
          item.code !== "style-public-color-reference-unavailable")
        : baseDiagnostics), ...(diagnosticGraphRootDiagnostics??[]), ...independentDiagnostics],
      spans,
      sourceElementsByStatementIndex: sourceElementsFor(compiled),
      ...(compiled.transformationRecipes ? { transformationRecipes: compiled.transformationRecipes } : {}),
      ...(compiled.runtimeTransformationRecipes ? { runtimeTransformationRecipes: compiled.runtimeTransformationRecipes } : {}),
      ...(sourceLexicalNamespace ? { sourceLexicalNamespace } : {}),
      ...(diagnosticGraphRoot ? {moduleSemanticAnalysis:diagnosticGraphRoot.moduleSemanticAnalysis,moduleRuntimeContext:bindingGraphContext} : {}),
      ...(sourceStyleAnalysis?{sourceSemanticAnalysis:sourceStyleAnalysis}:{})
    };
  };
  if (earlyFatalDiagnostics.length > 0 && !canDeferIndependentFatal) return rejectPreflight();

  const rootGeometryValuePropertyResolver = sourceLexicalNamespace
    ? ({ statementIndex, node, provisionalQualifiedPoint = false }: {
        statementIndex: number;
        node: Extract<import("../scalars/expressionAst").ScalarExpressionAst, { kind: "geometryProperty" }>;
        provisionalQualifiedPoint?: boolean;
      }) => {
        const lookup = resolveSourceLexicalPath(
          sourceLexicalNamespace,
          statementIndex,
          parseDslReferenceToken(node.elementName)
        );
        const indexedEndpointAxis = node.authoredIndexed ? /^(start|end)\.(x|y)$/.exec(node.property) : null;
        if (
          (node.property === "length" || node.property === "x" || node.property === "y" || indexedEndpointAxis) &&
          node.occurrenceIndex &&
          lookup.kind === "resolved" &&
          lookup.declaration.kind === "typedDeclaration" &&
          lookup.declaration.statement.kind === "typedDeclaration"
        ) {
          const analysis = sourceLexicalNamespace.geometryArraySemanticAnalysis;
          const valueType = dslRequiredValueTypeOf(lookup.declaration.statement.valueType);
          const collection = analysis
            ? collectionValueSemanticForStatement(analysis, lookup.declaration.statementIndex)
            : null;
          if (
            analysis && collection &&
            isDslArrayValueType(valueType) &&
            isDslGeometryValueType(valueType.elementType) &&
            (valueType.elementType.kind === "point"
              ? (node.property === "x" || node.property === "y") && !isDslOptionalValueType(lookup.declaration.statement.valueType)
              : node.property === "length" || indexedEndpointAxis !== null)
          ) {
            const pointPath = indexedEndpointAxis;
            const property = pointPath ? pointPath[2]! : node.property;
            const propertyTarget = valueType.elementType.kind === "point"
              ? { kind: "family" as const, family: "point" as const }
              : { kind: "family" as const, family: "genericPath" as const };
            if (pointPath || numericGeometryPropertySupportedByStaticTarget(propertyTarget, property)) {
              geometryCollectionNodeForValueId(collection.statementId);
              return {
                kind: "geometryCollectionIndex" as const,
                target: {
                  kind: "geometryCollectionIndex" as const,
                  statementId: collection.statementId,
                  statementIndex: collection.statementIndex,
                  geometryType: valueType.elementType.kind === "point" ? "point" as const : "path" as const,
                  collectionValueId: collection.statementId,
                  collectionLength: collectionLengthForValueId(analysis, collection.statementId),
                  targetSourceOrder: lookup.declaration.statementIndex,
                  index: null
                },
                targetSourceOrder: lookup.declaration.statementIndex,
                declaredMemberGeometryType: valueType.elementType.kind,
                property,
                ...(pointPath ? { pointKey: pointPath[1]! } : {}),
                type: { kind: "number" as const }
              };
            }
          }
        }
        if (lookup.kind === "resolved" && lookup.declaration.kind === "carry" && lookup.declaration.statement.kind === "element") {
          const carry = lookup.declaration.statement.forCarries?.find(
            (candidate) => candidate.name === lookup.declaration.name
          );
          const valueType = dslRequiredValueTypeOf(carry?.valueType);
          const propertyParts = node.property.split(".");
          const fieldPropertyKey = propertyParts.at(-1) ?? "";
          const fieldEndpointAxis = options.stagedRootScalarReferenceRoles &&
            /^(start|end)$/.test(propertyParts.at(-2) ?? "") && /^[xy]$/.test(fieldPropertyKey);
          const fieldPath = fieldEndpointAxis ? propertyParts.slice(0, -2)
            : ["length", "x", "y", "startAngleDeg", "endAngleDeg"].includes(fieldPropertyKey)
              ? propertyParts.slice(0, -1) : propertyParts;
          const carryField = fieldPath.length > 0
            ? immutableCarryCompilation?.declarations.find((candidate) =>
                candidate.ownerStatementIndex === lookup.declaration.statementIndex &&
                candidate.name === `${lookup.declaration.name}.${fieldPath.join(".")}`
              )
            : undefined;
          const fieldType = dslRequiredValueTypeOf(carryField?.valueType);
          if (carryField && fieldType && isDslArrayValueType(fieldType) && propertyParts.at(-1) === "length") {
            return {
              kind: "collection" as const,
              collectionValueId: carryCollectionIdForDeclaration(carryField),
              collectionLength: null,
              targetSourceOrder: -1,
              type: { kind: "number" as const }
            };
          }
          if (carryField && fieldType && isDslGeometryValueType(fieldType)) {
            const fieldProperty = propertyParts.slice(fieldPath.length).join(".") || node.property;
            const pointPath = /^(start|end)\.(x|y)$/.exec(fieldProperty);
            const property = pointPath?.[2] ?? fieldProperty;
            if (options.stagedRootScalarReferenceRoles && (isDslOptionalValueType(carryField.valueType) ||
                (pointPath ? fieldType.kind === "point" : !numericGeometryPropertySupportedByStaticTarget(
                  { kind: "family", family: fieldType.kind === "point" ? "point" : "genericPath" }, property
                )))) return null;
            return {
              kind: "geometryCarry" as const,
              bindingId: carryField.bindingId,
              property,
              ...(pointPath ? { pointKey: pointPath[1] } : {}),
              targetSourceOrder: -1,
              type: { kind: "number" as const }
            };
          }
          if (carry && valueType && isDslGeometryValueType(valueType) &&
              (!options.stagedRootScalarReferenceRoles || !isDslOptionalValueType(carry.valueType))) {
            const pointPath = /^(start|end)\.(x|y)$/.exec(node.property);
            const property = pointPath?.[2] ?? node.property;
            const valid = valueType.kind === "point"
              ? (!options.stagedRootScalarReferenceRoles || !pointPath) && (property === "x" || property === "y")
              : property === "length" || property === "startAngleDeg" || property === "endAngleDeg" || Boolean(pointPath);
            if (valid) {
              return {
                kind: "geometryCarry" as const,
                bindingId: `binding:${lookup.declaration.statementId}`,
                property,
                ...(pointPath ? { pointKey: pointPath[1] } : {}),
                targetSourceOrder: lookup.declaration.statementIndex,
                type: { kind: "number" as const }
              };
            }
          }
        }
        if (lookup.kind === "resolved" && lookup.declaration.kind === "carry") {
          const carry = lookup.declaration.statement.kind === "element"
            ? lookup.declaration.statement.forCarries?.find((candidate) => candidate.name === lookup.declaration.name)
            : undefined;
          const valueType = dslRequiredValueTypeOf(carry?.valueType);
          if (valueType && isDslArrayValueType(valueType) && node.property === "length" && !node.occurrenceIndex) {
            return {
              kind: "collection" as const,
              collectionValueId: immutableCarryCollectionValueId(`binding:${lookup.declaration.statementId}`),
              collectionLength: null,
              // A carry's final collection value escapes its owning loop;
              // the loop declaration is not a source-order version that can
              // be compared with a post-loop consumer.
              targetSourceOrder: -1,
              type: { kind: "number" as const }
            };
          }
          const path = parseDslReferenceToken(node.elementName).segments;
          if (path.length > 1 && path[0] === lookup.declaration.name) {
            const field = carryCollectionDeclarationForPath(lookup.declaration.statementIndex, path.slice(1));
            const fieldType = dslRequiredValueTypeOf(field?.valueType);
            if (field && fieldType && isDslArrayValueType(fieldType) && node.property === "length" && !node.occurrenceIndex) {
              return {
                kind: "collection" as const,
                collectionValueId: carryCollectionIdForDeclaration(field),
                collectionLength: null,
                targetSourceOrder: lookup.declaration.statementIndex,
                type: { kind: "number" as const }
              };
            }
          }
        }
        if (lookup.kind === "resolved" && lookup.declaration.statement.kind === "element" &&
            lookup.declaration.statement.extractPart?.declaration === "transformCopy") {
          const targetSourceOrder = lookup.declaration.statementIndex;
          const elementId = compiled.elementIdsByStatementIndex?.get(targetSourceOrder);
          if (!elementId) return null;
          const stage = resolveTransformationStageSelection({
            useStatementIndex: statementIndex,
            ownerId: elementId,
            members: node.property.split("."),
            recipes: compiled.runtimeTransformationRecipes ?? compiled.transformationRecipes ?? []
          });
          const property = stage.propertyPath.join(".");
          if (!numericGeometryPropertySupportedByStaticTarget({ kind: "family", family: lookup.declaration.statement.category === "point" ? "point" : "genericPath" }, property)) return null;
          return {
            elementId, property, stagePath: stage.stagePath, targetSourceOrder,
            type: { kind: "number" as const }
          };
        }
        if (lookup.kind !== "resolved" ||
            lookup.declaration.kind !== "typedDeclaration" ||
            lookup.declaration.statement.kind !== "typedDeclaration" ||
            !isDslGeometryValueType(lookup.declaration.statement.valueType)) {
          if (
            lookup.kind === "resolved" &&
            lookup.declaration.kind === "typedDeclaration" &&
            lookup.declaration.statement.kind === "typedDeclaration" &&
            node.property === "length" &&
            !node.occurrenceIndex
          ) {
            const collectionAnalysis = sourceLexicalNamespace.geometryArraySemanticAnalysis;
            const value = collectionAnalysis
              ? collectionValueSemanticForStatement(collectionAnalysis, lookup.declaration.statementIndex)
              : null;
            const length = value && collectionAnalysis
              ? collectionLengthForValueId(collectionAnalysis, value.statementId)
              : null;
            // A conditional collection keeps its identity even when its
            // cardinality must be selected at runtime. Preserve that null.
            if (value && isDslArrayValueType(value.declaredValueType)) {
              return {
                kind: "collection" as const,
                collectionValueId: value.statementId,
                collectionLength: length,
                targetSourceOrder: lookup.declaration.statementIndex,
                type: { kind: "number" as const }
              };
            }
          }
          // Module export property resolution is owned by the later Module
          // semantic pass. Keep the first scalar pass fail-closed without
          // emitting a duplicate geometry diagnostic for a qualified
          // collection candidate; Module lowering replaces this placeholder
          // with the exact export identity or its diagnostic. For indexed
          // point properties only the scalar analysis passes may use it.
          const path = parseDslReferenceToken(node.elementName);
          const instanceLookup = path.segments.length === 2
            ? resolveSourceLexicalDeclaration(sourceLexicalNamespace, statementIndex, path.segments[0]!)
            : null;
          if ((node.property === "length" ||
              (provisionalQualifiedPoint && node.occurrenceIndex && (node.property === "x" || node.property === "y"))) &&
              instanceLookup?.kind === "resolved" && instanceLookup.declaration.kind === "moduleInstance") {
            return {
              kind: "collection" as const,
              collectionValueId: JSON.stringify([instanceLookup.declaration.statementId, path.segments[1]]),
              collectionLength: 0,
              targetSourceOrder: instanceLookup.declaration.statementIndex,
              type: { kind: "number" as const }
            };
          }
          return null;
        }
        const declaredInterfaceType = lookup.declaration.statement.valueType.kind;
        const pointPath = /^(start|end)\.(x|y)$/.exec(node.property);
        const property = pointPath ? pointPath[2]! : node.property;
        const pointKey = pointPath?.[1];
        const valid = numericGeometryPropertySupportedByStaticTarget(
          numericStaticTargetForGeometryValueStatement(lookup.declaration.statement),
          property
        ) || (declaredInterfaceType !== "point" && Boolean(pointPath));
        if (!valid) return null;
        return {
          kind: "geometryValue" as const,
          occurrence: { sourceStatementId: stableStatementIdByIndex!.get(lookup.declaration.statementIndex)!, instancePath: [] },
          property,
          ...(pointKey ? { pointKey } : {}),
          targetSourceOrder: lookup.declaration.statementIndex,
          type: { kind: "number" as const }
        };
      }
    : undefined;

  const rootGeometryBuiltinResolver = sourceLexicalNamespace
    ? ({ statementIndex, node, expectedGeometryType, geometryEndpoint }: {
        statementIndex: number;
        node: Extract<ScalarExpressionAst, { kind: "reference" | "collectionIndex" | "geometryProperty" }>;
        occurrenceIndex: number | null;
        expectedGeometryType: import("./moduleGeometryInterfaces").ModuleGeometryInterfaceType;
        geometryEndpoint?: boolean;
      }): ScalarExpressionResolvedGeometryTarget | undefined => {
        const indexed = node.kind === "collectionIndex"
          ? { name: node.name, index: node.index, property: undefined }
          : node.kind === "geometryProperty" && node.occurrenceIndex
            ? { name: node.elementName, index: node.occurrenceIndex, property: node.property }
            : null;
        if (indexed) {
          const lookup = resolveSourceLexicalPath(sourceLexicalNamespace, statementIndex, parseDslReferenceToken(indexed.name));
          if (lookup.kind !== "resolved" || lookup.declaration.kind !== "typedDeclaration" ||
              lookup.declaration.statement.kind !== "typedDeclaration") return undefined;
          const analysis = sourceLexicalNamespace.geometryArraySemanticAnalysis;
          const valueType = dslRequiredValueTypeOf(lookup.declaration.statement.valueType);
          const collection = analysis && collectionValueSemanticForStatement(analysis, lookup.declaration.statementIndex);
          if (!analysis || !collection || !isDslArrayValueType(valueType) ||
              !isDslGeometryValueType(valueType.elementType)) return undefined;

          const elementType = valueType.elementType.kind;
          const endpoint = indexed.property === "start" || indexed.property === "end";
          // Prove the selector against the declared member, not its backing
          // drawable: a point[] can itself be built from derived points.
          const pointKey = endpoint && elementType !== "point" && expectedGeometryType === "point" && !geometryEndpoint
            ? indexed.property : undefined;
          const endpointCarrier = geometryEndpoint && endpoint && elementType !== "point";
          if (!pointKey && ((indexed.property && !endpointCarrier) ||
              !isModuleGeometryInterfaceAssignable(elementType, expectedGeometryType))) return undefined;
          const geometryType = pointKey ? "point" : elementType;
          const collectionLength = collectionLengthForValueId(analysis, collection.statementId);

          if (indexed.index.kind === "numberLiteral") {
            const index = indexed.index.value;
            if (!Number.isInteger(index) || index < 0 || (collectionLength !== null && index >= collectionLength)) return undefined;
            let value = collection.value;
            const seen = new Set<string>();
            while (value?.kind === "alias" && !seen.has(value.targetValueId)) {
              seen.add(value.targetValueId);
              value = geometryArraySemanticForValueId(value.targetValueId)?.value ?? null;
            }
            const target = value?.kind === "literal" ? value.members[index]?.target : undefined;
            if (target?.kind === "geometry" || target?.kind === "geometryValue") {
              const selectedKey = pointKey ?? target.pointKey;
              const selected = {
                statementId: target.statementId,
                statementIndex: target.statementIndex,
                geometryType,
                ...(selectedKey ? { pointKey: selectedKey } : {}),
                stagePath: target.stagePath ?? ["final"]
              };
              return target.kind === "geometryValue"
                ? { ...selected, kind: "geometryValue", occurrence: { sourceStatementId: target.statementId, instancePath: [] } }
                : selected;
            }
          }

          // The existing dynamic carrier can select a point member or a
          // path for a tangent operand, not project a runtime path to a
          // point. Do not emit a pointKey that the wire cannot represent.
          if (pointKey) return undefined;
          geometryCollectionNodeForValueId(collection.statementId);
          return {
            kind: "geometryCollectionIndex",
            statementId: collection.statementId,
            statementIndex: collection.statementIndex,
            geometryType: expectedGeometryType,
            collectionValueId: collection.statementId,
            collectionLength,
            targetSourceOrder: lookup.declaration.statementIndex,
            index: null
          };
        }
        if (node.kind === "reference") {
          const lookup = resolveSourceLexicalPath(sourceLexicalNamespace, statementIndex, parseDslReferenceToken(node.name));
          if (lookup.kind === "resolved" && lookup.declaration.kind === "typedDeclaration" && lookup.declaration.statement.kind === "typedDeclaration") {
            const valueType = dslRequiredValueTypeOf(lookup.declaration.statement.valueType);
            if (valueType && isDslGeometryValueType(valueType) && isModuleGeometryInterfaceAssignable(valueType.kind, expectedGeometryType)) {
              return {
                kind: "geometryValue" as const,
                occurrence: { sourceStatementId: lookup.declaration.statementId, instancePath: [] },
                statementId: lookup.declaration.statementId,
                statementIndex: lookup.declaration.statementIndex,
                geometryType: valueType.kind
              };
            }
          }
          if (lookup.kind === "resolved" && lookup.declaration.kind === "carry") {
            const carry = lookup.declaration.statement.kind === "element"
              ? lookup.declaration.statement.forCarries?.find((candidate) => candidate.name === lookup.declaration.name)
              : undefined;
            const valueType = dslRequiredValueTypeOf(carry?.valueType);
            if (valueType && isDslGeometryValueType(valueType)) {
              return {
                kind: "geometryCarry" as const,
                bindingId: `binding:${lookup.declaration.statementId}`,
                statementId: lookup.declaration.statementId,
                statementIndex: lookup.declaration.statementIndex,
                geometryType: valueType.kind
              };
            }
          }
          return undefined;
        }
        if (node.kind !== "geometryProperty") return undefined;
        const lookup = resolveSourceLexicalPath(
          sourceLexicalNamespace,
          statementIndex,
          parseDslReferenceToken(node.elementName)
        );
        const endpointSuffix = expectedGeometryType === "path" && ["start", "end"].includes(node.property.split(".").at(-1) ?? "");
        const fieldPath = node.property.split(".").slice(0, endpointSuffix ? -1 : undefined);
        if (lookup.kind === "resolved" && lookup.declaration.kind === "carry") {
          if (endpointSuffix && fieldPath.length === 0) {
            const carry = lookup.declaration.statement.kind === "element"
              ? lookup.declaration.statement.forCarries?.find((candidate) => candidate.name === lookup.declaration.name)
              : undefined;
            const valueType = dslRequiredValueTypeOf(carry?.valueType);
            if (valueType && isDslGeometryValueType(valueType)) {
              return {
                kind: "geometryCarry" as const,
                bindingId: `binding:${lookup.declaration.statementId}`,
                statementId: lookup.declaration.statementId,
                statementIndex: lookup.declaration.statementIndex,
                geometryType: "path" as const
              };
            }
          }
          const field = immutableCarryCompilation?.declarations.find((candidate) =>
            candidate.ownerStatementIndex === lookup.declaration.statementIndex &&
            candidate.name === `${lookup.declaration.name}.${fieldPath.join(".")}`
          );
          const fieldType = dslRequiredValueTypeOf(field?.valueType);
          if (field && fieldType && isDslGeometryValueType(fieldType)) {
            return {
              kind: "geometryCarry" as const,
              bindingId: field.bindingId,
              statementId: lookup.declaration.statementId,
              statementIndex: -1,
              geometryType: fieldType.kind
            };
          }
        }
        if (
          lookup.kind === "resolved" &&
          lookup.declaration.kind === "typedDeclaration" &&
          lookup.declaration.statement.kind === "typedDeclaration"
        ) {
          const geometryValueType = dslRequiredValueTypeOf(lookup.declaration.statement.valueType);
          if (
            fieldPath.length === 0 &&
            geometryValueType &&
            isDslGeometryValueType(geometryValueType) &&
            isModuleGeometryInterfaceAssignable(geometryValueType.kind, expectedGeometryType)
          ) {
            return {
              kind: "geometryValue" as const,
              occurrence: { sourceStatementId: lookup.declaration.statementId, instancePath: [] },
              statementId: lookup.declaration.statementId,
              statementIndex: lookup.declaration.statementIndex,
              geometryType: expectedGeometryType
            };
          }
        }
        if (
          lookup.kind !== "resolved" ||
          lookup.declaration.kind !== "typedDeclaration" ||
          lookup.declaration.statement.kind !== "typedDeclaration" ||
          !isDslRecordValueType(dslRequiredValueTypeOf(lookup.declaration.statement.valueType))
        ) return undefined;
        const recordAnalysis = sourceLexicalNamespace.recordSemanticAnalysis;
        const recordValue = recordAnalysis?.valuesByStatementId.get(lookup.declaration.statementId);
        let valueType: import("./dslValueTypes").DslValueType | null = recordValue?.typeIdentity
          ? recordAnalysis?.definitionsByStatementId.get(recordValue.typeIdentity)
            ? { kind: "record" as const, name: recordAnalysis.definitionsByStatementId.get(recordValue.typeIdentity)!.name, identity: recordValue.typeIdentity }
            : null
          : null;
        for (const part of fieldPath) {
          if (valueType && isDslRecordValueType(valueType)) {
            const field: import("./recordSemanticAnalysis").RecordFieldSemantic | undefined = recordAnalysis?.definitionsByStatementId.get(valueType.identity ?? "")?.fields.find((candidate) => candidate.name === part);
            if (!field) return undefined;
            valueType = field.type;
          } else {
            return undefined;
          }
        }
        return valueType && isDslGeometryValueType(valueType)
          ? {
              statementId: lookup.declaration.statementId,
              statementIndex: lookup.declaration.statementIndex,
              geometryType: valueType.kind
            }
          : undefined;
      }
    : undefined;

  // Both ordinary indexes and compiler-projected record field indexes use
  // this same source/Module collection owner and deferred runtime identity.
  const rootCollectionSourceForPath = (statementIndex: number, path: ReturnType<typeof parseDslReferenceToken>) => {
    if (!sourceLexicalNamespace) return null;
    const lookup = resolveSourceLexicalPath(sourceLexicalNamespace, statementIndex, path);
    let value: ReturnType<typeof collectionValueSemanticForStatement> = null;
    let targetSourceOrder: number | null = null;
    let collectionValueId: string | null = null;
    if (lookup.kind === "resolved" && lookup.declaration.kind === "typedDeclaration") {
      value = sourceLexicalNamespace.geometryArraySemanticAnalysis
        ? collectionValueSemanticForStatement(sourceLexicalNamespace.geometryArraySemanticAnalysis, lookup.declaration.statementIndex)
        : null;
      targetSourceOrder = lookup.declaration.statementIndex;
      collectionValueId = value?.statementId ?? null;
    } else if (lookup.kind === "resolved" && lookup.declaration.kind === "carry") {
      // A geometry carry is a runtime collection slot, not a declaration
      // with a static members node. Resolve its exact authored clause using
      // the same lexical owner and carry identity as the iteration receipt.
      const declaration = lookup.declaration;
      const type = sourceDeclaredValueTypeForDeclaration(declaration, stableStatementIdByIndex?.get(declaration.statementIndex));
      if (type && isDslArrayValueType(type) && isDslGeometryValueType(type.elementType) &&
          geometryArrayModuleOwnerIndexOf(parsed.statements, declaration.statementIndex) === null) {
        return { value: null, targetSourceOrder: declaration.statementIndex,
          collectionValueId: immutableCarryCollectionValueId(bindingIdForStableStatementId(declaration.statementId)) };
      }
    } else if (path.segments.length === 2 && lookup.kind === "invalidTraversal" && lookup.declaration.kind === "moduleInstance") {
      const instance = lookup.declaration.statement;
      if (instance.kind !== "moduleInstance") return null;
      const runtimeInstance = moduleRuntimeContext?.analysisFor(moduleRuntimeContext.rootDocumentId)?.instancesByStatementId.get(lookup.declaration.statementId);
      const runtimeDefinition = moduleRuntimeContext && runtimeInstance?.callee
        ? moduleRuntimeContext.definitionFor(runtimeInstance.callee.definitionIdentity)
        : undefined;
      if (runtimeDefinition && moduleRuntimeContext) {
        const definingAnalysis = moduleRuntimeContext.documentFor(runtimeDefinition.documentId ?? moduleRuntimeContext.rootDocumentId)?.sourceLexicalNamespace.geometryArraySemanticAnalysis;
        const exported = runtimeDefinition.exports.find((candidate) => candidate.kind === "collection" && candidate.name === path.segments[1]);
        if (exported?.kind === "collection" && definingAnalysis) {
          value = definingAnalysis.genericValuesByStatementId.get(exported.exportedStatementId) ?? null;
          targetSourceOrder = lookup.declaration.statementIndex;
          collectionValueId = geometryArrayDeferredModuleExportId(lookup.declaration.statementId, path.segments[1]!);
        }
      }
    }
    return value ? { value, targetSourceOrder, collectionValueId: collectionValueId ?? value.statementId } : null;
  };

  const rootCollectionIndexResolver = sourceLexicalNamespace
    ? ({ statementIndex, node }: {
        statementIndex: number;
        node: Extract<import("../scalars/expressionAst").ScalarExpressionAst, { kind: "collectionIndex" }>;
      }) => {
        const recordFieldPrefix = "__nui_record_field__";
        if (node.name.startsWith(recordFieldPrefix)) {
          try {
            const encoded = JSON.parse(node.name.slice(recordFieldPrefix.length)) as unknown;
            const encodedPath = Array.isArray(encoded) && encoded.length === 3 && encoded[1] === "path" && Array.isArray(encoded[2])
              ? encoded[2].flatMap((entry): { recordStatementId: string; fieldIndex: number }[] =>
                  Array.isArray(entry) && typeof entry[0] === "string" && typeof entry[1] === "number" && Number.isInteger(entry[1]) && entry[1] >= 0
                    ? [{ recordStatementId: entry[0], fieldIndex: entry[1] }]
                    : [])
              : Array.isArray(encoded) && encoded.length === 3 && typeof encoded[1] === "string" && typeof encoded[2] === "number" && Number.isInteger(encoded[2]) && encoded[2] >= 0
                ? [{ recordStatementId: encoded[1], fieldIndex: encoded[2] }]
                : null;
            if (Array.isArray(encoded) && encoded.length === 3 && typeof encoded[0] === "string" && encodedPath && encodedPath.length > 0 && (encoded[1] !== "path" || Array.isArray(encoded[2]))) {
              const basePath = parseDslReferenceToken(encoded[0]);
              const baseLookup = resolveSourceLexicalPath(sourceLexicalNamespace, statementIndex, basePath);
              const baseSource = rootCollectionSourceForPath(statementIndex, basePath);
              const baseValue = baseSource?.value && "valueType" in baseSource.value ? baseSource.value : null;
              const carryDeclaration = baseLookup.kind === "resolved" && baseLookup.declaration.kind === "carry"
                ? baseLookup.declaration
                : null;
              const carryType = carryDeclaration?.statement.kind === "element"
                ? carryDeclaration.statement.forCarries?.find((candidate) => candidate.name === carryDeclaration.name)?.valueType ?? null
                : null;
              const carryArrayType = isDslArrayValueType(carryType) ? carryType : null;
              const carryRecordDefinition = carryArrayType?.elementType.kind === "record"
                ? (() => {
                    const typeLookup = resolveSourceLexicalPath(
                      sourceLexicalNamespace,
                      carryDeclaration!.statementIndex,
                      parseDslReferenceToken(carryArrayType.elementType.name)
                    );
                    return typeLookup.kind === "resolved" && typeLookup.declaration.kind === "recordDefinition"
                      ? sourceLexicalNamespace.recordSemanticAnalysis?.definitionsByStatementIndex.get(typeLookup.declaration.statementIndex)
                      : sourceLexicalNamespace.recordSemanticAnalysis?.definitionsByStatementId.get(carryArrayType.elementType.identity ?? "");
                  })()
                : undefined;
              let valueType: DslValueType | null = baseValue?.valueType.elementType.kind === "record"
                ? baseValue.valueType.elementType
                : carryArrayType?.elementType.kind === "record"
                  ? { ...carryArrayType.elementType, ...(carryRecordDefinition ? { identity: carryRecordDefinition.statementId } : {}) }
                  : null;
              let field: import("./recordSemanticAnalysis").RecordFieldSemantic | undefined;
              for (const [index, identity] of encodedPath.entries()) {
                const definition: import("./recordSemanticAnalysis").RecordDefinitionSemantic | undefined = valueType?.kind === "record"
                  ? sourceLexicalNamespace.recordSemanticAnalysis?.definitionsByStatementId.get(valueType.identity ?? "")
                  : undefined;
                field = definition?.fields.find((candidate) =>
                  candidate.identity.recordStatementId === identity.recordStatementId && candidate.fieldIndex === identity.fieldIndex
                );
                if (!field) break;
                valueType = index === encodedPath.length - 1 ? field.type : field.type.kind === "record" ? field.type : null;
              }
              const baseCollectionValueId = baseSource?.collectionValueId ?? (carryDeclaration
                ? immutableCarryCollectionValueId(bindingIdForStableStatementId(carryDeclaration.statementId))
                : null);
              if (baseCollectionValueId && field) {
                const collectionValueId = recordFieldCollectionValueIdFor(
                  baseCollectionValueId,
                  encodedPath[encodedPath.length - 1]!,
                  encodedPath
                );
                return {
                  kind: "resolvedCollectionIndex" as const,
                  collectionValueId,
                  collectionLength: carryDeclaration || baseSource?.collectionValueId !== baseValue?.statementId
                    ? null
                    : collectionLengthForValueId(sourceLexicalNamespace.geometryArraySemanticAnalysis!, baseValue!.statementId),
                  // The record field backing slot is ordered within its
                  // record declaration, while the collection owner is
                  // ordered by its enclosing declaration. Semantic analysis
                  // already proves the source precedes this record value;
                  // use the established synthetic marker at runtime so the
                  // two order domains are not compared as if they were one.
                  targetSourceOrder: -1,
                  type: scalarExpressionTypeOfDslValueType(field.type)
                };
              }
            }
          } catch {
            // The compiler only emits its own encoded field projection names.
          }
          return null;
        }
        const path = parseDslReferenceToken(node.name);
        const lexicalLookup = resolveSourceLexicalPath(sourceLexicalNamespace, statementIndex, path);
        const carryLookup = lexicalLookup.kind !== "resolved" && path.segments.length === 1
          ? [...sourceLexicalNamespace.allDeclarations]
              .filter((candidate) => candidate.kind === "carry" && candidate.name === path.segments[0] && candidate.statementIndex <= statementIndex)
              .sort((left, right) => right.statementIndex - left.statementIndex)[0]
          : undefined;
        const lookup = lexicalLookup.kind === "resolved"
          ? lexicalLookup
          : carryLookup
            ? { kind: "resolved" as const, declaration: carryLookup }
            : lexicalLookup;
        if (lookup.kind === "resolved" && lookup.declaration.kind === "carry") {
          const carry = lookup.declaration.statement.kind === "element"
            ? lookup.declaration.statement.forCarries?.find((candidate) => candidate.name === lookup.declaration.name)
            : undefined;
          const valueType = dslRequiredValueTypeOf(carry?.valueType);
          if (valueType && isDslArrayValueType(valueType)) {
            const elementType = scalarExpressionTypeOfDslValueType(valueType.elementType);
            return {
              kind: "resolvedCollectionIndex" as const,
              collectionValueId: immutableCarryCollectionValueId(`binding:${lookup.declaration.statementId}`),
              collectionLength: null,
              targetSourceOrder: -1,
              type: elementType
            };
          }
        }
        if (lookup.kind === "invalidTraversal" && lookup.declaration.kind === "carry" && path.segments.length > 1) {
          const field = carryCollectionDeclarationForPath(lookup.declaration.statementIndex, path.segments.slice(1));
          const fieldType = dslRequiredValueTypeOf(field?.valueType);
          if (field && fieldType && isDslArrayValueType(fieldType)) {
            return {
              kind: "resolvedCollectionIndex" as const,
              collectionValueId: carryCollectionIdForDeclaration(field),
              collectionLength: null,
              targetSourceOrder: lookup.declaration.statementIndex,
              type: scalarExpressionTypeOfDslValueType(fieldType.elementType)
            };
          }
        }
        const source = rootCollectionSourceForPath(statementIndex, path);
        const value = source?.value ?? null;
        const targetSourceOrder = source?.targetSourceOrder ?? null;
        const collectionValueId = source?.collectionValueId ?? null;
        if (!value || !sourceLexicalNamespace.geometryArraySemanticAnalysis || !("valueType" in value)) return null;
        const scalarElementType = scalarExpressionTypeOfDslValueType(value.valueType.elementType);
        if (!scalarElementType) return null;
        return {
          kind: "resolvedCollectionIndex" as const,
          collectionValueId: collectionValueId ?? value.statementId,
          collectionLength: collectionValueId === value.statementId
            ? collectionLengthForValueId(sourceLexicalNamespace.geometryArraySemanticAnalysis, value.statementId)
            : null,
          targetSourceOrder: targetSourceOrder ?? -1,
          type: scalarElementType
        };
      }
    : undefined;

  const rootRecordFieldCollectionIndexResolver = sourceLexicalNamespace
    ? ({ statementIndex, node }: {
        statementIndex: number;
        node: Extract<ScalarExpressionAst, { kind: "recordFieldCollectionIndex" }>;
      }): import("../scalars/typedExpressionAst").ScalarExpressionResolvedCollectionIndex | null => {
        const lookup = resolveSourceLexicalPath(
          sourceLexicalNamespace,
          statementIndex,
          parseDslReferenceToken(node.receiver.elementName)
        );
        if (
          lookup.kind !== "resolved" ||
          (lookup.declaration.kind !== "typedDeclaration" && lookup.declaration.kind !== "recordValue") ||
          lookup.declaration.statement.kind !== "typedDeclaration"
        ) return null;
        const collection = sourceLexicalNamespace.geometryArraySemanticAnalysis?.genericValuesByStatementIndex.get(
          lookup.declaration.statementIndex
        );
        let valueType: import("./dslValueTypes").DslValueType | null = node.receiver.occurrenceIndex
          ? collection?.valueType.elementType ?? null
          : sourceLexicalNamespace.recordSemanticAnalysis?.valuesByStatementId.get(lookup.declaration.statementId)?.declaredValueType
            ?? lookup.declaration.statement.valueType;
        let field: import("./recordSemanticAnalysis").RecordFieldSemantic | undefined;
        const propertyPath = node.receiver.property.split(".");
        for (const [index, part] of propertyPath.entries()) {
          if (!isDslRecordValueType(valueType)) return null;
          const definition: import("./recordSemanticAnalysis").RecordDefinitionSemantic | undefined =
            recordDefinitionForValueType(valueType,lookup.declaration.statementIndex);
          field = definition?.fields.find((candidate) => candidate.name === part);
          if (!field) return null;
          valueType = field.type;
          if (index < propertyPath.length - 1 && !isDslRecordValueType(valueType)) return null;
        }
        if (!field || !isDslArrayValueType(field.type)) return null;
        const type = scalarExpressionTypeOfDslValueType(field.type.elementType);
        if (!type) return null;
        return {
          kind: "resolvedCollectionIndex" as const,
          // Root semantic lowering fills the selected record's canonical
          // record-field-contents ID after the occurrence index is resolved.
          collectionValueId: "",
          collectionLength: null,
          targetSourceOrder: -1,
          type
        };
      }
    : undefined;

  const rootCollectionAnalysis = sourceLexicalNamespace?.geometryArraySemanticAnalysis;
  const rootOptionalCollectionMatchResolver = rootCollectionAnalysis
    ? ({ statementIndex, node }: {
        statementIndex: number;
        node: Extract<ScalarExpressionAst, { kind: "reference" }>;
      }) => {
        const parameter = stableStatementIdByIndex
          ? moduleParameterByName(parsed.statements, stableStatementIdByIndex, statementIndex, node.name)
          : null;
        const parameterType = parameter?.parameter.valueType;
        const requiredParameterType = dslRequiredValueTypeOf(parameterType);
        if (parameter && isDslOptionalValueType(parameterType) && requiredParameterType && isDslArrayValueType(requiredParameterType)) {
          const valueType = rootCollectionAnalysis.genericModuleParametersBySlot.get(
            `${parameter.definitionStatementId}:${parameter.parameterIndex}`
          )?.valueType ?? requiredParameterType;
          return {
            kind: "resolvedOptionalCollectionMatch" as const,
            type: parameterType,
            valueType,
            collectionValueId: `${parameter.definitionStatementId}:parameter:${parameter.parameterIndex}`,
            collectionLength: null,
            targetSourceOrder: -1
          };
        }
        const lookup = resolveSourceLexicalPath(
          sourceLexicalNamespace,
          statementIndex,
          parseDslReferenceToken(node.name)
        );
        if (
          lookup.kind !== "resolved" ||
          lookup.declaration.kind !== "typedDeclaration" ||
          lookup.declaration.statement.kind !== "typedDeclaration"
        ) return null;
        const declaredType = lookup.declaration.statement.valueType;
        if (!isDslOptionalValueType(declaredType) || !isDslArrayValueType(declaredType.valueType)) return null;
        const collection = collectionValueSemanticForStatement(
          rootCollectionAnalysis,
          lookup.declaration.statementIndex
        );
        if (!collection) return null;
        return {
          kind: "resolvedOptionalCollectionMatch" as const,
          type: declaredType,
          valueType: declaredType.valueType,
          collectionValueId: collection.statementId,
          collectionLength: collectionLengthForValueId(rootCollectionAnalysis, collection.statementId),
          targetSourceOrder: collection.statementIndex
        };
      }
    : undefined;

  // A record collection binder is a read-only projection of the current
  // member.  Give its scalar leaves the same stable binder-field identities
  // used by the existing record collection runtime; the execution owner will
  // provide the per-iteration values rather than materializing mutable slots.
  // The ordinary nested Record lane uses the existing generic runtime.
  // Limit it to a carry-free leaf below a root forGroup and a static required
  // literal source outside every iteration. Ordered child owners, optional
  // and selected/dynamic sources retain their existing admission rules.
  const nestedRecordCensus = () => {
    const elementsById = new Map(compiled.elements.map(candidate => [candidate.id, candidate]));
    const statementIndexByElementId = new Map<string, number>();
    for (const [index, id] of compiled.elementIdsByStatementIndex ?? []) {
      if (!statementIndexByElementId.has(id)) statementIndexByElementId.set(id, index);
    }
    const nonLeafLoops = new Set<string>();
    const visitedAncestors = new Set<string>();
    let cyclic = false;
    // Walk each reachable ancestor once. Passing through an intervening
    // namespace/group does not hide a descendant loop.
    for (const candidate of compiled.elements) {
      if (candidate.type !== "forGroup") continue;
      const path = new Set<string>([candidate.id]);
      let ancestor = candidate.parentGroupId;
      while (ancestor) {
        if (path.has(ancestor)) { cyclic = true; break; }
        if (visitedAncestors.has(ancestor)) break;
        path.add(ancestor);
        const parent = elementsById.get(ancestor);
        if (parent?.type === "forGroup") nonLeafLoops.add(ancestor);
        ancestor = parent?.parentGroupId;
      }
      // Do not mark the starting loop unless it was visited as an ancestor.
      path.delete(candidate.id);
      for (const id of path) visitedAncestors.add(id);
    }
    return { elementsById, statementIndexByElementId, nonLeafLoops, cyclic };
  };
  let nestedRecordEvidence: ReturnType<typeof nestedRecordCensus> | undefined;
  const staticRootRecordParents = new Map<string, boolean>();
  const staticRootLiteralRecordParent = (parent: ForGroupElement): boolean => {
    if (!parent.iterationSource || parent.parentGroupId || !sourceLexicalNamespace) return false;
    let valid = staticRootRecordParents.get(parent.id);
    if (valid === undefined) {
      const evidence = nestedRecordEvidence ??= nestedRecordCensus();
      const parentIndex = evidence.statementIndexByElementId.get(parent.id);
      const parsedParent = parseDslSourceReference(parent.iterationSource);
      if (parentIndex === undefined || parsedParent.kind !== "valid" || parsedParent.reference.occurrenceIndex !== null) return false;
      const lookup = resolveSourceLexicalPath(sourceLexicalNamespace, parentIndex, parsedParent.reference.path);
      const parentSource = lookup.kind === "resolved" ? rootCollectionAnalysis?.genericValuesByStatementId.get(lookup.declaration.statementId) : undefined;
      valid = parentSource?.value?.kind === "literal" && parentSource.valueType.elementType.kind === "record";
      staticRootRecordParents.set(parent.id, valid);
    }
    return valid;
  };
  const nestedLiteralRecordIteration = (element: ForGroupElement, sourceIndex: number): boolean => {
    if (!element.parentGroupId || element.carries?.length || !sourceLexicalNamespace) return false;
    const evidence = nestedRecordEvidence ??= nestedRecordCensus();
    const parent = evidence.elementsById.get(element.parentGroupId);
    if (parent?.type !== "forGroup" || parent.parentGroupId || evidence.cyclic || evidence.nonLeafLoops.has(element.id)) return false;
    // Stage 1 covers an ordinary numeric range or an existing required
    // static literal Record parent, not a selected/optional/geometry source.
    if (parent.iterationSource && !staticRootLiteralRecordParent(parent)) return false;
    const scopeId = sourceLexicalNamespace.scopeIndex.scopeOfStatement.get(sourceIndex);
    return !!scopeId && !scopeChain(sourceLexicalNamespace.scopeIndex, scopeId)
      .some(id => sourceLexicalNamespace.scopeIndex.forGroupIterationSlots.has(id));
  };
  const iterationRecordProjections = new Map<string, NonNullable<ForGroupElement["iterationRecordProjection"]>>();
  const authoredOrderedRecordSources = new Set<string>();
  const literalRootIterationRecordProjections = new Map<string, NonNullable<ForGroupElement["iterationRecordProjection"]>>();
  const nestedLiteralRecordParents = new Set<string>();
  const optionalRootIterationRecordProjections = new Map<string, NonNullable<ForGroupElement["iterationRecordProjection"]>>();
  const optionalRootRecordNoneValueIds = new Set<string>();
  type OptionalRecordIterationAuthority = NonNullable<BindingVersionGraph["optionalRecordIterationAuthority"]>;
  const optionalRootSourceAuthority = new Map<string,
    Omit<OptionalRecordIterationAuthority["owners"][number], "sourceOrder"> & { statementIndex: number }>();
  const optionalRootNominalSchemas = new Map<string, OptionalRecordIterationAuthority["schemas"][number]>();
  type RootOptionalRecordIteration = NonNullable<BindingVersionGraph["rootOptionalRecordIterations"]>[number];
  type RootOptionalRecordCandidate = Pick<RootOptionalRecordIteration,
    "aliasStatementId" | "aliasValueId" | "aliasScopeId" | "memberValueIds" | "explicitNoneOrdinals">;
  const rootOptionalRecordCandidates = new Map<string, readonly RootOptionalRecordCandidate[]>();
  const rootOptionalRecordIterations: RootOptionalRecordIteration[] = [];
  const rootIterationRecordAliasTargets = new Map<string, string>();
  const iterationRecordFieldBindingSeeds: readonly BindingSeed[] = sourceLexicalNamespace && stableStatementIdByIndex
    ? compiled.elements.flatMap((element) => {
        if (element.type !== "forGroup" || !element.iterationSource) return [];
        const statementIndex = [...(compiled.elementIdsByStatementIndex ?? new Map())]
          .find(([, elementId]) => elementId === element.id)?.[0];
        if (statementIndex === undefined) return [];
        const parsedSource = parseDslSourceReference(element.iterationSource);
        if (parsedSource.kind !== "valid") return [];
        const sourcePath = parsedSource.reference.path;
        const lookup = resolveSourceLexicalPath(sourceLexicalNamespace, statementIndex, sourcePath);
        const sourceStatement = lookup.kind === "resolved" && lookup.declaration.statement.kind === "typedDeclaration"
          ? lookup.declaration.statement
          : null;
        const elementType = sourceStatement?.valueType?.kind === "array" ? sourceStatement.valueType.elementType : null;
        const optional = isDslOptionalValueType(elementType);
        const recordType = optional ? elementType.valueType : elementType;
        if (recordType?.kind !== "record") return [];
        const definition = recordDefinitionForValueType(recordType, lookup.kind === "resolved" ? lookup.declaration.statementIndex : statementIndex);
        if (!definition) return [];
        const stableId = stableStatementIdByIndex.get(statementIndex);
        if (!stableId) return [];
        const scopeId = sourceLexicalNamespace.scopeIndex.scopeOfStatement.get(statementIndex) ?? sourceLexicalNamespace.scopeIndex.rootScopeId;
        const slot = [...sourceLexicalNamespace.scopeIndex.forGroupIterationSlots.values()]
          .find((candidate) => candidate.statementIndex === statementIndex);
        const leafPaths = (
          current: typeof definition,
          prefix: readonly import("./recordSemanticAnalysis").RecordFieldIdentity[] = []
        ): Array<{ path: readonly import("./recordSemanticAnalysis").RecordFieldIdentity[]; type: ScalarType; name: string }> => current.fields.flatMap((field) => {
          const path = [...prefix, field.identity];
          const nested = field.type.kind === "record" && field.type.identity
            ? sourceLexicalNamespace.recordSemanticAnalysis?.definitionsByStatementId.get(field.type.identity)
            : undefined;
          if (nested) return leafPaths(nested, path).map((entry) => ({ ...entry, name: `${field.name}.${entry.name}` }));
          const type = scalarTypeOfDslValueType(field.type);
          return type ? [{ path, type, name: field.name }] : [];
        });
        const leaves = optional
          ? definition.fields.flatMap(field => field.type.kind === "number"
            ? [{ path: [field.identity], type: field.type, name: field.name }] : [])
          : leafPaths(definition);
        const fields = leaves.map(({ path, type }) => ({
          ...path.at(-1)!,
          type: optional ? { kind: "optional" as const, valueType: type } : type,
          fieldPath: path,
          bindingId: moduleRecordCollectionBinderFieldIdForPath([], `binding:iteration:${stableId}`, path)
        }));
        const sourceId = lookup.kind === "resolved" ? lookup.declaration.statementId : undefined;
        const literal = sourceId ? rootCollectionAnalysis?.genericValuesByStatementId.get(sourceId) : undefined;
        const literalSource = literal?.value?.kind === "literal";
        const staticOwnerKind = staticSourceOwnerForStatement(sourceLexicalNamespace, statementIndex)?.boundary.kind;
        if (optional) {
          const loopOwner = staticSourceOwnerForStatement(sourceLexicalNamespace, statementIndex);
          const sourceOwner = lookup.kind === "resolved"
            ? staticSourceOwnerForStatement(sourceLexicalNamespace, lookup.declaration.statementIndex) : null;
          // Lexical resolution has already proved a valid qualified path.
          // Compare execution boundaries, not named namespace ancestry:
          // namespace siblings do not create new frames. An Example can
          // consume a resolved file-root source, but not another Example.
          const sharesStaticFrame = loopOwner && sourceOwner &&
            loopOwner.boundary.kind !== "module" &&
            (sourceOwner.boundary.id === loopOwner.boundary.id ||
              loopOwner.boundary.kind === "example" && sourceOwner.boundary.kind === "root");
          if (element.parentGroupId || stableId !== element.id || !sharesStaticFrame ||
              !sourceId || !literal || literal.ownerModuleDefinitionStatementIndex !== null ||
              literal.value?.kind !== "literal" || sourceStatement?.bindingKind !== "const" ||
              parsedSource.reference.occurrenceIndex !== null) return [];
          const receipt = recordIterationLiteralMembers(sourceId, literal.value,
            sourceLexicalNamespace.recordSemanticAnalysis ?? undefined, definition.statementId, true);
          if (!receipt) return [];
          const members = receipt.map(member => ({
            valueId: recordValueCollectionIdFor([], member.kind === "none" ? member.statementId : member.value.statementId),
            absent: member.kind === "none"
          }));
          if (lookup.kind !== "resolved") return [];
          optionalRootSourceAuthority.set(element.id, {
            ownerId: stableId,
            source: element.iterationSource,
            sourceValueId: sourceId,
            statementIndex: lookup.declaration.statementIndex,
            typeIdentity: definition.statementId
          });
          if (!optionalRootNominalSchemas.has(definition.statementId)) {
            optionalRootNominalSchemas.set(definition.statementId, {
              typeIdentity: definition.statementId,
              requiredNumericFields: definition.fields.flatMap(field => field.type.kind === "number" ? [field.fieldIndex] : [])
            });
          }
          const memberValueIds = members.map(member => member!.valueId);
          if (fields.length) optionalRootIterationRecordProjections.set(element.id, {
            typeIdentity: definition.statementId, fields, optionalMemberValueIds: memberValueIds
          });
          const aliases = lookup.declaration.statementIndex >= statementIndex
            ? [] : [...sourceLexicalNamespace.recordSemanticAnalysis?.valuesByStatementId.values() ?? []].filter(alias =>
            parsed.statements[alias.statementIndex]?.enclosing?.statementIndex === statementIndex &&
            alias.reference?.iterationStatementId === stableId &&
            alias.reference.targetTypeIdentity === definition.statementId &&
            alias.typeIdentity === definition.statementId &&
            isDslOptionalValueType(alias.declaredValueType) &&
            alias.declaredValueType.valueType.kind === "record" &&
            alias.declaredValueType.valueType.identity === definition.statementId &&
            alias.constructor === null && alias.valueExpression === null);
          const candidates = aliases.flatMap(alias => {
            const aliasScopeId = sourceLexicalNamespace.scopeIndex.scopeOfStatement.get(alias.statementIndex);
            return aliasScopeId === `for:${stableId}` ? [{
              aliasStatementId: alias.statementId,
              aliasValueId: recordValueCollectionIdFor([], alias.statementId),
              aliasScopeId,
              memberValueIds,
              explicitNoneOrdinals: members.flatMap((member, ordinal) => member?.absent ? [ordinal] : [])
            }] : [];
          });
          if (candidates.length) rootOptionalRecordCandidates.set(element.id, candidates);
          if (fields.length || candidates.length) {
            for (const member of members) if (member?.absent) optionalRootRecordNoneValueIds.add(member.valueId);
          }
        } else if (element.carries?.length && fields.length && (literalSource || (
            sourceId && rootCollectionAnalysis && stableId === element.id && !element.parentGroupId &&
            parsedSource.reference.occurrenceIndex === null && sourceStatement?.bindingKind === "const" &&
            (staticOwnerKind === "root" || staticOwnerKind === "example") &&
            hasAuthoredRecordIterationSource(rootCollectionAnalysis.genericValuesByStatementId,
              sourceLexicalNamespace.recordSemanticAnalysis, sourceId, definition.statementId)))) {
          iterationRecordProjections.set(element.id, { typeIdentity: definition.statementId, fields });
          if (!literalSource) authoredOrderedRecordSources.add(element.id);
        } else if (!element.carries?.length && literal?.value && stableId === element.id &&
            (!element.parentGroupId || lookup.kind === "resolved" && literalSource &&
              nestedLiteralRecordIteration(element, lookup.declaration.statementIndex)) &&
            staticSourceOwnerForStatement(sourceLexicalNamespace,statementIndex)?.boundary.kind !== "module") {
          const numericFields = fields.filter((field) => field.type.kind === "number");
          if (numericFields.length) {
            literalRootIterationRecordProjections.set(element.id, { typeIdentity: definition.statementId, fields: numericFields });
            if (element.parentGroupId) nestedLiteralRecordParents.add(element.parentGroupId);
          }
        }
        return leaves.map(({ type, name }, index) => ({
          id: fields[index]!.bindingId,
          kind: "typed" as const,
          name: `${element.variableName}.${name}`,
          nameSpan: slot?.nameSpan ?? { start: 0, end: 0 },
          statementIndex,
          sourceOrder: 0,
          effectiveScopeId: scopeId,
          visibility: { kind: "typed", scopeId } as const,
          mutability: "const" as const,
          declaredType: optional ? fields[index]!.type : type,
          resolutionMode: "preResolvedOnly" as const,
          catalogOrder: "append" as const
        }));
      })
    : [];
  const iterationRecordField = (statementIndex: number, receiver: string, property: string, aliasOnly = false) => {
    if (!sourceLexicalNamespace || !stableStatementIdByIndex) return null;
    const path = parseDslReferenceToken(receiver);
    if (path.absolute || path.segments.length !== 1) return null;
    const startScope = sourceLexicalNamespace.scopeIndex.scopeOfStatement.get(statementIndex);
    if (!startScope) return null;
    const lookup = resolveModuleLexicalDeclaration({
      sourceNamespace: sourceLexicalNamespace, stableStatementIdByIndex
    }, statementIndex, path.segments[0]!);
    const alias = lookup.kind === "resolved" && lookup.declaration.kind === "recordValue"
      ? sourceLexicalNamespace.recordSemanticAnalysis?.valuesByStatementId.get(lookup.declaration.statementId)
      : undefined;
    const aliasOwner = alias?.reference?.iterationStatementId;
    if (!aliasOwner && aliasOnly) return null;
    const slot = scopeChain(sourceLexicalNamespace.scopeIndex, startScope)
      .map(scopeId => sourceLexicalNamespace.scopeIndex.forGroupIterationSlots.get(scopeId))
      .find(candidate => candidate && candidate.statementIndex < statementIndex && (aliasOwner
        ? stableStatementIdByIndex.get(candidate.statementIndex) === aliasOwner : candidate.name === path.segments[0]));
    const iterationId = slot && stableStatementIdByIndex.get(slot.statementIndex);
    const valueType = aliasOwner ? alias?.declaredValueType : slot?.valueType;
    if (!slot || !iterationId || valueType?.kind !== "record") return null;
    let currentType: DslValueType = valueType;
    const fieldPath: import("./recordSemanticAnalysis").RecordFieldIdentity[] = [];
    for (const part of property.split(".")) {
      if (currentType.kind !== "record") return null;
      const definition: import("./recordSemanticAnalysis").RecordDefinitionSemantic | undefined =
        recordDefinitionForValueType(currentType, slot.statementIndex);
      const field: import("./recordSemanticAnalysis").RecordFieldSemantic | undefined = definition?.fields.find(candidate => candidate.name === part);
      if (!field) return null;
      fieldPath.push(field.identity);
      currentType = field.type;
    }
    const type = scalarTypeOfDslValueType(currentType);
    return type ? {
      bindingId: moduleRecordCollectionBinderFieldIdForPath([], `binding:iteration:${iterationId}`, fieldPath), type
    } : null;
  };
  const iterationRecordAliasBindingResolver: SourceNamespaceBindingResolver = (name, statementIndex) => {
    const dot = name.indexOf(".");
    if (dot <= 0 || dot === name.length - 1) return null;
    const field = iterationRecordField(statementIndex, name.slice(0, dot), name.slice(dot + 1), true);
    return field ? { kind: "resolved", bindingId: field.bindingId, declarationKind: "recordValue" } : null;
  };
  const iterationRecordPropertyResolver = ({ statementIndex, node }: {
    statementIndex: number; node: Extract<ScalarExpressionAst, { kind: "geometryProperty" }>
  }) => {
    const field = iterationRecordField(statementIndex, node.elementName, node.property);
    return field ? {
      resolution: { kind: "resolvedType" as const, bindingId: field.bindingId, type: field.type },
      dependency: { bindingId: field.bindingId, name: `${node.elementName}.${node.property}`, span: node.span }
    } : null;
  };

  // Value-for collection shape is owned by the collection semantic pass, but
  // its scalar body belongs to the established typed-declaration analyzer.
  // Give each body a source-owned synthetic binding so the normal source
  // sweep, collection-index resolver, geometry-property resolver, and scalar
  // typechecker all see the immutable binder without making it a surrounding
  // declaration.
  const rootValueForBodyEntries = sourceLexicalNamespace?.geometryArraySemanticAnalysis
    ? sourceLexicalNamespace.geometryArraySemanticAnalysis.genericValues.flatMap((value) => {
        if (value.ownerModuleDefinitionStatementIndex !== null) return [];
        const statement = parsed.statements[value.statementIndex];
        if (statement?.kind !== "typedDeclaration") return [];
        const mappedValues: DslArrayMappedValue[] = [];
        const collect = (candidate: DslArraySemanticValue<GenericArraySourceTarget>) => {
          if (candidate.kind === "map") {
            if (candidate.sourceElementType.kind === "record" || candidate.resultElementType.kind === "record") return;
            mappedValues.push(candidate);
            return;
          }
          if (candidate.kind === "coalesce") {
            collect(candidate.right);
            return;
          }
          if (candidate.kind === "if") {
            collect(candidate.thenValue);
            collect(candidate.elseValue);
            return;
          }
          if (candidate.kind === "match") {
            for (const arm of candidate.arms) collect(arm.value);
          }
        };
        if (value.value) collect(value.value);
        return mappedValues.map((mapped, lane) => ({ value, mapped, statement, lane }));
      })
    : [];
  const rootValueForBodyBindingSeeds: readonly BindingSeed[] = rootValueForBodyEntries.flatMap(({ value, mapped, lane }) => {
    const sourceElementType = scalarTypeOfDslValueType(mapped.sourceElementType);
    if (!sourceElementType) return [];
    const binderId = mapped.binderId;
    // The mapped body is analyzed as an additional initializer for the
    // owning declaration.  Its pre-resolved synthetic binding is kept in the
    // owning lexical scope for control/version metadata, while ordinary name
    // lookup excludes pre-resolved-only bindings outside the body.
    const scopeId = sourceLexicalNamespace!.scopeIndex.scopeOfStatement.get(value.statementIndex) ?? sourceLexicalNamespace!.scopeIndex.rootScopeId;
    return {
      id: binderId,
      kind: "typed" as const,
      name: mapped.binder,
      nameSpan: mapped.binderSpan,
      statementIndex: value.statementIndex,
      sourceOrder: lane + 1,
      effectiveScopeId: scopeId,
      visibility: { kind: "typed", scopeId } as const,
      mutability: "readonly" as const,
      declaredType: sourceElementType,
      declarationVersionId: `value-for-binder-version:${binderId}`,
      resolutionMode: "preResolvedOnly" as const,
      initializerLocalBinder: "valueFor" as const,
      catalogOrder: "source" as const
    };
  });
  const rootValueForRangeBounds = rootValueForBodyEntries.flatMap(({ value, mapped, lane }) => {
    if (!mapped.rangeSource) return [];
    const scopeId = sourceLexicalNamespace!.scopeIndex.scopeOfStatement.get(value.statementIndex)
      ?? sourceLexicalNamespace!.scopeIndex.rootScopeId;
    return valueForRangeBoundNames.map((key, index) => ({
      id: valueForRangeBoundBindingId(mapped.sourceValueId, key),
      statementIndex: value.statementIndex,
      sourceOrder: lane * valueForRangeBoundNames.length + index + 1,
      scopeId,
      bound: mapped.rangeSource![key]
    }));
  });
  const rootValueForRangeBoundSeeds: readonly BindingSeed[] = rootValueForRangeBounds.map(entry => ({
    id: entry.id, kind: "typed", name: entry.id, nameSpan: null,
    statementIndex: entry.statementIndex, sourceOrder: entry.sourceOrder, effectiveScopeId: entry.scopeId,
    visibility: { kind: "typed", scopeId: entry.scopeId }, mutability: "readonly",
    declaredType: { kind: "number" }, resolutionMode: "preResolvedOnly", catalogOrder: "append"
  }));
  const rootValueForRangeInitializers: readonly import("../scalars/typedDeclarationAnalysis").AdditionalScalarInitializer[] =
    rootValueForRangeBounds.map(({ id, statementIndex, bound }) => ({
      bindingId: id, sourceStatementIndex: statementIndex, sourceAuthoredExpression: "valueForBound",
      raw: bound.text, span: bound.span, expectedType: { kind: "number" }
    }));
  const rootNonProgramBindingIds: ReadonlySet<BindingId> = new Set([
    ...rootValueForBodyBindingSeeds.map((seed) => seed.id),
    ...rootValueForRangeBoundSeeds.map((seed) => seed.id),
    ...iterationRecordFieldBindingSeeds.map((seed) => seed.id)
  ]);
  const geometryCarryControllerBindings: BindingSeed[] = [];
  const geometryCarryControllerInitializers: import("../scalars/typedDeclarationAnalysis").AdditionalScalarInitializer[] = [];
  const geometryCarryControllerBindingIdByNode = new Map<string, BindingId>();
  const geometryCarryControllerKey = (carryBindingId: BindingId, node: ScalarExpressionAst) =>
    `${carryBindingId}:${node.kind}:${node.span.start}`;
  const controllerRawFor = (expression: string, expressionSpan: { start: number; end: number }, span: { start: number; end: number }) =>
    expression.slice(span.start - expressionSpan.start, span.end - expressionSpan.start);
  if (sourceLexicalNamespace && immutableCarryCompilation) {
    for (const declaration of immutableCarryCompilation.declarations) {
      const valueType = dslRequiredValueTypeOf(declaration.valueType);
      if (!valueType || !isDslGeometryValueType(valueType)) continue;
      const next = immutableCarryCompilation.nexts.find((candidate) =>
        candidate.ownerStatementIndex === declaration.ownerStatementIndex &&
        candidate.carryName === (declaration.fieldPath ? declaration.name.slice(0, declaration.name.indexOf(".")) : declaration.name) &&
        (candidate.fieldPath?.join(".") ?? "") === (declaration.fieldPath?.join(".") ?? "")
      );
      if (!next || !includeStatement(parsed.statements[next.statementIndex]!, next.statementIndex)) continue;
      const parsedNext = parseScalarExpression(" ".repeat(next.expressionSpan.start) + next.expression, next.expressionSpan,
        { rolePostfix: options.stagedRootScalarReferenceRoles });
      if (!parsedNext.ast) continue;
      const ownerId = declaration.bindingId;
      const scopeId = sourceLexicalNamespace.scopeIndex.scopeOfStatement.get(next.statementIndex) ??
        sourceLexicalNamespace.scopeIndex.rootScopeId;
      const addController = (
        controlNode: ScalarExpressionAst,
        ast: ScalarExpressionAst,
        expectedType: ScalarExpressionType | null
      ) => {
        const key = geometryCarryControllerKey(ownerId, controlNode);
        if (geometryCarryControllerBindingIdByNode.has(key)) return;
        const bindingId = `binding:geometry-carry-controller:${ownerId}:${controlNode.kind}:${controlNode.span.start}`;
        const controllerIndex = geometryCarryControllerBindings.length;
        const raw = controllerRawFor(next.expression, next.expressionSpan, controlNode.span);
        geometryCarryControllerBindingIdByNode.set(key, bindingId);
        geometryCarryControllerBindings.push({
          id: bindingId,
          kind: "typed",
          name: `__geometryCarryController${controllerIndex}`,
          nameSpan: null,
          statementIndex: next.statementIndex,
          sourceOrder: controllerIndex,
          effectiveScopeId: scopeId,
          visibility: { kind: "typed", scopeId },
          mutability: "readonly",
          // A scalar placeholder keeps this compiler-only binding in the
          // existing typed-expression pipeline. Its initializer's explicit
          // expectedType controls the checked expression's actual type.
          declaredType: { kind: "boolean" },
          resolutionMode: "preResolvedOnly",
          catalogOrder: "append"
        });
        geometryCarryControllerInitializers.push({
          bindingId,
          raw,
          span: controlNode.span,
          ast,
          expectedType
        });
      };
      const collectControllers = (node: ScalarExpressionAst): void => {
        if (node.kind === "group") {
          collectControllers(node.expression);
          return;
        }
        if (node.kind === "valueIf") {
          addController(node, node.condition, { kind: "boolean" });
          collectControllers(node.thenBranch);
          if (node.elseBranch) collectControllers(node.elseBranch);
          return;
        }
        if (node.kind === "valueMatch") {
          // Geometry-valued arms cannot enter the scalar checker directly.
          // Replace only their results with labels, preserving the existing
          // typed match checker for scrutinee resolution and exhaustiveness.
          const selectorAst: ScalarExpressionAst = {
            ...node,
            arms: node.arms.map((arm) => ({
              ...arm,
              expression: { kind: "stringLiteral", span: arm.expression.span, value: arm.label }
            }))
          };
          addController(node, selectorAst, { kind: "string" });
          node.arms.forEach((arm) => collectControllers(arm.expression));
        }
      };
      collectControllers(parsedNext.ast);
    }
  }
  const geometryCarryControllerNonProgramBindingIds = new Set<BindingId>([
    ...rootNonProgramBindingIds,
    ...geometryCarryControllerBindings.map((binding) => binding.id)
  ]);
  // These preResolvedOnly dependencies are supplied by the ordered iteration
  // frame, not emitted as declarations. Keep their users eligible without
  // adding them to the ordinary binding-version graph.
  const frameProjectionBindingIds = new Set([...iterationRecordProjections.values(), ...literalRootIterationRecordProjections.values(), ...optionalRootIterationRecordProjections.values()]
    .flatMap(projection => projection.fields.map(field => field.bindingId)));
  const unavailableDuringScalarAnalysis = new Set([...geometryCarryControllerNonProgramBindingIds]
    .filter(id => !frameProjectionBindingIds.has(id)));
  // Required iteration aliases have no ordinary Record scalar storage.
  // Attach the existing executable frame's full nominal field map to the
  // alias's exact declaration identity for the document -> Module runtime
  // handoff, without resolving a receiver name in a consumer scope.
  const iterationAliasFieldBindings = new Map<string, ReadonlyMap<number, BindingId>>();
  const iterationAliasPathBindings = new Map<string, ReadonlyMap<string, BindingId>>();
  if (sourceLexicalNamespace && stableStatementIdByIndex) {
    const records = sourceLexicalNamespace.recordSemanticAnalysis;
    const scopes = sourceLexicalNamespace.scopeIndex;
    for (const alias of records?.valuesByStatementId.values() ?? []) {
      const reference = alias.reference;
      const ownerId = reference?.iterationStatementId;
      const nominalId = alias.typeIdentity;
      if (!ownerId || !nominalId || alias.constructor || alias.valueExpression ||
          reference.targetTypeIdentity !== nominalId ||
          alias.declaredValueType?.kind !== "record" || alias.declaredValueType.identity !== nominalId ||
          reference.valueType?.kind !== "record" || reference.valueType.identity !== nominalId) continue;
      const scopeId = scopes.scopeOfStatement.get(alias.statementIndex);
      if (!scopeId) continue;
      const slot = scopeChain(scopes, scopeId).map(id => scopes.forGroupIterationSlots.get(id))
        .find(candidate => candidate?.statementId === ownerId);
      if (!slot || slot.statementIndex >= alias.statementIndex ||
          stableStatementIdByIndex.get(slot.statementIndex) !== ownerId ||
          slot.valueType?.kind !== "record" || slot.valueType.identity !== nominalId) continue;
      const projection = iterationRecordProjections.get(ownerId) ?? literalRootIterationRecordProjections.get(ownerId);
      if (projection?.typeIdentity !== nominalId) continue;
      const fields = new Map<number, BindingId>();
      const paths = new Map<string, BindingId>();
      for (const field of projection.fields) {
        if (!frameProjectionBindingIds.has(field.bindingId)) continue;
        const path = field.fieldPath ?? [field];
        if (path[0]?.recordStatementId !== nominalId) continue;
        paths.set(recordFieldPathKey(path), field.bindingId);
        if (path.length === 1) fields.set(field.fieldIndex, field.bindingId);
      }
      if (paths.size) {
        iterationAliasFieldBindings.set(alias.statementId, fields);
        iterationAliasPathBindings.set(alias.statementId, paths);
      }
    }
  }

  const rootValueForBodyInitializers = rootValueForBodyEntries.flatMap(({ mapped, statement }) => {
    const resultElementType = scalarTypeOfDslValueType(mapped.resultElementType);
    if (!resultElementType) return [];
    const initializerSpan = statement.payloadSpans.initializer;
    if (!initializerSpan) return [];
    return [{
      bindingId: mapped.binderId,
      sourceAuthoredExpression: "valueForBody" as const,
      raw: statement.initializer.slice(mapped.bodySpan.start - initializerSpan.start, mapped.bodySpan.end - initializerSpan.start),
      span: mapped.bodySpan,
      expectedType: resultElementType
    }];
  });
  const applyRootValueForBodies = (analysis: BindingAnalysis | undefined, typedInitializers: ReadonlyMap<BindingId, TypedScalarExpression> | undefined) => {
    if (!analysis || !typedInitializers || !sourceLexicalNamespace?.geometryArraySemanticAnalysis) return;
    for (const { mapped } of rootValueForBodyEntries) {
      const body = typedInitializers.get(mapped.binderId);
      if (body) mapped.body = body;
    }
  };

  const rootScalarCollectionValues = (
    analysis: BindingAnalysis,
    moduleAnalysis?: ModuleSemanticAnalysis,
    typedInitializers?: ReadonlyMap<BindingId, TypedScalarExpression>,
    additionalRootValues: readonly GenericArrayValueSemantic[] = []
  ): readonly ScalarProgramCollection[] => {
    const collectionAnalysis = sourceLexicalNamespace?.geometryArraySemanticAnalysis;
    if (!collectionAnalysis || !stableStatementIdByIndex) return [];
    const collectionControlFlowBindings = new Map(analysis.catalog.bindingsById);
    const bindingForCollectionControlFlowTarget = (target: import("./moduleSemanticTypes").ModuleScalarSourceTarget): Binding | undefined => {
      if (target.kind === "documentBinding") return analysis.catalog.bindingsById.get(target.bindingId);
      if (target.kind === "iteration") return analysis.catalog.bindingsById.get(`binding:iteration:${target.statementId}`);
      if (target.kind !== "valueForBinder") return undefined;
      const scopeId = sourceLexicalNamespace?.scopeIndex.scopeOfStatement.get(target.statementIndex) ?? sourceLexicalNamespace?.scopeIndex.rootScopeId ?? "root";
      const binding: Binding = {
        id: target.binderId,
        kind: "typed",
        name: target.name,
        nameSpan: null,
        statementIndex: target.statementIndex,
        effectiveScopeId: scopeId,
        visibility: { kind: "typed", scopeId },
        mutability: "readonly",
        declaredType: target.sourceElementType,
        rank: Number.MAX_SAFE_INTEGER,
        resolutionMode: "preResolvedOnly"
      };
      collectionControlFlowBindings.set(binding.id, binding);
      return binding;
    };
    const values: ScalarProgramCollection[] = [];
    const registeredOptionalCollectionBinderIds = new Set<string>();
    const scalarValueForCollectionLiteral = (sourceText: string, type: ScalarExpressionType): ScalarValue | null => {
      if (sourceText.trim() === "none") return type.kind === "optional" ? { kind: "none" } : null;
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
            : choiceType ? { kind: "choice", value: literal.raw, options: choiceType.options } : null;
      return value && scalarValueMatchesType(type, value) ? value : null;
    };
    const negativeRootNumberLiteral = (sourceText: string): ScalarValue | null => {
      const text = sourceText.trim();
      // The source literal scanner handles unsigned tokens. At this one
      // collection boundary, the canonical expression parser must recognize
      // just a single unary minus applied to an authored numeric token.
      if (!/^-[\t ]*[0-9.]/.test(text)) return null;
      const { ast, diagnostics } = parseScalarExpression(text, { start: 0, end: text.length });
      return diagnostics.length === 0 && ast?.kind === "unary" && ast.operator === "-" &&
        ast.operand.kind === "numberLiteral" && Number.isFinite(ast.operand.value)
        ? { kind: "number", value: -ast.operand.value }
        : null;
    };
    const append = (valueId: string, collectionValue: NonNullable<typeof collectionAnalysis.genericValues[number]["value"]>, sourceStatementId: string, sourceOrder: number, authoredCollection?: GenericArrayValueSemantic): void => {
      if (collectionValue.kind === "coalesce") {
        const leftValueId = `${valueId}:left`;
        const rightValueId = `${valueId}:right`;
        append(leftValueId, collectionValue.left as NonNullable<typeof collectionAnalysis.genericValues[number]["value"]>, sourceStatementId, sourceOrder);
        append(rightValueId, collectionValue.right as NonNullable<typeof collectionAnalysis.genericValues[number]["value"]>, sourceStatementId, sourceOrder);
        values.push({ valueId, kind: "coalesce", leftValueId, rightValueId, sourceOrder });
        return;
      }
      if (collectionValue.kind === "if") {
        const thenValueId = `${valueId}:then`;
        const elseValueId = `${valueId}:else`;
        append(thenValueId, collectionValue.thenValue as NonNullable<typeof collectionAnalysis.genericValues[number]["value"]>, sourceStatementId, sourceOrder);
        append(elseValueId, collectionValue.elseValue as NonNullable<typeof collectionAnalysis.genericValues[number]["value"]>, sourceStatementId, sourceOrder);
        if (!collectionValue.condition) return;
        const condition = lowerExpression(
          collectionValue.condition,
          bindingForCollectionControlFlowTarget,
          collectionControlFlowBindings,
          undefined,
          undefined,
          undefined,
          (id) => id,
          (order) => order
        ).expression;
        values.push({ valueId, kind: "if", condition, thenValueId, elseValueId, sourceOrder });
        return;
      }
      if (collectionValue.kind === "match") {
        if (!collectionValue.scrutinee) return;
        const collectionMatchSourceValueId = collectionValue.scrutinee.references
          .find((reference) => reference.span.start === collectionValue.scrutinee!.ast.span.start)
          ?.optionalCollectionMatch?.collectionValueId;
        const binderType = !collectionMatchSourceValueId && collectionValue.scrutinee.type?.kind === "optional"
          ? scalarTypeOfDslValueType(collectionValue.scrutinee.type.valueType)
          : null;
        const arms = collectionValue.arms.map((arm) => {
          const armValueId = `${valueId}:arm:${arm.label}`;
          append(armValueId, arm.value as NonNullable<typeof collectionAnalysis.genericValues[number]["value"]>, sourceStatementId, sourceOrder);
          if (
            arm.label === "some" &&
            arm.binderId &&
            collectionMatchSourceValueId &&
            !registeredOptionalCollectionBinderIds.has(arm.binderId)
          ) {
            values.push({ valueId: arm.binderId, kind: "alias", targetValueId: collectionMatchSourceValueId });
            registeredOptionalCollectionBinderIds.add(arm.binderId);
          }
          const projectionBinderId = optionalMatchProjectionBinderId(collectionValue.span, arm);
          return {
            label: arm.label,
            valueId: armValueId,
            ...(arm.label === "some" && arm.binderId && collectionMatchSourceValueId
              ? { collectionBinderId: arm.binderId }
              : arm.label === "some" && projectionBinderId && binderType
                ? { binderId: projectionBinderId, binderType }
                : {})
          };
        });
        const loweredScrutinee = lowerExpression(
          collectionValue.scrutinee,
          bindingForCollectionControlFlowTarget,
          collectionControlFlowBindings,
          undefined,
          undefined,
          undefined,
          (id) => id,
          (order) => order
        ).expression;
        const scrutinee = optionalCollectionMatchPresenceProjection(loweredScrutinee);
        values.push({ valueId, kind: "match", scrutinee, arms, sourceOrder });
        return;
      }
      if (collectionValue.kind === "none") {
        values.push({ valueId, kind: "none" });
        return;
      }
      if (collectionValue.kind === "alias") {
        values.push({ valueId, kind: "alias", targetValueId: collectionValue.targetValueId });
        return;
      }
      const collectionRecordType = collectionValue.valueType.elementType;
      if (collectionRecordType.kind === "record") {
        if (collectionValue.kind !== "literal") return;
        const definition = recordDefinitionForValueType(collectionRecordType);
        if (!definition) return;
        const leafFields = (current: typeof definition, prefix: readonly import("./recordSemanticAnalysis").RecordFieldIdentity[] = []): Array<{ path: readonly import("./recordSemanticAnalysis").RecordFieldIdentity[]; field: import("./recordSemanticAnalysis").RecordFieldSemantic; type: ScalarExpressionType }> => readableRecordFields(current).flatMap((field) => {
          const path = [...prefix, field.identity];
          const nested = field.type.kind === "record" && field.type.identity
            ? sourceLexicalNamespace!.recordSemanticAnalysis?.definitionsByStatementId.get(field.type.identity)
            : undefined;
          return nested
            ? leafFields(nested, path)
            : scalarExpressionTypeOfDslValueType(field.type) ? [{ path, field, type: scalarExpressionTypeOfDslValueType(field.type)! }] : [];
        });
        const fields = leafFields(definition);
        const members: ScalarProgramCollectionMember[] = [];
        const iterationMembers: ScalarProgramCollectionMember[] = [];
        let hasDirectAliases = false;
        for (const member of collectionValue.members) {
          const recordTarget = member.target;
          if (recordTarget.kind !== "recordValue") return;
          const authored = sourceLexicalNamespace?.recordSemanticAnalysis?.valuesByStatementId.get(recordTarget.statementId);
          if(authored?.inlineCollectionMember?.conditional){
            const reference={kind:"recordReference" as const,typeIdentity:definition.statementId,targetValueId:recordValueCollectionIdFor([],recordTarget.statementId)};
            members.push(reference);iterationMembers.push(reference);continue;
          }
          const backing = authoredCollection && sourceLexicalNamespace && authored
            ? canonicalDirectRecordArrayMember(sourceLexicalNamespace, authoredCollection, authored) : undefined;
          const original = {
            kind: "record" as const,
            typeIdentity: definition.statementId,
            fields: fields.map(({ path, field, type }) => ({
              recordStatementId: field.identity.recordStatementId,
              fieldIndex: field.identity.fieldIndex,
              type,
              bindingId: recordScalarBindingIdForPath(recordTarget.statementId, path),
              fieldPath: path
            }))
          };
          members.push(original);
          if (!backing) {
            iterationMembers.push(original);
            continue;
          }
          hasDirectAliases = true;
          iterationMembers.push({
            ...original,
            fields: original.fields.map(field => field.fieldPath.length === 1 && field.type.kind === "number"
              ? { ...field, bindingId: recordScalarBindingIdForPath(backing.statementId, field.fieldPath) }
              : field)
          });
        }
        values.push({ valueId, kind: "literal", members });
        // Other paths, including ordered carry, retain the original authored
        // literal and field slots. A proven ordinary loop selects this view.
        if (hasDirectAliases) values.push({ valueId: directNumericRecordIterationValueIdFor(valueId), kind: "literal", members: iterationMembers });
        return;
      }
      const elementType = scalarExpressionTypeOfDslValueType(collectionValue.valueType.elementType);
      if (!elementType) return;
      if (collectionValue.kind === "map") {
        if (collectionValue.sourceElementType.kind === "record" || collectionValue.resultElementType.kind === "record") return;
        if (!collectionValue.body) return;
        if (collectionValue.rangeSource) {
          const sourceValueId = collectionValue.sourceValueId;
          const min = typedInitializers?.get(valueForRangeBoundBindingId(sourceValueId, "min"));
          const max = typedInitializers?.get(valueForRangeBoundBindingId(sourceValueId, "max"));
          const step = typedInitializers?.get(valueForRangeBoundBindingId(sourceValueId, "step"));
          if (min?.type?.kind !== "number" || max?.type?.kind !== "number" || step?.type?.kind !== "number") return;
          if (!values.some(value => value.valueId === sourceValueId)) {
            values.push({ valueId: sourceValueId, kind: "range", min, max, step, sourceOrder: collectionValue.sourceOrder });
          }
        }
        values.push({ valueId, kind: "map", sourceValueId: collectionValue.sourceValueId, sourceElementType: collectionValue.sourceElementType, resultElementType: collectionValue.resultElementType, binderId: collectionValue.binderId, body: collectionValue.body, sourceOrder: collectionValue.sourceOrder });
        return;
      }
      // Expression members need the fully resolved runtime geometry/binding
      // adapters. The shared Module runtime appends their lazy descriptors.
      if (collectionValue.members.some(member => member.expression)) return;
      const members: ScalarProgramCollectionMember[] = [];
      for (const member of collectionValue.members) {
        if (member.target.kind === "scalarBinding") {
          members.push({ kind: "binding", type: elementType, bindingId: member.target.bindingId });
          continue;
        }
        if (member.target.kind === "scalarValue" && member.target.statementId === sourceStatementId) {
          const scalarValue = scalarValueForCollectionLiteral(member.sourceText, elementType);
          if (!scalarValue) return;
          members.push({ kind: "literal", type: elementType, value: scalarValue });
          continue;
        }
        if (member.target.kind !== "scalarValue") return;
        const binding = analysis.catalog.bindingsById.get(bindingIdForStableStatementId(member.target.statementId));
        if (!binding || binding.kind !== "typed") return;
        members.push({ kind: "binding", type: elementType, bindingId: binding.id });
      }
      values.push({ valueId, kind: "literal", members });
    };
    for (const value of [...collectionAnalysis.genericValues, ...additionalRootValues]) {
      if (value.ownerModuleDefinitionStatementIndex !== null) continue;
      const elementType = scalarExpressionTypeOfDslValueType(value.valueType.elementType);
      const collectionValue = value.value;
      if (!collectionValue) continue;
      if (value.valueType.elementType.kind === "record") {
        append(value.statementId, collectionValue, value.statementId, value.statementIndex, value);
        continue;
      }
      if (!elementType) continue;
      if (collectionValue.kind === "if" || collectionValue.kind === "match") {
        if (moduleAnalysis) append(value.statementId, collectionValue, value.statementId, value.statementIndex);
        continue;
      }
      if (collectionValue.kind === "coalesce") {
        if (moduleAnalysis) append(value.statementId, collectionValue, value.statementId, value.statementIndex);
        continue;
      }
      if (collectionValue.kind === "map" && collectionValue.body) {
        if (collectionValue.rangeSource) {
          append(value.statementId, collectionValue, value.statementId, value.statementIndex);
          continue;
        }
        if (collectionValue.sourceElementType.kind === "record" || collectionValue.resultElementType.kind === "record") continue;
        const sourceElementType = scalarTypeOfDslValueType(collectionValue.sourceElementType);
        const resultElementType = scalarTypeOfDslValueType(collectionValue.resultElementType);
        if (!sourceElementType || !resultElementType) continue;
        values.push({
          valueId: value.statementId,
          kind: "map",
          sourceValueId: collectionValue.sourceValueId,
          sourceElementType,
          resultElementType,
          binderId: collectionValue.binderId,
          body: collectionValue.body,
          sourceOrder: collectionValue.sourceOrder
        });
        continue;
      }
      if (collectionValue.kind === "map") continue;
      if (collectionValue.kind === "alias") {
        values.push({ valueId: value.statementId, kind: "alias", targetValueId: collectionValue.targetValueId });
        continue;
      }
      if (collectionValue.kind === "none") {
        values.push({ valueId: value.statementId, kind: "none" });
        continue;
      }
      if (collectionValue.members.some(member => member.expression)) {
        append(value.statementId, collectionValue, value.statementId, value.statementIndex);
        continue;
      }
      const members: ScalarProgramCollectionMember[] = [];
      const scopes = sourceLexicalNamespace?.scopeIndex;
      const isRootNumberArray = isDslArrayValueType(value.declaredValueType) &&
        value.declaredValueType.elementType.kind === "number" && elementType.kind === "number" &&
        scopes && scopes.scopeOfStatement.get(value.statementIndex) === scopes.rootScopeId;
      for (const member of collectionValue.members) {
        if (member.target.kind === "scalarBinding") {
          members.push({ kind: "binding", type: elementType, bindingId: member.target.bindingId });
          continue;
        }
        if (member.target.kind === "scalarExpression" && member.target.statementId === value.statementId) {
          const scalarValue = isRootNumberArray ? negativeRootNumberLiteral(member.sourceText) : null;
          if (!scalarValue) break;
          members.push({ kind: "literal", type: elementType, value: scalarValue });
          continue;
        }
        if (member.target.kind === "scalarValue" && member.target.statementId === value.statementId) {
          const scalarValue = scalarValueForCollectionLiteral(member.sourceText, elementType);
          if (!scalarValue) break;
          members.push({ kind: "literal", type: elementType, value: scalarValue });
          continue;
        }
        if (member.target.kind !== "scalarValue") break;
        const binding = analysis.catalog.bindingsById.get(bindingIdForStableStatementId(member.target.statementId));
        if (!binding || binding.kind !== "typed") break;
        members.push({ kind: "binding", type: elementType, bindingId: binding.id });
      }
      if (members.length === collectionValue.members.length) {
        values.push({ valueId: value.statementId, kind: "literal", members });
      }
    }
    const registeredCollectionIds = new Set(values.map((value) => value.valueId));
    const appendOptionalCollectionBinderAliases = (expression: TypedScalarExpression): void => {
      if (expression.kind === "valueMatch") {
        const collectionTarget = expression.scrutinee.kind === "optionalMember" && expression.scrutinee.target?.kind === "collectionLength"
          ? expression.scrutinee.target.collectionValueId
          : null;
        if (collectionTarget) {
          for (const arm of expression.arms) {
            if (arm.label !== "some" || !arm.binderId || arm.binderType || registeredCollectionIds.has(arm.binderId)) continue;
            values.push({ valueId: arm.binderId, kind: "alias", targetValueId: collectionTarget });
            registeredCollectionIds.add(arm.binderId);
          }
        }
        appendOptionalCollectionBinderAliases(expression.scrutinee);
        expression.arms.forEach((arm) => appendOptionalCollectionBinderAliases(arm.expression));
        return;
      }
      if (expression.kind === "optionalMember") return;
      if (expression.kind === "unary") return appendOptionalCollectionBinderAliases(expression.operand);
      if (expression.kind === "binary") { appendOptionalCollectionBinderAliases(expression.left); appendOptionalCollectionBinderAliases(expression.right); return; }
      if (expression.kind === "group") return appendOptionalCollectionBinderAliases(expression.expression);
      if (expression.kind === "valueIf") {
        appendOptionalCollectionBinderAliases(expression.condition);
        appendOptionalCollectionBinderAliases(expression.thenBranch);
        appendOptionalCollectionBinderAliases(expression.elseBranch);
        return;
      }
      if (expression.kind === "collectionIndex") return appendOptionalCollectionBinderAliases(expression.index);
      if (expression.kind === "call") expression.args.forEach((argument) => {
        if (argument.kind === "scalar") appendOptionalCollectionBinderAliases(argument.expression);
      });
    };
    for (const expression of typedInitializers?.values() ?? []) appendOptionalCollectionBinderAliases(expression);
    return values;
  };

  /** Collection-valued carry descriptors are ordinary collection-graph
   * nodes. The immutable loop plan only redirects the stable carry collection
   * identity to the initializer/next descriptor at the snapshot boundary. */
  const immutableCarryCollectionRuntime = (
    analysis: BindingAnalysis,
    loweredRootCollectionValues?: readonly ScalarProgramCollection[]
  ): {
    values: readonly ScalarProgramCollection[];
    carries: readonly import("../scalars/bindingVersions").ImmutableCollectionCarry[];
  } => {
    if (!sourceLexicalNamespace || !stableStatementIdByIndex || !immutableCarryCompilation) return { values: [], carries: [] };
    const values: ScalarProgramCollection[] = [];
    const carries: import("../scalars/bindingVersions").ImmutableCollectionCarry[] = [];
    const diagnostic = (
      declaration: typeof immutableCarryCompilation.declarations[number],
      message: string,
      collectionKind: "collection" | "geometry collection"
    ) => {
      carryCollectionDiagnostics.push({
        severity: "error",
        line: parsed.statements[declaration.ownerStatementIndex]?.line ?? 1,
        column: declaration.initializerSpan.start + 1,
        code: "carry-collection-expression-invalid",
        message,
        presentation: {
          key: "diagnostic.carry-collection-expression-invalid",
          parameters: { name: declaration.name, collectionKind }
        },
        logicalSpan: declaration.initializerSpan,
        statementIndex: declaration.ownerStatementIndex
      });
    };
    type CarryCollectionReference = {
      targetValueId: string;
      valueType: DslValueType;
      declaration?: typeof sourceLexicalNamespace.allDeclarations[number];
    };
    const bindingForReference = (
      raw: string,
      statementIndex: number,
      options: { allowModuleParameter?: boolean } = {}
    ): CarryCollectionReference | null => {
      const parsedReference = parseDslSourceReference(raw.trim());
      if (parsedReference.kind !== "valid" || parsedReference.reference.occurrenceIndex !== null) return null;
      const path = parsedReference.reference.path;
      const { parameter: moduleParameter, lookup } = carryCollectionLexicalSource(
        sourceLexicalNamespace!, parsed.statements, stableStatementIdByIndex!, statementIndex, path, options.allowModuleParameter === true
      );
      const declaration = lookup.kind === "resolved"
        ? lookup.declaration
        : lookup.kind === "undefined" && path.segments.length === 1
          ? [...sourceLexicalNamespace!.allDeclarations]
              .filter((candidate) => candidate.kind === "carry" && candidate.name === path.segments[0] && candidate.statementIndex <= statementIndex)
              .sort((left, right) => right.statementIndex - left.statementIndex)[0]
          : undefined;
      if (declaration) {
        const valueType = declaration.statement.kind === "typedDeclaration"
          ? dslRequiredValueTypeOf(declaration.statement.valueType)
          : declaration.kind === "carry" && declaration.statement.kind === "element"
            ? dslRequiredValueTypeOf(declaration.statement.forCarries?.find((candidate) => candidate.name === declaration.name)?.valueType)
            : null;
        if (!valueType) return null;
        return {
          targetValueId: declaration.kind === "carry"
            ? immutableCarryCollectionValueId(`binding:${declaration.statementId}`)
            : declaration.statementId,
          valueType,
          declaration
        };
      }

      // The shared Module lexical resolver places the parameter after local
      // declarations and carries, but before declarations in the enclosing
      // document scope.
      if (
        !options.allowModuleParameter ||
        lookup.kind !== "parameter" ||
        path.absolute ||
        path.segments.length !== 1
      ) return null;
      const parameter = moduleParameter;
      if (!parameter?.parameter.valueType) return null;
      const parameterType = parameter.parameter.valueType;
      const requiredParameterType = dslRequiredValueTypeOf(parameterType);
      const semanticParameterType = sourceLexicalNamespace!.geometryArraySemanticAnalysis?.genericModuleParametersBySlot.get(
        `${parameter.definitionStatementId}:${parameter.parameterIndex}`
      )?.valueType;
      const valueType = !isDslOptionalValueType(parameterType) && isDslArrayValueType(requiredParameterType)
        ? semanticParameterType ?? requiredParameterType
        : parameterType;
      return {
        targetValueId: `${parameter.definitionStatementId}:parameter:${parameter.parameterIndex}`,
        valueType
      };
    };
    const recordDefinitionFor = (valueType: DslValueType) => {
      const required = dslRequiredValueTypeOf(valueType);
      if (!isDslRecordValueType(required)) return undefined;
      return recordDefinitionForValueType(required);
    };
    const recordFieldsFor = (definition: NonNullable<ReturnType<typeof recordDefinitionFor>>, prefix: readonly import("./recordSemanticAnalysis").RecordFieldIdentity[] = []): Array<{ path: readonly import("./recordSemanticAnalysis").RecordFieldIdentity[]; type: ScalarExpressionType }> => readableRecordFields(definition).flatMap((field) => {
      const path = [...prefix, field.identity];
      const nested = recordDefinitionFor(field.type);
      return nested
        ? recordFieldsFor(nested, path)
        : scalarExpressionTypeOfDslValueType(field.type) ? [{ path, type: scalarExpressionTypeOfDslValueType(field.type)! }] : [];
    });
    const descriptorFor = (
      declaration: typeof immutableCarryCompilation.declarations[number],
      raw: string,
      valueId: string,
      expressionStatementIndex: number
    ): ScalarProgramCollection | null => {
      const valueType = dslRequiredValueTypeOf(declaration.valueType);
      if (!valueType || !isDslArrayValueType(valueType) || (!scalarExpressionTypeOfDslValueType(valueType.elementType) && valueType.elementType.kind !== "record")) return null;
      const elementType = scalarExpressionTypeOfDslValueType(valueType.elementType);
      const trimmed = raw.trim();
      const source = bindingForReference(trimmed, expressionStatementIndex, { allowModuleParameter: true });
      if (source && isDslArrayValueType(source.valueType)) {
        if (!isDslArrayValueType(source.valueType) || !isDslValueTypeAssignable(source.valueType, valueType)) return null;
        return { valueId, kind: "alias", targetValueId: source.targetValueId };
      }
      const parsedArray = parseGeometryArrayExpression(trimmed, undefined, options.stagedRootScalarReferenceRoles);
      if (!parsedArray.expression || parsedArray.expression.kind !== "literal") return null;
      const members: ScalarProgramCollectionMember[] = [];
      for (const member of parsedArray.expression.members) {
        if (member.text.trim() === "none") {
          if (elementType?.kind !== "optional") return null;
          members.push({ kind: "literal", type: elementType, value: { kind: "none" } });
          continue;
        }
        const literal = scanScalarSourceLiteral(member.text, true);
        if (literal) {
          const choiceType = elementType?.kind === "choice"
            ? elementType
            : elementType?.kind === "optional" && elementType.valueType.kind === "choice"
              ? elementType.valueType
              : null;
          const scalarValue: ScalarValue | null = literal.kind === "number"
            ? { kind: "number", value: literal.value }
            : literal.kind === "string"
              ? { kind: "string", value: literal.cooked }
              : literal.kind === "boolean"
                ? { kind: "boolean", value: literal.value }
                : choiceType ? { kind: "choice", value: literal.raw, options: choiceType.options } : null;
          if (!elementType || !scalarValue || !scalarValueMatchesType(elementType, scalarValue)) return null;
          members.push({ kind: "literal", type: elementType, value: scalarValue });
          continue;
        }
        const target = bindingForReference(member.text, expressionStatementIndex);
          if (!elementType || !target?.declaration || !isDslValueTypeAssignable(target.valueType, valueType.elementType)) {
            const recordDefinition = recordDefinitionFor(valueType.elementType);
            if (!recordDefinition) return null;
            const recordTarget = bindingForReference(member.text, expressionStatementIndex);
            if (!recordTarget?.declaration || !isDslRecordValueType(recordTarget.valueType) || !isDslValueTypeAssignable(recordTarget.valueType, valueType.elementType)) return null;
          const recordStatementId = recordTarget.declaration.statementId;
          const fields = recordFieldsFor(recordDefinition).map(({ path, type }) => ({
            recordStatementId: path.at(-1)!.recordStatementId,
            fieldIndex: path.at(-1)!.fieldIndex,
            type,
            bindingId: recordScalarBindingIdForPath(recordStatementId, path),
            fieldPath: path
          }));
          members.push({ kind: "record", typeIdentity: recordDefinition.statementId, fields });
          continue;
        }
        if (!target?.declaration) return null;
        const bindingId = target.declaration.kind === "carry"
          ? `binding:${target.declaration.statementId}`
          : bindingIdForStableStatementId(target.declaration.statementId);
        members.push({ kind: "binding", type: elementType, bindingId });
      }
      return { valueId, kind: "literal", members };
    };
    const semanticValueIds = new Set(immutableCarryCollectionValues.map((value) => value.statementId));
    const carryDescriptorFor = (
      declaration: typeof immutableCarryCompilation.declarations[number],
      raw: string,
      valueId: string,
      expressionStatementIndex: number
    ): { kind: "semantic" } | { kind: "descriptor"; value: ScalarProgramCollection } | null => {
      if (semanticValueIds.has(valueId)) return { kind: "semantic" };
      const descriptor = descriptorFor(declaration, raw, valueId, expressionStatementIndex);
      return descriptor ? { kind: "descriptor", value: descriptor } : null;
    };
    for (const declaration of immutableCarryCompilation.declarations) {
      const valueType = dslRequiredValueTypeOf(declaration.valueType);
      if (!valueType || !isDslArrayValueType(valueType) || isDslGeometryValueType(valueType.elementType) || (!scalarExpressionTypeOfDslValueType(valueType.elementType) && valueType.elementType.kind !== "record")) continue;
      const next = immutableCarryCompilation.nexts.find((candidate) =>
        candidate.ownerStatementIndex === declaration.ownerStatementIndex &&
        candidate.carryName === (declaration.fieldPath ? declaration.name.slice(0, declaration.name.indexOf(".")) : declaration.name) &&
        (candidate.fieldPath?.join(".") ?? "") === (declaration.fieldPath?.join(".") ?? "")
      );
      if (!next) continue;
      const collectionValueId = carryCollectionIdForDeclaration(declaration);
      const initializerValueId = `${collectionValueId}:initializer`;
      const nextValueId = `${collectionValueId}:next`;
      const initializer = carryDescriptorFor(
        declaration,
        declaration.initializer,
        initializerValueId,
        declaration.ownerStatementIndex
      );
      const nextDescriptor = carryDescriptorFor(declaration, next.expression, nextValueId, next.statementIndex);
      if (!initializer || !nextDescriptor) {
        diagnostic(
          declaration,
          `carry「${declaration.name}」の collection initializer/next は宣言された collection 型と一致する必要があります。`,
          "collection"
        );
        continue;
      }
      if (
        loweredRootCollectionValues &&
        ((initializer.kind === "semantic" && immutableCarryCollectionValues.some((value) => value.statementId === initializerValueId && value.ownerModuleDefinitionStatementIndex === null) && !loweredRootCollectionValues.some((value) => value.valueId === initializerValueId)) ||
          (nextDescriptor.kind === "semantic" && immutableCarryCollectionValues.some((value) => value.statementId === nextValueId && value.ownerModuleDefinitionStatementIndex === null) && !loweredRootCollectionValues.some((value) => value.valueId === nextValueId)))
      ) {
        diagnostic(
          declaration,
          `carry「${declaration.name}」の collection initializer/next は宣言された collection 型と一致する必要があります。`,
          "collection"
        );
        continue;
      }
      if (initializer.kind === "descriptor") values.push(initializer.value);
      if (nextDescriptor.kind === "descriptor") values.push(nextDescriptor.value);
      carries.push({
        bindingId: declaration.bindingId,
        collectionValueId,
        initializerValueId,
        nextValueId,
        declaredType: valueType,
        nextSourceOrder: next.statementIndex
      });
    }
    void analysis;
    return { values, carries };
  };

  const numericConstructionInputs = sourceLexicalNamespace ? rootNumericConstructionInputs({
    statements: parsed.statements,
    namespace: sourceLexicalNamespace,
    elementForStatement: (statementIndex) => {
      const id = compiled.elementIdsByStatementIndex?.get(statementIndex);
      return id ? compiled.elements.find(element => element.id === id) : undefined;
    },
    stagedRootScalarReferenceRoles: options.stagedRootScalarReferenceRoles,
    include:(statement,index)=>includeStatement(statement,index)||
      !isInUnloweredModuleSubtree(parsed.statements,index)&&statement.kind==="typedDeclaration"&&
      !!geometryConstInitializerType(statement)
  }) : undefined;
  let scalarAnalysisCompilation = stableStatementIdByIndex
    ? analyzeTypedDeclarations({
        statements: parsed.statements,
        stableStatementIdByIndex,
        reconciledContainers: {
          elementIdByStatementIndex: compiled.elementIdsByStatementIndex ?? new Map(),
          elements: compiled.elements
        },
        spans,
        includeStatement,
        sourceNamespace: sourceLexicalNamespace,
        stagedRootScalarReferenceRoles: options.stagedRootScalarReferenceRoles,
        additionalGeometryResolver: rootGeometryBuiltinResolver,
        additionalOptionalCollectionMatchResolver: rootOptionalCollectionMatchResolver,
        additionalGeometryPropertyResolver: (input) => {
          return numericConstructionInputs?.occurrenceProperty(input)
            ?? immutableCarryCompilation?.collectionLengthPropertyResolver?.(input)
            ?? rootGeometryValuePropertyResolver?.({ ...input, provisionalQualifiedPoint: true })
            ?? null;
        },
        resolveGeometryStageSelection: ({ elementId, members, useStatementIndex }) => resolveTransformationStageSelection({
          useStatementIndex,
          ownerId: elementId,
          members,
          recipes: compiled.transformationRecipes ?? []
        }),
        additionalCollectionIndexResolver: rootCollectionIndexResolver,
        additionalRecordFieldCollectionIndexResolver: rootRecordFieldCollectionIndexResolver,
        additionalBindings: [
          ...rootValueForBodyBindingSeeds,
          ...rootValueForRangeBoundSeeds,
          ...iterationRecordFieldBindingSeeds,
          ...rootImmutableCarryBindings,
          ...(numericConstructionInputs?.bindings ?? []),
          ...geometryCarryControllerBindings
        ],
        additionalBindingResolver: (name, statementIndex, scopeId) =>
          numericConstructionInputs?.resolver(name, statementIndex, scopeId)
          ?? immutableCarryCompilation?.resolver(name, statementIndex, scopeId)
          ?? iterationRecordAliasBindingResolver(name, statementIndex, scopeId)
          ?? null,
        additionalInitializers: [
          ...rootValueForBodyInitializers,
          ...rootValueForRangeInitializers,
          ...rootImmutableCarryInitializers,
          ...(numericConstructionInputs?.initializers ?? []),
          ...geometryCarryControllerInitializers
        ],
        ...(numericConstructionInputs || iterationRecordPropertyResolver || immutableCarryCompilation?.recordPropertyResolver
          ? {
              additionalRecordPropertyResolver: (input: { statementIndex: number; node: Extract<ScalarExpressionAst, { kind: "geometryProperty" }> }) =>
                numericConstructionInputs?.initializerPropertyResolver(input)
                ?? iterationRecordPropertyResolver?.(input) ?? immutableCarryCompilation?.recordPropertyResolver?.(input) ?? null
            }
          : {}),
        nonProgramBindingIds: unavailableDuringScalarAnalysis
      })
    : { diagnostics: [] };
  let documentScalarAnalysis = scalarAnalysisCompilation.analysis;
  applyRootValueForBodies(documentScalarAnalysis?.bindingAnalysis, documentScalarAnalysis?.typedInitializerByBindingId);
  let carryCollectionRuntime = documentScalarAnalysis
    ? immutableCarryCollectionRuntime(documentScalarAnalysis.bindingAnalysis)
    : { values: [], carries: [] };
  let documentScalarProgram = documentScalarAnalysis
    ? lowerScalarProgram({ ...documentScalarAnalysis, collectionValues: [...rootScalarCollectionValues(documentScalarAnalysis.bindingAnalysis, undefined, documentScalarAnalysis.typedInitializerByBindingId, immutableCarryCollectionValues.filter((value) => value.ownerModuleDefinitionStatementIndex === null)), ...carryCollectionRuntime.values,
      ...Array.from(optionalRootRecordNoneValueIds, valueId => ({ kind: "none" as const, valueId }))] })
    : undefined;
  const logicalTextByStatementIndex = new Map<number, string>();
  for (const [statementIndex, statement] of parsed.statements.entries()) {
    const logical = parsed.logicalStatementByRangeFrom.get(statement.documentRange.from);
    if (logical) logicalTextByStatementIndex.set(statementIndex, logical.logicalText);
  }
  const documentScalarBindings = documentScalarAnalysis
    ? new Map(
        documentScalarAnalysis.bindingAnalysis.catalog.bindings
          .filter((binding) => binding.kind === "typed")
          .map((binding) => [
            binding.statementIndex,
            {
              bindingId: binding.id,
              statementId: stableStatementIdByIndex!.get(binding.statementIndex)!
            }
          ] as const)
      )
    : undefined;
  const resolveConstructionInput = ({ ownerStatementIndex, argument }: {
    ownerStatementIndex: number;
    argument: string;
  }) => {
    const ownerElementId = compiled.elementIdsByStatementIndex?.get(ownerStatementIndex);
    const element = ownerElementId ? compiled.elements.find(candidate => candidate.id === ownerElementId) : undefined;
    return constructionGeometryInputMetadata(parsed.statements[ownerStatementIndex],argument,element,ownerElementId);
  };
  const locallyAnalyzedSourceSemanticCompilation = sourceLexicalNamespace && stableStatementIdByIndex
    ? analyzeModuleSemantics({
        statements: parsed.statements,
        stableStatementIdByIndex,
        sourceNamespace: sourceLexicalNamespace,
        stagedRootScalarReferenceRoles: options.stagedRootScalarReferenceRoles,
        spans,
        logicalTextByStatementIndex,
        documentScalarBindings,
        geometryCarryOperandConstructions: geometryCarryOperandConstructionRequests,
        resolveGeometryCarryOperandScalar: ({ statementIndex, name }) => {
          const scalarBindings = documentScalarAnalysis?.bindingAnalysis;
          const scopeId = sourceLexicalNamespace?.scopeIndex.scopeOfStatement.get(statementIndex) ??
            sourceLexicalNamespace?.scopeIndex.rootScopeId;
          if (scalarBindings && scopeId) {
            const key = "geometry-carry-next";
            const resolution = resolveReferencesAtSites(scalarBindings.catalog, [{
              key,
              name,
              site: { statementIndex, scopeId }
            }]).get(key);
            if (resolution?.kind === "resolved") {
              const binding = resolution.binding;
              const type = binding.declaredType ? scalarExpressionTypeOfDslValueType(binding.declaredType) : null;
              const statementId = stableStatementIdByIndex?.get(binding.statementIndex);
              if (type && statementId) return {
                target: {
                  kind: "documentBinding",
                  bindingId: binding.id,
                  statementId,
                  statementIndex: binding.statementIndex
                },
                type,
                resolution: "resolved" as const
              };
            }
          }
          const carry = immutableCarryCompilation?.resolver(
            name,
            statementIndex,
            scopeId ?? sourceLexicalNamespace?.scopeIndex.rootScopeId ?? "root"
          );
          if (carry?.kind !== "resolved") return null;
          const declaration = immutableCarryCompilation?.declarations.find((candidate) => candidate.bindingId === carry.bindingId);
          const type = declaration?.valueType ? scalarExpressionTypeOfDslValueType(declaration.valueType) : null;
          const statementId = declaration && stableStatementIdByIndex?.get(declaration.ownerStatementIndex);
          return type && declaration && statementId
            ? {
                target: {
                  kind: "documentBinding" as const,
                  bindingId: carry.bindingId,
                  statementId,
                  statementIndex: declaration.ownerStatementIndex
                },
                type,
                resolution: "resolved" as const
              }
            : null;
        },
        additionalCollectionControlFlowValues: immutableCarryCollectionControlFlowValues,
        resolveConstructionInput,
        resolveGeometryStageSelection: ({ statementId, members, useStatementIndex }) => {
          const statementIndex = [...stableStatementIdByIndex.entries()].find(([, candidateId]) => candidateId === statementId)?.[0];
          const moduleStageDeclarations = moduleTransformationStageDeclarationsByOwnerId.get(statementId);
          const ownerId = statementIndex === undefined
            ? statementId
            : moduleStageDeclarations?.length
              ? statementId
              : compiled.elementIdsByStatementIndex?.get(statementIndex) ?? statementId;
          return resolveTransformationStageSelection({
            ownerId,
            members,
            recipes: compiled.runtimeTransformationRecipes ?? compiled.transformationRecipes ?? [],
            stageDeclarations: moduleStageDeclarations,
            useStatementIndex
          });
        }
      })
    : undefined;
  const sourceSemanticCompilation = moduleRuntimeContext?.analysisFor(moduleRuntimeContext.rootDocumentId) ?? locallyAnalyzedSourceSemanticCompilation;
  // The workspace owns graph-qualified cycle diagnostics. For a local
  // compilation use the same completed source-semantic finalizer once.
  // Reject before the record field/scalar catalog can materialize a cycle;
  // keep the actual partial Source authority, not a reconstructed document.
  if(diagnosticGraphRoot && bindingGraphContext?.analysis.diagnostics.some(diagnostic=>diagnostic.code==="dependency-cycle"))
    return rejectPreflight();
  if(!graphNamespace && sourceSemanticCompilation){
    const cycles=moduleRecordAliasCycles([{analysis:sourceSemanticCompilation,statements:parsed.statements,spans}]);
    if(cycles.length){
      const diagnostics=cycles.map(row=>({...row.diagnostic,relatedInformation:row.participants
        .filter(participant=>participant.diagnostic!==row.diagnostic && participant.owner===row.owner)
        .flatMap(participant=>participant.diagnostic.physicalSpan?[{message:participant.diagnostic.message,physicalSpan:participant.diagnostic.physicalSpan,presentation:participant.diagnostic.presentation}]:[])}));
      return {...rejectPreflight(diagnostics),moduleSemanticAnalysis:sourceSemanticCompilation};
    }
  }

  const hasStageAwareGeometryReferences = Boolean(
    sourceSemanticCompilation?.rootGeometryReferencesByStatementId &&
    [...sourceSemanticCompilation.rootGeometryReferencesByStatementId.values()].some((sites) =>
      sites.some((site) => {
        const stagePath = site.reference.target && "stagePath" in site.reference.target
          ? site.reference.target.stagePath
          : undefined;
        return (options.stagedRootScalarReferenceRoles &&
            parseDslAuthoredGeometryOperandReference(site.reference.source)?.postfix?.[0]?.kind === "member") ||
          Boolean(stagePath?.length && !(stagePath.length === 1 && stagePath[0] === "final"));
      })
    )
  );
  const hasConstructionInputReferences = Boolean(
    sourceSemanticCompilation?.rootGeometryReferencesByStatementId &&
    [...sourceSemanticCompilation.rootGeometryReferencesByStatementId.values()].some((sites) =>
      sites.some((site) => {
        const parsed = parseDslSourceReference(site.reference.source);
        return Boolean(options.stagedRootScalarReferenceRoles && parseDslAuthoredConstructionInputReference(site.reference.source)) ||
          (parsed.kind === "valid" && parsed.reference.property?.split(".")[0] === "input");
      })
    )
  );
  const hasRootForGroupOccurrenceGeometryTargets = Boolean(sourceSemanticCompilation && (
    [...sourceSemanticCompilation.rootGeometryReferencesByStatementId.values()].some((sites) =>
      sites.some((site) =>
        site.reference.target?.kind === "forGroupOccurrence" && site.reference.target.index !== null
      )
    ) ||
    rootAuthoredScalarExpressionSites(sourceSemanticCompilation).some((site) =>
      site.expression.geometryBuiltinArguments.some((argument) =>
        argument.reference.target?.kind === "forGroupOccurrence" && argument.reference.target.index !== null
      ) ||
      site.expression.geometryProperties.some((property) =>
        property.target?.kind === "forGroupOccurrenceProperty" && property.target.index !== null
      )
    ) ||
    [...sourceSemanticCompilation.rootElementScalarExpressionsByStatementId.values()].some((sites) =>
      sites.some((site) => site.expression.geometryProperties.some((property) =>
        property.target?.kind === "forGroupOccurrenceProperty" && property.target.index !== null
      ) || site.expression.geometryBuiltinArguments.some(argument=>
        argument.reference.target?.kind==="forGroupOccurrence"&&argument.reference.target.index!==null
      ))
    )
  ));
  // The source semantic projection is also useful for Definition Query in a
  // document without Modules. Geometry values also need this path so their
  // source-only aliases can be lowered at existing geometry consumers.
  const hasNominalRecordCollectionAccess = Boolean(sourceSemanticCompilation && rootAuthoredScalarExpressionSites(sourceSemanticCompilation).some(site =>
    site.expression.geometryProperties.some(property => property.target?.kind === "recordField" && property.target.record.kind === "recordCollectionIndex")
  ));
  // Imported record definitions are absent from the root parser statements.
  // The bound nominal catalog owns their fields just as it owns local ones.
  const hasGeneralizedRecordFields = [...sourceLexicalNamespace?.recordSemanticAnalysis?.definitionsByStatementId.values() ?? []]
    .some(definition => definition.fields.some(field => scalarTypeOfDslValueType(field.type) === null));
  const hasBezierKnots = parsed.statements.some(statement => statement.kind === "element" && statement.type === "bezierCurve" && statement.payloadSpans.intermediates !== undefined);
  const structuredDraftOwnerLines = new Set(parsed.statements.flatMap(statement =>
    statement.kind === "element" && statement.attrs.some(attr => attr.omitStructuredReferenceMarkersInBinding) ? [statement.line] : []
  ));
  const hasDeferredRecordFields = Boolean(documentScalarAnalysis?.foreignRecordDefaultSlots?.length || documentScalarAnalysis?.deferredRecordFieldProjections?.length);
  const hasComputedRecordMembers = [...sourceLexicalNamespace?.recordSemanticAnalysis?.definitionsByStatementId.values() ?? []]
    .some(definition => definition.computedFields?.length);
  const hasInlineGeometryOperands = Boolean(sourceSemanticCompilation?.geometryValues.some(isInlineGeometryOperand));
  const usesAuthoredRecordOrCollection = (site: import("./moduleSemanticTypes").ModuleScalarExpressionSite) =>
    site.expression.geometryProperties.some(property => property.authoredOrdinaryMember) ||
    site.expression.references.some(reference => reference.collectionValueId != null ||
      (reference.recordFieldCollectionIndexSpan && reference.resolution === "resolved" &&
        reference.target?.kind === "recordField" && reference.collectionElementType));
  const hasAuthoredOrdinaryMembers = options.stagedRootScalarReferenceRoles && sourceSemanticCompilation && (
    rootAuthoredScalarExpressionSites(sourceSemanticCompilation).some(usesAuthoredRecordOrCollection) ||
    [...sourceSemanticCompilation.rootElementScalarExpressionsByStatementId.values()].some(sites =>
      sites.some(usesAuthoredRecordOrCollection))
  );
  // A refused paint site may produce no plan; retain its semantic
  // diagnostics rather than falling back to ordinary Style defaults.
  const hasDependentStylePaintStatements = parsed.statements.some(statement =>
    statement.kind === "modifierProperty" && modifierStylePaintRead(statement.property.key, statement.property.value) !== null);
  // A whole geometry range may be consumed without any indexed reference,
  // other Module declaration, or scalar statement to activate this route.
  const hasDeferredGeometryMap = sourceLexicalNamespace?.geometryArraySemanticAnalysis?.values.some(
    entry => entry.value?.kind === "map" && (entry.value.rangeSource !== undefined ||
      isLoopLocalGeometryValue({sourceStatementIndex:entry.statementIndex},parsed.statements))
  );
  // Retain diagnostics of invalid geometry operands as well as successful
  // condition sites; otherwise a failed semantic admission falls back to an
  // unrelated scalar-name error in the legacy condition compiler.
  const rootGeometryConditionStatements = new Set(options.stagedRootScalarReferenceRoles && sourceSemanticCompilation
    ? parsed.statements.flatMap((statement, statementIndex) =>
        statement.kind === "element" && statement.type === "conditionalGroup" &&
        geometryArrayModuleOwnerIndexOf(parsed.statements, statementIndex) === null &&
        statement.attrs.some(attr => attr.key === "condition" && hasGeometryBuiltinCall(attr.value, true)) ? [statementIndex] : [])
    : []);
  const hasRootGeometryCondition = rootGeometryConditionStatements.size > 0;
  const moduleSemanticCompilation = hasRootGeometryCondition || hasDeferredGeometryMap || hasDependentStylePaintStatements || sourceSemanticCompilation?.rootOptionalTextHolesByStatementId?.size || hasAuthoredOrdinaryMembers || hasInlineGeometryOperands || hasDeferredRecordFields || hasModuleStatements || hasGeometryValueStatements || hasMaterializationStatements || hasGeometryCarryStatements || hasRecordValueControlFlowStatements || hasGeneralizedRecordFields || hasNonScalarOptionalOrCoalescingStatements || hasGenericCollectionIndexStatements || hasGeometryCollectionIndexStatements || hasCollectionControlFlowStatements || hasImmutableCarryCollectionControlFlow || hasNominalRecordCollectionValueFor || hasOptionalRecordCollectionMembers || hasNominalRecordCollectionAccess || hasOptionalMemberStatements || hasStageAwareGeometryReferences || hasConstructionInputReferences || hasRootForGroupOccurrenceGeometryTargets ? sourceSemanticCompilation : undefined;
  const geometryInputTargetsByElementId = new Map<ElementId, Map<string, GeometryInputTarget | readonly GeometryInputTarget[]>>();
  const constructionInputConsumerElementIds = new Set<ElementId>();
  const coordinateTargetFor = (coordinate: import("./moduleSemanticTypes").ModulePointCoordinateSemantic, statementIndex: number, sourceText: string): GeometryInputTarget => {
    const logical = logicalTextByStatementIndex.get(statementIndex) ?? "";
    const anchor: Extract<PointAnchor, { mode: "coordinate" }> = {
      mode: "coordinate",
      x: coordinate.x ? makeAuthoredNumericExpression(logical.slice(coordinate.x.ast.span.start, coordinate.x.ast.span.end)) : 0,
      y: coordinate.y ? makeAuthoredNumericExpression(logical.slice(coordinate.y.ast.span.start, coordinate.y.ast.span.end)) : 0
    };
    return { kind: "coordinate", anchor, sourceText };
  };
  const loweredOccurrenceIndexFor = (index: ModuleScalarExpressionSemantic | null, statementIndex: number): TypedScalarExpression | null => {
    if (!index) return null;
    try {
      const bindings = documentScalarAnalysis?.bindingAnalysis.catalog.bindingsById ?? new Map<BindingId, Binding>();
      return lowerExpression(index, target => target.kind === "documentBinding"
        ? bindings.get(target.bindingId)
        : target.kind === "iteration" ? bindings.get(`binding:iteration:${target.statementId}`) : undefined,
      bindings,undefined,undefined,undefined,undefined,undefined,undefined,
      numericConstructionInputs?.occurrenceTargetsForStatement(statementIndex)).expression;
    } catch {
      return null;
    }
  };
  const geometryInputTargetForSemantic = (
    target: ModuleGeometrySourceTarget,
    statementIndex: number,
    sourceText: string,
    seenInputOwners = new Set<string>()
  ): GeometryInputTarget | undefined => {
    if (target.kind === "constructionInput") {
      const ownerKey = `${target.ownerStatementIndex}:${target.parameterKey}`;
      if (seenInputOwners.has(ownerKey)) {
        const ownerElementId = target.ownerElementId ?? compiled.elementIdsByStatementIndex?.get(target.ownerStatementIndex);
        return ownerElementId
          ? { kind: "drawable", elementId: ownerElementId, geometryType: target.interfaceType, sourceText }
          : undefined;
      }
      const nextSeen = new Set(seenInputOwners);
      nextSeen.add(ownerKey);
      const nested = target.sourceTarget
        ? geometryInputTargetForSemantic(target.sourceTarget, statementIndex, sourceText, nextSeen)
        : target.coordinate
          ? coordinateTargetFor(target.coordinate, target.ownerStatementIndex, sourceText)
          : undefined;
      if (!nested) return undefined;
      return { ...nested, geometryType: target.interfaceType } as GeometryInputTarget;
    }
    if (target.kind === "geometryCarry") {
      return {
        kind: "geometryCarry",
        bindingId: target.bindingId,
        geometryType: target.geometryKind,
        ...(target.pointKey ? { pointKey: target.pointKey } : {}),
        ...(target.stagePath ? { stagePath: target.stagePath } : {}),
        sourceText
      };
    }
    if (target.kind === "geometryValueForBinder") {
      // A statement-for geometry binder is the current member of its resolved
      // collection. Reuse ordinary collection indexing and the canonical
      // numeric iteration ordinal; no runtime name lookup or new target kind.
      const owner = parsed.statements[target.statementIndex];
      const parsedSource = owner?.kind === "element" && owner.type === "forGroup" && owner.forSource
        ? parseDslSourceReference(owner.forSource) : null;
      const source = parsedSource?.kind === "valid"
        ? rootCollectionSourceForPath(target.statementIndex, parsedSource.reference.path) : null;
      if (!source?.collectionValueId) return undefined;
      const value = geometryCollectionNodeForValueId(source.collectionValueId);
      return {
        kind: "collectionIndex",
        collectionValueId: source.collectionValueId,
        collectionLength: null,
        targetSourceOrder: -1,
        index: { kind: "reference", name: target.name, bindingId: target.binderId,
          span: { start: 0, end: 0 }, nameSpan: { start: 0, end: 0 }, type: { kind: "number" } },
        members: [], ...(value ? { value } : {})
      };
    }
    if (target.kind === "sourceGeometry") {
      const sourceElementId = compiled.elementIdsByStatementIndex?.get(target.statementIndex);
      return sourceElementId
        ? {
            kind: "drawable",
            elementId: sourceElementId,
            geometryType: target.geometryKind,
            ...(target.pointKey ? { pointKey: target.pointKey } : {}),
            ...(target.stagePath ? { stagePath: target.stagePath } : {}),
            sourceText
          }
        : undefined;
    }
    if (target.kind === "geometryValue") {
      return {
        kind: "geometryValue",
        occurrence: { sourceStatementId: target.statementId, instancePath: [] },
        geometryType: target.declaredInterfaceType,
        ...(target.pointKey ? { pointKey: target.pointKey } : {}),
        ...(target.stagePath ? { stagePath: target.stagePath } : {}),
        sourceText
      };
    }
    if (target.kind === "collectionIndex") {
      const collection = geometryArraySemanticForValueId(target.collectionValueId);
      const rootAuthoredCollection = collection?.ownerModuleDefinitionStatementIndex === null;
      const selector=collectionIndexPointSelector(target);
      const index=loweredOccurrenceIndexFor(target.index,statementIndex);
      if(!selector||!index)return undefined;
      const value = geometryCollectionNodeForValueId(target.collectionValueId);
      return {
        kind: "collectionIndex",
        ...selector,
        collectionValueId: target.collectionValueId,
        collectionLength: target.collectionLength,
        // Authored immutable collections are compiled into value nodes, not
        // runtime geometry producers. Their statement index is not comparable
        // with the evaluator's geometry source order; the selected member's
        // own dependency remains validated when the index is materialized.
        targetSourceOrder: rootAuthoredCollection ? -1 : target.targetSourceOrder,
        index,
        members: [],
        ...(value ? { value } : {})
      };
    }
    if (target.kind === "forGroupOccurrence") {
      const templateElementId = compiled.elementIdsByStatementIndex?.get(target.statementIndex);
      return templateElementId
        ? {
            kind: "forGroupOccurrence",
            templateElementId,
            geometryType: target.expectedInterfaceType ?? target.geometryKind,
            ...(target.pointKey ? { pointKey: target.pointKey } : {}),
            ...(target.stagePath ? { stagePath: target.stagePath } : {}),
            targetSourceOrder: target.statementIndex,
            index: loweredOccurrenceIndexFor(target.index, statementIndex),
            sourceText
          }
        : undefined;
    }
    return undefined;
  };
  const rootGeometryMatchTarget = (
    reference: import("./moduleSemanticTypes").ModuleGeometryReferenceSemantic,
    statementIndex: number
  ): import("../scalars/typedExpressionAst").ScalarExpressionResolvedGeometryTarget | null => {
    if (!reference.target || (reference.resolution !== "resolved" && reference.resolution !== "deferred")) return null;
    const target = geometryInputTargetForSemantic(reference.target,statementIndex,reference.source);
    if (target?.kind === "geometryValue") return { kind:"geometryValue",occurrence:target.occurrence,
      statementId:target.occurrence.sourceStatementId,statementIndex:-1,geometryType:target.geometryType,
      ...(target.pointKey?{pointKey:target.pointKey}:{}),...(target.stagePath?{stagePath:target.stagePath}:{}) };
    if (target?.kind === "drawable") return {kind:"drawable",statementId:target.elementId,statementIndex:-1,geometryType:target.geometryType,
      ...(target.pointKey?{pointKey:target.pointKey}:{}),...(target.stagePath?{stagePath:target.stagePath}:{})};
    if (target?.kind === "forGroupOccurrence") return {kind:"forGroupOccurrence",templateElementId:target.templateElementId,
      statementId:target.templateElementId,statementIndex:target.targetSourceOrder,targetSourceOrder:target.targetSourceOrder,
      index:target.index??null,geometryType:target.geometryType,...(target.pointKey?{pointKey:target.pointKey}:{}),
      ...(target.stagePath?{stagePath:target.stagePath}:{})};
    const required = dslRequiredValueTypeOf(reference.valueType);
    if(reference.target.kind==="recordFieldValue"&&reference.target.record.kind==="recordValue"&&
        isDslOptionalValueType(reference.target.valueType)&&isDslGeometryValueType(required)){
      const occurrence=geometryValueOccurrenceForRecordField(reference.target.record,reference.target.fieldPath??[reference.target.field],[]);
      return {kind:"geometryValue",occurrence,statementId:occurrence.sourceStatementId,statementIndex:reference.target.record.statementIndex,geometryType:required.kind};
    }
    if (reference.target.kind === "deferredModuleExport" && isDslGeometryValueType(required)) {
      const source = reference.target;
      const instance = moduleSemanticCompilation?.instancesByStatementId.get(source.instanceStatementId);
      const definition = instance?.callee ? moduleRuntimeContext?.definitionFor(instance.callee.definitionIdentity)
        ?? moduleSemanticCompilation?.definitionsByStatementId.get(instance.callee.definitionStatementId) : undefined;
      const exported = definition?.exports.find(entry=>entry.name===source.exportName);
      if (instance && exported?.kind==="geometry" && isDslOptionalValueType(exported.declaredValueType) &&
          exported.interfaceType===required.kind) {
        const path = moduleRuntimeContext?.runtimePathForInstance([],instance) ?? [instance.statementId];
        return {kind:"geometryValue",occurrence:{sourceStatementId:exported.exportedStatementId,instancePath:path},
          statementId:exported.exportedStatementId,statementIndex:-1,geometryType:required.kind};
      }
    }
    const lowered = isDslGeometryValueType(required)
      ? compiled.moduleGeometryRuntime?.resolveBuiltinTarget(reference.target,[],required.kind) : undefined;
    if (lowered?.kind === "geometryValue") return {kind:"geometryValue",occurrence:lowered.occurrence,
      statementId:lowered.occurrence.sourceStatementId,statementIndex:-1,geometryType:lowered.geometryType,
      ...(lowered.pointKey?{pointKey:lowered.pointKey}:{}),...(lowered.stagePath?{stagePath:lowered.stagePath}:{})};
    if (lowered?.kind === "geometryCarry") return {kind:"geometryCarry",bindingId:lowered.bindingId,statementId:lowered.bindingId,
      statementIndex:-1,geometryType:lowered.geometryType,...(lowered.pointKey?{pointKey:lowered.pointKey}:{})};
    if (lowered && "elementId" in lowered) return {kind:"drawable",statementId:lowered.elementId,statementIndex:-1,geometryType:lowered.geometryType,
      ...(lowered.pointKey?{pointKey:lowered.pointKey}:{}),...(lowered.stagePath?{stagePath:lowered.stagePath}:{})};
    return null;
  };
  const rootGeometryMatchReferenceFor = (statementIndex: number, span: {start:number;end:number}) => {
    const id = stableStatementIdByIndex?.get(statementIndex);
    const site = id ? moduleSemanticCompilation?.rootScalarExpressionsByStatementId.get(id) : undefined;
    return site?.expression.references.find(ref => ref.span.start===span.start&&ref.span.end===span.end)?.optionalGeometryMatch;
  };
  if (moduleSemanticCompilation && stableStatementIdByIndex) {
    for (const [statementId, sites] of moduleSemanticCompilation.rootGeometryReferencesByStatementId) {
      const statementIndex = [...stableStatementIdByIndex.entries()].find(([, candidateId]) => candidateId === statementId)?.[0];
      const elementId = statementIndex === undefined ? undefined : compiled.elementIdsByStatementIndex?.get(statementIndex);
      if (elementId === undefined || statementIndex === undefined) continue;
      for (const site of [...sites].sort((left, right) => left.span.start - right.span.start)) {
        const target = site.reference.target;
        if (site.parameterKey === null || !target) continue;
        if (target.kind === "constructionInput") constructionInputConsumerElementIds.add(elementId);
        const targetForRuntime = geometryInputTargetForSemantic(target, statementIndex, site.reference.source);
        if (!targetForRuntime) continue;
        const targets = geometryInputTargetsByElementId.get(elementId) ?? new Map<string, GeometryInputTarget | readonly GeometryInputTarget[]>();
        if (site.reference.role === "lineReferenceList") {
          const existing = targets.get(site.parameterKey);
          const orderedTargets = existing === undefined
            ? []
            : Array.isArray(existing)
              ? existing
              : [existing];
          targets.set(site.parameterKey, [...orderedTargets, targetForRuntime]);
        } else {
          targets.set(site.parameterKey, targetForRuntime);
        }
        geometryInputTargetsByElementId.set(elementId, targets);
      }
    }
  }
  let moduleGeometryPropertyResolver: ((input: {
    statementIndex: number;
    node: Extract<ScalarExpressionAst, { kind: "geometryProperty" }>;
  }) => ScalarExpressionResolvedGeometryProperty | null) | undefined;
  if (moduleSemanticCompilation && sourceLexicalNamespace && stableStatementIdByIndex) {
    const exportBindingSeeds = moduleScalarExportBindingSeeds(
      moduleSemanticCompilation,
      sourceLexicalNamespace,
      moduleRuntimeContext
    );
    // Runtime-owned Module export bindings are not document scalar
    // declarations. Do not add them to the fallback document catalog once
    // Module semantics already has an error, because the runtime path is
    // intentionally skipped in that case and binding-version construction
    // must not see an eligible seed without a scalar program initializer.
    const usableExportBindingSeeds = moduleSemanticCompilation.diagnostics.some((diagnostic) => diagnostic.severity === "error" && !diagnostic.isolatedExtractPart)
      ? []
      : exportBindingSeeds;
    const hasRootGeometryRuntimeOccurrences = rootAuthoredScalarExpressionSites(moduleSemanticCompilation)
      .some((site) => site.expression.references.some(reference => Boolean(reference.optionalGeometryMatch)) ||
        site.expression.geometryBuiltinArguments.length > 0 || site.expression.geometryProperties.some((property) =>
        property.target?.kind === "sourceGeometryProperty" ||
        property.target?.kind === "geometryValueProperty" ||
        property.target?.kind === "recordField" ||
        property.target?.kind === "deferredModuleExportProperty" ||
        property.target?.kind === "forGroupOccurrenceProperty" ||
        (options.stagedRootScalarReferenceRoles && property.target?.kind === "geometryCollectionIndexProperty")
      ));
    const hasRootElementModuleGeometryPropertyOccurrences = [...moduleSemanticCompilation.rootElementScalarExpressionsByStatementId.values()]
      .some((sites) => sites.some((site) => (options.stagedRootScalarReferenceRoles && usesAuthoredRecordOrCollection(site)) ||
        site.expression.geometryProperties.some((property) =>
        property.authoredOrdinaryMember || property.target?.kind === "deferredModuleExportProperty" ||
        property.target?.kind === "forGroupOccurrenceProperty" ||
        (options.stagedRootScalarReferenceRoles && property.target?.kind === "geometryCollectionIndexProperty")
      )));
    const hasRootCollectionLengthOccurrences = rootAuthoredScalarExpressionSites(moduleSemanticCompilation)
      .some((site) => site.expression.geometryProperties.some((property) =>
        property.target?.kind === "collectionValueLength" ||
        property.target?.kind === "collectionParameterLength" ||
        property.target?.kind === "deferredModuleCollectionExportLength"
      ));
    const hasRootCollectionIndexOccurrences = rootAuthoredScalarExpressionSites(moduleSemanticCompilation)
      .some((site) => site.expression.ast.kind === "collectionIndex" || site.expression.references.some((reference) => reference.collectionValueId !== undefined));
    const hasRootOptionalMemberOccurrences = rootAuthoredScalarExpressionSites(moduleSemanticCompilation)
      .some((site) => (site.expression.optionalMembers?.length ?? 0) > 0);
    const hasRootAuthoredScalarOccurrences = options.stagedRootScalarReferenceRoles &&
      (rootAuthoredScalarExpressionSites(moduleSemanticCompilation).some(site =>
        site.expression.references.some(reference => reference.authoredMember)) ||
       [...moduleSemanticCompilation.rootElementScalarExpressionsByStatementId.values()].some(sites =>
        sites.some(site => site.expression.references.some(reference => reference.authoredMember))));
    if (
      usableExportBindingSeeds.length > 0 || hasRootAuthoredScalarOccurrences || hasRootGeometryCondition ||
      hasRootGeometryRuntimeOccurrences ||
      hasRootElementModuleGeometryPropertyOccurrences ||
      hasRootCollectionLengthOccurrences ||
      hasRootCollectionIndexOccurrences || hasDeferredGeometryMap ||
      hasRootOptionalMemberOccurrences ||
      moduleSemanticCompilation.rootRecordValuesByStatementId.size > 0 ||
      hasCollectionControlFlowStatements ||
      hasImmutableCarryCollectionControlFlow
    ) {
      const seedById = new Map(usableExportBindingSeeds.map((seed) => [seed.id, seed] as const));
      const moduleExportOfInstance = (instanceStatementId: string, memberName: string) => {
        const instance = moduleSemanticCompilation.instancesByStatementId.get(instanceStatementId);
        const definition = instance?.callee
          ? moduleRuntimeContext?.definitionFor(instance.callee.definitionIdentity)
            ?? moduleSemanticCompilation.definitionsByStatementId.get(instance.callee.definitionStatementId)
          : undefined;
        const exported = definition?.exports.find((entry) => entry.name === memberName) ?? null;
        return instance && definition ? { instance, definition, exported } : null;
      };
      const qualifiedModuleExportFor = (statementIndex: number, path: ReturnType<typeof parseDslReferenceToken>) => {
        if (path.segments.length !== 2) return null;
        const instanceLookup = resolveSourceLexicalPath(sourceLexicalNamespace, statementIndex, { ...path, segments: path.segments.slice(0, 1) });
        return instanceLookup.kind === "resolved" && instanceLookup.declaration.kind === "moduleInstance"
          ? moduleExportOfInstance(instanceLookup.declaration.statementId, path.segments[1]!) : null;
      };
      const rootRecordFieldContentsForTarget = (
        target: Extract<ModuleScalarSourceTarget, { kind: "recordField" }>
      ) => {
        if (target.record.kind === "recordValue") return {
          collectionValueId: recordFieldContentsCollectionValueIdFor(
            recordValueCollectionIdFor([], target.record.statementId),
            target.fieldPath ?? [target.field]
          ),
          targetSourceOrder: target.record.statementIndex
        };
        if (target.record.kind !== "deferredModuleRecordExport") return null;
        const instance = moduleRuntimeContext?.instanceFor(target.record.instanceIdentity)
          ?? moduleSemanticCompilation.instancesByStatementId.get(target.record.instanceStatementId);
        if (!instance) return null;
        const instancePath = moduleRuntimeContext
          ? moduleRuntimeContext.runtimePathForInstance([], instance)
          : [instance.statementId];
        return {
          collectionValueId: recordFieldContentsCollectionValueIdFor(
            recordValueCollectionIdFor(instancePath, target.record.exportedStatementId),
            target.fieldPath ?? [target.field]
          ),
          targetSourceOrder: target.record.instanceStatementIndex
        };
      };
      const mappedScalarReferencesByStatementIndex = new Map<number, import("./moduleSemanticTypes").ModuleScalarReference[]>();
      for (const mapped of moduleSemanticCompilation.rootMappedScalarCollectionBodies?.values() ?? []) {
        const records = mappedScalarReferencesByStatementIndex.get(mapped.statementIndex) ?? [];
        records.push(...mapped.body.references);
        mappedScalarReferencesByStatementIndex.set(mapped.statementIndex, records);
      }
      const provenRecordPublicStringReferences = (
        statementIndex: number, raw: string, valueSpan: { start: number; end: number },
        expression: ModuleScalarExpressionSemantic | null | undefined
      ) => {
        if (expression?.type?.kind !== "string" || expression.ast.kind !== "referenceAccess" ||
            expression.references.length !== 1) return [];
        const reference = expression.references[0]!;
        const target = reference.target;
        if (!reference.authoredMember || reference.resolution !== "resolved" ||
            reference.span.start !== valueSpan.start || reference.span.end !== valueSpan.end ||
            target?.kind !== "deferredModuleScalarExport" || target.declaredType.kind !== "string") return [];
        const authored = parseDslAuthoredGeometryOperandReference(raw);
        const member = authored?.postfix?.length === 1 ? authored.postfix[0] : undefined;
        if (!authored || member?.kind !== "member" || member.optional || member.name !== target.exportName) return [];
        const receiver = resolveSourcePublicModuleMemberReceiver(sourceLexicalNamespace, statementIndex,
          authored.path, moduleSemanticCompilation, moduleRuntimeContext);
        if (!receiver || receiver.instance.statementId !== target.instanceStatementId ||
            receiver.instance.statementIndex !== target.instanceStatementIndex ||
            (target.instanceIdentity && (target.instanceIdentity.documentId !== receiver.instance.documentId ||
              target.instanceIdentity.localIdentity !== receiver.instance.statementId))) return [];
        const proof = resolveSourcePublicStringConst(sourceLexicalNamespace, receiver, member.name);
        return proof?.slot.targetStatementId === target.exportedStatementId &&
          proof.slot.targetStatementIndex === target.exportedStatementIndex &&
          (!target.exportedIdentity || (target.exportedIdentity.documentId === (proof.documentId ?? proof.definition.documentId) &&
            target.exportedIdentity.localIdentity === proof.slot.targetStatementId)) ? [reference] : [];
      };
      const authoredRecordDefaultReferences = (statementIndex: number) => {
        if (options.moduleRuntimeContext && !moduleRuntimeContext?.valid) return [];
        const scopes = sourceLexicalNamespace.scopeIndex;
        if (scopes.scopeOfStatement.get(statementIndex) !== scopes.rootScopeId) return [];
        const definition = sourceLexicalNamespace.recordSemanticAnalysis?.definitionsByStatementIndex.get(statementIndex);
        if (!definition || parsed.statements[statementIndex]?.kind !== "recordDefinition") return [];
        return definition.fields.flatMap(field => {
          const initializer = field.defaultInitializer;
          if (!initializer || field.type.kind !== "string") return [];
          const resolved = moduleSemanticCompilation.recordDefaults?.get(recordDefaultKeyFor(definition.statementId, field.fieldIndex));
          if (resolved?.value.kind !== "scalar" || (resolved.documentId && resolved.documentId !== moduleSemanticCompilation.documentId)) return [];
          return provenRecordPublicStringReferences(statementIndex, initializer.text, initializer.span, resolved.value.expression);
        });
      };
      // Constructor fields already have authored member roles. Carry the proven
      // scalar site into the same typed initializer path as ordinary consts.
      const authoredRecordArgumentReferences = (statementIndex: number, id: StatementIdentity) => {
        if (options.moduleRuntimeContext && !moduleRuntimeContext?.valid) return [];
        const declaration = parsed.statements[statementIndex];
        if (declaration?.kind !== "typedDeclaration" || declaration.bindingKind !== "const" ||
            declaration.valueType?.kind !== "record") return [];
        if (staticSourceOwnerForStatement(sourceLexicalNamespace,statementIndex)?.boundary.kind!=="root") return [];
        const record = moduleSemanticCompilation.rootRecordValuesByStatementId.get(id);
        if (record?.value.statementIndex !== statementIndex || record.valueExpression?.kind !== "constructor") return [];
        const type = record.value.typeIdentity;
        if (!type || record.valueExpression.constructor.targetTypeIdentity !== type) return [];
        const definition = sourceLexicalNamespace.recordSemanticAnalysis?.definitionsByStatementId.get(type);
        if (!definition) return [];
        return record.fields.flatMap(field => {
          const expected = definition.fields[field.field.fieldIndex];
          const expression = field.expression;
          if (field.defaultOrigin || field.expectedType.kind !== "string" ||
              field.field.recordStatementId !== type || expected?.name !== field.fieldName ||
              expected.type.kind !== "string") return [];
          return provenRecordPublicStringReferences(statementIndex, field.value, field.valueSpan, expression);
        });
      };
      const rootScalarSiteForStatementIndex = (statementIndex: number) => {
        const id = stableStatementIdByIndex.get(statementIndex);
        return (id ? moduleSemanticCompilation.rootScalarExpressionsByStatementId.get(id) : undefined)
          ?? moduleSemanticCompilation.rootNonDeclarationScalarExpressionsByStatementIndex?.get(statementIndex);
      };
      const rootScalarSitesForStatementIndex=(statementIndex:number)=>[
        ...[rootScalarSiteForStatementIndex(statementIndex)].filter((site):site is NonNullable<typeof site>=>!!site),
        ...moduleSemanticCompilation.rootCarryInitializerScalarExpressionsByStatementIndex?.get(statementIndex)??[]
      ];
      const authoredScalarReferences = (statementIndex: number) => {
        if (!options.stagedRootScalarReferenceRoles) return [];
        const id = stableStatementIdByIndex.get(statementIndex);
        const sites = rootScalarSitesForStatementIndex(statementIndex);
        const drawableReferences = id ? moduleSemanticCompilation.rootElementScalarExpressionsByStatementId.get(id)
          ?.flatMap(entry => entry.expression.references) : undefined;
        return [...sites.flatMap(site=>site.expression.references), ...drawableReferences ?? [], ...mappedScalarReferencesByStatementIndex.get(statementIndex) ?? [],
          ...(id ? [...authoredRecordArgumentReferences(statementIndex, id), ...authoredRecordDefaultReferences(statementIndex)] : [])]
          .filter(ref => (ref.authoredMember || ref.optionalGeometryMatch) && (ref.resolution === "resolved" || ref.blockedAuthoredMember));
      };
      const additionalBindingResolver: SourceNamespaceBindingResolver = (name, statementIndex, scopeId) => {
        const alias = iterationRecordAliasBindingResolver(name, statementIndex, scopeId);
        if (alias) return alias;
        const reference = authoredScalarReferences(statementIndex).find(ref => ref.name === name);
        if (reference?.blockedAuthoredMember) return {
          kind: "blocked", declarationKind: "moduleInstance", ...reference.blockedAuthoredMember
        };
        const authored = reference?.target;
        if (authored?.kind === "deferredModuleScalarExport") {
          const instance = moduleSemanticCompilation.instancesByStatementId.get(authored.instanceStatementId);
          const definition = instance?.callee
            ? moduleRuntimeContext?.definitionFor(instance.callee.definitionIdentity)
              ?? moduleSemanticCompilation.definitionsByStatementId.get(instance.callee.definitionStatementId)
            : undefined;
          const exported = definition?.exports.find(entry => entry.kind === "scalar" &&
            entry.name === authored.exportName && entry.exportedStatementId === authored.exportedStatementId);
          const bindingId = instance && definition && exported?.kind==="scalar" ? moduleScalarExportBindingIdentityFor(
            moduleRuntimeContext?.runtimePathForInstance([], instance) ?? [instance.statementId],definition,exported
          )?.bindingId : null;
          const seed = bindingId ? seedById.get(bindingId) : undefined;
          return bindingId && seed ? { kind: "resolved", bindingId, authoredMemberBindingName: seed.name } : {
            kind: "blocked", reason: "incompatible", declarationKind: "moduleInstance", statementId: authored.instanceStatementId
          };
        }
        const input = numericConstructionInputs?.resolver(
          name, statementIndex, sourceLexicalNamespace.scopeIndex.scopeOfStatement.get(statementIndex) ?? sourceLexicalNamespace.scopeIndex.rootScopeId
        );
        if (input) return input;
        const carryBinding = immutableCarryCompilation?.resolver(
          name,
          statementIndex,
          sourceLexicalNamespace.scopeIndex.scopeOfStatement.get(statementIndex) ?? sourceLexicalNamespace.scopeIndex.rootScopeId
        );
        if (carryBinding) return carryBinding;
        if (options.stagedRootScalarReferenceRoles && geometryArrayModuleOwnerIndexOf(parsed.statements, statementIndex) === null) {
          const explicit = parseDslAuthoredGeometryOperandReference(name);
          const member = explicit?.postfix?.length === 1 ? explicit.postfix[0] : undefined;
          if (explicit && member?.kind === "member" && !member.optional) {
            // Catalog consumers such as text-template holes do not emit a
            // separate Module scalar site. Use the exact lexical receiver and
            // the same materialized public binding, never a legacy path guess.
            const target = resolveSourceLexicalPath(sourceLexicalNamespace, statementIndex, explicit.path, { authoredRolePath: true });
            if (target.kind === "resolved" && target.declaration.kind === "moduleInstance" &&
                geometryArrayModuleOwnerIndexOf(parsed.statements, target.declaration.statementIndex) === null) {
              const resolved = moduleExportOfInstance(target.declaration.statementId, member.name);
              const bindingId = resolved?.exported?.kind === "scalar" ? moduleScalarExportBindingIdentityFor(
                moduleRuntimeContext?.runtimePathForInstance([], resolved.instance) ?? [resolved.instance.statementId],resolved.definition,resolved.exported
              )?.bindingId : null;
              const seed = bindingId ? seedById.get(bindingId) : undefined;
              return bindingId && seed ? { kind: "resolved", bindingId, authoredMemberBindingName: seed.name } : {
                kind: "blocked", reason: "incompatible", declarationKind: "moduleInstance", statementId: target.declaration.statementId
              };
            }
          }
        }
        const parsedSource = parseDslSourceReference(name);
        const path = parsedSource.kind === "valid" ? parsedSource.reference.path : parseDslReferenceToken(name);
        const property = parsedSource.kind === "valid" ? parsedSource.reference.property : null;
        if (path.segments.length !== 2) return null;
        const instanceLookup = resolveSourceLexicalPath(sourceLexicalNamespace, statementIndex, { ...path, segments: path.segments.slice(0, 1) });
        if (instanceLookup.kind === "forward" || instanceLookup.kind === "ambiguous") {
          return instanceLookup.declarations.every((declaration) => declaration.kind === "moduleInstance")
            ? {
                kind: "blocked",
                reason: instanceLookup.kind,
                declarationKind: "moduleInstance",
                ...(instanceLookup.declarations[0] ? { statementId: instanceLookup.declarations[0].statementId } : {})
              }
            : null;
        }
        if (instanceLookup.kind !== "resolved" || instanceLookup.declaration.kind !== "moduleInstance") return null;
        const resolved = qualifiedModuleExportFor(statementIndex, path);
        if (property !== null) {
          const exportedRecord = resolved?.exported;
          const field = exportedRecord?.kind === "record"
            ? exportedRecord.definition.fields.find((candidate) => candidate.name === property)
            : undefined;
          if (!resolved || resolved.exported?.kind !== "record" || !field) {
            return {
              kind: "blocked",
              reason: "incompatible",
              declarationKind: "moduleInstance",
              statementId: instanceLookup.declaration.statementId
            };
          }
          const bindingId = moduleRecordExportFieldBindingIdFor({
            moduleSemanticAnalysis: moduleSemanticCompilation,
            sourceNamespace: sourceLexicalNamespace,
            instanceStatementId: resolved.instance.statementId,
            instanceIdentity: resolved.instance.identity,
            exportName: path.segments[1],
            exportedStatementId: resolved.exported.exportedStatementId,
            field: field.identity,
            moduleRuntimeContext
          });
          return bindingId && seedById.has(bindingId) ? { kind: "resolved", bindingId } : {
            kind: "blocked",
            reason: "incompatible",
            declarationKind: "moduleInstance",
            statementId: resolved.instance.statementId
          };
        }
        const exported = resolved?.exported;
        if (!resolved || !exported || exported.kind !== "scalar") {
          const definingStatements = resolved
            ? moduleRuntimeContext?.documentFor(
                resolved.definition.documentId ?? resolved.instance.callee?.definitionIdentity?.documentId
              )?.statements ?? parsed.statements
            : [];
          const privateMember = !resolved?.definition.exports.some((entry) => entry.name === path.segments[1]) && (
            resolved?.definition.localScalars.some((local) => local.name === path.segments[1]) ||
            (resolved
              ? definingStatements.some((candidate) =>
                  candidate.name === path.segments[1] && candidate.enclosing?.statementIndex === resolved.definition.statementIndex
                )
              : false)
          );
          return {
            kind: "blocked",
            reason: privateMember ? "private" : "incompatible",
            declarationKind: "moduleInstance",
            statementId: instanceLookup.declaration.statementId
          };
        }
        if (options.stagedRootScalarReferenceRoles) return {
          kind: "blocked", reason: "incompatible", declarationKind: "moduleInstance", statementId: resolved.instance.statementId
        };
        const instancePath = moduleRuntimeContext
          ? moduleRuntimeContext.runtimePathForInstance([], resolved.instance)
          : [resolved.instance.statementId];
        const bindingId = moduleScalarExportBindingIdentityFor(instancePath,resolved.definition,exported)?.bindingId;
        return bindingId&&seedById.has(bindingId) ? { kind: "resolved", bindingId } : {
          kind: "blocked",
          reason: "incompatible",
          declarationKind: "moduleInstance",
          statementId: resolved.instance.statementId
        };
      };
      moduleGeometryPropertyResolver = ({ statementIndex, node }: {
        statementIndex: number;
        node: Extract<import("../scalars/expressionAst").ScalarExpressionAst, { kind: "geometryProperty" }>;
      }) => {
        const statementId = stableStatementIdByIndex.get(statementIndex);
        const sites = [
          ...rootScalarSitesForStatementIndex(statementIndex),
          ...(statementId ? moduleSemanticCompilation.rootElementScalarExpressionsByStatementId.get(statementId) ?? [] : [])
        ];
        const candidates = sites.flatMap((site) => site.expression.geometryProperties
          .filter((candidate) => candidate.geometryName === node.elementName && candidate.property === node.property)
          .map((candidate) => ({ site, property: candidate })));
        // Carry initializer AST spans are statement-relative. Their exact
        // clause must win over unrelated drawing or sibling carry sites;
        // never guess a carry from a same-spelled receiver.
        const carrySites=new Set(moduleSemanticCompilation.rootCarryInitializerScalarExpressionsByStatementIndex?.get(statementIndex)??[]);
        const isCarryNode=[...carrySites].some(site=>site.span.start<=node.span.start&&site.span.end>=node.span.end);
        const carryMatches=candidates.filter(({site,property})=>carrySites.has(site)&&
          property.span.start===node.span.start&&property.span.end===node.span.end);
        const ordinary=candidates.filter(({site})=>!carrySites.has(site));
        const matched = isCarryNode ? carryMatches.length===1?carryMatches[0]:undefined :
          ordinary.find(({ site, property }) =>
            property.span.start === node.span.start || property.span.start - site.span.start === node.span.start
          ) ?? (ordinary.length === 1 ? ordinary[0] : undefined);
        const property = matched?.property;
        const target = property?.target;
        if (!property?.type || !target) return null;
        if (node.authoredCollectionMember && target.kind === "geometryCollectionIndexProperty" &&
            property.resolution === "resolved" && node.occurrenceIndex &&
            (property.span.start === node.span.start && property.span.end === node.span.end ||
              matched && property.span.start - matched.site.span.start === node.span.start &&
                property.span.end - matched.site.span.start === node.span.end)) {
          // The semantic expression already proved the public instance member.
          // Keep that collection identity and let the scalar checker lower the
          // real authored index in its binding scope.
          return {
            kind: "geometryCollectionIndex",
            target: {
              kind: "geometryCollectionIndex",
              statementId: target.collectionValueId,
              statementIndex: target.targetSourceOrder,
              geometryType: target.elementInterfaceType === "point" ? "point" : "path",
              collectionValueId: target.collectionValueId,
              collectionLength: target.collectionLength,
              targetSourceOrder: target.targetSourceOrder,
              index: null,
              ...(target.stagePath ? { stagePath: target.stagePath } : {})
            },
            targetSourceOrder: target.targetSourceOrder,
            declaredMemberGeometryType: target.elementInterfaceType,
            property: target.property,
            ...(target.pointKey ? { pointKey: target.pointKey } : {}),
            type: property.type
          };
        }
        if (
          target.kind === "recordField" &&
          (target.record.kind === "deferredModuleRecordExport" || target.record.kind === "recordValue") &&
          target.property === "length" &&
          isDslArrayValueType(target.valueType)
        ) {
          const fieldContents = rootRecordFieldContentsForTarget(target);
          if (!fieldContents) return null;
          return {
            kind: "collection" as const,
            collectionValueId: fieldContents.collectionValueId,
            collectionLength: null,
            targetSourceOrder: fieldContents.targetSourceOrder,
            type: { kind: "number" as const }
          };
        }
        if (target.kind === "geometryCarry") {
          return {
            kind: "geometryCarry",
            bindingId: target.bindingId,
            property: target.property,
            ...(target.pointKey ? { pointKey: target.pointKey } : {}),
            targetSourceOrder: target.statementIndex,
            type: property.type
          };
        }
        if (target.kind === "recordField" && target.property && target.record.kind === "recordValue") {
          const rootRecord = moduleSemanticCompilation.rootRecordValuesByStatementId.get(target.record.statementId);
          let fields = rootRecord?.fields ?? [];
          let fieldExpression: import("./moduleSemanticTypes").ModuleRecordFieldValueExpressionSemantic | null = null;
          for (const fieldIdentity of target.fieldPath ?? [target.field]) {
            const field = fields.find((candidate) => candidate.field.fieldIndex === fieldIdentity.fieldIndex);
            fieldExpression = field?.valueExpression ?? null;
            if (!fieldExpression || fieldIdentity === (target.fieldPath ?? [target.field]).at(-1)) break;
            if (fieldExpression.kind !== "record" || fieldExpression.expression?.kind !== "constructor") {
              fieldExpression = null;
              break;
            }
            fields = fieldExpression.expression.constructor.fields;
          }
          const geometry = fieldExpression?.kind === "geometry" ? fieldExpression.expression : null;
          const collectionValue = fieldExpression?.kind === "collection" && fieldExpression.value && typeof fieldExpression.value === "object" && "kind" in fieldExpression.value && fieldExpression.value.kind === "literal"
            ? fieldExpression.value as Extract<DslArraySemanticValue<unknown>, { kind: "literal" }>
            : null;
          const collectionMember = collectionValue && target.collectionIndex !== undefined
            ? collectionValue.members[target.collectionIndex]
            : null;
          const collectionTarget = collectionMember && collectionMember.target && typeof collectionMember.target === "object" && "kind" in collectionMember.target
            ? collectionMember.target
            : null;
          const unwrapped = geometry?.kind === "reference" && geometry.reference.target
            ? unwrapModuleGeometrySourceTarget(geometry.reference.target)
            : collectionTarget && ["sourceGeometry", "geometryValue", "parameter", "forGroupOccurrence", "collectionIndex", "geometryValueForBinder", "deferredModuleExport"].includes(String(collectionTarget.kind))
              ? unwrapModuleGeometrySourceTarget(collectionTarget as ModuleGeometrySourceTarget)
              : null;
          if (unwrapped?.target.kind === "sourceGeometry") {
            const elementId = compiled.elementIdsByStatementIndex?.get(unwrapped.target.statementIndex);
            return elementId
              ? { elementId, property: target.property, targetSourceOrder: unwrapped.target.statementIndex, type: property.type }
              : null;
          }
          if (unwrapped?.target.kind === "geometryValue") {
            return {
              kind: "geometryValue",
              occurrence: { sourceStatementId: unwrapped.target.statementId, instancePath: [] },
              property: target.property,
              ...(unwrapped.pointKey ? { pointKey: unwrapped.pointKey } : {}),
              ...(unwrapped.target.stagePath ? { stagePath: unwrapped.target.stagePath } : {}),
              targetSourceOrder: unwrapped.target.statementIndex,
              type: property.type
            };
          }
          if (geometry && geometry.kind !== "reference") {
            return {
              kind: "geometryValue",
              occurrence: geometryValueOccurrenceForRecordField(
                target.record,
                target.fieldPath ?? [target.field],
                []
              ),
              property: target.property,
              targetSourceOrder: target.record.statementIndex,
              type: property.type
            };
          }
          return property.authoredRecordGeometry&&isDslGeometryValueType(target.valueType)
            ? {kind:"pendingAuthoredModuleProperty" as const,property:target.property,type:property.type,targetSourceOrder:target.record.statementIndex}
            : null;
        }
        if(target.kind==="recordField"&&target.property&&target.record.kind==="recordCollectionIndex"&&property.authoredRecordGeometry&&isDslGeometryValueType(target.valueType)){
          return {kind:"pendingAuthoredModuleProperty" as const,property:target.property,type:property.type,targetSourceOrder:target.record.targetSourceOrder};
        }
        if (target.kind === "collectionValueLength" || target.kind === "collectionParameterLength" || target.kind === "deferredModuleCollectionExportLength") {
          return {
            kind: "collection" as const,
            collectionValueId: target.kind === "collectionValueLength"
              ? target.valueId
              : target.kind === "collectionParameterLength"
                ? `${target.definitionStatementId}:parameter:${target.parameterIndex}`
                : JSON.stringify([target.instanceStatementId, target.exportName]),
            collectionLength: target.kind === "collectionValueLength" ? target.length : null,
            targetSourceOrder: target.kind === "collectionValueLength"
              ? target.statementIndex
              : target.kind === "deferredModuleCollectionExportLength"
                ? target.instanceStatementIndex
                : -1,
            type: { kind: "number" as const }
          };
        }
        if (target.kind === "sourceGeometryProperty") {
          const elementId = compiled.elementIdsByStatementIndex?.get(target.statementIndex);
          if (!elementId) return null;
          const elementsById = new Map(compiled.elements.map((element) => [element.id, element] as const));
          const alias = geometryAliasForSourceElement(
            elementId,
            target.category === "point" ? "point" : "line",
            target.pointKey
          );
          const lowered = alias ? propertyForAlias(alias, target.property, elementsById) : undefined;
          if (!lowered || lowered.kind !== "runtime") return null;
          return {
            elementId: lowered.elementId,
            property: lowered.property,
            ...(target.stagePath ? { stagePath: target.stagePath } : {}),
            targetSourceOrder: target.statementIndex,
            type: property.type
          };
        }
        if (target.kind === "geometryValueProperty") {
          return {
            kind: "geometryValue",
            occurrence: {
              sourceStatementId: target.statementId,
              instancePath: []
            },
            property: target.property,
            ...(target.pointKey ? { pointKey: target.pointKey } : {}),
            ...(target.stagePath ? { stagePath: target.stagePath } : {}),
            targetSourceOrder: target.statementIndex,
            type: property.type
          };
        }
        if (target.kind === "forGroupOccurrenceProperty") {
          const templateElementId = compiled.elementIdsByStatementIndex?.get(target.statementIndex);
          if (!templateElementId) return null;
          return {
            kind: "forGroupOccurrence",
            templateElementId,
            property: target.property,
            targetSourceOrder: target.statementIndex,
            index: loweredOccurrenceIndexFor(target.index, statementIndex),
            ...(target.pointKey ? { pointKey: target.pointKey } : {}),
            ...(target.stagePath ? { stagePath: target.stagePath } : {}),
            type: property.type
          };
        }
        if (target.kind !== "deferredModuleExportProperty") return null;
        const resolvedModuleProperty = compiled.moduleGeometryRuntime?.resolvePropertyTarget(
          target,
          [],
          new Map(compiled.elements.map((element) => [element.id, element] as const))
        );
        if (resolvedModuleProperty?.kind === "value") {
          return {
            kind: "geometryValue",
            occurrence: resolvedModuleProperty.occurrence,
            property: resolvedModuleProperty.property,
            ...(resolvedModuleProperty.pointKey ? { pointKey: resolvedModuleProperty.pointKey } : {}),
            ...(resolvedModuleProperty.stagePath ? { stagePath: resolvedModuleProperty.stagePath } : {}),
            targetSourceOrder: resolvedModuleProperty.targetSourceOrder ?? target.instanceStatementIndex,
            type: property.type
          };
        }
        if (resolvedModuleProperty?.kind === "runtime") {
          return {
            elementId: resolvedModuleProperty.elementId,
            property: resolvedModuleProperty.property,
            ...(resolvedModuleProperty.stagePath ? { stagePath: resolvedModuleProperty.stagePath } : {}),
            targetSourceOrder: resolvedModuleProperty.targetSourceOrder ?? target.instanceStatementIndex,
            type: property.type
          };
        }
        return {
          elementId: target.instanceStatementId,
          property: target.property,
          ...(target.stagePath ? { stagePath: target.stagePath } : {}),
          targetSourceOrder: target.instanceStatementIndex,
          type: property.type
        };
      };
      scalarAnalysisCompilation = analyzeTypedDeclarations({
        statements: parsed.statements,
        stableStatementIdByIndex,
        reconciledContainers: {
          elementIdByStatementIndex: compiled.elementIdsByStatementIndex ?? new Map(),
          elements: compiled.elements
        },
        spans,
        includeStatement,
        sourceNamespace: sourceLexicalNamespace,
        stagedRootScalarReferenceRoles: options.stagedRootScalarReferenceRoles,
        additionalOptionalCollectionMatchResolver: input => {
          const reference = rootGeometryMatchReferenceFor(input.statementIndex, input.node.span);
          if (reference && isDslOptionalValueType(reference.valueType)) return {
            kind:"resolvedOptionalGeometryMatch" as const,type:reference.valueType,target:rootGeometryMatchTarget(reference,input.statementIndex)
          };
          return rootOptionalCollectionMatchResolver?.(input) ?? null;
        },
        authoredScalarMembers: options.stagedRootScalarReferenceRoles ? (statementIndex) =>
          new Map(authoredScalarReferences(statementIndex).map(ref => [ref.span.start, ref])) : undefined,
        authoredPublicScalarSourceName: options.stagedRootScalarReferenceRoles ? (statementIndex, span) => {
          const reference = authoredScalarReferences(statementIndex).find(row => row.span.start === span.start && row.span.end === span.end &&
            row.authoredMember && row.resolution === "resolved" && row.target?.kind === "deferredModuleScalarExport");
          return reference?.target?.kind === "deferredModuleScalarExport" ? reference.target.exportName : undefined;
        } : undefined,
        authoredStaticNames: options.stagedRootScalarReferenceRoles ? (statementIndex) => {
          return rootScalarSitesForStatementIndex(statementIndex).flatMap(site=>site.expression.staticNames??[]);
        } : undefined,
        authoredPublicCollections: options.stagedRootScalarReferenceRoles ? (statementIndex) => {
          const sites = rootScalarSitesForStatementIndex(statementIndex);
          return new Map(sites.flatMap(site=>site.expression.references).flatMap(ref => ref.target?.kind === "deferredModuleCollectionExport" &&
            ref.resolution === "resolved" && ref.authoredCollectionIndexSpan
            ? [[ref.authoredCollectionIndexSpan.start, ref.authoredCollectionIndexSpan.end] as const] : []) ?? []);
        } : undefined,
        authoredOrdinaryMembers: options.stagedRootScalarReferenceRoles ? (statementIndex) => {
          const id = stableStatementIdByIndex.get(statementIndex);
          const sites = rootScalarSitesForStatementIndex(statementIndex);
          const value = id ? moduleSemanticCompilation.rootRecordValuesByStatementId.get(id) : undefined;
          const reads = [
            ...sites.flatMap(site=>site.expression.geometryProperties),
            ...value?.fieldExpressions.flatMap(field => field.expression?.geometryProperties ?? []) ?? []
          ];
          return new Map(reads.filter(read => read.authoredOrdinaryMember || read.authoredRecordGeometry ||
              (read.target?.kind === "geometryValueForBinder" && read.target.matchSource))
            .map(read => [read.span.start, { authoredRecordGeometry: read.authoredRecordGeometry,
              ...(!moduleRuntimeContext && id && read.resolution === "resolved" && read.authoredOrdinaryMember &&
                read.target?.kind === "recordField" && read.target.record.kind === "recordValue" && !read.target.record.identity &&
                read.target.type && read.target.type.kind !== "optional" &&
                /^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*$/.test(read.property) &&
                sourceLexicalNamespace.recordSemanticAnalysis?.definitionsByStatementId.get(read.target.field.recordStatementId)?.fields[read.target.field.fieldIndex] &&
                !read.target.property && read.target.collectionIndex === undefined && !read.target.collectionFieldPath &&
                sourceLexicalNamespace.recordSemanticAnalysis?.valuesByStatementId.get(read.target.record.statementId)?.constructor &&
                sourceLexicalNamespace.recordSemanticAnalysis?.valuesByStatementId.get(read.target.record.statementId)?.name === read.geometryName
                ? { recordFieldSource: { statementId: id, statementIndex, read } } : {}),
              ...(read.target?.kind === "geometryValueForBinder" && read.target.matchSource ? {authoredGeometryBinder:true as const} : {}), span: read.span, elementName: read.geometryName, elementNameSpan: read.elementNameSpan,
              property: read.property, propertySpan: read.propertySpan }]));
        } : undefined,
        pendingAuthoredModuleProperties: options.stagedRootScalarReferenceRoles ? (statementIndex) => {
          const id = stableStatementIdByIndex.get(statementIndex);
          const sites = [...rootScalarSitesForStatementIndex(statementIndex),
            ...(id?moduleSemanticCompilation.rootElementScalarExpressionsByStatementId.get(id)??[]:[])];
          // The exact public member can be proven before other operands in
          // this expression acquire their document-construction bindings.
          return new Map(sites.flatMap(site => site.expression.geometryProperties.flatMap(read =>
            read.resolution === "deferred" && read.authoredModuleMember && read.type && read.target?.kind === "deferredModuleExportProperty"
              ? [[read.span.start, { kind: "pendingAuthoredModuleProperty" as const, property: read.property,
                  type: read.type, targetSourceOrder: read.target.instanceStatementIndex }]]
              : []
          )));
        } : undefined,
        guardedInitializerMembers: options.stagedRootScalarReferenceRoles ? (statementIndex) => {
          const id = stableStatementIdByIndex.get(statementIndex);
          const site = id ? moduleSemanticCompilation.rootScalarExpressionsByStatementId.get(id) : undefined;
          return site?.expression.type ? new Map(site.expression.optionalMembers?.flatMap(member =>
            member.authoredOperator && member.target && member.memberType &&
              (member.resolution === "resolved" || member.resolution === "deferred")
              ? [[member.span.start, { receiverType: member.receiverType, memberType: member.memberType, target: null, pendingRuntimeTarget: true as const }]]
              : []
          ) ?? []) : undefined;
        } : undefined,
        additionalBindings: [
          ...rootValueForBodyBindingSeeds,
          ...rootValueForRangeBoundSeeds,
          ...iterationRecordFieldBindingSeeds,
          ...rootImmutableCarryBindings,
          ...(numericConstructionInputs?.bindings ?? []),
          ...geometryCarryControllerBindings,
          ...usableExportBindingSeeds
        ],
        additionalBindingResolver,
        additionalInitializers: [
          ...rootValueForBodyInitializers,
          ...rootValueForRangeInitializers,
          ...rootImmutableCarryInitializers,
          ...(numericConstructionInputs?.initializers ?? []),
          ...geometryCarryControllerInitializers
        ],
        nonProgramBindingIds: unavailableDuringScalarAnalysis,
        additionalCollectionIndexResolver: (request) => {
          if (!request.node.authoredMember) return rootCollectionIndexResolver?.(request) ?? null;
          const id = stableStatementIdByIndex.get(request.statementIndex);
          const site = id ? moduleSemanticCompilation.rootScalarExpressionsByStatementId.get(id) : undefined;
          const proof = site?.expression.references.find(reference => reference.nameSpan.start === request.node.nameSpan.start &&
            reference.nameSpan.end === request.node.nameSpan.end && reference.name === request.node.name &&
            reference.target?.kind === "deferredModuleCollectionExport" && reference.resolution === "resolved");
          if (!proof?.collectionValueId || !proof.collectionElementType) return null;
          return {
            kind: "resolvedCollectionIndex" as const,
            collectionValueId: proof.collectionValueId,
            collectionLength: proof.collectionLength ?? null,
            targetSourceOrder: proof.targetSourceOrder ?? -1,
            type: proof.collectionElementType
          };
        },
        additionalRecordFieldCollectionIndexResolver: rootRecordFieldCollectionIndexResolver,
        additionalRecordValueResolver: (value) => {
          const reference = value.reference;
          if (!reference || value.typeIdentity === null) return null;
          const expression = moduleSemanticCompilation.rootRecordValuesByStatementId.get(value.statementId)?.valueExpression;
          const target = expression?.kind === "reference" ? expression.reference.target : null;
          const resolved = options.stagedRootScalarReferenceRoles
            ? (() => {
                if (target?.kind !== "deferredModuleRecordExport") return null;
                const instance = moduleSemanticCompilation.instancesByStatementId.get(target.instanceStatementId);
                const definition = instance?.callee
                  ? moduleRuntimeContext?.definitionFor(instance.callee.definitionIdentity)
                    ?? moduleSemanticCompilation.definitionsByStatementId.get(instance.callee.definitionStatementId)
                  : undefined;
                const exported = definition?.exports.find(entry => entry.kind === "record" &&
                  entry.name === target.exportName && entry.exportedStatementId === target.exportedStatementId);
                return instance && exported ? { instance, exported } : null;
              })()
            : qualifiedModuleExportFor(value.statementIndex, parseDslReferenceToken(reference.name));
          if (!resolved || resolved.exported?.kind !== "record" || resolved.exported.typeIdentity !== value.typeIdentity) return null;
          const fieldBindingIdsByFieldIndex = new Map<number, BindingId>();
          for (const field of readableRecordFields(resolved.exported.definition)) {
            const bindingId = moduleRecordExportFieldBindingIdFor({
              moduleSemanticAnalysis: moduleSemanticCompilation,
              sourceNamespace: sourceLexicalNamespace,
              instanceStatementId: resolved.instance.statementId,
              instanceIdentity: resolved.instance.identity,
              exportName: resolved.exported.name,
              exportedStatementId: resolved.exported.exportedStatementId,
              field: field.identity,
              moduleRuntimeContext
            });
            if (!bindingId || !seedById.has(bindingId)) return null;
            fieldBindingIdsByFieldIndex.set(field.fieldIndex, bindingId);
          }
          return {
            typeIdentity: resolved.exported.typeIdentity,
            fieldBindingIdsByFieldIndex
          };
        },
        additionalRecordPropertyResolver: ({ statementIndex, node }) => {
          const constructionInput = numericConstructionInputs?.initializerPropertyResolver({ statementIndex, node });
          if (constructionInput) return constructionInput;
          const iterationResolution = iterationRecordPropertyResolver?.({ statementIndex, node });
          if (iterationResolution) return iterationResolution;
          const carryResolution = immutableCarryCompilation?.recordPropertyResolver?.({ statementIndex, node });
          if (carryResolution) return carryResolution;
          const selectedRecordLookup = resolveSourceLexicalDeclaration(sourceLexicalNamespace, statementIndex, node.elementName);
          const selectedRecord = selectedRecordLookup.kind === "resolved" && selectedRecordLookup.declaration.kind === "recordValue"
            ? moduleSemanticCompilation.rootRecordValuesByStatementId.get(selectedRecordLookup.declaration.statementId)
            : undefined;
          const selectedCollectionIndex = selectedRecord?.valueExpression?.kind === "collectionIndex"
            ? selectedRecord.valueExpression.reference.target
            : null;
          const selectedIndex = selectedCollectionIndex?.kind === "recordCollectionIndex" &&
            selectedCollectionIndex.index.ast.kind === "numberLiteral"
            ? selectedCollectionIndex.index.ast.value
            : null;
          if (selectedCollectionIndex?.kind === "recordCollectionIndex" && selectedIndex !== null) {
            const definition = sourceLexicalNamespace.recordSemanticAnalysis?.definitionsByStatementId.get(selectedRecord!.value.typeIdentity ?? "");
            const field = definition?.fields.find((candidate) => candidate.name === node.property);
            const type = field ? scalarExpressionTypeOfDslValueType(field.type) : null;
            if (field && type) {
              return {
                resolution: {
                  kind: "resolvedCollectionIndex" as const,
                  collectionValueId: recordFieldCollectionValueIdFor(selectedCollectionIndex.collectionValueId, field.identity),
                  collectionLength: selectedCollectionIndex.collectionLength,
                  targetSourceOrder: selectedCollectionIndex.targetSourceOrder,
                  type
                },
                collectionIndex: selectedIndex
              };
            }
          }
          const statementId = stableStatementIdByIndex.get(statementIndex);
          const site = statementId
            ? moduleSemanticCompilation.rootScalarExpressionsByStatementId.get(statementId)
            : undefined;
          const recordValue = statementId
            ? moduleSemanticCompilation.rootRecordValuesByStatementId.get(statementId)
            : undefined;
          const recordCandidates = recordValue?.fieldExpressions.flatMap((field) =>
            field.expression?.geometryProperties.filter((candidate) => candidate.property === node.property) ?? []
          ) ?? [];
          const candidates = [
            ...(site?.expression.geometryProperties.filter((candidate) => candidate.property === node.property) ?? []),
            ...recordCandidates
          ];
          const property = candidates.find((candidate) => candidate.span.start === node.span.start) ?? (candidates.length === 1 ? candidates[0] : undefined);
          if (property?.target?.kind !== "recordField" || !property.type) return null;
          if (scalarExpressionTypeOfDslValueType(property.target.valueType) === null) return null;
          if (
            (property.target.record.kind === "deferredModuleRecordExport" || property.target.record.kind === "recordValue") &&
            property.target.collectionIndex !== undefined
          ) {
            // Index the array field's contents first, then project the selected
            // record member's scalar field through the existing runtime owner.
            const indexed = indexedRecordFieldPaths(property.target);
            const fieldContents = rootRecordFieldContentsForTarget(indexed
              ? { ...property.target, fieldPath: indexed.contents }
              : property.target);
            if (!fieldContents) return null;
            return {
              resolution: {
                kind: "resolvedCollectionIndex" as const,
                collectionValueId: indexed
                  ? recordFieldCollectionValueIdFor(fieldContents.collectionValueId, indexed.member.at(-1)!, indexed.member)
                  : fieldContents.collectionValueId,
                collectionLength: null,
                targetSourceOrder: fieldContents.targetSourceOrder,
                type: property.type
              },
              collectionIndex: property.target.collectionIndex
            };
          }
          if (property.target.record.kind === "recordValueForBinder") {
            const fieldPath = property.target.fieldPath ?? [property.target.field];
            const bindingId = moduleRecordCollectionBinderFieldIdForPath([], property.target.record.binderId, fieldPath);
            return {
              resolution: {
                kind: "resolvedType" as const,
                bindingId,
                type: property.type
              },
              dependency: { bindingId, name: `${node.elementName}.${node.property}`, span: node.span }
            };
          }
          if (property.target.record.kind === "recordValue") {
            const recordValue = sourceLexicalNamespace.recordSemanticAnalysis?.valuesByStatementId.get(property.target.record.statementId);
            const moduleRecordValue = moduleSemanticCompilation.rootRecordValuesByStatementId.get(property.target.record.statementId);
            const selectedCollectionIndex = moduleRecordValue?.valueExpression?.kind === "collectionIndex"
              ? moduleRecordValue.valueExpression.reference.target
              : null;
            if (selectedCollectionIndex?.kind === "recordCollectionIndex") {
              const fieldPath = property.target.fieldPath ?? [property.target.field];
              return {
                resolution: {
                  kind: "resolvedCollectionIndex" as const,
                  collectionValueId: recordFieldCollectionValueIdFor(
                    selectedCollectionIndex.collectionValueId,
                    property.target.field,
                    fieldPath
                  ),
                  collectionLength: selectedCollectionIndex.collectionLength,
                  targetSourceOrder: selectedCollectionIndex.targetSourceOrder,
                  type: property.type
                }
              };
            }
            if (recordValue?.valueExpression?.kind === "coalesce" || recordValue?.valueExpression?.kind === "match" && recordValue.valueExpression.optionalRecordMatch) {
              const fieldPath = property.target.fieldPath ?? [property.target.field];
              return {
                resolution: {
                  kind: "resolvedCollectionIndex" as const,
                  collectionValueId: recordFieldCollectionValueIdFor(
                    recordValueCollectionIdFor([], property.target.record.statementId),
                    property.target.field,
                    fieldPath
                  ),
                  collectionLength: 1,
                  targetSourceOrder: property.target.record.statementIndex,
                  type: property.type
                }
              };
            }
          }
          const recordFieldBindingIdForTarget = (target: ModuleScalarSourceTarget): BindingId | null => {
            if (target.kind !== "recordField") return null;
            if (target.record.kind === "recordValue") {
              const value = sourceLexicalNamespace.recordSemanticAnalysis?.valuesByStatementId.get(target.record.statementId);
              if (!value?.constructor && !value?.valueExpression) return null;
              const fieldPath = target.fieldPath ?? [target.field];
              return fieldPath.length > 1
                ? recordScalarBindingIdForPath(target.record.statementId, fieldPath)
                : recordScalarBindingIdFor(target.record.statementId, target.field);
            }
            if (target.record.kind === "recordCollectionIndex") {
              if (target.record.collectionTarget.kind === "deferredModuleCollectionExport") return null;
              const index = target.record.index.ast.kind === "numberLiteral" ? target.record.index.ast.value : null;
              const member = index !== null && Number.isInteger(index) && index >= 0
                ? target.record.members?.[index]
                : undefined;
              return member ? recordFieldBindingIdForTarget({ ...target, record: member }) : null;
            }
            if (target.record.kind === "deferredModuleRecordExport") {
              return moduleRecordExportFieldBindingIdFor({
                moduleSemanticAnalysis: moduleSemanticCompilation,
                sourceNamespace: sourceLexicalNamespace,
                instanceStatementId: target.record.instanceStatementId,
                instanceIdentity: target.record.instanceIdentity,
                exportName: target.record.exportName,
                exportedStatementId: target.record.exportedStatementId,
                field: target.field,
                fieldPath: target.fieldPath,
                moduleRuntimeContext
              }) ?? null;
            }
            return null;
          };
          const directBindingId = recordFieldBindingIdForTarget(property.target);
          if (property.target.record.kind === "deferredModuleRecordExport" && (!directBindingId || !seedById.has(directBindingId))) {
            const contents = rootRecordFieldContentsForTarget(property.target);
            if (!contents) return null;
            const fieldPath = property.target.fieldPath ?? [property.target.field];
            const instance = moduleRuntimeContext?.instanceFor(property.target.record.instanceIdentity)
              ?? moduleSemanticCompilation.instancesByStatementId.get(property.target.record.instanceStatementId);
            if (!instance) return null;
            const path = moduleRuntimeContext ? moduleRuntimeContext.runtimePathForInstance([], instance) : [instance.statementId];
            return {
              resolution: { kind: "resolvedCollectionIndex" as const,
                collectionValueId: recordFieldCollectionValueIdFor(recordValueCollectionIdFor(path, property.target.record.exportedStatementId), property.target.field, fieldPath),
                collectionLength: 1, targetSourceOrder: contents.targetSourceOrder, type: property.type },
              collectionIndex: 0
            };
          }
          if (
            !directBindingId &&
            property.target.record.kind === "recordCollectionIndex" &&
            node.occurrenceIndex
          ) {
            const fieldPath = property.target.fieldPath ?? [property.target.field];
            const encoded = fieldPath.length === 1
              ? [property.target.record.collectionValueId, fieldPath[0]!.recordStatementId, fieldPath[0]!.fieldIndex]
              : [property.target.record.collectionValueId, "path", fieldPath.map((field) => [field.recordStatementId, field.fieldIndex])];
            return {
              resolution: {
                kind: "resolvedCollectionIndex" as const,
                collectionValueId: `record-field-collection:${JSON.stringify(encoded)}`,
                collectionLength: property.target.record.collectionLength,
                targetSourceOrder: property.target.record.targetSourceOrder,
                type: property.type
              }
            };
          }
          if (!directBindingId && property.target.record.kind === "recordValue") return null;
          const lookup = directBindingId
            ? { kind: "resolved" as const, bindingId: directBindingId }
            : additionalBindingResolver(`${node.elementName}.${node.property}`, statementIndex, sourceLexicalNamespace.scopeIndex.scopeOfStatement.get(statementIndex) ?? sourceLexicalNamespace.scopeIndex.rootScopeId);
          if (lookup?.kind !== "resolved") return null;
          return {
            resolution: {
              kind: "resolvedType" as const,
              bindingId: lookup.bindingId,
              type: property.type
            },
            dependency: { bindingId: lookup.bindingId, name: `${node.elementName}.${node.property}`, span: node.span }
          };
        },
        additionalGeometryPropertyResolver: (input) => {
          const id = stableStatementIdByIndex.get(input.statementIndex);
          const site = id ? moduleSemanticCompilation.rootScalarExpressionsByStatementId.get(id) : undefined;
          const row = site?.expression.geometryProperties.find(property => property.span.start===input.node.span.start&&property.span.end===input.node.span.end);
          const bound = row?.target?.kind === "geometryValueForBinder" ? row.target : undefined;
          if (bound?.matchSource && row?.type) {
            const target = rootGeometryMatchTarget(bound.matchSource,input.statementIndex);
            if (target?.kind === "geometryValue") return {kind:"geometryValue",occurrence:target.occurrence,
              property:bound.property,type:row.type,targetSourceOrder:-1,...(bound.pointKey?{pointKey:bound.pointKey}:{})};
            if (target && (target.kind === undefined || target.kind === "drawable")) return {kind:"drawable",elementId:target.statementId,
              property:bound.property,type:row.type,targetSourceOrder:target.statementIndex};
            // A lexical match binding must not fall back to a same-name root declaration.
            return null;
          }
          const constructionInput = numericConstructionInputs?.occurrenceProperty(input);
          if (constructionInput) return constructionInput;
          if (!options.stagedRootScalarReferenceRoles) return moduleGeometryPropertyResolver?.(input) ??
            rootGeometryValuePropertyResolver?.({ ...input, provisionalQualifiedPoint: true }) ?? null;
          const local = immutableCarryCompilation?.collectionLengthPropertyResolver?.(input) ??
            rootGeometryValuePropertyResolver?.({ ...input, provisionalQualifiedPoint: true });
          // The authored proof belongs to the immutable geometry receiver.
          // A backing endpoint is not a different authored selector.
          return local?.kind === "geometryValue" ? local : moduleGeometryPropertyResolver?.(input) ?? local ?? null;
        },
        additionalGeometryResolver: (input) => {
          const { statementIndex, node, expectedGeometryType } = input;
          const carrySites=new Set(moduleSemanticCompilation.rootCarryInitializerScalarExpressionsByStatementIndex?.get(statementIndex)??[]);
          const isCarryNode=[...carrySites].some(site=>site.span.start<=node.span.start&&site.span.end>=node.span.end);
          const candidates=rootScalarSitesForStatementIndex(statementIndex).flatMap(site=>site.expression.geometryBuiltinArguments
            .filter(candidate=>candidate.span.start===node.span.start&&candidate.expectedGeometryType===expectedGeometryType&&
              (isCarryNode?carrySites.has(site)&&candidate.span.end===node.span.end:!carrySites.has(site))));
          const occurrence=candidates.length===1?candidates[0]:undefined;
          const target = occurrence?.reference.target;
          if (!occurrence || !target || (occurrence.reference.resolution !== "resolved" && occurrence.reference.resolution !== "deferred")) {
            return node.kind === "geometryProperty" && node.occurrenceIndex
              ? rootGeometryBuiltinResolver?.(input)
              : undefined;
          }
          const unwrapped = unwrapModuleGeometrySourceTarget(target);
          const pointKey = unwrapped.pointKey;
          if (unwrapped.target.kind === "geometryValueForBinder" && unwrapped.target.matchSource) {
            const source = rootGeometryMatchTarget(unwrapped.target.matchSource,statementIndex);
            return source ? {...source,geometryType:expectedGeometryType,...(pointKey?{pointKey}:{})} : undefined;
          }
          if (unwrapped.target.kind === "geometryCarry") {
            return {
              kind: "geometryCarry" as const,
              bindingId: unwrapped.target.bindingId,
              statementId: unwrapped.target.statementId,
              statementIndex: unwrapped.target.statementIndex,
              geometryType: expectedGeometryType,
              ...(pointKey ? { pointKey } : {})
            };
          }
          if (unwrapped.target.kind === "parameter") {
            return {
              statementId: unwrapped.target.definitionStatementId,
              statementIndex: -1,
              geometryType: expectedGeometryType,
              ...(pointKey ? { pointKey } : {})
            };
          }
          if (unwrapped.target.kind === "sourceGeometry") {
            return {
              statementId: unwrapped.target.statementId,
              statementIndex: unwrapped.target.statementIndex,
              geometryType: expectedGeometryType,
              ...(pointKey ? { pointKey } : {})
            };
          }
          if (unwrapped.target.kind === "geometryValue") {
            return {
              kind: "geometryValue",
              occurrence: { sourceStatementId: unwrapped.target.statementId, instancePath: [] },
              statementId: unwrapped.target.statementId,
              statementIndex: unwrapped.target.statementIndex,
              geometryType: expectedGeometryType,
              ...(pointKey ? { pointKey } : {})
            };
          }
          if (unwrapped.target.kind === "forGroupOccurrence") {
            const templateElementId = compiled.elementIdsByStatementIndex?.get(unwrapped.target.statementIndex);
            if (!templateElementId) return undefined;
            return {
              kind: "forGroupOccurrence",
              templateElementId,
              statementId: templateElementId,
              statementIndex: unwrapped.target.statementIndex,
              targetSourceOrder: unwrapped.target.statementIndex,
              index: loweredOccurrenceIndexFor(unwrapped.target.index, statementIndex),
              geometryType: expectedGeometryType,
              ...(pointKey ? { pointKey } : {}),
              ...(unwrapped.target.stagePath ? { stagePath: unwrapped.target.stagePath } : {})
            };
          }
          if (unwrapped.target.kind === "geometryValueForBinder") return undefined;
          if (unwrapped.target.kind === "collectionIndex") {
            const index = unwrapped.target.index;
            const staticallyValidIndex = index.ast.kind === "numberLiteral" &&
              Number.isInteger(index.ast.value) && index.ast.value >= 0 &&
              unwrapped.target.collectionLength !== null &&
              index.ast.value < unwrapped.target.collectionLength;
            if (staticallyValidIndex && node.kind === "geometryProperty") {
              const staticTarget = rootGeometryBuiltinResolver?.(input);
              if (staticTarget) return staticTarget;
            }
            if (
              isModuleGeometryInterfaceAssignable(unwrapped.target.elementInterfaceType, expectedGeometryType) &&
              (staticallyValidIndex || index.type?.kind === "number")
            ) {
              geometryCollectionNodeForValueId(unwrapped.target.collectionValueId);
              return {
                kind: "geometryCollectionIndex" as const,
                statementId: unwrapped.target.collectionValueId,
                statementIndex: unwrapped.target.targetSourceOrder,
                geometryType: expectedGeometryType,
                collectionValueId: unwrapped.target.collectionValueId,
                collectionLength: unwrapped.target.collectionLength,
                targetSourceOrder: unwrapped.target.targetSourceOrder,
                index: null,
                ...(unwrapped.target.stagePath ? { stagePath: unwrapped.target.stagePath } : {})
              };
            }
            return undefined;
          }
          if (unwrapped.target.kind === "recordFieldValue") {
            const record = unwrapped.target.record;
            if(record.kind==="loopMemberRecord")return undefined;
            return {
              statementId: record.kind === "recordValue"
                ? record.statementId
                : record.kind === "recordParameter"
                  ? record.definitionStatementId
                  : record.kind === "recordCollectionIndex"
                    ? record.collectionValueId
                    : record.kind === "recordValueForBinder"
                      ? record.statementId
                      : record.instanceStatementId,
              statementIndex: record.kind === "recordValue"
                ? record.statementIndex
                : record.kind === "recordCollectionIndex"
                  ? record.targetSourceOrder
                  : record.kind === "recordValueForBinder"
                    ? record.statementIndex
                    : record.kind === "deferredModuleRecordExport"
                      ? record.instanceStatementIndex
                      : -1,
              geometryType: occurrence.endpointKey ? "path" : pointKey && expectedGeometryType === "point" ? "point" : isDslGeometryValueType(unwrapped.target.valueType)
                ? unwrapped.target.valueType.kind
                : expectedGeometryType,
              ...(pointKey ? { pointKey } : {})
            };
          }
          if (unwrapped.target.kind !== "deferredModuleExport") return undefined;
          return {
            statementId: unwrapped.target.instanceStatementId,
            statementIndex: unwrapped.target.instanceStatementIndex,
            geometryType: expectedGeometryType,
            ...(pointKey ? { pointKey } : {})
          };
        }
      });
      documentScalarAnalysis = scalarAnalysisCompilation.analysis;
      applyRootValueForBodies(documentScalarAnalysis?.bindingAnalysis, documentScalarAnalysis?.typedInitializerByBindingId);
      const rootCollectionValues = documentScalarAnalysis
        ? rootScalarCollectionValues(
            documentScalarAnalysis.bindingAnalysis,
            moduleSemanticCompilation,
            documentScalarAnalysis.typedInitializerByBindingId,
            immutableCarryCollectionValues.filter((value) => value.ownerModuleDefinitionStatementIndex === null)
          )
        : [];
      carryCollectionRuntime = documentScalarAnalysis
        ? immutableCarryCollectionRuntime(documentScalarAnalysis.bindingAnalysis, rootCollectionValues)
        : { values: [], carries: [] };
      documentScalarProgram = documentScalarAnalysis
        ? lowerScalarProgram({ ...documentScalarAnalysis, collectionValues: [...rootCollectionValues, ...carryCollectionRuntime.values,
            ...Array.from(optionalRootRecordNoneValueIds, valueId => ({ kind: "none" as const, valueId }))] })
        : undefined;
    }
  }
  const finalIndependentDiagnostics = canDeferIndependentFatal ? new Set<DslDiagnostic>() : undefined;
  if (
    moduleSemanticCompilation &&
    !moduleSemanticCompilation.diagnostics.some((diagnostic) => diagnostic.severity === "error" && !diagnostic.isolatedExtractPart) &&
    stableStatementIdByIndex &&
    sourceLexicalNamespace
  ) {
    const materializationContext: IndependentDiagnosticContext = {
      elements: [],
      mode: "document",
      preparsed: parsed,
      stagedRootScalarReferenceRoles: options.stagedRootScalarReferenceRoles,
      assignedIntermediateIds: options.assignedIntermediateIds,
      rootBezierKnotOwners,
      assignedElementIds: options.assignedStatementIds ?? options.assignedElementIds ?? compiled.elementIdsByStatementIndex,
      stableStatementIdByIndex,
      sourceLexicalResolution: {
        sourceNamespace: sourceLexicalNamespace,
        documentId: moduleRuntimeContext?.rootDocumentId,
        elementIdByStatementIndex: compiled.elementIdsByStatementIndex ?? new Map(),
        ...(moduleSemanticCompilation
          ? {
              geometryValueByStatementIndex: new Map(
                moduleSemanticCompilation.geometryValues.flatMap((value): Array<[
                  number,
                  {
                    kind: "value" | "drawable";
                    occurrence?: { sourceStatementId: string; instancePath: readonly string[] };
                    declaredInterfaceType: "point" | "line" | "path";
                    elementId?: string;
                  }
                ]> => {
                  let backing = value.backingTarget;
                  while (backing?.kind === "geometryValue" && backing.backingTarget) backing = backing.backingTarget;
                  if (backing?.kind === "sourceGeometry") {
                    const elementId = compiled.elementIdsByStatementIndex?.get(backing.statementIndex);
                    return elementId
                      ? [[
                          value.statementIndex,
                          {
                            kind: "drawable" as const,
                            declaredInterfaceType: value.declaredInterfaceType,
                            elementId
                          }
                        ] as const]
                      : [];
                  }
                  const sourceStatementId = backing?.kind === "geometryValue" ? backing.statementId : value.statementId;
                  return [[
                    value.statementIndex,
                    {
                      kind: "value" as const,
                      occurrence: { sourceStatementId, instancePath: [] },
                      declaredInterfaceType: value.declaredInterfaceType
                    }
                  ] as const];
                })
              )
            }
          : {})
      },
      moduleSemanticAnalysis: moduleSemanticCompilation,
      moduleRuntimeContext,
      majorVersion: versionValidation.majorVersion ?? NEW_DOCUMENT_DSL_MAJOR_VERSION,
      ...(finalIndependentDiagnostics ? { [independentCompilerDiagnostics]: finalIndependentDiagnostics } : {})
    };
    try {
      compiled = compileDslToElements(normalized, materializationContext);
    } catch (error) {
      // A failed attempt at diagnostic finalization must not hide the
      // genuine error that already made this document ineligible.
      if (canDeferIndependentFatal) return rejectPreflight();
      throw error;
    }
  }
  // If the exact Module pass cannot materialize, the deferred diagnostics
  // remain fatal; no provisional success may escape through the normal path.
  if (canDeferIndependentFatal && !compiled.moduleMaterialization) return rejectPreflight();
  if (moduleSemanticCompilation && !compiled.geometryValueProgram && stableStatementIdByIndex) {
    const rootGeometryValueProgram = buildRootGeometryValueProgram({
      values: moduleSemanticCompilation.geometryValues,
      elementIdByStatementIndex: compiled.elementIdsByStatementIndex ?? new Map()
    });
    if (rootGeometryValueProgram.length > 0) compiled = { ...compiled, geometryValueProgram: rootGeometryValueProgram };
  }
  let scalarAnalysis = documentScalarAnalysis;
  let scalarProgram = documentScalarProgram;
  // Failed scalar analysis has diagnostics but no typed program. Keep those
  // diagnostics instead of rebuilding a Module fallback catalog that admits
  // bindings without typed initializers to lowering.
  const documentScalarAnalysisFailed = !documentScalarAnalysis &&
    scalarAnalysisCompilation.diagnostics.some((diagnostic) => diagnostic.severity === "error");
  if (
    moduleSemanticCompilation &&
    !documentScalarAnalysisFailed &&
    !moduleSemanticCompilation.diagnostics.some((diagnostic) => diagnostic.severity === "error" && !diagnostic.isolatedExtractPart) &&
    compiled.moduleMaterialization &&
    stableStatementIdByIndex
  ) {
    const semanticModuleCollectionCarries = (immutableCarryCompilation?.declarations ?? []).flatMap((declaration) => {
      const declaredType = dslRequiredValueTypeOf(declaration.valueType);
      if (declaration.fieldPath || !isDslArrayValueType(declaredType) ||
          !scalarExpressionTypeOfDslValueType(declaredType.elementType) ||
          geometryArrayModuleOwnerIndexOf(parsed.statements, declaration.ownerStatementIndex) === null) return [];
      const collectionValueId = carryCollectionIdForDeclaration(declaration);
      const initializerValueId = `${collectionValueId}:initializer`;
      const nextValueId = `${collectionValueId}:next`;
      if (![initializerValueId, nextValueId].every(id => immutableCarryCollectionValues.some(value => value.statementId === id))) return [];
      const next = immutableCarryCompilation?.nexts.find(candidate =>
        candidate.ownerStatementIndex === declaration.ownerStatementIndex && candidate.carryName === declaration.name && !candidate.fieldPath);
      return next ? [{ bindingId: declaration.bindingId, collectionValueId, initializerValueId, nextValueId,
        declaredType, nextSourceOrder: next.statementIndex }] : [];
    });
    const moduleCollectionCarryInputs = [...new Map([...carryCollectionRuntime.carries, ...semanticModuleCollectionCarries]
      .map(carry => [carry.bindingId, carry])).values()].flatMap((carry) => {
      const declaration = immutableCarryCompilation?.declarations.find((candidate) => candidate.bindingId === carry.bindingId);
      if (!declaration || declaration.fieldPath) return [];
      const valueType = dslRequiredValueTypeOf(declaration.valueType);
      const ownerStatementId = stableStatementIdByIndex.get(declaration.ownerStatementIndex);
      const ownerStatement = parsed.statements[declaration.ownerStatementIndex];
      if (
        !ownerStatementId ||
        ownerStatement?.kind !== "element" ||
        ownerStatement.type !== "forGroup" ||
        !isDslArrayValueType(valueType) ||
        (!scalarExpressionTypeOfDslValueType(valueType.elementType) && valueType.elementType.kind !== "record")
      ) return [];
      return [{
        ...carry,
        ownerStatementId,
        ownerStatementIndex: declaration.ownerStatementIndex,
        carryName: declaration.name
      }];
    });
    const geometryCollectionCarryInputsForDocument = (
      carryCompilation: ImmutableCarryCompilation | undefined,
      statementIds: ReadonlyMap<number, string>,
      document?: import("./moduleRuntimeContext").ModuleRuntimeDocument
    ) => carryCompilation?.declarations.flatMap((declaration) => {
      if (declaration.fieldPath) return [];
      const valueType = dslRequiredValueTypeOf(declaration.valueType);
      if (!valueType || !isDslArrayValueType(valueType) || !isDslGeometryValueType(valueType.elementType)) return [];
      const ownerStatementId = statementIds.get(declaration.ownerStatementIndex);
      const next = carryCompilation.nexts.find((candidate) =>
        candidate.ownerStatementIndex === declaration.ownerStatementIndex &&
        candidate.carryName === declaration.name &&
        !candidate.fieldPath
      );
      if (!ownerStatementId || !next) return [];
      const initializer = geometryCollectionSourceForRaw(
        declaration.initializer,
        declaration.ownerStatementIndex,
        new Set(),
        valueType, document, carryCompilation, `${carryCollectionIdForDeclaration(declaration)}:initializer`
      );
      const nextSource = geometryCollectionSourceForRaw(next.expression, next.statementIndex, new Set(), valueType, document, carryCompilation, `${carryCollectionIdForDeclaration(declaration)}:next`);
      if (!initializer || !nextSource || !isDslValueTypeAssignable(initializer.valueType, valueType) || !isDslValueTypeAssignable(nextSource.valueType, valueType)) return [];
      return [{
        bindingId: declaration.bindingId,
        collectionValueId: immutableCarryCollectionValueId(declaration.bindingId),
        initializer: initializer.source,
        next: nextSource.source,
        declaredType: valueType,
        nextSourceOrder: next.statementIndex,
        ownerStatementId,
        ownerStatementIndex: declaration.ownerStatementIndex,
        carryName: declaration.name,
        ownerDocumentId: document?.documentId ?? moduleRuntimeContext?.rootDocumentId
      }];
    }) ?? [];
    const moduleGeometryCollectionCarryInputs = [
      ...geometryCollectionCarryInputsForDocument(immutableCarryCompilation, stableStatementIdByIndex),
      ...[...moduleRuntimeContext?.documentsById.values() ?? []].flatMap(document => {
        if (document.documentId === moduleRuntimeContext?.rootDocumentId || !document.statements.some(isGeometryCarryStatement)) return [];
        const carries = compileImmutableCarries({
          statements: document.statements, stableStatementIdByIndex: document.statementIdByStatementIndex,
          sourceNamespace: document.sourceLexicalNamespace
        });
        return geometryCollectionCarryInputsForDocument(carries, document.statementIdByStatementIndex, document);
      })
    ];
    moduleScalarCompilation = compileModuleScalarRuntime({
      statements: parsed.statements,
      stableStatementIdByIndex,
      moduleSemanticAnalysis: moduleSemanticCompilation,
      moduleMaterialization: compiled.moduleMaterialization,
      numericConstructionInputs,
      documentBindingAnalysis: documentScalarAnalysis?.bindingAnalysis,
      documentRecordScalarFieldBindings: iterationAliasPathBindings.size ? {
        fieldBindingIdsByValueStatementId: new Map([
          ...iterationAliasFieldBindings,
          ...documentScalarAnalysis?.recordScalarFieldBindings?.fieldBindingIdsByValueStatementId ?? []
        ]),
        fieldBindingIdsByAccessPathByValueStatementId: new Map([
          ...iterationAliasPathBindings,
          ...documentScalarAnalysis?.recordScalarFieldBindings?.fieldBindingIdsByAccessPathByValueStatementId ?? []
        ])
      } : documentScalarAnalysis?.recordScalarFieldBindings,
      unavailableIterationRecordFields: iterationRecordFieldBindingSeeds.flatMap(seed =>
        frameProjectionBindingIds.has(seed.id) ? [] : [seed.id]),
      documentScalarSourceName: documentScalarAnalysis?.scalarSourceName,
      documentScalarProgram,
      rootCarryScalarInitializers: new Map(rootImmutableCarryInitializers.flatMap(row=>{
        const initializer=documentScalarAnalysis?.typedInitializerByBindingId.get(row.bindingId);
        return row.sourceAuthoredExpression==="scalarCarry"&&initializer?[[row.bindingId,initializer] as const]:[];
      })),
      ...((hasDeferredRecordFields || hasComputedRecordMembers) && documentScalarAnalysis
        ? { documentRecordDefaultAnalysis: documentScalarAnalysis } : {}),
      geometryCarryOperandValues: locallyAnalyzedSourceSemanticCompilation?.geometryCarryOperandValues,
      collectionCarryInputs: moduleCollectionCarryInputs,
      geometryCollectionCarryInputs: moduleGeometryCollectionCarryInputs,
      collectionCarryValues: carryCollectionRuntime.values,
      collectionCarrySemanticValues: immutableCarryCollectionValues.filter((value) => value.ownerModuleDefinitionStatementIndex !== null),
      reconciledContainers: {
        elementIdByStatementIndex: compiled.elementIdsByStatementIndex ?? new Map(),
        elements: compiled.elements
      },
      includeStatement,
      elements: compiled.elements,
      sourceScopeIndex: sourceLexicalNamespace?.scopeIndex,
      sourceNamespace: sourceLexicalNamespace,
      moduleGeometryRuntime: compiled.moduleGeometryRuntime,
      moduleRuntimeContext,
      drawingModifiers: compiled.modifiers,
      transformationRecipes: compiled.runtimeTransformationRecipes
    });
    // Materialization proves the exact read target and concrete Style identity.
    // Keep the typed paint alongside the existing cascade contribution so the
    // dependency graph and both evaluators consume the same authored plan.
    if (moduleScalarCompilation.materializedStylePaintSites.length) {
      const readsByStyle = new Map<string, NonNullable<DrawingModifierDefinition["paintReads"]>>();
      for (const { styleIdentity, key, read, fallback, scalarSourceName } of moduleScalarCompilation.materializedStylePaintSites) {
        const reads = readsByStyle.get(styleIdentity) ?? {};
        reads[key] = { read, ...(fallback ? { fallback } : {}), ...(scalarSourceName ? { scalarSourceName } : {}) };
        readsByStyle.set(styleIdentity, reads);
      }
      compiled = {
        ...compiled,
        modifiers: compiled.modifiers?.map(modifier => {
          const paintReads = modifier.sourceIdentity ? readsByStyle.get(modifier.sourceIdentity) : undefined;
          return paintReads ? { ...modifier, paintReads } : modifier;
        })
      };
    }
    if (moduleScalarCompilation.materializedForGroupCollectionSourcesByElementId.size > 0) {
      const iterationSources = moduleScalarCompilation.materializedForGroupCollectionSourcesByElementId;
      const rootPlans = new Map<string, import("./moduleGeometryRuntime").OptionalGeometryIterationSource>();
      compiled = {
        ...compiled,
        elements: compiled.elements.map((element) => {
          if (element.type !== "forGroup") return element;
          const metadata = iterationSources.get(element.id);
          if (!metadata) return element;
          const { rootOptionalGeometryArgument, ...iterationSource } = metadata;
          if (rootOptionalGeometryArgument) {
            // A named Module parameter owns a distinct runtime collection ID.
            // Publish the resolved root plan under that exact ID, not a local name
            // or a scalar cardinality. Missing targets stay unavailable.
            const { valueId, geometryType } = rootOptionalGeometryArgument;
            const source = optionalGeometryIterationSourceFor(valueId, geometryType, new Set(), rootPlans);
            if (source) optionalGeometryIterationSources.set(iterationSource.iterationSourceValueId, source);
          }
          return { ...element, ...iterationSource };
        })
      };
    }
    const hasModuleScalarBindings = moduleScalarCompilation.bindingAnalysis.catalog.bindings.some((binding) =>
      binding.resolutionMode === "preResolvedOnly"
    );
    const hasModuleTypedNumericBindings = moduleScalarCompilation.materializedNumericBindings.some(
      (entry) => entry.binding.typedExpression !== undefined
    );
    const hasModuleTypedConditionalGroupConditions = moduleScalarCompilation.materializedConditionalGroupConditions.length > 0;
    if (documentScalarAnalysis || hasDeferredGeometryMap || hasModuleScalarBindings || hasModuleTypedNumericBindings || hasModuleTypedConditionalGroupConditions) {
      scalarAnalysis = documentScalarAnalysis
        ? { ...documentScalarAnalysis, bindingAnalysis: moduleScalarCompilation.bindingAnalysis }
        : {
            bindingAnalysis: moduleScalarCompilation.bindingAnalysis,
            typedInitializerByBindingId: new Map(),
            positionMap: { sourceOrderByElementIndex: [] }
          };
      scalarProgram = moduleScalarCompilation.scalarProgram;
    } else {
      scalarAnalysis = undefined;
      scalarProgram = undefined;
    }
    for (const [valueId, node] of moduleScalarCompilation.geometryCollectionNodesByValueId) {
      geometryCollectionNodesByValueId.set(valueId, node);
    }
    compiled = {
      ...compiled,
      ...(compiled.moduleGeometryRuntime
        ? {
            moduleGeometryRuntime: {
              ...compiled.moduleGeometryRuntime,
              geometryInputTargetsByRuntimeElementId: moduleScalarCompilation.geometryInputTargetsByRuntimeElementId,
              geometryInputAuthoredOccurrenceSitesByRuntimeElementId: moduleScalarCompilation.geometryInputAuthoredOccurrenceSitesByRuntimeElementId,
              lowerSelectedGeneratedExportInput: moduleScalarCompilation.lowerSelectedGeneratedExportInput,
              parameterOccurrenceRequests: moduleScalarCompilation.parameterOccurrenceRequests,
              geometryCollectionNodesByValueId: moduleScalarCompilation.geometryCollectionNodesByValueId
            }
          }
        : {}),
      moduleMaterialization: {
        ...compiled.moduleMaterialization!,
        scalarExecutionPositionByRuntimeElementId: moduleScalarCompilation.scalarExecutionPositionByRuntimeElementId
      }
    };
  }
  const layerVisibility = compileDslLayerVisibilityValues(
    parsed.statements, sourceLexicalNamespace, stableStatementIdByIndex, moduleSemanticCompilation, scalarAnalysis?.bindingAnalysis
  );
  const publicLayerVisibility = compileDslPublicLayerVisibility(
    parsed.statements, sourceLexicalNamespace, moduleSemanticCompilation, moduleRuntimeContext
  );
  const namedLayerVisibility = compileDslNamedLayerVisibilitySettings(parsed.statements);
  const allDiagnostics = [
    ...versionValidation.diagnostics,
    ...layerVisibility.diagnostics,
    ...namedLayerVisibility.diagnostics,
    ...sourceOutputPlacementDiagnostics,
    ...publicLayerVisibility.diagnostics,
    ...(sourceLexicalNamespace?.diagnostics ?? []).filter(isSourceStyleSelectorDiagnostic),
    ...compiled.diagnostics.map((diagnostic) =>
      (diagnostic.code === "undefined-geometry-reference" || diagnostic.code === "unused-drawing-style" ||
        diagnostic.code === "source-reference-undefined" ||
        (diagnostic.logicalSpan !== undefined && diagnostic.statementIndex !== undefined &&
          (finalIndependentDiagnostics?.has(diagnostic) === true ||
            (diagnostic.code === "module-geometry-parameter-mutation" && diagnostic.exactSpanOnly === true) ||
            isPublicOutputLayerDiagnostic(diagnostic) ||
            diagnostic.code === "module-undefined-export" || diagnostic.code === "module-private-member" ||
            diagnostic.code === "module-geometry-type-mismatch")))
        ? projectCompilerDiagnostic(diagnostic)
        : diagnostic
    ),
    ...(sourceLexicalNamespace?.diagnostics ?? []).filter(item => !isSourceStyleSelectorDiagnostic(item)),
    ...(!moduleRuntimeContext ? geometrySetPublicMemberDiagnostics(sourceLexicalNamespace, parsed.statements, sourceSemanticCompilation) : []),
    ...(immutableCarryCompilation?.diagnostics ?? []),
    ...scalarAnalysisCompilation.diagnostics,
    ...(moduleScalarCompilation?.diagnostics ?? []),
    ...(diagnosticGraphRootDiagnostics ?? moduleSemanticCompilation?.diagnostics ?? (hasBezierKnots ? sourceSemanticCompilation?.diagnostics : sourceSemanticCompilation?.diagnostics.filter(item => structuredDraftOwnerLines.has(item.line))) ?? [])
  ].concat(!moduleSemanticCompilation && !hasBezierKnots
    ? sourceSemanticCompilation?.diagnostics.filter(item => item.code === EXAMPLE_OCCURRENCE_INACCESSIBLE || item.code === "module-body-root-outside-module") ?? []
    : []).map(withDiagnosticPresentation);
  // Task 48: see CompiledDslDocument.bindingIssueDiagnostics for why this is
  // never concatenated into allDiagnostics/finalDiagnostics below.
  const bindingIssueDiagnostics = scalarAnalysis
    ? bindingIssuesToDiagnostics(scalarAnalysis.bindingAnalysis, parsed.statements, spans)
    : [];

  // Task 22: property binding compile/typecheck. Only meaningful once typed
  // declarations exist to reference (nui1 + at least one binding) - a
  // document with none can never contain a valid `@name` property source.
  const propertyBindingElementIds = compiled.elementIdsByStatementIndex && compiled.elementIdsByStatementIndex.size > 0
    ? compiled.elementIdsByStatementIndex
    : new Map(
        compiled.moduleMaterialization?.executionStatements.map((entry) => [entry.sourceStatementIndex, entry.runtimeElementId] as const)
      );
  const resolveGeometryStageSelection = ({ elementId, members, useStatementIndex }: { elementId: ElementId; useStatementIndex: number; members: readonly string[] }) =>
    resolveTransformationStageSelection({
      useStatementIndex,
      ownerId: elementId,
      members,
      recipes: compiled.runtimeTransformationRecipes ?? compiled.transformationRecipes ?? []
    });
  const authoredGeometryForStatement = options.stagedRootScalarReferenceRoles
    ? (statementIndex: number) => ({
        resolveAuthoredGeometryReceiver: (receiver: { name: string }, member?: { name: string }) => {
          const declaration = sourceLexicalNamespace && resolveAuthoredSourceGeometryDeclaration(
            sourceLexicalNamespace, statementIndex, parseDslReferenceToken(receiver.name), member?.name);
          return declaration ? propertyBindingElementIds.get(declaration.statementIndex) ?? null : null;
        }
      }) : undefined;
  const authoredPropertyOperand = ({ statementIndex, node }: {
    statementIndex: number;
    node: Extract<ScalarExpressionAst, { kind: "geometryProperty" }>;
  }): ScalarExpressionResolvedGeometryProperty | null => {
    if (!options.stagedRootScalarReferenceRoles || !sourceLexicalNamespace || !node.authoredIndexed || !node.occurrenceIndex) return null;
    const proven = moduleGeometryPropertyResolver?.({ statementIndex, node });
    if (proven) return proven;
    if (node.authoredCollectionMember || geometryArrayModuleOwnerIndexOf(parsed.statements, statementIndex) !== null) return null;
    const lookup = resolveSourceLexicalPath(sourceLexicalNamespace, statementIndex, parseDslReferenceToken(node.elementName),
      { authoredRolePath: true });
    if (lookup.kind !== "resolved" || lookup.declaration.kind !== "geometry" ||
        lookup.declaration.statementIndex >= statementIndex) return null;
    const owner = lookup.declaration.statementIndex;
    if (!isMaterializedForGroupTemplate(parsed.statements, owner)) return null;
    const elementId = propertyBindingElementIds.get(owner);
    const element = compiled.elements.find(candidate => candidate.id === elementId);
    const axis = /^(start|end)\.([xy])$/.exec(node.property);
    const property = axis ? axis[1] + "Point." + axis[2] : node.property;
    if (!element || !numericGeometryPropertySupportedByStaticTarget(
      numericGeometryStaticTargetForElementInDocument(element, compiled.elements), property
    )) return null;
    return { kind: "forGroupOccurrence", templateElementId: element.id, index: null,
      property: axis?.[2] ?? property, ...(axis ? { pointKey: axis[1]! } : {}),
      targetSourceOrder: owner, type: { kind: "number" },
      stagePath: resolveGeometryStageSelection({ elementId: element.id, useStatementIndex: statementIndex, members: [] }).stagePath };
  };
  const resolveAuthoredLoopMember=options.stagedRootScalarReferenceRoles&&sourceLexicalNamespace&&stableStatementIdByIndex
    ?(statementIndex:number,access:import("../scalars/expressionAst").AuthoredLoopMemberAccess)=>
      resolveLoopMemberSourceTarget(sourceLexicalNamespace,parsed.statements,stableStatementIdByIndex,statementIndex,access)
    :undefined;
  let loopMemberRootElements:ReadonlyMap<ElementId,CadElement>|undefined;
  const loopMemberRuntimeFor:import("../scalars/typedExpressionAst").ScalarExpressionTypecheckContext["loopMemberRuntimeFor"]=source=>{
    if(!stableStatementIdByIndex||!compiled.elementIdsByStatementIndex)return undefined;
    return materializedLoopMemberTarget(source,loopMemberRootElements??=new Map(compiled.elements.map(element=>[element.id,element])),{
      statementIds:stableStatementIdByIndex,elementIds:compiled.elementIdsByStatementIndex
    });
  };
  const propertyBindingCompilation = scalarAnalysis
    ? compilePropertyBindings({
        statements: parsed.statements,
        elementIdByStatementIndex: propertyBindingElementIds,
        elements: compiled.elements,
        bindingAnalysis: scalarAnalysis.bindingAnalysis,
        scalarSourceName: documentScalarAnalysis?.scalarSourceName,
        projectStaticNameForStatement: options.stagedRootScalarReferenceRoles && sourceLexicalNamespace
          ? statementIndex => (call, locals) => projectLocalNameOfCall(sourceLexicalNamespace, statementIndex, call, locals)
          : undefined,
        spans,
        includeStatement,
        authoredGeometryForStatement,
        additionalGeometryPropertyResolver: options.stagedRootScalarReferenceRoles ? authoredPropertyOperand : undefined,
        resolveLoopMember:resolveAuthoredLoopMember,loopMemberRuntimeFor,
        resolveGeometryStageSelection
      })
    : undefined;
  // Both existing compiler consumers index the same authored recipe array.
  // Share that product without adding a query-time pass or changing runtime order.
  const authoredRecipeByStatementIndex = compiled.transformationRecipes?.length
    ? new Map<number, TransformationRecipe>() : undefined;
  let exactAuthoredRecipeIdentity = Boolean(authoredRecipeByStatementIndex && stableStatementIdByIndex);
  if (authoredRecipeByStatementIndex) {
    const identities = new Set<string>();
    for (const recipe of compiled.transformationRecipes!) {
      const index = recipe.sourceStatementIndex;
      const id = recipe.sourceStatementId;
      if (!id || identities.has(id) || authoredRecipeByStatementIndex.has(index) ||
          stableStatementIdByIndex?.get(index) !== id || parsed.statements[index]?.kind !== "transformation") {
        exactAuthoredRecipeIdentity = false;
      }
      if (id) identities.add(id);
      // Preserve the existing compiler consumers' last-entry behavior.
      authoredRecipeByStatementIndex.set(index, recipe);
    }
  }
  let numericBindingCompilation = scalarAnalysis
    ? compileNumericBindings({
        statements: parsed.statements,
        elementIdByStatementIndex: compiled.elementIdsByStatementIndex ?? new Map(),
        elements: compiled.elements,
        bindingAnalysis: scalarAnalysis.bindingAnalysis,
        sourceNamespace: sourceLexicalNamespace,
        stagedRootScalarReferenceRoles: options.stagedRootScalarReferenceRoles,
        additionalGeometryResolver: rootGeometryBuiltinResolver,
        resolveLoopMember:resolveAuthoredLoopMember,loopMemberRuntimeFor,
        spans,
        includeStatement,
        layouts: compiled.layouts,
        layoutIdsByStatementIndex: compiled.layoutIdsByStatementIndex,
        additionalGeometryPropertyResolver: (site) => {
          const input = numericConstructionInputs?.occurrenceProperty(site);
          if (input) return input;
          if (!options.stagedRootScalarReferenceRoles) return moduleGeometryPropertyResolver?.(site) ??
            rootGeometryValuePropertyResolver?.(site) ?? null;
          const local = rootGeometryValuePropertyResolver?.(site);
          // A typed point alias owns the property even if its value is backed
          // by an ordinary drawable. Use the alias proof on the numeric path.
          return local?.kind === "geometryValue" ? local : moduleGeometryPropertyResolver?.(site) ?? local ?? null;
        },
        additionalPropertyIssue: numericConstructionInputs?.propertyIssue,
        resolveGeometryStageSelection,
        sourceRecipeByStatementIndex: authoredRecipeByStatementIndex,
        materializedNumericBindings: moduleScalarCompilation?.materializedNumericBindings
      })
    : undefined;
  let transformationNumericBindings = [
    ...(numericBindingCompilation?.transformationBindings ?? []),
    ...(moduleScalarCompilation?.materializedTransformationNumericBindings ?? [])
  ];
  // Task 25: conditionalGroup.condition typed-boolean compile/typecheck.
  // Same scalarAnalysis-present gate as property bindings above - reuses the
  // same bindingAnalysis, never re-resolves names || re-derives Task 13's
  // diagnostics itself.
  const conditionalGroupConditionCompilation = scalarAnalysis
    ? compileConditionalGroupConditions({
        statements: parsed.statements,
        elementIdByStatementIndex: compiled.elementIdsByStatementIndex ?? new Map(),
        elements: compiled.elements,
        bindingAnalysis: scalarAnalysis.bindingAnalysis,
        spans,
        includeStatement,
        canonicalConditionsByElementId: new Map(moduleScalarCompilation?.materializedConditionalGroupConditions.map(
          ({ elementId, expression }) => [elementId, expression] as const
        )),
        // Invalid canonical sites already own their located semantic
        // diagnostic. Never run the older scalar-only diagnostic pass on them.
        canonicalFailedStatements: moduleSemanticCompilation?.diagnostics.some(d => d.severity === "error" && !d.isolatedExtractPart)
          ? rootGeometryConditionStatements : undefined,
        authoredGeometryForStatement,
        additionalGeometryPropertyResolver: ({ statementIndex, node }) =>
          moduleGeometryPropertyResolver?.({ statementIndex, node }) ??
          rootGeometryValuePropertyResolver?.({ statementIndex, node }) ??
          null,
        resolveLoopMember:resolveAuthoredLoopMember,loopMemberRuntimeFor,
        resolveGeometryStageSelection
      })
    : undefined;
  // Task 26: text template brace/escape/hole analysis for every canonical
  // `label(text: ...)` occurrence. Unlike the two compilers above, this does
  // NOT gate on `scalarAnalysis` - a nui1 document with zero typed
  // declarations still needs its text templates scanned for escape/brace
  // structure (only reference resolution itself needs a binding catalog,
  // && gracefully has none here).
  const authoredTextDeclarations = options.stagedRootScalarReferenceRoles && sourceLexicalNamespace
    ? new Map(sourceLexicalNamespace.allDeclarations.map(declaration => [declaration.statementId, declaration] as const))
    : undefined;
  const authoredTextRuntimeStatements = authoredTextDeclarations && compiled.moduleMaterialization
    ? new Map(compiled.moduleMaterialization.executionStatements.map(row => [row.runtimeElementId, row] as const))
    : undefined;
  const textTemplateCompilation = hasCompilableGeometryStatements
    ? compileTextTemplates({
        statements: parsed.statements,
        elementIdByStatementIndex: compiled.elementIdsByStatementIndex ?? new Map(),
        elements: compiled.elements,
        bindingAnalysis: scalarAnalysis?.bindingAnalysis,
        spans,
        includeStatement,
        authoredGeometryForStatement: options.stagedRootScalarReferenceRoles
          ? statementIndex => ({
              ...(!options.moduleRuntimeContext && !parsed.statements[statementIndex]?.enclosing ? {
                rootTypedValue: {
                  index: rootCollectionIndexResolver,
                  optionalHoles: moduleScalarCompilation?.rootOptionalTextHolesByStatementIndex.get(statementIndex),
                  property: ({ node }) => {
                    if (node.occurrenceIndex || (node.property !== "length" && node.property !== "x" && node.property !== "y")) return null;
                    const value = rootGeometryValuePropertyResolver?.({ statementIndex, node });
                    if (value?.kind === "geometryValue") return value;
                    if (value?.kind !== "collection" || !sourceLexicalNamespace) return null;
                    // The first scalar pass can return a provisional Module collection.
                    // Only an actual lexical collection owner proves an authored member.
                    const owner = resolveSourceLexicalPath(
                      sourceLexicalNamespace, statementIndex, parseDslReferenceToken(node.elementName)
                    );
                    return owner.kind === "resolved" &&
                      (owner.declaration.kind === "typedDeclaration" || owner.declaration.kind === "carry") ? value : null;
                  }
                }
              } : {}),
              resolveLoopMember:resolveAuthoredLoopMember?(access=>resolveAuthoredLoopMember(statementIndex,access)):undefined,loopMemberRuntimeFor,
              scalarSourceName: documentScalarAnalysis?.scalarSourceName,
              scalarPropertyIssue: node => numericConstructionInputs?.propertyIssue({ statementIndex, node }) ?? null,
              loweredHoles: moduleScalarCompilation?.rootOptionalTextHolesByStatementIndex.get(statementIndex),
              projectStaticName: sourceLexicalNamespace ? (call, localBinders) => {
                const id = stableStatementIdByIndex?.get(statementIndex);
                const sites = id ? moduleSemanticCompilation?.rootElementScalarExpressionsByStatementId.get(id) : undefined;
                const named = call.name === "nameOf" ? sites?.flatMap(site => site.expression.staticNames ?? []).find(proof =>
                  proof.callSpan.start === call.span.start && proof.callSpan.end === call.span.end && proof.target.kind === "public") : undefined;
                return named ? { kind: "stringLiteral", span: call.span, value: named.value }
                  : projectLocalNameOfCall(sourceLexicalNamespace, statementIndex, call, localBinders);
              } : undefined,
              elementIdForStatementIndex: index => compiled.elementIdsByStatementIndex?.get(index),
              isRuntimeDrawableId: id => authoredTextRuntimeStatements?.has(id) ?? false,
              builtinContext: authoredTextDeclarations && sourceLexicalNamespace ? {
                sourceDeclarationsByStatementId: authoredTextDeclarations,
                resolveSourceGeometryPath: name => {
                  const authored = parseDslAuthoredGeometryOperandReference(name);
                  const member = authored?.postfix?.length === 1 ? authored.postfix[0] : undefined;
                  if (authored && member?.kind === "member" && !member.optional) {
                    const declaration = resolveAuthoredSourceGeometryDeclaration(
                      sourceLexicalNamespace, statementIndex, authored.path, member.name
                    );
                    return declaration ? { kind: "resolved", declaration } : { kind: "undefined" };
                  }
                  const lookup = resolveSourceLexicalPath(
                    sourceLexicalNamespace, statementIndex, parseDslReferenceToken(name), { authoredRolePath: true }
                  );
                  return lookup.kind === "external" ? { kind: "undefined" } : lookup;
                },
                resolveGeometryStageSelection: ({ statementId, members }) => {
                  const index = authoredTextDeclarations.get(statementId)?.statementIndex;
                  const id = index === undefined ? undefined : compiled.elementIdsByStatementIndex?.get(index);
                  return id ? resolveGeometryStageSelection({ elementId: id, useStatementIndex: statementIndex, members })
                    : { stagePath: ["final"], propertyPath: members };
                },
                additionalGeometryResolver: input => {
                  const target = rootGeometryBuiltinResolver?.({ ...input, statementIndex });
                  const node = input.node;
                  if (target || (node.kind !== "geometryProperty" && node.kind !== "reference") ||
                      (node.kind === "geometryProperty" && node.occurrenceIndex) || (node.kind === "reference" && node.localArgumentDotSpan)) return target;
                  const property = node.kind === "geometryProperty" ? node.property : "";
                  const receiver = parseDslAuthoredGeometryOperandReference(node.kind === "geometryProperty" ? node.elementName : node.name);
                  const member = receiver?.postfix?.length === 1 ? receiver.postfix[0] : undefined;
                  if (receiver && member?.kind === "member" && !member.optional) {
                    const id = compiled.moduleGeometryRuntime?.resolveRootAuthoredDrawableMember?.(
                      statementIndex, receiver.path, member.name
                    );
                    const row = id ? authoredTextRuntimeStatements?.get(id) : undefined;
                    const geometryType = moduleGeometryInterfaceTypeOfElement(row?.statement);
                    if (id && row?.statement.kind === "element" && isGeometryDeclarationCategory(row.statement.category) && geometryType) {
                      const derivedPoint = property && isDerivedPointKeyForGeometryCategory(row.statement.category, property);
                      const pointKey = derivedPoint && input.expectedGeometryType === "point" ? property : undefined;
                      // A geometryEndpoint argument retains its path carrier;
                      // other property operands must actually resolve to a
                      // supported derived point, never to the bare export.
                      const endpointCarrier = input.geometryEndpoint && derivedPoint && (property === "start" || property === "end");
                      if (pointKey || ((!property || endpointCarrier) &&
                          isModuleGeometryInterfaceAssignable(geometryType, input.expectedGeometryType))) {
                        return {
                          kind: "drawable" as const, statementId: id, statementIndex: row.executionUnitStatementIndex,
                          geometryType: pointKey ? "point" as const : geometryType,
                          ...(pointKey ? { pointKey } : {}),
                          stagePath: resolveGeometryStageSelection({ elementId: id, useStatementIndex: statementIndex, members: [] }).stagePath
                        };
                      }
                    }
                  } else if (node.kind === "geometryProperty" && input.expectedGeometryType === "point" && (node.property === "start" || node.property === "end")) {
                    const base = rootGeometryBuiltinResolver?.({
                      ...input, statementIndex, expectedGeometryType: "path"
                    });
                    if (base?.kind === "geometryValue") return { ...base, geometryType: "point", pointKey: node.property };
                  }
                  return undefined;
                }
              } : undefined,
              resolveReceiver: (receiver, member) => {
                const declaration = sourceLexicalNamespace && resolveAuthoredSourceGeometryDeclaration(
                  sourceLexicalNamespace, statementIndex, parseDslReferenceToken(receiver.name), member?.name);
                return declaration ? compiled.elementIdsByStatementIndex?.get(declaration.statementIndex) ?? null : null;
              }
            }) : undefined,
        resolveGeometryStageSelection
      })
    : undefined;
  // The source spelling applies even where no typed scalar program is needed.
  const propertyReferenceSyntaxCompilation = hasCompilableGeometryStatements || hasSourceOutputStatements
    ? compilePropertyReferenceSyntax({
        statements: parsed.statements,
        elementIdByStatementIndex: compiled.elementIdsByStatementIndex ?? new Map(),
        elements: compiled.elements,
        spans,
        includeStatement,
        sourceRecipeByStatementIndex: authoredRecipeByStatementIndex,
        authoredRoles: options.stagedRootScalarReferenceRoles
      })
    : undefined;
  const rootRequiresExecutionOrdering = Boolean(
    numericConstructionInputs?.requiresControlExecution ||
    immutableCarryCompilation?.carries.length ||
    immutableCarryCompilation?.declarations.some((declaration) =>
      isDslArrayValueType(dslRequiredValueTypeOf(declaration.valueType)) ||
      isDslGeometryValueType(dslRequiredValueTypeOf(declaration.valueType))
    )
  );
  const rootScalarExecutionOrder = scalarAnalysis && !moduleScalarCompilation && rootRequiresExecutionOrdering
    ? buildRootScalarExecutionOrder(scalarAnalysis.bindingAnalysis.catalog, parsed.statements.length)
    : undefined;
  let rootScalarExecutionPositionByRuntimeElementId: ReadonlyMap<ElementId, number> | undefined;
  if (rootScalarExecutionOrder && scalarAnalysis) {
    scalarProgram = lowerScalarProgram({
      ...scalarAnalysis,
      sourceOrderByBindingId: rootScalarExecutionOrder.sourceOrderByBindingId,
      sourceOrderByStatementIndex: rootScalarExecutionOrder.sourceOrderByStatementIndex,
      collectionValues: scalarProgram?.collectionValues
    });
    const scalarExecutionPositionByRuntimeElementId = new Map<ElementId, number>();
    for (const [statementIndex, elementId] of compiled.elementIdsByStatementIndex ?? []) {
      const sourceOrder = rootScalarExecutionOrder.sourceOrderByStatementIndex.get(statementIndex);
      if (sourceOrder !== undefined) scalarExecutionPositionByRuntimeElementId.set(elementId, sourceOrder);
    }
    rootScalarExecutionPositionByRuntimeElementId = scalarExecutionPositionByRuntimeElementId;
  }
  if (moduleScalarCompilation?.scalarExecutionPositionByRuntimeElementId || rootScalarExecutionPositionByRuntimeElementId) {
    const sourceOrderFor = (sourceOrder: number) => {
      const elementId = compiled.elementIdsByStatementIndex?.get(sourceOrder);
      return elementId === undefined
        ? sourceOrder
        : moduleScalarCompilation?.scalarExecutionPositionByRuntimeElementId.get(elementId) ??
          rootScalarExecutionPositionByRuntimeElementId?.get(elementId) ??
          sourceOrder;
    };
    const remapOccurrenceTargets = (
      targetsByElementId: ReadonlyMap<ElementId, ReadonlyMap<string, GeometryInputTarget | readonly GeometryInputTarget[]>>
    ) => new Map([...targetsByElementId].map(([elementId, targets]) => {
      const remappedTargets = new Map<string, GeometryInputTarget | readonly GeometryInputTarget[]>();
      for (const [parameterKey, target] of targets) {
        const remapTarget = (candidate: GeometryInputTarget): GeometryInputTarget =>
          remapGeometryInputTargetSourceOrders(candidate, sourceOrderFor);
        remappedTargets.set(parameterKey, Array.isArray(target)
          ? target.map((candidate) => remapTarget(candidate as GeometryInputTarget))
          : remapTarget(target as GeometryInputTarget));
      }
      return [elementId, remappedTargets] as const;
    }));
    for (const [elementId, targets] of remapOccurrenceTargets(geometryInputTargetsByElementId)) {
      geometryInputTargetsByElementId.set(elementId, targets);
    }
    // Module scalar lowering emits execution-clock targets and the exact
    // authored-slot witnesses together. Root-authored input targets above
    // are separate; do not run either module projection through root indices.
    if (compiled.moduleGeometryRuntime?.geometryInputTargetsByRuntimeElementId) {
      compiled = {
        ...compiled,
        moduleGeometryRuntime: {
          ...compiled.moduleGeometryRuntime,
          geometryInputTargetsByRuntimeElementId: moduleScalarCompilation?.geometryInputTargetsByRuntimeElementId ??
            remapOccurrenceTargets(compiled.moduleGeometryRuntime.geometryInputTargetsByRuntimeElementId),
          geometryInputAuthoredOccurrenceSitesByRuntimeElementId:moduleScalarCompilation?.geometryInputAuthoredOccurrenceSitesByRuntimeElementId??
            compiled.moduleGeometryRuntime.geometryInputAuthoredOccurrenceSitesByRuntimeElementId
        }
      };
    }
    if (numericBindingCompilation) {
      const remapNumericBinding = (binding: import("../scalars/numericBindingCompiler").CompiledNumericBinding) => ({
        ...binding,
        ...(binding.typedExpression
          ? {
              typedExpression: remapTypedExpressionSourceOrders(binding.typedExpression, sourceOrderFor, {
                generatedOccurrencePropertiesOnly: true
              })
            }
          : {})
      });
      numericBindingCompilation = {
        ...numericBindingCompilation,
        sourcesByOccurrenceKey: new Map([...numericBindingCompilation.sourcesByOccurrenceKey].map(([key, binding]) =>
          [key, remapNumericBinding(binding)] as const
        )),
        transformationBindings: numericBindingCompilation.transformationBindings.map((entry) => ({
          ...entry,
          binding: remapNumericBinding(entry.binding)
        }))
      };
      transformationNumericBindings = [
        ...numericBindingCompilation.transformationBindings,
        ...(moduleScalarCompilation?.materializedTransformationNumericBindings ?? [])
      ];
    }
  }
  const sourceTransformationSpelling = authoredRecipeByStatementIndex && exactAuthoredRecipeIdentity
      ? { recipesByStatementIndex: authoredRecipeByStatementIndex, numericBindings: numericBindingCompilation?.transformationBindings ?? [] }
      : undefined;
  const sourceOrderByStatementIndex = moduleScalarCompilation?.scalarExecutionPositionByStatementIndex ??
    rootScalarExecutionOrder?.sourceOrderByStatementIndex;
  const bindingControlMetadata = scalarAnalysis && stableStatementIdByIndex
    ? new Map([
        ...buildBindingControlMetadata(
          scalarAnalysis.bindingAnalysis.catalog.scopeIndex,
          stableStatementIdByIndex,
          sourceOrderByStatementIndex
        ),
        ...(moduleScalarCompilation?.controlByScopeId ?? new Map())
      ])
    : undefined;
  // A flat root of consts and coordinate points may use Module semantic
  // lowering to prove a point-collection index, without any runtime
  // Module, mutation or control event requiring a timeline.
  const declarativeRootPointIndices = Boolean(
    options.stagedRootScalarReferenceRoles &&
    moduleScalarCompilation &&
    !rootRequiresExecutionOrdering &&
    !(compiled.geometryValueProgram?.length || moduleScalarCompilation.geometryValueProgram.length) &&
    !(compiled.transformationRecipes?.length || compiled.runtimeTransformationRecipes?.length) &&
    parsed.statements.every(statement => !statement.enclosing && !statement.opensBlock &&
      (statement.kind === "version" ||
        (statement.kind === "typedDeclaration" && !statement.exported) ||
        (statement.kind === "element" && !statement.exported &&
          statement.type === "freePoint" && statement.construction === "coordinate"))) &&
    [...(moduleSemanticCompilation?.rootScalarExpressionsByStatementId.values() ?? [])].some(site =>
      site.expression.geometryProperties.some(property => property.target?.kind === "geometryCollectionIndexProperty" &&
        property.target.elementInterfaceType === "point"))
  );
  const bindingVersionsBase = scalarAnalysis && stableStatementIdByIndex && scalarProgram && bindingControlMetadata &&
    !allDiagnostics.some((diagnostic) => diagnostic.code === "record-constructor-missing-field")
    ? buildBindingVersionGraph({
        scalarProgram,
        bindingAnalysis: scalarAnalysis.bindingAnalysis,
        controlByScopeId: bindingControlMetadata,
        // Disabled Module bindings have no executable initializer, but still
        // own a canonical event position. Catalog rank is a different order.
        sourceOrderByBindingId: moduleScalarCompilation?.scalarExecutionPositionByBindingId ?? rootScalarExecutionOrder?.sourceOrderByBindingId,
        nonProgramBindingIds: geometryCarryControllerNonProgramBindingIds,
        requiresExecutionOrdering: (moduleScalarCompilation !== undefined && !declarativeRootPointIndices) || rootRequiresExecutionOrdering
      })
    : undefined;
  const immutableForGroups = new Map<string, import("../scalars/bindingVersions").ImmutableForGroupPlan>();
  const immutableExecutionOwnerFor = (ownerStatementIndex: number, ownerStatementId: string) => {
    const scopeId = `for:${ownerStatementId}`;
    const scope = sourceLexicalNamespace?.scopeIndex.scopes.get(scopeId);
    const fallbackExitStatementIndex = scope?.exitStatementIndex ?? ownerStatementIndex;
    // Root/Example carries use the same compiled event clock as their
    // generated body and declaration versions, including when the shared
    // Module scalar compilation supplies that clock. Inline Record member
    // versions are not independent authored statements; a midpoint between
    // nearby authored scalar declarations is not proof of loop entry.
    const entry = sourceOrderByStatementIndex?.get(ownerStatementIndex);
    const exit = sourceOrderByStatementIndex?.get(fallbackExitStatementIndex);
    if (scope?.openingStatementIndex === ownerStatementIndex && entry !== undefined &&
        exit !== undefined && Number.isInteger(entry) && Number.isInteger(exit) && entry <= exit) {
      return {
        scopeId,
        exitSourceOrder: exit,
        entrySourceOrder: entry,
        iterationBindingId: `binding:iteration:${ownerStatementId}`
      } as const;
    }
    const statementIndexForVersion = (bindingId: string): number | undefined => {
      const stableId = bindingId.startsWith("binding:") ? bindingId.slice("binding:".length) : undefined;
      if (!stableId) return undefined;
      return [...(stableStatementIdByIndex ?? new Map())].find(([, candidate]) => candidate === stableId)?.[0];
    };
    const outsideVersions = bindingVersionsBase?.versions.filter((version) =>
      !version.control.ownerChain.some((owner) => owner.kind === "forGroup" && owner.ownerStatementId === ownerStatementId)
    ) ?? [];
    const before = outsideVersions
      .map((version) => ({ version, statementIndex: statementIndexForVersion(version.bindingId) }))
      .filter((entry): entry is { version: typeof outsideVersions[number]; statementIndex: number } =>
        entry.statementIndex !== undefined && entry.statementIndex < ownerStatementIndex
      )
      .sort((left, right) => right.statementIndex - left.statementIndex)[0]?.version;
    const after = outsideVersions
      .map((version) => ({ version, statementIndex: statementIndexForVersion(version.bindingId) }))
      .filter((entry): entry is { version: typeof outsideVersions[number]; statementIndex: number } =>
        entry.statementIndex !== undefined && entry.statementIndex > ownerStatementIndex
      )
      .sort((left, right) => left.statementIndex - right.statementIndex)[0]?.version;
    const fallbackExitSourceOrder = moduleScalarCompilation?.scalarExecutionPositionByStatementIndex?.get(fallbackExitStatementIndex) ?? fallbackExitStatementIndex;
    if (rootScalarExecutionOrder) {
      return {
        scopeId,
        exitSourceOrder: rootScalarExecutionOrder.sourceOrderByStatementIndex.get(fallbackExitStatementIndex) ?? fallbackExitSourceOrder,
        entrySourceOrder: rootScalarExecutionOrder.sourceOrderByStatementIndex.get(ownerStatementIndex) ?? ownerStatementIndex,
        iterationBindingId: `binding:iteration:${ownerStatementId}`
      } as const;
    }
    const exitSourceOrder = after?.sourceOrder ?? fallbackExitSourceOrder;
    const entrySourceOrder = after
      ? after.sourceOrder - 0.5
      : before
        ? before.sourceOrder + 0.5
        : exitSourceOrder - 0.5;
    return {
      scopeId,
      exitSourceOrder,
      entrySourceOrder,
      iterationBindingId: `binding:iteration:${ownerStatementId}`
    } as const;
  };
  // A source-only value is available between executable events. The integer
  // event/control map intentionally collapses those sites into the next
  // boundary; using it for read prerequisites makes a prior Record value
  // appear simultaneous with its consuming next. Keep the existing value
  // owner projection for read targets and the integer clock for commit.
  const carryReadSourceOrder = (useStatementIndex:number) =>
    moduleScalarCompilation ? (sourceOrder:number) => moduleScalarCompilation.rootValueExecutionPositionForStatementIndex(sourceOrder,useStatementIndex) :
    sourceOrderByStatementIndex ? (sourceOrder:number) => sourceOrderByStatementIndex.get(sourceOrder) ?? sourceOrder : undefined;
  if (bindingVersionsBase && immutableCarryCompilation && scalarAnalysis && stableStatementIdByIndex) {
    for (const input of immutableCarryCompilation.carries) {
      if (!input.nextBindingId) continue;
      // Public Module operands have already crossed the runtime lowerer.
      // Only legacy source-local expressions still need source-order remapping.
      const runtimeNext=moduleScalarCompilation?.rootCarryScalarInitializers.get(input.nextBindingId);
      const runtimeSeed=moduleScalarCompilation?.rootCarryScalarInitializers.get(input.bindingId);
      const nextExpression = runtimeNext??scalarAnalysis.typedInitializerByBindingId.get(input.nextBindingId);
      const initializer = runtimeSeed??scalarAnalysis.typedInitializerByBindingId.get(input.bindingId);
      const ownerStatementId = stableStatementIdByIndex.get(input.ownerStatementIndex);
      if (!nextExpression || !initializer || !ownerStatementId) continue;
      const plan: import("../scalars/bindingVersions").ImmutableForGroupPlan = immutableForGroups.get(ownerStatementId) ?? {
        ownerStatementId,
        executionOwner: immutableExecutionOwnerFor(input.ownerStatementIndex, ownerStatementId),
        carries: []
      };
      const existing = plan.carries.find((carry) => carry.bindingId === input.bindingId);
      if (existing) continue;
      const seedReadOrder=carryReadSourceOrder(input.ownerStatementIndex),nextReadOrder=carryReadSourceOrder(input.nextSourceOrder);
      immutableForGroups.set(ownerStatementId, {
        ...plan,
        carries: [...plan.carries, {
          bindingId: input.bindingId,
          initializer: !runtimeSeed&&seedReadOrder
            ? remapTypedExpressionSourceOrders(initializer, seedReadOrder)
            : initializer,
          ...(input.nextBindingId ? { nextBindingId: input.nextBindingId } : {}),
          declaredType: input.declaredType,
          nextExpression: !runtimeNext&&nextReadOrder
            ? remapTypedExpressionSourceOrders(nextExpression, nextReadOrder)
            : nextExpression,
          nextSourceOrder: sourceOrderByStatementIndex?.get(input.nextSourceOrder) ?? input.nextSourceOrder
        }]
      });
    }
    for (const input of carryCollectionRuntime.carries) {
      const declaration = immutableCarryCompilation.declarations.find((candidate) => candidate.bindingId === input.bindingId);
      const ownerStatementId = declaration && stableStatementIdByIndex.get(declaration.ownerStatementIndex);
      if (!declaration || !ownerStatementId || !includeStatement(parsed.statements[declaration.ownerStatementIndex]!, declaration.ownerStatementIndex)) continue;
      const plan: import("../scalars/bindingVersions").ImmutableForGroupPlan = immutableForGroups.get(ownerStatementId) ?? {
        ownerStatementId,
        executionOwner: immutableExecutionOwnerFor(declaration.ownerStatementIndex, ownerStatementId),
        carries: []
      };
      const collectionCarries = [...(plan.collectionCarries ?? [])].filter((candidate) => candidate.bindingId !== input.bindingId);
      collectionCarries.push({
        ...input,
        nextSourceOrder: rootScalarExecutionOrder?.sourceOrderByStatementIndex.get(input.nextSourceOrder) ?? input.nextSourceOrder
      });
      immutableForGroups.set(ownerStatementId, { ...plan, collectionCarries });
    }
  }
  for (const [ownerStatementId, modulePlan] of moduleScalarCompilation?.immutableForGroups ?? []) {
    const existing = immutableForGroups.get(ownerStatementId);
    immutableForGroups.set(ownerStatementId, {
      ...modulePlan,
      ...(existing?.executionOwner ? { executionOwner: existing.executionOwner } : {}),
      carries: [...(existing?.carries ?? []), ...modulePlan.carries],
      ...(existing?.geometryCarries || modulePlan.geometryCarries
        ? { geometryCarries: [...(existing?.geometryCarries ?? []), ...(modulePlan.geometryCarries ?? [])] }
        : {}),
      ...(existing?.collectionCarries || modulePlan.collectionCarries
        ? { collectionCarries: [...(existing?.collectionCarries ?? []), ...(modulePlan.collectionCarries ?? [])] }
        : {}),
      ...(existing?.geometryCollectionCarries || modulePlan.geometryCollectionCarries
        ? { geometryCollectionCarries: [...(existing?.geometryCollectionCarries ?? []), ...(modulePlan.geometryCollectionCarries ?? [])] }
        : {})
    });
  }
  // Keep the source path receipt separate from live/captured geometry values.
  // A precompiled construction and the compatibility resolver can both prove
  // the same source binding without using a generated occurrence ID.
  const recordCarryGeometrySourceRead=(statementIndex:number,raw:string,sourceSpan:DslSpan|undefined,bindingId:BindingId)=>{
    if(!sourceSpan||sourceSpan.end-sourceSpan.start!==raw.length||!sourceLexicalNamespace)return;
    const reference=parseDslSourceReference(raw.trim());
    if(reference.kind!=="valid"||reference.reference.occurrenceIndex!==null)return;
    const lookup=resolveSourceLexicalPath(sourceLexicalNamespace,statementIndex,reference.reference.path);
    if(lookup.kind!=="resolved"||lookup.declaration.kind!=="carry"||bindingIdForStableStatementId(lookup.declaration.statementId)!==bindingId)return;
    const path=reference.reference.pathRange;
    const start=sourceSpan.start+raw.length-raw.trimStart().length;
    sourceCarryReferenceSites.push({statementIndex,span:{start:start+path.start,end:start+path.end},bindingId});
  };
  const geometryTargetForCarryExpression = (
    raw: string,
    statementIndex: number,
    carryBindingId: BindingId,
    sourceSpan?: { start: number; end: number }
  ): ScalarExpressionResolvedGeometryTarget | null => {
    const authoredEndpoint = options.stagedRootScalarReferenceRoles ? parseDslAuthoredEndpointReference(raw.trim()) : null;
    const parsedReference = authoredEndpoint ? { kind: "valid" as const, reference: authoredEndpoint }
      : parseDslSourceReference(raw.trim());
    if (parsedReference.kind !== "valid" || parsedReference.reference.occurrenceIndex !== null) return null;
    const iterationName = parsedReference.reference.path.segments.length === 1
      ? parsedReference.reference.path.segments[0]
      : undefined;
    if (iterationName && sourceLexicalNamespace) {
      const startScope = sourceLexicalNamespace.scopeIndex.scopeOfStatement.get(statementIndex);
      const iteration = startScope
        ? scopeChain(sourceLexicalNamespace.scopeIndex, startScope)
            .map((scopeId) => sourceLexicalNamespace!.scopeIndex.forGroupIterationSlots.get(scopeId))
            .find((candidate) => candidate?.name === iterationName && candidate.statementIndex < statementIndex)
        : undefined;
      const valueType = iteration?.valueType;
      const iterationStatementId = iteration && stableStatementIdByIndex?.get(iteration.statementIndex);
      if (iteration && iterationStatementId && valueType && isDslGeometryValueType(valueType)) {
        return {
          kind: "geometryValueForBinder",
          binderId: `binding:iteration:${iterationStatementId}`,
          statementId: iterationStatementId,
          statementIndex: iteration.statementIndex,
          geometryType: valueType.kind
        };
      }
    }
    const lookup = sourceLexicalNamespace
      ? resolveSourceLexicalPath(sourceLexicalNamespace, statementIndex, parsedReference.reference.path)
      : null;
    if (!lookup) return null;
    const stageSelectionFor = (ownerId: ElementId) => resolveTransformationStageSelection({
      useStatementIndex: statementIndex,
      ownerId,
      members: parsedReference.reference.property?.split(".") ?? [],
      recipes: compiled.transformationRecipes ?? []
    });
    const rawPointKey = parsedReference.reference.property === "start" || parsedReference.reference.property === "end"
      ? parsedReference.reference.property
      : undefined;
    const selectedGeometryProperty = (lookup.kind === "resolved" || lookup.kind === "invalidTraversal") && lookup.declaration.statementId
      ? stageSelectionFor(lookup.declaration.statementId).propertyPath.join(".")
      : undefined;
    const pointKey = rawPointKey ?? (selectedGeometryProperty === "start" || selectedGeometryProperty === "end"
      ? selectedGeometryProperty
      : undefined);
    if (options.stagedRootScalarReferenceRoles && pointKey && lookup.kind === "resolved") {
      const { declaration } = lookup;
      const receiver = declaration.statement;
      const receiverType = declaration.kind === "typedDeclaration" && receiver.kind === "typedDeclaration"
        ? dslRequiredValueTypeOf(receiver.valueType)?.kind
        : declaration.kind === "carry" && receiver.kind === "element"
          ? dslRequiredValueTypeOf(receiver.forCarries?.find(candidate => candidate.name === declaration.name)?.valueType)?.kind
          : declaration.kind === "geometry" && receiver.kind === "element" ? receiver.category : undefined;
      const pathReceiver = receiverType === "line" || receiverType === "path" || receiverType === "arc" || receiverType === "curve";
      if (receiverType === "point" || (pathReceiver && !authoredEndpoint)) {
        const propertySpan = parsedReference.reference.propertyRange;
        const logicalSpan = sourceSpan && propertySpan ? {
          start: sourceSpan.start + propertySpan.start, end: sourceSpan.start + propertySpan.end
        } : sourceSpan;
        carryCollectionDiagnostics.push({
          severity: "error",
          line: parsed.statements[statementIndex]?.line ?? 1,
          column: (logicalSpan?.start ?? 0) + 1,
          code: "invalid-source-reference",
          message: receiverType === "point" ? "点に始点・終点はありません。" : "始点・終点の参照には # を使用してください。",
          presentation: { key: "diagnostic.invalid-source-reference", parameters: { reference: raw.trim() } },
          ...(logicalSpan ? { logicalSpan } : {}),
          statementIndex
        });
        return null;
      }
    }
    const stagePathFor = (ownerId: ElementId) => stageSelectionFor(ownerId).stagePath;
    const propertyFieldPath = parsedReference.reference.property && !pointKey
      ? [parsedReference.reference.property]
      : [];
    if (lookup.kind === "invalidTraversal" && lookup.declaration.kind === "carry") {
      const carryPath = parsedReference.reference.path.segments.slice(1);
      const field = carryPath.length > 0
        ? immutableCarryCompilation?.declarations.find((candidate) =>
            candidate.ownerStatementIndex === lookup.declaration.statementIndex &&
            candidate.name === `${lookup.declaration.name}.${carryPath.join(".")}`
          )
        : undefined;
      const fieldType = dslRequiredValueTypeOf(field?.valueType);
      if (field && fieldType && isDslGeometryValueType(fieldType)) {
        return {
          kind: "geometryCarry",
          bindingId: field.bindingId,
          statementId: lookup.declaration.statementId,
          statementIndex: lookup.declaration.statementIndex,
          geometryType: fieldType.kind,
          ...(pointKey ? { pointKey } : {})
        };
      }
    }
    if (lookup.kind === "invalidTraversal" && (lookup.declaration.kind === "typedDeclaration" || lookup.declaration.kind === "recordValue") && parsedReference.reference.path.segments.length > 1) {
      const sourceStatement = lookup.declaration.statement as Extract<DslStatement, { kind: "typedDeclaration" }>;
      const recordType = dslRequiredValueTypeOf(sourceStatement.valueType);
      if (recordType?.kind === "record") {
        const recordDefinition = recordDefinitionForValueType(recordType, lookup.declaration.statementIndex);
        if (recordDefinition) {
          let currentDefinition = recordDefinition;
          let currentRaw = sourceStatement.initializer;
          let currentSpan = sourceStatement.payloadSpans.initializer!;
          const fieldPath = parsedReference.reference.path.segments.slice(1);
          for (const [index, fieldName] of fieldPath.entries()) {
            const field = parseRecordConstructorFields({ initializer: currentRaw, initializerSpan: currentSpan, definition: currentDefinition })?.fields.find((candidate) => candidate.fieldName === fieldName);
            if (!field) break;
            currentRaw = field.value;
            currentSpan = field.valueSpan;
            const fieldType = field.expectedType;
            if (index === fieldPath.length - 1 && isDslGeometryValueType(dslRequiredValueTypeOf(fieldType))) {
              return geometryTargetForCarryExpression(currentRaw, lookup.declaration.statementIndex, carryBindingId, currentSpan);
            }
            const nested = dslRequiredValueTypeOf(fieldType);
            if (!nested || nested.kind !== "record") break;
            currentDefinition = sourceLexicalNamespace!.recordSemanticAnalysis?.definitionsByStatementId.get(nested.identity ?? "") ?? currentDefinition;
          }
        }
      }
    }
    if (lookup.kind !== "resolved") return null;
    if (lookup.declaration.kind === "carry") {
      const carry = lookup.declaration.statement.kind === "element"
        ? lookup.declaration.statement.forCarries?.find((candidate) => candidate.name === lookup.declaration.name)
        : undefined;
      const valueType = dslRequiredValueTypeOf(carry?.valueType);
      if (propertyFieldPath.length > 0) {
        const field = immutableCarryCompilation?.declarations.find((candidate) =>
          candidate.ownerStatementIndex === lookup.declaration.statementIndex &&
          candidate.name === `${lookup.declaration.name}.${propertyFieldPath.join(".")}`
        );
        const fieldType = dslRequiredValueTypeOf(field?.valueType);
        if (field && fieldType && isDslGeometryValueType(fieldType)) {
          return {
            kind: "geometryCarry",
            bindingId: field.bindingId,
            statementId: lookup.declaration.statementId,
            statementIndex: lookup.declaration.statementIndex,
            geometryType: fieldType.kind
          };
        }
      }
      if (!valueType || !isDslGeometryValueType(valueType)) return null;
      const bindingId=bindingIdForStableStatementId(lookup.declaration.statementId);
      recordCarryGeometrySourceRead(statementIndex,raw,sourceSpan,bindingId);
      return {
        kind: "geometryCarry",
        bindingId,
        statementId: lookup.declaration.statementId,
        statementIndex: lookup.declaration.statementIndex,
        geometryType: valueType.kind,
        ...(pointKey ? { pointKey } : {})
      };
    }
    if (lookup.declaration.kind === "geometry") {
      const elementId = compiled.elementIdsByStatementIndex?.get(lookup.declaration.statementIndex);
      if (!elementId) return null;
      const geometryType = lookup.declaration.statement.kind === "element"
        ? lookup.declaration.statement.category === "point" ? "point" : lookup.declaration.statement.category === "line" ? "line" : "path"
        : "path";
      return {
        statementId: elementId,
        statementIndex: lookup.declaration.statementIndex,
        geometryType,
        stagePath: stagePathFor(elementId),
        ...(pointKey ? { pointKey } : {})
      };
    }
    if ((lookup.declaration.kind === "typedDeclaration" || lookup.declaration.kind === "recordValue") && propertyFieldPath.length > 0) {
      const sourceStatement = lookup.declaration.statement as Extract<DslStatement, { kind: "typedDeclaration" }>;
      const recordType = dslRequiredValueTypeOf(sourceStatement.valueType);
      if (recordType?.kind === "record") {
        const recordDefinition = recordDefinitionForValueType(recordType, lookup.declaration.statementIndex);
        if (recordDefinition) {
          let currentDefinition = recordDefinition;
          let currentRaw = sourceStatement.initializer;
          let currentSpan = sourceStatement.payloadSpans.initializer!;
          for (const [index, fieldName] of propertyFieldPath.entries()) {
            const field = parseRecordConstructorFields({ initializer: currentRaw, initializerSpan: currentSpan, definition: currentDefinition })?.fields.find((candidate) => candidate.fieldName === fieldName);
            if (!field) break;
            currentRaw = field.value;
            currentSpan = field.valueSpan;
            const fieldType = field.expectedType;
            if (index === propertyFieldPath.length - 1 && isDslGeometryValueType(dslRequiredValueTypeOf(fieldType))) {
              return geometryTargetForCarryExpression(currentRaw, lookup.declaration.statementIndex, carryBindingId, currentSpan);
            }
            const nested = dslRequiredValueTypeOf(fieldType);
            if (!nested || nested.kind !== "record") break;
            currentDefinition = sourceLexicalNamespace!.recordSemanticAnalysis?.definitionsByStatementId.get(nested.identity ?? "") ?? currentDefinition;
          }
        }
      }
    }
    if (lookup.declaration.kind === "typedDeclaration" && lookup.declaration.statement.kind === "typedDeclaration" &&
        isDslGeometryValueType(dslRequiredValueTypeOf(lookup.declaration.statement.valueType))) {
      const value = moduleSemanticCompilation?.geometryValuesByStatementIndex.get(lookup.declaration.statementIndex);
      if (!value) return null;
      // Reuse the compiled initializer target. Unwrapping the semantic backing
      // owner here discarded its captured recipe prefix at the carry boundary.
      const entry = (moduleScalarCompilation?.geometryValueProgram ?? compiled.geometryValueProgram ?? [])
        .find(candidate => candidate.sourceStatementId === value.statementId && candidate.occurrence.instancePath.length === 0);
      if (entry?.construction.kind === "reference" && entry.construction.target.kind !== "geometryInputTarget") {
        return { ...entry.construction.target, ...(pointKey ? { pointKey } : {}) };
      }
      return {
        kind: "geometryValue",
        occurrence: { sourceStatementId: value.statementId, instancePath: [] },
        statementId: value.statementId,
        statementIndex: value.statementIndex,
        geometryType: value.declaredInterfaceType,
        ...(pointKey ? { pointKey } : {})
      };
    }
    void carryBindingId;
    return null;
  };
  const rootExecutionOrderGeometryTarget = (
    target: ScalarExpressionResolvedGeometryTarget | null
  ): ScalarExpressionResolvedGeometryTarget | null => {
    if (!target || !rootScalarExecutionOrder) return target;
    const sourceOrderFor = (sourceOrder: number) =>
      rootScalarExecutionOrder.sourceOrderByStatementIndex.get(sourceOrder) ?? sourceOrder;
    if (target.kind === "forGroupOccurrence") {
      return {
        ...target,
        statementIndex: sourceOrderFor(target.statementIndex),
        targetSourceOrder: sourceOrderFor(target.targetSourceOrder),
        index: target.index ? remapTypedExpressionSourceOrders(target.index, sourceOrderFor) : null
      };
    }
    if (target.kind === "geometryCollectionIndex") {
      return {
        ...target,
        statementIndex: sourceOrderFor(target.statementIndex),
        targetSourceOrder: sourceOrderFor(target.targetSourceOrder),
        index: target.index ? remapTypedExpressionSourceOrders(target.index, sourceOrderFor) : null
      };
    }
    return { ...target, statementIndex: sourceOrderFor(target.statementIndex) };
  };
  const rootExecutionOrderTypedExpression = (expression: TypedScalarExpression): TypedScalarExpression =>
    rootScalarExecutionOrder
      ? remapTypedExpressionSourceOrders(
          expression,
          (sourceOrder) => rootScalarExecutionOrder.sourceOrderByStatementIndex.get(sourceOrder) ?? sourceOrder
        )
      : expression;
  type ImmutableCarryDeclaration = NonNullable<typeof immutableCarryCompilation>["declarations"][number];
  type ImmutableCarryNext = NonNullable<typeof immutableCarryCompilation>["nexts"][number];
  const capturedCarryGeometryValues = new Set<string>();
  const geometryCarryTargetPlanForAst = (
    node: ScalarExpressionAst,
    declaration: ImmutableCarryDeclaration,
    next: ImmutableCarryNext,
    branchPath: readonly string[] = []
  ): ImmutableGeometryCarryTargetPlan | null => {
    if (node.kind === "group") return geometryCarryTargetPlanForAst(node.expression, declaration, next, branchPath);
    if (node.kind === "valueIf") {
      if (!node.elseBranch) return null;
      const controllerId = geometryCarryControllerBindingIdByNode.get(geometryCarryControllerKey(declaration.bindingId, node));
      const condition = controllerId
        ? documentScalarAnalysis?.typedInitializerByBindingId.get(controllerId)
        : undefined;
      if (!condition || condition.type?.kind !== "boolean") return null;
      const thenTarget = geometryCarryTargetPlanForAst(node.thenBranch, declaration, next, [...branchPath, "if:then"]);
      const elseTarget = geometryCarryTargetPlanForAst(node.elseBranch, declaration, next, [...branchPath, "if:else"]);
      return thenTarget && elseTarget
        ? {
            kind: "if",
            condition: rootExecutionOrderTypedExpression(condition),
            thenTarget,
            elseTarget
          }
        : null;
    }
    if (node.kind === "valueMatch") {
      const controllerId = geometryCarryControllerBindingIdByNode.get(geometryCarryControllerKey(declaration.bindingId, node));
      const selector = controllerId
        ? documentScalarAnalysis?.typedInitializerByBindingId.get(controllerId)
        : undefined;
      if (selector?.kind !== "valueMatch" || selector.type?.kind !== "string") return null;
      const arms = node.arms.map((arm) => {
        const typedArm = selector.arms.find((candidate) => candidate.label === arm.label);
        const target = geometryCarryTargetPlanForAst(arm.expression, declaration, next, [...branchPath, `match:${arm.label}`]);
        return typedArm && target ? { label: arm.label, target } : null;
      });
      if (arms.some((arm) => arm === null) || arms.length !== selector.arms.length) return null;
      return {
        kind: "match",
        scrutinee: rootExecutionOrderTypedExpression(selector.scrutinee),
        arms: arms as { label: string; target: ImmutableGeometryCarryTargetPlan }[]
      };
    }
    if (node.kind === "call" || node.kind === "collectionIndex" || node.kind === "geometryProperty" || node.kind === "reference" || node.kind === "referenceAccess") {
      const declaredGeometryType = dslRequiredValueTypeOf(declaration.valueType);
      if (!declaredGeometryType || !isDslGeometryValueType(declaredGeometryType)) return null;
      const sourceStatementId = geometryCarryNextConstructionId(declaration.bindingId, branchPath);
      const selectedMember = moduleScalarCompilation?.geometryCarryPointCollectionTargets.get(sourceStatementId);
      if (selectedMember) return selectedMember;
      const sourceConstruction = moduleScalarCompilation?.geometryCarryOperandPrograms.get(sourceStatementId) ??
        buildRootGeometryValueProgram({
          values: locallyAnalyzedSourceSemanticCompilation?.geometryCarryOperandValues ?? [],
          elementIdByStatementIndex: compiled.elementIdsByStatementIndex ?? new Map()
        }).find((entry) => entry.sourceStatementId === sourceStatementId)?.construction;
      if (!sourceConstruction) return rootExecutionOrderGeometryTarget(geometryTargetForCarryExpression(
        controllerRawFor(next.expression, next.expressionSpan, node.span), next.statementIndex, declaration.bindingId, node.span
      ));
      const construction = captureGeometryCarryProgram(
        sourceConstruction, moduleScalarCompilation?.geometryValueProgram ?? compiled.geometryValueProgram ?? [],
        declaration.ownerStatementIndex, [], parsed.statements, capturedCarryGeometryValues
      );
      // Reference leaves already have a canonical target from the shared
      // Module/occurrence lowering. Keep it rather than re-resolving its name
      // through the non-indexed carry compatibility projection below.
      if (construction.kind === "reference" && construction.target.kind !== "geometryInputTarget") {
        if(construction.target.kind==="geometryCarry")recordCarryGeometrySourceRead(next.statementIndex,
          controllerRawFor(next.expression,next.expressionSpan,node.span),node.span,construction.target.bindingId);
        if (construction.target.kind === "forGroupOccurrence" && construction.target.index === null) {
          const target = construction.target;
          const local = geometryTargetForCarryExpression(
            controllerRawFor(next.expression, next.expressionSpan, node.span), next.statementIndex, declaration.bindingId, node.span
          );
          const owner = compiled.elementIdsByStatementIndex?.get(declaration.ownerStatementIndex);
          if (local && compiled.elements.find(element => element.id === target.templateElementId)?.parentGroupId === owner) {
            return rootExecutionOrderGeometryTarget(local);
          }
        }
        return rootExecutionOrderGeometryTarget(construction.target);
      }
      return {
        kind: "geometryValueConstruction",
        sourceStatementId,
        sourceStatementIndex: next.statementIndex,
        occurrence: { sourceStatementId, instancePath: [] },
        geometryType: declaredGeometryType.kind,
        construction
      };
    }
    const raw = controllerRawFor(next.expression, next.expressionSpan, node.span);
    return rootExecutionOrderGeometryTarget(
      geometryTargetForCarryExpression(raw, next.statementIndex, declaration.bindingId, node.span)
    );
  };
  const geometryTargetsInCarryPlan = (
    plan: ImmutableGeometryCarryTargetPlan
  ): readonly Exclude<ImmutableGeometryCarryTargetPlan, { kind: "if" | "match" }>[] => {
    if (plan.kind === "if") return [
      ...geometryTargetsInCarryPlan(plan.thenTarget),
      ...geometryTargetsInCarryPlan(plan.elseTarget)
    ];
    if (plan.kind === "match") return plan.arms.flatMap((arm) => geometryTargetsInCarryPlan(arm.target));
    return [plan];
  };
  const mapGeometryCarryPlanTargets = (
    plan: ImmutableGeometryCarryTargetPlan,
    mapTarget: (target: ScalarExpressionResolvedGeometryTarget) => ScalarExpressionResolvedGeometryTarget
  ): ImmutableGeometryCarryTargetPlan => {
    if (plan.kind === "if") return {
      ...plan,
      thenTarget: mapGeometryCarryPlanTargets(plan.thenTarget, mapTarget),
      elseTarget: mapGeometryCarryPlanTargets(plan.elseTarget, mapTarget)
    };
    if (plan.kind === "match") return {
      ...plan,
      arms: plan.arms.map((arm) => ({ ...arm, target: mapGeometryCarryPlanTargets(arm.target, mapTarget) }))
    };
    if (plan.kind === "geometryValueConstruction") return plan;
    return mapTarget(plan);
  };
  if (bindingVersionsBase && immutableCarryCompilation && sourceLexicalNamespace && stableStatementIdByIndex) {
    for (const declaration of immutableCarryCompilation.declarations) {
      const valueType = dslRequiredValueTypeOf(declaration.valueType);
      if (!valueType || !isDslGeometryValueType(valueType)) continue;
      // Definition-local carries are projected for each reachable Module
      // instance by compileModuleScalarRuntime, never as root loop plans.
      if (geometryArrayModuleOwnerIndexOf(parsed.statements, declaration.ownerStatementIndex) !== null) continue;
      const next = immutableCarryCompilation.nexts.find((candidate) =>
        candidate.ownerStatementIndex === declaration.ownerStatementIndex &&
        candidate.carryName === (declaration.fieldPath ? declaration.name.slice(0, declaration.name.indexOf(".")) : declaration.name) &&
        (candidate.fieldPath?.join(".") ?? "") === (declaration.fieldPath?.join(".") ?? "")
      );
      if (!next) continue;
      const initializerTarget = moduleScalarCompilation?.geometryCarryPointCollectionTargets.get(geometryCarrySeedOperandId(declaration.bindingId)) ??
        rootExecutionOrderGeometryTarget(
        geometryTargetForCarryExpression(declaration.initializer, declaration.ownerStatementIndex, declaration.bindingId, declaration.initializerSpan)
      );
      const parsedNext = parseScalarExpression(" ".repeat(next.expressionSpan.start) + next.expression, next.expressionSpan,
        { rolePostfix: options.stagedRootScalarReferenceRoles });
      const nextPlan = parsedNext.ast
        ? geometryCarryTargetPlanForAst(parsedNext.ast, declaration, next)
        : null;
      const ownerStatementId = stableStatementIdByIndex.get(declaration.ownerStatementIndex);
      const ownerStatementIndex = ownerStatementId === undefined
        ? undefined
        : [...stableStatementIdByIndex].find(([, statementId]) => statementId === ownerStatementId)?.[0];
      const ownerElementId = ownerStatementIndex === undefined
        ? undefined
        : compiled.elementIdsByStatementIndex?.get(ownerStatementIndex);
      const ownerExecutionPosition = ownerElementId
        ? rootScalarExecutionPositionByRuntimeElementId?.get(ownerElementId) ??
          moduleScalarCompilation?.scalarExecutionPositionByRuntimeElementId.get(ownerElementId)
        : undefined;
      const targetAvailableAt = (
        target: ScalarExpressionResolvedGeometryTarget | null | undefined,
        sourceOrder: number | undefined
      ): ScalarExpressionResolvedGeometryTarget | null | undefined =>
        target?.kind === "geometryValue" && sourceOrder !== undefined && target.statementIndex > sourceOrder
          ? { ...target, statementIndex: sourceOrder }
          : target;
      const loopEntryInitializerTarget = targetAvailableAt(initializerTarget, ownerExecutionPosition);
      const targetValueType = (target: Exclude<ImmutableGeometryCarryTargetPlan, { kind: "if" | "match" }>): import("./dslValueTypes").DslGeometryValueType =>
        target.kind === "geometryValueConstruction"
          ? { kind: target.geometryType }
          : { kind: target.pointKey ? "point" : target.geometryType };
      const initializerAssignable = loopEntryInitializerTarget && isDslValueTypeAssignable(targetValueType(loopEntryInitializerTarget), valueType);
      const loopNextTarget = nextPlan
        ? mapGeometryCarryPlanTargets(nextPlan, (target) => targetAvailableAt(
            target,
            rootScalarExecutionOrder?.sourceOrderByStatementIndex.get(next.statementIndex)
        ) as ScalarExpressionResolvedGeometryTarget)
        : null;
      const nextPlanTargets = loopNextTarget ? geometryTargetsInCarryPlan(loopNextTarget) : [];
      const nextAssignable = nextPlanTargets.length > 0 && nextPlanTargets.every((target) =>
        isDslValueTypeAssignable(targetValueType(target), valueType)
      );
      if (initializerTarget && !initializerAssignable) {
        carryCollectionDiagnostics.push({
          severity: "error",
          line: parsed.statements[declaration.ownerStatementIndex]?.line ?? 1,
          column: declaration.initializerSpan.start + 1,
          code: "carry-geometry-type-mismatch",
          message: `carry「${declaration.name}」の geometry initializer は宣言された型と一致する必要があります。`,
          presentation: {
            key: "diagnostic.carry-geometry-type-mismatch",
            parameters: { name: declaration.name, position: "initializer" }
          },
          logicalSpan: declaration.initializerSpan,
          statementIndex: declaration.ownerStatementIndex
        });
      }
      if (nextPlan && !nextAssignable) {
        carryCollectionDiagnostics.push({
          severity: "error",
          line: parsed.statements[next.statementIndex]?.line ?? 1,
          column: next.expressionSpan.start + 1,
          code: "carry-geometry-type-mismatch",
          message: `carry「${declaration.name}」の geometry next は宣言された型と一致する必要があります。`,
          presentation: {
            key: "diagnostic.carry-geometry-type-mismatch",
            parameters: { name: declaration.name, position: "next" }
          },
          logicalSpan: next.expressionSpan,
          statementIndex: next.statementIndex
        });
      }
      if (!loopEntryInitializerTarget || !loopNextTarget || !initializerAssignable || !nextAssignable || !ownerStatementId) continue;
      const plan: import("../scalars/bindingVersions").ImmutableForGroupPlan = immutableForGroups.get(ownerStatementId) ?? {
        ownerStatementId,
        executionOwner: immutableExecutionOwnerFor(declaration.ownerStatementIndex, ownerStatementId),
        carries: []
      };
      const geometryCarries = [...(plan.geometryCarries ?? []), {
        bindingId: declaration.bindingId,
        declaredType: valueType,
        initializerTarget: loopEntryInitializerTarget,
        nextTarget: loopNextTarget,
        nextSourceOrder: rootScalarExecutionOrder?.sourceOrderByStatementIndex.get(next.statementIndex) ?? next.statementIndex
      }];
      immutableForGroups.set(ownerStatementId, { ...plan, geometryCarries });
    }
    for (const declaration of immutableCarryCompilation.declarations) {
      const valueType = dslRequiredValueTypeOf(declaration.valueType);
      if (!valueType || !isDslArrayValueType(valueType) || !isDslGeometryValueType(valueType.elementType)) continue;
      const next = immutableCarryCompilation.nexts.find((candidate) =>
        candidate.ownerStatementIndex === declaration.ownerStatementIndex &&
        candidate.carryName === (declaration.fieldPath ? declaration.name.slice(0, declaration.name.indexOf(".")) : declaration.name) &&
        (candidate.fieldPath?.join(".") ?? "") === (declaration.fieldPath?.join(".") ?? "")
      );
      const ownerStatementId = stableStatementIdByIndex.get(declaration.ownerStatementIndex);
      const ownerStatement = parsed.statements[declaration.ownerStatementIndex];
      if (!next || !ownerStatementId || !ownerStatement || !includeStatement(ownerStatement, declaration.ownerStatementIndex)) continue;
      const initializer = geometryCollectionSourceForRaw(declaration.initializer, declaration.ownerStatementIndex, new Set(), valueType, undefined, undefined, `${carryCollectionIdForDeclaration(declaration)}:initializer`);
      const nextSource = geometryCollectionSourceForRaw(next.expression, next.statementIndex, new Set(), valueType, undefined, undefined, `${carryCollectionIdForDeclaration(declaration)}:next`);
      const initializerAssignable = initializer && isDslValueTypeAssignable(initializer.valueType, valueType);
      const nextAssignable = nextSource && isDslValueTypeAssignable(nextSource.valueType, valueType);
      if (!initializer || !initializerAssignable) {
        carryCollectionDiagnostics.push({
          severity: "error",
          line: parsed.statements[declaration.ownerStatementIndex]?.line ?? 1,
          column: declaration.initializerSpan.start + 1,
          code: "carry-collection-expression-invalid",
          message: `carry「${declaration.name}」の geometry collection initializer/next は宣言された collection 型と一致する必要があります。`,
          presentation: {
            key: "diagnostic.carry-collection-expression-invalid",
            parameters: { name: declaration.name, collectionKind: "geometry collection" }
          },
          logicalSpan: declaration.initializerSpan,
          statementIndex: declaration.ownerStatementIndex
        });
      }
      if (!nextSource || !nextAssignable) {
        carryCollectionDiagnostics.push({
          severity: "error",
          line: parsed.statements[next.statementIndex]?.line ?? 1,
          column: next.expressionSpan.start + 1,
          code: "carry-collection-expression-invalid",
          message: `carry「${declaration.name}」の geometry collection next は宣言された collection 型と一致する必要があります。`,
          presentation: {
            key: "diagnostic.carry-collection-expression-invalid",
            parameters: { name: declaration.name, collectionKind: "geometry collection" }
          },
          logicalSpan: next.expressionSpan,
          statementIndex: next.statementIndex
        });
      }
      if (!initializer || !initializerAssignable || !nextSource || !nextAssignable) {
        continue;
      }
      const plan: import("../scalars/bindingVersions").ImmutableForGroupPlan = immutableForGroups.get(ownerStatementId) ?? {
        ownerStatementId,
        executionOwner: immutableExecutionOwnerFor(declaration.ownerStatementIndex, ownerStatementId),
        carries: []
      };
      const geometryCollectionCarries = [...(plan.geometryCollectionCarries ?? [])].filter((candidate) => candidate.bindingId !== declaration.bindingId);
      geometryCollectionCarries.push({
        bindingId: declaration.bindingId,
        collectionValueId: carryCollectionIdForDeclaration(declaration),
        initializer: initializer.source,
        next: nextSource.source,
        declaredType: valueType,
        nextSourceOrder: rootScalarExecutionOrder?.sourceOrderByStatementIndex.get(next.statementIndex) ?? next.statementIndex
      });
      immutableForGroups.set(ownerStatementId, { ...plan, geometryCollectionCarries });
    }
  }
  const moduleForGroupExecutionOwnersByStatementId = new Map<string, Extract<import("../scalars/bindingVersions").BindingControlOwner, { kind: "forGroup" }>>();
  for (const owner of moduleScalarCompilation?.forGroupMutationOwnerByElementId.values() ?? []) {
    moduleForGroupExecutionOwnersByStatementId.set(owner.ownerStatementId, {
      kind: "forGroup",
      ownerStatementId: owner.ownerStatementId,
      scopeId: owner.scopeId,
      exitSourceOrder: owner.exitSourceOrder,
      ...(owner.entrySourceOrder !== undefined ? { entrySourceOrder: owner.entrySourceOrder } : {}),
      ...(owner.iterationBindingId ? { iterationBindingId: owner.iterationBindingId } : {})
    });
  }
  const orderedRecordCarryAncestorIds = new Set<string>();
  // An ordered immutable carry executes within all of its enclosing
  // lexical loop frames, including an otherwise ordinary outer range with
  // no local const/carry of its own. Publish those canonical owner scopes,
  // not just the innermost carry owner; otherwise its binder is absent from
  // native validation and the seed cannot read the actual outer frame.
  if(bindingVersionsBase&&bindingControlMetadata&&sourceLexicalNamespace&&stableStatementIdByIndex&&sourceOrderByStatementIndex){
    for(const plan of [...immutableForGroups.values()]){
      const control=plan.executionOwner&&bindingControlMetadata.get(plan.executionOwner.scopeId);
      if(!control)continue;
      const carryBindings=new Set(plan.carries.flatMap(carry=>[carry.bindingId,carry.nextBindingId].filter((id):id is string=>!!id)));
      const readBindings=new Set(scalarAnalysis?.bindingAnalysis.initializerReferences.flatMap(reference=>
        carryBindings.has(reference.fromBindingId)&&reference.resolution.kind==="resolved"?[reference.resolution.binding.id]:[])??[]);
      const loops:Extract<import("../scalars/bindingVersions").BindingControlOwner,{kind:"forGroup"}>[] = control.ownerChain.filter((owner:import("../scalars/bindingVersions").BindingControlOwner)=>owner.kind==="forGroup");
      let first=loops.findIndex(owner=>readBindings.has(owner.iterationBindingId??`binding:iteration:${owner.ownerStatementId}`));
      let requiredParentId: string | undefined;
      let promotedRecordParentId: string | undefined;
      // A Record field in an ordered child requires the validated enclosing
      // execution frame even if the carry seed/next does not directly read
      // the outer binder. Restrict this to an authored required literal
      // Record child of one root/Example static loop; preserve the existing
      // generic dispatcher for the other #2556 lanes.
      if(loops.length===2 && (plan.carries.length || plan.geometryCarries?.length ||
        plan.collectionCarries?.length || plan.geometryCollectionCarries?.length) &&
        iterationRecordProjections.has(plan.ownerStatementId) && !authoredOrderedRecordSources.has(plan.ownerStatementId)){
        const [outer,inner]=loops;
        const evidence=nestedRecordEvidence??=nestedRecordCensus();
        const parent=evidence.elementsById.get(outer.ownerStatementId);
        const child=evidence.elementsById.get(inner.ownerStatementId);
        const parentScope=sourceLexicalNamespace.scopeIndex.scopes.get(outer.scopeId);
        const childScope=sourceLexicalNamespace.scopeIndex.scopes.get(inner.scopeId);
        // Use the same transparent lexical block kinds as compiler
        // blockContextOf; a namespace/extract has no execution owner.
        const executableParentScope=childScope&&scopeChain(sourceLexicalNamespace.scopeIndex,childScope.id)
          .slice(1).map(id=>sourceLexicalNamespace.scopeIndex.scopes.get(id))
          .find(scope=>scope?.kind!=="namespace"&&scope?.kind!=="extract");
        if(inner.ownerStatementId===plan.ownerStatementId && parent?.type==="forGroup" && child?.type==="forGroup" &&
          !parent.parentGroupId && !parent.carries?.length && child.parentGroupId===parent.id &&
          parentScope && executableParentScope?.id===parentScope.id &&
          !evidence.cyclic && !evidence.nonLeafLoops.has(child.id) &&
          (!parent.iterationSource || staticRootLiteralRecordParent(parent))){
          first=0;
          requiredParentId=parent.id;
          if(parent.iterationSource)promotedRecordParentId=parent.id;
        }
      }
      if(first<0)continue;
      for(const owner of loops.slice(first)){
        if(immutableForGroups.has(owner.ownerStatementId)||moduleForGroupExecutionOwnersByStatementId.has(owner.ownerStatementId))continue;
        const scope=sourceLexicalNamespace.scopeIndex.scopes.get(owner.scopeId),opening=scope?.openingStatementIndex;
        if(!scope||opening==null||stableStatementIdByIndex.get(opening)!==owner.ownerStatementId||
          compiled.elementIdsByStatementIndex?.get(opening)!==owner.ownerStatementId||
          (nestedRecordEvidence??=nestedRecordCensus()).elementsById.get(owner.ownerStatementId)?.type!=="forGroup")continue;
        const entry=sourceOrderByStatementIndex.get(opening),exit=sourceOrderByStatementIndex.get(scope.exitStatementIndex);
        if(entry===undefined||exit===undefined||entry>exit||exit!==owner.exitSourceOrder)continue;
        immutableForGroups.set(owner.ownerStatementId,{ownerStatementId:owner.ownerStatementId,
          executionOwner:{scopeId:owner.scopeId,entrySourceOrder:entry,exitSourceOrder:exit,
            iterationBindingId:owner.iterationBindingId??`binding:iteration:${owner.ownerStatementId}`},carries:[]});
      }
      const admittedParent=requiredParentId&&immutableForGroups.get(requiredParentId);
      if(requiredParentId && admittedParent && plan.executionOwner && admittedParent.executionOwner &&
        !admittedParent.carries.length&&!admittedParent.geometryCarries?.length&&!admittedParent.collectionCarries?.length&&
        !admittedParent.geometryCollectionCarries?.length &&
        admittedParent.executionOwner.entrySourceOrder!==undefined && plan.executionOwner.entrySourceOrder!==undefined &&
        admittedParent.executionOwner.entrySourceOrder<plan.executionOwner.entrySourceOrder &&
        plan.executionOwner.exitSourceOrder<=admittedParent.executionOwner.exitSourceOrder){
        immutableForGroups.set(plan.ownerStatementId,{...plan,executionOwner:{...plan.executionOwner,
          requiredDirectParentOwnerStatementId:requiredParentId}});
        if(promotedRecordParentId===requiredParentId){
          orderedRecordCarryAncestorIds.add(requiredParentId);
          nestedLiteralRecordParents.add(requiredParentId);
        }
      }
    }
  }
  // A plain authored range nested in an ordered literal-record loop enters
  // that loop's scheduler too. Give it the existing empty immutable plan,
  // using the same selected timeline as the generated drawable slots.
  if (bindingVersionsBase && sourceOrderByStatementIndex && sourceLexicalNamespace && stableStatementIdByIndex) {
    const runtimePositions = moduleScalarCompilation?.scalarExecutionPositionByRuntimeElementId ??
      rootScalarExecutionPositionByRuntimeElementId;
    const authoredElementIds = compiled.elementIdsByStatementIndex;
    const loops = new Map(compiled.elements.filter((element) => element.type === "forGroup").map((element) => [element.id, element] as const));
    const scopes = sourceLexicalNamespace.scopeIndex.scopes;
    for (const element of loops.values()) {
      if (!element.parentGroupId || element.iterationSource || element.carries?.length ||
          immutableForGroups.has(element.id) || moduleScalarCompilation?.forGroupMutationOwnerByElementId.has(element.id)) continue;
      const parent = loops.get(element.parentGroupId);
      if (!parent?.carries?.length || parent.parentGroupId || !iterationRecordProjections.has(parent.id) ||
          !immutableForGroups.has(parent.id)) continue;
      const scopeId = `for:${element.id}`;
      const scope = scopes.get(scopeId);
      const parentScope = scopes.get(`for:${parent.id}`);
      const opening = scope?.openingStatementIndex;
      const parentOpening = parentScope?.openingStatementIndex;
      if (!scope || !parentScope || opening == null || parentOpening == null ||
          scope.parentId !== parentScope.id ||
          stableStatementIdByIndex.get(opening) !== element.id || authoredElementIds?.get(opening) !== element.id ||
          stableStatementIdByIndex.get(parentOpening) !== parent.id || authoredElementIds.get(parentOpening) !== parent.id ||
          parentOpening >= opening || scope.exitStatementIndex >= parentScope.exitStatementIndex) continue;
      const entrySourceOrder = sourceOrderByStatementIndex.get(opening);
      const exitSourceOrder = sourceOrderByStatementIndex.get(scope.exitStatementIndex);
      const parentEntry = runtimePositions?.get(parent.id);
      const parentExit = sourceOrderByStatementIndex.get(parentScope.exitStatementIndex);
      if (entrySourceOrder === undefined || exitSourceOrder === undefined ||
          parentEntry === undefined || parentExit === undefined ||
          runtimePositions?.get(element.id) !== entrySourceOrder ||
          parentEntry >= entrySourceOrder || entrySourceOrder > exitSourceOrder || exitSourceOrder > parentExit) continue;
      const iterationBindingId = `binding:iteration:${element.id}`;
      const existingOwner = bindingControlMetadata?.get(scopeId)?.ownerChain.find((owner: import("../scalars/bindingVersions").BindingControlOwner) =>
        owner.kind === "forGroup" && owner.ownerStatementId === element.id
      );
      if (existingOwner && (existingOwner.kind !== "forGroup" || existingOwner.scopeId !== scopeId ||
          existingOwner.exitSourceOrder !== exitSourceOrder ||
          (existingOwner.iterationBindingId !== undefined && existingOwner.iterationBindingId !== iterationBindingId))) continue;
      immutableForGroups.set(element.id, {
        ownerStatementId: element.id,
        executionOwner: { scopeId, entrySourceOrder, exitSourceOrder, iterationBindingId },
        carries: []
      });
    }
  }
  const bindingVersions: BindingVersionGraph | undefined = bindingVersionsBase
    ? {
        ...bindingVersionsBase,
        ...(moduleForGroupExecutionOwnersByStatementId.size
          ? { moduleForGroupExecutionOwnersByStatementId }
          : {}),
        ...(immutableForGroups.size ? { immutableForGroups } : {})
      }
    : undefined;
  const optionalRecordOwners: OptionalRecordIterationAuthority["owners"][number][] = [];
  const optionalRecordSchemaIds = new Set<string>();
  // Collection statement-for sources use the same source declaration and
  // collection runtime IDs as ordinary collection indexing. Keep this join on
  // the compiled element so every evaluation host receives identical,
  // already-resolved metadata and no runtime reparses the header text.
  if (sourceLexicalNamespace && stableStatementIdByIndex && sourceLexicalNamespace.geometryArraySemanticAnalysis) {
    const collectionValueIds = new Set([
      ...(scalarProgram?.collectionValues ?? []).map((value) => value.valueId),
      ...carryCollectionRuntime.carries.map((value) => value.collectionValueId),
      ...sourceLexicalNamespace.geometryArraySemanticAnalysis.genericValues.map((value) => value.statementId),
      ...sourceLexicalNamespace.geometryArraySemanticAnalysis.values.map((value) => value.statementId)
    ]);
    const geometryCarryCollectionValueIds = new Set([...immutableForGroups.values()]
      .flatMap(plan => (plan.geometryCollectionCarries ?? []).map(carry => carry.collectionValueId)));
    const literalCollectionValueIds = new Set((scalarProgram?.collectionValues ?? [])
      .filter((value) => value.kind === "literal").map((value) => value.valueId));
    const readOptionalIterationFields = new Set(optionalRootIterationRecordProjections.size ? [
      ...numericBindingCompilation?.sourcesByOccurrenceKey.values() ?? [],
      ...(moduleScalarCompilation?.materializedNumericBindings.map(entry => entry.binding) ?? [])
    ].flatMap(({ typedExpression }) => typedExpression?.kind === "binary" && typedExpression.operator === "??" &&
        typedExpression.left.kind === "reference" && typedExpression.left.bindingId
          ? [typedExpression.left.bindingId] : []) : []);
    const selectedRecordLoopOwners=new Set((scalarProgram?.collectionValues??[]).flatMap(node=>
      node.kind==="loopMemberRecord"?[node.runtime.binderOwnerElementId]:[]));
    for(const site of moduleSemanticCompilation?.rootScalarExpressionsByStatementId.values()??[])
      for(const read of site.expression.loopMemberReferences??[])
        if(read.target.moduleDefinitionStatementIndex===null&&dslRequiredValueTypeOf(read.target.valueType)?.kind==="record"){
          const id=compiled.elementIdsByStatementIndex?.get(read.target.binderStatementIndex);
          if(id&&stableStatementIdByIndex.get(read.target.binderStatementIndex)===read.target.binderOwnerStatementId)selectedRecordLoopOwners.add(id);
        }
    compiled.elements = compiled.elements.map((element) => {
      if (element.type !== "forGroup" || !element.iterationSource) return element;
      const statementIndex = [...(compiled.elementIdsByStatementIndex ?? new Map())]
        .find(([, elementId]) => elementId === element.id)?.[0];
      if (statementIndex === undefined) return element;
      const parsedSource = parseDslSourceReference(element.iterationSource);
      if (parsedSource.kind !== "valid") return element;
      const sourcePath = parsedSource.reference.path;
      const lookup = resolveSourceLexicalPath(sourceLexicalNamespace, statementIndex, sourcePath);
      if (lookup.kind !== "resolved") return element;
      const declaration = lookup.declaration;
      const valueType = sourceDeclaredValueTypeForDeclaration(declaration,stableStatementIdByIndex.get(declaration.statementIndex));
      if (!valueType || valueType.kind !== "array") return element;
      const valueId = declaration.kind === "carry"
        ? immutableCarryCollectionValueId(bindingIdForStableStatementId(declaration.statementId))
        : declaration.statementId;
      const elementType = scalarExpressionTypeOfDslValueType(valueType.elementType);
      // Root/Example geometry carries use their existing immutable plan,
      // not a synthetic static collection. Other receipt lanes are unchanged.
      if (!collectionValueIds.has(valueId) &&
          !(declaration.kind === "carry" && isDslGeometryValueType(valueType.elementType) &&
            geometryCarryCollectionValueIds.has(valueId) &&
            geometryArrayModuleOwnerIndexOf(parsed.statements, declaration.statementIndex) === null)) return element;
      if (declaration.kind === "typedDeclaration" &&
          (valueType.elementType.kind === "point" || valueType.elementType.kind === "line" || valueType.elementType.kind === "path") &&
          parsedSource.reference.occurrenceIndex === null) {
        // The loop consumes the same resolved geometry collection as direct
        // indexing. Publish its existing node before publishing the element.
        geometryCollectionNodeForValueId(valueId);
      } else if (declaration.kind === "typedDeclaration" && parsedSource.reference.occurrenceIndex === null &&
          isDslOptionalValueType(valueType.elementType) && isDslGeometryValueType(valueType.elementType.valueType)) {
        optionalGeometryIterationSourceFor(valueId, valueType.elementType.valueType.kind);
      }
      const hasLiteralRootRecordProjection = bindingVersionsBase && !element.carries?.length &&
        (!immutableForGroups.has(element.id) || orderedRecordCarryAncestorIds.has(element.id)) &&
        !moduleScalarCompilation?.forGroupMutationOwnerByElementId.has(element.id) &&
        literalRootIterationRecordProjections.has(element.id);
      const optionalProjection = optionalRootIterationRecordProjections.get(element.id);
      const optionalFields = optionalProjection?.fields.filter(field => readOptionalIterationFields.has(field.bindingId));
      const activeOptionalProjection = bindingVersions && optionalProjection && optionalFields?.length
        ? { ...optionalProjection, fields: optionalFields } : undefined;
      let iterationRecordProjection = activeOptionalProjection ?? (element.carries?.length
          ? (literalCollectionValueIds.has(valueId)||authoredOrderedRecordSources.has(element.id))?iterationRecordProjections.get(element.id):undefined
          : hasLiteralRootRecordProjection ? literalRootIterationRecordProjections.get(element.id) : undefined);
      const numericIterationValueId = directNumericRecordIterationValueIdFor(valueId);
      let iterationSourceValueId = hasLiteralRootRecordProjection && iterationRecordProjection &&
        literalCollectionValueIds.has(numericIterationValueId) ? numericIterationValueId : valueId;
      // The root loop uses the same selected binder and nominal Record
      // reference roster as a materialized Module loop. Derive each alias
      // from its lexical iteration identity, not its spelling.
      const semanticSource=sourceLexicalNamespace.geometryArraySemanticAnalysis?.genericValuesByStatementId.get(valueId);
      const frameNominal=dslRequiredValueTypeOf(semanticSource?.valueType.elementType);
      let canonicalFrame=false;
      if(bindingVersions&&scalarProgram&&frameNominal?.kind==="record"&&frameNominal.identity&&semanticSource?.value){
        const binderId=recordIterationBinderValueIdFor(`binding:iteration:${element.id}`);
        const aliases=[...(sourceLexicalNamespace.recordSemanticAnalysis?.valuesByStatementId.values()??[])].filter(alias=>
          alias.reference?.iterationStatementId===element.id&&alias.typeIdentity===frameNominal.identity&&
          alias.reference.targetTypeIdentity===frameNominal.identity&&!alias.constructor&&!alias.valueExpression);
        const graph=scalarProgram.collectionValues??[];
        const aliasIds=new Set(aliases.map(alias=>recordValueCollectionIdFor([],alias.statementId)));
        const selectedLoopMember=selectedRecordLoopOwners.has(element.id);
        const cardinalityFrame=nestedLiteralRecordParents.has(element.id)&&semanticSource.value.kind==="literal"&&
          semanticSource.valueType.elementType.kind==="record";
        if(cardinalityFrame||selectedLoopMember||iterationRecordProjection||aliasIds.size&&graph.some(node=>node.kind==="alias"&&aliasIds.has(node.targetValueId)||node.kind==="recordField"&&aliasIds.has(node.sourceValueId))){
          const declarations=new Map<string,RecordIterationAuthoredArray>();
          for(const source of sourceLexicalNamespace.geometryArraySemanticAnalysis?.genericValues??[]){
            if(source.ownerModuleDefinitionStatementIndex===null)declarations.set(source.statementId,{valueId:source.statementId,source,path:[],records:sourceLexicalNamespace.recordSemanticAnalysis});
          }
          const selectedProjection=!isDslOptionalValueType(semanticSource.valueType.elementType)?projectSelectedRecordIterationSource(graph,declarations,valueId,frameNominal.identity,authoredOrderedRecordSources.has(element.id)?"ordered-root":!element.parentGroupId?"selected-or-static-alias":"selected"):null;
          if(selectedProjection){
            const nodes=new Map(selectedProjection.map(node=>[node.valueId,node]));
            for(const aliasId of aliasIds)nodes.set(aliasId,{valueId:aliasId,kind:"alias",targetValueId:binderId});
            scalarProgram={...scalarProgram,collectionValues:[...nodes.values()]};
            canonicalFrame=true;iterationSourceValueId=valueId;
            if(iterationRecordProjection)iterationRecordProjection={typeIdentity:frameNominal.identity,fields:iterationRecordProjection.fields};
          }
          const members=semanticSource.value.kind==="literal"?recordIterationLiteralMembers(valueId,semanticSource.value,sourceLexicalNamespace.recordSemanticAnalysis,frameNominal.identity,
            isDslOptionalValueType(semanticSource.valueType.elementType)):null;
          const refs=members?.map(member=>({kind:"recordReference" as const,typeIdentity:frameNominal.identity!,
            targetValueId:recordValueCollectionIdFor([],member.kind==="none"?member.statementId:member.value.statementId),
            origin:member.kind==="none"?"none" as const:member.inline?"inline" as const:"named" as const,
            explicitNone:member.kind==="none"}));
          const nodes=new Map(graph.map(node=>[node.valueId,node]));
          if(refs?.every(member=>member.explicitNone||nodes.has(member.targetValueId))&&nodes.has(valueId)&&(cardinalityFrame||refs.length>0||aliasIds.size>0||!!iterationRecordProjection)){
            for(const member of refs)if(member.explicitNone&&!nodes.has(member.targetValueId))nodes.set(member.targetValueId,{kind:"none",valueId:member.targetValueId});
            nodes.set(valueId,{valueId,kind:"literal",members:refs.map(({kind,typeIdentity,targetValueId,origin})=>({kind,typeIdentity,targetValueId,origin}))});
            for(const valueId of aliasIds)nodes.set(valueId,{valueId,kind:"alias",targetValueId:binderId});
            scalarProgram={...scalarProgram,collectionValues:[...nodes.values()]};
            canonicalFrame=true;
            iterationSourceValueId=valueId;
            if(iterationRecordProjection)iterationRecordProjection={typeIdentity:frameNominal.identity,fields:iterationRecordProjection.fields};
          }
        }
      }
      if (authoredOrderedRecordSources.has(element.id) && !canonicalFrame) iterationRecordProjection = undefined;
      const wholeCandidates = !canonicalFrame && bindingVersions ? rootOptionalRecordCandidates.get(element.id) : undefined;
      const wholeSource = wholeCandidates && optionalRootSourceAuthority.get(element.id);
      const wholeAlias = wholeCandidates && wholeSource && (() => {
        const collections = scalarProgram?.collectionValues ?? [];
        const coalesces = collections.flatMap(node =>
          node.kind === "coalesce" ? [{ valueId: node.valueId, leftValueId: node.leftValueId }] : []
        );
        const reached = wholeCandidates.flatMap(candidate => {
          const lhsIds = new Set(collections.flatMap(node => node.kind === "alias" &&
            node.targetValueId === candidate.aliasValueId ? [node.valueId] : []));
          const uses = coalesces.filter(use => lhsIds.has(use.leftValueId));
          return uses.length ? [{ candidate, uses }] : [];
        });
        // The bounded contract borrows one authored alias, regardless of other
        // declarations that never reach this whole-value consumer.
        if (reached.length !== 1) return false;
        const { candidate, uses } = reached[0]!;
        const aliasValueId = rootIterationRecordAliasValueId(wholeSource.ownerId, candidate.aliasStatementId);
        for (const use of uses) rootIterationRecordAliasTargets.set(use.leftValueId, aliasValueId);
        rootOptionalRecordIterations.push({
          ...candidate,
          aliasValueId,
          elementId: element.id,
          ownerId: wholeSource.ownerId,
          iterationBindingId: `binding:iteration:${wholeSource.ownerId}`,
          sourceStatementId: wholeSource.sourceValueId,
          sourceValueId: wholeSource.sourceValueId,
          source: wholeSource.source,
          sourceOrder: rootScalarExecutionOrder?.sourceOrderByStatementIndex.get(declaration.statementIndex) ?? declaration.statementIndex,
          typeIdentity: wholeSource.typeIdentity
        });
        return {
          aliasStatementId: candidate.aliasStatementId,
          coalesceUses: uses,
          explicitNoneOrdinals: candidate.explicitNoneOrdinals
        };
      })();
      if (activeOptionalProjection && iterationRecordProjection) {
        const authority = optionalRootSourceAuthority.get(element.id);
        if (!authority) throw new Error("optional Record iteration lost its lexical Source authority");
        const { statementIndex: sourceStatementIndex, ...owner } = authority;
        optionalRecordOwners.push({
          ...owner,
          sourceOrder: rootScalarExecutionOrder?.sourceOrderByStatementIndex.get(sourceStatementIndex) ?? sourceStatementIndex
        });
        optionalRecordSchemaIds.add(authority.typeIdentity);
      }
      return {
        ...element,
        iterationSourceValueId,
        iterationSourceOrder: rootScalarExecutionOrder?.sourceOrderByStatementIndex.get(declaration.statementIndex) ?? declaration.statementIndex,
        iterationElementValueType: canonicalFrame && semanticSource ? semanticSource.valueType.elementType
          : iterationRecordProjection && valueType.elementType.kind === "record"
          ? { ...valueType.elementType, identity: iterationRecordProjection.typeIdentity }
          : (iterationRecordProjection?.optionalMemberValueIds || wholeAlias) && isDslOptionalValueType(valueType.elementType) &&
            valueType.elementType.valueType.kind === "record"
            ? { ...valueType.elementType, valueType: {
                ...valueType.elementType.valueType, identity: wholeSource?.typeIdentity ?? iterationRecordProjection!.typeIdentity
              } }
            : valueType.elementType,
        ...(iterationRecordProjection ? { iterationRecordProjection } : {}),
        ...(wholeAlias ? { rootOptionalRecordUse: wholeAlias } : {}),
        ...(elementType ? { iterationElementType: elementType } : {})
      };
    });
  }
  if (bindingVersions && moduleScalarCompilation?.moduleRequiredRecordCallerAuthority.length) {
    bindingVersions.moduleRequiredRecordCallerAuthority = moduleScalarCompilation.moduleRequiredRecordCallerAuthority;
  }
  if (bindingVersions && moduleScalarCompilation?.moduleOptionalRecordCallerAuthority.length) {
    bindingVersions.moduleOptionalRecordCallerAuthority = moduleScalarCompilation.moduleOptionalRecordCallerAuthority;
  }
  if (bindingVersions && rootOptionalRecordIterations.length) {
    bindingVersions.rootOptionalRecordIterations = rootOptionalRecordIterations;
    if (scalarProgram?.collectionValues) scalarProgram = {
      ...scalarProgram,
      collectionValues: scalarProgram.collectionValues.map(node => {
        const target = rootIterationRecordAliasTargets.get(node.valueId);
        return node.kind === "alias" && target !== undefined ? { ...node, targetValueId: target } : node;
      })
    };
  }
  if (bindingVersions && moduleScalarCompilation?.moduleLocalOptionalRecordIterations.length) {
    bindingVersions.moduleLocalOptionalRecordIterations = moduleScalarCompilation.moduleLocalOptionalRecordIterations;
  }
  if (bindingVersions && moduleScalarCompilation?.moduleRecordIterationAuthority.length) {
    bindingVersions.moduleRecordIterationAuthority = moduleScalarCompilation.moduleRecordIterationAuthority;
  }
  if (bindingVersions && optionalRecordOwners.length) {
    bindingVersions.optionalRecordIterationAuthority = {
      owners: optionalRecordOwners,
      schemas: [...optionalRecordSchemaIds].map(id => optionalRootNominalSchemas.get(id)!)
    };
  }
  // Publish the same receipt for root and generated Module loop owners,
  // after all source descriptors have been finalized.
  if(scalarProgram?.collectionValues){
    const resolveRecordFrame=createRecordIterationFrameResolver(scalarProgram.collectionValues);
    const resolveMemberSources=createRecordIterationMemberSourceResolver(scalarProgram.collectionValues);
    const frameAuthorities:RecordIterationSourceAuthority[]=[];
    compiled.elements=compiled.elements.map(element=>{
      if(element.type!=="forGroup"||!element.iterationSourceValueId||element.iterationSourceOrder===undefined)return element;
      const nominal=dslRequiredValueTypeOf(element.iterationElementValueType);
      if(nominal?.kind!=="record"||!nominal.identity)return element;
      const owner=moduleScalarCompilation?.forGroupMutationOwnerByElementId.get(element.id);
      const iterationId=owner?.iterationBindingId??`binding:iteration:${element.id}`;
      const receipt=resolveRecordFrame(element.iterationSourceValueId,element.iterationSourceOrder,iterationId,nominal.identity,!!element.iterationRecordProjection,element.iterationElementValueType?.kind==="optional",
        nestedLiteralRecordParents.has(element.id)&&!!element.iterationSource);
      if(receipt&&element.iterationSource)frameAuthorities.push(recordIterationSourceAuthorityFor(element.id,element.iterationSource,receipt,resolveMemberSources(recordIterationSourceProofIds(receipt))));
      return receipt?{...element,recordIterationFrame:receipt}:element;
    });
    if(bindingVersions&&frameAuthorities.length)bindingVersions.recordIterationSourceAuthority=frameAuthorities;
  }
  projectGeometryCollectionAliases(geometryCollectionNodesByValueId, scalarProgram?.collectionValues ?? []);
  // Geometry carry initializer and next each own an authored cardinality
  // edge. Keeping them in the same scalar collection graph lets the native
  // boundary validate a reference or an equivalent inline control without
  // trusting a second, independently supplied match owner.
  const geometryCarrySourceProjections: ScalarProgramCollection[] = [];
  const geometryLeafAuthorityNodes=new Map(geometryCollectionNodesByValueId);
  for (const plan of immutableForGroups.values()) {
    for (const carry of plan.geometryCollectionCarries ?? []) {
      for (const phase of ["initializer","next"] as const) {
        const source = carry[phase], valueId = geometryCollectionCarrySourceIdFor(carry.collectionValueId,phase);
        if (source.kind === "value") {
          geometryCarrySourceProjections.push({valueId,kind:"alias",targetValueId:source.valueId});
        } else if (source.node.kind === "leaf") {
          geometryLeafAuthorityNodes.set(valueId,source.node);
          geometryCarrySourceProjections.push({valueId,kind:"literal",members:source.node.targets.map((_,index)=>({
            kind:"literal",type:{kind:"number"},value:{kind:"number",value:index}
          }))});
        } else if (source.node.kind === "none") {
          geometryCarrySourceProjections.push({valueId,kind:"none"});
        }
      }
    }
  }
  if (geometryCarrySourceProjections.length) scalarProgram = {
    statements:scalarProgram?.statements??[],
    collectionValues:[...(scalarProgram?.collectionValues??[]),...geometryCarrySourceProjections]
  };

  collectGeometryRecordFieldViews(geometryLeafAuthorityNodes,[
    geometryInputTargetsByElementId,
    compiled.moduleGeometryRuntime?.geometryInputTargetsByRuntimeElementId,
    moduleScalarCompilation?.geometryInputTargetsByRuntimeElementId,
    moduleScalarCompilation?.geometryValueProgram,
    compiled.geometryValueProgram,
    immutableForGroups,
  ]);
  if(scalarProgram?.collectionValues&&geometryLeafAuthorityNodes.size)scalarProgram={
    ...scalarProgram,collectionValues:attachGeometryCollectionLeafAuthority(geometryLeafAuthorityNodes,scalarProgram.collectionValues)
  };

  if (geometryCollectionNodesByValueId.size > 0 || optionalGeometryIterationSources.size > 0) {
    compiled = {
      ...compiled,
      moduleGeometryRuntime: {
        ...(compiled.moduleGeometryRuntime ?? {
          diagnostics: [],
          resolversByRuntimeElementId: new Map(),
          geometryInputTargetsByRuntimeElementId: new Map(),
          geometryInputTargetSourcesByRuntimeElementId: new Map(),
          resolvePropertyTarget: () => undefined,
          resolveBuiltinTarget: () => undefined,
          resolvePointReferenceList: () => null,
          resolveGeometryCollectionIndexPoint: () => null,
          resolveGeometryCollectionIndexLine: () => null,
          coordinateForReference: () => undefined
        }),
        geometryCollectionNodesByValueId,
        ...(optionalGeometryIterationSources.size ? { optionalGeometryIterationSources } : {})
      }
    };
  }
  // This is intentionally built before the final diagnostic gate. It is a
  // current-source analysis record, not part of the last-good geometry model.
  const loopLocalModuleInstances = new Set(moduleSemanticCompilation?.instances
    .filter(instance => isLoopLocalGeometryValue({ sourceStatementIndex: instance.statementIndex }, parsed.statements))
    .map(instance => instance.statementId));
  const geometryValueProgramForGraph = (moduleScalarCompilation?.geometryValueProgram?.length
    ? moduleScalarCompilation.geometryValueProgram
    : compiled.geometryValueProgram)?.map(entry => capturedCarryGeometryValues.has(geometryValueOccurrenceKey(entry.occurrence)) ||
      (entry.occurrence.instancePath.length === 0 && isLoopLocalGeometryValue(entry, parsed.statements)) ||
      entry.occurrence.instancePath.some(instance => loopLocalModuleInstances.has(instance))
      ? { ...entry, lazy: true } : entry);
  const geometryValueSourceEventOrders = new Map<number, number[]>();
  const addGeometryValueSourceEvent = (statementIndex: number | undefined, sourceOrder: number | undefined) => {
    if (statementIndex === undefined || sourceOrder === undefined) return;
    const orders = geometryValueSourceEventOrders.get(statementIndex) ?? [];
    orders.push(sourceOrder);
    geometryValueSourceEventOrders.set(statementIndex, orders);
  };
  for (const [statementIndex, elementId] of compiled.elementIdsByStatementIndex ?? []) {
    addGeometryValueSourceEvent(
      statementIndex,
      moduleScalarCompilation?.scalarExecutionPositionByRuntimeElementId.get(elementId) ??
        rootScalarExecutionOrder?.sourceOrderByStatementIndex.get(statementIndex)
    );
  }
  const bindingAnalysisForGeometryValues = scalarAnalysis?.bindingAnalysis;
  for (const version of bindingVersions?.versions ?? []) {
    const binding = bindingAnalysisForGeometryValues?.catalog.bindingsById.get(version.bindingId);
    if (!binding || stableStatementIdByIndex?.get(binding.statementIndex) !== binding.id.replace(/^binding:/, "")) continue;
    addGeometryValueSourceEvent(binding.statementIndex, version.sourceOrder);
  }
  const sourcePositionForGeometryValueStatement = (statementIndex: number): number => {
    const rootSourcePosition = rootScalarExecutionOrder?.sourceOrderByStatementIndex.get(statementIndex);
    if (rootSourcePosition !== undefined) return rootSourcePosition;
    const exact = geometryValueSourceEventOrders.get(statementIndex);
    if (exact?.length) return Math.min(...exact);
    const candidates = [...geometryValueSourceEventOrders.entries()].sort((left, right) => left[0] - right[0]);
    const next = candidates.find(([candidate]) => candidate > statementIndex);
    if (next?.[1].length) return Math.max(0, Math.min(...next[1]) - 0.5);
    const previous = candidates.filter(([candidate]) => candidate < statementIndex).at(-1);
    if (previous?.[1].length) return Math.max(0, Math.max(...previous[1]) + 0.5);
    return 0;
  };
  const stableStatementIndexById = new Map(
    [...(stableStatementIdByIndex ?? [])].map(([statementIndex, statementId]) => [statementId, statementIndex] as const)
  );
  const rootCarrySeedSourcePositionByOccurrence = new Map<string, number>();
  for (const plan of immutableForGroups.values()) {
    const ownerStatementIndex = stableStatementIndexById.get(plan.ownerStatementId);
    const ownerElementId = ownerStatementIndex === undefined
      ? undefined
      : compiled.elementIdsByStatementIndex?.get(ownerStatementIndex);
    const ownerElement = ownerElementId ? compiled.elements.find((element) => element.id === ownerElementId) : undefined;
    const entrySourceOrder = ownerElementId
      ? rootScalarExecutionPositionByRuntimeElementId?.get(ownerElementId) ??
        moduleScalarCompilation?.scalarExecutionPositionByRuntimeElementId.get(ownerElementId)
      : undefined;
    if (ownerElement?.type !== "forGroup" || entrySourceOrder === undefined) continue;
    for (const carry of plan.geometryCarries ?? []) {
      if (carry.initializerTarget.kind !== "geometryValue") continue;
      const occurrenceKey = geometryValueOccurrenceKey(carry.initializerTarget.occurrence);
      const current = rootCarrySeedSourcePositionByOccurrence.get(occurrenceKey);
      rootCarrySeedSourcePositionByOccurrence.set(
        occurrenceKey,
        current === undefined ? entrySourceOrder : Math.min(current, entrySourceOrder)
      );
    }
  }
  const geometryValueProgramWithSourcePositions = geometryValueProgramForGraph?.map((entry) => ({
    ...entry,
    sourceExecutionPosition: Math.min(
      entry.sourceExecutionPosition ?? sourcePositionForGeometryValueStatement(entry.sourceStatementIndex),
      rootCarrySeedSourcePositionByOccurrence.get(geometryValueOccurrenceKey(entry.occurrence)) ?? Number.POSITIVE_INFINITY
    )
  }));
  const geometryInputTargetsForGraph = new Map(geometryInputTargetsByElementId);
  for (const [elementId, targets] of compiled.moduleGeometryRuntime?.geometryInputTargetsByRuntimeElementId ??
    moduleScalarCompilation?.geometryInputTargetsByRuntimeElementId ?? []) {
    geometryInputTargetsForGraph.set(elementId, new Map([
      ...geometryInputTargetsForGraph.get(elementId) ?? [],
      ...targets
    ]));
  }
  // Root numeric occurrences lowered by the source semantic owner must also
  // reach the canonical graph, even when the legacy compiler defers to them.
  const graphNumericBindings = new Map(numericBindingCompilation?.sourcesByOccurrenceKey);
  const statementIndexByElementId = new Map(
    [...(compiled.elementIdsByStatementIndex ?? [])].map(([index, id]) => [id, index] as const)
  );
  for (const { elementId, binding } of moduleScalarCompilation?.materializedNumericBindings ?? []) {
    const index = statementIndexByElementId.get(elementId);
    if (index !== undefined && binding.typedExpression)
      graphNumericBindings.set(propertyBindingOccurrenceKey(index, binding.parameterKey), binding);
  }
  // Resolve authored apply contributions before constructing style-property
  // dependencies. The dependency owner and both evaluators must observe the
  // same winning Style, including paint reads. Keep source elements unchanged.
  const applyProjection=options.namespaceTransition
    ? compileGeometrySetEffectiveAttributes({
        document:{elements:compiled.elements,modifiers:compiled.modifiers},
        statements:parsed.statements,statementMap:currentSourceStatementMap(),diagnostics:allDiagnostics,
        sourceLexicalNamespace,moduleSemanticAnalysis:moduleSemanticCompilation,moduleRuntimeContext,
        moduleMaterialization:compiled.moduleMaterialization
      }) : undefined;
  const effectiveElements=applyProjection?.attributes.size?compiled.elements.map(element=>{
    const effective=applyProjection.attributes.get(element.id);
    return effective?{...element,...(effective.style?{orderedStyleContributions:effective.style}:{}),
      ...(effective.layer?{effectiveApplyLayer:effective.layer}:{})}:element;
  }):compiled.elements;
  const typedDependencyGraph = buildTypedDependencyGraph({
    elements: effectiveElements,
    drawingModifiers: compiled.modifiers,
    elementIdByStatementIndex: compiled.elementIdsByStatementIndex ?? new Map(),
    statementIdByStatementIndex: stableStatementIdByIndex,
    bindingAnalysis: scalarAnalysis?.bindingAnalysis,
    bindingVersions,
    propertyBindings: propertyBindingCompilation?.sourcesByOccurrenceKey,
    materializedPropertyBindings:moduleScalarCompilation?.materializedPropertyBindings,
    numericBindings: graphNumericBindings,
    materializedNumericBindings: moduleScalarCompilation?.materializedNumericBindings,
    transformationNumericBindings,
    textTemplates: textTemplateCompilation?.templatesByOccurrenceKey,
    materializedTextTemplates:moduleScalarCompilation?.materializedTextTemplates,
    conditionalGroupConditions: conditionalGroupConditionCompilation?.sourcesByOccurrenceKey,
    materializedConditionalGroupConditions:moduleScalarCompilation?.materializedConditionalGroupConditions,
    scalarProgram,
    geometryCollectionNodesByValueId,
    optionalGeometryIterationSources,
    geometryInputTargets: geometryInputTargetsForGraph,
    constructionInputConsumerElementIds,
    transformationRecipes: compiled.runtimeTransformationRecipes ?? compiled.transformationRecipes,
    geometryValueProgram: geometryValueProgramWithSourcePositions,
    moduleExportedGeometryValueStatementIds: new Set(
      moduleSemanticCompilation?.definitions.flatMap(definition => definition.exports.flatMap(entry =>
        entry.kind === "geometry" && entry.backingTarget?.kind === "geometryValue" ? [entry.exportedStatementId] : []
      )) ?? []
    ),
    moduleMaterialization: compiled.moduleMaterialization,
    moduleBindingOwnerById: moduleScalarCompilation?.moduleBindingOwnerById
  });
  const geometryValueProgram = geometryValueProgramWithSourcePositions?.map((entry) => ({
    ...entry,
    executionPosition: typedDependencyGraph?.geometryValueExecutionPositionByOccurrence.get(
      geometryValueOccurrenceKey(entry.occurrence)
    ) ?? entry.executionPosition
  }));
  const dependencyCycleDiagnostics=(cycles:NonNullable<typeof typedDependencyGraph>["cycles"]):DslDiagnostic[]=>cycles.map(cycle=>{
      const statementIndex = cycle.statementIndices[0] ?? 0;
      const statement = parsed.statements[statementIndex];
      return withDiagnosticPresentation({
        severity: "error" as const,
        line: statement?.line ?? 1,
        column: 1,
        code: "dependency-cycle",
        message: `依存関係 cycle: ${cycle.names.join(" -> ")}`,
        presentation: { key: "diagnostic.dependency-cycle", parameters: { names: cycle.names.join(" -> ") } }
      });
    });
  if(diagnosticGraphRoot){
    // Lowering cannot publish unresolved runtime-input errors when no exact
    // Module execution is admitted. The existing typed dependency graph
    // nevertheless proves independent cycles among current authored root
    // bindings/drawables; retain those positive structural diagnostics.
    const endpoints=new Map((typedDependencyGraph?.edges??[]).flatMap(edge=>[
      [typedDependencyEndpointId(edge.from),edge.from] as const,
      [typedDependencyEndpointId(edge.to),edge.to] as const
    ]));
    const exactCycles=(typedDependencyGraph?.cycles??[]).filter(cycle=>cycle.endpointIds.every(id=>{
      const endpoint=endpoints.get(id);
      if(!endpoint||endpoint.kind==="missing"||endpoint.kind==="module-occurrence")return false;
      const index=endpoint.statementIndex;
      return diagnosticGraphRoot.statementIdByStatementIndex.get(index)!==undefined&&
        diagnosticGraphRoot.statementIdByStatementIndex.get(index)===stableStatementIdByIndex?.get(index)&&
        parsed.statements[index]!==undefined&&includeStatement(parsed.statements[index]!,index);
    }));
    return rejectPreflight(dependencyCycleDiagnostics(exactCycles));
  }
  const finalDiagnostics = [
    ...(applyProjection?.diagnostics??[]),
    ...extractHeadMarkers.map(({ slot, statementIndex, line }) => ({
      severity: "error" as const, code: UNASSIGNED_GEOMETRY_REFERENCE_CODE,
      message: `引数「${slot.label}」の参照が未指定です。`, line, column: 1, statementIndex,
      logicalSpan: slot.logicalSpan, physicalSpan: slot.physicalSpan, exactSpanOnly: true as const,
      presentation: { key: `diagnostic.${UNASSIGNED_GEOMETRY_REFERENCE_CODE}`, parameters: { parameter: slot.label } }
    })),
    ...(propertyBindingCompilation ? [...allDiagnostics, ...propertyBindingCompilation.diagnostics] : allDiagnostics),
    ...(numericBindingCompilation ? numericBindingCompilation.diagnostics : []),
    ...(conditionalGroupConditionCompilation ? conditionalGroupConditionCompilation.diagnostics : []),
    ...(textTemplateCompilation ? textTemplateCompilation.diagnostics : []),
    ...(propertyReferenceSyntaxCompilation ? propertyReferenceSyntaxCompilation.diagnostics : [])
    ,...carryCollectionDiagnostics,
    ...dependencyCycleDiagnostics(typedDependencyGraph?.cycles??[])
  ].map(withDiagnosticPresentation);
  // Same missing-attribute-value carve-out as the earlier fatal gate above.
  if (finalDiagnostics.some((item) => item.severity === "error" && item.code !== MISSING_ATTRIBUTE_VALUE_CODE && !item.isolatedExtractPart)) {
    return {
      document: null,
      ...(options.stagedRootScalarReferenceRoles ? { stagedRootScalarReferenceRoles: true as const } : {}),
      majorVersion: versionValidation.majorVersion,
      statements: parsed.statements,
      statementMap: versionValidation.majorVersion === 1 && parsed.statements.some((statement) => statement.kind === "transformation" || statement.kind === "extract")
        ? currentSourceStatementMap() : null,
      sourceLines,
      diagnostics: finalDiagnostics,
      spans,
      sourceElementsByStatementIndex: sourceElementsFor(compiled),
      ...(compiled.transformationRecipes ? { transformationRecipes: compiled.transformationRecipes } : {}),
      ...(compiled.runtimeTransformationRecipes ? { runtimeTransformationRecipes: compiled.runtimeTransformationRecipes } : {}),
      ...(scalarProgram ? { scalarProgram } : {}),
      ...(scalarAnalysis ? { bindingAnalysis: scalarAnalysis.bindingAnalysis } : {}),
      ...(documentScalarAnalysis ? { scalarProgramPositionMap: documentScalarAnalysis.positionMap } : {}),
      ...(documentScalarAnalysis?.recordDefaults
        ? { recordDefinitionScalarTemplates: documentScalarAnalysis.recordDefaults } : {}),
      ...(documentScalarAnalysis?.staticNameReferencesByStatementIndex
        ? { staticNameReferencesByStatementIndex: documentScalarAnalysis.staticNameReferencesByStatementIndex } : {}),
      ...(geometryInputTargetsByElementId.size ? { geometryInputTargetsByElementId } : {}),
      ...(numericBindingCompilation
        ? {
            numericBindings: numericBindingCompilation.sourcesByOccurrenceKey,
            numericConsumerReferencesByBindingId: numericBindingCompilation.consumerReferencesByBindingId
          }
        : {}),
      ...(transformationNumericBindings.length ? { transformationNumericBindings } : {}),
      ...(sourceTransformationSpelling ? { sourceTransformationSpelling } : {}),
      ...(bindingVersions ? { bindingVersions } : {}),
      ...(typedDependencyGraph ? { typedDependencyGraph } : {}),
      ...(sourceLexicalNamespace ? { sourceLexicalNamespace } : {}),
      ...(sourceSemanticCompilation && !moduleSemanticCompilation ? { sourceSemanticAnalysis: sourceSemanticCompilation } : {}),
      ...(moduleSemanticCompilation ? { moduleSemanticAnalysis: moduleSemanticCompilation } : {}),
      // Retain the exact graph for qualified saved diagnostics and for
      // selector completion. This does not publish a compiled document.
      ...(moduleRuntimeContext?.valid && finalDiagnostics.some(item =>
        item.location?.source.kind === "dependency-saved" ||
        (item.physicalSpan && item.code === "style-const-unresolved" && item.exactSpanOnly &&
          parsed.statements.some(statement => statement.kind === "modifierProperty" &&
            statement.payloadPhysicalSpans?.value === item.physicalSpan &&
            modifierPublicColorReference(statement.property.key, statement.property.value, true)))) ? { moduleRuntimeContext } : {}),
      ...(compiled.moduleMaterialization ? { moduleMaterialization: compiled.moduleMaterialization } : {}),
      ...(compiled.moduleGeometryRuntime ? { moduleGeometryRuntime: compiled.moduleGeometryRuntime } : {}),
      ...(geometryValueProgram?.length ? { geometryValueProgram } : {}),
      ...(moduleScalarCompilation?.scalarExecutionPositionByRuntimeElementId ?? rootScalarExecutionPositionByRuntimeElementId
        ? { scalarExecutionPositionByRuntimeElementId: moduleScalarCompilation?.scalarExecutionPositionByRuntimeElementId ?? rootScalarExecutionPositionByRuntimeElementId }
        : {}),
      ...(moduleScalarCompilation?.materializedPropertyBindings.length
        ? { materializedPropertyBindings: moduleScalarCompilation.materializedPropertyBindings }
        : {}),
      ...(moduleScalarCompilation?.materializedNumericBindings.length
        ? { materializedNumericBindings: moduleScalarCompilation.materializedNumericBindings }
        : {}),
      ...(moduleScalarCompilation?.materializedTextTemplates.length
        ? { materializedTextTemplates: moduleScalarCompilation.materializedTextTemplates }
        : {}),
      ...(moduleScalarCompilation?.conditionalOwnerStatementIdByElementId.size
        ? { moduleConditionalOwnerStatementIdByElementId: moduleScalarCompilation.conditionalOwnerStatementIdByElementId }
        : {}),
      ...(moduleScalarCompilation?.forGroupMutationOwnerByElementId.size
        ? { moduleForGroupExecutionOwnerByElementId: moduleScalarCompilation.forGroupMutationOwnerByElementId }
        : {}),
      ...(moduleScalarCompilation?.materializedConditionalGroupConditions.length
        ? { materializedConditionalGroupConditions: moduleScalarCompilation.materializedConditionalGroupConditions }
        : {}),
      ...(bindingIssueDiagnostics.length > 0 ? { bindingIssueDiagnostics } : {})
    };
  }

  const layouts = compiled.layouts ?? [];
  const printOutputs = compiled.printOutputs ?? [];
  const svgOutputs = compiled.svgOutputs ?? [];
  const sourceLayerDeclarations = sourceLexicalNamespace?.layerDeclarations.map((declaration) => {
    const scope = sourceLexicalNamespace.scopeIndex.scopes.get(declaration.scopeId);
    const groupElementId = scope?.kind === "group" && scope.openingStatementIndex !== null
      ? compiled.elementIdsByStatementIndex?.get(scope.openingStatementIndex)
      : undefined;
    const visibility = layerVisibility.values.get(declaration.statementIndex);
    return {
      identity: declaration.statementId,
      name: declaration.name,
      scopeKind: scope?.kind ?? "unknown",
      ...(groupElementId ? { groupElementId } : {}),
      ...(visibility?.kind === "literal" ? { visibilityLiteral: visibility.value } : {})
    };
  }) ?? [];
  const sourceLayerMembershipsByElementId = new Map<ElementId, DslLayerMembershipForSerialization>();
  const sourceLayerMembershipsBySourceStatementId = new Map<string, DslLayerMembershipForSerialization>();
  for (const [statementIndex, membership] of sourceLexicalNamespace?.layerMembershipsByStatementIndex ?? []) {
    sourceLayerMembershipsBySourceStatementId.set(membership.sourceStatementId, {
      layerIdentity: membership.layerIdentity,
      layerName: membership.layerName,
      explicit: membership.explicit
    });
    const elementId = compiled.elementIdsByStatementIndex?.get(statementIndex);
    if (!elementId) continue;
    sourceLayerMembershipsByElementId.set(elementId, {
      layerIdentity: membership.layerIdentity,
      layerName: membership.layerName,
      explicit: membership.explicit
    });
  }

  const sourceStylePlacements = sourceLexicalNamespace?.styleDeclarations.map(declaration => {
    const scope = sourceLexicalNamespace.scopeIndex.scopes.get(declaration.scopeId);
    const groupElementId = scope?.kind === "group" && scope.openingStatementIndex !== null
      ? compiled.elementIdsByStatementIndex?.get(scope.openingStatementIndex) : undefined;
    return { identity: sourceStyleIdentity(declaration.statementId, moduleRuntimeContext?.rootDocumentId),
      scopeKind: scope?.kind ?? "unknown", ...(groupElementId ? { groupElementId } : {}) };
  }) ?? [];

  const defaultVisibility = layerVisibility.values.get(parsed.statements.findIndex(statement =>
    statement.kind === "layerDeclaration" && statement.configuration?.kind === "default"
  ));
  const savedLayerValues = new Map<string, ReturnType<typeof compileDslLayerVisibilityValues>["values"]>();
  const layerSlots = listDslPublicLayerVisibilitySlots(parsed.statements, sourceLexicalNamespace, moduleSemanticCompilation, moduleRuntimeContext);
  const publicLayerSlots = layerSlots.map(slot => {
    const owner = [...moduleRuntimeContext?.documentsById.values() ?? []].find(document =>
      document.documentId === slot.definitionDocumentId && document.documentId !== moduleRuntimeContext?.rootDocumentId);
    const layerIndex = owner
      ? owner.statementMap.statementIndexByStatementId?.get(slot.layerStatementId)
      : [...stableStatementIdByIndex ?? []].find(([, id]) => id === slot.layerStatementId)?.[0];
    if (layerIndex === undefined) return slot;
    if (owner && !savedLayerValues.has(owner.documentId)) {
      savedLayerValues.set(owner.documentId, compileDslLayerVisibilityValues(
        owner.statements, owner.sourceLexicalNamespace, owner.statementIdByStatementIndex, owner.moduleSemanticAnalysis, undefined
      ).values);
    }
    const authoredValue = (owner ? savedLayerValues.get(owner.documentId) : layerVisibility.values)?.get(layerIndex);
    const value = authoredValue && moduleLayerVisibilityControl(authoredValue, owner?.moduleSemanticAnalysis ?? moduleSemanticCompilation);
    if (authoredValue?.kind === "moduleLocal" && !value) return { ...slot, callerParameterReadOnly: true as const };
    if (value?.kind === "moduleLocal") {
      const controlIndex = owner
        ? owner.statementMap.statementIndexByStatementId?.get(value.statementId)
        : [...stableStatementIdByIndex ?? []].find(([, id]) => id === value.statementId)?.[0];
      const control = controlIndex === undefined ? undefined : (owner?.statements ?? parsed.statements)[controlIndex];
      const span = control?.namePhysicalSpan;
      if (control?.kind === "typedDeclaration" && control.name && span?.segments.length === 1) {
        return { ...slot, definitionControl: {
          key: `layer-definition:${JSON.stringify([slot.definitionDocumentId ?? null, slot.instancePath, value.definitionStatementId, value.statementId])}`,
          name: control.name, sourceOffset: span.segments[0]!.from
        } };
      }
    }
    if (value?.kind !== "moduleParameter") return slot;
    const instance = moduleSemanticCompilation?.instances.find(candidate => {
      const path = moduleRuntimeContext ? moduleRuntimeContext.runtimePathForInstance([], candidate) : [candidate.statementId];
      return candidate.callee?.definitionStatementId === value.slot.definitionStatementId &&
        path.length === slot.instancePath.length && path.every((part, index) => part === slot.instancePath[index]);
    });
    const parameter = instance?.parameterBindings[value.slot.parameterIndex];
    const invocation = instance && parsed.statements[instance.statementIndex];
    if (!parameter || invocation?.kind !== "moduleInstance") return { ...slot, callerParameterReadOnly: true as const };
    const parameterValue = parameter.value;
    const argument = parameter.argumentIndex !== null ? invocation.arguments[parameter.argumentIndex] : undefined;
    const paramInfo = {
      key: `layer-param:${JSON.stringify([slot.instancePath, value.slot.definitionStatementId, value.slot.parameterIndex])}`,
      name: parameter.parameterName,
      ...(argument?.valuePhysicalSpan?.segments.length === 1 ? { sourceOffset: argument.valuePhysicalSpan.segments[0]!.from } : {})
    };
    if (parameter.state === "defaulted" || parameterValue?.kind === "scalar" &&
        parameterValue.expression.ast.kind === "booleanLiteral") return { ...slot, callerParameter: paramInfo };
    if (parameterValue?.kind === "scalar" && parameterValue.expression.ast.kind === "reference") {
      const references = parameterValue.expression.references;
      if (references.length === 1 && references[0]?.target?.kind === "documentBinding") {
        return { ...slot, callerBindingId: references[0].target.bindingId };
      }
    }
    return { ...slot, callerParameterReadOnly: true as const };
  });
  const controlIds = new Set([...layerVisibility.values.values()].flatMap(value => value.kind === "binding" ? [value.bindingId] : []));
  for (const instance of moduleSemanticCompilation?.instances ?? []) {
    for (const parameter of instance.parameterBindings) {
      if (parameter.parameterValueType?.kind !== "boolean" || parameter.value?.kind !== "scalar") continue;
      for (const ref of parameter.value.expression.references) {
        if (ref.target?.kind === "documentBinding") controlIds.add(ref.target.bindingId);
      }
    }
  }
  const sourceLayerBindingControls: NonNullable<DslDocumentData["sourceLayerBindingControls"]>[number][] = [];
  for (const sourceBindingId of controlIds) {
    const terminal = findDslLayerBooleanControl(parsed.statements, scalarAnalysis?.bindingAnalysis, sourceBindingId);
    if (!terminal) continue;
    const { id: bindingId, name } = terminal.binding;
    const visited = new Set<string>();
    const pending: string[] = [`binding:${bindingId}`];
    let nonLayer = false;
    while (pending.length && !nonLayer) {
      const id = pending.pop()!;
      if (visited.has(id)) continue;
      visited.add(id);
      for (const edge of typedDependencyGraph?.reverseByEndpointId.get(id) ?? []) {
        if (edge.from.kind === "binding" || edge.from.kind === "version") pending.push(`${edge.from.kind}:${edge.from.id}`);
        else { nonLayer = true; break; }
      }
    }
    const nameSpan = terminal.statement.namePhysicalSpan;
    sourceLayerBindingControls.push({
      sourceBindingId, bindingId, name,
      ...(nameSpan?.segments.length === 1 ? { sourceOffset: nameSpan.segments[0]!.from } : {}),
      impact: nonLayer ? "nonLayer" : "unknown"
    });
  }
  const document: DslDocumentData = {
    elements: effectiveElements,
    ...(parsed.statements.some(statement => statement.kind === "namespace" || statement.kind === "geometrySet" || statement.kind === "geometrySetApply")
      ? { requiresAuthoredSource: true as const } : {}),
    ...(layerVisibility.values.size ? { sourceLayerVisibilityValues: layerVisibility.values } : {}),
    ...(namedLayerVisibility.settings.length ? { sourceNamedLayerVisibilitySettings: namedLayerVisibility.settings } : {}),
    ...(publicLayerVisibility.configurations.length ? { sourcePublicLayerVisibilityConfigurations: publicLayerVisibility.configurations } : {}),
    ...(publicLayerSlots.length ? { sourcePublicLayerVisibilitySlots: publicLayerSlots } : {}),
    ...(sourceLayerBindingControls.length ? { sourceLayerBindingControls } : {}),
    ...(defaultVisibility?.kind === "literal" ? { sourceDefaultLayerVisibilityLiteral: defaultVisibility.value } : {}),
    ...(sourceLayerDeclarations.length ? { sourceLayerDeclarations } : {}),
    ...(sourceLayerMembershipsBySourceStatementId.size ? { sourceLayerMembershipsBySourceStatementId } : {}),
    ...(sourceLayerMembershipsByElementId.size ? { sourceLayerMembershipsByElementId } : {}),
    ...(geometryInputTargetsByElementId.size ? { geometryInputTargetsByElementId } : {}),
    transformationRecipes: compiled.documentTransformationRecipes ?? compiled.transformationRecipes ?? [],
    modifiers: compiled.modifiers ?? [],
    ...(sourceStylePlacements.length ? { sourceStylePlacements } : {}),
    layouts,
    printOutputs,
    svgOutputs,
    evaluationLimitIndex: compiled.evaluationLimitIndex
  };

  const statementMap = currentSourceStatementMap();
  const numericConstructionInputReferences = projectNumericConstructionInputReferences(
    parsed.statements, spans, [
      ...numericConstructionInputs?.sourceSites ?? [],
      ...moduleSemanticCompilation?.numericConstructionInputSites ?? []
    ]
  );

  return {
    ...(numericConstructionInputReferences.size ? { numericConstructionInputReferences } : {}),
    ...(sourceCarryReferenceSites.length ? {sourceCarryReferenceSites} : {}),
    ...(locallyAnalyzedSourceSemanticCompilation?.geometryCarryOperandValues?.length
      ? {sourceGeometryCarryOperands:locallyAnalyzedSourceSemanticCompilation.geometryCarryOperandValues.filter(
        value=>value.declaredInterfaceType==="point"&&value.initializer?.target?.kind==="collectionIndex")}
      : {}),
    ...(sourceCarryCollectionValues.length ? {sourceCarryCollectionValues} : {}),
    document,
    ...(options.stagedRootScalarReferenceRoles ? { stagedRootScalarReferenceRoles: true as const } : {}),
    majorVersion: versionValidation.majorVersion,
    statements: parsed.statements,
    statementMap,
    sourceLines,
    diagnostics: finalDiagnostics,
    spans,
    sourceElementsByStatementIndex: sourceElementsFor(compiled),
    ...(compiled.transformationRecipes ? { transformationRecipes: compiled.transformationRecipes } : {}),
    ...(compiled.runtimeTransformationRecipes ? { runtimeTransformationRecipes: compiled.runtimeTransformationRecipes } : {}),
    ...(scalarProgram ? { scalarProgram } : {}),
    ...(scalarAnalysis ? { bindingAnalysis: scalarAnalysis.bindingAnalysis } : {}),
    ...(documentScalarAnalysis ? { scalarProgramPositionMap: documentScalarAnalysis.positionMap } : {}),
    ...(documentScalarAnalysis?.recordDefaults
      ? { recordDefinitionScalarTemplates: documentScalarAnalysis.recordDefaults } : {}),
    ...(documentScalarAnalysis?.staticNameReferencesByStatementIndex
      ? { staticNameReferencesByStatementIndex: documentScalarAnalysis.staticNameReferencesByStatementIndex } : {}),
    ...(geometryInputTargetsByElementId.size ? { geometryInputTargetsByElementId } : {}),
    ...(propertyBindingCompilation
      ? {
          propertyBindings: propertyBindingCompilation.sourcesByOccurrenceKey,
          occurrenceKeysByBindingId: propertyBindingCompilation.occurrenceKeysByBindingId
        }
      : {}),
    ...(numericBindingCompilation
      ? {
          numericBindings: numericBindingCompilation.sourcesByOccurrenceKey,
          numericConsumerReferencesByBindingId: numericBindingCompilation.consumerReferencesByBindingId
        }
      : {}),
    ...(transformationNumericBindings.length ? { transformationNumericBindings } : {}),
    ...(sourceTransformationSpelling ? { sourceTransformationSpelling } : {}),
    ...(conditionalGroupConditionCompilation
      ? { conditionalGroupConditions: conditionalGroupConditionCompilation.sourcesByOccurrenceKey }
      : {}),
    ...(textTemplateCompilation ? { textTemplates: textTemplateCompilation.templatesByOccurrenceKey } : {}),
    ...(bindingVersions ? { bindingVersions } : {}),
    ...(typedDependencyGraph ? { typedDependencyGraph } : {}),
    ...(sourceLexicalNamespace ? { sourceLexicalNamespace } : {}),
    ...(sourceSemanticCompilation && !moduleSemanticCompilation ? { sourceSemanticAnalysis: sourceSemanticCompilation } : {}),
    ...(moduleSemanticCompilation ? { moduleSemanticAnalysis: moduleSemanticCompilation } : {}),
    ...(moduleRuntimeContext ? { moduleRuntimeContext } : {}),
    ...(compiled.moduleMaterialization ? { moduleMaterialization: compiled.moduleMaterialization } : {}),
    ...(compiled.moduleGeometryRuntime ? { moduleGeometryRuntime: compiled.moduleGeometryRuntime } : {}),
    ...(geometryValueProgram?.length ? { geometryValueProgram } : {}),
    ...(moduleScalarCompilation?.scalarExecutionPositionByRuntimeElementId ?? rootScalarExecutionPositionByRuntimeElementId
      ? { scalarExecutionPositionByRuntimeElementId: moduleScalarCompilation?.scalarExecutionPositionByRuntimeElementId ?? rootScalarExecutionPositionByRuntimeElementId }
      : {}),
    ...(moduleScalarCompilation?.materializedPropertyBindings.length
      ? { materializedPropertyBindings: moduleScalarCompilation.materializedPropertyBindings }
      : {}),
    ...(moduleScalarCompilation?.materializedNumericBindings.length
      ? { materializedNumericBindings: moduleScalarCompilation.materializedNumericBindings }
      : {}),
    ...(moduleScalarCompilation?.materializedTextTemplates.length
      ? { materializedTextTemplates: moduleScalarCompilation.materializedTextTemplates }
      : {}),
    ...(moduleScalarCompilation?.conditionalOwnerStatementIdByElementId.size
      ? { moduleConditionalOwnerStatementIdByElementId: moduleScalarCompilation.conditionalOwnerStatementIdByElementId }
      : {}),
    ...(moduleScalarCompilation?.forGroupMutationOwnerByElementId.size
      ? { moduleForGroupExecutionOwnerByElementId: moduleScalarCompilation.forGroupMutationOwnerByElementId }
      : {}),
    ...(moduleScalarCompilation?.materializedConditionalGroupConditions.length
      ? { materializedConditionalGroupConditions: moduleScalarCompilation.materializedConditionalGroupConditions }
      : {}),
    ...(bindingIssueDiagnostics.length > 0 ? { bindingIssueDiagnostics } : {})
  };
};

export const parseDslDocument = (source: string): ParseDslDocumentResult => {
  const compiled = compileDslDocument(source);
  return { document: compiled.document, diagnostics: compiled.diagnostics };
};
