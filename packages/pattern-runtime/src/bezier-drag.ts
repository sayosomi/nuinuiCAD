import type { BezierDragTarget, BezierDragValues, BezierHandle, CanvasCubic, CanvasGeometry, CanvasPosition, SourceInspection, SourceOutput } from '@nuinuicad/sdk/development'
import { sameReferenceOccurrence } from './source-occurrence.ts'

export type BezierSelection = Readonly<{
  handle:BezierHandle
  outputs:readonly SourceOutput[]
  geometry:readonly CanvasGeometry[]
}>
export type BezierTopology = BezierDragTarget & {
  segments:readonly CanvasCubic[]
  anchor:CanvasPosition
  control:CanvasPosition
  segmentIndex:number
  controlKey:'control1'|'control2'
}

function samePoint(a:CanvasPosition,b:CanvasPosition){return a.x===b.x&&a.y===b.y}
function samePath(a:readonly string[],b:readonly string[]){return a.length===b.length&&a.every((key,i)=>key===b[i])}
function curveAt(geometry:readonly CanvasGeometry[],path:readonly string[]){
  const curves=geometry.filter(row=>samePath(row.path,path))
  return curves.length===1&&curves[0]?.kind==='bezier'?curves[0].segments:undefined
}

// The handle key is the exact SDK length role. The two sides of a knot
// deliberately share one angle role and one anchor.
export function consumedBezier(rows:readonly SourceInspection[],output:SourceOutput,{outputs,geometry}:Omit<BezierSelection,'handle'>){
  const segments=curveAt(geometry,output.path)
  if(!segments?.length||output.ordinal!==0||output.projection!=='result'||output.member!==undefined)return
  const matches=outputs.filter(o=>samePath(o.path,output.path)||o.site===output.site&&o.projection==='result')
  if(matches.length!==1||!samePath(matches[0]!.path,output.path)||!sameReferenceOccurrence(matches[0]!,output))return
  const inputs=rows.filter(row=>row.target.site===output.site)
  if(inputs.length!==7+4*(segments.length-1)||inputs.some(row=>!sameReferenceOccurrence(row.target,output)))return
  const values=new Map(inputs.map(row=>[row.role,row.value]))
  const result=values.get('result')
  if(result?.kind!=='path'||result.pathKind!=='bezier'||!samePoint(result.start,segments[0]!.start)||!samePoint(result.end,segments.at(-1)!.end))return
  const operands:Record<string,number|CanvasPosition>={}
  function anchor(role:string,point:CanvasPosition){
    const v=values.get(role)
    if(v?.kind!=='point'||!samePoint(v.point,point)||![point.x,point.y].every(Number.isFinite))return false
    operands[role]=v.point
    return true
  }
  function number(role:string){
    const v=values.get(role)
    if(v?.kind!=='number'||!Number.isFinite(v.value))return false
    operands[role]=v.value
    return true
  }
  if(!anchor('start',result.start)||!anchor('end',result.end)||!['startAngle','startLength','endAngle','endLength'].every(number))return
  for(const [i,s] of segments.entries()){
    if(![s.control1.x,s.control1.y,s.control2.x,s.control2.y].every(Number.isFinite))return
    if(i===segments.length-1)break
    const prefix=`intermediates[${i}].`
    if(!samePoint(s.end,segments[i+1]!.start)||!anchor(prefix+'point',s.end)
      ||!['angle','incoming','outgoing'].every(key=>number(prefix+key)))return
  }
  // Build the shared proof once, including the complete fixed input set.
  const descriptor=(handle:BezierHandle,angleRole:string,anchorRole:string,segmentIndex:number,controlKey:'control1'|'control2')=>({
    handle,angleRole,anchorRole,operands,segments,segmentIndex,controlKey,
    original:{angle:operands[angleRole] as number,length:operands[handle] as number},
    anchor:operands[anchorRole] as CanvasPosition,control:segments[segmentIndex]![controlKey]
  })
  const handles=[descriptor('startLength','startAngle','start',0,'control1'),
    descriptor('endLength','endAngle','end',segments.length-1,'control2')]
  for(let i=0;i<segments.length-1;i++){
    const prefix=`intermediates[${i}].` as const
    handles.push(descriptor(`${prefix}incoming`,prefix+'angle',prefix+'point',i,'control2'),
      descriptor(`${prefix}outgoing`,prefix+'angle',prefix+'point',i+1,'control1'))
  }
  return handles
}

export function sameBezierFrame(target:BezierTopology,values:BezierDragValues,geometry:readonly CanvasGeometry[],expected?:readonly CanvasGeometry[]){
  const actual=curveAt(geometry,target.outputPath)
  const final=expected&&curveAt(expected,target.outputPath)
  if(!actual||actual.length!==target.segments.length||expected&&final?.length!==actual.length)return false
  const rotate=!Object.is(values.angle,target.operands[target.angleRole])
  const resize=!Object.is(values.length,target.operands[target.handle])
  const shared=target.handle.startsWith('intermediates[')
  const knot=target.segmentIndex+(target.controlKey==='control2'?1:0)
  return actual.every((s,i)=>{
    const base=target.segments[i]!,verified=final?.[i]
    return samePoint(s.start,base.start)&&samePoint(s.end,base.end)
      &&(!verified||samePoint(s.start,verified.start)&&samePoint(s.end,verified.end)
        &&samePoint(s.control1,verified.control1)&&samePoint(s.control2,verified.control2))
      &&(['control1','control2'] as const).every(key=>samePoint(s[key],base[key])
        ||(rotate||resize)&&i===target.segmentIndex&&key===target.controlKey
        ||rotate&&shared&&i+(key==='control2'?1:0)===knot)
  })
}
