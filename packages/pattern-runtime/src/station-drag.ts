import type { InspectionValue, SourceInspection, SourceOccurrence, StationGeometry } from '@nuinuicad/sdk/development'
import { sameSummary } from './scalar-invocation.ts'
import { validCanvasGeometry } from './canvas-geometry.ts'
import { sameReferenceOccurrence } from './source-occurrence.ts'

export function validStationPath(raw:unknown):raw is StationGeometry{
  if(!raw||typeof raw!=='object')return false
  const g=raw as StationGeometry
  if(!Array.isArray(g.path)||g.path.length)return false
  // Hidden paths have no serialized output. Check their primitive data with
  // the same transport validator, then bind to the consumed summary below.
  const selected=g.kind==='bezier'&&Array.isArray(g.segments)?{kind:g.kind,start:g.segments[0]?.start,end:g.segments.at(-1)?.end}
    :g.kind==='arc'?{...g,direction:g.sweepAngleDeg<0?'clockwise':'counterclockwise'}
    :'startTangentAngleDeg' in g?{...g,startAngleDeg:g.startTangentAngleDeg,endAngleDeg:g.endTangentAngleDeg}:g
  // Existing retained offset extraction can express an arc across the
  // angular seam with its raw start one turn outside the display interval.
  // The Canvas validator owns the normalized presentation contract; keep
  // the actual unnormalized operand for station math and equality.
  const presentation=g.kind==='joinedPath'&&g.offsetDerived&&Array.isArray(g.segments)
    ?{...g,segments:g.segments.map(segment=>segment.kind==='arc'
      ?{...segment,startAngleDeg:segment.startAngleDeg<0?segment.startAngleDeg+360:segment.startAngleDeg>360?segment.startAngleDeg-360:segment.startAngleDeg}:segment)}
    :g
  return validCanvasGeometry(selected,[presentation])
}

export function consumedStation(rows:readonly SourceInspection[],operation:'onLine'|'between',mode:'distance'|'ratio',checkedPaths=new WeakSet<object>()){
  const occurrence=rows[0]?.target
  if(rows.length!==4||!occurrence||occurrence.projection!=='result'||occurrence.ordinal!==0
    ||rows.some(row=>!sameReferenceOccurrence(row.target,occurrence)))return
  const get=(role:string)=>rows.find(row=>row.role===role)?.value
  const amount=get(mode),result=rows.find(row=>row.role==='result')
  if(amount?.kind!=='number'||!Number.isFinite(amount.value)||result?.value.kind!=='point')return
  const original={station:amount.value}
  if(operation==='between'){
    const a=get('start'),b=get('end'),origins=result.betweenSources
    if(a?.kind!=='point'||b?.kind!=='point'||origins?.length!==2||!origins[0]||!origins[1])return
    const start=a.point,end=b.point,length=Math.hypot(end.x-start.x,end.y-start.y)
    if(!Number.isFinite(length)||length<=0)return
    return {occurrence,original,mode,from:'start' as const,length,geometry:{kind:'segment' as const,path:[],start,end},origins:[origins[0],origins[1]]}
  }
  const path=get('path'),from=get('from'),geometry=result.onLinePath,origin=result.onLineSource
  if(!origin||!geometry||from?.kind!=='choice'||from.value!=='start'&&from.value!=='end'||!matchesPath(path,geometry,checkedPaths))return
  return {occurrence,original,mode,from:from.value,length:path.length,geometry,origins:[origin] as SourceOccurrence[]}
}

function matchesPath(path:InspectionValue|undefined,geometry:StationGeometry,checkedPaths:WeakSet<object>):path is Extract<InspectionValue,{kind:'path'}>{
  if(!checkedPaths.has(geometry)&&!validStationPath(geometry)||path?.kind!=='path'||path.pathKind!==geometry.kind||!Number.isFinite(path.length)||path.length<=0
    ||'length' in geometry&&geometry.length!==path.length)return false
  const start=geometry.kind==='bezier'?geometry.segments[0]!.start:geometry.start
  const end=geometry.kind==='bezier'?geometry.segments.at(-1)!.end:geometry.end
  if(start.x!==path.start.x||start.y!==path.start.y||end.x!==path.end.x||end.y!==path.end.y)return false
  if(!checkedPaths.has(geometry)&&'segments' in geometry&&geometry.segments.some((s,i)=>{
    const previous=geometry.segments[i-1]
    return 'length' in s&&s.length<=0||previous&&Math.hypot(previous.end.x-s.start.x,previous.end.y-s.start.y)>1e-9
  }))return false
  checkedPaths.add(geometry)
  return true
}

function tangentOperands(rows:readonly SourceInspection[],producerRows:(site:string)=>readonly SourceInspection[],checkedPaths=new WeakSet<object>()){
  const result=rows.find(row=>row.role==='result'),motion=result?.tangentMotion??result?.curveSideInputs,occurrence=result?.target
  if(rows.length!==5||!motion||!occurrence||occurrence.projection!=='result'||occurrence.ordinal!==0||result.value.kind!=='point'
    ||rows.some(row=>!sameReferenceOccurrence(row.target,occurrence))||result.tangentMotion&&result.curveSideInputs)return
  const get=(role:string)=>rows.find(row=>row.role===role)?.value
  const base=get('base'),distance=get('distance')
  if(base?.kind!=='point'||distance?.kind!=='number'
    ||![base.point.x,base.point.y,distance.value].every(Number.isFinite)
    ||!matchesPath(get('line'),motion.geometry,checkedPaths))return
  for(const role of ['line','base'] as const){
    const origin=motion[role]
    if(!origin)return
    const producers=producerRows(origin.site).filter(row=>row.role==='result'&&sameReferenceOccurrence(row.target,origin))
    if(producers.length!==1||!sameSummary(producers[0]!.value,get(role)))return
  }
  return {occurrence,distance:distance.value,base:base.point,geometry:motion.geometry,origins:[motion.line,motion.base]}
}

export function consumedTangent(...args:Parameters<typeof tangentOperands>){
  const rows=args[0],angle=rows.find(row=>row.role==='angle')?.value
  const motion=rows.find(row=>row.role==='result')?.tangentMotion
  if(!motion||!Number.isFinite(motion.tangentAngleDeg)||angle?.kind!=='number'||!Number.isFinite(angle.value))return
  const operands=tangentOperands(...args)
  if(!operands)return
  const {distance,...fixed}=operands
  return {...fixed,original:{angle:angle.value,distance},tangentAngleDeg:motion.tangentAngleDeg}
}

export function consumedCurveSide(...args:Parameters<typeof tangentOperands>){
  const rows=args[0],side=rows.find(row=>row.role==='curveSide')?.value
  if(!rows.find(row=>row.role==='result')?.curveSideInputs||side?.kind!=='choice'
    ||side.value!=='convex'&&side.value!=='concave')return
  const operands=tangentOperands(...args)
  if(!operands||operands.geometry.kind!=='bezier'&&operands.geometry.kind!=='joinedPath')return
  const {distance,...fixed}=operands
  return {...fixed,original:{distance},curveSide:side.value} as const
}
