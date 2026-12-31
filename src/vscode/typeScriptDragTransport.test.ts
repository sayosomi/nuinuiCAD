import { describe, expect, it } from 'vitest'
import type { SourceInspection } from '@nuinuicad/sdk/development'
import type { CertifiedPolarDragTarget, CertifiedBezierDragTarget } from '../../packages/pattern-runtime/src/drag-target'
import { decodePolarInspections, encodePolarInspections, motionZeros, restoreMotionZeros, restoreTargetZeros, targetZeros, bezierTargetZeros, bezierMotionZeros, restoreBezierMotionZeros, restoreBezierTargetZeros } from './typeScriptDragTransport'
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
