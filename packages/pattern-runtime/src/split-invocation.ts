import { endpointProjection, isResultProjection } from './source-operation.ts'
import type { SourceInvocation, SourceUse, SourceInspection, SourceOutput, BindingReference } from '@nuinuicad/sdk/development'
import type { SourceSites } from './source-sites.ts'

// One invocation has exactly two consumed roles, even if an operand is not
// source-traceable. Both operands must be recorded under the near anchor.
export function completeSplitUseRosters(sites:SourceSites,uses:readonly SourceUse[]):boolean{
  const ids=new Set(sites.calls.filter(c=>c.operation==='split').map(c=>c.id))
  const lanes=new Map<string,Map<number,string>>()
  const groups=new Map<string,{kind:SourceInvocation['pathKind'];id:number;roles:Set<string>}>()
  for(const {target,role,pathKinds} of uses){
    if(!ids.has(target.site))continue
    if(target.projection!=='near'||target.pathKind===undefined||!Number.isSafeInteger(target.splitId)||target.splitId!<0||role!=='source'&&role!=='at'
      ||(role==='source'?(!pathKinds||pathKinds.input!==target.pathKind||pathKinds.result!==target.pathKind):pathKinds!==undefined))return false
    const key=JSON.stringify([target.site,target.instance,target.ordinal,target.frames])
    const group=groups.get(key)??{kind:target.pathKind,id:target.splitId!,roles:new Set<string>()}
    if(group.kind!==target.pathKind||group.id!==target.splitId||group.roles.has(role))return false
    group.roles.add(role);groups.set(key,group)
    const lane=JSON.stringify([target.site,target.instance]),ordinals=lanes.get(lane)??new Map<number,string>()
    const prior=ordinals.get(target.ordinal)
    if(prior!==undefined&&prior!==key)return false
    ordinals.set(target.ordinal,key);lanes.set(lane,ordinals)
  }
  return [...groups.values()].every(group=>group.roles.size===2)
    &&[...lanes.values()].every(ordinals=>Math.max(...ordinals.keys())===ordinals.size-1)
}

// The SDK allocated these IDs for actual objects, distinct even at the
// common cut location. Result/endpoint proof is not a coordinate heuristic.
export function matchesSplitObject(o:SourceInvocation,result:SourceInspection|undefined):boolean{
  const endpoint=endpointProjection(o.projection)
  if(!result||result.target.pathKind!==o.pathKind||o.splitId===undefined)return false
  return endpoint==='start'?result.splitEndpoints?.start===o.splitId:endpoint==='end'?result.splitEndpoints?.end===o.splitId:
    isResultProjection(o.projection)&&result.target.splitId===o.splitId
}

// A direct const initialized by the actual split function has exactly six
// frozen result members. Do not copy an equal-coordinate sibling member
// from a corrupted binding receipt. Other alias shapes retain their
// existing lexical / proposal proof path.
export function directSplitBindingValidator(sites:SourceSites,uses?:readonly SourceUse[],requireCensus=false):(output:SourceOutput,binding:BindingReference)=>boolean{
  const key=(file:string,start:number,end:number)=>JSON.stringify([file,start,end])
  const calls=new Map(sites.calls.filter(c=>c.operation==='split').map(c=>[key(c.file,c.call.start,c.call.end),c.id]))
  if(!calls.size)return ()=>true
  const direct=new Map((sites.bindings??[]).flatMap(b=>{
    const site=calls.get(key(b.file,b.initializer.start,b.initializer.end))
    return site===undefined?[]:[[b.id,site] as const]
  }))
  const census=new Map<string,{total:number;instances:Map<string,number>}>()
  const directSites=new Set(direct.values())
  for(const use of uses??[])if(directSites.has(use.target.site)&&use.role==='source'&&use.target.projection==='near'){
    const roster=census.get(use.target.site)??{total:0,instances:new Map<string,number>()}
    roster.total++;roster.instances.set(use.target.instance,(roster.instances.get(use.target.instance)??0)+1)
    census.set(use.target.site,roster)
  }
  return (output,binding)=>{
    const site=direct.get(binding.binding)
    if(site===undefined)return true
    const roster=census.get(site)
    if(roster?(roster.total!==binding.totalCount||roster.instances.get(binding.instance)!==binding.count):requireCensus)return false
    return output.site===site&&binding.instance===output.instance&&binding.ordinal===output.ordinal
      &&binding.members.join('.')===output.projection&&binding.members.length===(endpointProjection(output.projection)?2:1)
      &&binding.frames.length===output.frames.length&&binding.frames.every((frame,i)=>{
        const other=output.frames[i]!
        return frame.site===other.site&&frame.instance===other.instance&&frame.definition===other.definition&&frame.ordinal===other.ordinal
      })
  }
}
