import type {DemandReceipt,SourceOccurrence} from '@nuinuicad/sdk/development'
import type {SelectivePlan} from './contracts.ts'
import type {nativeSequence} from './demand-native.ts'
import {validTarget} from './source-inspection.ts'
import {sameReferenceOccurrence,sameSourceFrame} from './source-occurrence.ts'
import {sourcePathKind,sourceReferenceKind,validResultKind} from './source-operation.ts'

type Call=SelectivePlan['calls'][number]
type Work=DemandReceipt['work'][number]

// Validate the aggregate invocation against the same closed producer, native
// and frame ledgers as ordinary leaf operations. An aggregate result's
// member ordinal is not its array index and projected Points do no extra
// native work. This returns only selective evidence, never edit authority.
export function validateAggregateDemandRow({row,call,calls,frames,parents,inputs,next,invocationCount,kind,validOccurrence,pathKey,priorCenter,sequence}:{
  row:Work;call:Call|undefined;calls:ReadonlyMap<string,Call>;
  frames:ReadonlyMap<string,DemandReceipt['frames'][number]>;parents:ReadonlyMap<string,string>;
  inputs:DemandReceipt['inputs'];next:number;invocationCount:number|undefined;
  kind:(input:SourceOccurrence)=>'point'|'path'|undefined;
  validOccurrence:(input:SourceOccurrence)=>boolean;
  pathKey:(input:SourceOccurrence)=>string;priorCenter:(instance:string,site:string)=>SourceOccurrence|undefined;sequence:ReturnType<typeof nativeSequence>
}){
  const options=call?.aggregateOptions,operation=call?.operation,aggregatePlan=call?.aggregateSource,aggregate=row.aggregate
  const {site,instance,origin,native}=row
  const centers=new Map<string,SourceOccurrence>()
  if(!call||!aggregatePlan||!aggregate||!Array.isArray(options)||!options.every(item=>Array.isArray(item)&&item.length===2&&item[1]==='point')||!operation||operation!=="transform"&&operation!=="mirrorMove"||row.members!==undefined||row.authoredTransform!==undefined||
    Object.keys(aggregate).length!==3||!Array.isArray(aggregatePlan)||!aggregatePlan.length||aggregatePlan.length>256||!Array.isArray(aggregate.leaves)||aggregate.leaves.length!==aggregatePlan.length||
    !Array.isArray(aggregate.members)||!aggregate.members.length||aggregate.members.length>aggregate.leaves.length||!Array.isArray(aggregate.options)||aggregate.options.length!==options.length||
    !Array.isArray(native)||!native.length||!Array.isArray(row.operands)||row.operands.length!==row.inputCount)return undefined
  const optionRoles=options.map(([role,kind])=>kind==='point'?role:'invalid')
  if(call.transformRoles!==undefined||!(operation==='mirrorMove'?JSON.stringify(optionRoles)==='["axisPoint1","axisPoint2"]':
    JSON.stringify(optionRoles)==='["from"]'||JSON.stringify(optionRoles)==='["from","to"]'))return undefined
  function currentOutput(output:unknown){
    if(!validTarget(output)||!validResultKind(operation!,output)||output.site!==site||output.instance!==instance||output.ordinal!==0||output.member===undefined||output.splitId!==undefined)return undefined
    let parent='entry'
    for(const frame of output.frames){const observed=frames.get(frame.instance);if(!observed||!sameSourceFrame(frame,observed)||parents.get(frame.instance)!==parent)return undefined;parent=frame.instance}
    return parent===instance
  }
  const selected=new Map<string,{source:SourceOccurrence;output:SourceOccurrence}>(),owned=new Map<string,SourceOccurrence>()
  const keyOf=(o:SourceOccurrence)=>JSON.stringify([o.instance,o.site,o.ordinal,o.projection,o.member,o.splitId])
  // A direct arc or retained reverse can share its original center Point.
  // The prior validated constructor ledger, not coordinates or a synthetic
  // arc-site projection, owns that reference, including a prior collection
  // or pair member. Other direct leaves cannot acquire these member IDs.
  function matchesProducer(input:SourceOccurrence,expected:NonNullable<Call['aggregateSource']>[number]){
    if(expected.projection==='center'){
      const center=priorCenter(instance,expected.site)
      return !!center&&sameReferenceOccurrence(input,center)
    }
    return input.site===expected.site&&input.instance===instance&&input.projection===expected.projection&&input.member===undefined&&input.splitId===undefined
  }
  const leafPaths=new Set<string>()
  for(const [i,leaf] of aggregate.leaves.entries()){
    const expected=aggregatePlan[i]!
    if(!leaf||!expected||Object.keys(leaf).length!==3||!Array.isArray(leaf.path)||!leaf.path.length||leaf.path.length>32||!leaf.path.every((k:unknown)=>typeof k==='string')||JSON.stringify(leaf.path)!==JSON.stringify(expected.path)||
      !validOccurrence(leaf.source)||kind(leaf.source)!==expected.kind||!matchesProducer(leaf.source,expected)||
      !currentOutput(leaf.output)||sourceReferenceKind(operation,leaf.output)!==expected.kind)return undefined
    const path=JSON.stringify(leaf.path)
    if(leafPaths.has(path))return undefined
    leafPaths.add(path)
    const key=keyOf(leaf.source),outKey=keyOf(leaf.output),prior=selected.get(key),owner=owned.get(outKey)
    if(prior&&(!sameReferenceOccurrence(prior.source,leaf.source)||!sameReferenceOccurrence(prior.output,leaf.output))||owner&&!sameReferenceOccurrence(owner,leaf.source))return undefined
    selected.set(key,{source:leaf.source,output:leaf.output});owned.set(outKey,leaf.source)
  }
  const projections=new Set<string>()
  for(const row of selected.values()){
    if(kind(row.source)!=='path')continue
    for(const role of ['start','end','center'] as const){
      const source=role==='center'?priorCenter(row.source.instance,row.source.site):{...row.source,projection:role}
      if(!source)continue
      const projected=selected.get(keyOf(source))
      if(!projected)continue
      if(!sameReferenceOccurrence(source,projected.source)||projections.has(keyOf(source))||!sameReferenceOccurrence({...row.output,projection:role},projected.output))return undefined
      projections.add(keyOf(source))
    }
  }
  const members=[...selected.entries()].filter(([key])=>!projections.has(key)).map(([,member])=>member)
  if(members.length!==aggregate.members.length||!members.length||!currentOutput(origin)||!sameReferenceOccurrence(origin,members[0]!.output))return undefined
  let index=0
  function consume(role:string,input:SourceOccurrence,target:SourceOccurrence){
    const use=inputs[next++]
    if(!use||use.role!==role||!validTarget(use.target,true)||!sameReferenceOccurrence(use.target,target)||!use.input||!validOccurrence(use.input)||!sameReferenceOccurrence(use.input,input)||
      use.invocationCount!==invocationCount||use.emptyOrdinals!==undefined||use.cornerArguments!==undefined||use.numeric!==undefined||
      row.operands[index++]!==JSON.stringify([role,input.instance,input.site,input.projection,input.splitId,undefined]))return undefined
    if(kind(input)==='path'){
      const inputKind=input.pathKind??sourcePathKind(calls.get(input.site)!.operation)
      return !!inputKind&&target.pathKind===inputKind&&!!use.pathKinds&&Object.keys(use.pathKinds).length===2&&use.pathKinds.input===inputKind&&use.pathKinds.result===inputKind
    }
    return use.pathKinds===undefined&&kind(input)==='point'
  }
  for(const [i,member] of members.entries()){
    const actual=aggregate.members[i]!
    if(!actual||Object.keys(actual).length!==2||!validOccurrence(actual.source)||!currentOutput(actual.output)||!sameReferenceOccurrence(actual.source,member.source)||!sameReferenceOccurrence(actual.output,member.output)||member.output.member!==i||member.output.projection!=='result'||!consume('source',member.source,member.output))return undefined
    if(i===0)for(const [j,[role,expected]] of options.entries()){
      const input=aggregate.options[j]!,producerSite=call.transformLocalSources?.[role]
      if(!validOccurrence(input)||kind(input)!==expected||producerSite&&(input.site!==producerSite||input.instance!==instance||input.projection!=='result')||!consume(role,input,member.output))return undefined
    }
    if(member.output.pathKind==='arc')centers.set(pathKey(member.output),{...member.output,projection:'center'})
  }
  if(index!==row.inputCount||!sequence.checkTransforms(operation,members.map(({source,output})=>({key:()=>pathKey(output),kind:output.pathKind,...(kind(source)==='path'?{input:pathKey(source)}:{})})),native))return undefined
  return {next,extra:members.length-1,centers}
}
