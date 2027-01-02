import type {BindingReference,SourceOutput,SourceInspection} from '@nuinuicad/sdk/development'
import type {SourceSites} from './source-sites.ts'
import {sameSourceFrame} from './source-occurrence.ts'
import {publicNamedMember} from './public-named-source.ts'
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
const memberIndexes=new WeakMap<import('./local-sequential-source.ts').LocalNamedBinding,ReadonlyMap<string,import('./local-sequential-source.ts').LocalNamedMember>>()
export function sequentialMemberOrigin(binding:import('./local-sequential-source.ts').LocalNamedBinding,members:readonly string[]){
  let index=memberIndexes.get(binding)
  if(!index){index=new Map(binding.members.filter(row=>row.producer).map(row=>[JSON.stringify(row.members),row]));memberIndexes.set(binding,index)}
  const field=index.get(JSON.stringify(members))
  if(field?.producer)return field.producer
  const endpoint=members.at(-1)
  if(endpoint!=='start'&&endpoint!=='end')return
  const parent=index.get(JSON.stringify(members.slice(0,-1)))
  if(parent?.producer?.kind==='path'&&parent.producer.projection==='result')return {...parent.producer,projection:endpoint}
}

/** Independently reconcile the existing binding receipt with the checked
 * source producer, actual frame and (at session admission) result census.
 * A hidden eager sibling is still in the native result census, even if it
 * has no painted output or displayed binding row. */
export function localNamedBindingValidator(sites:SourceSites,inspections?:readonly SourceInspection[],requireCensus=false){
  const sequential=new Map((sites.bindings??[]).flatMap(binding=>{
    const proof=binding.sequential??binding.finiteNamed
    return proof?[[binding.id,proof] as const]:[]
  }))
  const published=new Map((sites.bindings??[]).flatMap(binding=>binding.publicNamed?[[binding.id,binding.publicNamed] as const]:[]))
  const producers=new Set([...sequential.values()].flatMap(proof=>proof.members.flatMap(member=>member.producer?[member.producer.site]:[])))
  for(const proof of published.values())for(const member of proof.part.members)producers.add(member.origin.site)
  const rows=new Map<string,Map<string,SourceInspection>>(),invalid=new Set<string>(),callerCounts=new Map<string,Map<string,number>>()
  if(requireCensus)for(const row of inspections??[]){
    if(row.role!=='result'||!producers.has(row.target.site))continue
    const instances=rows.get(row.target.site)??new Map<string,SourceInspection>()
    if(row.target.projection!=='result'||row.target.ordinal!==0||instances.has(row.target.instance))invalid.add(row.target.site)
    instances.set(row.target.instance,row);rows.set(row.target.site,instances)
    const caller=row.target.frames.at(-1)?.site
    if(caller){const counts=callerCounts.get(row.target.site)??new Map<string,number>();counts.set(caller,(counts.get(caller)??0)+1);callerCounts.set(row.target.site,counts)}
  }
  return (output:SourceOutput,binding:BindingReference)=>{
    const publicProof=published.get(binding.binding)
    if(publicProof){
      const member=publicNamedMember(publicProof.part,binding.members)
      if(member){
        const child=output.frames.at(-1),origin=member.origin
        if(!child||child.site!==publicProof.callerSite||child.ordinal!==0||
          output.site!==origin.site||output.projection!==origin.projection||output.ordinal!==0||
          binding.ordinal!==0||binding.count!==1||binding.frames.length+1!==output.frames.length||
          !binding.frames.every((frame,i)=>sameSourceFrame(frame,output.frames[i]!)))return false
        const local=(output.bindings??[]).filter(row=>row.binding===member.localBinding&&row.members.length===member.localMembers.length&&member.localMembers.every((key,i)=>row.members[i]===key))
        if(local.length!==1)return false
        const receipt=local[0]!
        if(receipt.instance!==output.instance||receipt.ordinal!==0||receipt.count!==1||receipt.frames.length!==output.frames.length||
          !receipt.frames.every((frame,i)=>sameSourceFrame(frame,output.frames[i]!)))return false
        if(!requireCensus)return true
        const census=rows.get(origin.site),observed=census?.get(output.instance)
        if(invalid.has(origin.site)||!observed||!census||census.size!==receipt.totalCount||
          observed.value.kind!==(origin.projection==='result'?origin.kind:'path')||
          observed.target.frames.length!==output.frames.length||!observed.target.frames.every((frame,i)=>sameSourceFrame(frame,output.frames[i]!)))return false
        return callerCounts.get(origin.site)?.get(publicProof.callerSite)===binding.totalCount
      }
      // A finite bulk publication owns the entire checked prefix. A worker
      // must not invent a new key or unsupported projection beneath it.
      if(publicProof.part.prefixes.some(prefix=>prefix.every((key,i)=>binding.members[i]===key)))return false
    }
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
