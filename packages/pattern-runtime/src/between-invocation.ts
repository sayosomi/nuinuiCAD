import { isSplitProjection, sourceReferenceKind } from './source-operation.ts'
import { matchesSplitObject } from './split-invocation.ts'
import { projectedSummary, resultReceiptKey, sameSummary } from './scalar-invocation.ts'
import type { SourceSites } from './source-sites.ts'
import type { BindingInspection, SourceInspection, SourceOccurrence, SourceOutput, SourceUse } from '@nuinuicad/sdk/development'

const roles=['start','end'] as const

// Fixed Point operands need a complete executed pair, not just the edited
// slot. Opaque roles may have no editable syntax but still have actual uses.
export function completeBetweenUses(sites:SourceSites,uses:readonly SourceUse[]):boolean{
  const calls=new Map(sites.calls.map(c=>[c.id,c.operation]))
  const groups=new Map<string,Set<string>>()
  const lanes=new Map<string,Map<number,string>>()
  for(const use of uses){
    if(calls.get(use.target.site)!=='between')continue
    if(!roles.some(r=>r===use.role)||use.pathKinds!==undefined||use.target.projection!=='result'||use.target.pathKind!==undefined||!Number.isSafeInteger(use.target.ordinal)||use.target.ordinal<0
      ||use.input&&sourceReferenceKind(calls.get(use.input.site)??'',use.input.projection)!=='point')return false
    const key=resultReceiptKey(use.target),group=groups.get(key)??new Set<string>()
    if(group.has(use.role))return false
    group.add(use.role);groups.set(key,group)
    const lane=JSON.stringify([use.target.site,use.target.instance]),ordinals=lanes.get(lane)??new Map<number,string>()
    const prior=ordinals.get(use.target.ordinal);if(prior!==undefined&&prior!==key)return false
    ordinals.set(use.target.ordinal,key);lanes.set(lane,ordinals)
  }
  return [...groups.values()].every(g=>g.size===2)&&[...lanes.values()].every(g=>Math.max(...g.keys())===g.size-1)
}

// Independent execution census and operand identities are captured at the
// genuine result. Never infer the actual Point producer from coordinates.
export function matchingBetweenLedgers(sites:SourceSites,value:unknown,outputs:readonly SourceOutput[]|undefined,uses:readonly SourceUse[]|undefined,inspections:readonly SourceInspection[]|undefined,bindings:readonly BindingInspection[]|undefined,invocations:readonly SourceOccurrence[]|undefined):boolean{
  const ids=new Set(sites.calls.filter(c=>c.operation==='between').map(c=>c.id))
  if(!ids.size)return !invocations?.length
  if(!invocations||!completeBetweenUses(sites,uses??[]))return false
  const used=(uses??[]).filter(u=>ids.has(u.target.site))
  const rows=(inspections??[]).filter(r=>ids.has(r.target.site))
  const results=rows.filter(r=>r.role==='result')
  const declared=new Map(invocations.map(o=>[resultReceiptKey(o),o]))
  if(declared.size!==invocations.length||declared.size!==results.length||results.some(r=>!r.betweenSources||!sameSummary(r.target,declared.get(resultReceiptKey(r.target))))||used.length!==2*results.length)return false
  const actual=new Map(results.map(r=>[resultReceiptKey(r.target),r.betweenSources!]))
  const slots=new Map(rows.filter(r=>roles.some(role=>role===r.role)).map(r=>[JSON.stringify([resultReceiptKey(r.target),r.role]),r.value]))
  const producers=new Map((inspections??[]).filter(r=>r.role==='result').map(r=>[resultReceiptKey(r.target),r]))
  if(slots.size!==used.length)return false
  for(const use of used){
    const index=use.role==='start'?0:1,origin=actual.get(resultReceiptKey(use.target))?.[index],input=slots.get(JSON.stringify([resultReceiptKey(use.target),use.role]))
    if(!input||origin===undefined||(origin===null?use.input!==undefined:!use.input||!sameSummary(origin,use.input)))return false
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
    let rendered=value
    for(const key of output.path){
      if(!rendered||typeof rendered!=='object'||!Object.hasOwn(rendered,key))return false
      rendered=(rendered as Record<string,unknown>)[key]
    }
    if(expected?.kind!=='point'||!sameSummary(expected.point,rendered,true))return false
  }
  for(const binding of bindings??[])if(binding.geometry&&ids.has(binding.geometry.site)){
    const expected=summary(binding.geometry)
    if(!expected||!sameSummary(expected,binding.value))return false
  }
  return true
}
