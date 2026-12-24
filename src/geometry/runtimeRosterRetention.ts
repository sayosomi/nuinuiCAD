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
