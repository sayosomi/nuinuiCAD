import type {CanvasGeometry,DemandReceipt,SourceInspection,SourceOutput} from '@nuinuicad/sdk/development'
import {canonicalMotionRoles,observedMotionNumber,type SelectivePlan} from './contracts.ts'
import {sameReferenceOccurrence} from './source-occurrence.ts'
import {directMotionReceipt,directMotionProposalScope,verifyDirectMotionEdits,sameMotionPath as samePath,sameMotionPoint as samePoint} from './direct-motion-receipt.ts'
import {correspondsEdits} from './reference-pick.ts'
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

export type PrivatePolarOperand=Readonly<{role:'angle'|'distance';range:Span;value:number}>

// Internal read-only target evidence. The owning PatternSession must first
// admit the actual normal demand receipt. This does not mint a drag target,
// compiler motion plan, source edit, or transferable navigation authority.
function polarEvidenceResolver(plan:SelectivePlan,receipt:DemandReceipt,geometry:readonly CanvasGeometry[]){
  const index=directMotionReceipt(plan,receipt,geometry,'polar')
  if(!index)return
  return (path:readonly string[])=>{
  const target=index.target(path)
  if(!target)return
  const {selected,call,rows,uses}=target,actual=consumedPolar(rows,call.id,selected),use=uses[0],origin=use?.input
  if(!actual||uses.length!==1||!origin||!index.fixedPoint(selected,'from',origin))return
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
  if(!b||!a||!m?.polar||!directMotionProposalScope(before,motion,after))return false
  const prior=privatePolarEvidence(before,oldReceipt,oldGeometry,m.path),current=privatePolarEvidence(after,newReceipt,newGeometry,m.path)
  const live=prior&&validPrivatePolarFrame(motion,liveReceipt,liveGeometry,values,prior)
  return !!prior&&!!current&&!!live&&sameSummary(liveGeometry,newGeometry)&&samePoint(prior.from,current.from)&&samePoint(live.result,current.result)&&
    correspondsEdits(b,a,edits,prior.origin,current.origin)&&Object.is(live.original.angle,current.original.angle)&&Object.is(live.original.distance,current.original.distance)&&
    verifyDirectMotionEdits(before,motion,after,prior.selected,current.selected,prior.original,current.original,['angle','distance'],values,edits)
}
