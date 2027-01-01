import type {CanvasGeometry, ComputedBindingReveal, SourceInspection, SourceOutput} from '@nuinuicad/sdk/development'
import type {SourceSites} from './source-sites.ts'
import {validTarget} from './source-inspection.ts'
import {sameReferenceOccurrence,sameSourceFrame} from './source-occurrence.ts'
import {sourceReferenceKind,sourceMatchesPathKind} from './source-operation.ts'
import {validCanvasGeometry} from './canvas-geometry.ts'

export type ComputedReveal=Readonly<{binding:string;site:string;name:string;geometry:CanvasGeometry}>
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value)
const exact=(row:Record<string,unknown>,keys:readonly string[])=>Object.keys(row).length===keys.length&&keys.every(key=>Object.hasOwn(row,key))
const samePoint=(a:{x:number;y:number},b:{x:number;y:number})=>Object.is(a.x,b.x)&&Object.is(a.y,b.y)||a.x===b.x&&a.y===b.y

// This consumes only the receipt pinned to the actual private browser
// publication by BrowserWorkerTransport. The returned data is an overlay
// witness, never an ordinary SourceOutput or returned membership.
export function acceptComputedReveals(raw:unknown,sites:SourceSites,inspections:readonly SourceInspection[]|undefined,outputs:readonly SourceOutput[]|undefined):readonly ComputedReveal[]|undefined{
  if(!Array.isArray(raw)||raw.length>10000||!inspections||!outputs)return
  const bindings=new Map(sites.bindings?.filter(b=>b.computed).map(b=>[b.id,b])??[])
  const calls=new Map(sites.calls.map(c=>[c.id,c]))
  const bySite=new Map<string,SourceInspection[]>()
  for(const item of inspections)if(item.role==='result'){
    const group=bySite.get(item.target.site)??[];group.push(item);bySite.set(item.target.site,group)
  }
  const result:ComputedReveal[]=[],seen=new Set<string>()
  let size=0,segments=0
  for(const item of raw){
    if(!record(item)||!exact(item,['binding','instance','ordinal','frames','bindingCount','callCount','origin','valueJson','geometry'])
      ||typeof item.binding!=='string'||seen.has(item.binding)||item.bindingCount!==1||item.callCount!==1||item.ordinal!==0
      ||typeof item.valueJson!=='string'||!validTarget(item.origin)||item.origin.projection!=='result'||item.origin.ordinal!==0||item.origin.member!==undefined||item.origin.splitId!==undefined
      ||item.instance!==item.origin.instance||!Array.isArray(item.frames)||item.frames.length!==item.origin.frames.length)return
    const origin=item.origin
    if(item.frames.some((f,i)=>!record(f)||!exact(f,['site','instance','ordinal','definition'])||!sameSourceFrame(f as never,origin.frames[i]!)))return
    const row=item as unknown as ComputedBindingReveal,binding=bindings.get(row.binding),candidate=binding?.computed,call=calls.get(row.origin.site)
    if(!candidate||!call||candidate.site!==call.id||call.file!==binding.file||binding.initializer.start!==call.call.start||binding.initializer.end!==call.call.end
      ||sourceReferenceKind(call.operation,row.origin)!==candidate.kind
      ||row.origin.instance!==(row.origin.frames.at(-1)?.instance??'entry')
      ||row.origin.frames.some(f=>calls.get(f.site)?.operation!=='part'||!calls.get(f.site)?.definition)
      ||outputs.some(o=>sameReferenceOccurrence(o,row.origin)))return
    const group=bySite.get(call.id)
    if(group?.length!==1||!sameReferenceOccurrence(group[0]!.target,row.origin)||group[0]!.value.kind!==candidate.kind)return
    let value:unknown
    try{size+=JSON.stringify(row).length;if(size>2*1024*1024)return;value=JSON.parse(row.valueJson)}catch{return}
    if(!validCanvasGeometry(value,[row.geometry])||row.geometry.path.length!==0)return
    const g=row.geometry,v=group[0]!.value
    segments+='segments' in g?g.segments.length:1;if(segments>10000)return
    if(g.kind==='point'){
      if(v.kind!=='point'||!samePoint(g.point,v.point))return
    }else{
      if(v.kind!=='path'||v.pathKind!==g.kind||!sourceMatchesPathKind(call.operation,g.kind))return
      const start=g.kind==='bezier'?g.segments[0]!.start:g.start,end=g.kind==='bezier'?g.segments.at(-1)!.end:g.end
      if(!samePoint(start,v.start)||!samePoint(end,v.end)||'length' in g&&g.length!==v.length)return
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
  const inside=sites.calls.filter(c=>c.file===file&&c.id!==binding.computed!.site&&hit(c.call,offset)&&c.call.start>=binding.initializer.start&&c.call.end<=binding.initializer.end)
  if(inside.length)return
  return values?.find(v=>v.binding===binding.id&&v.site===binding.computed!.site)
}
