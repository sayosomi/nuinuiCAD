import {describe,expect,it} from 'vitest'
import {projectTangentOffsetMotion,tangentMotionConstraint,type TangentMotionTarget} from './tangentOffsetDragProjection'
const target=(original:TangentMotionTarget['original'],start:TangentMotionTarget['start'],writable:TangentMotionTarget['writable']):TangentMotionTarget=>
  ({origin:{x:0,y:0},start,tangentAngleDeg:90,original,writable})
describe('tangent-relative offset motion',()=>{
  it('normalizes free movement in the native tangent frame',()=>{
    const t=target({angle:0,distance:10},{x:0,y:10},['angle','distance'])
    expect(projectTangentOffsetMotion(t,10,-10)).toEqual({angle:270,distance:10})
    expect(projectTangentOffsetMotion(t,0,0)).toBe(t.original)
  })
  it('preserves signed distance on a fixed tangent-relative ray',()=>{
    const t=target({angle:-0,distance:-10},{x:0,y:-10},['distance'])
    expect(tangentMotionConstraint(t)).toMatchObject({fixed:'angle',angleDeg:90,initialValue:-10})
    expect(projectTangentOffsetMotion(t,4,-5)).toEqual({angle:-0,distance:-15})
    expect(projectTangentOffsetMotion(t,0,20)).toBe(t.original)
  })
  it('uses signed radius correction on the fixed distance circle',()=>{
    const t=target({angle:0,distance:-10},{x:0,y:-10},['angle'])
    expect(projectTangentOffsetMotion(t,10,10)).toEqual({angle:90,distance:-10})
    const zero=target({angle:-0,distance:0},{x:0,y:0},['angle'])
    expect(projectTangentOffsetMotion(zero,5,0)).toBe(zero.original)
  })
  it('rotates the guide with the actual reversed native direction',()=>{
    const t={...target({angle:90,distance:10},{x:0,y:-10},['distance']),tangentAngleDeg:180}
    expect(tangentMotionConstraint(t)).toMatchObject({fixed:'angle',angleDeg:270})
    expect(projectTangentOffsetMotion(t,0,-5)?.distance).toBeCloseTo(15)
  })
})
