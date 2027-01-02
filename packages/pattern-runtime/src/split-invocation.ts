import {localNamedBindingValidator} from './source-record-shape.ts'
import { sameReferenceOccurrence } from './source-occurrence.ts'
import { isEndpointOperation, sourceMatchesPathKind, sourceReferenceKind, endpointProjection, isResultProjection } from './source-operation.ts'
import type { SourceInvocation, SourceUse, SourceInspection, SourceOutput, BindingInspection, BindingReference } from '@nuinuicad/sdk/development'
import type { SourceSites } from './source-sites.ts'

// Only the first corner use carries the independently captured options.
function validCornerArguments(value:SourceUse['cornerArguments']):boolean{
  return !!value&&typeof value==='object'&&Object.keys(value).length===4
    &&(value.endpoint1==='start'||value.endpoint1==='end')&&(value.endpoint2==='start'||value.endpoint2==='end')
    &&Number.isFinite(value.radius)&&value.radius>0&&Number.isSafeInteger(value.intersectionIndex)&&value.intersectionIndex>=0
}

// Split shares one anchor. Edge and corner have independently typed path roles.
export function completeConstructionUseRosters(sites:{calls:readonly Pick<SourceSites['calls'][number],'id'|'operation'>[]},uses:readonly SourceUse[]):boolean{
  const calls=new Map(sites.calls.map(c=>[c.id,c.operation]))
  const totals=new Map<string,number>()
  const lanes=new Map<string,Map<number,string>>()
  const groups=new Map<string,Map<string,SourceUse>>()
  for(const use of uses){
    const {target,role,pathKinds,input}=use
    const op=calls.get(target.site)
    if(op==='corner'&&role==='line1'?!validCornerArguments(use.cornerArguments):use.cornerArguments!==undefined)return false
    if(!op||op!=='split'&&!isEndpointOperation(op))continue
    if(isEndpointOperation(op)){
      if(!Number.isSafeInteger(use.invocationCount)||use.invocationCount!<1)return false
      totals.set(target.site,(totals.get(target.site)??0)+1)
    }
    const twoPaths=op==='edge'||op==='corner'
    const second=twoPaths?'line2':op==='split'?'at':'target'
    const first=twoPaths?'line1':'source'
    const path=role===first||twoPaths
    const projection=twoPaths?(role===first?'first':'second'):op==='split'?'near':'result'
    if(role!==first&&role!==second||target.projection!==projection||!sourceMatchesPathKind(op,target.pathKind)
      ||!Number.isSafeInteger(target.ordinal)||target.ordinal<0
      ||(op==='extendTrim'?target.splitId!==undefined:!Number.isSafeInteger(target.splitId)||target.splitId!<0)
      ||(path?!pathKinds||Object.keys(pathKinds).length!==2||pathKinds.result!==target.pathKind:pathKinds!==undefined))return false
    if(pathKinds){
      if(op==='corner'){
        if(!sourceMatchesPathKind('reverse',pathKinds.input)||target.pathKind!==(pathKinds.input==='segment'?'segment':'offsetLine'))return false
      }else if(pathKinds.input!==target.pathKind)return false
    }
    if(input){
      const producer=calls.get(input.site)??''
      if(sourceReferenceKind(producer,input)!==(path?'path':'point')||path&&(!sourceMatchesPathKind(producer,pathKinds?.input)||input.pathKind!==undefined&&input.pathKind!==pathKinds?.input))return false
    }
    const key=JSON.stringify([target.site,target.instance,target.ordinal,target.frames])
    const group=groups.get(key)??new Map<string,SourceUse>()
    if(group.has(role))return false
    const other=group.values().next().value
    if(other){
      if(op==='corner'&&target.splitId!==other.target.splitId!+(role==='line1'?-3:3))return false
      if(twoPaths){
        if(other.target.splitId===target.splitId||input&&other.input&&sameReferenceOccurrence(input,other.input))return false
      }else if(other.target.pathKind!==target.pathKind||other.target.splitId!==target.splitId)return false
    }
    group.set(role,use);groups.set(key,group)
    const lane=JSON.stringify([target.site,target.instance]),ordinals=lanes.get(lane)??new Map<number,string>()
    const prior=ordinals.get(target.ordinal)
    if(prior!==undefined&&prior!==key)return false
    ordinals.set(target.ordinal,key);lanes.set(lane,ordinals)
  }
  return uses.every(u=>!totals.has(u.target.site)||totals.get(u.target.site)===2*u.invocationCount!)
    &&[...groups.values()].every(group=>group.size===2)
    &&[...lanes.values()].every(ordinals=>Math.max(...ordinals.keys())===ordinals.size-1)
}

// The SDK allocated these IDs for actual objects, distinct even at the
// common cut location. Result/endpoint proof is not a coordinate heuristic.
export function matchesPairObject(o:SourceInvocation,result:SourceInspection|undefined):boolean{
  const endpoint=endpointProjection(o.projection)
  if(!result||result.target.pathKind!==o.pathKind||o.splitId===undefined)return false
  if(endpoint==='center')return result.splitEndpoints?.center===o.splitId
  return endpoint==='start'?result.splitEndpoints?.start===o.splitId:endpoint==='end'?result.splitEndpoints?.end===o.splitId:
    isResultProjection(o.projection)&&result.target.splitId===o.splitId
}

// A direct const initialized by the actual pair function has known
// frozen result members. Do not copy an equal-coordinate sibling member
// from a corrupted binding receipt. Other alias shapes retain their
// existing lexical / proposal proof path.
export function directConstructionBindingValidator(sites:SourceSites,uses?:readonly SourceUse[],requireCensus=false):(output:SourceOutput,binding:BindingReference)=>boolean{
  const key=(file:string,start:number,end:number)=>JSON.stringify([file,start,end])
  const calls=new Map(sites.calls.filter(c=>c.operation==='split'||isEndpointOperation(c.operation)).map(c=>[key(c.file,c.call.start,c.call.end),c.id]))
  const namedMatches=localNamedBindingValidator(sites)
  if(!calls.size)return namedMatches
  const direct=new Map((sites.bindings??[]).flatMap(b=>{
    const site=calls.get(key(b.file,b.initializer.start,b.initializer.end))
    return site===undefined?[]:[[b.id,site] as const]
  }))
  const census=new Map<string,{total:number;instances:Map<string,number>}>()
  const directSites=new Set(direct.values())
  const complete=!requireCensus||!!uses&&completeConstructionUseRosters(sites,uses)
  for(const use of uses??[])if(directSites.has(use.target.site)&&(use.role==='source'&&(use.target.projection==='near'||use.target.projection==='result')||use.role==='line1'&&use.target.projection==='first')){
    const roster=census.get(use.target.site)??{total:0,instances:new Map<string,number>()}
    roster.total++;roster.instances.set(use.target.instance,(roster.instances.get(use.target.instance)??0)+1)
    census.set(use.target.site,roster)
  }
  return (output,binding)=>{
    if(!namedMatches(output,binding))return false
    const site=direct.get(binding.binding)
    if(site===undefined)return true
    if(!complete)return false
    const roster=census.get(site)
    if(roster?(roster.total!==binding.totalCount||roster.instances.get(binding.instance)!==binding.count):requireCensus)return false
    if(binding.members.some(m=>!m||m.includes('.')))return false
    return output.site===site&&binding.instance===output.instance&&binding.ordinal===output.ordinal
      &&(binding.members.join('.')||'result')===output.projection
      &&binding.members.length===(output.projection==='result'?0:output.projection.includes('.')?2:1)
      &&binding.frames.length===output.frames.length&&binding.frames.every((frame,i)=>{
        const other=output.frames[i]!
        return frame.site===other.site&&frame.instance===other.instance&&frame.definition===other.definition&&frame.ordinal===other.ordinal
      })
  }
}

// The inspection of a direct alias is independent of the JSON traversal.
// Join by binding execution and actual object ID, including every rendered
// alias of a path's endpoints. Coordinates cannot identify a tangent owner.
export function matchingCornerBindings(sites:SourceSites,operations:ReadonlyMap<string,string>,outputs:readonly SourceOutput[],bindings:readonly BindingInspection[]):boolean{
  const direct=new Set(sites.bindings?.filter(b=>b.directReference).map(b=>b.id))
  const key=(b:BindingInspection|BindingReference)=>JSON.stringify([b.binding,b.instance,b.ordinal,b.frames])
  const origins=new Map<string,BindingInspection>()
  const expected=new Map<number,number>()
  const totals=new Map<string,number>(),counts=new Map<string,number>()
  for(const row of bindings){
    if(!direct.has(row.binding))continue
    const lane=JSON.stringify([row.binding,row.instance])
    totals.set(row.binding,(totals.get(row.binding)??0)+1)
    counts.set(lane,(counts.get(lane)??0)+1)
    if(!row.geometry||operations.get(row.geometry.site)!=='corner')continue
    const id=row.geometry.splitId!
    origins.set(key(row),row)
    expected.set(id,(expected.get(id)??0)+1)
  }
  for(const output of outputs){
    const corner=operations.get(output.site)==='corner'
    const seen=new Set<string>()
    let directCount=0
    for(const receipt of output.bindings??[]){
      if(!direct.has(receipt.binding))continue
      const execution=key(receipt),origin=origins.get(execution)?.geometry
      if(!corner&&!origin)continue
      if(!corner||!origin||seen.has(execution)||receipt.totalCount!==totals.get(receipt.binding)||
        receipt.count!==counts.get(JSON.stringify([receipt.binding,receipt.instance])))return false
      seen.add(execution)
      if(!receipt.members.length){
        if(origin.splitId!==output.splitId)return false
        directCount++
      }else if(receipt.members.length!==1||origin.site!==output.site||origin.instance!==output.instance||
        origin.ordinal!==output.ordinal||origin.projection+'.'+receipt.members[0]!==output.projection)return false
    }
    if(corner&&directCount!==(expected.get(output.splitId!)??0))return false
  }
  return true
}
