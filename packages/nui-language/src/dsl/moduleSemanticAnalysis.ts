import { hasGeometryBuiltinCall } from "../scalars/builtinGeometryArgumentResolution";
import { directExportParameterName, directParameterExportSlot, directPrimitiveExportType, directCollectionExportType, isDirectRecordExportParameter, isDirectGeometryExportParameter, moduleOperandExportId } from "./moduleDirectParameterExport";
import { geometryValueSupportsDerivedPoint, numericStaticTargetForGeometryValueStatement } from "./dslPureGeometryConstruction";
import { moduleGeometryConstructionReferenceSites } from "./moduleGeometryConstructionReferenceSites";
import { modifierConstReference, modifierStylePaintRead, modifierOptionalPaintCoalesce,isOptionalModulePaintBinding,isStaticModulePaintOwner } from "./dslModifierAuthoring";
import { styleReadPropertyType } from "../model/drawingModifierInspection";
import { scanLabelTextTemplate } from "../scalars/textTemplateScan";
import { bezierPriorParentSlots, hasBezierParentLocalArgument, geometryLocalArgumentParameters, containsCallLocalArgument, parseCallLocalArgumentExpression } from "../scalars/callLocalArgumentReferences";
import { legacyMirrorCopyGroupSelector } from "./mirrorCopyGroupReference";
import { analyzeExtractMember, extractOperandLookupIndex } from "./extractSemantic";
import { structuredReferenceSource } from "./dslStructuredReferenceSource";
import { bezierKnotScalarArguments, parseBezierKnots, knotSpans, knotField } from "./dslBezierKnots";
import { constructionGeometryInputMetadata, geometryConstInitializerType, authoredConstructionInputInterface, ordinaryConstructionInputScopeResolver, ordinaryConstructionInputScopesCompatible, constructionInputMetadata, moduleNumericConstructionInputSlotIdFor, type NumericConstructionInputSourceSite } from "./dslConstructionInputMetadata";
import { exactPhysicalSpan, type DiagnosticSpanContext } from "./dslDiagnosticSpan";
import { commonArgSpecs, constructionFor, constructionSpecsFor, isGeometryDeclarationCategory, type DslGeometryDeclarationCategory } from "./dslConstructions";
import {
  isModuleGeometryInterfaceAssignable,
  moduleGeometryInterfaceTypeOf,
  moduleGeometryInterfaceTypeOfConstruction,
  moduleGeometryInterfaceTypeOfElement,
  moduleRuntimeGeometryKindOf,
  type ModuleGeometryInterfaceType
} from "./moduleGeometryInterfaces";
import {
  resolveSourceLexicalDeclaration,
  resolveSourceLexicalPath,
  resolveSourceLexicalPathSegments,
  sourceModuleBodyGeometryScope,
  resolveSourceGeneratedPart,
  resolveSourceLexicalPathFromDeclaration,
  type SourceLexicalDeclaration,
  type SourceLexicalLookup,
  type SourceLexicalExternalLookup,
  type SourceLexicalNamespaceIndex,
  resolveAuthoredSourceGeometryDeclaration,
  sourceDeclarationsInNamespace,
  staticSourceOwnerForStatement,
  sourceNamespaceScopeIdForDeclaration,
  sourceAbsoluteRootScope,
  sourceCarryClauseForDeclaration,
} from "./sourceLexicalNamespaceIndex";
import type { DslDiagnostic, DslDiagnosticRelatedInformation, DslDiagnosticPresentation, DslModuleParameterType, DslSpan, DslStatement } from "./dslTypes";
import {
  parseAndCheckModuleScalarExpression, resolveCollectionMatchBinderProperty,
  type ModuleGeometryBuiltinReferenceResolver,
  type ModuleGeometryPropertyReferenceInput,
  type ModuleGeometryPropertyReferenceResolution,
  type ModuleCollectionIndexReferenceResolution,
  type ModuleCollectionMatchBinder,
  type ModuleOptionalCollectionMatchResolution,
  type ModuleScalarLocalDiagnostic,
  type ModuleScalarReferenceResolution,
  type ModuleOptionalMemberReferenceInput
} from "./moduleScalarExpression";
import { moduleCallEdges, moduleRecursionCycles } from "./moduleCallGraph";
import { analyzeModuleBody } from "./moduleBodySemantic";
import { formatDslReferencePath,type DslReferencePath,parseDslReferenceToken, parseDslAuthoredConstructionInputReference, parseDslAuthoredGeometryOperandReference, parseDslSourceReference, parseDslSourceReferenceAt } from "./dslReferenceTokens";
import { coordinateComponent, splitDslTopLevelSpans } from "./dslParameterSpanScanner";
import { isPointOffsetPairCandidateSource, parseScalarExpression } from "../scalars/expressionParser";
import { projectAuthoredLoopMember, scalarExpressionChildren, projectAuthoredOrdinaryMember, projectAuthoredCollectionIndex, projectAuthoredPublicCollectionIndex, projectAuthoredPublicRecordCollectionField, type AuthoredLoopMemberAccess, type ScalarExpressionAst } from "../scalars/expressionAst";
import { moduleRecordFieldExpressionFor, scalarRecordFieldPaths, recordDefaultKeyFor, recordValueCollectionIdFor, indexedRecordValueCollectionIdFor, recordFieldContentsCollectionValueIdFor } from "../scalars/recordScalarLowering";
import { validateChoiceMatchExhaustiveness, validateOptionalMatchExhaustiveness } from "../scalars/expressionTypecheck";
import { optionalMatchBinderId } from "../scalars/optionalMatchBinder";
import { parseDslConstructionInvocation } from "./dslCallParser";
import { parseGeometryArrayExpression } from "./geometryArrayExpression";
import { splitDslList } from "./dslTokens";
import { scanScalarSourceLiteral } from "../scalars/literalScanner";
import { isChoiceOptionMember } from "../scalars/scalarAssignability";
import {
  dslValueTypeForParameterDefinition,
  getParameterDefinitions,
  scalarTypeForParameterDefinition
} from "../parameters/parameterDefinitions";
import { bindingIdForStableStatementId, type BindingId } from "../scalars/bindingCatalog";
import { immutableCarryCollectionValueId, sourceCarryStatementIdFor } from "../scalars/immutableCarryIdentity";
import {
  numericGeometryPropertySupportedByStaticTarget,
  numericGeometryStaticTargetForConstruction,
  numericGeometryStaticTargetForModuleInterface,
  sourceNumericGeometryPropertyForStaticTarget,
  type NumericGeometryStaticTarget
} from "../geometry/numericGeometryProperties";
import { isDerivedPointKeyForGeometryCategory, isKnownDerivedPointKey, isLineEndpointPointKey } from "../model/pointAnchors";
import { scopeChain, type ScopeId } from "../scalars/lexicalScopeIndex";
import { geometryValueConstructionControlFlowUnsupported } from "./geometryValueConstructionScope";
import {
  resolveModuleLexicalDeclaration as resolveSharedModuleLexicalDeclaration,
  resolveModuleExportTable,
  resolveModuleLexicalPath as resolveSharedModuleLexicalPath
} from "./moduleLexicalResolution";
import type { ScalarExpressionType, ScalarType } from "../scalars/types";
import {
  dslCoalesceResultType,
  dslRequiredValueTypeOf,
  isDslArrayValueType,
  isDslGeometryValueType,
  isDslOptionalValueType,
  isDslRecordValueType,
  isDslScalarValueType,
  isDslValueTypeAssignable,
  scalarExpressionTypeOfDslValueType,
  scalarTypeOfDslValueType,
  type DslArrayValueType,
  type DslValueType
} from "./dslValueTypes";
import { dslValueTypeOfGeometryArrayType, isDslNonArrayValueTypeAssignable } from "./geometryArrayTypes";
import type {
  DslArrayMappedValue,
  DslArraySemanticValue,
  GeometryArrayMappedValue,
  GeometryArraySemanticValue
} from "./geometryArraySemantics";
import {
  collectionLengthForValueId,
  collectionValueSemanticForStatement,
  geometryArrayDeferredModuleExportId,
  parseGeometryArrayDeferredModuleExportId,
  moduleParameterByName
} from "./geometryArraySemanticAnalysis";
import type { GenericArraySourceTarget, GenericArrayValueSemantic, GeometryArraySourceTarget } from "./geometryArraySemanticAnalysis";
import { collectionMappedValuesOf, resolveDslArrayExpression } from "./geometryArraySemantics";
import type { StatementIdentity } from "../document/statementIdentity";
import type {
  ModuleArgumentSemantic,
  ModuleDefinitionSemantic,
  ExternalModuleSemanticTarget,
  ModuleGeometryPropertySourceTarget,
  ModuleGeometryReferenceSemantic,
  ModuleGeometryReferenceSite,
  ModuleGeometrySourceTarget,
  ModuleGeometryValueSemantic,
  ModuleGeometryValueExpressionSemantic,
  ModuleParentReferenceSemantic,
  ModuleParentReferenceSite,
  ModuleParentSourceTarget,
  ModuleRecordConstructorFieldSemantic,
  ModuleRecordFieldValueExpressionSemantic,
  ModuleInstanceSemantic,
  ModuleGeometryReferenceRole,
  ModuleGeometryConstructionSemantic,
  ModuleRecordFieldSourceTarget,
  ModuleRecordReferenceSemantic,
  ModuleRecordSourceTarget,
  ModuleRecordValueSemantic,
  ModuleRecordValueExpressionSemantic,
  ModuleScalarExpressionSemantic,
  ModuleOptionalMemberReference,
  ModuleScalarExpressionSite,
  ModuleTextTemplateHoleSite,
  ModuleScalarSourceTarget,
  ModuleSourceTarget,
  ModuleSemanticAnalysis,
  ModuleSemanticAnalysisInput,
  ResolvedModuleCallee,
  ResolvedModuleExport,
  ModuleSourceExportEntry,
  ResolvedModuleGeometryExport,
  ResolvedModuleParameter,
  ResolvedModuleParameterBinding
} from "./moduleSemanticTypes";
import { conditionalPointExportValueId, unwrapModuleGeometrySourceTarget, isInlineGeometryOperand } from "./moduleSemanticTypes";
import { geometryArrayCoordinateSource } from "./geometryArrayCoordinate";
import type {
  RecordConstructorFieldSemantic,
  RecordDefinitionSemantic,
  RecordTypeIdentity,
  RecordValueExpressionSemantic
} from "./recordSemanticAnalysis";
import { authoredRecordImportUse, documentRecordTypeIdentity, parseRecordConstructorFields, resolveRecordMember, readableRecordFields, requiredRecordNoneIssue, requiredRecordReferenceNeedsResolution } from "./recordSemanticAnalysis";
import {
  qualifySemanticIdentity,
  qualifySourceLocation,
  type DocumentQualifiedSourceLocation
} from "../document/multiDocumentPrimitives";

type DiagnosticRelatedSource = {
  statementIndex: number;
  span: DslSpan;
  message: string;
  presentation?: DslDiagnosticPresentation;
};

type LocalDiagnostic = ModuleScalarLocalDiagnostic & {
  relatedSources?: readonly DiagnosticRelatedSource[];
};

type DefinitionState = {
  statement: Extract<DslStatement, { kind: "moduleDefinition" }>;
  statementIndex: number;
  statementId: StatementIdentity;
  declarationScopeId: ScopeId;
  bodyScopeId: ScopeId;
  parameters: ResolvedModuleParameter[];
  parameterByName: Map<string, { parameter: ResolvedModuleParameter; index: number }>;
  bodyStatementIndexes: number[];
};

type ModuleLexicalLookup =
  | { kind: "parameter"; definition: DefinitionState; parameter: { parameter: ResolvedModuleParameter; index: number } }
  | { kind: "iteration"; statementId: StatementIdentity; statementIndex: number; name: string; valueType?: DslValueType }
  | SourceLexicalLookup;

type ReferenceResolution = ModuleScalarReferenceResolution & {
  diagnostic?: LocalDiagnostic;
};

const scalarTypeOf = (type: DslModuleParameterType | null): ScalarType | null =>
  type && (type.kind === "number" || type.kind === "string" || type.kind === "boolean" || type.kind === "choice")
    ? type
    : null;

const geometryKindOf = moduleRuntimeGeometryKindOf;

const geometryKindOfCategory = (category: DslGeometryDeclarationCategory): "point" | "line" | null =>
  category === "point" ? "point" : category === "line" || category === "path" || category === "curve" || category === "arc" ? "line" : null;

const sourceSpanFor = (spans: DiagnosticSpanContext, statement: DslStatement, span: DslSpan) =>
  exactPhysicalSpan(spans, statement, span);

const toDiagnostic = (
  spans: DiagnosticSpanContext,
  statement: DslStatement,
  issue: LocalDiagnostic,
  relatedInformation: readonly DslDiagnosticRelatedInformation[] = []
): DslDiagnostic => {
  const physicalSpan = sourceSpanFor(spans, statement, issue.span);
  return {
    severity: "error",
    line: statement.line,
    column: issue.span.start + 1,
    code: issue.code,
    message: issue.message,
    exactSpanOnly: true,
    ...(physicalSpan ? { physicalSpan } : {}),
    ...(issue.presentation ? { presentation: issue.presentation } : { presentation: { key: `diagnostic.${issue.code}` } }),
    ...(relatedInformation.length ? { relatedInformation } : {}),
    ...(issue.expectedType ? { expectedType: issue.expectedType } : {}),
    ...(issue.actualType ? { actualType: issue.actualType } : {})
  };
};

const issue = (code: string, span: DslSpan, message: string, extra: Partial<LocalDiagnostic> = {}): LocalDiagnostic => ({
  code,
  span,
  message,
  presentation: { key: `diagnostic.${code}` },
  ...extra
});

type RecordSourceLookup =
  | {
      kind: "record";
      optionalMatchBinder?: true;
      valueType?: DslValueType;
      target: ModuleRecordSourceTarget;
      typeIdentity: RecordTypeIdentity;
      definition: RecordDefinitionSemantic;
      documentId?: import("../document/multiDocumentPrimitives").DocumentId;
    }
  | {
      kind: "blocked";
      resolution: "undefined" | "forward" | "ambiguous" | "invalid" | "outerCapture";
      diagnostic?: LocalDiagnostic;
    }
  | { kind: "notRecord" };

const resolveRecordSourceFieldTarget = (
  record: Extract<RecordSourceLookup, { kind: "record" }>,
  definitionFor: (identity: RecordTypeIdentity) => RecordDefinitionSemantic | null | undefined,
  reference: ModuleGeometryPropertyReferenceInput,
  allowOptionalTraversal = reference.allowOptionalTraversal ?? false
): ModuleRecordFieldSourceTarget | null => {
  const member = resolveRecordMember(record.definition, definitionFor, reference.property, allowOptionalTraversal);
  if (!member) return null;
  return {
    kind: "recordField",
    record: record.target,
    field: member.field.identity,
    fieldName: member.field.name,
    valueType: member.valueType,
    type: member.type,
    ...(member.fieldPath.length > 1 ? { fieldPath: member.fieldPath } : {}),
    ...(member.collectionIndex !== undefined ? { collectionIndex: member.collectionIndex, collectionFieldPath: member.collectionFieldPath } : {}),
    ...(member.property ? { property: member.property } : {})
  };
};

// Once lexical/export precedence has established the Record declaration, the
// nominal field and optional-receiver decision needs only Source facts. Keep
// the authored reference spans and canonical field target unchanged.
const resolveRecordSourceMember = (
  record: Extract<RecordSourceLookup, { kind: "record" }>,
  definitionFor: (identity: RecordTypeIdentity) => RecordDefinitionSemantic | null | undefined,
  reference: ModuleGeometryPropertyReferenceInput,
  parameterFacts: () => { isOptional: () => boolean; relatedSources: () => readonly DiagnosticRelatedSource[] }
): ModuleGeometryPropertyReferenceResolution => {
  const fieldTarget = resolveRecordSourceFieldTarget(record, definitionFor, reference);
  if (!fieldTarget) {
    return {
      target: null,
      type: null,
      resolution: "invalid",
      diagnostic: issue(
        "module-record-field-unknown",
        reference.propertySpan,
        `record「${record.definition.name}」に field「${reference.property}」はありません。`,
        { authoredSourceProof:true,presentation: { key: "diagnostic.module-record-field-unknown", parameters: { record: record.definition.name, field: reference.property } } }
      )
    };
  }
  const parameter = parameterFacts();
  if (
    !record.optionalMatchBinder &&
    (isDslOptionalValueType(record.valueType) ||
      parameter.isOptional()) &&
    !reference.allowOptionalTraversal
  ) {
    return {
      target: fieldTarget,
      type: null,
      resolution: "invalid",
      diagnostic: issue(
        "module-optional-value-required",
        reference.elementNameSpan,
        `optional module parameter「${reference.elementName}」は optional member access または明示的な optional 解決が必要です。`,
        {
          relatedSources: parameter.relatedSources(),
          presentation: { key: "diagnostic.module-optional-value-required", parameters: { name: reference.elementName } }
        }
      )
    };
  }
  return { target: fieldTarget, type: fieldTarget.type, resolution: fieldTarget.type ? "resolved" : "invalid" };
};

const recordMemberPrefixAllowsGuard = (
  container: DslValueType | null,
  reference: ModuleOptionalMemberReferenceInput & { receiver: Extract<ScalarExpressionAst, { kind: "geometryProperty" }> }
): boolean => {
  if (reference.authoredOperator?.role === "geometry") {
    // A required Record can expose an optional geometry field. The
    // geometry guard does not also unwrap an optional Record receiver.
    if (!isDslRecordValueType(container)) return false;
  } else if (reference.authoredOperator?.role === "member") {
    // The ordinary prefix cannot implicitly unwrap its root receiver.
    // A guard on a later member cannot supply a missing earlier guard.
    if (isDslOptionalValueType(container) ||
        (reference.receiver.occurrenceIndex && isDslArrayValueType(container) &&
          isDslOptionalValueType(container.elementType))) return false;
  }
  return true;
};

const guardedMemberRoleAllowsType = (
  operator: NonNullable<ModuleOptionalMemberReferenceInput["authoredOperator"]>,
  required: DslValueType | null
): boolean => {
  return operator.role === "geometry"
    ? isDslGeometryValueType(required) && (!operator.endpoint || Boolean(sourceNumericGeometryPropertyForStaticTarget(
        numericGeometryStaticTargetForModuleInterface(required.kind), [operator.endpoint.name, operator.endpoint.axis]
      )))
    : isDslRecordValueType(required) || isDslArrayValueType(required);
};

export const EXAMPLE_OCCURRENCE_INACCESSIBLE = "example-occurrence-inaccessible";

export const moduleOwnerIndexOf = (statements: readonly DslStatement[], statementIndex: number): number | null => {
  const visited = new Set<number>();
  let enclosing = statements[statementIndex]?.enclosing ?? null;
  while (enclosing && !visited.has(enclosing.statementIndex)) {
    visited.add(enclosing.statementIndex);
    if (statements[enclosing.statementIndex]?.kind === "moduleDefinition") return enclosing.statementIndex;
    enclosing = statements[enclosing.statementIndex]?.enclosing ?? null;
  }
  return null;
};

const forGroupTemplateOwnerIndex = (
  statements: readonly DslStatement[], statementIndex: number
): number | null => {
  const visited = new Set<number>();
  let enclosing = statements[statementIndex]?.enclosing ?? null;
  while (enclosing && !visited.has(enclosing.statementIndex)) {
    visited.add(enclosing.statementIndex);
    const candidate = statements[enclosing.statementIndex];
    if (candidate?.kind === "element" && candidate.type === "forGroup") return enclosing.statementIndex;
    enclosing = candidate?.enclosing ?? null;
  }
  return null;
};

export const isMaterializedForGroupTemplate = (
  statements: readonly DslStatement[], statementIndex: number
): boolean => forGroupTemplateOwnerIndex(statements, statementIndex) !== null;

/** An unindexed input shares the author's Module and statement-for frame.
 * A non-generated producer is an ordinary private binding, not a frame slot. */
export const isUnindexedModuleConstructionInputSite = (
  statements: readonly DslStatement[],
  moduleIndex: number,
  statementIndex: number,
  ownerStatementIndex: number
): boolean =>
  moduleOwnerIndexOf(statements, ownerStatementIndex) === moduleIndex &&
  forGroupTemplateOwnerIndex(statements, ownerStatementIndex) === forGroupTemplateOwnerIndex(statements, statementIndex);

/** Explicit ordinals read completed expansions, not another in-flight frame. */
export const isIndexedModuleConstructionInputSite = (
  statements: readonly DslStatement[],
  moduleIndex: number,
  statementIndex: number,
  ownerStatementIndex: number
): boolean =>
  moduleOwnerIndexOf(statements, ownerStatementIndex) === moduleIndex &&
  forGroupTemplateOwnerIndex(statements, statementIndex) === null &&
  isMaterializedForGroupTemplate(statements, ownerStatementIndex);

/** Named owner of a completed iteration template, shared by indexed lookup
 * and source operations that must spell the same template in another scope. */
export const indexedForGroupTemplateNamedScope = (sourceNamespace:SourceLexicalNamespaceIndex,candidate:SourceLexicalDeclaration) =>
  scopeChain(sourceNamespace.scopeIndex,candidate.scopeId)
    .map(id=>sourceNamespace.scopeIndex.scopes.get(id))
    .find(scope=>scope?.kind==="namespace"||scope?.kind==="group"||scope?.kind==="module"||scope?.kind==="example"||scope?.kind==="root")?.id;

export const indexedForGroupTemplateDeclarationsAt = (
  sourceNamespace: SourceLexicalNamespaceIndex,
  statements: readonly DslStatement[],
  useIndex: number,
  name: string,
  moduleOwner = moduleOwnerIndexOf(statements, useIndex)
) => {
  const exampleOwner = enclosingExampleIndex(statements, useIndex);
  const path=parseDslReferenceToken(name);
  const leaf=path.segments.at(-1);
  const qualified=path.absolute||path.segments.length>1;

  let expectedScope:string|undefined;
  if(qualified){
    const segments=path.segments.slice(0,-1);
    if(segments.length){
      const prefix=resolveSourceLexicalPath(sourceNamespace,useIndex,{absolute:path.absolute,segments});
      if(prefix.kind!=="resolved"||!(prefix.declaration.kind==="namespace"||prefix.declaration.kind==="group"))return {declarations:[],hiddenExample:false};
      expectedScope=sourceNamespaceScopeIdForDeclaration(prefix.declaration)??undefined;
    } else {
      expectedScope=sourceAbsoluteRootScope(sourceNamespace,useIndex)??undefined;
    }
    if(!expectedScope)return {declarations:[],hiddenExample:false};
  }
  const visibleScopes = qualified ? [expectedScope!] :
    scopeChain(sourceNamespace.scopeIndex,sourceNamespace.scopeIndex.scopeOfStatement.get(useIndex)??sourceNamespace.scopeIndex.rootScopeId)
      .filter(id=>["namespace","group","module","example","root"].includes(sourceNamespace.scopeIndex.scopes.get(id)?.kind??""));
  // Project completed iteration templates into their exact named owner. The
  // normal lexical chain determines visibility and nearest-owner shadowing;
  // a same-spelled template in a sibling namespace must never participate.
  const byScope = new Map<string, SourceLexicalDeclaration[]>();
  let hiddenExample = false;
  for (const candidate of sourceNamespace.allDeclarations) {
    if (candidate.kind !== "geometry" || candidate.name !== leaf ||
        !isMaterializedForGroupTemplate(statements, candidate.statementIndex) ||
        moduleOwnerIndexOf(statements, candidate.statementIndex) !== moduleOwner) continue;
    const candidateExample = enclosingExampleIndex(statements, candidate.statementIndex);
    if (candidateExample !== exampleOwner && candidateExample !== undefined) {
      hiddenExample = true;
      continue;
    }
    const owner=indexedForGroupTemplateNamedScope(sourceNamespace,candidate);
    if(!owner||!visibleScopes.includes(owner))continue;
    const values=byScope.get(owner)??[];
    values.push(candidate);
    byScope.set(owner,values);
  }
  for(const scope of visibleScopes){
    const declarations=byScope.get(scope);
    if(declarations?.length)return {declarations,hiddenExample};
    // An ordinary declaration in a closer scope shadows a completed
    // expansion with that spelling in an outer scope.
    if(leaf&&sourceNamespace.declarationsByScopeAndName.get(scope)?.get(leaf)?.some(d=>d.kind!=="style"&&d.kind!=="layer"))break;
  }
  return { declarations: [], hiddenExample };
};

/** Resolve a `.loop` prefix against the same authored completed-template
 * owner used by indexed geometry reads. A selected member is not a geometry
 * property and cannot inherit an alias, part, transformed stage or export. */
export const loopMemberSourceCandidates = (
  namespace: SourceLexicalNamespaceIndex,
  statements: readonly DslStatement[],
  stableStatementIdByIndex: ReadonlyMap<number, StatementIdentity> | undefined,
  useIndex: number,
  receiver: string
): readonly Omit<import("./moduleSemanticTypes").LoopMemberSourceTarget,"access"|"projectedType"|"fieldOccurrences"|"geometryProperty"|"geometryPointKey">[] => {
  const path = parseDslReferenceToken(receiver);
  if (path.moduleBody || !path.segments.length) return [];
  const owner = moduleOwnerIndexOf(statements, useIndex);
  const lexical = resolveSourceLexicalPath(namespace, useIndex, path);
  const candidates = lexical.kind === "resolved" ? [lexical.declaration] : lexical.kind === "undefined"
    ? indexedForGroupTemplateDeclarationsAt(namespace, statements, useIndex, receiver, owner).declarations : [];
  const candidate = candidates.length === 1 ? candidates[0] : undefined;
  if (!candidate || candidate.kind !== "geometry" || candidate.statement.kind !== "element" ||
      !isGeometryDeclarationCategory(candidate.statement.category) ||
      !isMaterializedForGroupTemplate(statements, candidate.statementIndex) ||
      moduleOwnerIndexOf(statements, candidate.statementIndex) !== owner ||
      candidate.statement.extractPart) return [];
  const candidateExample = enclosingExampleIndex(statements, candidate.statementIndex);
  if (candidateExample !== undefined && candidateExample !== enclosingExampleIndex(statements, useIndex)) return [];
  const slots: import("../scalars/lexicalScopeIndex").ForGroupIterationSlot[]=[];
  for(const id of scopeChain(namespace.scopeIndex,candidate.scopeId)){
    if(namespace.scopeIndex.scopes.get(id)?.kind==="module")break;
    const slot=namespace.scopeIndex.forGroupIterationSlots.get(id);
    if(slot)slots.push(slot);
  }
  return slots.flatMap(slot=>{
    const binderOwnerStatementId=slot.statementId;
    if(!slot.name||!slot.valueType||!slot.nameSpan||!binderOwnerStatementId||
       (stableStatementIdByIndex!==undefined&&stableStatementIdByIndex.get(slot.statementIndex)!==binderOwnerStatementId)||
       slots.filter(other=>other.name===slot.name).length!==1)return [];
    return [{kind:"loopMember",templateStatementId:candidate.statementId,
      templateStatementIndex:candidate.statementIndex,moduleDefinitionStatementIndex:owner,
      binderStatementIndex:slot.statementIndex,binderOwnerStatementId,
      binderId:`binding:iteration:${binderOwnerStatementId}`,binderName:slot.name,
      binderDeclarationSpan:slot.nameSpan,valueType:slot.valueType}];
  });
};

export const resolveLoopMemberSourceTarget = (
  namespace:SourceLexicalNamespaceIndex,statements:readonly DslStatement[],
  stableStatementIdByIndex:ReadonlyMap<number,StatementIdentity>,useIndex:number,
  access:AuthoredLoopMemberAccess
):import("./moduleSemanticTypes").LoopMemberSourceTarget|null=>{
  const candidate=loopMemberSourceCandidates(namespace,statements,stableStatementIdByIndex,useIndex,access.receiver.name)
    .find(slot=>slot.binderName===access.binderName);
  if(!candidate)return null;
  let projectedType:DslValueType=candidate.valueType;
  const fieldOccurrences:import("./moduleSemanticTypes").LoopMemberSourceTarget["fieldOccurrences"][number][]=[];
  let geometryProperty:string|undefined;
  let geometryPointKey:"start"|"end"|undefined;
  const fields=namespace.recordSemanticAnalysis?.definitionsByStatementId;
  // Resolve one authored segment at a time, preserving the ordinary/guarded
  // marker roles. Use the common nominal field owner and geometry catalog.
  for(let at=0;at<access.suffix.length;at++){
    const part=access.suffix[at]!;
    if(part.kind==="index")return null;
    const optional=isDslOptionalValueType(projectedType);
    if(optional!==part.optional)return null;
    const required=dslRequiredValueTypeOf(projectedType);
    if(part.kind==="member"&&isDslRecordValueType(required)){
      const definition=required.identity?fields?.get(required.identity):undefined;
      const member=definition&&resolveRecordMember(definition,id=>fields?.get(id),part.name);
      if(!member)return null;
      fieldOccurrences.push({field:member.field.identity,span:part.nameRange});
      projectedType=optional&&!isDslOptionalValueType(member.valueType)?{kind:"optional",valueType:member.valueType as import("./dslValueTypes").DslOptionalValueType["valueType"]}:member.valueType;
      continue;
    }
    if(part.kind==="geometry"&&isDslGeometryValueType(required)){
      const rest=access.suffix.slice(at);
      if(!rest.every(token=>token.kind==="geometry"&&token.optional===optional))return null;
      const selectors=rest.map(token=>token.kind==="geometry"?token.name:"");
      if(required.kind!=="point"&&selectors.length===1&&(selectors[0]==="start"||selectors[0]==="end")){
        geometryPointKey=selectors[0];
        projectedType=optional?{kind:"optional",valueType:{kind:"point"}}:{kind:"point"};
        break;
      }
      geometryProperty=sourceNumericGeometryPropertyForStaticTarget(numericGeometryStaticTargetForModuleInterface(required.kind),selectors)??undefined;
      if(!geometryProperty)return null;
      projectedType=optional?{kind:"optional",valueType:{kind:"number"}}:{kind:"number"};
      break;
    }
    return null;
  }
  return {...candidate,access,projectedType,fieldOccurrences,...(geometryProperty?{geometryProperty}:{}),...(geometryPointKey?{geometryPointKey}:{})};
};

/** Collect the same parser-owned loop member receipts for typed scalar
 * frontends that already use the shared geometry/property typechecker. */
export const loopMemberReferencesForAst=(ast:ScalarExpressionAst,resolve:(access:AuthoredLoopMemberAccess)=>import("./moduleSemanticTypes").LoopMemberSourceTarget|null)=>{
  const references=new Map<number,import("./moduleSemanticTypes").LoopMemberSourceTarget>();
  const visit=(node:ScalarExpressionAst,boundNames:ReadonlySet<string>)=>{
    const access=node.kind==="referenceAccess"?projectAuthoredLoopMember(node):null;
    const path=access?parseDslReferenceToken(access.receiver.name):null;
    const source=access&&path&&(path.absolute||!boundNames.has(path.segments[0]!))&&resolve(access);
    if(source)references.set(node.span.start,source);
    if(node.kind==="valueMatch"){
      visit(node.scrutinee,boundNames);
      for(const arm of node.arms)visit(arm.expression,arm.binder?new Set([...boundNames,arm.binder]):boundNames);
    }else for(const child of scalarExpressionChildren(node))visit(child,boundNames);
  };
  visit(ast,new Set());
  return references;
};

/** Reuse the compiler's completed-template lookup, but require an exact
 * semantic template identity and prove each qualifier for Source operations.
 * Callers must establish that the authored operand is actually indexed. */
export const resolvedIndexedForGroupTemplatePath = (
  namespace:SourceLexicalNamespaceIndex,statements:readonly DslStatement[],useIndex:number,path:DslReferencePath,statementId:string
):readonly SourceLexicalDeclaration[]|null=>{
  if(resolveSourceLexicalPath(namespace,useIndex,path).kind!=="undefined")return null;
  const {declarations}=indexedForGroupTemplateDeclarationsAt(namespace,statements,useIndex,formatDslReferencePath(path));
  if(declarations.length!==1||declarations[0]!.statementId!==statementId)return null;
  if(path.segments.length===1)return declarations;
  const prefix=resolveSourceLexicalPathSegments(namespace,useIndex,{...path,segments:path.segments.slice(0,-1)});
  return prefix.lookup.kind==="resolved"&&prefix.segments.length===path.segments.length-1?[...prefix.segments,...declarations]:null;
};


const isDirectModuleChild = (statement: DslStatement, moduleIndex: number) =>
  statement.enclosing?.statementIndex === moduleIndex;

const statementIdAt = (
  stableStatementIdByIndex: ReadonlyMap<number, StatementIdentity>,
  statementIndex: number
): StatementIdentity => {
  const id = stableStatementIdByIndex.get(statementIndex);
  if (id === undefined) throw new Error(`moduleSemanticAnalysis: no stable statement identity for index ${statementIndex}`);
  return id;
};

const moduleExportOperandKey = (target: ModuleGeometrySourceTarget, ownerId: StatementIdentity): string => {
  const endpoint = "pointKey" in target ? target.pointKey : undefined;
  const stage = "stagePath" in target ? target.stagePath : undefined;
  const scalarSelector = (selector: ModuleScalarExpressionSemantic | null) => selector && [
    selector.ast, selector.references.map(reference => reference.target), selector.geometryProperties.map(property => property.target)
  ];
  const path = target.kind === "parameter" ? [target.definitionStatementId, target.parameterIndex]
    : target.kind === "recordFieldValue" ? [ownerId, target.record.kind,
      target.record.kind === "recordParameter" ? target.record.parameterIndex
        : target.record.kind === "deferredModuleRecordExport" ? target.record.exportedIdentity ?? target.record.exportedStatementId
        : target.record.kind === "recordCollectionIndex" ? scalarSelector(target.record.index) : undefined,
      target.fieldPath ?? [target.field], target.collectionIndex]
    : target.kind === "constructionInput" ? [target.ownerStatementId, target.parameterKey]
    : target.kind === "instanceViewMember" ? [target.definitionStatementId, target.parameterIndex,
      target.producerDocumentId, target.producerDefinitionStatementId, target.sourceSlot.blockStatementId, target.sourceSlot.entryIndex]
    : target.kind === "deferredModuleExport" ? [target.instanceIdentity ?? target.instanceStatementId, target.exportedIdentity ?? target.exportName]
    : target.kind === "forGroupOccurrence" ? [target.identity ?? target.statementId, scalarSelector(target.index)]
    : target.kind === "collectionIndex" ? [target.collectionValueId, scalarSelector(target.index)]
    : [ownerId];
  return JSON.stringify([target.kind, path, stage, endpoint], (key, value: unknown) =>
    /(?:span|range)$/i.test(key) ? undefined : value);
};

const geometryParameterTarget = (
  definition: DefinitionState,
  parameter: { parameter: ResolvedModuleParameter; index: number }
): Extract<ModuleGeometrySourceTarget, { kind: "parameter" }> | null => {
  const geometryKind = geometryKindOf(parameter.parameter.type);
  return geometryKind
    ? {
        kind: "parameter",
        definitionStatementId: definition.statementId,
        parameterIndex: parameter.index,
        geometryKind
      }
    : null;
};

const scalarParameterTarget = (
  definition: DefinitionState,
  parameter: { parameter: ResolvedModuleParameter; index: number }
): ModuleScalarSourceTarget | null => {
  return scalarTypeOf(parameter.parameter.type)
    ? { kind: "parameter", definitionStatementId: definition.statementId, parameterIndex: parameter.index }
    : null;
};

const sourceDeclarationResolution = (
  sourceNamespace: SourceLexicalNamespaceIndex,
  statementIndex: number,
  name: string
): SourceLexicalLookup => resolveSourceLexicalDeclaration(sourceNamespace, statementIndex, name);

const statementLocationFor = (
  source: DocumentQualifiedSourceLocation["source"] | undefined,
  statement: DslStatement | undefined
): DocumentQualifiedSourceLocation | undefined => {
  if (!source || !statement) return undefined;
  const physical = statement.namePhysicalSpan?.segments;
  const range = physical && physical.length > 0
    ? { from: physical[0]!.from, to: physical.at(-1)!.to }
    : { from: statement.documentRange.from, to: statement.documentRange.to };
  return qualifySourceLocation(source, range);
};

/** Resolve normal CAD namespace paths such as `Front::Seam::Point`.
 * Module export namespaces are handled separately, so this remains entirely
 * source-derived && does not introduce runtime name resolution. */
const qualifiedSourceDeclarationResolution = (
  sourceNamespace: SourceLexicalNamespaceIndex,
  statementIndex: number,
  path: ReturnType<typeof parseDslReferenceToken>
): SourceLexicalLookup | null => {
  if (path.segments.length < 2 && !path.absolute) return null;
  return resolveSourceLexicalPath(sourceNamespace, statementIndex, path);
};

const declarationGeometryTarget = (
  declaration: SourceLexicalDeclaration,
  stableStatementIdByIndex: ReadonlyMap<number, StatementIdentity>
): Extract<ModuleGeometrySourceTarget, { kind: "sourceGeometry" }> | null => {
  if (declaration.kind !== "geometry" || declaration.statement.kind !== "element" || !isGeometryDeclarationCategory(declaration.statement.category)) return null;
  const geometryKind = geometryKindOfCategory(declaration.statement.category);
  if (!geometryKind) return null;
  return {
    kind: "sourceGeometry",
    statementId: statementIdAt(stableStatementIdByIndex, declaration.statementIndex),
    statementIndex: declaration.statementIndex,
    category: declaration.statement.category,
    geometryKind
  };
};

const declarationGeometryPropertyTarget = (
  declaration: SourceLexicalDeclaration,
  stableStatementIdByIndex: ReadonlyMap<number, StatementIdentity>,
  property: string
): Extract<ModuleGeometryPropertySourceTarget, { kind: "sourceGeometryProperty" }> | null => {
  if (declaration.kind !== "geometry" || declaration.statement.kind !== "element" || !isGeometryDeclarationCategory(declaration.statement.category)) return null;
  return {
    kind: "sourceGeometryProperty",
    statementId: statementIdAt(stableStatementIdByIndex, declaration.statementIndex),
    statementIndex: declaration.statementIndex,
    category: declaration.statement.category,
    property
  };
};

const geometryPropertyTargetForSourceTarget = (
  target: ModuleGeometrySourceTarget,
  property: string,
  pointKey?: string
): ModuleGeometryPropertySourceTarget | null => {
  if (target.kind === "constructionInput") {
    return target.sourceTarget
      ? geometryPropertyTargetForSourceTarget(target.sourceTarget, property, pointKey)
      : null;
  }
  const effectivePointKey = pointKey ?? ("pointKey" in target ? target.pointKey : undefined);
  const stagePath = "stagePath" in target ? target.stagePath : undefined;
  if (target.kind === "geometryValue") {
    // Record-field aliases already have an immutable geometry occurrence.
    // Preserve that occurrence when the backing value has no direct scalar
    // property target, rather than dropping the property's resolved identity.
    const backingProperty = target.backingTarget
      ? geometryPropertyTargetForSourceTarget(target.backingTarget, property, effectivePointKey)
      : null;
    if (backingProperty) return backingProperty;
    return {
      kind: "geometryValueProperty",
      statementId: target.statementId,
      statementIndex: target.statementIndex,
      declaredInterfaceType: target.declaredInterfaceType,
      ...(target.ownerModuleDefinitionStatementId !== undefined ? { ownerModuleDefinitionStatementId: target.ownerModuleDefinitionStatementId } : {}),
      ...(target.ownerModuleDefinitionStatementIndex !== undefined ? { ownerModuleDefinitionStatementIndex: target.ownerModuleDefinitionStatementIndex } : {}),
      property,
      ...(effectivePointKey ? { pointKey: effectivePointKey } : {}),
      ...(stagePath ? { stagePath } : {}),
      ...(target.identity ? { identity: target.identity } : {})
    };
  }
  if (target.kind === "parameter") {
    return {
      ...target,
      kind: "parameterProperty",
      property,
      ...(effectivePointKey ? { pointKey: effectivePointKey } : {})
    };
  }
  if (target.kind === "sourceGeometry") {
    return {
      kind: "sourceGeometryProperty",
      statementId: target.statementId,
      statementIndex: target.statementIndex,
      category: target.category,
      property,
      ...(effectivePointKey ? { pointKey: effectivePointKey } : {}),
      ...(stagePath ? { stagePath } : {}),
      ...(target.identity ? { identity: target.identity } : {})
    };
  }
  if (target.kind === "deferredModuleExport") {
    return {
      kind: "deferredModuleExportProperty",
      instanceStatementId: target.instanceStatementId,
      instanceStatementIndex: target.instanceStatementIndex,
      instanceName: target.instanceName,
      exportName: target.exportName,
      property,
      ...(effectivePointKey ? { pointKey: effectivePointKey } : {}),
      referenceSpan: target.referenceSpan,
      instanceSpan: target.instanceSpan,
      memberSpan: target.memberSpan,
      ...(stagePath ? { stagePath } : {}),
      ...(target.instanceIdentity ? { instanceIdentity: target.instanceIdentity } : {}),
      ...(target.exportedIdentity ? { exportedIdentity: target.exportedIdentity } : {})
    };
  }
  return null;
};

const numericGeometryTargetForStatement = (
  statement: DslStatement | undefined,
  options: { intermediatePointCount?: number } = {}
): NumericGeometryStaticTarget | null =>
  statement?.kind === "element"
    ? numericGeometryStaticTargetForConstruction(statement.category, statement.construction, options)
    : null;

const intermediatePointCountForStatement = (statement: DslStatement | undefined): number | undefined => {
  if (statement?.kind !== "element" || statement.category !== "curve" || statement.construction !== "bezier") {
    return undefined;
  }
  const value = statement.attrs.find((attribute) => attribute.key === "intermediates")?.value;
  return value === undefined ? 0 : splitDslList(value).filter((item) => item.trim().length > 0).length;
};

const numericGeometryTargetForExport = (
  category: DslGeometryDeclarationCategory,
  statement: DslStatement | undefined
): NumericGeometryStaticTarget | null => {
  if (category === "point") return numericGeometryStaticTargetForModuleInterface("point");
  // Module geometry exports are exposed through the declared public geometry
  // interface, not through the concrete construction that produced them.
  // There is no public arc/Bezier interface yet, so line/path exports keep the
  // common path surface even when their source statement is concrete.
  if (category === "line" || category === "curve" || category === "arc") {
    return numericGeometryStaticTargetForModuleInterface("path");
  }
  const fromStatement = numericGeometryTargetForStatement(statement);
  if (fromStatement) return fromStatement;
  if (category === "text") return numericGeometryStaticTargetForConstruction("text", "");
  if (category === "image") return numericGeometryStaticTargetForConstruction("image", "");
  return numericGeometryStaticTargetForConstruction("line", "offset");
};

const choiceGeometryPropertyTypeForStatement = (
  statement: DslStatement | undefined,
  property: string
): ScalarType | null => {
  if (statement?.kind !== "element" || !statement.type) return null;
  const definition = getParameterDefinitions({ type: statement.type, intermediatePoints: [] } as never)
    .find((candidate) => candidate.key === property);
  const type = scalarTypeForParameterDefinition(definition);
  return type?.kind === "choice" ? type : null;
};

const declarationParentTarget = (
  declaration: SourceLexicalDeclaration,
  stableStatementIdByIndex: ReadonlyMap<number, StatementIdentity>
): ModuleParentSourceTarget | null => {
  if (declaration.kind !== "group" && declaration.kind !== "conditionalGroup" && declaration.kind !== "forGroup") return null;
  return {
    kind: "sourceContainer",
    statementId: statementIdAt(stableStatementIdByIndex, declaration.statementIndex),
    statementIndex: declaration.statementIndex,
    containerKind: declaration.kind
  };
};

const moduleCalleeDiagnosticCode = (resolution: ModuleInstanceSemantic["calleeResolution"]): string => {
  switch (resolution) {
    case "forward": return "module-forward-callee";
    case "notModule": return "module-callee-not-definition";
    case "ambiguous": return "module-ambiguous-callee";
    case "undefined": return "module-unresolved-callee";
    case "resolved": return "module-resolved-callee";
  }
};

export const analyzeModuleSemantics = (input: ModuleSemanticAnalysisInput): ModuleSemanticAnalysis => {
  const { statements, stableStatementIdByIndex, sourceNamespace, spans } = input;
  const recordAnalysis = sourceNamespace.recordSemanticAnalysis;
  const recordDefaults = new Map<BindingId, import("./moduleSemanticTypes").ModuleRecordDefaultSemantic>();
  const compilingRecordDefaults = new Set<BindingId>();
  const recordTypeIdentityByParameter = new Map(
    (recordAnalysis?.moduleParameters ?? []).map((parameter) => [
      `${parameter.definitionStatementId}:${parameter.parameterIndex}`,
      parameter.typeIdentity
    ] as const)
  );
  const diagnostics: DslDiagnostic[] = [];
  const localDiagnosticsByStatement = new Map<number, LocalDiagnostic[]>();
  const rootScalarSourceCheckedDiagnostics = new Map<StatementIdentity,DslDiagnostic[]>();
  const retainCheckedRootScalarDiagnostics=(statementIndex:number,raw:string,span:DslSpan,expression:ModuleScalarExpressionSemantic|null,local:readonly LocalDiagnostic[])=>{
    const statement=statements[statementIndex],id=stableStatementIdByIndex.get(statementIndex);
    if(!statement||!id||input.logicalTextByStatementIndex?.get(statementIndex)?.slice(span.start,span.end)!==raw)return;
    // Complete authored operand typing and exact resolver-owned faults are
    // diagnostic facts even when ordinary lowering must later be withheld.
    const complete=expression===null||
      (expression.references.every(reference=>reference.resolution==="resolved")&&
       expression.geometryProperties.every(reference=>reference.resolution==="resolved")&&
       (expression.optionalMembers??[]).every(reference=>reference.resolution==="resolved")&&
       expression.geometryBuiltinArguments.every(argument=>argument.reference.resolution==="resolved"));
    const checked=local.flatMap(diagnostic=>{
      if(!complete&&!diagnostic.authoredSourceProof)return [];
      const projected=toDiagnostic(spans,statement,diagnostic);
      return projected.physicalSpan?.segments.length?[{...projected,statementIndex}]:[];
    });
    if(checked.length)rootScalarSourceCheckedDiagnostics.set(id,
      [...rootScalarSourceCheckedDiagnostics.get(id)??[],...checked]);
  };
  let suppressLocalDiagnostics = false;
  // The legacy inline geometry collection runtime owns its diagnostics.
  // Collect only the diagnostics of a source-only reference proof locally;
  // a failed proof cannot contribute an occurrence or alter runtime errors.
  let sourceCollectionProofDiagnostics: LocalDiagnostic[] | null = null;
  // Root record scalar fields are also projected through the shared scalar
  // lowering owner. When generalized fields are validated here, keep scalar
  // diagnostics on that existing owner while allowing geometry/collection/
  // nested-record validation to report from this semantic pass.
  let suppressScalarRecordFieldDiagnostics = false;
  const addLocal = (statementIndex: number, local: LocalDiagnostic) => {
    if (sourceCollectionProofDiagnostics) { sourceCollectionProofDiagnostics.push(local); return; }
    if (suppressLocalDiagnostics && local.code !== "module-collection-index-type" &&
      local.code !== EXAMPLE_OCCURRENCE_INACCESSIBLE && local.code !== "geometry-member-requires-dot" &&
      !local.code.startsWith("module-record-") && local.code !== "module-optional-value-required" && !local.code.startsWith("module-instance-view-")) return;
    const bucket = localDiagnosticsByStatement.get(statementIndex) ?? [];
    bucket.push(local);
    localDiagnosticsByStatement.set(statementIndex, bucket);
  };
  const relatedAt = (
    statementIndex: number,
    span: DslSpan | null | undefined,
    message: string,
    presentation?: DslDiagnosticPresentation
  ): DiagnosticRelatedSource[] => span ? [{ statementIndex, span, message, ...(presentation ? { presentation } : {}) }] : [];
  const relatedForDeclaration = (
    declaration: SourceLexicalDeclaration,
    message = "Related declaration"
  ): DiagnosticRelatedSource[] => relatedAt(
    declaration.statementIndex,
    declaration.nameSpan ?? declaration.statement.keywordSpan,
    message,
    { key: "diagnostic.related.declaration" }
  );
  const definitionStates: DefinitionState[] = [];
  const stateByIndex = new Map<number, DefinitionState>();
  const geometryValuesByStatementIndex = new Map<number, ModuleGeometryValueSemantic>();
  const inlineGeometryOperandValues = new Map<StatementIdentity, ModuleGeometryValueSemantic>();
  const geometryCarryOperandValues: ModuleGeometryValueSemantic[] = [];
  const instances: ModuleInstanceSemantic[] = [];
  const definitions = statements
    .map((statement, statementIndex) => ({ statement, statementIndex }))
    .filter((entry): entry is { statement: Extract<DslStatement, { kind: "moduleDefinition" }>; statementIndex: number } => entry.statement.kind === "moduleDefinition");

  for (const { statement, statementIndex } of definitions) {
    const statementId = statementIdAt(stableStatementIdByIndex, statementIndex);
    const definitionIdentity = input.documentId
      ? qualifySemanticIdentity(input.documentId, statementId)
      : undefined;
    const declarationScopeId = sourceNamespace.scopeIndex.scopeOfStatement.get(statementIndex) ?? sourceNamespace.scopeIndex.rootScopeId;
    const bodyScopeId = `module:${statementId}`;
    const parameters: ResolvedModuleParameter[] = statement.parameters.map((parameter, parameterIndex) => ({
      definitionStatementId: statementId,
      parameterIndex,
      ...(definitionIdentity ? { definitionIdentity } : {}),
      name: parameter.name,
      type: parameter.type,
      valueType: recordAnalysis?.moduleParameters.find(p => p.definitionStatementId === statementId && p.parameterIndex === parameterIndex)?.valueType
        ?? (() => {
          const array = sourceNamespace.geometryArraySemanticAnalysis?.genericModuleParametersBySlot.get(`${statementId}:${parameterIndex}`)?.valueType;
          return array && isDslOptionalValueType(parameter.valueType) ? { kind: "optional" as const, valueType: array } : array;
        })()
        ?? parameter.valueType,
      recordTypeIdentity: recordTypeIdentityByParameter.get(`${statementId}:${parameterIndex}`) ?? null,
      optional: isDslOptionalValueType(parameter.valueType),
      required: !isDslOptionalValueType(parameter.valueType) && parameter.defaultValue === null,
      defaultValue: parameter.defaultValue,
      defaultSpan: parameter.defaultSpan,
      defaultExpression: null
    }));
    const parameterByName = new Map<string, { parameter: ResolvedModuleParameter; index: number }>();
    for (const [parameterIndex, parameter] of parameters.entries()) {
      const previous = parameterByName.get(parameter.name);
      if (previous) {
        addLocal(statementIndex, issue(
          "module-parameter-duplicate",
          statement.parameters[parameterIndex].nameSpan ?? statement.keywordSpan,
          `module parameter「${parameter.name}」が重複しています。`,
          {
            presentation: { key: "diagnostic.module-parameter-duplicate", parameters: { parameter: parameter.name } },
            relatedSources: relatedAt(
              statementIndex,
              statement.parameters[previous.index].nameSpan ?? statement.keywordSpan,
              "First parameter with this name",
              { key: "diagnostic.related.first-parameter" }
            )
          }
        ));
      } else if (parameter.name) {
        parameterByName.set(parameter.name, { parameter, index: parameterIndex });
      }
    }
    const bodyStatementIndexes = statements
      .map((candidate, candidateIndex) => ({ candidate, candidateIndex }))
      .filter(({ candidate, candidateIndex }) => moduleOwnerIndexOf(statements, candidateIndex) === statementIndex && candidate.kind !== "blockEnd" && candidate.kind !== "blockElse")
      .map(({ candidateIndex }) => candidateIndex);
    const state: DefinitionState = { statement, statementIndex, statementId, declarationScopeId, bodyScopeId, parameters, parameterByName, bodyStatementIndexes };
    definitionStates.push(state);
    stateByIndex.set(statementIndex, state);
  }

  const relatedForParameter = (
    definition: DefinitionState,
    parameterIndex: number,
    preferType = false,
    message = preferType ? "Expected parameter type" : "Related parameter declaration"
  ): DiagnosticRelatedSource[] => {
    const parameter = definition.statement.parameters[parameterIndex];
    if (!parameter) return [];
    return relatedAt(
      definition.statementIndex,
      preferType ? parameter.typeSpan ?? parameter.nameSpan : parameter.nameSpan ?? parameter.typeSpan,
      message,
      { key: preferType ? "diagnostic.related.expected-parameter-type" : "diagnostic.related.parameter-declaration" }
    );
  };

  const defaultParameterOverlaysFor = (ownerIndex: number | null): readonly DefinitionState[] =>
    ownerIndex === null
      ? []
      : stateByIndex.get(ownerIndex)
        ? [stateByIndex.get(ownerIndex)!]
        : [];

  const moduleResolutionInputFor = (parameterOverlays: readonly DefinitionState[]) => ({
    sourceNamespace,
    stableStatementIdByIndex,
    parameterOverlays: parameterOverlays.map((definition) => ({
      bodyScopeId: definition.bodyScopeId,
      value: definition,
      parameters: definition.parameters.map((parameter, index) => ({
        index,
        name: parameter.name,
        value: { parameter, index }
      }))
    }))
  });

  const resolveModuleLexicalDeclaration = (
    statementIndex: number,
    ownerIndex: number | null,
    name: string,
    parameterOverlays: readonly DefinitionState[] = defaultParameterOverlaysFor(ownerIndex)
  ): ModuleLexicalLookup => {
    const shared = resolveSharedModuleLexicalDeclaration<
      { parameter: ResolvedModuleParameter; index: number },
      DefinitionState
    >(
      moduleResolutionInputFor(parameterOverlays),
      statementIndex,
      name
    );
    if (shared.kind !== "parameter") return shared;
    return {
      kind: "parameter",
      definition: shared.definition.value,
      parameter: shared.parameter.value
    };
  };

  const resolveModuleLexicalPath = (
    statementIndex: number,
    ownerIndex: number | null,
    path: ReturnType<typeof parseDslReferenceToken>,
    parameterOverlays: readonly DefinitionState[] = defaultParameterOverlaysFor(ownerIndex)
  ) => {
    const shared = resolveSharedModuleLexicalPath<
      { parameter: ResolvedModuleParameter; index: number },
      DefinitionState
    >(moduleResolutionInputFor(parameterOverlays), statementIndex, path);
    if (shared.kind !== "parameter") return shared;
    return {
      kind: "parameter" as const,
      definition: shared.definition.value,
      parameter: shared.parameter.value
    };
  };

  type BoundExportTable = { slots: readonly ModuleSourceExportEntry[]; operands: readonly ResolvedModuleExport[] };
  const exportBlocks = new Map<number, readonly { index: number; entries: readonly import("./dslTypes").DslModuleExportEntry[] }[]>();
  const boundExportTables = new Map<number, BoundExportTable>();
  const bindingExportTables = new Set<number>();
  const reportExportFailure = (blockIndex: number, entry: import("./dslTypes").DslModuleExportEntry,
    reason: "unresolved" | "ambiguous" | "ineligible" | "duplicate", segmentIndex?: number) => {
    const diagnostic = reason === "duplicate"
      ? issue("module-export-target-duplicate", entry.targetSpan, "同じ宣言を複数の名前で公開できません。")
      : issue("module-export-reference-" + reason,
        segmentIndex === undefined ? entry.targetSpan : entry.targetSegments[segmentIndex] ?? entry.targetSpan,
        "この参照を Module から公開できません。");
    // The memoized table owns this diagnostic even when its first caller is
    // another consumer's silent, speculative geometry probe.
    const diagnostics = localDiagnosticsByStatement.get(blockIndex) ?? [];
    diagnostics.push(diagnostic);
    localDiagnosticsByStatement.set(blockIndex, diagnostics);
  };
  // Consumers may need the complete typed table before body materialization.
  // Mixed tables have no callable projection before the resolver is installed.
  const operandExportBinding: { bind?: (definition: DefinitionState, blockIndex: number, blockId: string,
    entry: import("./dslTypes").DslModuleExportEntry, entryIndex: number) =>
      { kind: "operand"; targetKey: string; value: ResolvedModuleExport } | undefined } = {};
  let hasOperandExport = false;
  const directRecordDefinitionFor=(parameter:ResolvedModuleParameter)=>{
    if(!isDirectRecordExportParameter(parameter))return undefined;
    const record=recordDefinitionFor(parameter.recordTypeIdentity);
    return record&&record.fields.every(field=>field.type.kind==="number")&&!record.computedFields?.length?record:undefined;
  };
  const isDirectValueParameter=(parameter:ResolvedModuleParameter)=>!!(
    directPrimitiveExportType(parameter)||directCollectionExportType(parameter)||directRecordDefinitionFor(parameter));
  for (const definition of definitionStates) {
    const blocks = definition.bodyStatementIndexes.flatMap(index => {
      const statement = statements[index];
      return statement?.kind === "moduleExportBlock" && statement.enclosing?.statementIndex === definition.statementIndex
        ? [{ index, entries: statement.entries.map(entry=>{
            const name=directExportParameterName(entry);
            if(!name||entry.referenceOperand)return entry;
            const resolved=resolveModuleLexicalDeclaration(index,definition.statementIndex,name);
            return resolved.kind==="parameter"&&resolved.definition.statementId===definition.statementId&&
              (isDirectGeometryExportParameter(resolved.parameter.parameter)||isDirectValueParameter(resolved.parameter.parameter))?{...entry,referenceOperand:name}:entry;
          }) }] : [];
    });
    if (blocks.length) exportBlocks.set(definition.statementIndex, blocks);
    hasOperandExport ||= blocks.some(block => block.entries.some(entry => entry.referenceOperand && !entry.unassignedDraftExcluded));
  }
  const directValueParameterAt=(definition:DefinitionState,blockIndex:number,entry:import("./dslTypes").DslModuleExportEntry)=>{
    const name=directExportParameterName(entry);
    if(!name||name!==entry.referenceOperand)return undefined;
    const lookup=resolveModuleLexicalDeclaration(blockIndex,definition.statementIndex,name);
    return lookup.kind==="parameter"&&lookup.definition.statementId===definition.statementId&&isDirectValueParameter(lookup.parameter.parameter)
      ?lookup.parameter.parameter:undefined;
  };
  const bindDirectValueInput=(definition:DefinitionState,blockIndex:number,blockId:string,entry:import("./dslTypes").DslModuleExportEntry,entryIndex:number)=>{
    const parameter=directValueParameterAt(definition,blockIndex,entry);
    if(!parameter)return undefined;
    const type=directPrimitiveExportType(parameter),collection=directCollectionExportType(parameter),record=directRecordDefinitionFor(parameter);
    const slotId=moduleOperandExportId(blockId,entryIndex);
    const sourceSlot:ModuleSourceExportEntry={...entry,blockStatementId:blockId,blockStatementIndex:blockIndex,entryIndex,
      declarationStatementIds:[],targetStatementId:definition.statementId,targetStatementIndex:definition.statementIndex,directParameter:directParameterExportSlot(parameter)};
    const common={name:entry.name,
      ownerModuleDefinitionStatementId:definition.statementId,exportedStatementId:slotId,exportedStatementIndex:blockIndex,sourceOrder:blockIndex,sourceSlot,
      ...(input.documentId?{exportedIdentity:qualifySemanticIdentity(input.documentId,slotId)}:{})};
    const value:ResolvedModuleExport|undefined=type?{...common,kind:"scalar",bindingKind:"const",declaredType:type}:
      collection?{...common,kind:"collection",valueType:collection}:
      record&&parameter.recordTypeIdentity?{...common,kind:"record",typeIdentity:parameter.recordTypeIdentity,definition:record,valueType:parameter.valueType??undefined,
        backingTarget:{kind:"recordParameter",...directParameterExportSlot(parameter),typeIdentity:parameter.recordTypeIdentity}}:undefined;
    return value?{kind:"operand" as const,targetKey:JSON.stringify(["parameter",[definition.statementId,parameter.parameterIndex],null,null]),value}:undefined;
  };
  const boundExportTableFor = (definitionIndex: number): BoundExportTable | undefined => {
    const cached = boundExportTables.get(definitionIndex);
    if (cached) return cached;
    const definition = stateByIndex.get(definitionIndex);
    const blocks = exportBlocks.get(definitionIndex);
    const blockId = blocks && stableStatementIdByIndex.get(blocks[0]!.index);
    if (!definition || !blocks || !blockId || bindingExportTables.has(definitionIndex)) return undefined;
    const bind = operandExportBinding.bind;
    if (!bind && blocks.some(block => block.entries.some(entry => entry.referenceOperand && !entry.unassignedDraftExcluded&&!directValueParameterAt(definition,block.index,entry)))) return undefined;
    bindingExportTables.add(definitionIndex);
    try {
      const table = resolveModuleExportTable(moduleResolutionInputFor(defaultParameterOverlaysFor(definitionIndex)),
        blocks, definition.bodyScopeId, reportExportFailure, (index, entry, entryIndex) =>
          bindDirectValueInput(definition,index,blockId,entry,entryIndex)??bind?.(definition, index, blockId, entry, entryIndex));
      const slots: ModuleSourceExportEntry[] = [];
      const operands: ResolvedModuleExport[] = [];
      for (const row of table?.entries.values() ?? []) {
        if (row.kind === "operand") {
          if (row.value.sourceSlot) slots.push(row.value.sourceSlot);
          operands.push(row.value);
        } else {
          slots.push({ ...row.entry, blockStatementId: blockId, blockStatementIndex: table!.block.index, entryIndex: row.entryIndex,
            declarationStatementIds: row.declarations.map(item => item.statementId),
            ...(row.conditionalPoint ? { conditionalPoint: row.conditionalPoint } : {}),
            targetStatementId: row.target.statementId, targetStatementIndex: row.target.statementIndex });
        }
      }
      const result = { slots, operands };
      boundExportTables.set(definitionIndex, result);
      return result;
    } finally {
      bindingExportTables.delete(definitionIndex);
    }
  };
  for (const index of exportBlocks.keys()) boundExportTableFor(index);

  type ModuleCalleeResolution = {
    callee: ResolvedModuleCallee | null;
    externalTarget: ExternalModuleSemanticTarget | null;
    lookup: SourceLexicalExternalLookup | ModuleLexicalLookup;
  };

  /** Resolve a Module callee through the normal lexical owner first, then the
   * graph-backed external namespace hook for qualified import aliases. Bare
   * names intentionally never use the external hook. */
  const resolveModuleCallee = (
    statementIndex: number,
    ownerIndex: number | null,
    moduleName: string
  ): ModuleCalleeResolution => {
    const path = parseDslReferenceToken(moduleName);
    const lookup = path.segments.length > 1
      ? resolveSourceLexicalPath(sourceNamespace, statementIndex, path, {
          externalNamespaceResolver: input.externalNamespaceResolver
        })
      : ownerIndex === null
        ? sourceDeclarationResolution(sourceNamespace, statementIndex, moduleName)
        : resolveModuleLexicalDeclaration(statementIndex, ownerIndex, moduleName);
    if (lookup.kind === "external") {
      const value = lookup.member.value as { family?: unknown };
      const externalTarget = value.family === "module"
        ? input.externalModuleResolver?.(lookup.member) ?? null
        : null;
      return {
        externalTarget,
        callee: externalTarget
          ? {
              definitionStatementId: externalTarget.definitionStatementId,
              definitionStatementIndex: externalTarget.definitionStatementIndex,
              name: externalTarget.name,
              definitionIdentity: externalTarget.identity,
              definitionDocumentId: externalTarget.identity.documentId,
              definitionLocation: externalTarget.declaration,
              definition: externalTarget.definition,
              ...(externalTarget.documentation ? { documentation: externalTarget.documentation } : {})
            }
          : null,
        lookup
      };
    }
    if (lookup.kind === "resolved" && lookup.declaration.kind === "moduleDefinition" && lookup.declaration.statement.kind === "moduleDefinition") {
      const definitionStatementId = statementIdAt(stableStatementIdByIndex, lookup.declaration.statementIndex);
      const definitionIdentity = input.documentId
        ? qualifySemanticIdentity(input.documentId, definitionStatementId)
        : undefined;
      return {
        externalTarget: null,
        callee: {
          definitionStatementId,
          definitionStatementIndex: lookup.declaration.statementIndex,
          name: lookup.declaration.name,
          ...(definitionIdentity ? { definitionIdentity, definitionDocumentId: input.documentId } : {}),
          ...(input.source ? { definitionLocation: statementLocationFor(input.source, lookup.declaration.statement) } : {})
        },
        lookup
      };
    }
    return { callee: null, externalTarget: null, lookup };
  };

  const instanceViewDefinitionByParameter = new Map<ResolvedModuleParameter, NonNullable<ModuleCalleeResolution["callee"]>>();
  for (const state of definitionStates) {
    for (const [parameterIndex, parameter] of state.statement.parameters.entries()) {
      const reference = parameter.instanceViewReference;
      if (!reference) continue;
      const resolved = resolveModuleCallee(state.statementIndex, null, reference.name).callee;
      if (!resolved) {
        addLocal(state.statementIndex, issue("module-instance-view-unresolved-type", reference.nameSpan,
          `instance 型の module「${reference.name}」を一意に解決できません。`, {
            presentation: { key: "diagnostic.module-instance-view-unresolved-type", parameters: { name: reference.name } }
          }));
        continue;
      }
      const resolvedParameter = state.parameters[parameterIndex]!;
      instanceViewDefinitionByParameter.set(resolvedParameter, resolved);
      resolvedParameter.instanceViewType = {
        definitionStatementId: resolved.definitionStatementId,
        ...(resolved.definitionIdentity ? { definitionIdentity: resolved.definitionIdentity } : {})
      };
    }
  }

  // Body semantic analysis needs instance -> callee identity to resolve
  // qualified exports, while full argument analysis waits for branch facts.
  // Seed the existing instance collection with those identities first; the
  // complete pass below replaces these shells with normalized bindings.
  for (const [statementIndex, statement] of statements.entries()) {
    if (statement.kind !== "moduleInstance") continue;
    const ownerIndex = moduleOwnerIndexOf(statements, statementIndex);
    const resolved = resolveModuleCallee(statementIndex, ownerIndex, statement.moduleName);
    const { callee } = resolved;
    const lookup = resolved.lookup;
    const calleeResolution: ModuleInstanceSemantic["calleeResolution"] = callee
      ? "resolved"
      : lookup.kind === "external" && (lookup.member.value as { family?: unknown }).family !== "module"
        ? "notModule"
      : lookup.kind === "forward"
        ? "forward"
        : lookup.kind === "ambiguous"
          ? "ambiguous"
      : lookup.kind === "parameter" || lookup.kind === "iteration" || lookup.kind === "resolved"
        ? "notModule"
        : "undefined";
    instances.push({
      statementId: statementIdAt(stableStatementIdByIndex, statementIndex),
      statementIndex,
      name: statement.name,
      callerModuleDefinitionStatementId: ownerIndex === null ? null : stateByIndex.get(ownerIndex)?.statementId ?? null,
      callee,
      calleeResolution,
      parameterBindings: []
    });
  }

  const seededInstanceByStatementIndex = new Map(instances.map(instance => [instance.statementIndex, instance]));
  const instanceViewArgument = (
    statementIndex: number,
    ownerIndex: number | null,
    span: DslSpan,
    text: string,
    nominal: NonNullable<ResolvedModuleParameter["instanceViewType"]>
  ): Extract<ModuleArgumentSemantic, { kind: "instanceView" }> | null => {
    const parsed = parseDslSourceReference(text);
    const lookup = parsed.kind === "valid" && parsed.reference.property === null &&
      parsed.reference.occurrenceIndex === null
      ? resolveSourceLexicalPath(sourceNamespace, statementIndex, parsed.reference.path, { authoredRolePath: true })
      : null;
    const sourceIndex = lookup?.kind === "resolved" && lookup.declaration.kind === "moduleInstance"
      ? lookup.declaration.statementIndex : null;
    const instance = sourceIndex === null || sourceIndex >= statementIndex ||
      moduleOwnerIndexOf(statements, sourceIndex) !== ownerIndex ||
      isMaterializedForGroupTemplate(statements, sourceIndex)
      ? undefined : seededInstanceByStatementIndex.get(sourceIndex);
    const actual = instance?.callee;
    if (!instance || !actual || actual.definitionStatementId !== nominal.definitionStatementId ||
        actual.definitionIdentity?.documentId !== nominal.definitionIdentity?.documentId) {
      addLocal(statementIndex, issue("module-instance-view-invalid-argument", span,
        "指定した Module と同じ定義を持つ、同じ Source の instance が必要です。", {
          presentation: { key: "diagnostic.module-instance-view-invalid-argument" }
        }));
      return null;
    }
    return {
      kind: "instanceView",
      instanceStatementId: instance.statementId,
      instanceStatementIndex: instance.statementIndex,
      ...(input.documentId ? { instanceIdentity: qualifySemanticIdentity(input.documentId, instance.statementId) } : {})
    };
  };

  const resolveInstanceViewMember = (
    lookupIndex: number, ownerIndex: number, receiverName: string, receiverSpan: DslSpan, name: string, memberSpan: DslSpan
  ): { target: Extract<ModuleGeometrySourceTarget, { kind: "instanceViewMember" }>;
    category: DslGeometryDeclarationCategory | null; interfaceType: ModuleGeometryInterfaceType } | { invalid: true } | null => {
    const receiver = resolveModuleLexicalDeclaration(lookupIndex, ownerIndex, receiverName);
    const parameter = receiver.kind === "parameter" ? receiver.parameter.parameter : undefined;
    const callee = parameter && instanceViewDefinitionByParameter.get(parameter);
    if (!parameter || !callee) return null;
    const external = callee.definition?.exports.find(item => item.name === name);
    const table = !callee.definition ? boundExportTableFor(callee.definitionStatementIndex) : undefined;
    const slot = external?.sourceSlot ?? table?.slots.find(item => item.name === name && item.layerKeywordSpan === undefined);
    const operand = table?.operands.find((item):item is ResolvedModuleGeometryExport=>item.kind==="geometry"&&item.sourceSlot === slot);
    if (slot?.conditionalPoint) return { invalid: true };
    const local = !callee.definition && !operand && slot ? statements[slot.targetStatementIndex] : undefined;
    const localCategory = local?.kind === "element" && isGeometryDeclarationCategory(local.category) ? local.category : null;
    const interfaceType = external?.kind === "geometry" ? external.interfaceType
      : operand ? operand.interfaceType
      : localCategory && local?.kind === "element" ? moduleGeometryInterfaceTypeOfElement(local)
      : local?.kind === "typedDeclaration" && isDslGeometryValueType(local.valueType) ? local.valueType.kind : null;
    if (!slot || !interfaceType) return { invalid: true };
    return {
      category: external?.kind === "geometry" ? external.category : localCategory,
      interfaceType,
      target: {
        kind: "instanceViewMember",
        definitionStatementId: parameter.definitionStatementId,
        parameterIndex: parameter.parameterIndex,
        ...(parameter.definitionIdentity ? { definitionIdentity: parameter.definitionIdentity } : {}),
        exportName: name, receiverSpan, memberSpan,
        producerDefinitionStatementId: callee.definitionStatementId,
        ...(callee.definitionIdentity ? { producerDocumentId: callee.definitionIdentity.documentId } : {}),
        sourceSlot: slot
      }
    };
  };
  const invalidInstanceViewMember = (name: string, memberSpan: DslSpan) =>
    issue("module-instance-view-invalid-member", memberSpan,
      `instance view から公開図形「${name}」を読み取れません。`, {
        presentation: { key: "diagnostic.module-instance-view-invalid-member", parameters: { name } }
      });

  const relatedForLookup = (
    lookup: ModuleLexicalLookup | ReturnType<typeof resolveModuleLexicalPath>,
    preferParameterType = false
  ): DiagnosticRelatedSource[] => {
    if (lookup.kind === "parameter") {
      return relatedForParameter(lookup.definition, lookup.parameter.index, preferParameterType);
    }
    if (lookup.kind === "iteration") {
      const statement = statements[lookup.statementIndex];
      return statement
        ? relatedAt(lookup.statementIndex, statement.nameSpan ?? statement.keywordSpan, "Related iteration declaration", { key: "diagnostic.related.iteration-declaration" })
        : [];
    }
    if (lookup.kind === "resolved") return relatedForDeclaration(lookup.declaration);
    if (lookup.kind === "forward" || lookup.kind === "ambiguous") {
      return lookup.declarations.flatMap((declaration) => relatedForDeclaration(declaration));
    }
    if (lookup.kind === "invalidTraversal") return relatedForDeclaration(lookup.declaration);
    return [];
  };

  const bindingByStatementIndex = new Map<number, { bindingId: BindingId; statementId: StatementIdentity }>(input.documentScalarBindings ?? []);

  type QualifiedModuleExportLookup =
    | {
        kind: "deferred";
        instance: SourceLexicalDeclaration;
        instanceName: string;
        instanceSpan: DslSpan;
        exportName: string;
        memberSpan: DslSpan;
      }
    | {
        kind: "undefined" | "forward" | "ambiguous" | "wrongKind" | "outerCapture";
        instanceName: string;
        instanceSpan: DslSpan;
        exportName: string;
        memberSpan: DslSpan;
        relatedSources: readonly DiagnosticRelatedSource[];
      };

  const resolveQualifiedModuleExport = (
    statementIndex: number,
    ownerIndex: number | null,
    referenceName: string,
    referenceSpan: DslSpan,
    referenceTextStart = 0
  ): QualifiedModuleExportLookup | null => {
    const path = parseDslReferenceToken(referenceName);
    const segments = path.segments;
    if (segments.length < 2) return null;
    let instanceName = segments[0];
    const exportName = segments.at(-1)!;
    let lookup: ModuleLexicalLookup | ReturnType<typeof resolveModuleLexicalPath> = ownerIndex === null
      ? sourceDeclarationResolution(sourceNamespace, statementIndex, instanceName)
      : resolveModuleLexicalDeclaration(statementIndex, ownerIndex, instanceName);
    // Ordinary CAD containers may precede an instance. Resolve that prefix
    // through the canonical lexical path owner before looking up its export.
    // Keep Module-owned traversal and closed-scope checks in their own path.
    let instanceOffset = referenceName.indexOf(instanceName);
    if (segments.length > 2 && lookup.kind === "resolved" && lookup.declaration.kind === "group") {
      const instancePath = { ...path, segments: segments.slice(0, -1) };
      lookup = ownerIndex === null
        ? resolveSourceLexicalPath(sourceNamespace, statementIndex, instancePath)
        : resolveModuleLexicalPath(statementIndex, ownerIndex, instancePath);
      instanceName = segments.at(-2)!;
      instanceOffset = referenceName.lastIndexOf(instanceName, referenceName.lastIndexOf("::") - 1);
    }
    const instanceStart = referenceSpan.start + referenceTextStart + Math.max(0, instanceOffset);
    const memberStart = referenceSpan.start + referenceTextStart + Math.max(0, referenceName.lastIndexOf(exportName));
    const instanceSpan = { start: instanceStart, end: instanceStart + instanceName.length };
    const memberSpan = { start: memberStart, end: memberStart + exportName.length };
    if (lookup.kind === "resolved") {
      // A qualified ordinary CAD namespace (for example
      // `前身頃::縫い代::先に縫う`) is not a module export. Let the normal
      // source-namespace path resolver handle every non-module declaration
      // below. Module export lookup remains exclusive to module instances.
      if (lookup.declaration.kind !== "moduleInstance") return null;
      const instanceOwnerIndex = moduleOwnerIndexOf(statements, lookup.declaration.statementIndex);
      if (ownerIndex !== null && instanceOwnerIndex !== ownerIndex) {
        return {
          kind: "outerCapture",
          instanceName,
          instanceSpan,
          exportName,
          memberSpan,
          relatedSources: relatedForDeclaration(lookup.declaration)
        };
      }
      return { kind: "deferred", instance: lookup.declaration, instanceName, instanceSpan, exportName, memberSpan };
    }
    if (lookup.kind === "forward" || lookup.kind === "ambiguous") {
      if (lookup.declarations.every((declaration) => declaration.kind === "moduleInstance")) {
        return {
          kind: lookup.kind,
          instanceName,
          instanceSpan,
          exportName,
          memberSpan,
          relatedSources: lookup.declarations.flatMap((declaration) => relatedForDeclaration(declaration))
        };
      }
      return null;
    }
    if (lookup.kind === "parameter" || lookup.kind === "iteration") return null;
    return { kind: "undefined", instanceName, instanceSpan, exportName, memberSpan, relatedSources: [] };
  };

  const resolveAuthoredInstanceExport = (
    statementIndex: number,
    ownerIndex: number | null,
    receiver: { name: string; nameSpan: DslSpan },
    member: { name: string; nameRange: DslSpan }
  ): Extract<QualifiedModuleExportLookup, { kind: "deferred" }> | null => {
    const path = parseDslReferenceToken(receiver.name);
    const lookup = ownerIndex === null
      ? resolveSourceLexicalPath(sourceNamespace, statementIndex, path, { authoredRolePath: true })
      : resolveModuleLexicalPath(statementIndex, ownerIndex, path);
    if (lookup.kind !== "resolved" || lookup.declaration.kind !== "moduleInstance" ||
        moduleOwnerIndexOf(statements, lookup.declaration.statementIndex) !== ownerIndex) return null;
    const instanceName = path.segments.at(-1)!;
    return {
      kind: "deferred", instance: lookup.declaration, instanceName,
      instanceSpan: { start: receiver.nameSpan.end - instanceName.length, end: receiver.nameSpan.end },
      exportName: member.name, memberSpan: member.nameRange
    };
  };

  // The authored member resolver never returns a usable outer instance.
  // Preserve the exact capture diagnostic instead of treating it as an
  // unknown public member or falling back to a generated-part lookup.
  const authoredInstanceOuterCapture = (
    statementIndex: number, ownerIndex: number | null, receiver: string, memberSpan: DslSpan
  ): LocalDiagnostic | null => {
    if (ownerIndex === null) return null;
    const lookup = resolveModuleLexicalPath(statementIndex, ownerIndex, parseDslReferenceToken(receiver));
    if (lookup.kind !== "resolved" || lookup.declaration.kind !== "moduleInstance" ||
        moduleOwnerIndexOf(statements, lookup.declaration.statementIndex) === ownerIndex) return null;
    return issue("module-outer-capture", memberSpan,
      "module body から outer module instance「" + receiver + "」を暗黙 capture できません。", {
        relatedSources: relatedForDeclaration(lookup.declaration),
        presentation: { key: "diagnostic.module-outer-capture", parameters: { name: receiver } }
      });
  };

  // An exact absolute path through an ordinary root namespace is not the
  // legacy relative Module receiver. Only callers that can prove their own
  // declaration family bypass the speculative legacy probe.
  const ordinaryAbsoluteGroupDeclaration = (
    statementIndex: number, ownerIndex: number | null, path: ReturnType<typeof parseDslReferenceToken>
  ) => {
    if (!input.stagedRootScalarReferenceRoles || ownerIndex !== null || !path.absolute || path.segments.length < 2) return null;
    const lookup = resolveSourceLexicalPath(sourceNamespace, statementIndex, path);
    return lookup.kind === "resolved" ? lookup.declaration : null;
  };

  const hasOrdinaryAbsoluteCollection = (
    statementIndex: number, ownerIndex: number | null, path: ReturnType<typeof parseDslReferenceToken>
  ): boolean => {
    const declaration = ordinaryAbsoluteGroupDeclaration(statementIndex, ownerIndex, path);
    return declaration?.kind === "typedDeclaration" && declaration.statement.kind === "typedDeclaration" &&
      isDslArrayValueType(dslRequiredValueTypeOf(declaration.statement.valueType));
  };

  const resolveSourceScalar = (
    statementIndex: number,
    ownerIndex: number | null,
    name: string,
    boundaryOwnerIndex: number | null = ownerIndex,
    referenceSpan: DslSpan = { start: 0, end: name.length },
    authoredExport?: Extract<QualifiedModuleExportLookup, { kind: "deferred" }>
  ): ReferenceResolution => {
    // Scalar AST reference spans include the leading `@`, while the
    // qualified-module resolver's source spans are defined over the path
    // text. Keep the already-resolved target's member/instance spans exact so
    // editor consumers can use them without reconstructing `instance::member`.
    const lookupIndex = extractOperandLookupIndex(statements, statementIndex);
    const referenceTextStart = referenceSpan.end - referenceSpan.start === name.length + 1 ? 1 : 0;
    const path = parseDslReferenceToken(name);
    // An absolute ordinary scalar path is rooted, even if a nearer
    // same-name Module instance exists. Keep actual Module exports on
    // their existing explicit-member path.
    const rooted = !authoredExport && input.stagedRootScalarReferenceRoles && ownerIndex === null &&
      path.absolute && path.segments.length > 1
      ? resolveModuleLexicalPath(lookupIndex, ownerIndex, path) : null;
    const rootedScalar = rooted?.kind === "resolved" && rooted.declaration.kind === "typedDeclaration" &&
      rooted.declaration.statement.kind === "typedDeclaration" &&
      scalarExpressionTypeOfDslValueType(rooted.declaration.statement.valueType)
      ? rooted : null;
    const qualified = authoredExport ?? (rootedScalar ? null :
      resolveQualifiedModuleExport(lookupIndex, ownerIndex, name, referenceSpan, referenceTextStart));
    if (qualified?.kind === "deferred") {
      const scalarExport = qualifiedScalarExportFor(qualified);
      if (scalarExport?.kind === "scalar") {
        if (input.stagedRootScalarReferenceRoles && !authoredExport) {
          return {
            target: null, type: null, resolution: "invalid",
            diagnostic: issue("module-instance-member-requires-dot", qualified.memberSpan,
              "Module instance の公開スカラーには . を使用してください。")
          };
        }
        return {
          target: {
            kind: "deferredModuleScalarExport",
            instanceStatementId: qualified.instance.statementId,
            instanceStatementIndex: qualified.instance.statementIndex,
            instanceName: qualified.instanceName,
            exportName: qualified.exportName,
            exportedStatementId: scalarExport.exportedStatementId,
            exportedStatementIndex: scalarExport.exportedStatementIndex,
            declaredType: scalarExport.declaredType,
            ...(scalarExport.exportedIdentity ? { exportedIdentity: scalarExport.exportedIdentity } : {}),
            referenceSpan,
            instanceSpan: qualified.instanceSpan,
            memberSpan: qualified.memberSpan
          },
          type: scalarExport.declaredType,
          resolution: "resolved"
        };
      }
      const relatedSources = scalarExport && "exportedStatementIndex" in scalarExport
        ? relatedAt(
            scalarExport.exportedStatementIndex,
            statements[scalarExport.exportedStatementIndex]?.nameSpan ?? statements[scalarExport.exportedStatementIndex]?.keywordSpan,
            scalarExport.kind === "private" ? "Related module member declaration" : "Related geometry declaration",
            { key: scalarExport.kind === "private" ? "diagnostic.related.module-member-declaration" : "diagnostic.related.geometry-declaration" }
          )
        : [];
      return scalarExport?.kind === "geometry"
        ? {
            target: null,
            type: null,
            resolution: "invalid",
            diagnostic: issue(
              "module-geometry-reference-in-scalar",
              qualified.memberSpan,
              `scalar expression ではgeometry export「${qualified.exportName}」を参照できません。`,
              {
                relatedSources,
                presentation: { key: "diagnostic.module-geometry-reference-in-scalar", parameters: { name: qualified.exportName } }
              }
            )
          }
        : {
            target: null,
            type: null,
            resolution: "invalid",
            diagnostic: issue(
              scalarExport?.kind === "private" ? "module-private-member" : "module-undefined-export",
              qualified.memberSpan,
              scalarExport?.kind === "private"
                ? `module member「${qualified.exportName}」はexportされていないため参照できません。`
                : `module export「${qualified.exportName}」が見つかりません。`,
              {
                relatedSources,
                presentation: {
                  key: scalarExport?.kind === "private" ? "diagnostic.module-private-member" : "diagnostic.module-undefined-export",
                  parameters: { target: qualified.exportName }
                }
              }
            )
          };
    }
    if (qualified) {
      const resolution = qualified.kind === "forward" ? "forward" : qualified.kind === "undefined" ? "undefined" : qualified.kind === "outerCapture" ? "outerCapture" : "invalid";
      const code = qualified.kind === "forward"
        ? "module-forward-instance-reference"
        : qualified.kind === "ambiguous"
          ? "module-ambiguous-instance-reference"
          : qualified.kind === "outerCapture"
            ? "module-outer-capture"
            : "module-undefined-instance-reference";
      const message = qualified.kind === "forward"
        ? `module instance「${qualified.instanceName}」はこの位置より後で宣言されています。`
        : qualified.kind === "ambiguous"
          ? `module instance「${qualified.instanceName}」を一意に解決できません。`
          : qualified.kind === "outerCapture"
            ? `module body から outer module instance「${qualified.instanceName}」を暗黙 capture できません。`
            : `未定義のmodule instance「${qualified.instanceName}」を参照しています。`;
      return {
        target: null,
        type: null,
        resolution,
        diagnostic: issue(code, qualified.memberSpan, message, {
          relatedSources: qualified.relatedSources,
          presentation: {
            key: `diagnostic.${code}`,
            parameters: { name: qualified.instanceName }
          }
        })
      };
    }
    const record = rootedScalar ? null : recordSourceLookup(lookupIndex, ownerIndex, name, referenceSpan);
    if (record?.kind === "record") {
      return {
        target: null,
        type: null,
        resolution: "invalid",
        diagnostic: issue(
          "module-record-value-in-scalar",
          referenceSpan,
          `record 値「${name}」は scalar expression では参照できません。record field を指定してください。`,
          { presentation: { key: "diagnostic.module-record-value-in-scalar", parameters: { name } } }
        )
      };
    }
    if (record?.kind === "blocked") {
      return { target: null, type: null, resolution: record.resolution === "outerCapture" ? "outerCapture" : record.resolution === "ambiguous" ? "invalid" : record.resolution, diagnostic: record.diagnostic };
    }
    const lookup = rootedScalar ?? (path.absolute || path.segments.length > 1
      ? resolveModuleLexicalPath(lookupIndex, ownerIndex, path)
      : resolveModuleLexicalDeclaration(lookupIndex, ownerIndex, name));
    if (lookup.kind === "parameter") {
      if (lookup.parameter.parameter.recordTypeIdentity) {
        return {
          target: {
            kind: "parameter",
            definitionStatementId: lookup.definition.statementId,
            parameterIndex: lookup.parameter.index
          },
          type: null,
          resolution: "invalid",
          diagnostic: issue("module-record-value-in-scalar", referenceSpan, `record parameter「${name}」は scalar expression では参照できません。record field を指定してください.`, {
            relatedSources: relatedForParameter(lookup.definition, lookup.parameter.index),
            presentation: { key: "diagnostic.module-record-value-in-scalar", parameters: { name } }
          })
        };
      }
      const type = scalarExpressionTypeOfDslValueType(lookup.parameter.parameter.valueType);
      const parameterRelated = relatedForParameter(lookup.definition, lookup.parameter.index);
      if (type) {
        const target = scalarParameterTarget(lookup.definition, lookup.parameter);
        if (!target || target.kind !== "parameter") {
          return {
            target: null,
            type: null,
            resolution: "invalid",
            diagnostic: issue("module-scalar-geometry-reference", referenceSpan, `scalar expression では geometry parameter「${name}」を参照できません。`, {
              relatedSources: parameterRelated,
              presentation: { key: "diagnostic.module-scalar-geometry-reference", parameters: { name } }
            })
          };
        }
        return { target, type, resolution: "resolved" };
      }
      const geometryTarget = geometryParameterTarget(lookup.definition, lookup.parameter);
      return {
        target: geometryTarget,
        type: null,
        resolution: "invalid",
        diagnostic: issue("module-scalar-geometry-reference", { start: 0, end: 0 }, `scalar expression では geometry parameter「${name}」を参照できません。`, {
          relatedSources: parameterRelated,
          presentation: { key: "diagnostic.module-scalar-geometry-reference", parameters: { name } }
        })
      };
    }
    if (lookup.kind === "iteration") {
      const iterationOwner = moduleOwnerIndexOf(statements, lookup.statementIndex);
      if (boundaryOwnerIndex !== null && iterationOwner !== boundaryOwnerIndex) {
        return {
          target: null,
          type: null,
          resolution: "outerCapture",
          diagnostic: issue("module-outer-capture", { start: 0, end: 0 }, `module body から outer scalar「${name}」を暗黙 capture できません。`, {
            relatedSources: relatedForLookup(lookup),
            presentation: { key: "diagnostic.module-outer-capture", parameters: { name } }
          })
        };
      }
      const type = scalarExpressionTypeOfDslValueType(lookup.valueType ?? null);
      if (!type) {
        return {
          target: null,
          type: null,
          resolution: "invalid",
          diagnostic: issue("module-record-value-in-scalar", { start: 0, end: 0 }, `iteration binder「${name}」はscalar expression では参照できません。collection element の field を指定してください。`, {
            relatedSources: relatedForLookup(lookup),
            presentation: { key: "diagnostic.module-record-value-in-scalar", parameters: { name } }
          })
        };
      }
      return { target: { ...lookup }, type, resolution: "resolved" };
    }
    if (lookup.kind === "undefined") return { target: null, type: null, resolution: "undefined", diagnostic: issue("module-undefined-reference", { start: 0, end: 0 }, `未定義のmodule scalar「${name}」を参照しています。`, { presentation: { key: "diagnostic.module-undefined-reference", parameters: { name } } }) };
    if (lookup.kind === "forward") return { target: null, type: null, resolution: "forward", diagnostic: issue("module-forward-reference", { start: 0, end: 0 }, `module scalar「${name}」はこの位置より後で宣言されています。`, { relatedSources: relatedForLookup(lookup), presentation: { key: "diagnostic.module-forward-reference", parameters: { name } } }) };
    if (lookup.kind === "ambiguous") return { target: null, type: null, resolution: "invalid", diagnostic: issue("module-ambiguous-reference", { start: 0, end: 0 }, `module scalar「${name}」を一意に解決できません。`, { relatedSources: relatedForLookup(lookup), presentation: { key: "diagnostic.module-ambiguous-reference", parameters: { name } } }) };
    if (lookup.kind === "invalidOverlayTraversal") return { target: null, type: null, resolution: "invalid", diagnostic: issue("module-invalid-reference", { start: 0, end: 0 }, `「${lookup.name}」はparameter/iteration namespaceではありません。`, { presentation: { key: "diagnostic.module-invalid-reference", parameters: { name: lookup.name } } }) };
    if (lookup.kind === "invalidTraversal") return { target: null, type: null, resolution: "invalid", diagnostic: issue("module-invalid-reference", { start: 0, end: 0 }, `「${lookup.declaration.name}」はnamespace/containerではありません。`, { relatedSources: relatedForLookup(lookup), presentation: { key: "diagnostic.module-invalid-reference", parameters: { name: lookup.declaration.name } } }) };
    const declaration = lookup.declaration;
    const declarationOwner = moduleOwnerIndexOf(statements, declaration.statementIndex);
    const declarationRelated = relatedForDeclaration(declaration);
    if (declaration.kind === "carry" && declaration.statement.kind === "element") {
      const carryIndex = declaration.statement.forCarries?.findIndex((candidate) => candidate.name === declaration.name) ?? -1;
      const carry = carryIndex >= 0 ? declaration.statement.forCarries?.[carryIndex] : undefined;
      const type = carry ? scalarExpressionTypeOfDslValueType(carry.valueType) : null;
      if (boundaryOwnerIndex !== null && declarationOwner !== boundaryOwnerIndex) {
        return {
          target: null,
          type: null,
          resolution: "outerCapture",
          diagnostic: issue("module-outer-capture", declaration.nameSpan ?? declaration.statement.keywordSpan, `module body から outer scalar「${name}」を暗黙 capture できません。`, {
            relatedSources: declarationRelated,
            presentation: { key: "diagnostic.module-outer-capture", parameters: { name } }
          })
        };
      }
      if (!type || carryIndex < 0) {
        return {
          target: null,
          type: null,
          resolution: "invalid",
          diagnostic: issue("module-record-value-in-scalar", declaration.nameSpan ?? declaration.statement.keywordSpan, `carry「${name}」はscalar expressionでは参照できません。`, {
            relatedSources: declarationRelated,
            presentation: { key: "diagnostic.module-record-value-in-scalar", parameters: { name } }
          })
        };
      }
      const statementId = stableStatementIdByIndex.get(declaration.statementIndex) ?? declaration.statementId;
      return {
        target: {
          kind: "moduleLocal",
          statementId,
          statementIndex: declaration.statementIndex,
          carryBindingId: bindingIdForStableStatementId(declaration.statementId)
        },
        type,
        resolution: "resolved"
      };
    }
    if (declaration.kind === "typedDeclaration" && declaration.statement.kind === "typedDeclaration") {
      const type = scalarExpressionTypeOfDslValueType(declaration.statement.valueType);
      if (boundaryOwnerIndex !== null && declarationOwner !== boundaryOwnerIndex) {
        return { target: null, type: null, resolution: "outerCapture", diagnostic: issue("module-outer-capture", declaration.nameSpan ?? declaration.statement.keywordSpan, `module body から outer scalar「${name}」を暗黙 capture できません。`, { relatedSources: declarationRelated, presentation: { key: "diagnostic.module-outer-capture", parameters: { name } } }) };
      }
      const statementId = statementIdAt(stableStatementIdByIndex, declaration.statementIndex);
      if (boundaryOwnerIndex !== null) return { target: { kind: "moduleLocal", statementId, statementIndex: declaration.statementIndex }, type, resolution: "resolved" };
      const binding = bindingByStatementIndex.get(declaration.statementIndex);
      if (!binding) return { target: null, type: null, resolution: "invalid", diagnostic: issue("module-document-binding-unavailable", declaration.nameSpan ?? declaration.statement.keywordSpan, `document scalar「${name}」のbinding identityを取得できません。`, { relatedSources: declarationRelated, presentation: { key: "diagnostic.module-document-binding-unavailable", parameters: { name } } }) };
      return { target: { kind: "documentBinding", bindingId: binding.bindingId, statementId: binding.statementId, statementIndex: declaration.statementIndex }, type, resolution: "resolved" };
    }
    const geometryTarget = declarationGeometryTarget(declaration, stableStatementIdByIndex);
    if (geometryTarget) {
      return { target: geometryTarget, type: null, resolution: "invalid", diagnostic: issue("module-geometry-reference-in-scalar", declaration.nameSpan ?? declaration.statement.keywordSpan, `scalar expression では geometry「${name}」を参照できません。`, { relatedSources: declarationRelated, presentation: { key: "diagnostic.module-geometry-reference-in-scalar", parameters: { name } } }) };
    }
    return { target: null, type: null, resolution: "invalid", diagnostic: issue("module-invalid-reference", declaration.nameSpan ?? declaration.statement.keywordSpan, `「${name}」はscalar bindingではありません。`, { relatedSources: declarationRelated, presentation: { key: "diagnostic.module-invalid-reference", parameters: { name } } }) };
  };

  const collectionValueTypeFor = (value: ReturnType<typeof collectionValueSemanticForStatement>) =>
    value && "valueType" in value
      ? value.valueType
      : value
        ? { kind: "array" as const, elementType: { kind: value.type.elementType as "point" | "line" | "path" } }
        : null;

  const resolveCollectionIndex = (
    statementIndex: number,
    ownerIndex: number | null,
    reference: { name: string; span: DslSpan; recordField?: ModuleRecordFieldSourceTarget; authoredMember?: Extract<ScalarExpressionAst, { kind: "collectionIndex" }>["authoredMember"] }
  ): ModuleCollectionIndexReferenceResolution => {
    const invalid = (
      target: ModuleScalarSourceTarget | null,
      resolution: ModuleScalarReferenceResolution["resolution"],
      code: string,
      message: string,
      diagnosticSpan = reference.span,
      relatedSources: readonly DiagnosticRelatedSource[] = []
    ): ModuleCollectionIndexReferenceResolution => ({
      target,
      type: null,
      resolution,
      collectionValueId: null,
      collectionLength: null,
      targetSourceOrder: null,
      diagnostic: issue(code, diagnosticSpan, message, { relatedSources })
    });

    const collectionAnalysis = sourceNamespace.geometryArraySemanticAnalysis;
    if (!collectionAnalysis) {
      return invalid(null, "undefined", "module-collection-index-unavailable", `collection「${reference.name}」を解決できません。`);
    }
    if (reference.recordField) {
      const field = reference.recordField;
      const elementType = isDslArrayValueType(field.valueType)
        ? scalarExpressionTypeOfDslValueType(field.valueType.elementType)
        : null;
      if (!elementType) {
        const resolution=invalid(
          field,
          "invalid",
          "module-collection-index-type",
          `record field「${field.fieldName}」は scalar element collection ではありません。`
        );
        return {...resolution,diagnostic:{...resolution.diagnostic!,authoredSourceProof:true}};
      }
      return {
        target: field,
        type: elementType,
        resolution: "resolved",
        // The runtime lowering fills this with the canonical field-contents
        // collection ID after it resolves the selected record occurrence.
        collectionValueId: null,
        collectionLength: null,
        targetSourceOrder: field.record.kind === "recordCollectionIndex"
          ? field.record.targetSourceOrder
          : field.record.kind === "recordValue"
            ? field.record.statementIndex
            : -1
      };
    }
    const path = parseDslReferenceToken(reference.name);
    const parameter = path.segments.length === 1 && !path.absolute
      ? moduleParameterByName(statements, stableStatementIdByIndex, statementIndex, path.segments[0]!)
      : null;
    if (parameter) {
      const valueType = collectionAnalysis.genericModuleParametersBySlot.get(`${parameter.definitionStatementId}:${parameter.parameterIndex}`)?.valueType;
      if (!valueType) {
        return invalid(
          null,
          "invalid",
          "module-collection-index-type",
          `collection「${reference.name}」は scalar element collection ではありません。`,
          reference.span,
          relatedForParameter(
            definitionStates.find((candidate) => candidate.statementId === parameter.definitionStatementId)!,
            parameter.parameterIndex
          )
        );
      }
      const target: ModuleScalarSourceTarget = {
        kind: "collectionParameter",
        definitionStatementId: parameter.definitionStatementId,
        parameterIndex: parameter.parameterIndex,
        valueType,
        optional: isDslOptionalValueType(parameter.parameter.valueType)
      };
      const elementType = scalarExpressionTypeOfDslValueType(valueType.elementType);
      if (!elementType) {
        return invalid(target, "invalid", "module-collection-index-type", `collection「${reference.name}」の element 型は scalar ではありません。`);
      }
      if (isDslOptionalValueType(parameter.parameter.valueType)) {
        return invalid(
          target,
          "invalid",
          "module-optional-value-required",
          `optional module parameter「${reference.name}」は optional value を解決してから参照してください。`,
          reference.span,
          relatedForParameter(
            definitionStates.find((candidate) => candidate.statementId === parameter.definitionStatementId)!,
            parameter.parameterIndex
          )
        );
      }
      return {
        target,
        type: elementType,
        resolution: "resolved",
        collectionValueId: `${parameter.definitionStatementId}:parameter:${parameter.parameterIndex}`,
        collectionLength: null,
        targetSourceOrder: -1
      };
    }

    const authored = reference.authoredMember;
    const explicit = authored ? resolveAuthoredInstanceExport(statementIndex, ownerIndex, authored.receiver, authored.member) : null;
    if (authored && !explicit) {
      return invalid(null, "invalid", "module-undefined-instance-reference", "公開 collection の Module instance を解決できません。", authored.receiver.nameSpan);
    }
    const qualified = explicit ?? (path.segments.length > 1 && !hasOrdinaryAbsoluteCollection(statementIndex, ownerIndex, path)
      ? resolveQualifiedModuleExport(statementIndex, ownerIndex, reference.name, reference.span, reference.span.end - reference.span.start === reference.name.length + 1 ? 1 : 0)
      : null);
    if (qualified?.kind === "deferred") {
      const exported = qualifiedCollectionExportFor(qualified);
      if (exported?.kind === "collection") {
        if (input.stagedRootScalarReferenceRoles && !explicit) return invalid(null, "invalid", "module-instance-member-requires-dot",
          "Module instance の公開 collection には . を使用してください。", qualified.memberSpan);
        if (explicit && isDslOptionalValueType(exported.declaredValueType)) return invalid(null, "invalid", "module-optional-value-required",
          "optional collection は使用前に optional value を解決してください。", qualified.memberSpan);
        const target: ModuleScalarSourceTarget = {
          kind: "deferredModuleCollectionExport",
          instanceStatementId: qualified.instance.statementId,
          instanceStatementIndex: qualified.instance.statementIndex,
          instanceName: qualified.instanceName,
          exportName: qualified.exportName,
          exportedStatementId: exported.exportedStatementId,
          exportedStatementIndex: exported.exportedStatementIndex,
          valueType: exported.valueType,
          ...(exported.exportedIdentity ? { exportedIdentity: exported.exportedIdentity } : {}),
          referenceSpan: reference.span,
          instanceSpan: qualified.instanceSpan,
          memberSpan: qualified.memberSpan,
          ...(input.documentId ? { instanceIdentity: qualifySemanticIdentity(input.documentId, qualified.instance.statementId) } : {})
        };
        const elementType = scalarExpressionTypeOfDslValueType(exported.valueType.elementType);
        if (!elementType) return invalid(target, "invalid", "module-collection-index-type", `module export「${qualified.exportName}」の element 型は scalar ではありません。`, qualified.memberSpan);
        return {
          target,
          type: elementType,
          resolution: "resolved",
          collectionValueId: geometryArrayDeferredModuleExportId(qualified.instance.statementId, qualified.exportName),
          collectionLength: null,
          targetSourceOrder: qualified.instance.statementIndex
        };
      }
      const diagnosticSpan = qualified.memberSpan;
      return invalid(
        null,
        "invalid",
        exported?.kind === "private" ? "module-private-member" : "module-undefined-export",
        exported?.kind === "private"
          ? `module member「${qualified.exportName}」はexportされていないため参照できません。`
          : `module export「${qualified.exportName}」が見つかりません。`,
        diagnosticSpan
      );
    }
    if (qualified) {
      const resolution = qualified.kind === "forward" ? "forward" : qualified.kind === "outerCapture" ? "outerCapture" : "invalid";
      return invalid(null, resolution, resolution === "forward" ? "module-forward-instance-reference" : resolution === "outerCapture" ? "module-outer-capture" : "module-undefined-instance-reference", `module instance「${qualified.instanceName}」を解決できません。`, qualified.memberSpan);
    }

    const lookup = ownerIndex === null
      ? qualifiedSourceDeclarationResolution(sourceNamespace, statementIndex, path) ?? sourceDeclarationResolution(sourceNamespace, statementIndex, reference.name)
      : resolveModuleLexicalPath(statementIndex, ownerIndex, path);
    if (lookup.kind !== "resolved") {
      if (lookup.kind === "forward") return invalid(null, "forward", "module-forward-reference", `collection「${reference.name}」はこの位置より後で宣言されています。`, reference.span, relatedForLookup(lookup));
      if (lookup.kind === "ambiguous") return invalid(null, "invalid", "module-ambiguous-reference", `collection「${reference.name}」を一意に解決できません。`, reference.span, relatedForLookup(lookup));
      return invalid(null, "undefined", "module-undefined-reference", `未定義の collection「${reference.name}」を参照しています。`, reference.span);
    }
    const declaration = lookup.declaration;
    const carry = declaration.kind === "carry" &&
      declaration.statement.kind === "element" &&
      declaration.statement.type === "forGroup"
      ? declaration.statement.forCarries?.find((candidate) => candidate.name === declaration.name)
      : undefined;
    const carryValueType = dslRequiredValueTypeOf(carry?.valueType);
    if (
      declaration.kind === "carry" &&
      declaration.statement.kind === "element" &&
      declaration.statement.type === "forGroup" &&
      carry &&
      isDslArrayValueType(carryValueType)
    ) {
      if (declaration.statementIndex > statementIndex) {
        return invalid(null, "forward", "module-forward-reference", `collection「${reference.name}」はこの位置より後で宣言されています。`, reference.span, relatedForDeclaration(declaration));
      }
      const declarationOwner = moduleOwnerIndexOf(statements, declaration.statementIndex);
      if (ownerIndex !== null && declarationOwner !== ownerIndex) {
        return invalid(null, "outerCapture", "module-outer-capture", `module body から outer collection「${reference.name}」を暗黙 capture できません。`, reference.span, relatedForDeclaration(declaration));
      }
      const elementType = scalarExpressionTypeOfDslValueType(carryValueType.elementType);
      const target: ModuleScalarSourceTarget = {
        kind: "collectionValue",
        statementId: declaration.statementId,
        statementIndex: declaration.statementIndex,
        valueType: carryValueType,
        ...(input.documentId ? { identity: qualifySemanticIdentity(input.documentId, declaration.statementId) } : {})
      };
      if (!elementType) return invalid(target, "invalid", "module-collection-index-type", `collection「${reference.name}」の element 型は scalar ではありません。`, reference.span);
      return {
        target,
        type: elementType,
        resolution: "resolved",
        collectionValueId: immutableCarryCollectionValueId(`binding:${declaration.statementId}`),
        collectionLength: null,
        // The value after the loop is the final carry, not a collection
        // version ordered at the owning forGroup declaration.
        targetSourceOrder: -1
      };
    }
    if (declaration.kind !== "typedDeclaration" || declaration.statement.kind !== "typedDeclaration") {
      return invalid(null, "undefined", "module-undefined-reference", `未定義の collection「${reference.name}」を参照しています。`, reference.span);
    }
    const value = collectionValueSemanticForStatement(collectionAnalysis, declaration.statementIndex);
    const valueType = collectionValueTypeFor(value);
    if (!value || !valueType) return invalid(null, "invalid", "module-collection-index-type", `参照先「${reference.name}」は collection ではありません。`, reference.span, relatedForDeclaration(declaration));
    const declarationOwner = moduleOwnerIndexOf(statements, declaration.statementIndex);
    if (ownerIndex !== null && declarationOwner !== ownerIndex) {
      return invalid(null, "outerCapture", "module-outer-capture", `module body から outer collection「${reference.name}」を暗黙 capture できません。`, reference.span, relatedForDeclaration(declaration));
    }
    const elementType = scalarExpressionTypeOfDslValueType(valueType.elementType);
    const target: ModuleScalarSourceTarget = {
      kind: "collectionValue",
      statementId: value.statementId,
      statementIndex: value.statementIndex,
      valueType,
      ...(input.documentId ? { identity: qualifySemanticIdentity(input.documentId, value.statementId) } : {})
    };
    if (!elementType) return invalid(target, "invalid", "module-collection-index-type", `collection「${reference.name}」の element 型は scalar ではありません。`, reference.span);
    return {
      target,
      type: elementType,
      resolution: "resolved",
      collectionValueId: value.statementId,
      collectionLength: collectionLengthForValueId(collectionAnalysis, value.statementId),
      targetSourceOrder: value.statementIndex
    };
  };

  const resolveOptionalCollectionMatch = (
    statementIndex: number,
    ownerIndex: number | null,
    reference: { name: string; span: DslSpan }
  ): ModuleOptionalCollectionMatchResolution | null => {
    const collectionAnalysis = sourceNamespace.geometryArraySemanticAnalysis;
    if (!collectionAnalysis) return null;
    const referencePath = parseDslReferenceToken(reference.name);
    const parameter = referencePath.segments.length === 1 && !referencePath.absolute
      ? moduleParameterByName(statements, stableStatementIdByIndex, statementIndex, referencePath.segments[0]!)
      : null;
    const parameterValueType = parameter?.parameter.valueType ?? null;
    const requiredParameterValueType = dslRequiredValueTypeOf(parameterValueType);
    if (
      parameter &&
      isDslOptionalValueType(parameterValueType) &&
      requiredParameterValueType &&
      isDslArrayValueType(requiredParameterValueType) &&
      isDslGeometryValueType(requiredParameterValueType.elementType)
    ) {
      const valueType = requiredParameterValueType as DslArrayValueType;
      const collectionValueId = `${parameter.definitionStatementId}:parameter:${parameter.parameterIndex}`;
      const target: ModuleScalarSourceTarget = {
        kind: "collectionParameter",
        definitionStatementId: parameter.definitionStatementId,
        parameterIndex: parameter.parameterIndex,
        valueType,
        optional: true
      };
      return {
        reference: {
          target,
          type: scalarExpressionTypeOfDslValueType(valueType.elementType),
          resolution: "resolved",
          collectionValueId,
          collectionLength: null,
          targetSourceOrder: -1
        },
        match: {
          kind: "resolvedOptionalCollectionMatch",
          type: parameterValueType,
          valueType,
          collectionValueId,
          collectionLength: null,
          targetSourceOrder: -1
        }
      };
    }
    const resolvedCollection = resolveCollectionIndex(statementIndex, ownerIndex, reference);
    const target = resolvedCollection.target;
    let optionalValueType: DslValueType | null = null;
    let collectionValueId = resolvedCollection.collectionValueId;
    let collectionLength = resolvedCollection.collectionLength;
    let targetSourceOrder = resolvedCollection.targetSourceOrder;
    if (target?.kind === "collectionParameter") {
      const parameter = moduleParameterByName(
        statements,
        stableStatementIdByIndex,
        statementIndex,
        parseDslReferenceToken(reference.name).segments[0] ?? ""
      );
      optionalValueType = parameter?.parameter.valueType ?? null;
      collectionValueId = `${target.definitionStatementId}:parameter:${target.parameterIndex}`;
      collectionLength = null;
      targetSourceOrder = -1;
    } else if (target?.kind === "collectionValue") {
      const collection = collectionValueSemanticForStatement(collectionAnalysis, target.statementIndex);
      optionalValueType = collection?.statementId === target.statementId ? collection.declaredValueType : null;
      collectionValueId = target.statementId;
      collectionLength = collectionLengthForValueId(collectionAnalysis, target.statementId);
      targetSourceOrder = target.statementIndex;
    }
    if (!isDslOptionalValueType(optionalValueType)) return null;
    const valueType = dslRequiredValueTypeOf(optionalValueType);
    if (!isDslArrayValueType(valueType) || !collectionValueId || targetSourceOrder === null) return null;
    const baseReference = { ...resolvedCollection };
    delete baseReference.diagnostic;
    return {
      reference: {
        ...baseReference,
        type: scalarExpressionTypeOfDslValueType(valueType.elementType),
        resolution: "resolved",
        collectionValueId,
        collectionLength,
        targetSourceOrder
      },
      match: {
        kind: "resolvedOptionalCollectionMatch",
        type: optionalValueType,
        valueType: valueType as DslArrayValueType,
        collectionValueId,
        collectionLength,
        targetSourceOrder
      }
    };
  };

  const forbiddenDefaultGeometry = (
    reference: { name: string; span: DslSpan },
    target: ModuleSourceTarget | null,
    relatedSources: readonly DiagnosticRelatedSource[]
  ): ReferenceResolution => ({
    target, type: null, resolution: "invalid",
    diagnostic: issue("module-geometry-reference-in-default", reference.span, `default ではgeometry「${reference.name}」を参照できません。`, {
      relatedSources, presentation: { key: "diagnostic.module-geometry-reference-in-default", parameters: { name: reference.name } }
    })
  });

  const resolveDefaultScalar = (definition: DefinitionState, parameterIndex: number, reference: { name: string; span: DslSpan }): ReferenceResolution => {
    const ownParameter = definition.parameterByName.get(reference.name);
    if (ownParameter) {
      const relatedSources = relatedForParameter(definition, ownParameter.index);
      if (ownParameter.index >= parameterIndex) {
        return { target: null, type: null, resolution: "forward", diagnostic: issue("module-default-parameter-order", reference.span, `default は earlier parameter のみ参照できます:「${reference.name}」。`, { relatedSources, presentation: { key: "diagnostic.module-default-parameter-order", parameters: { name: reference.name } } }) };
      }
      const geometry = geometryParameterTarget(definition, ownParameter);
      if (geometry) return forbiddenDefaultGeometry(reference, geometry, relatedSources);
      const type = scalarTypeOf(ownParameter.parameter.type);
      return type
        ? { target: scalarParameterTarget(definition, ownParameter), type: scalarExpressionTypeOfDslValueType(ownParameter.parameter.valueType), resolution: "resolved" }
        : { target: null, type: null, resolution: "invalid", diagnostic: issue("module-default-invalid-reference", reference.span, `default の参照先「${reference.name}」はscalar parameterではありません。`, { relatedSources, presentation: { key: "diagnostic.module-default-invalid-reference", parameters: { name: reference.name } } }) };
    }
    const definitionSiteScopes = scopeChain(
      sourceNamespace.scopeIndex,
      sourceNamespace.scopeIndex.scopeOfStatement.get(definition.statementIndex) ?? sourceNamespace.scopeIndex.rootScopeId
    );
    const enclosingDefinitions = definitionSiteScopes.flatMap((scopeId) => {
      const enclosingDefinition = definitionStates.find((candidate) => candidate.bodyScopeId === scopeId);
      return enclosingDefinition ? [enclosingDefinition] : [];
    });
    const path = parseDslReferenceToken(reference.name);
    const lookup = path.segments.length > 1
      ? resolveModuleLexicalPath(definition.statementIndex, null, path, enclosingDefinitions)
      : resolveModuleLexicalDeclaration(definition.statementIndex, null, reference.name, enclosingDefinitions);
    const relatedSources = relatedForLookup(lookup);
    if (lookup.kind === "parameter") {
      const geometry = geometryParameterTarget(lookup.definition, lookup.parameter);
      if (geometry) return forbiddenDefaultGeometry(reference, geometry, relatedSources);
      const type = scalarExpressionTypeOfDslValueType(lookup.parameter.parameter.valueType);
      return type
        ? { target: scalarParameterTarget(lookup.definition, lookup.parameter), type, resolution: "resolved" }
        : { target: null, type: null, resolution: "invalid", diagnostic: issue("module-default-invalid-reference", reference.span, `default の参照先「${reference.name}」はscalarではありません。`, { relatedSources, presentation: { key: "diagnostic.module-default-invalid-reference", parameters: { name: reference.name } } }) };
    }
    if (lookup.kind === "iteration") {
      const type = scalarExpressionTypeOfDslValueType(lookup.valueType ?? null);
      return type
        ? { target: { ...lookup }, type, resolution: "resolved" }
        : { target: null, type: null, resolution: "invalid", diagnostic: issue("module-record-value-in-scalar", reference.span, `iteration binder「${reference.name}」はscalarではありません。collection element の field を指定してください。`, { relatedSources, presentation: { key: "diagnostic.module-record-value-in-scalar", parameters: { name: reference.name } } }) };
    }
    if (lookup.kind === "undefined") return { target: null, type: null, resolution: "undefined", diagnostic: issue("module-undefined-reference", reference.span, `未定義のmodule scalar「${reference.name}」を参照しています。`, { presentation: { key: "diagnostic.module-undefined-reference", parameters: { name: reference.name } } }) };
    if (lookup.kind === "forward") return { target: null, type: null, resolution: "forward", diagnostic: issue("module-forward-reference", reference.span, `module scalar「${reference.name}」はこの位置より後で宣言されています。`, { relatedSources, presentation: { key: "diagnostic.module-forward-reference", parameters: { name: reference.name } } }) };
    if (lookup.kind === "ambiguous") return { target: null, type: null, resolution: "invalid", diagnostic: issue("module-ambiguous-reference", reference.span, `module scalar「${reference.name}」を一意に解決できません。`, { relatedSources, presentation: { key: "diagnostic.module-ambiguous-reference", parameters: { name: reference.name } } }) };
    if (lookup.kind === "invalidOverlayTraversal") return { target: null, type: null, resolution: "invalid", diagnostic: issue("module-invalid-reference", reference.span, `「${lookup.name}」はparameter/iteration namespaceではありません。`, { presentation: { key: "diagnostic.module-invalid-reference", parameters: { name: lookup.name } } }) };
    if (lookup.kind === "invalidTraversal") return { target: null, type: null, resolution: "invalid", diagnostic: issue("module-invalid-reference", reference.span, `「${lookup.declaration.name}」はnamespace/containerではありません。`, { relatedSources, presentation: { key: "diagnostic.module-invalid-reference", parameters: { name: lookup.declaration.name } } }) };
    const declaration = lookup.declaration;
    if (declaration.kind === "typedDeclaration" && declaration.statement.kind === "typedDeclaration") {
      if (isDslGeometryValueType(dslRequiredValueTypeOf(declaration.statement.valueType))) {
        return forbiddenDefaultGeometry(reference, null, relatedSources);
      }
      const declarationOwner = moduleOwnerIndexOf(statements, declaration.statementIndex);
      const type = scalarExpressionTypeOfDslValueType(declaration.statement.valueType);
      const statementId = statementIdAt(stableStatementIdByIndex, declaration.statementIndex);
      if (declarationOwner !== null && stateByIndex.has(declarationOwner)) {
        return { target: { kind: "moduleLocal", statementId, statementIndex: declaration.statementIndex }, type, resolution: "resolved" };
      }
      const binding = bindingByStatementIndex.get(declaration.statementIndex);
      if (!binding) return { target: null, type: null, resolution: "invalid", diagnostic: issue("module-document-binding-unavailable", reference.span, `definition site のscalar「${reference.name}」のbinding identityを取得できません。`, { relatedSources, presentation: { key: "diagnostic.module-document-binding-unavailable", parameters: { name: reference.name } } }) };
      return { target: { kind: "documentBinding", bindingId: binding.bindingId, statementId: binding.statementId, statementIndex: declaration.statementIndex }, type, resolution: "resolved" };
    }
    const geometryTarget = declarationGeometryTarget(lookup.declaration, stableStatementIdByIndex);
    return geometryTarget
      ? forbiddenDefaultGeometry(reference, geometryTarget, relatedSources)
      : { target: null, type: null, resolution: "invalid", diagnostic: issue("module-default-invalid-reference", reference.span, `default の参照先「${reference.name}」はscalar bindingではありません。`, { relatedSources, presentation: { key: "diagnostic.module-default-invalid-reference", parameters: { name: reference.name } } }) };
  };

  // Both the legacy parsed geometry property and the authored access route
  // enforce the same declaration-site default policy.
  const resolveDefaultGeometryProperty = (
    definition: DefinitionState, parameterIndex: number, reference: ModuleGeometryPropertyReferenceInput
  ): ModuleGeometryPropertyReferenceResolution => {
    const result = resolveDefaultScalar(definition, parameterIndex, { name: reference.elementName, span: reference.span });
    return {
      target: null, type: null, resolution: "invalid",
      diagnostic: result.diagnostic
        ? { ...result.diagnostic, span: reference.span }
        : issue("module-geometry-property-reference", reference.span, "図形属性と受け手が一致しません。")
    };
  };

  const resolveBodyScalar = (statementIndex: number, ownerIndex: number, reference: { name: string; span: DslSpan }): ReferenceResolution => {
    const resolution = resolveSourceScalar(statementIndex, ownerIndex, reference.name, ownerIndex, reference.span);
    if (resolution.diagnostic && resolution.diagnostic.span.start === 0 && resolution.diagnostic.span.end === 0) {
      return { ...resolution, diagnostic: { ...resolution.diagnostic, span: reference.span } };
    }
    return resolution;
  };

  const resolveBodyBareScalar = (statementIndex: number, ownerIndex: number, reference: { name: string; span: DslSpan }): ReferenceResolution | null => {
    const lookupIndex = extractOperandLookupIndex(statements, statementIndex);
    const lookup = resolveModuleLexicalDeclaration(lookupIndex, ownerIndex, reference.name);
    if (lookup.kind !== "iteration") return null;
    const iterationOwner = moduleOwnerIndexOf(statements, lookup.statementIndex);
    if (iterationOwner !== ownerIndex) {
      return { target: null, type: null, resolution: "outerCapture", diagnostic: issue("module-outer-capture", reference.span, `module body から outer scalar「${reference.name}」を暗黙 capture できません。`, { relatedSources: relatedForLookup(lookup), presentation: { key: "diagnostic.module-outer-capture", parameters: { name: reference.name } } }) };
    }
    return { target: { ...lookup }, type: { kind: "number" }, resolution: "resolved" };
  };

  const optionalMemberResolver: { current?: (
    statementIndex: number,
    ownerIndex: number | null,
    reference: ModuleOptionalMemberReferenceInput
  ) => ModuleOptionalMemberReference } = {};

  type CollectionControlFlowBinding = {
    name: string;
    bindingId: string | null;
    type: ScalarType | null;
    collection?: ModuleCollectionMatchBinder;
  };
  const inheritedCollectionBinders = (bindings: readonly CollectionControlFlowBinding[]) => {
    const visible = new Map(bindings.map(binding => [binding.name, binding]));
    return [...visible.values()].flatMap(binding => binding.collection ? [binding.collection] : []);
  };
  const collectionMapLexicalBindings = new WeakMap<GeometryArrayMappedValue, readonly CollectionControlFlowBinding[]>();
  const inlineRecordCollectionBindings = new Map<StatementIdentity, readonly CollectionControlFlowBinding[]>();
  type GeometryMatchLocalBinding = CollectionControlFlowBinding & {
    geometry?: Extract<ModuleGeometrySourceTarget, { kind: "geometryValueForBinder" }>;
  };
  const geometryMatchScopes = new Map<number, readonly GeometryMatchLocalBinding[]>();
  const withGeometryMatchBindings = <T>(
    statementIndex: number, bindings: readonly GeometryMatchLocalBinding[], run: () => T
  ): T => {
    if (!bindings.length) return run();
    const previous = geometryMatchScopes.get(statementIndex);
    geometryMatchScopes.set(statementIndex, [...(previous ?? []), ...bindings]);
    try { return run(); }
    finally {
      if (previous) geometryMatchScopes.set(statementIndex,previous);
      else geometryMatchScopes.delete(statementIndex);
    }
  };
  const withGeometryMatchBinding = <T>(
    statementIndex: number, name: string, bindingId: string, required: DslValueType | null | undefined,
    run: () => T, matchSource?: ModuleGeometryReferenceSemantic
  ): T => withGeometryMatchBindings(statementIndex, [{
    name, bindingId, type: scalarTypeOfDslValueType(required),
    ...(isDslGeometryValueType(required) ? { geometry: {
      kind:"geometryValueForBinder" as const, binderId:bindingId,name,
      statementId:statementIdAt(stableStatementIdByIndex,statementIndex),statementIndex,
      sourceElementType:required.kind, ...(matchSource ? {matchSource} : {})
    } } : {})
  }], run);
  const geometryMatchBindingForPath = (statementIndex: number, name: string) => {
    const bindings = geometryMatchScopes.get(statementIndex);
    if (!bindings?.length) return undefined;
    const path = parseDslReferenceToken(name);
    return path.absolute ? undefined : [...bindings].reverse()
      .find(binding => binding.name === path.segments[0]);
  };
  const geometryMatchScalarBindingForPath = (statementIndex: number, name: string) => {
    const local = geometryMatchBindingForPath(statementIndex, name);
    return local && !local.geometry ? local : undefined;
  };
  const collectionControlFlowBindingFor = (
    statementIndex: number,
    localBindings: readonly CollectionControlFlowBinding[],
    reference: { name: string; span: DslSpan },
    expressionOwnerStatementId?: StatementIdentity
  ): ReferenceResolution | null => {
    if (!localBindings.length) return null;
    const binding = [...localBindings].reverse().find((candidate) => candidate.name === reference.name);
    if (!binding) return null;
    // A lexical declaration shadows the surrounding scope even if it does
    // not have a scalar type. Never fall back to a same-named external value.
    if (!binding.bindingId || !binding.type) return {
      target: null, type: null, resolution: "invalid",
      diagnostic: issue("module-scalar-type-mismatch", reference.span, "match の局所束縛の型が数値式と一致しません。")
    };
    return {
      target: {
        kind: "valueForBinder",
        binderId: binding.bindingId,
        statementId: expressionOwnerStatementId??statementIdAt(stableStatementIdByIndex, statementIndex),
        statementIndex,
        name: binding.name,
        sourceElementType: binding.type
      },
      type: binding.type,
      resolution: "resolved"
    };
  };

  const resolveIndexedScalar = (
    statementIndex: number,
    ownerIndex: number | null,
    bindings: readonly CollectionControlFlowBinding[],
    reference: { name: string; span: DslSpan }
  ): ReferenceResolution =>
    collectionControlFlowBindingFor(statementIndex, bindings, reference) ?? (ownerIndex === null
      ? resolveSourceScalar(statementIndex, null, reference.name, null, reference.span)
      : resolveBodyScalar(statementIndex, ownerIndex, reference));

  const isOrdinaryRecordRead = (target: ModuleRecordFieldSourceTarget) =>
    !target.property || (target.property === "length" && isDslArrayValueType(dslRequiredValueTypeOf(target.valueType)));

  const analyzeExpression = (
    statementIndex: number,
    ownerIndex: number | null,
    raw: string,
    span: DslSpan,
    expectedType: import("../scalars/types").ScalarExpressionType | null,
    resolver: (reference: { name: string; span: DslSpan }) => ReferenceResolution,
    bareResolver?: (reference: { name: string; span: DslSpan }) => ReferenceResolution | null,
    geometryPropertyResolver?: (reference: ModuleGeometryPropertyReferenceInput) => ModuleGeometryPropertyReferenceResolution,
    geometryBuiltinResolver?: ModuleGeometryBuiltinReferenceResolver,
    expectedTypeRelatedSources: readonly DiagnosticRelatedSource[] = [],
    earlierCallArguments?: ReadonlyMap<string, ModuleScalarExpressionSemantic>,
    authoredValueForBinder?: { name: string; onRejectedMember: (span: DslSpan) => void },
    referenceContext: "ordinary" | "moduleDefault" = "ordinary",
    lexicalBindings: readonly CollectionControlFlowBinding[] = []
  ) => {
    const lookupIndex = extractOperandLookupIndex(statements, statementIndex);
    const local: LocalDiagnostic[] = [];
    const isMappedBinder = (name: string, span: DslSpan) => {
      if (geometryMatchBindingForPath(statementIndex, name)) return true;
      const path = parseDslReferenceToken(name);
      if (!path.absolute && lexicalBindings.some(binding => binding.name === path.segments[0])) return true;
      if (!authoredValueForBinder) return false;
      if (path.absolute || path.segments[0] !== authoredValueForBinder.name) return false;
      authoredValueForBinder.onRejectedMember(span);
      return true;
    };
    const semantic = parseAndCheckModuleScalarExpression({
      raw,
      span,
      rolePostfix: input.stagedRootScalarReferenceRoles,
      expectedType,
      resolveReference: (reference) => {
        const resolution = collectionControlFlowBindingFor(statementIndex, geometryMatchScopes.get(statementIndex) ?? [], reference) ?? resolver(reference);
        return resolution.diagnostic
          ? { ...resolution, diagnostic: { ...resolution.diagnostic, span: reference.span } }
          : resolution;
      },
      resolveCollectionIndex: (reference) => {
        const path = parseDslReferenceToken(reference.name);
        const local = !path.absolute && path.segments.length === 1
          ? [...lexicalBindings].reverse().find(binding => binding.name === path.segments[0]) : undefined;
        if (local) {
          return { target: null, type: null, resolution: "invalid",
            collectionValueId: null, collectionLength: null, targetSourceOrder: null,
            diagnostic: issue("module-collection-index-type", reference.span, "match の局所束縛は collection 添字として使用できません。") };
        }
        return resolveCollectionIndex(lookupIndex, ownerIndex, reference);
      },
      resolveOptionalCollectionMatch: (reference) => resolveOptionalCollectionMatch(
        lookupIndex,
        ownerIndex,
        reference
      ),
      resolveOptionalGeometryMatch: referenceContext === "ordinary" ? (node,binders) => optionalGeometryMatchSource(
        statementIndex, ownerIndex, input.logicalTextByStatementIndex?.get(statementIndex) ?? (`${" ".repeat(span.start)}${raw}`), node,binders
      ) : undefined,
      withGeometryMatchBinding: (name, binderId, reference, run) => withGeometryMatchBinding(
        statementIndex, name, binderId, dslRequiredValueTypeOf(reference.valueType), run, reference
      ),
      resolveBareReference: bareResolver,
      resolveLoopMember: access => referenceContext === "ordinary" && !isMappedBinder(access.receiver.name,access.receiver.nameSpan)
        ? resolveLoopMemberSourceTarget(sourceNamespace,statements,stableStatementIdByIndex,statementIndex,access) : null,
      resolveStaticName: input.stagedRootScalarReferenceRoles ? operand => {
        const base = operand.kind === "referenceAccess" ? operand.receiver : operand;
        if (base.kind !== "reference" || base.localArgumentDotSpan || isMappedBinder(base.name, base.nameSpan)) return null;
        if (operand.kind === "referenceAccess") {
          const [member] = operand.postfix;
          if (operand.postfix.length !== 1 || member?.kind !== "member" || member.optional) return null;
          const qualified = resolveAuthoredInstanceExport(lookupIndex, ownerIndex, base, member);
          const slot = qualified && qualifiedScalarExportFor(qualified);
          if (!qualified || (slot?.kind !== "scalar" && slot?.kind !== "geometry")) return null;
          return {
            value: qualified.exportName, nameSpan: qualified.memberSpan,
            target: { kind: "public", family: slot.kind, instanceStatementId: qualified.instance.statementId,
              instanceSpan: qualified.instanceSpan, exportName: qualified.exportName,
              exportedStatementId: slot.exportedStatementId, exportedIdentity: slot.exportedIdentity }
          };
        }
        if (operand.kind !== "reference") return null;
        const lookup = resolveModuleLexicalPath(lookupIndex, ownerIndex, parseDslReferenceToken(operand.name));
        if (lookup.kind === "parameter") {
          const parameter = lookup.parameter.parameter;
          const type = dslRequiredValueTypeOf(parameter.valueType);
          if (lookup.definition.statementIndex !== ownerIndex || (!scalarTypeOfDslValueType(type) && !isDslGeometryValueType(type))) return null;
          return {
            value: parameter.name, nameSpan: operand.nameSpan,
            target: { kind: "parameter", slot: { definitionStatementId: parameter.definitionStatementId,
              parameterIndex: parameter.parameterIndex, definitionIdentity: parameter.definitionIdentity } }
          };
        }
        if (lookup.kind !== "resolved" || moduleOwnerIndexOf(statements, lookup.declaration.statementIndex) !== ownerIndex) return null;
        const declaration = lookup.declaration;
        if (declaration.kind !== "geometry") {
          if (declaration.kind !== "typedDeclaration" || declaration.statement.kind !== "typedDeclaration") return null;
          const type = dslRequiredValueTypeOf(declaration.statement.valueType);
          if (!scalarTypeOfDslValueType(type) && !isDslGeometryValueType(type)) return null;
        }
        return { value: declaration.name, nameSpan: operand.nameSpan,
          target: { kind: "local", statementId: declaration.statementId } };
      } : undefined,
      resolveGeometryProperty: geometryPropertyResolver,
      canResolveAuthoredCollectionIndex: input.stagedRootScalarReferenceRoles ? ({ receiver, member }) =>
        !isMappedBinder(receiver.name, receiver.nameSpan) && resolveAuthoredInstanceExport(lookupIndex, ownerIndex, receiver, member) !== null : undefined,
      resolveAuthoredScalarMember: input.stagedRootScalarReferenceRoles ? (receiver, member, span) => {
        if (isMappedBinder(receiver.name, receiver.nameSpan)) return null;
        const qualified = resolveAuthoredInstanceExport(lookupIndex, ownerIndex, receiver, member);
        if (!qualified) {
          if (ownerIndex === null) return null;
          const lookup = resolveModuleLexicalPath(lookupIndex, ownerIndex, parseDslReferenceToken(receiver.name));
          if (lookup.kind !== "resolved" || lookup.declaration.kind !== "moduleInstance" ||
              moduleOwnerIndexOf(statements, lookup.declaration.statementIndex) === ownerIndex) return null;
          return {
            target: null, type: null, resolution: "outerCapture",
            diagnostic: issue("module-outer-capture", member.nameRange,
              `module body から outer module instance「${receiver.name}」を暗黙 capture できません。`, {
                relatedSources: relatedForDeclaration(lookup.declaration),
                presentation: { key: "diagnostic.module-outer-capture", parameters: { name: receiver.name } }
              })
          };
        }
        const resolution = resolveSourceScalar(statementIndex, ownerIndex, `${receiver.name}.${member.name}`, ownerIndex, span, qualified);
        return resolution.target ? resolution : { ...resolution, blockedAuthoredMember: {
          statementId: qualified.instance.statementId,
          reason: resolution.diagnostic?.code === "module-private-member" ? "private" : "incompatible"
        } };
      } : undefined,
      resolveAuthoredGeometryProperty: input.stagedRootScalarReferenceRoles
        ? (access, scalarMatchBinders, collectionField) => {
            const receiver = access.receiver;
            if (receiver.kind !== "reference" || receiver.localArgumentDotSpan) return null;
            // Defaults resolve names in their declaration context, never as
            // a body geometry read. Preserve the default resolver's actual
            // failure (including later/unknown bindings) over the full
            // authored access, rather than admitting a numerical geometry
            // property merely because the ordinary expression can read it.
            const geometrySelector = access.postfix.find(part => part.kind === "geometry");
            if (referenceContext === "moduleDefault" && geometrySelector?.kind === "geometry") {
              const node = { kind: "geometryProperty" as const, span: access.span,
                elementName: receiver.name, elementNameSpan: receiver.nameSpan,
                property: geometrySelector.name, propertySpan: { start: geometrySelector.nameRange.start, end: access.span.end } };
              const resolution=geometryPropertyResolver?.(node);
              return resolution ? {node,resolution} : null;
            }
            const indexedField = projectAuthoredPublicRecordCollectionField(access);
            if (indexedField && !isMappedBinder(receiver.name, receiver.nameSpan)) {
              const qualified = resolveAuthoredInstanceExport(lookupIndex, ownerIndex, receiver, indexedField.member);
              if (qualified) {
                const node = indexedField.field;
                const resolution = resolveGeometryProperty(statementIndex, ownerIndex, { ...node, scalarMatchBinders }, qualified);
                const target = resolution.target;
                return target?.kind === "recordField" && isOrdinaryRecordRead(target)
                  ? { node, resolution: { ...resolution, authoredOrdinaryMember: true } }
                  : null;
              }
            }
            const ordinary = projectAuthoredOrdinaryMember(access);
            if (ordinary) {
              // A lexical :: path may find a real nominal Record, but it
              // cannot stand in for the public member of a Module instance.
              const qualifiedRecord = receiver.name.includes("::") && !isMappedBinder(receiver.name, receiver.nameSpan)
                ? recordSourceLookup(lookupIndex, ownerIndex, receiver.name, receiver.nameSpan)
                : null;
              if (qualifiedRecord?.kind === "record" && qualifiedRecord.target.kind === "deferredModuleRecordExport") {
                return { node: ordinary, resolution: { target: null, type: null, resolution: "invalid",
                  diagnostic: issue("module-instance-member-requires-dot", qualifiedRecord.target.memberSpan,
                    "Module instance の公開 Record には . を使用してください。") } };
              }
              const [first, second] = access.postfix;
              if (first?.kind === "member" && second?.kind === "member") {
                const qualified = resolveAuthoredInstanceExport(lookupIndex, ownerIndex, receiver, first);
                if (!qualified && !isMappedBinder(receiver.name, receiver.nameSpan)) {
                  const capture = authoredInstanceOuterCapture(lookupIndex, ownerIndex, receiver.name, first.nameRange);
                  if (capture) return { node: ordinary, resolution: {
                    target: null, type: null, resolution: "outerCapture", diagnostic: capture
                  } };
                }
                if (qualified) {
                  const property = ordinary.property.slice(first.name.length + 1);
                  const base = `${receiver.name}.${first.name}`;
                  const baseSpan = { start: receiver.nameSpan.start, end: first.nameRange.end };
                  if (access.postfix.length === 2 && second.name === "length") {
                    const node = { ...ordinary, elementName: base, elementNameSpan: baseSpan,
                      property: "length", propertySpan: second.nameRange };
                    const resolution = resolveGeometryProperty(statementIndex, ownerIndex, { ...node, scalarMatchBinders }, qualified);
                    if (resolution.target?.kind === "deferredModuleCollectionExportLength" || resolution.diagnostic) {
                      return { node, resolution: { ...resolution, authoredOrdinaryMember: true } };
                    }
                  }
                  const record = recordSourceLookup(lookupIndex, ownerIndex, base, baseSpan, qualified);
                  if (record.kind !== "record" || isDslOptionalValueType(record.valueType)) return null;
                  const node = { ...ordinary, elementName: base, elementNameSpan: baseSpan,
                    property, propertySpan: { start: second.nameRange.start, end: ordinary.propertySpan.end } };
                  const target = recordFieldTargetFor(record, node);
                  if(!target&&!recordMemberFor(record,property))return {node,resolution:{target:null,type:null,resolution:"invalid",
                    diagnostic:issue("module-record-field-unknown",node.propertySpan,
                      `record「${record.definition.name}」に field「${property}」はありません。`,
                      {authoredSourceProof:true,presentation:{key:"diagnostic.module-record-field-unknown",parameters:{record:record.definition.name,field:property}}})}};
                  if (!target||!isOrdinaryRecordRead(target)||(!target.type&&
                      !(collectionField&&isDslArrayValueType(dslRequiredValueTypeOf(target.valueType))))) return null;
                  return { node, resolution: { target, type: target.type, resolution: "resolved", authoredOrdinaryMember: true } };
                }
              }
              const scopeBindings = [...lexicalBindings, ...(scalarMatchBinders ?? [])];
              const lexicalPath = parseDslReferenceToken(receiver.name);
              const local = !lexicalPath.absolute && lexicalPath.segments.length === 1
                ? [...scopeBindings].reverse().find(binding => binding.name === lexicalPath.segments[0]) : undefined;
              const resolution = geometryPropertyResolver?.({ ...ordinary, scalarMatchBinders: scopeBindings });
              const target = resolution?.target;
              // A diagnostic proved by the actual local scalar binder is
              // authoritative. Do not drop it and expose an outer collection.
              if (resolution?.diagnostic && (Boolean(local?.type) || resolution.diagnostic.code === "module-record-field-unknown" ||
                  (resolution.diagnostic.code === "module-optional-value-required" && target?.kind === "recordField"))) {
                return { node: ordinary, resolution: { ...resolution, authoredOrdinaryMember: true } };
              }
              return resolution && target && (
                (target.kind === "recordField" && target.record.kind !== "deferredModuleRecordExport" && isOrdinaryRecordRead(target)) || target.kind === "collectionValueLength" ||
                target.kind === "collectionParameterLength" || target.kind === "deferredModuleCollectionExportLength"
              ) ? { node: ordinary, resolution: { ...resolution, authoredOrdinaryMember: true } } : null;
            }
            // The Record owner and selected field are proved before the
            // geometry selector is interpreted. Both a selected array member
            // and a singleton Record use the shared nominal member resolver.
            const geometryStart = access.postfix.findIndex(part => part.kind === "geometry");
            if(geometryStart>0&&!isMappedBinder(receiver.name,receiver.nameSpan)){
              const firstGeometry=access.postfix[geometryStart]!;
              const receiverAccess={...access,postfix:access.postfix.slice(0,geometryStart),
                span:{start:access.span.start,end:firstGeometry.kind==="geometry"?firstGeometry.markerRange.start:access.span.end}};
              const indexedField=projectAuthoredPublicRecordCollectionField(receiverAccess);
              const fieldNode=indexedField?.field??projectAuthoredOrdinaryMember(receiverAccess);
              if(fieldNode){
                const exported=indexedField?resolveAuthoredInstanceExport(lookupIndex,ownerIndex,receiver,indexedField.member):null;
                const fieldResolution=resolveGeometryProperty(statementIndex,ownerIndex,{...fieldNode,scalarMatchBinders},exported??undefined);
                const field=fieldResolution.target;
                if(field?.kind==="recordField"&&!field.property&&isDslGeometryValueType(field.valueType)){
                  const selectors:Array<string|number>=[];
                  for(const part of access.postfix.slice(geometryStart)){
                    if(part.kind==="geometry"&&!part.optional)selectors.push(part.name);
                    else if(part.kind==="index"&&part.index.kind==="numberLiteral")selectors.push(part.index.value);
                    else return null;
                  }
                  const property=sourceNumericGeometryPropertyForStaticTarget(
                    numericGeometryStaticTargetForModuleInterface(field.valueType.kind),selectors);
                  if(!property)return null;
                  const node={...fieldNode,span:access.span,property:`${fieldNode.property}.${property}`,
                    propertySpan:{start:fieldNode.propertySpan.start,end:access.span.end}};
                  const resolution=resolveGeometryProperty(statementIndex,ownerIndex,{...node,scalarMatchBinders},exported??undefined);
                  return resolution.target?.kind==="recordField"&&resolution.type
                    ?{node,resolution:{...resolution,authoredRecordGeometry:true}}:null;
                }
              }
            }
            const path = parseDslReferenceToken(receiver.name);
            const head = access.postfix[0];
            const publicMember = head?.kind === "member" && !head.optional ? head : undefined;
            const propertyParts = publicMember ? access.postfix.slice(1) : access.postfix;
            const propertyStart = propertyParts[0];
            if (propertyStart?.kind !== "geometry") return null;
            const selectors: Array<string | number> = [];
            for (const part of propertyParts) {
              if (part.kind === "geometry" && !part.optional) selectors.push(part.name);
              else if (part.kind === "index" && part.index.kind === "numberLiteral") selectors.push(part.index.value);
              else return null;
            }
            const styleProperty = selectors.length === 2 && selectors[0] === "style" &&
              typeof selectors[1] === "string" ? `style.${selectors[1]}` : undefined;
            const authoredStyleType = styleProperty ? styleReadPropertyType(styleProperty) : null;
            const choiceProperty = selectors.length === 1 && typeof selectors[0] === "string" ? selectors[0] : undefined;
            const unsupportedOnKnownGeometry = () => {
              if (!choiceProperty) return null;
              const propertySpan = propertyStart.nameRange;
              return {
                node: { kind: "geometryProperty" as const, span: access.span,
                  elementName: publicMember ? `${receiver.name}.${publicMember.name}` : receiver.name,
                  elementNameSpan: publicMember ? { start: receiver.nameSpan.start, end: publicMember.nameRange.end } : receiver.nameSpan,
                  property: choiceProperty, propertySpan },
                resolution: {
                  target: null, type: null, resolution: "invalid" as const,
                  diagnostic: issue("module-unknown-geometry-property", propertySpan,
                    `geometry property「${choiceProperty}」を解決できません。`,
                    { presentation: { key: "diagnostic.module-unknown-geometry-property", parameters: { property: choiceProperty } } })
                }
              };
            };
            if (isRangeGeometryBinderPath(path)) return unsupportedOnKnownGeometry();
            const localGeometryBinder = !publicMember ? geometryBinderForPath(statementIndex, path) : null;
            if (localGeometryBinder) {
              const property = sourceNumericGeometryPropertyForStaticTarget(
                numericGeometryStaticTargetForModuleInterface(localGeometryBinder.sourceElementType), selectors);
              if (!property) return null;
              const node = {
                kind: "geometryProperty" as const, span: access.span, elementName: receiver.name,
                elementNameSpan: receiver.nameSpan, property: property.replace(/^(start|end)Point\.([xy])$/, "$1.$2"),
                propertySpan: { start: propertyStart.nameRange.start, end: access.span.end }
              };
              const resolution = geometryPropertyResolver?.({...node,scalarMatchBinders});
              return resolution?.target?.kind === "geometryValueForBinder" &&
                resolution.target.binderId === localGeometryBinder.binderId || resolution?.diagnostic ? { node, resolution } : null;
            }
            // A simple authored # receiver can be the active statement-for
            // binder. Its overlay takes precedence over ordinary root names,
            // just as in resolveGeometryProperty; qualified roles stay lexical.
            const iterationOverlay = ownerIndex === null && !publicMember && !path.absolute && path.segments.length === 1
              ? resolveModuleLexicalPath(lookupIndex, ownerIndex, path)
              : undefined;
            const lookup = iterationOverlay?.kind === "iteration" ? iterationOverlay
              : ownerIndex === null
                ? resolveSourceLexicalPath(sourceNamespace, lookupIndex, path, { authoredRolePath: true })
                : resolveModuleLexicalPath(lookupIndex, ownerIndex, path);
            if (publicMember && lookup.kind === "resolved" && lookup.declaration.kind === "extract") {
              const selected = resolveSourceGeneratedPart(sourceNamespace, lookup.declaration, publicMember.name);
              if (selected.kind !== "resolved" || selected.declaration.kind !== "geometry" ||
                  selected.declaration.statement.kind !== "element" || selected.declaration.statementIndex >= lookupIndex ||
                  moduleOwnerIndexOf(statements, selected.declaration.statementIndex) !== ownerIndex) return null;
              const declaration = selected.declaration;
              const property = sourceNumericGeometryPropertyForStaticTarget(
                numericGeometryTargetForSourceStatement(declaration.statementIndex, ownerIndex, selected.declaration.statement), selectors);
              const target = property ? declarationGeometryPropertyTarget(declaration, stableStatementIdByIndex, property) : null;
              if (!property || !target) return null;
              const stagePath = input.resolveGeometryStageSelection?.({
                useStatementIndex: statementIndex, statementId: declaration.statementId, members: []
              }).stagePath ?? ["final"];
              return {
                node: {
                  kind: "geometryProperty", span: access.span, elementName: `${receiver.name}.${publicMember.name}`,
                  elementNameSpan: { start: receiver.nameSpan.start, end: publicMember.nameRange.end }, property,
                  propertySpan: { start: propertyStart.nameRange.start, end: access.span.end }
                },
                resolution: { target: { ...target, stagePath }, type: { kind: "number" }, resolution: "resolved" }
              };
            }
            if (publicMember && ownerIndex !== null && !path.absolute && path.segments.length === 1) {
              const view = resolveInstanceViewMember(lookupIndex, ownerIndex, receiver.name, receiver.nameSpan,
                publicMember.name, publicMember.nameRange);
              if (view) {
                const property = "invalid" in view ? null : sourceNumericGeometryPropertyForStaticTarget(
                  numericGeometryStaticTargetForModuleInterface(view.interfaceType), selectors);
                const node = {
                  kind: "geometryProperty" as const, span: access.span, elementName: `${receiver.name}.${publicMember.name}`,
                  elementNameSpan: { start: receiver.nameSpan.start, end: publicMember.nameRange.end },
                  property: property ?? selectors.join("."),
                  propertySpan: { start: propertyStart.nameRange.start, end: access.span.end }
                };
                if ("invalid" in view) return {
                  node, resolution: { target: null, type: null, resolution: "invalid",
                    diagnostic: invalidInstanceViewMember(publicMember.name, publicMember.nameRange) }
                };
                if (!property) return unsupportedOnKnownGeometry();
                return { node, resolution: { type: { kind: "number" }, resolution: "resolved", authoredModuleMember: true,
                  target: { kind: "instanceViewMemberProperty", member: view.target, property } } };
              }
            }
            if (publicMember) {
              const qualified = resolveAuthoredInstanceExport(lookupIndex, ownerIndex, receiver, publicMember);
              if (!qualified) {
                const capture = authoredInstanceOuterCapture(lookupIndex, ownerIndex, receiver.name, publicMember.nameRange);
                return capture ? {
                  node: { kind: "geometryProperty", span: access.span, elementName: receiver.name + "." + publicMember.name,
                    elementNameSpan: { start: receiver.nameSpan.start, end: publicMember.nameRange.end },
                    property: choiceProperty ?? selectors.join("."), propertySpan: { start: propertyStart.nameRange.start, end: access.span.end } },
                  resolution: { target: null, type: null, resolution: "outerCapture", diagnostic: capture }
                } : null;
              }
              const exported = qualifiedScalarExportFor(qualified);
              if (exported?.kind !== "geometry") return null;
              if (isDslOptionalValueType(exported.declaredValueType)) return unsupportedOnKnownGeometry();
              const foreign = exported.exportedIdentity && exported.exportedIdentity.documentId !== input.documentId;
              const numericTarget = exported.category && !foreign
                ? numericGeometryTargetForExport(exported.category, statements[exported.exportedStatementIndex])
                : numericGeometryStaticTargetForModuleInterface(exported.interfaceType);
              const numeric = sourceNumericGeometryPropertyForStaticTarget(numericTarget, selectors);
              const choice = !foreign && choiceProperty
                ? choiceGeometryPropertyTypeForStatement(statements[exported.exportedStatementIndex], choiceProperty)
                : null;
              const styleType = exported.category ? authoredStyleType : null;
              const property = (styleType ? styleProperty : undefined) ?? numeric ?? (choice ? choiceProperty : undefined);
              const type = styleType ?? (numeric ? { kind: "number" as const } : choice);
              if (!property || !type) return unsupportedOnKnownGeometry();
              return {
                node: {
                  kind: "geometryProperty", span: access.span, elementName: `${receiver.name}.${publicMember.name}`,
                  elementNameSpan: { start: receiver.nameSpan.start, end: publicMember.nameRange.end },
                  property, propertySpan: { start: propertyStart.nameRange.start, end: access.span.end }
                },
                resolution: {
                  type, resolution: "deferred", authoredModuleMember: true, target: {
                    kind: "deferredModuleExportProperty", instanceStatementId: qualified.instance.statementId,
                    instanceStatementIndex: qualified.instance.statementIndex, instanceName: qualified.instanceName, exportName: qualified.exportName,
                    property, ...(exported.exportedIdentity ? { exportedIdentity: exported.exportedIdentity } : {}),
                    referenceSpan: access.span, instanceSpan: qualified.instanceSpan, memberSpan: qualified.memberSpan
                  }
                }
              };
            }
            if (lookup.kind === "iteration" && !path.absolute && path.segments.length === 1 &&
                lookup.valueType && isDslGeometryValueType(lookup.valueType)) {
              const property = sourceNumericGeometryPropertyForStaticTarget(
                numericGeometryStaticTargetForModuleInterface(lookup.valueType.kind), selectors);
              if (!property) return unsupportedOnKnownGeometry();
              const node = {
                kind: "geometryProperty" as const, span: access.span, elementName: receiver.name,
                elementNameSpan: receiver.nameSpan, property: property.replace(/^(start|end)Point\.([xy])$/, "$1.$2"),
                propertySpan: { start: propertyStart.nameRange.start, end: access.span.end }
              };
              const resolution = geometryPropertyResolver?.(node);
              const target = resolution?.target;
              return resolution && target?.kind === "geometryValueForBinder" &&
                target.binderId === `binding:iteration:${lookup.statementId}` &&
                target.statementId === lookup.statementId && target.statementIndex === lookup.statementIndex
                ? { node, resolution } : null;
            }
            if (lookup.kind === "parameter") {
              const interfaceType = moduleGeometryInterfaceTypeOf(lookup.parameter.parameter.type);
              if (!interfaceType) return null;
              const property = sourceNumericGeometryPropertyForStaticTarget(
                numericGeometryStaticTargetForModuleInterface(interfaceType), selectors);
              if (!property) return unsupportedOnKnownGeometry();
              const node = {
                kind: "geometryProperty" as const, span: access.span, elementName: receiver.name,
                elementNameSpan: receiver.nameSpan, property, propertySpan: { start: propertyStart.nameRange.start, end: access.span.end }
              };
              const resolution = geometryPropertyResolver?.(node);
              return resolution?.target?.kind === "parameterProperty" ? { node, resolution } : null;
            }
            if (lookup.kind === "resolved" && lookup.declaration.kind === "carry" &&
                lookup.declaration.statement.kind === "element" &&
                moduleOwnerIndexOf(statements, lookup.declaration.statementIndex) === ownerIndex) {
              const carry = lookup.declaration.statement.forCarries?.find(entry => entry.name === lookup.declaration.name);
              if (!carry || !isDslGeometryValueType(carry.valueType)) return null;
              const property = sourceNumericGeometryPropertyForStaticTarget(
                numericGeometryStaticTargetForModuleInterface(carry.valueType.kind), selectors);
              if (!property) return unsupportedOnKnownGeometry();
              // Schema admission uses the model property; the dependency
              // must still identify the exact carried endpoint and its axis.
              const axis = /^(start|end)Point\.([xy])$/.exec(property);
              const node = { kind: "geometryProperty" as const, span: access.span, elementName: receiver.name,
                elementNameSpan: receiver.nameSpan, property: axis ? `${axis[1]}.${axis[2]}` : property,
                propertySpan: { start: propertyStart.nameRange.start, end: access.span.end } };
              const resolution = geometryPropertyResolver?.(node);
              return resolution?.target?.kind === "geometryCarry" && resolution.target.statementId === lookup.declaration.statementId
                ? { node, resolution } : null;
            }
            if (lookup.kind === "resolved" && lookup.declaration.kind === "typedDeclaration" &&
                lookup.declaration.statement.kind === "typedDeclaration" &&
                moduleOwnerIndexOf(statements, lookup.declaration.statementIndex) === ownerIndex) {
              const valueType = lookup.declaration.statement.valueType;
              if (!isDslGeometryValueType(valueType)) return null;
              const property = sourceNumericGeometryPropertyForStaticTarget(
                numericStaticTargetForGeometryValueStatement(lookup.declaration.statement), selectors);
              if (!property) return unsupportedOnKnownGeometry();
              const node = {
                kind: "geometryProperty" as const, span: access.span, elementName: receiver.name,
                elementNameSpan: receiver.nameSpan, property, propertySpan: { start: propertyStart.nameRange.start, end: access.span.end }
              };
              const resolution = geometryPropertyResolver?.(node);
              return resolution?.target && resolution.resolution === "resolved" && resolution.type?.kind === "number"
                ? { node, resolution } : null;
            }
            if (lookup.kind !== "resolved" || lookup.declaration.kind !== "geometry" ||
                lookup.declaration.statement.kind !== "element" || lookup.declaration.statement.extractPart ||
                moduleOwnerIndexOf(statements, lookup.declaration.statementIndex) !== ownerIndex) return null;
            const sourceGeometry = lookup.declaration.statement;
            if (!isGeometryDeclarationCategory(sourceGeometry.category)) return null;
            const property = (authoredStyleType ? styleProperty : undefined) ?? sourceNumericGeometryPropertyForStaticTarget(
              numericGeometryTargetForSourceStatement(lookup.declaration.statementIndex, ownerIndex, sourceGeometry), selectors
            ) ?? (choiceProperty && choiceGeometryPropertyTypeForStatement(sourceGeometry, choiceProperty) ? choiceProperty : undefined);
            if (!property) return unsupportedOnKnownGeometry();
            const node = {
              kind: "geometryProperty" as const, span: access.span,
              elementName: receiver.name, elementNameSpan: receiver.nameSpan,
              ...(authoredStyleType ? { authoredStyle: true as const } : {}),
              property, propertySpan: { start: propertyStart.nameRange.start, end: access.span.end }
            };
            const resolution = geometryPropertyResolver?.(node);
            const target = resolution?.target;
            // An unindexed drawable in the same frame can resolve to the
            // current occurrence. Retain that owner instead of demanding a
            // static element property or substituting a concrete ordinal.
            return resolution && target &&
              (target.kind === "sourceGeometryProperty" || (target.kind === "forGroupOccurrenceProperty" && target.index === null)) &&
              target.statementId === lookup.declaration.statementId && target.statementIndex === lookup.declaration.statementIndex
              ? { node, resolution } : null;
          }
        : undefined,
      // Default declarations previously admitted scalar references, not the
      // body-only optional geometry/member projection. Moving initialization
      // must not accidentally enable that later resolver for defaults.
      resolveOptionalMember: referenceContext === "ordinary" && optionalMemberResolver.current
        ? (reference) => optionalMemberResolver.current!(statementIndex, ownerIndex, reference)
        : undefined,
      resolveGeometryBuiltin: geometryBuiltinResolver ?? (referenceContext==="ordinary" ? reference=>resolveGeometry(
        statementIndex,ownerIndex,reference.name,reference.span,reference.expectedGeometryType,{
          expectedInterfaceType:reference.expectedGeometryType,scalarMatchBinders:reference.scalarMatchBinders,
          role:reference.expectedGeometryType==="point"?"pointReference":"lineReference"
        }) : undefined),
      earlierCallArguments,
      inheritedCollectionMatchBinders: inheritedCollectionBinders(lexicalBindings),
      diagnostics: local
    });
    const statement = statements[statementIndex];
    const declarationTypeRelatedSources = statement?.kind === "typedDeclaration"
      ? relatedAt(statementIndex, statement.payloadSpans.type, "Expected type declared here")
      : [];
    const scalarMismatchRelatedSources = expectedTypeRelatedSources.length
      ? expectedTypeRelatedSources
      : declarationTypeRelatedSources;
    if(ownerIndex===null&&!sourceCollectionProofDiagnostics)retainCheckedRootScalarDiagnostics(statementIndex,raw,span,semantic,local);
    for (const diagnostic of local) {
      addLocal(
        statementIndex,
        diagnostic.code === "module-scalar-type-mismatch" && scalarMismatchRelatedSources.length
          ? { ...diagnostic, relatedSources: scalarMismatchRelatedSources }
          : diagnostic
      );
    }
    return semantic;
  };

  const geometryReference = (
    source: string,
    span: DslSpan,
    expectedGeometryKind: "point" | "line",
    target: ModuleGeometrySourceTarget | null,
    resolution: ModuleGeometryReferenceSemantic["resolution"],
    coordinate: ModuleGeometryReferenceSemantic["coordinate"] = null,
    role: ModuleGeometryReferenceRole = expectedGeometryKind === "point" ? "pointReference" : "lineReference",
    nameSpan: DslSpan | null = null,
    valueType?: DslValueType
  ): ModuleGeometryReferenceSemantic => ({
    source,
    span,
    expectedGeometryKind,
    role,
    target,
    ...(valueType ? { valueType } : {}),
    coordinate,
    ...(nameSpan ? { nameSpan } : {}),
    resolution
  });

  const wholePathTargetForEndpoint = (target: ModuleGeometrySourceTarget): ModuleGeometrySourceTarget => {
    if (target.kind === "constructionInput") {
      return {
        ...target,
        sourceTarget: target.sourceTarget ? wholePathTargetForEndpoint(target.sourceTarget) : null
      };
    }
    if (target.kind === "geometryValue" && target.backingTarget) {
      const wholePathTarget = { ...target };
      delete wholePathTarget.pointKey;
      return {
        ...wholePathTarget,
        backingTarget: wholePathTargetForEndpoint(target.backingTarget)
      };
    }
    if (target.kind === "deferredModuleExport" || target.kind === "collectionIndex" || target.kind === "forGroupOccurrence") {
      const wholePathTarget = { ...target };
      delete wholePathTarget.pointKey;
      return {
        ...wholePathTarget,
        expectedGeometryKind: "line",
        expectedInterfaceType: "path"
      };
    }
    if ("pointKey" in target) {
      const wholePathTarget = { ...target };
      delete wholePathTarget.pointKey;
      return wholePathTarget;
    }
    return target;
  };

  const wholePathReferenceForEndpoint = (
    reference: ModuleGeometryReferenceSemantic
  ): ModuleGeometryReferenceSemantic => {
    const wholePathReference = { ...reference };
    delete wholePathReference.valueType;
    return {
      ...wholePathReference,
      expectedGeometryKind: "line",
      role: "lineReference",
      target: reference.target ? wholePathTargetForEndpoint(reference.target) : null
    };
  };

  const deferredModuleExportTarget = (
    qualified: Extract<QualifiedModuleExportLookup, { kind: "deferred" }>,
    expectedGeometryKind: "point" | "line",
    expectedInterfaceType: ModuleGeometryInterfaceType,
    span: DslSpan,
    pointKey: string | null,
    exportedIdentity: ResolvedModuleGeometryExport["exportedIdentity"],
    stagePath?: readonly string[]
  ): Extract<ModuleGeometrySourceTarget, { kind: "deferredModuleExport" }> => ({
    kind: "deferredModuleExport",
    instanceStatementId: qualified.instance.statementId,
    instanceStatementIndex: qualified.instance.statementIndex,
    instanceName: qualified.instanceName,
    exportName: qualified.exportName,
    expectedGeometryKind,
    expectedInterfaceType,
    ...(pointKey ? { pointKey } : {}),
    ...(stagePath ? { stagePath } : {}),
    ...(exportedIdentity ? { exportedIdentity } : {}),
    referenceSpan: span,
    instanceSpan: qualified.instanceSpan,
    memberSpan: qualified.memberSpan
  });

  const localModuleExportDeclaration = (definition: DefinitionState | null | undefined, name: string) => {
    if (!definition) return undefined;
    const slot = boundExportTableFor(definition.statementIndex)?.slots.find(candidate => candidate.name === name && candidate.layerKeywordSpan === undefined && !candidate.geometryOperand&&!candidate.directParameter);
    return slot ? { statementIndex: slot.targetStatementIndex, statement: statements[slot.targetStatementIndex], slot } : undefined;
  };

  // A conditional public slot is an immutable value, not its backing drawable.
  // The slot identity and authored point identity deliberately differ.
  const conditionalPointType = { kind: "optional", valueType: { kind: "point" } } as const satisfies DslValueType;
  const conditionalPointDescriptor = (definition: DefinitionState, slot: ModuleSourceExportEntry): ResolvedModuleGeometryExport => {
    const id = conditionalPointExportValueId(slot);
    return {
      kind: "geometry", name: slot.name, ownerModuleDefinitionStatementId: definition.statementId,
      exportedStatementId: id, exportedStatementIndex: slot.blockStatementIndex, sourceOrder: slot.blockStatementIndex,
      sourceSlot: slot, category: null, interfaceType: "point", declaredValueType: conditionalPointType,
      backingTarget: {
        kind: "geometryValue", statementId: id, statementIndex: slot.blockStatementIndex,
        declaredInterfaceType: "point", backingTarget: null,
        ownerModuleDefinitionStatementId: definition.statementId, ownerModuleDefinitionStatementIndex: definition.statementIndex
      },
      ...(input.documentId ? { exportedIdentity: qualifySemanticIdentity(input.documentId, id) } : {})
    };
  };

  const qualifiedScalarExportFor = (
    qualified: Extract<QualifiedModuleExportLookup, { kind: "deferred" }>
  ): { kind: "scalar"; exportedStatementId: StatementIdentity; exportedStatementIndex: number; declaredType: ScalarType; exportedIdentity?: ResolvedModuleExport["exportedIdentity"] }
    | Pick<ResolvedModuleGeometryExport, "kind" | "exportedStatementId" | "exportedStatementIndex" | "category" | "interfaceType" | "exportedIdentity" | "declaredValueType">
    | { kind: "private"; exportedStatementIndex: number }
    | null => {
    const instance = instances.find((candidate) => candidate.statementId === qualified.instance.statementId);
    const receiver = qualified.instance.statement;
    const calleeHint = instance?.callee ?? (hasOperandExport && receiver.kind === "moduleInstance"
      ? resolveModuleCallee(qualified.instance.statementIndex, moduleOwnerIndexOf(statements, qualified.instance.statementIndex), receiver.moduleName).callee
      : undefined);
    const operand = calleeHint && (calleeHint.definition
      ? calleeHint.definition.exports.find(item => item.sourceSlot?.referenceOperand && item.name === qualified.exportName)
      : boundExportTableFor(calleeHint.definitionStatementIndex)?.operands.find(item => item.name === qualified.exportName));
    if (operand?.kind === "geometry"||operand?.kind==="scalar") return operand;
    const externalDefinition = instance?.callee?.definition;
    if (externalDefinition) {
      const exported = externalDefinition.exports.find((candidate) => candidate.name === qualified.exportName);
      if (exported?.kind === "scalar") {
        return {
          kind: "scalar",
          exportedStatementId: exported.exportedStatementId,
          exportedStatementIndex: exported.exportedStatementIndex,
          declaredType: exported.declaredType,
          ...(exported.sourceSlot && exported.exportedIdentity ? { exportedIdentity: exported.exportedIdentity } : {})
        };
      }
      return exported?.kind === "geometry"
        ? {
            kind: "geometry",
            exportedStatementId: exported.exportedStatementId,
            exportedStatementIndex: exported.exportedStatementIndex,
            category: exported.category,
            interfaceType: exported.interfaceType,
            ...(exported.declaredValueType ? { declaredValueType: exported.declaredValueType } : {}),
            // This identity belongs to the resolved export, not the caller's statement map.
            ...(exported.exportedIdentity ? { exportedIdentity: exported.exportedIdentity } : {})
          }
        : null;
    }
    const definition = instance?.callee && stateByIndex.get(instance.callee.definitionStatementIndex);
    const exported = localModuleExportDeclaration(definition, qualified.exportName);
    if (!exported) {
      const privateMember = definition?.bodyStatementIndexes
        .map((statementIndex) => ({ statementIndex, statement: statements[statementIndex] }))
        .find(({ statement }) => statement.kind !== "layerDeclaration" && statement.kind !== "modifierDefinition" &&
          isDirectModuleChild(statement, definition.statementIndex) && statement.name === qualified.exportName);
      return privateMember ? { kind: "private", exportedStatementIndex: privateMember.statementIndex } : null;
    }
    if (definition && exported.slot.conditionalPoint) return conditionalPointDescriptor(definition, exported.slot);
    if (exported.statement.kind === "typedDeclaration") {
      const declaredType = scalarTypeOfDslValueType(exported.statement.valueType);
      if (declaredType) {
        return {
          kind: "scalar",
          exportedStatementId: statementIdAt(stableStatementIdByIndex, exported.statementIndex),
          exportedStatementIndex: exported.statementIndex,
          declaredType
        };
      }
      const requiredGeometryType = dslRequiredValueTypeOf(exported.statement.valueType);
      const geometryType = isDslGeometryValueType(requiredGeometryType) ? requiredGeometryType.kind : null;
      if (geometryType) {
        return {
          kind: "geometry",
          exportedStatementId: statementIdAt(stableStatementIdByIndex, exported.statementIndex),
          exportedStatementIndex: exported.statementIndex,
          category: null,
          interfaceType: geometryType,
          declaredValueType: exported.statement.valueType ?? undefined
        };
      }
    }
    if (exported.statement.kind !== "element" || !isGeometryDeclarationCategory(exported.statement.category)) return null;
    return {
      kind: "geometry",
      exportedStatementId: statementIdAt(stableStatementIdByIndex, exported.statementIndex),
      exportedStatementIndex: exported.statementIndex,
      category: exported.statement.category,
      interfaceType: moduleGeometryInterfaceTypeOfElement(exported.statement) ?? (exported.statement.category === "point" ? "point" : "path")
    };
  };

  const qualifiedCollectionExportFor = (
    qualified: Extract<QualifiedModuleExportLookup, { kind: "deferred" }>
  ): { kind: "collection"; exportedStatementId: StatementIdentity; exportedStatementIndex: number; valueType: import("./dslValueTypes").DslArrayValueType; declaredValueType?: DslValueType; exportedIdentity?: ResolvedModuleExport["exportedIdentity"] }
    | { kind: "private"; exportedStatementIndex: number }
    | null => {
    const instance = instances.find((candidate) => candidate.statementId === qualified.instance.statementId);
    const externalDefinition = instance?.callee?.definition;
    if (externalDefinition) {
      const exported = externalDefinition.exports.find((candidate) => candidate.name === qualified.exportName);
      return exported?.kind === "collection"
        ? {
            kind: "collection",
            exportedStatementId: exported.exportedStatementId,
            exportedStatementIndex: exported.exportedStatementIndex,
            valueType: exported.valueType,
            ...(exported.sourceSlot && exported.exportedIdentity ? { exportedIdentity: exported.exportedIdentity } : {}),
            ...(exported.declaredValueType ? { declaredValueType: exported.declaredValueType } : {})
          }
        : null;
    }
    const definition = instance?.callee && stateByIndex.get(instance.callee.definitionStatementIndex);
    const direct=definition&&boundExportTableFor(definition.statementIndex)?.operands.find(candidate=>candidate.name===qualified.exportName);
    if(direct?.kind==="collection")return direct;
    const named = localModuleExportDeclaration(definition, qualified.exportName);
    if (!named) {
      const privateMember = definition?.bodyStatementIndexes.find(statementIndex => {
        const statement = statements[statementIndex];
        return isDirectModuleChild(statement, definition.statementIndex) &&
          statement.kind === "typedDeclaration" && statement.name === qualified.exportName;
      });
      return privateMember === undefined ? null : { kind: "private", exportedStatementIndex: privateMember };
    }
    if (named.statement.kind !== "typedDeclaration") return null;
    if (!isDslArrayValueType(dslRequiredValueTypeOf(named.statement.valueType))) return null;
    const value = collectionValueSemanticForStatement(sourceNamespace.geometryArraySemanticAnalysis!, named.statementIndex);
    return value
      ? {
          kind: "collection",
          exportedStatementId: value.statementId,
          exportedStatementIndex: named.statementIndex,
          ...(isDslOptionalValueType(named.statement.valueType) ? { declaredValueType: named.statement.valueType } : {}),
          valueType: "valueType" in value ? value.valueType : { kind: "array" as const, elementType: { kind: value.type.elementType as "point" | "line" | "path" } }
        }
      : null;
  };

  function recordDefinitionFor(typeIdentity: RecordTypeIdentity | null) {
    return typeIdentity ? recordAnalysis?.definitionsByStatementId.get(typeIdentity) ?? null : null;
  }

  function recordSourceLookup(
    statementIndex: number,
    ownerIndex: number | null,
    base: string,
    span: DslSpan,
    authoredExport?: Extract<QualifiedModuleExportLookup, { kind: "deferred" }>,
    directNumericIterationField?: string,
    directOptionalIterationField = false
  ): RecordSourceLookup {
    if (!recordAnalysis) return { kind: "notRecord" };
    const matchBinding = [...activeRecordMatchBindings].reverse().find(binding => binding.name === base);
    if (matchBinding) return { ...matchBinding.source, target: {
      ...matchBinding.source.target, sourceLocalMatchBinderId: matchBinding.binderId
    } };
    if (activeRecordValueBinder) {
      const binderPath = parseDslReferenceToken(base);
      if (!binderPath.absolute && binderPath.segments.length === 1 && binderPath.segments[0] === activeRecordValueBinder.name) {
        const definition = recordDefinitionFor(activeRecordValueBinder.typeIdentity);
        return definition
          ? {
              kind: "record",
              target: activeRecordValueBinder,
              typeIdentity: activeRecordValueBinder.typeIdentity,
              definition
            }
          : { kind: "blocked", resolution: "invalid" };
      }
    }
    const path = parseDslReferenceToken(base);
    const qualified = authoredExport ?? (path.segments.length > 1 &&
      ordinaryAbsoluteGroupDeclaration(statementIndex, ownerIndex, path)?.kind !== "recordValue"
      ? resolveQualifiedModuleExport(statementIndex, ownerIndex, base, span)
      : null);
    if (qualified?.kind === "deferred") {
      const exported = qualifiedRecordExportFor(qualified);
      if (exported?.kind === "record") {
        return {
          kind: "record",
          target: {
            kind: "deferredModuleRecordExport",
            instanceStatementId: qualified.instance.statementId,
            instanceStatementIndex: qualified.instance.statementIndex,
            instanceName: qualified.instanceName,
            exportName: qualified.exportName,
            exportedStatementId: exported.exportedStatementId,
            exportedStatementIndex: exported.exportedStatementIndex,
            ...(exported.documentId ? { exportedIdentity: qualifySemanticIdentity(exported.documentId, exported.exportedStatementId) } : {}),
            typeIdentity: exported.typeIdentity,
            referenceSpan: span,
            instanceSpan: qualified.instanceSpan,
            memberSpan: qualified.memberSpan
          },
          typeIdentity: exported.typeIdentity,
          valueType: exported.valueType,
          definition: exported.definition,
          ...(exported.documentId ? { documentId: exported.documentId } : {})
        };
      }
      return { kind: "notRecord" };
    }
    if (qualified) return { kind: "notRecord" };

    const lookup = path.segments.length > 1 || (ownerIndex === null && path.absolute)
      ? ownerIndex === null
        ? qualifiedSourceDeclarationResolution(sourceNamespace, statementIndex, path) ?? sourceDeclarationResolution(sourceNamespace, statementIndex, base)
        : resolveModuleLexicalPath(statementIndex, ownerIndex, path)
      : resolveModuleLexicalDeclaration(statementIndex, ownerIndex, base);
    if (lookup.kind === "parameter") {
      const typeIdentity = lookup.parameter.parameter.recordTypeIdentity;
      if (!typeIdentity) return { kind: "notRecord" };
      const definition = recordDefinitionFor(typeIdentity);
      return definition
        ? {
            kind: "record",
            target: {
              kind: "recordParameter",
              definitionStatementId: lookup.definition.statementId,
              parameterIndex: lookup.parameter.index,
              typeIdentity
            },
            typeIdentity,
            valueType: lookup.parameter.parameter.valueType ?? undefined,
            definition
          }
        : { kind: "blocked", resolution: "invalid" };
    }
    if (lookup.kind === "iteration") {
      let iterationType = lookup.valueType;
      if (!iterationType && directNumericIterationField && ownerIndex !== null) {
        const loop = statements[lookup.statementIndex];
        const consumer = statements[statementIndex];
        const source = loop?.kind === "element" && loop.type === "forGroup" && loop.forSource
          ? parseDslSourceReference(loop.forSource) : null;
        if (loop?.enclosing?.statementIndex === ownerIndex && consumer?.enclosing?.statementIndex === lookup.statementIndex &&
            source?.kind === "valid" && !source.reference.path.absolute && source.reference.path.segments.length === 1 &&
            source.reference.occurrenceIndex === null && source.reference.property === null) {
          const parameter = resolveModuleLexicalPath(lookup.statementIndex, ownerIndex, source.reference.path);
          const collection = parameter.kind === "parameter" && parameter.definition.statementIndex === ownerIndex
            ? parameter.parameter.parameter.valueType : null;
          const element = collection?.kind === "array" ? collection.elementType : null;
          const member = directOptionalIterationField && isDslOptionalValueType(element) ? element.valueType : element;
          if (member?.kind === "record" && directOptionalIterationField === isDslOptionalValueType(element)) {
            const named = member.identity ? null : resolveSourceLexicalPath(sourceNamespace, lookup.statementIndex, parseDslReferenceToken(member.name));
            const nominal = recordDefinitionFor(member.identity ?? null) ??
              (named?.kind === "resolved" && named.declaration.kind === "recordDefinition"
                ? recordAnalysis.definitionsByStatementIndex.get(named.declaration.statementIndex) : undefined);
            if (nominal?.fields.some(field => field.name === directNumericIterationField && field.type.kind === "number")) {
              const nominalType = { ...member, identity: nominal.statementId };
              iterationType = directOptionalIterationField ? { kind: "optional", valueType: nominalType } : nominalType;
            }
          }
        }
      }
      const valueType = dslRequiredValueTypeOf(iterationType);
      if (!isDslRecordValueType(valueType)) return { kind: "notRecord" };
      const typeLookup = valueType.identity ? null : resolveSourceLexicalPath(sourceNamespace, statementIndex, parseDslReferenceToken(valueType.name));
      const definition = recordDefinitionFor(valueType.identity ?? null) ?? (typeLookup?.kind === "resolved" && typeLookup.declaration.kind === "recordDefinition"
        ? recordAnalysis?.definitionsByStatementIndex.get(typeLookup.declaration.statementIndex) : undefined);
      return definition
        ? {
            kind: "record",
            target: {
              kind: "recordValueForBinder",
              binderId: `binding:iteration:${lookup.statementId}`,
              statementId: lookup.statementId,
              statementIndex: lookup.statementIndex,
              name: lookup.name,
              typeIdentity: definition.statementId
            },
            typeIdentity: definition.statementId,
            valueType: iterationType,
            definition
          }
        : { kind: "blocked", resolution: "invalid" };
    }
    if (lookup.kind === "resolved" && lookup.declaration.kind === "recordValue") {
      const value = recordAnalysis.valuesByStatementId.get(lookup.declaration.statementId);
      const definition = recordDefinitionFor(value?.typeIdentity ?? null);
      if (!value?.typeIdentity || !definition) return { kind: "blocked", resolution: "invalid" };
      const declarationOwner = moduleOwnerIndexOf(statements, lookup.declaration.statementIndex);
      if (ownerIndex !== null && declarationOwner !== ownerIndex) {
        return {
          kind: "blocked",
          resolution: "outerCapture",
          diagnostic: issue(
            "module-outer-capture",
            span,
            `module body から outer record「${base}」を暗黙 capture できません。`,
            {
              relatedSources: relatedForDeclaration(lookup.declaration),
              presentation: { key: "diagnostic.module-outer-capture", parameters: { name: base } }
            }
          )
        };
      }
      return {
        kind: "record",
        target: {
          kind: "recordValue",
          statementId: value.statementId,
          statementIndex: value.statementIndex,
          typeIdentity: value.typeIdentity,
          ...((value.valueExpression?.kind === "coalesce" || value.valueExpression?.kind === "match" && value.valueExpression.optionalRecordMatch) ? { valueExpressionKind: value.valueExpression.kind } : {})
        },
        typeIdentity: value.typeIdentity,
        valueType: value.declaredValueType,
        definition
      };
    }
    if (lookup.kind === "forward" && lookup.declarations.some((declaration) => declaration.kind === "recordValue")) {
      return {
        kind: "blocked",
        resolution: "forward",
        diagnostic: issue("module-record-forward-reference", span, `record 値「${base}」はこの位置より後で宣言されています。`, { relatedSources: relatedForLookup(lookup), presentation: { key: "diagnostic.module-record-forward-reference", parameters: { name: base } } })
      };
    }
    if (lookup.kind === "ambiguous" && lookup.declarations.some((declaration) => declaration.kind === "recordValue")) {
      return {
        kind: "blocked",
        resolution: "ambiguous",
        diagnostic: issue("module-record-ambiguous-reference", span, `record 値「${base}」を一意に解決できません。`, { relatedSources: relatedForLookup(lookup), presentation: { key: "diagnostic.module-record-ambiguous-reference", parameters: { name: base } } })
      };
    }
    if (lookup.kind === "invalidTraversal" && lookup.declaration.kind === "recordValue") {
      return {
        kind: "blocked",
        resolution: "invalid",
        diagnostic: issue("module-record-invalid-reference", span, `record 値「${lookup.declaration.name}」は namespace ではありません。`, { relatedSources: relatedForLookup(lookup), presentation: { key: "diagnostic.module-record-invalid-reference", parameters: { name: lookup.declaration.name } } })
      };
    }
    return { kind: "notRecord" };
  }

  const recordMemberDefinitionFor = (record: Extract<RecordSourceLookup, { kind: "record" }>) =>
    (identity: RecordTypeIdentity) => record.documentId
      ? input.externalRecordDefinitionResolver?.(record.documentId, identity)
      : recordDefinitionFor(identity);

  const recordMemberFor = (record: Extract<RecordSourceLookup, { kind: "record" }>, property: string, allowOptionalTraversal = false) =>
    resolveRecordMember(record.definition, recordMemberDefinitionFor(record), property, allowOptionalTraversal);

  const recordFieldTargetFor = (
    record: Extract<RecordSourceLookup, { kind: "record" }>,
    reference: ModuleGeometryPropertyReferenceInput,
    allowOptionalTraversal = reference.allowOptionalTraversal ?? false
  ): ModuleRecordFieldSourceTarget | null =>
    resolveRecordSourceFieldTarget(record, recordMemberDefinitionFor(record), reference, allowOptionalTraversal);

  function qualifiedRecordExportFor(
    qualified: Extract<QualifiedModuleExportLookup, { kind: "deferred" }>
  ): { kind: "record"; exportedStatementId: StatementIdentity; exportedStatementIndex: number; typeIdentity: RecordTypeIdentity; definition: RecordDefinitionSemantic; valueType?: DslValueType; documentId?: import("../document/multiDocumentPrimitives").DocumentId }
    | { kind: "other" }
    | null {
    const instance = instances.find((candidate) => candidate.statementId === qualified.instance.statementId);
    const externalDefinition = instance?.callee?.definition;
    if (externalDefinition) {
      const exported = externalDefinition.exports.find((candidate) => candidate.name === qualified.exportName);
      return exported?.kind === "record"
        ? {
            kind: "record",
            exportedStatementId: exported.exportedStatementId,
            exportedStatementIndex: exported.exportedStatementIndex,
            typeIdentity: exported.typeIdentity,
            definition: exported.definition,
            valueType: exported.valueType,
            documentId: externalDefinition.documentId
          }
        : exported ? { kind: "other" } : null;
    }
    const definition = instance?.callee && stateByIndex.get(instance.callee.definitionStatementIndex);
    const direct=definition&&boundExportTableFor(definition.statementIndex)?.operands.find(candidate=>candidate.name===qualified.exportName);
    if(direct?.kind==="record")return direct;
    const named = localModuleExportDeclaration(definition, qualified.exportName);
    const value = named && recordAnalysis?.valuesByStatementIndex.get(named.statementIndex);
    if (!value?.typeIdentity) return named ? { kind: "other" } : null;
    const recordDefinition = recordDefinitionFor(value.typeIdentity);
    const exportedStatement = statements[value.statementIndex];
    return recordDefinition && exportedStatement
      ? {
          kind: "record",
          exportedStatementId: value.statementId,
          exportedStatementIndex: value.statementIndex,
          typeIdentity: value.typeIdentity,
          valueType: value.declaredValueType,
          definition: recordDefinition
        }
      : { kind: "other" };
  }

  const qualifiedDiagnostic = (
    statementIndex: number,
    span: DslSpan,
    qualified: Exclude<QualifiedModuleExportLookup, { kind: "deferred" }>,
    expected: ModuleGeometryInterfaceType | null
  ) => {
    const code = qualified.kind === "forward"
      ? "module-forward-instance-reference"
      : qualified.kind === "ambiguous"
        ? "module-ambiguous-instance-reference"
        : qualified.kind === "wrongKind"
          ? "module-geometry-type-mismatch"
          : qualified.kind === "outerCapture"
            ? "module-outer-capture"
            : "module-undefined-instance-reference";
    const message = qualified.kind === "forward"
      ? `module instance「${qualified.instanceName}」はこの位置より後で宣言されています。`
      : qualified.kind === "ambiguous"
        ? `module instance「${qualified.instanceName}」を一意に解決できません。`
        : qualified.kind === "wrongKind"
          ? `「${qualified.instanceName}」はmodule instanceではありません${expected ? `(期待: ${expected})` : ""}。`
          : qualified.kind === "outerCapture"
            ? `module body から outer module instance「${qualified.instanceName}」を暗黙 capture できません。`
            : `未定義のmodule instance「${qualified.instanceName}」を参照しています。`;
    addLocal(statementIndex, issue(code, qualified.memberSpan, message, {
      relatedSources: qualified.relatedSources,
      presentation: code === "module-geometry-type-mismatch"
        ? { key: "diagnostic.module-geometry-type-mismatch", parameters: { target: qualified.instanceName } }
        : { key: `diagnostic.${code}`, parameters: { name: qualified.instanceName } }
    }));
  };

  const coordinateScalar = (
    statementIndex: number,
    ownerIndex: number | null,
    source: string,
    component: "x" | "y",
    span: DslSpan,
    options: {
      scalarResolver?: (reference: { name: string; span: DslSpan }) => ModuleScalarReferenceResolution;
      bareScalarResolver?: (reference: { name: string; span: DslSpan }) => ModuleScalarReferenceResolution | null;
      geometryPropertyResolver?: (reference: ModuleGeometryPropertyReferenceInput) => ModuleGeometryPropertyReferenceResolution;
    }
  ): ModuleScalarExpressionSemantic | null => {
    const componentSpan = coordinateComponent(source, span, component);
    if (!componentSpan) return null;
    const statement = statements[statementIndex];
    const constructionNumber = statement?.kind === "element" &&
      ["point", "line", "path", "curve", "arc"].includes(statement.category);
    return analyzeExpression(
      statementIndex,
      ownerIndex,
      source.slice(componentSpan.start, componentSpan.end),
      componentSpan,
      { kind: "number" },
      options.scalarResolver ?? ((reference) => resolveSourceScalar(statementIndex, ownerIndex, reference.name, ownerIndex, reference.span)),
      options.bareScalarResolver,
      options.geometryPropertyResolver,
      constructionNumber ? reference => resolveGeometry(statementIndex, ownerIndex,
        reference.name,
        reference.span, reference.expectedGeometryType,
        { expectedInterfaceType: reference.expectedGeometryType, scalarMatchBinders: reference.scalarMatchBinders,
          role: reference.expectedGeometryType === "point" ? "pointReference" : "lineReference" }) : undefined
    );
  };

  // Scoped aliases reuse the resolved record owner; only the selected arm
  // sees its required type and collection-backed field projection.
  const activeRecordMatchBindings: { name: string; binderId: string; source: Extract<RecordSourceLookup, { kind: "record" }> }[] = [];
  let activeRangeGeometryBinderName: string | null = null;
  const isRangeGeometryBinderPath = (path: ReturnType<typeof parseDslReferenceToken>) =>
    activeRangeGeometryBinderName !== null && !path.absolute && path.segments[0] === activeRangeGeometryBinderName;
  let activeGeometryValueBinder: Extract<ModuleGeometrySourceTarget, { kind: "geometryValueForBinder" }> | null = null;
  const geometryBinderForPath = (statementIndex: number, path: ReturnType<typeof parseDslReferenceToken>) => {
    if (path.absolute || path.segments.length !== 1) return null;
    const local = geometryMatchBindingForPath(statementIndex, path.segments[0]!);
    return local ? local.geometry ?? null
      : activeGeometryValueBinder?.name === path.segments[0] ? activeGeometryValueBinder : null;
  };
  let activeRecordValueBinder: Extract<ModuleRecordSourceTarget, { kind: "recordValueForBinder" }> | null = null;
  const constructionInputResolutionStack = new Set<string>();
  const indexedForGroupCandidates = (statementIndex: number, lookupIndex: number, ownerIndex: number | null, name: string, span: DslSpan) => {
    const { declarations, hiddenExample } = indexedForGroupTemplateDeclarationsAt(sourceNamespace, statements, lookupIndex, name, ownerIndex);
    if (!declarations.length && hiddenExample) {
      addLocal(statementIndex, issue(EXAMPLE_OCCURRENCE_INACCESSIBLE, span, `example の generated geometry「${name}」は外側から参照できません。`, {
        presentation: { key: `diagnostic.${EXAMPLE_OCCURRENCE_INACCESSIBLE}`, parameters: { name } }
      }));
    }
    return declarations;
  };
  // All authored geometry and Record ordinals use the same typed scalar, property and
  // builtin-argument resolver. The property and measurement grammar paths
  // supply the scope of their consumer, never a separate reference scan.
  const analyzeAuthoredOrdinal = (
    statementIndex: number,
    ownerIndex: number | null,
    raw: string,
    indexSpan: DslSpan,
    options: {
      scalarResolver?: (reference: { name: string; span: DslSpan }) => ModuleScalarReferenceResolution;
      bareScalarResolver?: (reference: { name: string; span: DslSpan }) => ModuleScalarReferenceResolution | null;
      geometryPropertyResolver?: (reference: ModuleGeometryPropertyReferenceInput) => ModuleGeometryPropertyReferenceResolution;
    } = {}
  ) => analyzeExpression(
    statementIndex, ownerIndex, raw, indexSpan, { kind: "number" },
    options.scalarResolver ?? (reference => resolveIndexedScalar(statementIndex, ownerIndex, [], reference)),
    options.bareScalarResolver,
    options.geometryPropertyResolver ?? (reference => resolveGeometryProperty(statementIndex, ownerIndex, reference)),
    reference => resolveGeometry(statementIndex, ownerIndex, reference.name, reference.span, reference.expectedGeometryType, {
      expectedInterfaceType: reference.expectedGeometryType,
      scalarMatchBinders: reference.scalarMatchBinders,
      scalarResolver: options.scalarResolver,
      bareScalarResolver: options.bareScalarResolver,
      geometryPropertyResolver: options.geometryPropertyResolver,
      role: reference.expectedGeometryType === "point" ? "pointReference" : "lineReference"
    })
  );
  /** A typed immutable geometry declaration has an authoritative
   * identity and declared interface before its initializer is analyzed.
   * Both reference and property resolution use the same source target.
   * When the exact backing alias has not yet been registered, retain the
   * declaration's own immutable occurrence; never memoize an ineligible
   * public slot just because its body analysis runs later. */
  const geometryValueSourceForDeclaration = (
    declaration: SourceLexicalDeclaration,
    useStatementIndex: number,
    pointKey?: string
  ): Extract<ModuleGeometrySourceTarget, { kind: "geometryValue" }> | null => {
    if (declaration.statement.kind !== "typedDeclaration") return null;
    const declared = dslRequiredValueTypeOf(declaration.statement.valueType);
    if (!declared || !isDslGeometryValueType(declared)) return null;
    const value = geometryValuesByStatementIndex.get(declaration.statementIndex);
    const declarationOwner = moduleOwnerIndexOf(statements, declaration.statementIndex);
    const statementId = statementIdAt(stableStatementIdByIndex, declaration.statementIndex);
    return {
      kind: "geometryValue",
      statementId,
      statementIndex: declaration.statementIndex,
      declaredInterfaceType: declared.kind,
      ...(pointKey && value?.directRequiredRecordPathAlias &&
        sourceModuleBodyGeometryScope(sourceNamespace, useStatementIndex)?.staticUse
        ? { directRequiredRecordPathAlias: true }
        : {}),
      backingTarget: value?.backingTarget ?? null,
      ownerModuleDefinitionStatementId: value
        ? value.ownerModuleDefinitionStatementId
        : declarationOwner === null ? null : statementIdAt(stableStatementIdByIndex, declarationOwner),
      ownerModuleDefinitionStatementIndex: value ? value.ownerModuleDefinitionStatementIndex : declarationOwner,
      ...(pointKey ? { pointKey } : {}),
      ...(input.documentId ? { identity: qualifySemanticIdentity(input.documentId, statementId) } : {})
    };
  };
  const resolveGeometry = (
    statementIndex: number,
    ownerIndex: number | null,
    rawValue: string,
    span: DslSpan,
    expected: ModuleGeometryInterfaceType,
    options: {
      expectedInterfaceType?: ModuleGeometryInterfaceType;
      scalarMatchBinders?: readonly CollectionControlFlowBinding[];
      allowCoordinate?: boolean;
      role?: ModuleGeometryReferenceRole;
      scalarResolver?: (reference: { name: string; span: DslSpan }) => ModuleScalarReferenceResolution;
      bareScalarResolver?: (reference: { name: string; span: DslSpan }) => ModuleScalarReferenceResolution | null;
      geometryPropertyResolver?: (reference: ModuleGeometryPropertyReferenceInput) => ModuleGeometryPropertyReferenceResolution;
      typeMismatchRelatedSources?: readonly DiagnosticRelatedSource[];
      expectedValueType?: DslValueType;
      requireOptional?: boolean;
      allowPointOffset?: boolean | "segmentEndpoint";
      captureProvenInterface?: true;
      requirePresentTypedSource?: true;
    } = {}
  ): ModuleGeometryReferenceSemantic => {
    if (options.scalarMatchBinders?.length) {
      const localBindings = options.scalarMatchBinders;
      const priorScalar = options.scalarResolver;
      const priorGeometryProperty = options.geometryPropertyResolver;
      options = {
        ...options,
        scalarResolver: candidate => collectionControlFlowBindingFor(statementIndex, localBindings, candidate) ??
          priorScalar?.(candidate) ?? resolveIndexedScalar(statementIndex, ownerIndex, [], candidate),
        geometryPropertyResolver: candidate => (priorGeometryProperty ?? (reference =>
          resolveGeometryProperty(statementIndex, ownerIndex, reference)))({
          ...candidate, scalarMatchBinders: [...localBindings, ...(candidate.scalarMatchBinders ?? [])]
        })
      };
    }
    const analyzeGeometryIndex = (raw: string, indexSpan: DslSpan) =>
      analyzeAuthoredOrdinal(statementIndex, ownerIndex, raw, indexSpan, options);
    const lookupIndex = extractOperandLookupIndex(statements, statementIndex);
    const statement = statements[statementIndex];
    const requiresTypedPresentEndpoint = options.requirePresentTypedSource === true ||
      (expected === "point" && statement?.kind === "element" && statement.extractPart?.declaration === "extract");
    if (
      expected === "line" &&
      options.role === "lineReferenceList" &&
      statement?.kind === "element" &&
      statement.type === "symmetricCopyLine"
    ) {
      if (rejectRetiredMirrorCopySelector(statementIndex, rawValue, span)) return geometryReference(rawValue, span, "line", null, "invalid", null, "lineReferenceList", span);
      const collection = collectionReferenceSemantic(statementIndex, ownerIndex, rawValue, span, {
        kind: "array", elementType: { kind: "path" }
      });
      if (collection) return geometryReference(rawValue, span, "line", null, "resolved", null, "lineReferenceList", span, collection.valueType);
    }
    const trimmed = rawValue.trim();
    const logicalSource = input.logicalTextByStatementIndex?.get(statementIndex);
    const trimmedStart = logicalSource
      ? logicalSource.indexOf(trimmed, Math.max(0, span.start))
      : -1;
    const semanticSpan = trimmedStart >= 0
      ? { start: trimmedStart, end: trimmedStart + trimmed.length }
      : span;
    const expectedDiagnosticType = options.expectedInterfaceType ?? expected;
    const role = options.role ?? (expected === "point" ? "pointReference" : "lineReference");
    const expectedRelatedSources = options.typeMismatchRelatedSources ?? [];
    let referenceNameSpan: DslSpan | null = null;
    const semantic = (
      target: ModuleGeometrySourceTarget | null,
      resolution: ModuleGeometryReferenceSemantic["resolution"],
      coordinate: ModuleGeometryReferenceSemantic["coordinate"] = null,
      referenceRole: ModuleGeometryReferenceRole = role,
      valueType?: DslValueType
    ) => geometryReference(rawValue, semanticSpan, expected === "point" ? "point" : "line", target, resolution, coordinate, referenceRole, referenceNameSpan, valueType);
    const rejectOptionalSource = (at: DslSpan, name: string) => {
      addLocal(statementIndex, issue("module-optional-value-required", at,
        `optional value「${name}」は明示的に解決してから参照してください。`, {
          presentation: { key: "diagnostic.module-optional-value-required", parameters: { name, target: name } }
        }));
      return semantic(null, "invalid");
    };
    if (!trimmed) return semantic(null, "undefined");
    if(input.stagedRootScalarReferenceRoles){
      const loopSource=logicalSource??(`${" ".repeat(semanticSpan.start)}${trimmed}`);
      const ast=parseScalarExpression(loopSource,semanticSpan,{rolePostfix:true}).ast;
      const access=ast?.kind==="referenceAccess"?projectAuthoredLoopMember(ast):null;
      const receiverPath=access?parseDslReferenceToken(access.receiver.name):null;
      const shadowed=receiverPath&&!receiverPath.absolute&&(
        !!geometryMatchBindingForPath(statementIndex,access!.receiver.name)||
        options.scalarMatchBinders?.some(binding=>binding.name===receiverPath.segments[0])||
        isRangeGeometryBinderPath(receiverPath)||activeGeometryValueBinder?.name===receiverPath.segments[0]||
        activeRecordValueBinder?.name===receiverPath.segments[0]);
      const source=access&&!shadowed&&resolveLoopMemberSourceTarget(sourceNamespace,statements,stableStatementIdByIndex,statementIndex,access);
      if(source){
        const required=dslRequiredValueTypeOf(source.projectedType);
        const optional=isDslOptionalValueType(source.projectedType);
        const expectedInterface=options.expectedInterfaceType??expected;
        if(!isDslGeometryValueType(required)||!isModuleGeometryInterfaceAssignable(required.kind,expectedInterface)||
          (options.requireOptional===true&&!optional)||
          (optional&&!options.requireOptional&&!isDslOptionalValueType(options.expectedValueType))){
          addLocal(statementIndex,issue("module-geometry-type-mismatch",semanticSpan,"ループ変数の型が図形の要求型と一致しません。"));
          return semantic(null,"invalid");
        }
        const ordinal=source.access.ordinal;
        const index=ordinal?analyzeGeometryIndex(loopSource.slice(ordinal.span.start,ordinal.span.end),ordinal.span):null;
        if(ordinal&&index?.type?.kind!=="number")return semantic(null,"invalid");
        referenceNameSpan=source.access.receiver.nameSpan;
        const inlineValueId=!optional&&(statement?.kind==="element"||statement?.kind==="moduleInstance")
          ?`${statementIdAt(stableStatementIdByIndex,statementIndex)}:inline-loop-member:${semanticSpan.start}:${semanticSpan.end}`:undefined;
        const target:Extract<ModuleGeometrySourceTarget,{kind:"loopMemberGeometry"}>={kind:"loopMemberGeometry",source,index,geometryKind:required.kind==="point"?"point":"line",
          interfaceType:required.kind,...(inlineValueId?{inlineValueId}:{})};
        const reference=semantic(target,"resolved",null,role,source.projectedType);
        if(inlineValueId&&!inlineGeometryOperandValues.has(inlineValueId)){
          inlineGeometryOperandValues.set(inlineValueId,{
            statementId:inlineValueId,statementIndex,name:"(selected loop member)",inlineLoopMemberOperand:true,
            declaredInterfaceType:required.kind,declaredValueType:source.projectedType,exported:false,initializer:null,construction:null,
            ownerModuleDefinitionStatementIndex:ownerIndex,ownerModuleDefinitionStatementId:ownerIndex===null?null:statementIdAt(stableStatementIdByIndex,ownerIndex),
            valueExpression:{kind:"reference",span:semanticSpan,reference,valueType:source.projectedType},backingTarget:null
          });
        }
        return reference;
      }
    }
    const localOperand = parseDslAuthoredGeometryOperandReference(trimmed);
    const parsedLocalOperand = parseDslSourceReference(trimmed);
    const localOperandPath = localOperand?.pathText ?? (parsedLocalOperand.kind === "valid" ? parsedLocalOperand.reference.pathText : undefined);
    const localHead=localOperandPath?parseDslReferenceToken(localOperandPath):null;
    const innerScalar=localHead&&!localHead.absolute&&[...(options.scalarMatchBinders??[])].reverse().find(binding=>binding.name===localHead.segments[0])?.type;
    if (localOperandPath && (innerScalar || geometryMatchScalarBindingForPath(statementIndex, localOperandPath))) {
      addLocal(statementIndex, issue("module-geometry-type-mismatch", semanticSpan,
        "match の数値・文字列・真偽値の局所束縛を図形として参照できません。"));
      return semantic(null, "invalid");
    }
    // An opted-in segment endpoint can be an expression beginning with
    // module::. Resolve the bare-reference rules on its operand, not the pair.
    const segmentPointOffset = options.allowPointOffset === "segmentEndpoint" && expectedDiagnosticType === "point"
      ? inlinePointOffsetFor(statementIndex, ownerIndex, trimmed, semanticSpan)
      : null;
    if (!segmentPointOffset && trimmed.startsWith("module::")) {
      const prefix={start:semanticSpan.start,end:semanticSpan.start+"module::".length};
      addLocal(statementIndex,issue("namespace-module-root-retired",prefix,"module:: は廃止されました。定義ルートの :: を使用してください。"));
      return semantic(null,"invalid");
    }
    if (segmentPointOffset || (options.allowPointOffset === true && expectedDiagnosticType === "point")) {
      const value = segmentPointOffset ?? inlinePointOffsetFor(statementIndex, ownerIndex, trimmed, semanticSpan);
      if (value) {
        return semantic({
          kind: "geometryValue",
          statementId: value.statementId,
          statementIndex,
          declaredInterfaceType: "point",
          backingTarget: null,
          ownerModuleDefinitionStatementIndex: ownerIndex,
          ownerModuleDefinitionStatementId: value.ownerModuleDefinitionStatementId
        }, "resolved", null, role, { kind: "point" });
      }
    }
    if (trimmed === "none") {
      const expectedRequiredValueType = dslRequiredValueTypeOf(options.expectedValueType);
      if (
        isDslOptionalValueType(options.expectedValueType) &&
        isDslGeometryValueType(expectedRequiredValueType) &&
        isModuleGeometryInterfaceAssignable(expectedRequiredValueType.kind, options.expectedInterfaceType ?? expected)
      ) {
        return semantic(null, "resolved", null, role, options.expectedValueType);
      }
      addLocal(statementIndex, issue(
        "optional-value-required",
        semanticSpan,
        "none は expected optional geometry value type がある場合にのみ使用できます。",
        { presentation: { key: "diagnostic.optional-value-required" } }
      ));
      return semantic(null, "invalid");
    }
    if (activeRangeGeometryBinderName) {
      const parsed = parseDslSourceReference(trimmed);
      if (parsed.kind === "valid" && isRangeGeometryBinderPath(parseDslReferenceToken(parsed.reference.pathText))) {
        addLocal(statementIndex, issue("module-geometry-type-mismatch", semanticSpan,
          `数値 range の binder「${activeRangeGeometryBinderName}」は図形として使用できません。`, {
            presentation: { key: "diagnostic.module-geometry-type-mismatch", parameters: { target: activeRangeGeometryBinderName } }
          }));
        return semantic(null, "invalid");
      }
    }
    {
      const binderPath = parseDslSourceReference(trimmed);
      const parsedBinderPath = localOperand ? parseDslReferenceToken(localOperand.pathText) : binderPath.kind === "valid" && !binderPath.reference.property
        ? parseDslReferenceToken(binderPath.reference.pathText) : null;
      const expectedBinderType = options.expectedInterfaceType ?? expected;
      const localGeometryBinder = parsedBinderPath ? geometryBinderForPath(statementIndex, parsedBinderPath) : null;
      if (localGeometryBinder) {
        const property = localOperand?.property;
        const endpoint = localGeometryBinder.sourceElementType !== "point" && (property === "start" || property === "end") ? property : undefined;
        const selectedType = endpoint ? "point" : localGeometryBinder.sourceElementType;
        referenceNameSpan = localOperand ? {start:semanticSpan.start+localOperand.pathRange.start,end:semanticSpan.start+localOperand.pathRange.end} : semanticSpan;
        if (options.requireOptional || (property && !endpoint) || !isModuleGeometryInterfaceAssignable(selectedType, expectedBinderType)) {
          addLocal(statementIndex, issue("module-geometry-type-mismatch", semanticSpan, `geometry value-for binder「${localGeometryBinder.name}」の型が一致しません。`, {
            presentation: { key: "diagnostic.module-geometry-type-mismatch", parameters: { target: localGeometryBinder.name } }
          }));
          return semantic(null, "invalid");
        }
        return semantic(endpoint?{...localGeometryBinder,pointKey:endpoint}:localGeometryBinder, "resolved", null, endpoint ? "derivedPoint" : role, { kind: selectedType });
      }
    }
    // A field of a selected nominal Record is not a geometry collection
    // member. Resolve it through the same typed field receiver used for
    // scalar reads, before the geometry-array fallthrough consumes C[index].
    if(input.stagedRootScalarReferenceRoles&&logicalSource&&trimmed.includes(".")){
      const parsed=parseScalarExpression(logicalSource,semanticSpan,{rolePostfix:true});
      const access=parsed.ast?.kind==="referenceAccess"?parsed.ast:null;
      const last=access?.postfix.at(-1);
      const derived=last?.kind==="geometry"&&!last.optional&&isKnownDerivedPointKey(last.name)?last:null;
      const receiver=access&&derived?{...access,postfix:access.postfix.slice(0,-1),span:{start:access.span.start,end:derived.markerRange.start}}:access;
      const indexedMember=receiver&&projectAuthoredPublicRecordCollectionField(receiver);
      const member=receiver&&(indexedMember?.field??projectAuthoredOrdinaryMember(receiver));
      if(member&&(member.occurrenceIndex||derived)){
        const exported=indexedMember&&receiver?.receiver.kind==="reference"
          ? resolveAuthoredInstanceExport(lookupIndex,ownerIndex,receiver.receiver,indexedMember.member):null;
        const resolved=resolveGeometryProperty(statementIndex,ownerIndex,{...member,scalarMatchBinders:options.scalarMatchBinders},exported??undefined);
        const field=resolved.target;
        if(field?.kind==="recordField"){
          referenceNameSpan=member.elementNameSpan;
          const required=dslRequiredValueTypeOf(field.valueType);
          if(isDslOptionalValueType(field.valueType))return rejectOptionalSource(member.propertySpan,member.property);
          if(!field.property&&required&&isDslGeometryValueType(required)){
            const pointKey=derived?.name;
            const expectedInterfaceType=options.expectedInterfaceType??(expected==="point"?"point":"path");
            const compatible=pointKey
              ? expected==="point"&&sourceNumericGeometryPropertyForStaticTarget(numericGeometryStaticTargetForModuleInterface(required.kind),[pointKey,"x"])!==null
              : isModuleGeometryInterfaceAssignable(required.kind,expectedInterfaceType);
            if(compatible)return semantic({
              kind:"recordFieldValue",record:field.record,field:field.field,fieldName:field.fieldName,valueType:field.valueType,
              ...(field.fieldPath?{fieldPath:field.fieldPath}:{}),...(field.collectionIndex!==undefined?{collectionIndex:field.collectionIndex}:{}),
              ...(pointKey?{pointKey}:{})
            },"resolved",null,pointKey?"derivedPoint":role,pointKey?{kind:"point"}:field.valueType);
          }
          addLocal(statementIndex,issue("module-geometry-type-mismatch",member.propertySpan,
            `record field「${member.property}」の geometry 型が一致しません。`,{
              presentation:{key:"diagnostic.module-geometry-type-mismatch",parameters:{target:member.elementName}}
            }));
          return semantic(null,"invalid");
        }
      }
    }
    const authoredInput = input.stagedRootScalarReferenceRoles ? parseDslAuthoredConstructionInputReference(trimmed) : null;
    const authoredOperand = input.stagedRootScalarReferenceRoles ? parseDslAuthoredGeometryOperandReference(trimmed) : null;
    const indexedEndpoint = authoredOperand?.occurrenceRange ? authoredOperand.property : null;
    const indexedEnd = indexedEndpoint ? authoredOperand!.occurrenceRange!.end : null;
    const authoredIndexedMember = authoredOperand?.occurrenceRange != null && authoredOperand.postfix?.[0]?.kind === "member";
    const authoredIndexedOwner = authoredIndexedMember && authoredOperand
      ? recordSourceLookup(lookupIndex, ownerIndex, authoredOperand.pathText, {
          start: semanticSpan.start + authoredOperand.pathRange.start,
          end: semanticSpan.start + authoredOperand.pathRange.end
        }) : null;
    const indexedNominalField = authoredIndexedOwner?.kind === "record";
    const parserOptions = authoredIndexedMember ? { rolePostfix: true as const } : undefined;
    const parsedScalar = logicalSource
      ? parseScalarExpression(logicalSource, indexedEnd === null ? semanticSpan : { start: semanticSpan.start, end: semanticSpan.start + indexedEnd }, parserOptions)
      : parseScalarExpression(trimmed, { start: 0, end: indexedEnd ?? trimmed.length }, parserOptions);
    const node = parsedScalar.ast?.kind === "collectionIndex" ? parsedScalar.ast
      : authoredIndexedMember && !indexedNominalField && parsedScalar.ast?.kind === "referenceAccess"
        ? projectAuthoredPublicCollectionIndex(parsedScalar.ast) : null;
    if (node) {
      const base = node.name;
      const baseSpan = logicalSource
        ? node.nameSpan
        : { start: semanticSpan.start + node.nameSpan.start, end: semanticSpan.start + node.nameSpan.end };
      referenceNameSpan = baseSpan;
      const collectionAnalysis = sourceNamespace.geometryArraySemanticAnalysis;
      const path = parseDslReferenceToken(base);
      const physicalSpan = (span: DslSpan) => logicalSource ? span
        : { start: semanticSpan.start + span.start, end: semanticSpan.start + span.end };
      const member = node.authoredMember;
      const qualified = member
        ? resolveAuthoredInstanceExport(lookupIndex, ownerIndex,
          { name: member.receiver.name, nameSpan: physicalSpan(member.receiver.nameSpan) },
          { name: member.member.name, nameRange: physicalSpan(member.member.nameRange) })
        : path.segments.length > 1 && !indexedEndpoint && !hasOrdinaryAbsoluteCollection(lookupIndex, ownerIndex, path)
          ? resolveQualifiedModuleExport(lookupIndex, ownerIndex, base, baseSpan) : null;
      if (member && !qualified) {
        const capture = authoredInstanceOuterCapture(
          lookupIndex, ownerIndex, member.receiver.name, physicalSpan(member.member.nameRange)
        );
        if (capture) { addLocal(statementIndex, capture); return semantic(null, "outerCapture"); }
        addLocal(statementIndex, issue("module-geometry-reference", baseSpan, "Module instance の公開 collection を解決できません。"));
        return semantic(null, "invalid");
      }
      const deferredQualified = qualified?.kind === "deferred" ? qualified : null;
      if (input.stagedRootScalarReferenceRoles && deferredQualified && !member) {
        addLocal(statementIndex, issue("module-instance-member-requires-dot", deferredQualified.memberSpan,
          "Module instance の公開 collection には . を使用してください。"));
        return semantic(null, "invalid");
      }
      const collection = deferredQualified
        ? qualifiedCollectionExportFor(deferredQualified)
        : null;
      const parameter = path.segments.length === 1 && !path.absolute
        ? moduleParameterByName(statements, stableStatementIdByIndex, lookupIndex, path.segments[0]!)
        : null;
      const generatedLookup = ownerIndex === null
        ? qualifiedSourceDeclarationResolution(sourceNamespace, lookupIndex, path) ?? sourceDeclarationResolution(sourceNamespace, lookupIndex, base)
        : resolveModuleLexicalPath(lookupIndex, ownerIndex, path);
      const carrySource = generatedLookup.kind === "resolved" && generatedLookup.declaration.kind === "carry" && generatedLookup.declaration.statement.kind === "element"
        ? (() => {
            const ownerStatementIndex = generatedLookup.declaration.statementIndex;
            const ownerStatementId = stableStatementIdByIndex.get(ownerStatementIndex);
            const carry = sourceCarryClauseForDeclaration(generatedLookup.declaration, ownerStatementId);
            const carryType = dslRequiredValueTypeOf(carry?.valueType);
            const bindingId = bindingIdForStableStatementId(generatedLookup.declaration.statementId);
            return ownerStatementId && carryType?.kind === "array" && isDslGeometryValueType(carryType.elementType)
              ? { valueType: carryType, valueId: immutableCarryCollectionValueId(bindingId),
                  bindingId, ownerStatementIndex, ownerStatementId }
              : null;
          })()
        : null;
      const value = !qualified && !parameter && collectionAnalysis
        ? (() => {
            if (generatedLookup.kind !== "resolved" || generatedLookup.declaration.kind !== "typedDeclaration") return null;
            const resolved = collectionValueSemanticForStatement(collectionAnalysis, generatedLookup.declaration.statementIndex);
            const declarationOwner = moduleOwnerIndexOf(statements, generatedLookup.declaration.statementIndex);
            if (ownerIndex !== null && declarationOwner !== ownerIndex) {
              addLocal(statementIndex, issue("module-outer-capture", baseSpan, `module body から outer collection「${base}」を暗黙 capture できません。`, { relatedSources: relatedForDeclaration(generatedLookup.declaration), presentation: { key: "diagnostic.module-outer-capture", parameters: { name: base } } }));
              return null;
            }
            return resolved;
          })()
        : null;
      const valueType = collection?.kind === "collection"
        ? collection.valueType
        : parameter
          ? collectionAnalysis?.genericModuleParametersBySlot.get(`${parameter.definitionStatementId}:${parameter.parameterIndex}`)?.valueType ??
            dslRequiredValueTypeOf(parameter.parameter.valueType)
          : carrySource
            ? carrySource.valueType
            : collectionAnalysis ? collectionValueTypeFor(value) : null;
      if (options.requirePresentTypedSource) {
        const declared = collection?.kind === "collection" ? collection.declaredValueType ?? collection.valueType
          : parameter?.parameter.valueType ?? (value && "declaredValueType" in value ? value.declaredValueType : valueType);
        if (isDslOptionalValueType(declared) ||
            (isDslArrayValueType(valueType) && isDslOptionalValueType(valueType.elementType))) {
          return rejectOptionalSource(baseSpan, base);
        }
      }
      const elementType = valueType && isDslArrayValueType(valueType)
        ? valueType.elementType.kind === "point" || valueType.elementType.kind === "line" || valueType.elementType.kind === "path"
          ? valueType.elementType.kind
          : null
        : null;
      const expectedInterfaceType = options.expectedInterfaceType ?? (expected === "point" ? "point" : "path");
      const compatible = elementType !== null && (indexedEndpoint
        ? expected === "point" && isModuleGeometryInterfaceAssignable(elementType, "path")
        : expected === "point" ? elementType === "point" : isModuleGeometryInterfaceAssignable(elementType, expectedInterfaceType));
      const indexSource = logicalSource ?? trimmed;
      const indexSpan = node.index.span;
      const indexSemantic=analyzeGeometryIndex(indexSource.slice(indexSpan.start,indexSpan.end),indexSpan);
      if (!indexSemantic || indexSemantic.type?.kind !== "number") {
        const diagnosticSpan = logicalSource
          ? indexSpan
          : { start: semanticSpan.start + indexSpan.start, end: semanticSpan.start + indexSpan.end };
        addLocal(statementIndex, issue(
          "module-collection-index-type",
          diagnosticSpan,
          "geometry occurrence index は number 型である必要があります。"
        ));
        return semantic(null, "invalid");
      }
      const occurrenceCandidates = generatedLookup.kind !== "resolved"
        ? indexedForGroupCandidates(statementIndex, lookupIndex, ownerIndex, base, baseSpan)
        : [];
      if (occurrenceCandidates.length > 1) {
        addLocal(statementIndex, issue("module-ambiguous-geometry-reference", baseSpan, `generated geometry「${base}」を一意に解決できません。`, {
          relatedSources: occurrenceCandidates.flatMap((candidate) => relatedForDeclaration(candidate)),
          presentation: { key: "diagnostic.module-ambiguous-geometry-reference", parameters: { target: base } }
        }));
        return semantic(null, "invalid");
      }
      const occurrenceDeclaration = generatedLookup.kind === "resolved"
        ? generatedLookup.declaration
        : occurrenceCandidates[0];
      if (occurrenceDeclaration?.kind === "geometry" &&
          isMaterializedForGroupTemplate(statements, occurrenceDeclaration.statementIndex)) {
        const declarationOwner = moduleOwnerIndexOf(statements, occurrenceDeclaration.statementIndex);
        const declarationRelated = relatedForDeclaration(occurrenceDeclaration);
        if (ownerIndex !== null && declarationOwner !== ownerIndex) {
          addLocal(statementIndex, issue("module-outer-capture", baseSpan, `module body から outer geometry「${base}」を暗黙 capture できません。`, {
            relatedSources: declarationRelated,
            presentation: { key: "diagnostic.module-outer-capture", parameters: { name: base } }
          }));
          return semantic(null, "outerCapture");
        }
        const sourceTarget = declarationGeometryTarget(occurrenceDeclaration, stableStatementIdByIndex);
        const actualInterfaceType = moduleGeometryInterfaceTypeOfElement(occurrenceDeclaration.statement);
        if (!sourceTarget || !actualInterfaceType || !(indexedEndpoint ? expected === "point" && isModuleGeometryInterfaceAssignable(actualInterfaceType, "path")
          : isModuleGeometryInterfaceAssignable(actualInterfaceType, expectedInterfaceType))) {
          addLocal(statementIndex, issue("module-geometry-type-mismatch", baseSpan, `geometry reference「${base}」の型が一致しません(期待: ${expectedDiagnosticType})。`, {
            relatedSources: expectedRelatedSources.length ? expectedRelatedSources : declarationRelated,
            presentation: { key: "diagnostic.module-geometry-type-mismatch", parameters: { target: base } }
          }));
          return semantic(null, "invalid");
        }
        const prefix = input.resolveGeometryStageSelection?.({ statementId: sourceTarget.statementId, useStatementIndex: statementIndex, members: [] }).stagePath;
        const target: Extract<ModuleGeometrySourceTarget, { kind: "forGroupOccurrence" }> = {
          kind: "forGroupOccurrence",
          statementId: sourceTarget.statementId,
          statementIndex: sourceTarget.statementIndex,
          category: sourceTarget.category,
          geometryKind: sourceTarget.geometryKind,
          expectedGeometryKind: expected === "point" ? "point" : "line",
          expectedInterfaceType,
          ...(prefix && !(prefix.length === 1 && prefix[0] === "final") ? { stagePath: prefix } : {}),
          index: indexSemantic,
          source: logicalSource?.slice(semanticSpan.start, semanticSpan.end) ?? trimmed,
          referenceSpan: semanticSpan,
          nameSpan: baseSpan,
          occurrenceIndexSpan: logicalSource
            ? node.index.span
            : { start: semanticSpan.start + node.index.span.start, end: semanticSpan.start + node.index.span.end },
          occurrenceRange: { start: baseSpan.end, end: indexedEnd === null ? semanticSpan.end : semanticSpan.start + indexedEnd },
          ...(indexedEndpoint ? { pointKey: indexedEndpoint } : {}),
          ...(input.documentId ? { identity: qualifySemanticIdentity(input.documentId, sourceTarget.statementId) } : {})
        };
        return semantic(target, "resolved", null, expected === "point" ? "pointReference" : role,
          options.captureProvenInterface?{kind:indexedEndpoint?"point":actualInterfaceType}:undefined);
      }
      if (parameter && isDslOptionalValueType(parameter.parameter.valueType)) {
        addLocal(statementIndex, issue("module-optional-value-required", baseSpan, `optional collection「${base}」は optional value を解決してから参照してください。`, { relatedSources: relatedForParameter(definitionStates.find((candidate) => candidate.statementId === parameter.definitionStatementId)!, parameter.parameterIndex), presentation: { key: "diagnostic.module-optional-value-required", parameters: { name: base } } }));
        return semantic(null, "invalid");
      }
      if (!compatible || !valueType || !collectionAnalysis) {
        addLocal(statementIndex, issue("module-geometry-type-mismatch", baseSpan, `collection「${base}」の element 型が geometry reference の期待型と一致しません。`, { presentation: { key: "diagnostic.module-geometry-type-mismatch", parameters: { target: base } } }));
        return semantic(null, "invalid");
      }
      const collectionValueId = collection?.kind === "collection"
        ? geometryArrayDeferredModuleExportId(deferredQualified!.instance.statementId, deferredQualified!.exportName)
        : carrySource
          ? carrySource.valueId
        : parameter
          ? `${parameter.definitionStatementId}:parameter:${parameter.parameterIndex}`
          : value!.statementId;
      const target: Extract<ModuleGeometrySourceTarget, { kind: "collectionIndex" }> = {
        kind: "collectionIndex",
        collectionValueId,
        ...(carrySource ? { carrySource: {
          bindingId: carrySource.bindingId, ownerStatementIndex: carrySource.ownerStatementIndex,
          ownerStatementId: carrySource.ownerStatementId
        } } : {}),
        collectionLength: parameter || collection || carrySource ? null : collectionLengthForValueId(collectionAnalysis, value!.statementId),
        // A carry's collection is installed from its incoming snapshot when
        // the owning loop starts, then replaced at each loop commit. Its DSL
        // declaration index is not comparable with evaluator execution order.
        targetSourceOrder: parameter || carrySource ? -1 : collection?.kind === "collection" ? deferredQualified!.instance.statementIndex : value!.statementIndex,
        elementInterfaceType: elementType,
        expectedGeometryKind: expected === "point" ? "point" : "line",
        expectedInterfaceType,
        index: indexSemantic,
        ...(indexedEndpoint ? { pointKey: indexedEndpoint } : {}),
        source: base,
        referenceSpan: semanticSpan,
        nameSpan: baseSpan
      };
      return semantic(target, "resolved", null, expected === "point" ? "pointReference" : role,
        options.captureProvenInterface?{kind:indexedEndpoint?"point":elementType}:undefined);
    }
    if (trimmed.startsWith("(") || trimmed.startsWith("[")) {
      const coordinate = trimmed.startsWith("(") && trimmed.endsWith(")");
      if (coordinate && expected === "point" && (options.allowCoordinate ?? true)) {
        const coordinateSource = logicalSource ?? rawValue;
        return semantic(null, "resolved", {
          kind: "coordinate",
          x: coordinateScalar(statementIndex, ownerIndex, coordinateSource, "x", semanticSpan, options),
          y: coordinateScalar(statementIndex, ownerIndex, coordinateSource, "y", semanticSpan, options)
        }, "coordinatePoint");
      }
      addLocal(statementIndex, issue(
        "module-geometry-type-mismatch",
        semanticSpan,
        coordinate && expected === "point" && options.allowCoordinate === false
          ? "このgeometry reference parameterではcoordinate形式を指定できません。"
          : `geometry reference の形式が一致しません(期待: ${expectedDiagnosticType})。`,
        {
          relatedSources: expectedRelatedSources,
          presentation: { key: "diagnostic.module-geometry-type-mismatch", parameters: { target: rawValue.trim() || expectedDiagnosticType } }
        }
      ));
      return semantic(null, "invalid");
    }
    const authored = authoredInput ?? authoredOperand;
    const parsedReference = authored ? { kind: "valid" as const, reference: authored } : parseDslSourceReference(trimmed);
    if (parsedReference.kind !== "valid") {
      const relativeSpan = parsedReference.range;
      const invalidSpan = {
        start: semanticSpan.start + relativeSpan.start,
        end: semanticSpan.start + Math.max(relativeSpan.end, relativeSpan.start + 1)
      };
      addLocal(statementIndex, issue("invalid-source-reference", invalidSpan, parsedReference.message, {
        presentation: { key: "diagnostic.invalid-source-reference", parameters: { reference: trimmed } }
      }));
      return semantic(null, "invalid");
    }
    const reference = parsedReference.reference;
    const base = reference.pathText;
    const pointKey = reference.property;
    const baseSpan = {
      start: semanticSpan.start + reference.pathRange.start,
      end: semanticSpan.start + reference.pathRange.end
    };
    referenceNameSpan = baseSpan;
    const inputMembers = pointKey?.split(".") ?? [];
    if (input.stagedRootScalarReferenceRoles && inputMembers[0] === "input" && !authoredInput) {
      addLocal(statementIndex, issue("invalid-source-reference", semanticSpan,
        "construction input は #input#argument で指定してください。", {
          presentation: { key: "diagnostic.invalid-source-reference", parameters: { reference: trimmed } }
        }));
      return semantic(null, "invalid");
    }
    const inputArgument = inputMembers[0] === "input" && inputMembers.length === 2 ? inputMembers[1] : null;
    const inputMemberSpan = reference.propertyRange
      ? {
          start: semanticSpan.start + reference.propertyRange.start,
          end: semanticSpan.start + reference.propertyRange.end
        }
      : baseSpan;
    const inputArgumentSpan = inputArgument && reference.propertyRange
      ? {
          start: semanticSpan.start + reference.propertyRange.start + "input.".length,
          end: semanticSpan.start + reference.propertyRange.end
        }
      : inputMemberSpan;
    const authoredMember = authoredOperand?.postfix?.[0];
    // A Module export can itself be a Record containing geometry. The
    // first ordinary member proves the export; the rest are nominal fields.
    const structured = input.stagedRootScalarReferenceRoles && trimmed.includes(".")
      ? parseDslSourceReferenceAt(trimmed, 0, trimmed.length, { rolePostfix: true }) : null;
    const recordMembers = (structured?.kind === "valid" && structured.end === trimmed.length ? structured.reference.postfix : null) ?? [];
    const recordExportMember = recordMembers[0];
    const recordMemberPath = (members: typeof recordMembers): string | null => {
      let result = "";
      let mayIndex = false;
      for (const part of members) {
        if (part.kind === "member" && !part.optional) {
          result += (result ? "." : "") + part.name;
          mayIndex = true;
        } else if (part.kind === "index" && mayIndex && /^\d+$/.test(part.expression.trim()) &&
            Number.isSafeInteger(Number(part.expression))) {
          result += `[${Number(part.expression)}]`;
          mayIndex = false;
        } else return null;
      }
      return result || null;
    };
    const exportedRecordFieldPath = recordMemberPath(recordMembers.slice(1));
    const recordExport = recordExportMember?.kind === "member" && !recordExportMember.optional && exportedRecordFieldPath
      ? resolveAuthoredInstanceExport(lookupIndex, ownerIndex, { name: base, nameSpan: baseSpan }, {
          name: recordExportMember.name, nameRange: {
            start: semanticSpan.start + recordExportMember.nameRange.start, end: semanticSpan.start + recordExportMember.nameRange.end
          }
        }) : null;
    const recordBase = recordExport ? `${base}.${recordExport.exportName}` : base;
    const recordBaseSpan = recordExport ? { start: baseSpan.start, end: recordExport.memberSpan.end } : baseSpan;
    const fieldPath = recordExport ? exportedRecordFieldPath : recordMemberPath(recordMembers);
    const recordField = fieldPath ? recordMembers[recordExport ? 1 : 0] : undefined;
    const recordProperty = fieldPath ??
      (authoredMember?.kind === "member" && !pointKey ? authoredMember.name : reference.property);
    const recordPropertyRange = recordField?.kind === "member" ? { start: recordField.nameRange.start, end: trimmed.length }
      : authoredMember?.kind === "member" && !pointKey ? authoredMember.nameRange : reference.propertyRange;
    const record = authoredOperand && pointKey ? { kind: "notRecord" as const }
      : recordSourceLookup(lookupIndex, ownerIndex, recordBase, recordBaseSpan, recordExport ?? undefined);
    if (record.kind === "record") {
      if (input.stagedRootScalarReferenceRoles && record.target.kind === "deferredModuleRecordExport" && !recordExport) {
        addLocal(statementIndex, issue("module-instance-member-requires-dot", record.target.memberSpan,
          "Module instance の公開 Record には . を使用してください。"));
        return semantic(null, "invalid", null, role);
      }
      if ((recordExport || options.requirePresentTypedSource) && isDslOptionalValueType(record.valueType)) {
        if (options.requirePresentTypedSource) return rejectOptionalSource(recordBaseSpan, recordBase);
        addLocal(statementIndex, issue("module-optional-value-required", recordBaseSpan,
          "optional Record は明示的に解決してから参照してください。"));
        return semantic(null, "invalid", null, role);
      }
      if (recordExport) referenceNameSpan = recordBaseSpan;
      const member = recordMemberFor(record, recordProperty ?? "");
      if (options.requirePresentTypedSource && isDslOptionalValueType(member?.valueType)) {
        return rejectOptionalSource(recordPropertyRange ? {
          start: semanticSpan.start + recordPropertyRange.start, end: semanticSpan.start + recordPropertyRange.end
        } : recordBaseSpan, recordProperty ? `${recordBase}.${recordProperty}` : recordBase);
      }
      const memberRequiredValueType = member ? dslRequiredValueTypeOf(member.valueType) : null;
      if (member && memberRequiredValueType && isDslGeometryValueType(memberRequiredValueType)) {
        if(isDslOptionalValueType(member.valueType)&&!options.requireOptional&&!isDslOptionalValueType(options.expectedValueType))
          return rejectOptionalSource(recordPropertyRange?{start:semanticSpan.start+recordPropertyRange.start,end:semanticSpan.start+recordPropertyRange.end}:recordBaseSpan,recordProperty??recordBase);
        const pointKey = member.property;
        const expectedInterfaceType = options.expectedInterfaceType ?? (expected === "point" ? "point" : "path");
        const compatible = isModuleGeometryInterfaceAssignable(memberRequiredValueType.kind, expectedInterfaceType) &&
          (!pointKey || (expected === "point" && isKnownDerivedPointKey(pointKey)));
        if (!compatible) {
          addLocal(statementIndex, issue(
            "module-geometry-type-mismatch",
            recordPropertyRange ? { start: semanticSpan.start + recordPropertyRange.start, end: semanticSpan.start + recordPropertyRange.end } : baseSpan,
            `record field「${base}.${recordProperty ?? ""}」の geometry 型が一致しません。`,
            { presentation: { key: "diagnostic.module-geometry-type-mismatch", parameters: { target: base } } }
          ));
          return semantic(null, "invalid", null, role);
        }
        const target: Extract<ModuleGeometrySourceTarget, { kind: "recordFieldValue" }> = {
          kind: "recordFieldValue",
          record: record.target,
          field: member.field.identity,
          fieldName: member.field.name,
          valueType: member.valueType,
          ...(member.fieldPath.length > 1 ? { fieldPath: member.fieldPath } : {}),
          ...(member.collectionIndex !== undefined ? { collectionIndex: member.collectionIndex } : {}),
          ...(pointKey ? { pointKey } : {})
        };
        return semantic(target, "resolved", null, pointKey ? "derivedPoint" : role, member.valueType);
      }
      addLocal(statementIndex, issue(
        "module-record-value-in-geometry",
        baseSpan,
        `record member「${base}.${recordProperty ?? ""}」は geometry ではありません。`,
        { presentation: { key: "diagnostic.module-record-value-in-geometry", parameters: { name: recordProperty ?? base } } }
      ));
      return semantic(null, "invalid", null, role);
    }
    if (record.kind === "blocked") {
      if (record.diagnostic) addLocal(statementIndex, { ...record.diagnostic, span: baseSpan });
      return semantic(null, record.resolution === "ambiguous" ? "invalid" : record.resolution, null, role);
    }
    const derivedRole: ModuleGeometryReferenceRole = pointKey
      ? role === "lineEndpointReference" ? "lineEndpointReference" : "derivedPoint"
      : role;
    const rejectAccessor = (message: string) => {
      addLocal(statementIndex, issue("module-geometry-type-mismatch", baseSpan, message, {
        presentation: { key: "diagnostic.module-geometry-type-mismatch", parameters: { target: base } }
      }));
      return semantic(null, "invalid", null, derivedRole);
    };
    const path = reference.path;
    const absoluteLookup = path.absolute && reference.occurrenceIndex === null && inputMembers[0] !== "input"
      ? resolveSourceLexicalPath(sourceNamespace, lookupIndex, path)
      : null;
    // Explicit lexical roots never fall back to instance exports. Keep the
    // selected ordinary geometry in the same geometry and stage lowering as
    // any other resolved source declaration.
    const rootedGeometry = absoluteLookup?.kind === "resolved" && absoluteLookup.declaration.kind === "geometry"
      ? absoluteLookup : null;
    if (ownerIndex !== null && authoredMember?.kind === "member" && !path.absolute && path.segments.length === 1) {
      const name = authoredMember.name;
      const memberSpan = {
        start: semanticSpan.start + authoredMember.nameRange.start,
        end: semanticSpan.start + authoredMember.nameRange.end
      };
      const view = resolveInstanceViewMember(lookupIndex, ownerIndex, base, baseSpan, name, memberSpan);
      if (view && "invalid" in view) {
        addLocal(statementIndex, invalidInstanceViewMember(name, memberSpan));
        return semantic(null, "invalid", null, derivedRole);
      }
      if (view) {
        const { category, interfaceType, target } = view;
        if (inputMembers[0] === "input") return rejectAccessor("instance view の construction input は公開されていません。");
        if (pointKey
          ? expected !== "point" || role === "lineReference" || role === "lineReferenceList" ||
            (role === "lineEndpointReference" && !isLineEndpointPointKey(pointKey)) ||
            !isDerivedPointKeyForGeometryCategory(category ?? (interfaceType === "point" ? "point" : "path"), pointKey)
          : !isModuleGeometryInterfaceAssignable(interfaceType, options.expectedInterfaceType ?? (expected === "point" ? "point" : "path"))) {
          return rejectAccessor(`公開 geometry「${name}」の型が一致しません。`);
        }
        referenceNameSpan = memberSpan;
        return semantic({ ...target, ...(pointKey ? { pointKey } : {}) }, "resolved", null, derivedRole,
          options.captureProvenInterface ? { kind: pointKey ? "point" : interfaceType } : undefined);
      }
    }
    const memberExport = authoredMember?.kind === "member"
      ? resolveAuthoredInstanceExport(lookupIndex, ownerIndex, { name: base, nameSpan: baseSpan }, {
          name: authoredMember.name,
          nameRange: { start: semanticSpan.start + authoredMember.nameRange.start, end: semanticSpan.start + authoredMember.nameRange.end }
        })
      : null;
    const generatedPart = authoredMember?.kind === "member" && !memberExport
      ? resolveAuthoredSourceGeometryDeclaration(sourceNamespace, lookupIndex, path, authoredMember.name)
      : null;
    if (authoredMember?.kind === "member" && !memberExport && !generatedPart) {
      const capture = authoredInstanceOuterCapture(lookupIndex, ownerIndex, base, {
        start: semanticSpan.start + authoredMember.nameRange.start, end: semanticSpan.start + authoredMember.nameRange.end
      });
      if (capture) { addLocal(statementIndex, capture); return semantic(null, "outerCapture", null, derivedRole); }
      const receiver = resolveSourceLexicalPath(sourceNamespace, lookupIndex, path, { authoredRolePath: true });
      if (receiver.kind === "resolved" && receiver.declaration.kind === "extract") {
        const part = resolveSourceGeneratedPart(sourceNamespace, receiver.declaration, authoredMember.name);
        if (part.kind === "undefined" || part.kind === "ambiguous") {
          const name = `${base}.${authoredMember.name}`;
          const nameSpan = { start: baseSpan.start, end: semanticSpan.start + authoredMember.nameRange.end };
          const code = part.kind === "undefined" ? "module-undefined-geometry-reference" : "module-ambiguous-geometry-reference";
          addLocal(statementIndex, issue(code, nameSpan, part.kind === "undefined"
            ? `未定義のgeometry「${name}」を参照しています。`
            : `geometry「${name}」を一意に解決できません。`, {
              presentation: { key: `diagnostic.${code}`, parameters: { name } }
            }));
          return semantic(null, part.kind === "undefined" ? "undefined" : "invalid", null, derivedRole);
        }
      }
      // This is a rejected member access, not a compatibility route. Only
      // suggest an anchor if the same lexical receiver and the target role
      // prove that the corresponding geometry property actually exists.
      const receiverOwned = receiver.kind === "resolved" &&
        moduleOwnerIndexOf(statements, receiver.declaration.statementIndex) === ownerIndex;
      const directMember = !authoredMember.optional && !pointKey && reference.occurrenceIndex === null &&
        authoredOperand?.postfix?.length === 1;
      const marker = authoredMember.markerRange;
      const replaceMarker = (separator: string) => `${trimmed.slice(0, marker.start)}${separator}${trimmed.slice(marker.end)}`;
      if (receiverOwned && (receiver.declaration.kind === "namespace" || receiver.declaration.kind === "group") && directMember) {
        const childPath = { ...path, segments: [...path.segments, authoredMember.name] };
        const child = ownerIndex === null
          ? resolveSourceLexicalPath(sourceNamespace, lookupIndex, childPath, { authoredRolePath: true })
          : resolveModuleLexicalPath(lookupIndex, ownerIndex, childPath);
        if (child.kind === "resolved" && child.declaration.kind === "geometry" &&
            child.declaration.statement.kind === "element" &&
            moduleOwnerIndexOf(statements, child.declaration.statementIndex) === ownerIndex) {
          const childTarget = declarationGeometryTarget(child.declaration, stableStatementIdByIndex);
          const compatible = childTarget && (options.expectedInterfaceType
            ? isModuleGeometryInterfaceAssignable(moduleGeometryInterfaceTypeOfElement(child.declaration.statement), options.expectedInterfaceType)
            : childTarget.geometryKind === expected);
          if (compatible) {
            const correction = replaceMarker("::");
            addLocal(statementIndex, issue("invalid-source-reference", baseSpan,
              `名前空間内の参照には「::」を使います。${trimmed} → ${correction}`, {
              presentation: { key: "diagnostic.reference-separator-namespace", parameters: { reference: trimmed, correction } }
            }));
            return semantic(null, "invalid", null, derivedRole);
          }
        }
      }
      const target = receiverOwned && receiver.declaration.kind === "geometry" &&
        receiver.declaration.statement.kind === "element"
        ? declarationGeometryTarget(receiver.declaration, stableStatementIdByIndex)
        : null;
      const member = authoredMember.name;
      if (target && directMember && expected === "point" &&
          role !== "lineReference" && role !== "lineReferenceList" &&
          (role !== "lineEndpointReference" || isLineEndpointPointKey(member)) &&
          isDerivedPointKeyForGeometryCategory(target.category, member)) {
        const correction = replaceMarker("#");
        addLocal(statementIndex, issue("invalid-source-reference", baseSpan,
          `図形の属性には「#」を使います。${trimmed} → ${correction}`, {
          presentation: { key: "diagnostic.reference-separator-geometry-property", parameters: { reference: trimmed, correction } }
        }));
      } else {
        addLocal(statementIndex, issue("invalid-source-reference", baseSpan,
          "geometry の member 参照には公開された instance geometry または名前付き生成部品が必要です。", {
          presentation: { key: "diagnostic.invalid-source-reference", parameters: { reference: trimmed } }
        }));
      }
      return semantic(null, "invalid", null, derivedRole);
    }
    if (generatedPart && authoredMember?.kind === "member") {
      referenceNameSpan = { start: semanticSpan.start + authoredMember.nameRange.start, end: semanticSpan.start + authoredMember.nameRange.end };
    }
    const qualified = memberExport ?? (rootedGeometry || authoredOperand ? null
      : resolveQualifiedModuleExport(lookupIndex, ownerIndex, base, semanticSpan, reference.pathRange.start));
    const rejectLexicalMember = (proven: boolean) => {
      const markerEnd = baseSpan.end - path.segments.at(-1)!.length;
      const marker = { start: markerEnd - 2, end: markerEnd };
      const correction = proven
        ? `${trimmed.slice(0, marker.start - semanticSpan.start)}.${trimmed.slice(marker.end - semanticSpan.start)}`
        : null;
      addLocal(statementIndex, issue("geometry-member-requires-dot", marker,
        correction ? `公開メンバーや生成部品の参照には「.」を使います。${trimmed} → ${correction}`
          : `公開メンバーまたは生成部品として「${trimmed}」を解決できません。`, {
          presentation: correction
            ? { key: "diagnostic.reference-separator-member", parameters: { reference: trimmed, correction } }
            : { key: "diagnostic.invalid-source-reference", parameters: { reference: trimmed } }
        }));
      return semantic(null, "invalid", null, derivedRole);
    };
    const legacyBareMember = input.stagedRootScalarReferenceRoles && !authoredOperand &&
      !pointKey && reference.occurrenceIndex === null && path.segments.length > 1;
    if (legacyBareMember && qualified?.kind === "deferred") {
      const exported = qualifiedScalarExportFor(qualified);
      if (exported?.kind === "private") {
        const markerEnd = baseSpan.end - path.segments.at(-1)!.length;
        addLocal(statementIndex, issue("geometry-member-requires-dot", { start: markerEnd - 2, end: markerEnd },
          `Module member「${trimmed}」はexportされていません。`, {
          presentation: { key: "diagnostic.module-private-member", parameters: { target: trimmed } }
        }));
        return semantic(null, "invalid", null, derivedRole);
      }
      const expectedInterface = options.expectedInterfaceType ?? (expected === "point" ? "point" : "path");
      return rejectLexicalMember(exported?.kind === "geometry" &&
        isModuleGeometryInterfaceAssignable(exported.interfaceType, expectedInterface));
    }
    if (qualified?.kind === "deferred") {
      if (inputMembers[0] === "input") {
        addLocal(statementIndex, issue(
          "module-construction-input-inaccessible",
          inputMemberSpan,
          `module geometry「${base}」の construction input は module の外側には公開されていません。`,
          { presentation: { key: "diagnostic.module-construction-input-inaccessible", parameters: { target: base } } }
        ));
        return semantic(null, "invalid", null, derivedRole);
      }
      const exported = qualifiedScalarExportFor(qualified);
      if (exported?.kind === "geometry" && isDslOptionalValueType(exported.declaredValueType) &&
          (!isDslOptionalValueType(options.expectedValueType) || pointKey)) {
        addLocal(statementIndex, issue("module-optional-value-required", baseSpan,
          "optional geometry は使用前に optional value を解決してください。",
          { presentation: { key: "diagnostic.module-optional-value-required", parameters: { name: base } } }));
        return semantic(null, "invalid", null, derivedRole);
      }
      // A saved graph finalizes missing/private exports at the exact
      // source owner, including when a separate layout/Style error exists.
      // Keep early shape validation only for the standalone compile.
      if (memberExport && !input.documentId &&
          instances.some(instance => instance.statementId === qualified.instance.statementId && instance.callee)) {
        if (exported?.kind !== "geometry") {
          addLocal(statementIndex, issue(exported?.kind === "private" ? "module-private-member" : "module-undefined-export",
            qualified.memberSpan, `公開 geometry「${qualified.exportName}」を解決できません。`));
          return semantic(null, "invalid", null, derivedRole);
        }
        const expectedInterface = options.expectedInterfaceType ?? (expected === "point" ? "point" : "path");
        if (!pointKey && !isModuleGeometryInterfaceAssignable(exported.interfaceType, expectedInterface)) {
          return rejectAccessor(`geometry export「${qualified.exportName}」は期待された ${expectedInterface} 型ではありません。`);
        }
      }
      if (pointKey && exported?.kind === "geometry") {
        const members = pointKey.split(".");
        const stageSelection = input.resolveGeometryStageSelection?.({
      useStatementIndex: statementIndex,
          statementId: exported.exportedStatementId,
          members
        }) ?? { stagePath: ["final"], propertyPath: members };
        const selectedProperty = stageSelection.propertyPath.join(".");
        const callerStagePath = stageSelection.propertyPath.length < members.length
          ? stageSelection.stagePath
          : undefined;
        if (selectedProperty) {
          if (!isKnownDerivedPointKey(selectedProperty)) {
            return rejectAccessor(`geometry reference「${selectedProperty}」は既知のpoint anchorではありません。`);
          }
          if (role === "lineReference" || role === "lineReferenceList") {
            return rejectAccessor("plain line referenceにはderived point accessorを指定できません。");
          }
          if (role === "lineEndpointReference" && !isLineEndpointPointKey(selectedProperty)) {
            return rejectAccessor("line endpoint referenceにはstartまたはendを指定してください。");
          }
          const category = exported.category ?? (exported.interfaceType === "point" ? "point" : "path");
          if (expected !== "point" || !isDerivedPointKeyForGeometryCategory(category, selectedProperty)) {
            addLocal(statementIndex, issue("module-geometry-type-mismatch", baseSpan, `geometry reference「${base}.${selectedProperty}」の型が一致しません(期待: ${expectedDiagnosticType})。`, {
              presentation: { key: "diagnostic.module-geometry-type-mismatch", parameters: { target: base } }
            }));
            return semantic(null, "invalid", null, derivedRole);
          }
          return semantic(
            deferredModuleExportTarget(
              qualified,
              expected,
              options.expectedInterfaceType ?? (expected === "point" ? "point" : "path"),
              semanticSpan,
              selectedProperty,
              exported.exportedIdentity,
              callerStagePath
            ),
            "deferred",
            null,
            role === "lineEndpointReference" ? role : "derivedPoint",
            options.captureProvenInterface ? { kind: "point" } : undefined
          );
        }
        const expectedInterfaceType = options.expectedInterfaceType ?? (expected === "point" ? "point" : "path");
        const compatible = options.expectedInterfaceType
          ? isModuleGeometryInterfaceAssignable(exported.interfaceType, expectedInterfaceType)
          : expected === "point"
            ? exported.interfaceType === "point"
            : exported.interfaceType !== "point";
        if (!compatible) {
          addLocal(statementIndex, issue("module-geometry-type-mismatch", baseSpan, `geometry reference「${base}」の型が一致しません(期待: ${expectedDiagnosticType})。`, {
            presentation: { key: "diagnostic.module-geometry-type-mismatch", parameters: { target: base } }
          }));
          return semantic(null, "invalid", null, role);
        }
        return semantic(
          deferredModuleExportTarget(
            qualified,
            expected === "point" ? "point" : "line",
            expectedInterfaceType,
            semanticSpan,
            null,
            exported.exportedIdentity,
            stageSelection.stagePath
          ),
          "deferred",
          null,
          role,
          exported.declaredValueType ?? (options.captureProvenInterface ? { kind: exported.interfaceType } : undefined)
        );
      }
      return semantic(
        deferredModuleExportTarget(
          qualified,
          expected === "point" ? "point" : "line",
          options.expectedInterfaceType ?? (expected === "point" ? "point" : "path"),
          semanticSpan,
          pointKey,
          exported?.kind === "geometry" ? exported.exportedIdentity : undefined
        ),
        "deferred",
        null,
        derivedRole,
        options.captureProvenInterface && exported?.kind === "geometry" ? { kind: exported.interfaceType } : undefined
      );
    }
    if (qualified) {
      qualifiedDiagnostic(statementIndex, semanticSpan, qualified, expectedDiagnosticType);
      return semantic(null, qualified.kind === "forward" ? "forward" : qualified.kind === "undefined" ? "undefined" : qualified.kind === "outerCapture" ? "outerCapture" : "invalid", null, derivedRole);
    }
    const overlayLookup = rootedGeometry ?? resolveModuleLexicalPath(lookupIndex, ownerIndex, path);
    const lexicalLookup = (generatedPart ? { kind: "resolved" as const, declaration: generatedPart } : rootedGeometry) ?? (overlayLookup.kind === "iteration"
      ? overlayLookup
      : ownerIndex === null
        ? qualifiedSourceDeclarationResolution(sourceNamespace, lookupIndex, path) ?? sourceDeclarationResolution(sourceNamespace, lookupIndex, base)
        : overlayLookup);
    if (lexicalLookup.kind === "resolved" && lexicalLookup.declaration.statement.kind === "element" &&
        lexicalLookup.declaration.statement.extractPart) {
      const legacyPartHead = input.stagedRootScalarReferenceRoles && authoredMember?.kind !== "member" && path.segments.length > 1
        ? resolveAuthoredSourceGeometryDeclaration(sourceNamespace, lookupIndex,
            { ...path, segments: path.segments.slice(0, -1) }, path.segments.at(-1)!)
        : null;
      if (legacyBareMember || legacyPartHead?.statementId === lexicalLookup.declaration.statementId) {
        const part = legacyPartHead?.statementId === lexicalLookup.declaration.statementId
          ? declarationGeometryTarget(lexicalLookup.declaration, stableStatementIdByIndex) : null;
        return rejectLexicalMember(Boolean(part && (options.expectedInterfaceType
          ? isModuleGeometryInterfaceAssignable(moduleGeometryInterfaceTypeOfElement(lexicalLookup.declaration.statement), options.expectedInterfaceType)
          : part.geometryKind === expected)));
      }
    }
    const occurrenceCandidates = reference.occurrenceIndex !== null && inputMembers[0] !== "input" &&
      lexicalLookup.kind === "undefined"
      ? indexedForGroupCandidates(statementIndex, lookupIndex, ownerIndex, base, baseSpan)
      : [];
    if (occurrenceCandidates.length > 1) {
      addLocal(statementIndex, issue("module-ambiguous-geometry-reference", baseSpan, `generated geometry「${base}」を一意に解決できません。`, {
        relatedSources: occurrenceCandidates.flatMap((candidate) => relatedForDeclaration(candidate)),
        presentation: { key: "diagnostic.module-ambiguous-geometry-reference", parameters: { target: base } }
      }));
      return semantic(null, "invalid", null, derivedRole);
    }
    const lookup = lexicalLookup.kind === "undefined" && occurrenceCandidates.length === 1
      ? { kind: "resolved" as const, declaration: occurrenceCandidates[0]! }
      : lexicalLookup;
    if (inputMembers[0] === "input") {
      if (inputArgument === null) {
        addLocal(statementIndex, issue(
          "module-incomplete-construction-input",
          inputMemberSpan,
          `construction input member「${base}.input」には argument 名が必要です。`,
          { presentation: { key: "diagnostic.module-incomplete-construction-input", parameters: { target: base } } }
        ));
        return semantic(null, "invalid", null, derivedRole);
      }
      const occurrenceOwnerCandidates = reference.occurrenceIndex !== null && lookup.kind !== "resolved"
        ? indexedForGroupCandidates(statementIndex, lookupIndex, ownerIndex, base, baseSpan)
        : [];
      const occurrenceOwner = occurrenceOwnerCandidates.length === 1 ? occurrenceOwnerCandidates[0] : null;
      if (occurrenceOwnerCandidates.length > 1) {
        addLocal(statementIndex, issue(
          "module-ambiguous-construction-input-owner",
          baseSpan,
          `generated geometry「${base}」の construction input owner を一意に解決できません。`,
          { presentation: { key: "diagnostic.module-ambiguous-construction-input-owner", parameters: { name: base } } }
        ));
        return semantic(null, "invalid", null, derivedRole);
      }
      if (lookup.kind !== "resolved" && !occurrenceOwner) {
        const code = lookup.kind === "forward"
          ? "module-forward-construction-input-owner"
          : lookup.kind === "ambiguous"
            ? "module-ambiguous-construction-input-owner"
            : lookup.kind === "invalidTraversal" || lookup.kind === "invalidOverlayTraversal"
              ? "module-invalid-construction-input-owner"
              : "module-undefined-construction-input-owner";
        const name = lookup.kind === "iteration" ? lookup.name : base;
        addLocal(statementIndex, issue(
          code,
          baseSpan,
          `construction input の owner「${name}」を解決できません。`,
          { presentation: { key: `diagnostic.${code}`, parameters: { name } } }
        ));
        return semantic(null, lookup.kind === "forward" ? "forward" : "undefined", null, derivedRole);
      }
      const declaration = lookup.kind === "resolved" ? lookup.declaration : occurrenceOwner!;
      const declarationRelated = relatedForDeclaration(declaration);
      const declarationOwner = moduleOwnerIndexOf(statements, declaration.statementIndex);
      if (declaration.kind !== "geometry"&&!(declaration.kind==="typedDeclaration"&&
          authoredConstructionInputInterface(declaration.statement))) {
        addLocal(statementIndex, issue(
          "module-construction-input-owner-not-geometry",
          baseSpan,
          `construction input の owner「${base}」は直接のgeometry construction declarationではありません。`,
          { relatedSources: declarationRelated, presentation: { key: "diagnostic.module-construction-input-owner-not-geometry", parameters: { name: base } } }
        ));
        return semantic(null, "invalid", null, derivedRole);
      }
      if (reference.occurrenceIndex !== null && declarationOwner !== ownerIndex) {
        addLocal(statementIndex, issue(
          "module-outer-capture",
          baseSpan,
          `generated geometry「${base}」の construction input をこの semantic owner の外側から capture できません。`,
          { relatedSources: declarationRelated, presentation: { key: "diagnostic.module-outer-capture", parameters: { name: base } } }
        ));
        return semantic(null, "outerCapture", null, derivedRole);
      }
      if (reference.occurrenceIndex !== null && !isMaterializedForGroupTemplate(statements, declaration.statementIndex)) {
        addLocal(statementIndex, issue(
          "module-invalid-construction-input-owner",
          baseSpan,
          `indexed construction input の owner「${base}」は statement-for geometry ではありません。`,
          { relatedSources: declarationRelated, presentation: { key: "diagnostic.module-invalid-construction-input-owner", parameters: { name: base } } }
        ));
        return semantic(null, "invalid", null, derivedRole);
      }
      if (ownerIndex !== null && declarationOwner !== ownerIndex) {
        addLocal(statementIndex, issue(
          "module-outer-capture",
          baseSpan,
          `module body から outer geometry「${base}」の construction input を暗黙 capture できません。`,
          { relatedSources: declarationRelated, presentation: { key: "diagnostic.module-outer-capture", parameters: { name: base } } }
        ));
        return semantic(null, "outerCapture", null, derivedRole);
      }
      const metadata = input.resolveConstructionInput?.({
        ownerStatementIndex: declaration.statementIndex,
        argument: inputArgument
      }) ?? constructionGeometryInputMetadata(declaration.statement,inputArgument);
      if (metadata.kind === "unknown") {
        addLocal(statementIndex, issue(
          "module-unknown-construction-input",
          inputArgumentSpan,
          `geometry「${base}」には construction input「${inputArgument}」がありません。`,
          { relatedSources: declarationRelated, presentation: { key: "diagnostic.module-unknown-construction-input", parameters: { target: inputArgument } } }
        ));
        return semantic(null, "invalid", null, derivedRole);
      }
      if (metadata.kind === "unsupported" || !metadata.interfaceType || !metadata.parameterKey) {
        addLocal(statementIndex, issue(
          "module-unsupported-construction-input",
          inputArgumentSpan,
          `construction input「${inputArgument}」は single geometry value (point, line, path) として公開できません。`,
          { relatedSources: declarationRelated, presentation: { key: "diagnostic.module-unsupported-construction-input", parameters: { target: inputArgument } } }
        ));
        return semantic(null, "invalid", null, derivedRole);
      }
      if (metadata.source === undefined || metadata.sourceSpan === undefined) {
        addLocal(statementIndex, issue(
          "module-unavailable-construction-input",
          inputArgumentSpan,
          `construction input「${base}.input.${inputArgument}」の値を解決できません。`,
          { relatedSources: declarationRelated, presentation: { key: "diagnostic.module-unavailable-construction-input", parameters: { target: inputArgument } } }
        ));
        return semantic(null, "invalid", null, derivedRole);
      }
      const inputStackKey = `${declaration.statementIndex}:${metadata.parameterKey}`;
      const nested = constructionInputResolutionStack.has(inputStackKey)
        ? null
        : (() => {
            constructionInputResolutionStack.add(inputStackKey);
            try {
              return resolveGeometry(
                declaration.statementIndex,
                declarationOwner,
                metadata.source!,
                metadata.sourceSpan!,
                metadata.interfaceType === "point" ? "point" : "line",
                {
                  ...options,
                  expectedInterfaceType: metadata.interfaceType,
                  expectedValueType: { kind: metadata.interfaceType },
                  allowCoordinate: metadata.allowCoordinate,
                  role
                }
              );
            } finally {
              constructionInputResolutionStack.delete(inputStackKey);
            }
          })();
      if (nested && nested.resolution !== "resolved" && nested.resolution !== "deferred") {
        addLocal(statementIndex, issue(
          "module-invalid-construction-input",
          inputArgumentSpan,
          `construction input「${base}.input.${inputArgument}」の元の値を解決できません。`,
          { relatedSources: declarationRelated, presentation: { key: "diagnostic.module-invalid-construction-input", parameters: { target: inputArgument } } }
        ));
      }
      const constructionInputTarget: Extract<ModuleGeometrySourceTarget, { kind: "constructionInput" }> = {
        kind: "constructionInput",
        ownerStatementId: statementIdAt(stableStatementIdByIndex, declaration.statementIndex),
        ownerStatementIndex: declaration.statementIndex,
        ...(metadata.ownerElementId ? { ownerElementId: metadata.ownerElementId } : {}),
        argument: inputArgument,
        parameterKey: metadata.parameterKey,
        interfaceType: metadata.interfaceType,
        sourceTarget: nested?.target ?? null,
        ...(nested?.coordinate ? { coordinate: nested.coordinate } : {})
      };
      return semantic(
        constructionInputTarget,
        nested?.resolution ?? "resolved",
        nested?.coordinate ?? null,
        derivedRole,
        { kind: metadata.interfaceType }
      );
    }
    if (lookup.kind === "parameter") {
      // The endpoint becomes a point only after the receiver is proven required.
      if (requiresTypedPresentEndpoint && pointKey && isDslOptionalValueType(lookup.parameter.parameter.valueType)) {
        addLocal(statementIndex, issue("module-optional-value-required", baseSpan,
          `optional module parameter「${base}」は optional value を解決してから参照してください。`, {
            relatedSources: relatedForParameter(lookup.definition, lookup.parameter.index),
            presentation: { key: "diagnostic.module-optional-value-required", parameters: { name: base, target: base } }
          }));
        return semantic(null, "invalid", null, derivedRole);
      }
      const parameterTarget = geometryParameterTarget(lookup.definition, lookup.parameter);
      const pointTarget = pointKey
        ? parameterTarget && expected === "point" && parameterTarget.geometryKind === "line" && isLineEndpointPointKey(pointKey)
          ? { ...parameterTarget, pointKey }
          : null
        : parameterTarget;
      const actualInterfaceType = moduleGeometryInterfaceTypeOf(lookup.parameter.parameter.type);
      const compatible = pointKey
        ? Boolean(pointTarget && role !== "lineReference" && role !== "lineReferenceList")
        : options.expectedInterfaceType
          ? isModuleGeometryInterfaceAssignable(actualInterfaceType, options.expectedInterfaceType)
          : parameterTarget?.geometryKind === expected;
      if (!parameterTarget || !compatible) {
        addLocal(statementIndex, issue("module-geometry-type-mismatch", baseSpan, `geometry reference「${base}」の型が一致しません(期待: ${expectedDiagnosticType})。`, {
          relatedSources: expectedRelatedSources.length ? expectedRelatedSources : relatedForParameter(lookup.definition, lookup.parameter.index, true),
          presentation: { key: "diagnostic.module-geometry-type-mismatch", parameters: { target: base } }
        }));
        return semantic(null, "invalid", null, derivedRole);
      }
      // A derived point accessor changes the value family before the caller's
      // expected-value check.  The parameter itself is line/path, while
      // `@lineParam.start` is an ordinary point value.
      const actualValueType = pointKey
        ? { kind: "point" as const }
        : lookup.parameter.parameter.valueType;
      const expectedValueType = options.expectedValueType ?? { kind: options.expectedInterfaceType ?? (expected === "point" ? "point" : "path") } satisfies DslValueType;
      const optionalRequirementSatisfied = !options.requireOptional || isDslOptionalValueType(actualValueType);
      const valueTypeCompatible = Boolean(actualValueType && isDslValueTypeAssignable(actualValueType, expectedValueType));
      if (!optionalRequirementSatisfied || !valueTypeCompatible) {
        const code = options.requireOptional && !optionalRequirementSatisfied ? "coalesce-left-not-optional" : isDslOptionalValueType(actualValueType) ? "module-optional-value-required" : "module-geometry-type-mismatch";
        addLocal(statementIndex, issue(code, baseSpan, code === "coalesce-left-not-optional"
          ? "?? の左辺は optional geometry 値である必要があります。"
          : code === "module-optional-value-required"
            ? `optional module parameter「${base}」は optional value を解決してから参照してください。`
            : `geometry reference「${base}」の型が一致しません(期待: ${expectedDiagnosticType})。`, { relatedSources: relatedForParameter(lookup.definition, lookup.parameter.index), presentation: { key: `diagnostic.${code}`, parameters: { name: base, target: base } } }));
        return semantic(null, "invalid", null, derivedRole);
      }
      return semantic(pointTarget, "resolved", null, derivedRole, actualValueType ?? undefined);
    }
    if (lookup.kind === "undefined") {
      // For an ordinary segment's simple missing endpoint, the drawable
      // compiler owns the exact dangling anchor and warning. No semantic
      // target is granted, and qualified/indexed/member references stay fatal.
      const danglingSegmentEndpoint = Boolean(authoredOperand && ownerIndex === null &&
        statement?.kind === "element" && statement.type === "line" && statement.construction === "segment" &&
        role === "pointReference" && !path.absolute && path.segments.length === 1 &&
        reference.occurrenceIndex === null && authoredOperand.postfix?.length === 1 &&
        (pointKey === "start" || pointKey === "end"));
      if (!danglingSegmentEndpoint) addLocal(statementIndex, issue("module-undefined-geometry-reference", baseSpan, `未定義のgeometry「${base}」を参照しています。`, { presentation: { key: "diagnostic.module-undefined-geometry-reference", parameters: { name: base } } }));
      return semantic(null, "undefined", null, derivedRole);
    }
    if (lookup.kind === "iteration") {
      // Only a direct body use of the same-document Module's collection
      // parameter gains line/path optional-binder authority. Match the lexical
      // parameter owner, not the loop source spelling or an instance name.
      const expectedOptionalElement = options.requireOptional === true && !pointKey &&
        options.expectedValueType?.kind === "optional" ? options.expectedValueType.valueType.kind : null;
      const geometryCollectionCoalesce = expectedOptionalElement === "line" || expectedOptionalElement === "path";
      let localModuleElementType: DslValueType | null = null;
      if (geometryCollectionCoalesce && ownerIndex !== null && input.source?.kind !== "dependency-saved" &&
          !path.absolute && path.segments.length === 1 && reference.occurrenceIndex === null) {
        const loop = statements[lookup.statementIndex];
        const source = loop?.kind === "element" && loop.type === "forGroup" && loop.forSource
          ? parseDslSourceReference(loop.forSource) : null;
        if (loop?.enclosing?.statementIndex === ownerIndex && statement?.enclosing?.statementIndex === lookup.statementIndex &&
            source?.kind === "valid" && !source.reference.path.absolute && source.reference.path.segments.length === 1 &&
            source.reference.occurrenceIndex === null && source.reference.property === null) {
          const collection = resolveModuleLexicalPath(lookup.statementIndex, ownerIndex, source.reference.path);
          const type = collection.kind === "parameter" && collection.definition.statementIndex === ownerIndex
            ? collection.parameter.parameter.valueType : null;
          const element = type?.kind === "array" ? type.elementType : null;
          if (element?.kind === "optional" && element.valueType.kind === expectedOptionalElement) {
            localModuleElementType = element;
          }
        }
      }
      const valueType = localModuleElementType ?? lookup.valueType;
      const optionalElementType = valueType?.kind === "optional" ? valueType.valueType.kind : null;
      const optionalWholeCoalesceType = expectedOptionalElement === optionalElementType &&
        (optionalElementType === "point" ||
          ((optionalElementType === "line" || optionalElementType === "path") &&
            (ownerIndex === null || localModuleElementType !== null))) ? optionalElementType : null;
      const actualInterfaceType = valueType && isDslGeometryValueType(valueType)
        ? valueType.kind
        : optionalWholeCoalesceType;
      const expectedInterfaceType = options.expectedInterfaceType ?? (expected === "point" ? "point" : "path");
      const compatible = actualInterfaceType !== null && isModuleGeometryInterfaceAssignable(actualInterfaceType, expectedInterfaceType);
      if (compatible) {
        const target: Extract<ModuleGeometrySourceTarget, { kind: "geometryValueForBinder" }> = {
          kind: "geometryValueForBinder",
          binderId: `binding:iteration:${lookup.statementId}`,
          statementId: lookup.statementId,
          statementIndex: lookup.statementIndex,
          name: lookup.name,
          sourceElementType: actualInterfaceType
        };
        referenceNameSpan = baseSpan;
        return semantic(target, "resolved", null, derivedRole, valueType);
      }
      addLocal(statementIndex, issue("module-geometry-type-mismatch", baseSpan, `「${base}」はgeometryではありません。`, {
        relatedSources: expectedRelatedSources.length ? expectedRelatedSources : relatedForLookup(lookup),
        presentation: { key: "diagnostic.module-geometry-type-mismatch", parameters: { target: base } }
      }));
      return semantic(null, "invalid", null, derivedRole);
    }
    if (lookup.kind === "forward") {
      addLocal(statementIndex, issue("module-forward-geometry-reference", baseSpan, `geometry「${base}」はこの位置より後で宣言されています。`, { relatedSources: relatedForLookup(lookup), presentation: { key: "diagnostic.module-forward-geometry-reference", parameters: { name: base } } }));
      return semantic(null, "forward", null, derivedRole);
    }
    if (lookup.kind === "ambiguous") {
      addLocal(statementIndex, issue("module-ambiguous-geometry-reference", baseSpan, `geometry「${base}」を一意に解決できません。`, { relatedSources: relatedForLookup(lookup), presentation: { key: "diagnostic.module-ambiguous-geometry-reference", parameters: { name: base } } }));
      return semantic(null, "invalid", null, derivedRole);
    }
    if (lookup.kind === "invalidOverlayTraversal") {
      addLocal(statementIndex, issue("module-geometry-type-mismatch", baseSpan, `「${lookup.name}」はparameter/iteration namespaceではありません。`, {
        relatedSources: expectedRelatedSources,
        presentation: { key: "diagnostic.module-geometry-type-mismatch", parameters: { target: lookup.name } }
      }));
      return semantic(null, "invalid", null, derivedRole);
    }
    if (lookup.kind === "invalidTraversal") {
      addLocal(statementIndex, issue("module-geometry-type-mismatch", baseSpan, `「${lookup.declaration.name}」はnamespace/containerではありません。`, {
        relatedSources: expectedRelatedSources.length ? expectedRelatedSources : relatedForLookup(lookup),
        presentation: { key: "diagnostic.module-geometry-type-mismatch", parameters: { target: lookup.declaration.name } }
      }));
      return semantic(null, "invalid", null, derivedRole);
    }
    if (lookup.declaration.kind === "carry" && lookup.declaration.statement.kind === "element") {
      const carry = lookup.declaration.statement.forCarries?.find((candidate) => candidate.name === lookup.declaration.name);
      const carryType = carry?.valueType;
      const requiredCarryType = dslRequiredValueTypeOf(carryType);
      const carryGeometryType = requiredCarryType && isDslGeometryValueType(requiredCarryType)
        ? requiredCarryType.kind
        : null;
      const compatible = carryGeometryType !== null && (
        pointKey
          ? expected === "point" && carryGeometryType !== "point" && isLineEndpointPointKey(pointKey)
          : options.expectedInterfaceType
            ? isModuleGeometryInterfaceAssignable(carryGeometryType, options.expectedInterfaceType)
            : isModuleGeometryInterfaceAssignable(carryGeometryType, expected)
      );
      if (!compatible) {
        addLocal(statementIndex, issue("module-geometry-type-mismatch", baseSpan, `carry「${base}」の型が一致しません。`, {
          presentation: { key: "diagnostic.module-geometry-type-mismatch", parameters: { target: base } }
        }));
        return semantic(null, "invalid", null, derivedRole);
      }
      const target: Extract<ModuleGeometrySourceTarget, { kind: "geometryCarry" }> = {
        kind: "geometryCarry",
        bindingId: `binding:${lookup.declaration.statementId}`,
        statementId: lookup.declaration.statementId,
        statementIndex: lookup.declaration.statementIndex,
        geometryKind: carryGeometryType!,
        ...(pointKey ? { pointKey } : {})
      };
      return semantic(target, "resolved", null, pointKey ? "derivedPoint" : role, pointKey ? { kind: "point" } : carryType ?? undefined);
    }
    if (
      lookup.kind === "resolved" &&
      lookup.declaration.kind === "geometry" &&
      lookup.declaration.statement.kind === "element" &&
      lookup.declaration.statement.construction === "mirrorCopy"
    ) {
      addLocal(statementIndex, issue(
        "mirror-copy-preview-not-referenceable",
        baseSpan,
        `mirrorCopy preview「${base}」はgeometry referenceとして利用できません。`,
        { relatedSources: relatedForDeclaration(lookup.declaration), presentation: { key: "diagnostic.mirror-copy-preview-not-referenceable", parameters: { target: base } } }
      ));
      return semantic(null, "invalid", null, derivedRole);
    }
    if (
      lookup.declaration.kind === "typedDeclaration" &&
      lookup.declaration.statement.kind === "typedDeclaration" &&
      isDslGeometryValueType(dslRequiredValueTypeOf(lookup.declaration.statement.valueType))
    ) {
      const declarationOwner = moduleOwnerIndexOf(statements, lookup.declaration.statementIndex);
      const declarationRelated = relatedForDeclaration(lookup.declaration);
      if (ownerIndex !== null && declarationOwner !== ownerIndex) {
        addLocal(statementIndex, issue("module-outer-capture", baseSpan, `module body から outer geometry「${base}」を暗黙 capture できません。`, { relatedSources: declarationRelated, presentation: { key: "diagnostic.module-outer-capture", parameters: { name: base } } }));
        return semantic(null, "outerCapture", null, derivedRole);
      }
      const value = geometryValuesByStatementIndex.get(lookup.declaration.statementIndex);
      const actualValueType = lookup.declaration.statement.valueType;
      const actualRequiredValueType = dslRequiredValueTypeOf(actualValueType);
      const actualInterfaceType = actualRequiredValueType && isDslGeometryValueType(actualRequiredValueType)
        ? actualRequiredValueType.kind
        : value?.declaredInterfaceType ?? expected;
      const target = geometryValueSourceForDeclaration(lookup.declaration, statementIndex, pointKey ?? undefined);
      if (!target) return semantic(null, "invalid", null, derivedRole);
      const expectedValueType = options.expectedValueType ?? { kind: options.expectedInterfaceType ?? (expected === "point" ? "point" : "path") } satisfies DslValueType;
      const optionalSourceRequiresResolution = isDslOptionalValueType(actualValueType) && !isDslOptionalValueType(expectedValueType);
      const compatible = pointKey
        ? (!requiresTypedPresentEndpoint || (expected === "point" && !optionalSourceRequiresResolution)) &&
          actualInterfaceType !== "point" && (isLineEndpointPointKey(pointKey)||
            expected==="point"&&role!=="lineEndpointReference"&&geometryValueSupportsDerivedPoint(lookup.declaration.statement,pointKey))
        : Boolean(!optionalSourceRequiresResolution && actualValueType && actualRequiredValueType && isDslValueTypeAssignable(actualValueType, expectedValueType));
      const optionalRequirementSatisfied = !options.requireOptional || isDslOptionalValueType(actualValueType);
      if (!compatible || !optionalRequirementSatisfied) {
        const code = options.requireOptional && !optionalRequirementSatisfied
          ? "coalesce-left-not-optional"
          : optionalSourceRequiresResolution
            ? "module-optional-value-required"
            : "module-geometry-type-mismatch";
        addLocal(statementIndex, issue(
          code,
          baseSpan,
          code === "coalesce-left-not-optional"
            ? "?? の左辺は optional geometry 値である必要があります。"
            : code === "module-optional-value-required"
              ? `optional geometry「${base}」は optional value を解決してから参照してください。`
            : `geometry reference「${base}」の型が一致しません(期待: ${expectedDiagnosticType})。`,
          {
          relatedSources: expectedRelatedSources.length ? expectedRelatedSources : declarationRelated,
          presentation: { key: `diagnostic.${code}`, parameters: { name: base, target: base } }
          }
        ));
        return semantic(null, "invalid", null, derivedRole);
      }
      return actualValueType ? semantic(target, "resolved", null, derivedRole, actualValueType) : semantic(target, "resolved", null, derivedRole);
    }
    const target = declarationGeometryTarget(lookup.declaration, stableStatementIdByIndex);
    const declarationOwner = moduleOwnerIndexOf(statements, lookup.declaration.statementIndex);
    const declarationRelated = relatedForDeclaration(lookup.declaration);
    if (lookup.kind === "resolved" && lookup.declaration.kind === "geometry" &&
        isMaterializedForGroupTemplate(statements, lookup.declaration.statementIndex)) {
      if (ownerIndex !== null && declarationOwner !== ownerIndex) {
        addLocal(statementIndex, issue("module-outer-capture", baseSpan, `module body から outer geometry「${base}」を暗黙 capture できません。`, {
          relatedSources: declarationRelated,
          presentation: { key: "diagnostic.module-outer-capture", parameters: { name: base } }
        }));
        return semantic(null, "outerCapture", null, derivedRole);
      }
      const sourceTarget = target;
      const actualInterfaceType = moduleGeometryInterfaceTypeOfElement(lookup.declaration.statement);
      const selectedMembers = pointKey?.split(".") ?? [];
      const stageSelection = input.resolveGeometryStageSelection?.({
      useStatementIndex: statementIndex,
        statementId: sourceTarget?.statementId ?? lookup.declaration.statementId,
        members: selectedMembers
      }) ?? { stagePath: ["final"], propertyPath: selectedMembers };
      const selectedProperty = stageSelection.propertyPath.join(".");
      const pointTarget = selectedProperty && expected === "point" && sourceTarget && isDerivedPointKeyForGeometryCategory(sourceTarget.category, selectedProperty)
        ? selectedProperty
        : selectedProperty ? null : undefined;
      const compatible = selectedProperty
        ? pointTarget !== null
        : Boolean(actualInterfaceType && isModuleGeometryInterfaceAssignable(actualInterfaceType, options.expectedInterfaceType ?? (expected === "point" ? "point" : "path")));
      const indexSpan = reference.occurrenceIndexRange
        ? { start: semanticSpan.start + reference.occurrenceIndexRange.start, end: semanticSpan.start + reference.occurrenceIndexRange.end }
        : null;
      const indexSemantic=reference.occurrenceIndex&&indexSpan?analyzeGeometryIndex(reference.occurrenceIndex,indexSpan):null;
      if (reference.occurrenceIndex && (!indexSemantic || indexSemantic.type?.kind !== "number")) {
        addLocal(statementIndex, issue(
          "module-collection-index-type",
          indexSpan ?? baseSpan,
          "geometry occurrence index は number 型である必要があります。"
        ));
        return semantic(null, "invalid", null, derivedRole);
      }
      if (!sourceTarget || !compatible) {
        addLocal(statementIndex, issue("module-geometry-type-mismatch", baseSpan, `geometry reference「${base}」の型が一致しません(期待: ${expectedDiagnosticType})。`, {
          relatedSources: expectedRelatedSources.length ? expectedRelatedSources : declarationRelated,
          presentation: { key: "diagnostic.module-geometry-type-mismatch", parameters: { target: base } }
        }));
        return semantic(null, "invalid", null, derivedRole);
      }
      const occurrenceTarget: Extract<ModuleGeometrySourceTarget, { kind: "forGroupOccurrence" }> = {
        kind: "forGroupOccurrence",
        statementId: sourceTarget.statementId,
        statementIndex: sourceTarget.statementIndex,
        category: sourceTarget.category,
        geometryKind: sourceTarget.geometryKind,
        expectedGeometryKind: expected === "point" ? "point" : "line",
        expectedInterfaceType: options.expectedInterfaceType ?? (expected === "point" ? "point" : "path"),
        index: indexSemantic,
        source: logicalSource?.slice(semanticSpan.start, semanticSpan.end) ?? trimmed,
        referenceSpan: semanticSpan,
        nameSpan: baseSpan,
        ...(indexSpan ? { occurrenceIndexSpan: indexSpan } : {}),
        ...(reference.occurrenceRange ? {
          occurrenceRange: {
            start: semanticSpan.start + reference.occurrenceRange.start,
            end: semanticSpan.start + reference.occurrenceRange.end
          }
        } : {}),
        ...(pointTarget ? { pointKey: pointTarget } : {}),
        ...(stageSelection.stagePath.length === 1 && stageSelection.stagePath[0] === "final" ? {} : { stagePath: stageSelection.stagePath }),
        ...(input.documentId ? { identity: qualifySemanticIdentity(input.documentId, sourceTarget.statementId) } : {})
      };
      return semantic(occurrenceTarget, "resolved", null, derivedRole);
    }
    if (!target) {
      addLocal(statementIndex, issue("module-geometry-type-mismatch", baseSpan, `「${base}」はgeometryではありません。`, {
        relatedSources: expectedRelatedSources.length ? expectedRelatedSources : declarationRelated,
        presentation: { key: "diagnostic.module-geometry-type-mismatch", parameters: { target: base } }
      }));
      return semantic(null, "invalid", null, derivedRole);
    }
    if (ownerIndex !== null && declarationOwner !== ownerIndex) {
      addLocal(statementIndex, issue("module-outer-capture", baseSpan, `module body から outer geometry「${base}」を暗黙 capture できません。`, { relatedSources: declarationRelated, presentation: { key: "diagnostic.module-outer-capture", parameters: { name: base } } }));
      return semantic(null, "outerCapture", null, derivedRole);
    }
    const stageSelection = input.resolveGeometryStageSelection?.({
      useStatementIndex: statementIndex,
      statementId: target.statementId,
      members: pointKey ? pointKey.split(".") : []
    }) ?? { stagePath: ["final"], propertyPath: pointKey ? pointKey.split(".") : [] };
    const selectedProperty = stageSelection.propertyPath.join(".");
    if (selectedProperty && !isKnownDerivedPointKey(selectedProperty)) return rejectAccessor(`geometry reference「${selectedProperty}」は既知のpoint anchorではありません。`);
    if (selectedProperty && (role === "lineReference" || role === "lineReferenceList")) return rejectAccessor("plain line referenceにはderived point accessorを指定できません。");
    if (selectedProperty && role === "lineEndpointReference" && !isLineEndpointPointKey(selectedProperty)) return rejectAccessor("line endpoint referenceにはstartまたはendを指定してください。");
    const selectedPointTarget = selectedProperty && expected === "point" && isDerivedPointKeyForGeometryCategory(target.category, selectedProperty)
      ? { ...target, pointKey: selectedProperty, stagePath: stageSelection.stagePath }
      : selectedProperty ? null : { ...target, stagePath: stageSelection.stagePath };
    const selectedRole = selectedProperty ? derivedRole : role;
    const actualInterfaceType = moduleGeometryInterfaceTypeOfElement(lookup.declaration.statement);
    const compatible = selectedProperty
      ? Boolean(selectedPointTarget)
      : options.expectedInterfaceType
        ? isModuleGeometryInterfaceAssignable(actualInterfaceType, options.expectedInterfaceType)
        : target.geometryKind === expected;
    if (!compatible) {
      addLocal(statementIndex, issue("module-geometry-type-mismatch", baseSpan, `geometry reference「${base}」の型が一致しません(期待: ${expectedDiagnosticType})。`, {
        relatedSources: expectedRelatedSources.length ? expectedRelatedSources : declarationRelated,
        presentation: { key: "diagnostic.module-geometry-type-mismatch", parameters: { target: base } }
      }));
      return { ...semantic(null, "invalid", null, selectedRole),
        rejectedTypeTarget: { ...target, stagePath: stageSelection.stagePath } };
    }
    return semantic(selectedPointTarget, "resolved", null, selectedRole,
      options.captureProvenInterface&&actualInterfaceType?{kind:selectedProperty?"point":actualInterfaceType}:undefined);
  };

  // This is an authored const initializer, not a general pure construction.
  // Resolve only the original source argument and reuse the ordinary immutable
  // reference value (including its use-site stage and source ranges).
  const resolveConstGeometryFrom = (
    statementIndex: number,
    ownerIndex: number | null,
    statement: Extract<DslStatement, { kind: "typedDeclaration" }>,
    span: DslSpan
  ): ModuleGeometryReferenceSemantic | null | undefined => {
    const expected = statement.valueType?.kind;
    const raw = statement.initializer;
    if ((expected !== "point" && expected !== "path") || !/^from\s*\(/u.test(raw)) return undefined;
    const parsed = parseDslConstructionInvocation(raw, {
      spanOffset: span.start,
      spec: constructionFor(expected, "from")!,
      allowCommonArguments: false
    });
    for (const diagnostic of parsed.diagnostics) {
      addLocal(statementIndex, issue(diagnostic.code ?? "invalid-construction-call", diagnostic.span,
        diagnostic.message, diagnostic.presentation ? { presentation: diagnostic.presentation } : {}));
    }
    const invocation = parsed.invocation;
    if (!invocation || parsed.diagnostics.length) return null;
    const tailStart = invocation.callSpan.end + 1;
    const tail = raw.slice(tailStart - span.start);
    const tailText = tail.trim();
    if (tailText) {
      const start = tailStart + tail.indexOf(tailText);
      addLocal(statementIndex, issue("trailing-token-after-call", { start, end: start + tailText.length },
        "呼び出しの「)」の後に余分なトークンがあります。",
        { presentation: { key: "diagnostic.trailing-token-after-call" } }));
      return null;
    }
    const argument = invocation.args.find(item => item.key === "source");
    if (!argument) return null;
    return resolveGeometry(statementIndex, ownerIndex, argument.value, argument.valueSpan, expected === "point" ? "point" : "line", {
      // This required value cannot read an unresolved optional owner or
      // member, and a typed path's endpoint is a point, not another path.
      expectedInterfaceType: expected, allowCoordinate: false, requirePresentTypedSource: true,
      role: expected === "point" ? "pointReference" : "lineReference"
    });
  };

  const authoredGeometryConstructionByStatementId = new Map<StatementIdentity, string>();
  const parseGeometryValueConstruction = (
    statementIndex: number,
    ownerIndex: number | null,
    rawValue: string,
    initializerSpan: DslSpan,
    expectedInterfaceType: ModuleGeometryInterfaceType,
    options: {
      scalarResolver?: (reference: { name: string; span: DslSpan }) => ModuleScalarReferenceResolution;
      bareScalarResolver?: (reference: { name: string; span: DslSpan }) => ModuleScalarReferenceResolution | null;
      geometryPropertyResolver?: (reference: ModuleGeometryPropertyReferenceInput) => ModuleGeometryPropertyReferenceResolution;
      geometryBuiltinResolver?: ModuleGeometryBuiltinReferenceResolver;
    } = {}
  ): ModuleGeometryConstructionSemantic | null => {
    const geometryPropertyResolver = options.geometryPropertyResolver ?? ((reference: ModuleGeometryPropertyReferenceInput) =>
      resolveGeometryProperty(statementIndex, ownerIndex, reference));
    const constructionName = rawValue.match(/^[A-Za-z_][A-Za-z0-9_]*/)?.[0] ?? "";
    const selectedSpec = constructionSpecsFor(constructionName).find((candidate) =>
      isModuleGeometryInterfaceAssignable(
        moduleGeometryInterfaceTypeOfConstruction(candidate.category, candidate),
        expectedInterfaceType
      )
    );
    const parsed = parseDslConstructionInvocation(rawValue, {
      spanOffset: initializerSpan.start,
      ...(selectedSpec ? { spec: selectedSpec } : {})
    });
    for (const diagnostic of parsed.diagnostics) {
      addLocal(statementIndex, issue(
        diagnostic.code ?? "invalid-construction-call",
        diagnostic.span,
        diagnostic.message,
        diagnostic.presentation ? { presentation: diagnostic.presentation } : {}
      ));
    }
    const invocation = parsed.invocation;
    if (!invocation || invocation.categories.length === 0) return null;
    const authored = statements[statementIndex];
    const authoredSpan = authored?.kind === "typedDeclaration" ? authored.payloadSpans.initializer : undefined;
    if (authoredSpan?.start === initializerSpan.start && authoredSpan.end === initializerSpan.end &&
        invocation.callSpan.end === initializerSpan.start + rawValue.trimEnd().length - 1 &&
        !parsed.diagnostics.length && invocation.pureValueInterface === expectedInterfaceType) {
      authoredGeometryConstructionByStatementId.set(statementIdAt(stableStatementIdByIndex, statementIndex), invocation.construction);
    }
    const constructionSpan = invocation.constructionSpan;
    const selectedArgumentNames = new Set((selectedSpec?.args ?? []).map((argument) => argument.arg));
    const drawableMetadataNames = new Set(commonArgSpecs.map((argument) => argument.arg));
    for (const argument of invocation.args) {
      if (argument.key !== null && drawableMetadataNames.has(argument.key) && !selectedArgumentNames.has(argument.key)) {
        addLocal(statementIndex, issue(
          "geometry-value-drawable-metadata",
          argument.keySpan ?? argument.valueSpan,
          `geometry value construction「${invocation.construction}」には drawable metadata または未対応の引数を指定できません。`,
          { presentation: { key: "diagnostic.geometry-value-drawable-metadata", parameters: { construction: invocation.construction } } }
        ));
      }
    }
    if (!invocation.pureValueInterface) {
      addLocal(statementIndex, issue(
        "geometry-value-unsupported-construction",
        constructionSpan,
        `construction「${invocation.construction}」の pure geometry value runtime はこのSliceでは未対応です。`,
        { presentation: { key: "diagnostic.geometry-value-unsupported-construction", parameters: { construction: invocation.construction } } }
      ));
      return null;
    }
    const source = input.logicalTextByStatementIndex?.get(statementIndex) ?? rawValue;
    const argument = (name: string) => invocation.args.find((candidate) => candidate.key === name);
    const xArgument = argument("x");
    const yArgument = argument("y");
    const fromArgument = argument("from");
    const sourceArgument = argument("source");
    const line1Argument = argument("line1");
    const line2Argument = argument("line2");
    const firstArgument = argument("first");
    const secondArgument = argument("second");
    const kindArgument = argument("kind");
    const lineArgument = argument("line");
    const baseArgument = argument("base");
    const distanceArgument = argument("distance");
    const ratioArgument = argument("ratio");
    const sourcesArgument = argument("sources");
    const pathsArgument = argument("paths");
    const centerArgument = argument("center");
    const point1Argument = argument("point1");
    const point2Argument = argument("point2");
    const point3Argument = argument("point3");
    const radiusArgument = argument("radius");
    const startArgument = argument("start");
    const endArgument = argument("end");
    const angleArgument = argument("angle");
    const curveSideArgument = argument("curveSide");
    const lengthArgument = argument("length");
    const startAngleArgument = argument("startAngle");
    const startLengthArgument = argument("startLength");
    const endAngleArgument = argument("endAngle");
    const endLengthArgument = argument("endLength");
    const directionArgument = argument("direction");
    const intermediatesArgument = argument("intermediates");
    const pointsArgument = argument("points");
    const closedArgument = argument("closed");
    const sideArgument = argument("side");
    const suppressTrimWarningsArgument = argument("suppressTrimWarnings");
    const scalarForSpan = (
      valueSpan: DslSpan | null | undefined,
      expectedType: ScalarType | null,
      defaultValue: string
    ) => valueSpan
      ? analyzeExpression(
          statementIndex,
          ownerIndex,
          source.slice(valueSpan.start, valueSpan.end),
          valueSpan,
          expectedType,
          options.scalarResolver ?? ((reference) => resolveSourceScalar(statementIndex, ownerIndex, reference.name, ownerIndex, reference.span)),
          options.bareScalarResolver,
          geometryPropertyResolver,
          options.geometryBuiltinResolver
        )
      : analyzeExpression(
          statementIndex,
          ownerIndex,
          defaultValue,
          { start: constructionSpan.end, end: constructionSpan.end + defaultValue.length },
          expectedType,
          options.scalarResolver ?? ((reference) => resolveSourceScalar(statementIndex, ownerIndex, reference.name, ownerIndex, reference.span)),
          options.bareScalarResolver,
          geometryPropertyResolver,
          options.geometryBuiltinResolver
        );
    const checkedArguments = new Map<string, ModuleScalarExpressionSemantic | null>();
    const bezierKnots = invocation.construction === "bezier" && intermediatesArgument
      ? parseBezierKnots(source, intermediatesArgument.valueSpan).knots : [];
    const knotsUseParent = bezierKnots.some(knot => bezierKnotScalarArguments(knot.args)
      .some(arg => hasBezierParentLocalArgument(arg.value, input.stagedRootScalarReferenceRoles)));
    const spec = invocation.category ? constructionFor(invocation.category, invocation.construction) : null;
    if (spec && invocation.args.some(arg => arg.value.includes("."))) {
      const slots = geometryLocalArgumentParameters(spec);
      const authored = invocation.args.filter(arg => arg.key && slots.has(arg.key));
      if (knotsUseParent || authored.some(arg => containsCallLocalArgument(parseCallLocalArgumentExpression(arg.value, undefined, input.stagedRootScalarReferenceRoles)))) {
        const earlier = new Map<string, ModuleScalarExpressionSemantic>();
        for (const arg of authored) {
          if (!arg.key || authored.filter(other => other.key === arg.key).length !== 1) continue;
          const checked = analyzeExpression(
            statementIndex, ownerIndex, source.slice(arg.valueSpan.start, arg.valueSpan.end), arg.valueSpan, { kind: "number" },
            options.scalarResolver ?? (reference => resolveSourceScalar(statementIndex, ownerIndex, reference.name, ownerIndex, reference.span)),
            options.bareScalarResolver, geometryPropertyResolver, options.geometryBuiltinResolver, [], earlier
          );
          checkedArguments.set(arg.key, checked);
          if (checked?.type?.kind === "number") earlier.set(arg.key, checked);
        }
      }
    }
    const scalar = (
      candidate: typeof xArgument,
      expectedType: ScalarType | null,
      defaultValue: string
    ) => expectedType?.kind === "number" && candidate?.key && checkedArguments.has(candidate.key)
      ? checkedArguments.get(candidate.key) ?? null
      : scalarForSpan(candidate?.valueSpan, expectedType, defaultValue);
    const placement = () => {
      const hasDistance = Boolean(distanceArgument);
      const hasRatio = Boolean(ratioArgument);
      if (!hasDistance && !hasRatio) {
        addLocal(statementIndex, issue(
          "geometry-value-placement-required",
          constructionSpan,
          `construction「${invocation.construction}」にはdistanceまたはratioのいずれか一方が必要です。`,
          { presentation: { key: "diagnostic.geometry-value-placement-required", parameters: { construction: invocation.construction } } }
        ));
        return null;
      }
      if (hasDistance === hasRatio) return null;
      const selected = hasDistance ? distanceArgument : ratioArgument;
      const value = selected ? scalar(selected, { kind: "number" }, "0") : null;
      return value ? { kind: hasDistance ? "distance" as const : "ratio" as const, value } : null;
    };
    const collectionInput = (candidate: typeof xArgument, argumentName: string, interfaceType: "point" | "path") => {
      const members: ModuleGeometryReferenceSemantic[] = [];
      if (!candidate) return { members, collection: null };
      const listSpan = candidate.valueSpan;
      const listSource = source.slice(listSpan.start, listSpan.end);
      const parsed = parseGeometryArrayExpression(listSource, undefined, input.stagedRootScalarReferenceRoles);
      for (const diagnostic of parsed.diagnostics) {
        addLocal(statementIndex, issue(
          diagnostic.code,
          { start: listSpan.start + diagnostic.span.start, end: listSpan.start + diagnostic.span.end },
          diagnostic.message,
          { presentation: { key: `diagnostic.${diagnostic.code}` } }
        ));
      }
      if (parsed.diagnostics.length > 0) return { members, collection: null };
      if (parsed.expression?.kind === "literal") {
        for (const member of parsed.expression.members) {
          const memberSpan = { start: listSpan.start + member.span.start, end: listSpan.start + member.span.end };
          members.push(resolveGeometry(
            statementIndex, ownerIndex, source.slice(memberSpan.start, memberSpan.end), memberSpan,
            interfaceType === "point" ? "point" : "line",
            {
              expectedInterfaceType: interfaceType,
              allowCoordinate: interfaceType === "point",
              role: interfaceType === "point" ? "pointReference" : "lineReference",
              scalarResolver: options.scalarResolver,
              bareScalarResolver: options.bareScalarResolver,
              geometryPropertyResolver
            }
          ));
        }
        return { members, collection: null };
      }
      const collection = parsed.expression?.kind === "reference"
        ? collectionReferenceSemantic(statementIndex, ownerIndex, listSource, listSpan, {
            kind: "array", elementType: { kind: interfaceType }
          })
        : null;
      if (!collection) {
        addLocal(statementIndex, issue(
          "module-geometry-type-mismatch", listSpan,
          `${argumentName} には有効な ${interfaceType}[] を指定してください。`,
          { presentation: { key: "diagnostic.module-geometry-type-mismatch", parameters: { target: argumentName } } }
        ));
      }
      return { members, collection };
    };
    if (invocation.construction === "offset" && invocation.pureValueInterface === "point") {
      if (expectedInterfaceType !== "point") {
        addLocal(statementIndex, issue("module-geometry-type-mismatch", constructionSpan, "offset point construction は point value にのみ代入できます。", {
          presentation: { key: "diagnostic.module-geometry-type-mismatch", parameters: { target: "offset" } }
        }));
      }
      const from = fromArgument
        ? resolveGeometry(
            statementIndex,
            ownerIndex,
            source.slice(fromArgument.valueSpan.start, fromArgument.valueSpan.end),
            fromArgument.valueSpan,
            "point",
            {
              expectedInterfaceType: "point",
              allowPointOffset: true,
              allowCoordinate: true,
              role: "pointReference",
              scalarResolver: options.scalarResolver,
              bareScalarResolver: options.bareScalarResolver,
              geometryPropertyResolver: geometryPropertyResolver
            }
          )
        : geometryReference("", constructionSpan, "point", null, "invalid", null, "pointReference");
      return {
        kind: "offsetPoint",
        span: { start: constructionSpan.start, end: initializerSpan.end },
        from,
        dx: scalar(argument("dx"), { kind: "number" }, "0"),
        dy: scalar(argument("dy"), { kind: "number" }, "0")
      };
    }
    if (invocation.construction === "offset" && invocation.pureValueInterface === "path") {
      if (expectedInterfaceType !== "path") {
        addLocal(statementIndex, issue("module-geometry-type-mismatch", constructionSpan, "offset line construction は path value にのみ代入できます。", {
          presentation: { key: "diagnostic.module-geometry-type-mismatch", parameters: { target: "offset" } }
        }));
      }
      const input = collectionInput(sourcesArgument, "sources", "path");
      const offsetSideType = scalarTypeForParameterDefinition(
        getParameterDefinitions({ type: "offsetLine" } as never).find((definition) => definition.key === "side")
      );
      return {
        kind: "offsetPath",
        span: { start: constructionSpan.start, end: initializerSpan.end },
        sources: input.members,
        collection: input.collection,
        distance: scalar(argument("distance"), { kind: "number" }, "10"),
        side: offsetSideType ? scalar(sideArgument, offsetSideType, "@right") : null,
        closed: scalar(closedArgument, { kind: "boolean" }, "false"),
        suppressTrimWarnings: scalar(suppressTrimWarningsArgument, { kind: "boolean" }, "false")
      };
    }
    if (invocation.construction === "join" && invocation.pureValueInterface === "path") {
      if (expectedInterfaceType !== "path") {
        addLocal(statementIndex, issue("module-geometry-type-mismatch", constructionSpan, "join construction は path value にのみ代入できます。", {
          presentation: { key: "diagnostic.module-geometry-type-mismatch", parameters: { target: "join" } }
        }));
      }
      const input = collectionInput(pathsArgument, "paths", "path");
      return {
        kind: "joinedPath",
        span: { start: constructionSpan.start, end: initializerSpan.end },
        paths: input.members,
        collection: input.collection,
        closed: scalar(closedArgument, { kind: "boolean" }, "false")
      };
    }
    if (invocation.construction === "polar" && invocation.pureValueInterface === "point") {
      if (expectedInterfaceType !== "point") {
        addLocal(statementIndex, issue("module-geometry-type-mismatch", constructionSpan, "polar point construction は point value にのみ代入できます。", {
          presentation: { key: "diagnostic.module-geometry-type-mismatch", parameters: { target: "polar" } }
        }));
      }
      const from = fromArgument
        ? resolveGeometry(
            statementIndex,
            ownerIndex,
            source.slice(fromArgument.valueSpan.start, fromArgument.valueSpan.end),
            fromArgument.valueSpan,
            "point",
            {
              expectedInterfaceType: "point",
              allowPointOffset: true,
              allowCoordinate: false,
              role: "pointReference",
              scalarResolver: options.scalarResolver,
              bareScalarResolver: options.bareScalarResolver,
              geometryPropertyResolver: geometryPropertyResolver,
            }
          )
        : geometryReference("", constructionSpan, "point", null, "invalid", null, "pointReference");
      return {
        kind: "polarPoint",
        span: { start: constructionSpan.start, end: initializerSpan.end },
        from,
        angle: scalar(angleArgument, { kind: "number" }, "0"),
        distance: scalar(argument("distance"), { kind: "number" }, "0")
      };
    }
    if (invocation.construction === "between" && invocation.pureValueInterface === "point") {
      if (expectedInterfaceType !== "point") {
        addLocal(statementIndex, issue("module-geometry-type-mismatch", constructionSpan, "between construction は point value にのみ代入できます。", {
          presentation: { key: "diagnostic.module-geometry-type-mismatch", parameters: { target: "between" } }
        }));
      }
      const start = startArgument
        ? resolveGeometry(
            statementIndex,
            ownerIndex,
            source.slice(startArgument.valueSpan.start, startArgument.valueSpan.end),
            startArgument.valueSpan,
            "point",
            {
              expectedInterfaceType: "point",
              allowPointOffset: true,
              allowCoordinate: true,
              role: "pointReference",
              scalarResolver: options.scalarResolver,
              bareScalarResolver: options.bareScalarResolver,
              geometryPropertyResolver: geometryPropertyResolver,
            }
          )
        : geometryReference("", constructionSpan, "point", null, "invalid", null, "pointReference");
      const end = endArgument
        ? resolveGeometry(
            statementIndex,
            ownerIndex,
            source.slice(endArgument.valueSpan.start, endArgument.valueSpan.end),
            endArgument.valueSpan,
            "point",
            {
              expectedInterfaceType: "point",
              allowPointOffset: true,
              allowCoordinate: true,
              role: "pointReference",
              scalarResolver: options.scalarResolver,
              bareScalarResolver: options.bareScalarResolver,
              geometryPropertyResolver: geometryPropertyResolver,
            }
          )
        : geometryReference("", constructionSpan, "point", null, "invalid", null, "pointReference");
      const selectedPlacement = placement();
      return selectedPlacement
        ? {
            kind: "between",
            span: { start: constructionSpan.start, end: initializerSpan.end },
            start,
            end,
            placement: selectedPlacement
          }
        : null;
    }
    if (invocation.construction === "onLine" && invocation.pureValueInterface === "point") {
      if (expectedInterfaceType !== "point") {
        addLocal(statementIndex, issue("module-geometry-type-mismatch", constructionSpan, "onLine construction は point value にのみ代入できます。", {
          presentation: { key: "diagnostic.module-geometry-type-mismatch", parameters: { target: "onLine" } }
        }));
      }
      const from = fromArgument
        ? resolveGeometry(
            statementIndex,
            ownerIndex,
            source.slice(fromArgument.valueSpan.start, fromArgument.valueSpan.end),
            fromArgument.valueSpan,
            "point",
            {
              expectedInterfaceType: "point",
              allowCoordinate: false,
              role: "lineEndpointReference",
              scalarResolver: options.scalarResolver,
              bareScalarResolver: options.bareScalarResolver,
              geometryPropertyResolver: geometryPropertyResolver,
            }
          )
        : geometryReference("", constructionSpan, "point", null, "invalid", null, "lineEndpointReference");
      const line = wholePathReferenceForEndpoint(from);
      const endpointKey = from.target
        ? unwrapModuleGeometrySourceTarget(from.target).pointKey === "end" ? "end" as const : "start" as const
        : (() => {
            const rawFrom = fromArgument ? source.slice(fromArgument.valueSpan.start, fromArgument.valueSpan.end).trim() : "";
            const parsedFrom = parseDslSourceReference(rawFrom);
            return parsedFrom.kind === "valid" && parsedFrom.reference.property === "end" ? "end" as const : "start" as const;
          })();
      const selectedPlacement = placement();
      return selectedPlacement
        ? {
            kind: "onLine",
            span: { start: constructionSpan.start, end: initializerSpan.end },
            from,
            line,
            endpointKey,
            placement: selectedPlacement
          }
        : null;
    }
    if (invocation.construction === "intersection" && invocation.pureValueInterface === "point") {
      if (expectedInterfaceType !== "point") {
        addLocal(statementIndex, issue("module-geometry-type-mismatch", constructionSpan, "intersection construction は point value にのみ代入できます。", {
          presentation: { key: "diagnostic.module-geometry-type-mismatch", parameters: { target: "intersection" } }
        }));
      }
      const line = (candidate: typeof line1Argument) => candidate
        ? resolveGeometry(
            statementIndex,
            ownerIndex,
            source.slice(candidate.valueSpan.start, candidate.valueSpan.end),
            candidate.valueSpan,
            "line",
            {
              expectedInterfaceType: "path",
              allowCoordinate: false,
              role: "lineReference",
              scalarResolver: options.scalarResolver,
              bareScalarResolver: options.bareScalarResolver,
              geometryPropertyResolver: geometryPropertyResolver,
            }
          )
        : geometryReference("", constructionSpan, "line", null, "invalid", null, "lineReference");
      return {
        kind: "intersection",
        span: { start: constructionSpan.start, end: initializerSpan.end },
        line1: line(line1Argument),
        line2: line(line2Argument),
        index: scalar(argument("index"), { kind: "number" }, "0"),
        extensions: scalar(argument("extensions"), { kind: "boolean" }, "false")
      };
    }
    if (invocation.construction === "commonTangent" && invocation.pureValueInterface === "line") {
      if (expectedInterfaceType !== "line" && expectedInterfaceType !== "path") {
        addLocal(statementIndex, issue("module-geometry-type-mismatch", constructionSpan, "commonTangent construction は line または path value にのみ代入できます。", {
          presentation: { key: "diagnostic.module-geometry-type-mismatch", parameters: { target: "commonTangent" } }
        }));
      }
      const line = (candidate: typeof firstArgument) => candidate
        ? resolveGeometry(
            statementIndex,
            ownerIndex,
            source.slice(candidate.valueSpan.start, candidate.valueSpan.end),
            candidate.valueSpan,
            "line",
            {
              expectedInterfaceType: "path",
              allowCoordinate: false,
              role: "lineReference",
              scalarResolver: options.scalarResolver,
              bareScalarResolver: options.bareScalarResolver,
              geometryPropertyResolver: geometryPropertyResolver,
            }
          )
        : geometryReference("", constructionSpan, "line", null, "invalid", null, "lineReference");
      const tangentKindType = scalarTypeForParameterDefinition(
        getParameterDefinitions({ type: "commonTangentLine" } as never).find((definition) => definition.key === "kind")
      );
      const sideType = scalarTypeForParameterDefinition(
        getParameterDefinitions({ type: "commonTangentLine" } as never).find((definition) => definition.key === "side")
      );
      return {
        kind: "commonTangent",
        span: { start: constructionSpan.start, end: initializerSpan.end },
        first: line(firstArgument),
        second: line(secondArgument),
        tangentKind: kindArgument && tangentKindType ? scalar(kindArgument, tangentKindType, "@external") : null,
        side: sideArgument && sideType ? scalar(sideArgument, sideType, "@left") : null
      };
    }
    if (invocation.construction === "tangentOffset" && invocation.pureValueInterface === "point") {
      if (expectedInterfaceType !== "point") {
        addLocal(statementIndex, issue("module-geometry-type-mismatch", constructionSpan, "tangentOffset construction は point value にのみ代入できます。", {
          presentation: { key: "diagnostic.module-geometry-type-mismatch", parameters: { target: "tangentOffset" } }
        }));
      }
      const line = lineArgument
        ? resolveGeometry(
            statementIndex,
            ownerIndex,
            source.slice(lineArgument.valueSpan.start, lineArgument.valueSpan.end),
            lineArgument.valueSpan,
            "line",
            {
              expectedInterfaceType: "path",
              allowCoordinate: false,
              role: "lineReference",
              scalarResolver: options.scalarResolver,
              bareScalarResolver: options.bareScalarResolver,
              geometryPropertyResolver: geometryPropertyResolver,
            }
          )
        : geometryReference("", constructionSpan, "line", null, "invalid", null, "lineReference");
      const base = baseArgument
        ? resolveGeometry(
            statementIndex,
            ownerIndex,
            source.slice(baseArgument.valueSpan.start, baseArgument.valueSpan.end),
            baseArgument.valueSpan,
            "point",
            {
              expectedInterfaceType: "point",
              allowCoordinate: true,
              role: "pointReference",
              scalarResolver: options.scalarResolver,
              bareScalarResolver: options.bareScalarResolver,
              geometryPropertyResolver: geometryPropertyResolver,
            }
          )
        : geometryReference("", constructionSpan, "point", null, "invalid", null, "pointReference");
      const curveSideType = scalarTypeForParameterDefinition(
        getParameterDefinitions({ type: "lineTangentOffsetPoint" } as never).find((definition) => definition.key === "curveSide")
      );
      const curveSide = curveSideArgument && curveSideType
        ? scalar(curveSideArgument, curveSideType, "@convex")
        : null;
      return {
        kind: "tangentOffset",
        span: { start: constructionSpan.start, end: initializerSpan.end },
        line,
        base,
        angle: curveSide ? null : scalar(angleArgument, { kind: "number" }, "0"),
        curveSide,
        distance: scalar(distanceArgument, { kind: "number" }, "0")
      };
    }
    if (invocation.construction === "bezierExtremePoint" && invocation.pureValueInterface === "point") {
      if (expectedInterfaceType !== "point") {
        addLocal(statementIndex, issue("module-geometry-type-mismatch", constructionSpan, "bezierExtremePoint construction は point value にのみ代入できます。", {
          presentation: { key: "diagnostic.module-geometry-type-mismatch", parameters: { target: "bezierExtremePoint" } }
        }));
      }
      const sourceReference = sourceArgument
        ? resolveGeometry(
            statementIndex,
            ownerIndex,
            source.slice(sourceArgument.valueSpan.start, sourceArgument.valueSpan.end),
            sourceArgument.valueSpan,
            "line",
            {
              expectedInterfaceType: "path",
              allowCoordinate: false,
              role: "lineReference",
              scalarResolver: options.scalarResolver,
              bareScalarResolver: options.bareScalarResolver,
              geometryPropertyResolver: geometryPropertyResolver,
            }
          )
        : geometryReference("", constructionSpan, "line", null, "invalid", null, "lineReference");
      return {
        kind: "bezierExtremePoint",
        span: { start: constructionSpan.start, end: initializerSpan.end },
        source: sourceReference,
        segmentIndex: scalar(argument("segmentIndex"), { kind: "number" }, "0"),
        direction: scalar(directionArgument, { kind: "number" }, "0")
      };
    }
    if (invocation.construction === "bezierBulgePoint" && invocation.pureValueInterface === "point") {
      if (expectedInterfaceType !== "point") {
        addLocal(statementIndex, issue("module-geometry-type-mismatch", constructionSpan, "bezierBulgePoint construction は point value にのみ代入できます。", {
          presentation: { key: "diagnostic.module-geometry-type-mismatch", parameters: { target: "bezierBulgePoint" } }
        }));
      }
      const sourceReference = sourceArgument
        ? resolveGeometry(
            statementIndex,
            ownerIndex,
            source.slice(sourceArgument.valueSpan.start, sourceArgument.valueSpan.end),
            sourceArgument.valueSpan,
            "line",
            {
              expectedInterfaceType: "path",
              allowCoordinate: false,
              role: "lineReference",
              scalarResolver: options.scalarResolver,
              bareScalarResolver: options.bareScalarResolver,
              geometryPropertyResolver: geometryPropertyResolver,
            }
          )
        : geometryReference("", constructionSpan, "line", null, "invalid", null, "lineReference");
      return {
        kind: "bezierBulgePoint",
        span: { start: constructionSpan.start, end: initializerSpan.end },
        source: sourceReference,
        segmentIndex: scalar(argument("segmentIndex"), { kind: "number" }, "0")
      };
    }
    if (invocation.pureValueInterface === "point") {
      if (expectedInterfaceType !== "point") {
        addLocal(statementIndex, issue("module-geometry-type-mismatch", constructionSpan, "coordinate construction は point value にのみ代入できます。", {
          presentation: { key: "diagnostic.module-geometry-type-mismatch", parameters: { target: "coordinate" } }
        }));
      }
      return { kind: "coordinate", span: { start: constructionSpan.start, end: initializerSpan.end }, x: scalar(xArgument, { kind: "number" }, "0"), y: scalar(yArgument, { kind: "number" }, "0") };
    }
    if (invocation.construction === "through" && invocation.pureValueInterface === "path") {
      if (expectedInterfaceType !== "path") {
        addLocal(statementIndex, issue("module-geometry-type-mismatch", constructionSpan, "through construction は path value にのみ代入できます。", {
          presentation: { key: "diagnostic.module-geometry-type-mismatch", parameters: { target: "through" } }
        }));
      }
      const point = (candidate: typeof point1Argument) => candidate
        ? resolveGeometry(
            statementIndex,
            ownerIndex,
            source.slice(candidate.valueSpan.start, candidate.valueSpan.end),
            candidate.valueSpan,
            "point",
            {
              expectedInterfaceType: "point",
              allowCoordinate: true,
              role: "pointReference",
              scalarResolver: options.scalarResolver,
              bareScalarResolver: options.bareScalarResolver,
              geometryPropertyResolver: geometryPropertyResolver,
            }
          )
        : geometryReference("", constructionSpan, "point", null, "invalid", null, "pointReference");
      return {
        kind: "through",
        span: { start: constructionSpan.start, end: initializerSpan.end },
        point1: point(point1Argument),
        point2: point(point2Argument),
        point3: point(point3Argument),
        start: scalar(startArgument, { kind: "number" }, "0"),
        end: scalar(endArgument, { kind: "number" }, "90")
      };
    }
    if (invocation.construction === "arc" && invocation.pureValueInterface === "path") {
      if (expectedInterfaceType !== "path") {
        addLocal(statementIndex, issue("module-geometry-type-mismatch", constructionSpan, "arc construction は path value にのみ代入できます。", {
          presentation: { key: "diagnostic.module-geometry-type-mismatch", parameters: { target: "arc" } }
        }));
      }
      const center = centerArgument
        ? resolveGeometry(
            statementIndex,
            ownerIndex,
            source.slice(centerArgument.valueSpan.start, centerArgument.valueSpan.end),
            centerArgument.valueSpan,
            "point",
            {
              expectedInterfaceType: "point",
              allowCoordinate: true,
              role: "coordinatePoint",
              scalarResolver: options.scalarResolver,
              bareScalarResolver: options.bareScalarResolver,
              geometryPropertyResolver: geometryPropertyResolver,
            }
          )
        : geometryReference("", constructionSpan, "point", null, "invalid", null, "coordinatePoint");
      const arcDirectionType = scalarTypeForParameterDefinition(
        getParameterDefinitions({ type: "arcLine", intermediatePoints: [] } as never).find((definition) => definition.key === "direction")
      );
      return {
        kind: "arc",
        span: { start: constructionSpan.start, end: initializerSpan.end },
        center,
        radius: scalar(radiusArgument, { kind: "number" }, "30"),
        start: scalar(startArgument, { kind: "number" }, "0"),
        end: scalar(endArgument, { kind: "number" }, "90"),
        direction: arcDirectionType ? scalar(directionArgument, arcDirectionType, "@counterclockwise") : null
      };
    }
    if (expectedInterfaceType !== "line" && expectedInterfaceType !== "path") {
      addLocal(statementIndex, issue("module-geometry-type-mismatch", constructionSpan, "segment construction は line または path value にのみ代入できます。", {
        presentation: { key: "diagnostic.module-geometry-type-mismatch", parameters: { target: "segment" } }
      }));
    }
    const endpoint = (candidate: typeof startArgument) => candidate
      ? resolveGeometry(
          statementIndex,
          ownerIndex,
          source.slice(candidate.valueSpan.start, candidate.valueSpan.end),
          candidate.valueSpan,
          "point",
          {
            expectedInterfaceType: "point",
            // Pure Module segments use the same identity-free point inputs
            // as other supported point consumers, not an extra drawable.
            allowPointOffset: ownerIndex !== null && invocation.construction === "segment" &&
              (expectedInterfaceType === "line" || expectedInterfaceType === "path") ? "segmentEndpoint" : false,
            allowCoordinate: true,
            role: "lineEndpointReference",
            scalarResolver: options.scalarResolver,
            bareScalarResolver: options.bareScalarResolver,
            geometryPropertyResolver: geometryPropertyResolver,
          }
      )
      : geometryReference("", constructionSpan, "point", null, "invalid", null, "lineEndpointReference");
    if (invocation.construction === "polar" && invocation.pureValueInterface === "line") {
      if (expectedInterfaceType !== "line" && expectedInterfaceType !== "path") {
        addLocal(statementIndex, issue("module-geometry-type-mismatch", constructionSpan, "polar line construction は line または path value にのみ代入できます。", {
          presentation: { key: "diagnostic.module-geometry-type-mismatch", parameters: { target: "polar" } }
        }));
      }
      const start = startArgument
        ? resolveGeometry(
            statementIndex,
            ownerIndex,
            source.slice(startArgument.valueSpan.start, startArgument.valueSpan.end),
            startArgument.valueSpan,
            "point",
            {
              expectedInterfaceType: "point",
              allowCoordinate: true,
              role: "lineEndpointReference",
              scalarResolver: options.scalarResolver,
              bareScalarResolver: options.bareScalarResolver,
              geometryPropertyResolver: geometryPropertyResolver,
            }
          )
        : geometryReference("", constructionSpan, "point", null, "invalid", null, "lineEndpointReference");
      return {
        kind: "polarLine",
        span: { start: constructionSpan.start, end: initializerSpan.end },
        start,
        angle: scalar(angleArgument, { kind: "number" }, "0"),
        length: scalar(lengthArgument, { kind: "number" }, "100")
      };
    }
    if (invocation.construction === "bezier" && invocation.pureValueInterface === "path") {
      if (expectedInterfaceType !== "path") {
        addLocal(statementIndex, issue("module-geometry-type-mismatch", constructionSpan, "bezier construction は path value にのみ代入できます。", {
          presentation: { key: "diagnostic.module-geometry-type-mismatch", parameters: { target: "bezier" } }
        }));
      }
      const priorParent = new Map<string, ModuleScalarExpressionSemantic>();
      if (intermediatesArgument) {
        for (const arg of bezierPriorParentSlots(invocation.args, intermediatesArgument.valueSpan.start, arg => arg.valueSpan.start)) {
          const checked = arg.key ? checkedArguments.get(arg.key) : null;
          if (arg.key && checked?.type?.kind === "number") priorParent.set(arg.key, checked);
        }
      }
      const intermediates = bezierKnots.map(knot => {
        const record = knot.span;
        const slots = bezierKnotScalarArguments(knot.args);
        const checked = new Map<string, ModuleScalarExpressionSemantic | null>();
        if (slots.some(arg => containsCallLocalArgument(parseCallLocalArgumentExpression(arg.value, undefined, input.stagedRootScalarReferenceRoles)))) {
          const earlier = new Map(priorParent);
          for (const { key, valueSpan } of slots) {
            if (slots.filter(other => other.key === key).length !== 1) continue;
            const value = analyzeExpression(
              statementIndex, ownerIndex, source.slice(valueSpan.start, valueSpan.end), valueSpan, { kind: "number" },
              options.scalarResolver ?? (reference => resolveSourceScalar(statementIndex, ownerIndex, reference.name, ownerIndex, reference.span)),
              options.bareScalarResolver, geometryPropertyResolver, options.geometryBuiltinResolver, [], earlier
            );
            checked.set(key, value);
            if (value?.type?.kind === "number") earlier.set(key, value);
          }
        }
        const knotScalar = (key: string, index: number, fallback: string) => checked.has(key)
          ? checked.get(key) ?? null
          : scalarForSpan(knotField(source, record, index), { kind: "number" }, fallback);
        const pointSpan = knotField(source, record, 0);
        const point = pointSpan
          ? resolveGeometry(
              statementIndex,
              ownerIndex,
              source.slice(pointSpan.start, pointSpan.end),
              pointSpan,
              "point",
              {
                expectedInterfaceType: "point",
                allowCoordinate: true,
                role: "pointReference",
                scalarResolver: options.scalarResolver,
                bareScalarResolver: options.bareScalarResolver,
                geometryPropertyResolver: geometryPropertyResolver,
              }
            )
          : geometryReference("", record, "point", null, "invalid", null, "pointReference");
        return {
          span: record,
          point,
          angle: knotScalar("angle", 1, "0"),
          incomingLength: knotScalar("incoming", 2, "30"),
          outgoingLength: knotScalar("outgoing", 3, "30")
        };
      });
      return {
        kind: "bezier",
        span: { start: constructionSpan.start, end: initializerSpan.end },
        start: endpoint(startArgument),
        end: endpoint(endArgument),
        startAngle: scalar(startAngleArgument, { kind: "number" }, "0"),
        startLength: scalar(startLengthArgument, { kind: "number" }, "30"),
        endAngle: scalar(endAngleArgument, { kind: "number" }, "0"),
        endLength: scalar(endLengthArgument, { kind: "number" }, "30"),
        intermediates
      };
    }
    if (invocation.construction === "polyline" && invocation.pureValueInterface === "path") {
      if (expectedInterfaceType !== "path") {
        addLocal(statementIndex, issue("module-geometry-type-mismatch", constructionSpan, "polyline construction は path value にのみ代入できます。", {
          presentation: { key: "diagnostic.module-geometry-type-mismatch", parameters: { target: "polyline" } }
        }));
      }
      const input = collectionInput(pointsArgument, "points", "point");
      return {
        kind: "polyline",
        span: { start: constructionSpan.start, end: initializerSpan.end },
        points: input.members,
        collection: input.collection,
        closed: scalar(closedArgument, { kind: "boolean" }, "false")
      };
    }
    return { kind: "segment", span: { start: constructionSpan.start, end: initializerSpan.end }, start: endpoint(startArgument), end: endpoint(endArgument) };
  };

  function geometryMatchOperandType(
    statementIndex: number, ownerIndex: number | null, source: string, node: ScalarExpressionAst, localTypes:ReadonlyMap<string,DslValueType|null>=new Map(), lexicalBindings:readonly CollectionControlFlowBinding[]=[]
  ): DslValueType | null | undefined {
    if (node.kind === "group") return geometryMatchOperandType(statementIndex, ownerIndex, source, node.expression,localTypes,lexicalBindings);
    const lookupIndex = extractOperandLookupIndex(statements, statementIndex);
    const scalarBindingFor=(name:string)=>{
      const path=parseDslReferenceToken(name);
      if(path.absolute||path.segments.length!==1)return null;
      const nearest=[...lexicalBindings].reverse().find(binding=>binding.name===name);
      return nearest?.type??null;
    };
    let declared: DslValueType | null | undefined;
    if (node.kind === "reference") {
      if(localTypes.has(node.name))return localTypes.get(node.name);
      const scalar=scalarBindingFor(node.name);if(scalar)return scalar;
      const local=geometryMatchBindingForPath(statementIndex,node.name);
      if(local?.geometry)return {kind:local.geometry.sourceElementType};
      if(local)return null;
      const path = parseDslReferenceToken(node.name);
      const lookup = resolveModuleLexicalPath(lookupIndex, ownerIndex, path);
      if (lookup.kind === "parameter") declared = lookup.parameter.parameter.valueType;
      else if (lookup.kind === "resolved" && lookup.declaration.statement.kind === "typedDeclaration") declared = lookup.declaration.statement.valueType;
      else if(lookup.kind==="resolved"&&lookup.declaration.statement.kind==="element"){
        const type=moduleGeometryInterfaceTypeOfElement(lookup.declaration.statement);
        if(type)declared={kind:type};
      }
    } else if (node.kind === "referenceAccess" && node.receiver.kind === "reference") {
      if(scalarBindingFor(node.receiver.name)||localTypes.has(node.receiver.name))return null;
      const loopAccess=projectAuthoredLoopMember(node);
      const loopTarget=loopAccess&&resolveLoopMemberSourceTarget(sourceNamespace,statements,stableStatementIdByIndex,statementIndex,loopAccess);
      if(loopTarget)return loopTarget.projectedType;
      const operand=parseDslAuthoredGeometryOperandReference(source.slice(node.span.start,node.span.end));
      if(operand?.property==="start"||operand?.property==="end"){
        const endpoint=node.postfix.at(-1);
        if(endpoint?.kind==="geometry"){
          const prefix=node.postfix.slice(0,-1);
          const receiver:ScalarExpressionAst=prefix.length?{...node,postfix:prefix,span:{start:node.span.start,end:endpoint.markerRange.start}}:node.receiver;
          const owner=dslRequiredValueTypeOf(geometryMatchOperandType(statementIndex,ownerIndex,source,receiver,localTypes,lexicalBindings));
          if(isDslGeometryValueType(owner)&&(owner.kind==="line"||owner.kind==="path"))return {kind:"point"};
        }
      }
      const [member] = node.postfix;
      if (geometryMatchScalarBindingForPath(statementIndex,node.receiver.name)) return null;
      if (node.postfix.length === 1 && member?.kind === "member" && !member.optional) {
        const qualified = resolveAuthoredInstanceExport(lookupIndex, ownerIndex, node.receiver, member);
        const exported = qualified && qualifiedScalarExportFor(qualified);
        if (exported?.kind === "geometry") declared = exported.declaredValueType;
      }
      if(!declared&&node.postfix.every(part=>part.kind==="member"&&!part.optional)){
        const record=recordSourceLookup(lookupIndex,ownerIndex,node.receiver.name,node.receiver.nameSpan);
        if(record.kind==="record"&&!isDslOptionalValueType(record.valueType)){
          const field=recordMemberFor(record,node.postfix.map(part=>part.kind==="member"?part.name:"").join("."));
          declared=field?.valueType;
        }
      }
    }
    // Receiver syntax is not a second geometry type system. Ask the common
    // operand resolver for its checked interface (including indexed values,
    // generated occurrences, derived points and qualified members). A failed
    // type probe is not an authored diagnostic; the eventual typed expression
    // owner reports its actual error once.
    if(!declared&&(node.kind==="referenceAccess"||node.kind==="collectionIndex"||node.kind==="geometryProperty")){
      if((node.kind==="collectionIndex"&&scalarBindingFor(node.name))||(node.kind==="geometryProperty"&&scalarBindingFor(node.elementName)))return null;
      const previous=sourceCollectionProofDiagnostics;
      try{
        for(const kind of ["point","path"] as const){
          const diagnostics:LocalDiagnostic[]=[];
          sourceCollectionProofDiagnostics=diagnostics;
          const reference=resolveGeometry(statementIndex,ownerIndex,source.slice(node.span.start,node.span.end),node.span,kind,{
            expectedInterfaceType:kind,captureProvenInterface:true,allowCoordinate:false,
            scalarMatchBinders:lexicalBindings,role:kind==="point"?"pointReference":"lineReference"
          });
          const proven=reference.valueType;
          if(reference.target&&!diagnostics.length&&(reference.resolution==="resolved"||reference.resolution==="deferred")&&
            isDslGeometryValueType(dslRequiredValueTypeOf(proven)))return proven;
        }
      }finally{sourceCollectionProofDiagnostics=previous;}
    }
    if(node.kind==="call"){
      const specs=constructionSpecsFor(node.name).filter(spec=>spec.pureValueInterface);
      const interfaces=new Set(specs.map(spec=>spec.pureValueInterface!));
      const matched=interfaces.size>1?new Set(specs.filter(spec=>
        parseDslConstructionInvocation(source.slice(node.span.start,node.span.end),{spec,allowCommonArguments:false}).diagnostics.length===0
      ).map(spec=>spec.pureValueInterface!)):interfaces;
      if(matched.size===1)declared={kind:[...matched][0]!};
    }
    if(node.kind==="pointOffset")declared={kind:"point"};
    if(node.kind==="valueIf"||node.kind==="valueMatch"){
      const scrutinee=node.kind==="valueMatch"?geometryMatchOperandType(statementIndex,ownerIndex,source,node.scrutinee,localTypes,lexicalBindings):null;
      const branches=node.kind==="valueIf"?[{expression:node.thenBranch,locals:localTypes,bindings:lexicalBindings},{expression:node.elseBranch,locals:localTypes,bindings:lexicalBindings}]
        :node.arms.map(arm=>{
          const type=dslRequiredValueTypeOf(scrutinee)??null;
          const binder=arm.binder?{name:arm.binder,bindingId:optionalMatchBinderId(node.span.start,arm.labelSpan.start,arm.binderSpan?.start??arm.labelSpan.end),type:scalarTypeOfDslValueType(type)}:null;
          return {expression:arm.expression,locals:arm.binder?new Map([...localTypes,[arm.binder,type]]):localTypes,bindings:binder?[...lexicalBindings,binder]:lexicalBindings};
        });
      let kind:ModuleGeometryInterfaceType|undefined,optional=false;
      for(const {expression,locals,bindings} of branches){
        let branch=expression;
        while(branch?.kind==="group")branch=branch.expression;
        if(!branch||branch.kind==="noneLiteral"){optional=true;continue;}
        const t=geometryMatchOperandType(statementIndex,ownerIndex,source,branch,locals,bindings),required=dslRequiredValueTypeOf(t);
        if(!isDslGeometryValueType(required))return null;
        if(!kind)kind=required.kind;
        else if(isModuleGeometryInterfaceAssignable(kind,required.kind))kind=required.kind;
        else if(!isModuleGeometryInterfaceAssignable(required.kind,kind))return null;
        optional||=isDslOptionalValueType(t);
      }
      if(kind)declared=optional?{kind:"optional",valueType:{kind}}:{kind};
    }
    if(node.kind==="binary"&&node.operator==="??")
      declared=dslCoalesceResultType(geometryMatchOperandType(statementIndex,ownerIndex,source,node.left,localTypes,lexicalBindings),geometryMatchOperandType(statementIndex,ownerIndex,source,node.right,localTypes,lexicalBindings));
    return declared;
  }

  function optionalGeometryMatchSource(
    statementIndex:number,ownerIndex:number|null,source:string,node:ScalarExpressionAst,binders?:readonly CollectionControlFlowBinding[]
  ):ModuleGeometryReferenceSemantic|null{
    if(node.kind==="group")return optionalGeometryMatchSource(statementIndex,ownerIndex,source,node.expression,binders);
    const lexicalBindings=[...(geometryMatchScopes.get(statementIndex)??[]),...(binders??[])];
    const declared=geometryMatchOperandType(statementIndex,ownerIndex,source,node,new Map(),lexicalBindings);
    const required = dslRequiredValueTypeOf(declared);
    if (!isDslOptionalValueType(declared) || !isDslGeometryValueType(required)) return null;
    if(node.kind==="valueIf"||node.kind==="valueMatch"||node.kind==="binary"&&node.operator==="??"){
      const statementId=`${statementIdAt(stableStatementIdByIndex,statementIndex)}:inline-match-scrutinee:${node.span.start}:${node.span.end}`;
      if(!inlineGeometryOperandValues.has(statementId)){
        // The scalar AST owns its nearest local bindings. Reenter that exact
        // lexical scope while analysing the detached geometry operand so a
        // scalar binder can shadow a surrounding geometry binder as well as
        // another scalar. Geometry binders are already registered by their
        // typed arm; do not replace them with the scalar checker's invalid
        // placeholder.
        const previousScope=geometryMatchScopes.get(statementIndex);
        const scalarLocals=(binders??[]).filter(binding=>binding.type&&binding.bindingId);
        geometryMatchScopes.set(statementIndex,[...(previousScope??[]),...scalarLocals]);
        let expression:ModuleGeometryValueExpressionSemantic|null;
        try{expression=parseGeometryValueExpression({
          statementIndex,ownerIndex,source,node,expectedInterfaceType:required.kind,expectedValueType:declared,
          analyzeScalar:(raw,span,type)=>analyzeExpression(statementIndex,ownerIndex,raw,span,type,
            reference=>resolveIndexedScalar(statementIndex,ownerIndex,lexicalBindings,reference),
            ownerIndex===null?undefined:reference=>resolveBodyBareScalar(statementIndex,ownerIndex,reference),
            reference=>resolveGeometryProperty(statementIndex,ownerIndex,reference)),
          resolveReference:(raw,span,options)=>resolveGeometry(statementIndex,ownerIndex,raw,span,required.kind,{
            expectedInterfaceType:required.kind,expectedValueType:options?.expectedValueType,requireOptional:options?.requireOptional,scalarMatchBinders:lexicalBindings,
            role:required.kind==="point"?"pointReference":"lineReference"}),
          parseConstruction:(raw,span,type)=>parseGeometryValueConstruction(statementIndex,ownerIndex,raw,span,type,{
            scalarResolver:reference=>resolveIndexedScalar(statementIndex,ownerIndex,lexicalBindings,reference)
          }),
          addDiagnostic:diagnostic=>addLocal(statementIndex,diagnostic)
        });}finally{
          if(previousScope)geometryMatchScopes.set(statementIndex,previousScope);
          else geometryMatchScopes.delete(statementIndex);
        }
        if(!expression)return null;
        inlineGeometryOperandValues.set(statementId,{
          statementId,statementIndex,name:"(match scrutinee)",declaredInterfaceType:required.kind,
          declaredValueType:declared,inlineMatchScrutinee:true,inlineMatchCapturedBindings:[...new Set(lexicalBindings.flatMap(binding=>binding.bindingId&&binding.type?[binding.bindingId]:[]))],
          ...(binders===undefined?{inlineMatchCaptureGeometryOwner:statementIdAt(stableStatementIdByIndex,statementIndex)}:{}),
          ownerModuleDefinitionStatementId:ownerIndex===null?null:statementIdAt(stableStatementIdByIndex,ownerIndex),
          ownerModuleDefinitionStatementIndex:ownerIndex,exported:false,initializer:null,construction:null,
          valueExpression:expression,backingTarget:null
        });
      }
      return geometryReference(source.slice(node.span.start,node.span.end),node.span,required.kind==="point"?"point":"line",{
        kind:"geometryValue",statementId,statementIndex,declaredInterfaceType:required.kind,backingTarget:null,
        ownerModuleDefinitionStatementIndex:ownerIndex,
        ownerModuleDefinitionStatementId:ownerIndex===null?null:statementIdAt(stableStatementIdByIndex,ownerIndex)
      },"resolved",null,required.kind==="point"?"pointReference":"lineReference",null,declared);
    }
    const reference = resolveGeometry(statementIndex, ownerIndex, source.slice(node.span.start,node.span.end), node.span, required.kind, {
      expectedInterfaceType: required.kind, expectedValueType: declared, requireOptional: true, allowCoordinate: false,
      role: required.kind === "point" ? "pointReference" : "lineReference"
    });
    // Qualified export resolution can be deferred to the materialized owner.
    // The checked declared optional interface remains the scrutinee's type.
    return {...reference,valueType:declared};
  };

  const parseGeometryValueExpression = ({
    statementIndex,
    ownerIndex,
    source,
    node,
    expectedInterfaceType,
    expectedValueType,
    requireOptional,
    analyzeScalar,
    resolveReference,
    parseConstruction,
    addDiagnostic
  }: {
    statementIndex: number;
    ownerIndex: number | null;
    source: string;
    node: ScalarExpressionAst;
    expectedInterfaceType: ModuleGeometryInterfaceType;
    expectedValueType?: DslValueType;
    requireOptional?: boolean;
    analyzeScalar: (raw: string, span: DslSpan, expectedType: ScalarType | null) => ModuleScalarExpressionSemantic | null;
    resolveReference: (raw: string, span: DslSpan, options?: { expectedValueType?: DslValueType; requireOptional?: boolean }) => ModuleGeometryReferenceSemantic;
    parseConstruction: (raw: string, span: DslSpan, expectedInterfaceType: ModuleGeometryInterfaceType) => ModuleGeometryConstructionSemantic | null;
    addDiagnostic: (diagnostic: ModuleScalarLocalDiagnostic) => void;
  }): ModuleGeometryValueExpressionSemantic | null => {
    const raw = source.slice(node.span.start, node.span.end);
    const isAuthoredGeometryReference = (candidate: ScalarExpressionAst): boolean =>
      candidate.kind === "referenceAccess" && Boolean(
        parseDslAuthoredGeometryOperandReference(source.slice(candidate.span.start, candidate.span.end)) ||
        projectAuthoredCollectionIndex(candidate)||projectAuthoredLoopMember(candidate)
      );
    switch (node.kind) {
      case "referenceAccess":
        if (!isAuthoredGeometryReference(node)) {
          addDiagnostic(issue("geometry-value-reference-required", node.span,
            "geometry value の分岐結果には既存の bare geometry reference または対応する construction を指定してください。", {
              presentation: { key: "diagnostic.geometry-value-reference-required" }
            }));
          return null;
        }
        return { kind: "reference", span: node.span, reference: resolveReference(raw, node.span, { expectedValueType, requireOptional }) };
      case "reference":
      case "geometryProperty":
      case "collectionIndex":
        return {
          kind: "reference",
          span: node.span,
          reference: resolveReference(raw, node.span, { expectedValueType, requireOptional })
        };
      case "group":
        return parseGeometryValueExpression({
          statementIndex, ownerIndex, source, node: node.expression, expectedInterfaceType,
          expectedValueType, requireOptional, analyzeScalar, resolveReference, parseConstruction, addDiagnostic
        });
      case "pointOffset": {
        if (expectedInterfaceType !== "point" || requireOptional) {
          addDiagnostic(issue("module-geometry-type-mismatch", node.span, "座標オフセットの結果は point です。", {
            presentation: { key: "diagnostic.module-geometry-type-mismatch", parameters: { target: "point" } }
          }));
          return null;
        }
        let fromNode = node.from;
        while (fromNode.kind === "group") fromNode = fromNode.expression;
        if (fromNode.kind !== "reference" && fromNode.kind !== "geometryProperty" && fromNode.kind !== "collectionIndex" &&
            !isAuthoredGeometryReference(fromNode)) {
          addDiagnostic(issue("geometry-value-reference-required", fromNode.span, "座標オフセットの左辺には point 値への参照が必要です。", {
            presentation: { key: "diagnostic.geometry-value-reference-required" }
          }));
          return null;
        }
        const from = resolveReference(source.slice(fromNode.span.start, fromNode.span.end), fromNode.span, {
          expectedValueType: { kind: "point" }, requireOptional: false
        });
        const component = (entry: ScalarExpressionAst): ModuleScalarExpressionSemantic | null => {
          const semantic = analyzeScalar(source.slice(entry.span.start, entry.span.end), entry.span, { kind: "number" });
          if (!semantic || node.operator === "+") return semantic;
          return { ...semantic, ast: { kind: "unary", operator: "-", span: semantic.ast.span, operand: semantic.ast } };
        };
        return {
          kind: "construction", span: node.span, valueType: { kind: "point" },
          construction: { kind: "offsetPoint", span: node.span, from, dx: component(node.dx), dy: component(node.dy) }
        };
      }
      case "noneLiteral":
        if (!isDslOptionalValueType(expectedValueType)) {
          addDiagnostic(issue(
            "optional-value-required",
            node.span,
            "none は expected optional value type がある場合にのみ使用できます。",
            { presentation: { key: "diagnostic.optional-value-required" } }
          ));
          return null;
        }
        return { kind: "none", span: node.span, valueType: expectedValueType };
      case "binary": {
        if (node.operator !== "??") {
          addDiagnostic(issue(
            "geometry-value-reference-required",
            node.span,
            "geometry value の式では ?? のみ使用できます。",
            { presentation: { key: "diagnostic.geometry-value-reference-required" } }
          ));
          return null;
        }
        const requiredValueType = dslRequiredValueTypeOf(expectedValueType);
        if (!requiredValueType || !isDslGeometryValueType(requiredValueType)) {
          addDiagnostic(issue(
            "coalesce-type-mismatch",
            node.span,
            "geometry value の ?? には geometry の underlying value type が必要です。",
            { presentation: { key: "diagnostic.coalesce-type-mismatch" } }
          ));
          return null;
        }
        const left = parseGeometryValueExpression({
          statementIndex,
          ownerIndex,
          source,
          node: node.left,
          expectedInterfaceType,
          expectedValueType: { kind: "optional", valueType: requiredValueType },
          requireOptional: true,
          analyzeScalar,
          resolveReference,
          parseConstruction,
          addDiagnostic
        });
        const right = parseGeometryValueExpression({
          statementIndex,
          ownerIndex,
          source,
          node: node.right,
          expectedInterfaceType,
          expectedValueType: requiredValueType,
          requireOptional: false,
          analyzeScalar,
          resolveReference,
          parseConstruction,
          addDiagnostic
        });
        const leftType = left?.kind === "reference" ? left.reference.valueType : left?.valueType;
        // Drawn points have an interface on their resolved source target,
        // rather than a declared value type on the reference itself.
        const authoredPointFallback = left?.kind === "reference" &&
          (left.reference.target?.kind === "geometryValueForBinder"||left.reference.target?.kind==="loopMemberGeometry") &&
          leftType?.kind === "optional" && leftType.valueType.kind === "point" &&
          right?.kind === "reference" && right.reference.resolution === "resolved" &&
          right.reference.target?.kind === "sourceGeometry" &&
          right.reference.target.geometryKind === "point" && !right.reference.target.pointKey;
        const rightType = right?.kind === "reference"
          ? right.reference.valueType ?? (authoredPointFallback ? { kind: "point" as const } : undefined)
          : right?.valueType;
        const resultType = dslCoalesceResultType(leftType, rightType);
        if (!left || !right || !resultType || !isDslValueTypeAssignable(resultType, requiredValueType)) return null;
        return { kind: "coalesce", span: node.span, left, right, valueType: resultType };
      }
      case "call": {
        const construction = parseConstruction(raw, node.span, expectedInterfaceType);
        return construction ? { kind: "construction", span: node.span, construction, valueType: expectedValueType } : null;
      }
      case "valueIf": {
        const condition = analyzeScalar(
          source.slice(node.condition.span.start, node.condition.span.end),
          node.condition.span,
          { kind: "boolean" }
        );
        const thenBranch = parseGeometryValueExpression({
          statementIndex,
          ownerIndex,
          source,
          node: node.thenBranch,
          expectedInterfaceType,
          expectedValueType,
          requireOptional,
          analyzeScalar,
          resolveReference,
          parseConstruction,
          addDiagnostic
        });
        const elseBranch = parseGeometryValueExpression({
          statementIndex,
          ownerIndex,
          source,
          node: node.elseBranch ?? { kind: "noneLiteral", span: { start: node.span.end, end: node.span.end } },
          expectedInterfaceType,
          expectedValueType,
          requireOptional,
          analyzeScalar,
          resolveReference,
          parseConstruction,
          addDiagnostic
        });
        return { kind: "if", span: node.span, condition, thenBranch, elseBranch, valueType: expectedValueType };
      }
      case "valueMatch": {
        const geometryScrutinee = optionalGeometryMatchSource(statementIndex, ownerIndex, source, node.scrutinee);
        const scrutinee = geometryScrutinee ? null : analyzeScalar(
          source.slice(node.scrutinee.span.start, node.scrutinee.span.end),
          node.scrutinee.span,
          null
        );
        const scrutineeType = geometryScrutinee?.valueType ?? scrutinee?.type;
        if (scrutineeType) {
          if (scrutineeType.kind === "optional") {
            validateOptionalMatchExhaustiveness({
              scrutineeType: scrutineeType as ScalarExpressionType,
              scrutineeSpan: node.scrutinee.span,
              matchSpan: node.span,
              arms: node.arms,
              addDiagnostic
            });
          } else {
            validateChoiceMatchExhaustiveness({
              scrutineeType: scalarTypeOfDslValueType(scrutineeType),
              scrutineeSpan: node.scrutinee.span,
              matchSpan: node.span,
              arms: node.arms,
              addDiagnostic
            });
          }
        }
        return {
          kind: "match",
          span: node.span,
          scrutinee,
          ...(geometryScrutinee ? { geometryScrutinee } : {}),
          arms: node.arms.map((arm) => ({
            label: arm.label,
            labelSpan: arm.labelSpan,
            binder: arm.binder,
            binderSpan: arm.binderSpan,
            expression: (() => {
              const parseArm = () => parseGeometryValueExpression({
                statementIndex, ownerIndex, source, node: arm.expression, expectedInterfaceType,
                expectedValueType, requireOptional, analyzeScalar, resolveReference, parseConstruction, addDiagnostic
              });
              return arm.label === "some" && arm.binder
                ? withGeometryMatchBinding(statementIndex, arm.binder,
                  optionalMatchBinderId(node.span.start, arm.labelSpan.start, arm.binderSpan?.start ?? arm.labelSpan.end),
                  dslRequiredValueTypeOf(scrutineeType), parseArm, geometryScrutinee ?? undefined)
                : parseArm();
            })()
          })),
          valueType: expectedValueType
        };
      }
      default:
        addDiagnostic(issue(
          "geometry-value-reference-required",
          node.span,
          "geometry value の分岐結果には既存の bare geometry reference または対応する construction を指定してください。",
          { presentation: { key: "diagnostic.geometry-value-reference-required" } }
        ));
        return null;
    }
  };

  function inlinePointOffsetFor(
    statementIndex: number,
    ownerIndex: number | null,
    raw: string,
    span: DslSpan
  ): ModuleGeometryValueSemantic | null {
    if (!isPointOffsetPairCandidateSource(raw)) return null;
    const source = input.logicalTextByStatementIndex?.get(statementIndex) ?? (`${" ".repeat(span.start)}${raw}`);
    let expression = parseScalarExpression(source, span, { allowPointOffsetPair: true, allowOpaqueNamedCalls: true }).ast;
    while (expression?.kind === "group") expression = expression.expression;
    if (expression?.kind !== "pointOffset") return null;
    const statementId = `${statementIdAt(stableStatementIdByIndex, statementIndex)}:inline-point-offset:${span.start}`;
    const cached = inlineGeometryOperandValues.get(statementId);
    if (cached) return cached;
    const semantic = parseGeometryValueExpression({
      statementIndex, ownerIndex, source, node: expression, expectedInterfaceType: "point",
      expectedValueType: { kind: "point" },
      analyzeScalar: (rawValue, valueSpan, expectedType) => analyzeExpression(
        statementIndex, ownerIndex, rawValue, valueSpan, expectedType,
        reference => ownerIndex === null
          ? resolveSourceScalar(statementIndex, null, reference.name, null, reference.span)
          : resolveBodyScalar(statementIndex, ownerIndex, reference),
        ownerIndex === null ? undefined : reference => resolveBodyBareScalar(statementIndex, ownerIndex, reference),
        reference => resolveGeometryProperty(statementIndex, ownerIndex, reference)
      ),
      resolveReference: (rawValue, valueSpan, options) => resolveGeometry(statementIndex, ownerIndex, rawValue, valueSpan, "point", {
        expectedInterfaceType: "point", expectedValueType: options?.expectedValueType, role: "pointReference"
      }),
      parseConstruction: (rawValue, valueSpan, type) => parseGeometryValueConstruction(statementIndex, ownerIndex, rawValue, valueSpan, type),
      addDiagnostic: diagnostic => addLocal(statementIndex, diagnostic)
    });
    if (semantic?.kind !== "construction") return null;
    const value: ModuleGeometryValueSemantic = {
      statementId, statementIndex, name: "(point offset)", declaredInterfaceType: "point",
      declaredValueType: { kind: "point" }, inlinePointOffset: true,
      ownerModuleDefinitionStatementId: ownerIndex === null ? null : statementIdAt(stableStatementIdByIndex, ownerIndex),
      ownerModuleDefinitionStatementIndex: ownerIndex, exported: false, initializer: null,
      construction: semantic.construction, valueExpression: null, backingTarget: null
    };
    inlineGeometryOperandValues.set(statementId, value);
    return value;
  }

  // Array coordinates are anonymous geometry operands, not scalar strings.
  // Register their typed point construction using the same source owner and
  // immutable geometry program as the other inline geometry operands.
  function registerCollectionCoordinate(
    statementIndex: number,
    ownerIndex: number | null,
    source: string,
    span: DslSpan,
    analyze: (raw: string, span: DslSpan) => ModuleScalarExpressionSemantic | null,
    localBindings: readonly CollectionControlFlowBinding[] = [],
    conditionalMember = false,
    authoredOperandId?: StatementIdentity
  ): void {
    const xSpan = coordinateComponent(source, span, "x");
    const ySpan = coordinateComponent(source, span, "y");
    if (!xSpan || !ySpan) return;
    // Collection lowering already assigned the operand identity, including
    // anonymous carry phases that do not own a standalone statement ID.
    // Only ordinary positional Module arguments need the legacy derivation.
    const statementId = authoredOperandId ?? (stableStatementIdByIndex.get(statementIndex)
      ? geometryArrayCoordinateSource(source.slice(span.start, span.end), statementIdAt(stableStatementIdByIndex, statementIndex), span.start)?.operandValueId
      : undefined);
    if (!statementId) return;
    if (inlineGeometryOperandValues.has(statementId)) return;
    const x = analyze(source.slice(xSpan.start, xSpan.end), xSpan);
    const y = analyze(source.slice(ySpan.start, ySpan.end), ySpan);
    if (!x || !y) return;
    const localIds = new Set(localBindings.flatMap(binding => binding.bindingId && binding.type ? [binding.bindingId] : []));
    const captures = [...new Set([x, y].flatMap(expression => expression.references.flatMap(reference =>
      reference.target?.kind === "valueForBinder" && localIds.has(reference.target.binderId) ? [reference.target.binderId] : [])))];
    inlineGeometryOperandValues.set(statementId, {
      statementId, statementIndex, name: "(collection coordinate)", declaredInterfaceType: "point",
      declaredValueType: { kind: "point" }, inlineCollectionCoordinate: true,
      ...(captures.length ? { inlineCollectionCapturedBindings: captures } : {}),
      ...(conditionalMember ? { inlineCollectionConditionalMember: true as const } : {}),
      ownerModuleDefinitionStatementId: ownerIndex === null ? null : statementIdAt(stableStatementIdByIndex, ownerIndex),
      ownerModuleDefinitionStatementIndex: ownerIndex, exported: false, initializer: null,
      construction: { kind: "coordinate", span, x, y }, valueExpression: null, backingTarget: null
    });
  }

  const geometryValueExpressionHasConstruction = (node: ScalarExpressionAst): boolean => {
    switch (node.kind) {
      case "pointOffset":
      case "call": return true;
      case "group": return geometryValueExpressionHasConstruction(node.expression);
      case "valueIf": return geometryValueExpressionHasConstruction(node.thenBranch) || (node.elseBranch ? geometryValueExpressionHasConstruction(node.elseBranch) : false);
      case "valueMatch": return node.arms.some((arm) => geometryValueExpressionHasConstruction(arm.expression));
      default: return false;
    }
  };

  const rejectRetiredMirrorCopySelector = (statementIndex:number,selector:string,span:DslSpan):boolean=>{
    if(!selector.trim().startsWith("@"))return false;
    addLocal(statementIndex,issue(legacyMirrorCopyGroupSelector.code,span,legacyMirrorCopyGroupSelector.message,
      {presentation:legacyMirrorCopyGroupSelector.presentation}));
    return true;
  };

  const resolveRootGeometry = (
    statementIndex: number,
    rawValue: string,
    span: DslSpan,
    expected: "point" | "line",
    options: Parameters<typeof resolveGeometry>[5] = {}
  ) => {
    const previous = suppressLocalDiagnostics;
    suppressLocalDiagnostics = previous || !(input.stagedRootScalarReferenceRoles && parseDslAuthoredGeometryOperandReference(rawValue));
    try {
      return resolveGeometry(statementIndex, null, rawValue, span, expected, options);
    } finally {
      suppressLocalDiagnostics = previous;
    }
  };

  const numericGeometryTargetForSourceStatement = (
    statementIndex: number,
    ownerIndex: number | null,
    statement: DslStatement | undefined,
    visiting: ReadonlySet<number> = new Set()
  ): NumericGeometryStaticTarget | null => {
    const directTarget = numericGeometryTargetForStatement(
      statement,
      { intermediatePointCount: intermediatePointCountForStatement(statement) }
    );
    if (
      statement?.kind !== "element" ||
      statement.category !== "line" ||
      statement.construction !== "split" ||
      visiting.has(statementIndex)
    ) {
      return directTarget;
    }
    const source = statement.attrs.find((attribute) => attribute.key === "source")?.value;
    const parsed = source ? parseDslSourceReference(source) : null;
    if (!parsed || parsed.kind !== "valid" || parsed.reference.property) return directTarget;
    const path = parseDslReferenceToken(parsed.reference.pathText);
    const lookup = ownerIndex === null
      ? qualifiedSourceDeclarationResolution(sourceNamespace, statementIndex, path) ?? sourceDeclarationResolution(sourceNamespace, statementIndex, parsed.reference.pathText)
      : resolveModuleLexicalPath(statementIndex, ownerIndex, path);
    let baseTarget: NumericGeometryStaticTarget | null = null;
    if (lookup.kind === "parameter") {
      const interfaceType = moduleGeometryInterfaceTypeOf(lookup.parameter.parameter.type);
      baseTarget = interfaceType ? numericGeometryStaticTargetForModuleInterface(interfaceType) : null;
    } else if (lookup.kind === "resolved" && lookup.declaration.kind === "geometry") {
      const nextVisiting = new Set(visiting);
      nextVisiting.add(statementIndex);
      baseTarget = numericGeometryTargetForSourceStatement(
        lookup.declaration.statementIndex,
        ownerIndex,
        lookup.declaration.statement,
        nextVisiting
      );
    }
    return numericGeometryStaticTargetForConstruction("line", "split", { baseTarget });
  };

  type NumericInputSlot = Extract<ModuleGeometryPropertySourceTarget, { kind: "constructionInputScalarSlot" }>;
  const ordinaryInputScopeFor=ordinaryConstructionInputScopeResolver(sourceNamespace);
  const numericInputSlotsByDefinition = new Map<number, Map<string, NumericInputSlot>>();
  const numericConstructionInputSites: NumericConstructionInputSourceSite[] = [];
  const ordinaryRootScalarSite = (statementIndex: number): boolean =>
    statements[statementIndex]?.kind === "typedDeclaration" &&
    staticSourceOwnerForStatement(sourceNamespace, statementIndex)?.boundary.kind === "root";
  // The selected-record producer already handles these exact array shapes.
  // In particular, don't apply an array-level coalesce to the selected
  // element's presence: a present array may contain an absent record.
  const directIndexedRecordSourceProof = new WeakMap<DslArraySemanticValue<GenericArraySourceTarget>, boolean>();
  const supportsDirectIndexedRecordSource = (value: DslArraySemanticValue<GenericArraySourceTarget>): boolean => {
    const existing = directIndexedRecordSourceProof.get(value);
    if (existing !== undefined) return existing;
    directIndexedRecordSourceProof.set(value, false); // Break alias cycles.
    let supported = false;
    if (value.kind === "literal") {
      supported = value.members.every(member => member.target.kind === "recordValue" ||
        (member.target.kind === "scalarValue" && member.sourceText.trim() === "none"));
    } else if (value.kind === "none") supported = true;
    else if (value.kind === "alias") {
      const source = sourceNamespace.geometryArraySemanticAnalysis?.genericValuesByStatementId.get(value.targetValueId);
      supported = source?.ownerModuleDefinitionStatementIndex === null && !!source.value && supportsDirectIndexedRecordSource(source.value);
    } else if (value.kind === "if") {
      supported = supportsDirectIndexedRecordSource(value.thenValue) && supportsDirectIndexedRecordSource(value.elseValue);
    } else if (value.kind === "match") {
      supported = value.arms.every(arm => !arm.binderId && supportsDirectIndexedRecordSource(arm.value));
    }
    directIndexedRecordSourceProof.set(value, supported);
    return supported;
  };

  const resolveGeometryProperty = (
    statementIndex: number,
    ownerIndex: number | null,
    reference: ModuleGeometryPropertyReferenceInput,
    authoredCollectionExport?: Extract<QualifiedModuleExportLookup, { kind: "deferred" }>
  ): ModuleGeometryPropertyReferenceResolution => {
    const lookupIndex = extractOperandLookupIndex(statements, statementIndex);
    const collectionAnalysis = sourceNamespace.geometryArraySemanticAnalysis;
    const scalarLocal = geometryMatchScalarBindingForPath(statementIndex, reference.elementName);
    const propertyPath=parseDslReferenceToken(reference.elementName);
    const innerScalar=!propertyPath.absolute&&reference.scalarMatchBinders?.some(binding=>binding.name===propertyPath.segments[0]&&binding.type);
    if (scalarLocal || innerScalar) return { target: null, type: null, resolution: "invalid",
      diagnostic: issue("module-geometry-type-mismatch", reference.span,
        "match の数値・文字列・真偽値の局所束縛に図形属性はありません。") };
    const collectionMatchBinder = [...(reference.collectionMatchBinders ?? [])].reverse().find((binder) =>
      binder.name === reference.elementName
    );
    if (collectionMatchBinder) return resolveCollectionMatchBinderProperty(collectionMatchBinder, reference);
    const authoredCollection = reference.authoredCollectionMember;
    const authoredIndexedQualified = authoredCollection
      ? resolveAuthoredInstanceExport(lookupIndex, ownerIndex, authoredCollection.receiver, authoredCollection.member)
      : null;
    const authoredIndexedCandidate = authoredIndexedQualified?.kind === "deferred" ? qualifiedCollectionExportFor(authoredIndexedQualified) : null;
    const authoredIndexedExport = authoredIndexedCandidate?.kind === "collection" ? authoredIndexedCandidate : null;
    // A member-shaped index can also be a Record field. A speculative
    // public-instance probe must leave that receiver to the authored resolver.
    if (authoredCollection && !authoredIndexedExport) return { target: null, type: null, resolution: "invalid" };
    const occurrenceCollectionType = (() => {
      if (authoredIndexedExport) return authoredIndexedExport.valueType;
      const path = parseDslReferenceToken(reference.elementName);
      if (path.segments.length > 1) {
        const qualified = resolveQualifiedModuleExport(lookupIndex, ownerIndex, reference.elementName, reference.elementNameSpan);
        const exported = qualified?.kind === "deferred" ? qualifiedCollectionExportFor(qualified) : null;
        if (exported?.kind === "collection") return exported.valueType;
      }
      const lookup = ownerIndex === null
        ? qualifiedSourceDeclarationResolution(sourceNamespace, lookupIndex, path) ?? sourceDeclarationResolution(sourceNamespace, lookupIndex, reference.elementName)
        : resolveModuleLexicalPath(lookupIndex, ownerIndex, path);
      if (lookup.kind === "parameter") return dslRequiredValueTypeOf(lookup.parameter.parameter.valueType);
      if (lookup.kind === "resolved" && lookup.declaration.kind === "typedDeclaration" && lookup.declaration.statement.kind === "typedDeclaration") {
        return dslRequiredValueTypeOf(lookup.declaration.statement.valueType);
      }
      if (lookup.kind === "resolved" && lookup.declaration.kind === "carry") {
        const carry = lookup.declaration.statement.kind === "element"
          ? lookup.declaration.statement.forCarries?.find((candidate) => candidate.name === lookup.declaration.name)
          : undefined;
        return dslRequiredValueTypeOf(carry?.valueType);
      }
      return null;
    })();
    const occurrenceMember = isDslArrayValueType(occurrenceCollectionType) &&
      isDslGeometryValueType(occurrenceCollectionType.elementType) ? occurrenceCollectionType.elementType.kind : null;
    const pointOccurrence = occurrenceMember === "point";
    const indexedEndpointAxis = reference.authoredIndexed ? /^(start|end)\.(x|y)$/.exec(reference.property) : null;
    if (reference.occurrenceIndex && collectionAnalysis && occurrenceMember &&
        (pointOccurrence ? (reference.property === "x" || reference.property === "y") : reference.property === "length" || indexedEndpointAxis !== null)) {
      const source = input.logicalTextByStatementIndex?.get(statementIndex);
      const indexEnd = reference.occurrenceRange?.end ?? reference.occurrenceIndexSpan?.end;
      if (source && indexEnd !== undefined) {
        const indexedSpan = { start: reference.elementNameSpan.start, end: indexEnd };
        const indexedSource = source.slice(indexedSpan.start, indexedSpan.end);
        const selected = resolveGeometry(statementIndex, ownerIndex, indexedSource, indexedSpan, pointOccurrence ? "point" : "line", {
          expectedInterfaceType: pointOccurrence ? "point" : "path",
          role: pointOccurrence ? "pointReference" : "lineReference",
          scalarMatchBinders: reference.scalarMatchBinders
        });
        if (selected.target?.kind === "collectionIndex" && selected.resolution === "resolved") {
          const pointPath = indexedEndpointAxis;
          const property = pointPath ? pointPath[2]! : reference.property;
          const pointKey = pointPath?.[1];
          const type = pointPath || numericGeometryPropertySupportedByStaticTarget(
            numericGeometryStaticTargetForModuleInterface(selected.target.elementInterfaceType),
            property
          ) ? { kind: "number" as const } : null;
          if (!type) {
            return {
              target: null,
              type: null,
              resolution: "invalid",
              diagnostic: issue(
                "module-unknown-geometry-property",
                reference.span,
                `geometry property「${reference.property}」を解決できません。`,
                { presentation: { key: "diagnostic.module-unknown-geometry-property", parameters: { property: reference.property } } }
              )
            };
          }
          return {
            target: {
              kind: "geometryCollectionIndexProperty",
              collectionValueId: selected.target.collectionValueId,
              collectionLength: selected.target.collectionLength,
              targetSourceOrder: selected.target.targetSourceOrder,
              elementInterfaceType: selected.target.elementInterfaceType,
              index: reference.occurrenceIndex,
              property,
              ...(pointKey ? { pointKey } : {}),
              ...(selected.target.stagePath ? { stagePath: selected.target.stagePath } : {}),
              referenceSpan: reference.span,
              nameSpan: reference.elementNameSpan,
              ...(reference.occurrenceRange ? { occurrenceRange: reference.occurrenceRange } : {})
            },
            type,
            resolution: "resolved"
          };
        }
        if (selected.target?.kind === "collectionIndex" && selected.resolution !== "resolved") {
          return { target: null, type: null, resolution: "invalid" };
        }
        if (!selected.target && selected.resolution !== "resolved") {
          return { target: null, type: null, resolution: selected.resolution };
        }
      }
    }
    if (reference.property === "length" && !reference.occurrenceIndex && collectionAnalysis) {
      const qualified = authoredCollectionExport ?? resolveQualifiedModuleExport(lookupIndex, ownerIndex, reference.elementName, reference.elementNameSpan);
      if (qualified?.kind === "deferred") {
        const exported = qualifiedCollectionExportFor(qualified);
        if (exported?.kind === "collection") {
          if (input.stagedRootScalarReferenceRoles && !authoredCollectionExport) return {
            target: null, type: null, resolution: "invalid",
            diagnostic: issue("module-instance-member-requires-dot", qualified.memberSpan,
              "Module instance の公開 collection には . を使用してください。")
          };
          if (isDslOptionalValueType(exported.declaredValueType) && !reference.allowOptionalTraversal) return {
            target: null, type: null, resolution: "invalid",
            diagnostic: issue("module-optional-value-required", reference.span, "optional collection は使用前に optional value を解決してください。",
              { presentation: { key: "diagnostic.module-optional-value-required", parameters: { name: reference.elementName } } })
          };
          return {
            target: {
              kind: "deferredModuleCollectionExportLength",
              instanceStatementId: qualified.instance.statementId,
              instanceStatementIndex: qualified.instance.statementIndex,
              instanceName: qualified.instanceName,
              exportName: qualified.exportName,
              exportedStatementId: exported.exportedStatementId,
              exportedStatementIndex: exported.exportedStatementIndex,
              valueType: exported.valueType,
              ...(exported.exportedIdentity ? { exportedIdentity: exported.exportedIdentity } : {}),
              referenceSpan: reference.span,
              instanceSpan: qualified.instanceSpan,
              memberSpan: qualified.memberSpan
            },
            type: { kind: "number" },
            resolution: "deferred"
          };
        }
        if (exported?.kind === "private") {
          addLocal(statementIndex, issue(
            "module-private-member",
            qualified.memberSpan,
            `module member「${qualified.exportName}」はexportされていないため参照できません。`,
            { presentation: { key: "diagnostic.module-private-member", parameters: { target: qualified.exportName } } }
          ));
          return { target: null, type: null, resolution: "invalid" };
        }
      } else if (qualified) {
        qualifiedDiagnostic(statementIndex, reference.span, qualified, null);
        return {
          target: null,
          type: null,
          resolution: qualified.kind === "forward" ? "forward" : qualified.kind === "undefined" ? "undefined" : qualified.kind === "outerCapture" ? "outerCapture" : "invalid"
        };
      }

      if (authoredCollectionExport) return { target: null, type: null, resolution: "invalid" };

      const path = parseDslReferenceToken(reference.elementName);
      const lookup = ownerIndex === null
        ? qualifiedSourceDeclarationResolution(sourceNamespace, lookupIndex, path) ?? sourceDeclarationResolution(sourceNamespace, lookupIndex, reference.elementName)
        : resolveModuleLexicalPath(lookupIndex, ownerIndex, path);
      if (lookup.kind === "parameter") {
        if (isDslArrayValueType(lookup.parameter.parameter.valueType)) {
          const parameterTarget = {
          kind: "collectionParameterLength" as const,
          definitionStatementId: lookup.definition.statementId,
          parameterIndex: lookup.parameter.index,
          valueType: lookup.parameter.parameter.valueType,
          optional: isDslOptionalValueType(lookup.parameter.parameter.valueType)
        };
          if (isDslOptionalValueType(lookup.parameter.parameter.valueType) && !reference.allowOptionalTraversal) {
          return {
            target: parameterTarget,
            type: null,
            resolution: "invalid",
            diagnostic: issue(
              "module-optional-value-required",
              reference.span,
              `optional Record「${reference.elementName}」は optional member access または明示的な optional 解決が必要です。`,
              { relatedSources: relatedForParameter(lookup.definition, lookup.parameter.index), presentation: { key: "diagnostic.module-optional-value-required", parameters: { name: reference.elementName } } }
            )
          };
          }
          return { target: parameterTarget, type: { kind: "number" }, resolution: "resolved" };
        }
      }
      if (lookup.kind === "resolved" && lookup.declaration.kind === "typedDeclaration" && lookup.declaration.statement.kind === "typedDeclaration") {
        const value = collectionValueSemanticForStatement(collectionAnalysis, lookup.declaration.statementIndex);
        if (value) {
          const declarationOwner = moduleOwnerIndexOf(statements, lookup.declaration.statementIndex);
          if (ownerIndex !== null && declarationOwner !== ownerIndex) {
          return {
            target: null,
            type: null,
            resolution: "outerCapture",
            diagnostic: issue("module-outer-capture", reference.span, `module body から outer collection「${reference.elementName}」を暗黙 capture できません。`, {
              relatedSources: relatedForDeclaration(lookup.declaration),
              presentation: { key: "diagnostic.module-outer-capture", parameters: { name: reference.elementName } }
            })
          };
          }
          const valueType = "valueType" in value ? value.valueType : { kind: "array" as const, elementType: { kind: value.type.elementType as "point" | "line" | "path" } };
          return {
          target: {
            kind: "collectionValueLength",
            statementId: value.statementId,
            statementIndex: value.statementIndex,
            valueId: value.statementId,
            valueType,
            length: collectionLengthForValueId(collectionAnalysis, value.statementId),
            ...(value.statementId ? { identity: input.documentId ? qualifySemanticIdentity(input.documentId, value.statementId) : undefined } : {})
          },
          type: { kind: "number" },
          resolution: "resolved"
          };
        }
      }
      if (
        ownerIndex !== null &&
        lookup.kind === "resolved" &&
        lookup.declaration.kind === "carry" &&
        lookup.declaration.statement.kind === "element" &&
        lookup.declaration.statement.type === "forGroup"
      ) {
        const carry = lookup.declaration.statement.forCarries?.find((candidate) => candidate.name === lookup.declaration.name);
        const valueType = dslRequiredValueTypeOf(carry?.valueType);
        if (carry && isDslArrayValueType(valueType)) {
          const declarationOwner = moduleOwnerIndexOf(statements, lookup.declaration.statementIndex);
          if (ownerIndex !== null && declarationOwner !== ownerIndex) {
            return {
              target: null,
              type: null,
              resolution: "outerCapture",
              diagnostic: issue("module-outer-capture", reference.span, `module body から outer collection「${reference.elementName}」を暗黙 capture できません。`, {
                relatedSources: relatedForDeclaration(lookup.declaration),
                presentation: { key: "diagnostic.module-outer-capture", parameters: { name: reference.elementName } }
              })
            };
          }
          const carryValueId = immutableCarryCollectionValueId(`binding:${lookup.declaration.statementId}`);
          return {
            target: {
              kind: "collectionValueLength",
              statementId: lookup.declaration.statementId,
              statementIndex: -1,
              valueId: carryValueId,
              valueType,
              length: null,
              ...(input.documentId ? { identity: qualifySemanticIdentity(input.documentId, lookup.declaration.statementId) } : {})
            },
            type: { kind: "number" },
            resolution: "resolved"
          };
        }
      }
    }

    // The scalar expression parser represents `@records[0].field` as a
    // geometry-property node because the same syntax is used for geometry
    // collection members. Resolve nominal-record collections through the
    // existing record reference/member owners before the ordinary geometry
    // property fallback gets a chance to report a misleading element error.
    if (reference.occurrenceIndex && collectionAnalysis) {
      const collectionPath = parseDslReferenceToken(reference.elementName);
      const qualified = authoredCollectionExport ?? (authoredIndexedQualified?.kind === "deferred" ? authoredIndexedQualified : null) ?? (collectionPath.segments.length > 1 &&
        !hasOrdinaryAbsoluteCollection(lookupIndex, ownerIndex, collectionPath)
        ? resolveQualifiedModuleExport(lookupIndex, ownerIndex, reference.elementName, reference.elementNameSpan)
        : null);
      const qualifiedCollection = qualified?.kind === "deferred" ? qualifiedCollectionExportFor(qualified) : null;
      const lookup = !qualified
        ? ownerIndex === null
          ? qualifiedSourceDeclarationResolution(sourceNamespace, lookupIndex, collectionPath) ?? sourceDeclarationResolution(sourceNamespace, lookupIndex, reference.elementName)
          : resolveModuleLexicalPath(lookupIndex, ownerIndex, collectionPath)
        : null;
      const collectionValue = lookup?.kind === "resolved" && lookup.declaration.kind === "typedDeclaration"
        ? collectionValueSemanticForStatement(collectionAnalysis, lookup.declaration.statementIndex)
        : null;
      const collectionType = qualifiedCollection?.kind === "collection"
        ? qualifiedCollection.valueType
        : lookup?.kind === "parameter"
          ? collectionAnalysis.genericModuleParametersBySlot.get(`${lookup.definition.statementId}:${lookup.parameter.index}`)?.valueType ?? null
          : collectionValue && "valueType" in collectionValue
            ? collectionValue.valueType
            : null;
      const declaredElementType = collectionType?.elementType;
      const indexedOptionalRecord = ownerIndex === null && collectionValue !== null && "valueType" in collectionValue &&
        !isDslOptionalValueType(collectionValue.declaredValueType) && !!collectionValue.value &&
        ordinaryRootScalarSite(statementIndex) && reference.allowOptionalTraversal === true &&
        isDslOptionalValueType(declaredElementType) && declaredElementType.valueType.kind === "record" &&
        !!declaredElementType.valueType.identity &&
        recordAnalysis?.definitionsByStatementId.has(declaredElementType.valueType.identity) === true &&
        supportsDirectIndexedRecordSource(collectionValue.value);
      const elementType = indexedOptionalRecord ? declaredElementType.valueType : declaredElementType;
      if (elementType?.kind === "record" && elementType.identity) {
        const source = input.logicalTextByStatementIndex?.get(statementIndex);
        const indexEnd = reference.occurrenceRange?.end ?? reference.occurrenceIndexSpan?.end;
        const indexedSpan = indexEnd !== undefined
          ? { start: reference.span.start, end: indexEnd }
          : null;
        const indexedSource = source && indexedSpan ? source.slice(indexedSpan.start, indexedSpan.end) : null;
        if (indexedSource && indexedSource.length > 0 && indexedSpan) {
          const recordReference = recordReferenceSemantic(
            statementIndex,
            ownerIndex,
            indexedSource,
            indexedSpan,
            elementType.identity,
            indexedOptionalRecord,
            reference.scalarMatchBinders ?? [],
            collectionValue && hasOrdinaryAbsoluteCollection(lookupIndex, ownerIndex, collectionPath)
              ? { name: reference.elementName, statementId: collectionValue.statementId } : undefined
          );
          if (recordReference.target?.kind === "recordCollectionIndex") {
            const definition = recordDefinitionFor(elementType.identity);
            const member = definition
              ? recordMemberFor({
                  kind: "record",
                  target: recordReference.target,
                  typeIdentity: elementType.identity,
                  definition
                }, reference.property, reference.allowOptionalTraversal ?? false)
              : null;
            if (definition && !member) {
              return { target: null, type: null, resolution: "invalid", diagnostic: issue(
                "module-record-field-unknown", reference.propertySpan,
                `record「${definition.name}」に field「${reference.property}」はありません。`,
                { authoredSourceProof:true,presentation: { key: "diagnostic.module-record-field-unknown", parameters: { record: definition.name, field: reference.property } } }
              ) };
            }
            if (definition && member) {
              const fieldTarget = recordFieldTargetFor({
                kind: "record",
                target: recordReference.target,
                typeIdentity: elementType.identity,
                definition
              }, reference);
              const primitiveField = fieldTarget && dslRequiredValueTypeOf(fieldTarget.valueType)?.kind;
              if (fieldTarget && (indexedOptionalRecord || reference.allowOptionalTraversal === true) && fieldTarget.type && !fieldTarget.property &&
                  (primitiveField === "number" || primitiveField === "boolean" || primitiveField === "string")) {
                return { target: { ...fieldTarget, record: {
                  ...recordReference.target,
                  directOptionalRead: { statementId: statementIdAt(stableStatementIdByIndex, statementIndex), statementIndex }
                } }, type: fieldTarget.type, resolution: "resolved" };
              }
              if (fieldTarget && !indexedOptionalRecord) {
                return { target: fieldTarget, type: fieldTarget.type, resolution: fieldTarget.type ? "resolved" : "invalid" };
              }
            }
          }
        }
      }
    }
    const memberMarker = input.logicalTextByStatementIndex?.get(statementIndex)?.slice(
      reference.elementNameSpan.end, reference.propertySpan.start
    );
    const optionalIterationField = memberMarker === "?." && reference.allowOptionalTraversal === true;
    const directNumericIterationField = ((memberMarker === "." && !reference.allowOptionalTraversal) || optionalIterationField) && reference.property &&
      !reference.property.includes(".") && reference.occurrenceIndex == null ? reference.property : undefined;
    const record = recordSourceLookup(lookupIndex, ownerIndex, reference.elementName, reference.elementNameSpan, undefined, directNumericIterationField, optionalIterationField);
    if (record.kind === "record") {
      return resolveRecordSourceMember(record, recordMemberDefinitionFor(record), reference, () => {
        const recordParameterTarget = record.target.kind === "recordParameter" ? record.target : null;
        const parameterDefinition = recordParameterTarget
          ? definitionStates.find((candidate) => candidate.statementId === recordParameterTarget.definitionStatementId)
          : undefined;
        return {
          isOptional: () => Boolean(recordParameterTarget && isDslOptionalValueType(parameterDefinition?.parameters[recordParameterTarget.parameterIndex]?.valueType)),
          relatedSources: () => parameterDefinition && recordParameterTarget ? relatedForParameter(parameterDefinition, recordParameterTarget.parameterIndex) : []
        };
      });
    }
    if (record.kind === "blocked") {
      return {
        target: null,
        type: null,
        resolution: record.resolution === "ambiguous" ? "invalid" : record.resolution,
        diagnostic: record.diagnostic
      };
    }
    const unknownProperty = (): ModuleGeometryPropertyReferenceResolution => ({
      target: null,
      type: null,
      resolution: "invalid",
      diagnostic: issue("module-unknown-geometry-property", reference.span, `geometry property「${reference.property}」を解決できません。`, { presentation: { key: "diagnostic.module-unknown-geometry-property", parameters: { property: reference.property } } })
    });
    const pointPath = /^(start|end)\.(x|y)$/.exec(reference.property);
    const resolvedProperty = pointPath ? pointPath[2]! : reference.property;
    const resolvedPointKey = pointPath ? pointPath[1] : undefined;
    if (isRangeGeometryBinderPath(parseDslReferenceToken(reference.elementName))) return unknownProperty();
    {
      const localGeometryBinder = geometryBinderForPath(statementIndex, parseDslReferenceToken(reference.elementName));
      if (localGeometryBinder) {
        const type = pointPath
          ? { kind: "number" as const }
          : numericGeometryPropertySupportedByStaticTarget(
              numericGeometryStaticTargetForModuleInterface(localGeometryBinder.sourceElementType),
              reference.property
            )
            ? { kind: "number" as const }
            : null;
        if (!type) return unknownProperty();
        return {
          target: {
            kind: "geometryValueForBinder",
            binderId: localGeometryBinder.binderId,
            statementId: localGeometryBinder.statementId,
            statementIndex: localGeometryBinder.statementIndex,
            name: localGeometryBinder.name,
            sourceElementType: localGeometryBinder.sourceElementType,
            ...(localGeometryBinder.matchSource ? {matchSource:localGeometryBinder.matchSource} : {}),
            property: resolvedProperty,
            ...(resolvedPointKey ? { pointKey: resolvedPointKey } : {})
          },
          type,
          resolution: "resolved"
        };
      }
    }
    const qualified = resolveQualifiedModuleExport(lookupIndex, ownerIndex, reference.elementName, reference.elementNameSpan);
    if (qualified?.kind === "deferred") {
      const exported = qualifiedScalarExportFor(qualified);
      if (exported?.kind === "geometry" && isDslOptionalValueType(exported.declaredValueType)) return {
        target: null, type: null, resolution: "invalid",
        diagnostic: issue("module-optional-value-required", reference.span,
          "optional geometry は使用前に optional value を解決してください。",
          { presentation: { key: "diagnostic.module-optional-value-required", parameters: { name: reference.elementName } } })
      };
      const numericTarget = exported?.kind === "geometry"
        ? exported.category
          ? numericGeometryTargetForExport(exported.category, statements[exported.exportedStatementIndex])
          : numericGeometryStaticTargetForModuleInterface(exported.interfaceType)
        : exported === null
          ? numericGeometryStaticTargetForModuleInterface("path")
          : null;
      const type = numericGeometryPropertySupportedByStaticTarget(numericTarget, reference.property)
        ? { kind: "number" as const }
        : (exported?.kind === "geometry"
        ? choiceGeometryPropertyTypeForStatement(statements[exported.exportedStatementIndex], reference.property)
        : null);
      if (!type) return unknownProperty();
      return {
        target: {
          kind: "deferredModuleExportProperty",
          instanceStatementId: qualified.instance.statementId,
          instanceStatementIndex: qualified.instance.statementIndex,
          instanceName: qualified.instanceName,
          exportName: qualified.exportName,
          property: reference.property,
          ...(exported?.kind === "geometry" && exported.exportedIdentity ? { exportedIdentity: exported.exportedIdentity } : {}),
          referenceSpan: reference.span,
          instanceSpan: qualified.instanceSpan,
          memberSpan: qualified.memberSpan
        },
        type,
        resolution: "deferred"
      };
    }
    if (qualified) {
      qualifiedDiagnostic(statementIndex, reference.span, qualified, null);
      return { target: null, type: null, resolution: qualified.kind === "forward" ? "forward" : qualified.kind === "undefined" ? "undefined" : qualified.kind === "outerCapture" ? "outerCapture" : "invalid" };
    }
    const path = parseDslReferenceToken(reference.elementName);
    const overlayLookup = resolveModuleLexicalPath(lookupIndex, ownerIndex, path);
    const lexicalLookup = overlayLookup.kind === "iteration" || path.absolute
      ? overlayLookup
      : ownerIndex === null
        ? qualifiedSourceDeclarationResolution(sourceNamespace, lookupIndex, path) ?? sourceDeclarationResolution(sourceNamespace, lookupIndex, reference.elementName)
        : overlayLookup;
    const occurrenceCandidates = reference.occurrenceIndex !== null && lexicalLookup.kind === "undefined"
      ? indexedForGroupCandidates(statementIndex, lookupIndex, ownerIndex, reference.elementName, reference.span)
      : [];
    if (occurrenceCandidates.length > 1) {
      return {
        target: null,
        type: null,
        resolution: "invalid",
        diagnostic: issue("module-ambiguous-geometry-reference", reference.span, `generated geometry「${reference.elementName}」を一意に解決できません。`, {
          relatedSources: occurrenceCandidates.flatMap((candidate) => relatedForDeclaration(candidate)),
          presentation: { key: "diagnostic.module-ambiguous-geometry-reference", parameters: { target: reference.elementName } }
        })
      };
    }
    const lookup = lexicalLookup.kind === "undefined" && occurrenceCandidates.length === 1
      ? { kind: "resolved" as const, declaration: occurrenceCandidates[0]! }
      : lexicalLookup;
    if (lookup.kind === "resolved" && lookup.declaration.kind === "carry" && lookup.declaration.statement.kind === "element") {
      const carry = lookup.declaration.statement.forCarries?.find((candidate) => candidate.name === lookup.declaration.name);
      const valueType = dslRequiredValueTypeOf(carry?.valueType);
      if (carry && valueType && isDslGeometryValueType(valueType)) {
        const type = pointPath || numericGeometryPropertySupportedByStaticTarget(
          numericGeometryStaticTargetForModuleInterface(valueType.kind),
          resolvedProperty
        )
          ? { kind: "number" as const }
          : null;
        if (!type) return unknownProperty();
        return {
          target: {
            kind: "geometryCarry",
            bindingId: `binding:${lookup.declaration.statementId}`,
            statementId: lookup.declaration.statementId,
            statementIndex: lookup.declaration.statementIndex,
            geometryKind: valueType.kind,
            property: resolvedProperty,
            ...(resolvedPointKey ? { pointKey: resolvedPointKey } : {})
          },
          type,
          resolution: "resolved"
        };
      }
    }
    if (lookup.kind === "parameter") {
      const parameterTarget = geometryParameterTarget(lookup.definition, lookup.parameter);
      const relatedSources = relatedForParameter(lookup.definition, lookup.parameter.index);
      if (!parameterTarget) {
        return { target: null, type: null, resolution: "invalid", diagnostic: issue("module-geometry-property-type-mismatch", reference.span, `「${reference.elementName}」はgeometry parameterではありません。`, { relatedSources, presentation: { key: "diagnostic.module-geometry-property-type-mismatch", parameters: { target: reference.elementName } } }) };
      }
      if (isDslOptionalValueType(lookup.parameter.parameter.valueType) && !reference.allowOptionalTraversal) {
        return { target: { ...parameterTarget, kind: "parameterProperty", property: reference.property }, type: null, resolution: "invalid", diagnostic: issue("module-optional-value-required", reference.span, `optional module parameter「${reference.elementName}」は optional member access または明示的な optional 解決が必要です。`, { relatedSources, presentation: { key: "diagnostic.module-optional-value-required", parameters: { name: reference.elementName } } }) };
      }
      const interfaceType = moduleGeometryInterfaceTypeOf(lookup.parameter.parameter.type);
      const type = pointPath
        ? { kind: "number" as const }
        : numericGeometryPropertySupportedByStaticTarget(
            interfaceType ? numericGeometryStaticTargetForModuleInterface(interfaceType) : null,
            reference.property
          )
        ? { kind: "number" as const }
        : null;
      if (!type) return unknownProperty();
      return {
        target: {
          ...parameterTarget,
          kind: "parameterProperty",
          property: resolvedProperty,
          ...(resolvedPointKey ? { pointKey: resolvedPointKey } : {})
        },
        type,
        resolution: "resolved"
      };
    }
    if (lookup.kind === "undefined") return { target: null, type: null, resolution: "undefined", diagnostic: issue("module-undefined-geometry-reference", reference.span, `未定義のgeometry「${reference.elementName}」を参照しています。`, { presentation: { key: "diagnostic.module-undefined-geometry-reference", parameters: { name: reference.elementName } } }) };
    if (lookup.kind === "iteration") {
      const actualInterfaceType = lookup.valueType && isDslGeometryValueType(lookup.valueType)
        ? lookup.valueType.kind
        : null;
      const type = actualInterfaceType
        ? pointPath
          ? { kind: "number" as const }
          : numericGeometryPropertySupportedByStaticTarget(numericGeometryStaticTargetForModuleInterface(actualInterfaceType), reference.property)
            ? { kind: "number" as const }
            : null
        : null;
      if (type) {
        return {
          target: {
            kind: "geometryValueForBinder",
            binderId: `binding:iteration:${lookup.statementId}`,
            statementId: lookup.statementId,
            statementIndex: lookup.statementIndex,
            name: lookup.name,
            sourceElementType: actualInterfaceType!,
            property: resolvedProperty,
            ...(resolvedPointKey ? { pointKey: resolvedPointKey } : {})
          },
          type,
          resolution: "resolved"
        };
      }
      return { target: null, type: null, resolution: "invalid", diagnostic: issue("module-geometry-property-type-mismatch", reference.span, `「${reference.elementName}」はgeometryではありません。`, { relatedSources: relatedForLookup(lookup), presentation: { key: "diagnostic.module-geometry-property-type-mismatch", parameters: { target: reference.elementName } } }) };
    }
    if (lookup.kind === "forward") return { target: null, type: null, resolution: "forward", diagnostic: issue("module-forward-geometry-reference", reference.span, `geometry「${reference.elementName}」はこの位置より後で宣言されています。`, { relatedSources: relatedForLookup(lookup), presentation: { key: "diagnostic.module-forward-geometry-reference", parameters: { name: reference.elementName } } }) };
    if (lookup.kind === "ambiguous") return { target: null, type: null, resolution: "invalid", diagnostic: issue("module-ambiguous-geometry-reference", reference.span, `geometry「${reference.elementName}」を一意に解決できません。`, { relatedSources: relatedForLookup(lookup), presentation: { key: "diagnostic.module-ambiguous-geometry-reference", parameters: { name: reference.elementName } } }) };
    if (lookup.kind === "invalidOverlayTraversal") return { target: null, type: null, resolution: "invalid", diagnostic: issue("module-geometry-property-type-mismatch", reference.span, `「${lookup.name}」はparameter/iteration namespaceではありません。`, { presentation: { key: "diagnostic.module-geometry-property-type-mismatch", parameters: { target: lookup.name } } }) };
    if (lookup.kind === "invalidTraversal") return { target: null, type: null, resolution: "invalid", diagnostic: issue("module-geometry-property-type-mismatch", reference.span, `「${lookup.declaration.name}」はnamespace/containerではありません。`, { relatedSources: relatedForLookup(lookup), presentation: { key: "diagnostic.module-geometry-property-type-mismatch", parameters: { target: lookup.declaration.name } } }) };
    const declarationRelated = relatedForDeclaration(lookup.declaration);
    const inputMember = /^input\.([^.]+)$/.exec(reference.property)?.[1];
    let indexedNumericInputParameterKey: string | undefined;
    // Root construction consumers, drawable or const, use the same
    // authored semantic slot receipt and lower into the document catalog.
    // Ordinary root scalar initializers already have their own exact
    // document-catalog analysis; do not create a second semantic slot.
    const rootInputScope=ownerIndex===null&&
      (reference.occurrenceIndex||authoredConstructionInputInterface(statements[statementIndex])||geometryConstInitializerType(statements[statementIndex]))
      ?ordinaryInputScopeFor(statementIndex):null;
    const rootInputOwner=rootInputScope&&lookup.kind==="resolved"?ordinaryInputScopeFor(lookup.declaration.statementIndex):null;
    const rootInputEligible=ordinaryConstructionInputScopesCompatible(rootInputScope,rootInputOwner,!!reference.occurrenceIndex);
    if (inputMember && (ownerIndex!==null||rootInputEligible) && !reference.allowOptionalTraversal &&
        lookup.kind === "resolved" && (lookup.declaration.kind === "geometry"||
          !reference.occurrenceIndex&&lookup.declaration.kind==="typedDeclaration"&&
          authoredConstructionInputInterface(lookup.declaration.statement)) &&
        (ownerIndex===null?rootInputEligible:reference.occurrenceIndex
          ? isIndexedModuleConstructionInputSite(statements, ownerIndex, statementIndex, lookup.declaration.statementIndex)
          : isUnindexedModuleConstructionInputSite(statements, ownerIndex, statementIndex, lookup.declaration.statementIndex))) {
      const declaration = lookup.declaration;
      const metadata = constructionInputMetadata(declaration.statement, inputMember);
      if (metadata.kind !== "number" || !metadata.authored) {
        const code = metadata.kind === "number" ? "construction-input-omitted" : metadata.kind === "unknown"
          ? "construction-input-unknown" : "construction-input-unsupported";
        const target = `${reference.elementName}.input.${inputMember}`;
        const message = code === "construction-input-omitted" ? `構築引数「${target}」は明示的に指定されていません。`
          : code === "construction-input-unknown" ? `構築引数「${target}」は存在しません。`
          : `構築引数「${target}」は数値の構築入力として参照できません。`;
        return {
          target: null,
          type: null,
          resolution: "invalid",
          diagnostic: issue(code, { start: reference.propertySpan.end - inputMember.length, end: reference.propertySpan.end }, message, {
            relatedSources: declarationRelated,
            presentation: { key: `diagnostic.${code}`, parameters: { target } }
          })
        };
      }
      const ownerStatementId = stableStatementIdByIndex.get(declaration.statementIndex) ?? declaration.statementId;
      const statementId=moduleNumericConstructionInputSlotIdFor(ownerStatementId,metadata.parameterKey);
      const target: NumericInputSlot = {
        kind: "constructionInputScalarSlot",
        statementId,
        ownerStatementId,
        statementIndex: declaration.statementIndex,
        parameterKey: metadata.parameterKey,
        authoredSpan: metadata.authored.sourceSpan
      };
      if(ownerIndex!==null){
        const slots = numericInputSlotsByDefinition.get(ownerIndex) ?? new Map<string, NumericInputSlot>();
        slots.set(statementId, target);
        numericInputSlotsByDefinition.set(ownerIndex, slots);
      }
      numericConstructionInputSites.push({
        statementIndex,
        memberSpan: { start: reference.propertySpan.end - inputMember.length, end: reference.propertySpan.end },
        receiverSpan:reference.elementNameSpan,
        ownerStatementIndex: declaration.statementIndex,
        argument: inputMember
      });
      if (!reference.occurrenceIndex) return { target, type: { kind: "number" }, resolution: "resolved" };
      indexedNumericInputParameterKey = metadata.parameterKey;
    }
    if (lookup.kind === "resolved" && lookup.declaration.kind === "geometry" &&
        isMaterializedForGroupTemplate(statements, lookup.declaration.statementIndex)) {
      const declarationOwner = moduleOwnerIndexOf(statements, lookup.declaration.statementIndex);
      if (ownerIndex !== null && declarationOwner !== ownerIndex) {
        return {
          target: null,
          type: null,
          resolution: "outerCapture",
          diagnostic: issue("module-outer-capture", reference.span, `module body から outer geometry「${reference.elementName}」を暗黙 capture できません。`, {
            relatedSources: declarationRelated,
            presentation: { key: "diagnostic.module-outer-capture", parameters: { name: reference.elementName } }
          })
        };
      }
      const sourceTarget = declarationGeometryTarget(lookup.declaration, stableStatementIdByIndex);
      const indexSemantic = reference.occurrenceIndex
        ? (() => {
            const indexSpan = reference.occurrenceIndexSpan ?? reference.occurrenceIndex.span;
            const source = input.logicalTextByStatementIndex?.get(statementIndex);
            return analyzeAuthoredOrdinal(statementIndex, ownerIndex, source?.slice(indexSpan.start, indexSpan.end) ?? "", indexSpan, {
              scalarResolver: candidate => resolveIndexedScalar(statementIndex, ownerIndex, reference.scalarMatchBinders ?? [], candidate),
              geometryPropertyResolver: candidate => resolveGeometryProperty(statementIndex, ownerIndex, {
                ...candidate, scalarMatchBinders: [...(reference.scalarMatchBinders ?? []), ...(candidate.scalarMatchBinders ?? [])]
              })
            });
          })()
        : null;
      const styleType = (reference.authoredIndexed || reference.authoredStyle) && sourceTarget ? styleReadPropertyType(reference.property) : null;
      const type = styleType ?? (indexedNumericInputParameterKey || pointPath || numericGeometryPropertySupportedByStaticTarget(
        numericGeometryTargetForSourceStatement(lookup.declaration.statementIndex, ownerIndex, lookup.declaration.statement),
        reference.property
      )
        ? { kind: "number" as const }
        : choiceGeometryPropertyTypeForStatement(lookup.declaration.statement, reference.property));
      if (reference.occurrenceIndex && (!indexSemantic || indexSemantic.type?.kind !== "number")) {
        const indexSpan = reference.occurrenceIndexSpan ?? reference.occurrenceIndex.span;
        addLocal(statementIndex, issue(
          "module-collection-index-type",
          indexSpan,
          "geometry occurrence index は number 型である必要があります。"
        ));
        return { target: null, type: null, resolution: "invalid" };
      }
      if (!sourceTarget || !type) return unknownProperty();
      return {
        target: {
          kind: "forGroupOccurrenceProperty",
          ...(indexedNumericInputParameterKey ? { numericInputParameterKey: indexedNumericInputParameterKey } : {}),
          statementId: sourceTarget.statementId,
          statementIndex: sourceTarget.statementIndex,
          category: sourceTarget.category,
          property: resolvedProperty,
          index: indexSemantic,
          ...(reference.occurrenceIndexSpan ? { occurrenceIndexSpan: reference.occurrenceIndexSpan } : {}),
          ...(reference.occurrenceRange ? { occurrenceRange: reference.occurrenceRange } : {}),
          ...(resolvedPointKey ? { pointKey: resolvedPointKey } : {}),
          ...(input.documentId ? { identity: qualifySemanticIdentity(input.documentId, sourceTarget.statementId) } : {})
        },
        type,
        resolution: "resolved"
      };
    }
    if (
      lookup.declaration.kind === "typedDeclaration" &&
      lookup.declaration.statement.kind === "typedDeclaration" &&
      (isDslGeometryValueType(lookup.declaration.statement.valueType) ||
        (reference.allowOptionalTraversal && isDslOptionalValueType(lookup.declaration.statement.valueType) && isDslGeometryValueType(lookup.declaration.statement.valueType.valueType)))
    ) {
      const declaredGeometryValueType = isDslGeometryValueType(lookup.declaration.statement.valueType)
        ? lookup.declaration.statement.valueType
        : isDslOptionalValueType(lookup.declaration.statement.valueType) && isDslGeometryValueType(lookup.declaration.statement.valueType.valueType)
          ? lookup.declaration.statement.valueType.valueType
          : null;
      const declarationOwner = moduleOwnerIndexOf(statements, lookup.declaration.statementIndex);
      if (ownerIndex !== null && declarationOwner !== ownerIndex) {
        return { target: null, type: null, resolution: "outerCapture", diagnostic: issue("module-outer-capture", reference.span, `module body から outer geometry「${reference.elementName}」を暗黙 capture できません。`, { relatedSources: declarationRelated, presentation: { key: "diagnostic.module-outer-capture", parameters: { name: reference.elementName } } }) };
      }
      const value = geometryValuesByStatementIndex.get(lookup.declaration.statementIndex);
      const valueTarget = geometryValueSourceForDeclaration(lookup.declaration, statementIndex);
      const backingPropertyTarget = valueTarget
        ? geometryPropertyTargetForSourceTarget(valueTarget, resolvedProperty, resolvedPointKey)
        : null;
      // A guarded read of an optional alias to an ordinary Module export
      // observes the alias's own immutable geometry value. Unwrapping to the
      // public backing target loses the exact local declaration and execution
      // boundary, including an alias chain or multiple aliases of one instance.
      const propertyTarget = valueTarget && reference.allowOptionalTraversal &&
        isDslOptionalValueType(lookup.declaration.statement.valueType) &&
        backingPropertyTarget?.kind === "deferredModuleExportProperty"
        ? geometryPropertyTargetForSourceTarget({ ...valueTarget, backingTarget: null }, resolvedProperty, resolvedPointKey)
        : backingPropertyTarget;
      const type = pointPath
        ? { kind: "number" as const }
          : numericGeometryPropertySupportedByStaticTarget(
            numericStaticTargetForGeometryValueStatement(lookup.declaration.statement) ??
              numericGeometryStaticTargetForModuleInterface(value?.declaredInterfaceType ?? declaredGeometryValueType!.kind),
            reference.property
          )
        ? { kind: "number" as const }
        : null;
      if (!propertyTarget || !type) return unknownProperty();
      return { target: propertyTarget, type, resolution: "resolved" };
    }
    const stageSelection = input.resolveGeometryStageSelection?.({
      useStatementIndex: statementIndex,
      statementId: lookup.declaration.statementId,
      members: reference.property.split(".")
    }) ?? { stagePath: ["final"], propertyPath: reference.property.split(".") };
    const selectedProperty = stageSelection.propertyPath.join(".");
    const selectedPointPath = /^(start|end)$/.exec(selectedProperty);
    const geometryTarget = declarationGeometryPropertyTarget(lookup.declaration, stableStatementIdByIndex, selectedProperty);
    if (!geometryTarget) return { target: null, type: null, resolution: "invalid", diagnostic: issue("module-geometry-property-type-mismatch", reference.span, `「${reference.elementName}」はgeometryではありません。`, { relatedSources: declarationRelated, presentation: { key: "diagnostic.module-geometry-property-type-mismatch", parameters: { target: reference.elementName } } }) };
    const declarationOwner = moduleOwnerIndexOf(statements, lookup.declaration.statementIndex);
    if (ownerIndex !== null && declarationOwner !== ownerIndex) {
      return { target: null, type: null, resolution: "outerCapture", diagnostic: issue("module-outer-capture", reference.span, `module body から outer geometry「${reference.elementName}」を暗黙 capture できません。`, { relatedSources: declarationRelated, presentation: { key: "diagnostic.module-outer-capture", parameters: { name: reference.elementName } } }) };
    }
    const type = (reference.authoredStyle ? styleReadPropertyType(selectedProperty) : null) ?? (selectedPointPath
      ? { kind: "number" as const }
      : numericGeometryPropertySupportedByStaticTarget(
      numericGeometryTargetForSourceStatement(
        lookup.declaration.statementIndex,
        ownerIndex,
        lookup.declaration.statement,
      ),
      selectedProperty
    )
      ? { kind: "number" as const }
      : choiceGeometryPropertyTypeForStatement(lookup.declaration.statement, selectedProperty));
    if (!type) return unknownProperty();
    return {
      target: {
        ...geometryTarget,
        kind: "sourceGeometryProperty",
        property: selectedPointPath ? selectedPointPath[1]! : selectedProperty,
        ...(selectedPointPath ? { pointKey: selectedPointPath[1]! } : {}),
        stagePath: stageSelection.stagePath
      },
      type,
      resolution: "resolved"
    };
  };

  optionalMemberResolver.current = (statementIndex, ownerIndex, reference) => {
    const lookupIndex = extractOperandLookupIndex(statements, statementIndex);
    if (input.stagedRootScalarReferenceRoles && reference.receiver.kind === "reference") {
      const record = recordSourceLookup(lookupIndex, ownerIndex, reference.receiver.name, reference.receiver.nameSpan);
      if (record.kind === "record" && record.target.kind === "deferredModuleRecordExport" && !record.optionalMatchBinder) {
        addLocal(statementIndex, issue("module-instance-member-requires-dot", record.target.memberSpan,
          "Module instance の公開 Record には . を使用してください。"));
        return {
          span: reference.span, receiverSpan: reference.receiverSpan, member: reference.member, memberSpan: reference.memberSpan,
          receiverType: null, memberType: null, target: null, resolution: "invalid"
        };
      }
    }
    const valueTypeForName = (name: string, span: DslSpan): DslValueType | null => {
      const directOptional = reference.receiver.kind === "reference" && reference.authoredOperator?.role === "member" &&
        !reference.member.includes(".");
      const record = recordSourceLookup(lookupIndex, ownerIndex, name, span, undefined,
        directOptional ? reference.member : undefined, directOptional);
      if (record.kind === "record") {
        const recordTarget = record.target;
        if (recordTarget.kind === "recordValueForBinder" && record.valueType) {
          return record.valueType;
        }
        if (recordTarget.kind === "recordValue") {
          return recordAnalysis?.valuesByStatementId.get(recordTarget.statementId)?.declaredValueType
            ?? { kind: "record", name: record.definition.name, identity: record.typeIdentity };
        }
        if (recordTarget.kind === "recordParameter") {
          const definition = definitionStates.find((candidate) => candidate.statementId === recordTarget.definitionStatementId);
          return definition?.parameters[recordTarget.parameterIndex]?.valueType ?? null;
        }
        if (recordTarget.kind === "deferredModuleRecordExport") {
          const qualified = resolveQualifiedModuleExport(lookupIndex, ownerIndex, name, span);
          const exported = qualified?.kind === "deferred" ? qualifiedRecordExportFor(qualified) : null;
          if (exported?.kind === "record" && exported.valueType) return exported.valueType;
        }
        return { kind: "record", name: record.definition.name, identity: record.typeIdentity };
      }
      const path = parseDslReferenceToken(name);
      if (path.segments.length > 1) {
        const qualified = resolveQualifiedModuleExport(lookupIndex, ownerIndex, name, span);
        const exported = qualified?.kind === "deferred" ? qualifiedCollectionExportFor(qualified) : null;
        if (exported?.kind === "collection") return exported.declaredValueType ?? exported.valueType;
      }
      const lookup = path.segments.length > 1
        ? resolveModuleLexicalPath(lookupIndex, ownerIndex, path)
        : resolveModuleLexicalDeclaration(lookupIndex, ownerIndex, name);
      if (lookup.kind === "parameter") return lookup.parameter.parameter.valueType;
      if (lookup.kind === "resolved" && lookup.declaration.kind === "typedDeclaration" && lookup.declaration.statement.kind === "typedDeclaration") {
        return lookup.declaration.statement.valueType;
      }
      return null;
    };

    const authoredReceiver = reference.authoredOperator?.role === "member" && reference.receiver.kind === "geometryProperty"
      ? resolveAuthoredInstanceExport(lookupIndex, ownerIndex,
          { name: reference.receiver.elementName, nameSpan: reference.receiver.elementNameSpan },
          { name: reference.receiver.property, nameRange: reference.receiver.propertySpan })
      : null;
    const guardedGeometryReceiver = reference.authoredOperator?.role === "geometry" && reference.receiver.kind === "geometryProperty"
      ? resolveAuthoredInstanceExport(lookupIndex, ownerIndex,
          { name: reference.receiver.elementName, nameSpan: reference.receiver.elementNameSpan },
          { name: reference.receiver.property, nameRange: reference.receiver.propertySpan })
      : null;
    const guardedGeometry = guardedGeometryReceiver?.kind === "deferred" ? qualifiedScalarExportFor(guardedGeometryReceiver) : null;
    const optionalPublicGeometry = guardedGeometry?.kind === "geometry" &&
      isDslOptionalValueType(guardedGeometry.declaredValueType) ? guardedGeometry : null;
    const authoredCollection = authoredReceiver?.kind === "deferred" ? qualifiedCollectionExportFor(authoredReceiver) : null;
    const authoredRecord = authoredReceiver?.kind === "deferred" && reference.receiver.kind === "geometryProperty"
      ? recordSourceLookup(lookupIndex, ownerIndex, `${reference.receiver.elementName}.${reference.receiver.property}`, reference.receiver.span, authoredReceiver)
      : null;
    const requiredMemberTail = reference.authoredOperator?.requiredMemberTail;
    const nestedAuthoredReceiver = requiredMemberTail && authoredRecord?.kind === "record" &&
      isDslRecordValueType(authoredRecord.valueType)
      ? recordMemberFor(authoredRecord, requiredMemberTail.join("."))
      : null;
    const ordinaryReceiverProperty = reference.receiver.kind === "geometryProperty"
      ? [reference.receiver.property, ...(requiredMemberTail ?? [])].join(".") : null;
    let receiverType = optionalPublicGeometry?.declaredValueType ?? (requiredMemberTail && authoredReceiver?.kind === "deferred" ? nestedAuthoredReceiver?.valueType ?? null
      : authoredCollection?.kind === "collection" ? authoredCollection.declaredValueType ?? authoredCollection.valueType
      : authoredRecord?.kind === "record" ? authoredRecord.valueType ?? null
      : reference.receiver.kind === "geometryProperty"
      ? (() => {
          const container = valueTypeForName(reference.receiver.elementName, reference.receiver.elementNameSpan);
          if (!recordMemberPrefixAllowsGuard(container, { ...reference, receiver: reference.receiver })) return null;
          const base = resolveGeometryProperty(statementIndex, ownerIndex, {
            elementName: reference.receiver.elementName,
            property: ordinaryReceiverProperty!,
            elementNameSpan: reference.receiver.elementNameSpan,
            propertySpan: {start:reference.receiver.propertySpan.start,end:reference.receiver.span.end},
            span: reference.receiver.span,
            ...(reference.receiver.occurrenceIndex ? {
              occurrenceIndex: reference.receiver.occurrenceIndex,
              occurrenceIndexSpan: reference.receiver.occurrenceIndexSpan,
              occurrenceRange: reference.receiver.occurrenceRange
            } : {})
          });
          return base.target?.kind === "recordField"
            ? base.target.valueType
            : requiredMemberTail ? null : valueTypeForName(reference.receiver.elementName, reference.receiver.elementNameSpan);
        })()
      : reference.receiver.kind === "reference"
        ? valueTypeForName(reference.receiver.name, reference.receiver.nameSpan)
        : reference.receiver.kind === "collectionIndex"
          ? (() => {
              const type = valueTypeForName(reference.receiver.name, reference.receiver.nameSpan);
              return type && isDslArrayValueType(type) ? type.elementType : null;
          })()
          : null);

    if (receiverType !== null && !isDslOptionalValueType(receiverType)) {
      addLocal(statementIndex, issue(
        "module-optional-member-non-optional-receiver",
        reference.receiverSpan,
        "optional member access の receiver は optional value (T?) である必要があります。",
        { presentation: { key: "diagnostic.optional-member-non-optional-receiver" } }
      ));
    }

    if (reference.authoredOperator && receiverType && isDslOptionalValueType(receiverType)) {
      const required = dslRequiredValueTypeOf(receiverType);
      const { recordGeometry } = reference.authoredOperator;
      let admitted: boolean;
      if (recordGeometry) {
        admitted = false;
        // The first guard must belong to a nominal record. Resolve its
        // selected field before checking the second guard against its own
        // geometry type. The record guard also lifts a required field once.
        if (isDslRecordValueType(required) && reference.receiver.kind === "reference") {
          const field = resolveGeometryProperty(statementIndex, ownerIndex, {
            elementName: reference.receiver.name, property: recordGeometry.field,
            elementNameSpan: reference.receiver.nameSpan, propertySpan: recordGeometry.fieldSpan,
            span: { start: reference.receiver.span.start, end: recordGeometry.fieldSpan.end },
            allowOptionalTraversal: true
          }).target;
          const fieldValueType = field?.kind === "recordField" ? field.valueType : null;
          const fieldGeometry = dslRequiredValueTypeOf(fieldValueType);
          if (isDslGeometryValueType(fieldGeometry) && sourceNumericGeometryPropertyForStaticTarget(
            numericGeometryStaticTargetForModuleInterface(fieldGeometry.kind), [recordGeometry.property]
          )) {
            receiverType = { kind: "optional", valueType: fieldGeometry };
            admitted = true;
          }
        }
      } else {
        admitted = guardedMemberRoleAllowsType(reference.authoredOperator, required);
      }
      if (!admitted) {
        addLocal(statementIndex, issue(
          "module-optional-member-reference",
          reference.authoredOperator.span,
          "optional member access の区切りと receiver の型が一致しません。",
          { presentation: { key: "diagnostic.module-optional-member-reference" } }
        ));
        return {
          span: reference.span, receiverSpan: reference.receiverSpan,
          member: reference.member, memberSpan: reference.memberSpan,
          receiverType, memberType: null, target: null, resolution: "invalid"
        };
      }
    }

    const memberInput = reference.receiver.kind === "reference"
      ? {
          elementName: reference.receiver.name,
          property: reference.member,
          elementNameSpan: reference.receiver.nameSpan,
          propertySpan: reference.memberSpan,
          span: reference.span,
          allowOptionalTraversal: true
        }
      : reference.receiver.kind === "geometryProperty"
        ? {
            elementName: reference.receiver.elementName,
            property: `${ordinaryReceiverProperty}.${reference.member}`,
            elementNameSpan: reference.receiver.elementNameSpan,
            propertySpan: { start: reference.receiver.propertySpan.start, end: reference.memberSpan.end },
            span: reference.span,
            allowOptionalTraversal: true,
            ...(reference.receiver.occurrenceIndex ? {
              occurrenceIndex: reference.receiver.occurrenceIndex,
              occurrenceIndexSpan: reference.receiver.occurrenceIndexSpan,
              occurrenceRange: reference.receiver.occurrenceRange
            } : {})
          }
        : reference.receiver.kind === "collectionIndex"
          ? {
              elementName: reference.receiver.name,
              property: reference.member,
              elementNameSpan: reference.receiver.nameSpan,
              propertySpan: reference.memberSpan,
              span: reference.span,
              occurrenceIndex: reference.receiver.index,
              occurrenceIndexSpan: reference.receiver.index.span,
              occurrenceRange: { start: reference.receiver.index.span.start - 1, end: reference.receiver.span.end },
              allowOptionalTraversal: true
            }
          : null;

    if (!memberInput) {
      addLocal(statementIndex, issue("module-optional-member-reference", reference.span, "optional member access の receiver は参照可能な value である必要があります。", { presentation: { key: "diagnostic.module-optional-member-reference" } }));
      return {
        span: reference.span,
        receiverSpan: reference.receiverSpan,
        member: reference.member,
        memberSpan: reference.memberSpan,
        receiverType: null,
        memberType: null,
        target: null,
        resolution: "invalid"
      };
    }

    const resolved: ModuleGeometryPropertyReferenceResolution = optionalPublicGeometry && guardedGeometryReceiver?.kind === "deferred"
      ? (() => {
          const property = sourceNumericGeometryPropertyForStaticTarget(
            numericGeometryStaticTargetForModuleInterface(optionalPublicGeometry.interfaceType), [reference.member]);
          if (!property) return { target: null, type: null, resolution: "invalid",
            diagnostic: issue("module-unknown-geometry-property", reference.memberSpan,
              `geometry property「${reference.member}」を解決できません。`,
              { presentation: { key: "diagnostic.module-unknown-geometry-property", parameters: { property: reference.member } } }) };
          return {
            target: {
              kind: "deferredModuleExportProperty", instanceStatementId: guardedGeometryReceiver.instance.statementId,
              instanceStatementIndex: guardedGeometryReceiver.instance.statementIndex, instanceName: guardedGeometryReceiver.instanceName,
              exportName: guardedGeometryReceiver.exportName, property,
              ...(optionalPublicGeometry.exportedIdentity ? { exportedIdentity: optionalPublicGeometry.exportedIdentity } : {}),
              referenceSpan: reference.span, instanceSpan: guardedGeometryReceiver.instanceSpan,
              memberSpan: guardedGeometryReceiver.memberSpan, optionalUseStatementIndex: statementIndex
            },
            type: { kind: "number" }, resolution: "deferred"
          };
        })()
      : !requiredMemberTail && authoredCollection?.kind === "collection" && authoredReceiver?.kind === "deferred"
      ? resolveGeometryProperty(statementIndex, ownerIndex, { ...memberInput, property: reference.member, propertySpan: reference.memberSpan }, authoredReceiver)
      : authoredRecord?.kind === "record"
      ? (() => {
          const target = isDslOptionalValueType(receiverType) ? recordFieldTargetFor(authoredRecord, {
            ...memberInput, property: requiredMemberTail ? [...requiredMemberTail, reference.member].join(".") : reference.member, propertySpan: reference.memberSpan
          }) : null;
          return { target, type: target?.type ?? null, resolution: target ? "resolved" as const : "invalid" as const,
            diagnostic: !target && isDslOptionalValueType(receiverType)
              ? issue("module-record-field-unknown", reference.memberSpan, `Record field「${reference.member}」を解決できません。`)
              : undefined };
        })()
      : resolveGeometryProperty(statementIndex, ownerIndex, memberInput);
    const memberType = resolved.target?.kind === "recordField" ? resolved.target.type : resolved.type;
    if (resolved.diagnostic) addLocal(statementIndex, resolved.diagnostic);
    if (receiverType === null && !resolved.diagnostic) {
      addLocal(statementIndex, issue(
        "module-optional-member-reference",
        reference.receiverSpan,
        "optional member access の receiver を解決できません。",
        { presentation: { key: "diagnostic.module-optional-member-reference" } }
      ));
    }
    if (memberType === null && resolved.resolution === "resolved") {
      addLocal(statementIndex, issue("module-optional-member-type", reference.memberSpan, `optional member「${reference.member}」の結果はscalar valueとして利用できません。`, { presentation: { key: "diagnostic.module-optional-member-type", parameters: { member: reference.member } } }));
    }
    return {
      span: reference.span,
      receiverSpan: reference.receiverSpan,
      member: reference.member,
      memberSpan: reference.memberSpan,
      receiverType,
      memberType,
      target: resolved.target,
      resolution: resolved.resolution
    };
  };

  function recordDefaultFor(
    origin: NonNullable<RecordConstructorFieldSemantic["defaultOrigin"]>
  ): import("./moduleSemanticTypes").ModuleRecordDefaultSemantic | undefined {
    const key = recordDefaultKeyFor(origin.recordStatementId, origin.fieldIndex);
    const cached = recordDefaults.get(key);
    if (cached) return cached;
    const definition = recordAnalysis?.definitionsByStatementIndex.get(origin.statementIndex);
    if (!definition || definition.statementId !== origin.recordStatementId) return input.externalRecordDefaultResolver?.(key);
    const field = definition.fields.find(candidate => candidate.fieldIndex === origin.fieldIndex);
    const initializer = field?.defaultInitializer;
    if (!field || !initializer) return undefined;
    const oldLocal = suppressLocalDiagnostics;
    const oldScalar = suppressScalarRecordFieldDiagnostics;
    suppressLocalDiagnostics = false;
    suppressScalarRecordFieldDiagnostics = false;
    try {
      if (compilingRecordDefaults.has(key)) {
        addLocal(origin.statementIndex, issue("record-field-default-cycle", initializer.span,
          "record field default に循環参照があります。"));
        return undefined;
      }
      if (initializer.text.trim() === "none" && !isDslOptionalValueType(field.type)) {
        addLocal(origin.statementIndex, issue("record-field-default-type-mismatch", initializer.span,
          "optional でない record field の default に none は指定できません。"));
        return undefined;
      }
      compilingRecordDefaults.add(key);
      try {
        const value = analyzeRecordFieldValue(origin.statementIndex, null, field.type, initializer.text, initializer.span);
        if (!value) return undefined;
        const result = { value, ...(input.documentId ? { documentId: input.documentId } : {}) };
        recordDefaults.set(key, result);
        return result;
      } finally {
        compilingRecordDefaults.delete(key);
      }
    } finally {
      suppressLocalDiagnostics = oldLocal;
      suppressScalarRecordFieldDiagnostics = oldScalar;
    }
  }

  function analyzeRecordConstructorFields(
    statementIndex: number,
    ownerIndex: number | null,
    fields: readonly RecordConstructorFieldSemantic[],
    localBindings: readonly CollectionControlFlowBinding[] = []
  ): ModuleRecordConstructorFieldSemantic[] {
    const earlier = new Map<string, ModuleScalarExpressionSemantic>();
    const resolved = new Map<RecordConstructorFieldSemantic, ModuleRecordConstructorFieldSemantic>();
    // The record model projects fields in definition order. Evaluate the
    // supplied expressions once in physical order before that projection.
    const authored = (field: RecordConstructorFieldSemantic) =>
      !field.defaultOrigin && field.labelSpan.end <= field.valueSpan.start;
    const ordered = [...fields].sort((left, right) =>
      Number(authored(right)) - Number(authored(left)) || left.labelSpan.start - right.labelSpan.start);
    for (const field of ordered) {
      const origin = field.defaultOrigin;
      const selectedDefault = origin ? recordDefaultFor(origin) : undefined;
      if (origin && !selectedDefault) {
        addLocal(statementIndex, issue("record-default-definition-unavailable", statements[statementIndex]?.nameSpan ?? { start: 0, end: 0 },
          "record field default の定義元を現在のスコープで取得できません。"));
        resolved.set(field, { ...field, expression: null, valueExpression: null });
        continue;
      }
      const valueExpression = origin
        ? selectedDefault!.value
        : analyzeRecordFieldValue(statementIndex, ownerIndex, field.expectedType, field.value, field.valueSpan, localBindings, authored(field) ? earlier : undefined);
      const value: ModuleRecordConstructorFieldSemantic = {
        ...field,
        ...(origin && selectedDefault?.documentId ? { defaultOrigin: { ...origin, documentId: selectedDefault.documentId } } : {}),
        expression: valueExpression?.kind === "scalar" ? valueExpression.expression : null,
        valueExpression
      };
      resolved.set(field, value);
      if (authored(field) && field.expectedType.kind === "number" && value.expression?.type?.kind === "number") {
        earlier.set(field.fieldName, value.expression);
      }
    }
    return fields.map(field => resolved.get(field)!);
  }

  const authoredRecordImports: import("./recordSemanticAnalysis").AuthoredRecordImportUse[] = [];
  const recordReferenceSemantic = (
    statementIndex: number,
    ownerIndex: number | null,
    raw: string,
    span: DslSpan,
    expectedTypeIdentity: RecordTypeIdentity | null,
    allowOptionalReference: boolean | "bare-optional-value" = false,
    localBindings: readonly CollectionControlFlowBinding[] = [],
    selectedOrdinaryCollection?: { name: string; statementId: StatementIdentity }
  ): ModuleRecordReferenceSemantic => {
    const invalid = (
      resolution: ModuleRecordReferenceSemantic["resolution"],
      message: string,
      diagnosticSpan = span,
      relatedSources: readonly DiagnosticRelatedSource[] = [],
      presentation?: DslDiagnosticPresentation
    ): ModuleRecordReferenceSemantic => {
      addLocal(statementIndex, issue(
        resolution === "forward" ? "module-record-forward-reference" :
          resolution === "ambiguous" ? "module-record-ambiguous-reference" :
            "module-record-reference-invalid",
        diagnosticSpan,
        message,
        { relatedSources, ...(presentation ? { presentation } : {}) }
      ));
      return { source: raw, span, typeIdentity: null, target: null, constructor: null, resolution };
    };
    if (!expectedTypeIdentity) {
      return invalid("invalid", "record Module parameter の nominal type を解決できません。");
    }
    // A bare Record value can be given an optional operand context without
    // changing the existing admission of indexed, public, or parameter
    // selections. Those paths require the full existing optional mode.
    const allowOptionalSelection = allowOptionalReference === true;
    const trimmed = raw.trim();
    const logicalSource = input.logicalTextByStatementIndex?.get(statementIndex);
    const recordIndexParserOptions = { rolePostfix: input.stagedRootScalarReferenceRoles };
    const parsedScalar = logicalSource
      ? parseScalarExpression(logicalSource, span, recordIndexParserOptions)
      : parseScalarExpression(trimmed, { start: 0, end: trimmed.length }, recordIndexParserOptions);
    const access=parsedScalar.ast?.kind==="referenceAccess"?projectAuthoredLoopMember(parsedScalar.ast):null;
    const path=access?parseDslReferenceToken(access.receiver.name):null;
    const shadowed=path&&!path.absolute&&(localBindings.some(binding=>binding.name===path.segments[0])||
      !!geometryMatchBindingForPath(statementIndex,access!.receiver.name)||activeRecordValueBinder?.name===path.segments[0]||
      activeGeometryValueBinder?.name===path.segments[0]);
    const selected=access&&!shadowed&&resolveLoopMemberSourceTarget(sourceNamespace,statements,stableStatementIdByIndex,statementIndex,access);
    if(selected){
      const type=selected.projectedType,required=dslRequiredValueTypeOf(type);
      if(!isDslRecordValueType(required)||required.identity!==expectedTypeIdentity||
        isDslOptionalValueType(type)&&!allowOptionalSelection)
        return invalid("invalid","ループ変数の nominal Record 型が要求型と一致しません。");
      const ordinal=selected.access.ordinal;
      const index=ordinal?analyzeAuthoredOrdinal(statementIndex,ownerIndex,(logicalSource??trimmed).slice(ordinal.span.start,ordinal.span.end),ordinal.span,{
        scalarResolver:reference=>resolveIndexedScalar(statementIndex,ownerIndex,localBindings,reference)
      }):null;
      if(ordinal&&index?.type?.kind!=="number")return invalid("invalid","ループ個体番号は数値で指定してください。");
      return {source:raw,span,typeIdentity:required.identity,target:{kind:"loopMemberRecord",source:selected,index,typeIdentity:required.identity},constructor:null,resolution:"resolved",valueType:type};
    }
    const node = parsedScalar.ast?.kind === "collectionIndex" ? parsedScalar.ast
      : parsedScalar.ast?.kind === "referenceAccess"
        ? projectAuthoredPublicCollectionIndex(parsedScalar.ast) ?? projectAuthoredCollectionIndex(parsedScalar.ast)
        : null;
    if (node) {
      const base = node.name;
      const baseSpan = input.logicalTextByStatementIndex?.get(statementIndex)
        ? node.nameSpan
        : { start: span.start + node.nameSpan.start, end: span.start + node.nameSpan.end };
      const path = parseDslReferenceToken(base);
      const physicalSpan = (range: DslSpan) => logicalSource ? range : { start: span.start + range.start, end: span.start + range.end };
      const authored = node.authoredMember;
      const sameOrdinaryCollection = selectedOrdinaryCollection?.name === base &&
        ordinaryAbsoluteGroupDeclaration(statementIndex, ownerIndex, path)?.statementId === selectedOrdinaryCollection.statementId;
      const qualified = authored ? resolveAuthoredInstanceExport(statementIndex, ownerIndex,
        { name: authored.receiver.name, nameSpan: physicalSpan(authored.receiver.nameSpan) },
        { name: authored.member.name, nameRange: physicalSpan(authored.member.nameRange) })
        : path.segments.length > 1 && !sameOrdinaryCollection
          ? resolveQualifiedModuleExport(statementIndex, ownerIndex, base, baseSpan) : null;
      const deferredQualified = qualified?.kind === "deferred" ? qualified : null;
      if ((authored && !deferredQualified) || (input.stagedRootScalarReferenceRoles && deferredQualified && !authored)) {
        return invalid("invalid", "公開 Record collection の member を . で指定してください。", baseSpan);
      }
      const exported = deferredQualified ? qualifiedCollectionExportFor(deferredQualified) : null;
      const parameter = path.segments.length === 1 && !path.absolute
        ? moduleParameterByName(statements, stableStatementIdByIndex, statementIndex, path.segments[0]!)
        : null;
      const lookup = !deferredQualified && !parameter
        ? (ownerIndex === null
            ? qualifiedSourceDeclarationResolution(sourceNamespace, statementIndex, path) ?? sourceDeclarationResolution(sourceNamespace, statementIndex, base)
            : resolveModuleLexicalPath(statementIndex, ownerIndex, path))
        : null;
      const collectionAnalysis = sourceNamespace.geometryArraySemanticAnalysis;
      const value = lookup?.kind === "resolved" && lookup.declaration.kind === "typedDeclaration"
        ? collectionAnalysis ? collectionValueSemanticForStatement(collectionAnalysis, lookup.declaration.statementIndex) : null
        : null;
      const carry = lookup?.kind === "resolved" && lookup.declaration.kind === "carry" && lookup.declaration.statement.kind === "element"
        ? lookup.declaration.statement.forCarries?.find((candidate) => candidate.name === lookup.declaration.name) ?? null
        : null;
      const carryArrayType = carry && isDslArrayValueType(carry.valueType) ? carry.valueType : null;
      const carryRecordIdentity = carryArrayType?.elementType.kind === "record"
        ? (() => {
            const typeLookup = lookup?.kind === "resolved"
              ? sourceDeclarationResolution(sourceNamespace, lookup.declaration.statementIndex, carryArrayType.elementType.name)
              : null;
            return typeLookup?.kind === "resolved" && typeLookup.declaration.kind === "recordDefinition"
              ? recordAnalysis?.definitionsByStatementIndex.get(typeLookup.declaration.statementIndex)?.statementId ?? null
              : carryArrayType.elementType.identity ?? null;
          })()
        : null;
      const carryValueType = carryArrayType
        ? {
            ...carryArrayType,
            elementType: carryArrayType.elementType.kind === "record" && carryRecordIdentity
              ? { ...carryArrayType.elementType, identity: carryRecordIdentity }
              : carryArrayType.elementType
          }
        : null;
      const carryValueId = carryValueType && lookup?.kind === "resolved"
        ? immutableCarryCollectionValueId(bindingIdForStableStatementId(lookup.declaration.statementId))
        : null;
      const valueType = exported?.kind === "collection"
        ? exported.valueType
        : parameter
          ? collectionAnalysis?.genericModuleParametersBySlot.get(`${parameter.definitionStatementId}:${parameter.parameterIndex}`)?.valueType ?? null
          : carryValueType ?? (collectionAnalysis ? collectionValueTypeFor(value) : null);
      if (isDslOptionalValueType(exported?.kind === "collection" ? exported.declaredValueType :
        parameter?.parameter.valueType ?? (value && "declaredValueType" in value ? value.declaredValueType : null))) {
        return invalid("invalid", "optional record collection は indexing 前に optional value を解決してください。", baseSpan);
      }
      const requiredElement = dslRequiredValueTypeOf(valueType?.elementType);
      const element = requiredElement?.kind === "record" ? requiredElement : null;
      const indexSource = input.logicalTextByStatementIndex?.get(statementIndex) ?? trimmed;
      const indexSemantic = analyzeAuthoredOrdinal(
        statementIndex, ownerIndex,
        indexSource.slice(node.index.span.start, node.index.span.end), node.index.span, {
          scalarResolver: reference => resolveIndexedScalar(statementIndex, ownerIndex, localBindings, reference),
          geometryPropertyResolver: reference => resolveGeometryProperty(statementIndex, ownerIndex, {
            ...reference, scalarMatchBinders: [...localBindings, ...(reference.scalarMatchBinders ?? [])]
          })
        }
      );
      if (!collectionAnalysis || !element || element.identity !== expectedTypeIdentity || !indexSemantic || indexSemantic.type?.kind !== "number") {
        return invalid("invalid", `collection「${base}」の element 型が expected record 型と一致しません。`, baseSpan, [], { key: "diagnostic.module-record-invalid-reference", parameters: { name: base } });
      }
      if (isDslOptionalValueType(valueType?.elementType) && !allowOptionalSelection) return invalid("invalid", "optional record collection member は使用前に optional value を解決してください。", span);
      const recordMembersFor = (valueId: string, seen: ReadonlySet<string> = new Set()): readonly (Extract<ModuleRecordSourceTarget, { kind: "recordValue" }> | null)[] => {
        if (seen.has(valueId)) return [];
        const value = collectionAnalysis.genericValuesByStatementId.get(valueId);
        if (!value?.value) return [];
        if (value.value.kind === "alias") return recordMembersFor(value.value.targetValueId, new Set([...seen, valueId]));
        if (value.value.kind === "map") {
          const source = input.logicalTextByStatementIndex?.get(value.statementIndex);
          const body = source ? parseScalarExpression(source, value.value.bodySpan).ast : null;
          // A whole-binder map preserves the original record occurrences,
          // including geometry fields that do not own scalar backing slots.
          return body?.kind === "reference" && body.name === value.value.binder
            ? recordMembersFor(value.value.sourceValueId, new Set([...seen, valueId]))
            : [];
        }
        // Branch alternatives are not consecutive members of one array.
        if (value.value.kind === "if" || value.value.kind === "match") return [];
        return recordMembersForValue(value.value, new Set([...seen, valueId]));
      };
      const recordMembersForValue = (
        value: DslArraySemanticValue<GenericArraySourceTarget>,
        seen: ReadonlySet<string>
      ): readonly (Extract<ModuleRecordSourceTarget, { kind: "recordValue" }> | null)[] => {
        if (value.kind === "alias") return recordMembersFor(value.targetValueId, seen);
        if (value.kind === "if" || value.kind === "match") return [];
        if (value.kind !== "literal") return [];
        return value.members.flatMap((member): (Extract<ModuleRecordSourceTarget, { kind: "recordValue" }> | null)[] => {
          if (member.sourceText.trim() === "none") return [null];
          if (member.target.kind !== "recordValue") return [];
          const recordValue = recordAnalysis?.valuesByStatementId.get(member.target.statementId);
          return recordValue?.typeIdentity
            ? [{
                kind: "recordValue" as const,
                statementId: member.target.statementId,
                statementIndex: member.target.statementIndex,
                typeIdentity: recordValue.typeIdentity
              }]
            : [];
        });
      };
      const exportedValueId = exported?.kind === "collection" ? exported.exportedStatementId : "";
      const members = recordMembersFor(value?.statementId ?? exportedValueId);
      const collectionTarget: ModuleScalarSourceTarget = exported?.kind === "collection"
        ? {
            kind: "deferredModuleCollectionExport",
            instanceStatementId: deferredQualified!.instance.statementId,
            instanceStatementIndex: deferredQualified!.instance.statementIndex,
            instanceName: deferredQualified!.instanceName,
            exportName: deferredQualified!.exportName,
            exportedStatementId: exported.exportedStatementId,
            exportedStatementIndex: exported.exportedStatementIndex,
            valueType: exported.valueType,
            ...(exported.exportedIdentity ? { exportedIdentity: exported.exportedIdentity } : {}),
            referenceSpan: span,
            instanceSpan: deferredQualified!.instanceSpan,
            memberSpan: deferredQualified!.memberSpan
          }
        : parameter
          ? {
              kind: "collectionParameter",
              definitionStatementId: parameter.definitionStatementId,
              parameterIndex: parameter.parameterIndex,
              valueType: valueType!,
              optional: isDslOptionalValueType(parameter.parameter.valueType)
            }
          : carryValueId
            ? {
                kind: "collectionValue",
                statementId: carryValueId,
                statementIndex: lookup!.kind === "resolved" ? lookup!.declaration.statementIndex : statementIndex,
                valueType: carryValueType!
              }
          : {
              kind: "collectionValue",
              statementId: value!.statementId,
              statementIndex: value!.statementIndex,
              valueType: valueType!
            };
      return {
        source: raw,
        span,
        typeIdentity: expectedTypeIdentity,
        valueType: valueType!.elementType,
        target: {
          kind: "recordCollectionIndex",
          collectionValueId: exported?.kind === "collection"
            ? geometryArrayDeferredModuleExportId(deferredQualified!.instance.statementId, deferredQualified!.exportName)
            : parameter
              ? `${parameter.definitionStatementId}:parameter:${parameter.parameterIndex}`
              : carryValueId ?? value!.statementId,
          collectionLength: parameter || exported || carryValueId ? null : collectionLengthForValueId(collectionAnalysis, value!.statementId),
          targetSourceOrder: parameter
            ? -1
            : exported
              ? deferredQualified!.instance.statementIndex
              : carryValueId && lookup?.kind === "resolved"
                ? lookup.declaration.statementIndex
                : value!.statementIndex,
          typeIdentity: expectedTypeIdentity,
          index: indexSemantic,
          collectionTarget,
          source: base,
          referenceSpan: span,
          nameSpan: baseSpan,
          ...(members.length > 0 ? { members } : {})
        },
        constructor: null,
        resolution: "resolved"
      };
    }
    const authored = input.stagedRootScalarReferenceRoles ? parseDslAuthoredGeometryOperandReference(trimmed) : null;
    // A map binder is a nominal Record receiver, not a Module instance.
    // Preserve the resolved field path on the reference so every projection
    // (scalar leaves, collection contents, geometry, source navigation) reads
    // from the same member of the selected source Record.
    // Geometry operand parsing intentionally admits only a restricted
    // postfix shape. Record projection owns *arbitrary* member paths, so
    // consume the complete shared authored reference parser here and prove
    // every nominal field before lowering.
    const recordPath = input.stagedRootScalarReferenceRoles
      ? parseDslSourceReferenceAt(trimmed, 0, trimmed.length, { rolePostfix: true }) : null;
    const recordReference = recordPath?.kind === "valid" && recordPath.end === trimmed.length ? recordPath.reference : null;
    const selectors = recordReference?.postfix;
    if (recordReference && selectors?.length && selectors.every(selector => selector.kind === "member" && !selector.optional)) {
      const baseSpan = { start: span.start + recordReference.pathRange.start, end: span.start + recordReference.pathRange.end };
      const receiver = recordSourceLookup(statementIndex, ownerIndex, recordReference.pathText, baseSpan);
      if (receiver.kind === "record" && receiver.target.kind === "recordValueForBinder") {
        const fields = selectors.filter((selector): selector is Extract<typeof selector, { kind: "member" | "geometry" }> => selector.kind === "member");
        const projected = recordMemberFor(receiver, fields.map(field => field.name).join("."));
        const required=projected&&dslRequiredValueTypeOf(projected.valueType);
        if (!projected || !isDslRecordValueType(required) || required.identity !== expectedTypeIdentity ||
            isDslOptionalValueType(projected.valueType)&&!allowOptionalSelection ||
            projected.fieldPath.length !== fields.length) {
          return invalid("invalid", "Record field の nominal type が expected Record と一致しません。");
        }
        return { source: raw, span, typeIdentity: expectedTypeIdentity, valueType: projected.valueType,
          target: receiver.target, constructor: null, resolution: "resolved",
          fieldProjection: { receiverSpan: baseSpan, fields: fields.map((field, index) => ({
            identity: projected.fieldPath[index]!, span: { start: span.start + field.nameRange.start, end: span.start + field.nameRange.end }
          })) } };
      }
    }
    const member = authored?.postfix?.[0];
    const authoredMember = authored && authored.postfix?.length === 1 && member?.kind === "member" ? member : null;
    const parsed = authoredMember && authored ? { kind: "valid" as const, reference: authored } : parseDslSourceReference(trimmed);
    if (parsed.kind === "valid" && parsed.reference.property === null) {
      const baseSpan = {
        start: span.start + parsed.reference.pathRange.start,
        end: span.start + parsed.reference.pathRange.end
      };
      const qualified = authoredMember ? resolveAuthoredInstanceExport(statementIndex, ownerIndex,
        { name: parsed.reference.pathText, nameSpan: baseSpan },
        { name: authoredMember.name, nameRange: { start: span.start + authoredMember.nameRange.start, end: span.start + authoredMember.nameRange.end } }) : null;
      if (authoredMember && !qualified) return invalid("invalid", "Record の公開メンバーを解決できません。");
      const base = authoredMember ? `${parsed.reference.pathText}.${authoredMember.name}` : parsed.reference.pathText;
      const resolved = recordSourceLookup(statementIndex, ownerIndex, base, baseSpan, qualified ?? undefined);
      if (input.stagedRootScalarReferenceRoles && !authoredMember &&
          resolved.kind === "record" && resolved.target.kind === "deferredModuleRecordExport" && !resolved.optionalMatchBinder) {
        return invalid("invalid", "Module instance の公開 Record には . を使用してください。");
      }
      if (resolved.kind === "record") {
        if (resolved.typeIdentity !== expectedTypeIdentity) {
          return invalid(
            "invalid",
            `record 値「${parsed.reference.pathText}」の nominal record 型が expected type と一致しません。`,
            baseSpan,
            resolved.target.kind === "recordValue"
              ? relatedAt(resolved.target.statementIndex, statements[resolved.target.statementIndex]?.nameSpan, "Related record value", { key: "diagnostic.related.record-value" })
              : [],
            { key: "diagnostic.module-record-invalid-reference", parameters: { name: parsed.reference.pathText } }
            );
        }
        if (authoredMember && !allowOptionalSelection && isDslOptionalValueType(resolved.valueType)) {
          return invalid("invalid", "optional Record は明示的に解決してから参照してください。");
        }
        const resolvedRecordParameter = resolved.target.kind === "recordParameter" ? resolved.target : null;
        if (
          resolvedRecordParameter &&
          isDslOptionalValueType(stateByIndex.get(
            definitionStates.find((candidate) => candidate.statementId === resolvedRecordParameter.definitionStatementId)?.statementIndex ?? -1
          )?.parameters[resolvedRecordParameter.parameterIndex]?.valueType) && !allowOptionalSelection && !resolved.optionalMatchBinder
        ) {
          return invalid(
            "invalid",
            `optional module parameter「${parsed.reference.pathText}」は optional value を解決してから参照してください。`,
            baseSpan,
            [],
            { key: "diagnostic.module-optional-value-required", parameters: { name: parsed.reference.pathText } }
          );
        }
        // The lexical/public/parameter owner has proved the exact nominal
        // receiver. Its declared wrapper, not the current runtime presence
        // or the shape of its scalar leaves, controls assignment admission.
        if (requiredRecordReferenceNeedsResolution(resolved.valueType, resolved.typeIdentity, expectedTypeIdentity, allowOptionalReference !== false)) {
          return invalid("invalid",
            `optional record 値「${base}」は optional value を解決してから参照してください。`,
            span, [], { key: "diagnostic.module-optional-value-required", parameters: { name: base } });
        }
        return {
          source: raw,
          span,
          typeIdentity: resolved.typeIdentity,
          target: resolved.target,
          constructor: null,
          resolution: "resolved",
          ...(resolved.valueType ? { valueType: resolved.valueType } : {})
        };
      }
      if (resolved.kind === "blocked") {
        if (resolved.diagnostic) addLocal(statementIndex, { ...resolved.diagnostic, span: baseSpan });
        return { source: raw, span, typeIdentity: null, target: null, constructor: null, resolution: resolved.resolution };
      }
    }

    const expectedDefinition = recordDefinitionFor(expectedTypeIdentity);
    if (!expectedDefinition) return invalid("invalid", "record Module parameter の definition を解決できません。");
    const constructor = parseRecordConstructorFields({ initializer: raw, initializerSpan: span, definition: expectedDefinition });
    if (!constructor) {
      return invalid("invalid", "record argument には同型 record の `name` または `RecordName(field: value, ...)` を指定してください。");
    }
    for (const constructorIssue of constructor.issues) addLocal(statementIndex, constructorIssue);
    const constructorPath = parseDslReferenceToken(constructor.name);
    const first = resolveModuleLexicalDeclaration(statementIndex, ownerIndex, constructorPath.segments[0]!);
    const targetLookup = first.kind === "resolved"
      ? resolveSourceLexicalPathFromDeclaration(sourceNamespace, first.declaration, constructorPath.segments.slice(1), { externalNamespaceResolver: input.externalNamespaceResolver }) : first;
    const targetDefinition = targetLookup.kind === "external"
      ? (() => {
          const entry = targetLookup.member.value as import("../document/multiDocumentPublicApi").MultiDocumentPublicApiEntry;
          return entry.family === "record" ? input.externalRecordDefinitionResolver?.(entry.identity.documentId, documentRecordTypeIdentity(entry.identity.documentId, entry.identity.localIdentity)) : undefined;
        })()
      : targetLookup.kind === "resolved" && targetLookup.declaration.kind === "recordDefinition"
        ? recordAnalysis!.definitionsByStatementIndex.get(targetLookup.declaration.statementIndex)
        : undefined;
    if (!targetDefinition) {
      return invalid("invalid", `record constructor「${constructor.name}」は expected record definition ではありません。`, constructor.nameSpan, [], { key: "diagnostic.module-record-invalid-reference", parameters: { name: constructor.name } });
    }
    if (targetDefinition.statementId !== expectedTypeIdentity) {
      return invalid("invalid", `constructor「${constructor.name}」の nominal record 型が expected type と一致しません。`, constructor.nameSpan, [], { key: "diagnostic.module-record-invalid-reference", parameters: { name: constructor.name } });
    }
    const beforeFields = localDiagnosticsByStatement.get(statementIndex)?.length ?? 0;
    const fields = analyzeRecordConstructorFields(statementIndex, ownerIndex, constructor.fields, localBindings);
    if (input.documentId && targetLookup.kind === "external" && targetLookup.namespace.kind === "import" &&
        constructor.issues.length === 0 && fields.every(field => field.valueExpression !== null) &&
        (localDiagnosticsByStatement.get(statementIndex)?.length ?? 0) === beforeFields) {
      authoredRecordImports.push(authoredRecordImportUse("constructor", targetLookup, statementIndex,
        statementIdAt(stableStatementIdByIndex, statementIndex), ownerIndex,
        constructor.nameSpan, constructor.name, targetDefinition.statementId));
    }
    return {
      source: raw,
      span,
      typeIdentity: expectedTypeIdentity,
      target: null,
      constructor: {
        name: constructor.name,
        nameSpan: constructor.nameSpan,
        targetTypeIdentity: targetDefinition.statementId,
        fields
      },
      resolution: constructor.issues.length === 0 ? "resolved" : "invalid"
    };
  };

  const arrayValueReferenceForRecordField = (
    statementIndex: number,
    ownerIndex: number | null,
    sourceText: string,
    sourceSpan: DslSpan
  ): { targetValueId: string; valueType: import("./dslValueTypes").DslArrayValueType } | null => {
    const parsed = parseDslSourceReference(sourceText.trim());
    if (parsed.kind !== "valid") return null;
    if (parsed.reference.property !== null) {
      const record = recordSourceLookup(statementIndex, ownerIndex, parsed.reference.pathText, sourceSpan);
      const member = record.kind === "record" ? recordMemberFor(record, parsed.reference.property) : null;
      if (!member || member.property || member.collectionIndex !== undefined || !isDslArrayValueType(member.valueType) || record.kind !== "record") return null;
      const target = record.target;
      const valueId = target.kind === "recordValue" ? recordValueCollectionIdFor([], target.statementId)
        : target.kind === "recordParameter" ? `${target.definitionStatementId}:parameter:${target.parameterIndex}`
        : target.kind === "recordValueForBinder" ? recordValueCollectionIdFor([], target.binderId) : null;
      return valueId ? { targetValueId: recordFieldContentsCollectionValueIdFor(valueId, member.fieldPath), valueType: member.valueType } : null;
    }
    const path = parsed.reference.path;
    const qualified = path.segments.length > 1
      ? resolveQualifiedModuleExport(statementIndex, ownerIndex, parsed.reference.pathText, sourceSpan)
      : null;
    const deferred = qualified?.kind === "deferred" ? qualified : null;
    const exported = deferred ? qualifiedCollectionExportFor(deferred) : null;
    if (exported?.kind === "collection") {
      return {
        targetValueId: geometryArrayDeferredModuleExportId(deferred!.instance.statementId, deferred!.exportName),
        valueType: exported.valueType
      };
    }
    if (path.segments.length === 1 && !path.absolute) {
      const parameter = moduleParameterByName(statements, stableStatementIdByIndex, statementIndex, path.segments[0]!);
      const parameterSlot = parameter ? `${parameter.definitionStatementId}:${parameter.parameterIndex}` : null;
      const geometryParameter = parameterSlot ? sourceNamespace.geometryArraySemanticAnalysis?.moduleParametersBySlot.get(parameterSlot) : null;
      const parameterValue = parameterSlot
        ? sourceNamespace.geometryArraySemanticAnalysis?.genericModuleParametersBySlot.get(parameterSlot)?.valueType
          ?? (geometryParameter ? dslValueTypeOfGeometryArrayType(geometryParameter.type) : null)
        : null;
      if (parameter && parameterValue) {
        return {
          targetValueId: `${parameter.definitionStatementId}:parameter:${parameter.parameterIndex}`,
          valueType: parameterValue
        };
      }
    }
    const lookup = ownerIndex === null
      ? qualifiedSourceDeclarationResolution(sourceNamespace, statementIndex, path) ?? sourceDeclarationResolution(sourceNamespace, statementIndex, parsed.reference.pathText)
      : resolveModuleLexicalPath(statementIndex, ownerIndex, path);
    if (lookup.kind !== "resolved" || lookup.declaration.kind !== "typedDeclaration") return null;
    const value = sourceNamespace.geometryArraySemanticAnalysis
      ? collectionValueSemanticForStatement(sourceNamespace.geometryArraySemanticAnalysis, lookup.declaration.statementIndex)
      : null;
    if (!value) return null;
    return {
      targetValueId: value.statementId,
      valueType: "valueType" in value ? value.valueType : dslValueTypeOfGeometryArrayType(value.type)
    };
  };

  function analyzeRecordFieldValue(
    statementIndex: number,
    ownerIndex: number | null,
    expectedType: import("./dslValueTypes").DslValueType,
    rawValue: string,
    valueSpan: DslSpan,
    localBindings: readonly CollectionControlFlowBinding[] = [],
    earlierCallArguments?: ReadonlyMap<string, ModuleScalarExpressionSemantic>
  ): ModuleRecordFieldValueExpressionSemantic | null {
    const scalarType = scalarExpressionTypeOfDslValueType(expectedType);
    const requiredExpectedType = dslRequiredValueTypeOf(expectedType) ?? expectedType;
    if (rawValue.trim() === "none" && isDslOptionalValueType(expectedType)) {
      if (scalarType) return { kind: "scalar", expression: {
        ast: { kind: "noneLiteral", span: valueSpan }, type: scalarType,
        references: [], geometryProperties: [], geometryBuiltinArguments: []
      } };
      if (isDslGeometryValueType(requiredExpectedType)) return { kind: "geometry", expression: { kind: "none", span: valueSpan } };
      if (isDslArrayValueType(requiredExpectedType)) return { kind: "collection", valueType: requiredExpectedType, value: { kind: "none", valueType: requiredExpectedType } };
    }
    if (scalarType) {
      const previousSuppressLocalDiagnostics = suppressLocalDiagnostics;
      if (suppressScalarRecordFieldDiagnostics) suppressLocalDiagnostics = true;
      const expression = analyzeExpression(
          statementIndex,
          ownerIndex,
          rawValue,
          valueSpan,
          scalarType,
          (reference) => collectionControlFlowBindingFor(statementIndex, localBindings, reference) ?? (ownerIndex === null
            ? resolveSourceScalar(statementIndex, null, reference.name, null, reference.span)
            : resolveBodyScalar(statementIndex, ownerIndex, reference)),
          undefined,
          (reference) => resolveGeometryProperty(statementIndex, ownerIndex, reference),
          (reference) => resolveGeometry(
            statementIndex,
            ownerIndex,
            reference.name,
            reference.span,
            reference.expectedGeometryType,
            {
              expectedInterfaceType: reference.expectedGeometryType, scalarMatchBinders: reference.scalarMatchBinders,
              role: reference.expectedGeometryType === "point" ? "pointReference" : "lineReference"
            }
          ),
          undefined,
          earlierCallArguments, undefined, "ordinary", localBindings
        );
      suppressLocalDiagnostics = previousSuppressLocalDiagnostics;
      return expression ? { kind: "scalar", expression } : null;
    }

    // The Record expression owns these already-typed arm bindings.
    // Geometry analysis uses the same scoped stack as direct geometry
    // matches, so nested geometry arms can still shadow these locals.
    if (isDslGeometryValueType(requiredExpectedType)) return withGeometryMatchBindings(statementIndex, localBindings, () => {
      const source = input.logicalTextByStatementIndex?.get(statementIndex);
      const parsed = source
        ? parseScalarExpression(source, valueSpan, { allowOpaqueNamedCalls: true, rolePostfix: input.stagedRootScalarReferenceRoles })
        : parseScalarExpression(rawValue, { start: 0, end: rawValue.length }, { allowOpaqueNamedCalls: true, rolePostfix: input.stagedRootScalarReferenceRoles });
      const geometryType = requiredExpectedType.kind === "point" ? "point" : "line";
      const expectedInterfaceType = requiredExpectedType.kind;
      const geometryExpression = parsed.ast && (parsed.ast.kind === "noneLiteral" || parsed.ast.kind === "valueIf" || parsed.ast.kind === "valueMatch")
        ? parseGeometryValueExpression({
            statementIndex,
            ownerIndex,
            source: source ?? rawValue,
            node: parsed.ast,
            expectedInterfaceType,
            expectedValueType: expectedType,
            analyzeScalar: (raw, span, type) => analyzeExpression(
              statementIndex,
              ownerIndex,
              raw,
              span,
              type,
              (reference) => ownerIndex === null
                ? resolveSourceScalar(statementIndex, null, reference.name, null, reference.span)
                : resolveBodyScalar(statementIndex, ownerIndex, reference),
              undefined,
              (reference) => resolveGeometryProperty(statementIndex, ownerIndex, reference),
              undefined
            ),
            resolveReference: (raw, span) => resolveGeometry(statementIndex, ownerIndex, raw, span, geometryType, {
              expectedInterfaceType,
              allowCoordinate: false,
              role: geometryType === "point" ? "pointReference" : "lineReference"
            }),
            parseConstruction: (raw, span, type) => parseGeometryValueConstruction(statementIndex, ownerIndex, raw, span, type),
            addDiagnostic: (diagnostic) => addLocal(statementIndex, diagnostic)
          })
        : parsed.ast?.kind === "call"
          ? (() => {
              const construction = parseGeometryValueConstruction(statementIndex, ownerIndex, rawValue, valueSpan, expectedInterfaceType);
              return construction ? { kind: "construction" as const, span: valueSpan, construction } : null;
            })()
          : (() => {
              const reference = resolveGeometry(
                statementIndex,
                ownerIndex,
                rawValue,
                valueSpan,
                geometryType,
                {
                  expectedInterfaceType,
                  allowCoordinate: false,
                  role: geometryType === "point" ? "pointReference" : "lineReference"
                }
              );
              return reference.resolution === "resolved" ? { kind: "reference" as const, span: valueSpan, reference } : null;
            })();
      return { kind: "geometry", expression: geometryExpression };
    });

    if (isDslRecordValueType(requiredExpectedType)) {
      if (rawValue.trim() === "none") {
        const requiredNone = requiredRecordNoneIssue(expectedType, valueSpan);
        if (requiredNone) {
          addLocal(statementIndex, requiredNone);
          return null;
        }
        return { kind: "record", expression: { kind: "none", span: valueSpan, valueType: expectedType } };
      }
      const reference = recordReferenceSemantic(
        statementIndex,
        ownerIndex,
        rawValue,
        valueSpan,
        requiredExpectedType.identity ?? null,
        isDslOptionalValueType(expectedType),
        localBindings
      );
      if (reference.constructor) return { kind: "record", expression: { kind: "constructor", span: valueSpan, constructor: reference.constructor } };
      return reference.target
        ? { kind: "record", expression: { kind: "reference", span: valueSpan, reference } }
        : { kind: "record", expression: null };
    }

    if (isDslArrayValueType(requiredExpectedType)) {
      const logicalSource = input.logicalTextByStatementIndex?.get(statementIndex);
      const source = logicalSource ?? rawValue;
      const span = logicalSource ? valueSpan : { start: 0, end: rawValue.length };
      const parsed = parseGeometryArrayExpression(source, span, input.stagedRootScalarReferenceRoles);
      for (const diagnostic of parsed.diagnostics) {
        addLocal(statementIndex, issue(diagnostic.code, diagnostic.span, diagnostic.message));
      }
      if (!parsed.expression || parsed.diagnostics.length > 0) return { kind: "collection", valueType: requiredExpectedType, value: null };
      const resolved = resolveDslArrayExpression<GenericArraySourceTarget>({
        bindingOwnerId: `${statementIdAt(stableStatementIdByIndex,statementIndex)}:record-field:${valueSpan.start}`,
        expectedType: requiredExpectedType,
        expectedValueType: expectedType,
        expression: parsed.expression,
        resolveArrayReference: (sourceText, sourceSpan) => {
          const path = parseDslReferenceToken(sourceText);
          const binding = !path.absolute && path.segments.length === 1
            ? [...localBindings].reverse().find(candidate => candidate.name === path.segments[0])
            : undefined;
          if (binding) return binding.collection
            ? { kind: "resolved", targetValueId: binding.collection.bindingId, valueType: binding.collection.valueType }
            : { kind: "invalid", diagnostic: { code: "array-reference-invalid", message: "局所束縛は collection ではありません。", span: sourceSpan } };
          const target = arrayValueReferenceForRecordField(statementIndex, ownerIndex, sourceText, sourceSpan);
          return target
            ? { kind: "resolved", targetValueId: target.targetValueId, valueType: target.valueType }
            : { kind: "invalid", diagnostic: { code: "array-reference-invalid", message: `未解決の array 参照です: ${sourceText}`, span: sourceSpan } };
        },
        resolveMember: (member) => {
          const elementType = requiredExpectedType.elementType;
          const literal = scanScalarSourceLiteral(member.text);
          if (literal) {
            if (elementType.kind === "choice" && literal.kind === "choice" && isChoiceOptionMember(elementType, literal.raw)) {
              return { kind: "resolved", value: { elementType, target: { kind: "scalarValue", statementId: `record-field:${valueSpan.start}`, statementIndex } } };
            }
            if (isDslScalarValueType(elementType) && literal.kind === elementType.kind) {
              return { kind: "resolved", value: { elementType, target: { kind: "scalarValue", statementId: `record-field:${valueSpan.start}`, statementIndex } } };
            }
            return { kind: "invalid", diagnostic: { code: "array-member-type-mismatch", message: `array member「${member.text}」の型が宣言型と一致しません。`, span: member.span } };
          }
          if (elementType.kind === "record") {
            const record = recordReferenceSemantic(statementIndex, ownerIndex, member.text, member.span, elementType.identity ?? null, false, localBindings);
            const inline = record.constructor ? [...(recordAnalysis?.valuesByStatementId.values() ?? [])].find(value =>
              value.statementIndex === statementIndex && value.typeIdentity === elementType.identity &&
              value.inlineCollectionMember?.span.start === member.span.start && value.inlineCollectionMember.span.end === member.span.end
            ) : null;
            const target = record.target?.kind === "recordValue" ? record.target
              : record.target?.kind === "recordParameter" ? { kind: "moduleParameterValue" as const,
                  definitionStatementId: record.target.definitionStatementId, parameterIndex: record.target.parameterIndex }
              : record.target?.kind === "recordCollectionIndex" &&
                  record.target.index.ast.kind === "numberLiteral"
                ? record.target.members?.[record.target.index.ast.value] ?? null
              : inline ? { kind: "recordValue" as const, statementId: inline.statementId, statementIndex }
              : null;
            return record.resolution === "resolved" && target
              ? { kind: "resolved", value: { elementType, target } }
              : { kind: "invalid", diagnostic: { code: "array-member-record-mismatch", message: `array member「${member.text}」の nominal record 型が一致しません。`, span: member.span } };
          }
          const parsedReference = parseDslSourceReference(member.text);
          if (isDslGeometryValueType(elementType) && (parsedReference.kind !== "valid" || parsedReference.reference.property !== null)) {
            return { kind: "invalid", diagnostic: { code: "array-invalid-member", message: "array member は immutable value reference で指定してください。", span: member.span } };
          }
          if (isDslGeometryValueType(elementType)) {
            const geometry = resolveGeometry(statementIndex, ownerIndex, member.text, member.span, elementType.kind === "point" ? "point" : "line", {
              expectedInterfaceType: elementType.kind,
              allowCoordinate: false,
              role: elementType.kind === "point" ? "pointReference" : "lineReference"
            });
            return geometry.target && geometry.resolution === "resolved"
              ? { kind: "resolved", value: { elementType, target: geometry.target as unknown as GenericArraySourceTarget } }
              : { kind: "invalid", diagnostic: { code: "array-member-geometry-mismatch", message: `array member「${member.text}」の geometry 型が一致しません。`, span: member.span } };
          }
          const scalar = scalarTypeOfDslValueType(elementType);
          if (!scalar) return { kind: "invalid", diagnostic: { code: "array-invalid-member", message: "array member は immutable value reference で指定してください。", span: member.span } };
          const expression = analyzeExpression(
            statementIndex,
            ownerIndex,
            member.text,
            member.span,
            scalar,
            reference => resolveIndexedScalar(statementIndex, ownerIndex, localBindings, reference),
            undefined,
            reference => resolveGeometryProperty(statementIndex, ownerIndex, {
              ...reference, scalarMatchBinders: [...localBindings, ...(reference.scalarMatchBinders ?? [])]
            }),
            undefined, undefined, undefined, undefined, "ordinary", localBindings
          );
          return expression
            ? { kind: "resolved", value: { elementType, target: { kind: "scalarExpression", statementId: `record-field:${member.span.start}`, statementIndex } } }
            : { kind: "invalid", diagnostic: { code: "array-member-type-mismatch", message: `array member「${member.text}」の型が宣言型と一致しません。`, span: member.span } };
        }
      });
      for (const diagnostic of resolved.diagnostics) {
        addLocal(statementIndex, issue(
          diagnostic.code,
          diagnostic.span,
          diagnostic.message,
          { presentation: diagnostic.presentation }
        ));
      }
      if (resolved.value) analyzeCollectionControlFlow(statementIndex, ownerIndex, source, resolved.value,
        (raw, span, expected, bindings) => analyzeExpression(statementIndex, ownerIndex, raw, span, expected,
          reference => collectionControlFlowBindingFor(statementIndex, bindings, reference) ?? (ownerIndex === null
            ? resolveSourceScalar(statementIndex, null, reference.name, null, reference.span)
            : resolveBodyScalar(statementIndex, ownerIndex, reference)), undefined,
          reference => resolveGeometryProperty(statementIndex, ownerIndex, reference), undefined,
          undefined, undefined, undefined, "ordinary", bindings),
        diagnostic => addLocal(statementIndex, diagnostic), localBindings);
      return { kind: "collection", valueType: requiredExpectedType, value: resolved.value };
    }
    return null;
  }

  const moduleRecordValueExpressionFor = ({
    statementIndex,
    ownerIndex,
    source,
    expression,
    expectedTypeIdentity,
    allowOptionalReference = false,
    expectedOptionalResult = false,
    localBindings = []
  }: {
    statementIndex: number;
    ownerIndex: number | null;
    source: string;
    expression: RecordValueExpressionSemantic;
    expectedTypeIdentity: RecordTypeIdentity | null;
    allowOptionalReference?: boolean;
    expectedOptionalResult?: boolean;
    localBindings?: readonly CollectionControlFlowBinding[];
  }): ModuleRecordValueExpressionSemantic | null => {
    const raw = source.slice(expression.span.start, expression.span.end);
    if (expression.kind === "constructor") {
      const reference = recordReferenceSemantic(statementIndex, ownerIndex, raw, expression.span, expectedTypeIdentity, false, localBindings);
      return reference.constructor
        ? { kind: "constructor", span: expression.span, constructor: reference.constructor, valueType: expression.valueType }
        : null;
    }
    if (expression.kind === "reference") {
      const optionalContext = allowOptionalReference || expectedOptionalResult;
      const previouslyAllowedSelection = allowOptionalReference || expression.reference.optionalMatchBinder === true || isDslOptionalValueType(expression.valueType);
      const optionalMode = optionalContext ? previouslyAllowedSelection ? true : "bare-optional-value" : false;
      const reference = recordReferenceSemantic(statementIndex, ownerIndex, raw, expression.span, expectedTypeIdentity, optionalMode, localBindings);
      return reference.target ? { kind: "reference", span: expression.span, reference, valueType: expression.valueType ?? reference.valueType } : null;
    }
    if (expression.kind === "collectionIndex") {
      const reference = recordReferenceSemantic(statementIndex, ownerIndex, raw, expression.span, expectedTypeIdentity, allowOptionalReference || isDslOptionalValueType(expression.valueType), localBindings);
      return reference.target?.kind === "recordCollectionIndex"
        ? { kind: "collectionIndex", span: expression.span, reference, valueType: expression.valueType }
        : null;
    }
    if (expression.kind === "none") return { kind: "none", span: expression.span, valueType: expression.valueType };
    if (expression.kind === "coalesce") {
      const left = expression.left ? moduleRecordValueExpressionFor({ statementIndex, ownerIndex, source, expression: expression.left, expectedTypeIdentity, allowOptionalReference: true, localBindings }) : null;
      const right = expression.right ? moduleRecordValueExpressionFor({ statementIndex, ownerIndex, source, expression: expression.right, expectedTypeIdentity, localBindings }) : null;
      if(expression.left?.kind==="reference"&&expression.left.reference.deferredLoopMember||
         expression.right?.kind==="reference"&&expression.right.reference.deferredLoopMember){
        const resultType=dslCoalesceResultType(left?.valueType,right?.valueType);
        if(!left||!right||!resultType){
          addLocal(statementIndex,issue("coalesce-type-mismatch",expression.span,"?? の Record 型が一致しません。"));
          return null;
        }
        return {kind:"coalesce",span:expression.span,left,right,valueType:resultType};
      }
      return { kind: "coalesce", span: expression.span, left, right, valueType: expression.valueType };
    }
    if (expression.kind === "if") {
      const condition = analyzeExpression(
        statementIndex,
        ownerIndex,
        source.slice(expression.condition.span.start, expression.condition.span.end),
        expression.condition.span,
        { kind: "boolean" },
        (reference) => collectionControlFlowBindingFor(statementIndex, localBindings, reference) ?? (ownerIndex === null
          ? resolveSourceScalar(statementIndex, null, reference.name, null, reference.span)
          : resolveBodyScalar(statementIndex, ownerIndex, reference)),
        undefined,
        (reference) => resolveGeometryProperty(statementIndex, ownerIndex, reference),
        undefined,
        undefined
      );
      return {
        kind: "if",
        span: expression.span,
        condition,
        thenBranch: expression.thenBranch
          ? moduleRecordValueExpressionFor({ statementIndex, ownerIndex, source, expression: expression.thenBranch, expectedTypeIdentity, expectedOptionalResult: allowOptionalReference || expectedOptionalResult, localBindings })
          : null,
        elseBranch: expression.elseBranch
          ? moduleRecordValueExpressionFor({ statementIndex, ownerIndex, source, expression: expression.elseBranch, expectedTypeIdentity, expectedOptionalResult: allowOptionalReference || expectedOptionalResult, localBindings })
          : null
      };
    }
    // Whole records already use singleton collection descriptors. Reuse the
    // generic optional-length presence signal without turning a record into
    // a scalar or evaluating any of its fields.
    const authoredRecordScrutinee = expression.optionalRecordMatch && expression.scrutinee.kind === "referenceAccess" &&
      expression.scrutinee.receiver.kind === "reference" && !expression.scrutinee.receiver.localArgumentDotSpan &&
      expression.scrutinee.postfix.length === 1 && expression.scrutinee.postfix[0]?.kind === "member" &&
      !expression.scrutinee.postfix[0].optional ? (() => {
        const { receiver, postfix, span } = expression.scrutinee;
        const member = postfix[0]!;
        if (receiver.kind !== "reference" || member.kind !== "member") return null;
        const qualified = resolveAuthoredInstanceExport(statementIndex, ownerIndex, receiver, member);
        if (qualified?.kind !== "deferred") return null;
        return recordSourceLookup(statementIndex, ownerIndex, `${receiver.name}.${member.name}`, span, qualified);
      })() : null;
    const recordMatch: RecordSourceLookup | null = authoredRecordScrutinee ?? (expression.optionalRecordMatch && expression.scrutinee.kind === "reference"
      ? recordSourceLookup(statementIndex, ownerIndex, expression.scrutinee.name, expression.scrutinee.span)
      : expression.optionalRecordMatch && expression.scrutinee.kind === "collectionIndex"
        ? (() => {
            const node = expression.scrutinee;
            const resolved = resolveCollectionIndex(statementIndex, ownerIndex, { name: node.name, span: node.nameSpan });
            const target = resolved.target;
            const valueType = target && "valueType" in target && target.valueType?.kind === "array" ? target.valueType.elementType : null;
            const type = dslRequiredValueTypeOf(valueType);
            if (!isDslOptionalValueType(valueType) || type?.kind !== "record" || !type.identity) return null;
            const reference = recordReferenceSemantic(statementIndex, ownerIndex, source.slice(node.span.start, node.span.end), node.span, type.identity, true);
            const definition = recordDefinitionFor(type.identity);
            return reference.target && definition ? { kind: "record" as const, target: reference.target, typeIdentity: type.identity, definition, valueType } : null;
          })()
        : null);
    if (input.stagedRootScalarReferenceRoles && expression.scrutinee.kind === "reference" &&
        recordMatch?.kind === "record" && recordMatch.target.kind === "deferredModuleRecordExport" && !recordMatch.optionalMatchBinder) {
      addLocal(statementIndex, issue("module-instance-member-requires-dot", recordMatch.target.memberSpan,
        "Module instance の公開 Record には . を使用してください。"));
      return null;
    }
    const recordMatchValueId = recordMatch?.kind === "record" && recordMatch.target.kind === "recordValue"
      ? recordValueCollectionIdFor([], recordMatch.target.statementId)
      : recordMatch?.kind === "record" && recordMatch.target.kind === "recordParameter"
        ? `${recordMatch.target.definitionStatementId}:parameter:${recordMatch.target.parameterIndex}`
        : recordMatch?.kind === "record" && recordMatch.target.kind === "deferredModuleRecordExport"
          ? geometryArrayDeferredModuleExportId(recordMatch.target.instanceStatementId, recordMatch.target.exportName)
          : recordMatch?.kind === "record" && recordMatch.target.kind === "recordCollectionIndex"
            ? indexedRecordValueCollectionIdFor(recordMatch.target.collectionValueId, recordMatch.target.index.ast) : null;
    const recordMatchType = recordMatch?.kind === "record" ? { kind: "record" as const, name: recordMatch.definition.name, identity: recordMatch.typeIdentity } : null;
    const recordScrutinee: ModuleScalarExpressionSemantic | null = recordMatchValueId && recordMatchType && isDslOptionalValueType(recordMatch?.kind === "record" ? recordMatch.valueType : null) ? {
      ast: expression.scrutinee.kind === "collectionIndex" ? { kind: "reference", span: expression.scrutinee.span, nameSpan: expression.scrutinee.nameSpan, name: expression.scrutinee.name }
        : expression.scrutinee.kind === "referenceAccess" ? { kind: "reference", span: expression.scrutinee.span, nameSpan: expression.scrutinee.span,
          name: source.slice(expression.scrutinee.span.start, expression.scrutinee.span.end) } : expression.scrutinee,
      type: { kind: "optional", valueType: recordMatchType },
      references: [{ name: expression.scrutinee.kind === "reference" ? expression.scrutinee.name
        : expression.scrutinee.kind === "referenceAccess" ? source.slice(expression.scrutinee.span.start, expression.scrutinee.span.end) : "", span: expression.scrutinee.span,
        nameSpan: expression.scrutinee.kind === "reference" ? expression.scrutinee.nameSpan : expression.scrutinee.span, target: null, resolution: "resolved",
        optionalCollectionMatch: { kind: "resolvedOptionalCollectionMatch", type: { kind: "optional", valueType: recordMatchType },
          valueType: { kind: "array", elementType: recordMatchType }, collectionValueId: recordMatchValueId, collectionLength: 1, targetSourceOrder: -1 } }],
      geometryProperties: [], geometryBuiltinArguments: []
    } : null;
    const scrutinee = recordScrutinee ?? analyzeExpression(
      statementIndex,
      ownerIndex,
      source.slice(expression.scrutinee.span.start, expression.scrutinee.span.end),
      expression.scrutinee.span,
      null,
      (reference) => collectionControlFlowBindingFor(statementIndex, localBindings, reference) ?? (ownerIndex === null
        ? resolveSourceScalar(statementIndex, null, reference.name, null, reference.span)
        : resolveBodyScalar(statementIndex, ownerIndex, reference)),
      undefined,
      (reference) => resolveGeometryProperty(statementIndex, ownerIndex, reference),
      undefined,
      undefined
    );
    if (scrutinee) {
      if (scrutinee.type?.kind === "optional") {
        validateOptionalMatchExhaustiveness({
          scrutineeType: scrutinee.type,
          scrutineeSpan: expression.scrutinee.span,
          matchSpan: expression.span,
          arms: expression.arms,
          addDiagnostic: (diagnostic) => addLocal(statementIndex, diagnostic)
        });
      } else {
        validateChoiceMatchExhaustiveness({
          scrutineeType: scrutinee.type,
          scrutineeSpan: expression.scrutinee.span,
          matchSpan: expression.span,
          arms: expression.arms,
          addDiagnostic: (diagnostic) => addLocal(statementIndex, diagnostic)
        });
      }
    }
    const someType = scrutinee?.type?.kind === "optional"
      ? scalarTypeOfDslValueType(scrutinee.type.valueType)
      : null;
    return {
      kind: "match",
      ...(expression.optionalRecordMatch ? { optionalRecordMatch: true as const } : {}),
      ...(recordMatch?.kind === "record" ? { recordScrutinee: recordMatch.target } : {}),
      span: expression.span,
      scrutinee,
      arms: expression.arms.map((arm) => {
        const binderId = arm.label === "some" && arm.binder && someType
          ? optionalMatchBinderId(expression.span.start, arm.labelSpan.start, arm.binderSpan?.start ?? arm.labelSpan.end)
          : null;
        const armBindings = binderId && arm.binder && someType
          ? [...localBindings, { name: arm.binder, bindingId: binderId, type: someType }]
          : localBindings;
        return {
          label: arm.label,
          labelSpan: arm.labelSpan,
          ...(arm.choiceMarker ? { choiceMarker: true } : {}),
          binder: arm.binder,
          binderSpan: arm.binderSpan,
          expression: (() => {
            const definition = recordMatchType ? recordDefinitionFor(recordMatchType.identity) : null;
            const binding = arm.label === "some" && arm.binder && recordMatch?.kind === "record" && definition ? {
              name: arm.binder,
              binderId: optionalMatchBinderId(expression.span.start, arm.labelSpan.start, arm.binderSpan?.start ?? arm.labelSpan.end),
              source: { ...recordMatch, optionalMatchBinder: true as const, valueType: dslRequiredValueTypeOf(recordMatch.valueType) ?? undefined,
                target: recordMatch.target.kind === "recordValue"
                  ? { ...recordMatch.target, valueExpressionKind: "match" as const }
                  : recordMatch.target.kind === "recordCollectionIndex" && recordMatch.target.index.ast.kind === "numberLiteral" && recordMatch.target.members?.[recordMatch.target.index.ast.value]
                    ? { ...recordMatch.target.members[recordMatch.target.index.ast.value]!, valueExpressionKind: "match" as const }
                    : recordMatch.target }
            } : null;
            if (binding) activeRecordMatchBindings.push(binding);
            try {
              return arm.expression ? moduleRecordValueExpressionFor({ statementIndex, ownerIndex, source, expression: arm.expression, expectedTypeIdentity, expectedOptionalResult: allowOptionalReference || expectedOptionalResult, localBindings: armBindings }) : null;
            } finally { if (binding) activeRecordMatchBindings.pop(); }
          })()
        };
      })
    };
  };

  const scalarRecordFieldPathsFor = (definition: RecordDefinitionSemantic) =>
    scalarRecordFieldPaths(recordAnalysis, definition);

  const recordValueFieldExpressionsFor = (
    expression: ModuleRecordValueExpressionSemantic, definition: RecordDefinitionSemantic
  ): ModuleRecordValueSemantic["fieldExpressions"] => [
    ...(expression.kind === "constructor" ? definition.fields : readableRecordFields(definition)).map(field => {
      const type = scalarExpressionTypeOfDslValueType(field.type);
      return {
        field: field.identity,
        expression: type ? moduleRecordFieldExpressionFor(expression, { ...field, type }) : null,
        valueExpression: expression.kind === "constructor"
          ? expression.constructor.fields.find(candidate => candidate.field.fieldIndex === field.fieldIndex)?.valueExpression ?? null
          : null
      };
    }),
    // Constructors already own recursively lowered field inputs. Publishing
    // another synthesized projection for them duplicates optional-ancestor
    // reads and changes the carrier of an existing binding. Only computed
    // Record values need the full nominal-path scalar projection here.
    ...(expression.kind === "constructor" ? [] : scalarRecordFieldPathsFor(definition).filter(({path}) => path.length > 1)).map(({field,path,type}) => ({
      field: field.identity, fieldPath: path,
      expression: moduleRecordFieldExpressionFor(expression, {...field,type,fieldPath:path})
    }))
  ];

  const moduleRecordValueExpressionFromAst = ({
    statementIndex,
    ownerIndex,
    source,
    ast,
    expectedTypeIdentity,
    optionalBareOperand = false
  }: {
    statementIndex: number;
    ownerIndex: number | null;
    source: string;
    ast: ScalarExpressionAst;
    expectedTypeIdentity: RecordTypeIdentity;
    optionalBareOperand?: boolean;
  }): ModuleRecordValueExpressionSemantic | null => {
    const requiredRecordType: DslValueType = {
      kind: "record",
      name: recordDefinitionFor(expectedTypeIdentity)?.name ?? expectedTypeIdentity,
      identity: expectedTypeIdentity
    };
    if (ast.kind === "noneLiteral") {
      return { kind: "none", span: ast.span, valueType: { kind: "optional", valueType: requiredRecordType } };
    }
    if (ast.kind === "binary" && ast.operator === "??") {
      const left = moduleRecordValueExpressionFromAst({
        statementIndex,
        ownerIndex,
        source,
        ast: ast.left,
        expectedTypeIdentity,
        optionalBareOperand: true
      });
      const right = moduleRecordValueExpressionFromAst({
        statementIndex,
        ownerIndex,
        source,
        ast: ast.right,
        expectedTypeIdentity
      });
      const leftType = left?.valueType ?? (left?.kind === "reference" ? left.reference.valueType : undefined);
      const rightType = right?.valueType ?? (right?.kind === "reference" ? right.reference.valueType : undefined);
      const resultType = dslCoalesceResultType(leftType, rightType);
      if (!resultType) {
        addLocal(statementIndex, issue(
          "coalesce-type-mismatch",
          ast.span,
          "?? の record operands は optional な同一 nominal record 型と、その underlying record 型である必要があります。",
          { presentation: { key: "diagnostic.coalesce-type-mismatch" } }
        ));
        return null;
      }
      return { kind: "coalesce", span: ast.span, left, right, valueType: resultType };
    }
    if (ast.kind === "valueIf") {
      const condition = analyzeExpression(
        statementIndex,
        ownerIndex,
        source.slice(ast.condition.span.start, ast.condition.span.end),
        ast.condition.span,
        { kind: "boolean" },
        (reference) => ownerIndex === null
          ? resolveSourceScalar(statementIndex, null, reference.name, null, reference.span)
          : resolveBodyScalar(statementIndex, ownerIndex, reference),
        undefined,
        (reference) => resolveGeometryProperty(statementIndex, ownerIndex, reference),
        undefined
      );
      return {
        kind: "if",
        span: ast.span,
        condition,
        thenBranch: moduleRecordValueExpressionFromAst({
          statementIndex,
          ownerIndex,
          source,
          ast: ast.thenBranch,
          expectedTypeIdentity, optionalBareOperand
        }),
        elseBranch: ast.elseBranch ? moduleRecordValueExpressionFromAst({
          statementIndex,
          ownerIndex,
          source,
          ast: ast.elseBranch,
          expectedTypeIdentity, optionalBareOperand
        }) : { kind: "none", span: { start: ast.span.end, end: ast.span.end } }
      };
    }
    if (ast.kind === "valueMatch") {
      const scrutinee = analyzeExpression(
        statementIndex,
        ownerIndex,
        source.slice(ast.scrutinee.span.start, ast.scrutinee.span.end),
        ast.scrutinee.span,
        null,
        (reference) => ownerIndex === null
          ? resolveSourceScalar(statementIndex, null, reference.name, null, reference.span)
          : resolveBodyScalar(statementIndex, ownerIndex, reference),
        undefined,
        (reference) => resolveGeometryProperty(statementIndex, ownerIndex, reference),
        undefined
      );
      if (scrutinee) {
        if (scrutinee.type?.kind === "optional") {
          validateOptionalMatchExhaustiveness({
            scrutineeType: scrutinee.type,
            scrutineeSpan: ast.scrutinee.span,
            matchSpan: ast.span,
            arms: ast.arms,
            addDiagnostic: (diagnostic) => addLocal(statementIndex, diagnostic)
          });
        } else {
          validateChoiceMatchExhaustiveness({
            scrutineeType: scrutinee.type,
            scrutineeSpan: ast.scrutinee.span,
            matchSpan: ast.span,
            arms: ast.arms,
            addDiagnostic: (diagnostic) => addLocal(statementIndex, diagnostic)
          });
        }
      }
      return {
        kind: "match",
        span: ast.span,
        scrutinee,
        arms: ast.arms.map((arm) => ({
          label: arm.label,
          labelSpan: arm.labelSpan,
          ...(arm.choiceMarker ? { choiceMarker: true } : {}),
          binder: arm.binder,
          binderSpan: arm.binderSpan,
          expression: moduleRecordValueExpressionFromAst({
            statementIndex,
            ownerIndex,
            source,
            ast: arm.expression,
            expectedTypeIdentity, optionalBareOperand
          })
        }))
      };
    }
    const raw = source.slice(ast.span.start, ast.span.end);
    const reference = recordReferenceSemantic(statementIndex, ownerIndex, raw, ast.span, expectedTypeIdentity,
      optionalBareOperand ? "bare-optional-value" : false);
    if (ast.kind === "collectionIndex") {
      return reference.target?.kind === "recordCollectionIndex"
        ? { kind: "collectionIndex", span: ast.span, reference }
        : null;
    }
    if (reference.constructor) return { kind: "constructor", span: ast.span, constructor: reference.constructor, valueType: requiredRecordType };
    return reference.target ? { kind: "reference", span: ast.span, reference, valueType: reference.valueType ?? requiredRecordType } : null;
  };

  const moduleRecordCollectionBodyFor = ({
    value,
    mapped,
    statement,
    ownerIndex
  }: {
    value: { statementId: string; statementIndex: number };
    mapped: DslArrayMappedValue;
    statement: Extract<DslStatement, { kind: "typedDeclaration" }>;
    ownerIndex: number | null;
  }): NonNullable<ModuleDefinitionSemantic["mappedRecordCollectionBodies"]>[number] | null => {
    if (mapped.sourceElementType.kind !== "record" || mapped.resultElementType.kind !== "record") return null;
    const sourceTypeIdentity = mapped.sourceElementType.identity;
    const resultTypeIdentity = mapped.resultElementType.identity;
    if (!sourceTypeIdentity || !resultTypeIdentity) return null;
    const sourceDefinition = recordDefinitionFor(sourceTypeIdentity);
    const resultDefinition = recordDefinitionFor(resultTypeIdentity);
    const initializerSpan = statement.payloadSpans.initializer;
    if (!sourceDefinition || !resultDefinition || !initializerSpan) return null;
    const source = `${" ".repeat(initializerSpan.start)}${statement.initializer}`;
    const parsed = parseScalarExpression(source, mapped.bodySpan, { allowOpaqueNamedCalls: true, rolePostfix: input.stagedRootScalarReferenceRoles });
    for (const parserDiagnostic of parsed.diagnostics) {
      addLocal(value.statementIndex, parserDiagnostic);
    }
    if (!parsed.ast) return null;
    const binder: Extract<ModuleRecordSourceTarget, { kind: "recordValueForBinder" }> = {
      kind: "recordValueForBinder",
      binderId: mapped.binderId,
      statementId: value.statementId,
      statementIndex: value.statementIndex,
      name: mapped.binder,
      typeIdentity: sourceTypeIdentity
    };
    const previousBinder = activeRecordValueBinder;
    activeRecordValueBinder = binder;
    try {
      const expression = moduleRecordValueExpressionFromAst({
        statementIndex: value.statementIndex,
        ownerIndex,
        source,
        ast: parsed.ast,
        expectedTypeIdentity: resultTypeIdentity
      });
      if (!expression) return null;
      const fields = scalarRecordFieldPathsFor(resultDefinition).map(({ field, path: fieldPath, type }) => ({
        field: field.identity,
        fieldName: field.name,
        type,
        fieldPath,
        body: moduleRecordFieldExpressionFor(expression, { ...field, type, fieldPath })
      }));
      const requiresConstructorProjection = (field: (typeof fields)[number]) =>
        recordDefinitionFor(field.field.recordStatementId)?.computedFields?.some(candidate =>
          candidate.fieldIndex === field.field.fieldIndex);
      if (fields.some(field => !field.body && !requiresConstructorProjection(field))) return null;
      // A direct/reference map can forward computed fields from the binder.
      // Constructor paths supply inputs only; the runtime extends the map
      // with definition-owned computed templates on its result member.
      const fieldsWithBodies = fields.flatMap(field => field.body ? [{ ...field, body: field.body }] : []);
      return {
        statementId: value.statementId,
        statementIndex: value.statementIndex,
        binderId: mapped.binderId,
        sourceTypeIdentity,
        resultTypeIdentity,
        expression,
        binderFields: scalarRecordFieldPathsFor(sourceDefinition).map(({ field, path: fieldPath, type }) => ({
          field: field.identity,
          fieldName: field.name,
          type,
          fieldPath
        })),
        fields: fieldsWithBodies
      };
    } finally {
      activeRecordValueBinder = previousBinder;
    }
  };

  // Root elements normally use the ordinary document NameIndex. Keep the
  // source-only result of the same resolver here as an editor projection too;
  // ordinary references suppress diagnostics because their existing compiler
  // owns validation, while qualified module exports retain this pass's
  // established diagnostic behavior.
  const rootGeometryReferencesByStatementId = new Map<StatementIdentity, ModuleGeometryReferenceSite[]>();
  const rootGeometryValueScalarSites = new Map<StatementIdentity, ModuleScalarExpressionSite>();
  // Root semantic typing deliberately delegates these diagnostics to the
  // ordinary binding compiler. The exact authored source occurrence is still
  // useful if that compiler has no admitted receiver in an authoring projection.
  // Do not make the sidecar an additional completed-document diagnostic owner.
  const rootScalarSourceReferenceDiagnostics = new Map<StatementIdentity, DslDiagnostic[]>();
  const retainRootScalarSourceReferences=(statementIndex:number,added:readonly LocalDiagnostic[])=>{
    const statement=statements[statementIndex];
    const statementId=stableStatementIdByIndex.get(statementIndex);
    if(!statement||!statementId)return;
    const exact=added.filter(diagnostic=>{
      if(diagnostic.code==="module-undefined-reference"||diagnostic.code==="module-undefined-geometry-reference"||
        diagnostic.code==="module-ambiguous-reference"||diagnostic.code==="module-ambiguous-geometry-reference"||
        diagnostic.code==="module-unknown-geometry-property")return true;
      // An unresolved authored access can surface as a generic access/type
      // error in the Module parser. Reuse its exact physical receiver and
      // lexical namespace, not the name of a failed runtime row.
      const logical=input.logicalTextByStatementIndex?.get(statementIndex);
      if(!logical)return false;
      const raw=logical.slice(diagnostic.span.start,diagnostic.span.end);
      const parsed=parseDslSourceReferenceAt(raw,0,raw.length,{rolePostfix:input.stagedRootScalarReferenceRoles});
      if(parsed.kind!=="valid"||parsed.end!==raw.length)return false;
      const lookup=resolveSourceLexicalPath(sourceNamespace,statementIndex,parsed.reference.path);
      if(diagnostic.code==="module-geometry-property-reference")return lookup.kind==="undefined";
      // A missing temporary binding for another omitted declaration is not
      // an authored error. Reading one's own lexical declaration is a cycle.
      if(diagnostic.code==="module-document-binding-unavailable")return lookup.kind==="resolved"&&
        lookup.declaration.statementId===statementId;
      return false;
    }).flatMap(diagnostic=>{
        // The only admitted unavailable binding above is an exact self read;
        // report the authored cycle rather than a transient missing runtime ID.
        const checked=diagnostic.code==="module-document-binding-unavailable"?
          issue("dependency-cycle",diagnostic.span,`依存関係 cycle: ${statement.name} -> ${statement.name}`,
            {presentation:{key:"diagnostic.dependency-cycle",parameters:{names:`${statement.name} -> ${statement.name}`}}}):diagnostic;
        const projected=toDiagnostic(spans,statement,checked);
        return projected.physicalSpan?.segments.length?[{...projected,statementIndex}]:[];
      });
    if(exact.length)rootScalarSourceReferenceDiagnostics.set(statementId,
      [...rootScalarSourceReferenceDiagnostics.get(statementId)??[],...exact]);
  };
  const rootElementScalarExpressionsByStatementId = new Map<StatementIdentity, ModuleScalarExpressionSite[]>();
  const rootParentReferencesByStatementId = new Map<StatementIdentity, ModuleParentReferenceSite>();
  const rootRecordValuesByStatementId = new Map<StatementIdentity, ModuleRecordValueSemantic>();
  const rootMappedScalarCollectionBodies = new Map<string, ModuleDefinitionSemantic["mappedScalarCollectionBodies"][number]>();
  const rootMappedRecordCollectionBodies: ModuleSemanticAnalysis["mappedRecordCollectionBodies"][number][] = [];
  // Ordinary Record declarations must retain the authored immutable geometry
  // target before executable alias expansion. Only inline collection members
  // require the later collection control-flow binding proof.
  const analyzeRootRecordValues = (deferredInlineMembers: boolean) => {
    for (const value of recordAnalysis?.valuesByStatementId.values() ?? []) {
      if (moduleOwnerIndexOf(statements, value.statementIndex) !== null || !value.typeIdentity ||
          Boolean(value.inlineCollectionMember) !== deferredInlineMembers) continue;
      const statement = statements[value.statementIndex];
      const initializerSpan = statement?.kind === "typedDeclaration" ? statement.payloadSpans.initializer : undefined;
      if (!initializerSpan || statement?.kind !== "typedDeclaration") continue;
      const source = input.logicalTextByStatementIndex?.get(value.statementIndex) ?? `${" ".repeat(initializerSpan.start)}${statement.initializer}`;
      const definition = recordDefinitionFor(value.typeIdentity);
      const hasGeneralizedFields = Boolean(definition?.fields.some((field) => scalarTypeOfDslValueType(field.type) === null));
      const previous: boolean = suppressLocalDiagnostics;
      const previousSuppressScalarRecordFieldDiagnostics: boolean = suppressScalarRecordFieldDiagnostics;
      const inlineCollection = value.inlineCollectionMember ? sourceNamespace.geometryArraySemanticAnalysis?.genericValuesByStatementId.get(value.inlineCollectionMember.collectionStatementId) : null;
      const lazyInlineRecord = Boolean(value.inlineCollectionMember?.conditional || inlineCollection && isDslOptionalValueType(inlineCollection.valueType.elementType));
      const stagedQualifiedReference = input.stagedRootScalarReferenceRoles && value.reference &&
        (value.reference.deferredAuthoredModuleExport || value.reference.deferredLoopMember || parseDslReferenceToken(value.reference.name).segments.length > 1);
      suppressLocalDiagnostics = !stagedQualifiedReference && !lazyInlineRecord && !hasGeneralizedFields && !(value.valueExpression?.kind==="coalesce"&&(value.valueExpression.left?.kind==="reference"&&value.valueExpression.left.reference.deferredLoopMember||value.valueExpression.right?.kind==="reference"&&value.valueExpression.right.reference.deferredLoopMember)) && !(value.valueExpression?.kind === "match" && value.valueExpression.optionalRecordMatch);
      suppressScalarRecordFieldDiagnostics = !lazyInlineRecord && hasGeneralizedFields;
      let valueExpression: ModuleRecordValueExpressionSemantic | null = null;
      try {
        if (value.valueExpression) {
          valueExpression = moduleRecordValueExpressionFor({
            statementIndex: value.statementIndex,
            ownerIndex: null,
            source,
            expression: value.valueExpression,
            expectedTypeIdentity: value.typeIdentity,
            expectedOptionalResult: isDslOptionalValueType(value.declaredValueType),
            localBindings:inlineRecordCollectionBindings.get(value.statementId)
          });
        } else if (value.constructor) {
          const reference = recordReferenceSemantic(value.statementIndex, null, statement.initializer, initializerSpan, value.typeIdentity);
          valueExpression = reference.constructor
            ? { kind: "constructor", span: initializerSpan, constructor: reference.constructor }
            : null;
        } else if (value.reference) {
          const reference = recordReferenceSemantic(value.statementIndex, null, value.reference.name, value.reference.span, value.typeIdentity,
            isDslOptionalValueType(value.declaredValueType));
          valueExpression = reference.target
            ? { kind: "reference", span: value.reference.span, reference, valueType:reference.valueType }
            : null;
        }
      } finally {
        suppressLocalDiagnostics = previous;
        suppressScalarRecordFieldDiagnostics = previousSuppressScalarRecordFieldDiagnostics;
      }
      if (!valueExpression || !definition) continue;
      const fieldExpressions = recordValueFieldExpressionsFor(valueExpression, definition);
      const target: ModuleRecordSourceTarget = {
        kind: "recordValue",
        statementId: value.statementId,
        statementIndex: value.statementIndex,
        typeIdentity: value.typeIdentity,
        ...((valueExpression.kind === "coalesce" || valueExpression.kind === "match" && valueExpression.optionalRecordMatch) ? { valueExpressionKind: valueExpression.kind } : {})
      };
      rootRecordValuesByStatementId.set(value.statementId, {
        value, collectionCapturedBindingIds:inlineRecordCollectionBindings.get(value.statementId)?.flatMap(binding=>binding.bindingId&&binding.type?[binding.bindingId]:[]),
        target,
        fields: valueExpression.kind === "constructor" ? valueExpression.constructor.fields : [],
        valueExpression,
        fieldExpressions,
        declaredValueType: value.declaredValueType
      });
    }
  };
  analyzeRootRecordValues(false);
  operandExportBinding.bind = (definition, blockIndex, blockId, entry, entryIndex) => {
    const savedDiagnostics = localDiagnosticsByStatement.get(blockIndex)?.slice() ?? [];
    // The two ordinary overloads are disjoint in kind. Probe both against
    // the same authored site, never via an invented const or a typed stub.
    const read = (kind: "point" | "line") => {
      const reference = resolveGeometry(blockIndex, definition.statementIndex, entry.referenceOperand!, entry.targetSpan, kind,
        { expectedInterfaceType: kind === "point" ? "point" : "path", captureProvenInterface: true });
      localDiagnosticsByStatement.set(blockIndex, savedDiagnostics.slice());
      const proven = reference.valueType;
      if (proven && (!isDslGeometryValueType(proven) ||
          !isModuleGeometryInterfaceAssignable(proven.kind, kind === "point" ? "point" : "path"))) return undefined;
      return reference.resolution === "resolved" || reference.resolution === "deferred" && proven ? reference : undefined;
    };
    const reference = read("point") ?? read("line");
    const target = reference?.target;
    const backingCollection = target?.kind === "collectionIndex"
      ? sourceNamespace.geometryArraySemanticAnalysis?.valuesByStatementId.get(target.collectionValueId) ??
        sourceNamespace.geometryArraySemanticAnalysis?.genericValuesByStatementId.get(target.collectionValueId)
      : undefined;
    // Field projections retain their complete typed path. Only the source
    // location comes from the owning record or parameter declaration.
    const owner = target?.kind === "recordFieldValue" ? target.record : target;
    const parameterOwner = (owner?.kind === "parameter" || owner?.kind === "instanceViewMember" || owner?.kind === "recordParameter") &&
      definition.statementId === owner.definitionStatementId &&
      definition.parameters.some(item => item.parameterIndex === owner.parameterIndex) ? definition : undefined;
    const backing = owner && "statementIndex" in owner ? owner
      : owner && "instanceStatementIndex" in owner ? { statementIndex: owner.instanceStatementIndex, statementId: owner.instanceStatementId }
      : owner?.kind === "constructionInput" && owner.sourceTarget
        ? { statementIndex: owner.ownerStatementIndex, statementId: owner.ownerStatementId }
      : backingCollection ?? parameterOwner;
    const backingIndex = backing?.statementIndex;
    const backingId = backing?.statementId;
    const interfaceType = reference?.valueType && isDslGeometryValueType(reference.valueType) ? reference.valueType.kind
      : target && "pointKey" in target && target.pointKey ? "point"
      : target?.kind === "collectionIndex" ? target.elementInterfaceType
      : backingIndex !== undefined && (target?.kind === "sourceGeometry" || target?.kind === "forGroupOccurrence")
        ? moduleGeometryInterfaceTypeOfElement(statements[backingIndex])
      : undefined;
    if (!reference || !target || !interfaceType || !backingId || backingIndex === undefined) {
      return undefined;
    }
    // A read probe accepts line as a path, but the published operand and
    // its typed lowering retain the actual interface rather than the probe.
    const backingTarget = target.kind === "forGroupOccurrence" || target.kind === "collectionIndex" || target.kind === "deferredModuleExport"
      ? { ...target, expectedInterfaceType: interfaceType } : target;
    const direct=target.kind==="parameter"&&directExportParameterName(entry)===entry.referenceOperand&&target.definitionStatementId===definition.statementId&&
      !target.pointKey&&!target.stagePath?.some(part=>part!=="final")
      ?definition.parameters.find(parameter=>parameter.parameterIndex===target.parameterIndex&&parameter.name===entry.referenceOperand&&isDirectGeometryExportParameter(parameter)):undefined;
    const sourceSlot = { ...entry, blockStatementId: blockId, blockStatementIndex: blockIndex, entryIndex,
      ...(direct?{directParameter:directParameterExportSlot(direct)}:{}),
      declarationStatementIds: [], targetStatementId: backingId, targetStatementIndex: backingIndex,
      geometryOperand: { ...reference, target: backingTarget } };
    const slotId = moduleOperandExportId(blockId,entryIndex);
    const value = {
      kind: "geometry" as const, category: null, interfaceType,
      name: entry.name, ownerModuleDefinitionStatementId: definition.statementId,
      exportedStatementId: slotId, exportedStatementIndex: blockIndex, sourceOrder: blockIndex,
      sourceSlot, backingTarget,
      ...(input.documentId ? { exportedIdentity: qualifySemanticIdentity(input.documentId, slotId) } : {})
    };
    const targetKey = moduleExportOperandKey(backingTarget, backingId);
    return { kind: "operand", value, targetKey };
  };

  // Default expressions use the same initialized lexical/property helpers as
  // ordinary expressions. Evaluate them before any instance binding.
  for (const definition of definitionStates) {
    for (const [parameterIndex, parameter] of definition.parameters.entries()) {
      if (parameter.defaultValue === null || parameter.type === null) continue;
      const parameterRelated = relatedForParameter(definition, parameterIndex, true);
      const scalarType = scalarTypeOf(parameter.type);
      if (!scalarType) {
        addLocal(definition.statementIndex, issue("module-geometry-default", parameter.defaultSpan ?? definition.statement.keywordSpan, `geometry parameter「${parameter.name}」には default を指定できません。`, { relatedSources: relatedForParameter(definition, parameterIndex), presentation: { key: "diagnostic.module-geometry-default", parameters: { name: parameter.name } } }));
        continue;
      }
      const defaultSpan = parameter.defaultSpan;
      if (!defaultSpan) continue;
      const semantic = analyzeExpression(
        definition.statementIndex,
        definition.statementIndex,
        parameter.defaultValue,
        defaultSpan,
        scalarExpressionTypeOfDslValueType(parameter.valueType),
        (reference) => resolveDefaultScalar(definition, parameterIndex, reference),
        undefined,
        (reference) => resolveDefaultGeometryProperty(definition, parameterIndex, reference),
        undefined,
        parameterRelated,
        undefined,
        undefined,
        "moduleDefault"
      );
      parameter.defaultExpression = semantic;
    }
    const directDeclarations = sourceDeclarationsInNamespace(sourceNamespace.declarationsByScope.get(definition.bodyScopeId) ?? []);
    for (const declaration of directDeclarations) {
      const parameter = definition.parameterByName.get(declaration.name);
      if (parameter && declaration.statementIndex !== definition.statementIndex) {
        addLocal(declaration.statementIndex, issue("module-parameter-collision", declaration.nameSpan ?? declaration.statement.keywordSpan, `parameter「${declaration.name}」と同じmodule scopeで名前が衝突しています。`, { relatedSources: relatedForParameter(definition, parameter.index), presentation: { key: "diagnostic.module-parameter-collision", parameters: { name: declaration.name } } }));
      }
    }
  }

  for (const [statementIndex, statement] of statements.entries()) {
    if (statement.kind === "element" && statement.extractPart && moduleOwnerIndexOf(statements, statementIndex) === null) {
      const statementId = statementIdAt(stableStatementIdByIndex, statementIndex);
      const member = analyzeExtractMember(statement, statementIndex, statementId, null, null,
        (raw, span, expected, allowCoordinate) => resolveGeometry(statementIndex, null, raw, span, expected === "point" ? "point" : "line", {
          expectedInterfaceType: expected, allowCoordinate: allowCoordinate ?? false, role: expected === "point" ? "pointReference" : "lineReference",
          geometryPropertyResolver: (reference) => resolveGeometryProperty(statementIndex, null, reference)
        }),
        (raw, span, kind) => analyzeExpression(statementIndex, null, raw, span, { kind },
          (reference) => resolveSourceScalar(statementIndex, null, reference.name, null, reference.span),
          undefined,
          (reference) => resolveGeometryProperty(statementIndex, null, reference),
          (reference) => resolveGeometry(statementIndex, null, reference.name, reference.span, reference.expectedGeometryType,
            { expectedInterfaceType: reference.expectedGeometryType, scalarMatchBinders: reference.scalarMatchBinders })));
      if (member.scalarSites.length) rootElementScalarExpressionsByStatementId.set(statementId, member.scalarSites);
      geometryValuesByStatementIndex.set(statementIndex, member.value);
      rootGeometryReferencesByStatementId.set(statementId, member.sites);
      continue;
    }
    if (statement.kind !== "typedDeclaration" || moduleOwnerIndexOf(statements, statementIndex) !== null) continue;
    const declaredValueType = statement.valueType;
    if (!declaredValueType) continue;
    const declaredRequiredValueType = dslRequiredValueTypeOf(declaredValueType);
    if (!isDslGeometryValueType(declaredRequiredValueType)) continue;
    const geometryInterfaceType = declaredRequiredValueType.kind as ModuleGeometryInterfaceType;
    const statementId = statementIdAt(stableStatementIdByIndex, statementIndex);
    const initializerSpan = statement.payloadSpans.initializer;
    let initializer: ModuleGeometryReferenceSemantic | null = null;
    let fromInitializer = false;
    let construction: ModuleGeometryConstructionSemantic | null = null;
    let valueExpression: ModuleGeometryValueExpressionSemantic | null = null;
    if (initializerSpan) {
      const logicalSource = input.logicalTextByStatementIndex?.get(statementIndex) ?? statement.initializer;
      const initializerText = logicalSource.slice(initializerSpan.start, initializerSpan.end).trim();
      const offsetCandidate = geometryInterfaceType === "point" && isPointOffsetPairCandidateSource(initializerText);
      const dynamicCandidate = /^(?:if\s*\(|match\b)/.test(initializerText) || initializerText.includes("??") || initializerText === "none" || offsetCandidate;
      const parsedExpression = dynamicCandidate
        ? parseScalarExpression(logicalSource, initializerSpan, { allowOpaqueNamedCalls: true, allowPointOffsetPair: offsetCandidate, rolePostfix: input.stagedRootScalarReferenceRoles })
        : { ast: null, diagnostics: [] };
      if (dynamicCandidate) {
        for (const diagnostic of parsedExpression.diagnostics) {
          addLocal(statementIndex, issue(diagnostic.code, diagnostic.span, diagnostic.message));
        }
      }
      const dynamicExpression = parsedExpression.ast?.kind === "valueIf" || parsedExpression.ast?.kind === "valueMatch" || parsedExpression.ast?.kind === "binary" || parsedExpression.ast?.kind === "noneLiteral" || parsedExpression.ast?.kind === "pointOffset" || offsetCandidate && parsedExpression.ast?.kind === "group"
        ? parsedExpression.ast
        : null;
      const isConstruction = /^[A-Za-z_][A-Za-z0-9_]*\s*\(/.test(statement.initializer.trim());
      if (dynamicExpression) {
        if (geometryValueExpressionHasConstruction(dynamicExpression) && geometryValueConstructionControlFlowUnsupported(sourceNamespace.scopeIndex, statementIndex)) {
          addLocal(statementIndex, issue(
            "geometry-value-construction-control-flow-unsupported",
            initializerSpan,
            "control flow 内の geometry construction value はこのSliceでは未対応です。",
            { presentation: { key: "diagnostic.geometry-value-construction-control-flow-unsupported" } }
          ));
        } else {
          valueExpression = parseGeometryValueExpression({
            statementIndex,
            ownerIndex: null,
            source: logicalSource,
            node: dynamicExpression,
            expectedInterfaceType: geometryInterfaceType,
            expectedValueType: declaredValueType,
            analyzeScalar: (raw, span, expectedType) => analyzeExpression(
              statementIndex,
              null,
              raw,
              span,
              expectedType,
              (reference) => resolveSourceScalar(statementIndex, null, reference.name, null, reference.span),
              undefined,
              (reference) => resolveGeometryProperty(statementIndex, null, reference),
              (reference) => resolveGeometry(
                statementIndex,
                null,
                reference.name,
                reference.span,
                reference.expectedGeometryType,
                { expectedInterfaceType: reference.expectedGeometryType, scalarMatchBinders: reference.scalarMatchBinders, role: reference.expectedGeometryType === "point" ? "pointReference" : "lineReference" }
              )
            ),
            resolveReference: (raw, span, expressionOptions) => resolveGeometry(
              statementIndex,
              null,
              raw,
              span,
              geometryInterfaceType === "point" ? "point" : "line",
              {
                expectedInterfaceType: geometryInterfaceType,
                expectedValueType: expressionOptions?.expectedValueType,
                requireOptional: expressionOptions?.requireOptional,
                allowCoordinate: false,
                role: geometryInterfaceType === "point" ? "pointReference" : "lineReference"
              }
            ),
            parseConstruction: (raw, span, expectedInterfaceType) => parseGeometryValueConstruction(
              statementIndex,
              null,
              raw,
              span,
              expectedInterfaceType
            ),
            addDiagnostic: (diagnostic) => addLocal(statementIndex, diagnostic)
          });
        }
      } else if (isConstruction) {
        if (geometryValueConstructionControlFlowUnsupported(sourceNamespace.scopeIndex, statementIndex)) {
          addLocal(statementIndex, issue(
            "geometry-value-construction-control-flow-unsupported",
            initializerSpan,
            "control flow 内の geometry construction value はこのSliceでは未対応です。",
            { presentation: { key: "diagnostic.geometry-value-construction-control-flow-unsupported" } }
          ));
        } else {
          const reference = resolveConstGeometryFrom(statementIndex, null, statement, initializerSpan);
          if (reference !== undefined) {
            fromInitializer = true;
            initializer = reference;
          } else {
            construction = parseGeometryValueConstruction(
              statementIndex, null, statement.initializer, initializerSpan, geometryInterfaceType
            );
          }
        }
      } else {
        const parsedReference = parseDslSourceReference(statement.initializer.trim());
        const parsedCollectionIndex = parseScalarExpression(`${" ".repeat(initializerSpan.start)}${statement.initializer}`, initializerSpan).ast?.kind === "collectionIndex";
        const parsedAuthored = input.stagedRootScalarReferenceRoles && parseDslAuthoredGeometryOperandReference(statement.initializer.trim());
        if (parsedReference.kind !== "valid" && !parsedCollectionIndex && !parsedAuthored) {
        addLocal(statementIndex, issue(
          "geometry-value-reference-required",
          initializerSpan,
          "geometry value の初期化には既存の bare geometry reference を指定してください。",
          { presentation: { key: "diagnostic.geometry-value-reference-required" } }
        ));
        } else {
          initializer = resolveGeometry(
            statementIndex,
            null,
            statement.initializer,
            initializerSpan,
            geometryInterfaceType === "point" ? "point" : "line",
            {
              expectedInterfaceType: geometryInterfaceType,
              expectedValueType: declaredValueType,
              allowCoordinate: false,
              role: geometryInterfaceType === "point" ? "pointReference" : "lineReference"
            }
          );
        }
      }
    }
    const value: ModuleGeometryValueSemantic = {
      statementId,
      statementIndex,
      ...(input.documentId ? { identity: qualifySemanticIdentity(input.documentId, statementId) } : {}),
      name: statement.name,
      declaredInterfaceType: geometryInterfaceType,
      declaredValueType,
      ownerModuleDefinitionStatementId: null,
      ownerModuleDefinitionStatementIndex: null,
      exported: Boolean(statement.exported),
      initializer,
      construction,
      valueExpression,
      backingTarget: initializer?.target ?? null
    };
    geometryValuesByStatementIndex.set(statementIndex, value);
    if (initializer && initializerSpan) {
      rootGeometryReferencesByStatementId.set(statementId, [{
        parameterKey: fromInitializer ? "source" : null,
        span: fromInitializer ? initializer.span : initializerSpan,
        reference: initializer
      }]);
    } else if (valueExpression) {
      const sites: ModuleGeometryReferenceSite[] = [];
      const collectConstruction = (constructionValue: ModuleGeometryConstructionSemantic, prefix: string) => {
        const visit = (candidate: unknown, key: string): void => {
          if (candidate === null || typeof candidate !== "object") return;
          if (Array.isArray(candidate)) {
            candidate.forEach((item, index) => visit(item, `${key}:${index}`));
            return;
          }
          if ("expectedGeometryKind" in candidate && "resolution" in candidate && "span" in candidate) {
            sites.push({ parameterKey: `${prefix}:${key}`, span: candidate.span as DslSpan, reference: candidate as ModuleGeometryReferenceSemantic });
            return;
          }
          for (const [childKey, child] of Object.entries(candidate)) {
            if (childKey === "span" || childKey === "kind" || childKey === "source") continue;
            visit(child, key ? `${key}:${childKey}` : childKey);
          }
        };
        for (const [key, candidate] of Object.entries(constructionValue)) {
          if (key === "span" || key === "kind") continue;
          visit(candidate, key);
        }
      };
      const collect = (expression: ModuleGeometryValueExpressionSemantic, prefix: string): void => {
        if (expression.kind === "reference") {
          sites.push({ parameterKey: prefix, span: expression.reference.span, reference: expression.reference });
        } else if (expression.kind === "construction") {
          collectConstruction(expression.construction, prefix);
        } else if (expression.kind === "none") {
          return;
        } else if (expression.kind === "coalesce") {
          collect(expression.left, `${prefix}:left`);
          collect(expression.right, `${prefix}:right`);
        } else if (expression.kind === "if") {
          if (expression.thenBranch) collect(expression.thenBranch, `${prefix}:then`);
          if (expression.elseBranch) collect(expression.elseBranch, `${prefix}:else`);
        } else if (expression.kind === "match") {
          expression.arms.forEach((arm) => {
            if (arm.expression) collect(arm.expression, `${prefix}:case:${arm.label}`);
          });
        }
      };
      collect(valueExpression, "value");
      if (sites.length > 0) rootGeometryReferencesByStatementId.set(statementId, sites);
      const firstScalarExpression = (expression: ModuleGeometryValueExpressionSemantic): ModuleScalarExpressionSemantic | null => {
        if (expression.kind === "if") {
          if (expression.condition) return expression.condition;
          return expression.thenBranch ? firstScalarExpression(expression.thenBranch) : expression.elseBranch ? firstScalarExpression(expression.elseBranch) : null;
        }
        if (expression.kind === "match") {
          if (expression.scrutinee) return expression.scrutinee;
          for (const arm of expression.arms) if (arm.expression) {
            const nested = firstScalarExpression(arm.expression);
            if (nested) return nested;
          }
        }
        if (expression.kind === "coalesce") {
          return firstScalarExpression(expression.left) ?? firstScalarExpression(expression.right);
        }
        return null;
      };
      const scalarExpression = firstScalarExpression(valueExpression);
      if (scalarExpression) {
        rootGeometryValueScalarSites.set(statementId, {
          parameterKey: null,
          span: scalarExpression.ast.span,
          expression: scalarExpression
        });
      }
    } else if (construction) {
      const sites=moduleGeometryConstructionReferenceSites(construction);
      if(sites.length)rootGeometryReferencesByStatementId.set(statementId,sites);
    }
  }
  for (const request of input.geometryCarryOperandConstructions ?? []) {
    const source = input.logicalTextByStatementIndex?.get(request.statementIndex) ?? "";
    const raw = source.slice(request.span.start, request.span.end);
    const options = {
      scalarResolver: (reference: { name: string; span: DslSpan }) => input.resolveGeometryCarryOperandScalar?.({
        statementIndex: request.statementIndex,
        name: reference.name,
        span: reference.span
      }) ?? resolveSourceScalar(request.statementIndex, null, reference.name, null, reference.span)
    };
    const initializer = (input.stagedRootScalarReferenceRoles && parseDslAuthoredGeometryOperandReference(raw.trim()) ||
      parseDslSourceReference(raw.trim()).kind === "valid")
      ? resolveGeometry(request.statementIndex, null, raw, request.span,
          request.expectedInterfaceType === "point" ? "point" : "line", {
            ...options,
            expectedInterfaceType: request.expectedInterfaceType
          })
      : null;
    const construction = initializer ? null : parseGeometryValueConstruction(
      request.statementIndex,
      null,
      raw,
      request.span,
      request.expectedInterfaceType,
      options
    );
    if (!construction && initializer?.resolution !== "resolved" && initializer?.resolution !== "deferred") continue;
    geometryCarryOperandValues.push({
      statementId: request.statementId,
      statementIndex: request.statementIndex,
      name: request.statementId,
      declaredInterfaceType: request.expectedInterfaceType,
      declaredValueType: { kind: request.expectedInterfaceType },
      ownerModuleDefinitionStatementId: null,
      ownerModuleDefinitionStatementIndex: null,
      exported: false,
      initializer,
      construction,
      valueExpression: null,
      backingTarget: null
    });
  }
  const parentArg = commonArgSpecs.find((arg) => arg.special === "parent");
  const resolveRootParent = (
    statementIndex: number,
    rawValue: string,
    span: DslSpan
  ): ModuleParentReferenceSemantic => {
    const trimmed = rawValue.trim();
    const logicalSource = input.logicalTextByStatementIndex?.get(statementIndex);
    const trimmedStart = logicalSource ? logicalSource.indexOf(trimmed, Math.max(0, span.start)) : -1;
    const semanticSpan = trimmedStart >= 0 ? { start: trimmedStart, end: trimmedStart + trimmed.length } : span;
    const semantic = (target: ModuleParentSourceTarget | null, resolution: ModuleParentReferenceSemantic["resolution"], nameSpan?: DslSpan): ModuleParentReferenceSemantic => ({
      source: rawValue,
      span: semanticSpan,
      ...(nameSpan ? { nameSpan } : {}),
      target,
      resolution
    });
    if (!trimmed) return semantic(null, "undefined");
    const parsedReference = parseDslSourceReference(trimmed);
    if (parsedReference.kind !== "valid" || parsedReference.reference.property) return semantic(null, "invalid");
    const reference = parsedReference.reference;
    const nameSpan = { start: semanticSpan.start + reference.pathRange.start, end: semanticSpan.start + reference.pathRange.end };
    const path = parseDslReferenceToken(reference.pathText);
    const lookup = path.segments.length === 1 && !path.absolute
      ? sourceDeclarationResolution(sourceNamespace, statementIndex, path.segments[0])
      : resolveSourceLexicalPath(sourceNamespace, statementIndex, path);
    if (lookup.kind === "resolved") {
      const target = declarationParentTarget(lookup.declaration, stableStatementIdByIndex);
      return target ? semantic(target, "resolved", nameSpan) : semantic(null, "invalid", nameSpan);
    }
    if (lookup.kind === "undefined") return semantic(null, "undefined", nameSpan);
    if (lookup.kind === "forward") return semantic(null, "forward", nameSpan);
    if (lookup.kind === "ambiguous") return semantic(null, "ambiguous", nameSpan);
    return semantic(null, "invalid", nameSpan);
  };
  for (const [statementIndex, statement] of statements.entries()) {
    if (statement.kind === "element" && statement.extractPart) continue;
    if ((statement.kind !== "group" && statement.kind !== "element" && statement.kind !== "transformation") || moduleOwnerIndexOf(statements, statementIndex) !== null) continue;
    // A condition is a scalar expression consumer, not a drawable
    // construction. Geometry builtin operands must use the same authored
    // semantic resolver as numeric construction slots and Module conditions.
    if (input.stagedRootScalarReferenceRoles && statement.kind === "element" && statement.type === "conditionalGroup") {
      const attr = statement.attrs.find(candidate => candidate.key === "condition");
      if (attr && hasGeometryBuiltinCall(attr.value, true)) {
        const span = { start: attr.valueStart, end: attr.valueEnd };
        const expression = analyzeExpression(
          statementIndex, null, attr.value, span, { kind: "boolean" },
          reference => resolveSourceScalar(statementIndex, null, reference.name, null, reference.span),
          undefined,
          reference => resolveGeometryProperty(statementIndex, null, reference),
          reference => resolveGeometry(statementIndex, null, reference.name, reference.span, reference.expectedGeometryType, {
            expectedInterfaceType: reference.expectedGeometryType,
            scalarMatchBinders: reference.scalarMatchBinders,
            role: reference.expectedGeometryType === "point" ? "pointReference" : "lineReference"
          })
        );
        if (expression?.type?.kind === "boolean") {
          rootElementScalarExpressionsByStatementId.set(statementIdAt(stableStatementIdByIndex, statementIndex),
            [{ parameterKey: "condition", span, expression }]);
        }
        continue;
      }
    }
    const spec = statement.kind === "group" ? constructionFor("group", "") : constructionFor(statement.kind === "transformation" ? "mutation" : statement.category, statement.construction);
    if (!spec) continue;
    if (parentArg) {
      const parentValueSpan = statement.payloadSpans[parentArg.arg];
      if (parentValueSpan) {
        const raw = input.logicalTextByStatementIndex?.get(statementIndex)?.slice(parentValueSpan.start, parentValueSpan.end)
          ?? statement.attrs.find((attr) => attr.key === parentArg.arg)?.value
          ?? "";
        rootParentReferencesByStatementId.set(statementIdAt(stableStatementIdByIndex, statementIndex), {
          parameterKey: "parent",
          span: parentValueSpan,
          reference: resolveRootParent(statementIndex, raw, parentValueSpan)
        });
      }
    }
    if (statement.kind !== "transformation" && (statement.kind !== "element" || (!isGeometryDeclarationCategory(statement.category) && statement.category !== "mutation") || !statement.type)) continue;
    const elementType = statement.kind === "transformation" ? spec.elementType : statement.type;
    const category = statement.kind === "transformation" ? "mutation" : statement.category;
    const definitionsByKey = new Map(getParameterDefinitions({ type: elementType, intermediatePoints: [] } as never).map((definition) => [definition.key, definition]));
    const scalarSites: ModuleScalarExpressionSite[] = [];
    const rootSource = input.logicalTextByStatementIndex?.get(statementIndex);
    const knotList = statement.kind === "element" && statement.construction === "bezier" ? statement.payloadSpans.intermediates : undefined;
    const knots = rootSource && knotList ? parseBezierKnots(rootSource, knotList).knots : [];
    const priorParent = new Map<string, ModuleScalarExpressionSemantic>();
    if (rootSource && knotList && knots.some(knot => bezierKnotScalarArguments(knot.args)
      .some(arg => hasBezierParentLocalArgument(arg.value, input.stagedRootScalarReferenceRoles)))) {
      // This secondary typing pass must give the knot the same authored parent
      // scope as the canonical numeric compiler, without emitting parent sites twice.
      const earliestDiagnostics = localDiagnosticsByStatement.get(statementIndex)?.length ?? 0;
      for (const arg of bezierPriorParentSlots(statement.attrs, knotList.start, arg => arg.valueStart)) {
        const span = { start: arg.valueStart, end: arg.valueEnd };
        const expression = analyzeExpression(statementIndex, null, rootSource.slice(span.start, span.end), span,
          { kind: "number" }, reference => resolveSourceScalar(statementIndex, null, reference.name, null, reference.span),
          undefined, reference => resolveGeometryProperty(statementIndex, null, reference),
          reference => resolveGeometry(statementIndex, null, reference.name, reference.span, reference.expectedGeometryType,
            { expectedInterfaceType: reference.expectedGeometryType, scalarMatchBinders: reference.scalarMatchBinders, role: reference.expectedGeometryType === "point" ? "pointReference" : "lineReference" }),
          [], priorParent);
        if (expression?.type?.kind === "number") priorParent.set(arg.key, expression);
      }
      // The numeric compiler owns diagnostics at these parent source slots.
      const diagnostics = localDiagnosticsByStatement.get(statementIndex);
      diagnostics?.splice(earliestDiagnostics);
      if (diagnostics?.length === 0) localDiagnosticsByStatement.delete(statementIndex);
    }
    for (const arg of spec.args) {
      if (arg.special && arg.special !== "intermediates") continue;
      const parameterKey = arg.parameterKey ?? arg.arg;
      const parameter = definitionsByKey.get(parameterKey);
      const expectedType = scalarTypeForParameterDefinition(parameter);
      const valueSpan = statement.payloadSpans[arg.arg] ?? statement.payloadSpans[parameterKey];
      if (!valueSpan) continue;
      const source = input.logicalTextByStatementIndex?.get(statementIndex);
      const numericSites: Array<{
        parameterKey: string;
        valueSpan: DslSpan;
        localKnot?: { key: string; earlier: Map<string, ModuleScalarExpressionSemantic> };
      }> = arg.special === "intermediates" && source
        ? knots.flatMap((knot, recordIndex) => {
            const slots = bezierKnotScalarArguments(knot.args);
            const earlier = slots.some(slot => containsCallLocalArgument(parseCallLocalArgumentExpression(slot.value, undefined, input.stagedRootScalarReferenceRoles)))
              ? new Map(priorParent) : null;
            return slots.filter(slot => slots.filter(other => other.key === slot.key).length === 1).map(slot => ({
              parameterKey: 'intermediates:' + recordIndex + ':' + slot.parameter,
              valueSpan: slot.valueSpan,
              ...(earlier ? { localKnot: { key: slot.key, earlier } } : {})
            }));
          })
        : expectedType?.kind === "number"
        ? [{ parameterKey, valueSpan }]
        : ["point", "line", "path", "curve", "arc"].includes(category) &&
          parameter?.kind === "reference" && parameter.allowCoordinate && source
          ? (["x", "y"] as const).flatMap(axis => {
              const component = coordinateComponent(source, valueSpan, axis);
              return component ? [{ parameterKey: `${parameterKey}:${axis}`, valueSpan: component }] : [];
            })
          : [];
      for (const { parameterKey, valueSpan, localKnot } of numericSites) {
        const raw = source?.slice(valueSpan.start, valueSpan.end)
          ?? statement.attrs.find((attr) => attr.key === arg.arg)?.value
          ?? "";
        const diagnosticsBefore = localDiagnosticsByStatement.get(statementIndex)?.length ?? 0;
        const expression = analyzeExpression(
          statementIndex,
          null,
          raw,
          valueSpan,
          { kind: "number" },
          (reference) => resolveSourceScalar(statementIndex, null, reference.name, null, reference.span),
          undefined,
          (reference) => resolveGeometryProperty(statementIndex, null, reference),
          (reference) => resolveGeometry(
            statementIndex,
            null,
            reference.name,
            reference.span,
            reference.expectedGeometryType,
            { expectedInterfaceType: reference.expectedGeometryType, scalarMatchBinders: reference.scalarMatchBinders, role: reference.expectedGeometryType === "point" ? "pointReference" : "lineReference" }
          ),
          [], localKnot?.earlier
        );
        if (localKnot && expression?.type?.kind === "number") localKnot.earlier.set(localKnot.key, expression);
        const diagnostics = localDiagnosticsByStatement.get(statementIndex);
        if (diagnostics && diagnostics.length > diagnosticsBefore) {
          const added = diagnostics.splice(diagnosticsBefore);
          // Collection typing belongs to this canonical expression pass. Ordinary
          // unresolved scalar names still receive the numeric compiler's diagnostic.
          const retained = arg.special === "intermediates" ? added : expression?.geometryBuiltinArguments.length || expression?.optionalMembers?.length ? added
            : expression?.references.some(reference => reference.authoredMember) ? added
              : expression?.references.some(reference => reference.collectionValueId !== undefined)
                ? added.filter(diagnostic => diagnostic.code !== "module-undefined-reference")
                : added.filter(diagnostic => diagnostic.code === "module-instance-member-requires-dot");
          retainRootScalarSourceReferences(statementIndex,added.filter(diagnostic=>!retained.includes(diagnostic)));
          if (retained.length > 0) diagnostics.push(...retained);
          if (diagnostics.length === 0) localDiagnosticsByStatement.delete(statementIndex);
        }
        // Keep the Module half of a mixed expression even when this pass
        // cannot type its document-owned input. The runtime overlay must
        // still resolve the exact input slot and typecheck the whole tree.
        if (expression && (expression.type?.kind === "number" ||
            (raw.includes(input.stagedRootScalarReferenceRoles ? "#input#" : ".input.") && expression.geometryProperties.some(property =>
              property.target?.kind === "deferredModuleExportProperty")))) {
          scalarSites.push({ parameterKey, span: valueSpan, expression });
        }
      }
    }
    if (scalarSites.length > 0) {
      scalarSites.sort((left, right) => left.span.start - right.span.start);
      rootElementScalarExpressionsByStatementId.set(statementIdAt(stableStatementIdByIndex, statementIndex), scalarSites);
    }
    const sites: ModuleGeometryReferenceSite[] = [];
    if (elementType === "bezierCurve") {
      const source = input.logicalTextByStatementIndex?.get(statementIndex);
      const outer = statement.payloadSpans.intermediates;
      if (source && outer) for (const [index, knot] of knotSpans(source, outer).entries()) {
        const span = knotField(source, knot, 0);
        if (!span || statement.attrs.some(attr => attr.omitStructuredReferenceMarkersInBinding &&
          attr.structuredReferenceMarkers?.some(marker => marker.field === "point" && marker.span.start === span.start &&
            marker.span.end === span.end))) continue;
        const reference = resolveGeometry(statementIndex, null, source.slice(span.start, span.end), span, "point", {
          expectedInterfaceType: "point", allowCoordinate: true, role: "pointReference",
          scalarResolver: reference => resolveSourceScalar(statementIndex, null, reference.name, null, reference.span),
          geometryPropertyResolver: reference => resolveGeometryProperty(statementIndex, null, reference)
        });
        sites.push({ parameterKey: `intermediates:${index}:point`, span, reference });
      }
    }
    // An indexed generated vertex needs a runtime occurrence target.
    // Preserve the authored ordinal even when other vertices are literals.
    if (statement.kind === "element" && statement.type === "polyline" && rootSource && input.stagedRootScalarReferenceRoles &&
        statement.payloadSpans.points && !statement.attrs.some(attr => attr.structuredReferenceMarkers?.length)) {
      const points = structuredReferenceSource(statement, "points", rootSource, statement.payloadSpans.points);
      for (const [index, { leaf: span }] of points?.entries.entries() ?? []) {
        const token = rootSource.slice(span.start, span.end);
        const parsed = parseDslSourceReferenceAt(token, 0, token.length, { rolePostfix: true });
        if (parsed.kind !== "valid" || parsed.end !== token.length || !parsed.reference.occurrenceRange) continue;
        const reference = resolveRootGeometry(statementIndex, token, span, "point", {
          expectedInterfaceType: "point", role: "pointReference"
        });
        if (reference.target?.kind === "forGroupOccurrence") sites.push({ parameterKey: `points:${index}`, span, reference });
      }
    }
    // In a structured draft, untouched items must still bind to their
    // authored types. The ordinary runtime's permissive missing-list warning
    // isn't sufficient to admit a partial proof or a subsequent Pick edit.
    for (const attr of statement.attrs) {
      const markers = attr.structuredReferenceMarkers;
      const expectedInterfaceType = markers?.[0]?.geometryInterface;
      if (!expectedInterfaceType || markers?.some(marker => marker.field || marker.geometryInterface !== expectedInterfaceType) ||
          !markers || !rootSource) continue;
      const holes = new Map(markers.map(marker => [marker.span.start, marker.span.end]));
      const point = expectedInterfaceType === "point";
      for (const span of splitDslTopLevelSpans(rootSource, { start: attr.valueStart + 1, end: attr.valueEnd - 1 }, ",")) {
        if (span.start === span.end || holes.get(span.start) === span.end) continue;
        resolveGeometry(statementIndex, null, rootSource.slice(span.start, span.end), span, point ? "point" : "line", {
          expectedInterfaceType, allowCoordinate: point, role: point ? "pointReference" : "lineReferenceList",
          scalarResolver: reference => resolveSourceScalar(statementIndex, null, reference.name, null, reference.span),
          geometryPropertyResolver: reference => resolveGeometryProperty(statementIndex, null, reference)
        });
      }
    }
    for (const arg of spec.args) {
      if (arg.special || !arg.parameterKey && !definitionsByKey.has(arg.arg)) continue;
      const parameterKey = arg.parameterKey ?? arg.arg;
      const parameter = definitionsByKey.get(parameterKey);
      const valueSpan = statement.payloadSpans[arg.arg] ?? statement.payloadSpans[parameterKey];
      if (!parameter || !valueSpan || !["reference", "lineEndpointReference", "lineReference", "lineReferenceList"].includes(parameter.kind)) continue;
      const raw = input.logicalTextByStatementIndex?.get(statementIndex)?.slice(valueSpan.start, valueSpan.end) ?? statement.attrs.find((attr) => attr.key === arg.arg)?.value ?? "";
      const expectedValueType = dslValueTypeForParameterDefinition(parameter);
      if (raw.trim() === "none") {
        if (!isDslOptionalValueType(expectedValueType)) {
          addLocal(statementIndex, issue(
            "optional-value-required",
            valueSpan,
            "none は expected optional value type がある場合にのみ使用できます。",
            { presentation: { key: "diagnostic.optional-value-required" } }
          ));
        }
        continue;
      }
      const expected = parameter.kind === "reference" || parameter.kind === "lineEndpointReference" ? "point" : "line";
      const requiredExpectedValueType = expectedValueType ? dslRequiredValueTypeOf(expectedValueType) : null;
      const expectedInterfaceType = requiredExpectedValueType && isDslGeometryValueType(requiredExpectedValueType)
        ? requiredExpectedValueType.kind
        : undefined;
      const useSemanticRootDiagnostics = elementType === "materializedPoint" ||
        elementType === "materializedLine" ||
        elementType === "materializedPath";
      const resolveOrdinaryRootGeometry = (
        rawValue: string,
        span: DslSpan,
        referenceExpected: "point" | "line",
        referenceOptions: Parameters<typeof resolveGeometry>[5]
      ) => useSemanticRootDiagnostics
        ? resolveGeometry(statementIndex, null, rawValue, span, referenceExpected, referenceOptions)
        : resolveRootGeometry(statementIndex, rawValue, span, referenceExpected, referenceOptions);
      const sitesFor = (reference: ModuleGeometryReferenceSemantic, parameterKey: string | null, span: DslSpan) => sites.push({ parameterKey, span, reference });
      const referenceKind = (value: string): "module" | "ordinary" | "skip" => {
        if (value.trimStart().startsWith("module::")) return "module";
        if (input.stagedRootScalarReferenceRoles && parseDslAuthoredConstructionInputReference(value)) return "module";
        if (input.stagedRootScalarReferenceRoles && parseDslAuthoredGeometryOperandReference(value)) return "ordinary";
        const parsedReference = parseDslSourceReference(value);
        if (parsedReference.kind === "valid" && parsedReference.reference.property?.split(".")[0] === "input") return "module";
        const parsedScalar = parseScalarExpression(value, { start: 0, end: value.length });
        const path = parsedScalar.ast?.kind === "collectionIndex"
          ? parseDslReferenceToken(parsedScalar.ast.name)
          : parsedReference.kind === "valid"
            ? parsedReference.reference.path
            : null;
        if (!path) return "skip";
        if (path.segments.length === 1) return "ordinary";
        const firstSegment = path.segments[0];
        const instanceLookup = path.absolute
          ? resolveSourceLexicalPath(sourceNamespace, statementIndex, { absolute: true, segments: [firstSegment] })
          : sourceDeclarationResolution(sourceNamespace, statementIndex, firstSegment);
        if (instanceLookup.kind === "resolved") return instanceLookup.declaration.kind === "moduleInstance" ? "module" : "ordinary";
        return "skip";
      };
      if (parameter.kind === "reference" && (expectedInterfaceType === "point" || expectedInterfaceType === undefined) &&
          isPointOffsetPairCandidateSource(raw)) {
        const reference = resolveGeometry(statementIndex, null, raw, valueSpan, "point", {
          expectedInterfaceType: "point", expectedValueType: expectedValueType ?? undefined,
          role: "pointReference", allowPointOffset: true, allowCoordinate: parameter.allowCoordinate === true
        });
        sitesFor(reference, parameterKey, valueSpan);
        continue;
      }
      if (parameter.kind === "lineReferenceList") {
        const memberValueType = isDslArrayValueType(expectedValueType) ? expectedValueType.elementType : expectedValueType;
        let cursor = 0;
        for (const token of splitDslList(raw)) {
          const offset = raw.indexOf(token, cursor);
          cursor = offset + token.length;
          const tokenSpan = { start: valueSpan.start + Math.max(0, offset), end: valueSpan.start + Math.max(0, offset) + token.length };
          if (elementType === "symmetricCopyLine" && parameterKey === "baseLineIds") {
            if (rejectRetiredMirrorCopySelector(statementIndex, token.trim(), tokenSpan)) continue;
            const collection = collectionReferenceSemantic(statementIndex, null, token, tokenSpan, {
              kind: "array", elementType: { kind: "path" }
            });
            if (collection) {
              sitesFor(geometryReference(token, tokenSpan, "line", null, "resolved", null,
                "lineReferenceList", tokenSpan, collection.valueType), parameterKey, tokenSpan);
              continue;
            }
          }
          const authoredListOperand = input.stagedRootScalarReferenceRoles && elementType !== "symmetricCopyLine"
            ? parseDslAuthoredGeometryOperandReference(token.trim())
            : null;
          if (authoredListOperand?.postfix?.length === 1 && authoredListOperand.postfix[0]?.kind === "member") {
            // A canonical public collection is the list operand, not a
            // single geometry export. Keep all other target roles unchanged.
            const collection = collectionReferenceSemantic(statementIndex, null, token, tokenSpan, {
              kind: "array",
              elementType: memberValueType && isDslGeometryValueType(memberValueType) ? memberValueType : { kind: "path" }
            });
            if (collection) {
              sitesFor(geometryReference(token, tokenSpan, "line", null, "resolved", null,
                "lineReferenceList", tokenSpan, collection.valueType), parameterKey, tokenSpan);
              continue;
            }
          }
          const kind = referenceKind(token);
          if (kind === "module") sitesFor(resolveGeometry(statementIndex, null, token, tokenSpan, expected, { expectedValueType: memberValueType ?? undefined, role: "lineReferenceList" }), parameterKey, tokenSpan);
          else if (kind === "ordinary") sitesFor(resolveOrdinaryRootGeometry(token, tokenSpan, expected, { role: "lineReferenceList" }), parameterKey, tokenSpan);
        }
      } else if (referenceKind(raw) === "module") {
        const reference = resolveGeometry(statementIndex, null, raw, valueSpan, expected, {
          ...(expectedInterfaceType ? { expectedInterfaceType } : {}),
          expectedValueType: expectedValueType ?? undefined,
          role: parameter.kind === "reference" ? "pointReference" : parameter.kind === "lineEndpointReference" ? "lineEndpointReference" : "lineReference"
        });
        sitesFor(reference, parameterKey, valueSpan);
      } else if (referenceKind(raw) === "ordinary") {
        const reference = resolveOrdinaryRootGeometry(raw, valueSpan, expected, {
          ...(expectedInterfaceType ? { expectedInterfaceType } : {}),
          expectedValueType: expectedValueType ?? undefined,
          role: parameter.kind === "reference" ? "pointReference" : parameter.kind === "lineEndpointReference" ? "lineEndpointReference" : "lineReference"
        });
        sitesFor(reference, parameterKey, valueSpan);
      }
    }
    if (sites.length) rootGeometryReferencesByStatementId.set(statementIdAt(stableStatementIdByIndex, statementIndex), sites);
  }

  const collectionArgumentSemantic = (
    statementIndex: number,
    ownerIndex: number | null,
    argumentIndex: number,
    source: string,
    span: DslSpan,
    expectedType: import("./dslValueTypes").DslArrayValueType,
    allowOptionalReference = false
  ): ModuleArgumentSemantic | null => {
    const preanalyzedLiteral = sourceNamespace.geometryArraySemanticAnalysis
      ?.moduleArgumentCollectionLiteralsByStatementIndex.get(statementIndex)
      ?.get(argumentIndex);
    // Imported callees become available after the graph catalogs are resolved.
    // Reuse the collection owner's expression resolver with the callee's
    // already-resolved parameter type in the caller's lexical environment.
    const literal = preanalyzedLiteral ?? (() => {
      if (isDslGeometryValueType(expectedType.elementType)) return null;
      const parsed = parseGeometryArrayExpression(source, undefined, input.stagedRootScalarReferenceRoles);
      if (parsed.expression?.kind !== "literal") return null;
      const resolved = sourceNamespace.geometryArraySemanticAnalysis?.resolveGenericArrayExpressionAt({
        statementIndex, statementId: statementIdAt(stableStatementIdByIndex, statementIndex),
        expectedValueType: expectedType, expectedArrayType: expectedType,
        expression: parsed.expression, expressionOffset: span.start
      });
      for (const diagnostic of resolved?.diagnostics ?? []) addLocal(statementIndex, diagnostic);
      return resolved?.value?.kind === "literal" ? resolved.value : null;
    })();
    if (literal) {
      analyzeCollectionControlFlow(statementIndex, ownerIndex, input.logicalTextByStatementIndex?.get(statementIndex) ?? source, literal,
        (raw, memberSpan, expected, bindings) => analyzeExpression(statementIndex, ownerIndex, raw, memberSpan, expected,
          reference => collectionControlFlowBindingFor(statementIndex, bindings, reference) ?? (ownerIndex === null
            ? resolveSourceScalar(statementIndex, null, reference.name, null, reference.span)
            : resolveBodyScalar(statementIndex, ownerIndex, reference)), undefined,
          reference => resolveGeometryProperty(statementIndex, ownerIndex, reference)),
        diagnostic => addLocal(statementIndex, diagnostic));
      return { kind: "collectionLiteral", source, span, valueType: expectedType, value: literal };
    }
    return collectionReferenceSemantic(statementIndex, ownerIndex, source, span, expectedType, allowOptionalReference);
  };
  function collectionReferenceSemantic(
    statementIndex: number,
    ownerIndex: number | null,
    source: string,
    span: DslSpan,
    expectedType: import("./dslValueTypes").DslArrayValueType,
    allowOptionalReference = false
  ): Extract<ModuleArgumentSemantic, { kind: "collection" }> | null {
    const text = source.trim();
    const authored = input.stagedRootScalarReferenceRoles ? parseDslAuthoredGeometryOperandReference(text) : null;
    const member = authored?.postfix?.length === 1 ? authored.postfix[0] : undefined;
    if (authored && member?.kind === "member") {
      const baseStart = span.start + Math.max(0, source.indexOf(text));
      const exact = (range: DslSpan) => ({ start: baseStart + range.start, end: baseStart + range.end });
      const qualified = resolveAuthoredInstanceExport(statementIndex, ownerIndex,
        { name: authored.pathText, nameSpan: exact(authored.pathRange) },
        { name: member.name, nameRange: exact(member.nameRange) });
      const exported = qualified ? qualifiedCollectionExportFor(qualified) : null;
      return qualified && exported?.kind === "collection" &&
        (!isDslOptionalValueType(exported.declaredValueType) || allowOptionalReference) &&
        isDslNonArrayValueTypeAssignable(exported.valueType.elementType, expectedType.elementType)
        ? { kind: "collection", source, span, valueType: exported.valueType,
            targetValueId: geometryArrayDeferredModuleExportId(qualified.instance.statementId, qualified.exportName) }
        : null;
    }
    const parsed = parseDslSourceReference(source.trim());
    if (parsed.kind !== "valid" || parsed.reference.property || parsed.reference.occurrenceIndex !== null) return null;
    const path = parseDslReferenceToken(parsed.reference.pathText);
    if (path.segments.length === 1 && !path.absolute) {
      const parameter = moduleParameterByName(statements, stableStatementIdByIndex, statementIndex, path.segments[0]!);
      const parameterValueType = parameter
        ? sourceNamespace.geometryArraySemanticAnalysis?.genericModuleParametersBySlot.get(`${parameter.definitionStatementId}:${parameter.parameterIndex}`)?.valueType
          ?? dslRequiredValueTypeOf(parameter.parameter.valueType)
        : null;
      if (parameter && parameterValueType && isDslArrayValueType(parameterValueType)) {
        if (isDslOptionalValueType(parameter.parameter.valueType) && !allowOptionalReference) return null;
        if (!isDslNonArrayValueTypeAssignable(parameterValueType.elementType, expectedType.elementType)) return null;
        return {
          kind: "collection",
          source,
          span,
          targetValueId: `${parameter.definitionStatementId}:parameter:${parameter.parameterIndex}`,
          valueType: parameterValueType
        };
      }
    }
    const lookup = resolveSourceLexicalPath(sourceNamespace, statementIndex, path);
    if (!input.stagedRootScalarReferenceRoles && lookup.kind === "invalidTraversal" && lookup.declaration.kind === "moduleInstance" && path.segments.length === 2) {
      const qualified = resolveQualifiedModuleExport(statementIndex, ownerIndex, parsed.reference.pathText, span, parsed.reference.pathRange.start);
      if (qualified?.kind === "deferred") {
        const exported = qualifiedCollectionExportFor(qualified);
        if (exported?.kind === "collection" && isDslOptionalValueType(exported.declaredValueType) && !allowOptionalReference) return null;
        if (exported?.kind === "collection" && isDslNonArrayValueTypeAssignable(exported.valueType.elementType, expectedType.elementType)) {
          return {
            kind: "collection",
            source,
            span,
            targetValueId: geometryArrayDeferredModuleExportId(lookup.declaration.statementId, path.segments[1]!),
            valueType: exported.valueType
          };
        }
      }
      return null;
    }
    if (lookup.kind !== "resolved") return null;
    const value = sourceNamespace.geometryArraySemanticAnalysis
      ? collectionValueSemanticForStatement(sourceNamespace.geometryArraySemanticAnalysis, lookup.declaration.statementIndex)
      : null;
    if (!value) return null;
    if ("declaredValueType" in value && isDslOptionalValueType(value.declaredValueType) && !allowOptionalReference) return null;
    const valueType = "valueType" in value ? value.valueType : { kind: "array" as const, elementType: { kind: value.type.elementType as "point" | "line" | "path" } };
    if (!isDslNonArrayValueTypeAssignable(valueType.elementType, expectedType.elementType)) return null;
    return {
      kind: "collection",
      source,
      span,
      targetValueId: value.statementId,
      valueType
    };
  }
  const noneArgumentSemantic = (parameter: ResolvedModuleParameter, span: DslSpan): ModuleArgumentSemantic | null =>
    parameter.valueType && isDslOptionalValueType(parameter.valueType)
      ? { kind: "none", span, valueType: parameter.valueType }
      : null;
  const noneScalarExpressionSemantic = (parameter: ResolvedModuleParameter, span: DslSpan): ModuleScalarExpressionSemantic | null => {
    const type = parameter.valueType ? scalarExpressionTypeOfDslValueType(parameter.valueType) : null;
    return type
      ? {
          ast: { kind: "noneLiteral", span },
          type,
          references: [],
          geometryProperties: [],
          optionalMembers: [],
          geometryBuiltinArguments: []
        }
      : null;
  };
  const analyzeInstances = () => {
    for (const [statementIndex, statement] of statements.entries()) {
      if (statement.kind !== "moduleInstance") continue;
      const statementId = statementIdAt(stableStatementIdByIndex, statementIndex);
      const ownerIndex = moduleOwnerIndexOf(statements, statementIndex);
      const owner = ownerIndex === null ? null : stateByIndex.get(ownerIndex) ?? null;
      const resolved = resolveModuleCallee(statementIndex, ownerIndex, statement.moduleName);
      const { callee, externalTarget, lookup } = resolved;
      const calleeResolution: ModuleInstanceSemantic["calleeResolution"] = callee
        ? "resolved"
        : lookup.kind === "external" && (lookup.member.value as { family?: unknown }).family !== "module"
          ? "notModule"
          : lookup.kind === "parameter" || lookup.kind === "iteration" || lookup.kind === "resolved"
            ? "notModule"
            : lookup.kind === "forward"
              ? "forward"
              : lookup.kind === "ambiguous"
                ? "ambiguous"
                : "undefined";
      if (!callee) {
        const span = statement.moduleNameSpan ?? statement.keywordSpan;
        const message = calleeResolution === "forward"
          ? `module「${statement.moduleName}」はこの位置より後で宣言されています。`
          : calleeResolution === "notModule"
            ? `「${statement.moduleName}」はmodule definitionではありません。`
            : calleeResolution === "ambiguous"
              ? `module callee「${statement.moduleName}」を一意に解決できません。`
              : `module「${statement.moduleName}」が見つかりません。`;
        addLocal(statementIndex, issue(moduleCalleeDiagnosticCode(calleeResolution), span, message, {
          relatedSources: lookup.kind === "external" ? [] : relatedForLookup(lookup),
          presentation: {
            key: `diagnostic.${moduleCalleeDiagnosticCode(calleeResolution)}`,
            parameters: { name: statement.moduleName }
          }
        }));
      }

      const parameterBindings: ResolvedModuleParameterBinding[] = [];
      const calleeState = callee && !externalTarget ? stateByIndex.get(callee.definitionStatementIndex) : undefined;
      const calleeParameters = calleeState?.parameters ?? externalTarget?.parameters ?? [];
      const argumentIndexes = new Map<string, number>();
      if (calleeState || externalTarget) {
        const duplicateArgumentNames = new Set<string>();
        for (const [argumentIndex, argument] of statement.arguments.entries()) {
          if (argument.label === null) continue;
          const previousIndex = argumentIndexes.get(argument.label);
          if (previousIndex !== undefined) {
            duplicateArgumentNames.add(argument.label);
            const previous = statement.arguments[previousIndex];
            addLocal(statementIndex, issue("module-duplicate-argument", argument.labelSpan ?? argument.valueSpan, `argument「${argument.label}」が重複しています。`, {
              relatedSources: relatedAt(statementIndex, previous.labelSpan ?? previous.valueSpan, "First argument with this name", { key: "diagnostic.related.first-argument" }),
              presentation: { key: "diagnostic.module-duplicate-argument", parameters: { argument: argument.label } }
            }));
          } else argumentIndexes.set(argument.label, argumentIndex);
          const parameter = calleeState?.parameterByName.get(argument.label) ?? calleeParameters
            .map((candidate, index) => ({ parameter: candidate, index }))
            .find((candidate) => candidate.parameter.name === argument.label);
          if (!parameter) {
            addLocal(statementIndex, issue("module-unknown-argument", argument.labelSpan ?? argument.valueSpan, `module「${callee?.name ?? statement.moduleName}」にargument「${argument.label}」はありません。`, {
              relatedSources: calleeState
                ? relatedAt(calleeState.statementIndex, calleeState.statement.nameSpan ?? calleeState.statement.keywordSpan, "Called module definition", { key: "diagnostic.related.called-module-definition" })
                : [],
              presentation: {
                key: "diagnostic.module-unknown-argument",
                parameters: { module: callee?.name ?? statement.moduleName, argument: argument.label }
              }
            }));
          }
        }
        const earlierCallArguments = new Map<string, ModuleScalarExpressionSemantic>();
        const scalarByParameter = new Map<string, ModuleScalarExpressionSemantic | null>();
        const parameterByName = new Map(calleeParameters.map(parameter => [parameter.name, parameter]));
        for (const [argumentIndex, argument] of statement.arguments.entries()) {
          const name = argument.label;
          if (name === null || argumentIndexes.get(name) !== argumentIndex) continue;
          const parameter = parameterByName.get(name);
          if (!parameter || !scalarExpressionTypeOfDslValueType(parameter.valueType) || argument.value.trim() === "none") continue;
          const parameterTypeRelated = calleeState ? relatedForParameter(calleeState, parameter.parameterIndex, true) : [];
          const expression = analyzeExpression(
            statementIndex,
            ownerIndex,
            argument.value,
            argument.valueSpan,
            scalarExpressionTypeOfDslValueType(parameter.valueType),
            (reference) => ownerIndex === null
              ? resolveSourceScalar(statementIndex, null, reference.name, null, reference.span)
              : resolveBodyScalar(statementIndex, ownerIndex, reference),
            undefined,
            (reference) => resolveGeometryProperty(statementIndex, ownerIndex, reference),
            (reference) => resolveGeometry(
              statementIndex,
              ownerIndex,
              reference.name,
              reference.span,
              reference.expectedGeometryType,
              {
                expectedInterfaceType: reference.expectedGeometryType, scalarMatchBinders: reference.scalarMatchBinders,
                role: reference.expectedGeometryType === "point" ? "pointReference" : "lineReference",
                expectedValueType: parameter.valueType ?? undefined
              }
            ),
            parameterTypeRelated,
            earlierCallArguments
          );
          scalarByParameter.set(name, expression);
          if (expression?.type?.kind === "number" && parameter.valueType?.kind === "number" &&
              !duplicateArgumentNames.has(name) && argument.labelSpan &&
              argument.labelSpan.end <= argument.valueSpan.start) {
            earlierCallArguments.set(name, expression);
          }
        }
        for (const parameter of calleeParameters) {
          const argumentIndex = argumentIndexes.get(parameter.name);
          const argument = argumentIndex === undefined ? undefined : statement.arguments[argumentIndex];
          const parameterRelated = calleeState ? relatedForParameter(calleeState, parameter.parameterIndex) : [];
          const parameterTypeRelated = calleeState ? relatedForParameter(calleeState, parameter.parameterIndex, true) : [];
          if (!argument) {
            if (parameter.required) addLocal(statementIndex, issue("module-missing-argument", statement.moduleNameSpan ?? statement.keywordSpan, `required argument「${parameter.name}」がありません。`, { relatedSources: parameterRelated, presentation: { key: "diagnostic.module-missing-argument", parameters: { parameter: parameter.name } } }));
            const state = parameter.defaultValue !== null ? "defaulted" : "omitted";
            parameterBindings.push({
              parameterIndex: parameter.parameterIndex,
              parameterName: parameter.name,
              parameterType: parameter.type,
              parameterValueType: parameter.valueType,
              argumentIndex: null,
              argumentLabel: null,
              argumentSpan: null,
              usesDefault: state === "defaulted",
              state,
              value: state === "defaulted" && parameter.defaultExpression
                ? { kind: "scalar", expression: parameter.defaultExpression }
                : isDslOptionalValueType(parameter.valueType)
                  ? (() => {
                      const scalar = noneScalarExpressionSemantic(parameter, statement.moduleNameSpan ?? statement.keywordSpan);
                      return scalar ? { kind: "scalar" as const, expression: scalar } : noneArgumentSemantic(parameter, statement.moduleNameSpan ?? statement.keywordSpan);
                    })()
                  : null
            });
            continue;
          }
          const requiredParameterValueType = dslRequiredValueTypeOf(parameter.valueType);
          const parameterArrayType = isDslArrayValueType(requiredParameterValueType)
            ? requiredParameterValueType
            : null;
          let value: ModuleArgumentSemantic | null = null;
          const parameterScalarType = scalarExpressionTypeOfDslValueType(parameter.valueType);
          if (parameter.instanceViewType) {
            value = instanceViewArgument(statementIndex, ownerIndex, argument.valueSpan, argument.value, parameter.instanceViewType);
          } else if (parameter.valueType && argument.value.trim() === "none") {
            if (!isDslOptionalValueType(parameter.valueType)) {
              addLocal(statementIndex, issue("optional-value-required", argument.valueSpan, "none は optional module parameter にのみ指定できます.", { presentation: { key: "diagnostic.optional-value-required" } }));
            } else {
              const scalar = noneScalarExpressionSemantic(parameter, argument.valueSpan);
              value = scalar ? { kind: "scalar", expression: scalar } : noneArgumentSemantic(parameter, argument.valueSpan);
            }
          } else if (parameterArrayType) {
            // The callee contract is already resolved, including a saved
            // Module. Coordinate members are resolved in the caller scope.
            if (parameterArrayType.elementType.kind === "point") {
              const parsed = parseGeometryArrayExpression(argument.value, undefined, input.stagedRootScalarReferenceRoles);
              const source = input.logicalTextByStatementIndex?.get(statementIndex) ?? `${" ".repeat(argument.valueSpan.start)}${argument.value}`;
              if (parsed.expression?.kind === "literal") {
                for (const member of parsed.expression.members) {
                  const span = { start: argument.valueSpan.start + member.span.start, end: argument.valueSpan.start + member.span.end };
                  registerCollectionCoordinate(statementIndex, ownerIndex, source, span,
                    (raw, componentSpan) => analyzeExpression(statementIndex, ownerIndex, raw, componentSpan, { kind: "number" },
                      reference => ownerIndex === null
                        ? resolveSourceScalar(statementIndex, null, reference.name, null, reference.span)
                        : resolveBodyScalar(statementIndex, ownerIndex, reference),
                      undefined, reference => resolveGeometryProperty(statementIndex, ownerIndex, reference),
                      reference => resolveGeometry(statementIndex, ownerIndex, reference.name, reference.span, reference.expectedGeometryType, {
                        expectedInterfaceType: reference.expectedGeometryType, scalarMatchBinders: reference.scalarMatchBinders,
                        role: reference.expectedGeometryType === "point" ? "pointReference" : "lineReference"
                      })));
                }
              }
            }
            value = collectionArgumentSemantic(
              statementIndex,
              ownerIndex,
              argumentIndex!,
              argument.value,
              argument.valueSpan,
              parameterArrayType,
              isDslOptionalValueType(parameter.valueType)
            );
            if (!value) {
              const sourceReference = parseDslSourceReference(argument.value.trim());
              const sourcePath = sourceReference?.kind === "valid" && sourceReference.reference.property === null
                ? parseDslReferenceToken(sourceReference.reference.pathText)
                : null;
              const sourceParameter = sourcePath && sourcePath.segments.length === 1 && !sourcePath.absolute
                ? moduleParameterByName(statements, stableStatementIdByIndex, statementIndex, sourcePath.segments[0]!)
                : null;
              if (sourceParameter && isDslOptionalValueType(sourceParameter.parameter.valueType)) {
                addLocal(statementIndex, issue(
                  "module-optional-value-required",
                  argument.valueSpan,
                  `optional module parameter「${sourceParameter.parameter.name}」は optional value を解決してから参照してください。`,
                  { relatedSources: owner ? relatedForParameter(owner, sourceParameter.parameterIndex) : [], presentation: { key: "diagnostic.module-optional-value-required", parameters: { name: sourceParameter.parameter.name } } }
                ));
              } else if (!isDslGeometryValueType(parameterArrayType.elementType)) {
                addLocal(statementIndex, issue("array-argument-type-mismatch", argument.valueSpan,
                  `array argument「${argument.value}」の型が parameter「${parameter.name}」と一致しません。`,
                  { presentation: { key: "diagnostic.array-argument-type-mismatch", parameters: { argument: argument.value, parameter: parameter.name } } }));
              }
            }
          } else if (parameterScalarType) {
            const expression = scalarByParameter.get(parameter.name);
            value = expression ? { kind: "scalar", expression } : null;
          } else if (parameter.recordTypeIdentity) {
            const reference = recordReferenceSemantic(
              statementIndex,
              ownerIndex,
              argument.value,
              argument.valueSpan,
              parameter.recordTypeIdentity,
              isDslOptionalValueType(parameter.valueType)
            );
            value = { kind: "record", reference };
          } else {
            const parameterGeometryKind = geometryKindOf(parameter.type);
            const parameterInterfaceType = moduleGeometryInterfaceTypeOf(parameter.type);
            if (parameterGeometryKind && parameterInterfaceType) {
              value = {
                kind: "geometry",
                reference: resolveGeometry(
                  statementIndex,
                  ownerIndex,
                  argument.value,
                  argument.valueSpan,
                  parameterGeometryKind,
                  {
                    expectedInterfaceType: parameterInterfaceType,
                    expectedValueType: parameter.valueType ?? undefined,
                    allowPointOffset: parameterInterfaceType === "point",
                    typeMismatchRelatedSources: parameterTypeRelated
                  }
                )
              };
            }
          }
          // The legacy geometry array runtime still evaluates literal members.
          // Source language services need the canonical resolved geometry
          // reference (including public member, qualified path and exact span),
          // not a separately parsed identity or an execution-binding change.
          const sourceGeometryCollectionReferences = !value && parameterArrayType && isDslGeometryValueType(parameterArrayType.elementType)
            ? (() => {
                const parsed = parseGeometryArrayExpression(argument.value, undefined, input.stagedRootScalarReferenceRoles);
                if (parsed.expression?.kind !== "literal" || parsed.diagnostics.length) return undefined;
                const type = parameterArrayType.elementType;
                if (!isDslGeometryValueType(type)) return undefined;
                return parsed.expression.members.flatMap(member => {
                  // Literal coordinates are not declarations; the legacy
                  // runtime does not support numeric-expression coordinates here.
                  const authored = input.stagedRootScalarReferenceRoles
                    ? parseDslAuthoredGeometryOperandReference(member.text) : null;
                  if (!authored && parseDslSourceReference(member.text).kind!=="valid") return [];
                  const span = {start:argument.valueSpan.start+member.span.start,end:argument.valueSpan.start+member.span.end};
                  const diagnostics: LocalDiagnostic[] = [];
                  const previous=sourceCollectionProofDiagnostics;
                  sourceCollectionProofDiagnostics=diagnostics;
                  try {
                    const reference=resolveGeometry(statementIndex,ownerIndex,member.text,span,type.kind==="point"?"point":"line",{
                      expectedInterfaceType:type.kind,expectedValueType:type,allowCoordinate:false,
                      role:type.kind==="point"?"pointReference":"lineReference"
                    });
                    // Public geometry resolves in the later exact callee
                    // publication phase; its deferred owner/member proof is
                    // the same one used by ordinary geometry source tokens.
                    return reference.target && !diagnostics.length &&
                      (reference.resolution==="resolved"||
                        reference.resolution==="deferred"&&reference.target.kind==="deferredModuleExport")
                      ? [reference] : [];
                  } finally { sourceCollectionProofDiagnostics=previous; }
                });
              })() : undefined;
          parameterBindings.push({
            parameterIndex: parameter.parameterIndex,
            parameterName: parameter.name,
            parameterType: parameter.type,
            parameterValueType: parameter.valueType,
            argumentIndex: argumentIndex ?? null,
            argumentLabel: argument.label,
            argumentSpan: argument.valueSpan,
            usesDefault: false,
            state: "supplied",
            value,
            ...(sourceGeometryCollectionReferences?.length ? {sourceGeometryCollectionReferences} : {})
          });
        }
      }
      const semantic: ModuleInstanceSemantic = {
        statementId,
        statementIndex,
        name: statement.name,
        ...(input.documentId ? {
          documentId: input.documentId,
          identity: qualifySemanticIdentity(input.documentId, statementId),
          ...(input.source ? { location: statementLocationFor(input.source, statement) } : {})
        } : {}),
        callerModuleDefinitionStatementId: owner?.statementId ?? null,
        ...(input.documentId ? {
          callerModuleDefinitionIdentity: owner ? qualifySemanticIdentity(input.documentId, owner.statementId) : null
        } : {}),
        callee,
        ...(input.documentId && callee?.definitionIdentity && lookup.kind === "external" &&
            lookup.namespace.kind === "import" && statement.moduleNameSpan ? {
          authoredCalleeImport: {
            statementId: lookup.namespace.statementId,
            statementIndex: lookup.namespace.statementIndex,
            memberName: lookup.member.name,
            span: statement.moduleNameSpan
          }
        } : {}),
        calleeResolution,
        parameterBindings
      };
      instances.push(semantic);
    }
  };

  // Root typed declarations are owned by the ordinary scalar analyzer, but a
  // qualified module scalar reference still needs the Module source identity
  // for editor completion/navigation/rename. Reuse this analysis' resolved
  // target instead of asking the editor to resolve `instance::member` again.
  const rootScalarExpressionsByStatementId = new Map<StatementIdentity, ModuleScalarExpressionSite>(rootGeometryValueScalarSites);
  const rootNonDeclarationScalarExpressionsByStatementIndex = new Map<number, ModuleScalarExpressionSite>();
  const rootCarryInitializerScalarExpressionsByStatementIndex=new Map<number,ModuleScalarExpressionSite[]>();
  for (const [statementIndex, statement] of statements.entries()) {
    if (moduleOwnerIndexOf(statements, statementIndex) !== null) continue;
    // next is an authored scalar initializer in the loop's lexical scope,
    // just like a typed const. Publish its exact member-resolution evidence
    // through the same source site rather than re-resolving a dotted token.
    const nextOwner = statement.kind === "next" && statement.enclosing?.statementIndex !== undefined
      ? statements[statement.enclosing.statementIndex] : undefined;
    const valueType = statement.kind === "typedDeclaration" ? statement.valueType
      : statement.kind === "next" && nextOwner?.kind === "element" && nextOwner.type === "forGroup"
        ? nextOwner.forCarries?.find(carry => carry.name === statement.name)?.valueType : undefined;
    const initializerSpan = statement.kind === "typedDeclaration" ? statement.payloadSpans.initializer
      : statement.kind === "next" ? statement.expressionSpan : undefined;
    const rawInitializer = statement.kind === "typedDeclaration" ? statement.initializer
      : statement.kind === "next" ? statement.expression : undefined;
    const initializers=statement.kind==="element"&&statement.type==="forGroup"
      ? (statement.forCarries??[]).map((carry,ordinal)=>({valueType:carry.valueType,initializerSpan:carry.initializerSpan,
          rawInitializer:carry.initializer,parameterKey:`carry:${ordinal}`}))
      : [{valueType,initializerSpan,rawInitializer,parameterKey:null}];
    for(const {valueType,initializerSpan,rawInitializer,parameterKey} of initializers){
      const scalarType = scalarExpressionTypeOfDslValueType(valueType);
      if (!scalarType || !initializerSpan || rawInitializer === undefined) continue;
      const diagnosticsBefore = localDiagnosticsByStatement.get(statementIndex)?.length ?? 0;
      const expression = analyzeExpression(
        statementIndex,
        null,
        rawInitializer,
        initializerSpan,
        scalarType,
        (reference) => resolveSourceScalar(statementIndex, null, reference.name, null, reference.span),
        undefined,
        (reference) => resolveGeometryProperty(statementIndex, null, reference),
        (reference) => resolveGeometry(
          statementIndex,
          null,
          reference.name,
          reference.span,
          reference.expectedGeometryType,
          { expectedInterfaceType: reference.expectedGeometryType, scalarMatchBinders: reference.scalarMatchBinders, role: reference.expectedGeometryType === "point" ? "pointReference" : "lineReference" }
        )
      );
      // Root typed declaration diagnostics remain owned by the ordinary scalar
      // analyzer. This pass only contributes already-resolved Module editor
      // identity; duplicating an invalid/private diagnostic here would make the
      // existing module scalar runtime bridge stop compiling its synthetic
      // bindings before the canonical binding diagnostics are reported.
      const diagnostics = localDiagnosticsByStatement.get(statementIndex);
      if (diagnostics && diagnostics.length > diagnosticsBefore) {
        const added = diagnostics.splice(diagnosticsBefore);
        const retainAuthoredBuiltinDiagnostics = input.stagedRootScalarReferenceRoles &&
          expression?.geometryBuiltinArguments.some(argument => argument.reference.resolution === "invalid");
        const retained = expression?.optionalMembers?.length || expression?.references.some(reference => reference.authoredMember) ||
          retainAuthoredBuiltinDiagnostics ? added
          : added.filter(diagnostic => diagnostic.code === "module-optional-value-required" || diagnostic.code === "module-instance-member-requires-dot" ||
            (diagnostic.authoredSourceProof && expression?.references.some(reference =>
              reference.recordFieldCollectionIndexSpan && reference.resolution === "invalid" &&
              diagnostic.span.start >= reference.recordFieldCollectionIndexSpan.start &&
              diagnostic.span.end <= reference.recordFieldCollectionIndexSpan.end)) ||
            (diagnostic.code === "module-record-field-unknown" && expression?.geometryProperties.some(property => property.authoredOrdinaryMember)) ||
            // An exact authored collection index identifies this private export.
            // The ordinary scalar pass may reject the access but cannot recover
            // the Module's private declaration or the precise member span.
            (diagnostic.code === "module-private-member" && expression?.references.some(reference =>
              reference.authoredCollectionIndexSpan && reference.resolution === "invalid" &&
              diagnostic.span.start >= reference.nameSpan.start && diagnostic.span.end === reference.nameSpan.end)));
        retainRootScalarSourceReferences(statementIndex,added.filter(diagnostic=>!retained.includes(diagnostic)));
        if (retained.length > 0) diagnostics.push(...retained);
        if (diagnostics.length === 0) localDiagnosticsByStatement.delete(statementIndex);
      }
      if (expression) {
        const site = { parameterKey, span: initializerSpan, expression };
        if(parameterKey!==null){
          const rows=rootCarryInitializerScalarExpressionsByStatementIndex.get(statementIndex)??[];
          rows.push(site);rootCarryInitializerScalarExpressionsByStatementIndex.set(statementIndex,rows);
        }else if (statement.kind === "next") rootNonDeclarationScalarExpressionsByStatementIndex.set(statementIndex, site);
        else rootScalarExpressionsByStatementId.set(statementIdAt(stableStatementIdByIndex, statementIndex), site);
      }
    }
  }

  const stylePaintSites: import("./moduleSemanticTypes").ModuleStylePaintSite[] = [];
  if (input.stagedRootScalarReferenceRoles) for (const [statementIndex, statement] of statements.entries()) {
    if (statement.kind !== "modifierProperty" || (statement.property.key !== "color" && statement.property.key !== "fill")) continue;
    const paint = modifierStylePaintRead(statement.property.key, statement.property.value);
    const styleIndex = statement.enclosing?.statementIndex;
    const ownerId = styleIndex === undefined ? undefined : stableStatementIdByIndex.get(styleIndex);
    if (!ownerId || styleIndex === undefined || statements[styleIndex]?.kind !== "modifierDefinition") continue;
    const owner = moduleOwnerIndexOf(statements, statementIndex);
    const start = statement.property.valueSpan.start;
    if (!paint) {
      if (owner === null) continue;
      const coalesce = modifierOptionalPaintCoalesce(statement.property.key, statement.property.value);
      const name = modifierConstReference(statement.property.key, statement.property.value);
      if (!coalesce && !name) continue;
      // Both the Style site and the selected local declaration must be
      // statically owned. No runtime frame or loop alias is inferred.
      const inLoop=(index:number)=>!isStaticModulePaintOwner(statements,index,owner);
      const optionalString = { kind: "optional", valueType: { kind: "string" } } as const;
      const isOptionalString = (type: DslValueType | null | undefined) =>
        isDslOptionalValueType(type) && dslRequiredValueTypeOf(type)?.kind === "string";
      const span = statement.property.valueSpan;
      if (coalesce) {
        const params = [coalesce.left.name, coalesce.right.name]
          .map(operand => resolveModuleLexicalDeclaration(statementIndex, owner, operand));
        if (inLoop(statementIndex) || params.some(found =>
          found.kind !== "parameter" || !isOptionalString(found.parameter.parameter.valueType))) {
          addLocal(statementIndex, issue(
            statement.property.key === "color" ? "style-color-invalid" : "style-fill-invalid", span,
            "Style の ?? の両辺には、同じ Module の string? 引数が必要です。"
          ));
          continue;
        }
        const expression = analyzeExpression(statementIndex, owner, statement.property.value, span,
          optionalString, reference => resolveBodyScalar(statementIndex, owner, reference));
        if (expression?.ast.kind === "binary" && expression.type) {
          stylePaintSites.push({
            ownerStatementId: ownerId, ownerDefinitionStatementId: statementIdAt(stableStatementIdByIndex, owner),
            statementIndex, key: statement.property.key, expression
          });
        }
        continue;
      }
      if (!name || inLoop(statementIndex)) continue;
      const lookup = resolveModuleLexicalDeclaration(statementIndex, owner, name);
      if (statement.property.key === "color" && lookup.kind !== "parameter") continue;
      const local = lookup.kind === "resolved" ? lookup.declaration : undefined;
      const decl = local?.statement;
      const valueType = lookup.kind === "parameter" ? lookup.parameter.parameter.valueType
        : local && decl?.kind === "typedDeclaration" && decl.bindingKind === "const" &&
          moduleOwnerIndexOf(statements, local.statementIndex) === owner && !inLoop(local.statementIndex)
          ? decl.valueType : undefined;
      if (!isOptionalModulePaintBinding(statement.property.key,valueType,lookup.kind==="parameter"?"parameter":"localConst")) continue;
      const expression = analyzeExpression(statementIndex, owner, statement.property.value, span,
        optionalString, reference => resolveBodyScalar(statementIndex, owner, reference));
      if (expression?.ast.kind !== "reference" || expression.references.length !== 1 ||
          expression.references[0]?.resolution !== "resolved" || !expression.type) continue;
      stylePaintSites.push({
        ownerStatementId: ownerId, ownerDefinitionStatementId: statementIdAt(stableStatementIdByIndex, owner),
        statementIndex, key: statement.property.key, expression
      });
      continue;
    }
    const span = { start: start + paint.reference.fullRange.start, end: start + paint.reference.fullRange.end };
    const expected = styleReadPropertyType(`style.${paint.property}`);
    const diagnosticCount = localDiagnosticsByStatement.get(statementIndex)?.length ?? 0;
    const expression = analyzeExpression(statementIndex, owner,
      statement.property.value.slice(paint.reference.fullRange.start, paint.reference.fullRange.end), span, expected,
      reference => owner === null ? resolveSourceScalar(statementIndex, null, reference.name, null, reference.span)
        : resolveBodyScalar(statementIndex, owner, reference),
      undefined, reference => resolveGeometryProperty(statementIndex, owner, reference));
    const read = expression?.geometryProperties[0];
    if (!expression?.type || expression.geometryProperties.length !== 1 || !read?.target ||
        (read.resolution !== "resolved" && read.resolution !== "deferred")) {
      if ((localDiagnosticsByStatement.get(statementIndex)?.length ?? 0) === diagnosticCount) {
        addLocal(statementIndex, issue("module-geometry-property-reference", span,
          "実効Styleの参照先を特定できません。"));
      }
      continue;
    }
    const fallback = paint.fallback;
    stylePaintSites.push({
      ownerStatementId: ownerId,
      ...(owner === null ? {} : { ownerDefinitionStatementId: statementIdAt(stableStatementIdByIndex, owner) }),
      statementIndex, key: statement.property.key, expression,
      ...(fallback ? { fallback: { color: fallback.color, span: {
        start: start + fallback.span.start, end: start + fallback.span.end
      } } } : {})
    });
  }

  const rootOptionalTextHolesByStatementId = new Map<StatementIdentity, ModuleTextTemplateHoleSite[]>();
  if (input.stagedRootScalarReferenceRoles) for (const [statementIndex, statement] of statements.entries()) {
    if (statement.kind !== "element" || statement.type !== "text" || moduleOwnerIndexOf(statements, statementIndex) !== null) continue;
    const attr = statement.attrs.find(candidate => candidate.key === "text");
    if (!attr) continue;
    const source = " ".repeat(attr.valueStart) + attr.value;
    const scanned = scanLabelTextTemplate(source, { start: attr.valueStart, end: attr.valueEnd });
    if (scanned?.kind !== "string") continue;
    for (const hole of scanned.segments) {
      if (hole.kind !== "hole") continue;
      const raw = source.slice(hole.contentSpan.start, hole.contentSpan.end);
      const nameCall = /\b(?:nameOf|sourceName)\s*\(/u.test(raw);
      const possibleIndexedRecord = raw.includes("[") && raw.includes("]") && raw.includes(".") &&
        staticSourceOwnerForStatement(sourceNamespace, statementIndex)?.boundary.kind === "root";
      if (!nameCall && !possibleIndexedRecord && (!raw.includes("?.") ||
          staticSourceOwnerForStatement(sourceNamespace, statementIndex)?.boundary.kind !== "root")) continue;
      const before = localDiagnosticsByStatement.get(statementIndex)?.length ?? 0;
      const expression = analyzeExpression(statementIndex, null, raw, hole.contentSpan,
        hole.stringOperand ? { kind: "string" } : null,
        (reference) => resolveSourceScalar(statementIndex, null, reference.name, null, reference.span),
        undefined, (reference) => resolveGeometryProperty(statementIndex, null, reference));
      const diagnostics = localDiagnosticsByStatement.get(statementIndex);
      const newDiagnostics = diagnostics?.splice(before) ?? [];
      if (diagnostics?.length === 0) localDiagnosticsByStatement.delete(statementIndex);
      // An invalid or unsupported hole still receives the existing template
      // diagnostic; this narrow handoff publishes only an exact checked proof.
      if (!expression || newDiagnostics.length) continue;
      const publicReferenceName = nameCall && (expression.staticNames?.some(name => name.target.kind === "public") ||
        expression.references.some(reference => reference.target?.kind === "deferredModuleScalarExport" && reference.resolution === "resolved"));
      const indexedRecordField = possibleIndexedRecord && (
        expression.geometryProperties.some(site =>
          site.resolution === "resolved" && site.authoredOrdinaryMember && site.target?.kind === "recordField" &&
          site.target.record.kind === "recordCollectionIndex" && site.target.record.collectionTarget.kind === "collectionValue") ||
        expression.references.some(site =>
          site.resolution === "resolved" && site.collectionElementType && site.target?.kind === "recordField" &&
          site.target.valueType.kind === "array" && site.target.record.kind === "recordCollectionIndex" &&
          site.target.record.collectionTarget.kind === "collectionValue")
      );
      if (!publicReferenceName && !indexedRecordField && (!expression.optionalMembers?.length ||
          expression.optionalMembers.some(member => member.resolution !== "resolved" || member.target?.kind !== "recordField"))) continue;
      const statementId = statementIdAt(stableStatementIdByIndex, statementIndex);
      const sites = rootOptionalTextHolesByStatementId.get(statementId) ?? [];
      sites.push({ span: hole.span, contentSpan: hole.contentSpan, expression,
        ...(publicReferenceName ? { publicReferenceName: true } : {}),
        ...(indexedRecordField ? { indexedRecordField: true } : {}) });
      rootOptionalTextHolesByStatementId.set(statementId, sites);
    }
  }

  // A root value-for body is still a scalar expression, but its containing
  // declaration is an array and therefore is intentionally absent from the
  // root typed-declaration loop above. Analyze the body through the same
  // Module source resolver so qualified exports retain their normal semantic
  // identity for navigation, completion, and rename.
  for (const value of sourceNamespace.geometryArraySemanticAnalysis?.genericValues ?? []) {
    if (value.ownerModuleDefinitionStatementIndex !== null || value.value?.kind !== "map") continue;
    const statement = statements[value.statementIndex];
    const initializerSpan = statement?.kind === "typedDeclaration" ? statement.payloadSpans.initializer : undefined;
    if (!statement || statement.kind !== "typedDeclaration" || !initializerSpan) continue;
    const mapped = value.value;
    if (mapped.sourceElementType.kind === "record" || mapped.resultElementType.kind === "record") continue;
    const sourceElementType = scalarTypeOfDslValueType(mapped.sourceElementType);
    const resultElementType = scalarTypeOfDslValueType(mapped.resultElementType);
    if (!sourceElementType || !resultElementType) continue;
    const bodyRaw = statement.initializer.slice(mapped.bodySpan.start - initializerSpan.start, mapped.bodySpan.end - initializerSpan.start);
    const diagnosticsBefore = localDiagnosticsByStatement.get(value.statementIndex)?.length ?? 0;
    const expression = analyzeExpression(
      value.statementIndex,
      null,
      bodyRaw,
      mapped.bodySpan,
      resultElementType,
      (reference) => {
        const path = parseDslReferenceToken(reference.name);
        if (path.segments.length === 1 && !path.absolute && path.segments[0] === mapped.binder) {
          return {
            target: {
              kind: "valueForBinder" as const,
              binderId: mapped.binderId,
              statementId: value.statementId,
              statementIndex: value.statementIndex,
              name: mapped.binder,
              sourceElementType
            },
            type: sourceElementType,
            resolution: "resolved" as const
          };
        }
        return resolveSourceScalar(value.statementIndex, null, reference.name, null, reference.span);
      },
      undefined,
      (reference) => resolveGeometryProperty(value.statementIndex, null, reference),
      (reference) => resolveGeometry(
        value.statementIndex,
        null,
        reference.name,
        reference.span,
        reference.expectedGeometryType,
        { expectedInterfaceType: reference.expectedGeometryType, scalarMatchBinders: reference.scalarMatchBinders, role: reference.expectedGeometryType === "point" ? "pointReference" : "lineReference" }
      )
    );
    // The ordinary scalar analyzer owns root value-for diagnostics. This
    // pass contributes only the resolved Module source projection.
    const diagnostics = localDiagnosticsByStatement.get(value.statementIndex);
    if (diagnostics && diagnostics.length > diagnosticsBefore) {
      const added = diagnostics.splice(diagnosticsBefore);
      const retained = expression?.optionalMembers?.length ? added : [];
      if (retained.length > 0) diagnostics.push(...retained);
      if (diagnostics.length === 0) localDiagnosticsByStatement.delete(value.statementIndex);
    }
    if (expression) {
      rootScalarExpressionsByStatementId.set(statementIdAt(stableStatementIdByIndex, value.statementIndex), {
        parameterKey: null,
        span: mapped.bodySpan,
        expression
      });
    }
  }

  // Collection control-flow branches reuse the established Module scalar
  // resolver/typechecker for their condition or scrutinee.  Shape resolution
  // already happened in geometryArraySemanticAnalysis; this pass only fills
  // the scalar semantic needed by the runtime and editor identity paths.
  function analyzeCollectionControlFlow(
    statementIndex: number,
    ownerIndex: number | null,
    source: string,
    value: DslArraySemanticValue<unknown> | GeometryArraySemanticValue<unknown>,
    analyzeScalar: (
      raw: string,
      span: DslSpan,
      expectedType: ScalarType | null,
      localBindings: readonly CollectionControlFlowBinding[]
    ) => ModuleScalarExpressionSemantic | null,
    addDiagnostic: (diagnostic: ModuleScalarLocalDiagnostic) => void,
    localBindings: readonly CollectionControlFlowBinding[] = [],
    conditionalMember = false
  ): void {
    if (value.kind === "alias" && "valueType" in value) {
      const deferred = parseGeometryArrayDeferredModuleExportId(value.targetValueId);
      if (deferred) {
        const authored = parseDslAuthoredGeometryOperandReference(source.slice(value.sourceSpan.start, value.sourceSpan.end));
        const member = authored?.postfix?.[0];
        if (authored && authored.postfix?.length === 1 && member?.kind === "member") {
          const offset = value.sourceSpan.start;
          const qualified = resolveAuthoredInstanceExport(statementIndex, ownerIndex,
            { name: authored.pathText, nameSpan: { start: offset + authored.pathRange.start, end: offset + authored.pathRange.end } },
            { name: member.name, nameRange: { start: offset + member.nameRange.start, end: offset + member.nameRange.end } });
          const selected = qualified?.kind === "deferred" ? qualifiedCollectionExportFor(qualified) : null;
          if (qualified?.kind === "deferred" && selected?.kind === "collection" &&
              qualified.instance.statementId === deferred.instanceStatementId && qualified.exportName === deferred.exportName &&
              !isDslValueTypeAssignable(selected.valueType, value.valueType)) {
            addDiagnostic(issue("array-assignability-mismatch", value.sourceSpan, "公開 collection と宣言の型が一致しません。"));
          }
        }
      }
      return;
    }
    if (value.kind === "map" && "type" in value) {
      collectionMapLexicalBindings.set(value,localBindings);
      return;
    }
    if (value.kind === "literal") {
      for (const member of value.members) {
        if(member.target&&typeof member.target==="object"&&"kind" in member.target&&member.target.kind==="recordValue"&&"statementId" in member.target&&typeof member.target.statementId==="string"){
          const record=recordAnalysis?.valuesByStatementId.get(member.target.statementId);
          if(record?.inlineCollectionMember?.span.start===member.sourceSpan.start&&record.inlineCollectionMember.span.end===member.sourceSpan.end&&record.statementIndex===statementIndex){
            inlineRecordCollectionBindings.set(record.statementId,localBindings);
          }
        }
        if (!member.target || typeof member.target !== "object" || !("kind" in member.target) || member.target.kind !== "coordinate") continue;
        const operandId = "operandValueId" in member.target && typeof member.target.operandValueId === "string" ? member.target.operandValueId : undefined;
        if (!operandId) continue; // compact literal coordinates need no value occurrence
        registerCollectionCoordinate(statementIndex, ownerIndex, source, member.sourceSpan,
          (raw, span) => analyzeScalar(raw, span, { kind: "number" }, localBindings), localBindings, conditionalMember, operandId);
      }
    }
    if (value.kind === "literal" && "valueType" in value && value.members.some(member =>
      member.target && typeof member.target === "object" && "kind" in member.target && member.target.kind === "scalarExpression")) {
      const scalarType = scalarTypeOfDslValueType(value.valueType.elementType);
      if (scalarType) for (const member of value.members) {
        member.expression = analyzeScalar(member.sourceText, member.sourceSpan, scalarType, localBindings) ?? undefined;
      }
      return;
    }
    if (value.kind === "if") {
      value.condition = analyzeScalar(
        source.slice(value.conditionSpan.start, value.conditionSpan.end),
        value.conditionSpan,
        { kind: "boolean" },
        localBindings
      ) ?? undefined;
      analyzeCollectionControlFlow(statementIndex, ownerIndex, source, value.thenValue, analyzeScalar, addDiagnostic, localBindings, true);
      analyzeCollectionControlFlow(statementIndex, ownerIndex, source, value.elseValue, analyzeScalar, addDiagnostic, localBindings, true);
      return;
    }
    if (value.kind === "match") {
      // A whole optional collection is not a scalar read. Resolve its
      // typed scrutinee before invoking scalar analysis, which otherwise
      // emits a missing scalar-binding diagnostic in document workspaces.
      const parsed = parseScalarExpression(source, value.scrutineeSpan, {
        rolePostfix: input.stagedRootScalarReferenceRoles
      });
      const ast = parsed.ast;
      const optionalCollectionMatch = parsed.diagnostics.length === 0 && ast?.kind === "reference" &&
        !localBindings.some(binding => binding.name === ast.name)
        ? resolveOptionalCollectionMatch(statementIndex, ownerIndex, { name: ast.name, span: ast.span })
        : null;
      if (ast?.kind === "reference" && optionalCollectionMatch) {
        value.scrutinee = {
          ast, type: optionalCollectionMatch.match.type,
          references: [{
            name: ast.name, span: ast.span, nameSpan: ast.nameSpan,
            target: optionalCollectionMatch.reference.target,
            resolution: optionalCollectionMatch.reference.resolution,
            collectionValueId: optionalCollectionMatch.match.collectionValueId,
            collectionLength: optionalCollectionMatch.match.collectionLength,
            targetSourceOrder: optionalCollectionMatch.match.targetSourceOrder,
            collectionElementType: optionalCollectionMatch.reference.type,
            optionalCollectionMatch: optionalCollectionMatch.match
          }],
          geometryProperties: [], geometryBuiltinArguments: []
        };
      } else {
        value.scrutinee = analyzeScalar(
          source.slice(value.scrutineeSpan.start, value.scrutineeSpan.end),
          value.scrutineeSpan, null, localBindings
        ) ?? undefined;
      }
      if (value.scrutinee) {
        const addMatchDiagnostic = (diagnostic: { code: string; span: DslSpan; message: string; presentation?: DslDiagnosticPresentation }) => addDiagnostic(issue(
          diagnostic.code,
          diagnostic.span,
          diagnostic.message,
          { presentation: diagnostic.presentation }
        ) as ModuleScalarLocalDiagnostic);
        if (value.scrutinee.type?.kind === "optional") {
          validateOptionalMatchExhaustiveness({
            scrutineeType: value.scrutinee.type,
            scrutineeSpan: value.scrutineeSpan,
            matchSpan: value.span,
            arms: value.arms,
            addDiagnostic: addMatchDiagnostic
          });
        } else {
          validateChoiceMatchExhaustiveness({
            scrutineeType: value.scrutinee.type,
            scrutineeSpan: value.scrutineeSpan,
            matchSpan: value.span,
            arms: value.arms,
            addDiagnostic: addMatchDiagnostic
          });
        }
      }
      const someType = value.scrutinee?.type?.kind === "optional"
        ? scalarTypeOfDslValueType(value.scrutinee.type.valueType)
        : null;
      const collection = value.scrutinee?.references.find(reference => reference.optionalCollectionMatch)?.optionalCollectionMatch;
      for (const arm of value.arms) {
        const armBindings = arm.label === "some" && arm.binder && arm.binderId
          ? [...localBindings, { name: arm.binder, bindingId: arm.binderId, type: someType,
              ...(collection ? { collection: { name: arm.binder, bindingId: arm.binderId,
                valueType: collection.valueType, collectionValueId: arm.binderId,
                collectionLength: collection.collectionLength, targetSourceOrder: collection.targetSourceOrder } } : {}) }]
          : localBindings;
        analyzeCollectionControlFlow(statementIndex, ownerIndex, source, arm.value, analyzeScalar, addDiagnostic, armBindings, true);
      }
      return;
    }
    if (value.kind === "coalesce") {
      analyzeCollectionControlFlow(statementIndex, ownerIndex, source, value.left, analyzeScalar, addDiagnostic, localBindings, true);
      analyzeCollectionControlFlow(statementIndex, ownerIndex, source, value.right, analyzeScalar, addDiagnostic, localBindings, true);
    }
  }

  // Both scalar and geometry range maps use authored numeric operands. Resolve
  // those operands in the surrounding scope, before installing the map binder.
  const analyzeValueForRangeBounds = (
    statementIndex: number,
    ownerIndex: number | null,
    range: { min: { text: string; span: DslSpan }; max: { text: string; span: DslSpan }; step: { text: string; span: DslSpan } },
    localBindings:readonly CollectionControlFlowBinding[]=[]
  ) => {
    const analyzeBound = (bound: { text: string; span: DslSpan }) => analyzeExpression(
      statementIndex, ownerIndex, bound.text, bound.span, { kind: "number" },
      reference => collectionControlFlowBindingFor(statementIndex,localBindings,reference) ?? (ownerIndex === null
        ? resolveSourceScalar(statementIndex, null, reference.name, null, reference.span)
        : resolveBodyScalar(statementIndex, ownerIndex, reference)),
      undefined,
      reference => resolveGeometryProperty(statementIndex, ownerIndex, reference),
      ownerIndex === null ? undefined : reference => resolveGeometry(
        statementIndex, ownerIndex, reference.name, reference.span,
        reference.expectedGeometryType, {
          expectedInterfaceType: reference.expectedGeometryType, scalarMatchBinders: reference.scalarMatchBinders,
          role: reference.expectedGeometryType === "point" ? "pointReference" : "lineReference"
        }
      ), ownerIndex === null ? [] : undefined
    );
    const min = analyzeBound(range.min);
    const max = analyzeBound(range.max);
    const step = analyzeBound(range.step);
    return min?.type && max?.type && step?.type ? { min, max, step } : null;
  };

  if (input.stagedRootScalarReferenceRoles) {
    for (const value of sourceNamespace.geometryArraySemanticAnalysis?.genericValues ?? []) {
      if (value.ownerModuleDefinitionStatementIndex !== null || !value.value) continue;
      const statement = statements[value.statementIndex];
      if (statement?.kind !== "typedDeclaration" || !statement.payloadSpans.initializer) continue;
      const initializerStart = statement.payloadSpans.initializer.start;
      const collect = (candidate: DslArraySemanticValue<GenericArraySourceTarget>) => {
        if (candidate.kind === "if") { collect(candidate.thenValue); collect(candidate.elseValue); return; }
        if (candidate.kind === "match") { for (const arm of candidate.arms) collect(arm.value); return; }
        if (candidate.kind === "coalesce") { collect(candidate.right); return; }
        if (candidate.kind !== "map") return;
        const mapped = candidate;
        if (mapped.sourceElementType.kind === "record" || mapped.resultElementType.kind === "record") return;
        const sourceElementType = scalarTypeOfDslValueType(mapped.sourceElementType);
        const resultElementType = scalarTypeOfDslValueType(mapped.resultElementType);
        if (!sourceElementType || !resultElementType) return;
        const raw = statement.initializer.slice(mapped.bodySpan.start - initializerStart, mapped.bodySpan.end - initializerStart);
        // Maps without a member operator need only the existing typed pass.
        if (!mapped.rangeSource && !raw.includes(".")) return;
        const previous = suppressLocalDiagnostics;
        const shadowedMembers = new Map<number, DslSpan>();
        suppressLocalDiagnostics = true; // The canonical root typed initializer reports body diagnostics.
        try {
          const body = analyzeExpression(value.statementIndex, null, raw, mapped.bodySpan, resultElementType, reference => {
            if (reference.name === mapped.binder) {
              return {
                target: { kind: "valueForBinder", binderId: mapped.binderId, statementId: value.statementId,
                  statementIndex: value.statementIndex, name: mapped.binder, sourceElementType },
                type: sourceElementType, resolution: "resolved"
              };
            }
            return resolveSourceScalar(value.statementIndex, null, reference.name, null, reference.span);
          }, undefined, ref => resolveGeometryProperty(value.statementIndex, null, ref),
          undefined, [], undefined, { name: mapped.binder, onRejectedMember: span => { shadowedMembers.set(span.start, span); } });
          suppressLocalDiagnostics = previous;
          const rangeBounds = mapped.rangeSource
            ? analyzeValueForRangeBounds(value.statementIndex, null, mapped.rangeSource)
            : null;
          if (body && (mapped.rangeSource ? body.type && rangeBounds :
            body.references.some(ref => ref.authoredMember && ref.resolution === "resolved"))) {
            rootMappedScalarCollectionBodies.set(mapped.binderId, {
              statementId: value.statementId, statementIndex: value.statementIndex, binderId: mapped.binderId,
              sourceElementType: mapped.sourceElementType, resultElementType: mapped.resultElementType,
              ...(rangeBounds ? { rangeBounds } : {}), body
            });
          }
        } finally { suppressLocalDiagnostics = previous; }
        for (const span of shadowedMembers.values()) {
          addLocal(value.statementIndex, issue("module-geometry-property-reference", span,
            "scalar value-for binder は Module の公開メンバーを持ちません。"));
        }
      };
      collect(value.value);
    }
  }

  const analyzeRootCollectionControlFlow = (
    value: DslArraySemanticValue<unknown> | GeometryArraySemanticValue<unknown>,
    statementIndex: number,
    explicitSource?: string,
    expressionOwnerStatementId?: StatementIdentity
  ) => {
    const statement = statements[statementIndex];
    const source = explicitSource ?? (() => {
      if (statement?.kind !== "typedDeclaration") return null;
      const initializerSpan = statement.payloadSpans.initializer;
      return initializerSpan ? `${" ".repeat(initializerSpan.start)}${statement.initializer}` : null;
    })();
    if (!source) return;
    analyzeCollectionControlFlow(
      statementIndex,
      null,
      source,
      value,
      (raw, span, expectedType, localBindings) => analyzeExpression(
        statementIndex,
        null,
        raw,
        span,
        expectedType,
        (reference) => collectionControlFlowBindingFor(statementIndex, localBindings, reference, expressionOwnerStatementId) ??
          resolveSourceScalar(statementIndex, null, reference.name, null, reference.span),
        undefined,
        (reference) => resolveGeometryProperty(statementIndex, null, reference),
        (reference) => resolveGeometry(statementIndex, null, reference.name, reference.span, reference.expectedGeometryType, {
          expectedInterfaceType: reference.expectedGeometryType, scalarMatchBinders: reference.scalarMatchBinders,
          role: reference.expectedGeometryType === "point" ? "pointReference" : "lineReference"
        }),
        undefined
      ),
      (diagnostic) => addLocal(statementIndex, diagnostic)
    );
  };
  for (const value of sourceNamespace.geometryArraySemanticAnalysis?.genericValues ?? []) {
    if (value.ownerModuleDefinitionStatementIndex === null && value.value) analyzeRootCollectionControlFlow(value.value, value.statementIndex);
  }
  const geometryCarryControlSources = new Set<StatementIdentity>();
  const additionalCollectionControlsById = new Map((input.additionalCollectionControlFlowValues ?? []).map(value=>[value.valueId,value]));
  for (const value of sourceNamespace.geometryArraySemanticAnalysis?.values ?? []) {
    if (value.ownerModuleDefinitionStatementIndex !== null || !value.value) continue;
    const source = value.carrySource ? " ".repeat(value.carrySource.span.start) + value.carrySource.raw : undefined;
    if (source !== undefined) geometryCarryControlSources.add(value.statementId);
    analyzeRootCollectionControlFlow(value.value, value.statementIndex, source, value.carrySource ? value.statementId : undefined);
  }
  for (const value of input.additionalCollectionControlFlowValues ?? []) {
    if (value.ownerModuleDefinitionStatementIndex !== null || geometryCarryControlSources.has(value.valueId)) continue;
    analyzeRootCollectionControlFlow(value.value, value.statementIndex, value.source);
  }
  analyzeRootRecordValues(true);
  for (const value of sourceNamespace.geometryArraySemanticAnalysis?.genericValues ?? []) {
    if (value.ownerModuleDefinitionStatementIndex !== null || !value.value) continue;
    const mappedValues=collectionMappedValuesOf(value.value);
    const statement = statements[value.statementIndex];
    if (statement?.kind !== "typedDeclaration") continue;
    for (const mapped of mappedValues) {
      const body = moduleRecordCollectionBodyFor({ value, mapped, statement, ownerIndex: null });
      if (body) rootMappedRecordCollectionBodies.push(body);
    }
  }


  const geometryMapScalarResolver = (
    mapped: GeometryArrayMappedValue, statementId: string, statementIndex: number, ownerIndex: number | null
  ) => (reference: { name: string; span: DslSpan }): ReferenceResolution => {
    if (mapped.rangeSource) {
      const path = parseDslReferenceToken(reference.name);
      if (!path.absolute && path.segments.length === 1 && path.segments[0] === mapped.binder) {
        return {
          target: {
            kind: "valueForBinder", binderId: mapped.binderId, statementId, statementIndex,
            name: mapped.binder, sourceElementType: { kind: "number" }
          },
          type: { kind: "number" },
          resolution: "resolved"
        };
      }
    }
    const captured = collectionControlFlowBindingFor(statementIndex,collectionMapLexicalBindings.get(mapped) ?? [],reference);
    if (captured) return captured;
    return ownerIndex === null
      ? resolveSourceScalar(statementIndex, null, reference.name, null, reference.span)
      : resolveBodyScalar(statementIndex, ownerIndex, reference);
  };

  // Geometry collection maps use the existing geometry-value semantic parser
  // and a narrow immutable binder overlay. The collection owner supplies the
  // source identity/type; this pass owns the body spans and resolved leaves.
  for (const value of sourceNamespace.geometryArraySemanticAnalysis?.values ?? []) {
    if (value.ownerModuleDefinitionStatementIndex !== null) continue;
    const statement = statements[value.statementIndex];
    const initializerSpan = statement?.kind === "typedDeclaration" ? statement.payloadSpans.initializer : undefined;
    if (!statement || statement.kind !== "typedDeclaration" || !initializerSpan) continue;
    for (const mapped of collectionMappedValuesOf(value.value)) {
    if (mapped.rangeSource) {
      const bounds = analyzeValueForRangeBounds(value.statementIndex, null, mapped.rangeSource, collectionMapLexicalBindings.get(mapped));
      if (!bounds) continue;
      mapped.rangeBounds = bounds;
    }
    const scalarResolver = geometryMapScalarResolver(mapped, value.statementId, value.statementIndex, null);
    const bodyRaw = statement.initializer.slice(mapped.bodySpan.start - initializerSpan.start, mapped.bodySpan.end - initializerSpan.start);
    const bodySource = `${" ".repeat(mapped.bodySpan.start)}${bodyRaw}`;
    const parsedBody = parseScalarExpression(bodySource, mapped.bodySpan, { allowOpaqueNamedCalls: true, rolePostfix: input.stagedRootScalarReferenceRoles });
    for (const parserDiagnostic of parsedBody.diagnostics) addLocal(value.statementIndex, issue(parserDiagnostic.code, parserDiagnostic.span, parserDiagnostic.message));
    if (!parsedBody.ast) continue;
    const binder: Extract<ModuleGeometrySourceTarget, { kind: "geometryValueForBinder" }> | null = mapped.rangeSource ? null : {
      kind: "geometryValueForBinder",
      binderId: mapped.binderId,
      statementId: value.statementId,
      statementIndex: value.statementIndex,
      name: mapped.binder,
      sourceElementType: mapped.sourceElementType
    };
    const previousBinder: Extract<ModuleGeometrySourceTarget, { kind: "geometryValueForBinder" }> | null = activeGeometryValueBinder;
    activeGeometryValueBinder = binder;
    const previousRangeBinder: string | null = activeRangeGeometryBinderName;
    activeRangeGeometryBinderName = mapped.rangeSource ? mapped.binder : null;
    try {
      const body = parseGeometryValueExpression({
        statementIndex: value.statementIndex,
        ownerIndex: null,
        source: bodySource,
        node: parsedBody.ast,
        expectedInterfaceType: mapped.resultElementType,
        analyzeScalar: (raw, span, expectedType) => analyzeExpression(
          value.statementIndex,
          null,
          raw,
          span,
          expectedType,
          scalarResolver,
          undefined,
          (reference) => resolveGeometryProperty(value.statementIndex, null, reference),
          (reference) => resolveGeometry(value.statementIndex, null, reference.name, reference.span, reference.expectedGeometryType, {
            expectedInterfaceType: reference.expectedGeometryType, scalarMatchBinders: reference.scalarMatchBinders,
            role: reference.expectedGeometryType === "point" ? "pointReference" : "lineReference"
          })
        ),
        resolveReference: (raw, span) => resolveGeometry(
          value.statementIndex,
          null,
          raw,
          span,
          mapped.resultElementType === "point" ? "point" : "line",
          {
            expectedInterfaceType: mapped.resultElementType,
            role: mapped.resultElementType === "point" ? "pointReference" : "lineReference"
          }
        ),
        parseConstruction: (raw, span, expectedInterfaceType) => parseGeometryValueConstruction(
          value.statementIndex,
          null,
          raw,
          span,
          expectedInterfaceType,
          {
            scalarResolver,
            geometryPropertyResolver: (reference) => resolveGeometryProperty(value.statementIndex, null, reference)
          }
        ),
        addDiagnostic: (diagnostic) => addLocal(value.statementIndex, diagnostic)
      });
      if (body) mapped.body = body;
    } finally {
      activeGeometryValueBinder = previousBinder;
      activeRangeGeometryBinderName = previousRangeBinder;
    }
  }
  }

  const localScalarsByDefinition = new Map<number, ModuleDefinitionSemantic["localScalars"]>();
  const mappedScalarCollectionBodiesByDefinition = new Map<number, ModuleDefinitionSemantic["mappedScalarCollectionBodies"]>();
  const mappedRecordCollectionBodiesByDefinition = new Map<number, ModuleDefinitionSemantic["mappedRecordCollectionBodies"]>();
  const mappedGeometryCollectionBodiesByDefinition = new Map<number, ModuleDefinitionSemantic["mappedGeometryCollectionBodies"]>();
  const localGeometryValuesByDefinition = new Map<number, ModuleGeometryValueSemantic[]>();
  const immutableCarriesByDefinition = new Map<number, ModuleDefinitionSemantic["immutableCarries"]>();
  const scalarCollectionCarriesByDefinition = new Map<number,NonNullable<ModuleDefinitionSemantic["scalarCollectionCarries"]>>();
  const bodyStatementsByDefinition = new Map<number, ModuleDefinitionSemantic["bodyStatements"]>();
  const recordValuesByDefinition = new Map<number, ModuleDefinitionSemantic["recordValues"]>();
  const exportsByDefinition = new Map<number, ResolvedModuleExport[]>();
  for (const definition of definitionStates) {
    const body = analyzeModuleBody({
      definition,
      statements,
      stableStatementIdByIndex,
      input,
      addLocal,
      analyzeExpression,
      resolveGeometry,
      resolveGeometryConstruction: parseGeometryValueConstruction,
      resolveConstGeometryFrom,
      parseGeometryValueExpression,
      resolveBodyScalar: (statementIndex, reference) => resolveBodyScalar(statementIndex, definition.statementIndex, reference),
      resolveBodyBareScalar: (statementIndex, reference) => resolveBodyBareScalar(statementIndex, definition.statementIndex, reference),
      resolveBodyGeometryProperty: (statementIndex, reference) => resolveGeometryProperty(statementIndex, definition.statementIndex, reference),
      resolveBodyGeometryBuiltin: (statementIndex, reference) => resolveGeometry(
        statementIndex,
        definition.statementIndex,
        reference.name,
        reference.span,
        reference.expectedGeometryType,
        {
          expectedInterfaceType: reference.expectedGeometryType, scalarMatchBinders: reference.scalarMatchBinders,
          role: reference.expectedGeometryType === "point" ? "pointReference" : "lineReference"
        }
      ),
      registerGeometryValue: (value) => geometryValuesByStatementIndex.set(value.statementIndex, value)
    });
    localScalarsByDefinition.set(definition.statementIndex, body.localScalars);
    immutableCarriesByDefinition.set(definition.statementIndex, body.immutableCarries);
    const analyzeModuleCollectionControlFlow = (
      statementIndex: number,
      source: string,
      value: DslArraySemanticValue<GenericArraySourceTarget> | GeometryArraySemanticValue<GeometryArraySourceTarget>,
      expressionOwnerStatementId?:StatementIdentity
    ) => analyzeCollectionControlFlow(
      statementIndex,
      definition.statementIndex,
      source,
      value,
      (raw, span, expectedType, localBindings) => analyzeExpression(
        statementIndex,
        definition.statementIndex,
        raw,
        span,
        expectedType,
        (reference) => collectionControlFlowBindingFor(statementIndex, localBindings, reference,expressionOwnerStatementId) ??
          resolveBodyScalar(statementIndex, definition.statementIndex, reference),
        undefined,
        (reference) => resolveGeometryProperty(statementIndex, definition.statementIndex, reference),
        (reference) => resolveGeometry(statementIndex, definition.statementIndex, reference.name, reference.span, reference.expectedGeometryType, {
          expectedInterfaceType: reference.expectedGeometryType, scalarMatchBinders: reference.scalarMatchBinders,
          role: reference.expectedGeometryType === "point" ? "pointReference" : "lineReference"
        }),
        undefined
      ),
      (diagnostic) => addLocal(statementIndex, diagnostic)
    );
    // Resolve scalar collection carry operands in the defining document,
    // including saved Modules. The Module body scalar analyzer is the sole
    // type authority for literal members (including iteration bindings).
    const collectionCarries:NonNullable<ModuleDefinitionSemantic["scalarCollectionCarries"]>[number][]=[];
    const carryCollectionAnalysis=sourceNamespace.geometryArraySemanticAnalysis;
    const analyzedCarryValues=new Set<DslArraySemanticValue<GenericArraySourceTarget>>();
    for(const statementIndex of definition.bodyStatementIndexes){
      const owner=statements[statementIndex],ownerStatementId=stableStatementIdByIndex.get(statementIndex);
      if(!ownerStatementId||owner?.kind!=="element"||owner.type!=="forGroup")continue;
      for(const [ordinal,clause] of (owner.forCarries??[]).entries()){
        const declaredType=clause.valueType;
        if(!isDslArrayValueType(declaredType)||!scalarTypeOfDslValueType(declaredType.elementType))continue;
        const nextIndexes=definition.bodyStatementIndexes.filter(index=>{
          const next=statements[index];
          return next?.kind==="next"&&next.enclosing?.statementIndex===statementIndex&&next.name===clause.name;
        });
        if(nextIndexes.length!==1)continue;
        const nextIndex=nextIndexes[0]!;
        const next=statements[nextIndex];
        if(nextIndex===undefined||next?.kind!=="next")continue;
        const bindingId=bindingIdForStableStatementId(sourceCarryStatementIdFor(ownerStatementId,ordinal));
        const collectionValueId=immutableCarryCollectionValueId(bindingId),initializerValueId=collectionValueId+":initializer",nextValueId=collectionValueId+":next";
        const resolve=(index:number,valueId:string,raw:string,span:DslSpan):GenericArrayValueSemantic|null=>{
          const source=" ".repeat(span.start)+raw;
          // Local compilation may already own this exact operand for source
          // navigation. Share that semantic value instead of reanalyzing it.
          const existing=additionalCollectionControlsById.get(valueId);
          let value=existing?.statementIndex===index&&existing.ownerModuleDefinitionStatementIndex===definition.statementIndex&&existing.source===source?existing.value:undefined;
          if(!value){
            const parsed=parseGeometryArrayExpression(raw,undefined,input.stagedRootScalarReferenceRoles);
            if(!parsed.expression||parsed.diagnostics.length)return null;
            const result=carryCollectionAnalysis?.resolveGenericArrayExpressionAt({statementIndex:index,statementId:valueId,expectedValueType:declaredType,expression:parsed.expression,expressionOffset:span.start,deferScalarMemberTypes:true});
            if(!result?.value||result.diagnostics.length)return null;
            value=result.value;
          }
          analyzeModuleCollectionControlFlow(index,source,value,valueId);
          analyzedCarryValues.add(value);
          return {statementId:valueId,statementIndex:index,name:clause.name,valueType:value.valueType,declaredValueType:declaredType,ownerModuleDefinitionStatementIndex:definition.statementIndex,exported:false,value};
        };
        const initializer=resolve(statementIndex,initializerValueId,clause.initializer,clause.initializerSpan);
        const following=resolve(nextIndex,nextValueId,next.expression,next.expressionSpan);
        if(initializer&&following)collectionCarries.push({bindingId,ownerStatementId,ownerStatementIndex:statementIndex,carryName:clause.name,declaredType,nextSourceOrder:nextIndex,collectionValueId,initializerValueId,nextValueId,initializer,next:following});
      }
    }
    scalarCollectionCarriesByDefinition.set(definition.statementIndex,collectionCarries);
    const moduleCollectionAnalysisForControlFlow = sourceNamespace.geometryArraySemanticAnalysis;
    for (const collectionValue of [
      ...(moduleCollectionAnalysisForControlFlow?.genericValues ?? []),
      ...(moduleCollectionAnalysisForControlFlow?.values ?? [])
    ]) {
      if (collectionValue.ownerModuleDefinitionStatementIndex !== definition.statementIndex || !collectionValue.value) continue;
      const statement = statements[collectionValue.statementIndex];
      const carrySource = "carrySource" in collectionValue ? collectionValue.carrySource : undefined;
      const initializerSpan = carrySource?.span ?? (statement?.kind === "typedDeclaration" ? statement.payloadSpans.initializer : undefined);
      const raw = carrySource?.raw ?? (statement?.kind === "typedDeclaration" ? statement.initializer : undefined);
      if (!initializerSpan || raw === undefined) continue;
      const source = `${" ".repeat(initializerSpan.start)}${raw}`;
      if (carrySource) geometryCarryControlSources.add(collectionValue.statementId);
      analyzeModuleCollectionControlFlow(collectionValue.statementIndex, source, collectionValue.value, carrySource ? collectionValue.statementId : undefined);
    }
    for (const value of input.additionalCollectionControlFlowValues ?? []) {
      if (value.ownerModuleDefinitionStatementIndex !== definition.statementIndex || analyzedCarryValues.has(value.value) || geometryCarryControlSources.has(value.valueId)) continue;
      analyzeModuleCollectionControlFlow(value.statementIndex, value.source, value.value);
    }
    const mappedScalarCollectionBodies: ModuleDefinitionSemantic["mappedScalarCollectionBodies"][number][] = [];
    const mappedRecordCollectionBodies: NonNullable<ModuleDefinitionSemantic["mappedRecordCollectionBodies"]>[number][] = [];
    const genericCollectionAnalysis = sourceNamespace.geometryArraySemanticAnalysis;
    for (const value of genericCollectionAnalysis?.genericValues ?? []) {
      if (value.ownerModuleDefinitionStatementIndex !== definition.statementIndex) continue;
      const statement = statements[value.statementIndex];
      if (statement?.kind !== "typedDeclaration") continue;
      const initializerSpan = statement.payloadSpans.initializer;
      if (!initializerSpan) continue;
      for (const mapped of collectionMappedValuesOf(value.value)) {
        if (mapped.sourceElementType.kind === "record" || mapped.resultElementType.kind === "record") continue;
        const sourceElementType = scalarTypeOfDslValueType(mapped.sourceElementType);
        const resultElementType = scalarTypeOfDslValueType(mapped.resultElementType);
        if (!sourceElementType || !resultElementType) continue;
        const rangeBounds = mapped.rangeSource
          ? analyzeValueForRangeBounds(value.statementIndex, definition.statementIndex, mapped.rangeSource)
          : null;
        if (mapped.rangeSource && !rangeBounds) continue;
        const bodyRaw = statement.initializer.slice(mapped.bodySpan.start - initializerSpan.start, mapped.bodySpan.end - initializerSpan.start);
        const semantic = analyzeExpression(
        value.statementIndex,
        definition.statementIndex,
        bodyRaw,
        mapped.bodySpan,
        resultElementType,
        (reference) => {
          const path = parseDslReferenceToken(reference.name);
          if (path.segments.length === 1 && !path.absolute && path.segments[0] === mapped.binder) {
            return {
              target: {
                kind: "valueForBinder" as const,
                binderId: mapped.binderId,
                statementId: value.statementId,
                statementIndex: value.statementIndex,
                name: mapped.binder,
                sourceElementType
              },
              type: sourceElementType,
              resolution: "resolved" as const
            };
          }
          return resolveBodyScalar(value.statementIndex, definition.statementIndex, reference);
        },
        undefined,
        (reference) => resolveGeometryProperty(value.statementIndex, definition.statementIndex, reference),
        (reference) => resolveGeometry(
          value.statementIndex,
          definition.statementIndex,
          reference.name,
          reference.span,
          reference.expectedGeometryType,
          {
            expectedInterfaceType: reference.expectedGeometryType, scalarMatchBinders: reference.scalarMatchBinders,
            role: reference.expectedGeometryType === "point" ? "pointReference" : "lineReference"
          }
        ),
        undefined
      );
        if (semantic?.type) {
          mappedScalarCollectionBodies.push({
            statementId: value.statementId,
            statementIndex: value.statementIndex,
            binderId: mapped.binderId,
            sourceElementType: mapped.sourceElementType,
            resultElementType: mapped.resultElementType,
            ...(rangeBounds ? { rangeBounds } : {}),
            body: semantic
          });
        }
      }
      for (const mapped of collectionMappedValuesOf(value.value)) {
        const body = moduleRecordCollectionBodyFor({
          value,
          mapped,
          statement,
          ownerIndex: definition.statementIndex
        });
        if (body) mappedRecordCollectionBodies.push(body);
      }
    }
    mappedScalarCollectionBodiesByDefinition.set(definition.statementIndex, mappedScalarCollectionBodies);
    // Keep the record map body alongside the scalar map body so the runtime
    // can materialize both through the same Module instance context.
    mappedRecordCollectionBodiesByDefinition.set(definition.statementIndex, mappedRecordCollectionBodies);
    const mappedGeometryCollectionBodies: NonNullable<ModuleDefinitionSemantic["mappedGeometryCollectionBodies"]>[number][] = [];
    const geometryCollectionAnalysis = sourceNamespace.geometryArraySemanticAnalysis;
    for (const value of geometryCollectionAnalysis?.values ?? []) {
      if (value.ownerModuleDefinitionStatementIndex !== definition.statementIndex) continue;
      const statement = statements[value.statementIndex];
      if (statement?.kind !== "typedDeclaration") continue;
      const initializerSpan = statement.payloadSpans.initializer;
      if (!initializerSpan) continue;
      for (const mapped of collectionMappedValuesOf(value.value)) {
        if (mapped.rangeSource) {
          const bounds = analyzeValueForRangeBounds(value.statementIndex, definition.statementIndex, mapped.rangeSource, collectionMapLexicalBindings.get(mapped));
          if (!bounds) continue;
          mapped.rangeBounds = bounds;
        }
        const scalarResolver = geometryMapScalarResolver(mapped, value.statementId, value.statementIndex, definition.statementIndex);
        const bodyRaw = statement.initializer.slice(mapped.bodySpan.start - initializerSpan.start, mapped.bodySpan.end - initializerSpan.start);
        const bodySource = `${" ".repeat(mapped.bodySpan.start)}${bodyRaw}`;
        const parsedBody = parseScalarExpression(bodySource, mapped.bodySpan, { allowOpaqueNamedCalls: true, rolePostfix: input.stagedRootScalarReferenceRoles });
        for (const parserDiagnostic of parsedBody.diagnostics) addLocal(value.statementIndex, issue(parserDiagnostic.code, parserDiagnostic.span, parserDiagnostic.message));
        if (!parsedBody.ast) continue;
        const binder: Extract<ModuleGeometrySourceTarget, { kind: "geometryValueForBinder" }> | null = mapped.rangeSource ? null : {
          kind: "geometryValueForBinder",
          binderId: mapped.binderId,
          statementId: value.statementId,
          statementIndex: value.statementIndex,
          name: mapped.binder,
          sourceElementType: mapped.sourceElementType
        };
        const previousBinder: Extract<ModuleGeometrySourceTarget, { kind: "geometryValueForBinder" }> | null = activeGeometryValueBinder;
        activeGeometryValueBinder = binder;
        const previousRangeBinder: string | null = activeRangeGeometryBinderName;
        activeRangeGeometryBinderName = mapped.rangeSource ? mapped.binder : null;
        try {
          const body = parseGeometryValueExpression({
            statementIndex: value.statementIndex,
            ownerIndex: definition.statementIndex,
            source: bodySource,
            node: parsedBody.ast,
            expectedInterfaceType: mapped.resultElementType,
            analyzeScalar: (raw, span, expectedType) => analyzeExpression(
              value.statementIndex,
              definition.statementIndex,
              raw,
              span,
              expectedType,
              scalarResolver,
              undefined,
              (reference) => resolveGeometryProperty(value.statementIndex, definition.statementIndex, reference),
              (reference) => resolveGeometry(value.statementIndex, definition.statementIndex, reference.name, reference.span, reference.expectedGeometryType, {
                expectedInterfaceType: reference.expectedGeometryType, scalarMatchBinders: reference.scalarMatchBinders,
                role: reference.expectedGeometryType === "point" ? "pointReference" : "lineReference"
              })
            ),
            resolveReference: (raw, span) => resolveGeometry(
              value.statementIndex,
              definition.statementIndex,
              raw,
              span,
              mapped.resultElementType === "point" ? "point" : "line",
              {
                expectedInterfaceType: mapped.resultElementType,
                role: mapped.resultElementType === "point" ? "pointReference" : "lineReference"
              }
            ),
            parseConstruction: (raw, span, expectedInterfaceType) => parseGeometryValueConstruction(
              value.statementIndex,
              definition.statementIndex,
              raw,
              span,
              expectedInterfaceType,
              {
                scalarResolver,
                geometryPropertyResolver: (reference) => resolveGeometryProperty(value.statementIndex, definition.statementIndex, reference)
              }
            ),
            addDiagnostic: (diagnostic) => addLocal(value.statementIndex, diagnostic)
          });
          if (body) {
            mapped.body = body;
            mappedGeometryCollectionBodies.push({
              statementId: value.statementId,
              statementIndex: value.statementIndex,
              binderId: mapped.binderId,
              sourceElementType: mapped.sourceElementType,
              ...(mapped.rangeSource && mapped.rangeBounds ? { rangeBounds: mapped.rangeBounds } : {}),
              resultElementType: mapped.resultElementType,
              body
            });
          }
        } finally {
          activeGeometryValueBinder = previousBinder;
          activeRangeGeometryBinderName = previousRangeBinder;
        }
      }
    }
    mappedGeometryCollectionBodiesByDefinition.set(definition.statementIndex, mappedGeometryCollectionBodies);
    localGeometryValuesByDefinition.set(definition.statementIndex, body.localGeometryValues);
    bodyStatementsByDefinition.set(definition.statementIndex, body.bodyStatements);
    const definitionRecordValues: ModuleRecordValueSemantic[] = [...(recordAnalysis?.valuesByStatementId.values() ?? [])]
      .filter((value) => moduleOwnerIndexOf(statements, value.statementIndex) === definition.statementIndex)
      .sort((left, right) => left.statementIndex - right.statementIndex)
      .map((value) => {
        const statement = statements[value.statementIndex];
        const initializerSpan = statement?.kind === "typedDeclaration" ? statement.payloadSpans.initializer : undefined;
        const recordSource = initializerSpan
          ? input.logicalTextByStatementIndex?.get(value.statementIndex) ?? `${" ".repeat(initializerSpan.start)}${statement?.kind === "typedDeclaration" ? statement.initializer : ""}`
          : "";
      const valueExpression = value.valueExpression
          ? moduleRecordValueExpressionFor({
              statementIndex: value.statementIndex,
              ownerIndex: definition.statementIndex,
              source: recordSource,
              expression: value.valueExpression,
              expectedTypeIdentity: value.typeIdentity,
              expectedOptionalResult: isDslOptionalValueType(value.declaredValueType),
              localBindings:inlineRecordCollectionBindings.get(value.statementId)
            })
          : value.constructor
            ? (() => {
                const reference = recordReferenceSemantic(value.statementIndex, definition.statementIndex, statement?.kind === "typedDeclaration" ? statement.initializer : "", initializerSpan ?? statement?.keywordSpan ?? { start: 0, end: 0 }, value.typeIdentity);
                return reference.constructor
                  ? { kind: "constructor" as const, span: initializerSpan ?? statement?.keywordSpan ?? { start: 0, end: 0 }, constructor: reference.constructor }
                  : null;
              })()
            : null;
        const target = value.typeIdentity
          ? valueExpression
            ? {
                kind: "recordValue" as const,
                statementId: value.statementId,
                statementIndex: value.statementIndex,
                typeIdentity: value.typeIdentity,
                ...((valueExpression.kind === "coalesce" || valueExpression.kind === "match" && valueExpression.optionalRecordMatch) ? { valueExpressionKind: valueExpression.kind } : {})
              }
            : value.constructor
            ? {
                kind: "recordValue" as const,
                statementId: value.statementId,
                statementIndex: value.statementIndex,
                typeIdentity: value.typeIdentity,
              }
            : value.reference
              ? (() => {
                  return recordReferenceSemantic(value.statementIndex, definition.statementIndex,
                    value.reference.name, value.reference.span, value.typeIdentity,
                    isDslOptionalValueType(value.declaredValueType)).target;
                })()
              : null
          : null;
        const fields = valueExpression?.kind==="constructor" ? valueExpression.constructor.fields : value.constructor
          ? analyzeRecordConstructorFields(
              value.statementIndex,
              definition.statementIndex,
              value.constructor.fields
            )
          : [];
        const recordDefinition = recordDefinitionFor(value.typeIdentity);
        const fieldExpressions = valueExpression && recordDefinition
          ? recordValueFieldExpressionsFor(valueExpression, recordDefinition)
          : value.constructor
            ? fields.map((field) => ({
                field: field.field,
                expression: field.expression,
                valueExpression: field.valueExpression ?? null
              }))
            : [];
        const result: ModuleRecordValueSemantic = {
          value, collectionCapturedBindingIds:inlineRecordCollectionBindings.get(value.statementId)?.flatMap(binding=>binding.bindingId&&binding.type?[binding.bindingId]:[]),
          target,
          fields,
          valueExpression,
          fieldExpressions,
          declaredValueType: value.declaredValueType
        };
        return result;
      });
    recordValuesByDefinition.set(definition.statementIndex, definitionRecordValues);
    const collectionAnalysis = sourceNamespace.geometryArraySemanticAnalysis;
    const definitionCollections = collectionAnalysis
      ? [
          ...collectionAnalysis.genericValues,
          ...collectionAnalysis.values.map((value) => ({
            ...value,
            valueType: { kind: "array" as const, elementType: { kind: value.type.elementType as "point" | "line" | "path" } }
          }))
        ].filter((value) => value.ownerModuleDefinitionStatementIndex === definition.statementIndex)
      : [];
    const table = boundExportTableFor(definition.statementIndex);
    if (table) {
      const explicitExports: ResolvedModuleExport[] = [];
      const conditionalValues: ModuleGeometryValueSemantic[] = [];
      let conditionalTableValid = true;
      const geometryById = new Map(body.localGeometryValues.map(value => [value.statementId, value]));
      // A record collection and its synthetic literal member records share
      // the declaration's statement index. Only the exact authored target ID
      // can choose the exported carrier.
      const recordById = new Map(definitionRecordValues.map(value => [value.value.statementId, value]));
      const collectionById = new Map(definitionCollections.map(value => [value.statementId, value]));
      for (const slot of table.slots) {
        if (slot.geometryOperand||slot.directParameter) continue;
        const index = slot.targetStatementIndex;
        const statement = statements[index];
        const carrier = { name: slot.name, ownerModuleDefinitionStatementId: definition.statementId,
          exportedStatementId: slot.targetStatementId, exportedStatementIndex: index, sourceOrder: index, sourceSlot: slot };
        if (slot.conditionalPoint) {
          const guard = body.bodyStatements.find(candidate =>
            candidate.statementId === slot.conditionalPoint?.guardStatementId &&
            candidate.statementIndex === slot.conditionalPoint.guardStatementIndex);
          const condition = guard?.scalarExpressions.find(site => site.parameterKey === "condition")?.expression;
          // A well-formed lexical receipt alone cannot publish an unevaluable
          // guard. Leave the table unpublishable rather than inventing absence.
          if (condition?.type?.kind !== "boolean" || statement?.kind !== "element" || statement.category !== "point") {
            reportExportFailure(slot.blockStatementIndex, slot, "ineligible");
            conditionalTableValid = false;
            break;
          }
          const descriptor = conditionalPointDescriptor(definition, slot);
          const target: ModuleGeometrySourceTarget = {
            kind: "sourceGeometry", statementId: slot.targetStatementId, statementIndex: index,
            category: "point", geometryKind: "point", interfaceType: "point"
          };
          const reference: ModuleGeometryReferenceSemantic = {
            source: slot.targetSegments.map(segment => segment.name).join("::"), span: slot.targetSpan,
            expectedGeometryKind: "point", role: "pointReference", target, coordinate: null,
            resolution: "resolved", valueType: { kind: "point" }
          };
          // Existing immutable geometry-value lowering owns the typed control
          // flow and its per-instance capture. No new authored/drawable point.
          conditionalValues.push({
            statementId: descriptor.exportedStatementId, statementIndex: slot.blockStatementIndex,
            name: slot.name, declaredInterfaceType: "point", declaredValueType: conditionalPointType,
            conditionalExportGuard: slot.conditionalPoint,
            ownerModuleDefinitionStatementId: definition.statementId, ownerModuleDefinitionStatementIndex: definition.statementIndex,
            exported: true, initializer: null, construction: null, backingTarget: null,
            valueExpression: {
              kind: "if", span: slot.targetSpan, condition,
              thenBranch: { kind: "reference", span: slot.targetSpan, reference },
              elseBranch: { kind: "none", span: slot.targetSpan, valueType: conditionalPointType },
              valueType: conditionalPointType
            }
          });
          explicitExports.push(descriptor);
          continue;
        }
        if (statement?.kind === "element" && isGeometryDeclarationCategory(statement.category)) {
          explicitExports.push({ ...carrier, kind: "geometry", category: statement.category,
            interfaceType: moduleGeometryInterfaceTypeOfElement(statement) ?? (statement.category === "point" ? "point" : "path") });
          continue;
        }
        if (statement?.kind !== "typedDeclaration") continue;
        const geometry = geometryById.get(slot.targetStatementId);
        if (geometry && (geometry.initializer || geometry.construction || geometry.valueExpression)) {
          explicitExports.push({ ...carrier, kind: "geometry", category: null, interfaceType: geometry.declaredInterfaceType,
            ...(isDslOptionalValueType(geometry.declaredValueType) ? {declaredValueType:geometry.declaredValueType} : {}),
            backingTarget: { kind: "geometryValue", statementId: geometry.statementId, statementIndex: index,
              declaredInterfaceType: geometry.declaredInterfaceType, backingTarget: geometry.backingTarget,
              ownerModuleDefinitionStatementId: definition.statementId, ownerModuleDefinitionStatementIndex: definition.statementIndex } });
          continue;
        }
        const record = recordById.get(slot.targetStatementId);
        const recordDefinition = record?.value.typeIdentity && recordDefinitionFor(record.value.typeIdentity);
        if (record?.value.typeIdentity && record.target && recordDefinition) {
          explicitExports.push({ ...carrier, kind: "record", valueType: record.value.declaredValueType,
            typeIdentity: record.value.typeIdentity, definition: recordDefinition, backingTarget: record.target });
          continue;
        }
        const collection = collectionById.get(slot.targetStatementId);
        if (collection) {
          explicitExports.push({ ...carrier, kind: "collection", valueType: collection.valueType,
            ...(isDslOptionalValueType(statement.valueType) ? { declaredValueType: statement.valueType } : {}) });
          continue;
        }
        const declaredType = scalarTypeOfDslValueType(dslRequiredValueTypeOf(statement.valueType));
        if (declaredType && scalarExpressionTypeOfDslValueType(statement.valueType)) {
          explicitExports.push({ ...carrier, kind: "scalar", declaredType, bindingKind: statement.bindingKind });
        } else {
          addLocal(slot.blockStatementIndex, issue("module-export-reference-ineligible", slot.targetSpan,
            "この宣言の値は Module から公開できません。"));
        }
      }
      if (conditionalTableValid) {
        body.localGeometryValues.push(...conditionalValues);
        explicitExports.push(...table.operands);
        exportsByDefinition.set(definition.statementIndex, explicitExports);
      } else {
        boundExportTables.set(definition.statementIndex, { slots: [], operands: [] });
        exportsByDefinition.set(definition.statementIndex, []);
      }
    } else {
      exportsByDefinition.set(definition.statementIndex, []);
    }
  }

  instances.length = 0;
  analyzeInstances();

  const semanticDefinitions: ModuleDefinitionSemantic[] = definitionStates.map((definition) => ({
    statementId: definition.statementId,
    statementIndex: definition.statementIndex,
    name: definition.statement.name,
    ...(input.documentId ? {
      documentId: input.documentId,
      identity: qualifySemanticIdentity(input.documentId, definition.statementId),
      ...(input.source ? { declaration: statementLocationFor(input.source, definition.statement) } : {})
    } : {}),
    declarationScopeId: definition.declarationScopeId,
    bodyScopeId: definition.bodyScopeId,
    scopeId: definition.declarationScopeId,
    parameters: definition.parameters,
    localScalars: localScalarsByDefinition.get(definition.statementIndex) ?? [],
    numericConstructionInputs: [...(numericInputSlotsByDefinition.get(definition.statementIndex)?.values() ?? [])].flatMap((slot) => {
      const author = bodyStatementsByDefinition.get(definition.statementIndex)?.find(body => body.statementId === slot.ownerStatementId);
      const constant=statements[slot.statementIndex]?.kind==="typedDeclaration"&&
        authoredConstructionInputInterface(statements[slot.statementIndex]);
      const matches=author?.scalarExpressions.filter(site=>
        (site.parameterKey===slot.parameterKey||constant&&site.parameterKey?.startsWith("construction:"))&&
        site.span.start===slot.authoredSpan.start&&site.span.end===slot.authoredSpan.end&&site.expression.type?.kind==="number")??[];
      if(matches.length!==1)return [];
      const argument=matches[0]!;
      return [{
        statementId: slot.statementId,
        statementIndex: slot.statementIndex,
        ownerStatementId: slot.ownerStatementId,
        parameterKey: slot.parameterKey,
        generated: isMaterializedForGroupTemplate(statements, slot.statementIndex),
        name: slot.statementId,
        type: { kind: "number" as const },
        bindingKind: "const" as const,
        initializer: argument.expression
      }];
    }),
    mappedScalarCollectionBodies: mappedScalarCollectionBodiesByDefinition.get(definition.statementIndex) ?? [],
    mappedRecordCollectionBodies: mappedRecordCollectionBodiesByDefinition.get(definition.statementIndex) ?? [],
    mappedGeometryCollectionBodies: mappedGeometryCollectionBodiesByDefinition.get(definition.statementIndex) ?? [],
    localGeometryValues: [
      ...(localGeometryValuesByDefinition.get(definition.statementIndex) ?? []),
      ...[...inlineGeometryOperandValues.values()].filter(value => value.ownerModuleDefinitionStatementIndex === definition.statementIndex)
    ],
    immutableCarries: immutableCarriesByDefinition.get(definition.statementIndex) ?? [],
    scalarCollectionCarries: scalarCollectionCarriesByDefinition.get(definition.statementIndex) ?? [],
    recordValues: recordValuesByDefinition.get(definition.statementIndex) ?? [],
    bodyStatements: bodyStatementsByDefinition.get(definition.statementIndex) ?? [],
    exports: exportsByDefinition.get(definition.statementIndex) ?? [],
    ...(boundExportTables.has(definition.statementIndex)
      ? { sourceExportEntries: boundExportTables.get(definition.statementIndex)!.slots } : {}),
    bodyStatementIds: definition.bodyStatementIndexes.flatMap((index) => {
      if (statements[index]?.kind === "moduleExportBlock") return [];
      const statementId = stableStatementIdByIndex.get(index);
      return statementId ? [statementId] : [];
    })
  }));

  const callEdges = moduleCallEdges(instances);
  const recursionCycles = moduleRecursionCycles(semanticDefinitions, callEdges);
  const recursionInstancesByStatementId = new Map(instances.map((instance) => [instance.statementId, instance] as const));
  for (const instance of instances) {
    const cycle = recursionCycles.get(instance.statementId);
    if (!cycle) continue;
    const statement = statements[instance.statementIndex];
    if (statement.kind !== "moduleInstance") continue;
    const relatedSources: DiagnosticRelatedSource[] = [];
    for (const edge of cycle) {
      if (edge.instanceStatementId === instance.statementId) continue;
      const relatedInstance = recursionInstancesByStatementId.get(edge.instanceStatementId);
      if (!relatedInstance) continue;
      const relatedStatement = statements[relatedInstance.statementIndex];
      if (relatedStatement.kind !== "moduleInstance") continue;
      relatedSources.push({
        statementIndex: relatedInstance.statementIndex,
        span: relatedStatement.moduleNameSpan ?? relatedStatement.keywordSpan,
        message: "module recursion cycle に含まれる呼び出しです。",
        presentation: { key: "diagnostic.related.module-recursion" }
      });
    }
    addLocal(
      instance.statementIndex,
      issue(
        "module-recursion",
        statement.moduleNameSpan ?? statement.keywordSpan,
        `module recursion は許可されていません:「${statement.moduleName}」。`,
        {
          relatedSources,
          presentation: { key: "diagnostic.module-recursion", parameters: { name: statement.moduleName } }
        }
      )
    );
  }

  // Validate an authored default even when no constructor selects it.
  // The cached value is semantic only; selected constructors materialize it.
  for (const definition of recordAnalysis?.definitionsByStatementIndex.values() ?? []) {
    for (const field of definition.fields) {
      if (!field.defaultInitializer) continue;
      recordDefaultFor({ recordStatementId: definition.statementId,
        fieldIndex: field.fieldIndex, statementIndex: definition.statementIndex });
    }
  }

  for (const [statementIndex, local] of localDiagnosticsByStatement) {
    for (const diagnostic of local) {
      const statement = statements[statementIndex];
      const relatedInformation = (diagnostic.relatedSources ?? []).flatMap((related): DslDiagnosticRelatedInformation[] => {
        const relatedStatement = statements[related.statementIndex];
        if (!relatedStatement) return [];
        const physicalSpan = sourceSpanFor(spans, relatedStatement, related.span);
        return physicalSpan ? [{
          message: related.message,
          physicalSpan,
          ...(related.presentation ? { presentation: related.presentation } : {})
        }] : [];
      });
      const projected = toDiagnostic(spans, statement, diagnostic, relatedInformation);
      if (statement.kind === "element" && statement.extractPart) {
        const isolatedInputs = statement.extractPart.declaration === "transformCopy" ? ["source"] as const : ["left", "right"] as const;
        const boundary = isolatedInputs.find(key => {
          const bound = statement.payloadSpans[key];
          return bound && diagnostic.span.start >= bound.start && diagnostic.span.end <= bound.end;
        });
        if (boundary) projected.isolatedExtractPart = { sourceStatementId: statementIdAt(stableStatementIdByIndex, statementIndex), statementIndex, boundary,
          ...(input.documentId ? { sourceDocumentId: input.documentId } : {}) };
      }
      diagnostics.push(projected);
    }
  }
  const definitionsByStatementId = new Map(semanticDefinitions.map((definition) => [definition.statementId, definition] as const));
  const instancesByStatementId = new Map(instances.map((instance) => [instance.statementId, instance] as const));
  const geometryValues = [...geometryValuesByStatementIndex.values(), ...inlineGeometryOperandValues.values()].sort((left, right) => left.statementIndex - right.statementIndex);
  const geometryValuesByStatementId = new Map(geometryValues.map((value) => [value.statementId, value] as const));
  const result: ModuleSemanticAnalysis = {
    ...(input.stagedRootScalarReferenceRoles ? { stagedRootScalarReferenceRoles: true } : {}),
    ...(input.documentId ? { documentId: input.documentId } : {}),
    ...(input.source ? { source: input.source } : {}),
    definitions: semanticDefinitions,
    instances,
    definitionsByStatementId,
    instancesByStatementId,
    mappedRecordCollectionBodies: rootMappedRecordCollectionBodies,
    ...(rootMappedScalarCollectionBodies.size ? { rootMappedScalarCollectionBodies } : {}),
    ...(numericConstructionInputSites.length ? { numericConstructionInputSites } : {}),
    callEdges,
    rootScalarExpressionsByStatementId,
    rootNonDeclarationScalarExpressionsByStatementIndex,
    ...(rootCarryInitializerScalarExpressionsByStatementIndex.size?{rootCarryInitializerScalarExpressionsByStatementIndex}:{}),
    rootElementScalarExpressionsByStatementId,
    ...(rootScalarSourceReferenceDiagnostics.size?{rootScalarSourceReferenceDiagnostics}:{}),
    ...(rootScalarSourceCheckedDiagnostics.size?{rootScalarSourceCheckedDiagnostics}:{}),
    ...(stylePaintSites.length ? { stylePaintSites } : {}),
    ...(rootOptionalTextHolesByStatementId.size ? { rootOptionalTextHolesByStatementId } : {}),
    rootGeometryReferencesByStatementId,
    rootRecordValuesByStatementId,
    ...(authoredRecordImports.length ? { authoredRecordImports } : {}),
    ...(recordDefaults.size ? { recordDefaults } : {}),
    geometryValues,
    ...(geometryCarryOperandValues.length ? { geometryCarryOperandValues } : {}),
    geometryValuesByStatementId,
    geometryValuesByStatementIndex,
    ...(authoredGeometryConstructionByStatementId.size ? { authoredGeometryConstructionByStatementId } : {}),
    rootParentReferencesByStatementId,
    diagnostics
  };
  if (input.documentId) {
    return decorateDocumentQualifiedModuleSemantics(result, input.documentId);
  }
  return result;
};

export const analyzeModuleSemantic = analyzeModuleSemantics;

/** Adds document-qualified ownership to the central Module semantic result.
 * Same-document callers omit `documentId` and retain their established local
 * identity shape; graph-backed callers use this one decoration path for
 * parameters, body statements, exports, references, and instances. */
export const decorateDocumentQualifiedModuleSemantics = (
  analysis: ModuleSemanticAnalysis,
  documentId: import("../document/multiDocumentPrimitives").DocumentId
): ModuleSemanticAnalysis => {
  const identityFor = (statementId: StatementIdentity) => qualifySemanticIdentity(documentId, statementId);
  const mapTarget = (target: unknown): unknown => {
    if (!target || typeof target !== "object") return target;
    const value = target as Record<string, unknown>;
    const result = { ...value };
    if (typeof value.statementId === "string" && value.identity === undefined) {
      result.identity = identityFor(value.statementId);
    }
    if (value.kind === "parameter" && typeof value.definitionStatementId === "string" && value.definitionIdentity === undefined) {
      result.definitionIdentity = identityFor(value.definitionStatementId);
    }
    if (typeof value.instanceStatementId === "string" && value.instanceIdentity === undefined) {
      result.instanceIdentity = identityFor(value.instanceStatementId);
    }
    if (typeof value.exportedStatementId === "string" && value.exportedIdentity === undefined) {
      result.exportedIdentity = identityFor(value.exportedStatementId);
    }
    if (value.kind === "recordField") result.record = mapTarget(value.record);
    return result;
  };
  const mapExpression = (expression: ModuleScalarExpressionSemantic): ModuleScalarExpressionSemantic => ({
    ...expression,
    references: expression.references.map((reference) => ({ ...reference, target: mapTarget(reference.target) as ModuleSourceTarget | null })),
    geometryProperties: expression.geometryProperties.map((property) => ({ ...property, target: mapTarget(property.target) as ModuleGeometryPropertySourceTarget | null })),
    optionalMembers: expression.optionalMembers?.map((member) => ({
      ...member,
      target: mapTarget(member.target) as ModuleGeometryPropertySourceTarget | ModuleRecordFieldSourceTarget | null
    })),
    geometryBuiltinArguments: expression.geometryBuiltinArguments.map((argument) => ({
      ...argument,
      reference: mapGeometryReference(argument.reference)
    })),
  });
  const mapGeometryReference = (reference: ModuleGeometryReferenceSemantic): ModuleGeometryReferenceSemantic => ({
    ...reference,
    target: mapTarget(reference.target) as ModuleGeometrySourceTarget | null,
    ...(reference.rejectedTypeTarget ? {
      rejectedTypeTarget: mapTarget(reference.rejectedTypeTarget) as Extract<ModuleGeometrySourceTarget, { kind: "sourceGeometry" }>
    } : {}),
    coordinate: reference.coordinate
      ? {
          ...reference.coordinate,
          x: reference.coordinate.x ? mapExpression(reference.coordinate.x) : null,
          y: reference.coordinate.y ? mapExpression(reference.coordinate.y) : null
        }
      : null
  });
  const mapGeometryConstruction = (construction: ModuleGeometryConstructionSemantic): ModuleGeometryConstructionSemantic => {
    const visit = (value: unknown): unknown => {
      if (value === null || typeof value !== "object") return value;
      if (Array.isArray(value)) return value.map(visit);
      if ("expectedGeometryKind" in value && "resolution" in value && "span" in value) {
        return mapGeometryReference(value as ModuleGeometryReferenceSemantic);
      }
      if ("ast" in value && "type" in value) return mapExpression(value as ModuleScalarExpressionSemantic);
      return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, visit(child)]));
    };
    return visit(construction) as ModuleGeometryConstructionSemantic;
  };
  const mapGeometryValueExpression = (expression: import("./moduleSemanticTypes").ModuleGeometryValueExpressionSemantic): import("./moduleSemanticTypes").ModuleGeometryValueExpressionSemantic => {
    if (expression.kind === "reference") return { ...expression, reference: mapGeometryReference(expression.reference) };
    if (expression.kind === "construction") return { ...expression, construction: mapGeometryConstruction(expression.construction) };
    if (expression.kind === "none") return expression;
    if (expression.kind === "coalesce") return { ...expression, left: mapGeometryValueExpression(expression.left), right: mapGeometryValueExpression(expression.right) };
    if (expression.kind === "if") {
      return {
        ...expression,
        condition: expression.condition ? mapExpression(expression.condition) : null,
        thenBranch: expression.thenBranch ? mapGeometryValueExpression(expression.thenBranch) : null,
        elseBranch: expression.elseBranch ? mapGeometryValueExpression(expression.elseBranch) : null
      };
    }
    return {
      ...expression,
      scrutinee: expression.scrutinee ? mapExpression(expression.scrutinee) : null,
      ...(expression.geometryScrutinee ? { geometryScrutinee: mapGeometryReference(expression.geometryScrutinee) } : {}),
      arms: expression.arms.map((arm) => ({ ...arm, expression: arm.expression ? mapGeometryValueExpression(arm.expression) : null }))
    };
  };
  const mapRecordReference = (reference: ModuleRecordReferenceSemantic): ModuleRecordReferenceSemantic => ({
    ...reference,
    target: mapTarget(reference.target) as ModuleRecordSourceTarget | null,
    constructor: reference.constructor
      ? {
          ...reference.constructor,
          fields: reference.constructor.fields.map((field) => ({
            ...field,
            expression: field.expression ? mapExpression(field.expression) : null,
            valueExpression: field.valueExpression ? mapRecordFieldValueExpression(field.valueExpression) : null
          }))
        }
      : null
  });
  const mapRecordFieldValue = (value: unknown): unknown => {
    if (value === null || typeof value !== "object") return value;
    if (Array.isArray(value)) return value.map(mapRecordFieldValue);
    if ("expectedGeometryKind" in value && "resolution" in value && "span" in value) {
      return mapGeometryReference(value as ModuleGeometryReferenceSemantic);
    }
    if ("ast" in value && "type" in value) return mapExpression(value as ModuleScalarExpressionSemantic);
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [
      key,
      key === "target" ? mapTarget(child) : mapRecordFieldValue(child)
    ]));
  };
  const mapRecordFieldValueExpression = (
    expression: ModuleRecordFieldValueExpressionSemantic
  ): ModuleRecordFieldValueExpressionSemantic => {
    if (expression.kind === "scalar") return { ...expression, expression: mapExpression(expression.expression) };
    if (expression.kind === "geometry") {
      return {
        ...expression,
        expression: expression.expression ? mapGeometryValueExpression(expression.expression) : null
      };
    }
    if (expression.kind === "record") {
      return {
        ...expression,
        expression: expression.expression ? mapRecordValueExpression(expression.expression) : null
      };
    }
    return { ...expression, value: mapRecordFieldValue(expression.value) as typeof expression.value };
  };
  const mapRecordValueExpression = (expression: ModuleRecordValueExpressionSemantic): ModuleRecordValueExpressionSemantic => {
    if (expression.kind === "constructor") {
      return {
        ...expression,
        constructor: {
          ...expression.constructor,
          fields: expression.constructor.fields.map((field) => ({
            ...field,
            expression: field.expression ? mapExpression(field.expression) : null,
            valueExpression: field.valueExpression ? mapRecordFieldValueExpression(field.valueExpression) : null
          }))
        }
      };
    }
    if (expression.kind === "reference" || expression.kind === "collectionIndex") {
      return { ...expression, reference: mapRecordReference(expression.reference) };
    }
    if (expression.kind === "if") {
      return {
        ...expression,
        condition: expression.condition ? mapExpression(expression.condition) : null,
        thenBranch: expression.thenBranch ? mapRecordValueExpression(expression.thenBranch) : null,
        elseBranch: expression.elseBranch ? mapRecordValueExpression(expression.elseBranch) : null
      };
    }
    if (expression.kind === "none" || expression.kind === "coalesce") return expression;
    return {
      ...expression,
      scrutinee: expression.scrutinee ? mapExpression(expression.scrutinee) : null,
      arms: expression.arms.map((arm) => ({
        ...arm,
        expression: arm.expression ? mapRecordValueExpression(arm.expression) : null
      }))
    };
  };
  const mapArgument = (argument: ModuleArgumentSemantic): ModuleArgumentSemantic => {
    if (argument.kind === "scalar") return { ...argument, expression: mapExpression(argument.expression) };
    if (argument.kind === "geometry") return { ...argument, reference: mapGeometryReference(argument.reference) };
    if (argument.kind === "collection" || argument.kind === "collectionLiteral") return argument;
    if (argument.kind === "instanceView") return { ...argument, instanceIdentity: argument.instanceIdentity ?? identityFor(argument.instanceStatementId) };
    if (argument.kind === "none") return argument;
    return { ...argument, reference: mapRecordReference(argument.reference) };
  };
  const definitions = analysis.definitions.map((definition) => ({
    ...definition,
    documentId,
    identity: definition.identity ?? identityFor(definition.statementId),
    parameters: definition.parameters.map((parameter) => ({
      ...parameter,
      definitionIdentity: parameter.definitionIdentity ?? identityFor(parameter.definitionStatementId),
      defaultExpression: parameter.defaultExpression ? mapExpression(parameter.defaultExpression) : null
    })),
    localScalars: definition.localScalars.map((scalar) => ({
      ...scalar,
      identity: identityFor(scalar.statementId),
      initializer: scalar.initializer ? mapExpression(scalar.initializer) : null
    })),
    numericConstructionInputs: definition.numericConstructionInputs?.map((slot) => ({
      ...slot,
      identity: identityFor(slot.statementId),
      initializer: mapExpression(slot.initializer)
    })),
    mappedScalarCollectionBodies: definition.mappedScalarCollectionBodies.map((mapped) => ({
      ...mapped,
      ...(mapped.rangeBounds ? { rangeBounds: {
        min: mapExpression(mapped.rangeBounds.min),
        max: mapExpression(mapped.rangeBounds.max),
        step: mapExpression(mapped.rangeBounds.step)
      } } : {}),
      body: mapExpression(mapped.body)
    })),
    mappedRecordCollectionBodies: (definition.mappedRecordCollectionBodies ?? []).map((mapped) => ({
      ...mapped,
      expression: mapRecordValueExpression(mapped.expression),
      fields: mapped.fields.map((field) => ({ ...field, body: mapExpression(field.body) }))
    })),
    mappedGeometryCollectionBodies: (definition.mappedGeometryCollectionBodies ?? []).map((mapped) => ({
      ...mapped,
      ...(mapped.rangeBounds ? { rangeBounds: {
        min: mapExpression(mapped.rangeBounds.min),
        max: mapExpression(mapped.rangeBounds.max),
        step: mapExpression(mapped.rangeBounds.step)
      } } : {}),
      body: mapGeometryValueExpression(mapped.body)
    })),
    localGeometryValues: definition.localGeometryValues.map((value) => ({
      ...value,
      identity: value.identity ?? identityFor(value.statementId),
      initializer: value.initializer ? mapGeometryReference(value.initializer) : null,
      construction: value.construction ? mapGeometryConstruction(value.construction) : null,
      valueExpression: value.valueExpression ? mapGeometryValueExpression(value.valueExpression) : null,
      backingTarget: mapTarget(value.backingTarget) as ModuleGeometrySourceTarget | null
    })),
    recordValues: definition.recordValues.map((value) => ({
      ...value,
      identity: value.identity ?? identityFor(value.value.statementId),
      target: mapTarget(value.target) as ModuleRecordSourceTarget | null,
      fields: value.fields.map((field) => ({
        ...field,
        expression: field.expression ? mapExpression(field.expression) : null,
        valueExpression: field.valueExpression ? mapRecordFieldValueExpression(field.valueExpression) : null
      })),
      valueExpression: value.valueExpression ? mapRecordValueExpression(value.valueExpression) : null,
      fieldExpressions: value.fieldExpressions.map((field) => ({
        ...field,
        expression: field.expression ? mapExpression(field.expression) : null,
        valueExpression: field.valueExpression ? mapRecordFieldValueExpression(field.valueExpression) : null
      }))
    })),
    bodyStatements: definition.bodyStatements.map((statement) => ({
      ...statement,
      identity: identityFor(statement.statementId),
      scalarExpressions: statement.scalarExpressions.map((site) => ({ ...site, expression: mapExpression(site.expression) })),
      geometryReferences: statement.geometryReferences.map((site) => ({ ...site, reference: mapGeometryReference(site.reference) })),
      textTemplateHoles: statement.textTemplateHoles.map((site) => ({ ...site, expression: mapExpression(site.expression) })),
      scalarTarget: mapTarget(statement.scalarTarget) as ModuleScalarSourceTarget | null
    })),
    exports: definition.exports.map((entry) => ({
      ...entry,
      ownerModuleDefinitionIdentity: identityFor(entry.ownerModuleDefinitionStatementId),
      exportedIdentity: identityFor(entry.exportedStatementId)
    }))
  }));
  const instances = analysis.instances.map((instance) => ({
    ...instance,
    documentId,
    identity: instance.identity ?? identityFor(instance.statementId),
    callerModuleDefinitionIdentity: instance.callerModuleDefinitionStatementId
      ? identityFor(instance.callerModuleDefinitionStatementId)
      : null,
    callee: instance.callee
      ? {
          ...instance.callee,
          definitionIdentity: instance.callee.definitionIdentity ?? identityFor(instance.callee.definitionStatementId),
          definitionDocumentId: instance.callee.definitionDocumentId ?? documentId
        }
      : null,
    parameterBindings: instance.parameterBindings.map((binding) => ({
      ...binding,
      value: binding.value ? mapArgument(binding.value) : null,
      ...(binding.sourceGeometryCollectionReferences ? {
        sourceGeometryCollectionReferences: binding.sourceGeometryCollectionReferences.map(mapGeometryReference)
      } : {})
    }))
  }));
  const callEdges = analysis.callEdges.map((edge) => ({
    ...edge,
    callerIdentity: edge.callerIdentity ?? identityFor(edge.callerModuleDefinitionStatementId),
    calleeIdentity: edge.calleeIdentity ?? identityFor(edge.calleeModuleDefinitionStatementId),
    instanceIdentity: edge.instanceIdentity ?? identityFor(edge.instanceStatementId)
  }));
  const geometryValues = analysis.geometryValues.map((value) => ({
    ...value,
    identity: value.identity ?? identityFor(value.statementId),
    initializer: value.initializer ? mapGeometryReference(value.initializer) : null,
    construction: value.construction ? mapGeometryConstruction(value.construction) : null,
    valueExpression: value.valueExpression ? mapGeometryValueExpression(value.valueExpression) : null,
    backingTarget: mapTarget(value.backingTarget) as ModuleGeometrySourceTarget | null
  }));
  const rootScalarExpressionsByStatementId = new Map(
    [...analysis.rootScalarExpressionsByStatementId].map(([statementId, site]) => [
      statementId,
      { ...site, expression: mapExpression(site.expression) }
    ] as const)
  );
  const rootNonDeclarationScalarExpressionsByStatementIndex = new Map(
    [...analysis.rootNonDeclarationScalarExpressionsByStatementIndex ?? []].map(([statementIndex, site]) =>
      [statementIndex, { ...site, expression: mapExpression(site.expression) }] as const)
  );
  const rootCarryInitializerScalarExpressionsByStatementIndex=new Map(
    [...analysis.rootCarryInitializerScalarExpressionsByStatementIndex??[]].map(([statementIndex,sites])=>
      [statementIndex,sites.map(site=>({...site,expression:mapExpression(site.expression)}))] as const)
  );
  const rootElementScalarExpressionsByStatementId = new Map(
    [...analysis.rootElementScalarExpressionsByStatementId].map(([statementId, sites]) => [
      statementId,
      sites.map((site) => ({ ...site, expression: mapExpression(site.expression) }))
    ] as const)
  );
  const rootGeometryReferencesByStatementId = new Map(
    [...analysis.rootGeometryReferencesByStatementId].map(([statementId, sites]) => [
      statementId,
      sites.map((site) => ({ ...site, reference: mapGeometryReference(site.reference) }))
    ] as const)
  );
  const rootRecordValuesByStatementId = new Map(
    [...analysis.rootRecordValuesByStatementId].map(([statementId, value]) => [
      statementId,
      {
        ...value,
        identity: value.identity ?? identityFor(value.value.statementId),
        target: mapTarget(value.target) as ModuleRecordSourceTarget | null,
        valueExpression: value.valueExpression ? mapRecordValueExpression(value.valueExpression) : null,
        fields: value.fields.map((field) => ({
          ...field,
          expression: field.expression ? mapExpression(field.expression) : null,
          valueExpression: field.valueExpression ? mapRecordFieldValueExpression(field.valueExpression) : null
        })),
        fieldExpressions: value.fieldExpressions.map((field) => ({
          ...field,
          expression: field.expression ? mapExpression(field.expression) : null,
          valueExpression: field.valueExpression ? mapRecordFieldValueExpression(field.valueExpression) : null
        }))
      }
    ] as const)
  );
  const definitionsByQualifiedIdentity = new Map(
    definitions.flatMap((definition) => definition.identity ? [[
      JSON.stringify([definition.identity.documentId, definition.identity.localIdentity]),
      definition
    ] as const] : [])
  );
  const instancesByQualifiedIdentity = new Map(
    instances.flatMap((instance) => instance.identity ? [[
      JSON.stringify([instance.identity.documentId, instance.identity.localIdentity]),
      instance
    ] as const] : [])
  );
  return {
    ...analysis,
    documentId,
    definitions,
    instances,
    definitionsByStatementId: new Map(definitions.map((definition) => [definition.statementId, definition] as const)),
    instancesByStatementId: new Map(instances.map((instance) => [instance.statementId, instance] as const)),
    callEdges,
    rootScalarExpressionsByStatementId,
    rootNonDeclarationScalarExpressionsByStatementIndex,
    ...(rootCarryInitializerScalarExpressionsByStatementIndex.size?{rootCarryInitializerScalarExpressionsByStatementIndex}:{}),
    rootElementScalarExpressionsByStatementId,
    ...(analysis.stylePaintSites ? {
      stylePaintSites: analysis.stylePaintSites.map(site => ({ ...site, expression: mapExpression(site.expression) }))
    } : {}),
    ...(analysis.rootOptionalTextHolesByStatementId ? {
      rootOptionalTextHolesByStatementId: new Map([...analysis.rootOptionalTextHolesByStatementId].map(([id, sites]) =>
        [id, sites.map(site => ({ ...site, expression: mapExpression(site.expression) }))]))
    } : {}),
    rootGeometryReferencesByStatementId,
    rootRecordValuesByStatementId,
    ...(analysis.recordDefaults ? { recordDefaults: new Map([...analysis.recordDefaults].map(([key, definition]) =>
      [key, { ...definition, value: mapRecordFieldValueExpression(definition.value) }])) } : {}),
    ...(analysis.rootMappedScalarCollectionBodies ? {
      rootMappedScalarCollectionBodies: new Map([...analysis.rootMappedScalarCollectionBodies].map(([id, mapped]) =>
        [id, {
          ...mapped, body: mapExpression(mapped.body),
          ...(mapped.rangeBounds ? { rangeBounds: {
            min: mapExpression(mapped.rangeBounds.min), max: mapExpression(mapped.rangeBounds.max),
            step: mapExpression(mapped.rangeBounds.step)
          } } : {})
        }]))
    } : {}),
    mappedRecordCollectionBodies: analysis.mappedRecordCollectionBodies.map((mapped) => ({
      ...mapped,
      expression: mapRecordValueExpression(mapped.expression),
      fields: mapped.fields.map((field) => ({ ...field, body: mapExpression(field.body) }))
    })),
    geometryValues,
    geometryValuesByStatementId: new Map(geometryValues.map((value) => [value.statementId, value] as const)),
    geometryValuesByStatementIndex: new Map(geometryValues.filter(value => !isInlineGeometryOperand(value)).map((value) => [value.statementIndex, value] as const)),
    definitionsByQualifiedIdentity,
    instancesByQualifiedIdentity
  };
};
import { enclosingExampleIndex } from "./exampleSourceProjection";
