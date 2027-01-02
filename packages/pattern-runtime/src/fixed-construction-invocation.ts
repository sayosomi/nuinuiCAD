import { isPairProjection, sourceReferenceKind } from './source-operation.ts'
import { matchesPairObject } from './split-invocation.ts'
import { projectedSummary, resultReceiptKey, sameSummary } from './scalar-invocation.ts'
import type { SourceSites } from './source-sites.ts'
import type { BindingInspection, SourceInspection, SourceOccurrence, SourceOutput, SourceUse } from '@nuinuicad/sdk/development'

type FixedConstruction='between'|'polarLine'
type AdmittedKind=(origin:SourceOccurrence)=>'point'|'path'|undefined
const operandRoles:Readonly<Record<FixedConstruction,readonly string[]>>={between:['start','end'],polarLine:['start']}
const sourceOrigins=(operation:FixedConstruction,row:SourceInspection)=>operation==='between'?row.betweenSources:row.polarLineSources

// Fixed Point operands need a complete executed roster, not just the edited
// slot. Opaque roles may have no editable syntax but still have actual uses.
export function completeFixedConstructionUses(sites:SourceSites,uses:readonly SourceUse[],operation:FixedConstruction,admittedKind?:AdmittedKind):boolean{
  const roles=operandRoles[operation]
  const calls=new Map(sites.calls.map(c=>[c.id,c.operation]))
  const groups=new Map<string,Set<string>>()
  const lanes=new Map<string,Map<number,string>>()
  for(const use of uses){
    if(calls.get(use.target.site)!==operation)continue
    if(!roles.some(r=>r===use.role)||use.pathKinds!==undefined||use.target.projection!=='result'||use.target.pathKind!==undefined||!Number.isSafeInteger(use.target.ordinal)||use.target.ordinal<0
      ||use.input&&(admittedKind?admittedKind(use.input):sourceReferenceKind(calls.get(use.input.site)??'',use.input))!=='point')return false
    const key=resultReceiptKey(use.target),group=groups.get(key)??new Set<string>()
    if(group.has(use.role))return false
    group.add(use.role);groups.set(key,group)
    const lane=JSON.stringify([use.target.site,use.target.instance]),ordinals=lanes.get(lane)??new Map<number,string>()
    const prior=ordinals.get(use.target.ordinal);if(prior!==undefined&&prior!==key)return false
    ordinals.set(use.target.ordinal,key);lanes.set(lane,ordinals)
  }
  return [...groups.values()].every(g=>g.size===roles.length)&&[...lanes.values()].every(g=>Math.max(...g.keys())===g.size-1)
}

// Independent execution census and operand identities are captured at the
// genuine result. Never infer the actual Point producer from coordinates.
export function matchingFixedConstructionLedgers(sites:SourceSites,value:unknown,outputs:readonly SourceOutput[]|undefined,uses:readonly SourceUse[]|undefined,inspections:readonly SourceInspection[]|undefined,bindings:readonly BindingInspection[]|undefined,invocations:readonly SourceOccurrence[]|undefined,operation:FixedConstruction,admittedKind?:AdmittedKind,privateCenter?:(origin:SourceOccurrence)=>import('@nuinuicad/sdk/development').InspectionValue|undefined):boolean{
  const roles=operandRoles[operation]
  const ids=new Set(sites.calls.filter(c=>c.operation===operation).map(c=>c.id))
  if(!ids.size)return !invocations?.length
  if(!invocations||!completeFixedConstructionUses(sites,uses??[],operation,admittedKind))return false
  const used=(uses??[]).filter(u=>ids.has(u.target.site))
  const rows=(inspections??[]).filter(r=>ids.has(r.target.site))
  const results=rows.filter(r=>r.role==='result')
  const declared=new Map(invocations.map(o=>[resultReceiptKey(o),o]))
  if(declared.size!==invocations.length||declared.size!==results.length||results.some(r=>sourceOrigins(operation,r)?.length!==roles.length||!sameSummary(r.target,declared.get(resultReceiptKey(r.target)))||(operation==='between'?r.value.kind!=='point':r.value.kind!=='path'||r.value.pathKind!=='segment'))||used.length!==roles.length*results.length)return false
  const actual=new Map(results.map(r=>[resultReceiptKey(r.target),sourceOrigins(operation,r)!]))
  const slots=new Map(rows.filter(r=>roles.some(role=>role===r.role)).map(r=>[JSON.stringify([resultReceiptKey(r.target),r.role]),r.value]))
  const producers=new Map((inspections??[]).filter(r=>r.role==='result').map(r=>[resultReceiptKey(r.target),r]))
  if(slots.size!==used.length)return false
  for(const use of used){
    const index=roles.indexOf(use.role),origin=actual.get(resultReceiptKey(use.target))?.[index],input=slots.get(JSON.stringify([resultReceiptKey(use.target),use.role]))
    if(!input||origin===undefined||(origin===null?use.input!==undefined:!use.input||!sameSummary(origin,use.input)))return false
    if(use.input){
      const producer=producers.get(resultReceiptKey(use.input))
      if(isPairProjection(use.input.projection)&&!matchesPairObject(use.input,producer))return false
      const expected=privateCenter?.(use.input)??projectedSummary(producer?.value,use.input.projection)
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
    if(expected?.kind==='point'){if(!sameSummary(expected.point,rendered,true))return false}
    else if(expected?.kind!=='path'||!rendered||typeof rendered!=='object'||(rendered as Record<string,unknown>).kind!==expected.pathKind
      ||!Object.entries(expected).every(([key,v])=>key==='kind'||key==='pathKind'||sameSummary(v,(rendered as Record<string,unknown>)[key],true)))return false
  }
  for(const binding of bindings??[])if(binding.geometry&&ids.has(binding.geometry.site)){
    const expected=summary(binding.geometry)
    if(!expected||!sameSummary(expected,binding.value))return false
  }
  return true
}

export const completeBetweenUses=(sites:SourceSites,uses:readonly SourceUse[])=>completeFixedConstructionUses(sites,uses,'between')
