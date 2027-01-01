import { scalarMeasurementOperands } from './source-operation.ts'

type Kind='point'|'path'|'number'
type Roles=readonly (readonly [string,Kind])[]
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
export const arrayLimit=256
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
