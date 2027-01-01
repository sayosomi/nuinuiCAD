import type {DemandReceipt,CanvasGeometry,SourceOutput} from '@nuinuicad/sdk/development'
import type {SelectivePlan,SelectiveMotionPlan} from './contracts.ts'
import {sameReferenceOccurrence} from './source-occurrence.ts'
import {siteAfterEdits} from './reference-pick.ts'
import type {ArgumentEdit} from './source-sites.ts'
import {observedSourceOutputs} from './demand-source-observation.ts'

const samePath=(a:readonly string[],b:readonly string[])=>a.length===b.length&&a.every((key,index)=>key===b[index])

// This verifies only a transient private publication. It cannot certify a
// Source write, and it requires the actual existing observed construction
// and operand rather than just accepting an echoed motion value.
export function validSelectiveMotionFrame(plan:SelectivePlan,receipt:DemandReceipt,value:number,geometry:readonly CanvasGeometry[]):boolean{
  const motion=plan.motion,sites=plan.sourceObservationSites,observation=receipt.sourceObservation
  if(!motion||!sites||!observation||!Number.isFinite(value)||!Array.isArray(motion.path)||!motion.path.length)return false
  const call=sites.calls.find(c=>c.id===motion.site&&c.file===motion.file&&(c.operation==='point'||c.operation==='offset'))
  const frame=plan.sourceUniquePaths?.find(row=>row.site===motion.site)
  if(!call||!frame||!samePath(frame.frames,motion.frames)||
    !(call.operation==='point'?['x','y']:['dx','dy']).includes(motion.role)||
    !call.arguments.some(arg=>arg.role===motion.role&&arg.value.start===motion.range.start&&arg.value.end===motion.range.end))return false
  const work=receipt.work.filter(row=>row.site===motion.site)
  const outputs=observedSourceOutputs(receipt)?.filter(row=>samePath(row.path,motion.path))??[]
  const drawn=geometry.filter(row=>samePath(row.path,motion.path))
  if(work.length!==1||outputs.length!==1||drawn.length!==1||drawn[0]!.kind!=='point')return false
  const selected=outputs[0]!
  if(selected.site!==motion.site||selected.projection!=='result'||
    !samePath(selected.frames.map(f=>f.site),frame.frames)||!sameReferenceOccurrence(work[0]!.origin,selected))return false
  const consumed=observation.inspections.filter(row=>row.target.site===motion.site&&row.role===motion.role)
  return consumed.length===1&&sameReferenceOccurrence(consumed[0]!.target,selected)&&
    consumed[0]!.value.kind==='number'&&Object.is(consumed[0]!.value.value,value)
}


// Both before and after must be ordinary *private selective* publications
// of actual original / edited source, not a transient motion reply. The
// caller still checks the source edit itself against the compiler.
export function verifySelectiveCartesianProposal(before:SelectivePlan,after:SelectivePlan,oldReceipt:DemandReceipt,newReceipt:DemandReceipt,
  edit:ArgumentEdit,selected:SourceOutput,role:SelectiveMotionPlan['role'],original:number,value:number,oldGeometry:readonly CanvasGeometry[],newGeometry:readonly CanvasGeometry[]):boolean{
  const b=before.sourceObservationSites,a=after.sourceObservationSites
  if(before.motion||after.motion||!b||!a||oldReceipt.identity!==JSON.stringify(before.identity)||newReceipt.identity!==JSON.stringify(after.identity))return false
  const next=siteAfterEdits(b,a,[edit],selected.site)
  const old=observedSourceOutputs(oldReceipt)?.filter(output=>samePath(output.path,selected.path)&&sameReferenceOccurrence(output,selected))
  if(!next||old?.length!==1)return false
  const motion=(plan:SelectivePlan,site:string,v:number):SelectiveMotionPlan|undefined=>{
    const call=plan.sourceObservationSites?.calls.find(c=>c.id===site&&c.file===edit.file)
    const arg=call?.arguments.find(a=>a.role===role),frames=plan.sourceUniquePaths?.find(row=>row.site===site)
    if(!call||!arg||!frames)return
    return {site,role,path:selected.path,frames:frames.frames,file:call.file,range:arg.value,original:Object.is(v,-0)?'-0':v}
  }
  const first=motion(before,selected.site,original),last=motion(after,next,value)
  return !!first&&!!last&&first.range.start===edit.range.start&&first.range.end===edit.range.end&&
    validSelectiveMotionFrame({...before,motion:first},oldReceipt,original,oldGeometry)&&
    validSelectiveMotionFrame({...after,motion:last},newReceipt,value,newGeometry)
}
