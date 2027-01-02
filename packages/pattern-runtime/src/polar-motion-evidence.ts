import type {CanvasGeometry,DemandReceipt,SourceInspection,SourceOutput,SourceOccurrence} from '@nuinuicad/sdk/development'
import type {SelectivePlan} from './contracts.ts'
import {sameReferenceOccurrence} from './source-occurrence.ts'
import {observedSourceOutputs} from './demand-source-observation.ts'
import {privateDemandCartesianMotionGraph} from './source-operation.ts'
import {fixedOperand} from './station-drag.ts'
import type {Span} from './source-sites.ts'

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
const unique=(plan:SelectivePlan,origin:SourceOccurrence)=>{
  const frame=plan.sourceUniquePaths?.find(row=>row.site===origin.site)
  return !!frame&&origin.ordinal===0&&origin.frames.length===frame.frames.length&&origin.frames.every((f,i)=>f.ordinal===0&&f.site===frame.frames[i])
}
export type PrivatePolarOperand=Readonly<{role:'angle'|'distance';range:Span;value:number}>

// Internal read-only target evidence. The owning PatternSession must first
// admit the actual normal demand receipt. This does not mint a drag target,
// compiler motion plan, source edit, or transferable navigation authority.
export function privatePolarEvidence(plan:SelectivePlan,receipt:DemandReceipt,geometry:readonly CanvasGeometry[],path:readonly string[]){
  const sites=plan.sourceObservationSites,packet=receipt.sourceObservation
  if(!sites||!packet||plan.motion||plan.presentationSites||plan.sourceGroups?.length||plan.styleRevision||
    !privateDemandCartesianMotionGraph(sites,false)||receipt.identity!==JSON.stringify(plan.identity)||!path.length||path.length>128||path.some(key=>typeof key!=='string'||key.length>1024))return
  const outputs=observedSourceOutputs(receipt)
  const selectedRows=outputs?.filter(row=>samePath(row.path,path))
  const selected=selectedRows?.[0]
  if(selectedRows?.length!==1||!selected||selected.projection!=='result'||!unique(plan,selected)||outputs?.some(row=>row!==selected&&sameReferenceOccurrence(row,selected)))return
  const call=sites.calls.find(row=>row.id===selected.site&&row.operation==='polar')
  if(!call||call.arguments.length!==3)return
  const work=receipt.work.filter(row=>row.site===call.id)
  const actual=consumedPolar(packet.inspections,call.id,selected)
  const drawn=geometry.filter(row=>samePath(row.path,path))
  if(work.length!==1||!sameReferenceOccurrence(work[0]!.origin,selected)||!actual||drawn.length!==1||drawn[0]?.kind!=='point'||!samePoint(drawn[0].point,actual.result))return
  const uses=receipt.inputs.filter(row=>row.target.site===call.id)
  const use=uses[0],origin=use?.input
  const from=packet.inspections.find(row=>row.target.site===call.id&&row.role==='from')?.value
  if(uses.length!==1||use?.role!=='from'||!sameReferenceOccurrence(use.target,selected)||!origin||!unique(plan,origin)||origin.site===call.id||
    !['result','start','end'].includes(origin.projection)||origin.member!==undefined||origin.splitId!==undefined||
    from?.kind!=='point'||!fixedOperand(origin,from,site=>packet.inspections.filter(row=>row.target.site===site)))return
  const producer=receipt.work.filter(row=>row.site===origin.site)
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
