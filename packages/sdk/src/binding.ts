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
type OrdinaryCertificate = Readonly<{instance:string;ordinarySlot:string;generation:string}>
type NativeCustody = Readonly<{kind:'retained';reference:NativeReference}|{kind:'ordinary';reference:OrdinaryCertificate}>
let referenceNonce:string|undefined
let referenceInitialized=false,referenceDisposed=false,referenceHealthy=true
const nativeReferences=new WeakMap<object,NativeReference>()
const ordinaryCertificates=new WeakMap<object,OrdinaryCertificate>()
const referenceOwners=new Map<string,{custody:NativeCustody;owner:WeakRef<object>}>()
// Both native stores share one instance-local monotonically unique generation.
const referenceKey=(custody:NativeCustody)=>custody.reference.generation
const nativeReferenceFinalizers=new FinalizationRegistry<NativeCustody>(custody=>{
  // A finalizer may run after explicit terminal Worker disposal.
  if(!referenceDisposed)releaseUnreachable(custody)
})

const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })

export function initializeGeometryWasm(module: WebAssembly.Module): void {
  if (binding) throw new Error('Geometry WASM is already initialized')
  binding = instantiateGeometry(module)
  // Capture the instance identity before any authored module is evaluated.
  // No imported Wasm host function or network call is needed. A runtime
  // without this facility retains the ordinary strict raw path.
  if(typeof globalThis.crypto?.getRandomValues==='function'){
    referenceNonce=Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join('')
  }

}

function instantiateGeometry(module: WebAssembly.Module): GeometryExports {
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
  return {
    memory: exports.memory,
    nui_geometry_prepare: exports.nui_geometry_prepare as GeometryExports['nui_geometry_prepare'],
    nui_geometry_run: exports.nui_geometry_run as GeometryExports['nui_geometry_run'],
    nui_geometry_result_len: exports.nui_geometry_result_len as GeometryExports['nui_geometry_result_len'],
    nui_geometry_reset: exports.nui_geometry_reset as GeometryExports['nui_geometry_reset'],
  }
}

// A private instance keeps conversion witnesses independent of the active
// drawing and its retained path references. Negative zero exposes both signs.
export function polarConversionWitness(module:WebAssembly.Module,angle:number,distance:number){
  const wasm=instantiateGeometry(module)
  const origin=pointResultForWitness(constructWith(wasm,'point',{x:-0,y:-0}))
  if(!Object.is(origin[0],-0)||!Object.is(origin[1],-0))throw Error('Invalid witness origin')
  return pointResultForWitness(constructWith(wasm,'polar',{from:origin,angle,distance}))
}

type ContourPoint=Readonly<{x:number;y:number}>
type ContourTuple=readonly [number,number]
export type PolylineContourTransform=Readonly<
  {kind:'move';from:ContourTuple;to:ContourTuple;angle:number;scale:number;mirrorX:boolean}|
  {kind:'reflect';axisPoint1:ContourTuple;axisPoint2:ContourTuple}>
// Host-only stateless witness. No global drawing binding, authored code or
// live path store. Lazily instantiate once for this publication validation.
export function createPolylineContourWitness(module:()=>WebAssembly.Module){
  let wasm:GeometryExports|undefined,vertices=0
  return (source:readonly ContourPoint[],transform:PolylineContourTransform):readonly ContourPoint[]=>{
    vertices+=source.length
    if(source.length<2||vertices>32768)throw Error('Polyline contour verification exceeds its bound')
    wasm??=instantiateGeometry(module())
    const raw=objectRecord(constructWith(wasm,'transformPolylineContour',{points:source.map(p=>[p.x,p.y]),transform}),['points'])
    if(!Array.isArray(raw.points)||raw.points.length!==source.length)throw Error('Invalid native contour witness')
    return raw.points.map(value=>{const [x,y]=pointResultForWitness({point:value});return {x,y}})
  }
}
export type PolylineContourWitness=ReturnType<typeof createPolylineContourWitness>

function pointResultForWitness(value:unknown):readonly [number,number]{
  if(!value||typeof value!=='object'||!('point' in value)||!Array.isArray(value.point)
    ||value.point.length!==2||!value.point.every(Number.isFinite))throw Error('Invalid witness point')
  return [value.point[0],value.point[1]]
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

// The native presentation is computed from the certified path in WASM.
// Compare the complete decoded packet with an independent read of those
// immutable bytes, including nulls, field sets, array order and signed zero.
const parseNative=JSON.parse
export function sameNativeValue(actual:unknown,expected:unknown):boolean{
  if(Object.is(actual,expected))return true
  if(!actual||!expected||typeof actual!=='object'||typeof expected!=='object'||
    Array.isArray(actual)!==Array.isArray(expected))return false
  const keys=Reflect.ownKeys(expected)
  return Reflect.ownKeys(actual).length===keys.length&&keys.every(key=>{
    const field=Object.getOwnPropertyDescriptor(actual,key)
    return field&&'value' in field&&sameNativeValue(field.value,Reflect.get(expected,key))
  })
}

// If a decoded packet lost or replaced a token, release from the native
// packet after reset. Never use the suspect token to identify its owner.
export function discardPacket(value:unknown):void{
  if(!value||typeof value!=='object')return
  const packet=value as Record<string,unknown>
  if(Array.isArray(packet.outputs))for(const output of packet.outputs)discardPacket(output)
  if(packet.near)discardPacket(packet.near)
  if(packet.far)discardPacket(packet.far)
  // Continue sibling cleanup even if a release response was itself corrupted.
  if(packet.certificate)try{discardUnownedOrdinaryCertificate(packet.certificate)}catch{/* preserve original packet failure */}
  if(packet.reference)try{discardUnownedNativePath(packet.reference)}catch{/* preserve original packet failure */}
}

export function construct(op: string, args: object): unknown {
  return constructWith(requireGeometryWasm(),op,args)
}

let dispatchObserver:((op:string)=>void)|undefined
export function observeNativeDispatch(observer:typeof dispatchObserver){dispatchObserver=observer}

function constructWith(wasm:GeometryExports,op:string,args:object):unknown{
  // JSON numeric deserialization on the native boundary can round a
  // shortest decimal by an ULP. Carry exact finite binary64 inputs as
  // decimal strings; Rust parses these without changing legacy parsing.
  const geometry = JSON.stringify({ op, ...args },(_key,value:unknown)=>{
    if(typeof value!=='number')return value
    if(!Number.isFinite(value))throw new TypeError('Geometry requires finite numeric values')
    return Object.is(value,-0)?'-0':value.toString()
  })
  let unpublished:unknown
  const request=encoder.encode('{"version":1,"geometry":'+geometry+'}')
  try {
    const input = wasm.nui_geometry_prepare(request.byteLength) >>> 0
    if (!input) throw new Error('Geometry WASM rejected the request size')
    new Uint8Array(wasm.memory.buffer, input, request.byteLength).set(request)
    dispatchObserver?.(op)
    const output = wasm.nui_geometry_run() >>> 0
    const length = wasm.nui_geometry_result_len() >>> 0
    if (!output || !length) throw new Error('Geometry WASM failed to return a response')
    // Run can grow memory. Obtain a fresh view, decode into owned JS values,
    // and never let a borrowed WASM pointer escape.
    const text=decoder.decode(new Uint8Array(wasm.memory.buffer, output, length))
    let response:unknown
    const proofResponse=op==='verifyCertifiedPrimitive'||op==='bezierVerify'||op==='ordinaryVerifyDerived'||op==='ordinaryVerifyJoin'||
      op==='ordinaryVerifyEndpoint'||op==='nativePathVerifyEndpoint'||op==='nativePathVerifyExact'||op==='nativePathVerifyOffsetJoined'||op==='verifyRetainedEdge'||op==='verifyRetainedCorner'
    if(proofResponse||op==='ordinaryPresentation'||op==='ordinaryDerive'||op==='ordinaryExtendTrim'||op==='retainedEdge'||op==='retainedCorner'||
      op==='bezierProcess'||op==='certifiedPrimitive'||op==='join'&&'certificate' in args){
      const native:unknown=parseNative(text)
      if(native&&typeof native==='object'&&'geometry' in native)unpublished=native.geometry
      if(!sameNativeValue(JSON.parse(text),native))throw Error('Invalid native ordinary response')
      unpublished=undefined
      response=native
    }else response=JSON.parse(text)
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
    if(unpublished)discardPacket(unpublished)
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
export function requireNativePathStore():void{
  if(!referenceNonce||referenceDisposed||!referenceHealthy)throw Error('Native path retention unavailable')
  if(!referenceInitialized){
    construct('nativePathInit',{instance:referenceNonce})
    referenceInitialized=true
  }
}
export function nativeRequiredRetention():object{
  requireNativePathStore()
  return {retention:'required'}
}
const decimal=(value:unknown)=>typeof value==='string'&&/^(0|[1-9][0-9]{0,19})$/.test(value)
function checkedReference(value:unknown):NativeReference{
  const record=objectRecord(value,['kind','instance','slot','generation'])
  if(record.kind!=='nativeRef'||!referenceInitialized||referenceDisposed||record.instance!==referenceNonce||
    !decimal(record.slot)||!decimal(record.generation)||record.generation==='0')throw Error('Invalid native path reference result')
  return Object.freeze({...record}) as NativeReference
}
function checkedCertificate(value:unknown):OrdinaryCertificate{
  const record=objectRecord(value,['instance','ordinarySlot','generation'])
  if(!referenceInitialized||referenceDisposed||record.instance!==referenceNonce||
    !decimal(record.ordinarySlot)||!decimal(record.generation)||record.generation==='0')throw Error('Invalid ordinary path certificate result')
  return Object.freeze({...record}) as OrdinaryCertificate
}
function checkedCustody(kind:NativeCustody['kind'],value:unknown):NativeCustody{
  return Object.freeze(kind==='retained'?{kind,reference:checkedReference(value)}:{kind,reference:checkedCertificate(value)})
}
export function bindNativePath(owner:object,value:unknown):void{
  bindNativePaths([{owner,value}])
}
export function bindNativePaths(values:readonly {owner:object;value:unknown}[]):void{
  bindPathCustody(values.map(value=>({...value,kind:'retained'})))
}
export function bindOrdinaryPathCertificate(owner:object,value:unknown):void{
  bindPathCustody([{owner,value,kind:'ordinary'}])
}
// Validate the entire mixed packet before binding one output. The actual
// native operation and exact receipt are verified by the geometry owner.
export function bindPathCustody(values:readonly {owner:object;value:unknown;kind:NativeCustody['kind']}[]):void{
  const packet=values.map(({owner,value,kind})=>({owner,custody:checkedCustody(kind,value)}))
  const keys=new Set<string>(),owners=new Set<object>()
  for(const {owner,custody} of packet){
    const key=referenceKey(custody)
    if(nativeReferences.has(owner)||ordinaryCertificates.has(owner)||referenceOwners.has(key)||keys.has(key)||owners.has(owner))throw Error('Duplicate native path reference result')
    keys.add(key);owners.add(owner)
  }
  for(const {owner,custody} of packet){
    if(custody.kind==='retained')nativeReferences.set(owner,custody.reference)
    else ordinaryCertificates.set(owner,custody.reference)
    referenceOwners.set(referenceKey(custody),{custody,owner:new WeakRef(owner)})
    nativeReferenceFinalizers.register(owner,custody,custody)
  }
}
export function nativePathReference(owner:object):object|undefined{
  const reference=nativeReferences.get(owner)
  if(referenceDisposed&&(reference||ordinaryCertificates.has(owner)))throw Error('Native path instance has been disposed')
  return reference
}
export function ordinaryPathCertificate(owner:object):object|undefined{
  const certificate=ordinaryCertificates.get(owner)
  if(referenceDisposed&&(certificate||nativeReferences.has(owner)))throw Error('Native path instance has been disposed')
  return certificate
}
function releaseCustody(custody:NativeCustody):void{
  if(custody.kind==='retained')construct('nativePathRelease',{reference:custody.reference})
  else construct('ordinaryRelease',{certificate:custody.reference})
}
function releaseUnreachable(custody:NativeCustody):void{
  const key=referenceKey(custody),entry=referenceOwners.get(key)
  if(!entry||entry.owner.deref()!==undefined)return // never revoke a live owner
  try{
    releaseCustody(custody)
    referenceOwners.delete(key)
    nativeReferenceFinalizers.unregister(custody)
  }catch{
    // Keep existing live references usable. Do not create new optional
    // references after inconsistent release evidence; the instance is
    // still strictly bounded and terminal disposal owns the remaining data.
    referenceHealthy=false
  }
}
function discardUnowned(kind:NativeCustody['kind'],value:unknown):void{
  if(value===undefined)return
  const custody=checkedCustody(kind,value)
  if(referenceOwners.has(referenceKey(custody)))return
  releaseCustody(custody)
}
export function discardUnownedNativePath(value:unknown):void{
  discardUnowned('retained',value)
}
export function discardUnownedOrdinaryCertificate(value:unknown):void{
  discardUnowned('ordinary',value)
}
export function sweepNativePathReferences():void{
  if(referenceInitialized&&!referenceDisposed)
    for(const {custody} of referenceOwners.values())releaseUnreachable(custody)
}
export function disposeNativePathReferences():void{
  if(referenceDisposed)return
  if(referenceInitialized)construct('nativePathDispose',{instance:referenceNonce})
  referenceDisposed=true
  for(const {custody} of referenceOwners.values())nativeReferenceFinalizers.unregister(custody)
  referenceOwners.clear()
}
export function nativePathReferenceStats():unknown{
  return referenceInitialized&&!referenceDisposed?construct('nativePathStats',{instance:referenceNonce}):{entries:0,bytes:0,primitives:0}
}
export function ordinaryPathCertificateStats():unknown{
  return referenceInitialized&&!referenceDisposed?construct('ordinaryStats',{instance:referenceNonce}):{entries:0}
}
