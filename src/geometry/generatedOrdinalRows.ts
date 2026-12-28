import type {CadElement,ElementId} from "../types/geometry";
import type {ForGroupGeneratedRow} from "./evaluationTypes";

type GeneratedModuleOwnerLookup=(template:ElementId,runtime:ElementId)=>ForGroupGeneratedRow|undefined;

/** Index exactly the Module rows actually published by the current evaluation.
 * An ID cannot designate two publication owners, including duplicate rows. */
export class PublishedGeneratedModuleOwners {
  private readonly byRuntime=new Map<ElementId,ForGroupGeneratedRow|null>();

  publish(row:ForGroupGeneratedRow):void {
    if(row.elementType!=="moduleInstance")return;
    this.byRuntime.set(row.generatedElementId,this.byRuntime.has(row.generatedElementId)?null:row);
  }

  lookup(template:ElementId,runtime:ElementId):ForGroupGeneratedRow|undefined {
    const row=this.byRuntime.get(runtime);
    return row?.templateElementId===template?row:undefined;
  }
}

type GeneratedOrdinalScope =
  | { kind: "root-or-static" }
  | { kind: "generated-module"; owner:ElementId; runtimeOwner:ElementId; prefix:ForGroupGeneratedRow["occurrencePath"] };

/** A target's concrete generated Module invocation owns its ordinal roster.
 * The closest Module call, not the consumer's innermost loop, supplies the
 * prefix. Root and static Module collections retain their original order. */
export const generatedOrdinalScope=(
  template:ElementId,lookupOwner:GeneratedModuleOwnerLookup,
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
    const row=lookupOwner(generatedOwner,runtime);
    if(!row||row.templateElementId!==generatedOwner||row.generatedElementId!==runtime||
      row.elementType!=="moduleInstance"||!row.occurrencePath.length)return null;
    return {kind:"generated-module",owner:generatedOwner,runtimeOwner:runtime,prefix:row.occurrencePath};
  }
  return {kind:"root-or-static"};
};

export const generatedOrdinalRoster=(
  template:ElementId,rows:readonly ForGroupGeneratedRow[],
  elements:ReadonlyMap<ElementId,CadElement>,frame?:ReadonlyMap<ElementId,ElementId>
)=>{
  const scope=generatedOrdinalScope(template,(owner,runtime)=>{
    const matches=rows.filter(row=>row.templateElementId===owner&&row.generatedElementId===runtime&&row.elementType==="moduleInstance");
    return matches.length===1?matches[0]:undefined;
  },elements,frame);
  if(!scope)return null;
  const prefix=scope.kind==="generated-module"?scope.prefix:undefined;
  return {scope,rows:rows.filter(row=>row.templateElementId===template&&(!prefix||row.occurrencePath.length>=prefix.length&&
    prefix.every((step,i)=>row.occurrencePath[i]?.templateForGroupId===step.templateForGroupId&&row.occurrencePath[i]?.iterationIndex===step.iterationIndex)))};
};

type ParentLoopFrame = { runtimeLoop:ElementId; ordinal:number };
type LoopReceipt = { count:number; parentFrame?:ParentLoopFrame };
type LoopCardinality = {
  parent?:ElementId;
  invocations:Map<ElementId,LoopReceipt>;
  conflicted:boolean;
};

/** Each exact prepared loop invocation contributes its cardinality once.
 * Parent receipts prove how many child invocations are expected; an absent
 * child is unknown, not empty. Never multiply a dynamic child's count by the
 * parent's cardinality, or use the visible row count as completion proof. */
export class ScopedGeneratedExpectedCounts {
  private readonly scopes=new Map<ElementId,{
    loops:Map<ElementId,LoopCardinality>;
    templateOwners:Map<ElementId,ElementId>;
  }>();

  record(scope:ElementId,templateLoop:ElementId,runtimeLoop:ElementId,parent:ElementId|undefined,
    count:number,ownedTemplates:readonly ElementId[],parentFrame?:ParentLoopFrame):void {
    const state=this.scopes.get(scope)??{loops:new Map(),templateOwners:new Map()};
    this.scopes.set(scope,state);
    const loop=state.loops.get(templateLoop)??{parent,invocations:new Map(),conflicted:false};
    state.loops.set(templateLoop,loop);
    const prior=loop.invocations.get(runtimeLoop);
    if(loop.parent!==parent||(parent===undefined)!==(parentFrame===undefined)||
      (prior!==undefined&&(prior.count!==count||prior.parentFrame?.runtimeLoop!==parentFrame?.runtimeLoop||
        prior.parentFrame?.ordinal!==parentFrame?.ordinal)))loop.conflicted=true;
    loop.invocations.set(runtimeLoop,{count,parentFrame});
    for(const id of ownedTemplates)state.templateOwners.set(id,templateLoop);
  }

  expected(scope:ElementId,template:ElementId):number|undefined {
    const state=this.scopes.get(scope);
    const owner=state?.templateOwners.get(template);
    if(!state||owner===undefined)return undefined;
    const seen=new Set<ElementId>();
    const total=(id:ElementId):number|undefined=>{
      if(seen.has(id))return undefined;
      seen.add(id);
      const loop=state.loops.get(id);
      if(!loop||loop.conflicted)return undefined;
      const expectedInvocations=loop.parent===undefined?1:total(loop.parent);
      if(expectedInvocations===undefined||loop.invocations.size!==expectedInvocations)return undefined;
      let result=0;
      const covered=new Map<ElementId,Set<number>>();
      for(const receipt of loop.invocations.values()){
        if(loop.parent!==undefined){
          const frame=receipt.parentFrame;
          const parentReceipt=frame&&state.loops.get(loop.parent)?.invocations.get(frame.runtimeLoop);
          if(!frame||!parentReceipt||frame.ordinal<0||frame.ordinal>=parentReceipt.count)return undefined;
          const ordinals=covered.get(frame.runtimeLoop)??new Set<number>();
          if(ordinals.has(frame.ordinal))return undefined;
          ordinals.add(frame.ordinal);
          covered.set(frame.runtimeLoop,ordinals);
        }
        result+=receipt.count;
      }
      return result;
    };
    return total(owner);
  }
}

/** Missing scoped evidence must not fall back to a global or partial count. */
export const hasUniqueGeneratedOrdinal=(
  roster:NonNullable<ReturnType<typeof generatedOrdinalRoster>>,template:ElementId,
  globalCounts?:ReadonlyMap<ElementId,number>,
  scopedCounts?:ScopedGeneratedExpectedCounts
):boolean=>{
  const count=roster.scope.kind==="generated-module"
    ?scopedCounts?.expected(roster.scope.runtimeOwner,template)
    :globalCounts?.get(template)??roster.rows.length;
  return count===1&&roster.rows.length===1;
};
