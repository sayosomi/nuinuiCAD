import type {BindingInspection, CanvasGeometry, ComputedBindingReveal, DemandReceipt, SourceInspection, SourceOutput} from '@nuinuicad/sdk/development'
import type {SourceSites} from './source-sites.ts'
import type {SelectivePlan} from './contracts.ts'
import {validTarget} from './source-inspection.ts'
import {sameReferenceOccurrence,sameSourceFrame,exactOccurrenceKey} from './source-occurrence.ts'
import {sourceReferenceKind,sourceMatchesPathKind} from './source-operation.ts'
import {sameCanvasGeometry,validCanvasGeometry} from './canvas-geometry.ts'

export type ComputedReveal=Readonly<{binding:string;site:string;name:string;geometry:CanvasGeometry}>
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value)
const exact=(row:Record<string,unknown>,keys:readonly string[])=>Object.keys(row).length===keys.length&&keys.every(key=>Object.hasOwn(row,key))
const samePoint=(a:{x:number;y:number},b:{x:number;y:number})=>Object.is(a.x,b.x)&&Object.is(a.y,b.y)||a.x===b.x&&a.y===b.y

// This consumes only the receipt pinned to the actual private browser
// publication by BrowserWorkerTransport. The returned data is an overlay
// witness, never an ordinary SourceOutput or returned membership.
export function acceptComputedReveals(raw:unknown,sites:SourceSites,inspections:readonly SourceInspection[]|undefined,outputs:readonly SourceOutput[]|undefined,bindingInspections?:readonly BindingInspection[]):readonly ComputedReveal[]|undefined{
  if(!Array.isArray(raw)||raw.length>10000||!inspections||!outputs)return
  const bindings=new Map(sites.bindings?.filter(b=>b.computed).map(b=>[b.id,b])??[])
  const calls=new Map(sites.calls.map(c=>[c.id,c]))
  const bySite=new Map<string,SourceInspection[]>()
  for(const item of inspections)if(item.role==='result'){
    const group=bySite.get(item.target.site)??[];group.push(item);bySite.set(item.target.site,group)
  }
  const aliasInspections=new Map<string,BindingInspection[]>()
  for(const row of bindingInspections??[]){const list=aliasInspections.get(row.binding)??[];list.push(row);aliasInspections.set(row.binding,list)}
  const result:ComputedReveal[]=[],seen=new Set<string>()
  let size=0,segments=0
  for(const item of raw){
    if(!record(item)||!exact(item,['binding','instance','ordinal','frames','bindingCount','callCount','origin','valueJson','geometry','producerGeometry'])
      ||typeof item.binding!=='string'||seen.has(item.binding)||item.bindingCount!==1||item.callCount!==1||item.ordinal!==0
      ||typeof item.valueJson!=='string'||!validTarget(item.origin)||item.origin.projection!=='result'||item.origin.ordinal!==0||item.origin.member!==undefined||item.origin.splitId!==undefined
      ||item.instance!==item.origin.instance||!Array.isArray(item.frames)||item.frames.length!==item.origin.frames.length)return
    const origin=item.origin
    if(item.frames.some((f,i)=>!record(f)||!exact(f,['site','instance','ordinal','definition'])||!sameSourceFrame(f as never,origin.frames[i]!)))return
    const row=item as unknown as ComputedBindingReveal,binding=bindings.get(row.binding),candidate=binding?.computed,call=calls.get(row.origin.site)
    if(!candidate||!call||call.file!==binding.file
      ||'site' in candidate&&(candidate.site!==call.id||binding.initializer.start!==call.call.start||binding.initializer.end!==call.call.end)
      ||'alias' in candidate&&(!binding.directReference||call.call.end>binding.initializer.start)
      ||sourceReferenceKind(call.operation,row.origin)!==candidate.kind
      ||row.origin.instance!==(row.origin.frames.at(-1)?.instance??'entry')
      ||row.origin.frames.some(f=>calls.get(f.site)?.operation!=='part'||!calls.get(f.site)?.definition)
      ||outputs.some(o=>sameReferenceOccurrence(o,row.origin)))return
    if('alias' in candidate){
      const witness=aliasInspections.get(row.binding)
      if(witness?.length!==1||witness[0]!.instance!==row.instance||witness[0]!.ordinal!==0||!witness[0]!.geometry
        ||!sameReferenceOccurrence(witness[0]!.geometry,row.origin)||witness[0]!.frames.length!==row.frames.length
        ||!witness[0]!.frames.every((f,i)=>sameSourceFrame(f,row.frames[i]!))||witness[0]!.value.kind!==candidate.kind)return
    }
    const group=bySite.get(call.id)
    if(group?.length!==1||!sameReferenceOccurrence(group[0]!.target,row.origin)||group[0]!.value.kind!==candidate.kind)return
    if('alias' in candidate&&JSON.stringify(aliasInspections.get(row.binding)![0]!.value)!==JSON.stringify(group[0]!.value))return
    let value:unknown
    try{size+=JSON.stringify(row).length;if(size>2*1024*1024)return;value=JSON.parse(row.valueJson)}catch{return}
    if(!validCanvasGeometry(value,[row.geometry])||row.geometry.path.length!==0||!validCanvasGeometry(value,[row.producerGeometry])||!sameCanvasGeometry([row.geometry],[row.producerGeometry]))return
    const g=row.geometry,v=group[0]!.value
    segments+='segments' in g?g.segments.length:1;if(segments>10000)return
    if(g.kind==='point'){
      if(v.kind!=='point'||!samePoint(g.point,v.point))return
    }else{
      if(v.kind!=='path'||v.pathKind!==g.kind||!sourceMatchesPathKind(call.operation,g.kind))return
      const start=g.kind==='bezier'?g.segments[0]!.start:g.start,end=g.kind==='bezier'?g.segments.at(-1)!.end:g.end
      if(!samePoint(start,v.start)||!samePoint(end,v.end)||'length' in g&&g.length!==v.length)return
      if(g.kind==='arc'&&(!v.center||!samePoint(g.center,v.center)||v.radius!==g.radius||v.sweepAngleDeg!==g.sweepAngleDeg
        ||!record(value)||v.direction!==value.direction||v.startRadiusAngleDeg!==undefined&&v.startRadiusAngleDeg!==g.presentationStartAngleDeg
        ||v.endRadiusAngleDeg!==undefined&&v.endRadiusAngleDeg!==value.endRadiusAngleDeg))return

    }
    seen.add(row.binding);result.push({binding:row.binding,site:call.id,name:candidate.name,geometry:structuredClone(g)})
  }
  return result
}

const hit=(span:{start:number;end:number},offset:number)=>span.start<=offset&&offset<=span.end
export function computedRevealAt(sites:SourceSites,values:readonly ComputedReveal[]|undefined,file:string,offset:number):ComputedReveal|undefined{
  const hits=(sites.bindings??[]).filter(b=>b.file===file&&b.computed&&(hit(b.name,offset)||hit(b.initializer,offset)))
  if(hits.length!==1)return
  const binding=hits[0]!
  // Never redirect a nested constructor or another bound call to the outer
  // computed object merely because it is inside that declaration.
  const site='site' in binding.computed!?binding.computed.site:undefined
  const inside=sites.calls.filter(c=>c.file===file&&c.id!==site&&hit(c.call,offset)&&c.call.start>=binding.initializer.start&&c.call.end<=binding.initializer.end)
  if(inside.length)return
  return values?.find(v=>v.binding===binding.id&&(!site||v.site===site))
}


// Only geometry constructors in the uniquely invoked root Part for this
// initial private lane; never infer a cold binding from its static name.
type PrivateComputedCandidate=Readonly<{binding:string;site:string;kind:'point'}>
export function privateComputedCandidates(sites:SourceSites,paths:ReadonlyMap<string,readonly string[]>):readonly PrivateComputedCandidate[]{
  const calls=new Map(sites.calls.map(call=>[call.id,call]))
  return (sites.bindings??[]).flatMap(binding=>{
    const candidate=binding.computed
    if(!candidate||!('site' in candidate)||candidate.kind!=='point'||paths.get(candidate.site)?.length!==1)return []
    const call=calls.get(candidate.site)
    return call&&(call.operation==='point'||call.operation==='offset')?[{binding:binding.id,site:candidate.site,kind:'point' as const}]:[]
  })
}

// Reuse the normal computed-overlay receipt validator, but require the
// independently admitted demanded work, completed cell and binding
// occurrence to agree with the compiler's static root uniqueness. No
// ordinary SourceOutput, public ref, or mutation authority is produced.
export function acceptPrivateComputedReveals(raw:unknown,plan:SelectivePlan,receipt:DemandReceipt):readonly ComputedReveal[]|undefined{
  const sites=plan.sourceObservationSites,observation=receipt.sourceObservation
  if(!sites||!observation||plan.motion||!Array.isArray(raw))return
  const paths=new Map(plan.sourceUniquePaths?.map(row=>[row.site,row.frames]))
  const candidates=privateComputedCandidates(sites,paths)
  const bindings=new Map((sites.bindings??[]).map(binding=>[binding.id,binding]))
  const root=receipt.frames.find(frame=>frame.instance===receipt.root)
  if(!root)return
  const groupBy=<T>(rows:readonly T[],key:(row:T)=>string)=>{
    const groups=new Map<string,T[]>()
    for(const row of rows){const id=key(row),group=groups.get(id)??[];group.push(row);groups.set(id,group)}
    return groups
  }
  const works=groupBy(receipt.work,row=>row.site)
  const allReads=groupBy(receipt.reads,row=>row.slot)
  const observations=groupBy(observation.bindings.filter(row=>row.binding.members.length===0),row=>row.binding.binding)
  const emitted=new Set(receipt.outputs.map(exactOccurrenceKey))
  const expected=new Map<string,DemandReceipt['work'][number]['origin']>()
  for(const candidate of candidates){
    const work=works.get(candidate.site)
    if(!work?.length)continue // a genuinely cold cell stays unread
    const binding=bindings.get(candidate.binding)!
    const origin=work[0]!.origin,frames=paths.get(candidate.site)
    if(work.length!==1||origin.projection!=='result'||origin.instance!==receipt.root||origin.frames.length!==1||
      !sameSourceFrame(origin.frames[0]!,root)||frames?.[0]!==root.site)return
    const slot=binding.file+':'+binding.initializer.start+'-'+binding.initializer.end
    const reads=allReads.get(slot)
    const observed=observations.get(binding.id)
    if(!reads?.length||new Set(reads.map(row=>row.cell)).size!==1||reads.some(row=>row.instance!==receipt.root)||
      observed?.length!==1||observed[0]!.binding.totalCount!==1||observed[0]!.binding.instance!==receipt.root||
      !sameReferenceOccurrence(observed[0]!.origin,origin))return
    if(!emitted.has(exactOccurrenceKey(origin)))expected.set(candidate.binding,origin)
  }
  const accepted=acceptComputedReveals(raw,sites,observation.inspections,receipt.outputs,observation.bindingInspections)
  if(!accepted||accepted.length!==expected.size)return
  for(const row of raw as readonly ComputedBindingReveal[]){
    const origin=expected.get(row.binding)
    if(!origin||!sameReferenceOccurrence(row.origin,origin))return
    expected.delete(row.binding)
  }
  return expected.size===0?accepted:undefined
}
