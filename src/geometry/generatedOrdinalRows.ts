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
  elements:ReadonlyMap<ElementId,CadElement>,frame?:ReadonlyMap<ElementId,ElementId>,
  observeRow?:(row:ForGroupGeneratedRow,ordinal:number|undefined)=>boolean
)=>{
  const scope=generatedOrdinalScope(template,(owner,runtime)=>{
    const matches=rows.filter(row=>row.templateElementId===owner&&row.generatedElementId===runtime&&row.elementType==="moduleInstance");
    return matches.length===1?matches[0]:undefined;
  },elements,frame);
  if(!scope)return null;
  const prefix=scope.kind==="generated-module"?scope.prefix:undefined;
  const matches=(row:ForGroupGeneratedRow)=>row.templateElementId===template&&(!prefix||row.occurrencePath.length>=prefix.length&&
    prefix.every((step,i)=>row.occurrencePath[i]?.templateForGroupId===step.templateForGroupId&&row.occurrencePath[i]?.iterationIndex===step.iterationIndex));
  if(!observeRow)return {scope,rows:rows.filter(matches)};
  // Optional selected inspection observes the same roster pass, never a
  // second scan or a different generated index lookup.
  const selected:ForGroupGeneratedRow[]=[];
  for(const row of rows){
    const include=matches(row);
    if(!observeRow(row,include?selected.length:undefined))return null;
    if(include)selected.push(row);
  }
  return {scope,rows:selected};
};

type ParentLoopFrame = { runtimeLoop:ElementId; ordinal:number };
type LoopReceipt = { count:number | "failed"; parentFrame?:ParentLoopFrame };
export type ScopedCountReceipt = {kind:"pending"} | {kind:"failed"} | {kind:"complete"; count:number};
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
    count:number | "failed",ownedTemplates:readonly ElementId[],parentFrame?:ParentLoopFrame):void {
    const state=this.scopes.get(scope)??{loops:new Map(),templateOwners:new Map()};
    this.scopes.set(scope,state);
    const loop=state.loops.get(templateLoop)??{parent,invocations:new Map(),conflicted:false};
    state.loops.set(templateLoop,loop);
    const prior=loop.invocations.get(runtimeLoop);
    if(loop.parent!==parent||(parent===undefined)!==(parentFrame===undefined)||
      (prior!==undefined&&(prior.count!==count||prior.parentFrame?.runtimeLoop!==parentFrame?.runtimeLoop||
        prior.parentFrame?.ordinal!==parentFrame?.ordinal)))loop.conflicted=true;
    loop.invocations.set(runtimeLoop,{count,parentFrame});
    for(const id of ownedTemplates){
      const owner=state.templateOwners.get(id);
      if(owner!==undefined&&owner!==templateLoop){
        loop.conflicted=true;
        const previous=state.loops.get(owner);
        if(previous)previous.conflicted=true;
      }else state.templateOwners.set(id,templateLoop);
    }
  }

  hasOwner(scope:ElementId,template:ElementId):boolean{return this.scopes.get(scope)?.templateOwners.has(template)===true;}

  receipt(scope:ElementId,template:ElementId):ScopedCountReceipt {
    const state=this.scopes.get(scope);
    const owner=state?.templateOwners.get(template);
    if(!state||owner===undefined)return {kind:"pending"};
    const seen=new Set<ElementId>();
    const total=(id:ElementId):ScopedCountReceipt=>{
      if(seen.has(id))return {kind:"failed"};
      seen.add(id);
      const loop=state.loops.get(id);
      if(!loop)return {kind:"pending"};
      if(loop.conflicted)return {kind:"failed"};
      const parent=loop.parent===undefined?{kind:"complete",count:1} as const:total(loop.parent);
      if(parent.kind!=="complete")return parent;
      if(loop.invocations.size>parent.count)return {kind:"failed"};
      let result=0;
      const covered=new Map<ElementId,Set<number>>();
      for(const receipt of loop.invocations.values()){
        if(loop.parent!==undefined){
          const frame=receipt.parentFrame;
          const parentReceipt=frame&&state.loops.get(loop.parent)?.invocations.get(frame.runtimeLoop);
          if(!frame||!parentReceipt||!Number.isSafeInteger(frame.ordinal)||frame.ordinal<0||parentReceipt.count==="failed"||frame.ordinal>=parentReceipt.count)return {kind:"failed"};
          const ordinals=covered.get(frame.runtimeLoop)??new Set<number>();
          if(ordinals.has(frame.ordinal))return {kind:"failed"};
          ordinals.add(frame.ordinal);
          covered.set(frame.runtimeLoop,ordinals);
        }
        if(receipt.count==="failed")return {kind:"failed"};
        result+=receipt.count;
        if(!Number.isSafeInteger(receipt.count)||receipt.count<0||!Number.isSafeInteger(result))return {kind:"failed"};
      }
      return loop.invocations.size===parent.count?{kind:"complete",count:result}:{kind:"pending"};
    };
    return total(owner);
  }

  expected(scope:ElementId,template:ElementId):number|undefined {
    const receipt=this.receipt(scope,template);
    return receipt.kind==="complete"?receipt.count:undefined;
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

/** A pending read retains the actual earlier occurrence, not a guessed
 * ordinal. Its consumer's original scheduling frame owns the continuation. */
export type ScopedOrdinalWait = { scope:ElementId; template:ElementId; producer:ElementId };
export const pendingScopedOrdinal=(
  roster:NonNullable<ReturnType<typeof generatedOrdinalRoster>>, template:ElementId,
  counts:ScopedGeneratedExpectedCounts, hasProducer:(id:ElementId)=>boolean
):ScopedOrdinalWait|undefined=>{
  if(roster.scope.kind!=="generated-module"||roster.rows.length!==1||
    !counts.hasOwner(roster.scope.runtimeOwner,template)||counts.receipt(roster.scope.runtimeOwner,template).kind!=="pending")return undefined;
  const producer=roster.rows[0]!.generatedElementId;
  if(!hasProducer(producer))return undefined;
  return {scope:roster.scope.runtimeOwner,template,producer};
};

type RetainedEvent={wait:ScopedOrdinalWait;waits?:readonly ScopedOrdinalWait[];dependencies?:readonly string[];run:(receipt:ScopedCountReceipt,quiescent?:boolean)=>void};
/** Admission and retirement are scheduler-owned, keyed by exact consumer.
 * Only actual count/dependency receipts wake a pending event; quiescence fails the rest. */
export class RetainedScopedOrdinalEvents {
  private readonly events=new Map<string,RetainedEvent>();
  private readonly byScope=new Map<ElementId,Set<string>>();
  private readonly dependents=new Map<string,Set<string>>();
  hasPending():boolean{return this.events.size>0;}
  event(consumer:string):RetainedEvent|undefined{return this.events.get(consumer);}
  retain(consumer:string,event:RetainedEvent):void{
    if(this.events.has(consumer))throw Error("Duplicate retained generated consumer");
    this.events.set(consumer,event);
    for(const wait of event.waits??[event.wait]){
      const list=this.byScope.get(wait.scope)??new Set<string>();list.add(consumer);this.byScope.set(wait.scope,list);
    }
    for(const dependency of event.dependencies??[]){
      const list=this.dependents.get(dependency)??new Set<string>();list.add(consumer);this.dependents.set(dependency,list);
    }
  }
  settle(scope:ElementId,counts:ScopedGeneratedExpectedCounts):void{
    const ready=[...(this.byScope.get(scope)??[])];
    for(let cursor=0;cursor<ready.length;cursor++){
      const key=ready[cursor]!,event=this.events.get(key);
      if(!event||(event.dependencies??[]).some(id=>this.events.has(id)))continue;
      const waits=event.waits??[event.wait],receipts=waits.map(wait=>counts.receipt(wait.scope,wait.template));
      if(receipts.some(receipt=>receipt.kind==="pending"))continue;
      this.events.delete(key);
      for(const wait of waits)this.byScope.get(wait.scope)?.delete(key);
      for(const dependency of event.dependencies??[])this.dependents.get(dependency)?.delete(key);
      event.run(receipts.find(receipt=>receipt.kind==="failed"||receipt.kind==="complete"&&receipt.count!==1)??{kind:"complete",count:1});
      ready.push(...(this.dependents.get(key)??[]));this.dependents.delete(key);
    }
  }
  failRemaining():void{
    const events=[...this.events.values()];
    this.events.clear();this.byScope.clear();this.dependents.clear();
    for(const event of events)event.run({kind:"failed"},true);
  }
}
