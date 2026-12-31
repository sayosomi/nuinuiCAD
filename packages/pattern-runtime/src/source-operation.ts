// Source operation name is not necessarily the produced geometry kind.
export function sourcePathKind(operation:string):'segment'|'bezier'|'arc'|'polyline'|'joinedPath'|undefined{
  if(operation==='segment'||operation==='bezier'||operation==='polyline')return operation
  if(operation==='join')return 'joinedPath'
  return operation==='arc'||operation==='through'?'arc':undefined
}

export function sourceProducesPath(operation:string):boolean{return !!sourcePathKind(operation)||operation==='reverse'}
export function sourceMatchesPathKind(operation:string,kind:unknown):boolean{return operation==='reverse'?kind==='segment'||kind==='bezier'||kind==='arc'||kind==='polyline'||kind==='joinedPath':sourcePathKind(operation)===kind&&kind!==undefined}

// A through center is newly constructed; a direct arc's center retains
// the actual input Point receipt, so it is not a second projection.
export function validSourceProjection(operation:string,projection:string):boolean{
  return projection==='result'||(projection==='start'||projection==='end')&&sourceProducesPath(operation)||projection==='center'&&operation==='through'
}
