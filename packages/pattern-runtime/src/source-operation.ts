// Source operation name is not necessarily the produced geometry kind.
export function sourcePathKind(operation:string):'segment'|'bezier'|'arc'|'polyline'|'joinedPath'|'offsetLine'|undefined{
  if(operation==='segment'||operation==='bezier'||operation==='polyline'||operation==='offsetLine')return operation
  if(operation==='commonTangent'||operation==='polarLine')return 'segment'
  if(operation==='join'||operation==='extract')return 'joinedPath'
  return operation==='arc'||operation==='through'?'arc':undefined
}

export function sourceProducesPath(operation:string):boolean{return !!sourcePathKind(operation)||operation==='reverse'||operation==='split'}
export function sourceMatchesPathKind(operation:string,kind:unknown):boolean{return hasDynamicPathKind(operation)?kind==='segment'||kind==='bezier'||kind==='arc'||kind==='polyline'||kind==='joinedPath'||operation==='reverse'&&kind==='offsetLine':sourcePathKind(operation)===kind&&kind!==undefined}

export function hasDynamicPathKind(operation:string):boolean{return operation==='reverse'||operation==='split'}
export function isSplitProjection(projection:unknown):boolean{
  return projection==='near'||projection==='far'||projection==='near.start'||projection==='near.end'||projection==='far.start'||projection==='far.end'
}
export function resultProjection(projection:string):'result'|'near'|'far'|'scalar'{
  return projection==='near'||projection==='near.start'||projection==='near.end'?'near':
    projection==='far'||projection==='far.start'||projection==='far.end'?'far':projection==='scalar'?'scalar':'result'
}
export function endpointProjection(projection:string):string|undefined{
  return projection==='start'||projection==='end'||projection==='center'?projection:
    projection==='near.start'||projection==='far.start'?'start':projection==='near.end'||projection==='far.end'?'end':undefined
}
export function isResultProjection(projection:string):boolean{return projection==='result'||projection==='near'||projection==='far'}
// A split uses a single invocation anchor for operands and kind evidence.
export function operandProjection(projection:string):'result'|'near'|'scalar'{
  const result=resultProjection(projection)
  return result==='far'?'near':result
}

// A through center is newly constructed; a direct arc's center retains
// the actual input Point receipt, so it is not a second projection.
export function validSourceProjection(operation:string,projection:string):boolean{
  if(sourceProducesScalar(operation))return false
  if(operation==='split')return isSplitProjection(projection)
  return projection==='result'||(projection==='start'||projection==='end')&&sourceProducesPath(operation)||projection==='center'&&operation==='through'
}

// Scalar calls are invocations, never geometry producers. Fixed native
// operand roles apply even when an authored options object is opaque.
const scalarOperands={
  distance:{point1:'point',point2:'point'},
  angle:{point1:'point',point2:'point'},
  lineDistance:{point:'point',line:'path'},
  lineAngle:{line1:'path',line2:'path'},
  pathDistance:{path:'path',point1:'point',point2:'point'},
  tangentAngle:{path:'path',point:'point'},
} as const
export function scalarMeasurementOperands(operation:string):Readonly<Record<string,'point'|'path'>>|undefined{
  return Object.hasOwn(scalarOperands,operation)?scalarOperands[operation as keyof typeof scalarOperands]:undefined
}
export function scalarInspectionChoices(operation:string):readonly string[]{
  return operation==='lineAngle'?['endpoint1','endpoint2']:[]
}
export function sourceProducesScalar(operation:string):boolean{return scalarMeasurementOperands(operation)!==undefined}
export function validInvocationProjection(operation:string,projection:string):boolean{
  return sourceProducesScalar(operation)?projection==='scalar':operation==='split'?projection==='near'||projection==='far':projection==='result'
}

export function sourceReferenceKind(operation:string,projection:string):'point'|'path'|undefined{
  if(operation==='part'||!validSourceProjection(operation,projection))return undefined
  if(sourceProducesPath(operation))return isResultProjection(projection)?'path':'point'
  return projection==='result'&&['point','offset','polar','between','onLine','tangentOffset','bezierExtremePoint','bezierBulgePoint','intersection'].includes(operation)?'point':undefined
}

// Strict line measurements cannot accept an arbitrary Path producer even
// when its public interface shares length and endpoints.
export function scalarOperandAcceptsProducer(operation:string,role:string,producer:string,input:{projection:string;pathKind?:unknown}):boolean{
  const operands=scalarMeasurementOperands(operation)
  if(!operands||!Object.hasOwn(operands,role)||sourceReferenceKind(producer,input.projection)!==operands[role])return false
  if(operation==='lineDistance'&&role==='line')return sourceMatchesPathKind(producer,'segment')&&(!hasDynamicPathKind(producer)||input.pathKind==='segment')
  return true
}
