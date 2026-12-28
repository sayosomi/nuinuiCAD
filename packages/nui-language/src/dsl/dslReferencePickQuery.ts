import { sewingKeywords } from "./dslSewingSyntax";
import { sewingPickSlotAt, type SewingPickSlot } from "./sewingReferencePick";
import { generatedNumericReferenceFieldsFor } from "./dslExtractDeclarationSchema";
import { numericVacancyMarkerMatches } from "./dslNumericVacancySource";
import { constructionArgumentSource,ordinaryConstructionArgumentState,ordinaryBlankReferenceArgumentSource,ordinaryBlankReferenceActivationRegion, ordinaryDirectReferenceActivationRegion } from "./dslConstructionArgumentSource";
import { pureConstructionReferenceSourceFor, pureConstructionSlotForTarget } from "./dslPureConstructionReferenceSource";
import { numericReferenceSourceSitesInStatement } from "./dslScalarGeometryCall";
import { staticModuleOccurrencesFor } from "./referencePickExampleOccurrenceScope";
import type { ModuleGeometryBuiltinArgumentSemantic } from "./moduleSemanticTypes";
import { geometryMeasurementSourcesInStatement, scanWholeGeometryMeasurement, isStaticMeasurementSourceOwner, type GeometryMeasurementBuiltin } from "./dslScalarGeometryCall";
import { geometryReferenceRoleForBuiltinParameter, directConstructionGeometryArgument, geometryReferenceRoleForConstructionArgument, geometryReferenceRoleForParameter, geometryReferenceRoleForValueType } from "./dslGeometryReferenceRole";
import { classifyDslCaretHit, preferredDslCaretHits } from "./dslCaretTarget";
import { referencePickStatementIdentityAt } from "./sourceOwnership";
export { referencePickStatementIdentityAt } from "./sourceOwnership";
import { occupiedStructuredSource, ordinaryConstructionDraftSource, structuredMarkersMatch, structuredReferenceSource } from "./dslStructuredReferenceSource";
import { bezierKnotAuthoringAt } from "./dslBezierKnots";
import type { StatementIdentity } from "../document/statementIdentity";
import { getBuiltinFunctionDefinition, type BuiltinParameterType } from "../scalars/builtinFunctions";
import {
  scalarExpressionCompletionContextAt
} from "../scalars/scalarExpressionPositionClassifier";
import { tokenizeScalarExpression, type ScalarExpressionToken } from "../scalars/expressionTokenizer";
import type { ScopeId } from "../scalars/lexicalScopeIndex";
import { scanCallArgs, matchingDslDelimiter, scanDslNesting, type ScannedArg } from "./dslArgScanner";
import { dslCallAuthoringContextAt, type DslCallAuthoringContext } from "./dslCallAuthoringContext";
import { dslCompletionMetadataForType, type DslCompletionParameter } from "./dslCompletionMetadata";
import type { CompiledDslDocument } from "./dslDocument";
import {
  logicalOffsetToPhysical,
  physicalSpanForLogicalRange,
  physicalToLogicalOffset,
  type LogicalStatement,
  type LogicalStatementSourceMap,
  type SourceRevision,
  type SourceSnapshot
} from "./logicalStatementSourceMap";
import {
  type ModuleGeometryInterfaceType
} from "./moduleGeometryInterfaces";
import { parseDslTypedDeclarationStatement } from "./dslDeclarationParser";
import { moduleGeometryArgumentSourceSlots } from "./moduleUnassignedReference";
import { moduleCallSourceAuthority } from "./moduleCallSourceAuthority";
import { scalarTypeOfDslValueType } from "./dslValueTypes";
import type { DslSpan, DslModuleParameterType } from "./dslTypes";
import { resolveSourceLexicalDeclaration } from "./sourceLexicalNamespaceIndex";
import {
  isNumericComputedGeometryProperty
} from "../geometry/numericExpressions";
import { sourceNumericGeometryPropertyFromSelectors } from "../geometry/numericGeometryProperties";
import { occupiedModuleStagePointSlotAt } from "./moduleStagePointUnassignedReferenceProjection";
import { stageReferenceLayoutFor } from "./dslRootStageReferenceLayout";
import { sameStageMarkerSource, stageReferenceSourceForAnchor, completedStagePointSourceForAnchor } from "./dslStageReferenceSource";
import { generatedReferenceSourceForAnchor, generatedMarkerSetMatches, sameGeneratedMarkerSource } from "./dslGeneratedReferenceSource";
import { parseDslSourceReferenceAt, UNASSIGNED_GEOMETRY_REFERENCE_TOKEN } from "./dslReferenceTokens";
import { resolveModuleLexicalDeclaration } from "./moduleLexicalResolution";
import { enclosingExampleIndex, exampleAllowsTransformationOwner } from "./exampleSourceProjection";

export type DslReferencePickRange = { from: number; to: number };

export type DslReferencePickRole = "geometry" | "endpoint" | "numericPropertyBase";

export type DslReferencePickMultiplicity = "single" | "multiple";

export type DslReferencePickNumericPropertyTarget = { kind: "propertySelectionRequired" };

export type DslReferencePickSourceAnchor = {
  sourceRevision: SourceRevision;
  statementId: StatementIdentity;
  statementIndex: number;
  sourceOrderIndex: number;
  scopeId: ScopeId;
  statementRange: { from: number; to: number; startLine: number; endLine: number };
};

export const moduleParameterIndexAtPickAnchor = (
  compiled: CompiledDslDocument,
  anchor: DslReferencePickSourceAnchor,
  definitionStatementId: string,
  name: string
): number | null => {
  const sourceNamespace = compiled.sourceLexicalNamespace;
  const stableStatementIdByIndex = compiled.statementMap?.statementIdByStatementIndex;
  const definition = compiled.moduleSemanticAnalysis?.definitionsByStatementId.get(definitionStatementId);
  if (!sourceNamespace || !stableStatementIdByIndex || !definition ||
      compiled.spans.sourceMap.sourceRevision !== anchor.sourceRevision) return null;
  const lookup = resolveModuleLexicalDeclaration({
    sourceNamespace,
    stableStatementIdByIndex,
    parameterOverlays: [{
      bodyScopeId: `module:${definitionStatementId}`,
      value: definition,
      parameters: definition.parameters.map((parameter) => ({
        index: parameter.parameterIndex, name: parameter.name, value: parameter
      }))
    }]
  }, anchor.statementIndex, name, { scopeId: anchor.scopeId, sourceOrderIndex: anchor.sourceOrderIndex });
  return lookup.kind === "parameter" && lookup.definition.value === definition ? lookup.parameter.index : null;
};

export const transformationOwnerAllowedAtPickAnchor = (
  compiled: CompiledDslDocument,
  anchor: DslReferencePickSourceAnchor,
  drawableStatementIndex: number,
  instanceStatementId: string | undefined
): boolean => {
  const example = enclosingExampleIndex(compiled.statements, anchor.statementIndex);
  if (example === undefined) return true;
  const ownerStatementIndex = instanceStatementId === undefined ? drawableStatementIndex :
    compiled.sourceLexicalNamespace?.allDeclarations.find(declaration =>
      declaration.kind === "moduleInstance" && declaration.statementId === instanceStatementId
    )?.statementIndex;
  return exampleAllowsTransformationOwner(compiled.statements, example, ownerStatementIndex);
};

export type DslReferencePickTarget = {
  sewing?: SewingPickSlot;
  sourceAnchor: DslReferencePickSourceAnchor;
  copySource?: true;
  expectedGeometryInterface: ModuleGeometryInterfaceType;
  role: DslReferencePickRole;
  multiplicity: DslReferencePickMultiplicity;
  range: DslReferencePickRange;
  /** Operation activation span; numeric-property targets may edit only a sub-span. */
  activationRange?: DslReferencePickRange;
  numericProperty?: DslReferencePickNumericPropertyTarget;
  /** Source insertion spelling owned by the Source adapter. */
  syntax?: "reference" | "transformationTarget";
  /** Operation-owned cardinality for transformation drafts. */
  selectionCount?: { min: number; max?: number };
};

/** The exact occupied cell of a concrete multiline Edge, not a draft
 * marker or a whole-list edit. Borrow the compiled authored operand spans. */
export const concreteEdgeOperandOrdinalAtPickTarget = (
  compiled: CompiledDslDocument, target: DslReferencePickTarget
): 0 | 1 | null => {
  const anchor = target.sourceAnchor;
  const statement = compiled.statements[anchor.statementIndex];
  if (target.syntax !== "transformationTarget" || target.role !== "endpoint" || target.multiplicity !== "single" ||
      statement?.kind !== "transformation" || statement.construction !== "edge" || statement.targets.length !== 2 ||
      anchor.sourceRevision !== compiled.spans.sourceMap.sourceRevision ||
      compiled.statementMap?.statementIdByStatementIndex?.get(anchor.statementIndex) !== anchor.statementId) return null;
  const ordinal = statement.targetPhysicalSpans?.findIndex((span, index) =>
    span?.sourceRevision === anchor.sourceRevision && span.segments.length === 1 &&
    span.segments[0]?.from === target.range.from && span.segments[0]?.to === target.range.to &&
    statement.targets[index]?.source !== "<?>");
  return ordinal === 0 || ordinal === 1 ? ordinal : null;
};

export type DslReferencePickSemanticSnapshot = {
  sourceRevision: SourceRevision;
  sourceText?: string;
  compiled?: CompiledDslDocument;
};

export type DslReferencePickQueryInput = {
  source: SourceSnapshot;
  position: number;
  semantic?: DslReferencePickSemanticSnapshot;
};

type ExactPosition = {
  map: LogicalStatementSourceMap;
  statement: LogicalStatement;
  statementIndex: number;
  logicalPosition: number;
  authoredRoles?: true;
  provenIndexedOperand?: boolean;
  noteUnsupportedAuthoredOperand?: () => void;
};

type StatementReference = { statement: LogicalStatement; statementIndex: number };

type ReferencePickQueryCache = {
  statementsOnLine: readonly StatementReference[];
  memberChecks: Map<number, boolean>;
  occupied: Map<string, ReturnType<typeof occupiedStructuredSource>>;
  pureOwners: Map<number,ReturnType<typeof pureConstructionReferenceSourceFor>>;
  anchors: WeakMap<LogicalStatement, DslReferencePickSourceAnchor | null>;
};

type ActiveCallArgument = {
  index: number;
  segment: DslSpan;
  scanned: ScannedArg | null;
  valueSpan: DslSpan;
};

type PickExpectation = {
  expectedGeometryInterface: ModuleGeometryInterfaceType;
  role: DslReferencePickRole;
  multiplicity: DslReferencePickMultiplicity;
};

type NumericOperandTarget = {
  expectation: PickExpectation;
  range: DslSpan;
  activationRange?: DslSpan;
  numericProperty?: DslReferencePickNumericPropertyTarget;
};

type ReferencePickTargetCandidate = {
  target: DslReferencePickTarget;
  exactStructuredMarker?: true;
  exactActivationOnly?: true;
  exactPureOwner?: true;
  exactParameterOwner?: true;
  /** The syntactic region that identifies this target during broad activation. */
  region: DslReferencePickRange;
};

export type DslReferencePickTargetResolution =
  | { kind: "target"; target: DslReferencePickTarget }
  | { kind: "ambiguous"; targets: readonly DslReferencePickTarget[] }
  | { kind: "none"; reason?: "unproved-field" };

const semanticSourceText = (semantic: DslReferencePickSemanticSnapshot) =>
  semantic.sourceText ?? semantic.compiled?.spans.sourceMap.source;

const exactCompiledSemantic = (
  source: SourceSnapshot,
  semantic: DslReferencePickSemanticSnapshot | undefined
): CompiledDslDocument | null => {
  if (!semantic?.compiled || semantic.sourceRevision !== source.sourceRevision) return null;
  if (source.normalizedSource.includes("\r") || semanticSourceText(semantic) !== source.normalizedSource) return null;
  if (semantic.compiled.spans.sourceMap.source !== source.normalizedSource) return null;
  if (semantic.compiled.spans.sourceMap.sourceRevision !== source.sourceRevision) return null;
  if (semantic.compiled.statementMap && semantic.compiled.statementMap.sourceRevision !== source.sourceRevision) return null;
  return semantic.compiled;
};

const exactPositionAt = (
  source: SourceSnapshot,
  position: number,
  map: LogicalStatementSourceMap,
  statementCandidates?: readonly StatementReference[]
): ExactPosition | null => {
  const candidateIndex = statementCandidates
    ? statementCandidates.findIndex(({ statement }) =>
        position >= statement.range.from && position <= statement.range.to
      )
    : map.statements.findIndex((candidate) =>
        position >= candidate.range.from && position <= candidate.range.to
      );
  const statementIndex = candidateIndex < 0
    ? -1
    : statementCandidates?.[candidateIndex]?.statementIndex ?? candidateIndex;
  if (statementIndex < 0) return null;
  const statement = statementCandidates?.[candidateIndex]?.statement ?? map.statements[statementIndex]!;
  const logicalPosition = physicalToLogicalOffset(map, statement, position) ?? (() => {
    for (let index = 0, logicalStart = 0; index < statement.segments.length - 1; index += 1) {
      const current = statement.segments[index]!;
      const next = statement.segments[index + 1]!;
      const gap = source.normalizedSource.slice(current.to, position);
      if (
        position > current.to &&
        position < next.from &&
        gap.length > 0 &&
        !gap.includes("\n") &&
        gap.trim().length === 0
      ) return logicalStart + current.to - current.from;
      logicalStart += current.to - current.from + 1;
    }
    const lastSegment = statement.segments.at(-1);
    if (!lastSegment || position < lastSegment.to || position > statement.range.to) return null;
    return source.normalizedSource.slice(lastSegment.to, position).trim().length === 0
      ? statement.logicalText.length
      : null;
  })();
  return logicalPosition === null ? null : { map, statement, statementIndex, logicalPosition };
};

const oneExactString = (values: readonly (string | undefined)[]): string | null => {
  const unique = [...new Set(values.filter((value): value is string => value !== undefined))];
  return unique.length === 1 ? unique[0]! : null;
};


const sourceAnchorForLogical = (
  compiled: CompiledDslDocument, logical: LogicalStatement
): DslReferencePickSourceAnchor | null => {
  if (compiled.spans.logicalStatementByRangeFrom.get(logical.range.from) !== logical ||
      logical.range.sourceRevision !== compiled.spans.sourceMap.sourceRevision) return null;
  const statementIndices = compiled.statements.flatMap((statement, statementIndex) =>
    !(statement.kind === "element" && statement.extractPart) &&
    statement.documentRange.from === logical.range.from &&
    statement.documentRange.to === logical.range.to
      ? [statementIndex]
      : []
  );
  if (statementIndices.length !== 1) return null;
  const statementIndex = statementIndices[0]!;
  const compiledStatement = compiled.statements[statementIndex];
  if (!compiledStatement) return null;

  const namespace = compiled.sourceLexicalNamespace;
  const statementId = referencePickStatementIdentityAt(compiled, statementIndex);
  const scopeId = oneExactString([
    namespace?.scopeIndex.scopeOfStatement.get(statementIndex),
  ]) ?? namespace?.scopeIndex.rootScopeId ?? null;
  if (!statementId || !scopeId) return null;

  return {
    sourceRevision: compiled.spans.sourceMap.sourceRevision,
    statementId,
    statementIndex,
    sourceOrderIndex: statementIndex,
    scopeId,
    statementRange: {
      from: logical.range.from,
      to: logical.range.to,
      startLine: logical.range.startLine,
      endLine: logical.range.endLine
    }
  };
};

const sourceAnchorFor = (compiled: CompiledDslDocument, exact: ExactPosition) =>
  sourceAnchorForLogical(compiled, exact.statement);

export type WholeMeasurementSourceSlot = {
  ordinal: number;
  source: string;
  state: "hole" | "occupied";
  logicalSpan: DslSpan;
  target: DslReferencePickTarget;
};

export type WholeMeasurementSourceOwner = {
  builtin: GeometryMeasurementBuiltin;
  sourceAnchor: DslReferencePickSourceAnchor;
  /** Numeric declaration or schema-owned parameter; call ordinal within
   * that expression remains stable when one operand spelling changes. */
  site: {kind:"binding"} | {kind:"parameter";parameterKey:string;label:string};
  callOrdinal:number;
  callSpan:DslSpan;
  expressionSpan:DslSpan;
  dynamic:boolean;
  slots: readonly WholeMeasurementSourceSlot[];
};

/** Canonical source owner of every recognised measurement call in one numeric
 * declaration/parameter. Direct export-table const has its own compiler
 * substatement. This grants no runtime or mutation authority. */
export const measurementSourceOwnersFor = (
  compiled:CompiledDslDocument,statementIndex:number
):WholeMeasurementSourceOwner[]=>{
  const statement=compiled.statements[statementIndex];
  if(!statement)return [];
  const logical=compiled.spans.logicalStatementByRangeFrom.get(statement.documentRange.from);
  const sourceAnchor=logical&&sourceAnchorForLogical(compiled,logical);
  if(!sourceAnchor||sourceAnchor.statementIndex!==statementIndex)return [];
  const counts=new Map<string,number>();
  return geometryMeasurementSourcesInStatement(compiled.spans,statement).map(call=>{
    const site=call.site.kind==="binding"?{kind:"binding" as const}:{kind:"parameter" as const,parameterKey:call.site.parameterKey,label:call.site.label};
    const key=site.kind==="binding"?"binding":site.parameterKey;
    const callOrdinal=counts.get(key)??0;counts.set(key,callOrdinal+1);
    return {builtin:call.builtin,sourceAnchor,site,callOrdinal,callSpan:call.callSpan,expressionSpan:call.site.span,dynamic:call.dynamic,
      slots:call.slots.map(sourceSlot=>({
        ordinal:sourceSlot.ordinal,source:sourceSlot.source,
        state:sourceSlot.source==="<?>"?"hole" as const:"occupied" as const,logicalSpan:sourceSlot.logicalSpan,
        target:{sourceAnchor,range:sourceSlot.range,expectedGeometryInterface:sourceSlot.geometryInterface,role:sourceSlot.role,multiplicity:"single" as const}
      }))};
  });
};

/** Compatibility entry for the already-integrated whole numeric binding
 * transaction. Other source sites must establish their own publication. */
export const wholeMeasurementSourceOwnerFor = (
  compiled:CompiledDslDocument,statementIndex:number
):WholeMeasurementSourceOwner|null=>{
  const calls=measurementSourceOwnersFor(compiled,statementIndex).filter(call=>
    call.site.kind==="binding"&&!call.dynamic&&call.callSpan.start===call.expressionSpan.start&&call.callSpan.end===call.expressionSpan.end);
  return calls.length===1?calls[0]!:null;
};

/** The presently supported static source owner uses the same exact typed
 * occurrence operands for candidate generation and prewrite verification.
 * Other semantic value/collection owners retain their existing proof routes. */
export const measurementCheckedSourceFor = (compiled:CompiledDslDocument,requested:WholeMeasurementSourceOwner)=>{
  const index=requested.sourceAnchor.statementIndex;
  const sources=measurementSourceOwnersFor(compiled,index).filter(candidate=>
    candidate.sourceAnchor.statementId===requested.sourceAnchor.statementId&&
    candidate.sourceAnchor.sourceRevision===requested.sourceAnchor.sourceRevision&&
    candidate.sourceAnchor.scopeId===requested.sourceAnchor.scopeId&&
    candidate.site.kind===requested.site.kind&&candidate.builtin===requested.builtin&&
    candidate.callOrdinal===requested.callOrdinal&&candidate.callSpan.start===requested.callSpan.start&&
    candidate.callSpan.end===requested.callSpan.end&&
    (candidate.site.kind==="binding"||requested.site.kind==="parameter"&&candidate.site.parameterKey===requested.site.parameterKey));
  const source=sources.length===1?sources[0]:undefined;
  if(!source)return null;
  const context = compiled.moduleRuntimeContext;
  const graph = context?.graph;
  const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  if (source.dynamic||source.slots.some(slot => slot.state === "hole") || !context || !graph?.valid ||
      !analysis || context.analysis.graph !== graph || context.documentFor(context.rootDocumentId)?.moduleSemanticAnalysis !== analysis ||
      !compiled.document || graph.rootSource.sourceRevision !== source.sourceAnchor.sourceRevision ||
      graph.rootSource.normalizedSource !== compiled.spans.sourceMap.source) return null;
  const documentId = context.rootDocumentId;
  const ownerId = source.sourceAnchor.statementId;
  const definitions=analysis.definitions.filter(definition=>source.site.kind==="binding"?
    definition.localScalars.some(scalar=>scalar.statementId===ownerId&&scalar.statementIndex===index):
    definition.bodyStatements.some(row=>row.statementId===ownerId&&row.statementIndex===index));
  if(definitions.length>1)return null;
  const definition=definitions[0];
  const semantic=source.site.kind==="binding"?
    (definition?definition.localScalars.find(scalar=>scalar.statementId===ownerId&&scalar.statementIndex===index)?.initializer:
      analysis.rootScalarExpressionsByStatementId.get(ownerId)?.expression):
    (()=>{
      const key=source.site.kind==="parameter"?source.site.parameterKey:undefined;
      const sites=(definition?definition.bodyStatements.find(row=>row.statementId===ownerId&&row.statementIndex===index)?.scalarExpressions:
        analysis.rootElementScalarExpressionsByStatementId.get(ownerId))?.filter(site=>site.parameterKey===key&&
          site.span.start===source.expressionSpan.start&&site.span.end===source.expressionSpan.end);
      return sites?.length===1?sites[0]?.expression:undefined;
    })();
  if(!semantic||semantic.type?.kind!=="number"||
     (source.site.kind==="binding"&&source.callSpan.start===source.expressionSpan.start&&source.callSpan.end===source.expressionSpan.end&&
      (semantic.ast.kind!=="call"||semantic.ast.name!==source.builtin||semantic.geometryBuiltinArguments.length!==source.slots.length))||
     !isStaticMeasurementSourceOwner(compiled.statements,index,definition?.statementIndex))return null;
  const args = new Map<number, ModuleGeometryBuiltinArgumentSemantic>();
  for (const slot of source.slots) {
    const matches = semantic.geometryBuiltinArguments.filter(arg => arg.argumentIndex === slot.ordinal&&arg.builtinName===source.builtin&&
      arg.span.start===slot.logicalSpan.start&&arg.span.end===slot.logicalSpan.end);
    const arg = matches[0];
    if (matches.length !== 1 || !arg || arg.builtinName !== source.builtin ||
        arg.expectedGeometryType !== (slot.target.role==="endpoint"?"path":slot.target.expectedGeometryInterface) ||
        (slot.target.role==="endpoint"?(!arg.endpointKey||
          slot.source!==arg.reference.source+"#"+arg.endpointKey&&slot.source!==arg.reference.source+"."+arg.endpointKey):
          !!arg.endpointKey||arg.reference.source!==slot.source) ||
        arg.span.start !== slot.logicalSpan.start || arg.span.end !== slot.logicalSpan.end ||
        arg.reference.resolution !== "resolved" || arg.reference.target?.kind !== "sourceGeometry" ||
        arg.reference.target.identity?.documentId !== documentId ||
        arg.reference.target.identity.localIdentity !== arg.reference.target.statementId ||
        !arg.reference.target.stagePath) return null;
    args.set(slot.ordinal, arg);
  }
  const calls=definition?staticModuleOccurrencesFor(context,{documentId,localIdentity:definition.statementId}):[];
  if(definition&&(definition.identity?.documentId!==documentId||definition.identity.localIdentity!==definition.statementId||!calls.length))return null;
  return { source, context, documentId, definition, args, calls };
};

export const wholeMeasurementCheckedSourceFor=(compiled:CompiledDslDocument,index:number)=>{
  const source=wholeMeasurementSourceOwnerFor(compiled,index);
  return source?measurementCheckedSourceFor(compiled,source):null;
};

export const wholeMeasurementCheckedSourceAtTarget = (compiled: CompiledDslDocument, target: DslReferencePickTarget) => {
  const checked = wholeMeasurementCheckedSourceFor(compiled, target.sourceAnchor.statementIndex);
  return checked && checked.source.sourceAnchor.statementId === target.sourceAnchor.statementId &&
    checked.source.sourceAnchor.sourceRevision === target.sourceAnchor.sourceRevision &&
    checked.source.slots.some(slot => sameRange(slot.target.range, target.range) &&
      slot.target.expectedGeometryInterface === target.expectedGeometryInterface && slot.target.role === target.role &&
      slot.target.multiplicity === target.multiplicity) ? checked : null;
};

/** The execution-only measurement uses the exact same authored source owner
 * for every empty or already filled role. A proven omitted scalar is not
 * permission to edit another statement, or a different operand range. */
export const wholeMeasurementDraftSourceFor = (compiled:CompiledDslDocument,index:number) => {
  const draft=compiled.unassignedReferenceDraft;
  const proof=draft?.measurementSource;
  const source=wholeMeasurementSourceOwnerFor(compiled,index);
  if(!draft||!proof||!source||compiled.document!==null||proof.scalarId!==source.sourceAnchor.statementId||
     proof.scopeId!==source.sourceAnchor.scopeId||proof.builtin!==source.builtin||
     !draft.excludedStatementIds.has(proof.scalarId))return null;
  const markers=compiled.graphUnassignedReferenceTargets?.get(index);
  const holes=source.slots.filter(slot=>slot.state==="hole");
  if(!markers||markers.length!==holes.length||holes.length!==proof.slots.length||
    holes.some(slot=>!markers.some(marker=>marker.range.from===slot.target.range.from&&marker.range.to===slot.target.range.to&&
      marker.geometryInterface===slot.target.expectedGeometryInterface&&marker.role===slot.target.role&&marker.structuredSlot?.index===slot.ordinal)))return null;
  return {source,proof};
};

export const wholeMeasurementDraftSourceAtTarget = (compiled:CompiledDslDocument,target:DslReferencePickTarget)=>{
  const draft=wholeMeasurementDraftSourceFor(compiled,target.sourceAnchor.statementIndex);
  return draft&&draft.source.sourceAnchor.statementId===target.sourceAnchor.statementId&&
    draft.source.sourceAnchor.sourceRevision===target.sourceAnchor.sourceRevision&&
    draft.source.slots.some(slot=>sameRange(slot.target.range,target.range)&&
      slot.target.expectedGeometryInterface===target.expectedGeometryInterface&&slot.target.role===target.role&&
      slot.target.multiplicity===target.multiplicity)?draft:null;
};

/** Shared static parameter draft with an actual authored receiver and
 * one canonical measurement call. The drawable remains withheld; only its
 * physical holes and occupied roles can enter the private tuple proof. */
export const parameterMeasurementTupleDraftFor=(compiled:CompiledDslDocument,index:number)=>{
  const draft=compiled.unassignedReferenceDraft,proof=draft?.parameterMeasurementSource;
  if(!draft||!proof||compiled.document!==null||!draft.excludedStatementIds.has(proof.ownerStatementId))return null;
  const sources=measurementSourceOwnersFor(compiled,index).filter(source=>source.sourceAnchor.statementId===proof.ownerStatementId&&
    source.site.kind==="parameter"&&source.site.parameterKey===proof.parameterKey&&source.builtin===proof.builtin&&
    source.callOrdinal===proof.callOrdinal&&!source.dynamic);
  const source=sources.length===1?sources[0]:undefined;
  const markers=compiled.graphUnassignedReferenceTargets?.get(index),holes=source?.slots.filter(slot=>slot.state==="hole");
  if(!source||!markers||!holes?.length||holes.length!==markers.length||
    holes.some(slot=>!markers.some(marker=>marker.parameterMeasurement&&marker.structuredSlot?.index===slot.ordinal&&sameRange(marker.range,slot.target.range))))return null;
  return {source,proof};
};
export const parameterMeasurementTupleDraftAtTarget=(compiled:CompiledDslDocument,target:DslReferencePickTarget)=>{
  const draft=parameterMeasurementTupleDraftFor(compiled,target.sourceAnchor.statementIndex);
  return draft&&draft.source.sourceAnchor.statementId===target.sourceAnchor.statementId&&
    draft.source.sourceAnchor.sourceRevision===target.sourceAnchor.sourceRevision&&draft.source.slots.some(slot=>
      sameRange(slot.target.range,target.range)&&slot.target.expectedGeometryInterface===target.expectedGeometryInterface&&
      slot.target.role===target.role&&slot.target.multiplicity===target.multiplicity)?draft:null;
};

/** The existing exact Bézier draft is a withheld numeric parameter,
 * not an independent source-marker grammar. An occupied sibling role uses
 * the same source call and retains the other authored hole. */
export const parameterMeasurementDraftSourceFor=(compiled:CompiledDslDocument,index:number)=>{
  const draft=compiled.unassignedReferenceDraft;
  const proof=draft?.moduleBezierAngle?.proof;
  if(!draft||!proof||compiled.document!==null||!draft.excludedStatementIds.has(proof.ownerStatementId))return null;
  const sources=measurementSourceOwnersFor(compiled,index).filter(source=>source.sourceAnchor.statementId===proof.ownerStatementId&&
    source.site.kind==="parameter"&&source.site.parameterKey===proof.parameterKey&&source.builtin==="angle"&&!source.dynamic);
  const source=sources.length===1?sources[0]:undefined;
  const markers=compiled.graphUnassignedReferenceTargets?.get(index);
  const holes=source?.slots.filter(slot=>slot.state==="hole");
  if(!source||!markers||!holes?.length||holes.length!==markers.length||
     holes.some(slot=>!markers.some(marker=>marker.moduleBezierAngle===proof&&
       marker.structuredSlot?.index===slot.ordinal&&sameRange(marker.range,slot.target.range))))return null;
  return {source,proof};
};
export const parameterMeasurementDraftSourceAtTarget=(compiled:CompiledDslDocument,target:DslReferencePickTarget)=>{
  const draft=parameterMeasurementDraftSourceFor(compiled,target.sourceAnchor.statementIndex);
  return draft&&draft.source.sourceAnchor.statementId===target.sourceAnchor.statementId&&
    draft.source.sourceAnchor.sourceRevision===target.sourceAnchor.sourceRevision&&
    draft.source.slots.some(slot=>sameRange(slot.target.range,target.range)&&
      slot.target.expectedGeometryInterface===target.expectedGeometryInterface&&slot.target.role===target.role&&
      slot.target.multiplicity===target.multiplicity)?draft:null;
};

const provenParameterPublication=(source:WholeMeasurementSourceOwner)=>source.site.kind==="parameter"&&
  ["x","y","startHandleAngleDeg","endHandleAngleDeg"].includes(source.site.parameterKey);
/** Actual candidate and prewrite layers additionally require native numeric
 * publication. Sources with a field lacking a publication adapter cannot
 * enter this route. */
export const parameterMeasurementCheckedSourceAtTarget=(compiled:CompiledDslDocument,target:DslReferencePickTarget)=>{
  const sources=measurementSourceOwnersFor(compiled,target.sourceAnchor.statementIndex).filter(source=>
    provenParameterPublication(source)&&source.sourceAnchor.statementId===target.sourceAnchor.statementId&&
    source.sourceAnchor.sourceRevision===target.sourceAnchor.sourceRevision&&source.slots.some(slot=>
      sameRange(slot.target.range,target.range)&&slot.target.expectedGeometryInterface===target.expectedGeometryInterface&&
      slot.target.role===target.role&&slot.target.multiplicity===target.multiplicity));
  return sources.length===1?measurementCheckedSourceFor(compiled,sources[0]!):null;
};

const cachedSourceAnchorFor = (
  compiled: CompiledDslDocument,
  exact: ExactPosition,
  cache: ReferencePickQueryCache
): DslReferencePickSourceAnchor | null => {
  if (cache.anchors.has(exact.statement)) return cache.anchors.get(exact.statement) ?? null;
  const anchor = sourceAnchorFor(compiled, exact);
  cache.anchors.set(exact.statement, anchor);
  return anchor;
};

const physicalRangeForLogical = (
  exact: ExactPosition,
  range: DslSpan,
  sourcePosition: number
): DslReferencePickRange | null => {
  if (range.start === range.end) {
    if (range.start === exact.logicalPosition) return { from: sourcePosition, to: sourcePosition };
    const physical = logicalOffsetToPhysical(exact.map, exact.statement, range.start);
    return physical === null ? null : { from: physical, to: physical };
  }
  const physical = physicalSpanForLogicalRange(exact.map, exact.statement, range);
  if (!physical || physical.segments.length !== 1) return null;
  return { from: physical.segments[0]!.from, to: physical.segments[0]!.to };
};

const activeCallArgument = (call: DslCallAuthoringContext): ActiveCallArgument | null => {
  const open = call.callee.logicalOpenParen;
  const close = matchingDslDelimiter(call.logicalText, open);
  const end = close >= 0 ? close : call.logicalText.length;
  if (call.logicalCursorPosition < open + 1 || call.logicalCursorPosition > end) return null;
  const commas = scanDslNesting(call.logicalText, { start: open + 1, end }).topLevelCommas;
  const previous = [...commas].reverse().find((comma) => comma < call.logicalCursorPosition);
  const next = commas.find((comma) => comma >= call.logicalCursorPosition);
  const segment = { start: (previous ?? open) + 1, end: next ?? end };
  const index = commas.filter((comma) => comma < call.logicalCursorPosition).length;
  const scannedResult = scanCallArgs(call.logicalText, segment);
  if (scannedResult.args.length > 1) return null;
  const scanned = scannedResult.args[0] ?? null;
  if (
    call.logicalCursorPosition === next &&
    scanned?.valueSpan.start !== scanned?.valueSpan.end
  ) return null;
  const valueSpan = scanned && scanned.valueSpan.start < scanned.valueSpan.end
    ? scanned.valueSpan
    : { start: call.logicalCursorPosition, end: call.logicalCursorPosition };
  return { index, segment, scanned, valueSpan };
};

const expectationForParameter = (
  parameter: DslCompletionParameter
): PickExpectation | "number" | null => {
  if (parameter.definition.kind === "number") return "number";
  const role = geometryReferenceRoleForParameter(parameter.definition);
  return role && { expectedGeometryInterface: role.expectedGeometryInterface, role: role.role,
    multiplicity: role.multiplicity };
};

const trimPhysicalCallValueRange = (
  source: SourceSnapshot,
  range: DslReferencePickRange
): DslReferencePickRange => {
  let from = range.from;
  let to = range.to;
  while (from < to && /\s/.test(source.normalizedSource[from]!)) from += 1;
  while (to > from && /\s/.test(source.normalizedSource[to - 1]!)) to -= 1;
  if (to > from && source.normalizedSource[to - 1] === ",") {
    to -= 1;
    while (to > from && /\s/.test(source.normalizedSource[to - 1]!)) to -= 1;
  }
  return { from, to };
};

const callValueRange = (
  source: SourceSnapshot,
  exact: ExactPosition,
  argument: ActiveCallArgument,
  sourcePosition: number
): DslReferencePickRange | null => {
  if (!argument.scanned || argument.scanned.valueSpan.start === argument.scanned.valueSpan.end) {
    if (argument.scanned?.rawValueSpan) {
      const insertion = physicalRangeForLogical(
        exact,
        { start: argument.scanned.rawValueSpan.start, end: argument.scanned.rawValueSpan.start },
        sourcePosition
      );
      if (insertion) return insertion;
    }
    return { from: sourcePosition, to: sourcePosition };
  }
  const physical = physicalRangeForLogical(exact, argument.scanned.valueSpan, sourcePosition);
  return physical ? trimPhysicalCallValueRange(source, physical) : null;
};

const targetFromExpectation = (
  anchor: DslReferencePickSourceAnchor,
  expectation: PickExpectation,
  range: DslReferencePickRange,
  details: Pick<DslReferencePickTarget, "activationRange" | "numericProperty"> = {}
): DslReferencePickTarget => ({
  sourceAnchor: anchor,
  expectedGeometryInterface: expectation.expectedGeometryInterface,
  role: expectation.role,
  multiplicity: expectation.multiplicity,
  range,
  ...details
});

const scalarTokenSpan = (token: ScalarExpressionToken): DslSpan =>
  token.kind === "literal" ? token.literal.span : token.span;

const numericOperandTarget = (
  source: string,
  logicalPosition: number,
  expressionSpan: DslSpan,
  authoredRoles?: true,
  noteUnsupportedAuthoredOperand?: () => void,
  provenIndexedOperand = false
): NumericOperandTarget | null => {
  if (logicalPosition < expressionSpan.start || logicalPosition > expressionSpan.end) return null;
  // An untyped geometry marker is not a numeric property operand. Its
  // physical cell still owns the caret and must not redirect to another
  // compatible numeric token on the same line.
  if(source.slice(expressionSpan.start,expressionSpan.end).trim()===UNASSIGNED_GEOMETRY_REFERENCE_TOKEN){
    noteUnsupportedAuthoredOperand?.();return null;
  }
  const expectation: PickExpectation = {
    expectedGeometryInterface: "path",
    role: "numericPropertyBase",
    multiplicity: "single"
  };
  const tokenized = tokenizeScalarExpression(source, expressionSpan, { rolePostfix: authoredRoles });
  if (tokenized.error) return null;
  if (authoredRoles) {
    // Consume an entire postfix chain or none of it. A member or selector
    // must never fall through as a separate replaceable bare reference.
    const chains = tokenized.tokens.flatMap(token => {
      if (token.kind !== "reference") return [];
      const parsed = parseDslSourceReferenceAt(source, token.span.start, expressionSpan.end, { rolePostfix: true });
      if (parsed.kind !== "valid" || !parsed.reference.postfix?.length) return [];
      const range = parsed.reference.fullRange;
      return [{ range, postfix: parsed.reference.postfix }];
    });
    const preferred = preferredDslCaretHits(chains, ({ range }) => ({ from: range.start, to: range.end }), logicalPosition, source.length);
    const hit = preferred.length > 0 ? preferred : chains.filter(({ range }) => range.end === logicalPosition);
    const unsupported = () => { noteUnsupportedAuthoredOperand?.(); return null; };
    if (hit.length > 1) return unsupported();
    const matched = hit[0];
    if (matched) {
      const first = matched.postfix[0];
      const memberReceiver = first?.kind === "member" && !first.optional;
      const receiverOffset = memberReceiver ? 1 : 0;
      const receiverIndex = matched.postfix[receiverOffset]?.kind === "index";
      const selectors = matched.postfix.slice(receiverOffset + Number(receiverIndex));
      // The full current numeric compile proves the collection and public slot.
      // A receiver occurrence is not an index into a geometry property.
      if (receiverIndex && (memberReceiver || selectors.length === 0)) {
        if (!provenIndexedOperand) return unsupported();
        if (selectors.length === 0) return {
          expectation, range: matched.range, numericProperty: { kind: "propertySelectionRequired" }
        };
      }
      const names = selectors.flatMap<string | number>(part => part.kind === "geometry" && !part.optional
        ? [part.name]
        : part.kind === "index" && /^[1-9]\d*$/.test(part.expression) ? [Number(part.expression)] : []);
      if (!names.length || names.length !== selectors.length) return unsupported();
      if (sourceNumericGeometryPropertyFromSelectors(names) === null) return unsupported();
      return {
        expectation: names.length === 1 && (names[0] === "x" || names[0] === "y")
          ? { ...expectation, expectedGeometryInterface: "point" } : expectation,
        range: matched.range,
        numericProperty: { kind: "propertySelectionRequired" }
      };
    }
  }
  const indexedReference = tokenized.tokens.find((candidate) => candidate.kind === "reference");
  if (!authoredRoles && indexedReference?.kind === "reference") {
    const parsed = parseDslSourceReferenceAt(source, indexedReference.span.start, expressionSpan.end);
    if (parsed.kind === "valid" && parsed.reference.occurrenceIndex !== null &&
        classifyDslCaretHit({ from: parsed.reference.fullRange.start, to: parsed.reference.fullRange.end },
          logicalPosition, source.length) !== "none") {
      if (parsed.reference.property !== null) {
        return isNumericComputedGeometryProperty(parsed.reference.property)
          ? {
              expectation: parsed.reference.property === "x" || parsed.reference.property === "y"
                ? { ...expectation, expectedGeometryInterface: "point" } : expectation,
              range: parsed.reference.fullRange,
              numericProperty: { kind: "propertySelectionRequired" }
            }
          : null;
      }
      return {
        expectation,
        range: parsed.reference.fullRange,
        numericProperty: { kind: "propertySelectionRequired" }
      };
    }
  }
  const canonicalTokens = tokenized.tokens.filter(candidate =>
    candidate.kind === "reference" ||
    (candidate.kind === "geometryProperty" && isNumericComputedGeometryProperty(candidate.property)) ||
    (candidate.kind === "literal" && candidate.literal.kind === "number" &&
      (!candidate.numericMetadata || logicalPosition !== candidate.literal.span.end)));
  const eligible = canonicalTokens.map(token => {
    const span = scalarTokenSpan(token);
    return { token, span: { from: span.start, to: span.end } };
  });
  const hits = preferredDslCaretHits(eligible, candidate => candidate.span, logicalPosition, source.length);
  if (hits.length > 1) return null;
  const token = hits[0]?.token;
  if (token?.kind === "geometryProperty") {
    return {
      expectation: token.property === "x" || token.property === "y"
        ? { ...expectation, expectedGeometryInterface: "point" } : expectation,
      range: token.span,
      numericProperty: { kind: "propertySelectionRequired" }
    };
  }
  if (token?.kind === "reference" || token?.kind === "literal") {
    return {
      expectation,
      range: scalarTokenSpan(token),
      numericProperty: { kind: "propertySelectionRequired" }
    };
  }
  // Unsupported occupied syntax is not an empty operand.
  if (tokenized.tokens.some(candidate => {
    if (candidate.kind === "operator" || candidate.kind === "comma" || candidate.kind === "colon") return false;
    const span = scalarTokenSpan(candidate);
    return classifyDslCaretHit({ from: span.start, to: span.end }, logicalPosition, source.length) !== "none";
  })) return null;

  // Completion classifiers intentionally inspect only the prefix ending at
  // the caret. For Pick targeting, that prefix may describe a missing
  // operand only when the remainder of the expression is whitespace; never
  // reinterpret the gap before an existing operand as an empty slot.
  if (source.slice(logicalPosition, expressionSpan.end).trim().length > 0) return null;

  const completion = scalarExpressionCompletionContextAt(
    source,
    logicalPosition,
    expressionSpan,
    { kind: "number" }
  );
  if (completion?.kind !== "operand" || completion.expectedType?.kind !== "number") return null;
  const lastToken = tokenized.tokens.at(-1);
  const insertionAt = lastToken && (
    lastToken.kind === "operator" ||
    lastToken.kind === "leftParen" ||
    lastToken.kind === "comma"
  )
    ? scalarTokenSpan(lastToken).end
    : completion.from;
  return {
    expectation,
    range: { start: insertionAt, end: insertionAt },
    numericProperty: { kind: "propertySelectionRequired" }
  };
};

const constructionParameter = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  call: DslCallAuthoringContext,
  argument: ActiveCallArgument
): DslCompletionParameter | null => {
  const key = argument.scanned?.key;
  if (!key) return null;
  const statement = compiled.statements[statementIndex];
  if (statement?.kind !== "element" || !statement.type || statement.construction !== call.callee.name) return null;
  const parameters = dslCompletionMetadataForType(statement.type).parameters.filter((parameter) =>
    parameter.source === "attr" && parameter.key === key
  );
  return parameters.length === 1 ? parameters[0]! : null;
};

const builtinParameterTypes = (
  call: DslCallAuthoringContext,
  argument: ActiveCallArgument
): readonly BuiltinParameterType[] => {
  const definition = getBuiltinFunctionDefinition(call.callee.name);
  if (!definition) return [];
  const key = argument.scanned?.key;
  return definition.signatures.flatMap((signature) => {
    if (signature.callingStyle === "named") {
      if (!key) return [];
      const parameter = signature.parameters.find((candidate) => candidate.name === key);
      return parameter ? [parameter.type] : [];
    }
    if (key) return [];
    const parameter = signature.parameters[argument.index];
    return parameter ? [parameter.type] : [];
  });
};

const builtinExpectation = (
  call: DslCallAuthoringContext,
  argument: ActiveCallArgument
): PickExpectation | "number" | null => {
  const types = builtinParameterTypes(call, argument);
  if (types.length === 0) return null;
  const roles = types.map(geometryReferenceRoleForBuiltinParameter);
  const first = roles[0];
  if (first && roles.every(role => role?.expectedGeometryInterface === first.expectedGeometryInterface &&
      role.role === first.role && role.multiplicity === first.multiplicity) &&
      // Endpoint arguments own their selector independently of a plain path.
      (types.every(type => typeof type === "string") || types.every(type => typeof type !== "string" && type.kind === "geometryEndpoint"))) {
    return { expectedGeometryInterface: first.expectedGeometryInterface, role: first.role,
      multiplicity: first.multiplicity };
  }
  return types.every((type) => typeof type !== "string" && type.kind === "number") ? "number" : null;
};

const moduleParameterType = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  call: DslCallAuthoringContext,
  argument: ActiveCallArgument
): DslModuleParameterType | null => {
  const key = argument.scanned?.key;
  if (!key) return null;
  const namespace = compiled.sourceLexicalNamespace;
  if (!namespace) return null;
  const lookup = resolveSourceLexicalDeclaration(namespace, statementIndex, call.callee.name);
  if (lookup.kind !== "resolved" || lookup.declaration.kind !== "moduleDefinition") return null;
  const definition = compiled.statements[lookup.declaration.statementIndex];
  if (definition?.kind !== "moduleDefinition") return null;
  return definition.parameters.find((parameter) => parameter.name === key)?.type ?? null;
};

const moduleExpectation = (
  compiled: CompiledDslDocument,
  statementIndex: number,
  call: DslCallAuthoringContext,
  argument: ActiveCallArgument
): PickExpectation | "number" | null => {
  const type = moduleParameterType(compiled, statementIndex, call, argument);
  const role = geometryReferenceRoleForValueType(type);
  if (role && role.multiplicity === "single" && !role.optional) return role;
  return type?.kind === "number" ? "number" : null;
};

const numericTargetInSpan = (
  exact: ExactPosition,
  position: number,
  anchor: DslReferencePickSourceAnchor,
  span: DslSpan
): DslReferencePickTarget | null => {
  const numeric = numericOperandTarget(exact.statement.logicalText, exact.logicalPosition, span, exact.authoredRoles, exact.noteUnsupportedAuthoredOperand, exact.provenIndexedOperand);
  if (!numeric) return null;
  const range = physicalRangeForLogical(exact, numeric.range, position);
  if (!range) return null;
  const activationRange = numeric.activationRange ? physicalRangeForLogical(exact, numeric.activationRange, position) : range;
  return activationRange ? targetFromExpectation(anchor, numeric.expectation, range, {
    activationRange, numericProperty: numeric.numericProperty
  }) : null;
};

const occupiedArgument = (
  compiled: CompiledDslDocument, index: number, exact: ExactPosition, key: string, cache?: ReferencePickQueryCache
) => {
  const statement = compiled.statements[index];
  if (statement?.kind !== "element") return null;
  const id = index + ":" + key;
  if (cache?.occupied.has(id)) return cache.occupied.get(id) ?? null;
  const operand = occupiedStructuredSource(statement, key, exact.statement, exact.map);
  cache?.occupied.set(id, operand);
  return operand;
};

const targetForCall = (
  source: SourceSnapshot,
  position: number,
  exact: ExactPosition,
  compiled: CompiledDslDocument,
  anchor: DslReferencePickSourceAnchor,
  call: DslCallAuthoringContext,
  cache?: ReferencePickQueryCache
): DslReferencePickTarget | null => {
  if (call.sourceRevision !== source.sourceRevision || call.sourceOrderAnchor.statementIndex !== exact.statementIndex) return null;
  const argument = activeCallArgument(call);
  if (!argument) return null;

  const expectation = call.kind === "construction"
    ? (() => {
        const parameter = constructionParameter(compiled, anchor.statementIndex, call, argument);
        return parameter ? expectationForParameter(parameter) : null;
      })()
    : call.kind === "module"
      ? moduleExpectation(compiled, anchor.statementIndex, call, argument)
      : builtinExpectation(call, argument);
  if (!expectation) return null;

  if (expectation !== "number" && expectation.multiplicity === "multiple" && argument.scanned) {
    const scanned = argument.scanned;
    const complete = compiled.document && call.kind === "construction" && scanned.valueSpan.start < scanned.valueSpan.end;
    const operand = complete && scanned.key ? occupiedArgument(compiled, anchor.statementIndex, exact, scanned.key, cache) : null;
    if (complete && (!operand || operand.geometryInterface !== expectation.expectedGeometryInterface ||
        operand.span.start !== scanned.valueSpan.start || operand.span.end !== scanned.valueSpan.end ||
        operand.keyStart !== scanned.keySpan?.start)) {
      exact.noteUnsupportedAuthoredOperand?.();
      return null;
    }
    const value = operand?.span ?? scanned.valueSpan;
    // Only a balanced inline list occupying the complete canonical argument
    // may bridge source-map gaps. No other operand gains a spanning edit.
    if (call.logicalText[value.start] === "[" && matchingDslDelimiter(call.logicalText, value.start) === value.end - 1) {
      const segments = operand?.physical.segments ?? physicalSpanForLogicalRange(exact.map, exact.statement, value)?.segments;
      const first = segments?.[0];
      const last = segments?.at(-1);
      if (first && last && source.normalizedSource[first.from] === "[" && source.normalizedSource[last.to - 1] === "]") {
        const key = argument.scanned.keySpan?.start ?? value.start;
        const from = logicalOffsetToPhysical(exact.map, exact.statement, key);
        if (from !== null && source.normalizedSource.slice(from, last.to).includes("\n")) {
          const activationRange = { from, to: last.to };
          if (position >= from && position < last.to) {
            return targetFromExpectation(anchor, expectation, { from: first.from, to: last.to }, { activationRange });
          }
          return null;
        }
      }
    }
  }

  if (call.logicalText[call.logicalCursorPosition] === "," &&
      argument.scanned?.valueSpan.start !== argument.scanned?.valueSpan.end) return null;
  if (argument.scanned?.keySpan) {
    const colon = call.logicalText.indexOf(":", argument.scanned.keySpan.end);
    if (colon < 0 || call.logicalCursorPosition <= colon) return null;
  }

  if (expectation !== "number") {
    const range = callValueRange(source, exact, argument, position);
    if (!range) return null;
    // A numeric expression's typed measurement receiver comes from the
    // same AST/signature/physical slot whether it is whole, nested in a
    // numeric parameter, empty or occupied. Runtime admission remains with
    // the existing checked source/occurrence and draft proof boundaries.
    const statement = compiled.statements[anchor.statementIndex];
    if (call.kind==="builtin"&&statement&&argument.scanned) {
      const measurement=geometryMeasurementSourcesInStatement(compiled.spans,statement).filter(candidate=>
        candidate.builtin===call.callee.name&&candidate.callSpan.start<call.callee.logicalOpenParen&&
        candidate.callSpan.end>call.callee.logicalOpenParen);
      const matches=measurement.flatMap(candidate=>candidate.slots.filter(slot=>
        slot.logicalSpan.start===argument.scanned!.valueSpan.start&&slot.logicalSpan.end===argument.scanned!.valueSpan.end));
      const whole=statement.kind==="typedDeclaration"&&statement.payloadSpans.initializer&&scanWholeGeometryMeasurement(statement.initializer);
      if(measurement.length||whole){
        const slot=matches.length===1?matches[0]:undefined;
        if(!slot||slot.geometryInterface!==expectation.expectedGeometryInterface||slot.role!==expectation.role||
           expectation.multiplicity!=="single"||slot.range.from!==range.from||slot.range.to!==range.to)return null;
        return {sourceAnchor:anchor,range:slot.range,expectedGeometryInterface:slot.geometryInterface,role:slot.role,multiplicity:"single"};
      }
    }
    return targetFromExpectation(anchor, expectation, range);
  }

  return numericTargetInSpan(exact, position, anchor, argument.valueSpan);
};

const transformationTargetFor = (
  source: SourceSnapshot,
  position: number,
  exact: ExactPosition,
  compiled: CompiledDslDocument,
  anchor: DslReferencePickSourceAnchor
): DslReferencePickTarget | null => {
  const statement = compiled.statements[anchor.statementIndex];
  if (statement?.kind !== "transformation") return null;
  const layout = stageReferenceLayoutFor(statement.construction);
  if (!layout) return null;
  const span = statement.targetSpan;
  if (exact.logicalPosition < span.start || exact.logicalPosition > span.end) return null;
  const owner = stageReferenceSourceForAnchor(compiled, anchor);
  const members = owner?.slots.filter(slot => slot.phase === "stageHeader") ?? [];
  // The existing insertion template has an empty header. Its exact
  // zero-width Source range is not an occupied member.
  if (members.length !== statement.targets.length) return null;
  const range = physicalRangeForLogical(exact, span, position);
  if (!range) {
    // The existing multiline Edge operand route authorizes only the selected
    // physical member, not an edit which bridges discontinuous source.
    if (layout.headerRole !== "endpoint" || layout.headerArguments.length !== 2 || statement.targets.length !== 2) return null;
    const matches = members.filter(slot =>
      exact.logicalPosition >= slot.logicalSpan.start && exact.logicalPosition <= slot.logicalSpan.end);
    const slot = matches.length === 1 ? matches[0] : undefined;
    if (!slot || source.normalizedSource.slice(slot.range.from, slot.range.to) !== slot.source) return null;
    return {
      sourceAnchor: anchor, expectedGeometryInterface: slot.geometryInterface, role: slot.role, multiplicity: "single",
      range: slot.range, syntax: "transformationTarget", selectionCount: { min: 1, max: 1 }
    };
  }
  return {
    sourceAnchor: anchor,
    expectedGeometryInterface: layout.headerGeometryInterface,
    role: layout.headerRole,
    multiplicity: layout.multiplicity,
    range,
    syntax: "transformationTarget",
    selectionCount: layout.selectionCount
  };
};

const emptyConstructionTarget = (
  position: number,
  exact: ExactPosition,
  compiled: CompiledDslDocument,
  anchor: DslReferencePickSourceAnchor
): DslReferencePickTarget | null => {
  const statement = compiled.statements[anchor.statementIndex];
  if (statement?.kind !== "element" || !statement.type) return null;
  const emptyAttrs = statement.attrs.filter((attr) =>
    attr.value === "" &&
    attr.rawValueSpan &&
    exact.logicalPosition >= attr.rawValueSpan.start &&
    exact.logicalPosition <= attr.rawValueSpan.end
  );
  if (emptyAttrs.length !== 1) return null;
  const attr = emptyAttrs[0]!;
  if(compiled.graphUnassignedReferenceTargets?.get(anchor.statementIndex)?.some(slot=>slot.label===attr.key&&slot.range.from===slot.range.to))return null;
  const parameters = dslCompletionMetadataForType(statement.type).parameters.filter((parameter) =>
    parameter.source === "attr" && parameter.key === attr.key
  );
  if (parameters.length !== 1) return null;
  const expectation = expectationForParameter(parameters[0]!);
  if (!expectation) return null;
  const range = { from: position, to: position };
  if (expectation !== "number") return targetFromExpectation(anchor, expectation, range);
  return targetFromExpectation(anchor, {
    expectedGeometryInterface: "path",
    role: "numericPropertyBase",
    multiplicity: "single"
  }, range, {
    activationRange: range,
    numericProperty: { kind: "propertySelectionRequired" }
  });
};

const typedDeclarationTarget = (
  position: number,
  exact: ExactPosition,
  anchor: DslReferencePickSourceAnchor
): DslReferencePickTarget | null => {
  const parsed = parseDslTypedDeclarationStatement(exact.statement.logicalText).statement;
  if (!parsed || scalarTypeOfDslValueType(parsed.valueType)?.kind !== "number") return null;
  const existing = parsed.payloadSpans.initializer;
  const expressionSpan = existing
    ? { start: existing.start, end: exact.statement.logicalText.length }
    : (() => {
        const equals = exact.statement.logicalText.indexOf("=");
        return equals < 0 ? null : { start: equals + 1, end: exact.statement.logicalText.length };
      })();
  if (!expressionSpan) return null;
  const numeric = numericOperandTarget(exact.statement.logicalText, exact.logicalPosition, expressionSpan, exact.authoredRoles, exact.noteUnsupportedAuthoredOperand, exact.provenIndexedOperand);
  if (!numeric) return null;
  const emptyInitializer = (!existing||existing.start===existing.end)&&numeric.range.start===numeric.range.end;
  const numericRange = emptyInitializer
    ? { start: expressionSpan.start, end: expressionSpan.start }
    : numeric.range;
  const range = emptyInitializer
    ? (() => {
        const physical = logicalOffsetToPhysical(exact.map, exact.statement, expressionSpan.start);
        return physical === null ? null : { from: physical, to: physical };
      })()
    : physicalRangeForLogical(exact, numericRange, position);
  if (!range) return null;
  const activationRange = emptyInitializer
    ? range
    : numeric.activationRange
    ? physicalRangeForLogical(exact, numeric.activationRange, position)
    : range;
  return activationRange
    ? targetFromExpectation(anchor, numeric.expectation, range, {
        activationRange,
        numericProperty: numeric.numericProperty
      })
    : null;
};

const sameRange = (
  left: DslReferencePickRange,
  right: DslReferencePickRange
): boolean => left.from === right.from && left.to === right.to;

const sameTarget = (
  left: DslReferencePickTarget,
  right: DslReferencePickTarget
): boolean =>
  left.sourceAnchor.statementIndex === right.sourceAnchor.statementIndex &&
  left.copySource === right.copySource &&
  left.expectedGeometryInterface === right.expectedGeometryInterface &&
  left.role === right.role &&
  left.multiplicity === right.multiplicity &&
  sameRange(left.range, right.range) &&
  (left.numericProperty?.kind ?? null) === (right.numericProperty?.kind ?? null);

const lineRangeAt = (
  source: string,
  position: number
): DslReferencePickRange => {
  const from = source.lastIndexOf("\n", Math.max(0, position - 1)) + 1;
  const newline = source.indexOf("\n", position);
  return { from, to: newline < 0 ? source.length : newline };
};

const containsRange = (
  range: DslReferencePickRange,
  position: number
): boolean => range.from === range.to
  ? position === range.from
  : range.from <= position && position < range.to;

type ReferencePickProbeObserver = (kind: "targetCandidateAt" | "broadResolution", position: number) => void;
let observeReferencePickProbe: ReferencePickProbeObserver | undefined;

/** Test-only work accounting; the real selection and probes always run. */
export const setDslReferencePickProbeObserverForTest = (observer?: ReferencePickProbeObserver): void => {
  observeReferencePickProbe = observer;
};

/** Exact authored Module argument, for both saved and same-document
 * signatures. The shared source owner performs the callee and physical
 * argument proof; candidate execution remains the Host's responsibility. */
const occupiedModuleArgumentSourcesForAnchor=(compiled:CompiledDslDocument,anchor:DslReferencePickSourceAnchor)=>{
  const context=compiled.moduleRuntimeContext;
  const root=context?.graph.nodes.get(context.rootDocumentId)?.artifact.parsed;
  if(!context||!root||compiled.statements[anchor.statementIndex]?.kind!=="moduleInstance"||
      compiled.spans.sourceMap.sourceRevision!==anchor.sourceRevision||
      compiled.statementMap?.statementIdByStatementIndex?.get(anchor.statementIndex)!==anchor.statementId)return [];
  return moduleGeometryArgumentSourceSlots(root,context,anchor.statementIndex,"occupied");
};

export const completedModuleArgumentSourceAt=(compiled:CompiledDslDocument,target:DslReferencePickTarget)=>{
  if(compiled.unassignedReferenceDraft||target.role!=="geometry"||target.syntax==="transformationTarget")return null;
  const matching=occupiedModuleArgumentSourcesForAnchor(compiled,target.sourceAnchor).filter(slot=>
    slot.geometryInterface===target.expectedGeometryInterface&&slot.multiplicity===target.multiplicity&&slot.range.from===target.range.from&&slot.range.to===target.range.to);
  return matching.length===1?matching[0]!:null;
};

export const completedModuleArgumentCollectionSeed=(compiled:CompiledDslDocument,target:DslReferencePickTarget)=>{
  const slot=completedModuleArgumentSourceAt(compiled,target);
  if(slot?.multiplicity!=="multiple")return false;
  const context=compiled.moduleRuntimeContext,root=context?.documentFor(context.rootDocumentId);
  const instance=root?.moduleSemanticAnalysis.instancesByStatementId.get(target.sourceAnchor.statementId);
  const binding=instance?.parameterBindings.filter(candidate=>candidate.parameterIndex===slot.parameterIndex&&candidate.argumentLabel===slot.label);
  return binding?.length===1&&binding[0]?.value?.kind==="collection";
};

/** An incomplete call still has the same authored callee signature and
 * source argument slots. Only the withheld owner and its exact graph marker
 * roster authorize the draft transaction. */
export const moduleArgumentDraftSourceAt=(compiled:CompiledDslDocument,target:DslReferencePickTarget)=>{
  const draft=compiled.unassignedReferenceDraft,anchor=target.sourceAnchor;
  const context=compiled.moduleRuntimeContext,root=context?.graph.nodes.get(context.rootDocumentId)?.artifact.parsed;
  if(!draft||!context||!root||!draft.excludedStatementIds.has(anchor.statementId)||
     target.role!=="geometry"||compiled.statements[anchor.statementIndex]?.kind!=="moduleInstance"||
     compiled.statementMap?.statementIdByStatementIndex?.get(anchor.statementIndex)!==anchor.statementId)return null;
  const markers=moduleGeometryArgumentSourceSlots(root,context,anchor.statementIndex,"marker");
  const graphSlots=compiled.graphUnassignedReferenceTargets?.get(anchor.statementIndex);
  const graphMarkers=graphSlots?.filter(slot=>!slot.numericVacancy);
  if(!graphSlots?.length||!graphMarkers||markers.length!==graphMarkers.length||markers.some(marker=>!graphMarkers.some(row=>
    row.label===marker.label&&row.moduleArrayMemberIndex===marker.moduleArrayMemberIndex&&row.geometryInterface===marker.geometryInterface&&(row.multiplicity??"single")===marker.multiplicity&&row.range.from===marker.range.from&&row.range.to===marker.range.to&&
    JSON.stringify(row.exampleRuntimePaths)===JSON.stringify(marker.exampleRuntimePaths))))return null;
  const occupied=occupiedModuleArgumentSourcesForAnchor(compiled,anchor);
  const selected=[...markers.map(slot=>({slot,marker:true})),...occupied.map(slot=>({slot,marker:false}))].filter(({slot})=>
    slot.geometryInterface===target.expectedGeometryInterface&&slot.multiplicity===target.multiplicity&&slot.range.from===target.range.from&&slot.range.to===target.range.to);
  return selected.length===1?{...selected[0]!,markers,occupied}:null;
};

/** True only for an exact Source-proved pure construction operand.
 * These owners require their own immutable runtime publication receipt
 * before a target-bound session can authorize a native edit. */
export const pureConstructionPickTargetRequiresReceipt=(
  compiled:CompiledDslDocument,target:DslReferencePickTarget
):boolean=>!!pureConstructionSlotForTarget(compiled,target);

/** A pure constructor owns its exact argument, not the nearest
 * drawable construction or another compatible field on the same line. */
const pureConstructionCandidateAt=(
  compiled:CompiledDslDocument,exact:ExactPosition,anchor:DslReferencePickSourceAnchor,position:number,
  cache?:ReferencePickQueryCache
):{owner:ReturnType<typeof pureConstructionReferenceSourceFor>;candidate:ReferencePickTargetCandidate|null}=>{
  let owner=cache?.pureOwners.get(anchor.statementIndex);
  if(owner===undefined){
    owner=pureConstructionReferenceSourceFor(compiled,anchor.statementIndex);
    cache?.pureOwners.set(anchor.statementIndex,owner);
  }
  if(!owner||owner.statementId!==anchor.statementId)return {owner:null,candidate:null};
  const hits=preferredDslCaretHits(owner.slots,slot=>({from:slot.activation.start,to:slot.activation.end}),
    exact.logicalPosition,exact.statement.logicalText.length);
  const slot=hits.length===1?hits[0]:undefined;
  if(!slot)return {owner,candidate:null};
  const range=physicalRangeForLogical(exact,slot.span,position)??(slot.multiplicity==="multiple"?(()=>{
    const physical=physicalSpanForLogicalRange(exact.map,exact.statement,slot.span);
    const first=physical?.segments[0],last=physical?.segments.at(-1);
    const text=exact.statement.logicalText;
    return first&&last&&text[slot.span.start]==="["&&text[slot.span.end-1]==="]"
      ?{from:first.from,to:last.to}:null;
  })():null);
  if(!range)return {owner,candidate:null};
  const activation=physicalRangeForLogical(exact,slot.activation,position)??range;
  return {owner,candidate:{target:targetFromExpectation(anchor,{
    expectedGeometryInterface:slot.geometryInterface,role:slot.role,multiplicity:slot.multiplicity
  },range,{activationRange:activation}),region:activation,exactActivationOnly:true,exactPureOwner:true}};
};

const targetCandidateAt = (
  source: SourceSnapshot,
  position: number,
  compiled: CompiledDslDocument,
  map: LogicalStatementSourceMap,
  queryCache?: ReferencePickQueryCache,
  statementCandidates?: readonly StatementReference[],
  noteUnsupportedAuthoredOperand?: () => void
): ReferencePickTargetCandidate | null => {
  observeReferencePickProbe?.("targetCandidateAt", position);
  // Empty operands can live on either side of a synthetic continuation
  // separator. Locate the compiler-owned physical region even where no
  // logical caret offset exists.
  if(compiled.graphUnassignedReferenceTargets?.size){
    const candidates=statementCandidates?.map(item=>item.statement)??map.statements;
    const hits=candidates.filter(logical=>position>=logical.range.from&&position<=logical.range.to).flatMap(logical=>{
      const anchor=queryCache?.anchors.has(logical)?queryCache.anchors.get(logical)??null:sourceAnchorForLogical(compiled,logical);
      queryCache?.anchors.set(logical,anchor);
      const statement=anchor&&compiled.statements[anchor.statementIndex];
      if(!anchor||statement?.kind!=="element")return [];
      return (compiled.graphUnassignedReferenceTargets?.get(anchor.statementIndex)??[]).flatMap(slot=>{
        if(slot.structuredSlot||slot.phase||slot.range.from!==slot.range.to)return [];
        const blank=ordinaryBlankReferenceArgumentSource(statement,slot.label,logical,map);
        const canonical=blank?.physical.segments[0],region=ordinaryBlankReferenceActivationRegion(statement,slot.label,logical,map,position);
        if(!blank||!canonical||!region||canonical.from!==slot.range.from||canonical.to!==slot.range.to||
           blank.schema.role.role!==slot.role||blank.schema.role.expectedGeometryInterface!==slot.geometryInterface||
           blank.schema.role.multiplicity!==(slot.multiplicity??"single"))return [];
        return [{target:targetFromExpectation(anchor,{expectedGeometryInterface:slot.geometryInterface,role:slot.role,multiplicity:slot.multiplicity??"single"},canonical),
          region,exactStructuredMarker:true as const,exactParameterOwner:true as const,exactActivationOnly:true as const}];
      });
    });
    if(hits.length===1)return hits[0]!;
    if(hits.length>1)return null;
  }
  const exact = exactPositionAt(source, position, map, statementCandidates);
  if (!exact) return null;
  exact.authoredRoles = compiled.stagedRootScalarReferenceRoles;
  exact.provenIndexedOperand = compiled.document !== null;
  exact.noteUnsupportedAuthoredOperand = noteUnsupportedAuthoredOperand;
  const anchor = queryCache ? cachedSourceAnchorFor(compiled, exact, queryCache) : sourceAnchorFor(compiled, exact);
  if (!anchor) return null;

  const authored = compiled.statements[anchor.statementIndex];
  if(authored&&numericReferenceSourceSitesInStatement(authored).some(site=>
    site.expression.trim()===UNASSIGNED_GEOMETRY_REFERENCE_TOKEN&&
    exact.logicalPosition>=site.span.start&&exact.logicalPosition<=site.span.end)){
    noteUnsupportedAuthoredOperand?.();return null;
  }
  if(authored?.kind==="typedDeclaration"){
    const pure=pureConstructionCandidateAt(compiled,exact,anchor,position,queryCache);
    if(pure.candidate)return pure.candidate;
    if(pure.owner){
      // Preserve an independently exact nested builtin operand, but do
      // not infer a sibling construction operand from a broad line probe.
      const call=dslCallAuthoringContextAt(source,position,{sourceMap:map,statement:exact.statement,statementIndex:exact.statementIndex});
      const nested=call?.kind==="builtin"?targetForCall(source,position,exact,compiled,anchor,call,queryCache):null;
      if(nested&&classifyDslCaretHit(nested.range,position,source.normalizedSource.length)!=="none")
        return {target:nested,region:nested.range,exactActivationOnly:true};
      noteUnsupportedAuthoredOperand?.();
      return null;
    }
  }
  const table = compiled.graphUnassignedReferenceTargets;
  if (authored?.kind === "element" && authored.attrs.some(attr => attr.value.startsWith("[") &&
      (attr.value.includes(UNASSIGNED_GEOMETRY_REFERENCE_TOKEN) || attr.structuredReferenceMarkers?.length ||
        table?.get(anchor.statementIndex)?.some(slot => slot.label === attr.key)))) {
    const valid = queryCache?.memberChecks.get(anchor.statementIndex) ??
      structuredMarkersMatch(authored, exact.statement, map,
        table || compiled.moduleRuntimeContext ? table?.get(anchor.statementIndex) ?? [] : undefined);
    queryCache?.memberChecks.set(anchor.statementIndex, valid);
    if (!valid) {
      noteUnsupportedAuthoredOperand?.();
      return null;
    }
  }
  if (authored?.kind === "extract") {
    const markers = compiled.graphUnassignedReferenceTargets?.get(anchor.statementIndex);
    if (markers?.length&&!markers.every(marker=>numericVacancyMarkerMatches(compiled,anchor.statementIndex,marker))) {
      const owner = generatedReferenceSourceForAnchor(compiled, anchor);
      // A mismatched leaf receipt cannot activate a neighbouring part by
      // ordinary line fallback. The whole head's ordered marker set is exact.
      if (!owner || !generatedMarkerSetMatches(owner.slots, markers)) return null;
    }
  }
  const occupiedStagePoint = occupiedModuleStagePointSlotAt(compiled, anchor) ??
    completedStagePointSourceForAnchor(compiled, anchor)?.slots.find(slot =>
      exact.logicalPosition >= slot.logicalSpan.start && exact.logicalPosition <= slot.logicalSpan.end);
  if (occupiedStagePoint && exact.logicalPosition >= occupiedStagePoint.logicalSpan.start &&
      exact.logicalPosition <= occupiedStagePoint.logicalSpan.end) {
    const range = physicalRangeForLogical(exact, occupiedStagePoint.logicalSpan, position);
    if (range && range.from === occupiedStagePoint.range.from && range.to === occupiedStagePoint.range.to) {
      return { target: targetFromExpectation(anchor, {
        expectedGeometryInterface: occupiedStagePoint.geometryInterface, role: occupiedStagePoint.role, multiplicity: "single"
      }, range), region: range, exactStructuredMarker: true };
    }
  }
  const rootStagePhase = compiled.unassignedReferenceDraft?.rootStagePhase;
  if (rootStagePhase?.ownerStatementId === anchor.statementId) {
    const stageSource = stageReferenceSourceForAnchor(compiled, anchor);
    const slots = stageSource?.statement.construction === rootStagePhase.construction
      ? stageSource.slots.filter(candidate => candidate.state === "hole" &&
        exact.logicalPosition >= candidate.logicalSpan.start && exact.logicalPosition <= candidate.logicalSpan.end &&
        rootStagePhase.slots.filter(marker => sameStageMarkerSource(candidate, marker)).length === 1) : [];
    const slot = slots.length === 1 ? slots[0] : undefined;
    const range = slot?.range;
    if (slot && range && slot.physicalSpan.sourceRevision === source.sourceRevision) {
      const target = targetFromExpectation(anchor, {
        expectedGeometryInterface: slot.geometryInterface, role: slot.role, multiplicity: "single"
      }, range);
      return { target: slot.phase === "stageHeader" ? { ...target, syntax: "transformationTarget",
        selectionCount: { min: 1, max: 1 } } : target, region: range, exactStructuredMarker: true };
    }
  }

  if(authored?.kind==="element"&&compiled.graphUnassignedReferenceTargets?.has(anchor.statementIndex)){
    const siblings=authored.attrs.flatMap(attr=>{
      const schema=directConstructionGeometryArgument(authored,attr.key);
      const state=ordinaryConstructionArgumentState(attr.value);
      if(!schema||state==="blank"||exact.logicalPosition<attr.keyStart||exact.logicalPosition>attr.valueEnd)return [];
      const operand=constructionArgumentSource(authored,attr.key,exact.statement,map,state);
      const range=operand?.physical.segments[0];
      const region=ordinaryDirectReferenceActivationRegion(authored,attr.key,exact.statement,map);
      if(!operand||operand.physical.segments.length!==1||!range||!region)return [];
      const target=targetFromExpectation(anchor,{expectedGeometryInterface:schema.role.expectedGeometryInterface,role:schema.role.role,multiplicity:schema.role.multiplicity},range);
      return ordinaryConstructionDraftSource(compiled,target)?.state===state?[{target,region,exactStructuredMarker:true as const,exactParameterOwner:true as const,exactActivationOnly:true as const}]:[];
    });
    if(siblings.length===1)return siblings[0]!;
    if(siblings.length>1)return null;
  }
  {
    const marker = compiled.graphUnassignedReferenceTargets?.get(anchor.statementIndex)?.find(slot =>
      exact.logicalPosition >= slot.logicalSpan.start && exact.logicalPosition <= slot.logicalSpan.end);
    if (marker) {
      if(marker.numericVacancy&&!numericVacancyMarkerMatches(compiled,anchor.statementIndex,marker))return null;
      if (marker.phase && !stageReferenceSourceForAnchor(compiled, anchor)?.slots.some(slot => sameStageMarkerSource(slot, marker))) return null;
      const generated = authored?.kind === "extract"&&!marker.numericVacancy
        ? generatedReferenceSourceForAnchor(compiled, anchor)?.slots.filter(slot => sameGeneratedMarkerSource(slot, marker)) : undefined;
      if (authored?.kind === "extract" && !marker.numericVacancy&&generated?.length !== 1) return null;
      const range = physicalRangeForLogical(exact, marker.logicalSpan, position);
      if (range && range.from === marker.range.from && range.to === marker.range.to) {
        const target = targetFromExpectation(anchor, {
          expectedGeometryInterface: marker.geometryInterface, role: marker.role, multiplicity: marker.multiplicity??"single"
        }, range,marker.numericVacancy?{numericProperty:{kind:"propertySelectionRequired"}}:{});
        if (generated?.[0]?.copySource) target.copySource = true;
        return { target, region: range, ...((marker.structuredSlot||marker.moduleArrayMemberIndex!==undefined) ? { exactStructuredMarker: true } : {}) };
      }
    }
  }
  if (authored?.kind === "moduleExportBlock") {
    // Only an explicit mapping has a replaceable RHS independent of its public name.
    const definition = compiled.moduleSemanticAnalysis?.definitions.find(item => item.bodyScopeId === anchor.scopeId);
    const exported = definition?.exports.find(item => {
      const slot = item.sourceSlot;
      return item.kind === "geometry" && slot && !slot.shorthand && !slot.directConstSpan && !slot.optionalMarkerSpan &&
        slot.blockStatementId === anchor.statementId && slot.blockStatementIndex === anchor.statementIndex &&
        slot.targetSpan.start <= exact.logicalPosition && exact.logicalPosition <= slot.targetSpan.end;
    });
    if (exported?.kind !== "geometry" || !exported.sourceSlot) return null;
    const range = physicalRangeForLogical(exact, exported.sourceSlot.targetSpan, position);
    if (!range) return null;
    const target = targetFromExpectation(anchor, {
      expectedGeometryInterface: exported.interfaceType, role: "geometry", multiplicity: "single"
    }, range);
    return { target, region: range, exactActivationOnly: true };
  }
  if(authored?.kind==="moduleInstance"){
    const slots=occupiedModuleArgumentSourcesForAnchor(compiled,anchor).filter(slot=>position>=slot.range.from&&position<=slot.range.to);
    if(slots.length===1){
      const slot=slots[0]!;
      return {target:targetFromExpectation(anchor,{expectedGeometryInterface:slot.geometryInterface,role:slot.role,multiplicity:slot.multiplicity},slot.range),region:slot.range};
    }
    // Numeric formal slots use the same checked callee authority as geometry
    // formals, including a qualified saved callee. The generic lexical call
    // fallback cannot resolve imported signatures.
    const context=compiled.moduleRuntimeContext,parsed=context?.graph.nodes.get(context.rootDocumentId)?.artifact.parsed;
    const authority=context&&parsed&&moduleCallSourceAuthority(parsed,context,anchor.statementIndex);
    const scalarSlots=authority?.instance.parameterBindings.filter(binding=>binding.state==="supplied"&&
      binding.value?.kind==="scalar"&&binding.argumentSpan&&binding.parameterValueType&&
      scalarTypeOfDslValueType(binding.parameterValueType)?.kind==="number"&&
      exact.logicalPosition>=binding.argumentSpan.start&&exact.logicalPosition<=binding.argumentSpan.end)??[];
    if(scalarSlots.length===1){
      const scalar=scalarSlots[0]!;
      const geometryOperand=scalar.value?.kind==="scalar"&&scalar.value.expression.geometryBuiltinArguments.some(argument=>
        exact.logicalPosition>=argument.span.start&&exact.logicalPosition<=argument.span.end);
      const numeric=geometryOperand?null:numericOperandTarget(exact.statement.logicalText,exact.logicalPosition,scalar.argumentSpan!,
        exact.authoredRoles,exact.noteUnsupportedAuthoredOperand,exact.provenIndexedOperand);
      if(numeric&&numeric.range.start<numeric.range.end){
        const range=physicalRangeForLogical(exact,numeric.range,position);
        if(range)return {target:targetFromExpectation(anchor,numeric.expectation,range,{activationRange:range,numericProperty:numeric.numericProperty}),region:range,exactActivationOnly:true};
      }
    }
  }
  if(authored?.kind==="element"&&authored.type==="text"&&!compiled.unassignedReferenceDraft){
    const sites=numericReferenceSourceSitesInStatement(authored).filter(site=>site.kind==="textTemplate"&&
      exact.logicalPosition>=site.span.start&&exact.logicalPosition<=site.span.end);
    if(sites.length===1){
      const target=numericTargetInSpan(exact,position,anchor,sites[0]!.span);
      if(target)return {target,region:target.range,exactActivationOnly:true};
    }
  }
  if (authored?.kind === "element") {
    // VS Code snippet tabstops may select the whole token, with the active
    // end exactly on the next comma or closing parenthesis.
    for (const attr of authored.attrs) {
      const marker = attr.structuredReferenceMarkers?.find(leaf =>
        exact.logicalPosition >= leaf.span.start && exact.logicalPosition <= leaf.span.end);
      if (!marker || marker.physicalSpan.sourceRevision !== source.sourceRevision) continue;
      const range = physicalRangeForLogical(exact, marker.span, position);
      if (range && marker.physicalSpan.segments.length === 1 &&
          marker.physicalSpan.segments[0]?.from === range.from && marker.physicalSpan.segments[0]?.to === range.to)
        return { target: targetFromExpectation(anchor, {
          expectedGeometryInterface: marker.geometryInterface, role: "geometry", multiplicity: "single"
        }, range), region: range, exactStructuredMarker: true };
    }
    const marker = authored.attrs.find(attr => attr.unassignedReference &&
      exact.logicalPosition >= attr.valueStart && exact.logicalPosition <= attr.valueEnd);
    if (marker?.unassignedReference) {
      const range = physicalRangeForLogical(exact, { start: marker.valueStart, end: marker.valueEnd }, position);
      if (range) return { target: targetFromExpectation(anchor, {
        expectedGeometryInterface: marker.unassignedReference.geometryInterface,
        role: marker.unassignedReference.role,
        multiplicity: geometryReferenceRoleForConstructionArgument(authored,marker.key)?.role.multiplicity??"single"
      }, range), region: range };
    }
  }
  if (authored?.kind === "extract") {
    const generated = generatedReferenceSourceForAnchor(compiled, anchor);
    const leafAt = (parts: boolean): ReferencePickTargetCandidate | null => {
      const slots = generated?.slots.filter(slot => !!slot.structuredSlot === parts &&
        exact.logicalPosition >= slot.activationSpan.start && exact.logicalPosition <= slot.activationSpan.end) ?? [];
      const slot = slots.length === 1 ? slots[0] : undefined;
      if (!slot) return null;
      // Empty template cells retain their exact physical insertion point at
      // the caret; occupied and marker values use the compiler-owned token.
      const range = slot.state === "empty" ? physicalRangeForLogical(exact, slot.logicalSpan, position) : slot.range;
      const region = physicalRangeForLogical(exact, slot.activationSpan, position);
      if (!range || !region) return null;
      const target = targetFromExpectation(anchor, {
        expectedGeometryInterface: slot.geometryInterface, role: slot.role, multiplicity: "single"
      }, range);
      if (slot.copySource) target.copySource = true;
      return { target, region };
    };
    const named = leafAt(false);
    if (named) return named;
    const numericFields=generatedNumericReferenceFieldsFor(authored.declaration);
    if(numericFields.length){
      for (const attr of authored.attrs) {
        if (!numericFields.includes(attr.key)||authored.attrs.filter(item=>item.key===attr.key).length!==1) continue;
        const span = { start: attr.valueStart, end: attr.valueEnd };
        if (attr.value) {
          const target = numericTargetInSpan(exact, position, anchor, span);
          const region = physicalRangeForLogical(exact, attr.rawValueSpan ?? span, position);
          if (target && region) return { target, region };
          continue;
        }
        const colon = exact.statement.logicalText.indexOf(":", attr.keyStart + attr.key.length);
        const delimiter = physicalRangeForLogical(exact, { start: colon, end: colon + 1 }, position);
        if (!delimiter || delimiter.to > position ||
            !/^[ \t]*$/.test(source.normalizedSource.slice(delimiter.to, position))) continue;
        const at = { from: position, to: position };
        const target = numericTargetInSpan(exact, position, anchor, {
          start: exact.logicalPosition, end: exact.logicalPosition
        });
        if (target) return { target, region: { from: delimiter.to, to: at.to } };
      }
    }
    return leafAt(true);
  }

  const knot = bezierKnotAuthoringAt(exact.statement.logicalText, exact.logicalPosition);
  if (knot?.kind === "value" && knot.field === "point") {
    // The tolerant scanner locates the caret in unfinished calls and
    // expression branches. A completed direct knot uses its typed leaf.
    const direct = knot.span.start < knot.span.end && authored?.kind === "element" && authored.type === "bezierCurve";
    const operand = direct && compiled.document
      ? occupiedArgument(compiled, anchor.statementIndex, exact, "intermediates", queryCache)
      : direct && authored.payloadSpans.intermediates
        ? structuredReferenceSource(authored, "intermediates", exact.statement.logicalText, authored.payloadSpans.intermediates)
        : null;
    const member = operand?.entries.find(({ leaf }) => leaf.start === knot.span.start && leaf.end === knot.span.end);
    if (direct && (compiled.document || operand) && member?.field !== "point") {
      noteUnsupportedAuthoredOperand?.();
      return null;
    }
    const span = member?.leaf ?? (knot.span.start === knot.span.end
      ? { start: exact.logicalPosition, end: exact.logicalPosition } : knot.span);
    const range = physicalRangeForLogical(exact, span, position);
    const region = physicalRangeForLogical(exact, knot.rawSpan, position);
    if (range && region) return { target: targetFromExpectation(anchor, {
      expectedGeometryInterface: operand?.geometryInterface ?? "point", role: "geometry", multiplicity: "single"
    }, range), region };
  }
  const transformationTarget = transformationTargetFor(source, position, exact, compiled, anchor);
  if (transformationTarget) {
    if (authored?.kind === "transformation" && authored.construction === "edge" &&
        transformationTarget.multiplicity === "single") {
      return { target: transformationTarget, region: transformationTarget.range, exactActivationOnly: true };
    }
    return { target: transformationTarget, region: lineRangeAt(source.normalizedSource, position) };
  }

  const primary = dslCallAuthoringContextAt(source, position, {
    sourceMap: map,
    statement: exact.statement,
    statementIndex: exact.statementIndex
  });
  for (const call of [primary]) {
    if (!call) continue;
    const target = targetForCall(source, position, exact, compiled, anchor, call, queryCache);
    if (!target) continue;
    if (target.multiplicity === "multiple" && target.activationRange) {
      return { target, region: target.activationRange };
    }
    const candidateLine = lineRangeAt(source.normalizedSource, position);
    const argument = activeCallArgument(call);
    const callEnd = matchingDslDelimiter(call.logicalText, call.callee.logicalOpenParen);
    const callArguments = scanCallArgs(call.logicalText, {
      start: call.callee.logicalOpenParen + 1,
      end: callEnd >= 0 ? callEnd : call.logicalText.length
    }).args;
    const physicalArgument = argument
      ? physicalSpanForLogicalRange(exact.map, exact.statement, argument.segment)
      : null;
    const argumentRegion = physicalArgument?.segments.length === 1
      ? physicalArgument.segments[0]
      : null;
    const region = callArguments.length <= 1 || !argumentRegion
      ? candidateLine
      : argumentRegion;
    return { target, region };
  }

  const target = emptyConstructionTarget(position, exact, compiled, anchor) ??
    typedDeclarationTarget(position, exact, anchor);
  return target
    ? { target, region: lineRangeAt(source.normalizedSource, position) }
    : null;
};

const targetCandidatesOnLine = (
  source: SourceSnapshot,
  position: number,
  compiled: CompiledDslDocument,
  map: LogicalStatementSourceMap,
  queryCache: ReferencePickQueryCache
): ReferencePickTargetCandidate[] => {
  const line = lineRangeAt(source.normalizedSource, position);
  const lineStatements = queryCache.statementsOnLine;
  const candidates: ReferencePickTargetCandidate[] = [];
  for (let probe = line.from; probe <= line.to; probe += 1) {
    const candidate = targetCandidateAt(source, probe, compiled, map, queryCache, lineStatements);
    if (!candidate || (candidate.exactActivationOnly &&
        (candidate.exactParameterOwner?!containsRange(candidate.region,position):
          classifyDslCaretHit(candidate.target.range, position, source.normalizedSource.length) === "none"))) continue;
    if (candidates.some((existing) => sameTarget(existing.target, candidate.target))) continue;
    candidates.push(candidate);
  }
  if (candidates.length === 1) {
    return candidates[0]!.exactActivationOnly ? candidates : [{ ...candidates[0]!, region: line }];
  }

  // `10 +` has one empty operand and one concrete operand in the same named
  // parameter. The empty operand owns the otherwise-unique physical line for
  // broad activation, while the concrete operand remains exact-only. A second
  // argument on the same line keeps the parameter-local region instead.
  const empty = candidates.filter((candidate) => candidate.target.range.from === candidate.target.range.to);
  const regions = candidates.reduce<DslReferencePickRange[]>((result, candidate) =>
    result.some((region) => sameRange(region, candidate.region)) ? result : [...result, candidate.region], []);
  if (empty.length === 1 && !empty[0]!.exactParameterOwner && regions.length === 1) {
    const emptyTarget = empty[0]!.target;
    return candidates.map((candidate) => candidate.target === emptyTarget
      ? { ...candidate, region: line }
      : candidate);
  }
  return candidates;
};

const numericCandidateRegion = (
  candidate: ReferencePickTargetCandidate,
  candidates: readonly ReferencePickTargetCandidate[]
): DslReferencePickRange => {
  if (candidate.target.role !== "numericPropertyBase") return candidate.region;
  const sameRegion = candidates.filter((other) =>
    other.target.role === "numericPropertyBase" && sameRange(other.region, candidate.region)
  );
  return sameRegion.length > 1 ? candidate.target.range : candidate.region;
};

const targetWithActivation = (
  candidate: ReferencePickTargetCandidate,
  activationRange: DslReferencePickRange
): DslReferencePickTarget => ({
  ...candidate.target,
  activationRange: { ...activationRange }
});

const targetResolutionForCandidates = (
  source: SourceSnapshot,
  position: number,
  exactCandidate: ReferencePickTargetCandidate | null,
  candidates: readonly ReferencePickTargetCandidate[]
): DslReferencePickTargetResolution => {
  // The exact structured operand is a different authored edit from the old
  // whole-list picker. Let it win only while the cursor is on its token.
  if (exactCandidate?.exactStructuredMarker)
    return { kind: "target", target: targetWithActivation(exactCandidate, exactCandidate.region) };
  if (candidates.length === 0) return { kind: "none" };

  const containingOrEmpty = candidates.filter((candidate) => {
    const range = candidate.target.range;
    return range.from === range.to ? position === range.from
      : classifyDslCaretHit(range, position, source.normalizedSource.length) === "inside";
  });
  const terminal = containingOrEmpty.length ? [] : preferredDslCaretHits(
    candidates, candidate => candidate.target.range, position, source.normalizedSource.length
  );
  const exactHits = containingOrEmpty.length ? containingOrEmpty : terminal;
  // The enclosing scalar-expression fallback can also see a builtin's
  // authored geometry argument. Its canonical argument role owns that same
  // nonempty range; do not convert it into a generic numeric property pick.
  const exactRangeCandidates = exactHits.filter(({ target }) =>
    target.role !== "numericPropertyBase" || target.range.from === target.range.to ||
    !exactHits.some(({ target: other }) => other.role === "geometry" &&
      other.sourceAnchor.statementIndex === target.sourceAnchor.statementIndex &&
      sameRange(other.range, target.range))
  );
  if (exactRangeCandidates.length === 1) {
    const candidate = exactRangeCandidates[0]!;
    return {
      kind: "target",
      target: targetWithActivation(candidate, numericCandidateRegion(candidate, candidates))
    };
  }
  if (terminal.length && exactRangeCandidates.length > 1) {
    return { kind: "ambiguous", targets: exactRangeCandidates.map(candidate =>
      targetWithActivation(candidate, numericCandidateRegion(candidate, candidates))) };
  }

  const regionCandidates = candidates.filter((candidate) => containsRange(candidate.region, position));
  const empty = regionCandidates.filter((candidate) => candidate.target.range.from === candidate.target.range.to);
  if (empty.length === 1) {
    const candidate = empty[0]!;
    return {
      kind: "target",
      target: targetWithActivation(candidate, candidate.region)
    };
  }
  if (empty.length > 1) {
    return {
      kind: "ambiguous",
      targets: empty.map((candidate) => targetWithActivation(candidate, candidate.region))
    };
  }

  if (regionCandidates.length === 1) {
    const candidate = regionCandidates[0]!;
    return {
      kind: "target",
      target: targetWithActivation(candidate, candidate.region)
    };
  }

  if (regionCandidates.length > 1) {
    return {
      kind: "ambiguous",
      targets: regionCandidates.map((candidate) => targetWithActivation(
        candidate,
        numericCandidateRegion(candidate, candidates)
      ))
    };
  }

  if (exactCandidate && candidates.length === 1) {
    return {
      kind: "target",
      target: targetWithActivation(candidates[0]!, lineRangeAt(source.normalizedSource, position))
    };
  }

  if (candidates.length === 1) {
    return {
      kind: "target",
      target: targetWithActivation(candidates[0]!, lineRangeAt(source.normalizedSource, position))
    };
  }

  return {
    kind: "ambiguous",
    targets: candidates.map((candidate) => targetWithActivation(
      candidate,
      numericCandidateRegion(candidate, candidates)
    ))
  };
};

/** Prove the authored slot containing a selected occurrence, without Canvas activation. */
export const queryDslReferencePickTargetAtOccurrence = (
  { source, position, semantic }: DslReferencePickQueryInput,
  statementIndex: number,
  occurrence: DslReferencePickRange
): DslReferencePickTarget | null => {
  if (!Number.isInteger(position) || occurrence.from < 0 || occurrence.to > source.normalizedSource.length ||
      occurrence.from >= occurrence.to || !containsRange(occurrence, position)) return null;
  const compiled = exactCompiledSemantic(source, semantic);
  if (!compiled) return null;
  const map = compiled.spans.sourceMap;
  const target = checkedMeasurementTargetAt(compiled, position) ?? targetCandidateAt(source, position, compiled, map)?.target;
  return target && target.sourceAnchor.statementIndex === statementIndex &&
    target.range.from <= occurrence.from && target.range.to >= occurrence.to ? target : null;
};

/** The compiler can project logical substatements inside an authored
 * envelope. A physically exact checked measurement slot is a stronger owner
 * than that envelope; the same authority applies to ordinary body consts. */
const checkedMeasurementTargetAt = (compiled: CompiledDslDocument, position: number) => {
  const matches = compiled.statements.flatMap((statement,index) =>
    position >= statement.documentRange.from && position <= statement.documentRange.to
      ? (statement.kind==="typedDeclaration"?(wholeMeasurementCheckedSourceFor(compiled,index)??wholeMeasurementDraftSourceFor(compiled,index)):
        statement.kind==="element"?(parameterMeasurementTupleDraftFor(compiled,index)??parameterMeasurementDraftSourceFor(compiled,index)):null)?.source.slots.map(slot=>slot.target)??[]:[]);
  const exact = preferredDslCaretHits(matches, target => target.range, position, compiled.spans.sourceMap.source.length);
  return exact.length === 1 ? exact[0]! : null;
};

/**
 * Identify the one exact-current Source Editor range that may be mutated by a
 * Canvas reference-pick session. The query is host-neutral and read-only. It
 * accepts no last-good semantic recovery: source text, revision, compiled
 * source map, statement identity, lexical scope, and active argument must all
 * agree or the query fails closed.
 */
export const queryDslReferencePickTarget = ({
  source,
  position,
  semantic
}: DslReferencePickQueryInput): DslReferencePickTarget | null => {
  const resolution = queryDslReferencePickTargetResolution({ source, position, semantic });
  return resolution.kind === "target" ? resolution.target : null;
};

/** Distinguish a concrete attempted call field from a neutral caret. Use
 * the same current authored call and argument spans as target resolution;
 * no guessed parameter role or candidate authority is granted here.
 * The inclusive token edge covers VS Code's selection end on a comma. */
const attemptedCallFieldAt = (
  source: SourceSnapshot, position: number, map: LogicalStatementSourceMap,
  statements: readonly StatementReference[]
): boolean => {
  const exact=exactPositionAt(source,position,map,statements);
  if(!exact)return false;
  const call=dslCallAuthoringContextAt(source,position,{
    sourceMap:map,statement:exact.statement,statementIndex:exact.statementIndex
  });
  if(!call||call.sourceRevision!==source.sourceRevision||
     call.sourceOrderAnchor.statementIndex!==exact.statementIndex)return false;
  const open=call.callee.logicalOpenParen;
  const close=matchingDslDelimiter(call.logicalText,open);
  const args=scanCallArgs(call.logicalText,{start:open+1,end:close<0?call.logicalText.length:close}).args;
  return args.some(arg=>{
    const from=arg.keySpan?.start??arg.valueSpan.start,to=arg.valueSpan.end;
    return from<to&&call.logicalCursorPosition>=from&&call.logicalCursorPosition<=to;
  });
};

/**
 * Resolves the broad Source activation region without weakening the exact
 * mutation range. Multiple targets on one line remain explicit ambiguity so
 * the Extension Host can ask the user before entering Canvas Pick Mode.
 */
export const queryDslReferencePickTargetResolution = ({
  source,
  position,
  semantic
}: DslReferencePickQueryInput): DslReferencePickTargetResolution => {
  observeReferencePickProbe?.("broadResolution", position);
  if (!Number.isInteger(position) || position < 0 || position > source.normalizedSource.length) return { kind: "none" };
  const compiled = exactCompiledSemantic(source, semantic);
  if (!compiled) return { kind: "none" };
  const map = compiled.spans.sourceMap;
  const checkedTarget = checkedMeasurementTargetAt(compiled, position);
  if (checkedTarget && !map.statements.some(statement => statement.range.from === checkedTarget.sourceAnchor.statementRange.from &&
      statement.range.to === checkedTarget.sourceAnchor.statementRange.to)) return { kind: "target", target: checkedTarget };
  const line = lineRangeAt(source.normalizedSource, position);
  const statementsOnLine = map.statements.flatMap((statement, statementIndex) =>
    statement.range.from <= line.to && statement.range.to >= line.from
      ? [{ statement, statementIndex }]
      : []
  );
  for (const {statement} of statementsOnLine) {
    if (position < statement.range.from || position > statement.range.to ||
        !Object.hasOwn(sewingKeywords,/^(?:export\s+)?([a-zA-Z]+)\s/u.exec(statement.logicalText)?.[1] ?? "")) continue;
    const sourceAnchor = sourceAnchorForLogical(compiled, statement);
    if (!sourceAnchor || compiled.statements[sourceAnchor.statementIndex].kind !== "sewing") continue;
    const sewing = sewingPickSlotAt(compiled, sourceAnchor.statementIndex, position);
    if (!sewing) return {kind: "none"};
    return {kind:"target", target: {sourceAnchor, sewing, range: sewing.span,
      role: "geometry", multiplicity: "single", expectedGeometryInterface: sewing.geometry ?? "path"}};
  }
  const queryCache: ReferencePickQueryCache = {
    statementsOnLine,
    memberChecks: new Map(),
    occupied: new Map(),
    pureOwners:new Map(),
    anchors: new WeakMap()
  };
  let unsupportedOperand = false;
  const noteUnsupportedOperand = () => { unsupportedOperand = true; };
  let exactCandidate = targetCandidateAt(source, position, compiled, map, queryCache, undefined, noteUnsupportedOperand);
  // A line-end comment is trivia, not an authored operand. Its preceding
  // lexical code boundary can authorize only the existing whole-array
  // target, and only when that exact bracket span contains the entire
  // comment and the caret. Never reuse a nearby single/other argument.
  if(!unsupportedOperand&&statementsOnLine.length){
    const statement=statementsOnLine[0]!.statement;
    const localPrefix=source.normalizedSource.slice(statement.range.from,Math.max(line.from,statement.range.from));
    const lineIndex=statement.range.startLine-1+(localPrefix.match(/\n/g)?.length??0);
    const lexical=map.lexicalLines[lineIndex];
    const comment=lexical?.comments.find(item=>item.kind==="line"&&line.from+item.start<=position&&position<=line.from+item.end);
    if(comment&&lexical?.code.slice(0,comment.start).trim()){
      const commentStart=line.from+comment.start;
      // Lexical code masks intervening block comments and all whitespace.
      // Only the end of real code before the line comment is a probe.
      const boundary=line.from+lexical.code.slice(0,comment.start).trimEnd().length;
      const candidate=exactCandidate??targetCandidateAt(source,boundary,compiled,map,queryCache);
      const target=candidate?.target;
      const owner=target&&compiled.statements[target.sourceAnchor.statementIndex];
      if(candidate&&target&&target.multiplicity==="multiple"&&target.role==="geometry"&&
        (owner?.kind==="element"||owner?.kind==="typedDeclaration")&&
        source.normalizedSource[target.range.from]==="["&&source.normalizedSource[target.range.to-1]==="]"&&
        target.range.from<commentStart&&line.from+comment.end<target.range.to&&containsRange(target.range,position)){
        if(owner.kind==="typedDeclaration"){
          const slot=pureConstructionSlotForTarget(compiled,target);
          if(!slot||slot.multiplicity!=="multiple"||slot.structure!=="list")return {kind:"none"};
        }else{
          const call=dslCallAuthoringContextAt(source,boundary,{sourceMap:map});
          const argument=call?.kind==="construction"?activeCallArgument(call):null;
          if(!call||!argument?.scanned?.key||call.sourceOrderAnchor.statementRange.from!==target.sourceAnchor.statementRange.from||call.sourceOrderAnchor.statementRange.to!==target.sourceAnchor.statementRange.to)return {kind:"none"};
          const open=call.callee.logicalOpenParen,close=matchingDslDelimiter(call.logicalText,open);
          const args=scanCallArgs(call.logicalText,{start:open+1,end:close<0?call.logicalText.length:close}).args;
          if(args.filter(arg=>arg.key===argument.scanned!.key).length!==1)return {kind:"none"};
        }
        return {kind:"target",target:targetWithActivation(candidate,target.activationRange??candidate.region)};
      }
      // Other comments retain existing resolution behavior; no new target
      // is inferred from the failed array proof.
    }
  }
  if (!exactCandidate && !unsupportedOperand && position > 0 &&
      compiled.stagedRootScalarReferenceRoles &&
      /^[,)]$/.test(source.normalizedSource[position] ?? "") && /[^\s]/.test(source.normalizedSource[position - 1]!)) {
    // At the comma or close-paren the call scanner may no longer assign the
    // preceding operand. An occupied unsupported postfix still owns this edge.
    targetCandidateAt(source, position - 1, compiled, map, queryCache, undefined, noteUnsupportedOperand);
  }
  if(exactCandidate?.exactPureOwner)return {kind:"target",target:targetWithActivation(exactCandidate,exactCandidate.region)};
  if (!exactCandidate && unsupportedOperand) return { kind: "none", reason: "unproved-field" };
  // Blank continuation lines have no logical offset. Reuse the next real
  // fragment only inside an explicitly proven list span.
  if (!exactCandidate) {
    for (const { statement } of statementsOnLine) {
      const next = statement.segments.find(segment => segment.from > position);
      if (!next || source.normalizedSource.slice(line.from, position).trim() ||
          (source.normalizedSource.slice(line.from, line.to).trim() &&
            source.normalizedSource.slice(position, next.from).trim())) continue;
      const candidate = targetCandidateAt(source, next.from, compiled, map, queryCache);
      if (candidate?.target.multiplicity === "multiple" &&
          candidate.target.activationRange && containsRange(candidate.target.activationRange, position)) {
        exactCandidate = candidate;
        break;
      }
    }
  }
  if (exactCandidate?.target.multiplicity === "multiple" && exactCandidate.target.activationRange) {
    return { kind: "target", target: exactCandidate.target };
  }
  const candidates = targetCandidatesOnLine(source, position, compiled, map, queryCache)
    .filter(candidate => candidate.target.multiplicity !== "multiple" || !candidate.target.activationRange);
  const resolved = targetResolutionForCandidates(source, position, exactCandidate, candidates);
  if(resolved.kind!=="none")return resolved;
  if(checkedTarget)return { kind: "target", target: checkedTarget };
  return attemptedCallFieldAt(source,position,map,statementsOnLine)?{kind:"none",reason:"unproved-field"}:resolved;
};

export type { SourceRevision, SourceSnapshot } from "./logicalStatementSourceMap";
