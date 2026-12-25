import { ascendingRangeValues, parseScalarEvaluationJson, type DslNonArrayValueType, type GeometryValueOccurrence, type ScalarEvaluation } from "@nuinuicad/nui-language";
import type { ForGroupGeneratedOccurrenceStep } from "../geometry/evaluationTypes";
import { equalFinite, isRuntimePublicationData } from "../geometry/runtimePublicationEquality";

/** Auxiliary native request evidence, not a drawing publication. Keep it
 * separate from EvaluationPayload/runtimePublicationFields so ordinary
 * replay and operation retention compare only the actual published values.
 * RustEvaluationProcess verifies this envelope together with the raw payload.
 * A decoded journal alone is never compiler ownership or edit authority. */
type NativeIterationSource = {kind:"range";min:number;max:number;step:number} |
  {kind:"collection";valueId:string;elementValueType:DslNonArrayValueType};
type NativeMemberValue = {kind:"ordinal"|"explicitNone"|"unavailable"|"unsupportedTarget"} |
  {kind:"scalar";evaluation:ScalarEvaluation} |
  {kind:"drawable";elementId:string;geometryType:string;pointKey:string|null;stagePath:string[]|null} |
  {kind:"geometryValue";occurrence:GeometryValueOccurrence;geometryType:string;pointKey:string|null;stagePath:string[]|null};
type LoopEnter = {kind:"loopEnter";invocationId:number;templateForGroupId:string;runtimeForGroupId:string;
  ancestorOccurrencePath:ForGroupGeneratedOccurrenceStep[];iterationBindingId:string;source:NativeIterationSource;
  members:{ordinal:number;variableValue:number;value:NativeMemberValue}[]};
type LoopExit = {kind:"loopExit";invocationId:number;completed:boolean};
type FrameEnter={kind:"frameEnter";invocationId:number;ordinal:number};
type FrameExit={kind:"frameExit";invocationId:number;ordinal:number;completed:boolean};
type Version={kind:"bindingVersion";invocationId:number;ordinal:number;version:{versionId:string;statementId:string;bindingId:string;status:"executed"|"poisoned"|"inactive-control"|"skipped-control";evaluation?:ScalarEvaluation}};
type ScalarCarrySeed={kind:"scalarCarrySeed";invocationId:number;ownerStatementId:string;values:{bindingId:string;evaluation:ScalarEvaluation}[]};
type ScalarCarryCommit={kind:"scalarCarryCommit";invocationId:number;ordinal:number;ownerStatementId:string;values:{bindingId:string;evaluation:ScalarEvaluation}[]};
export type NativeScheduleEvent = LoopEnter|LoopExit|FrameEnter|FrameExit|Version|ScalarCarrySeed|ScalarCarryCommit;
export type NativeScheduleReceipt = {schemaVersion:1;status:"complete"|"overflow"|"incomplete";
  coverage:["loopInvocation"]|["loopInvocation","iterationFrame","scalarVersion","scalarCarry"];events:NativeScheduleEvent[]};

const record=(value:unknown):Record<string,unknown>|undefined=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:undefined;
const keys=(row:Record<string,unknown>,required:readonly string[],optional:readonly string[]=[])=>
  required.every(key=>Object.hasOwn(row,key))&&Object.keys(row).every(key=>required.includes(key)||optional.includes(key));
const id=(value:unknown):value is string=>typeof value==="string"&&value.length>0;
const index=(value:unknown):value is number=>typeof value==="number"&&Number.isSafeInteger(value)&&value>=0;
const finite=(value:unknown):value is number=>typeof value==="number"&&Number.isFinite(value);
const path=(value:unknown)=>Array.isArray(value)&&value.every(id);
const interfaceType=(value:unknown)=>value==="point"||value==="line"||value==="path";
const valueType=(value:unknown,optional=true,array=true):boolean=>{
  const row=record(value);if(!row)return false;
  if(interfaceType(row.kind)||row.kind==="number"||row.kind==="boolean"||row.kind==="string")return keys(row,["kind"]);
  if(row.kind==="choice")return keys(row,["kind","options"])&&path(row.options)&&new Set(row.options as string[]).size===(row.options as string[]).length;
  if(row.kind==="record")return keys(row,["kind","name"],["identity"])&&id(row.name)&&(row.identity===undefined||id(row.identity));
  if(row.kind==="optional")return optional&&keys(row,["kind","valueType"])&&valueType(row.valueType,false,array);
  if(row.kind==="array")return array&&keys(row,["kind","elementType"])&&valueType(row.elementType,true,false);
  return false;
};
const occurrence=(value:unknown)=>{
  const row=record(value);return !!row&&keys(row,["sourceStatementId","instancePath"],["mappedMemberIndex","runtimeGeneration"])&&
    id(row.sourceStatementId)&&path(row.instancePath)&&(row.mappedMemberIndex===undefined||index(row.mappedMemberIndex))&&
    (row.runtimeGeneration===undefined||index(row.runtimeGeneration));
};
const scalarEvaluation=(value:unknown)=>{try{parseScalarEvaluationJson(value);return true;}catch{return false;}};
const carryValues=(value:unknown)=>{
  if(!Array.isArray(value)||!value.length)return false;
  const ids=new Set<string>();
  return value.every(item=>{const row=record(item);if(!row||!keys(row,["bindingId","evaluation"])||!id(row.bindingId)||
    ids.has(row.bindingId)||!scalarEvaluation(row.evaluation))return false;ids.add(row.bindingId);return true;});
};
const memberValue=(value:unknown):boolean=>{
  const row=record(value);if(!row)return false;
  if(row.kind==="scalar"){
    if(!keys(row,["kind","evaluation"]))return false;
    try{parseScalarEvaluationJson(row.evaluation);return true;}catch{return false;}
  }
  if(row.kind==="drawable"||row.kind==="geometryValue"){
    const owner=row.kind==="drawable"?"elementId":"occurrence";
    return keys(row,["kind",owner,"geometryType","pointKey","stagePath"])&&
      (owner==="elementId"?id(row.elementId):occurrence(row.occurrence))&&interfaceType(row.geometryType)&&
      (row.pointKey===null||id(row.pointKey))&&(row.stagePath===null||path(row.stagePath));
  }
  return ["ordinal","explicitNone","unavailable","unsupportedTarget"].includes(String(row.kind))&&keys(row,["kind"]);
};

/** Fail closed on malformed, duplicate, out-of-order or incompatible proof
 * evidence. An overflow/incomplete receipt is explicitly non-admissible for
 * operation proof, but its well-formed prefix remains observable. */
export const parseNativeScheduleReceipt=(value:unknown):NativeScheduleReceipt|undefined=>{
  if(!isRuntimePublicationData(value,false))return undefined;
  const root=record(value);if(!root||!keys(root,["schemaVersion","status","coverage","events"])||root.schemaVersion!==1||
    !["complete","overflow","incomplete"].includes(String(root.status))||!Array.isArray(root.events)||root.events.length>100_000)return undefined;
  const frames=equalFinite(root.coverage,["loopInvocation","iterationFrame","scalarVersion","scalarCarry"]);
  if(!frames&&!equalFinite(root.coverage,["loopInvocation"]))return undefined;
  type Open={enter:LoopEnter;next:number;active?:number;failed:boolean;seedOwner?:string;committed:boolean;versions:Set<string>};
  const stack:Open[]=[],seen=new Set<string>();let totalMembers=0;
  for(const [eventIndex,event] of root.events.entries()){
    const row=record(event);if(!row)return undefined;
    const open=stack.at(-1);
    if(row.kind==="loopExit"){
      if(!keys(row,["kind","invocationId","completed"])||!index(row.invocationId)||typeof row.completed!=="boolean"||
         !open||open.enter.invocationId!==row.invocationId||frames&&(open.active!==undefined||row.completed&&(open.failed||open.next!==open.enter.members.length)))return undefined;
      stack.pop();continue;
    }
    if(row.kind==="frameEnter"||row.kind==="frameExit"){
      if(!frames||!open||row.invocationId!==open.enter.invocationId||!index(row.ordinal))return undefined;
      if(row.kind==="frameEnter"){
        if(!keys(row,["kind","invocationId","ordinal"])||open.active!==undefined||open.failed||row.ordinal!==open.next||row.ordinal>=open.enter.members.length)return undefined;
        open.active=row.ordinal;open.committed=false;open.versions.clear();
      }else{
        if(!keys(row,["kind","invocationId","ordinal","completed"])||row.ordinal!==open.active||typeof row.completed!=="boolean")return undefined;
        open.active=undefined;open.next++;open.failed=!row.completed;
      }
      continue;
    }
    if(row.kind==="bindingVersion"){
      const version=record(row.version);
      if(!frames||!open||row.invocationId!==open.enter.invocationId||!index(row.ordinal)||row.ordinal!==open.active||
        !keys(row,["kind","invocationId","ordinal","version"])||!version||
        !keys(version,["versionId","statementId","bindingId","status"],["evaluation"])||!id(version.versionId)||!id(version.statementId)||!id(version.bindingId)||
        open.versions.has(version.versionId)||!["executed","poisoned","inactive-control","skipped-control"].includes(String(version.status)))return undefined;
      const needsValue=version.status==="executed"||version.status==="poisoned";
      if(needsValue!==Object.hasOwn(version,"evaluation")||needsValue&&!scalarEvaluation(version.evaluation))return undefined;
      if(needsValue&&record(version.evaluation)?.status!==(version.status==="executed"?"ok":"error"))return undefined;
      open.versions.add(version.versionId);continue;
    }
    if(row.kind==="scalarCarrySeed"||row.kind==="scalarCarryCommit"){
      if(!frames||!open||row.invocationId!==open.enter.invocationId||!id(row.ownerStatementId)||!carryValues(row.values))return undefined;
      if(row.kind==="scalarCarrySeed"){
        if(!keys(row,["kind","invocationId","ownerStatementId","values"])||open.active!==undefined||open.next!==0||open.seedOwner)return undefined;
        open.seedOwner=row.ownerStatementId;
      }else{
        if(!keys(row,["kind","invocationId","ordinal","ownerStatementId","values"])||!index(row.ordinal)||row.ordinal!==open.active||open.committed||
          open.seedOwner!==row.ownerStatementId)return undefined;
        open.committed=true;
      }
      continue;
    }
    if(row.kind!=="loopEnter"||!keys(row,["kind","invocationId","templateForGroupId","runtimeForGroupId","ancestorOccurrencePath","iterationBindingId","source","members"])||
      row.invocationId!==eventIndex||!id(row.templateForGroupId)||!id(row.runtimeForGroupId)||!id(row.iterationBindingId)||
      !Array.isArray(row.ancestorOccurrencePath)||!Array.isArray(row.members))return undefined;
    for(const step of row.ancestorOccurrencePath){const part=record(step);if(!part||!keys(part,["templateForGroupId","iterationIndex"])||!id(part.templateForGroupId)||!index(part.iterationIndex))return undefined;}
    const parent=stack.at(-1),ancestry=row.ancestorOccurrencePath as ForGroupGeneratedOccurrenceStep[];
    if(parent){const tail=ancestry.at(-1);if(!tail||!equalFinite(ancestry.slice(0,-1),parent.enter.ancestorOccurrencePath)||
      tail.templateForGroupId!==parent.enter.templateForGroupId||tail.iterationIndex>=parent.enter.members.length||frames&&parent.active!==tail.iterationIndex)return undefined;}
    else if(ancestry.length)return undefined;
    if(seen.has(row.runtimeForGroupId))return undefined;seen.add(row.runtimeForGroupId);
    totalMembers+=row.members.length;if(totalMembers>100_000)return undefined;
    const source=record(row.source);if(!source)return undefined;
    let expected:number[];
    if(source.kind==="range"){
      if(!keys(source,["kind","min","max","step"])||!finite(source.min)||!finite(source.max)||!finite(source.step))return undefined;
      const range=ascendingRangeValues(source.min,source.max,source.step);if("error" in range)return undefined;expected=range.values;
    }else if(source.kind==="collection"){
      if(!keys(source,["kind","valueId","elementValueType"])||!id(source.valueId)||!valueType(source.elementValueType,true,false))return undefined;
      expected=Array.from({length:row.members.length},(_,ordinal)=>ordinal);
    }else return undefined;
    if(expected.length!==row.members.length)return undefined;
    for(const [ordinal,member] of row.members.entries()){
      const item=record(member);if(!item||!keys(item,["ordinal","variableValue","value"])||item.ordinal!==ordinal||
        !finite(item.variableValue)||item.variableValue!==expected[ordinal]||!memberValue(item.value))return undefined;
    }
    stack.push({enter:row as unknown as LoopEnter,next:0,failed:false,committed:false,versions:new Set()});
  }
  if(root.status==="complete"&&stack.length)return undefined;
  return value as NativeScheduleReceipt;
};
