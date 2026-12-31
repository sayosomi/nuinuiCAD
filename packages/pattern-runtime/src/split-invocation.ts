import { isEndpointOperation, sourceMatchesPathKind, sourceReferenceKind, endpointProjection, isResultProjection } from './source-operation.ts'
import type { SourceInvocation, SourceUse, SourceInspection, SourceOutput, BindingReference } from '@nuinuicad/sdk/development'
import type { SourceSites } from './source-sites.ts'

// Split shares one anchor. Edge has one independently typed path per role.
export function completeConstructionUseRosters(sites:SourceSites,uses:readonly SourceUse[]):boolean{
  const calls=new Map(sites.calls.map(c=>[c.id,c.operation]))
  const totals=new Map<string,number>()
  const lanes=new Map<string,Map<number,string>>()
  const groups=new Map<string,Map<string,SourceUse>>()
  for(const use of uses){
    const {target,role,pathKinds,input}=use
    const op=calls.get(target.site)
    if(!op||op!=='split'&&!isEndpointOperation(op))continue
    if(isEndpointOperation(op)){
      if(!Number.isSafeInteger(use.invocationCount)||use.invocationCount!<1)return false
      totals.set(target.site,(totals.get(target.site)??0)+1)
    }
    const second=op==='edge'?'line2':op==='split'?'at':'target'
    const first=op==='edge'?'line1':'source'
    const path=role===first||op==='edge'
    const projection=op==='edge'?(role===first?'first':'second'):op==='split'?'near':'result'
    if(role!==first&&role!==second||target.projection!==projection||!sourceMatchesPathKind(op,target.pathKind)
      ||!Number.isSafeInteger(target.ordinal)||target.ordinal<0
      ||(op==='extendTrim'?target.splitId!==undefined:!Number.isSafeInteger(target.splitId)||target.splitId!<0)
      ||(path?!pathKinds||Object.keys(pathKinds).length!==2||pathKinds.input!==target.pathKind||pathKinds.result!==target.pathKind:pathKinds!==undefined))return false
    if(input){
      const producer=calls.get(input.site)??''
      if(sourceReferenceKind(producer,input.projection)!==(path?'path':'point')||path&&(!sourceMatchesPathKind(producer,target.pathKind)||input.pathKind!==undefined&&input.pathKind!==target.pathKind))return false
    }
    const key=JSON.stringify([target.site,target.instance,target.ordinal,target.frames])
    const group=groups.get(key)??new Map<string,SourceUse>()
    if(group.has(role))return false
    const other=group.values().next().value
    if(other){
      if(op==='edge'){
        if(other.target.splitId===target.splitId||input&&other.input&&input.site===other.input.site&&input.instance===other.input.instance&&input.ordinal===other.input.ordinal&&input.projection===other.input.projection)return false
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
  if(!calls.size)return ()=>true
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
