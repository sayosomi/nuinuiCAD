import { scalarMeasurementOperands,isTransform } from './source-operation.ts'
import type { CallSite } from './source-sites.ts'
import {arrayLimit} from './literal-array-index.ts'
export {arrayLimit} from './literal-array-index.ts'

type Kind='point'|'path'|'number'
export type DemandRoles=readonly (readonly [string,Kind])[]
type Roles=DemandRoles
const endpoints=[['start','point'],['end','point']] as const
const fixed:Record<string,Roles>={
  point:[],offset:[['from','point']],polar:[['from','point']],segment:endpoints,between:endpoints,
  polarLine:[['start','point']],arc:[['center','point']],
  through:[['point1','point'],['point2','point'],['point3','point']],
  onLine:[['path','path']],reverse:[['path','path']],
  commonTangent:[['first','path'],['second','path']],
  split:[['source','path'],['at','point']],
  edge:[['line1','path'],['line2','path']],corner:[['line1','path'],['line2','path']],
  extendTrim:[['source','path'],['target','point']],
  bezierExtremePoint:[['source','path']],bezierBulgePoint:[['source','path']],
  tangentOffset:[['line','path'],['base','point']],intersection:[['line1','path'],['line2','path']],
}
// Match SDK consumption order, including knots before the two handles.
// The count comes from the invocation's own contiguous source-use range.
const indexed:Record<string,(count:number)=>Roles|undefined>={
  bezier:count=>count>=2&&count<=arrayLimit+2
    ?[...Array.from({length:count-2},(_,i)=>['intermediates['+i+'].point','point'] as const),...endpoints]:undefined,
  polyline:count=>count>=2&&count<=arrayLimit?Array.from({length:count},(_,i)=>['points['+i+']','point']):undefined,
  offsetLine:count=>count>=1&&count<=arrayLimit?Array.from({length:count},(_,i)=>['sources['+i+']','path']):undefined,
  join:count=>count>=1&&count<=arrayLimit?Array.from({length:count},(_,i)=>['paths['+i+']','path']):undefined,
}
export function demandOperands(op:string):((count:number,second?:string)=>Roles|undefined)|undefined{
  // Literal start/end boundaries have no geometry use.
  if(op==='extract')return (count,second)=>count===1?[['source','path']]:
    count===2?[['source','path'],[second==='right'?'right':'left','point']]:
    count===3?[['source','path'],['left','point'],['right','point']]:undefined
  if(Object.hasOwn(fixed,op))return ()=>fixed[op]
  if(Object.hasOwn(indexed,op))return indexed[op]
  const scalar=scalarMeasurementOperands(op)
  if(scalar)return ()=>Object.entries(scalar) as Roles
}

// Both transform lanes share the exact explicit options roster.
export function demandTransformOptions(call:CallSite):DemandRoles|undefined{
  if(!isTransform(call.operation))return
  const roles=call.arguments.map(argument=>argument.role)
  if(!roles.includes('source')||roles.includes('input')||roles.includes('options'))return
  if(call.operation==='mirrorMove')return roles.length===3&&['source','axisPoint1','axisPoint2'].every(role=>roles.includes(role))?[["axisPoint1","point"],["axisPoint2","point"]]:undefined
  if(!roles.includes('from')||roles.some(role=>!['source','from','to','angle','scale','mirrorX'].includes(role)))return
  return [['from','point'],...(roles.includes('to')?([['to','point']] as const):[])]
}
// Bounded single Point/Path transform. Aggregate proof is a separate lane.
export function demandTransformRoles(call:CallSite):DemandRoles|undefined{
  const source=call.arguments.find(argument=>argument.role==='source')?.referenceKind,options=demandTransformOptions(call)
  return source&&options?[['source',source],...options]:undefined
}
