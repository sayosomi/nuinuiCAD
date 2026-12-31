// Source operation name is not necessarily the produced geometry kind.
export function sourcePathKind(operation:string):'segment'|'bezier'|'arc'|'polyline'|undefined{
  if(operation==='segment'||operation==='bezier'||operation==='polyline')return operation
  return operation==='arc'||operation==='through'?'arc':undefined
}

// A through center is newly constructed; a direct arc's center retains
// the actual input Point receipt, so it is not a second projection.
export function validSourceProjection(operation:string,projection:string):boolean{
  return projection==='result'||(projection==='start'||projection==='end')&&!!sourcePathKind(operation)||projection==='center'&&operation==='through'
}
