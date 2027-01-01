import type { BezierDragValues, PolarDragValues, CurveSideStepValues, StationDragValues, StationGeometry, SourceInspection, SourceOccurrence } from '@nuinuicad/sdk/development'
import type { CertifiedBezierDragTarget, CertifiedPolarDragTarget, CertifiedCurveSideStepTarget, CertifiedStationDragTarget, CertifiedTangentDragTarget } from '../../packages/pattern-runtime/src/drag-target'

// VS Code's webview message bridge serializes numerical -0 as 0. Preserve
// the sign only for the exact polar operands and origin consumed by the
// existing drag proof. Ordinary numeric geometry is otherwise unchanged.
type ZeroComponent='value'|'x'|'y'
type InspectionZero=Readonly<{row:number;component:ZeroComponent}>
type TangentRowReceipt=Readonly<{row:number;line:SourceOccurrence;base:SourceOccurrence;tangentAngleDeg:number;negativeZero:boolean}>
type CurveSideRowReceipt=Readonly<{row:number;line:SourceOccurrence;base:SourceOccurrence}>
type StationPathReceipt=Readonly<{geometry:string;rows:readonly number[];tangentRows?:readonly TangentRowReceipt[];curveSideRows?:readonly CurveSideRowReceipt[]}>
export type PolarInspectionReceipt=Readonly<{rows:readonly SourceInspection[];zeros:readonly InspectionZero[];stationPaths?:readonly StationPathReceipt[]}>
// Station path evidence contains only fixed discriminants, numeric geometry
// and an empty display path. Retain negative zero and share each canonical
// operand once over the JSON bridge even when many points consume it.
const encodeStationGeometry=(geometry:StationGeometry):string=>JSON.stringify(geometry,(_,value)=>Object.is(value,-0)?'-0':value)
function decodeStationGeometry(text:string):StationGeometry|undefined{
  if(typeof text!=='string'||text.length>2*1024*1024)return
  try{
    const value=JSON.parse(text,(_,v)=>v==='-0'?-0:v)
    if(value&&Array.isArray(value.path)&&value.path.length===0&&['segment','arc','bezier','polyline','joinedPath','offsetLine'].includes(value.kind))return value
  }catch{/* malformed receipt */}
}
type TangentZero=PolarMotionZero|'baseX'|'baseY'|'tangentAngleDeg'
export type TangentTargetReceipt=Readonly<{geometry:string;zeros:readonly TangentZero[]}>
export function tangentTargetReceipt(target:CertifiedTangentDragTarget):TangentTargetReceipt{
  const zeros:TangentZero[]=[...motionZeros(target.original)]
  if(Object.is(target.base.x,-0))zeros.push('baseX')
  if(Object.is(target.base.y,-0))zeros.push('baseY')
  if(Object.is(target.tangentAngleDeg,-0))zeros.push('tangentAngleDeg')
  return {geometry:encodeStationGeometry(target.geometry),zeros}
}
export function restoreTangentTarget(target:CertifiedTangentDragTarget,receipt:TangentTargetReceipt|undefined):CertifiedTangentDragTarget|undefined{
  if(!receipt||!Array.isArray(receipt.zeros)||new Set(receipt.zeros).size!==receipt.zeros.length||
    receipt.zeros.some(key=>!['distance','angle','baseX','baseY','tangentAngleDeg'].includes(key)))return
  const geometry=decodeStationGeometry(receipt.geometry)
  if(!geometry||JSON.stringify(geometry)!==JSON.stringify(target.geometry))return
  if(receipt.zeros.includes('baseX')&&target.base.x!==0||receipt.zeros.includes('baseY')&&target.base.y!==0||
    receipt.zeros.includes('tangentAngleDeg')&&target.tangentAngleDeg!==0)return
  const original=restoreMotionZeros(target.original,receipt.zeros.filter((key):key is PolarMotionZero=>key==='angle'||key==='distance'))
  if(!original)return
  return {...target,geometry,original,base:{x:receipt.zeros.includes('baseX')?-0:target.base.x,y:receipt.zeros.includes('baseY')?-0:target.base.y},
    tangentAngleDeg:receipt.zeros.includes('tangentAngleDeg')?-0:target.tangentAngleDeg}
}
export type CurveSideStepReceipt=Readonly<{geometry:string;zeros:readonly ('distance'|'baseX'|'baseY')[]}>
export function curveSideStepReceipt(target:CertifiedCurveSideStepTarget):CurveSideStepReceipt{
  const zeros:('distance'|'baseX'|'baseY')[]=[]
  if(Object.is(target.original.distance,-0))zeros.push('distance')
  if(Object.is(target.base.x,-0))zeros.push('baseX')
  if(Object.is(target.base.y,-0))zeros.push('baseY')
  return {geometry:encodeStationGeometry(target.geometry),zeros}
}
export function restoreCurveSideStepTarget(target:CertifiedCurveSideStepTarget,receipt:CurveSideStepReceipt|undefined):CertifiedCurveSideStepTarget|undefined{
  if(!receipt||!Array.isArray(receipt.zeros)||new Set(receipt.zeros).size!==receipt.zeros.length||receipt.zeros.some(key=>!['distance','baseX','baseY'].includes(key)))return
  const geometry=decodeStationGeometry(receipt.geometry)
  if(!geometry||JSON.stringify(geometry)!==JSON.stringify(target.geometry))return
  if(receipt.zeros.includes('distance')&&target.original.distance!==0||receipt.zeros.includes('baseX')&&target.base.x!==0||receipt.zeros.includes('baseY')&&target.base.y!==0)return
  return {...target,geometry,original:{...target.original,distance:receipt.zeros.includes('distance')?-0:target.original.distance},base:{x:receipt.zeros.includes('baseX')?-0:target.base.x,y:receipt.zeros.includes('baseY')?-0:target.base.y}}
}
export function restoreCurveSideStepMotion(values:CurveSideStepValues,negativeZero:boolean|undefined):CurveSideStepValues|undefined{
  if(typeof negativeZero!=='boolean'||negativeZero&&values.distance!==0||!Number.isFinite(values.distance))return
  if(Object.keys(values).length!==('curveSide' in values?2:1)||!Object.hasOwn(values,'distance')
    ||'curveSide' in values&&(!Object.hasOwn(values,'curveSide')||values.curveSide!=='convex'&&values.curveSide!=='concave'))return
  return {...values,distance:negativeZero?-0:values.distance}
}
export function steppedCurveSide(original:CurveSideStepValues,delta:number):CurveSideStepValues{
  if(!original.curveSide)return {distance:delta===0?original.distance:original.distance+delta}
  return delta%2===0?original:{distance:original.distance,curveSide:original.curveSide==='convex'?'concave':'convex'}
}
export type StationTargetReceipt=Readonly<{geometry:string;negativeZero:boolean}>
export const stationTargetReceipt=(target:CertifiedStationDragTarget):StationTargetReceipt=>({geometry:encodeStationGeometry(target.geometry),negativeZero:Object.is(target.original.station,-0)})
export function restoreStationTarget(target:CertifiedStationDragTarget,receipt:StationTargetReceipt|undefined):CertifiedStationDragTarget|undefined{
  if(!receipt||typeof receipt.negativeZero!=='boolean'||receipt.negativeZero&&target.original.station!==0)return
  const geometry=decodeStationGeometry(receipt.geometry)
  if(!geometry||JSON.stringify(geometry)!==JSON.stringify(target.geometry))return
  return {...target,geometry,original:{station:receipt.negativeZero?-0:target.original.station}}
}
export function restoreStationMotion(values:StationDragValues,negativeZero:boolean|undefined):StationDragValues|undefined{
  if(typeof negativeZero!=='boolean'||negativeZero&&values.station!==0||!Number.isFinite(values.station))return
  return {station:negativeZero?-0:values.station}
}
export type PolarMotionZero='angle'|'distance'
export type PolarTargetZero=PolarMotionZero|'fromX'|'fromY'

// Exact producer result receipts accompany station operands even when their
// source geometry is hidden. A site index is only a filter; the compiler
// still requires the full actual source occurrence.
export function dragInspectionRows(rows:readonly SourceInspection[]|undefined,sites:ReadonlySet<string>):readonly SourceInspection[]|undefined{
  if(!rows)return
  const origins=new Set<string>()
  for(const row of rows)if(sites.has(row.target.site)){
    if(row.onLineSource)origins.add(row.onLineSource.site)
    if(row.tangentMotion){origins.add(row.tangentMotion.line.site);origins.add(row.tangentMotion.base.site)}
    if(row.curveSideInputs){origins.add(row.curveSideInputs.line.site);origins.add(row.curveSideInputs.base.site)}
    for(const origin of row.betweenSources??[])if(origin)origins.add(origin.site)
  }
  return rows.filter(row=>sites.has(row.target.site)||row.role==='result'&&origins.has(row.target.site))
}

export function encodePolarInspections(rows:readonly SourceInspection[]):PolarInspectionReceipt{
  const zeros:InspectionZero[]=[],paths=new Map<StationGeometry,{rows:number[];tangentRows:TangentRowReceipt[];curveSideRows:CurveSideRowReceipt[]}>()
  for(const [row,inspection] of rows.entries()){
    const value=inspection.value
    if(inspection.onLinePath){const lane=paths.get(inspection.onLinePath)??{rows:[],tangentRows:[],curveSideRows:[]};lane.rows.push(row);paths.set(inspection.onLinePath,lane)}
    if(inspection.tangentMotion){
      const motion=inspection.tangentMotion,lane=paths.get(motion.geometry)??{rows:[],tangentRows:[],curveSideRows:[]}
      lane.tangentRows.push({row,line:motion.line,base:motion.base,tangentAngleDeg:motion.tangentAngleDeg,negativeZero:Object.is(motion.tangentAngleDeg,-0)})
      paths.set(motion.geometry,lane)
    }
    if(inspection.curveSideInputs){
      const motion=inspection.curveSideInputs,lane=paths.get(motion.geometry)??{rows:[],tangentRows:[],curveSideRows:[]}
      lane.curveSideRows.push({row,line:motion.line,base:motion.base});paths.set(motion.geometry,lane)
    }
    if(value.kind==='number'&&Object.is(value.value,-0))zeros.push({row,component:'value'})
    if(value.kind==='point'){
      if(Object.is(value.point.x,-0))zeros.push({row,component:'x'})
      if(Object.is(value.point.y,-0))zeros.push({row,component:'y'})
    }
  }
  return {rows:paths.size?rows.map(row=>{if(!row.onLinePath&&!row.tangentMotion&&!row.curveSideInputs)return row;const rest={...row};delete rest.onLinePath;delete rest.tangentMotion;delete rest.curveSideInputs;return rest}):rows,zeros,
    ...(paths.size?{stationPaths:[...paths].map(([geometry,lane])=>({geometry:encodeStationGeometry(geometry),rows:lane.rows,...(lane.tangentRows.length?{tangentRows:lane.tangentRows}:{}),...(lane.curveSideRows.length?{curveSideRows:lane.curveSideRows}:{})}))}:{})}
}
export function decodePolarInspections(receipt:PolarInspectionReceipt|undefined):readonly SourceInspection[]|undefined{
  if(!receipt||!Array.isArray(receipt.rows)||!Array.isArray(receipt.zeros)||receipt.zeros.length>receipt.rows.length*2)return
  const rows=[...receipt.rows],seen=new Set<string>()
  for(const zero of receipt.zeros){
    const row=zero?.row,component=zero?.component,key=row+':'+component
    if(!Number.isSafeInteger(row)||row<0||row>=rows.length||seen.has(key))return
    seen.add(key)
    const entry=rows[row],value=entry?.value
    if(!entry||!value)return
    if(component==='value'&&value.kind==='number'&&value.value===0)rows[row]={...entry,value:{...value,value:-0}}
    else if((component==='x'||component==='y')&&value.kind==='point'&&value.point[component]===0)
      rows[row]={...entry,value:{...value,point:{...value.point,[component]:-0}}}
    else return
  }
  if(receipt.stationPaths!==undefined){
    if(!Array.isArray(receipt.stationPaths)||receipt.stationPaths.length>rows.length)return
    const assigned=new Set<number>()
    let stationChars=0,tangentChars=0,curveSideChars=0
    for(const path of receipt.stationPaths){
      if(!path||typeof path.geometry!=='string'||!Array.isArray(path.rows)||path.tangentRows!==undefined&&!Array.isArray(path.tangentRows)||path.curveSideRows!==undefined&&!Array.isArray(path.curveSideRows)||!path.rows.length&&!path.tangentRows?.length&&!path.curveSideRows?.length)return
      if(path.rows.length)stationChars+=path.geometry.length
      if(path.tangentRows?.length)tangentChars+=path.geometry.length
      if(path.curveSideRows?.length)curveSideChars+=path.geometry.length
      if(stationChars>2*1024*1024||tangentChars>2*1024*1024||curveSideChars>2*1024*1024)return
      const geometry=decodeStationGeometry(path.geometry)
      if(!geometry)return
      for(const index of path.rows){
        if(!Number.isSafeInteger(index)||index<0||index>=rows.length||assigned.has(index))return
        const row=rows[index]
        if(!row?.onLineSource||row.onLinePath)return
        assigned.add(index);rows[index]={...row,onLinePath:geometry}
      }
      for(const tangent of path.tangentRows??[]){
        const index=tangent?.row
        if(!Number.isSafeInteger(index)||index<0||index>=rows.length||assigned.has(index)||
          !tangent.line||!tangent.base||typeof tangent.negativeZero!=='boolean'||!Number.isFinite(tangent.tangentAngleDeg)||tangent.negativeZero&&tangent.tangentAngleDeg!==0)return
        const row=rows[index]
        if(!row||row.role!=='result'||row.onLinePath||row.tangentMotion||row.curveSideInputs)return
        assigned.add(index);rows[index]={...row,tangentMotion:{geometry,line:tangent.line,base:tangent.base,tangentAngleDeg:tangent.negativeZero?-0:tangent.tangentAngleDeg}}
      }
      for(const side of path.curveSideRows??[]){
        const index=side?.row
        if(!Number.isSafeInteger(index)||index<0||index>=rows.length||assigned.has(index)||!side.line||!side.base)return
        const row=rows[index]
        if(!row||row.role!=='result'||row.onLinePath||row.tangentMotion||row.curveSideInputs)return
        assigned.add(index);rows[index]={...row,curveSideInputs:{geometry,line:side.line,base:side.base}}
      }
    }
  }
  if(rows.some(row=>!!row.onLineSource!==!!row.onLinePath))return
  return rows
}
export const motionZeros=(values:PolarDragValues):readonly PolarMotionZero[]=>
  (['angle','distance'] as const).filter(key=>Object.is(values[key],-0))
export function restoreMotionZeros(values:PolarDragValues,zeros:readonly PolarMotionZero[]|undefined):PolarDragValues|undefined{
  if(!Array.isArray(zeros)||new Set(zeros).size!==zeros.length||zeros.some(key=>key==='angle'?values.angle!==0:key==='distance'?values.distance!==0:true))return
  return {...values,...(zeros.includes('angle')?{angle:-0}:{}),...(zeros.includes('distance')?{distance:-0}:{})}
}
export function targetZeros(target:CertifiedPolarDragTarget):readonly PolarTargetZero[]{
  return [...motionZeros(target.original),...(Object.is(target.from.x,-0)?['fromX' as const]:[]),...(Object.is(target.from.y,-0)?['fromY' as const]:[])]
}
export function restoreTargetZeros(target:CertifiedPolarDragTarget,zeros:readonly PolarTargetZero[]|undefined):CertifiedPolarDragTarget|undefined{
  if(!Array.isArray(zeros)||new Set(zeros).size!==zeros.length||zeros.some(key=>!['angle','distance','fromX','fromY'].includes(key)))return
  if(zeros.includes('fromX')&&target.from.x!==0||zeros.includes('fromY')&&target.from.y!==0)return
  const original=restoreMotionZeros(target.original,zeros.filter((key):key is PolarMotionZero=>key==='angle'||key==='distance'))
  if(!original)return
  return {...target,original,from:{x:zeros.includes('fromX')?-0:target.from.x,y:zeros.includes('fromY')?-0:target.from.y}}
}

export type BezierMotionZero='angle'|'length'
export type BezierTargetZero=Readonly<{role:string;component:ZeroComponent}>
export const bezierMotionZeros=(values:BezierDragValues):readonly BezierMotionZero[]=>
  (['angle','length'] as const).filter(key=>Object.is(values[key],-0))
export function restoreBezierMotionZeros(values:BezierDragValues,zeros:readonly BezierMotionZero[]|undefined):BezierDragValues|undefined{
  if(!Array.isArray(zeros)||new Set(zeros).size!==zeros.length||zeros.some(key=>key==='angle'?values.angle!==0:key==='length'?values.length!==0:true))return
  return {...values,...(zeros.includes('angle')?{angle:-0}:{}),...(zeros.includes('length')?{length:-0}:{})}
}
export function bezierTargetZeros(target:CertifiedBezierDragTarget):readonly BezierTargetZero[]{
  const zeros:BezierTargetZero[]=[]
  for(const [role,value] of Object.entries(target.operands)){
    if(typeof value==='number'){if(Object.is(value,-0))zeros.push({role,component:'value'})}
    else{
      if(Object.is(value.x,-0))zeros.push({role,component:'x'})
      if(Object.is(value.y,-0))zeros.push({role,component:'y'})
    }
  }
  return zeros
}
export function restoreBezierTargetZeros(target:CertifiedBezierDragTarget,zeros:readonly BezierTargetZero[]|undefined):CertifiedBezierDragTarget|undefined{
  if(!Array.isArray(zeros)||zeros.length>Object.keys(target.operands).length*2)return
  const operands={...target.operands},seen=new Set<string>()
  for(const zero of zeros){
    const role=zero?.role,component=zero?.component,key=role+':'+component
    if(typeof role!=='string'||!Object.hasOwn(operands,role)||seen.has(key))return
    seen.add(key)
    const value=operands[role]
    if(component==='value'&&typeof value==='number'&&value===0)operands[role]=-0
    else if((component==='x'||component==='y')&&value&&typeof value!=='number'&&(component==='x'?value.x:value.y)===0)
      operands[role]={...value,[component]:-0}
    else return
  }
  const angle=operands[target.angleRole],length=operands[target.handle],anchor=operands[target.anchorRole]
  if(typeof angle!=='number'||typeof length!=='number'||!anchor||typeof anchor==='number')return
  const original={angle,length}
  if(target.stepProof){
    const {role,text}=target.stepProof.expressionStep.literal
    if(role!=='angle'&&role!=='length')return
    original[role]=target.original[role]===0&&text.startsWith('-')?-0:target.original[role]
  }
  return {...target,operands,original,anchor}
}
