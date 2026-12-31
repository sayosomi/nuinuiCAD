import type { SourceInvocation, SourceUse } from '@nuinuicad/sdk/development'
import type { SourceSites } from './source-sites.ts'

// One invocation has exactly two consumed roles, even if an operand is not
// source-traceable. Both operands must be recorded under the near anchor.
export function completeSplitUseRosters(sites:SourceSites,uses:readonly SourceUse[]):boolean{
  const ids=new Set(sites.calls.filter(c=>c.operation==='split').map(c=>c.id))
  const lanes=new Map<string,Map<number,string>>()
  const groups=new Map<string,{kind:SourceInvocation['pathKind'];roles:Set<string>}>()
  for(const {target,role,pathKinds} of uses){
    if(!ids.has(target.site))continue
    if(target.projection!=='near'||target.pathKind===undefined||role!=='source'&&role!=='at'
      ||(role==='source'?(!pathKinds||pathKinds.input!==target.pathKind||pathKinds.result!==target.pathKind):pathKinds!==undefined))return false
    const key=JSON.stringify([target.site,target.instance,target.ordinal,target.frames])
    const group=groups.get(key)??{kind:target.pathKind,roles:new Set<string>()}
    if(group.kind!==target.pathKind||group.roles.has(role))return false
    group.roles.add(role);groups.set(key,group)
    const lane=JSON.stringify([target.site,target.instance]),ordinals=lanes.get(lane)??new Map<number,string>()
    const prior=ordinals.get(target.ordinal)
    if(prior!==undefined&&prior!==key)return false
    ordinals.set(target.ordinal,key);lanes.set(lane,ordinals)
  }
  return [...groups.values()].every(group=>group.roles.size===2)
    &&[...lanes.values()].every(ordinals=>Math.max(...ordinals.keys())===ordinals.size-1)
}
