import {geometryValueOccurrenceKey,type ScalarEvaluation} from "@nuinuicad/nui-language";
import type {GeometryInputCollectionNode,GeometryInputTarget} from "../types/geometry";
import type {EvaluateDocumentInput} from "./rustEvaluationInput";
import type {NativeScheduleReceipt} from "../node/nativeScheduleReceipt";
import type {nativeFrameLedger} from "./nativeFrameLedger";
import {createScalarProgramCollectionResolver} from "../scalars/declarationEvaluator";
import {evaluateTypedExpression,type ScalarEvaluationEnvironment} from "../scalars/expressionEvaluator";
import {resolveGeometryCollectionMemberForNode} from "./scalarProgramEvaluation";
import {nativeGeometryTargetIdentity} from "./nativeGeometryTargetIdentity";
import {equalFinite} from "./runtimePublicationEquality";

type MapNode=Extract<GeometryInputCollectionNode,{kind:"geometryValueMap"}>;
type MappedTarget=Extract<GeometryInputTarget,{kind:"geometryValueMap"}>;
const record=(value:unknown):Record<string,unknown>|undefined=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:undefined;
const sourceIdentity=(node:GeometryInputCollectionNode):unknown=>{
  if(node.kind==="leaf")return {kind:"leaf",members:node.targets.map(nativeGeometryTargetIdentity)};
  if(node.kind==="none")return {kind:"none"};
  if(node.kind==="coalesce")return {kind:"coalesce",left:sourceIdentity(node.leftBranch),right:sourceIdentity(node.rightBranch)};
  if(node.kind==="geometryValueMap"){
    const source=node.source.kind==="scalar"?{kind:"scalar",valueId:node.source.valueId,members:node.source.capturedMembers??null}:
      node.source.kind==="node"?sourceIdentity(node.source.node):{kind:"value",valueId:node.source.valueId};
    return {kind:"geometryValueMap",sourceStatementId:node.sourceStatementId,instancePath:node.instancePath,binderId:node.binderId,
      geometryType:node.geometryType,runtimeGeneration:node.runtimeGeneration??null,source};
  }
};

/** Resolve compiler collection descriptors against the actual, independently
 * joined scalar frame and prior simultaneous carry captures. Only scalar
 * bounds/members are calculated here, never geometry. The captured map program
 * keeps its canonical occurrence identity and generation. */
export const nativeGeometryCollectionCaptures=(input:EvaluateDocumentInput,receipt:NativeScheduleReceipt,
  ledger:NonNullable<ReturnType<typeof nativeFrameLedger>>,environment:ScalarEvaluationEnvironment)=>{
  const compilerNodes=new Map((input.geometryCollectionNodes??[]).flatMap(row=>"value" in row?[[row.collectionValueId,row.value] as const]:[]));
  const plans=new Map((input.bindingVersions?.immutableForGroups??[]).map(row=>[row.ownerStatementId,row]));
  const snapshots=new Map<string,GeometryInputCollectionNode>(),generation=new Map<string,number>();
  const maps=new Map<string,MapNode>();
  const collectionResolver=createScalarProgramCollectionResolver(input.scalarProgram??{statements:[],collectionValues:input.bindingVersions?.collectionValues},
    environment.lookupBinding,environment.lookupGeometryProperty,environment.lookupGeometryTarget);
  const env=(sourceOrder:number,facts:ReadonlyMap<string,ScalarEvaluation>):ScalarEvaluationEnvironment=>({
    ...environment,...collectionResolver?.environmentFor(sourceOrder,facts),
    lookupBinding:id=>facts.get(id)??environment.lookupBinding(id)
  });
  const lookupNode=(id:string)=>snapshots.get(id)??compilerNodes.get(id);
  const mapKey=(node:MapNode)=>JSON.stringify([node.sourceStatementId,node.instancePath,node.runtimeGeneration??null]);
  const register=(node:GeometryInputCollectionNode):boolean=>{
    if(node.kind==="geometryValueMap"){
      const key=mapKey(node),prior=maps.get(key);
      if(prior&&!equalFinite(prior,node))return false;
      maps.set(key,node);
      if(node.source.kind==="node")return register(node.source.node);
    }else if(node.kind==="coalesce")return register(node.leftBranch)&&register(node.rightBranch);
    return true;
  };
  const capture=(node:GeometryInputCollectionNode,facts:ReadonlyMap<string,ScalarEvaluation>,nextGeneration:number|undefined,seen=new Set<string>()):GeometryInputCollectionNode|undefined=>{
    if(node.kind==="none"||node.kind==="leaf"){
      if(node.kind==="leaf"&&node.targets.some(target=>!nativeGeometryTargetIdentity(target)))return undefined;
      return node;
    }
    if(node.kind==="carryReference"){
      if(seen.has(node.collectionValueId))return undefined;
      const target=lookupNode(node.collectionValueId);
      return target&&capture(target,facts,nextGeneration,new Set([...seen,node.collectionValueId]));
    }
    if(node.kind==="geometryValueMap"){
      if(node.source.kind==="scalar"){
        if(node.source.capturedMembers)return node;
        const runtime=env(node.executionPosition,facts),length=runtime.lookupCollectionLength?.(node.source.valueId);
        if(typeof length!=="number"||!Number.isSafeInteger(length)||length<0||length>1000)return undefined;
        const members:number[]=[];
        for(let index=0;index<length;index++){
          const value=runtime.lookupCollectionIndex?.(node.source.valueId,index,{kind:"number"},length,node.executionPosition);
          if(value?.status!=="ok"||value.value.kind!=="number")return undefined;
          members.push(value.value.value);
        }
        return {...node,source:{...node.source,capturedMembers:members},runtimeGeneration:nextGeneration};
      }
      const id=node.source.kind==="value"?node.source.valueId:undefined;
      if(id&&seen.has(id))return undefined;
      const source=node.source.kind==="node"?node.source.node:id?lookupNode(id):undefined;
      const captured=source&&capture(source,facts,nextGeneration,id?new Set([...seen,id]):seen);
      return captured?{...node,source:{kind:"node",node:captured},runtimeGeneration:node.runtimeGeneration??nextGeneration}:undefined;
    }
    if(node.kind==="coalesce"){
      const left=capture(node.leftBranch,facts,nextGeneration,seen),right=capture(node.rightBranch,facts,nextGeneration,seen);
      return left&&right?{...node,leftBranch:left,rightBranch:right}:undefined;
    }
    if(node.kind==="if"||node.kind==="match"){
      const result=evaluateTypedExpression(node.kind==="if"?node.condition:node.scrutinee,env(node.sourceOrder,facts));
      if(result.status!=="ok")return undefined;
      const selected=node.kind==="if"?result.value.kind==="boolean"?(result.value.value?node.thenBranch:node.elseBranch):undefined:
        node.arms.find(arm=>arm.label===(result.value.kind==="choice"?result.value.value:result.value.kind==="none"?"none":"some"))?.value;
      return selected&&capture(selected,facts,nextGeneration,seen);
    }
  };
  for(const event of receipt.events){
    if(event.kind!=="typedCarry"||event.carryType!=="geometryCollection")continue;
    const plan=plans.get(event.ownerStatementId),invocation=ledger.byId.get(event.invocationId);
    if(!plan||!invocation)return {status:"mismatch" as const};
    const facts=event.ordinal===null?new Map<string,ScalarEvaluation>():ledger.frameBindings(invocation.enter.runtimeForGroupId,event.ordinal);
    if(!facts)return {status:"mismatch" as const};
    const nextGeneration=event.phase==="commit"?(generation.get(event.ownerStatementId)??0):undefined;
    if(nextGeneration!==undefined)generation.set(event.ownerStatementId,nextGeneration+1);
    const next=new Map<string,GeometryInputCollectionNode>();
    for(const [index,carry] of (plan.geometryCollectionCarries??[]).entries()){
      const source=record(event.phase==="seed"?carry.initializer:carry.next);
      const node=source?.kind==="value"&&typeof source.valueId==="string"?lookupNode(source.valueId):
        source?.kind==="node"?source.node as GeometryInputCollectionNode:undefined;
      const captured=node&&capture(node,facts,nextGeneration);
      if(!captured)return {status:"unsupported" as const};
      const actual=event.values[index];
      if(!actual||actual.bindingId!==carry.bindingId||actual.valueId!==carry.collectionValueId||actual.status!=="value"||
        !equalFinite(sourceIdentity(captured),actual.node)||!register(captured))return {status:"mismatch" as const};
      next.set(carry.collectionValueId,captured);
    }
    for(const [id,node] of next)snapshots.set(id,node);
  }
  const demanded=new Map<ReturnType<typeof geometryValueOccurrenceKey>,MappedTarget>();
  for(const reader of input.geometryInputTargets??[]){
    for(const parameter of reader.parameters){
      const targets=Array.isArray(parameter.target)?parameter.target:[parameter.target] as GeometryInputTarget[];
      for(const target of targets){
        if(target.kind==="geometryValueMap"){
          demanded.set(geometryValueOccurrenceKey(target.occurrence),target);continue;
        }
        if(target.kind!=="collectionIndex")continue;
        const node=lookupNode(target.collectionValueId)??target.value;
        if(!node)continue;
        const runtime=env(target.targetSourceOrder,new Map());
        const index=evaluateTypedExpression(target.index,runtime);
        if(index.status!=="ok"||index.value.kind!=="number"||!Number.isSafeInteger(index.value.value))continue;
        const member=resolveGeometryCollectionMemberForNode(node,index.value.value,order=>env(order,new Map()),
          {resolveSourceCollectionNode:lookupNode});
        if(member?.kind==="geometryValueMap")demanded.set(geometryValueOccurrenceKey(member.occurrence),member);
      }
    }
  }
  return {status:"matched" as const,maps,demanded,lookupNode,env};
};
