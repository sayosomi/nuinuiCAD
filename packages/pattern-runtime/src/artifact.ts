// A run takes a bounded owned snapshot before any asynchronous work. The
// host and browser transport each own the bytes crossing their boundary.
export const MAX_WASM_BYTES=16*1024*1024
export function snapshotWasm(bytes:Uint8Array):Uint8Array{
  const length=bytes.byteLength
  if(length===0||length>MAX_WASM_BYTES)throw new Error('WASM artifact size is invalid')
  const owned=new Uint8Array(bytes)
  if(owned.byteLength!==length)throw new Error('WASM artifact changed size during snapshot')
  return owned
}
export function sameWasm(a:Uint8Array,b:Uint8Array):boolean{
  if(a.length!==b.length)return false
  for(let index=0;index<a.length;index++)if(a[index]!==b[index])return false
  return true
}
