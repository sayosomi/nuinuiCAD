import type {BindingReference,SourceOutput,SourceInspection} from '@nuinuicad/sdk/development'
import type {SourceSites} from './source-sites.ts'
import {sameSourceFrame} from './source-occurrence.ts'
import type { SourceRecordShape } from '@nuinuicad/sdk/development'

export function literalRecordMemberKind(shape:SourceRecordShape,members:readonly string[]):'point'|'path'|undefined{
  let fields=shape
  for(let i=0;i<members.length;i++){
    const field=fields.find(row=>row.key===members[i])
    if(!field)return undefined
    if(field.kind==='record'){
      if(!field.members)return undefined
      fields=field.members
    }else if(i===members.length-1)return field.kind==='number'?undefined:field.kind
    else if(field.kind==='path'&&i===members.length-2&&['start','end','center'].includes(members[i+1]!))return 'point'
    else return undefined
  }
  return undefined
}

// A local complete root captures once in its containing Part. The actual
// producer and its projection must agree with the compiler's exact member,
// not just its geometry kind or same-coordinate value.
export function sequentialMemberOrigin(binding:import('./local-sequential-source.ts').LocalNamedBinding,members:readonly string[]){
  const field=binding.members.find(row=>row.producer&&row.members.every((key,i)=>members[i]===key)&&
    (members.length===row.members.length||row.kind==='path'&&members.length===row.members.length+1&&['start','end'].includes(members.at(-1)!)))
  if(!field?.producer)return
  return members.length===field.members.length?field.producer:
    field.producer.kind==='path'&&field.producer.projection==='result'?{...field.producer,projection:members.at(-1)!}:undefined
}

/** Independently reconcile the existing binding receipt with the checked
 * source producer, actual frame and (at session admission) result census.
 * A hidden eager sibling is still in the native result census, even if it
 * has no painted output or displayed binding row. */
export function localNamedBindingValidator(sites:SourceSites,inspections?:readonly SourceInspection[],requireCensus=false){
  const sequential=new Map((sites.bindings??[]).flatMap(binding=>binding.sequential?[[binding.id,binding.sequential] as const]:[]))
  const producers=new Set([...sequential.values()].flatMap(proof=>proof.members.flatMap(member=>member.producer?[member.producer.site]:[])))
  const rows=new Map<string,Map<string,SourceInspection>>(),invalid=new Set<string>()
  if(requireCensus)for(const row of inspections??[]){
    if(row.role!=='result'||!producers.has(row.target.site))continue
    const instances=rows.get(row.target.site)??new Map<string,SourceInspection>()
    if(row.target.projection!=='result'||row.target.ordinal!==0||instances.has(row.target.instance))invalid.add(row.target.site)
    instances.set(row.target.instance,row);rows.set(row.target.site,instances)
  }
  return (output:SourceOutput,binding:BindingReference)=>{
    const proof=sequential.get(binding.binding)
    if(!proof)return true
    const origin=sequentialMemberOrigin(proof,binding.members)
    if(!origin||origin.site!==output.site||origin.projection!==output.projection||binding.instance!==output.instance||
      binding.ordinal!==0||binding.count!==1||output.ordinal!==0||binding.frames.length!==output.frames.length||
      !binding.frames.every((frame,i)=>sameSourceFrame(frame,output.frames[i]!)))return false
    if(!requireCensus)return true
    const census=rows.get(origin.site),observed=census?.get(output.instance)
    return !invalid.has(origin.site)&&census?.size===binding.totalCount&&!!observed&&
      observed.value.kind===(origin.projection==='result'?origin.kind:'path')&&
      observed.target.frames.length===output.frames.length&&observed.target.frames.every((frame,i)=>sameSourceFrame(frame,output.frames[i]!))
  }
}
