// Isolated actual WASM response-validation negative controls. We change
// only the decoded receipt, after the native store allocated real tokens.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { point, segment, offsetLine, split, reverse, pathDistance, onLine } from '@nuinuicad/sdk'
import { initializeGeometryWasm, nativePathReferenceStats, disposeNativePathReferences } from '@nuinuicad/sdk/development'
const artifact=process.env.NUI_GEOMETRY_WASM
if(!artifact)throw Error('Expected real WASM')
initializeGeometryWasm(new WebAssembly.Module(readFileSync(artifact)))
const source=offsetLine([segment(point(0,0),point(10,0))],2)
const cut=point(4,-2)
const stats=()=>nativePathReferenceStats()
const before=stats()
function badReceipt<T>(operation:()=>T, matches:(geometry:any)=>boolean, mutate:(geometry:any)=>void):T{
  const parse=JSON.parse
  let intercepted=false
  JSON.parse=(text,reviver)=>{
    const value=parse(text,reviver)
    if(!intercepted&&value?.ok===true&&matches(value.geometry)){intercepted=true;mutate(value.geometry)}
    return value
  }
  try{return operation()}finally{
    JSON.parse=parse
    assert.equal(intercepted,true,'must intercept an actual native receipt')
  }
}
const pairReceipt=(g:any)=>g?.near!==undefined&&g?.far!==undefined
for(const corrupt of [
  (g:any)=>{g.extra=true},
  (g:any)=>{g.near.extra=true},
  (g:any)=>{g.near.path.length=999;g.near.measurement.contributions[0]=999},
  (g:any)=>{g.far.measurement.reverseSum=true},
  (g:any)=>{delete g.far.measurement},
]){
  assert.throws(()=>badReceipt(()=>split(source,cut),pairReceipt,corrupt))
  assert.deepEqual(stats(),before,'both supplied unpublished native peers released')
  assert.deepEqual(onLine(source,{ratio:.5}),point(5,-2))
}
const pair=split(source,cut)
assert.equal(pair.near.length,4);assert.equal(pathDistance(pair.near,pair.near.start,pair.near.end),4)
const retained=stats()
const reversedReceipt=(g:any)=>g?.path?.kind==='offsetLine'&&g.measurement!==undefined&&g.reference!==undefined
for(const corrupt of [(g:any)=>{delete g.measurement},(g:any)=>{g.extra=true},(g:any)=>{g.path.length=999;g.measurement.contributions[0]=999}]){
  assert.throws(()=>badReceipt(()=>reverse(pair.near),reversedReceipt,corrupt))
  assert.deepEqual(stats(),retained,'unpublished native reverse released')
  assert.equal(pathDistance(pair.near,pair.near.start,pair.near.end),4)
}
const reverseNear=reverse(pair.near);assert.equal(reverseNear.length,4)
// A malformed response that duplicates a still-live source's native token
// must never revoke that source. A missing actual token cannot be recovered
// from the malformed receipt; terminal disposal owns all remaining data.
let sourceToken:unknown
const other=badReceipt(()=>offsetLine([segment(point(0,10),point(10,10))],2),g=>g?.path?.kind==='offsetLine'&&g.reference!==undefined,
  g=>{sourceToken=g.reference})
assert.ok(sourceToken)
assert.throws(()=>badReceipt(()=>split(source,cut),pairReceipt,g=>{g.near.reference=sourceToken}))
assert.deepEqual(onLine(source,{ratio:.5}),point(5,-2))
assert.deepEqual(onLine(other,{ratio:.5}),point(5,8))
disposeNativePathReferences()
assert.deepEqual(stats(),{entries:0,bytes:0,primitives:0})
console.log('PASS native split response validation and unpublished peer cleanup')
