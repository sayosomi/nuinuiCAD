import { describe, expect, it } from 'vitest'
import type { SourceInspection } from '@nuinuicad/sdk/development'
import type { CertifiedPolarDragTarget } from '../../packages/pattern-runtime/src/drag-target'
import { decodePolarInspections, encodePolarInspections, motionZeros, restoreMotionZeros, restoreTargetZeros, targetZeros } from './typeScriptPolarTransport'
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
