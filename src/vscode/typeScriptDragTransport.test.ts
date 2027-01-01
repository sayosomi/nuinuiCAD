import { describe, expect, it } from 'vitest'
import type { SourceInspection } from '@nuinuicad/sdk/development'
import type { CertifiedPolarDragTarget, CertifiedBezierDragTarget, CertifiedStationDragTarget, CertifiedTangentDragTarget, CertifiedCurveSideStepTarget } from '../../packages/pattern-runtime/src/drag-target'
import { steppedCurveSide, dragInspectionRows, decodePolarInspections, encodePolarInspections, motionZeros, restoreMotionZeros, restoreTargetZeros, targetZeros, bezierTargetZeros, bezierMotionZeros, restoreBezierMotionZeros, restoreBezierTargetZeros, stationTargetReceipt, restoreStationTarget, restoreStationMotion,tangentTargetReceipt,restoreTangentTarget,curveSideStepReceipt,restoreCurveSideStepTarget,restoreCurveSideStepMotion } from './typeScriptDragTransport'
const roundTrip=<T>(value:T):T=>JSON.parse(JSON.stringify(value)) as T
describe('polar authored signed zero through VS Code message bridge',()=>{
  const rows=[
    {role:'from',value:{kind:'point',point:{x:-0,y:0}}},
    {role:'angle',value:{kind:'number',value:-0}},
    {role:'distance',value:{kind:'number',value:20}},
  ] as SourceInspection[]
  it('restores independent signs without changing unrelated values or rows',()=>{
    const receipt=roundTrip(encodePolarInspections(rows))
    expect(receipt.zeros).toEqual([{row:0,component:'x'},{row:1,component:'value'}])
    expect(decodePolarInspections(receipt)).toEqual(rows)
    expect(decodePolarInspections({...receipt,zeros:[{row:2,component:'value'}]})).toBeUndefined()
    expect(decodePolarInspections({...receipt,zeros:[...receipt.zeros,receipt.zeros[0]!]})).toBeUndefined()
  })
  it('restores motion and certified origin signs, refuses a nonzero marker',()=>{
    const target={original:{angle:-0,distance:20},from:{x:-0,y:0}} as CertifiedPolarDragTarget
    expect(restoreTargetZeros(roundTrip(target),targetZeros(target))).toEqual(target)
    expect(restoreTargetZeros(roundTrip(target),['distance'])).toBeUndefined()
    const motion={angle:-0,distance:-12}
    expect(restoreMotionZeros(roundTrip(motion),motionZeros(motion))).toEqual(motion)
    expect(restoreMotionZeros(roundTrip(motion),['distance'])).toBeUndefined()
  })
})

it('keeps Bezier anchor and shared signed angle/length receipts exact across JSON',()=>{
  const target={angleRole:'intermediates[0].angle',handle:'intermediates[0].incoming',anchorRole:'intermediates[0].point',
    original:{angle:-0,length:-0},anchor:{x:-0,y:10},operands:{'intermediates[0].angle':-0,'intermediates[0].point':{x:-0,y:10},
      'intermediates[0].incoming':-0,'intermediates[0].outgoing':5}} as unknown as CertifiedBezierDragTarget
  expect(restoreBezierTargetZeros(roundTrip(target),bezierTargetZeros(target))).toEqual(target)
  expect(restoreBezierTargetZeros(roundTrip(target),[{role:'intermediates[0].outgoing',component:'value'}])).toBeUndefined()
  const motion={angle:-0,length:-5}
  expect(restoreBezierMotionZeros(roundTrip(motion),bezierMotionZeros(motion))).toEqual(motion)
  expect(restoreBezierMotionZeros(roundTrip(motion),['length'])).toBeUndefined()
})

it('shares exact consumed path across rows and restores signed zero over JSON',()=>{
  const path={kind:'segment' as const,path:[],start:{x:-0,y:0},end:{x:10,y:0}}
  const rows=[{role:'result',value:{kind:'point',point:{x:2,y:0}},onLinePath:path,onLineSource:{site:'p'}},
    {role:'result',value:{kind:'point',point:{x:3,y:0}},onLinePath:path,onLineSource:{site:'p'}}] as unknown as SourceInspection[]
  const receipt=roundTrip(encodePolarInspections(rows))
  expect(receipt.stationPaths).toHaveLength(1)
  expect(receipt.rows[0]?.onLinePath).toBeUndefined()
  const output=decodePolarInspections(receipt)!
  expect(output).toEqual(rows)
  expect(output[0]?.onLinePath).toBe(output[1]?.onLinePath)
  expect(decodePolarInspections({...receipt,stationPaths:[{...receipt.stationPaths![0]!,rows:[0,0]}]})).toBeUndefined()
  const target={geometry:path,original:{station:-0}} as unknown as CertifiedStationDragTarget
  expect(restoreStationTarget(roundTrip(target),stationTargetReceipt(target))).toEqual(target)
  expect(restoreStationTarget({...roundTrip(target),geometry:{...path,end:{x:12,y:0}}},stationTargetReceipt(target))).toBeUndefined()
  expect(restoreStationMotion({station:0},true)).toEqual({station:-0})
  expect(restoreStationMotion({station:1},true)).toBeUndefined()
})

it('ships exact station producers alongside the chosen consumer, not unrelated inputs',()=>{
  const rows=[{target:{site:'P'},role:'result',onLineSource:{site:'hidden'}},
    {target:{site:'hidden'},role:'result'},{target:{site:'hidden'},role:'start'},
    {target:{site:'Q'},role:'result',betweenSources:[{site:'A'},{site:'B'}]},
    {target:{site:'A'},role:'result'},{target:{site:'B'},role:'result'},{target:{site:'other'},role:'result'}] as unknown as SourceInspection[]
  expect(dragInspectionRows(rows,new Set(['P']))).toEqual([rows[0],rows[1]])
  expect(dragInspectionRows(rows,new Set(['P','Q']))).toEqual([rows[0],rows[1],rows[3],rows[4],rows[5]])
})

it('shares one exact path between station and tangent receipts, including signed native tangent and base',()=>{
  const geometry={kind:'segment' as const,path:[],start:{x:-0,y:0},end:{x:10,y:0}}
  const rows=[{target:{site:'station'},role:'result',onLinePath:geometry,onLineSource:{site:'line'},value:{kind:'point',point:{x:-0,y:0}}},
    {target:{site:'tangent'},role:'result',value:{kind:'point',point:{x:1,y:-0}},
      tangentMotion:{geometry,line:{site:'line'},base:{site:'base'},tangentAngleDeg:-0}},
    {target:{site:'line'},role:'result',value:{kind:'path',length:10}},
    {target:{site:'base'},role:'result',value:{kind:'point',point:{x:-0,y:0}}}] as unknown as SourceInspection[]
  expect(dragInspectionRows(rows,new Set(['tangent']))).toEqual([rows[1],rows[2],rows[3]])
  const receipt=roundTrip(encodePolarInspections(rows))
  expect(receipt.stationPaths).toHaveLength(1)
  expect(receipt.rows[1]?.tangentMotion).toBeUndefined()
  const decoded=decodePolarInspections(receipt)!
  expect(decoded).toEqual(rows)
  expect(decoded[0]?.onLinePath).toBe(decoded[1]?.tangentMotion?.geometry)
  const target={original:{angle:-0,distance:-0},base:{x:-0,y:-0},tangentAngleDeg:-0,geometry} as unknown as CertifiedTangentDragTarget
  expect(restoreTangentTarget(roundTrip(target),tangentTargetReceipt(target))).toEqual(target)
  expect(restoreTangentTarget({...roundTrip(target),base:{x:1,y:0}},tangentTargetReceipt(target))).toBeUndefined()
})

it('shares curve-side operands with angle-mode geometry while preserving the separate distance-only receipt',()=>{
  const geometry={kind:'bezier' as const,path:[],segments:[{start:{x:-0,y:0},control1:{x:0,y:10},control2:{x:10,y:10},end:{x:10,y:0}}]}
  const rows=[{target:{site:'side'},role:'result',value:{kind:'point',point:{x:5,y:-0}},curveSideInputs:{geometry,line:{site:'line'},base:{site:'base'}}},
    {target:{site:'angle'},role:'result',value:{kind:'point',point:{x:5,y:0}},tangentMotion:{geometry,line:{site:'line'},base:{site:'base'},tangentAngleDeg:-0}},
    {target:{site:'line'},role:'result',value:{kind:'path',length:20}},{target:{site:'base'},role:'result',value:{kind:'point',point:{x:-0,y:0}}},
    {target:{site:'side'},role:'distance',value:{kind:'number',value:-0}}] as unknown as SourceInspection[]
  expect(dragInspectionRows(rows,new Set(['side']))).toEqual([rows[0],rows[2],rows[3],rows[4]])
  const receipt=roundTrip(encodePolarInspections(rows))
  expect(receipt.stationPaths).toHaveLength(1)
  expect(receipt.rows[0]?.curveSideInputs).toBeUndefined()
  const decoded=decodePolarInspections(receipt)!
  expect(decoded).toEqual(rows)
  expect(decoded[0]?.curveSideInputs?.geometry).toBe(decoded[1]?.tangentMotion?.geometry)
  expect(decodePolarInspections({...receipt,stationPaths:[{...receipt.stationPaths![0]!,curveSideRows:[receipt.stationPaths![0]!.curveSideRows![0]!,receipt.stationPaths![0]!.curveSideRows![0]!]}]})).toBeUndefined()
  const target={geometry,base:{x:-0,y:0},curveSide:'convex',original:{distance:-0}} as unknown as CertifiedCurveSideStepTarget
  expect(restoreCurveSideStepTarget(roundTrip(target),curveSideStepReceipt(target))).toEqual(target)
  expect(restoreCurveSideStepTarget({...roundTrip(target),original:{distance:1}},curveSideStepReceipt(target))).toBeUndefined()
  expect(restoreCurveSideStepMotion({distance:0},true)).toEqual({distance:-0})
  expect(restoreCurveSideStepMotion({distance:1},true)).toBeUndefined()
})

it('cycles the actual curve-side choice by signed burst parity with fixed signed zero',()=>{
  for(const curveSide of ['convex','concave'] as const){
    const original={distance:-0,curveSide}
    for(const delta of [-4,-3,-2,-1,0,1,2,3,4]){
      const motion=steppedCurveSide(original,delta)
      expect(motion).toEqual({distance:-0,curveSide:delta%2===0?curveSide:curveSide==='convex'?'concave':'convex'})
      expect(restoreCurveSideStepMotion(roundTrip(motion),true)).toEqual(motion)
    }
    expect(steppedCurveSide({distance:3},-2)).toEqual({distance:1})
  }
})

it('keeps the signed Bezier Step leaf separate from the evaluated handle across JSON',()=>{
  const target={angleRole:'startAngle',handle:'startLength',anchorRole:'start',
    original:{angle:90,length:-0},anchor:{x:0,y:0},operands:{startAngle:90,startLength:5,start:{x:0,y:0}},
    stepProof:{expressionStep:{literal:{text:'-0',role:'length'}}}} as unknown as CertifiedBezierDragTarget
  expect(restoreBezierTargetZeros(roundTrip(target),bezierTargetZeros(target))).toEqual(target)
})
