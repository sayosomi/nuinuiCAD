import { sewingCompletion, sewingStatementOptions } from "./sewingCompletion";
import { staticCopyOrdinal,copyControlOwner,proveStaticCopyOccurrence,proveCompletedCopyPrefix,authoredLiteralOccurrenceUpperBound } from "./dslSourceGeometryCopyOccurrence";
import { typedGeometryPropertyCompletionContextAt } from "./dslTypedGeometryPropertyCompletionContext";
import { modifierStylePaintRead } from "./dslModifierAuthoring";
import { scalarCompletionResolvedOperandTypes, scalarCompletionOccurrenceOperandValid } from "./dslScalarCompletionOperandAuthority";
import { recordConstructorLabelContextAt,recordIdentifierEditAt } from "./dslTypedDeclarationCompletionContext";
import { moduleGeometryConstructionReferenceSites } from "./moduleGeometryConstructionReferenceSites";
import { numericStaticTargetForGeometryValueStatement } from "./dslPureGeometryConstruction";
import { isScalarExpressionTypeAssignable } from "../scalars/scalarAssignability";
import { styleReadProperties } from "../model/drawingModifierInspection";
import { resolveLocalReferenceNameDeclaration } from "./dslReferenceNameSemantics";
import { resolveStyleModuleParameter } from "./dslModuleStyleParameterResolution";
import { moduleSemanticTargetKey, publicSlotTarget } from "./moduleSemanticEditor";
import { geometryArrayModuleOwnerIndexOf } from "./geometryArraySemanticAnalysis";
import { isNumericComputedGeometryProperty } from "../geometry/numericGeometryProperties";
import { enclosingExampleIndex, exampleAllowsTransformationOwner } from "./exampleSourceProjection";
import { queryDslLocalArgumentCompletion } from "./dslLocalArgumentQueries";
import { scanCallArgs, scanDslNesting } from "./dslArgScanner";
import { recordLanguageDefinitionByIdentity,recordLanguageDefinitionForDeclaration,recordLanguageDefinitionForSpelling,recordLanguageFields } from "./recordLanguageAuthority";
import { isModuleLookupVisibleWithinBody, resolveModuleLexicalPath } from "./moduleLexicalResolution";
import { extractOperandLookupIndex } from "./extractSemantic";
import { bezierKnotFields } from "./dslBezierKnots";
import { dslModuleParameterTypeNames, dslTypedDeclarationTypeNames } from "./dslDeclarationParser";
import { argumentCompletionCandidates, constructionCompletionCandidates, pureGeometryValueConstructionCandidates, userFacingTransformCopyArguments } from "./dslCallCompletionCandidates";
import {
  dslCompletionContextAt,
  dslGeometryReferenceKindForParameter,
  pointOffsetNumericCompletionAt,
  type DslCompletionContext,
  type DslGeometryReferenceKind
} from "./dslCompletionContext";
import { dslRequiredValueTypeOf, isDslArrayValueType, isDslGeometryValueType, isDslOptionalValueType, isDslRecordValueType, dslValueTypeName, scalarExpressionTypeOfDslValueType, scalarTypeOfDslValueType } from "./dslValueTypes";
import { dslStatementElementType } from "./dslCompletionMetadata";
import {
  dslCallAuthoringContextAt,
  projectDslCallAuthoringRange,
  type DslCallAuthoringContext
} from "./dslCallAuthoringContext";
import {
  createLogicalStatementSourceMap,
  logicalOffsetToPhysical,
  physicalSpanForLogicalRange,
  physicalToLogicalOffset,
  type SourceRevision,
  type SourceSnapshot
} from "./logicalStatementSourceMap";
import {
  isSingleAuthoredReferenceName, parseDslReferenceToken, parseDslSourceReferenceAt,
  formatDslReferencePath, type DslReferencePath
} from "./dslReferenceTokens";
import {
  resolveSourceLexicalPath,
  resolveAuthoredSourceGeometryDeclaration,
  resolveSourceGeneratedPart,
  resolveSourcePublicStyleColorConst,
  resolveSourceStylePaletteReceiver,
  resolveSourceLexicalDeclaration,
  sourceNamespaceScopeIdForDeclaration, lexicalReferencePathToDeclaration, sourceNamedScopePath, sourceAbsoluteRootScope,
  type SourceLexicalDeclaration, type SourceLexicalNamespaceIndex, type ResolveSourceLexicalPathOptions
} from "./sourceLexicalNamespaceIndex";
import {
  moduleCompletionCandidates, moduleArgumentGeometryArrayContext, scalarBindingCompletions,
  isStaticModuleArgumentCompletionOwner,
  moduleGeometryEndpointCandidates,
  moduleGeometryPropertyCandidates,
  moduleAuthoredGeometryMemberNumericProperties,
  moduleAuthoredStyleDrawableIdentity,
  moduleAuthoredTerminalMemberCandidates,
  moduleAuthoredOrdinaryExportMemberCandidates, moduleAuthoredPublicLayerCandidates,
  moduleAuthoredGeometryArrayCandidates,
  moduleAuthoredGeometryMemberEndpointCandidates,
  moduleNumericConstructionInputCompletionOwner,
  moduleCollectionLengthCandidates,
  moduleQualifiedCollectionLengthCandidates,
  moduleQualifiedGeometryEndpointCandidates,
  moduleRecordFieldCompletions,
  moduleQualifiedRecordFieldCompletions,
  isInsideModuleSemanticStatement,
  currentEmptyModuleNumericInitializerBindings,
  type ModuleCompletionCandidate,
  type ModuleCompletionParameterMetadata
} from "./moduleCompletionCandidates";
import { geometryArrayDeclarationCompletionContextAt } from "./dslGeometryArrayCompletionContext";
import type { ModuleDocumentation } from "./moduleDocumentation";
import { languageModuleDefinitionForIdentity,languageModuleDefinitionForInstance,moduleLanguageDocumentationAuthority,exportIdentityForCandidate } from "./moduleLanguageAuthority";
import { compileDslDocument, sourceInterpretationFor, type CompiledDslDocument } from "./dslDocument";
import { indexedForGroupTemplateDeclarationsAt, isMaterializedForGroupTemplate, moduleOwnerIndexOf, loopMemberSourceCandidates } from "./moduleSemanticAnalysis";
import type { BindingAnalysis } from "../scalars/bindingAnalysis";
import { bindingIdForStableStatementId } from "../scalars/bindingCatalog";
import {
  scalarExpressionCandidates,
  scalarOperandTypeAcceptance,
  scalarFunctionCandidates,
  scalarLiteralCandidates,
  scalarPrefixOperatorCandidates,
  templateHoleScalarCandidates, templateHoleScalarContexts,
  typedBindingReferenceCandidates,
  type ScalarCompletionCandidate
} from "../scalars/typedValueCandidates";
import { formatBuiltinFunctionSignatures, getBuiltinFunctionDefinition } from "../scalars/builtinFunctions";
import { isScalarTypeAssignable } from "../scalars/scalarAssignability";
import { scalarExpressionCompletionContextAt, type ScalarExpressionCompletionContext, type ScalarCoalesceOperand, type ScalarOperandTypeProof } from "../scalars/scalarExpressionPositionClassifier";
import type { ScalarExpressionType, ScalarType } from "../scalars/types";
import {
  numericGeometryPropertiesForStaticTarget,
  sourceNumericGeometryPropertySelectors,
  type NumericComputedGeometryProperty,
  numericGeometryStaticTargetForConstruction,
  numericGeometryStaticTargetForElementInDocument,
  numericGeometryStaticTargetForModuleInterface
} from "../geometry/numericGeometryProperties";
import { isPointElement } from "../model/pointAnchors";
import { isModuleGeometryInterfaceAssignable, moduleGeometryInterfaceTypeOfElement } from "./moduleGeometryInterfaces";
import type { CadElement } from "../types/geometry";
import { getParameterDefinitions, scalarTypeForParameterDefinition } from "../parameters/parameterDefinitions";
import { commonArgSpecs, isGeometryDeclarationCategory } from "./dslConstructions";
import { dslModifierCompletionContextAt,directModuleExportConstLogicalAt } from "./dslModifierCompletionContext";
import { modifierConstExpectedType, modifierConstReference, modifierPropertyMetadata, parseModifierConstLiteral,isOptionalModulePaintBinding,isStaticModulePaintOwner } from "./dslModifierAuthoring";
import { collectionLengthForValueId, collectionValueSemanticForStatement } from "./geometryArraySemanticAnalysis";
import { exactPhysicalSpan } from "./dslDiagnosticSpan";
import {
  DEFAULT_SOURCE_LAYER_ID, resolveSourceLexicalPathSegments, sourceLayerDeclarationsInScope,
  sourceStyleDeclarationsInScope
} from "./sourceLexicalNamespaceIndex";
import { resolveTransformationStageSelection, type TransformationRecipe } from "./transformationRecipes";
import { authoredConstructionInputInterface, constructionInputMetadata } from "./dslConstructionInputMetadata";
import { createOrdinaryConstructionInputOwnerResolver } from "./rootNumericConstructionInputs";

export type DslCompletionCandidateKind =
  | "keyword"
  | "type"
  | "construction"
  | "recordConstructor"
  | "argumentName"
  | "binding"
  | "record"
  | "geometry"
  | "module"
  | "property"
  | "builtin"
  | "literal"
  | "operator"
  | "style"
  | "layer";

/** Host-neutral semantic completion data. `label` is a semantic name or
 * spelling; adapters own punctuation such as `: ` and `(`. */
export type DslCompletionCandidate = {
  kind: DslCompletionCandidateKind;
  label: string;
  detail?: string;
  identity?: string;
  documentation?: ModuleDocumentation;
  /** A typed Module argument's public-member qualifier, not a complete value. */
  moduleArgumentInstanceHead?: { receiverEnd: number };
  /** Authored construction inputs are source-only, not evaluated properties. */
  authoredNumericInput?: "namespace" | "argument";
  /** Canonical source spelling when a semantic label requires quoting or qualification. */
  sourceText?: string;
};

export type DslCompletionRange = { from: number; to: number };

export type DslCompletionSemanticSnapshot = {
  /** Source revision that produced this source-semantic snapshot. */
  sourceRevision: SourceRevision;
  /** Optional exact source proof. When omitted, compiled.spans.sourceMap.source
   * is used when a compiled snapshot is supplied. */
  sourceText?: string;
  /** Source semantics only. Runtime evaluation fields are neither required nor
   * read by this query. */
  compiled?: CompiledDslDocument;
  bindingAnalysis?: BindingAnalysis;
};

export type DslCompletionQueryInput = {
  source: SourceSnapshot;
  position: number;
  stagedAuthoredReferenceRoles?: true;
  /** Exact-diagnostic typo queries rank owners after candidate enumeration. */
  rankTransformationOwnerTypo?: true;
  semantic?: DslCompletionSemanticSnapshot;
  /** Completion-only proof for a dirty live source. The live document owns
   * syntax/context while the last-good document owns Module semantics. */
  recovery?: DslCompletionRecoveryInput;
};

export type DslCompletionRecoveryInput = {
  liveCompiled: CompiledDslDocument;
  lastGoodCompiled: CompiledDslDocument;
  /** Live statement index -> reconciler-owned last-good statement identity. */
  mappedStatementIds: ReadonlyMap<number, string>;
};

export type DslCompletionQueryResult = {
  /** Full production context classifier result, kept as plain domain data. */
  context: Exclude<DslCompletionContext, null>;
  category: Exclude<DslCompletionContext, null>["kind"];
  replacementRange: DslCompletionRange;
  /** A host must recheck its saved graph before publishing these Module arguments. */
  requireCurrentSavedGraph?: true;
  candidates: readonly DslCompletionCandidate[];
};

type LogicalInput = {
  lineText: string;
  localPosition: number;
  lineStart: number;
  lineNumber: number;
  map: ReturnType<typeof createLogicalStatementSourceMap>;
  statement: ReturnType<typeof createLogicalStatementSourceMap>["statements"][number] | null;
  authoring?: DslCallAuthoringContext;
  layerGapPosition?: number;
};

const lineNumberAt = (source: string, position: number) => {
  let line = 1;
  for (let index = 0; index < Math.min(position, source.length); index += 1) {
    if (source[index] === "\n") line += 1;
  }
  return line;
};

/** A physical gap is only an insertion point if the common logical
 * classifier proves an empty Layer slot at its next code boundary. */
const layerGapOffset=(map:LogicalInput["map"],statement:NonNullable<LogicalInput["statement"]>,position:number,authoredRoles?:true):number|null=>{
  const line=map.lexicalLines[lineNumberAt(map.source,position)-1];
  const local=position-(map.source.lastIndexOf("\n",Math.max(0,position-1))+1);
  if(!line||line.comments.some(comment=>local>=comment.start&&local<=comment.end))return null;
  const nextIndex=statement.segments.findIndex(segment=>segment.from>position);
  const next=statement.segments[nextIndex],previous=statement.segments[nextIndex-1];
  if(!next||!previous||map.lexicalLines.map(row=>row.code).join("\n").slice(previous.to,next.from).trim())return null;
  const offset=physicalToLogicalOffset(map,statement,next.from);
  if(offset===null)return null;
  const context=dslCompletionContextAt(statement.logicalText,offset,false,authoredRoles);
  return context?.kind==="layerReference"&&context.from===offset&&context.to===offset?offset:null;
};

const logicalInputAt = (snapshot: SourceSnapshot, position: number, authoredRoles?: true): LogicalInput => {
  const map = createLogicalStatementSourceMap(snapshot, authoredRoles);
  const lineNumber = lineNumberAt(snapshot.normalizedSource, position);
  const lineStart = snapshot.normalizedSource.lastIndexOf("\n", Math.max(0, position - 1)) + 1;
  const lineEnd = snapshot.normalizedSource.indexOf("\n", position);
  const physicalLine = snapshot.normalizedSource.slice(lineStart, lineEnd < 0 ? snapshot.normalizedSource.length : lineEnd);
  const statement = map.statements.find((candidate) => position >= candidate.range.from && position <= candidate.range.to) ?? null;
  const localPosition = statement ? physicalToLogicalOffset(map, statement, position) : null;
  if (statement && localPosition === null) {
    const offset=layerGapOffset(map,statement,position,authoredRoles);
    if(offset!==null)return {lineText:statement.logicalText,localPosition:offset,lineStart,lineNumber,map,statement,layerGapPosition:position};
  }
  if (statement && localPosition !== null) {
    return { lineText: statement.logicalText, localPosition, lineStart, lineNumber, map, statement };
  }
  const indentation = Math.min(position - lineStart, physicalLine.length - physicalLine.trimStart().length);
  return {
    lineText: physicalLine.slice(indentation),
    localPosition: position - lineStart - indentation,
    lineStart: lineStart + indentation,
    lineNumber,
    map,
    statement: null
  };
};

const semanticSourceText = (semantic: DslCompletionSemanticSnapshot) =>
  semantic.sourceText ?? semantic.compiled?.spans.sourceMap.source;

const semanticIsExact = (source: SourceSnapshot, semantic: DslCompletionSemanticSnapshot | undefined) =>
  Boolean(
    semantic &&
    semantic.sourceRevision === source.sourceRevision &&
    semanticSourceText(semantic) === source.normalizedSource
  );

const currentStatementIndex = (compiled: CompiledDslDocument, position: number): number =>
  compiled.statements.findIndex((statement) =>
    position >= statement.documentRange.from && position <= statement.documentRange.to
  );

const recoveredModuleStatementAt = (
  recovery: DslCompletionRecoveryInput | undefined,
  position: number,
  statementIndexHint = -1
): {
  compiled: CompiledDslDocument;
  statementIndex: number;
  currentDefinitionParameters: readonly ModuleCompletionParameterMetadata[];
} | null => {
  if (!recovery || !recovery.lastGoodCompiled.statementMap || !recovery.lastGoodCompiled.moduleSemanticAnalysis) return null;
  const liveStatementIndex = statementIndexHint >= 0
    ? statementIndexHint
    : currentStatementIndex(recovery.liveCompiled, position);
  if (liveStatementIndex < 0) return null;
  const liveStatement = recovery.liveCompiled.statements[liveStatementIndex];
  if (liveStatement?.kind !== "moduleInstance") return null;

  const statementId = recovery.mappedStatementIds.get(liveStatementIndex);
  if (!statementId) return null;
  const statementIndex = recovery.lastGoodCompiled.statementMap.statementIndexByStatementId?.get(statementId);
  if (statementIndex === undefined) return null;
  const lastGoodStatement = recovery.lastGoodCompiled.statements[statementIndex];
  if (lastGoodStatement?.kind !== "moduleInstance") return null;

  const instance = recovery.lastGoodCompiled.moduleSemanticAnalysis.instancesByStatementId.get(statementId);
  const definitionStatementId = instance?.callee?.definitionStatementId;
  if (!definitionStatementId) return null;
  const definitionIndex = recovery.lastGoodCompiled.statementMap.statementIndexByStatementId?.get(definitionStatementId);
  if (definitionIndex === undefined || recovery.lastGoodCompiled.statements[definitionIndex]?.kind !== "moduleDefinition") return null;
  if (!recovery.lastGoodCompiled.moduleSemanticAnalysis.definitionsByStatementId.has(definitionStatementId)) return null;

  // The live callee must resolve to a definition which inherited that exact
  // last-good identity. A matching call/instance name alone is insufficient.
  const liveNamespace = recovery.liveCompiled.sourceLexicalNamespace;
  if (!liveNamespace) return null;
  const liveCallee = resolveSourceLexicalDeclaration(liveNamespace, liveStatementIndex, liveStatement.moduleName);
  if (liveCallee.kind !== "resolved" || liveCallee.declaration.kind !== "moduleDefinition") return null;
  if (recovery.mappedStatementIds.get(liveCallee.declaration.statementIndex) !== definitionStatementId) return null;

  const liveDefinition = recovery.liveCompiled.statements[liveCallee.declaration.statementIndex];
  if (liveDefinition?.kind !== "moduleDefinition") return null;
  const lastGoodDefinition = recovery.lastGoodCompiled.moduleSemanticAnalysis.definitionsByStatementId.get(definitionStatementId);
  const currentDefinitionParameters = liveDefinition.parameters.map((parameter, parameterIndex) => ({
    name: parameter.name,
    type: parameter.type,
    recordTypeIdentity: recovery.lastGoodCompiled.moduleSemanticAnalysis?.definitionsByStatementId.get(definitionStatementId)?.parameters[parameterIndex]?.recordTypeIdentity ?? null,
    optional: isDslOptionalValueType(parameter.valueType),
    definitionStatementId: liveCallee.declaration.statementId,
    parameterIndex,
    ...(lastGoodDefinition?.identity ? { definitionIdentity: lastGoodDefinition.identity } : {})
  }));

  return { compiled: recovery.lastGoodCompiled, statementIndex, currentDefinitionParameters };
};

const currentModuleDefinitionParametersAt = (
  compiled: CompiledDslDocument,
  input: LogicalInput,
  statementIndex: number,
  exact: boolean
): readonly ModuleCompletionParameterMetadata[] | undefined => {
  const authoring = input.authoring;
  const namespace = compiled.sourceLexicalNamespace;
  if (!exact || !namespace || statementIndex < 0) return undefined;

  const statement = compiled.statements[statementIndex];
  // In an unfinished call there may be no executable StatementMap. The
  // exact lexical declaration still identifies its graph-bound instance.
  const statementId = compiled.statementMap?.statementIdByStatementIndex?.get(statementIndex) ??
    namespace.allDeclarations.find(row=>row.statementIndex===statementIndex&&row.kind==="moduleInstance")?.statementId;
  const instance = statement?.kind === "moduleInstance" && statementId
    ? compiled.moduleSemanticAnalysis?.instancesByStatementId.get(statementId)
    : undefined;
  const semanticDefinition = languageModuleDefinitionForInstance(compiled,instance);
  if (semanticDefinition) {
    return semanticDefinition.parameters.map((parameter) => ({
      name: parameter.name,
      type: parameter.type,
      recordTypeIdentity: parameter.recordTypeIdentity,
      optional: isDslOptionalValueType(parameter.valueType),
      definitionStatementId: parameter.definitionStatementId,
      parameterIndex: parameter.parameterIndex,
      ...(parameter.definitionIdentity ? { definitionIdentity: parameter.definitionIdentity } : {})
    }));
  }

  const calleeName = authoring
    ? authoring.kind === "module"
      ? authoring.callee.name
      : undefined
    : (() => {
        return statement?.kind === "moduleInstance" ? statement.moduleName : undefined;
      })();
  if (!calleeName) return undefined;

  const lookup = resolveSourceLexicalDeclaration(namespace, statementIndex, calleeName);
  if (lookup.kind !== "resolved" || lookup.declaration.kind !== "moduleDefinition") return undefined;
  const definition = compiled.statements[lookup.declaration.statementIndex];
  if (definition?.kind !== "moduleDefinition") return undefined;

  return definition.parameters.map((parameter, parameterIndex) => ({
    name: parameter.name,
    type: parameter.type,
    recordTypeIdentity: definition.kind === "moduleDefinition"
      ? compiled.moduleSemanticAnalysis?.definitionsByStatementId.get(lookup.declaration.statementId)?.parameters[parameterIndex]?.recordTypeIdentity ?? null
      : null,
    optional: isDslOptionalValueType(parameter.valueType),
    definitionStatementId: lookup.declaration.statementId,
    parameterIndex
  }));
};

const recoveryIsExact = (
  source: SourceSnapshot,
  recovery: DslCompletionRecoveryInput | undefined
) => Boolean(
  recovery &&
  recovery.liveCompiled.spans.sourceMap.sourceRevision === source.sourceRevision &&
  recovery.liveCompiled.spans.sourceMap.source === source.normalizedSource
);

const statementIndexFor = (
  compiled: CompiledDslDocument | undefined,
  position: number,
  exact: boolean
) => {
  if (compiled && exact) {
    const index = currentStatementIndex(compiled, position);
    if (index >= 0) return index;
  }
  return -1;
};

const exactScopeIdFor = (analysis: BindingAnalysis | undefined, statementIndex: number) =>
  analysis?.catalog.scopeIndex.scopeOfStatement.get(statementIndex) ?? analysis?.catalog.scopeIndex.rootScopeId;

const bindingAnalysisFor = (
  semantic: DslCompletionSemanticSnapshot | undefined,
  compiled: CompiledDslDocument | undefined,
  exact: boolean,
  statementIndex: number
) => {
  const analysis = semantic?.bindingAnalysis ?? compiled?.bindingAnalysis;
  if (!analysis || !semantic || !exact) return null;
  const scopeId = exactScopeIdFor(analysis, statementIndex);
  return scopeId ? { analysis, site: { scopeId, statementIndex } } : { analysis, site: undefined };
};

const scalarCandidate = (candidate: ScalarCompletionCandidate): DslCompletionCandidate => {
  if (candidate.kind === "argumentName") return { kind: "argumentName", label: candidate.label };
  if (candidate.kind === "literal") return {
    kind: "literal",
    label: candidate.label,
    ...(candidate.identity ? { identity: candidate.identity } : {}),
    ...(candidate.sourceText ? { sourceText: candidate.sourceText } : {})
  };
  if (candidate.kind === "operator") return { kind: "operator", label: candidate.label };
  if (candidate.kind === "reference") return { kind: "binding", label: candidate.name, identity: candidate.bindingId };
  const definition = getBuiltinFunctionDefinition(candidate.name);
  return {
    kind: "builtin",
    label: candidate.name,
    identity: candidate.name,
    ...(definition ? { detail: formatBuiltinFunctionSignatures(definition) } : {})
  };
};

const moduleCandidate = (candidate: ModuleCompletionCandidate): DslCompletionCandidate => ({
  kind: candidate.kind,
  label: candidate.label,
  ...(candidate.detail ? { detail: candidate.detail } : {}),
  ...(candidate.identity ? { identity: candidate.identity } : {}),
  ...(candidate.sourceText ? { sourceText: candidate.sourceText } : {}),
  ...(candidate.moduleArgumentInstanceHead ? { moduleArgumentInstanceHead: candidate.moduleArgumentInstanceHead } : {})
});

const uniqueCandidates = (candidates: readonly DslCompletionCandidate[]) => {
  const seen = new Set<string>();
  return candidates.filter((candidate) => {
    const key = `${candidate.kind}\u0000${candidate.identity ?? candidate.label}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

const scalarFallbackCandidates = (context: ScalarExpressionCompletionContext): DslCompletionCandidate[] => {
  if (context.kind === "argumentName") return context.names.map((label) => ({ kind: "argumentName", label }));
  if (context.kind !== "operand" || !context.expectedType) return [];
  if (context.literalOnly && context.expectedType.kind !== "choice") return [];
  if (context.literalOnly) {
    return scalarLiteralCandidates(context.expectedType).map((candidate) => ({
      kind: "literal",
      label: candidate.label,
      identity: candidate.label,
      sourceText: `@${candidate.label}`
    }));
  }
  return [
    ...scalarFunctionCandidates(context.expectedType).map(scalarCandidate),
    ...(context.expectedType.kind === "number"
      ? [{ kind: "literal" as const, label: "0" }, { kind: "literal" as const, label: "1" }]
      : context.expectedType.kind === "string"
        ? [{ kind: "literal" as const, label: '""' }]
        : []),
    ...scalarLiteralCandidates(context.expectedType).map((candidate) => ({
      kind: "literal" as const,
      label: candidate.label,
      ...(context.expectedType?.kind === "choice" ? { identity: candidate.label, sourceText: `@${candidate.label}` } : {})
    })),
    ...(!context.literalOnly
      ? scalarPrefixOperatorCandidates(context.expectedType).map((candidate) => ({ kind: "operator" as const, label: candidate.label }))
      : [])
  ];
};

const exactDefinitionRootPath = (
  compiled: CompiledDslDocument, namespace: SourceLexicalNamespaceIndex,
  statementIndex: number, declaration: SourceLexicalDeclaration,
  root: string, options: ResolveSourceLexicalPathOptions = {}
): DslReferencePath | null => {
  const suffix = sourceNamedScopePath(compiled.statements, namespace, declaration.scopeId, root, false);
  if (!suffix) return null;
  const path = { absolute: true, segments: [...suffix, declaration.name] };
  const lookup = resolveSourceLexicalPath(namespace, statementIndex, path, options);
  return lookup.kind === "resolved" && lookup.declaration.statementId === declaration.statementId ? path : null;
};

const sourceGeometryDeclarations = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  kind: DslGeometryReferenceKind,
  definitionRoot=false
) => {
  const namespace = compiled.sourceLexicalNamespace;
  if (!namespace || statementIndex < 0) return [];
  const root=definitionRoot?sourceAbsoluteRootScope(namespace,statementIndex):null;
  if(definitionRoot&&!root)return [];
  const candidates: DslCompletionCandidate[] = [];
  for (const declaration of namespace.allDeclarations) {
    if (declaration.kind !== "geometry" || declaration.statementIndex===statementIndex) continue;
    if(root){
      const path=exactDefinitionRootPath(compiled,namespace,statementIndex,declaration,root);
      if(!path)continue;
      candidates.push(...sourceGeometryCandidatesForDeclaration(formatDslReferencePath(path),declaration.statementId,declaration.statement,kind));
      continue;
    }
    if (namespace.namespaceTransition) {
      const proof = lexicalReferencePathToDeclaration(namespace, statementIndex, declaration.statementId);
      if (!proof) continue;
      const name = formatDslReferencePath(proof.path);
      candidates.push(...sourceGeometryCandidatesForDeclaration(name, declaration.statementId, declaration.statement, kind));
      continue;
    }
    const lookup = resolveSourceLexicalDeclaration(namespace, statementIndex, declaration.name);
    if (lookup.kind !== "resolved" || lookup.declaration.statementId !== declaration.statementId) continue;
    candidates.push(...sourceGeometryCandidatesForDeclaration(declaration.name, declaration.statementId, declaration.statement, kind));
  }
  return candidates;
};

const mirrorCopyPreviewStatementIds = (compiled: CompiledDslDocument): ReadonlySet<string> => new Set(
  (compiled.sourceLexicalNamespace?.allDeclarations ?? [])
    .filter((declaration) =>
      declaration.kind === "geometry" &&
      declaration.statement.kind === "element" &&
      declaration.statement.construction === "mirrorCopy"
    )
    .map((declaration) => declaration.statementId)
);

const withoutMirrorCopyPreviewCandidates = (
  compiled: CompiledDslDocument | undefined,
  candidates: readonly DslCompletionCandidate[]
): DslCompletionCandidate[] => {
  if (!compiled) return [...candidates];
  const previewIds = mirrorCopyPreviewStatementIds(compiled);
  if (previewIds.size === 0) return [...candidates];
  return candidates.filter((candidate) => {
    const identity = candidate.identity;
    if (!identity) return true;
    return ![...previewIds].some((statementId) =>
      identity === statementId || identity.startsWith(`${statementId}:`)
    );
  });
};

const sourceGeometryCandidatesForDeclaration = (
  name: string,
  statementId: string,
  statement: Parameters<typeof dslStatementElementType>[0],
  expectedGeometryKind?: DslGeometryReferenceKind
): DslCompletionCandidate[] => {
  if (statement.kind === "element" && statement.construction === "mirrorCopy") return [];
  if (!expectedGeometryKind) return [{ kind: "geometry", label: name, identity: statementId }];
  const elementType = dslStatementElementType(statement);
  if (!elementType) return [];
  const element = { type: elementType } as CadElement;
  const interfaceType = moduleGeometryInterfaceTypeOfElement(statement);
  if (expectedGeometryKind === "strictLine") {
    return interfaceType === "line" ? [{ kind: "geometry", label: name, identity: statementId }] : [];
  }
  if (expectedGeometryKind === "path" || expectedGeometryKind === "lineReference" || expectedGeometryKind === "lineReferenceList") {
    return interfaceType && isModuleGeometryInterfaceAssignable(interfaceType, "path")
      ? [{ kind: "geometry", label: name, identity: statementId }]
      : [];
  }
  if (expectedGeometryKind === "point" || expectedGeometryKind === "pointReferenceList") {
    return interfaceType === "point" && isPointElement(element) ? [{ kind: "geometry", label: name, identity: statementId }] : [];
  }
  if (expectedGeometryKind === "line") {
    return interfaceType && isModuleGeometryInterfaceAssignable(interfaceType, "path")
      ? [{ kind: "geometry", label: name, identity: statementId }]
      : [];
  }
  return interfaceType && isModuleGeometryInterfaceAssignable(interfaceType, "path")
    ? [
        { kind: "geometry", label: `${name}.start`, identity: `${statementId}:start` },
        { kind: "geometry", label: `${name}.end`, identity: `${statementId}:end` }
      ]
    : [];
};

const sourceConstructionInputCandidates = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  token: string,
  authoredRoles?: true
): DslCompletionCandidate[] => {
  const namespace = compiled.sourceLexicalNamespace;
  if (!namespace || statementIndex < 0) return [];
  const delimiter = authoredRoles ? "#" : ".";
  const inputMatch = token.match(authoredRoles ? /^(.+)#input(?:#([A-Za-z_][A-Za-z0-9_]*)?)?$/ : /^(.+)\.input(?:\.([A-Za-z_][A-Za-z0-9_]*)?)?$/);
  const dotMatch = token.match(authoredRoles ? /^(.+)#$/ : /^(.+)\.$/);
  if (!inputMatch && !dotMatch) return [];
  const ownerToken = (inputMatch?.[1] ?? dotMatch?.[1])!;
  const member = inputMatch ? "input" : undefined;
  const argumentPrefix = inputMatch?.[2] ?? "";
  const ownerPathText = ownerToken.replace(/\[[^\]]*\]$/, "");
  const indexedOwner = ownerToken !== ownerPathText;
  const ownerPath = parseDslReferenceToken(ownerPathText);
  const lookup = resolveSourceLexicalPath(namespace, statementIndex, ownerPath, { authoredRolePath: authoredRoles });
  const declarations = lookup.kind==="resolved"&&(lookup.declaration.kind==="geometry"||!indexedOwner&&lookup.declaration.kind==="typedDeclaration"&&authoredConstructionInputInterface(lookup.declaration.statement))
    ? [lookup.declaration]
      : ownerPath.segments.length === 1 && indexedOwner
      ? namespace.allDeclarations.filter((candidate) =>
          candidate.kind === "geometry" &&
          candidate.name === ownerPath.segments[0] &&
          candidate.statement.kind === "element" &&
          isMaterializedForGroupTemplate(compiled.statements, candidate.statementIndex) &&
          moduleOwnerIndexOf(compiled.statements, candidate.statementIndex) === moduleOwnerIndexOf(compiled.statements, statementIndex)
        )
      : [];
  if (indexedOwner && declarations.length !== 1) return [];
  const declaration = declarations.length === 1 ? declarations[0] : null;
  const authored=authoredConstructionInputInterface(declaration?.statement);
  if(!declaration||!authored)return [];
  if (authoredRoles && moduleOwnerIndexOf(compiled.statements, declaration.statementIndex) !==
      moduleOwnerIndexOf(compiled.statements, statementIndex)) return [];
  if (indexedOwner && (
    !isMaterializedForGroupTemplate(compiled.statements, declaration.statementIndex) ||
    moduleOwnerIndexOf(compiled.statements, declaration.statementIndex) !== moduleOwnerIndexOf(compiled.statements, statementIndex)
  )) return [];
  const spec=authored.spec;
  const element = compiled.sourceElementsByStatementIndex.get(declaration.statementIndex) ?? ({ type: spec.elementType, intermediatePoints: [] } as never);
  const definitions = getParameterDefinitions(element);
  const semanticAnalysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  const pure=semanticAnalysis?.geometryValuesByStatementId.get(declaration.statementId)?.construction;
  const ownerSemanticSites = [
    ...(pure?moduleGeometryConstructionReferenceSites(pure):[]),
    ...(semanticAnalysis?.rootGeometryReferencesByStatementId.get(declaration.statementId) ?? []),
    ...(semanticAnalysis?.definitions.flatMap((definition) =>
      definition.bodyStatements.find((statement) => statement.statementId === declaration.statementId)?.geometryReferences ?? []
    ) ?? [])
  ];
  const semanticSites = [
    ...(semanticAnalysis ? [...semanticAnalysis.rootGeometryReferencesByStatementId.values()].flat() : []),
    ...(semanticAnalysis?.definitions.flatMap((definition) => definition.bodyStatements.flatMap((statement) => statement.geometryReferences)) ?? [])
  ];
  const resolvedSite = (site: typeof ownerSemanticSites[number]) =>
    (site.reference.resolution === "resolved" || site.reference.resolution === "deferred") &&
    (site.reference.target !== null || site.reference.coordinate !== null);
  const resolvableInputKeys = new Set(
    [
      ...ownerSemanticSites
        .filter((site) => site.parameterKey !== null && resolvedSite(site))
        .map((site) => site.parameterKey!),
      ...semanticSites.flatMap((site) => {
        const target = site.reference.target;
        return target?.kind === "constructionInput" &&
          target.ownerStatementId === declaration.statementId &&
          resolvedSite(site) &&
          (target.sourceTarget !== null || target.coordinate != null)
          ? [target.parameterKey]
          : [];
      })
    ]
  );
  const supported = [...spec.args,...(authored.allowsCommonArguments?commonArgSpecs:[])].flatMap((argument) => {
    if (argument.special) return [];
    const parameterKey = argument.parameterKey ?? argument.arg;
    const definition = definitions.find((candidate) => candidate.key === parameterKey);
    const valueType = definition ? (definition.valueType ?? (definition.kind === "reference" || definition.kind === "lineEndpointReference" ? { kind: "point" as const } : definition.kind === "lineReference" ? { kind: "path" as const } : null)) : null;
    const metadata=constructionInputMetadata(declaration.statement,argument.arg,element);
    const sameSite=metadata.kind==="geometry"&&metadata.authored&&ownerSemanticSites.some(site=>
      resolvedSite(site)&&site.span.start===metadata.authored!.sourceSpan.start&&site.span.end===metadata.authored!.sourceSpan.end);
    return definition && (resolvableInputKeys.has(parameterKey)||sameSite) &&
      (definition.kind === "reference" || definition.kind === "lineEndpointReference" || definition.kind === "lineReference") &&
      valueType && (valueType.kind === "point" || valueType.kind === "line" || valueType.kind === "path")
      ? [{ label: argument.arg, identity: `${declaration.statementId}:input:${argument.arg}` }]
      : [];
  });
  if (member === undefined) {
    return supported.length > 0
      ? [{
          kind: "geometry",
          label: "input",
          identity: `${declaration.statementId}:input`,
          sourceText: `${ownerToken}${delimiter}input`
        }]
      : [];
  }
  if (!token.endsWith(delimiter) && inputMatch?.[2] === undefined) {
    return supported.length > 0
      ? [{
          kind: "geometry",
          label: "input",
          identity: `${declaration.statementId}:input`,
          sourceText: `${ownerToken}${delimiter}input`
        }]
      : [];
  }
  return supported
    .filter((candidate) => candidate.label.startsWith(argumentPrefix))
    .map((candidate) => ({
      kind: "geometry" as const,
      label: candidate.label,
      identity: candidate.identity,
      sourceText: `${ownerToken}${delimiter}input${delimiter}${candidate.label}`
    }));
};

const sourceNumericConstructionInputCandidates = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  context: Extract<DslCompletionContext, { kind: "elementParameter" }>,
  memberPrefix: string
): DslCompletionCandidate[] | null => {
  const namespace = compiled.sourceLexicalNamespace;
  const consuming = compiled.statements[statementIndex];
  if (!namespace || context.sigil || context.expectedScalarType?.kind !== "number" ||
      (consuming?.kind !== "typedDeclaration" &&
        (consuming?.kind !== "element" || !isGeometryDeclarationCategory(consuming.category)))) return null;
  if (!"input".startsWith(memberPrefix) && !memberPrefix.startsWith("input.")) return null;
  // Authored construction inputs require a direct owner, not optional traversal.
  if (context.optional) return memberPrefix.startsWith("input.") ? [] : null;
  const moduleOwner = moduleOwnerIndexOf(compiled.statements, statementIndex);
  const declaration = moduleOwner === null
    ? createOrdinaryConstructionInputOwnerResolver(compiled.statements, namespace, context.authoredGeometrySelectors ? true : undefined)(
        context.elementToken, context.occurrenceIndex !== undefined, statementIndex
      )?.declaration
    : moduleNumericConstructionInputCompletionOwner(
        compiled, statementIndex, context.elementToken, context.occurrenceIndex !== undefined
      );
  const declaring = declaration?.statement;
  const owner=authoredConstructionInputInterface(declaring);
  if(!declaration||!owner){
    return memberPrefix.startsWith("input.") ? [] : null;
  }
  const element = compiled.sourceElementsByStatementIndex.get(declaration.statementIndex);
  const spec=owner.spec;
  const authored = (spec?.args ?? []).filter(argument => {
    const input = constructionInputMetadata(declaring, argument.arg, element);
    return input.kind === "number" && input.authored !== undefined;
  });
  if (authored.length === 0) return [];
  if (!memberPrefix.startsWith("input.")) {
    return [{ kind: "property", label: "input", identity: `${declaration.statementId}:input`, authoredNumericInput: "namespace" }];
  }
  const prefix = memberPrefix.slice("input.".length);
  return authored.filter(argument => argument.arg.startsWith(prefix)).map(argument => ({
    kind: "property",
    label: argument.arg,
    detail: "number",
    authoredNumericInput: "argument",
    identity: `${declaration.statementId}:input:${argument.arg}`
  }));
};

const sourceGeometryQualifiedMembers = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  qualifier: string,
  expectedGeometryKind?: DslGeometryReferenceKind
): DslCompletionCandidate[] | null => {
  const namespace = compiled.sourceLexicalNamespace;
  if (!namespace || statementIndex < 0) return null;
  const qualifierPath = parseDslReferenceToken(qualifier);
  const container = resolveSourceLexicalPath(namespace, statementIndex, qualifierPath);
  if (container.kind !== "resolved") return null;
  const scopeId = sourceNamespaceScopeIdForDeclaration(container.declaration);
  if (!scopeId) return null;
  const statement = compiled.statements[statementIndex];
  const allowMirrorGroups = statement?.kind === "element" && statement.type === "symmetricCopyLine" &&
    expectedGeometryKind === "lineReferenceList";
  if (namespace.namespaceTransition && container.declaration.kind === "namespace") {
    return namespace.allDeclarations.flatMap(declaration => {
      if (declaration.kind !== "geometry" || declaration.statementIndex===statementIndex) return [];
      const suffix = sourceNamedScopePath(compiled.statements, namespace, declaration.scopeId, scopeId);
      if (!suffix) return [];
      const path = [...suffix, declaration.name];
      const lookup = resolveSourceLexicalPath(namespace, statementIndex, {
        absolute: qualifierPath.absolute, segments: [...qualifierPath.segments, ...path]
      });
      if (lookup.kind !== "resolved" || lookup.declaration.statementId !== declaration.statementId) return [];
      return sourceGeometryCandidatesForDeclaration(formatDslReferencePath({absolute:false,segments:path}),
        declaration.statementId, declaration.statement, expectedGeometryKind);
    });
  }
  const members = namespace.declarationsByScope.get(scopeId) ?? [];
  return members
    .filter((declaration) => declaration.kind === "geometry" || (
      allowMirrorGroups && declaration.kind === "group" &&
      moduleOwnerIndexOf(compiled.statements, declaration.statementIndex) === moduleOwnerIndexOf(compiled.statements, statementIndex)
    ))
    .filter((declaration) => {
      const memberPath: DslReferencePath = {
        absolute: qualifierPath.absolute,
        segments: [...qualifierPath.segments, declaration.name]
      };
      const lookup = resolveSourceLexicalPath(namespace, statementIndex, memberPath);
      return lookup.kind === "resolved" && lookup.declaration.statementId === declaration.statementId;
    })
    .flatMap((declaration) => declaration.kind === "group"
      ? [{ kind: "geometry" as const, label: declaration.name, identity: declaration.statementId,
          sourceText: formatDslReferencePath({ absolute: false, segments: [declaration.name] }) }]
      : sourceGeometryCandidatesForDeclaration(declaration.name, declaration.statementId, declaration.statement, expectedGeometryKind));
};

const transformationRecipesFor = (
  compiled: CompiledDslDocument
): readonly TransformationRecipe[] => compiled.transformationRecipes ?? compiled.document?.transformationRecipes ?? [];

const authoredTransformationTargetCandidates = (
  compiled: CompiledDslDocument, statementIndex: number, endpoint: boolean, typedSelector: string,
  rankOwnerTypo?: true
): DslCompletionCandidate[] => {
  const namespace = compiled.sourceLexicalNamespace;
  if (!namespace || typedSelector.startsWith("@")) return [];
  const example = enclosingExampleIndex(compiled.statements, statementIndex);
  const allowed = (owner: number) => exampleAllowsTransformationOwner(compiled.statements, example, owner);
  const options = (label: string, identity: string): DslCompletionCandidate[] => (endpoint ? ["start", "end"] : [undefined])
    .map<DslCompletionCandidate>(key => {
      const sourceText = key ? `${label}#${key}` : label;
      return { kind: "geometry", label: sourceText, sourceText, identity: key ? `${identity}:${key}` : identity };
    })
    .filter(candidate => rankOwnerTypo || candidate.label.startsWith(typedSelector));
  const parsed = parseDslSourceReferenceAt(typedSelector, 0, typedSelector.length,
    { rolePostfix: true, allowIncompleteProperty: true });
  const reference = parsed.kind === "valid" && parsed.end === typedSelector.length ? parsed.reference : null;
  const firstPostfix = reference?.postfix?.[0];
  if (reference && firstPostfix?.kind === "member" && !firstPostfix.optional) {
    const prefix = reference.pathText;
    const lookup = resolveSourceLexicalPath(namespace, statementIndex, reference.path, { authoredRolePath: true });
    if (lookup.kind !== "resolved" || !allowed(lookup.declaration.statementIndex)) return [];
    const receiver = lookup.declaration;
    if (receiver.kind === "moduleInstance" && moduleOwnerIndexOf(compiled.statements, statementIndex) === null) {
      return moduleAuthoredTerminalMemberCandidates(compiled, statementIndex, prefix, null, true, true)
        .flatMap(member => member.identity ? options(`${prefix}.${member.label}`, member.identity) : []);
    }
    if (receiver.kind !== "extract") return [];
    const scope = sourceNamespaceScopeIdForDeclaration(receiver);
    return (scope ? namespace.declarationsByScope.get(scope) ?? [] : []).flatMap(entry => {
      const selected = resolveSourceGeneratedPart(namespace, receiver, entry.name);
      return selected.kind === "resolved" && selected.declaration.statementId === entry.statementId &&
        sourceGeometryCandidatesForDeclaration(entry.name, entry.statementId, entry.statement, "lineReference").length
        ? options(`${prefix}.${entry.name}`, entry.statementId) : [];
    });
  }
  const indexed = reference?.occurrenceIndex ?? null;
  const path = reference && (indexed !== null || reference.pathText.includes("::")) ? reference.path : null;
  const lookup = path ? resolveSourceLexicalPath(namespace, statementIndex, path, { authoredRolePath: true }) : null;
  const geometry = path && lookup?.kind === "resolved" && lookup.declaration.kind === "geometry" &&
    allowed(lookup.declaration.statementIndex) &&
    (indexed === null || isMaterializedForGroupTemplate(compiled.statements, lookup.declaration.statementIndex))
    ? sourceGeometryCandidatesForDeclaration(formatDslReferencePath(path), lookup.declaration.statementId, lookup.declaration.statement, "lineReference")
    : path ? [] : sourceGeometryDeclarations(compiled, statementIndex, "lineReference").filter(candidate => {
      const owner = resolveSourceLexicalDeclaration(namespace, statementIndex, candidate.label);
      return owner.kind === "resolved" && allowed(owner.declaration.statementIndex);
    });
  return geometry.flatMap(candidate => candidate.identity ? options(indexed === null
    ? candidate.label : `${candidate.label}[${indexed}]`, candidate.identity) : []);
};

const transformationTargetCandidates = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  operation: string,
  typedSelector: string,
  rankOwnerTypo?: true
): DslCompletionCandidate[] => {
  const endpoint = operation === "edge" || operation === "extend";
  if (compiled.stagedRootScalarReferenceRoles || (compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis)?.stagedRootScalarReferenceRoles) {
    return uniqueCandidates(authoredTransformationTargetCandidates(compiled, statementIndex, endpoint, typedSelector, rankOwnerTypo));
  }
  const kind: DslGeometryReferenceKind = endpoint ? "lineEndpointReference" : "lineReference";
  const geometry = sourceGeometryDeclarations(compiled, statementIndex, kind);
  if (typedSelector.startsWith("@")) return [];
  const parsed = parseDslSourceReferenceAt(typedSelector, 0, typedSelector.length, { allowIncompleteProperty: true });
  const indexed = parsed.kind === "valid" && parsed.reference.occurrenceIndex !== null ? parsed.reference : null;
  const owner = indexed ? formatDslReferencePath(indexed.path) : null;
  return uniqueCandidates(geometry).map((candidate) => {
    const label = indexed && owner && (candidate.label === owner || candidate.label.startsWith(`${owner}.`))
      ? `${owner}[${indexed.occurrenceIndex}]${candidate.label.slice(owner.length)}` : candidate.label;
    return { ...candidate, label, sourceText: label };
  });
};

const authoredGeometryPropertyCandidate = (
  property: NumericComputedGeometryProperty, identity: string, selected: readonly (string | number)[]
): DslCompletionCandidate[] => {
  const selectors = sourceNumericGeometryPropertySelectors(property);
  if (selectors.length <= selected.length || !selected.every((selector, index) => selectors[index] === selector)) return [];
  return [{ kind: "property", identity, label: selectors.slice(selected.length).map((selector, index) =>
    typeof selector === "number" ? `[${selector}]` : `${index ? "#" : ""}${selector}`).join("") }];
};

const authoredStyleCompletionCandidates = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  context: Extract<DslCompletionContext, { kind: "elementParameter" }>,
  prefix: string
): DslCompletionCandidate[] => {
  const selectors = context.authoredGeometrySelectors;
  const members = selectors?.length === 1 && selectors[0] === "style";
  if (!selectors || (selectors.length !== 0 && !members) || context.optional ||
      context.expectedGeometryEndpoint || (!members && !"style".startsWith(prefix))) return [];
  const namespace = compiled.sourceLexicalNamespace;
  if (!namespace) return [];
  const path = parseDslReferenceToken(context.elementToken);
  const ordinal = context.occurrenceIndex;
  let identity: string | undefined;
  if (context.authoredGeometryMember && ordinal === undefined) {
    identity = moduleAuthoredStyleDrawableIdentity(compiled, statementIndex, context.elementToken, context.authoredGeometryMember);
  }
  if (!identity) {
    const owner = moduleOwnerIndexOf(compiled.statements, statementIndex);
    const direct = resolveAuthoredSourceGeometryDeclaration(namespace, statementIndex, path, context.authoredGeometryMember);
    const generated = !direct && ordinal !== undefined && !context.authoredGeometryMember &&
      resolveSourceLexicalPath(namespace, statementIndex, path, { authoredRolePath: true }).kind === "undefined"
      ? indexedForGroupTemplateDeclarationsAt(namespace, compiled.statements, statementIndex, context.elementToken, owner).declarations
      : [];
    const declaration = direct ?? (generated.length === 1 ? generated[0] : undefined);
    if (declaration?.kind !== "geometry" || declaration.statement.kind !== "element" ||
        declaration.statement.construction === "mirrorCopy" ||
        moduleOwnerIndexOf(compiled.statements, declaration.statementIndex) !== owner ||
        declaration.statementIndex >= statementIndex ||
        (ordinal !== undefined && !isMaterializedForGroupTemplate(compiled.statements, declaration.statementIndex))) return [];
    if(ordinal!==undefined){
      if(!scalarCompletionOccurrenceOperandValid(compiled,statementIndex,ordinal))return [];
      const index=staticCopyOrdinal(ordinal),caller=copyControlOwner(compiled,statementIndex);
      const provider=index===null?null:proveStaticCopyOccurrence(compiled,declaration,index);
      const upperBound=authoredLiteralOccurrenceUpperBound(compiled,declaration.statementIndex);
      if(/^[-+]?\d+(?:\.\d+)?$/.test(ordinal)&&index===null)return [];
      if(index!==null&&upperBound!==null&&index>=upperBound)return [];
      if(index!==null&&caller&&provider&&!proveCompletedCopyPrefix(compiled,declaration.statementIndex,statementIndex,provider.loop,caller,index))return [];
    }
    identity = declaration.statementId;
  }
  const expected = context.expectedPropertyExpressionType??context.expectedScalarType;
  const keys = styleReadProperties().filter(({ type }) => !expected || isScalarExpressionTypeAssignable(type, expected));
  if (!keys.length) return [];
  return members ? keys.filter(({ name }) => name.startsWith(prefix)).map(({ name, type }) => ({
    kind: "property" as const, label: name, detail: type.kind === "optional" ? "string?" : type.kind,
    identity: `${identity}:style:${name}`
  })) : [{ kind: "property", label: "style", identity: `${identity}:style` }];
};

const sourceGeometryPropertyCandidates = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  elementToken: string,
  expectedType: ScalarType | null,
  authoredSelectors?: readonly (string | number)[],
  authoredMember?: string
) => {
  const namespace = compiled.sourceLexicalNamespace;
  if (!namespace || statementIndex < 0) return [];
  const path = parseDslReferenceToken(elementToken);
  if(!authoredMember&&expectedType?.kind==="number"){
    const lookup=resolveSourceLexicalPath(namespace,statementIndex,path,{authoredRolePath:true});
    if(lookup.kind==="resolved"&&lookup.declaration.kind==="typedDeclaration"&&
        moduleOwnerIndexOf(compiled.statements,lookup.declaration.statementIndex)===moduleOwnerIndexOf(compiled.statements,statementIndex)){
      const target=numericStaticTargetForGeometryValueStatement(lookup.declaration.statement);
      if(target)return numericGeometryPropertiesForStaticTarget(target).flatMap(property=>{
        const identity=`${lookup.declaration.statementId}:${property}`;
        return authoredSelectors?authoredGeometryPropertyCandidate(property,identity,authoredSelectors):
          [{kind:"property" as const,label:property,identity}];
      });
    }
  }
  const declaration = authoredSelectors
    ? resolveAuthoredSourceGeometryDeclaration(namespace, statementIndex, path, authoredMember)
    : (() => {
        const lookup = resolveSourceLexicalPath(namespace, statementIndex, path);
        return lookup.kind === "resolved" && lookup.declaration.kind === "geometry" ? lookup.declaration : null;
      })();
  if (!declaration && authoredMember && authoredSelectors && expectedType?.kind === "number") {
    return moduleAuthoredGeometryMemberNumericProperties(compiled, statementIndex, elementToken, authoredMember)
      .flatMap(({ property, identity }) => authoredGeometryPropertyCandidate(property, identity, authoredSelectors));
  }
  if (!declaration || declaration.statement.kind !== "element" || declaration.statement.construction === "mirrorCopy") return [];
  const elementType = dslStatementElementType(declaration.statement);
  if (!elementType) return [];
  if (expectedType?.kind === "number") {
    const element = compiled.sourceElementsByStatementIndex.get(declaration.statementIndex);
    const target = element
      ? numericGeometryStaticTargetForElementInDocument(
          element,
          [...compiled.sourceElementsByStatementIndex.values()]
        )
      : numericGeometryStaticTargetForConstruction(
          declaration.statement.category,
          declaration.statement.construction
        );
    return numericGeometryPropertiesForStaticTarget(target).flatMap(property => {
      const identity = `${declaration.statementId}:${property}`;
      return authoredSelectors ? authoredGeometryPropertyCandidate(property, identity, authoredSelectors)
        : [{ kind: "property" as const, label: property, identity }];
    });
  }
  if (expectedType?.kind !== "choice") return [];
  const element = compiled.sourceElementsByStatementIndex.get(declaration.statementIndex);
  if (!element) return [];
  return getParameterDefinitions(element)
    .filter((definition) => definition.kind === "choice")
    .filter((definition) => {
      const candidateType = scalarTypeForParameterDefinition(definition);
      return candidateType !== null && isScalarTypeAssignable(candidateType, expectedType);
    })
    .map((definition) => ({
      kind: "property" as const,
      label: definition.key,
      identity: `${declaration.statementId}:${definition.key}`
    }));
};

/** Indexed numeric properties need a proven collection or a lexical
 * statement-for template. A plain drawable is not an indexable receiver. */
const sourceIndexedGeometryPropertyCandidates = (
  compiled: CompiledDslDocument, statementIndex: number, elementToken: string, ordinal: string,
  selectors: readonly (string | number)[]
): DslCompletionCandidate[] => {
  const namespace = compiled.sourceLexicalNamespace;
  if (!namespace || moduleOwnerIndexOf(compiled.statements, statementIndex) !== null ||
      !/^\d+$/.test(ordinal) || !Number.isSafeInteger(Number(ordinal))) return [];
  const path = parseDslReferenceToken(elementToken);
  const lookup = resolveSourceLexicalPath(namespace, statementIndex, path, { authoredRolePath: true });
  const generated = lookup.kind === "undefined"
    ? indexedForGroupTemplateDeclarationsAt(namespace, compiled.statements, statementIndex, elementToken, null).declarations
    : [];
  const declaration = lookup.kind === "resolved" ? lookup.declaration : generated.length === 1 ? generated[0] : null;
  if (!declaration || declaration.statementIndex >= statementIndex ||
      moduleOwnerIndexOf(compiled.statements, declaration.statementIndex) !== null) return [];
  if (declaration.kind === "typedDeclaration" && declaration.statement.kind === "typedDeclaration") {
    const valueType = declaration.statement.valueType;
    const analysis = namespace.geometryArraySemanticAnalysis;
    if (!analysis || !isDslArrayValueType(valueType) || !isDslGeometryValueType(valueType.elementType)) return [];
    const collection = collectionValueSemanticForStatement(analysis, declaration.statementIndex);
    if (!collection?.value) return [];
    const length = collectionLengthForValueId(analysis, collection.statementId);
    if (length !== null && Number(ordinal) >= length) return [];
    const target = numericGeometryStaticTargetForModuleInterface(valueType.elementType.kind);
    return numericGeometryPropertiesForStaticTarget(target).flatMap(property =>
      authoredGeometryPropertyCandidate(property, `${collection.statementId}:occurrence:${ordinal}:${property}`, selectors));
  }
  if (declaration.kind !== "geometry" || declaration.statement.kind !== "element" ||
      declaration.statement.construction === "mirrorCopy" ||
      !isMaterializedForGroupTemplate(compiled.statements, declaration.statementIndex)) return [];
  const element = compiled.sourceElementsByStatementIndex.get(declaration.statementIndex);
  const target = element
    ? numericGeometryStaticTargetForElementInDocument(element, [...compiled.sourceElementsByStatementIndex.values()])
    : numericGeometryStaticTargetForConstruction(declaration.statement.category, declaration.statement.construction);
  return numericGeometryPropertiesForStaticTarget(target).flatMap(property =>
    authoredGeometryPropertyCandidate(property, `${declaration.statementId}:occurrence:${ordinal}:${property}`, selectors));
};

// An unfinished selector can suppress the Module semantic catalog, but the
// exact live extract head, Module header and lexical scope still prove a
// required parameter. Never take a parameter from a last-good body or by name alone.
const incompleteExtractModuleParameterEndpoints = (
  compiled: CompiledDslDocument, statementIndex: number, token: string, ordinal?: string
): DslCompletionCandidate[] => {
  if (statementIndex < 0 || compiled.moduleSemanticAnalysis) return [];
  const namespace = compiled.sourceLexicalNamespace;
  const ids = compiled.statementMap?.statementIdByStatementIndex;
  const headIndex = extractOperandLookupIndex(compiled.statements, statementIndex);
  const head = compiled.statements[headIndex];
  if (!namespace || !ids || head?.kind !== "extract" || head.declaration !== "extract") return [];
  const ownerIndex = moduleOwnerIndexOf(compiled.statements, headIndex);
  const owner = ownerIndex === null ? undefined : compiled.statements[ownerIndex];
  const ownerId = ownerIndex === null ? undefined : ids.get(ownerIndex);
  if (owner?.kind !== "moduleDefinition" || !ownerId) return [];
  const scope = [...namespace.scopeIndex.scopes.values()].find(candidate =>
    candidate.kind === "module" && candidate.openingStatementIndex === ownerIndex);
  if (!scope || new Set(owner.parameters.map(parameter => parameter.name)).size !== owner.parameters.length) return [];
  const lookup = resolveModuleLexicalPath({
    sourceNamespace: namespace, stableStatementIdByIndex: ids,
    parameterOverlays: [{ bodyScopeId: scope.id, value: owner,
      parameters: owner.parameters.map((value, index) => ({ index, name: value.name, value })) }]
  }, headIndex, parseDslReferenceToken(token));
  if (lookup.kind !== "parameter") return [];
  const type = lookup.parameter.value.valueType;
  const geometry = ordinal !== undefined && isDslArrayValueType(type) ? type.elementType : type;
  if ((ordinal !== undefined && (!isDslArrayValueType(type) || /^-\d+$/.test(ordinal))) ||
      !isDslGeometryValueType(geometry) || !isModuleGeometryInterfaceAssignable(geometry.kind, "path")) return [];
  return (["start", "end"] as const).map(label => ({
    kind: "property", label,
    identity: `module-parameter:${ownerId}:${lookup.parameter.index}${ordinal !== undefined ? `:occurrence:${ordinal}` : ""}:${label}`
  }));
};

const sourceGeometryEndpointCandidates = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  elementToken: string,
  occurrenceIndex?: string,
  stageMembers?: readonly string[],
  extractBoundary?: { member?: string }
): DslCompletionCandidate[] => {
  const namespace = compiled.sourceLexicalNamespace;
  if (!namespace || statementIndex < 0) return [];
  const path = parseDslReferenceToken(elementToken);
  const lexical = resolveSourceLexicalPath(namespace, statementIndex, path,
    extractBoundary ? { authoredRolePath: true } : {});
  const member = extractBoundary?.member;
  const generated = member ? resolveAuthoredSourceGeometryDeclaration(namespace, statementIndex, path, member) : null;
  const lookup = member ? (generated ? { kind: "resolved" as const, declaration: generated } : null) : lexical;
  if (lookup?.kind !== "resolved") return [];
  if (extractBoundary && (moduleOwnerIndexOf(compiled.statements, lookup.declaration.statementIndex) !== moduleOwnerIndexOf(compiled.statements, statementIndex) ||
      (member && occurrenceIndex !== undefined))) return [];
  if (lookup.declaration.kind === "geometry" && lookup.declaration.statement.kind === "element") {
    if (lookup.declaration.statement.construction === "mirrorCopy") return [];
    if (occurrenceIndex && !isMaterializedForGroupTemplate(compiled.statements, lookup.declaration.statementIndex)) return [];
    if (occurrenceIndex && /^-\d+$/.test(occurrenceIndex)) return [];
    const interfaceType = moduleGeometryInterfaceTypeOfElement(lookup.declaration.statement);
    if (!isModuleGeometryInterfaceAssignable(interfaceType, "path")) return [];
    const ownerElement = compiled.sourceElementsByStatementIndex.get(lookup.declaration.statementIndex);
    if (stageMembers && !ownerElement) return [];
    const stagePath = stageMembers && ownerElement
      ? resolveTransformationStageSelection({
          ownerId: ownerElement.id,
          useStatementIndex: statementIndex,
          members: stageMembers,
          recipes: transformationRecipesFor(compiled)
        })
      : null;
    if (stageMembers && (!stagePath || stagePath.propertyPath.length > 0)) return [];
    const identityPrefix = stagePath
      ? `${lookup.declaration.statementId}:stage:${stagePath.stagePath.join(".")}`
      : `${lookup.declaration.statementId}${occurrenceIndex ? `:occurrence:${occurrenceIndex}` : ""}`;
    return (["start", "end"] as const).map((label) => ({
      kind: "property" as const,
      label,
      identity: `${identityPrefix}:${label}`
    }));
  }
  if (lookup.declaration.kind === "typedDeclaration" && lookup.declaration.statement.kind === "typedDeclaration") {
    if (stageMembers) return [];
    const valueType = lookup.declaration.statement.valueType;
    if (occurrenceIndex) {
      if (!isDslArrayValueType(valueType) || !isDslGeometryValueType(valueType.elementType) ||
          !isModuleGeometryInterfaceAssignable(valueType.elementType.kind, "path")) return [];
      const analysis = namespace.geometryArraySemanticAnalysis;
      const collection = analysis ? collectionValueSemanticForStatement(analysis, lookup.declaration.statementIndex) : null;
      if (!analysis || !collection?.value) return [];
      const length = collectionLengthForValueId(analysis, collection.statementId);
      const numericIndex = /^-?\d+$/.test(occurrenceIndex) ? Number(occurrenceIndex) : null;
      if (numericIndex !== null && (numericIndex < 0 || (length !== null && numericIndex >= length))) return [];
      return (["start", "end"] as const).map((label) => ({
        kind: "property" as const,
        label,
        identity: `${lookup.declaration.statementId}:occurrence:${occurrenceIndex}:${label}`
      }));
    }
    if (!isDslGeometryValueType(valueType) || !isModuleGeometryInterfaceAssignable(valueType.kind, "path")) return [];
    const semanticValue = compiled.moduleSemanticAnalysis?.geometryValues.find(
      (value) => value.statementId === lookup.declaration.statementId
    );
    if (!semanticValue || (!semanticValue.backingTarget && !semanticValue.construction && !semanticValue.valueExpression)) return [];
    return (["start", "end"] as const).map((label) => ({
      kind: "property" as const,
      label,
      identity: `${lookup.declaration.statementId}:${label}`
    }));
  }
  return [];
};

const sourceCollectionLengthCandidates = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  elementToken: string,
  expectedType: ScalarType | null,
  optional?: boolean
) => {
  if (expectedType?.kind !== "number") return [];
  const namespace = compiled.sourceLexicalNamespace;
  if (!namespace) return [];
  const lookup = resolveSourceLexicalPath(namespace, statementIndex, parseDslReferenceToken(elementToken));
  if (lookup.kind !== "resolved" || lookup.declaration.kind !== "typedDeclaration") return [];
  if (optional !== undefined && (lookup.declaration.statement.kind !== "typedDeclaration" ||
      isDslOptionalValueType(lookup.declaration.statement.valueType) !== optional)) return [];
  const value = namespace.geometryArraySemanticAnalysis
    ? collectionValueSemanticForStatement(namespace.geometryArraySemanticAnalysis, lookup.declaration.statementIndex)
    : null;
  return value ? [{ kind: "property" as const, label: "length", identity: `${value.statementId}:length` }] : [];
};

const sourceRecordPropertyCandidates = (
  compiled: CompiledDslDocument | undefined,
  statementIndex: number,
  elementToken: string,
  position: number,
  optional?: boolean
) => {
  const namespace = compiled?.sourceLexicalNamespace;
  const records = namespace?.recordSemanticAnalysis;
  if (!namespace || !records || !compiled || statementIndex < 0) return [];
  const statement = compiled.statements[statementIndex];
  const selfOwner = elementToken === "self"
    ? records.definitionsByStatementIndex.get(statement?.kind === "recordComputedField"
      ? statement.enclosing?.statementIndex ?? -1 : statementIndex)
    : undefined;
  const selfDefinition = selfOwner?.computedFields?.some(({ source }) =>
    source.payloadPhysicalSpans?.initializer?.segments.some(segment => position >= segment.from && position <= segment.to)
  ) ? selfOwner : undefined;
  const lookup = selfDefinition ? null : resolveSourceLexicalPath(namespace, statementIndex, parseDslReferenceToken(elementToken));
  const value = lookup?.kind === "resolved" && lookup.declaration.kind === "recordValue"
    ? records.valuesByStatementId.get(lookup.declaration.statementId) : undefined;
  if (optional !== undefined && (selfDefinition ? optional : !value || isDslOptionalValueType(value.declaredValueType) !== optional)) return [];
  const definition = selfDefinition ?? recordLanguageDefinitionByIdentity(compiled,value?.typeIdentity);
  return definition ? recordLanguageFields(definition,"read").map((field) => ({
    kind: "property" as const,
    label: field.name,
    identity: `${definition.statementId}:${field.fieldIndex}`
  })) : [];
};

const sourceRecordTypeCandidates = (
  compiled: CompiledDslDocument | undefined,
  statementIndex: number,
  allowArrays = true
): DslCompletionCandidate[] => {
  const namespace = compiled?.sourceLexicalNamespace;
  const records = namespace?.recordSemanticAnalysis;
  if (!namespace || !records || statementIndex < 0) return [];
  return namespace.allDeclarations
    .filter((declaration) => declaration.kind === "recordDefinition")
    .filter((declaration) => {
      const lookup = resolveSourceLexicalDeclaration(namespace, statementIndex, declaration.name);
      return lookup.kind === "resolved" && lookup.declaration.statementId === declaration.statementId;
    })
    .flatMap(declaration=>{
      const definition=recordLanguageDefinitionForDeclaration(compiled,declaration);
      return definition?[
        {kind:"type" as const,label:declaration.name,identity:definition.statementId},
        ...(allowArrays?[{kind:"type" as const,label:`${declaration.name}[]`,identity:`${definition.statementId}:array`}]:[])
      ]:[];
    });
};

const sourceRecordTypeIdentity = (
  compiled: CompiledDslDocument | undefined,
  statementIndex: number,
  typeName: string | undefined
) => {
  const namespace = compiled?.sourceLexicalNamespace;
  const records = namespace?.recordSemanticAnalysis;
  if (!namespace || !records || statementIndex < 0 || !typeName) return null;
  const lookup = resolveSourceLexicalDeclaration(namespace, statementIndex, typeName);
  return lookup.kind === "resolved"?recordLanguageDefinitionForDeclaration(compiled,lookup.declaration)?.statementId??null:null;
};

const sourceRecordValueCandidates = (
  compiled: CompiledDslDocument | undefined,
  statementIndex: number,
  recordTypeIdentity: string,
  definitionRoot=false
): DslCompletionCandidate[] => {
  const namespace = compiled?.sourceLexicalNamespace;
  const records = namespace?.recordSemanticAnalysis;
  if (!namespace || !records || statementIndex < 0) return [];
  const root=definitionRoot?sourceAbsoluteRootScope(namespace,statementIndex):null;
  if(definitionRoot&&!root)return [];
  return namespace.allDeclarations.flatMap(declaration=>{
    if(declaration.kind!=="recordValue"||declaration.statementIndex===statementIndex||records.valuesByStatementId.get(declaration.statementId)?.typeIdentity!==recordTypeIdentity)return [];
    if(root){
      const path=exactDefinitionRootPath(compiled!,namespace,statementIndex,declaration,root);
      if(!path)return [];
      const label=formatDslReferencePath(path);
      return [{kind:"record" as const,label,sourceText:label,identity:declaration.statementId}];
    }
    const lookup=resolveSourceLexicalDeclaration(namespace,statementIndex,declaration.name);
    return lookup.kind==="resolved"&&lookup.declaration.statementId===declaration.statementId?[{kind:"record" as const,label:declaration.name,identity:declaration.statementId}]:[];
  });
};

const sourceRecordInitializerCandidates = (
  context: Extract<Exclude<DslCompletionContext, null>, { kind: "recordInitializer" }>,
  compiled: CompiledDslDocument | undefined,
  statementIndex: number,
  input: LogicalInput
): DslCompletionCandidate[] => {
  if (!compiled || !compiled.sourceLexicalNamespace || statementIndex < 0) return [];
  const namespace = compiled.sourceLexicalNamespace;
  const records = namespace.recordSemanticAnalysis;
  if (!records) return [];
  const typeLookup = resolveSourceLexicalDeclaration(namespace, statementIndex, context.recordTypeName);
  if (typeLookup.kind !== "resolved" || typeLookup.declaration.kind !== "recordDefinition") return [];
  const definition = recordLanguageDefinitionForDeclaration(compiled,typeLookup.declaration);
  if (!definition) return [];
  if(context.slot==="fieldValue")return [];
  if (context.slot==="label") {
    const first=(name:string)=>{const lookup=resolveSourceLexicalDeclaration(namespace,statementIndex,name);return lookup.kind==="resolved"?lookup.declaration:null;};
    if(!context.constructorSpelling||recordLanguageDefinitionForSpelling(compiled,context.constructorSpelling,first)?.statementId!==definition.statementId)return [];
    return recordLanguageFields(definition,"constructor",new Set(context.providedFieldNames))
      .map((field) => ({ kind: "argumentName" as const, label: field.name, identity: `${definition.statementId}:${field.fieldIndex}`, sourceText:(context.editWhitespace?.leading??"")+field.name+(context.editWhitespace?.trailing??"")+(context.existingColon?"":": ") }));
  }
  const values = sourceRecordValueCandidates(compiled, statementIndex, definition.statementId);
  const prefix = input.lineText.slice(context.from, input.localPosition);
  const constructorName = prefix.trim();
  const constructor = constructorName.length === 0 || definition.name.startsWith(constructorName)
    ? [{ kind: "recordConstructor" as const, label: definition.name, detail: "record constructor", identity: definition.statementId }]
    : [];
  return [...values, ...constructor];
};

const geometryValueForBinderCandidate = (
  compiled: CompiledDslDocument | undefined,
  position: number,
  statementIndex: number
): DslCompletionCandidate | null => {
  if (!compiled || statementIndex < 0) return null;
  const collectionAnalysis = compiled.sourceLexicalNamespace?.geometryArraySemanticAnalysis;
  const valueFor = [
    ...(collectionAnalysis?.genericValues ?? []),
    ...(collectionAnalysis?.values ?? [])
  ].find((candidate) => candidate.statementIndex === statementIndex && candidate.value?.kind === "map");
  const mapValue = valueFor?.value?.kind === "map" ? valueFor.value : null;
  const valueForBody = mapValue
    ? exactPhysicalSpan(compiled.spans, compiled.statements[statementIndex]!, mapValue.bodySpan)
    : null;
  const insideValueForBody = valueForBody?.segments.some((segment) => position >= segment.from && position <= segment.to) ?? false;
  if (!insideValueForBody || !mapValue) return null;
  return {
    kind: "binding",
    label: mapValue.binder,
    identity: mapValue.binderId,
    detail: typeof mapValue.sourceElementType === "string"
      ? `value-for binder: ${mapValue.sourceElementType}`
      : mapValue.sourceElementType.kind === "choice"
        ? `value-for binder: choice(${mapValue.sourceElementType.options.join(", ")})`
        : `value-for binder: ${mapValue.sourceElementType.kind}`
  };
};

const scalarCandidatesAt = (
  context: Exclude<DslCompletionContext, null>,
  input: LogicalInput,
  position: number,
  semantic: DslCompletionSemanticSnapshot | undefined,
  compiled: CompiledDslDocument | undefined,
  exact: boolean,
  statementIndex: number
) => {
  const analysisInfo = bindingAnalysisFor(semantic, compiled, exact, statementIndex);
  const deps = analysisInfo?.analysis;
  const insideModuleBody = compiled && exact && isInsideModuleSemanticStatement(compiled, position);
  const bindingDeps = deps
    ? {
        catalog: deps.catalog,
        entriesById: deps.entriesById,
        ...(analysisInfo.site ? { site: analysisInfo.site } : {}),
        // Module bindings are supplied by the overlay-aware Module owner below.
        ...(insideModuleBody ? { liveVisibleBindings: [] } : {}),
        includeOperators: true,
        ...(compiled&&exact?{resolvedOperands:scalarCompletionResolvedOperandTypes(compiled,statementIndex)}:{})
      }
    : null;

  const candidatesForPosition = (positionContext: ScalarExpressionCompletionContext) => {
    if (positionContext.kind === "operand" && (positionContext.expectedGeometryType || positionContext.expectedGeometryEndpoint)) {
      if (!compiled || !exact) return [];
      const sourceCandidates = sourceGeometryDeclarations(compiled, statementIndex, positionContext.expectedGeometryEndpoint
        ? "lineEndpointReference"
        : positionContext.expectedGeometryType === "point" ? "point"
        : positionContext.expectedGeometryType === "line" ? "strictLine" : "path");
      const moduleCandidates = moduleBodyReferenceCandidates(input, position, semantic, compiled, exact, statementIndex,
        null, positionContext.expectedGeometryType ?? "path");
      return uniqueCandidates([...sourceCandidates, ...moduleCandidates.flatMap(candidate => positionContext.expectedGeometryEndpoint
        ? ["start", "end"].map(endpoint => ({ ...candidate, label: `${candidate.label}.${endpoint}`, identity: `${candidate.identity}:${endpoint}` }))
        : [candidate])]);
    }
    if (positionContext.kind === "operand" && positionContext.expectedNamedReference) {
      if (positionContext.literalOnly || !compiled || !exact) return [];
      const scalars = bindingDeps ? typedBindingReferenceCandidates({
        ...bindingDeps, accepts: type => type !== null
      }).map(candidate => ({ kind: "binding" as const, label: candidate.name, identity: candidate.bindingId })) : [];
      if (positionContext.expectedNamedReference === "sourceName") return scalars;
      const namespace = compiled.sourceLexicalNamespace;
      const names = new Set(namespace?.allDeclarations.map(declaration => declaration.name));
      const geometry = namespace ? [...names].flatMap<DslCompletionCandidate>(name => {
        const span = { start: positionContext.from, end: positionContext.to };
        const owner = resolveLocalReferenceNameDeclaration(namespace, statementIndex, { kind: "reference", span, nameSpan: span, name });
        return owner?.kind === "geometry" ? [{ kind: "geometry" as const, label: name, identity: owner.statementId }]
          : owner?.statement.kind === "typedDeclaration" && isDslGeometryValueType(dslRequiredValueTypeOf(owner.statement.valueType))
            ? [{ kind: "binding" as const, label: name, identity: owner.statementId }] : [];
      }) : [];
      return uniqueCandidates([...scalars, ...geometry, ...moduleBodyReferenceCandidates(input, position, semantic, compiled, exact, statementIndex, null)]);
    }
    const candidates = bindingDeps
      ? scalarExpressionCandidates(positionContext, {...bindingDeps, ...(context.kind === "typedInitializer" && context.optionalInitializerStart ? {expectedBindingType:{kind:"optional" as const,valueType:context.declaredType}} : {})}).map(scalarCandidate)
      : scalarFallbackCandidates(positionContext);
    const binderCandidate = geometryValueForBinderCandidate(compiled, position, statementIndex);
    const withBinder = binderCandidate && !candidates.some((candidate) => candidate.kind === "binding" && candidate.label === binderCandidate.label)
      ? [...candidates, binderCandidate]
      : candidates;
    if (
      positionContext.kind !== "operand" ||
      positionContext.literalOnly ||
      !positionContext.expectedType
    ) return withBinder;
    const literalLabels = new Set(withBinder.filter((candidate) => candidate.kind === "literal").map((candidate) => candidate.label));
    const standardLiterals = positionContext.expectedType.kind === "number"
      ? ["0", "1"]
      : positionContext.expectedType.kind === "string"
        ? ['""']
        : [];
    return [
      ...withBinder,
      ...standardLiterals
        .filter((label) => !literalLabels.has(label))
        .map((label) => ({ kind: "literal" as const, label }))
    ];
  };

  if (context.kind === "typedInitializer" || context.kind === "conditionExpression") {
    const candidates = candidatesForPosition(context.positionContext);
    return context.kind === "typedInitializer" && context.optionalInitializerStart
      ? uniqueCandidates([...candidates, ...scalarFunctionCandidates({ kind: "optional", valueType: context.declaredType }).map(scalarCandidate)])
      : candidates;
  }
  if (context.kind === "propertyScalarValue") {
    if (context.propertyContext.kind === "expression") return candidatesForPosition(context.propertyContext.positionContext);
    if (context.propertyContext.kind === "booleanLiteral") {
      return [
        ...(bindingDeps ? typedBindingReferenceCandidates({...bindingDeps,accepts:type=>type?.kind==="boolean"}).map(candidate=>({kind:"binding" as const,label:candidate.name,identity:candidate.bindingId})) : []),
        ...scalarFunctionCandidates({ kind: "boolean" }).map(scalarCandidate),
        ...scalarLiteralCandidates({ kind: "boolean" }).map((candidate) => ({ kind: "literal" as const, label: candidate.label }))
      ];
    }
    if (!bindingDeps) return [];
    if (context.propertyContext.kind !== "reference") return [];
    const expectedType = context.propertyContext.expectedType;
    return typedBindingReferenceCandidates({
      ...bindingDeps,
      accepts: (type) => type !== null && isScalarTypeAssignable(type, expectedType)
    }).map((candidate) => ({ kind: "binding" as const, label: candidate.name, identity: candidate.bindingId }));
  }
  if (context.kind === "templateHole") {
    if (!bindingDeps) return [];
    const candidates = templateHoleScalarCandidates(input.lineText, context.contentSpan, input.localPosition, bindingDeps);
    const insideModuleBody = compiled && exact && isInsideModuleSemanticStatement(compiled, position);
    return candidates
      .filter((candidate) => !(insideModuleBody && candidate.kind === "reference"))
      .map(scalarCandidate);
  }
  return [];
};

const moduleCandidatesAt = (
  context: Exclude<DslCompletionContext, null>,
  input: LogicalInput,
  position: number,
  semantic: DslCompletionSemanticSnapshot | undefined,
  compiled: CompiledDslDocument | undefined,
  exact: boolean,
  statementIndex: number,
  recovery: DslCompletionRecoveryInput | undefined
) => {
  if (context.kind === "moduleQualifiedMember" && !context.authoredModuleMember && compiled && exact) {
    const authored = compiled.stagedRootScalarReferenceRoles ??
      (compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis)?.stagedRootScalarReferenceRoles;
    const sourceCandidates = sourceGeometryQualifiedMembers(
      compiled,
      statementIndex,
      context.qualifiedInstanceName,
      context.expectedGeometryKind
    );
    if (authored) {
      // :: traverses lexical namespaces, never a public Module instance
      // or a generated-part owner. Their authored completion lane uses dot.
      const namespace = compiled.sourceLexicalNamespace;
      const qualifier = namespace && resolveSourceLexicalPath(namespace, statementIndex,
        parseDslReferenceToken(context.qualifiedInstanceName), { authoredRolePath: true });
      if (qualifier?.kind !== "resolved" || qualifier.declaration.kind === "extract") return [];
      return (sourceCandidates ?? []).map(candidate => {
        if (context.expectedGeometryKind !== "lineEndpointReference") return candidate;
        const label = candidate.label.replace(/\.(start|end)$/, "#$1");
        return { ...candidate, label, sourceText: label };
      });
    }
    if (sourceCandidates !== null && sourceCandidates.length > 0) return sourceCandidates;
  }
  const moduleKind = context.kind === "moduleCallee"
    ? "callee"
    : context.kind === "moduleArgumentLabel"
      ? "label"
      : context.kind === "moduleArgumentValue"
        ? "value"
        : context.kind === "moduleQualifiedMember"
          ? "qualifiedMember"
          : "reference";
  const request = (
    semanticCompiled: CompiledDslDocument,
    semanticStatementIndex?: number,
    currentDefinitionParameters?: readonly ModuleCompletionParameterMetadata[]
  ) => {
    const expectedRecordTypeIdentity = context.kind === "moduleQualifiedMember"
      ? sourceRecordTypeIdentity(
        semanticCompiled,
        semanticStatementIndex ?? statementIndex,
        context.expectedRecordTypeName
      )
      : null;
    return moduleCompletionCandidates({
      compiled: semanticCompiled,
      cursorPosition: position,
      kind: moduleKind,
      sourceText: sourceTextForLogicalInput(input),
      logicalCursorPosition: input.localPosition,
      liveStatementText: input.lineText,
      ...(semanticStatementIndex !== undefined ? { statementIndex: semanticStatementIndex } : {}),
      ...(context.kind === "moduleArgumentLabel" || context.kind === "moduleArgumentValue" || context.kind === "moduleQualifiedMember"
        ? { argumentIndex: context.argumentIndex }
        : {}),
      ...(context.kind === "moduleArgumentValue" ? { argumentValueSpan: { start: context.from, end: context.to } } : {}),
      ...(input.authoring ? { usedArgumentNames: input.authoring.usedArgumentNames } : {}),
      ...(currentDefinitionParameters ? { currentDefinitionParameters } : {}),
      ...(context.kind === "moduleQualifiedMember" ? {
        qualifiedInstanceName: context.qualifiedInstanceName,
        ...(context.authoredModuleMember ? { authoredModuleMember: true as const } : {}),
        ...(context.targetSyntax ? { expectedGeometryInterfaceType: "path" as const } : {}),
        ...(context.expectedScalarType ? { expectedScalarType: context.expectedScalarType } : {}),
        ...(expectedRecordTypeIdentity ? { expectedRecordTypeIdentity } : {})
      } : {})
    }).flatMap((candidate) => context.kind === "moduleQualifiedMember" && context.targetSyntax && context.expectedGeometryKind === "lineEndpointReference"
      ? ["start", "end"].map((key) => ({ ...moduleCandidate(candidate), label: `${candidate.label}.${key}`, identity: `${candidate.identity}:${key}` }))
      : [moduleCandidate(candidate)]);
  };

  const sourceOnlyGeometryArrayContext = context.kind === "geometryArrayValue" || (
    context.kind === "moduleQualifiedMember" &&
    geometryArrayDeclarationCompletionContextAt(input.lineText, input.localPosition) !== null
  );

  // Exact semantic snapshots remain authoritative whenever they can answer.
  // Geometry-array completion is source-owned and remains available even when
  // a dirty array initializer makes Module semantic analysis fail closed.
  if (compiled && semantic && exact && (
    context.kind === "moduleCallee" ||
    context.kind === "moduleArgumentLabel" ||
    compiled.moduleSemanticAnalysis ||
    sourceOnlyGeometryArrayContext
  )) {
    const currentDefinitionParameters = context.kind === "moduleArgumentLabel"
      ? currentModuleDefinitionParametersAt(compiled, input, statementIndex, exact)
      : undefined;
    // An ordinary same-line Module call has no tolerant authoring envelope to
    // carry identity. If the exact compiled-instance proof cannot provide the
    // current definition, fail closed rather than falling through to semantic
    // or last-good Module parameter metadata.
    if (context.kind === "moduleArgumentLabel" && !input.authoring && !currentDefinitionParameters) return [];
    const candidates = request(compiled, statementIndex >= 0 ? statementIndex : undefined, currentDefinitionParameters);
    if (candidates.length > 0 || context.kind !== "moduleArgumentLabel" || !input.authoring) return candidates;
  }

  if (context.kind !== "moduleArgumentLabel") return [];
  const recovered = recoveredModuleStatementAt(recovery, position, statementIndex);
  return recovered
    ? request(recovered.compiled, recovered.statementIndex, recovered.currentDefinitionParameters)
    : [];
};

const statementIndexForAuthoring = (
  compiled: CompiledDslDocument | undefined,
  authoring: DslCallAuthoringContext | undefined,
  exact: boolean
) => {
  if (!compiled || !authoring || !exact) return -1;
  return compiled.statements.findIndex((statement) =>
    statement.documentRange.from === authoring.sourceOrderAnchor.statementRange.from
  );
};

const sourceTextForLogicalInput = (
  input: LogicalInput
) => input.map.source;

const moduleBodyReferenceCandidates = (
  input: LogicalInput,
  position: number,
  semantic: DslCompletionSemanticSnapshot | undefined,
  compiled: CompiledDslDocument | undefined,
  exact: boolean,
  statementIndex: number,
  expectedType: ScalarType | null,
  expectedGeometryInterfaceType?: "point" | "line" | "path",
  expectedScalarExpressionType?: ScalarExpressionType,
  requiresOptionalBinding?: true,
  coalesceOperand?: ScalarCoalesceOperand,
  typeProof?: ScalarOperandTypeProof
) => {
  if (!compiled || !semantic || !exact || !compiled.moduleSemanticAnalysis) return [];
  return moduleCompletionCandidates({
    compiled,
    cursorPosition: position,
    kind: "reference",
    sourceText: sourceTextForLogicalInput(input),
    logicalCursorPosition: input.localPosition,
    liveStatementText: input.lineText,
    expectedScalarType: expectedType,
    ...(expectedScalarExpressionType ? {expectedScalarExpressionType} : {}),
    ...(requiresOptionalBinding ? {requiresOptionalBinding,coalesceOperand} : {}),
    ...(typeProof?{typeProof}:{}),
    ...(expectedGeometryInterfaceType ? { expectedGeometryInterfaceType } : {}),
    ...(statementIndex >= 0 ? { statementIndex } : {}),
  }).map(moduleCandidate);
};

const rootInitializerValidityProof = new WeakMap<CompiledDslDocument, { position: number; proven: boolean }>();

/** Validate the rest of the exact current source with the ordinary compiler.
 * Fatal preflight diagnostics alone cannot rule out later semantic errors. */
const canCompleteEmptyRootNumericInitializer = (compiled: CompiledDslDocument, position: number): boolean => {
  const cached = rootInitializerValidityProof.get(compiled);
  if (cached?.position === position) return cached.proven;
  // Fatal preflight does not retain the exact graph/public-API catalog.
  // A file re-export needs that catalog even without a matching import.
  if (compiled.statements.some(statement => statement.kind === "import" || statement.kind === "fileReExport")) return false;
  const { source, sourceRevision } = compiled.spans.sourceMap;
  // This source never leaves the query. It only proves validity; the live
  // fatal document, scope, binding identities and replacement range stay put.
  const assignedStatementIds = new Map(compiled.sourceLexicalNamespace?.allDeclarations.map(
    declaration => [declaration.statementIndex, declaration.statementId] as const
  ));
  const probe = compileDslDocument(source.slice(0, position) + " 0" + source.slice(position), {
    ...sourceInterpretationFor(compiled), sourceRevision, assignedStatementIds
  });
  const proven = probe.document !== null && !probe.diagnostics.some(diagnostic => diagnostic.severity === "error");
  rootInitializerValidityProof.set(compiled, { position, proven });
  return proven;
};

/** Project only the authoritative lexical bindings of the live fatal source. */
const currentEmptyRootNumericInitializerBindings = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  position: number
): DslCompletionCandidate[] => {
  const namespace = compiled.sourceLexicalNamespace;
  const site = compiled.statements[statementIndex];
  if (compiled.document || !namespace ||
      site?.kind !== "typedDeclaration" || site.valueType?.kind !== "number" ||
      site.initializer.trim() !== "" || site.documentRange.to !== position) return [];
  const { scopeOfStatement, rootScopeId } = namespace.scopeIndex;
  if (scopeOfStatement.get(statementIndex) !== rootScopeId) return [];

  // Reject additional preflight errors before attempting semantic validation.
  const errors = compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error");
  if (!errors.length || errors.some(diagnostic =>
    diagnostic.code !== "empty-declaration-initializer" || diagnostic.line !== site.line
  )) return [];

  const names=new Set((namespace.declarationsByScope.get(rootScopeId)??[]).filter(declaration=>
    declaration.kind==="typedDeclaration"&&declaration.statement.kind==="typedDeclaration"&&declaration.statement.initializer.trim()!=="").map(row=>row.name));
  const candidates:DslCompletionCandidate[]=scalarBindingCompletions(names,name=>
    resolveSourceLexicalDeclaration(namespace,statementIndex,name),()=>null,{kind:"number"},statementIndex)
    .map(candidate=>({...moduleCandidate(candidate),identity:bindingIdForStableStatementId(candidate.identity!)}));
  return candidates.length && canCompleteEmptyRootNumericInitializer(compiled, position) ? candidates : [];
};

/** Recover the current catalog only when exactly one vacant scalar operand
 * prevents compilation. A single canonical scratch compile proves the rest
 * of the source; no candidate is compiled, no old snapshot is consulted. */
const currentVacantScalarOperandBindings = (compiled:CompiledDslDocument,statementIndex:number,position:number,context:Extract<ScalarExpressionCompletionContext,{kind:"operand"}>):DslCompletionCandidate[] => {
  const namespace=compiled.sourceLexicalNamespace,site=compiled.statements[statementIndex];
  if(compiled.document||!namespace||!site||!context.typeProof||context.from!==context.to||
     compiled.statements.some(statement=>statement.kind==="import"||statement.kind==="fileReExport"))return [];
  const errors=compiled.diagnostics.filter(diagnostic=>diagnostic.severity==="error");
  if(!errors.length||errors.some(diagnostic=>!["missing-operand","empty-declaration-initializer"].includes(diagnostic.code??"")||diagnostic.line!==site.line))return [];
  if(site.kind==="typedDeclaration"&&site.valueType?.kind==="number"&&site.initializer.trim()==="")return []; // existing canonical empty-number receipt
  const ids=new Map(namespace.allDeclarations.map(declaration=>[declaration.statementIndex,declaration.statementId]));
  const ownerIndex=moduleOwnerIndexOf(compiled.statements,statementIndex),header=ownerIndex===null?undefined:compiled.statements[ownerIndex];
  const ownerId=ownerIndex===null?undefined:ids.get(ownerIndex);
  const overlay=header?.kind==="moduleDefinition"&&ownerId?[{bodyScopeId:`module:${ownerId}`,value:header,
    parameters:header.parameters.map((value,index)=>({index,name:value.name,value}))}]:[];
  const resolve=(name:string):ScalarExpressionType|null=>{
    const lookup=resolveModuleLexicalPath({sourceNamespace:namespace,stableStatementIdByIndex:ids,parameterOverlays:overlay},statementIndex,parseDslReferenceToken(name));
    if(lookup.kind==="parameter")return scalarExpressionTypeOfDslValueType(lookup.parameter.value.valueType);
    if(lookup.kind==="iteration")return lookup.valueType?scalarExpressionTypeOfDslValueType(lookup.valueType):{kind:"number"};
    if(lookup.kind==="resolved"&&lookup.declaration.statement.kind==="typedDeclaration"&&lookup.declaration.statementIndex!==statementIndex)return scalarExpressionTypeOfDslValueType(lookup.declaration.statement.valueType);
    return null;
  };
  const typeProof={...context.typeProof,resolvedOperands:scalarCompletionResolvedOperandTypes(compiled,statementIndex,context.typeProof.ast)};
  const accepts=scalarOperandTypeAcceptance(typeProof,resolve);if(!accepts)return [];
  const examples:{type:ScalarExpressionType;text:string}[]=[{type:{kind:"boolean"},text:"true"},{type:{kind:"number"},text:"0"},{type:{kind:"string"},text:'""'}];
  const root=dslRequiredValueTypeOf(context.typeProof.rootType);
  if(root?.kind==="choice"&&root.options.length)examples.push({type:root,text:`@${root.options[0]}`});
  for(const example of [...examples])if(example.type.kind!=="optional")examples.push({type:{kind:"optional",valueType:example.type},text:"none"});
  const sample=examples.find(example=>accepts(example.type));if(!sample)return [];
  // `none` without a complete optional context is not a valid typed value.
  // Use one currently visible compatible optional declaration as the scratch
  // witness instead (not a compile per possible completion candidate).
  const sampleText=sample.type.kind==="optional"?[...new Set([...namespace.allDeclarations.map(row=>row.name),...(header?.kind==="moduleDefinition"?header.parameters.map(row=>row.name):[])])].find(name=>accepts(resolve(name))):sample.text;
  if(!sampleText)return [];
  const {source,sourceRevision}=compiled.spans.sourceMap;
  const scratch=source.slice(0,position)+sampleText+source.slice(position);
  const probe=compileDslDocument(scratch,{...sourceInterpretationFor(compiled),sourceRevision,assignedStatementIds:ids});
  if(!probe.document||probe.diagnostics.some(diagnostic=>diagnostic.severity==="error")||probe.statements.length!==compiled.statements.length)return [];
  if(ownerId)return moduleCompletionCandidates({compiled:probe,cursorPosition:position,kind:"reference",statementIndex,
    expectedScalarType:context.expectedType,typeProof}).filter(candidate=>candidate.kind==="binding").map(moduleCandidate);
  const analysis=probe.bindingAnalysis,scopeId=exactScopeIdFor(analysis,statementIndex);
  return analysis&&scopeId?scalarExpressionCandidates({...context,typeProof},{catalog:analysis.catalog,entriesById:analysis.entriesById,
    site:{scopeId,statementIndex},includeOperators:false}).filter(candidate=>candidate.kind==="reference").map(scalarCandidate):[];
};

const completionCategoriesWithReferencePrefix = new Set([
  "parameter",
  "moduleReference",
  "moduleArgumentValue",
  "typedInitializer",
  "conditionExpression",
  "propertyScalarValue",
  "templateHole",
  "geometryArrayValue"
]);

/** Shared Value/source replacement range projection for reference-like lanes. */
export const dslCompletionReplacementRangeFor = (
  text: string,
  from: number,
  to: number,
  category: string
): DslCompletionRange => {
  // Keep a typed choice marker outside the editable option name. Existing
  // classifiers already return member-only ranges for `.`/`::` references.
  if (from < to && text[from] === "@" && completionCategoriesWithReferencePrefix.has(category)) from += 1;
  return { from, to };
};

const extendIdentifierRange=(text:string,range:DslCompletionRange):DslCompletionRange=>({
  from:range.from,to:range.to+(text.slice(range.to).match(/^[\p{L}\p{N}_]+/u)?.[0].length??0)
});

const replacementRangeInLogicalText = (
  text: string,
  context: Exclude<DslCompletionContext, null>
): DslCompletionRange => dslCompletionReplacementRangeFor(text, context.from, context.to, context.kind);

/** Shared host-neutral insertion spelling consumed by Source and Preview adapters. */
export const dslCompletionInsertionTextFor = (
  candidate: DslCompletionCandidate,
  category: string,
  replacementRange: DslCompletionRange,
  normalizedSource: string
): string => {
  if (candidate.sourceText !== undefined) {
    return candidate.kind === "literal" && candidate.sourceText.startsWith("@") &&
      normalizedSource[replacementRange.from - 1] === "@"
      ? candidate.sourceText.slice(1)
      : candidate.sourceText;
  }
  if (candidate.kind === "type" && candidate.label === "choice") return "choice($0)";
  if (candidate.kind === "argumentName") return `${candidate.label}: `;
  return candidate.label;
};

const projectReplacementRange = (
  input: LogicalInput,
  range: DslCompletionRange
): DslCompletionRange | null => {
  if (input.layerGapPosition !== undefined) {
    return { from: input.layerGapPosition, to: input.layerGapPosition };
  }
  if (!input.statement) {
    return { from: input.lineStart + range.from, to: input.lineStart + range.to };
  }
  if (range.from === range.to) {
    const point = logicalOffsetToPhysical(input.map, input.statement, range.from);
    return point === null ? null : { from: point, to: point };
  }
  const span = physicalSpanForLogicalRange(input.map, input.statement, { start: range.from, end: range.to });
  if (!span || span.segments.length !== 1) return null;
  return span.segments[0];
};

const statementElementReferenceCandidates = (
  context: Extract<Exclude<DslCompletionContext, null>, { kind: "parameter" }>,
  compiled: CompiledDslDocument | undefined,
  statementIndex: number
) => {
  if (!compiled || context.parameter.definition.kind === "number") return [];
  const kind = dslGeometryReferenceKindForParameter(context.parameter);
  const candidates = kind ? sourceGeometryDeclarations(compiled, statementIndex, kind) : [];
  const authored = (compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis)?.stagedRootScalarReferenceRoles;
  if (!authored || kind !== "lineEndpointReference") return candidates;
  return candidates.map(candidate => {
    // These candidates are produced from proven line/path owners above.
    const label = candidate.label.replace(/\.(start|end)$/, "#$1");
    return { ...candidate, label, sourceText: label };
  });
};

const sourceScopeAtPosition = (
  compiled: CompiledDslDocument,
  namespace: NonNullable<CompiledDslDocument["sourceLexicalNamespace"]>,
  position: number,
  statementIndex: number
) => {
  // An unfinished declaration may not have a parsed statement yet. Locate
  // its body in the canonical scope tree, never in last-good editor ranges.
  let scopeId = namespace.scopeIndex.scopeOfStatement.get(statementIndex) ?? namespace.scopeIndex.rootScopeId;
  if (statementIndex < 0) {
    const followingIndex = compiled.statements.findIndex(statement => statement.documentRange.from > position);
    const followingScope = namespace.scopeIndex.scopeOfStatement.get(followingIndex);
    let depth = -1;
    for (const [id, scope] of namespace.scopeIndex.scopes) {
      if (scope.openingStatementIndex === null || scope.kind === "extract") continue;
      const opening = compiled.statements[scope.openingStatementIndex];
      const closing = compiled.statements[scope.exitStatementIndex];
      const scopeDepth = namespace.scopeIndex.scopeMetadataById.get(id)?.depth ?? 0;
      if (opening && position > opening.documentRange.to && (!closing || position < closing.documentRange.from) && scopeDepth > depth) {
        scopeId = id;
        depth = scopeDepth;
      }
    }
    // A following statement (including the parser's blockEnd/blockElse)
    // anchors gaps exactly, distinguishing then/else bodies at equal depth.
    if (followingScope) scopeId = followingScope;
  }
  return scopeId;
};

const queryCandidates = (
  context: Exclude<DslCompletionContext, null>,
  input: LogicalInput,
  position: number,
  semantic: DslCompletionSemanticSnapshot | undefined,
  compiled: CompiledDslDocument | undefined,
  exact: boolean,
  statementIndex: number,
  recovery: DslCompletionRecoveryInput | undefined,
  rankTransformationOwnerTypo?: true,
  namespaceTransition?: true
) => {
  if (context.kind === "keyword" && context.candidateKind === "literal") {
    return context.options.map((label) => ({ kind: "literal" as const, label }));
  }
  if (context.kind === "layerVisibilityOperand") {
    const literals = ["false", "true"].map(label => ({ kind: "literal" as const, label }));
    if (!compiled || !exact || statementIndex < 0 ||
        compiled.statements[statementIndex]?.kind !== "layerDeclaration") return literals.filter(candidate => candidate.label.startsWith(context.prefix));
    const namespace = compiled.sourceLexicalNamespace;
    if (!namespace) return literals.filter(candidate => candidate.label.startsWith(context.prefix));
    const ownerIndex = geometryArrayModuleOwnerIndexOf(compiled.statements, statementIndex);
    const owner = ownerIndex === null ? undefined : compiled.statements[ownerIndex];
    const ownerDeclaration = ownerIndex === null ? undefined
      : namespace.allDeclarations.find(declaration => declaration.statementIndex === ownerIndex);
    const bodyScopeId = ownerDeclaration ? `module:${ownerDeclaration.statementId}` : undefined;
    if (ownerIndex !== null && (owner?.kind !== "moduleDefinition" ||
        !bodyScopeId || !namespace.scopeIndex.scopes.has(bodyScopeId) ||
        new Set(owner.parameters.map(parameter => parameter.name)).size !== owner.parameters.length)) return [];
    const names = new Set([
      ...namespace.allDeclarations.filter(declaration => declaration.kind === "typedDeclaration").map(declaration => declaration.name),
      ...(owner?.kind === "moduleDefinition" ? owner.parameters.map(parameter => parameter.name) : [])
    ]);
    const pathPrefix = context.prefix.includes("::") ? context.prefix.slice(0, context.prefix.lastIndexOf("::") + 2) : "";
    const ids = new Map(namespace.allDeclarations.map(declaration => [declaration.statementIndex, declaration.statementId]));
    const candidates = [...names].flatMap((name): DslCompletionCandidate[] => {
      const label = pathPrefix + name;
      if (!label.startsWith(context.prefix)) return [];
      const token = parseDslSourceReferenceAt(label, 0, label.length);
      if (token.kind !== "valid" || token.end !== label.length) return [];
      const lookup = owner?.kind === "moduleDefinition" && bodyScopeId
        ? (() => {
          const resolved = resolveModuleLexicalPath({
            sourceNamespace: namespace, stableStatementIdByIndex: ids,
            parameterOverlays: [{
              bodyScopeId, value: owner, parameters: owner.parameters.map((value, index) => ({ name: value.name, index, value }))
            }]
          }, statementIndex, token.reference.path);
          return (resolved.kind === "parameter" || resolved.kind === "resolved") &&
            isModuleLookupVisibleWithinBody(namespace, resolved, bodyScopeId) ? resolved : null;
        })()
        : resolveSourceLexicalPath(namespace, statementIndex, token.reference.path);
      if (!lookup) return [];
      if (lookup.kind === "parameter") return lookup.parameter.value.valueType?.kind === "boolean"
        ? [{ kind: "binding", label, identity: `module-parameter:${ownerDeclaration!.statementId}:${lookup.parameter.index}` }] : [];
      if (lookup.kind !== "resolved" || lookup.declaration.kind !== "typedDeclaration" ||
          lookup.declaration.statement.kind !== "typedDeclaration" || lookup.declaration.statement.valueType?.kind !== "boolean") return [];
      const identity = bindingIdForStableStatementId(lookup.declaration.statementId);
      const entry = compiled.bindingAnalysis?.entriesById.get(identity);
      return entry?.status.kind === "invalid" ? [] : [{ kind: "binding", label, identity }];
    });
    return [...literals, ...candidates].filter(candidate => candidate.label.startsWith(context.prefix));
  }
  if (context.kind === "publicLayerMember" || context.kind === "exportLayerTarget") {
    const namespace = compiled?.sourceLexicalNamespace;
    if (!compiled || !exact || !namespace || statementIndex < 0) return [];
    if (context.kind === "publicLayerMember") {
      const statement = compiled.statements[statementIndex];
      if (statement?.kind !== "svg" && statement?.kind !== "print" && statement?.kind !== "layerDeclaration") return [];
      return moduleAuthoredPublicLayerCandidates(compiled, statementIndex, context.receiver)
        .filter(candidate => candidate.label.startsWith(context.prefix));
    }
    const statement = compiled.statements[statementIndex];
    const scope = namespace.scopeIndex.scopeOfStatement.get(statementIndex);
    if (statement?.kind !== "moduleExportBlock" || !scope || namespace.scopeIndex.scopes.get(scope)?.kind !== "module") return [];
    let layerScope = scope;
    if (context.groupPath !== undefined) {
      const parsed = parseDslSourceReferenceAt(context.groupPath, 0, context.groupPath.length);
      if (parsed.kind !== "valid" || parsed.end !== context.groupPath.length || parsed.reference.path.absolute ||
          parsed.reference.property !== null || parsed.reference.occurrenceIndex !== null) return [];
      const lookup = resolveSourceLexicalPathSegments(namespace, statementIndex, parsed.reference.path, { authoredRolePath: true });
      if (lookup.lookup.kind !== "resolved" || lookup.segments[0]?.scopeId !== scope ||
          lookup.segments.some(segment => segment.kind !== "group" && !(namespace.namespaceTransition && segment.kind === "namespace"))) return [];
      const child = sourceNamespaceScopeIdForDeclaration(lookup.lookup.declaration);
      if (!child) return [];
      layerScope = child;
    }
    if (compiled.diagnostics.some(diagnostic => diagnostic.severity === "error" &&
      ["missing-block", "module-definition-missing-block", "invalid-namespace-header", "unmatched-block-end"].includes(diagnostic.code ?? ""))) return [];
    return sourceLayerDeclarationsInScope(namespace, layerScope).filter(declaration => declaration.scopeId === layerScope &&
      declaration.name.startsWith(context.prefix)).map(declaration => ({
        kind: "layer" as const, label: declaration.name, identity: declaration.statementId,
        sourceText: formatDslReferencePath({ absolute: false, segments: [declaration.name] })
      }));
  }
  if (context.kind === "layerReference") {
    if (context.prefix === null || !compiled || !exact || !compiled.sourceLexicalNamespace) return [];
    const prefix = context.prefix;
    const namespace = compiled.sourceLexicalNamespace;
    const scopeId = sourceScopeAtPosition(compiled, namespace, position, statementIndex);
    // Missing/stray body delimiters make the intended lexical site uncertain.
    // Keep only the scope-independent builtin until the structure is repaired.
    const scopeIsUncertain = compiled.diagnostics.some(diagnostic => diagnostic.severity === "error" &&
      ["missing-block", "module-definition-missing-block", "invalid-namespace-header", "unmatched-block-end"].includes(diagnostic.code ?? ""));
    const declarations = scopeIsUncertain ? [] : sourceLayerDeclarationsInScope(namespace, scopeId);
    return [
      { kind: "layer" as const, label: "default", identity: DEFAULT_SOURCE_LAYER_ID, sourceText: "default" },
      ...declarations
        .filter(declaration => !compiled.diagnostics.some(diagnostic => diagnostic.severity === "error" &&
          diagnostic.line >= declaration.statement.line && diagnostic.line <= declaration.statement.endLine))
        .map(declaration => ({ kind: "layer" as const, label: declaration.name, identity: declaration.statementId,
          sourceText: formatDslReferencePath({ absolute: false, segments: [declaration.name] }) }))
    ].filter(candidate => candidate.label.startsWith(prefix));
  }
  if (context.kind === "transformCopyArgument") return userFacingTransformCopyArguments(namespaceTransition)
    .filter(arg => !context.used.has(arg.name))
    .map(arg => ({ kind: "argumentName" as const, label: arg.name, identity: arg.name }));
  if (context.kind === "knotArgument") return bezierKnotFields.filter(field => !context.used.has(field)).map(label => ({ kind: "argumentName" as const, label, identity: label }));
  if (context.kind === "keyword") return sewingStatementOptions(context.options, exact ? compiled : undefined, position)
    .map((label) => ({ kind: "keyword" as const, label }));
  if (context.kind === "modifierProperty") return context.options.map((label) => ({ kind: "property" as const, label }));
  if (context.kind === "modifierValue") {
    const metadata = modifierPropertyMetadata(context.property);
    const literals = metadata?.options.map((label) => ({ kind: "literal" as const, label })) ?? [];
    const expected = modifierConstExpectedType(context.property);
    const namespace = exact ? compiled?.sourceLexicalNamespace : undefined;
    if (!expected || !namespace || !compiled) return context.publicColorReceiver ? [] : literals;
    const ownerIndex = compiled.statements.findIndex(statement =>
      statement.kind === "modifierDefinition" && statement.line === context.modifierLine);
    if (ownerIndex < 0) return context.publicColorReceiver ? [] : literals;
    if (context.publicColorReceiver) {
      const analysis = compiled.moduleSemanticAnalysis;
      const palette = analysis && resolveSourceStylePaletteReceiver(namespace, ownerIndex,
        context.publicColorReceiver, analysis, compiled.moduleRuntimeContext);
      if (!palette) return [];
      return (palette.definition.sourceExportEntries ?? []).flatMap(slot => {
        const proof = resolveSourcePublicStyleColorConst(namespace, palette, slot.name);
        if (!proof || proof.slot !== slot || proof.backing.statement.kind !== "typedDeclaration" ||
            parseModifierConstLiteral(context.property, proof.backing.statement.initializer).kind !== "fixed") return [];
        return [{ kind: "binding" as const, label: slot.name,
          sourceText: formatDslReferencePath({ absolute: false, segments: [slot.name] }),
          identity: moduleSemanticTargetKey(publicSlotTarget(slot, palette.definition.statementId, palette.documentId)) }];
      });
    }
    const analysis = compiled.moduleSemanticAnalysis??compiled.sourceSemanticAnalysis;
    const ids = compiled.statementMap?.statementIdByStatementIndex??(analysis?new Map(namespace.allDeclarations.map(row=>[row.statementIndex,row.statementId])):undefined);
    const paintOwner=moduleOwnerIndexOf(compiled.statements,ownerIndex);
    const staticOptional=paintOwner!==null&&isStaticModulePaintOwner(compiled.statements,ownerIndex,paintOwner);
    const parameterProof = (name: string) => expected === "string" && analysis && ids
      ? resolveStyleModuleParameter(namespace, ids, analysis, ownerIndex, name) : undefined;
    const parameters: DslCompletionCandidate[] = expected === "string" && analysis && ids
      ? [...new Set(analysis.definitions.flatMap(definition => definition.parameters.map(parameter => parameter.name)))]
        .flatMap(name => {
          if (!modifierConstReference(context.property, name)) return [];
          const proof = parameterProof(name);
          if (proof?.kind !== "parameter"&&!(proof?.kind==="invalidType"&&staticOptional&&isOptionalModulePaintBinding(context.property,proof.slot.parameter.valueType,"parameter"))) return [];
          return [{ kind: "binding", label: name, identity: moduleSemanticTargetKey({
            kind: "moduleParameter", slot: {
              definitionStatementId: proof.slot.parameter.definitionStatementId,
              parameterIndex: proof.slot.parameter.parameterIndex
            }
          }) }];
        })
      : [];
    const constants: DslCompletionCandidate[] = namespace.allDeclarations.flatMap(declaration => {
      const statement = declaration.statement;
      if(statement.kind!=="typedDeclaration"||!modifierConstReference(context.property,declaration.name))return [];
      const optionalLocal=staticOptional&&paintOwner!==null&&statement.bindingKind==="const"&&moduleOwnerIndexOf(compiled.statements,declaration.statementIndex)===paintOwner&&isStaticModulePaintOwner(compiled.statements,declaration.statementIndex,paintOwner)&&isOptionalModulePaintBinding(context.property,statement.valueType,"localConst");
      if(optionalLocal){
        const definition=analysis?.definitions.find(item=>item.bodyStatements.some(row=>row.statementId===declaration.statementId));
        const seen=new Set<string>();
        const validPaint=(id:string):boolean=>{
          if(seen.has(id))return false;seen.add(id);
          const row=definition?.bodyStatements.find(item=>item.statementId===id);
          const owner=row&&compiled.statements[row.statementIndex];
          if(!row||owner?.kind!=="typedDeclaration"||[...compiled.diagnostics,...(analysis?.diagnostics??[])].some(d=>d.severity==="error"&&(d.statementIndex===row.statementIndex||d.line>=owner.line&&d.line<=owner.endLine)))return false;
          const sites=row.scalarExpressions.filter(site=>site.parameterKey===null),expression=sites.length===1?sites[0]!.expression:undefined;
          if(!expression?.type||!isScalarExpressionTypeAssignable(expression.type,{kind:"optional",valueType:{kind:"string"}}))return false;
          if(expression.ast.kind==="stringLiteral")return parseModifierConstLiteral(context.property,owner.initializer).kind==="fixed";
          if(expression.ast.kind==="reference"){
            const read=expression.references.length===1?expression.references[0]:undefined;
            if(read?.resolution!=="resolved"||!read.target)return false;
            if(read.target.kind==="moduleLocal")return validPaint(read.target.statementId);
          }
          return expression.references.every(read=>read.resolution==="resolved");
        };
        if(!validPaint(declaration.statementId))return [];
      }else if(statement.valueType?.kind!==expected||parseModifierConstLiteral(context.property,statement.initializer).kind==="error")return [];
      const proof = parameterProof(declaration.name);
      if (proof && proof.kind !== "other") return [];
      const resolution = resolveSourceLexicalDeclaration(namespace, ownerIndex, declaration.name);
      if (resolution.kind !== "resolved" || resolution.declaration.statementId !== declaration.statementId) return [];
      return [{ kind: "binding", label: declaration.name, identity: declaration.statementId }];
    });
    return [...literals, ...constants, ...parameters];
  }
  if (context.kind === "modifierReference") {
    const namespace = exact ? compiled?.sourceLexicalNamespace : undefined;
    if (!namespace || !compiled || (semantic?.sourceText !== undefined && compiled.spans.sourceMap.source !== semantic.sourceText) ||
      compiled.spans.sourceMap.sourceRevision !== semantic?.sourceRevision) return [];
    const index = statementIndexFor(compiled, position, exact);
    const scope = sourceScopeAtPosition(compiled, namespace, position, index);
    return sourceStyleDeclarationsInScope(namespace, compiled.statements, scope).map(definition => ({
      kind: "style" as const, label: definition.name, identity: definition.statementId, sourceText: definition.name
    }));
  }
  if (context.kind === "construction") return constructionCompletionCandidates(context.category).map((candidate) => ({ kind: "construction" as const, label: candidate.label, detail: candidate.detail, identity: candidate.label }));
  if (context.kind === "geometryValueInitializer") return pureGeometryValueConstructionCandidates(context.declaredType).map((candidate) => ({ kind: "construction" as const, label: candidate.label, detail: candidate.detail, identity: candidate.label }));
  if (context.kind === "argument") return argumentCompletionCandidates(context.spec, context.usedArgumentNames, namespaceTransition).map((candidate) => ({ kind: "argumentName" as const, label: candidate.label, detail: candidate.detail, identity: candidate.label }));
  if (context.kind === "transformationAs") return [];
  if (context.kind === "transformationStageName") return [];
  if (context.kind === "transformationTarget") {
    if (!compiled || !exact || statementIndex < 0) return [];
    return transformationTargetCandidates(compiled, statementIndex, context.operation, input.lineText.slice(context.from, context.to), rankTransformationOwnerTypo);
  }
  if (context.kind === "transformationStageReference") return [];
  if (context.kind === "declaredType") {
    const names = context.bindingKind === "const"
      ? dslTypedDeclarationTypeNames
      : dslTypedDeclarationTypeNames.filter((label) => !label.endsWith("[]"));
    return [
      ...names.map((label) => ({ kind: "type" as const, label, identity: label })),
      ...sourceRecordTypeCandidates(compiled, statementIndex, context.bindingKind === "const")
    ];
  }
  if (context.kind === "moduleParameterType") {
    return [
      ...dslModuleParameterTypeNames.map((label) => ({ kind: "type" as const, label, identity: label })),
      ...sourceRecordTypeCandidates(compiled, statementIndex)
    ];
  }
  if (context.kind === "recordInitializer") {
    if (input.lineText.slice(context.from, input.localPosition).trimStart().startsWith("@")) return [];
    const binderCandidate = geometryValueForBinderCandidate(compiled, position, statementIndex);
    if(context.slot==="fieldValue")return binderCandidate?[binderCandidate]:[];
    const sourceCandidates = [
      ...sourceRecordInitializerCandidates(context, compiled, statementIndex, input),
      ...(binderCandidate ? [binderCandidate] : [])
    ];
    if (!compiled || !exact || statementIndex < 0 || !isInsideModuleSemanticStatement(compiled, position)) return sourceCandidates;
    const typeIdentity=sourceRecordTypeIdentity(compiled,statementIndex,context.recordTypeName);
    if (!typeIdentity) return sourceCandidates;
    const moduleCandidates = moduleCompletionCandidates({
      compiled,
      cursorPosition: position,
      kind: "reference",
      sourceText: sourceTextForLogicalInput(input),
      logicalCursorPosition: input.localPosition,
      liveStatementText: input.lineText,
      statementIndex,
      expectedRecordTypeIdentity: typeIdentity,
      argumentValueSpan: { start: context.initializerFrom, end: context.initializerEnd }
    }).map(moduleCandidate);
    return moduleCandidates.length > 0 ? moduleCandidates : sourceCandidates;
  }
  if (context.kind === "numericLiteralOption") return context.options.map((label) => ({ kind: "argumentName" as const, label, identity: label }));
  if (context.kind === "moduleCallee" || context.kind === "moduleArgumentLabel" || context.kind === "moduleArgumentValue" || context.kind === "moduleQualifiedMember" || context.kind === "moduleReference") {
    return moduleCandidatesAt(context, input, position, semantic, compiled, exact, statementIndex, recovery);
  }
  if (context.kind === "geometryArrayValue") {
    if (input.lineText.slice(context.from, input.localPosition).trimStart().startsWith("@")) return [];
    const moduleCandidates = moduleCandidatesAt(context, input, position, semantic, compiled, exact, statementIndex, recovery);
    const binderCandidate = geometryValueForBinderCandidate(compiled, position, statementIndex);
    return binderCandidate ? [...moduleCandidates, binderCandidate] : moduleCandidates;
  }
  if (context.kind === "elementParameter") {
    if (!compiled || !exact) return [];
    if (context.authoredMemberAccess) {
      const namespace = compiled.sourceLexicalNamespace;
      if (!namespace || statementIndex < 0) return [];
      const optional = context.optional === true;
      const ids=compiled.statementMap?.statementIdByStatementIndex;
      if(!optional&&!context.authoredGeometryArray&&(!context.authoredGeometryMember||context.authoredGeometryMember==="loop")){
        const slots=loopMemberSourceCandidates(namespace,compiled.statements,ids,statementIndex,context.elementToken);
        if(slots.length){
          if(context.occurrenceIndex!==undefined&&!scalarCompletionOccurrenceOperandValid(compiled,statementIndex,context.occurrenceIndex))return [];
          const expected=context.expectedPropertyExpressionType??context.expectedScalarType;
          const eligible=slots.filter(slot=>{
            if(expected){
              const type=scalarExpressionTypeOfDslValueType(slot.valueType);
              return !!type&&isScalarExpressionTypeAssignable(type,expected);
            }
            if(context.authoredRecordTypeName){
              const required=dslRequiredValueTypeOf(slot.valueType),identity=sourceRecordTypeIdentity(compiled,statementIndex,context.authoredRecordTypeName);
              const consumer=compiled.statements[statementIndex];
              return !!identity&&isDslRecordValueType(required)&&required.identity===identity&&
                (!isDslOptionalValueType(slot.valueType)||consumer?.kind==="typedDeclaration"&&isDslOptionalValueType(consumer.valueType));
            }
            if(context.authoredGeometryValueType)return dslRequiredValueTypeOf(slot.valueType)?.kind===context.authoredGeometryValueType&&
              isDslOptionalValueType(slot.valueType)===(context.authoredGeometryValueOptional===true);
            return true;
          });
          if(context.authoredGeometryMember==="loop")return eligible.map(slot=>({kind:"binding" as const,label:slot.binderName,
            identity:slot.moduleDefinitionStatementIndex===null?slot.binderId:moduleSemanticTargetKey({kind:"moduleIteration",statementId:slot.binderOwnerStatementId}),detail:dslValueTypeName(slot.valueType)}));
          return eligible.length?[{kind:"property" as const,label:"loop",identity:`${eligible[0]!.templateStatementId}:loop`}]:[];
        }
      }
      if(context.occurrenceIndex!==undefined)return [];
      if (context.authoredGeometryArray) return moduleAuthoredGeometryArrayCandidates(
        compiled, statementIndex, context.elementToken, context.authoredGeometryArray
      ).map(moduleCandidate);
      if (context.authoredGeometryMember) return moduleAuthoredOrdinaryExportMemberCandidates(
        compiled, statementIndex, context.elementToken, context.authoredGeometryMember, optional, context.expectedScalarType
      ).map(moduleCandidate);
      const lookup = resolveSourceLexicalPath(namespace, statementIndex, parseDslReferenceToken(context.elementToken), { authoredRolePath: true });
      const followingGeometry = /^[\p{L}\p{N}_]*\??#/u.test(input.lineText.slice(context.to));
      const followingGuard = /^[\p{L}\p{N}_]*\?#/u.test(input.lineText.slice(context.to));
      if (lookup.kind === "resolved" && lookup.declaration.kind === "extract") {
        if (optional) return [];
        const owner = lookup.declaration;
        const scope = sourceNamespaceScopeIdForDeclaration(owner);
        return (scope ? namespace.declarationsByScope.get(scope) ?? [] : []).flatMap(entry => {
          const selected = resolveSourceGeneratedPart(namespace, owner, entry.name);
          return selected.kind === "resolved" && selected.declaration.statementId === entry.statementId
            ? [{ label: entry.name, kind: "geometry" as const, identity: entry.statementId }] : [];
        });
      }
      if (lookup.kind === "resolved" && lookup.declaration.kind === "moduleInstance") {
        if (optional) return [];
        return moduleAuthoredTerminalMemberCandidates(
          compiled, statementIndex, context.elementToken, context.expectedScalarType,
          followingGeometry || context.authoredGeometryValueType !== undefined, false, context.authoredGeometryValueType,
          followingGuard || context.authoredGeometryValueOptional === true
        ).map(moduleCandidate);
      }
      if (lookup.kind === "resolved" && lookup.declaration.kind === "geometry") return [];
      const records = sourceRecordPropertyCandidates(compiled, statementIndex, context.elementToken, position, optional);
      if (records.length > 0) return records;
      if (isInsideModuleSemanticStatement(compiled, position)) {
        const moduleRecords = moduleRecordFieldCompletions(compiled, statementIndex, context.elementToken, undefined, optional);
        if (moduleRecords.length > 0) return moduleRecords.map(moduleCandidate);
        const moduleCollections = moduleCollectionLengthCandidates(compiled, statementIndex, context.elementToken, undefined, optional);
        if (moduleCollections.length > 0) return moduleCollections.map(moduleCandidate);
      }
      return sourceCollectionLengthCandidates(compiled, statementIndex, context.elementToken, context.expectedScalarType, optional);
    }
    if (context.authoredGeometrySelectors) {
      const prefix = input.lineText.slice(context.from, input.localPosition);
      const selectors = context.authoredGeometrySelectors;
      if (context.optional) {
        // A guarded selector needs a proven optional geometry value, either
        // directly or through a field of the exact nominal Record owner.
        const namespace = compiled.sourceLexicalNamespace;
        if (!namespace || context.occurrenceIndex !== undefined ||
            context.expectedScalarType?.kind !== "number") return [];
        const path = parseDslReferenceToken(context.elementToken);
        const ids = compiled.statementMap?.statementIdByStatementIndex;
        const ownerIndex = moduleOwnerIndexOf(compiled.statements, statementIndex);
        const owner = ownerIndex === null ? undefined :
          namespace.allDeclarations.find(declaration => declaration.statementIndex === ownerIndex && declaration.statement.kind === "moduleDefinition");
        if (ownerIndex !== null && (!owner || owner.statement.kind !== "moduleDefinition" || !ids)) return [];
        const ownerScope = owner ? compiled.moduleSemanticAnalysis?.definitionsByStatementId.get(owner.statementId)?.bodyScopeId : undefined;
        if (owner && !ownerScope) return [];
        const lookup = ids ? resolveModuleLexicalPath({
          sourceNamespace: namespace, stableStatementIdByIndex: ids,
          parameterOverlays: ownerScope && owner?.statement.kind === "moduleDefinition" ? [{
            bodyScopeId: ownerScope, value: owner,
            parameters: owner.statement.parameters.map((value, index) => ({ index, name: value.name, value }))
          }] : []
        }, statementIndex, path) : resolveSourceLexicalPath(namespace, statementIndex, path);
        if (lookup.kind !== "resolved" && lookup.kind !== "parameter") return [];
        if (ownerScope && !isModuleLookupVisibleWithinBody(namespace, lookup, ownerScope)) return [];
        const type = lookup.kind === "parameter" ? lookup.parameter.value.valueType :
          lookup.declaration.statement.kind === "typedDeclaration" ? lookup.declaration.statement.valueType : null;
        let identity = lookup.kind === "parameter"
          ? `${lookup.definition.value.statementId}:parameter:${lookup.parameter.index}` : lookup.declaration.statementId;
        const memberName = context.authoredGeometryMember;
        if (memberName && lookup.kind === "resolved" && lookup.declaration.kind === "moduleInstance" &&
            !context.authoredGeometryMemberOptional) {
          return moduleAuthoredGeometryMemberNumericProperties(compiled, statementIndex, context.elementToken, memberName, true)
            .flatMap(({ property, identity }) => authoredGeometryPropertyCandidate(property, identity, selectors)
              .map(candidate => ({ ...candidate, label: candidate.label.replaceAll("#", "?#") })));
        }
        let geometry = isDslOptionalValueType(type) && isDslGeometryValueType(type.valueType) ? type.valueType : null;
        if (memberName) {
          const record = dslRequiredValueTypeOf(type);
          const guardedMember = context.authoredGeometryMemberOptional === true;
          if (!isDslRecordValueType(record) || isDslOptionalValueType(type) !== guardedMember || selectors.length !== 0) return [];
          const records = namespace.recordSemanticAnalysis;
          const typeIdentity = lookup.kind === "parameter"
            ? records?.moduleParameters.find(parameter => parameter.definitionStatementId === lookup.definition.value.statementId &&
                parameter.parameterIndex === lookup.parameter.index)?.typeIdentity
            : records?.valuesByStatementId.get(lookup.declaration.statementId)?.typeIdentity;
          const definition = recordLanguageDefinitionByIdentity(compiled,typeIdentity);
          const fields = definition ? recordLanguageFields(definition,"read").filter(field => field.name === memberName) : [];
          if (fields.length !== 1) return [];
          const field = fields[0]!;
          // The Record guard lifts its field once. A required Record supplies
          // no lift: in that case the field itself must be optional.
          if (!guardedMember && !isDslOptionalValueType(field.type)) return [];
          const fieldType = dslRequiredValueTypeOf(field.type);
          geometry = isDslGeometryValueType(fieldType) ? fieldType : null;
          identity += `:${field.identity.recordStatementId}:${field.identity.fieldIndex}`;
        }
        if (!geometry) return [];
        const target = numericGeometryStaticTargetForModuleInterface(geometry.kind);
        return numericGeometryPropertiesForStaticTarget(target).flatMap(property =>
          memberName && sourceNumericGeometryPropertySelectors(property).length !== 1 ? [] :
          authoredGeometryPropertyCandidate(property, `${identity}:${property}`, selectors).map(candidate => ({
            ...candidate, label: candidate.label.replaceAll("#", "?#")
          }))
        );
      }
      if (context.expectedGeometryEndpoint && selectors.length === 0) {
        if (context.authoredGeometryMember) {
          const exported = moduleAuthoredGeometryMemberEndpointCandidates(
            compiled, statementIndex, context.elementToken, context.authoredGeometryMember, context.occurrenceIndex
          ).map(moduleCandidate);
          return exported.length || !context.extractBoundaryEndpoint ? exported :
            sourceGeometryEndpointCandidates(compiled, statementIndex, context.elementToken, context.occurrenceIndex,
              undefined, { member: context.authoredGeometryMember });
        }
        const local = sourceGeometryEndpointCandidates(compiled, statementIndex, context.elementToken, context.occurrenceIndex,
          undefined, context.extractBoundaryEndpoint ? {} : undefined);
        if (local.length > 0 || (!context.extractBoundaryEndpoint && !isInsideModuleSemanticStatement(compiled, position))) return local;
        const module = moduleGeometryEndpointCandidates(
          compiled, statementIndex, context.elementToken, context.occurrenceIndex
        ).map(moduleCandidate);
        return module.length || !context.extractBoundaryEndpoint ? module :
          incompleteExtractModuleParameterEndpoints(compiled, statementIndex, context.elementToken, context.occurrenceIndex);
      }
      const style = authoredStyleCompletionCandidates(compiled, statementIndex, context, prefix);
      if (selectors.length === 1 && selectors[0] === "style") return style;
      const hasInputNamespace = selectors.length === 1 && selectors[0] === "input";
      const candidates = !context.authoredGeometryMember && (selectors.length === 0 || hasInputNamespace)
        ? sourceNumericConstructionInputCandidates(compiled, statementIndex, context, hasInputNamespace ? `input.${prefix}` : prefix)
        : null;
      if (hasInputNamespace) return candidates ?? [];
      if (context.occurrenceIndex !== undefined) {
        const properties = context.expectedScalarType?.kind === "number" && !context.authoredGeometryMember
          ? sourceIndexedGeometryPropertyCandidates(compiled, statementIndex, context.elementToken, context.occurrenceIndex, selectors)
          : [];
        return [...properties, ...style, ...(candidates ?? [])];
      }
      const properties = sourceGeometryPropertyCandidates(compiled, statementIndex, context.elementToken, context.expectedScalarType,
        selectors, context.authoredGeometryMember);
      if (!context.authoredGeometryMember && context.expectedScalarType?.kind === "number" &&
          isInsideModuleSemanticStatement(compiled, position)) {
        const moduleProperties = moduleGeometryPropertyCandidates(compiled, statementIndex, context.elementToken)
          .flatMap(candidate => candidate.identity && isNumericComputedGeometryProperty(candidate.label)
            ? authoredGeometryPropertyCandidate(candidate.label, candidate.identity, selectors) : []);
        return [...properties, ...moduleProperties, ...style, ...(candidates ?? [])];
      }
      return [...properties, ...style, ...(candidates ?? [])];
    }
    if (context.expectedGeometryEndpoint) {
      if (!context.expectedGeometryEndpointStageMembers) {
        const qualifiedCandidates = moduleQualifiedGeometryEndpointCandidates(
          compiled,
          statementIndex,
          context.elementToken,
          context.occurrenceIndex,
          undefined,
          statementIndex
        );
        if (qualifiedCandidates.length > 0) return qualifiedCandidates.map(moduleCandidate);
        if (isInsideModuleSemanticStatement(compiled, position)) {
          const moduleCandidates = moduleGeometryEndpointCandidates(compiled, statementIndex, context.elementToken, context.occurrenceIndex, {
            compiled,
            cursorPosition: position,
            kind: "qualifiedMember",
            sourceOrderIndex: statementIndex,
            liveStatementText: input.lineText,
            logicalCursorPosition: input.localPosition
          });
          if (moduleCandidates.length > 0) return moduleCandidates.map(moduleCandidate);
        }
      }
      return sourceGeometryEndpointCandidates(
        compiled,
        statementIndex,
        context.elementToken,
        context.occurrenceIndex,
        context.expectedGeometryEndpointStageMembers
      );
    }
    const propertyPrefix = input.lineText.slice(context.from, input.localPosition);
    const numericInputs = sourceNumericConstructionInputCandidates(compiled, statementIndex, context, propertyPrefix);
    if (numericInputs && propertyPrefix.startsWith("input.")) return numericInputs;
    const recordCandidates = sourceRecordPropertyCandidates(compiled, statementIndex, context.elementToken, position);
    if (recordCandidates.length > 0) return recordCandidates;
    const qualifiedCollectionCandidates = moduleQualifiedCollectionLengthCandidates(compiled, statementIndex, context.elementToken, undefined, statementIndex);
    if (qualifiedCollectionCandidates.length > 0) return qualifiedCollectionCandidates.map(moduleCandidate);
    const qualifiedRecordCandidates = moduleQualifiedRecordFieldCompletions(compiled, statementIndex, context.elementToken, undefined, statementIndex);
    if (qualifiedRecordCandidates.length > 0) return qualifiedRecordCandidates.map(moduleCandidate);
    if (isInsideModuleSemanticStatement(compiled, position)) {
      const moduleRecordCandidates = moduleRecordFieldCompletions(compiled, statementIndex, context.elementToken, {
        compiled,
        cursorPosition: position,
        kind: "qualifiedMember",
        sourceOrderIndex: statementIndex,
        liveStatementText: input.lineText,
        logicalCursorPosition: input.localPosition
      });
      if (moduleRecordCandidates.length > 0) return moduleRecordCandidates.map(moduleCandidate);
      const moduleCollectionCandidates = moduleCollectionLengthCandidates(compiled, statementIndex, context.elementToken, {
        compiled,
        cursorPosition: position,
        kind: "qualifiedMember",
        sourceOrderIndex: statementIndex,
        liveStatementText: input.lineText,
        logicalCursorPosition: input.localPosition
      });
      if (moduleCollectionCandidates.length > 0) return moduleCollectionCandidates.map(moduleCandidate);
      const moduleGeometryCandidates = moduleGeometryPropertyCandidates(compiled, statementIndex, context.elementToken, {
        compiled,
        cursorPosition: position,
        kind: "qualifiedMember",
        sourceOrderIndex: statementIndex,
        liveStatementText: input.lineText,
        logicalCursorPosition: input.localPosition
      });
      if (moduleGeometryCandidates.length > 0) return moduleGeometryCandidates.map(moduleCandidate);
    }
    const collectionCandidates = sourceCollectionLengthCandidates(compiled, statementIndex, context.elementToken, context.expectedScalarType);
    return collectionCandidates.length > 0
      ? collectionCandidates
      : [...sourceGeometryPropertyCandidates(compiled, statementIndex, context.elementToken, context.expectedScalarType), ...(numericInputs ?? [])];
  }
  if (context.kind === "typedInitializer" || context.kind === "conditionExpression" || context.kind === "propertyScalarValue" || context.kind === "templateHole") {
    return scalarCandidatesAt(context, input, position, semantic, compiled, exact, statementIndex);
  }
  if (context.kind === "parameter") {
    const referenceText = input.lineText.slice(context.from, input.localPosition).trimStart();
    if (compiled && exact) {
      const authored = (compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis)?.stagedRootScalarReferenceRoles;
      // A construction input can be a point on its own, but does not
      // supply the line/endpoint pair required by an endpoint consumer.
      if (!authored || context.parameter.definition.kind !== "lineEndpointReference") {
        const inputCandidates = sourceConstructionInputCandidates(compiled, statementIndex, referenceText, authored);
        if ((authored ? /^.+#input(?:#|$)/ : /^.+\.input(?:\.|$)/).test(referenceText)) return inputCandidates;
        if (inputCandidates.length > 0) {
          return uniqueCandidates([
            ...statementElementReferenceCandidates(context, compiled, statementIndex),
            ...inputCandidates
          ]);
        }
      }
    }
    if (context.parameter.definition.kind === "choice") {
      return (context.parameter.definition.choiceOptions ?? []).map((label) => ({
        kind: "literal" as const,
        label,
        identity: label,
        sourceText: `@${label}`
      }));
    }
    if (referenceText.startsWith("@")) return [];
    if (context.parameter.definition.kind === "number") {
      const literals = scalarLiteralCandidates({ kind: "number" }).map((candidate) => ({ kind: "literal" as const, label: candidate.label }));
      if (compiled && exact && isInsideModuleSemanticStatement(compiled, position)) return [];
      const analysisInfo = bindingAnalysisFor(semantic, compiled, exact, statementIndex);
      if (!analysisInfo) return literals;
      const accepts = (type: ScalarType | null) => type?.kind === "number";
      const deps = {
        catalog: analysisInfo.analysis.catalog,
        entriesById: analysisInfo.analysis.entriesById,
        ...(analysisInfo.site ? { site: analysisInfo.site } : {}),
        accepts
      };
      return [
        ...typedBindingReferenceCandidates(deps).map((candidate) => ({ kind: "binding" as const, label: candidate.name, identity: candidate.bindingId })),
        ...literals
      ];
    }
    if (context.copySource && compiled && exact) {
      const candidates = (kind: "point" | "path") => isInsideModuleSemanticStatement(compiled, position)
        ? moduleBodyReferenceCandidates(input, position, semantic, compiled, exact, statementIndex, null, kind)
        : sourceGeometryDeclarations(compiled, statementIndex, kind);
      return uniqueCandidates([...candidates("point"), ...candidates("path")]);
    }
    const references = compiled && exact && isInsideModuleSemanticStatement(compiled, position)
      ? moduleBodyReferenceCandidates(input, position, semantic, compiled, exact, statementIndex, null)
      : statementElementReferenceCandidates(context, compiled, statementIndex);
    return context.extractBoundary
      ? [...["start", "end"].map(label => ({ kind: "literal" as const, label })), ...references]
      : references;
  }
  return [];
};

const attachModuleDocumentation = (
  context: Exclude<DslCompletionContext, null>,
  input: LogicalInput,
  compiled: CompiledDslDocument | undefined,
  exact: boolean,
  statementIndex: number,
  candidates: readonly DslCompletionCandidate[]
): readonly DslCompletionCandidate[] => {
  const analysis = compiled?.moduleSemanticAnalysis ?? compiled?.sourceSemanticAnalysis;
  if (!compiled || !analysis || !exact || statementIndex < 0) return candidates;
  const authoredModuleMember = context.kind === "elementParameter" &&
    context.authoredMemberAccess && !context.authoredGeometryMember ? context.elementToken : undefined;
  if (
    context.kind !== "moduleCallee" &&
    context.kind !== "moduleArgumentLabel" &&
    context.kind !== "moduleQualifiedMember" && !authoredModuleMember
  ) return candidates;

  const documentation = moduleLanguageDocumentationAuthority(compiled);
  const withDocumentation = (
    candidate: DslCompletionCandidate,
    value: ModuleDocumentation | null
  ): DslCompletionCandidate => value ? { ...candidate, documentation: value } : candidate;

  if (context.kind === "moduleCallee") {
    return candidates.map((candidate) => {
      if (candidate.kind !== "module" || !candidate.identity) return candidate;
      const definition = documentation.candidateDefinition(candidate.identity);
      return definition ? withDocumentation(candidate,documentation.definition(definition)) : candidate;
    });
  }

  if (context.kind === "moduleArgumentLabel") {
    const parameters = currentModuleDefinitionParametersAt(compiled, input, statementIndex, true);
    if (!parameters) return candidates;
    return candidates.map((candidate) => {
      if (candidate.kind !== "argumentName") return candidate;
      const parameter = parameters.find((entry) => entry.name === candidate.label);
      if (!parameter) return candidate;
      const definition=languageModuleDefinitionForIdentity(compiled,parameter.definitionStatementId,parameter.definitionIdentity);
      return definition?withDocumentation(candidate,documentation.parameter(definition,parameter)):candidate;
    });
  }

  const receiver = context.kind === "moduleQualifiedMember" ? context.qualifiedInstanceName : authoredModuleMember;
  const namespace = compiled.sourceLexicalNamespace;
  if (!namespace || !receiver) return candidates;
  const qualifier = resolveSourceLexicalPath(
    namespace,
    statementIndex,
    parseDslReferenceToken(receiver),
    authoredModuleMember ? { authoredRolePath: true } : {}
  );
  if (qualifier.kind !== "resolved" || qualifier.declaration.kind !== "moduleInstance") return candidates;
  const instance = analysis.instancesByStatementId.get(qualifier.declaration.statementId);
  const definition = languageModuleDefinitionForInstance(compiled,instance);
  if (!definition) return candidates;

  return candidates.map((candidate) => {
    if (candidate.kind !== "binding" && candidate.kind !== "geometry" && candidate.kind !== "record") return candidate;
    const exported = definition.exports.find((entry) => entry.name === candidate.label &&
      candidate.identity===exportIdentityForCandidate(compiled,definition,entry));
    if (!exported) return candidate;
    return withDocumentation(candidate,documentation.exported(definition,exported));
  });
};

/**
 * Query source completion semantics without importing an editor host.
 *
 * The query never evaluates geometry and never ranks/truncates the result.
 * Layer references apply their lexical eligibility and name-prefix filter here.
 * If a semantic snapshot is not proven current, syntax candidates
 * remain available while source-semantic candidates are omitted.
 */
export const queryDslCompletion = ({ source, position, semantic, recovery: requestedRecovery, stagedAuthoredReferenceRoles: requestedAuthoredRoles, rankTransformationOwnerTypo }: DslCompletionQueryInput): DslCompletionQueryResult | null => {
  if (source.normalizedSource.includes("\r") || position < 0 || position > source.normalizedSource.length) return null;
  const exactLocalContext = semanticIsExact(source, semantic) ? semantic?.compiled
    : recoveryIsExact(source, requestedRecovery) ? requestedRecovery?.liveCompiled : undefined;
  const stagedAuthoredReferenceRoles = requestedAuthoredRoles ?? exactLocalContext?.stagedRootScalarReferenceRoles ??
    (exactLocalContext?.moduleSemanticAnalysis ?? exactLocalContext?.sourceSemanticAnalysis)?.stagedRootScalarReferenceRoles;
  const local = queryDslLocalArgumentCompletion(source, position, exactLocalContext, stagedAuthoredReferenceRoles);
  if (local) return {
    context: { kind: "keyword", ...local.range, options: local.names, candidateKind: "literal" },
    category: "keyword",
    replacementRange: local.range,
    candidates: local.names.map(label => ({ kind: "literal", label, detail: "number · earlier argument in this call" }))
  };
  const namespaceTransition = true;
  let modifierContext = dslModifierCompletionContextAt(source.normalizedSource, position, semantic?.compiled);
  if (namespaceTransition && modifierContext?.kind === "modifierProperty") {
    modifierContext = { ...modifierContext, options: modifierContext.options.filter(key => key !== "visible") };
  }
  if (namespaceTransition && modifierContext?.kind === "modifierValue" && modifierContext.property === "visible") return null;
  if (modifierContext) {
    if(modifierContext.kind==="modifierValue"&&(modifierContext.property==="color"||modifierContext.property==="fill")){
      const {property}=modifierContext,{from,to}=modifierContext.valueSpan??modifierContext;
      const raw=modifierContext.valueCode??source.normalizedSource.slice(from,to);
      if(raw.trimStart().includes("#")&&!raw.trimStart().startsWith("#")){
        const masked=source.normalizedSource.slice(0,from)+raw+source.normalizedSource.slice(to);
        const geometry=typedGeometryPropertyCompletionContextAt(masked,position,{start:from,end:to},{kind:"string"},true);
        const selectors=geometry?.authoredGeometrySelectors;
        if(geometry&&selectors&&(selectors.length===0||selectors.length===1&&selectors[0]==="style")){
          const coalesced=raw.slice(Math.max(0,geometry.to-from)).includes("??");
          const context={kind:"elementParameter" as const,...geometry,sigil:false,expectedScalarType:{kind:"string" as const},
            ...(property==="fill"||coalesced?{expectedPropertyExpressionType:{kind:"optional" as const,valueType:{kind:"string" as const}}}:{})};
          const compiled=semantic?.compiled,exact=semanticIsExact(source,semantic);
          const index=compiled?statementIndexFor(compiled,position,exact):-1;
          const prefix=source.normalizedSource.slice(geometry.from,position);
          const range=extendIdentifierRange(source.normalizedSource,geometry);
          const candidates=compiled&&exact&&index>=0?authoredStyleCompletionCandidates(compiled,index,context,prefix).filter(candidate=>{
            const suffix=raw.slice(range.to-from);
            // A namespace is itself a valid authoring step when its next
            // property is still absent. Completed reads must satisfy the
            // same paint grammar, including the full coalesce fallback.
            if(!selectors.length&&candidate.label==="style"&&!suffix.trim())return true;
            return Boolean(modifierStylePaintRead(property,raw.slice(0,range.from-from)+candidate.label+suffix));
          }):[];
          return {context,category:context.kind,replacementRange:range,candidates};
        }
        return null;
      }
    }
    return {
      context: modifierContext,
      category: modifierContext.kind,
      replacementRange: { from: modifierContext.from, to: modifierContext.to },
      candidates: queryCandidates(modifierContext, { lineText: "", localPosition: 0, lineStart: 0, lineNumber: 1, map: createLogicalStatementSourceMap(source), statement: null }, position, semantic, semantic?.compiled, semanticIsExact(source, semantic), -1, undefined)
    };
  }
  let strictInput = logicalInputAt(source, position, stagedAuthoredReferenceRoles);
  if (exactLocalContext && strictInput.statement && strictInput.layerGapPosition === undefined &&
      exactLocalContext.spans.sourceMap.source === source.normalizedSource &&
      exactLocalContext.spans.sourceMap.sourceRevision === source.sourceRevision) {
    const sewing = sewingCompletion(exactLocalContext, strictInput.lineText, strictInput.localPosition, position);
    if (sewing) return sewing;
  }
  const direct=semanticIsExact(source,semantic)?directModuleExportConstLogicalAt(source.normalizedSource,position,semantic?.compiled):null;
  if(direct){
    const offset=direct.offset??layerGapOffset(direct.map,direct.sub,position,stagedAuthoredReferenceRoles);
    if(offset!==null&&dslCompletionContextAt(direct.sub.logicalText,offset,false,stagedAuthoredReferenceRoles)?.kind==="layerReference"){
      strictInput={...strictInput,lineText:direct.sub.logicalText,localPosition:offset,map:direct.map,statement:direct.sub,
        layerGapPosition:direct.offset===null?position:undefined};
    }
  }
  const authoring = dslCallAuthoringContextAt(source, position, { sourceMap: strictInput.map });
  const strictStartsInBlockComment = strictInput.statement
    ? false
    : strictInput.map.lexicalLines[strictInput.lineNumber - 1]?.startsInBlockComment ?? false;
  const strictClassified=dslCompletionContextAt(strictInput.lineText,strictInput.localPosition,strictStartsInBlockComment,stagedAuthoredReferenceRoles);
  // A trailing physical whitespace slot can be trimmed out of tolerant
  // call authoring. The canonical Layer classifier has already proven
  // this exact declaration/header, so keep it ahead of the trimmed form.
  const strictContext=strictInput.statement||strictClassified?.kind==="layerReference"?strictClassified:null;
  const useAuthoringContext = Boolean(authoring && !strictContext);
  const input: LogicalInput = useAuthoringContext && authoring
    ? {
        lineText: authoring.logicalText,
        localPosition: authoring.logicalCursorPosition,
        lineStart: authoring.sourceOrderAnchor.statementRange.from,
        lineNumber: authoring.sourceOrderAnchor.statementRange.startLine,
        map: strictInput.map,
        statement: null,
        authoring
      }
    : strictInput;
  const startsInBlockComment = input.statement
    ? false
    : input.map.lexicalLines[input.lineNumber - 1]?.startsInBlockComment ?? false;
  const classifiedContext = useAuthoringContext && authoring
    ? dslCompletionContextAt(input.lineText, input.localPosition, false, stagedAuthoredReferenceRoles)
    : strictContext ?? dslCompletionContextAt(input.lineText, input.localPosition, startsInBlockComment, stagedAuthoredReferenceRoles);
  // The tolerant and strict argument classifiers share the same authored
  // call definition. If a nested call owns the caret, do not return the
  // enclosing construction's argument names through a different classifier.
  if(classifiedContext?.kind==="argument"&&authoring&&
     (authoring.kind!=="construction"||authoring.constructionSpec!==classifiedContext.spec))return null;
  let context = classifiedContext?.kind === "argument" && useAuthoringContext && authoring
    ? {
        ...classifiedContext,
        usedArgumentNames: new Set([
          ...classifiedContext.usedArgumentNames,
          ...authoring.usedArgumentNames
        ])
      }
    : classifiedContext;
  if (!context || (namespaceTransition && context.kind === "layerVisibilityOperand")) return null;
  const compiled = semantic?.compiled;
  const exact = semanticIsExact(source, semantic);
  const recovery = recoveryIsExact(source, requestedRecovery) ? requestedRecovery : undefined;
  const strictStatementIndex = statementIndexFor(compiled, position, exact);
  const statementIndex = strictStatementIndex >= 0
    ? strictStatementIndex
    : statementIndexForAuthoring(compiled, authoring ?? undefined, exact);
  let moduleScalarOperandRange:DslCompletionRange|null=null;
  let moduleArgumentGeometryInterface: "point"|"line"|"path"|null = null;
  let moduleArgumentRecordTypeIdentity:string|null=null;
  let moduleRecordLabelRange:DslCompletionRange|null=null;
  let moduleRecordOperandEdit:ReturnType<typeof recordIdentifierEditAt>=null;
  if (compiled && exact && (context.kind === "moduleArgumentValue" || context.kind === "moduleQualifiedMember") &&
      context.argumentIndex !== undefined) {
    const { lineText, localPosition } = input;
    const nesting = scanDslNesting(lineText);
    const open = [...nesting.topLevelPositions].find(index => index < localPosition && lineText[index] === "(" &&
      (nesting.matchedDelimiters.find(pair => pair.open.index === index)?.close.index ?? lineText.length) >= localPosition);
    if (open !== undefined) {
      const end = nesting.matchedDelimiters.find(pair => pair.open.index === open)?.close.index ?? lineText.length;
      const argument = scanCallArgs(lineText, { start: open + 1, end }).args[context.argumentIndex];
      if (argument?.key) {
        const parameters = currentModuleDefinitionParametersAt(compiled, input, statementIndex, exact);
        const parameter=parameters?.find(parameter => parameter.name === argument.key);
        const parameterKind=parameter?.type?.kind;
        const scalarParameter=scalarTypeOfDslValueType(parameter?.type);
        if(context.kind==="moduleArgumentValue"&&scalarParameter){
          const operand=scalarExpressionCompletionContextAt(lineText,localPosition,argument.valueSpan,scalarParameter,true);
          if(operand?.kind==="operand")moduleScalarOperandRange={from:operand.from,to:operand.to};
        }
        if(context.kind==="moduleArgumentValue"&&argument.valueSpan.start===context.from)moduleArgumentRecordTypeIdentity=parameter?.recordTypeIdentity??null;
        if(context.kind==="moduleArgumentValue"&&parameter?.recordTypeIdentity){
          const opener=lineText.indexOf("(",argument.valueSpan.start);
          if(opener>=argument.valueSpan.start&&opener<localPosition){
            const field=recordConstructorLabelContextAt(lineText,opener,argument.valueSpan.end,localPosition);
            if(field?.fieldLabel)moduleRecordLabelRange={from:field.from,to:field.to};
          }else {
            let operandStart=argument.valueSpan.start;while(operandStart>0&&/\s/.test(lineText[operandStart-1]??""))operandStart--;
            moduleRecordOperandEdit=recordIdentifierEditAt(lineText,operandStart,argument.valueSpan.end,localPosition,true);
          }
        }
        if(parameterKind==="point"||parameterKind==="line"||parameterKind==="path")moduleArgumentGeometryInterface=parameterKind;
        if (parameterKind === "point") {
          context = pointOffsetNumericCompletionAt(lineText, localPosition, argument.valueSpan) ?? context;
        }
        const expectedExpression=parameter?.optional&&scalarParameter?{kind:"optional" as const,valueType:scalarParameter}:scalarExpressionTypeOfDslValueType(parameter?.type);
        if(expectedExpression){
          const geometry=typedGeometryPropertyCompletionContextAt(lineText,localPosition,argument.valueSpan,
            scalarParameter??scalarTypeOfDslValueType(dslRequiredValueTypeOf(parameter?.type)),true);
          if(geometry?.authoredGeometrySelectors?.length===1&&geometry.authoredGeometrySelectors[0]==="style"){
            context={kind:"elementParameter",...geometry,sigil:false,expectedScalarType:scalarParameter,
              expectedPropertyExpressionType:expectedExpression};
            moduleScalarOperandRange=null;
          }
        }
      }
    }
  }
  let candidates: DslCompletionCandidate[] = queryCandidates(context, input, position, semantic, compiled, exact, statementIndex, recovery, rankTransformationOwnerTypo, namespaceTransition);
  const arrayContext=context.kind==="geometryArrayValue"?context:compiled&&exact&&context.kind==="moduleArgumentValue"
    ?moduleArgumentGeometryArrayContext(compiled,statementIndex,context.argumentIndex,{
      compiled,cursorPosition:position,kind:"value",statementIndex,argumentIndex:context.argumentIndex,
      logicalCursorPosition:input.localPosition,liveStatementText:input.lineText,sourceText:sourceTextForLogicalInput(input),
      argumentValueSpan:{start:context.from,end:context.to}
    }):null;
  const pointArrayMember=arrayContext?.mode==="member"&&arrayContext.expectedType.elementType==="point";
  const pointOperandWithEndpoints=pointArrayMember||context.kind==="moduleArgumentValue"&&moduleArgumentGeometryInterface==="point";
  if(stagedAuthoredReferenceRoles&&pointOperandWithEndpoints)candidates=candidates.map(candidate=>{
    const label=candidate.label.replace(/\.(start|end)$/, "#$1");
    return label===candidate.label?candidate:{...candidate,label,sourceText:label};
  });

  // Module scalar references are intentionally additive to ordinary scalar
  // candidates, but only through the existing source semantic Module owner.
  if (
    (context.kind === "typedInitializer" || context.kind === "conditionExpression" || context.kind === "propertyScalarValue" || context.kind === "templateHole") &&
    compiled && semantic && exact
  ) {
    const positionContext = context.kind === "typedInitializer" || context.kind === "conditionExpression"
      ? context.positionContext
      : context.kind === "propertyScalarValue" && context.propertyContext.kind === "expression"
        ? context.propertyContext.positionContext
        : null;
    const expected = context.kind === "typedInitializer"
      ? positionContext?.kind === "operand" ? positionContext.expectedType : null
      : context.kind === "conditionExpression"
        ? context.positionContext.kind === "operand" ? context.positionContext.expectedType : context.positionContext.kind === "operator" ? context.positionContext.rootType : null
        : context.kind === "propertyScalarValue"
          ? context.propertyContext.kind === "expression"
            ? context.propertyContext.positionContext.kind === "operand" ? context.propertyContext.positionContext.expectedType : context.propertyContext.positionContext.kind === "operator" ? context.propertyContext.positionContext.rootType : null
            : context.propertyContext.kind === "booleanLiteral" ? { kind: "boolean" as const } : context.propertyContext.expectedType
          : { kind: "string" as const };
    const moduleOperandContexts=context.kind==="templateHole"
      ? templateHoleScalarContexts(input.lineText,context.contentSpan,input.localPosition)
      : positionContext?[positionContext]:[];
    const moduleOperandRequests=moduleOperandContexts.length||context.kind==="templateHole"
      ? moduleOperandContexts.flatMap(site=>site.kind==="operand"&&!site.expectedGeometryType&&!site.expectedGeometryEndpoint
        ?[{expectedType:site.expectedType,literalOnly:site.literalOnly,requiresOptionalBinding:site.requiresOptionalBinding,coalesceOperand:site.coalesceOperand,typeProof:site.typeProof}]:[])
      :[{expectedType:expected,literalOnly:false,requiresOptionalBinding:undefined,coalesceOperand:undefined,typeProof:undefined}];
    candidates=uniqueCandidates([
      ...candidates,
      ...moduleOperandRequests.flatMap(({expectedType,literalOnly,requiresOptionalBinding,coalesceOperand,typeProof})=>
        moduleBodyReferenceCandidates(input,position,semantic,compiled,exact,statementIndex,expectedType,undefined,requiresOptionalBinding&&expectedType ? {kind:"optional",valueType:expectedType} : context.kind === "typedInitializer" && context.optionalInitializerStart ? {kind:"optional",valueType:context.declaredType} : undefined,requiresOptionalBinding,coalesceOperand,typeProof)
          .filter(candidate=>!literalOnly||candidate.kind==="literal")
      )
    ]);
  }

  if(context.kind==="typedInitializer"&&context.positionContext?.kind==="operand"&&compiled&&exact){
    candidates=uniqueCandidates([...candidates,...currentVacantScalarOperandBindings(compiled,statementIndex,position,context.positionContext)]);
  }

  if (context.kind === "typedInitializer" && context.positionContext?.kind === "operand" &&
      context.positionContext.expectedType?.kind === "number" && !context.positionContext.literalOnly &&
      context.from === context.to && compiled && exact &&
      compiled.spans.sourceMap.source === source.normalizedSource &&
      compiled.spans.sourceMap.sourceRevision === source.sourceRevision) {
    candidates = uniqueCandidates([
      ...candidates,
      ...currentEmptyRootNumericInitializerBindings(compiled, statementIndex, position),
      ...currentEmptyModuleNumericInitializerBindings(compiled, statementIndex, position).map(moduleCandidate)
    ]);
  }

  if (context.kind === "parameter" && context.parameter.definition.kind === "number" && compiled && semantic && exact) {
    candidates = uniqueCandidates([
      ...candidates,
      ...moduleBodyReferenceCandidates(input, position, semantic, compiled, exact, statementIndex, { kind: "number" })
        .filter((candidate) => candidate.kind === "binding")
    ]);
  }

  candidates = withoutMirrorCopyPreviewCandidates(
    compiled,
    attachModuleDocumentation(context, input, compiled, exact, statementIndex, candidates)
  );

  const recordWholeWhitespace=context.kind==="recordInitializer"&&context.slot==="whole"?context.editWhitespace:moduleRecordOperandEdit;
  if(recordWholeWhitespace&&(recordWholeWhitespace.leading||recordWholeWhitespace.trailing))candidates=candidates.map(candidate=>candidate.kind==="record"||candidate.kind==="recordConstructor"?{...candidate,sourceText:recordWholeWhitespace.leading+(candidate.sourceText??candidate.label)+recordWholeWhitespace.trailing}:candidate);
  const logicalRange = moduleRecordLabelRange&&candidates.length>0&&candidates.every(c=>c.kind==="argumentName")?moduleRecordLabelRange:moduleRecordOperandEdit&&candidates.some(c=>c.kind==="record"||c.kind==="recordConstructor")?{from:moduleRecordOperandEdit.from,to:moduleRecordOperandEdit.to}:moduleScalarOperandRange??replacementRangeInLogicalText(input.lineText, context);
  // The scalar classifier owns the prefix at the caret; insertion owns the
  // complete identifier token. Keep suffix characters outside adjacent
  // operators, template delimiters, and the next argument untouched.
  const scalarOperand=context.kind==="typedInitializer"||context.kind==="conditionExpression"||context.kind==="propertyScalarValue"||context.kind==="templateHole"||context.kind==="moduleArgumentValue"||context.kind==="parameter"&&context.parameter.definition.kind==="number";
  if(scalarOperand&&candidates.some(candidate=>candidate.kind==="binding")&&
     logicalRange.to===input.localPosition&&/^(?:[\p{L}_][\p{L}\p{N}_]*)?$/u.test(input.lineText.slice(logicalRange.from,input.localPosition))){
    const suffix=input.lineText.slice(logicalRange.to).match(/^[\p{L}\p{N}_]+/u)?.[0];
    logicalRange.to+=suffix?.length??0;
  }
  // A leading definition-root token is a real part of the reference, not a
  // disposable prefix. Project existing typed candidates through the same
  // exact lexical declaration/root lookup used by compilation.
  if(compiled&&exact&&compiled.sourceLexicalNamespace&&
      input.lineText.slice(logicalRange.from,logicalRange.to).startsWith("::")&&
      context.kind!=="moduleQualifiedMember"){
    const namespace=compiled.sourceLexicalNamespace;
    const root=sourceAbsoluteRootScope(namespace,statementIndex);
    const owner=root?namespace.scopeIndex.scopes.get(root):undefined;
    const ownerStatement=owner?.openingStatementIndex===null||owner?.openingStatementIndex===undefined?undefined:compiled.statements[owner.openingStatementIndex];
    // Explicit :: is not the same visibility operation as a bare name:
    // the shadowed definition-root declaration may be missing from the
    // existing relative candidates. Enumerate the same typed owners with
    // the exact absolute lexical proof, rather than re-labeling bare results.
    const geometryKindForInterface=(type:"point"|"line"|"path"):DslGeometryReferenceKind=>type==="line"?"strictLine":type;
    const geometryKind=context.kind==="parameter"?dslGeometryReferenceKindForParameter(context.parameter)
      :context.kind==="geometryValueInitializer"?geometryKindForInterface(context.declaredType)
      :arrayContext?.mode==="member"?geometryKindForInterface(arrayContext.expectedType.elementType)
      :context.kind==="moduleArgumentValue"&&moduleArgumentGeometryInterface?geometryKindForInterface(moduleArgumentGeometryInterface):null;
    const geometryKinds:DslGeometryReferenceKind[]=geometryKind?[geometryKind]:[];
    if(pointOperandWithEndpoints)geometryKinds.push("lineEndpointReference");
    const rooted:DslCompletionCandidate[]=geometryKinds.flatMap(kind=>sourceGeometryDeclarations(compiled,statementIndex,kind,true).map(candidate=>{
      const text=stagedAuthoredReferenceRoles&&kind==="lineEndpointReference"?candidate.label.replace(/\.(start|end)$/,"#$1"):candidate.label;
      return {...candidate,label:text,sourceText:text};
    }));
    const expectedRecordIdentity=context.kind==="recordInitializer"&&context.slot==="whole"
      ?sourceRecordTypeIdentity(compiled,statementIndex,context.recordTypeName)
      :context.kind==="moduleArgumentValue"?moduleArgumentRecordTypeIdentity:null;
    if(expectedRecordIdentity)rooted.push(...sourceRecordValueCandidates(compiled,statementIndex,expectedRecordIdentity,true));
    for(const candidate of candidates){
      if(!root||!candidate.identity||candidate.kind==="recordConstructor")continue;
      const sourceText=candidate.sourceText??candidate.label;
      const parsed=parseDslSourceReferenceAt(sourceText,0,sourceText.length,{rolePostfix:true});
      if(parsed.kind!=="valid"||parsed.end!==sourceText.length)continue;
      const ref=parsed.reference;
      const suffix=sourceText.slice(ref.pathRange.end);
      const declaration=namespace.allDeclarations.find(row=>[row.statementId,`statement:${row.statementId}`,`binding:${row.statementId}`].includes(candidate.identity!));
      if(declaration){
        if((candidate.kind==="geometry"||candidate.kind==="record")&&declaration.statementIndex===statementIndex)continue;
        const absolute=exactDefinitionRootPath(compiled,namespace,statementIndex,declaration,root,
          candidate.kind==="layer"?{terminalNamespace:"layer"}:candidate.kind==="style"?{terminalNamespace:"style"}:{});
        if(!absolute)continue;
        const text=formatDslReferencePath(absolute)+suffix;
        rooted.push({...candidate,label:text,sourceText:text});
      } else if(ownerStatement?.kind==="moduleDefinition"&&owner?.kind==="module"&&
          ref.path.segments.length===1&&candidate.identity===`module-parameter:${ref.path.segments[0]}`){
        const name=ref.path.segments[0]!;
        const ids=compiled.statementMap?.statementIdByStatementIndex;
        if(!ids)continue;
        const absolute={absolute:true,segments:[name]};
        const proof=resolveModuleLexicalPath({sourceNamespace:namespace,stableStatementIdByIndex:ids,
          parameterOverlays:[{bodyScopeId:owner.id,value:ownerStatement,parameters:ownerStatement.parameters.map((value,index)=>({name:value.name,index,value}))}]},
          statementIndex,absolute);
        if(proof.kind!=="parameter")continue;
        const text=formatDslReferencePath(absolute)+suffix;
        rooted.push({...candidate,label:text,sourceText:text});
      }
    }
    candidates=uniqueCandidates(rooted);
    const selector=parseDslSourceReferenceAt(input.lineText,logicalRange.from,input.lineText.length,{rolePostfix:true,allowIncompleteProperty:true});
    if(selector.kind==="valid")logicalRange.to=Math.max(logicalRange.to,selector.reference.pathRange.end);
  }
  if (stagedAuthoredReferenceRoles && (context.kind === "transformationTarget" ||
      (context.kind === "moduleQualifiedMember" && context.targetSyntax))) {
    const selector = parseDslSourceReferenceAt(input.lineText, logicalRange.from, input.lineText.length,
      { rolePostfix: true, allowIncompleteProperty: true });
    if (selector.kind === "valid" && selector.end >= logicalRange.to) logicalRange.to = selector.end;
  }
  if (context.kind === "elementParameter" && candidates.length > 0 &&
      candidates.every((candidate) => candidate.authoredNumericInput === "argument") &&
      input.lineText.slice(logicalRange.from, logicalRange.to).startsWith("input.")) {
    // Native completion ranks the label against this range. Keep the fixed
    // namespace outside it so only the member prefix is ranked/replaced.
    logicalRange.from += "input.".length;
  }
  const typedHead = candidates.find(candidate => candidate.moduleArgumentInstanceHead)?.moduleArgumentInstanceHead;
  const typedMember = context.kind === "moduleQualifiedMember" && context.authoredModuleMember &&
    context.argumentIndex !== undefined && isSingleAuthoredReferenceName(context.qualifiedInstanceName) &&
    compiled !== undefined && exact && isStaticModuleArgumentCompletionOwner(compiled, statementIndex);
  if (typedHead) logicalRange.to = typedHead.receiverEnd;
  if (!typedHead && (candidates.some((candidate) => candidate.authoredNumericInput) ||
      (context.kind === "parameter" && stagedAuthoredReferenceRoles && context.parameter.definition.kind === "lineEndpointReference") ||
      (context.kind === "elementParameter" && (context.authoredGeometrySelectors || context.authoredMemberAccess)) ||
      (context.kind === "moduleQualifiedMember" && context.authoredModuleMember))) {
    // The prefix ends at the caret for candidate selection. Applying the
    // candidate replaces the rest of that identifier, not adjacent syntax.
    logicalRange.to=extendIdentifierRange(input.lineText,logicalRange).to;
  }
  if (candidates.some(candidate => candidate.kind === "geometry" && /#(?:start|end)$/.test(candidate.sourceText ?? candidate.label))) {
    // A complete endpoint candidate replaces the complete authored endpoint
    // reference irrespective of how the operand was classified (array member,
    // Module argument, onLine, namespace, or explicit definition root).
    // Parse the path rather than assuming the caret is at the end of its
    // identifier. Consume only the exact endpoint suffix, never an adjacent
    // argument or a chained property such as #start#x.
    const selector = parseDslSourceReferenceAt(input.lineText, logicalRange.from, input.lineText.length,
      { rolePostfix: true, allowIncompleteProperty: true });
    const pathEnd = selector.kind === "valid" ? selector.reference.pathRange.end : logicalRange.to;
    const endpoint = input.lineText.slice(pathEnd).match(/^#(?:start|end)(?![\p{L}\p{N}_#])/u);
    if (endpoint) logicalRange.to = Math.max(logicalRange.to, pathEnd + endpoint[0].length);
  }
  if (compiled?.namespaceTransition && exact && context.kind === "moduleQualifiedMember" && !context.authoredModuleMember) {
    const namespace = compiled.sourceLexicalNamespace;
    const qualifier = namespace && resolveSourceLexicalPath(namespace, statementIndex,
      parseDslReferenceToken(context.qualifiedInstanceName));
    if (qualifier?.kind === "resolved" && qualifier.declaration.kind === "namespace") {
      // A namespace member candidate may itself contain several path segments.
      // Consume the entire existing member path, never its adjacent argument.
      const member = parseDslSourceReferenceAt(input.lineText, logicalRange.from, input.lineText.length,
        { rolePostfix: true, allowIncompleteProperty: true });
      if (member.kind === "valid") {
        logicalRange.to = Math.max(logicalRange.to, member.reference.pathRange.end);
        if (context.expectedGeometryKind === "lineEndpointReference" &&
            member.reference.property !== null) logicalRange.to = Math.max(logicalRange.to, member.end);
      }
    }
  }
  const replacementRange = input.authoring
    ? projectDslCallAuthoringRange(input.authoring, logicalRange)
    : projectReplacementRange(input, logicalRange);
  if (!replacementRange) return null;
  return {
    context,
    category: context.kind,
    replacementRange,
    ...(typedHead || typedMember ? { requireCurrentSavedGraph: true } : {}),
    candidates: uniqueCandidates(candidates)
  };
};

export type { SourceSnapshot } from "./logicalStatementSourceMap";
