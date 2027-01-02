import type {CanvasGeometry,DemandReceipt,SourceInspection,SourceOutput,SourceOccurrence} from '@nuinuicad/sdk/development'
import {canonicalMotionRoles,observedMotionNumber,type SelectivePlan} from './contracts.ts'
import {sameReferenceOccurrence,exactOccurrenceKey} from './source-occurrence.ts'
import {observedSourceOutputs} from './demand-source-observation.ts'
import {privateDemandCartesianMotionGraph} from './source-operation.ts'
import {fixedOperand} from './station-drag.ts'
import {correspondsEdits,indexCallsAfterEdits} from './reference-pick.ts'
import {sameSummary} from './scalar-invocation.ts'
import type {Span,ArgumentEdit} from './source-sites.ts'

// The ordinary drag target and private demanded read use the same consumed
// polar role census. No geometry arithmetic or source text is inferred here.
export function consumedPolar(rows:readonly SourceInspection[],site:string,output?:SourceOutput){
  const inputs=rows.filter(row=>row.target.site===site)
  const occurrence=inputs[0]?.target
  if(!occurrence||occurrence.projection!=='result'||occurrence.ordinal!==0||inputs.length!==4
    ||output&&!sameReferenceOccurrence(occurrence,output)||inputs.some(row=>!sameReferenceOccurrence(row.target,occurrence)))return
  const get=(role:string)=>inputs.find(row=>row.role===role)?.value
  const from=get('from'),angle=get('angle'),distance=get('distance'),result=get('result')
  if(from?.kind==='point'&&angle?.kind==='number'&&distance?.kind==='number'&&result?.kind==='point'
    &&[from.point.x,from.point.y,angle.value,distance.value].every(Number.isFinite))
    return {from:from.point,angle:angle.value,distance:distance.value,occurrence,result:result.point}
}

const samePath=(a:readonly string[],b:readonly string[])=>a.length===b.length&&a.every((key,i)=>key===b[i])
const samePoint=(a:{x:number;y:number},b:{x:number;y:number})=>Object.is(a.x,b.x)&&Object.is(a.y,b.y)
export type PrivatePolarOperand=Readonly<{role:'angle'|'distance';range:Span;value:number}>

// Internal read-only target evidence. The owning PatternSession must first
// admit the actual normal demand receipt. This does not mint a drag target,
// compiler motion plan, source edit, or transferable navigation authority.
function polarEvidenceResolver(plan:SelectivePlan,receipt:DemandReceipt,geometry:readonly CanvasGeometry[]){
  const sites=plan.sourceObservationSites,packet=receipt.sourceObservation
  if(!sites||!packet||!sites.calls.some(call=>call.operation==='polar')||plan.presentationSites||plan.sourceGroups?.length||plan.styleRevision||
    !privateDemandCartesianMotionGraph(sites,false)||receipt.identity!==JSON.stringify(plan.identity))return
  const by=<T>(items:readonly T[],key:(item:T)=>string)=>{const out=new Map<string,T[]>();for(const item of items){const group=out.get(key(item))??[];group.push(item);out.set(key(item),group)}return out}
  const outputs=observedSourceOutputs(receipt)??[],byPath=by(outputs,row=>JSON.stringify(row.path)),byOccurrence=by(outputs,exactOccurrenceKey)
  const callBySite=new Map(sites.calls.map(c=>[c.id,c])),workBySite=by(receipt.work,row=>row.site),inspectionsBySite=by(packet.inspections,row=>row.target.site),usesBySite=by(receipt.inputs,row=>row.target.site),geometryByPath=by(geometry,row=>JSON.stringify(row.path))
  const uniquePaths=new Map(plan.sourceUniquePaths?.map(row=>[row.site,row.frames]))
  const unique=(origin:SourceOccurrence)=>{const frame=uniquePaths.get(origin.site);return !!frame&&origin.ordinal===0&&origin.frames.length===frame.length&&origin.frames.every((f,i)=>f.ordinal===0&&f.site===frame[i])}
  return (path:readonly string[])=>{
  if(!path.length||path.length>128||path.some(key=>typeof key!=='string'||key.length>1024))return
  const selectedRows=byPath.get(JSON.stringify(path))
  const selected=selectedRows?.[0]
  if(selectedRows?.length!==1||!selected||selected.projection!=='result'||!unique(selected)||byOccurrence.get(exactOccurrenceKey(selected))?.length!==1)return
  const call=callBySite.get(selected.site)
  if(call?.operation!=='polar'||call.arguments.length!==3)return
  const work=workBySite.get(call.id)??[]
  const actual=consumedPolar(inspectionsBySite.get(call.id)??[],call.id,selected)
  const drawn=geometryByPath.get(JSON.stringify(path))??[]
  if(work.length!==1||!sameReferenceOccurrence(work[0]!.origin,selected)||!actual||drawn.length!==1||drawn[0]?.kind!=='point'||!samePoint(drawn[0].point,actual.result))return
  const uses=usesBySite.get(call.id)??[]
  const use=uses[0],origin=use?.input
  const from=inspectionsBySite.get(call.id)?.find(row=>row.role==='from')?.value
  if(uses.length!==1||use?.role!=='from'||!sameReferenceOccurrence(use.target,selected)||!origin||!unique(origin)||origin.site===call.id||
    !['result','start','end'].includes(origin.projection)||origin.member!==undefined||origin.splitId!==undefined||
    from?.kind!=='point'||!fixedOperand(origin,from,site=>inspectionsBySite.get(site)??[]))return
  const producer=workBySite.get(origin.site)??[]
  if(producer.length!==1||!sameReferenceOccurrence({...origin,projection:'result'},producer[0]!.origin))return
  const roles=['angle','distance'] as const,operands:PrivatePolarOperand[]=[]
  for(const role of roles){
    const arg=call.arguments.find(a=>a.role===role)
    if(!arg||arg.type!=='number'||arg.value.start<0||arg.value.end<=arg.value.start)return
    if(arg.kind==='literal'&&!arg.shorthand&&!arg.numericMetadata)operands.push({role,range:arg.value,value:actual[role]})
  }
  if(!operands.length||operands.length===2&&operands[0]!.range.start<operands[1]!.range.end&&operands[1]!.range.start<operands[0]!.range.end)return
  return {selected,origin,from:actual.from,result:actual.result,original:{angle:actual.angle,distance:actual.distance},operands}
  }
}

export function privatePolarEvidence(plan:SelectivePlan,receipt:DemandReceipt,geometry:readonly CanvasGeometry[],path:readonly string[]){
  const evidence=plan.motion?undefined:polarEvidenceResolver(plan,receipt,geometry)?.(path)
  return evidence&&!(evidence.operands.length===1&&evidence.operands[0]!.role==='angle'&&evidence.original.distance===0)?evidence:undefined
}
export function privatePolarRoster(plan:SelectivePlan,receipt:DemandReceipt,geometry:readonly CanvasGeometry[]){
  if(plan.motion)return []
  const resolve=polarEvidenceResolver(plan,receipt,geometry)
  return resolve?receipt.outputs.filter(output=>{const evidence=resolve(output.path);return !!evidence&&!(evidence.operands.length===1&&evidence.operands[0]!.role==='angle'&&evidence.original.distance===0)}).map(output=>output.path):[]
}
export type PrivatePolarEvidence=NonNullable<ReturnType<typeof privatePolarEvidence>>

// Exact current predecessor and actual frame evidence. A fixed expression
// remains fixed (including its consumed value), independent of writable roles.
export function validPrivatePolarPlan(plan:SelectivePlan,prior:PrivatePolarEvidence){
  const motion=plan.motion,call=plan.sourceObservationSites?.calls.find(c=>c.id===motion?.site)
  if(!motion?.polar||call?.operation!=='polar'||motion.file!==call.file||motion.presentation||!canonicalMotionRoles(motion.operands.map(o=>o.role),'polar')||motion.site!==prior.selected.site||
    !samePath(motion.path,prior.selected.path)||!samePath(motion.frames,prior.selected.frames.map(f=>f.site))||
    motion.operands.length===1&&motion.operands[0]!.role==='angle'&&prior.original.distance===0)return false
  return motion.operands.every(operand=>{
    const available=prior.operands.find(o=>o.role===operand.role)
    return !!available&&operand.range.start===available.range.start&&operand.range.end===available.range.end&&Object.is(observedMotionNumber(operand.original),available.value)
  })
}
export function validPrivatePolarFrame(plan:SelectivePlan,receipt:DemandReceipt,geometry:readonly CanvasGeometry[],values:readonly number[],prior:PrivatePolarEvidence){
  const motion=plan.motion
  if(!motion||!validPrivatePolarPlan(plan,prior)||motion.operands.length!==values.length||!values.every(Number.isFinite))return
  const current=polarEvidenceResolver(plan,receipt,geometry)?.(motion.path)
  if(!current||!sameReferenceOccurrence(current.selected,prior.selected)||!sameReferenceOccurrence(current.origin,prior.origin)||!samePoint(current.from,prior.from))return
  for(const role of ['angle','distance'] as const){
    const index=motion.operands.findIndex(o=>o.role===role)
    if(!Object.is(current.original[role],index===-1?prior.original[role]:values[index]))return
  }
  return current
}

// Check exact changed source ranges, unchanged slots and producer/call-site
// correspondence across the independent fresh candidate. The compiler also
// checks the original complete saved file graph and exact literal edit bytes.
export function verifyPrivatePolarProposal(before:SelectivePlan,motion:SelectivePlan,after:SelectivePlan,oldReceipt:DemandReceipt,liveReceipt:DemandReceipt,newReceipt:DemandReceipt,
  oldGeometry:readonly CanvasGeometry[],liveGeometry:readonly CanvasGeometry[],newGeometry:readonly CanvasGeometry[],values:readonly number[],edits:readonly ArgumentEdit[]){
  const b=before.sourceObservationSites,a=after.sourceObservationSites,m=motion.motion
  if(!b||!a||!m?.polar||before.identity.projectId!==after.identity.projectId||before.identity.revision===after.identity.revision||before.identity.entry.file!==after.identity.entry.file||before.identity.entry.exportName!==after.identity.entry.exportName||
    before.identity.dependencies.length||after.identity.dependencies.length||!sameSummary(before.identity,motion.identity))return false
  const prior=privatePolarEvidence(before,oldReceipt,oldGeometry,m.path),current=privatePolarEvidence(after,newReceipt,newGeometry,m.path)
  const live=prior&&validPrivatePolarFrame(motion,liveReceipt,liveGeometry,values,prior)
  if(!prior||!current||!live||!sameSummary(liveGeometry,newGeometry)||!samePoint(prior.from,current.from)||!samePoint(live.result,current.result)||
    !correspondsEdits(b,a,edits,prior.selected,current.selected)||!correspondsEdits(b,a,edits,prior.origin,current.origin)||
    !Object.is(live.original.angle,current.original.angle)||!Object.is(live.original.distance,current.original.distance))return false
  const oldCall=b.calls.find(c=>c.id===prior.selected.site),newCall=a.calls.find(c=>c.id===current.selected.site)
  if(!oldCall||!newCall||oldCall.file!==m.file||newCall.file!==m.file)return false
  const sorted=[...edits].sort((x,y)=>x.range.start-y.range.start)
  if(!sorted.length||sorted.some((edit,i)=>edit.file!==m.file||i>0&&sorted[i-1]!.range.end>edit.range.start)||
    sorted.length!==m.operands.filter((o,i)=>!Object.is(observedMotionNumber(o.original),values[i])).length)return false
  for(const role of ['angle','distance'] as const){
    const oldArg=oldCall.arguments.find(arg=>arg.role===role),newArg=newCall.arguments.find(arg=>arg.role===role)
    if(!oldArg||!newArg||oldArg.kind!==newArg.kind)return false
    const changed=!Object.is(prior.original[role],current.original[role]),matches=sorted.filter(edit=>edit.range.start===oldArg.value.start&&edit.range.end===oldArg.value.end)
    if(matches.length!==(changed?1:0)||changed&&oldArg.kind!=='literal'||sorted.some(edit=>edit.range.start<oldArg.value.end&&edit.range.end>oldArg.value.start&&!matches.includes(edit)))return false
    if(changed){const edit=matches[0]!;if(!/^[+-]?\s*(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/u.test(edit.newText)||!Object.is(Number(edit.newText.replace(/\s/gu,'')),current.original[role]))return false}
    const shift=sorted.filter(edit=>edit.range.end<=oldArg.value.start).reduce((delta,edit)=>delta+edit.newText.length-edit.oldText.length,0)
    if(newArg.value.start!==oldArg.value.start+shift||newArg.value.end!==newArg.value.start+(matches[0]?.newText.length??oldArg.value.end-oldArg.value.start))return false
  }
  // All source call shapes still correspond, including unread potential
  // instances. Unrelated source-file hashes must not change.
  if(b.calls.length!==a.calls.length)return false
  const index=indexCallsAfterEdits(a,sorted),mapped=new Set<string>(),calls=new Map(a.calls.map(call=>[call.id,call]))
  for(const call of b.calls){const id=index(call),next=id&&calls.get(id);if(!id||!next||mapped.has(id)||call.file!==m.file&&call.fileHash!==next.fileHash)return false;mapped.add(id)}
  return true
}
