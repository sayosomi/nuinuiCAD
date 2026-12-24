import { numericVacancySlotsFor,numericVacancyDiagnosticSourceFor } from "./dslNumericVacancySource";
import { ordinaryBlankReferenceArgumentSource,isOrdinaryBlankReferenceArgument,ordinaryBlankDiagnosticSourceFor } from "./dslConstructionArgumentSource";
import { pureConstructionSyntaxFor } from "./dslPureConstructionReferenceSource";
import { isStaticNamedAuthoredScope } from "./sourceOwnership";
import { parseGeometryArrayExpression } from "./geometryArrayExpression";
import { staticExampleModuleOccurrencesFor } from "./referencePickExampleOccurrenceScope";
import { measurementDraftSourceFor,parameterMeasurementSourceFor } from "./dslMeasurementDraftSource";
import { dslValueTypesEqual, isDslValueTypeAssignable } from "./dslValueTypes";
import { isModuleShorthandArgument } from "./dslModuleParser";
import { geometryReferenceRoleForValueType,directConstructionGeometryArgument } from "./dslGeometryReferenceRole";
import { geometryMeasurementSourcesInStatement } from "./dslScalarGeometryCall";
import { moduleAngleMarkerFor, moduleAnglePointOwnerFor } from "./moduleAngleUnassignedReference";
import { scalarTypesEqual } from "../scalars/types";
import { scanLabelTextTemplate } from "../scalars/textTemplateScan";
import { parseDslSourceReference } from "./dslReferenceTokens";
import { isModuleGeometryInterfaceAssignable, moduleGeometryInterfaceTypeOfElement } from "./moduleGeometryInterfaces";
import { resolveSourceLexicalPath } from "./sourceLexicalNamespaceIndex";
import type { DslDiagnostic, DslModuleArgument, DslStatement, DslStructuredReferenceMarker, ParseDslResult } from "./dslTypes";
import type { ModuleGeometryPropertySourceTarget, ModuleGeometrySourceTarget, ModuleScalarExpressionSemantic, ModuleScalarSourceTarget } from "./moduleSemanticTypes";
import type { ModuleRuntimeContext, ModuleRuntimeDocument } from "./moduleRuntimeContext";
import { provenRootExampleBoundary } from "./exampleSourceProjection";
import { logicalOffsetToPhysical, physicalSpanForLogicalRange } from "./logicalStatementSourceMap";
import { authoredReferenceSlotOwnerFor, extractUnassignedSlotsFor, isPrivateTextLabel, structuredReferenceMarkersFor, transformCopyUnassignedSlotsFor, unassignedReferenceForOrdinaryArgument, UNASSIGNED_GEOMETRY_REFERENCE_TOKEN } from "./dslUnassignedReference";

export type ModuleBezierAngleProof = {
  ownerStatementId: string;
  definitionId: string;
  parameterKey: "startHandleAngleDeg" | "endHandleAngleDeg";
  fixedPointIds: Readonly<Partial<Record<number, string>>>;
  allowedPointIds: readonly string[];
};

export type GraphUnassignedReferenceTarget = {
  label: string;
  logicalSpan: DslModuleArgument["valueSpan"];
  physicalSpan: NonNullable<DslModuleArgument["valuePhysicalSpan"]>;
  geometryInterface: "point" | "line" | "path";
  role: "geometry" | "endpoint" | "numericPropertyBase";
  numericVacancy?: true;
  multiplicity?: "single" | "multiple";
  moduleArrayMemberIndex?:number;
  range: { from: number; to: number };
  phase?: "stageHeader" | "stagePoint";
  stageOrdinal?: number;
  /** Canonical numeric parameter call owns this incomplete operand. */
  parameterMeasurement?: true;
  /** Exact incomplete static pure-value constructor slot. */
  pureConstruction?: true;
  structuredSlot?: { index: number; field?: "point" | "source" | "left" | "right" | "lengthReceiver" | "coordinateReceiver" | "coordinateAngle" | "coordinateDistance" | "bezierAngle"; name?: string };
  exampleInstanceIds?: readonly string[];
  exampleRuntimePaths?: readonly (readonly string[])[];
  /** The Source slot is owned by this top-level Example, not by an instantiated Module body. */
  authoredExampleStatementId?: string;
  /** This first Example-only slice uses whole ordinary geometry from that Example. */
  ordinaryExampleCandidatesOnly?: true;
  /** This anchor releases a Text label only after validating its runtime drawable. */
  textLabelAnchor?: true;
  /** Shared literal Text: both exact Example calls read the same authored point. */
  coordinateReceiverProperty?: "x" | "y";
  coordinateAngleFixedPointId?: string;
  /** Whole coordinate-distance axis, scoped to ordinary points in the same authored owner. */
  coordinateDistanceFixedPointId?: string;
  moduleBezierAngle?: ModuleBezierAngleProof;
};

/** One exact authored Module call authority for geometry and scalar
 * argument operations. Runtime occurrence scope is operation-specific. */
export const moduleCallSourceAuthority=(authored:ParseDslResult,context:ModuleRuntimeContext,statementIndex:number)=>{
  const { graph, analysis, rootDocumentId } = context;
  const root = context.documentFor(rootDocumentId);
  const source = graph.rootSource;
  if (!graph.valid || analysis.graph !== graph || graph.rootDocumentId !== rootDocumentId ||
      !root || root.source !== source || source.normalizedSource !== authored.sourceMap.source ||
      source.sourceRevision !== authored.sourceRevision) return null;
  const statement = authored.statements[statementIndex];
  if (!statement || statement.kind !== "moduleInstance" || root.statements[statementIndex] !== statement||
      !authoredReferenceSlotOwnerFor(authored.statements,statement)) return null;
  const statementId = root.statementIdByStatementIndex.get(statementIndex);
  if (!statementId) return null;
  const instance = root.moduleSemanticAnalysis.instancesByStatementId.get(statementId);
  if (!instance || instance.statementIndex !== statementIndex ||
      instance.identity?.documentId !== rootDocumentId || instance.identity.localIdentity !== statementId ||
      instance.calleeResolution !== "resolved") return null;
  const imported = instance.authoredCalleeImport;
  const callee = instance.callee;
  const definitionId = callee?.definitionIdentity;
  if (!definitionId) return null;
  const defining = context.documentFor(definitionId.documentId);
  const location = callee.definitionLocation;
  if (definitionId.documentId === rootDocumentId) {
    if (imported || defining !== root || location?.source.kind !== "root-current" ||
        location.source.documentId !== rootDocumentId || location.source.sourceRevision !== source.sourceRevision ||
        root.statementIdByStatementIndex.get(callee.definitionStatementIndex) !== definitionId.localIdentity ||
        root.statements[callee.definitionStatementIndex]?.kind !== "moduleDefinition") return null;
  } else if (!imported || defining?.source.kind !== "dependency-saved" || location?.source.kind !== "dependency-saved" ||
      location.source.documentId !== defining.source.documentId ||
      location.source.savedSourceFingerprint !== defining.source.savedSourceFingerprint ||
      graph.dependencyFingerprints.get(definitionId.documentId) !== defining.source.savedSourceFingerprint ||
      !graph.edges.some(edge => edge.status === "resolved" && edge.importerDocumentId === rootDocumentId &&
        edge.importIdentity.localIdentity === imported.statementId && edge.targetDocumentId === definitionId.documentId)) return null;
  const definition = context.definitionFor(definitionId);
  if (!definition || definition.statementId !== definitionId.localIdentity) return null;

  return {graph,root,source,statement,statementId,instance,definitionId,definition};
};

/**
 * The original graph may have incomplete-value diagnostics. Its current,
 * document-qualified callee and checked signature still own the authored slot;
 * this proof alone does not authorize materialization or candidate geometry.
 */
export const moduleGeometryArgumentSourceSlots = (
  authored: ParseDslResult,
  context: ModuleRuntimeContext,
  statementIndex: number, state:"marker"|"occupied"
) => {
  const authority=moduleCallSourceAuthority(authored,context,statementIndex);
  if(!authority)return [];
  const {source,root,statement,instance,definitionId,definition}=authority;
  const callerId = instance.callerModuleDefinitionStatementId;
  const occurrences=callerId&&instance.callerModuleDefinitionIdentity?staticExampleModuleOccurrencesFor(context,instance.callerModuleDefinitionIdentity):undefined;
  const exampleInstanceIds=occurrences?[...new Set(occurrences.map(row=>row.exampleInstanceId))]:undefined;
  const exampleRuntimePaths=occurrences?.map(row=>row.runtimePath);
  if (callerId && !exampleInstanceIds?.length) return [];
  const counts = namedArgumentCounts(statement);
  return statement.arguments.flatMap((argument,argumentIndex) => {
    if(!argument.label||counts.get(argument.label)!==1||!argument.value||isModuleShorthandArgument(argument)||
       (state==="marker"?!argument.value.includes(UNASSIGNED_GEOMETRY_REFERENCE_TOKEN):argument.value===UNASSIGNED_GEOMETRY_REFERENCE_TOKEN))return [];
    const matches=definition.parameters.filter(parameter=>parameter.name===argument.label);
    const parameter=matches[0],role=geometryReferenceRoleForValueType(parameter?.valueType);
    if(matches.length!==1||!parameter||!role||state==="marker"&&(!parameter.required||role.optional))return [];
    const physical=argument.valuePhysicalSpan,range=physical?.segments[0];
    const labelPhysical=argument.labelPhysicalSpan,labelRange=labelPhysical?.segments[0];
    if(!range||physical.sourceRevision!==authored.sourceRevision||physical.segments.length!==1||
       !argument.labelSpan||argument.labelSpan.end>argument.valueSpan.start||
       !labelRange||labelPhysical.sourceRevision!==authored.sourceRevision||labelPhysical.segments.length!==1||
       labelRange.to>range.from||source.normalizedSource.slice(labelRange.from,labelRange.to)!==argument.label||
       source.normalizedSource.slice(range.from,range.to)!==argument.value)return [];
    if(state==="occupied"){
      const bindings=instance.parameterBindings.filter(binding=>binding.argumentLabel===argument.label&&
        binding.argumentIndex===argumentIndex&&binding.argumentSpan?.start===argument.valueSpan.start&&
        binding.argumentSpan.end===argument.valueSpan.end);
      const binding=bindings[0],reference=binding?.value?.kind==="geometry"?binding.value.reference:null;
      if(bindings.length!==1||binding?.state!=="supplied"||binding.usesDefault||
         binding.parameterIndex!==parameter.parameterIndex||binding.parameterName!==parameter.name||
         !binding.parameterValueType||!parameter.valueType||!dslValueTypesEqual(binding.parameterValueType,parameter.valueType))return [];
      if(role.multiplicity==="single"){
        if(!reference||!reference.target||(reference.resolution!=="resolved"&&reference.resolution!=="deferred")||
           reference.expectedGeometryKind!==(role.expectedGeometryInterface==="point"?"point":"line")||reference.source!==argument.value)return [];
      }else{
        const value=binding.value,required=parameter.valueType.kind==="optional"?parameter.valueType.valueType:parameter.valueType;
        if(required.kind!=="array")return [];
        // Geometry collection literals are lowered by the canonical Module
        // geometry-array owner, not the generic scalar collection semantic
        // binding. Use its parser for source shape; the exact native
        // before/after call proof independently validates lowered members.
        if(value?.kind==="collection"||value?.kind==="collectionLiteral"){
          if(!isDslValueTypeAssignable(value.valueType,required)||value.source!==argument.value)return [];
        }else{
          const parsed=parseGeometryArrayExpression(argument.value,undefined,root.moduleSemanticAnalysis.stagedRootScalarReferenceRoles);
          if(value!==null||parsed.expression?.kind!=="literal"||parsed.diagnostics.length)return [];
        }
      }
    }
    const base={argument,definitionId,parameterIndex:parameter.parameterIndex,label:argument.label,
      logicalSpan:argument.valueSpan,physicalSpan:physical,geometryInterface:role.expectedGeometryInterface,role:role.role,
      multiplicity:role.multiplicity,range,moduleArrayMemberIndex:undefined as number|undefined,...(exampleInstanceIds?{exampleInstanceIds,exampleRuntimePaths}:{})};
    if(state!=="marker"||argument.value===UNASSIGNED_GEOMETRY_REFERENCE_TOKEN)return [base];
    if(role.multiplicity!=="multiple")return [];
    const parsed=parseGeometryArrayExpression(argument.value,undefined,root.moduleSemanticAnalysis.stagedRootScalarReferenceRoles);
    if(parsed.expression?.kind!=="literal"||parsed.diagnostics.length)return [];
    const members=parsed.expression.members;
    // The AST owns each literal member and its exact source span; reject a
    // marker buried in any unsupported expression rather than editing it.
    if(members.some(member=>member.text!==UNASSIGNED_GEOMETRY_REFERENCE_TOKEN&&member.text.includes(UNASSIGNED_GEOMETRY_REFERENCE_TOKEN)))return [];
    return members.flatMap((member,index)=>{
      if(member.text!==UNASSIGNED_GEOMETRY_REFERENCE_TOKEN)return [];
      const span={from:range.from+member.span.start,to:range.from+member.span.end};
      if(source.normalizedSource.slice(span.from,span.to)!==member.text)return [];
      return [{...base,logicalSpan:{start:argument.valueSpan.start+member.span.start,end:argument.valueSpan.start+member.span.end},
        physicalSpan:{sourceRevision:physical.sourceRevision,segments:[span]},range:span,multiplicity:"single" as const,moduleArrayMemberIndex:index}];
    });
  });
};

/** Marker projection uses the same resolved Module parameter/argument slot
 * as occupied arguments. Runtime occurrence admission remains separate. */
export const resolveModuleUnassignedArguments=(authored:ParseDslResult,context:ModuleRuntimeContext,statementIndex:number)=>
  moduleGeometryArgumentSourceSlots(authored,context,statementIndex,"marker");

const structuredGraphTargets = (
  authored: ParseDslResult,
  label: string,
  markers: readonly DslStructuredReferenceMarker[],
  exampleInstanceIds?: readonly string[]
): GraphUnassignedReferenceTarget[] => markers.flatMap(marker => {
  const physicalSpan = marker.physicalSpan;
  const range = physicalSpan.segments[0];
  if (physicalSpan.sourceRevision !== authored.sourceRevision || physicalSpan.segments.length !== 1 ||
      !range || authored.sourceMap.source.slice(range.from, range.to) !== UNASSIGNED_GEOMETRY_REFERENCE_TOKEN) return [];
  return [{ label, logicalSpan: marker.span, physicalSpan, geometryInterface: marker.geometryInterface,
    role: "geometry", range, structuredSlot: { index: marker.index, field: marker.field },
    ...(marker.coordinateReceiverProperty ? { coordinateReceiverProperty: marker.coordinateReceiverProperty } : {}),
    ...(exampleInstanceIds ? { exampleInstanceIds } : {}) }];
});

const hasLiteralTextWithAnchorSlot = (statement: Extract<DslStatement, { kind: "element" }>) => {
  const texts = statement.attrs.filter(attribute => attribute.key === "text");
  const anchors = statement.attrs.filter(attribute => attribute.key === "anchor");
  if(texts.length!==1||anchors.length!==1||(!anchors[0]?.value&&!isOrdinaryBlankReferenceArgument(statement,"anchor")))return false;
  const raw = texts[0]!.value;
  const literal = scanLabelTextTemplate(raw, { start: 0, end: raw.length });
  return literal && literal.kind !== "error" && !literal.concatenated &&
    literal.segments.every(segment => segment.kind === "literal");
};

const callsOfDefinition = (context: ModuleRuntimeContext, definitionId: string) =>
  context.analysis.instances.filter(instance => instance.callee?.definitionIdentity?.documentId === context.rootDocumentId &&
    instance.callee.definitionIdentity.localIdentity === definitionId);

/** A typed angle call in a private numeric parameter, within the existing
 * exact static Group occurrence authority. Its expression AST owns the call
 * and every marker; the shared native parameter receipt owns publication. */
const moduleBezierAngleTargets = (
  authored: ParseDslResult, context: ModuleRuntimeContext, root: ModuleRuntimeDocument,
  statement: Extract<DslStatement, { kind: "element" }>, index: number, directIds: readonly string[]
): GraphUnassignedReferenceTarget[] => {
  const marker = UNASSIGNED_GEOMETRY_REFERENCE_TOKEN;
  const fields = statement.attrs.filter(a => (a.key === "startAngle" || a.key === "endAngle") && a.value.includes(marker));
  const field = fields[0];
  if (statement.category !== "curve" || statement.construction !== "bezier" || statement.extractPart ||
      !statement.nameSpan || fields.length !== 1 || !field ||
      statement.attrs.filter(a => a.key === field.key).length !== 1 ||
      statement.attrs.some(a => a !== field && a.value.includes(marker)) ||
      directIds.length !== 1) return [];
  const owner = authoredReferenceSlotOwnerFor(authored.statements, statement);
  if (owner?.kind !== "module") return [];
  let enclosing = statement.enclosing;
  let depth = 0;
  while (enclosing && enclosing.statementIndex !== owner.definitionIndex) {
    const group = authored.statements[enclosing.statementIndex];
    if (enclosing.branch !== "then" || !isStaticNamedAuthoredScope(group)) return [];
    depth++;
    enclosing = group.enclosing;
  }
  if (!depth || enclosing?.branch !== "then") return [];
  const definitionId = root.statementIdByStatementIndex.get(owner.definitionIndex);
  const ownerStatementId = root.statementIdByStatementIndex.get(index);
  const definition = definitionId && root.moduleSemanticAnalysis.definitionsByStatementId.get(definitionId);
  if (!definitionId || !ownerStatementId || !definition ||
      definition.identity?.documentId !== root.documentId || definition.identity.localIdentity !== definitionId ||
      !definition.bodyStatementIds.includes(ownerStatementId)) return [];
  const calls = callsOfDefinition(context, definitionId);
  const call = calls[0];
  const boundary = provenRootExampleBoundary(authored);
  const instance = call && authored.statements[call.statementIndex];
  if (!boundary || calls.length !== 1 || !call || call.statementId !== directIds[0] ||
      call.calleeResolution !== "resolved" || call.identity?.documentId !== root.documentId ||
      call.identity.localIdentity !== call.statementId || root.statementIdByStatementIndex.get(call.statementIndex) !== call.statementId ||
      instance?.kind !== "moduleInstance" || instance.enclosing?.branch !== "then" ||
      instance.enclosing.statementIndex !== boundary.openerIndex) return [];
  const measured=geometryMeasurementSourcesInStatement(authored,statement).filter(call=>call.site.kind==="parameter"&&
    call.site.label===field.key&&!call.dynamic&&call.builtin==="angle");
  const operands=measured.length===1?measured[0]!.slots:undefined;
  if (!operands || operands.length !== 2 || operands.some(o => o.geometryInterface !== "point")||
      field.value.split(marker).length-1!==operands.filter(o=>o.source===marker).length) return [];
  const pointOwners = moduleAnglePointOwnerFor(authored, root, index, definition.bodyStatementIds, true);
  if (!pointOwners) return [];
  const fixedPointIds: Partial<Record<number, string>> = {};
  const markers: DslStructuredReferenceMarker[] = [];
  for (const { source, ordinal,logicalSpan,physicalSpan } of operands) {
    if (source !== marker) {
      const parsed = parseDslSourceReference(source);
      if (parsed.kind !== "valid" || parsed.reference.property !== null || parsed.reference.occurrenceIndex !== null ||
          parsed.reference.postfix?.length) return [];
      const id = pointOwners.exactPoint(parsed.reference.path);
      if (!id) return [];
      fixedPointIds[ordinal] = id;
      continue;
    }
    markers.push({ field: "bezierAngle", index: ordinal, geometryInterface: "point", span:logicalSpan, physicalSpan });
  }
  if (!markers.length) return [];
  const { allowedPointIds } = pointOwners;
  const proof: ModuleBezierAngleProof = { ownerStatementId, definitionId, fixedPointIds, allowedPointIds,
    parameterKey: field.key === "startAngle" ? "startHandleAngleDeg" : "endHandleAngleDeg" };
  const targets = structuredGraphTargets(authored, field.key, markers, directIds);
  return targets.length === markers.length ? targets.map(slot => ({ ...slot, moduleBezierAngle: proof })) : [];
};

/** Canonical physical ordinary unassigned argument, before the separate
 * scope/occurrence proof attaches its exact runtime owners. */
const ordinaryGraphTargetForAttribute=(
  authored:ParseDslResult,statement:Extract<DslStatement,{kind:"element"}>,
  attribute:Extract<DslStatement,{kind:"element"}>["attrs"][number],
  marker:{geometryInterface:"point"|"line"|"path";role:"geometry"|"endpoint"}|undefined
):GraphUnassignedReferenceTarget|undefined=>{
  if(!marker&&isOrdinaryBlankReferenceArgument(statement,attribute.key)){
    const logical=authored.logicalStatementByRangeFrom.get(statement.documentRange.from);
    const blank=logical&&ordinaryBlankReferenceArgumentSource(statement,attribute.key,logical,authored.sourceMap);
    const range=blank?.physical.segments[0];
    return blank&&range?{label:attribute.key,logicalSpan:blank.span,physicalSpan:blank.physical,range,
      geometryInterface:blank.schema.role.expectedGeometryInterface,role:blank.schema.role.role,multiplicity:blank.schema.role.multiplicity}:undefined;
  }
  const physicalSpan=attribute.physicalSpan,range=physicalSpan?.segments[0];
  const schema=directConstructionGeometryArgument(statement,attribute.key);
  if(!schema||!marker||!physicalSpan||physicalSpan.sourceRevision!==authored.sourceRevision||physicalSpan.segments.length!==1||
     !range||authored.sourceMap.source.slice(range.from,range.to)!==UNASSIGNED_GEOMETRY_REFERENCE_TOKEN)return undefined;
  return {label:attribute.key,logicalSpan:{start:attribute.valueStart,end:attribute.valueEnd},
    physicalSpan,geometryInterface:marker.geometryInterface,role:marker.role,range,...(schema.role.multiplicity==="multiple"?{multiplicity:"multiple" as const}:{})};
};

/** Resolve private authored drawable slots for an exact same-file Example.
 * Only ordinary geometry slots can also use a unique static Group occurrence. */
export const resolveExampleModuleUnassignedReferences = (
  authored: ParseDslResult, context: ModuleRuntimeContext, statementIndex: number
): GraphUnassignedReferenceTarget[] => {
  const root = context.documentFor(context.rootDocumentId);
  const statement = authored.statements[statementIndex];
  if (!context.graph.valid || context.analysis.graph !== context.graph || !root || root.source !== context.graph.rootSource ||
      authored.sourceRevision !== context.graph.rootSource.sourceRevision || authored.sourceMap !== context.graph.nodes.get(context.rootDocumentId)?.artifact.parsed.sourceMap ||
      statement?.kind !== "element" || statement.exported || root.statements[statementIndex] !== statement) return [];
  const statementId = root.statementIdByStatementIndex.get(statementIndex);
  const directIds = statementId ? exampleInstancesForBodyStatement(authored, root, statement, statementId, undefined, "static-example") : [];
  if (statement.category === "curve" && statement.construction === "bezier" &&
      statement.attrs.some(a => (a.key === "startAngle" || a.key === "endAngle") && a.value.includes(UNASSIGNED_GEOMETRY_REFERENCE_TOKEN))) {
    return moduleBezierAngleTargets(authored, context, root, statement, statementIndex, directIds);
  }
  const text=isPrivateTextLabel(statement);
  const literalAnchor=text&&hasLiteralTextWithAnchorSlot(statement);
  const textAttribute=text?statement.attrs.find(attribute=>attribute.key==="text"):undefined;
  const measured=text&&provesTextMeasurement(authored,root,statementIndex,textAttribute);
  const staticScope=authoredReferenceSlotOwnerFor(authored.statements,statement,true);
  const staticDefinition=staticScope?.kind==="module"?root.statementIdByStatementIndex.get(staticScope.definitionIndex):undefined;
  const occurrences=(!text||literalAnchor||measured)&&staticDefinition?staticExampleModuleOccurrencesFor(context,{documentId:context.rootDocumentId,localIdentity:staticDefinition}):undefined;
  const exampleInstanceIds=occurrences?[...new Set(occurrences.map(row=>row.exampleInstanceId))]:directIds.length||text||!statementId?directIds:
    exampleInstancesForBodyStatement(authored,root,statement,statementId,undefined,"unique-grouped");
  const exampleRuntimePaths=occurrences?.map(row=>row.runtimePath);
  if(!exampleInstanceIds.length||text&&!literalAnchor&&!measured&&exampleInstanceIds.length!==1)return [];
  const grouped = !occurrences?.length&&!directIds.length;
  let groupedHasStructuredSlot = false;
  const targets = statement.attrs.flatMap((attribute): GraphUnassignedReferenceTarget[] => {
    const logical = authored.logicalStatementByRangeFrom.get(statement.documentRange.from);
    const structured = logical && structuredReferenceMarkersFor(logical.logicalText, statement, attribute,
      span => physicalSpanForLogicalRange(authored.sourceMap, logical, span));
    if (structured?.length) {
      groupedHasStructuredSlot = grouped;
      return !grouped && (!text || measured)
        ? structuredGraphTargets(authored, attribute.key, structured, exampleInstanceIds).map(slot=>({...slot,...(exampleRuntimePaths?{exampleRuntimePaths}:{})})) : [];
    }
    const target=ordinaryGraphTargetForAttribute(authored,statement,attribute,unassignedReferenceForOrdinaryArgument(statement,attribute));
    return target?[{...target,exampleInstanceIds,...(exampleRuntimePaths?{exampleRuntimePaths}:{}),
      ...(text&&attribute.key==="anchor"?{textLabelAnchor:true as const}:{})}]:[];
  });
  return grouped && (groupedHasStructuredSlot || targets.length !== 1) ? [] : targets;
};

const exampleInstancesForBodyStatement = (
  authored: ParseDslResult, root: ModuleRuntimeDocument, statement: DslStatement, statementId: string,
  expectedDefinitionId?: string, occurrenceScope: "direct" | "unique-grouped" | "static-example" = "direct"
) => {
  const scope = authoredReferenceSlotOwnerFor(authored.statements, statement);
  if (scope?.kind !== "module") return [];
  const ownerId = root.statementIdByStatementIndex.get(scope.definitionIndex);
  if (expectedDefinitionId && expectedDefinitionId !== ownerId) return [];
  const definition = ownerId && root.moduleSemanticAnalysis.definitionsByStatementId.get(ownerId);
  if (!definition || definition.identity?.documentId !== root.documentId ||
      !definition.bodyStatementIds.includes(statementId)) return [];
  const calls = root.moduleSemanticAnalysis.instances.filter(instance =>
    instance.callee?.definitionIdentity?.documentId === root.documentId &&
    instance.callee.definitionIdentity.localIdentity === ownerId);
  const exampleIndex = occurrenceScope !== "direct" ? provenRootExampleBoundary(authored)?.openerIndex : undefined;
  if (occurrenceScope !== "direct" && (exampleIndex === undefined || occurrenceScope==="unique-grouped"&&calls.length !== 1)) return [];
  return calls.flatMap(instance => {
    const source = authored.statements[instance.statementIndex];
    if (instance.identity?.documentId !== root.documentId || instance.identity.localIdentity !== instance.statementId ||
        instance.calleeResolution !== "resolved" || source?.kind !== "moduleInstance" ||
        root.statements[instance.statementIndex] !== source ||
        root.statementIdByStatementIndex.get(instance.statementIndex) !== instance.statementId) return [];
    if (occurrenceScope === "direct") return source.enclosing &&
      authored.statements[source.enclosing.statementIndex]?.kind === "example" ? [instance.statementId] : [];
    let cursor = source.enclosing;
    if (!cursor || occurrenceScope==="unique-grouped"&&!isStaticNamedAuthoredScope(authored.statements[cursor.statementIndex])) return [];
    while (cursor?.branch === "then") {
      if (cursor.statementIndex === exampleIndex) return [instance.statementId];
      const ancestor: DslStatement | undefined = authored.statements[cursor.statementIndex];
      if (!isStaticNamedAuthoredScope(ancestor) || root.statements[cursor.statementIndex] !== ancestor ||
          !root.statementIdByStatementIndex.has(cursor.statementIndex)) break;
      cursor = ancestor.enclosing;
    }
    return [];
  });
};

const provesTextMeasurement = (authored: ParseDslResult, root: ModuleRuntimeDocument, index: number,
  text: Extract<DslStatement, { kind: "element" }>["attrs"][number] | undefined
) => {
  if (!text) return false;
  const scan = scanLabelTextTemplate(text.value, { start: 0, end: text.value.length });
  if (!scan || scan.kind === "error" || scan.concatenated) return false;
  let count = 0;
  for (const segment of scan.segments) {
    if (segment.kind !== "hole") continue;
    count++;
    const content = text.value.slice(segment.contentSpan.start, segment.contentSpan.end);
    if (content === `${UNASSIGNED_GEOMETRY_REFERENCE_TOKEN}#length`) continue;
    const suffix = "#length";
    if (!content.endsWith(suffix)) return false;
    const parsed = parseDslSourceReference(content.slice(0, -suffix.length));
    if (parsed.kind !== "valid" || parsed.reference.property !== null ||
        parsed.reference.occurrenceIndex !== null || parsed.reference.path.absolute ||
        parsed.reference.path.segments.length !== 1) return false;
    const lookup = resolveSourceLexicalPath(root.sourceLexicalNamespace, index, parsed.reference.path);
    if (lookup.kind !== "resolved" || lookup.declaration.kind !== "geometry" ||
        !isModuleGeometryInterfaceAssignable(moduleGeometryInterfaceTypeOfElement(authored.statements[lookup.declaration.statementIndex]), "path")) return false;
  }
  return count > 0;
};

const resolveOrdinaryGraphUnassignedReferences = (
  authored: ParseDslResult, context: ModuleRuntimeContext, index: number
): GraphUnassignedReferenceTarget[] => {
  const root = context.documentFor(context.rootDocumentId);
  const statement = authored.statements[index];
  if (!root || root.source !== context.graph.rootSource || !context.graph.valid || context.analysis.graph !== context.graph ||
      context.graph.rootSource.sourceRevision !== authored.sourceRevision ||
      context.graph.nodes.get(context.rootDocumentId)?.artifact.parsed.sourceMap !== authored.sourceMap ||
      statement?.kind !== "element" || root.statements[index] !== statement) return [];
  const lengthAttribute = statement.attrs.find(attribute =>
    attribute.structuredReferenceMarkers?.some(marker => marker.field === "lengthReceiver"));
  const anchor = isPrivateTextLabel(statement)
    ? statement.attrs.find(attribute => attribute.key === "anchor" && attribute.unassignedReference?.geometryInterface === "point")
    : undefined;
  const text = lengthAttribute ?? (anchor && statement.attrs.find(attribute => attribute.key === "text"));
  const measured = provesTextMeasurement(authored, root, index, text);
  if (lengthAttribute && (!measured || statement.attrs.some(attribute => attribute.unassignedReference && attribute !== anchor))) return [];
  return statement.attrs.flatMap(attribute => {
    if (attribute.structuredReferenceMarkers?.length)
      return structuredGraphTargets(authored, attribute.key, attribute.structuredReferenceMarkers);
    const target=ordinaryGraphTargetForAttribute(authored,statement,attribute,attribute.unassignedReference);
    return target?[{...target,...((measured||statement.enclosing)&&attribute===anchor?{textLabelAnchor:true as const}:{})}]:[];
  });
};

const resolveExtractHeadUnassignedReferences = (
  authored: ParseDslResult, context: ModuleRuntimeContext, index: number
): GraphUnassignedReferenceTarget[] => {
  const root = context.documentFor(context.rootDocumentId);
  if (!root || root.source !== context.graph.rootSource || !context.graph.valid || context.analysis.graph !== context.graph ||
      context.graph.rootSource.sourceRevision !== authored.sourceRevision ||
      context.graph.nodes.get(context.rootDocumentId)?.artifact.parsed.sourceMap !== authored.sourceMap ||
      root.statements[index] !== authored.statements[index] || !root.statementIdByStatementIndex.has(index)) return [];
  const head = authored.statements[index];
  if (head?.kind !== "extract") return [];
  const slots = head.declaration === "extract"
    ? extractUnassignedSlotsFor(authored, index) : transformCopyUnassignedSlotsFor(authored, index);
  if (!slots.length) return [];
  const scope = authoredReferenceSlotOwnerFor(authored.statements, head);
  if (scope?.kind === "file" || scope?.kind === "example") return slots;
  const ownerId = root.statementIdByStatementIndex.get(index);
  if (scope?.kind !== "module" || !ownerId) return [];
  const definitionId=root.statementIdByStatementIndex.get(scope.definitionIndex);
  const occurrences=definitionId?staticExampleModuleOccurrencesFor(context,{documentId:context.rootDocumentId,localIdentity:definitionId}):[];
  if(!occurrences.length)return [];
  const exampleInstanceIds=[...new Set(occurrences.map(row=>row.exampleInstanceId))],exampleRuntimePaths=occurrences.map(row=>row.runtimePath);
  return slots.map(slot=>({...slot,exampleInstanceIds,exampleRuntimePaths}));
};

/** An Example end needs a proven fixed point in its authoring scope and
 * a separately used root import. The marker schema alone proves neither. */
const exampleSegmentEndIsProven = (
  authored: ParseDslResult, context: ModuleRuntimeContext, root: ModuleRuntimeDocument,
  index: number, exampleIndex: number
): boolean => {
  const statement = root.statements[index];
  const parent = statement?.enclosing;
  if (parent?.branch !== "then" || authored.unassignedReferenceStatementIndexes?.length ||
      context.graph.dependencyFingerprints.size !== 1) return false;
  let cursor = parent;
  while (cursor.statementIndex !== exampleIndex) {
    const group = root.statements[cursor.statementIndex];
    if (!isStaticNamedAuthoredScope(group) || group !== authored.statements[cursor.statementIndex] ||
        !root.statementIdByStatementIndex.has(cursor.statementIndex) ||
        group.enclosing?.branch !== "then") return false;
    cursor = group.enclosing;
  }
  const usedSavedModule = root.moduleSemanticAnalysis.instances.some(instance => {
    const callee = instance.callee?.definitionIdentity;
    const alias = instance.authoredCalleeImport;
    const declaration = root.statements[instance.statementIndex];
    return declaration?.kind === "moduleInstance" && !declaration.enclosing &&
      instance.calleeResolution === "resolved" && instance.identity?.documentId === root.documentId &&
      callee && alias && callee.documentId !== root.documentId && context.graph.dependencyFingerprints.has(callee.documentId) &&
      context.graph.edges.some(edge => edge.status === "resolved" && edge.importerDocumentId === root.documentId &&
        edge.targetDocumentId === callee.documentId && edge.importIdentity.localIdentity === alias.statementId);
  });
  if (!usedSavedModule) return false;
  const fixedSites = authoredExampleGeometrySites(authored, root, index)?.filter(({ site }) => site.parameterKey === "startPoint");
  const fixed = fixedSites?.length === 1 ? fixedSites[0]?.site.reference : undefined;
  const target = fixed?.target;
  if (fixed?.resolution !== "resolved" || fixed.role !== "pointReference" ||
      fixed.expectedGeometryKind !== "point" || target?.kind !== "sourceGeometry" ||
      target.identity?.documentId !== root.documentId ||
      target.identity.localIdentity !== target.statementId || target.pointKey ||
      target.stagePath?.length !== 1 || target.stagePath[0] !== "final" ||
      root.statementIdByStatementIndex.get(target.statementIndex) !== target.statementId) return false;
  const node = root.statements[target.statementIndex];
  if (node?.kind !== "element" || node.category !== "point" || node.construction !== "coordinate" ||
      node.exported || node.extractPart || node.enclosing?.branch !== "then" || node.enclosing.statementIndex !== parent.statementIndex) return false;
  return (["x", "y"] as const).every(key => {
    const values = node.attrs.filter(attr => attr.key === key);
    const value = values.length === 1 ? values[0]?.value.trim() : undefined;
    return value !== undefined && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value) && Number.isFinite(Number(value));
  });
};

/** Recognize the end value only at the graph-owned boundary. A source
 * parser cannot tell whether the saved Module is used or start is resolved;
 * marking at parse time changes ordinary invalid-reference errors. */
const resolveExampleSegmentEnd = (
  authored: ParseDslResult, context: ModuleRuntimeContext, index: number,
  statement: Extract<DslStatement, { kind: "element" }>
): GraphUnassignedReferenceTarget[] => {
  if (statement.category !== "line" || statement.construction !== "segment" ||
      statement.exported || statement.extractPart) return [];
  const owner = authoredReferenceSlotOwnerFor(authored.statements, statement);
  const root = context.documentFor(context.rootDocumentId);
  const source = context.graph.rootSource;
  if (owner?.kind !== "example" || !root || root.statements[index] !== statement ||
      root.source !== source || !context.graph.valid || context.analysis.graph !== context.graph ||
      source.sourceRevision !== authored.sourceRevision ||
      context.graph.nodes.get(context.rootDocumentId)?.artifact.parsed.sourceMap !== authored.sourceMap ||
      root.moduleSemanticAnalysis.definitions.some(definition => definition.identity?.documentId === root.documentId) ||
      !exampleSegmentEndIsProven(authored, context, root, index, owner.exampleIndex)) return [];
  const holes = statement.attrs.filter(attribute => attribute.value.includes(UNASSIGNED_GEOMETRY_REFERENCE_TOKEN));
  const attribute = holes.length === 1 && holes[0]?.key === "end" ? holes[0] : undefined;
  const marker = attribute && unassignedReferenceForOrdinaryArgument(statement, attribute);
  const physicalSpan = attribute?.physicalSpan;
  const range = physicalSpan?.segments[0];
  if (!attribute || marker?.geometryInterface !== "point" || marker.role !== "geometry" ||
      physicalSpan?.sourceRevision !== authored.sourceRevision || physicalSpan.segments.length !== 1 || !range ||
      source.normalizedSource.slice(range.from, range.to) !== UNASSIGNED_GEOMETRY_REFERENCE_TOKEN) return [];
  return [{ label: "end", logicalSpan: { start: attribute.valueStart, end: attribute.valueEnd },
    physicalSpan, range, geometryInterface: "point", role: "geometry" }];
};

/** One fixed ordinary point in exactly the authored owner's innermost static
 * Group (or root/Example itself). The marker already proved the call shape. */
const coordinateMeasurementFixedPoint = (authored:ParseDslResult,root: ModuleRuntimeDocument, index: number,
  statement: Extract<DslStatement, { kind: "element" }>, slot: GraphUnassignedReferenceTarget,
  builtin?: "distance"): string | undefined => {
  const calls=geometryMeasurementSourcesInStatement(authored,statement).filter(call=>call.site.kind==="parameter"&&
    call.site.label===slot.label&&call.builtin===(builtin??"angle")&&!call.dynamic&&
    call.callSpan.start===call.site.span.start&&call.callSpan.end===call.site.span.end);
  const fixed=calls.length===1?calls[0]!.slots.find(operand=>operand.ordinal!==slot.structuredSlot?.index):undefined;
  const parsed = fixed && parseDslSourceReference(fixed.source);
  const resolved = parsed?.kind === "valid" && resolveSourceLexicalPath(root.sourceLexicalNamespace, index, parsed.reference.path);
  if (!resolved || resolved.kind !== "resolved" || resolved.declaration.kind !== "geometry") return;
  const point = resolved.declaration.statement;
  if (point.kind !== "element" || point.category !== "point" || !point.nameSpan || point.exported || point.extractPart ||
      point.enclosing?.branch !== statement.enclosing?.branch || point.enclosing?.statementIndex !== statement.enclosing?.statementIndex ||
      resolved.declaration.statementId === root.statementIdByStatementIndex.get(index) ||
      root.statementIdByStatementIndex.get(resolved.declaration.statementIndex) !== resolved.declaration.statementId) return;
  return resolved.declaration.statementId;
};

/** The same parsed pure-construction slot is used for the authored caret
 * query and dependency-withholding projection. A blank has a canonical
 * zero-width Source position; it is never a guessed neighbouring value. */
const pureConstructionBlankDiagnosticMatches=(authored:ParseDslResult,index:number,slot:GraphUnassignedReferenceTarget,diagnostic:DslDiagnostic)=>
  slot.pureConstruction===true&&slot.range.from===slot.range.to&&
  diagnostic.exactSpanOnly===true&&diagnostic.physicalSpan?.sourceRevision===authored.sourceRevision&&
  diagnostic.physicalSpan.segments.length===0&&diagnostic.line===authored.statements[index]?.line&&
  diagnostic.column===slot.logicalSpan.start+1&&
  (diagnostic.code==="missing-attribute-value"&&diagnostic.presentation?.key==="diagnostic.missing-attribute-value"&&
    diagnostic.presentation.parameters?.parameter===(slot.structuredSlot?.field??slot.label)||
   slot.multiplicity==="multiple"&&diagnostic.code==="geometry-array-expression-empty"&&
    diagnostic.presentation?.key==="diagnostic.geometry-array-expression-empty");

/** Exact zero-width argument diagnostic in its authored role. The ordinary
 * parser reports the owning statement line and parameter rather than a
 * physical character; require the canonical blank source slot as well. */
export const unassignedSlotBlankDiagnosticMatches=(authored:ParseDslResult,index:number,slot:GraphUnassignedReferenceTarget,diagnostic:DslDiagnostic)=>{
  if(pureConstructionBlankDiagnosticMatches(authored,index,slot,diagnostic))return true;
  if(slot.numericVacancy)return numericVacancyDiagnosticSourceFor(authored,index,diagnostic)?.range.from===slot.range.from;
  if(slot.range.from!==slot.range.to||slot.structuredSlot||diagnostic.presentation?.parameters?.parameter!==slot.label)return false;
  const blank=ordinaryBlankDiagnosticSourceFor(authored,index,diagnostic);
  return !!blank&&blank.span.start===slot.logicalSpan.start&&blank.span.end===slot.logicalSpan.end&&
    blank.physical.segments[0]?.from===slot.range.from&&blank.schema.role.expectedGeometryInterface===slot.geometryInterface&&
    blank.schema.role.role===slot.role&&blank.schema.role.multiplicity===(slot.multiplicity??"single");
};

export const aggregateMarkerDiagnosticMatches=(authored:ParseDslResult,slot:GraphUnassignedReferenceTarget,diagnostic:DslDiagnostic)=>{
  if(slot.multiplicity!=="multiple"||
     authored.sourceMap.source.slice(slot.range.from,slot.range.to)!==UNASSIGNED_GEOMETRY_REFERENCE_TOKEN||
     diagnostic.code!=="geometry-array-invalid-expression"||diagnostic.physicalSpan?.sourceRevision!==authored.sourceRevision||
     diagnostic.physicalSpan.segments.length!==1)return false;
  const segment=diagnostic.physicalSpan.segments[0]!;
  if(slot.pureConstruction)return diagnostic.exactSpanOnly===true&&segment.from===slot.range.from&&segment.to===slot.range.to;
  // The collection parser can report the first invalid character rather
  // than the entire token. Only the exact typed direct aggregate slot owns it.
  return !slot.structuredSlot&&segment.from===slot.range.from&&segment.to<=slot.range.to&&segment.to>segment.from&&
    authored.statements.filter(statement=>statement.kind==="element"&&statement.line===diagnostic.line&&
      statement.attrs.some(attr=>attr.key===slot.label&&attr.value===UNASSIGNED_GEOMETRY_REFERENCE_TOKEN&&
        attr.physicalSpan?.sourceRevision===authored.sourceRevision&&attr.physicalSpan.segments.length===1&&
        attr.physicalSpan.segments[0]?.from===slot.range.from&&attr.physicalSpan.segments[0]?.to===slot.range.to&&
        directConstructionGeometryArgument(statement,attr.key)?.role.multiplicity==="multiple")).length===1;
};



export const pureConstructionGraphDraftSlotsFor=(authored:ParseDslResult,context:ModuleRuntimeContext,index:number):GraphUnassignedReferenceTarget[]=>{
  const root=context.documentFor(context.rootDocumentId),statement=authored.statements[index],source=context.graph.rootSource;
  if(statement?.kind!=="typedDeclaration"||statement.exported||!root||root.statements[index]!==statement||root.source!==source||
    !context.graph.valid||context.analysis.graph!==context.graph||source.sourceRevision!==authored.sourceRevision||
    source.normalizedSource!==authored.sourceMap.source)return [];
  const scope=authoredReferenceSlotOwnerFor(authored.statements,statement);
  const id=root.statementIdByStatementIndex.get(index);
  const logical=authored.logicalStatementByRangeFrom.get(statement.documentRange.from);
  const syntax=logical&&pureConstructionSyntaxFor(statement,logical.logicalText);
  if(!scope||!id||!logical||!syntax?.authoring)return [];
  const holes=syntax.slots.filter(slot=>slot.span.start===slot.span.end||logical.logicalText.slice(slot.span.start,slot.span.end)===UNASSIGNED_GEOMETRY_REFERENCE_TOKEN);
  if(!holes.length)return [];
  const example=scope.kind==="example"?root.statementIdByStatementIndex.get(scope.exampleIndex):undefined;
  if(scope.kind==="example"&&(!example||provenRootExampleBoundary(authored)?.openerIndex!==scope.exampleIndex))return [];
  const definitionId=scope.kind==="module"?root.statementIdByStatementIndex.get(scope.definitionIndex):undefined;
  const occurrences=definitionId?staticExampleModuleOccurrencesFor(context,{documentId:context.rootDocumentId,localIdentity:definitionId}):[];
  if(scope.kind==="module"&&!occurrences.length)return [];
  const slots=holes.flatMap(slot=>{
    const span=physicalSpanForLogicalRange(authored.sourceMap,logical,slot.span);
    const empty=slot.span.start===slot.span.end;
    const offset=empty?logicalOffsetToPhysical(authored.sourceMap,logical,slot.span.start):undefined;
    const physical=empty&&offset!=null?{sourceRevision:authored.sourceRevision,segments:[{from:offset,to:offset}]}:span;
    const range=physical?.segments.length===1?physical.segments[0]:undefined;
    if(!physical||!range||source.normalizedSource.slice(range.from,range.to)!==(empty?"":UNASSIGNED_GEOMETRY_REFERENCE_TOKEN))return [];
    return [{label:slot.key,logicalSpan:slot.span,physicalSpan:physical,range,geometryInterface:slot.geometryInterface,
      role:slot.role,multiplicity:slot.multiplicity,pureConstruction:true as const,
      ...(slot.ordinal===undefined?{}:{structuredSlot:{index:slot.ordinal,...(slot.structure==="knot"?{field:"point" as const}:{})}}),...(example?{authoredExampleStatementId:example}:{}),
      ...(occurrences.length?{exampleInstanceIds:[...new Set(occurrences.map(row=>row.exampleInstanceId))],
        exampleRuntimePaths:occurrences.map(row=>row.runtimePath)}:{})}];
  });
  return slots.length===holes.length?slots:[];
};

const resolveLegacyGraphUnassignedReferences = (
  authored: ParseDslResult, context: ModuleRuntimeContext, index: number
): GraphUnassignedReferenceTarget[] => {
  const statement = authored.statements[index];
  if (!statement) return [];
  if (statement.kind === "typedDeclaration") {
    const pure=pureConstructionGraphDraftSlotsFor(authored,context,index);if(pure.length)return pure;
    const angle = moduleAngleMarkerFor(authored, context, index);
    return angle ? [angle.slot] : [...measurementDraftSourceFor(authored, context, index)?.slots ?? []];
  }
  if (statement.kind === "moduleInstance") return resolveModuleUnassignedArguments(authored, context, index);
  const slots = statement.kind === "extract" ? resolveExtractHeadUnassignedReferences(authored, context, index)
    : statement.kind === "element"
      ? authoredReferenceSlotOwnerFor(authored.statements,statement,true)?.kind==="module"
        ? resolveExampleModuleUnassignedReferences(authored,context,index)
        : statement.attrs.some(attr=>attr.unassignedReference||attr.structuredReferenceMarkers?.length||
            isOrdinaryBlankReferenceArgument(statement,attr.key))
          ? resolveOrdinaryGraphUnassignedReferences(authored,context,index)
          : authoredReferenceSlotOwnerFor(authored.statements,statement)?.kind==="example"
            ? resolveExampleSegmentEnd(authored,context,index,statement)
            : resolveExampleModuleUnassignedReferences(authored,context,index)
      : [];
  const owner = slots.length ? authoredReferenceSlotOwnerFor(authored.statements, statement,true) : null;
  const coordinateDistance = slots[0]?.structuredSlot?.field === "coordinateDistance";
  const root = context.documentFor(context.rootDocumentId);
  let coordinateDistanceFixedPointId: string | undefined;
  if (coordinateDistance) {
    if (!root || !context.graph.dependencyFingerprints.size || slots.length !== 1 || statement.kind !== "element" ||
        (owner?.kind !== "file" && owner?.kind !== "example")) return [];
    coordinateDistanceFixedPointId = coordinateMeasurementFixedPoint(authored,root, index, statement, slots[0]!, "distance");
    if (!coordinateDistanceFixedPointId) return [];
    if (owner.kind === "file") {
      let parent = statement.enclosing;
      while (parent) {
        const group = authored.statements[parent.statementIndex];
        if (parent.branch !== "then" || !isStaticNamedAuthoredScope(group) || root.statements[parent.statementIndex] !== group ||
            !root.statementIdByStatementIndex.has(parent.statementIndex)) return [];
        parent = group.enclosing;
      }
      return slots.map(slot => ({ ...slot, coordinateDistanceFixedPointId }));
    }
  }
  if (owner?.kind !== "example") return slots;
  const exampleId = root?.statementIdByStatementIndex.get(owner.exampleIndex);
  const constructionSlots=statement.kind==="element"&&!statement.exported&&!statement.extractPart&&slots.every(slot=>
    !slot.phase&&!slot.parameterMeasurement&&(slot.structuredSlot?.field===undefined||slot.structuredSlot.field==="point")&&
    statement.attrs.some(attr=>attr.key===slot.label&&(slot.structuredSlot?attr.structuredReferenceMarkers?.some(marker=>
      marker.index===slot.structuredSlot?.index&&marker.field===slot.structuredSlot?.field):attr.unassignedReference||isOrdinaryBlankReferenceArgument(statement,attr.key))));
  if (!exampleId || !root || (!constructionSlots&&slots.length !== 1) || provenRootExampleBoundary(authored)?.openerIndex !== owner.exampleIndex) return [];
  const exampleOnly = !root.moduleSemanticAnalysis.definitions.some(definition => definition.identity?.documentId === root.documentId);
  const coordinateReceiver = slots[0]?.structuredSlot?.field === "coordinateReceiver";
  const coordinateAngle = slots[0]?.structuredSlot?.field === "coordinateAngle";
  let coordinateAngleFixedPointId: string | undefined;
  if (coordinateAngle) {
    if (exampleOnly || !context.graph.dependencyFingerprints.size || statement.kind !== "element") return [];
    coordinateAngleFixedPointId = coordinateMeasurementFixedPoint(authored,root, index, statement, slots[0]!);
    if (!coordinateAngleFixedPointId) return [];
  }
  if (coordinateDistance && exampleOnly) return [];
  if (coordinateReceiver) {
    const slot = slots[0]!;
    if (!context.graph.dependencyFingerprints.size || !slot.coordinateReceiverProperty ||
        (exampleOnly && (root.statements.some(row => row.kind === "moduleDefinition") ||
          statement.enclosing?.statementIndex !== owner.exampleIndex || statement.enclosing.branch !== "then" ||
          slot.label === slot.coordinateReceiverProperty))) return [];
  }
  if (exampleOnly || coordinateReceiver || coordinateAngle || coordinateDistance) {
    // Static Example uses the same compiler-recognized construction leaves.
    // The generated-head and numeric projections keep their specialized
    // proof until their runtime owner is migrated.
    const slot = slots[0]!;
    const supported = constructionSlots || statement.kind === "extract" && statement.declaration === "transformCopy" &&
        slot.label === "parts" && slot.structuredSlot?.field === "source";
    if ((!supported && !coordinateReceiver && !coordinateAngle && !coordinateDistance) || root.statements[index] !== statement) return [];
    let parent=statement.enclosing;
    while(parent&&parent.statementIndex!==owner.exampleIndex){
      const ancestor=authored.statements[parent.statementIndex];
      if(root.statements[parent.statementIndex]!==ancestor||!root.statementIdByStatementIndex.has(parent.statementIndex))return [];
      const ordinaryGroup=isStaticNamedAuthoredScope(ancestor)&&parent.branch==="then";
      const stableControl=constructionSlots&&ancestor?.kind==="element"&&(ancestor.type==="conditionalGroup"||ancestor.type==="forGroup"&&parent.branch==="then");
      if(!ordinaryGroup&&!stableControl)return [];
      parent=ancestor.enclosing;
    }
    if (parent?.branch !== "then" || parent.statementIndex !== owner.exampleIndex) return [];
  }
  // The unfinished owner (and a copy's generated members) is withheld from
  // evaluation. Prove its other geometry arguments via the original binding
  // graph rather than treating their absence from the projection as success.
  const sites = authoredExampleGeometrySites(authored, root, index);
  const logical = authored.logicalStatementByRangeFrom.get(statement.documentRange.from);
  if (!sites || !logical || sites.some(({ site }) => {
    const reference = site.reference;
    if (reference.resolution === "resolved") return false;
    if (reference.resolution === "deferred" && reference.target?.kind === "deferredModuleExport" &&
        reference.target.instanceIdentity?.documentId === root.documentId) return false;
    const span = physicalSpanForLogicalRange(authored.sourceMap, logical, site.span);
    return !span || !slots.some(slot => span.segments.every(segment =>
      segment.from >= slot.range.from && segment.to <= slot.range.to));
  })) return [];
  return slots.map(slot => ({ ...slot, authoredExampleStatementId: exampleId,
    ...(exampleOnly || coordinateReceiver || coordinateAngle || coordinateDistance ? { ordinaryExampleCandidatesOnly: true as const } : {}),
    ...(coordinateAngleFixedPointId ? { coordinateAngleFixedPointId } : {}),
    ...(coordinateDistanceFixedPointId ? { coordinateDistanceFixedPointId } : {}) }));
};

/** Canonical static numeric parameter drafts always own their entire
 * call. A partial fill must not switch into a legacy single-hole route. */
export const resolveGraphUnassignedReferences=(
  authored:ParseDslResult,context:ModuleRuntimeContext,index:number,legacyOnly=false
):GraphUnassignedReferenceTarget[]=>{
  const root=context.documentFor(context.rootDocumentId),statement=authored.statements[index];
  const scope=statement&&authoredReferenceSlotOwnerFor(authored.statements,statement);
  const vacancies=numericVacancySlotsFor(authored,index);
  if(vacancies.length){
    if(!root||root.statements[index]!==statement||!scope||!context.graph.valid||!root.statementIdByStatementIndex.has(index))return [];
    // Numeric vacancies and ordinary geometry arguments are disjoint
    // authored cells. Preserve both independently resolved slot rosters.
    const geometry=resolveLegacyGraphUnassignedReferences(authored,context,index);
    if(geometry.some(slot=>vacancies.some(vacancy=>slot.range.from===vacancy.range.from&&slot.range.to===vacancy.range.to)))return [];
    const compose=(numeric:GraphUnassignedReferenceTarget[])=>[...geometry,...numeric].sort((a,b)=>a.range.from-b.range.from||a.range.to-b.range.to);
    if(scope.kind==="file")return compose(vacancies);
    if(scope.kind==="example"){
      const example=root.statementIdByStatementIndex.get(scope.exampleIndex);
      return example&&provenRootExampleBoundary(authored)?.openerIndex===scope.exampleIndex?
        compose(vacancies.map(slot=>({...slot,authoredExampleStatementId:example}))):[];
    }
    const definitionId=root.statementIdByStatementIndex.get(scope.definitionIndex);
    const occurrences=definitionId?staticExampleModuleOccurrencesFor(context,{documentId:context.rootDocumentId,localIdentity:definitionId}):[];
    return occurrences.length?compose(vacancies.map(slot=>({...slot,exampleInstanceIds:[...new Set(occurrences.map(row=>row.exampleInstanceId))],
      exampleRuntimePaths:occurrences.map(row=>row.runtimePath)}))):[];
  }
  const proof=!legacyOnly?parameterMeasurementSourceFor(authored,context,index):undefined;
  return proof?proof.slots.map(slot=>({...slot,parameterMeasurement:true as const})):
    resolveLegacyGraphUnassignedReferences(authored,context,index);
};

/** Source-owned fixed inputs include the generated member rows of a copy head. */
export const authoredExampleGeometrySites = (authored: ParseDslResult, root: ModuleRuntimeDocument, index: number) => {
  const ownerIndexes = authored.statements[index]?.kind === "extract" ? [index, ...authored.statements.flatMap((candidate, memberIndex) =>
    candidate.kind === "element" && candidate.extractPart?.declarationIndex === index ? [memberIndex] : [])] : [index];
  const ids = ownerIndexes.map(ownerIndex => root.statementIdByStatementIndex.get(ownerIndex));
  if (ids.some(id => !id)) return;
  return ids.flatMap(consumerId => consumerId ? (root.moduleSemanticAnalysis.rootGeometryReferencesByStatementId.get(consumerId) ?? [])
    .filter(site => !site.runtimeOnly).map(site => ({ consumerId, site })) : []);
};

/**
 * Initial mixed-authoring envelope: a sole exact ordinary root segment slot.
 * The ordinary and special owners still have to prove their own closures.
 */
export const rootOrdinarySegmentDraftSlot = (authored: ParseDslResult, context: ModuleRuntimeContext) => {
  const indexes = authored.unassignedReferenceStatementIndexes;
  if (indexes?.length !== 1) return null;
  const index = indexes[0]!;
  const statement = authored.statements[index];
  if (statement?.kind !== "element" || statement.enclosing || statement.exported || statement.extractPart ||
      statement.construction !== "segment" || statement.type !== "line" || statement.attrs.length !== 2 ||
      new Set(statement.attrs.map(attribute => attribute.key)).size !== 2 ||
      statement.attrs.some(attribute => attribute.key !== "start" && attribute.key !== "end")) return null;
  const slots = resolveGraphUnassignedReferences(authored, context, index);
  if (slots.length !== 1 || slots[0]!.geometryInterface !== "point" || slots[0]!.role !== "geometry") return null;
  return { index, slots };
};

const namedArgumentCounts = (statement: Extract<DslStatement, { kind: "moduleInstance" }>) => {
  const counts = new Map<NonNullable<DslModuleArgument["label"]>, number>();
  for (const { label } of statement.arguments) {
    if (label) counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return counts;
};

/** Recover geometry consumers from the semantic owner before runtime export
 * materialization. The edge is from the exact authored consumer to the
 * instance and its checked defining export, not to a generated element ID. */
export const importedUnassignedModuleGeometryEdges = (context: ModuleRuntimeContext, includeScalarReads = false) => {
  const root = context.documentFor(context.rootDocumentId);
  if (!root || context.analysis.graph !== context.graph || !context.graph.valid) return null;
  const indexById = root.statementMap.statementIndexByStatementId;
  if (!indexById) return null;
  const edges: {
    consumerId: string; producerId: string; exportDefinitionId: string; exportStatementId: string; exportDocumentId: string;
    exportName: string; argument: string | null; from: number; to: number;
    scalarRead?: { role: string; property?: string; pointKey?: string; stagePath?: readonly string[] };
  }[] = [];
  const { rootDocumentId } = context;
  type ExportTarget = Extract<ModuleGeometrySourceTarget | ModuleGeometryPropertySourceTarget | ModuleScalarSourceTarget,
    { kind: "deferredModuleExport" | "deferredModuleExportProperty" | "deferredModuleScalarExport" }>;
  const add = (consumerId: string, target: ExportTarget, argument: string | null, span: DslModuleArgument["valueSpan"],
    scalarRead?: typeof edges[number]["scalarRead"]) => {
    if (target.instanceIdentity?.documentId !== rootDocumentId) return true;
    const index = indexById.get(consumerId);
    const consumer = index === undefined ? undefined : root.statements[index];
    const instance = context.instanceFor(target.instanceIdentity);
    const definition = context.definitionFor(instance?.callee?.definitionIdentity);
    const exportKind = target.kind === "deferredModuleScalarExport" ? "scalar" : "geometry";
    const publication = definition?.exports.filter(item => item.kind === exportKind && item.name === target.exportName);
    const slot = publication?.[0];
    const identity = slot?.exportedIdentity;
    if (!consumer || !instance || !definition?.identity || publication?.length !== 1 || !identity ||
        instance.statementId !== target.instanceStatementId || instance.statementIndex !== target.instanceStatementIndex ||
        identity.documentId !== definition.identity.documentId ||
        (target.kind === "deferredModuleScalarExport" && (slot?.kind !== "scalar" ||
          slot.exportedStatementId !== target.exportedStatementId || slot.exportedStatementIndex !== target.exportedStatementIndex ||
          !scalarTypesEqual(slot.declaredType, target.declaredType))) ||
        (target.exportedIdentity
          ? identity.documentId !== target.exportedIdentity.documentId || identity.localIdentity !== target.exportedIdentity.localIdentity
          : definition.identity.documentId !== rootDocumentId || !slot?.sourceSlot ||
            oldSlotTarget(root, slot.sourceSlot) !== identity.localIdentity)) return false;
    edges.push({ consumerId, producerId: instance.statementId, exportDefinitionId: definition.identity.localIdentity,
      exportStatementId: identity.localIdentity, exportDocumentId: identity.documentId,
      exportName: target.exportName, argument, from: span.start, to: span.end,
      ...(scalarRead ? { scalarRead } : {}) });
    return true;
  };
  const sitesByOwner = new Map(root.moduleSemanticAnalysis.rootGeometryReferencesByStatementId);
  for (const definition of root.moduleSemanticAnalysis.definitions) {
    for (const body of definition.bodyStatements) sitesByOwner.set(body.statementId, body.geometryReferences);
  }
  for (const [consumerId, sites] of sitesByOwner) {
    for (const site of sites) {
      const target = site.reference.target;
      if (target?.kind === "deferredModuleExport" && !site.runtimeOnly &&
          !add(consumerId, target, site.parameterKey, site.span)) return null;
    }
  }
  if (includeScalarReads) {
    // Each checked scalar site can read a scalar publication or consume a
    // geometry publication through a property or a builtin operand. Use
    // the exact publication for all three, not just the instance identity.
    const scalar = (consumer: string, expr: ModuleScalarExpressionSemantic, argument: string | null) => {
      for (const { resolution, target, span } of expr.references) {
        if (resolution === "resolved" && target?.kind === "deferredModuleScalarExport" &&
            !add(consumer, target, argument, span, { role: "scalar" })) return false;
      }
      for (const { resolution, target, span, property } of expr.geometryProperties) {
        if (resolution === "deferred" && target?.kind === "deferredModuleExportProperty" &&
            !add(consumer, target, argument, span, { role: "property", property,
              pointKey: target.pointKey, stagePath: target.stagePath })) return false;
      }
      for (const { reference, span, builtinName, argumentIndex, endpointKey } of expr.geometryBuiltinArguments) {
        const target = reference.target;
        if (reference.resolution === "deferred" && target?.kind === "deferredModuleExport" &&
            !add(consumer, target, argument, span, { role: `${builtinName}:${argumentIndex}`,
              pointKey: endpointKey ?? target.pointKey, stagePath: target.stagePath })) return false;
      }
      return true;
    };
    const analysis = root.moduleSemanticAnalysis;
    for (const [consumer, site] of analysis.rootScalarExpressionsByStatementId) {
      if (!scalar(consumer, site.expression, site.parameterKey)) return null;
    }
    for (const [consumer, sites] of analysis.rootElementScalarExpressionsByStatementId) {
      if (sites.some(site => !scalar(consumer, site.expression, site.parameterKey))) return null;
    }
    for (const [consumer, sites] of analysis.rootOptionalTextHolesByStatementId ?? []) {
      if (sites.some(site => !scalar(consumer, site.expression, null))) return null;
    }
    for (const definition of analysis.definitions) {
      for (const value of definition.localScalars) {
        if (value.initializer && !scalar(value.statementId, value.initializer, null)) return null;
      }
      for (const body of definition.bodyStatements) {
        if (body.scalarExpressions.some(site => !scalar(body.statementId, site.expression, site.parameterKey)) ||
            body.textTemplateHoles.some(site => !scalar(body.statementId, site.expression, null))) return null;
      }
    }
    for (const instance of analysis.instances) {
      for (const binding of instance.parameterBindings) {
        if (binding.state === "supplied" && binding.value?.kind === "scalar" &&
            !scalar(instance.statementId, binding.value.expression, String(binding.parameterIndex))) return null;
      }
    }
  }
  return edges;
};

const oldSlotTarget = (
  root: ModuleRuntimeDocument,
  slot: NonNullable<ModuleRuntimeDocument["moduleSemanticAnalysis"]["definitions"][number]["exports"][number]["sourceSlot"]>
) => {
  const block = root.statements[slot.blockStatementIndex];
  const entry = block?.kind === "moduleExportBlock" ? block.entries[slot.entryIndex] : undefined;
  return entry && entry.name === slot.name && entry.nameSpan.start === slot.nameSpan.start &&
    entry.nameSpan.end === slot.nameSpan.end && root.statementIdByStatementIndex.get(slot.blockStatementIndex) === slot.blockStatementId &&
    root.statementIdByStatementIndex.get(slot.targetStatementIndex) === slot.targetStatementId ? slot.targetStatementId : null;
};

/** Reconstruct direct Example admission from the authored owner. The full
 * execution can also include formal instances that cannot seed a Pick. */
export const structuredAuthoredPickScope = (context:ModuleRuntimeContext,index:number,statementId:string,allowStableControl=false,allowAnyText=false) => {
  const root = context.documentFor(context.rootDocumentId);
  const authored = context.graph.nodes.get(context.rootDocumentId)?.artifact.parsed;
  const statement = root?.statements[index];
  if (!root || !authored || (statement?.kind !== "element"&&statement?.kind!=="moduleInstance"&&statement?.kind!=="extract"&&!(allowAnyText&&(statement?.kind==="typedDeclaration"||statement?.kind==="transformation"))) ||
      root.statementIdByStatementIndex.get(index) !== statementId || authored.statements[index] !== statement) return null;
  const scope = authoredReferenceSlotOwnerFor(authored.statements, statement, allowStableControl);
  if (scope?.kind === "file" || scope?.kind==="example") return scope;
  if (scope?.kind !== "module") return null;
  const definitionId = root.statementIdByStatementIndex.get(scope.definitionIndex);
  if((allowAnyText||statement.kind!=="element"||!isPrivateTextLabel(statement)||hasLiteralTextWithAnchorSlot(statement)||provesTextMeasurement(authored,root,index,statement.attrs.find(attr=>attr.key==="text")))&&definitionId){
    const occurrences=staticExampleModuleOccurrencesFor(context,{documentId:context.rootDocumentId,localIdentity:definitionId});
    if(!occurrences.length)return null;
    return {kind:"module" as const,definitionId,calls:[...new Set(occurrences.map(row=>row.exampleInstanceId))],runtimePaths:occurrences.map(row=>row.runtimePath)};
  }
  const calls = exampleInstancesForBodyStatement(authored, root, statement, statementId, definitionId,"static-example");
  if (!definitionId || !calls.length) return null;
  return { kind: "module" as const, definitionId, calls };
};

export const structuredPickScope = (
  context: ModuleRuntimeContext, index: number, statementId: string, slots: readonly GraphUnassignedReferenceTarget[]
) => {
  if(!slots.length)return null;
  const scope=structuredAuthoredPickScope(context,index,statementId,true,slots.every(slot=>slot.pureConstruction===true||slot.numericVacancy===true));
  if(scope?.kind==="file") return slots.every(slot=>!slot.exampleInstanceIds)?scope:null;
  if(scope?.kind==="example"){
    const exampleId=context.documentFor(context.rootDocumentId)?.statementIdByStatementIndex.get(scope.exampleIndex);
    return exampleId&&slots.every(slot=>slot.authoredExampleStatementId===exampleId&&!slot.exampleInstanceIds)?scope:null;
  }
  if(scope?.kind!=="module"||slots.some(slot=>slot.exampleInstanceIds?.length!==scope.calls.length ||
      scope.calls.some((id,i)=>slot.exampleInstanceIds?.[i]!==id)||
      ("runtimePaths" in scope&&JSON.stringify(slot.exampleRuntimePaths)!==JSON.stringify(scope.runtimePaths))))return null;
  return scope;
};
