// Development-only marshalling of the version 1 Rust geometry boundary.
type GeometryExports = {
  memory: WebAssembly.Memory
  nui_geometry_prepare(length: number): number
  nui_geometry_run(): number
  nui_geometry_result_len(): number
  nui_geometry_reset(): void
}

let binding: GeometryExports | undefined
type NativeReference = Readonly<{kind:'nativeRef';instance:string;slot:string;generation:string}>
let referenceNonce:string|undefined
let referenceInitialized=false,referenceDisposed=false,referenceHealthy=true
const nativeReferences=new WeakMap<object,NativeReference>()
const referenceOwners=new Map<string,{reference:NativeReference;owner:WeakRef<object>}>()
const referenceKey=(reference:NativeReference)=>reference.slot+':'+reference.generation
const nativeReferenceFinalizers=new FinalizationRegistry<NativeReference>(reference=>{
  // A finalizer may run after explicit terminal Worker disposal.
  if(!referenceDisposed)releaseUnreachable(reference)
})

const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })

export function initializeGeometryWasm(module: WebAssembly.Module): void {
  if (binding) throw new Error('Geometry WASM is already initialized')
  if (WebAssembly.Module.imports(module).length !== 0) {
    throw new Error('Expected a geometry WASM module without host imports')
  }
  const exports = new WebAssembly.Instance(module, {}).exports
  if (!(exports.memory instanceof WebAssembly.Memory)
    || typeof exports.nui_geometry_prepare !== 'function'
    || typeof exports.nui_geometry_run !== 'function'
    || typeof exports.nui_geometry_result_len !== 'function'
    || typeof exports.nui_geometry_reset !== 'function') {
    throw new Error('Incompatible geometry WASM exports')
  }
  binding = {
    memory: exports.memory,
    nui_geometry_prepare: exports.nui_geometry_prepare as GeometryExports['nui_geometry_prepare'],
    nui_geometry_run: exports.nui_geometry_run as GeometryExports['nui_geometry_run'],
    nui_geometry_result_len: exports.nui_geometry_result_len as GeometryExports['nui_geometry_result_len'],
    nui_geometry_reset: exports.nui_geometry_reset as GeometryExports['nui_geometry_reset'],
  }
  // Capture the instance identity before any authored module is evaluated.
  // No imported Wasm host function or network call is needed. A runtime
  // without this facility retains the ordinary strict raw path.
  if(typeof globalThis.crypto?.getRandomValues==='function'){
    referenceNonce=Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join('')
  }

}

export function requireGeometryWasm(): GeometryExports {
  if (!binding) throw new Error('Geometry WASM has not been initialized')
  return binding
}

export function objectRecord(value: unknown, required: readonly string[], optional: readonly string[] = []): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new TypeError('Expected a named object')
  }
  const record = value as Record<string, unknown>
  // Named argument roles are own string keys, including non-enumerable ones.
  // Preserve structural point inputs carrying SDK-private symbol brands.
  for (const key of Object.getOwnPropertyNames(record)) {
    if (!required.includes(key) && !optional.includes(key)) throw new TypeError('Unknown argument: ' + key)
  }
  for (const key of required) {
    if (!Object.hasOwn(record, key)) throw new TypeError('Missing argument: ' + key)
  }
  return record
}

export function finite(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(label + ' must be a finite number')
  }
  return value
}

export function construct(op: string, args: object): unknown {
  const wasm = requireGeometryWasm()
  // JSON numeric deserialization on the native boundary can round a
  // shortest decimal by an ULP. Carry exact finite binary64 inputs as
  // decimal strings; Rust parses these without changing legacy parsing.
  const geometry = JSON.stringify({ op, ...args },(_key,value:unknown)=>{
    if(typeof value!=='number')return value
    if(!Number.isFinite(value))throw new TypeError('Geometry requires finite numeric values')
    return Object.is(value,-0)?'-0':value.toString()
  })
  const request=encoder.encode('{"version":1,"geometry":'+geometry+'}')
  try {
    const input = wasm.nui_geometry_prepare(request.byteLength) >>> 0
    if (!input) throw new Error('Geometry WASM rejected the request size')
    new Uint8Array(wasm.memory.buffer, input, request.byteLength).set(request)
    const output = wasm.nui_geometry_run() >>> 0
    const length = wasm.nui_geometry_result_len() >>> 0
    if (!output || !length) throw new Error('Geometry WASM failed to return a response')
    // Run can grow memory. Obtain a fresh view, decode into owned JS values,
    // and never let a borrowed WASM pointer escape.
    const response: unknown = JSON.parse(decoder.decode(new Uint8Array(wasm.memory.buffer, output, length)))
    if (typeof response !== 'object' || response === null || !('ok' in response)) {
      throw new Error('Invalid geometry WASM response')
    }
    if (response.ok === false) {
      throw new Error('Geometry: ' + ('error' in response ? String(response.error) : 'construction failed'))
    }
    if (response.ok !== true || !('geometry' in response)) throw new Error('Invalid geometry WASM result')
    return response.geometry
  } finally {
    wasm.nui_geometry_reset()
  }
}

// Normal offset results may retain their native origin without making
// existing raw geometry fail when the bounded store is full. Later derived
// values that cannot use the strict raw lane must request required retention.
export function nativeOffsetRetention():object{
  if(!referenceNonce||referenceDisposed||!referenceHealthy)return {}
  if(!referenceInitialized){
    construct('nativePathInit',{instance:referenceNonce})
    referenceInitialized=true
  }
  return {retention:'ifCapacity'}
}
export function nativeRequiredRetention():object{
  if(!referenceNonce||referenceDisposed||!referenceHealthy)throw Error('Native path retention unavailable')
  if(!referenceInitialized){
    construct('nativePathInit',{instance:referenceNonce})
    referenceInitialized=true
  }
  return {retention:'required'}
}
function checkedReference(value:unknown):NativeReference{
  const record=objectRecord(value,['kind','instance','slot','generation'])
  const decimal=(value:unknown)=>typeof value==='string'&&/^(0|[1-9][0-9]{0,19})$/.test(value)
  if(record.kind!=='nativeRef'||!referenceInitialized||referenceDisposed||record.instance!==referenceNonce||
    !decimal(record.slot)||!decimal(record.generation)||record.generation==='0')throw Error('Invalid native path reference result')
  return Object.freeze({...record}) as NativeReference
}
export function bindNativePath(owner:object,value:unknown):void{
  bindNativePaths([{owner,value}])
}
// Validate the entire native result roster before binding either output.
export function bindNativePaths(values:readonly {owner:object;value:unknown}[]):void{
  const packet=values.map(({owner,value})=>({owner,reference:checkedReference(value)}))
  const keys=new Set<string>(),owners=new Set<object>()
  for(const {owner,reference} of packet){
    const key=referenceKey(reference)
    if(nativeReferences.has(owner)||referenceOwners.has(key)||keys.has(key)||owners.has(owner))throw Error('Duplicate native path reference result')
    keys.add(key);owners.add(owner)
  }
  for(const {owner,reference} of packet){
    nativeReferences.set(owner,reference)
    referenceOwners.set(referenceKey(reference),{reference,owner:new WeakRef(owner)})
    nativeReferenceFinalizers.register(owner,reference,reference)
  }
}
export function nativePathReference(owner:object):object|undefined{
  const reference=nativeReferences.get(owner)
  if(reference&&referenceDisposed)throw Error('Native path instance has been disposed')
  return reference
}
function releaseUnreachable(reference:NativeReference):void{
  const key=referenceKey(reference),entry=referenceOwners.get(key)
  if(!entry||entry.owner.deref()!==undefined)return // never revoke a live owner
  try{
    construct('nativePathRelease',{reference})
    referenceOwners.delete(key)
    nativeReferenceFinalizers.unregister(reference)
  }catch{
    // Keep existing live references usable. Do not create new optional
    // references after inconsistent release evidence; the instance is
    // still strictly bounded and terminal disposal owns the remaining data.
    referenceHealthy=false
  }
}
export function discardUnownedNativePath(value:unknown):void{
  if(value===undefined)return
  const reference=checkedReference(value)
  if(referenceOwners.has(referenceKey(reference)))return
  construct('nativePathRelease',{reference})
}
export function sweepNativePathReferences():void{
  if(referenceInitialized&&!referenceDisposed)
    for(const {reference} of referenceOwners.values())releaseUnreachable(reference)
}
export function disposeNativePathReferences():void{
  if(referenceDisposed)return
  if(referenceInitialized)construct('nativePathDispose',{instance:referenceNonce})
  referenceDisposed=true
  for(const {reference} of referenceOwners.values())nativeReferenceFinalizers.unregister(reference)
  referenceOwners.clear()
}
export function nativePathReferenceStats():unknown{
  return referenceInitialized&&!referenceDisposed?construct('nativePathStats',{instance:referenceNonce}):{entries:0,bytes:0,primitives:0}
}
