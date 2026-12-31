// Source operation name is not necessarily the produced geometry kind.
export function sourcePathKind(operation:string):'segment'|'bezier'|'arc'|'polyline'|'joinedPath'|undefined{
  if(operation==='segment'||operation==='bezier'||operation==='polyline')return operation
  if(operation==='commonTangent')return 'segment'
  if(operation==='join'||operation==='extract')return 'joinedPath'
  return operation==='arc'||operation==='through'?'arc':undefined
}

export function sourceProducesPath(operation:string):boolean{return !!sourcePathKind(operation)||operation==='reverse'}
export function sourceMatchesPathKind(operation:string,kind:unknown):boolean{return operation==='reverse'?kind==='segment'||kind==='bezier'||kind==='arc'||kind==='polyline'||kind==='joinedPath':sourcePathKind(operation)===kind&&kind!==undefined}

// A through center is newly constructed; a direct arc's center retains
// the actual input Point receipt, so it is not a second projection.
export function validSourceProjection(operation:string,projection:string):boolean{
  if(sourceProducesScalar(operation))return false
  return projection==='result'||(projection==='start'||projection==='end')&&sourceProducesPath(operation)||projection==='center'&&operation==='through'
}

// Scalar calls are invocations, never geometry producers. Fixed native
// operand roles apply even when an authored options object is opaque.
const scalarOperands={
  distance:{point1:'point',point2:'point'},
  angle:{point1:'point',point2:'point'},
  pathDistance:{path:'path',point1:'point',point2:'point'},
  tangentAngle:{path:'path',point:'point'},
} as const
export function scalarMeasurementOperands(operation:string):Readonly<Record<string,'point'|'path'>>|undefined{
  return Object.hasOwn(scalarOperands,operation)?scalarOperands[operation as keyof typeof scalarOperands]:undefined
}
export function sourceProducesScalar(operation:string):boolean{return scalarMeasurementOperands(operation)!==undefined}
export function validInvocationProjection(operation:string,projection:string):boolean{
  return sourceProducesScalar(operation)?projection==='scalar':projection==='result'
}

export function sourceReferenceKind(operation:string,projection:string):'point'|'path'|undefined{
  if(operation==='part'||!validSourceProjection(operation,projection))return undefined
  if(sourceProducesPath(operation))return projection==='result'?'path':'point'
  return projection==='result'&&['point','offset','polar','onLine','tangentOffset','bezierExtremePoint','bezierBulgePoint','intersection'].includes(operation)?'point':undefined
}
