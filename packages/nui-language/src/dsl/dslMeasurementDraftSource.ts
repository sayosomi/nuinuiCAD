import { staticModuleOccurrencesFor,type StaticModuleOccurrence } from "./referencePickExampleOccurrenceScope";
import { BUILTIN_FUNCTIONS } from "../scalars/builtinFunctions";
import { geometryMeasurementSourcesInStatement, isStaticMeasurementSourceOwner, type GeometryMeasurementBuiltin } from "./dslScalarGeometryCall";
import { authoredReferenceSlotOwnerFor, UNASSIGNED_GEOMETRY_REFERENCE_TOKEN as marker } from "./dslUnassignedReference";
import { parseDslAuthoredGeometryOperandReference, parseDslSourceReference, formatDslReferencePath } from "./dslReferenceTokens";
import { resolveSourceGeneratedPart, resolveSourceLexicalPath, lexicalReferencePathToDeclaration } from "./sourceLexicalNamespaceIndex";
import { moduleGeometryInterfaceTypeOfElement } from "./moduleGeometryInterfaces";
import type { ModuleRuntimeContext } from "./moduleRuntimeContext";
import type { ParseDslResult } from "./dslTypes";
import type { GraphUnassignedReferenceTarget } from "./moduleUnassignedReference";

export type MeasurementDraftFixedOperand = {
  ordinal: number;
  source: string;
  sourceStatementId: string;
  stagePath?: readonly string[];
  pointKey?: string;
  geometryInterface: "point" | "line" | "path";
  endpointKey?:"start"|"end";
};
type StaticMeasurementDraftAuthority = {
  documentId: string;
  definitionId?: string;
  scopeId: string;
  builtin: GeometryMeasurementBuiltin;
  slots: readonly GraphUnassignedReferenceTarget[];
  fixedOperands: readonly MeasurementDraftFixedOperand[];
  calls: readonly StaticModuleOccurrence[];
};

export type MeasurementDraftSource=StaticMeasurementDraftAuthority&{scalarId:string};
export type ParameterMeasurementDraftSource=StaticMeasurementDraftAuthority&{
  ownerStatementId:string;parameterKey:string;callOrdinal:number;
};

/** A whole static document or Module measurement can withhold its one authored scalar
 * and typed dependent closure. The exact current parser slot, lexical owner
 * and fixed drawable/accessor/stage are source facts; execution still needs
 * the isolated projection and actual per-instance runtime tuple proof. */
const staticMeasurementDraftAuthorityFor = (
  authored: ParseDslResult, context: ModuleRuntimeContext, index: number,kind:"binding"|"parameter"
) => {
  const { graph, rootDocumentId } = context;
  const root = context.documentFor(rootDocumentId);
  const statement = authored.statements[index];
  if (!root || !graph.valid || root.source !== graph.rootSource ||
      root.statements !== authored.statements || graph.rootSource.sourceRevision !== authored.sourceRevision ||
      graph.rootSource.normalizedSource !== authored.sourceMap.source || !statement ||
      (kind==="binding"?statement.kind!=="typedDeclaration"||statement.exported||statement.valueType?.kind!=="number"||!statement.payloadSpans?.initializer:
        statement.kind!=="element"||statement.exported||statement.extractPart||!statement.type))return;
  const owner=authoredReferenceSlotOwnerFor(authored.statements,statement);
  const allCalls=geometryMeasurementSourcesInStatement(authored,statement);
  const authoredCalls=allCalls.filter(candidate=>candidate.site.kind===kind&&!candidate.dynamic&&
    candidate.slots.some(operand=>operand.source===marker)&&
    (kind==="binding"?candidate.callSpan.start===candidate.site.span.start&&candidate.callSpan.end===candidate.site.span.end:
      candidate.site.kind==="parameter"&&["x","y","startHandleAngleDeg","endHandleAngleDeg"].includes(candidate.site.parameterKey)));
  const call=authoredCalls.length===1?authoredCalls[0]:undefined;
  if(!owner||!call)return;
  if(kind==="parameter"){
    if(statement.kind!=="element"||call.site.kind!=="parameter")return;
    const site=call.site;
    if(statement.attrs.some(attr=>attr.key!==site.label&&attr.value.includes(marker))||
       site.expression.split(marker).length-1!==call.slots.filter(slot=>slot.source===marker).length)return;
  }
  const namespace = root.sourceLexicalNamespace;
  const scopeId = namespace.scopeIndex.scopeOfStatement.get(index);
  const ownerId = root.statementIdByStatementIndex.get(index);
  if(!ownerId || !scopeId || !isStaticMeasurementSourceOwner(authored.statements,index,
      owner.kind==="module"?owner.definitionIndex:undefined))return;
  const definitionId=owner.kind==="module"?root.statementIdByStatementIndex.get(owner.definitionIndex):undefined;
  const definition=definitionId?root.moduleSemanticAnalysis.definitionsByStatementId.get(definitionId):undefined;
  if(owner.kind==="module" && (!definitionId||!definition||definition.identity?.documentId!==rootDocumentId ||
      definition.identity.localIdentity!==definitionId || !definition.bodyStatementIds.includes(ownerId) ||
      kind==="binding"&&!definition.localScalars.some(scalar=>scalar.statementIndex===index && scalar.statementId===ownerId && !scalar.initializer)))return;
  const calls=definitionId?staticModuleOccurrencesFor(context,{documentId:rootDocumentId,localIdentity:definitionId}):[];
  if(definitionId&&!calls.length)return;
  const signature=BUILTIN_FUNCTIONS.get(call.builtin)?.signatures[0];
  const slots:GraphUnassignedReferenceTarget[]=[];
  const fixedOperands:MeasurementDraftFixedOperand[]=[];
  for(const operand of call.slots){
    const {source,ordinal,...slot}=operand;
    if(source===marker){
      slots.push({...slot,label:call.site.kind==="parameter"?call.site.label:(signature?.callingStyle==="named"?signature.parameters[ordinal]?.name:undefined)??`${call.builtin} ${ordinal+1}`,structuredSlot:{index:ordinal},
        ...(definitionId?{exampleInstanceIds:[...new Set(calls.map(call=>call.rootInstanceId))],exampleRuntimePaths:calls.map(call=>call.runtimeInstancePath)}:{})});
      continue;
    }
    const plain=parseDslSourceReference(operand.source);
    const reference=parseDslAuthoredGeometryOperandReference(operand.source) ??
      (plain.kind==="valid" && plain.reference.property===null && plain.reference.occurrenceIndex===null ? plain.reference : null);
    if(!reference || reference.occurrenceIndex!==null || reference.postfix?.some(part=>part.kind==="index" || part.optional))return;
    const receiver=resolveSourceLexicalPath(namespace,index,reference.path);
    const member=reference.postfix?.find(part=>part.kind==="member");
    const lookup=member?.kind==="member" && receiver.kind==="resolved"
      ? resolveSourceGeneratedPart(namespace,receiver.declaration,member.name):receiver;
    if(lookup.kind!=="resolved" || lookup.declaration.kind!=="geometry")return;
    const declaration=lookup.declaration;
    if(declaration.statementId===ownerId||definition && !definition.bodyStatementIds.includes(declaration.statementId) ||
       root.statementIdByStatementIndex.get(declaration.statementIndex)!==declaration.statementId ||
       authored.statements[declaration.statementIndex]!==declaration.statement ||
       !isStaticMeasurementSourceOwner(authored.statements,declaration.statementIndex,definition?.statementIndex))return;
    const actualType=moduleGeometryInterfaceTypeOfElement(declaration.statement);
    const pointKey=reference.property??undefined;
    const endpointKey=slot.role==="endpoint"&&(pointKey==="start"||pointKey==="end")?pointKey:undefined;
    if(slot.role==="endpoint"&&!endpointKey)return;
    if(operand.geometryInterface==="point" ? (pointKey?actualType!=="line" && actualType!=="path":actualType!=="point")
      : pointKey!==undefined || (operand.geometryInterface==="line"?actualType!=="line":actualType!=="line" && actualType!=="path"))return;
    const stagePath=namespace.geometryArraySemanticAnalysis?.resolveGeometryStageSelection?.({
      statementId:declaration.statementId,statementIndex:declaration.statementIndex,useStatementIndex:index,members:[]
    }).stagePath;
    fixedOperands.push({ordinal:operand.ordinal,source:operand.source,sourceStatementId:declaration.statementId,
      ...(stagePath?{stagePath}:{}),geometryInterface:operand.geometryInterface,...(endpointKey?{endpointKey}:pointKey?{pointKey}:{})});
  }
  const callOrdinal=call.site.kind==="parameter"?allCalls.filter(candidate=>candidate.site.kind==="parameter"&&
    call.site.kind==="parameter"&&candidate.site.parameterKey===call.site.parameterKey).indexOf(call):0;
  return {authority:{documentId:rootDocumentId,...(definitionId?{definitionId}:{}),scopeId,builtin:call.builtin,slots,fixedOperands,calls},
    ownerId,call,callOrdinal};
};

export const measurementDraftSourceFor=(authored:ParseDslResult,context:ModuleRuntimeContext,index:number):MeasurementDraftSource|undefined=>{
  const result=staticMeasurementDraftAuthorityFor(authored,context,index,"binding");
  return result?{...result.authority,scalarId:result.ownerId}:undefined;
};
export const parameterMeasurementSourceFor=(authored:ParseDslResult,context:ModuleRuntimeContext,index:number):ParameterMeasurementDraftSource|undefined=>{
  const result=staticMeasurementDraftAuthorityFor(authored,context,index,"parameter");
  return result&&result.call.site.kind==="parameter"?{...result.authority,ownerStatementId:result.ownerId,
    parameterKey:result.call.site.parameterKey,callOrdinal:result.callOrdinal}:undefined;
};

/** Source-only lexical choices used by compiler diagnostic witnesses.
 * Every spelling independently resolves to a real retained declaration.
 * These choices do not become runtime Pick candidates. */
export const retainedStaticGeometryWitnessChoices=(
  authored:ParseDslResult,context:ModuleRuntimeContext,index:number,provisionallyExcluded:ReadonlySet<string>,
  slots:readonly Pick<GraphUnassignedReferenceTarget,"role"|"geometryInterface">[],
  fixedOperands:readonly MeasurementDraftFixedOperand[]=[]
)=>{
  const root=context.documentFor(context.rootDocumentId),statement=authored.statements[index];
  const scope=statement&&authoredReferenceSlotOwnerFor(authored.statements,statement);
  if(!root||!scope)return null;
  const namespace=root.sourceLexicalNamespace;
  const choices=new Map<"point"|"line"|"path",string>();
  const required=new Set(slots.map(slot=>slot.role==="endpoint"?"path":slot.geometryInterface));
  for(const operand of fixedOperands){
    if(provisionallyExcluded.has(operand.sourceStatementId))return null;
    if(!operand.endpointKey)choices.set(operand.geometryInterface,operand.source);
  }
  // The nearest ordinary spelling is independently resolved to its source
  // identity. A generated part borrows only its actual authored head.
  const ordered=[...namespace.allDeclarations].sort((a,b)=>Number(a.statementIndex>=index)-Number(b.statementIndex>=index)||a.statementIndex-b.statementIndex);
  for(const declaration of ordered){
    if([...required].every(role=>choices.has(role)))break;
    if(declaration.kind!=="geometry"||provisionallyExcluded.has(declaration.statementId)||
       !isStaticMeasurementSourceOwner(authored.statements,declaration.statementIndex,scope.kind==="module"?scope.definitionIndex:undefined))continue;
    const type=moduleGeometryInterfaceTypeOfElement(declaration.statement);
    if(!type)continue;
    const part=declaration.statement.kind==="element"?declaration.statement.extractPart:undefined;
    let spelling:string|undefined;
    if(part){
      const headId=root.statementIdByStatementIndex.get(part.declarationIndex);
      const head=headId&&lexicalReferencePathToDeclaration(namespace,index,headId);
      const proved=head&&resolveSourceGeneratedPart(namespace,head.declaration,declaration.name);
      if(head&&proved&&proved.kind==="resolved"&&proved.declaration.statementId===declaration.statementId)
        spelling=`${formatDslReferencePath(head.path)}.${declaration.name}`;
    }else{
      const path=lexicalReferencePathToDeclaration(namespace,index,declaration.statementId);
      if(path)spelling=formatDslReferencePath(path.path);
    }
    if(!spelling)continue;
    if(type==="point"&&!choices.has("point"))choices.set("point",spelling);
    if(type!=="point"&&!choices.has("path"))choices.set("path",spelling);
    if(type==="line"&&!choices.has("line"))choices.set("line",spelling);
  }
  if(!choices.has("point")&&choices.has("path"))choices.set("point",`${choices.get("path")}#start`);
  return choices;
};

/** Build a private type-check witness, not an evaluated candidate or edit
 * authority. A whole-call's dependent source graph is independent of the
 * operand values, but not of the compiler's lexical binding/type checks.
 * Prefer a retained previously authored operand, then an exact static
 * declaration (including a named generated part or endpoint). */
export const documentMeasurementCompletionWitness = (
  authored:ParseDslResult,context:ModuleRuntimeContext,proof:MeasurementDraftSource|ParameterMeasurementDraftSource,
  provisionallyExcluded:ReadonlySet<string>
):string|null=>{
  if(proof.definitionId)return null;
  const root=context.documentFor(context.rootDocumentId);
  const index=root?.statementMap.statementIndexByStatementId?.get("scalarId" in proof?proof.scalarId:proof.ownerStatementId);
  if(!root||index===undefined)return null;
  const choices=retainedStaticGeometryWitnessChoices(authored,context,index,provisionallyExcluded,proof.slots,proof.fixedOperands);
  if(!choices)return null;
  let source=authored.sourceMap.source;
  for(const slot of [...proof.slots].sort((a,b)=>b.range.from-a.range.from)){
    const value=slot.role==="endpoint"?(choices.has("path")?`${choices.get("path")}#start`:undefined):choices.get(slot.geometryInterface);
    if(!value||source.slice(slot.range.from,slot.range.to)!==marker)return null;
    source=source.slice(0,slot.range.from)+value+source.slice(slot.range.to);
  }
  return source;
};
