import type { EvaluationResult } from "./evaluationTypes";
import { effectiveDrawingModifierResolutionsFromResult } from "../model/drawingModifierInspection";
import { runtimePublicationFields } from "./runtimePublicationEvidence";
import { equalFinite } from "./runtimePublicationEquality";

/** Exact source/operation-proved key delta. Membership is a separate fact
 * from permission to change a retained row and is never inferred from a
 * result's own missing or additional key. */
export type RuntimeRosterDelta={added:ReadonlySet<string>;removed:ReadonlySet<string>};
const noDelta:RuntimeRosterDelta={added:new Set(),removed:new Set()};
const canonicalSet=(value:unknown):value is ReadonlySet<string>=>value instanceof Set&&Object.getPrototypeOf(value)===Set.prototype&&
  !Reflect.ownKeys(value).length&&[...value].every(key=>typeof key==="string"&&key.length>0);
const canonicalMap=(value:unknown):boolean=>value instanceof Map&&Object.getPrototypeOf(value)===Map.prototype&&
  !Reflect.ownKeys(value).length&&[...value.keys()].every(key=>typeof key==="string"&&key.length>0);
const validDelta=(delta:RuntimeRosterDelta):boolean=>canonicalSet(delta.added)&&canonicalSet(delta.removed);
const keysMatch=(before:ReadonlySet<string>,after:ReadonlySet<string>,delta:RuntimeRosterDelta):boolean=>{
  for(const key of delta.added)if(before.has(key)||!after.has(key)||delta.removed.has(key))return false;
  for(const key of delta.removed)if(!before.has(key)||after.has(key))return false;
  return [...before].every(key=>after.has(key)||delta.removed.has(key))&&
    [...after].every(key=>before.has(key)||delta.added.has(key));
};
export const retainRuntimeSet=(before:ReadonlySet<string>|undefined,after:ReadonlySet<string>|undefined,
  delta:RuntimeRosterDelta=noDelta):boolean=>{
  if(!validDelta(delta)||before!==undefined&&!canonicalSet(before)||after!==undefined&&!canonicalSet(after))return false;
  if(!before||!after)return before===after&&!delta.added.size&&!delta.removed.size;
  return keysMatch(before,after,delta);
};
export const retainRuntimeMap=<K extends string,V>(before:ReadonlyMap<K,V>|undefined,after:ReadonlyMap<K,V>|undefined,
  mayChange:(key:K)=>boolean,changed?:(a:V,b:V,key:K)=>boolean,independentlyEmptyOptional=false,delta:RuntimeRosterDelta=noDelta):boolean=>{
  if(!validDelta(delta)||before!==undefined&&!canonicalMap(before)||after!==undefined&&!canonicalMap(after))return false;
  if(!before||!after){
    // Absent optional channels can only change presence without a key
    // addition/removal when the channel explicitly defines empty as absent.
    if(!delta.added.size&&!delta.removed.size)return before===after||independentlyEmptyOptional&&(before?.size??0)===0&&(after?.size??0)===0;
  }
  if(!keysMatch(new Set(before?.keys()),new Set(after?.keys()),delta))return false;
  for(const [key,a] of before??[]){
    if(delta.removed.has(key))continue;
    const b=after!.get(key)!;
    if(!equalFinite(a,b)&&(!mayChange(key)||changed&&!changed(a,b,key)))return false;
  }
  return true;
};

/** Key census captured from the *independent compiler execution*, not the
 * observed native result. Exact native schedule agreement is separately
 * mandatory before a Host may use the census to build a roster transition. */
type PublicationField=keyof typeof runtimePublicationFields;
export type RuntimeRosterField={ [K in PublicationField]:typeof runtimePublicationFields[K]["collection"] extends "set"|"map"?K:never }[PublicationField];
export type RuntimePublicationRoster={
  fields:ReadonlyMap<RuntimeRosterField,ReadonlySet<string>>;
  instanceBaseRows:ReadonlyMap<string,ReadonlySet<string>>;
  evaluationLimitIndex:number|undefined;
};
export const runtimePublicationRoster=(result:EvaluationResult):RuntimePublicationRoster=>{
  const fields=new Map<RuntimeRosterField,ReadonlySet<string>>();
  for(const key of Object.keys(runtimePublicationFields) as PublicationField[]){
    const policy=runtimePublicationFields[key];
    if(policy.collection!=="map"&&policy.collection!=="set")continue;
    const value=key==="effectiveDrawingModifierResolutions"?effectiveDrawingModifierResolutionsFromResult(result):result[key as keyof EvaluationResult];
    fields.set(key as RuntimeRosterField,new Set(value instanceof Map?value.keys():value instanceof Set?value:[]));
  }
  return {fields,instanceBaseRows:new Map([...result.instanceBaseGeometry??[]].map(([id,rows])=>[id,new Set(rows.map(row=>row.elementId))])),
    evaluationLimitIndex:result.evaluationLimitIndex};
};
const deltaBetween=(before:ReadonlySet<string>,after:ReadonlySet<string>):RuntimeRosterDelta=>({
  added:new Set([...after].filter(key=>!before.has(key))),
  removed:new Set([...before].filter(key=>!after.has(key)))
});
export const runtimeRosterTransition=(before:RuntimePublicationRoster,after:RuntimePublicationRoster)=>{
  const fields:Partial<Record<RuntimeRosterField,RuntimeRosterDelta>>={};
  for(const [key,old] of before.fields){
    const delta=deltaBetween(old,after.fields.get(key)??new Set());
    if(delta.added.size||delta.removed.size)fields[key]=delta;
  }
  const instanceBaseRows=new Map<string,RuntimeRosterDelta>();
  for(const [id,old] of before.instanceBaseRows){
    const next=after.instanceBaseRows.get(id);if(!next)continue;
    const delta=deltaBetween(old,next);if(delta.added.size||delta.removed.size)instanceBaseRows.set(id,delta);
  }
  return {fields,instanceBaseRows,...(typeof before.evaluationLimitIndex==="number"&&typeof after.evaluationLimitIndex==="number"?
    {evaluationLimitIndex:{before:before.evaluationLimitIndex,after:after.evaluationLimitIndex}}:{})};
};
