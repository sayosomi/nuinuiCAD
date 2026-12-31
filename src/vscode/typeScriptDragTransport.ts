import type { BezierDragValues, PolarDragValues, SourceInspection } from '@nuinuicad/sdk/development'
import type { CertifiedBezierDragTarget, CertifiedPolarDragTarget } from '../../packages/pattern-runtime/src/drag-target'

// VS Code's webview message bridge serializes numerical -0 as 0. Preserve
// the sign only for the exact polar operands and origin consumed by the
// existing drag proof. Ordinary numeric geometry is otherwise unchanged.
type ZeroComponent='value'|'x'|'y'
type InspectionZero=Readonly<{row:number;component:ZeroComponent}>
export type PolarInspectionReceipt=Readonly<{rows:readonly SourceInspection[];zeros:readonly InspectionZero[]}>
export type PolarMotionZero='angle'|'distance'
export type PolarTargetZero=PolarMotionZero|'fromX'|'fromY'
export function encodePolarInspections(rows:readonly SourceInspection[]):PolarInspectionReceipt{
  const zeros:InspectionZero[]=[]
  for(const [row,inspection] of rows.entries()){
    const value=inspection.value
    if(value.kind==='number'&&Object.is(value.value,-0))zeros.push({row,component:'value'})
    if(value.kind==='point'){
      if(Object.is(value.point.x,-0))zeros.push({row,component:'x'})
      if(Object.is(value.point.y,-0))zeros.push({row,component:'y'})
    }
  }
  return {rows,zeros}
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
  return {...target,operands,original:{angle,length},anchor}
}
