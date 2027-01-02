import type {CanvasGeometry,DemandReceipt,SourceOccurrence,SourceOutput} from '@nuinuicad/sdk/development'
import type {SelectivePlan} from './contracts.ts'
import {observedMotionNumber} from './contracts.ts'
import {sameReferenceOccurrence,exactOccurrenceKey} from './source-occurrence.ts'
import {observedSourceOutputs} from './demand-source-observation.ts'
import {privateDemandCartesianMotionGraph} from './source-operation.ts'
import {fixedOperand} from './station-drag.ts'
import {correspondsEdits,indexCallsAfterEdits} from './reference-pick.ts'
import {sameSummary} from './scalar-invocation.ts'
import type {ArgumentEdit} from './source-sites.ts'

export const sameMotionPath=(a:readonly string[],b:readonly string[])=>a.length===b.length&&a.every((key,i)=>key===b[i])
export const sameMotionPoint=(a:{x:number;y:number},b:{x:number;y:number})=>Object.is(a.x,b.x)&&Object.is(a.y,b.y)

// One bounded index of the admitted actual publication. No geometry labels,
// inferred coordinate identity, hidden evaluation or ordinary Source authority.
export function directMotionReceipt(plan:SelectivePlan,receipt:DemandReceipt,geometry:readonly CanvasGeometry[],operation:'polar'|'between'){
  const sites=plan.sourceObservationSites,packet=receipt.sourceObservation
  if(!sites||!packet||!sites.calls.some(call=>call.operation===operation)||plan.presentationSites||plan.sourceGroups?.length||plan.styleRevision||
    !privateDemandCartesianMotionGraph(sites,false)||receipt.identity!==JSON.stringify(plan.identity))return
  const by=<T>(items:readonly T[],key:(item:T)=>string)=>{const out=new Map<string,T[]>();for(const item of items){const group=out.get(key(item))??[];group.push(item);out.set(key(item),group)}return out}
  const outputs=observedSourceOutputs(receipt)??[],byPath=by(outputs,row=>JSON.stringify(row.path)),byOccurrence=by(outputs,exactOccurrenceKey)
  const callBySite=new Map(sites.calls.map(c=>[c.id,c])),workBySite=by(receipt.work,row=>row.site),inspectionsBySite=by(packet.inspections,row=>row.target.site),usesBySite=by(receipt.inputs,row=>row.target.site),geometryByPath=by(geometry,row=>JSON.stringify(row.path))
  const uniquePaths=new Map(plan.sourceUniquePaths?.map(row=>[row.site,row.frames]))
  const unique=(origin:SourceOccurrence)=>{const frame=uniquePaths.get(origin.site);return !!frame&&origin.ordinal===0&&origin.frames.length===frame.length&&origin.frames.every((f,i)=>f.ordinal===0&&f.site===frame[i])}
  const inspections=(site:string)=>inspectionsBySite.get(site)??[]
  const target=(path:readonly string[])=>{
    if(!path.length||path.length>128||path.some(key=>typeof key!=='string'||key.length>1024))return
    const selectedRows=byPath.get(JSON.stringify(path)),selected=selectedRows?.[0]
    if(selectedRows?.length!==1||!selected||selected.projection!=='result'||!unique(selected)||byOccurrence.get(exactOccurrenceKey(selected))?.length!==1)return
    const call=callBySite.get(selected.site)
    if(call?.operation!==operation||call.arguments.length!==3)return
    const work=workBySite.get(call.id)??[],drawn=geometryByPath.get(JSON.stringify(path))??[],rows=inspections(call.id)
    const result=rows.find(row=>row.role==='result'&&sameReferenceOccurrence(row.target,selected))?.value
    if(work.length!==1||!sameReferenceOccurrence(work[0]!.origin,selected)||drawn.length!==1||drawn[0]?.kind!=='point'||result?.kind!=='point'||!sameMotionPoint(drawn[0].point,result.point))return
    return {selected,call,rows,result:result.point,uses:usesBySite.get(call.id)??[]}
  }
  const fixedPoint=(selected:SourceOutput,role:string,origin:SourceOccurrence)=>{
    const uses=usesBySite.get(selected.site)??[],matches=uses.filter(use=>use.role===role&&sameReferenceOccurrence(use.target,selected)),use=matches[0]
    const value=inspections(selected.site).find(row=>row.role===role)?.value
    if(matches.length!==1||!use?.input||!sameReferenceOccurrence(use.input,origin)||!unique(origin)||origin.site===selected.site||
      !['result','start','end'].includes(origin.projection)||origin.member!==undefined||origin.splitId!==undefined||value?.kind!=='point'||!fixedOperand(origin,value,inspections))return false
    const producer=workBySite.get(origin.site)??[]
    return producer.length===1&&sameReferenceOccurrence({...origin,projection:'result'},producer[0]!.origin)
  }
  return {target,fixedPoint,inspections}
}

export function directMotionProposalScope(before:SelectivePlan,motion:SelectivePlan,after:SelectivePlan){
  return !!before.sourceObservationSites&&!!after.sourceObservationSites&&!!motion.motion&&before.identity.projectId===after.identity.projectId&&before.identity.revision!==after.identity.revision&&before.identity.entry.file===after.identity.entry.file&&before.identity.entry.exportName===after.identity.entry.exportName&&
    !before.identity.dependencies.length&&!after.identity.dependencies.length&&sameSummary(before.identity,motion.identity)
}

// The compiler independently verifies every input byte and exact authored
// edit. The native result proof additionally maps all source calls and each
// consumed literal, including unchanged fixed slots, through exact edits.
export function verifyDirectMotionEdits(before:SelectivePlan,motion:SelectivePlan,after:SelectivePlan,prior:SourceOutput,current:SourceOutput,oldValues:Readonly<Record<string,number>>,newValues:Readonly<Record<string,number>>,roles:readonly string[],values:readonly number[],edits:readonly ArgumentEdit[]){
  const b=before.sourceObservationSites,a=after.sourceObservationSites,m=motion.motion
  if(!b||!a||!m||!correspondsEdits(b,a,edits,prior,current))return false
  const oldCall=b.calls.find(c=>c.id===prior.site),newCall=a.calls.find(c=>c.id===current.site)
  if(!oldCall||!newCall||oldCall.file!==m.file||newCall.file!==m.file)return false
  const sorted=[...edits].sort((x,y)=>x.range.start-y.range.start)
  if(!sorted.length||sorted.some((edit,i)=>edit.file!==m.file||i>0&&sorted[i-1]!.range.end>edit.range.start)||
    sorted.length!==m.operands.filter((o,i)=>!Object.is(observedMotionNumber(o.original),values[i])).length)return false
  for(const role of roles){
    const oldArg=oldCall.arguments.find(arg=>arg.role===role),newArg=newCall.arguments.find(arg=>arg.role===role)
    if(!oldArg||!newArg||oldArg.kind!==newArg.kind)return false
    const changed=!Object.is(oldValues[role],newValues[role]),matches=sorted.filter(edit=>edit.range.start===oldArg.value.start&&edit.range.end===oldArg.value.end)
    if(matches.length!==(changed?1:0)||changed&&oldArg.kind!=='literal'||sorted.some(edit=>edit.range.start<oldArg.value.end&&edit.range.end>oldArg.value.start&&!matches.includes(edit)))return false
    if(changed){const edit=matches[0]!;if(!/^[+-]?\s*(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/u.test(edit.newText)||!Object.is(Number(edit.newText.replace(/\s/gu,'')),newValues[role]))return false}
    const shift=sorted.filter(edit=>edit.range.end<=oldArg.value.start).reduce((delta,edit)=>delta+edit.newText.length-edit.oldText.length,0)
    if(newArg.value.start!==oldArg.value.start+shift||newArg.value.end!==newArg.value.start+(matches[0]?.newText.length??oldArg.value.end-oldArg.value.start))return false
  }
  if(b.calls.length!==a.calls.length)return false
  const index=indexCallsAfterEdits(a,sorted),mapped=new Set<string>(),calls=new Map(a.calls.map(call=>[call.id,call]))
  for(const call of b.calls){const id=index(call),next=id&&calls.get(id);if(!id||!next||mapped.has(id)||call.file!==m.file&&call.fileHash!==next.fileHash)return false;mapped.add(id)}
  return true
}
