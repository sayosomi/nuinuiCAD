import type {CadElement,ElementId} from "../types/geometry";
import type {ForGroupGeneratedRow} from "./evaluationTypes";

type GeneratedOrdinalScope =
  | { kind: "root-or-static" }
  | { kind: "generated-module"; owner:ElementId; runtimeOwner:ElementId; prefix:ForGroupGeneratedRow["occurrencePath"] };

/** A target's concrete generated Module invocation owns its ordinal roster.
 * The closest Module call, not the consumer's innermost loop, supplies the
 * prefix. Root and static Module collections retain their original order. */
export const generatedOrdinalScope=(
  template:ElementId,rows:readonly ForGroupGeneratedRow[],
  elements:ReadonlyMap<ElementId,CadElement>,frame?:ReadonlyMap<ElementId,ElementId>
):GeneratedOrdinalScope|null=>{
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

  if(generatedOwner!==undefined){
    const runtime=frame?.get(generatedOwner);
    if(runtime===undefined)return null;
    const matches=rows.filter(row=>row.templateElementId===generatedOwner&&row.generatedElementId===runtime&&row.elementType==="moduleInstance");
    if(matches.length!==1||!matches[0]!.occurrencePath.length)return null;
    return {kind:"generated-module",owner:generatedOwner,runtimeOwner:runtime,prefix:matches[0]!.occurrencePath};
  }
  return {kind:"root-or-static"};
};

export const generatedOrdinalRoster=(
  template:ElementId,rows:readonly ForGroupGeneratedRow[],
  elements:ReadonlyMap<ElementId,CadElement>,frame?:ReadonlyMap<ElementId,ElementId>
)=>{
  const scope=generatedOrdinalScope(template,rows,elements,frame);
  if(!scope)return null;
  const prefix=scope.kind==="generated-module"?scope.prefix:undefined;
  return {scope,rows:rows.filter(row=>row.templateElementId===template&&(!prefix||row.occurrencePath.length>=prefix.length&&
    prefix.every((step,i)=>row.occurrencePath[i]?.templateForGroupId===step.templateForGroupId&&row.occurrencePath[i]?.iterationIndex===step.iterationIndex)))};
};

/** Missing scoped evidence must not fall back to a global or partial count. */
export const hasUniqueGeneratedOrdinal=(
  roster:NonNullable<ReturnType<typeof generatedOrdinalRoster>>,template:ElementId,
  globalCounts?:ReadonlyMap<ElementId,number>,
  scopedCounts?:ReadonlyMap<ElementId,ReadonlyMap<ElementId,number>>
):boolean=>{
  const count=roster.scope.kind==="generated-module"
    ?scopedCounts?.get(roster.scope.runtimeOwner)?.get(template)
    :globalCounts?.get(template)??roster.rows.length;
  return count===1&&roster.rows.length===1;
};
