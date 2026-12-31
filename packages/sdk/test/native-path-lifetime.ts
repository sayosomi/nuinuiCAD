// Runs in an isolated process with real WASM and explicit GC enabled.
// The test waits for actual collection; production never requires GC at a
// specific time and can preserve valid strict raw offsets at capacity.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { setImmediate as nextJob } from 'node:timers/promises'
import { point,segment,offsetLine,onLine,join,split,extract,definePart,type OffsetPath } from '@nuinuicad/sdk'
import { initializeGeometryWasm,nativePathReferenceStats,sweepNativePathReferences,disposeNativePathReferences,runReusableEvaluation,canvasGeometry } from '@nuinuicad/sdk/development'
const artifact=process.env.NUI_GEOMETRY_WASM
if(!artifact||typeof globalThis.gc!=='function')throw Error('Expected real WASM and explicit GC')
initializeGeometryWasm(new WebAssembly.Module(readFileSync(artifact)))
const stats=()=>nativePathReferenceStats() as {entries:number;bytes:number;primitives:number}
const make=()=>offsetLine([segment(point(0,0),point(10,0))],2)
const moduleRoot=make()
assert.equal(stats().entries,1)
const Part=definePart(({enabled,source}:{enabled:boolean;source:OffsetPath})=>({source,path:enabled?make():null}))
let first:ReturnType<typeof run>|undefined, second:ReturnType<typeof run>|undefined
function run(enabled:boolean){return runReusableEvaluation(()=>Part({enabled,source:moduleRoot}))}
first=run(true)
assert.equal(first.fallback,false)
assert.equal(stats().entries,2)
second=run(true)
assert.equal(second.fallback,false)
assert.equal(second.trace[0]?.status,'reused')
assert.equal(first.value.path,second.value.path)
assert.deepEqual(onLine(second.value.path!,{ratio:.4}),point(4,-2))
const serialized=JSON.stringify(first.value)
const canvas=canvasGeometry(first.value.path!,['path'])
for(const data of [serialized,JSON.stringify(canvas)]){
  assert.ok(!data.includes('nativeRef')&&!data.includes('"generation"')&&!data.includes('"instance"'))
}
const weak=new WeakRef(first.value.path!)
const live=run(false)
assert.equal(live.fallback,false)
assert.equal(live.value.path,null)
assert.equal(live.value.source,moduleRoot)
assert.deepEqual(onLine(moduleRoot,{ratio:.5}),point(5,-2))
// Merely removing the cache branch must not revoke a still-live JS object.
assert.deepEqual(onLine(first.value.path!,{ratio:.7}),point(7,-2))
assert.equal(stats().entries,2)
first=undefined;second=undefined
assert.equal(first,undefined);assert.equal(second,undefined)
for(let i=0;i<30&&stats().entries!==1;i++){
  await nextJob()
  globalThis.gc()
  await nextJob()
  sweepNativePathReferences()
}
assert.equal(weak.deref(),undefined,'the abandoned branch should actually have been collected')
assert.equal(stats().entries,1)
assert.deepEqual(onLine(moduleRoot,{ratio:.5}),point(5,-2))
let thrown=false
try{runReusableEvaluation(()=>{make();throw Error('failure')})}catch{thrown=true}
assert.equal(thrown,true)
for(let i=0;i<30&&stats().entries!==1;i++){
  await nextJob();globalThis.gc();await nextJob();sweepNativePathReferences()
}
assert.equal(stats().entries,1)
// All these owners are intentionally live, so capacity cannot be handled
// by evicting one of them. The admitted ordinary 4097th offset remains a
// strict raw path and is usable without a native reference.
const livePaths=Array.from({length:4096},make)
assert.equal(stats().entries,4096)
assert.deepEqual(onLine(livePaths[0]!,{ratio:.3}),point(3,-2))
const rawFallback=livePaths.at(-1)!
assert.deepEqual(onLine(rawFallback,{ratio:.3}),point(3,-2))
assert.deepEqual(onLine(moduleRoot,{ratio:.3}),point(3,-2))
const capacity=stats()
for(const source of [moduleRoot,rawFallback]){
  assert.throws(()=>join([source]),/capacity/)
  assert.deepEqual(stats(),capacity)
}
assert.throws(()=>split(moduleRoot,point(4,-2)),/capacity/);assert.deepEqual(stats(),capacity)
assert.throws(()=>split(rawFallback,point(4,-2)),/capacity/);assert.deepEqual(stats(),capacity)
assert.throws(()=>extract(moduleRoot,'start','end'),/capacity/)
assert.throws(()=>extract(rawFallback,'start','end'),/reference unavailable/)
assert.deepEqual(stats(),capacity)
disposeNativePathReferences()
assert.throws(()=>extract(moduleRoot,'start','end'),/disposed/)
assert.deepEqual(stats(),{entries:0,bytes:0,primitives:0})
assert.throws(()=>onLine(moduleRoot,{ratio:.5}),/disposed/)
assert.throws(()=>onLine(livePaths[0]!,{ratio:.5}),/disposed/)
assert.deepEqual(onLine(rawFallback,{ratio:.5}),point(5,-2))
console.log('PASS native reference ownership, cache and abandoned/failure collection')
