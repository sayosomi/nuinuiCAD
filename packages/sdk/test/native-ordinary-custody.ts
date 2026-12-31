// Isolated actual WASM test of the mixed custody transaction and lifetime.
// Opaque private receipts are never part of the author's SDK return value.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { setImmediate as nextJob } from 'node:timers/promises'
import { point,segment,offsetLine,onLine } from '@nuinuicad/sdk'
import { initializeGeometryWasm,nativePathReferenceStats,ordinaryPathCertificateStats,sweepNativePathReferences,disposeNativePathReferences } from '@nuinuicad/sdk/development'
import { construct,requireNativePathStore,bindOrdinaryPathCertificate,bindPathCustody,ordinaryPathCertificate,nativePathReference,discardUnownedOrdinaryCertificate } from '../src/binding.ts'
const artifact=process.env.NUI_GEOMETRY_WASM
if(!artifact||typeof globalThis.gc!=='function')throw Error('Expected real WASM and explicit GC')
initializeGeometryWasm(new WebAssembly.Module(readFileSync(artifact)))
requireNativePathStore()
type Receipt={path:object;certificate:object}
type Retained={path:object;reference:object;measurement:object}
const counts=()=>[(ordinaryPathCertificateStats() as {entries:number}).entries,(nativePathReferenceStats() as {entries:number}).entries]
const issue=(start:number[],end:number[])=>{
  const construction={op:'segment',start,end}
  const issued=construct('certifiedPrimitive',{construction}) as Receipt
  construct('verifyCertifiedPrimitive',{construction,...issued})
  return issued
}
const guide=issue([6,-4],[6,12]), guideOwner={}
bindOrdinaryPathCertificate(guideOwner,guide.certificate)
const root=offsetLine([segment(point(0,0),point(10,0))],2)
assert.deepEqual(counts(),[1,1])
const operation={sources:[nativePathReference(root),guide],endpoints:['end','start'],intersectionIndex:0}
const pair=construct('retainedEdge',{operation}) as {target:number[];outputs:[Retained,Receipt]}
construct('verifyRetainedEdge',{operation,target:pair.target,outputs:[{reference:pair.outputs[0].reference,path:pair.outputs[0].path,measurement:pair.outputs[0].measurement},pair.outputs[1]]})
assert.deepEqual(pair.target,[6,-2])
let near:object|undefined={},far:object|undefined={}
bindPathCustody([{owner:near,kind:'retained',value:pair.outputs[0].reference},{owner:far,kind:'ordinary',value:pair.outputs[1].certificate}])
assert.deepEqual(counts(),[2,2])
assert.deepEqual(nativePathReference(near),pair.outputs[0].reference)
assert.deepEqual(ordinaryPathCertificate(far),pair.outputs[1].certificate)
assert.equal(nativePathReference(far),undefined)
assert.equal(ordinaryPathCertificate(near),undefined)
const unpublished=issue([0,0],[1,0]), candidate={}
assert.throws(()=>bindPathCustody([{owner:candidate,kind:'ordinary',value:unpublished.certificate},{owner:near!,kind:'retained',value:pair.outputs[0].reference}]),/Duplicate/)
assert.equal(ordinaryPathCertificate(candidate),undefined,'a rejected mixed packet must not publish its first owner')
discardUnownedOrdinaryCertificate(unpublished.certificate)
discardUnownedOrdinaryCertificate(guide.certificate)
assert.deepEqual(counts(),[2,2],'unowned cleanup never revokes a live owner')
const weakNear=new WeakRef(near),weakFar=new WeakRef(far)
near=undefined;far=undefined
assert.equal(near,undefined);assert.equal(far,undefined)
for(let i=0;i<30&&(counts()[0]!==1||counts()[1]!==1);i++){
  await nextJob();globalThis.gc();await nextJob();sweepNativePathReferences()
}
assert.equal(weakNear.deref(),undefined)
assert.equal(weakFar.deref(),undefined)
assert.deepEqual(counts(),[1,1])
assert.deepEqual(onLine(root,{ratio:.5}),point(5,-2))
assert.deepEqual(construct('onLine',{...guide,from:'start',placement:{kind:'ratio',value:.5}}),{point:[6,4]})
disposeNativePathReferences()
assert.deepEqual(counts(),[0,0])
assert.throws(()=>ordinaryPathCertificate(guideOwner),/disposed/)
assert.throws(()=>nativePathReference(root),/disposed/)
disposeNativePathReferences()
console.log('PASS mixed native custody publication, live-owner protection, GC and terminal disposal')
