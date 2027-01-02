import type {CanvasGeometry,DemandReceipt} from '@nuinuicad/sdk/development'
import {canonicalMotionRoles,observedMotionNumber,type SelectivePlan} from './contracts.ts'
import {directMotionReceipt,directMotionProposalScope,verifyDirectMotionEdits,sameMotionPath,sameMotionPoint} from './direct-motion-receipt.ts'
import {sameReferenceOccurrence} from './source-occurrence.ts'
import {consumedStation} from './station-drag.ts'
import {correspondsEdits} from './reference-pick.ts'
import {sameSummary} from './scalar-invocation.ts'
import type {ArgumentEdit} from './source-sites.ts'

// A direct distance/ratio between two exact existing Point occurrences.
// Reuse the ordinary consumed station evidence and the private current
// publication's indexed native producer custody. No path-interior claim.
function betweenResolver(plan:SelectivePlan,receipt:DemandReceipt,geometry:readonly CanvasGeometry[]){
  const index=directMotionReceipt(plan,receipt,geometry,'between')
  if(!index)return
  return (path:readonly string[])=>{
    const target=index.target(path)
    if(!target)return
    const {selected,call,rows,result,uses}=target
    const args=call.arguments.filter(arg=>arg.role==='distance'||arg.role==='ratio'),arg=args[0]
    if(args.length!==1||!arg||arg.kind!=='literal'||arg.type!=='number'||arg.shorthand||arg.numericMetadata||arg.value.start<0||arg.value.end<=arg.value.start)return
    const mode=arg.role==='distance'?'distance':'ratio'
    const actual=consumedStation(rows,'between',mode,index.inspections)
    if(!actual||actual.geometry.kind!=='segment'||!sameReferenceOccurrence(actual.occurrence,selected)||uses.length!==2||actual.origins.length!==2||
      sameReferenceOccurrence(actual.origins[0]!,actual.origins[1]!)||!index.fixedPoint(selected,'start',actual.origins[0]!)||!index.fixedPoint(selected,'end',actual.origins[1]!))return
    return {selected,origins:actual.origins,geometry:actual.geometry,length:actual.length,mode,result,original:actual.original,operand:{role:mode,range:arg.value,value:actual.original.station}}
  }
}
export function privateBetweenEvidence(plan:SelectivePlan,receipt:DemandReceipt,geometry:readonly CanvasGeometry[],path:readonly string[]){
  return plan.motion?undefined:betweenResolver(plan,receipt,geometry)?.(path)
}
export function privateBetweenRoster(plan:SelectivePlan,receipt:DemandReceipt,geometry:readonly CanvasGeometry[]){
  if(plan.motion)return []
  const resolve=betweenResolver(plan,receipt,geometry)
  return resolve?receipt.outputs.filter(output=>!!resolve(output.path)).map(output=>output.path):[]
}
export type PrivateBetweenEvidence=NonNullable<ReturnType<typeof privateBetweenEvidence>>
export function validPrivateBetweenPlan(plan:SelectivePlan,prior:PrivateBetweenEvidence){
  const motion=plan.motion,call=plan.sourceObservationSites?.calls.find(c=>c.id===motion?.site),operand=motion?.operands[0]
  return !!motion?.between&&!motion.polar&&!motion.presentation&&call?.operation==='between'&&motion.file===call.file&&canonicalMotionRoles(motion.operands.map(o=>o.role),'between')&&
    motion.site===prior.selected.site&&sameMotionPath(motion.path,prior.selected.path)&&sameMotionPath(motion.frames,prior.selected.frames.map(f=>f.site))&&!!operand&&
    operand.role===prior.mode&&operand.range.start===prior.operand.range.start&&operand.range.end===prior.operand.range.end&&Object.is(observedMotionNumber(operand.original),prior.original.station)
}
export function validPrivateBetweenFrame(plan:SelectivePlan,receipt:DemandReceipt,geometry:readonly CanvasGeometry[],values:readonly number[],prior:PrivateBetweenEvidence){
  if(!plan.motion||!validPrivateBetweenPlan(plan,prior)||values.length!==1||!Number.isFinite(values[0]))return
  const current=betweenResolver(plan,receipt,geometry)?.(plan.motion.path)
  if(!current||!sameReferenceOccurrence(current.selected,prior.selected)||current.mode!==prior.mode||!Object.is(current.length,prior.length)||
    !current.origins.every((origin,i)=>sameReferenceOccurrence(origin,prior.origins[i]!))||!sameMotionPoint(current.geometry.start,prior.geometry.start)||!sameMotionPoint(current.geometry.end,prior.geometry.end)||
    !Object.is(current.original.station,values[0]))return
  return current
}
export function verifyPrivateBetweenProposal(before:SelectivePlan,motion:SelectivePlan,after:SelectivePlan,oldReceipt:DemandReceipt,liveReceipt:DemandReceipt,newReceipt:DemandReceipt,
  oldGeometry:readonly CanvasGeometry[],liveGeometry:readonly CanvasGeometry[],newGeometry:readonly CanvasGeometry[],values:readonly number[],edits:readonly ArgumentEdit[]){
  const b=before.sourceObservationSites,a=after.sourceObservationSites,m=motion.motion
  if(!b||!a||!m?.between||!directMotionProposalScope(before,motion,after))return false
  const prior=privateBetweenEvidence(before,oldReceipt,oldGeometry,m.path),current=privateBetweenEvidence(after,newReceipt,newGeometry,m.path)
  const live=prior&&validPrivateBetweenFrame(motion,liveReceipt,liveGeometry,values,prior)
  return !!prior&&!!current&&!!live&&sameSummary(liveGeometry,newGeometry)&&sameMotionPoint(live.result,current.result)&&current.mode===prior.mode&&Object.is(current.length,prior.length)&&
    sameMotionPoint(current.geometry.start,prior.geometry.start)&&sameMotionPoint(current.geometry.end,prior.geometry.end)&&prior.origins.every((origin,i)=>correspondsEdits(b,a,edits,origin,current.origins[i]!))&&
    Object.is(live.original.station,current.original.station)&&verifyDirectMotionEdits(before,motion,after,prior.selected,current.selected,{[prior.mode]:prior.original.station},{[current.mode]:current.original.station},[prior.mode],values,edits)
}
