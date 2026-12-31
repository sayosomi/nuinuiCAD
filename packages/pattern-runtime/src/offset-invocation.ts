import type { SourceInvocation, SourceOccurrence, SourceUse, SourceInspection, SourceOutput, BindingInspection } from '@nuinuicad/sdk/development'
import type { SourceSites } from './source-sites.ts'
import { resultReceiptKey, sameSummary, projectedSummary } from './scalar-invocation.ts'
import { isResultProjection, isSplitProjection, sourceReferenceKind } from './source-operation.ts'
import { matchesSplitObject } from './split-invocation.ts'

const fixedRoles=['distance','side','closed','suppressTrimWarnings','result'] as const
export function offsetSourceIndex(role:string):number|undefined{
  const match=/^sources\[(0|[1-9]\d*)\]$/.exec(role)
  if(!match)return undefined
  const index=Number(match[1])
  return Number.isSafeInteger(index)&&index>=0&&index<10000?index:undefined
}

export function completeOffsetRosters(sites:SourceSites,items:readonly {target:SourceInvocation;role:string}[],inspection:boolean):boolean{
  const calls=new Map(sites.calls.filter(call=>call.operation==='offsetLine').map(c=>[c.id,c]))
  const groups=new Map<string,{indices:Set<number>;fixed:Set<string>;authoredCount:number}>()
  const lanes=new Map<string,Map<number,string>>()
  for(const {target,role} of items){
    const call=calls.get(target.site)
    if(!call)continue
    if(target.projection!=='result'||target.pathKind!==undefined||!Number.isSafeInteger(target.ordinal)||target.ordinal<0)return false
    const key=resultReceiptKey(target)
    const group=groups.get(key)??{indices:new Set<number>(),fixed:new Set<string>(),authoredCount:call.arguments.filter(a=>offsetSourceIndex(a.role)!==undefined).length}
    const index=offsetSourceIndex(role)
    if(index!==undefined){
      if(group.indices.has(index))return false
      group.indices.add(index)
    }else{
      if(!inspection||!fixedRoles.some(r=>r===role)||group.fixed.has(role))return false
      group.fixed.add(role)
    }
    groups.set(key,group)
    const lane=JSON.stringify([target.site,target.instance]),ordinals=lanes.get(lane)??new Map<number,string>()
    const prior=ordinals.get(target.ordinal)
    if(prior!==undefined&&prior!==key)return false
    ordinals.set(target.ordinal,key);lanes.set(lane,ordinals)
  }
  return [...groups.values()].every(g=>g.indices.size>0&&Math.max(...g.indices)===g.indices.size-1
    &&(!g.authoredCount||g.authoredCount===g.indices.size)&&g.fixed.size===(inspection?fixedRoles.length:0))
    &&[...lanes.values()].every(ordinals=>Math.max(...ordinals.keys())===ordinals.size-1)
}

export function validOffsetUse(use:SourceUse,producer:string|undefined):boolean{
  return offsetSourceIndex(use.role)!==undefined&&use.target.projection==='result'&&use.pathKinds===undefined
    &&(!use.input||!!producer&&sourceReferenceKind(producer,use.input.projection)==='path')
}

export function validOffsetInspection(item:SourceInspection):boolean{
  if(offsetSourceIndex(item.role)!==undefined)return item.value.kind==='path'
  switch(item.role){
    case 'distance':return item.value.kind==='number'
    case 'side':return item.value.kind==='choice'&&(item.value.value==='left'||item.value.value==='right')
    case 'closed':case 'suppressTrimWarnings':return item.value.kind==='boolean'
    case 'result':return item.value.kind==='path'&&item.value.pathKind==='offsetLine'
    default:return false
  }
}

// Exact current invocation with ordered, consumed native source operands.
// Equal coordinates are not an authority for choosing a different producer.
export function matchingOffsetLedgers(sites:SourceSites,value:unknown,outputs:readonly SourceOutput[]|undefined,uses:readonly SourceUse[]|undefined,inspections:readonly SourceInspection[]|undefined,bindings:readonly BindingInspection[]|undefined,invocations:readonly SourceOccurrence[]|undefined):boolean{
  const ids=new Set(sites.calls.filter(c=>c.operation==='offsetLine').map(c=>c.id))
  if(!ids.size)return !invocations?.length
  if(!invocations)return false
  const offsetUses=(uses??[]).filter(u=>ids.has(u.target.site))
  const rows=(inspections??[]).filter(r=>ids.has(r.target.site))
  const slots=new Map(rows.filter(r=>offsetSourceIndex(r.role)!==undefined).map(r=>[JSON.stringify([resultReceiptKey(r.target),r.role]),r.value]))
  if(offsetUses.length!==slots.size)return false
  const producers=new Map((inspections??[]).filter(r=>isResultProjection(r.target.projection)&&r.role==='result').map(r=>[resultReceiptKey(r.target),r]))
  const offsets=rows.filter(r=>r.role==='result')
  const declared=new Map(invocations.map(o=>[resultReceiptKey(o),o]))
  if(declared.size!==invocations.length||declared.size!==offsets.length||offsets.some(r=>!sameSummary(r.target,declared.get(resultReceiptKey(r.target)))))return false
  const census=new Map(offsets.map(r=>[resultReceiptKey(r.target),r.offsetSources]))
  if(offsets.some(r=>!r.offsetSources)||offsets.reduce((n,r)=>n+r.offsetSources!.length,0)!==offsetUses.length)return false
  for(const use of offsetUses){
    const input=slots.get(JSON.stringify([resultReceiptKey(use.target),use.role]))
    const index=offsetSourceIndex(use.role),origins=census.get(resultReceiptKey(use.target))
    if(!input||!origins||index===undefined||index>=origins.length)return false
    const actual=origins[index]
    if(actual===undefined||(actual===null?use.input!==undefined:!use.input||!sameSummary(actual,use.input)))return false
    if(use.input){
      const producer=producers.get(resultReceiptKey(use.input))
      if(isSplitProjection(use.input.projection)&&!matchesSplitObject(use.input,producer))return false
      const expected=projectedSummary(producer?.value,use.input.projection)
      if(!expected||!sameSummary(expected,input))return false
    }
  }
  const summary=(o:SourceOccurrence)=>projectedSummary(producers.get(resultReceiptKey(o))?.value,o.projection)
  for(const use of uses??[])if(use.input&&ids.has(use.input.site)&&!summary(use.input))return false
  for(const output of outputs??[])if(ids.has(output.site)){
    const expected=summary(output)
    if(!expected)return false
    let actual=value
    for(const key of output.path){
      if(!actual||typeof actual!=='object'||!Object.hasOwn(actual,key))return false
      actual=(actual as Record<string,unknown>)[key]
    }
    if(!actual||typeof actual!=='object')return false
    if(expected.kind==='point'){if(!sameSummary(expected.point,actual,true))return false}
    else if(expected.kind!=='path'||(actual as Record<string,unknown>).kind!==expected.pathKind
      ||!Object.entries(expected).every(([key,v])=>key==='kind'||key==='pathKind'||sameSummary(v,(actual as Record<string,unknown>)[key],true)))return false
  }
  for(const binding of bindings??[])if(binding.geometry&&ids.has(binding.geometry.site)){
    const expected=summary(binding.geometry)
    if(!expected||!sameSummary(expected,binding.value))return false
  }
  return true
}
