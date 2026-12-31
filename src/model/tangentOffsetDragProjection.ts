import { normalizeDegrees } from '../geometry/evaluateGeometryPrimitives'
import { projectFreePolarDrag, projectMixedPolarDrag, type MixedPolarDragConstraint } from './mixedPolarDrag'

type Point={x:number;y:number}
export type TangentMotionValues=Readonly<{angle:number;distance:number}>
export type TangentMotionTarget=Readonly<{
  origin:Point;start:Point;tangentAngleDeg:number;original:TangentMotionValues
  writable:readonly (keyof TangentMotionValues)[]
}>

/** Use the actual native chosen tangent as the polar frame. The signed ray
 * and fixed-radius circle are the same constraints as direct polar points. */
export function tangentMotionConstraint(target:TangentMotionTarget):MixedPolarDragConstraint|undefined{
  if(target.writable.length!==1)return
  const base={origin:target.origin,start:target.start}
  return target.writable[0]==='distance'
    ?{...base,fixed:'angle',angleDeg:normalizeDegrees(target.tangentAngleDeg+target.original.angle),initialValue:target.original.distance}
    :{...base,fixed:'distance',distance:target.original.distance,initialValue:normalizeDegrees(target.tangentAngleDeg+target.original.angle)}
}
export function projectTangentOffsetMotion(target:TangentMotionTarget,dx:number,dy:number):TangentMotionValues|undefined{
  const {original,tangentAngleDeg}=target
  if(!Number.isFinite(tangentAngleDeg)||!target.writable.length)return
  const constraint=tangentMotionConstraint(target)
  if(constraint){
    const projected=projectMixedPolarDrag(constraint,dx,dy)
    if(!projected)return original
    if(constraint.fixed==='angle')return {angle:original.angle,distance:projected.value}
    const relative=normalizeDegrees(projected.value-tangentAngleDeg)
    return {angle:relative===original.angle?original.angle:relative,distance:original.distance}
  }
  const projected=projectFreePolarDrag(target.origin,target.start,dx,dy)
  if(!projected)return original
  const relative=normalizeDegrees(projected.angleDeg-tangentAngleDeg)
  return {angle:relative===original.angle?original.angle:relative,distance:projected.distance===original.distance?original.distance:projected.distance}
}
