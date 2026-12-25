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
export type NativeScheduleEvent = LoopEnter|LoopExit;
export type NativeScheduleReceipt = {schemaVersion:1;status:"complete"|"overflow"|"incomplete";coverage:["loopInvocation"];events:NativeScheduleEvent[]};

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
    !["complete","overflow","incomplete"].includes(String(root.status))||!equalFinite(root.coverage,["loopInvocation"])||
    !Array.isArray(root.events)||root.events.length>100_000)return undefined;
  const stack:LoopEnter[]=[],seen=new Set<string>();let totalMembers=0;
  for(const [eventIndex,event] of root.events.entries()){
    const row=record(event);if(!row)return undefined;
    if(row.kind==="loopExit"){
      if(!keys(row,["kind","invocationId","completed"])||!index(row.invocationId)||typeof row.completed!=="boolean"||stack.pop()?.invocationId!==row.invocationId)return undefined;
      continue;
    }
    if(row.kind!=="loopEnter"||!keys(row,["kind","invocationId","templateForGroupId","runtimeForGroupId","ancestorOccurrencePath","iterationBindingId","source","members"])||
      row.invocationId!==eventIndex||!id(row.templateForGroupId)||!id(row.runtimeForGroupId)||!id(row.iterationBindingId)||
      !Array.isArray(row.ancestorOccurrencePath)||!Array.isArray(row.members))return undefined;
    for(const step of row.ancestorOccurrencePath){const part=record(step);if(!part||!keys(part,["templateForGroupId","iterationIndex"])||!id(part.templateForGroupId)||!index(part.iterationIndex))return undefined;}
    const parent=stack.at(-1),ancestry=row.ancestorOccurrencePath as ForGroupGeneratedOccurrenceStep[];
    if(parent){const tail=ancestry.at(-1);if(!tail||!equalFinite(ancestry.slice(0,-1),parent.ancestorOccurrencePath)||
      tail.templateForGroupId!==parent.templateForGroupId||tail.iterationIndex>=parent.members.length)return undefined;}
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
    stack.push(row as unknown as LoopEnter);
  }
  if(root.status==="complete"&&stack.length)return undefined;
  return value as NativeScheduleReceipt;
};
