import { matchesSplitObject } from './split-invocation.ts'
import type { SourceInvocation, SourceUse, SourceInspection, InspectionValue } from '@nuinuicad/sdk/development'
import type { SourceSites } from './source-sites.ts'
import { scalarMeasurementOperands, scalarInspectionChoices, scalarOperandAcceptsProducer, resultProjection, endpointProjection, isResultProjection, isSplitProjection } from './source-operation.ts'

const frameKey=(o:SourceInvocation)=>JSON.stringify(o.frames.map(f=>[f.site,f.instance,f.definition,f.ordinal]))
export const resultReceiptKey=(o:SourceInvocation)=>JSON.stringify([o.site,o.instance,o.ordinal,frameKey(o),resultProjection(o.projection)])
const slotKey=(o:SourceInvocation,role:string)=>JSON.stringify([resultReceiptKey(o),role])

// The trusted SDK publishes fixed operand roles, including untraceable
// geometry inputs. A partial or duplicate role roster is not an invocation.
export function completeScalarRosters(sites:SourceSites,items:readonly {target:SourceInvocation;role:string}[],inspection:boolean):boolean{
  const calls=new Map(sites.calls.map(c=>[c.id,c.operation]))
  const groups=new Map<string,{roles:Set<string>;expected:readonly string[]}>()
  const lanes=new Map<string,Map<number,string>>()
  for(const {target,role} of items){
    const op=calls.get(target.site),operands=op&&scalarMeasurementOperands(op)
    if(!operands){if(target.projection==='scalar')return false;continue}
    if(target.projection!=='scalar'||target.pathKind!==undefined||!Number.isSafeInteger(target.ordinal)||target.ordinal<0)return false
    const expected=inspection?[...Object.keys(operands),...scalarInspectionChoices(op!),'result']:Object.keys(operands)
    const key=resultReceiptKey(target)
    const group=groups.get(key)??{roles:new Set<string>(),expected}
    if(!expected.includes(role)||group.roles.has(role))return false
    group.roles.add(role);groups.set(key,group)
    const lane=JSON.stringify([target.site,target.instance]),ordinals=lanes.get(lane)??new Map<number,string>()
    const prior=ordinals.get(target.ordinal)
    if(prior!==undefined&&prior!==key)return false
    ordinals.set(target.ordinal,key);lanes.set(lane,ordinals)
  }
  return [...groups.values()].every(g=>g.roles.size===g.expected.length)
    &&[...lanes.values()].every(ordinals=>Math.max(...ordinals.keys())===ordinals.size-1)
}

export function validScalarUse(use:SourceUse,operation:string,producer:string|undefined):boolean{
  const operands=scalarMeasurementOperands(operation)
  if(!operands||!Object.hasOwn(operands,use.role)||use.pathKinds!==undefined||use.target.projection!=='scalar')return false
  if(!use.input)return true // actual consumed but not a proven geometry reference
  return !!producer&&scalarOperandAcceptsProducer(operation,use.role,producer,use.input)
}

// Summaries are independently validated bounded records. Compare them only
// after the actual producer occurrence is identified; coordinate equality
// never establishes reference identity.
export function sameSummary(a:unknown,b:unknown,serialized=false):boolean{
  if(Object.is(a,b)||serialized&&a===0&&b===0)return true
  if(!a||!b||typeof a!=='object'||typeof b!=='object')return false
  const x=a as Record<string,unknown>,y=b as Record<string,unknown>,keys=Object.keys(x)
  return keys.length===Object.keys(y).length&&keys.every(key=>Object.hasOwn(y,key)&&sameSummary(x[key],y[key],serialized))
}
export function projectedSummary(value:InspectionValue|undefined,projection:NonNullable<SourceUse['input']>['projection']):InspectionValue|undefined{
  if(isResultProjection(projection))return value
  if(value?.kind!=='path')return undefined
  const endpoint=endpointProjection(projection)
  const point=endpoint==='start'?value.start:endpoint==='end'?value.end:endpoint==='center'?value.center:undefined
  return point?{kind:'point',point}:undefined
}
export function matchingScalarLedgers(uses:readonly SourceUse[]|undefined,inspections:readonly SourceInspection[]|undefined):boolean{
  const u=(uses??[]).filter(item=>item.target.projection==='scalar')
  const i=(inspections??[]).filter(item=>item.target.projection==='scalar'&&item.role!=='result'&&item.value.kind!=='choice')
  // Both are independently bounded ledgers. Missing either removes scalar
  // authority, without invalidating useful geometry or numeric bindings.
  if(u.length!==i.length)return false
  if(!u.length)return true
  const slots=new Map(i.map(item=>[slotKey(item.target,item.role),item.value]))
  const producers=new Map((inspections??[]).filter(r=>isResultProjection(r.target.projection)&&r.role==='result').map(r=>[resultReceiptKey(r.target),r]))
  return u.every(use=>{
    const value=slots.get(slotKey(use.target,use.role))
    if(!value)return false
    if(!use.input)return true // genuine operand, no accessible reference proof
    const producer=producers.get(resultReceiptKey(use.input))
    if(isSplitProjection(use.input.projection)&&!matchesSplitObject(use.input,producer))return false
    const expected=projectedSummary(producer?.value,use.input.projection)
    return expected!==undefined&&sameSummary(expected,value)
  })
}
