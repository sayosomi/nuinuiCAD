import type {CadElement,ElementId} from "../types/geometry";
import type {ForGroupGeneratedRow} from "./evaluationTypes";

/** A target's concrete generated Module invocation owns its ordinal roster.
 * The closest Module call, not the consumer's innermost loop, supplies the
 * prefix. Root and static Module collections retain their original order. */
export const generatedOrdinalRows=(
  template:ElementId,rows:readonly ForGroupGeneratedRow[],
  elements:ReadonlyMap<ElementId,CadElement>,frame?:ReadonlyMap<ElementId,ElementId>
):readonly ForGroupGeneratedRow[]|null=>{
  let current=elements.get(template);
  if(!current)return null;
  const seen=new Set<ElementId>();
  let nearestOwner:ElementId|undefined,generatedOwner:ElementId|undefined;
  while(current.parentGroupId){
    const id=current.parentGroupId;
    if(seen.has(id))return null;
    seen.add(id);
    current=elements.get(id);
    if(!current)return null;
    if(current.type==="moduleInstance"&&nearestOwner===undefined)nearestOwner=id;
    if(current.type==="forGroup"&&generatedOwner===undefined)generatedOwner=nearestOwner;
  }
  let prefix:ForGroupGeneratedRow["occurrencePath"]|undefined;
  if(generatedOwner!==undefined){
    const runtime=frame?.get(generatedOwner);
    if(runtime===undefined)return null;
    const matches=rows.filter(row=>row.templateElementId===generatedOwner&&row.generatedElementId===runtime&&row.elementType==="moduleInstance");
    if(matches.length!==1||!matches[0]!.occurrencePath.length)return null;
    prefix=matches[0]!.occurrencePath;
  }
  return rows.filter(row=>row.templateElementId===template&&(!prefix||row.occurrencePath.length>=prefix.length&&
    prefix.every((step,i)=>row.occurrencePath[i]?.templateForGroupId===step.templateForGroupId&&row.occurrencePath[i]?.iterationIndex===step.iterationIndex)));
};
