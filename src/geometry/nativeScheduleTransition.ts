import {geometryValueOccurrenceKey,type GeometryConstConversionSemanticCandidate,type GeometryValueOccurrence} from "@nuinuicad/nui-language";
import type {EvaluateDocumentInput} from "./rustEvaluationInput";
import type {NativeScheduleReceipt} from "../node/nativeScheduleReceipt";
import {equalFinite} from "./runtimePublicationEquality";

const record=(value:unknown):Record<string,unknown>|undefined=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:undefined;

/** Retained per-frame execution, including values that never appear in the
 * final scalar/geometry maps. Raw event-index invocation IDs are not semantic
 * identity. Only the already-proved drawable/const pair is projected across
 * representations; all other runtime owner/ordinal/control identities stay exact. */
export const nativeScheduleTransitionMatches=(plan:GeometryConstConversionSemanticCandidate,
  before:NativeScheduleReceipt,after:NativeScheduleReceipt,beforeInput:EvaluateDocumentInput,afterInput:EvaluateDocumentInput)=>{
  if(before.status!=="complete"||after.status!=="complete")return false;
  const modeSwitch=!!beforeInput.bindingVersions!==!!afterInput.bindingVersions;
  const comparableLocal=new Set<string>();
  if(modeSwitch){
    const generic=beforeInput.bindingVersions?afterInput:beforeInput;
    const ordered=beforeInput.bindingVersions?beforeInput:afterInput;
    const owners=new Map(ordered.bindingVersions?.forGroupOwners.map(row=>[row.ownerStatementId,row.iterationBindingId]));
    for(const row of generic.scalarProgram?.statements??[]){
      if(!row.iterationOwnerBindingId)continue;
      const matches=ordered.bindingVersions?.versions.filter(version=>version.bindingId===row.bindingId)??[];
      if(matches.length!==1)return false;
      const version=matches[0]!,chain=record(version.control)?.ownerChain;
      const owner=Array.isArray(chain)?chain.map(record).filter(part=>part?.kind==="forGroup").at(-1)?.ownerStatementId:undefined;
      if(typeof owner!=="string"||owners.get(owner)!==row.iterationOwnerBindingId||
        version.kind!=="declare"||!equalFinite(version.declaredType,row.declaration.declaredType)||
        !equalFinite(version.initializer,row.declaration.initializer))return false;
      comparableLocal.add(row.bindingId);
    }
  }
  const drawable=new Map(plan.pairs.map(pair=>[pair.drawableId,pair.valueKey]));
  const immutable=new Set(plan.pairs.map(pair=>pair.valueKey));
  const occurrencePair=(value:unknown)=>{
    const row=record(value);
    if(!row||typeof row.sourceStatementId!=="string"||!Array.isArray(row.instancePath))return undefined;
    const key=geometryValueOccurrenceKey(value as GeometryValueOccurrence);
    return immutable.has(key)?key:undefined;
  };
  const normalizeTarget=(value:unknown):unknown=>{
    const row=record(value);if(!row)return value;
    if(row.kind==="drawable"||row.kind==="geometryValue"){
      const pair=row.kind==="drawable"&&typeof row.elementId==="string"?drawable.get(row.elementId):occurrencePair(row.occurrence);
      if(pair)return {kind:"converted",pair,geometryType:row.geometryType,pointKey:row.pointKey,stagePath:row.stagePath};
    }
    if(row.kind==="geometryValueMap")return {...row,source:normalizeTarget(row.source)};
    if(!Object.hasOwn(row,"statementId")||!Object.hasOwn(row,"binderTarget"))return value;
    const pair=typeof row.statementId==="string"?drawable.get(row.statementId)??occurrencePair(row.occurrence):occurrencePair(row.occurrence);
    return pair?{kind:"convertedResolvedTarget",pair,geometryType:row.geometryType,pointKey:row.pointKey,stagePath:row.stagePath,binderId:row.binderId,binderTarget:normalizeTarget(row.binderTarget)}:
      {...row,binderTarget:normalizeTarget(row.binderTarget)};
  };
  const normalizeNode=(value:unknown):unknown=>{
    const row=record(value);if(!row)return value;
    if(row.kind==="leaf"&&Array.isArray(row.members))return {...row,members:row.members.map(normalizeTarget)};
    if(row.kind==="coalesce")return {...row,left:normalizeNode(row.left),right:normalizeNode(row.right)};
    if(row.kind==="geometryValueMap")return {...row,source:normalizeNode(row.source)};
    return value;
  };
  const project=(receipt:NativeScheduleReceipt)=>{
    const invocations=new Map(receipt.events.flatMap(event=>event.kind==="loopEnter"?[[event.invocationId,event.runtimeForGroupId] as const]:[]));
    const groups=new Map<string,unknown[]>();
    const retainedTokens=new Map<number,{owner:string;ordinal:number;endpoint:unknown}>();
    const push=(key:unknown,row:unknown)=>{
      const id=JSON.stringify(key),events=groups.get(id)??[];
      events.push(row);groups.set(id,events);
    };
    for(const event of receipt.events){
      if(event.kind==="moduleDemand"){
        push([event.kind,event.owner,event.ordinal,event.key],event.selection);
        continue;
      }
      if(event.kind==="scopedLoopCount"){
        const proof=event.proof;
        push(["scopedLoopCount",proof.scope,proof.templateLoop,proof.runtimeLoop],proof);
        continue;
      }
      if(event.kind==="retainedEventAdmit"){
        const owner=invocations.get(event.invocationId);
        if(owner===undefined||retainedTokens.has(event.tokenId))return undefined;
        retainedTokens.set(event.tokenId,{owner,ordinal:event.ordinal,endpoint:event.endpoint});
        push([owner,event.ordinal,"retained",event.endpoint],{kind:event.kind,sourceOrder:event.sourceOrder,scope:event.scope,targetTemplate:event.targetTemplate,producer:event.producer,guardSelections:event.guardSelections,additionalWaits:event.additionalWaits});
        continue;
      }
      if(event.kind==="retainedEventBegin"||event.kind==="retainedEventEnd"){
        const token=retainedTokens.get(event.tokenId);
        if(!token)return undefined;
        push([token.owner,token.ordinal,"retained",token.endpoint],event.kind==="retainedEventBegin"?{kind:event.kind,receipt:event.receipt,additionalReceipts:event.additionalReceipts}:{kind:event.kind,completed:event.completed});
        if(event.kind==="retainedEventEnd")retainedTokens.delete(event.tokenId);
        continue;
      }
      const owner=event.invocationId===null?null:invocations.get(event.invocationId);
      if(owner===undefined)return undefined;
      const ordinal="ordinal" in event?event.ordinal:null;
      const rest=Object.fromEntries(Object.entries(event).filter(([key])=>key!=="invocationId"));
      if(event.kind==="loopEnter"){
        push([owner,"invocation"],{...rest,members:event.members.map(member=>({...member,value:normalizeTarget(member.value)}))});
      }else if(event.kind==="loopExit"||event.kind==="frameEnter"||event.kind==="frameExit"){
        push([owner,ordinal,"boundary"],rest);
      }else if(event.kind==="geometryValue"||event.kind==="geometryControl"){
        const key=geometryValueOccurrenceKey(event.occurrence);
        if(immutable.has(key))continue;
        push([owner,ordinal,"value",key],rest);
      }else if(event.kind==="typedCarry"){
        push([owner,ordinal,"carry",event.carryType],{...rest,values:event.values.map(value=>({
          ...value,...(Object.hasOwn(value,"target")?{target:normalizeTarget(value.target)}:{}),
          ...(Object.hasOwn(value,"node")?{node:normalizeNode(value.node)}:{})
        }))});
      }else if(event.kind==="localScalar"){
        if(modeSwitch&&comparableLocal.has(event.observation.bindingId)){
          if(event.observation.transient)continue; // only a stable completed read can match an executed ordered declaration
          push([owner,ordinal,"mode-local",event.observation.bindingId],event.observation.evaluation);
        }else push([owner,ordinal,"local",event.observation.bindingId],rest);
      }else if(event.kind==="bindingVersion"&&modeSwitch&&comparableLocal.has(event.version.bindingId)){
        if(event.version.status!=="executed"||!event.version.evaluation)return undefined;
        push([owner,ordinal,"mode-local",event.version.bindingId],event.version.evaluation);
      }else{
        // Compiler version execution and ordered transformation effects are
        // retained in actual execution order within the same frame.
        push([owner,ordinal,event.kind],rest);
      }
    }
    return retainedTokens.size?undefined:groups;
  };
  const a=project(before),b=project(after);
  return !!a&&!!b&&equalFinite(a,b);
};
