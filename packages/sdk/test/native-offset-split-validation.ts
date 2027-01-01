// Isolated actual WASM response-validation negative controls. We change
// only the decoded receipt, after the native store allocated real tokens.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { point, segment, bezier, arc, polyline, extract, offsetLine, join, split, reverse, pathDistance, onLine } from '@nuinuicad/sdk'
import { canvasGeometry, initializeGeometryWasm, nativePathReferenceStats, disposeNativePathReferences } from '@nuinuicad/sdk/development'
import { construct, discardPacket, nativePathReference } from '../src/binding.ts'
const artifact=process.env.NUI_GEOMETRY_WASM
if(!artifact)throw Error('Expected real WASM')
initializeGeometryWasm(new WebAssembly.Module(readFileSync(artifact)))
const source=offsetLine([segment(point(0,0),point(10,0))],2)
const cut=point(4,-2)
const stats=()=>nativePathReferenceStats()
const before=stats()
type NativePeer={offsetDerived?:unknown;path:{kind:string;length:number};measurement?:{contributions:number[];reverseSum:boolean};reference?:unknown;extra?:boolean}
type PairReceipt={near:NativePeer;far:NativePeer;extra?:boolean}
const record=(value:unknown):value is Record<string,unknown>=>typeof value==='object'&&value!==null&&!Array.isArray(value)
function badReceipt<T,G>(operation:()=>T, matches:(geometry:unknown)=>geometry is G, mutate:(geometry:G)=>void):T{
  const parse=JSON.parse
  let intercepted=false
  JSON.parse=(text,reviver)=>{
    const value:unknown=parse(text,reviver)
    if(!intercepted&&record(value)&&value.ok===true&&matches(value.geometry)){intercepted=true;mutate(value.geometry)}
    return value
  }
  try{return operation()}finally{
    JSON.parse=parse
    assert.equal(intercepted,true,'must intercept an actual native receipt')
  }
}
const pairReceipt=(g:unknown):g is PairReceipt=>record(g)&&record(g.near)&&record(g.far)
const pairCorruptions:((g:PairReceipt)=>void)[]=[
  g=>{g.extra=true},
  g=>{g.near.extra=true},
  g=>{g.near.path.length=999;g.near.measurement!.contributions[0]=999},
  g=>{g.far.measurement!.reverseSum=true},
  g=>{delete g.far.measurement},
]
for(const corrupt of pairCorruptions){
  assert.throws(()=>badReceipt(()=>split(source,cut),pairReceipt,corrupt))
  assert.deepEqual(stats(),before,'both supplied unpublished native peers released')
  assert.deepEqual(onLine(source,{ratio:.5}),point(5,-2))
}
const pair=split(source,cut)
assert.equal(pair.near.length,4);assert.equal(pathDistance(pair.near,pair.near.start,pair.near.end),4)
const retained=stats()
const offsetReceipt=(g:unknown):g is NativePeer=>record(g)&&record(g.path)&&g.path.kind==='offsetLine'&&g.reference!==undefined
const reversedReceipt=(g:unknown):g is NativePeer=>offsetReceipt(g)&&g.measurement!==undefined
const reverseCorruptions:((g:NativePeer)=>void)[]=[g=>{delete g.measurement},g=>{g.extra=true},g=>{g.path.length=999;g.measurement!.contributions[0]=999}]
for(const corrupt of reverseCorruptions){
  assert.throws(()=>badReceipt(()=>reverse(pair.near),reversedReceipt,corrupt))
  assert.deepEqual(stats(),retained,'unpublished native reverse released')
  assert.equal(pathDistance(pair.near,pair.near.start,pair.near.end),4)
}
const reverseNear=reverse(pair.near);assert.equal(reverseNear.length,4)
const joined=join([source])
const joinedStats=stats()
type JoinReceipt=NativePeer & {path:NativePeer['path'] & {closed:boolean;start:{x:number;y:number};startTangentAngleDeg:number|null;segments:{length:number}[]};offsetDerived?:unknown}
const joinReceipt=(g:unknown):g is JoinReceipt=>record(g)&&record(g.path)&&g.path.kind==='joinedPath'
const joinCorruptions:((g:JoinReceipt)=>void)[]=[g=>{delete g.offsetDerived},g=>{g.offsetDerived=1},
  g=>{g.path.closed=true},g=>{g.path.start.x=999},g=>{g.extra=true},g=>{g.path.length=999},g=>{g.path.segments[0]!.length=999;g.path.length=999}]
for(const operation of [()=>join([source]),()=>join([joined]),()=>reverse(joined)]){
  for(const corrupt of joinCorruptions){
    assert.throws(()=>badReceipt(operation,joinReceipt,corrupt))
    assert.deepEqual(stats(),joinedStats)
    assert.deepEqual(onLine(joined,{ratio:.5}),point(5,-2))
  }
}
// Interior geometry can be permuted without changing endpoints or the
// primitive sum. The retained native token must prove the exact order.
const gap=offsetLine([bezier(point(0,0),point(100,0),{startAngle:0,startLength:65,endAngle:45,endLength:65})],30,{side:'left'})
const gapJoined=join([gap])
const gapStats=stats()
const reorder=(g:JoinReceipt)=>{
  const segments=g.path.segments
  assert.ok(segments.length>=4)
  ;[segments[1],segments[2]]=[segments[2]!,segments[1]!]
  g.path.length=segments.reduce((sum,s)=>sum+s.length,0)
}
for(const operation of [()=>join([gap]),()=>join([gapJoined])]){
  assert.throws(()=>badReceipt(operation,joinReceipt,reorder),/Native offset join receipt inconsistent/)
  assert.deepEqual(stats(),gapStats)
  assert.deepEqual(onLine(gapJoined,{ratio:.25}),onLine(gap,{ratio:.25}))
}
assert.throws(()=>badReceipt(()=>reverse(gapJoined),joinReceipt,g=>{
  g.path.startTangentAngleDeg=g.path.startTangentAngleDeg===0?1:0
}),/Native offset join receipt inconsistent/)
assert.deepEqual(stats(),gapStats)
const joinedCorruptions:((g:PairReceipt)=>void)[]=[
  ...pairCorruptions,
  g=>{delete g.near.offsetDerived},
  g=>{g.far.offsetDerived=1},
  g=>{[g.near.reference,g.far.reference]=[g.far.reference,g.near.reference]},
  g=>{[g.near,g.far]=[g.far,g.near]},
]
for(const corrupt of joinedCorruptions){
  assert.throws(()=>badReceipt(()=>split(joined,cut),pairReceipt,corrupt))
  assert.deepEqual(stats(),gapStats)
  assert.deepEqual(onLine(joined,{ratio:.5}),point(5,-2))
}
// Moving a single binary64 step passes line agreement. Only native
// custody distinguishes this otherwise consistent total and sidecar.
for(const half of ['near','far'] as const){
  assert.throws(()=>badReceipt(()=>split(joined,cut),pairReceipt,g=>{
    const peer=g[half]
    peer.path.length+=2**-50
    peer.measurement!.contributions[0]=peer.path.length
  }),/Native offset join receipt inconsistent/)
  assert.deepEqual(stats(),gapStats)
}
const gapRow=canvasGeometry(gapJoined,[])
assert.ok(gapRow?.kind==='joinedPath')
const first=gapRow.segments[0]!
assert.ok(first.kind==='bezier')
const station=point((first.start.x+3*first.control1.x+3*first.control2.x+first.end.x)/8,
  (first.start.y+3*first.control1.y+3*first.control2.y+first.end.y)/8)
assert.throws(()=>badReceipt(()=>split(gapJoined,station),pairReceipt,g=>{
  const parts=g.far.measurement!.contributions
  assert.ok(parts.length>1)
  assert.notEqual(parts[0],parts[1])
  ;[parts[0],parts[1]]=[parts[1]!,parts[0]!]
  assert.equal(parts.reduce((a,b)=>a+b,0),g.far.path.length)
}),/Native offset join receipt inconsistent/)
assert.deepEqual(stats(),gapStats)
const measured=split(gapJoined,station).far
const measuredStats=stats()
for(const corrupt of [...joinCorruptions,...reverseCorruptions,
  (g:JoinReceipt)=>{g.measurement!.reverseSum=false},
  (g:JoinReceipt)=>{g.measurement!.contributions.reverse()}]){
  assert.throws(()=>badReceipt(()=>reverse(measured),joinReceipt,corrupt))
  assert.deepEqual(stats(),measuredStats)
}
assert.throws(()=>badReceipt(()=>reverse(measured),joinReceipt,g=>{
  g.path.startTangentAngleDeg=g.path.startTangentAngleDeg===0?1:0
}),/Native offset join receipt inconsistent/)
assert.deepEqual(stats(),measuredStats)
assert.equal(reverse(measured).length,measured.length)
const ordinary=segment(point(0,0),point(10,0))
const plain=join([ordinary])
assert.throws(()=>badReceipt(()=>split(plain,point(4,0)),pairReceipt,g=>{
  g.far.offsetDerived=true
  g.far.measurement={contributions:[6],reverseSum:false}
}),/Unknown argument/)
assert.throws(()=>badReceipt(()=>join([ordinary]),joinReceipt,g=>{g.offsetDerived=true}))
type IntervalReceipt=JoinReceipt & {extractionStations:{left:{segmentIndex:number;t:number};right:{segmentIndex:number;t:number}}}
const intervalReceipt=(g:unknown):g is IntervalReceipt=>joinReceipt(g)&&'extractionStations' in g
const intervalCorruptions:((g:IntervalReceipt)=>void)[]=[
  ...joinCorruptions,
  g=>{delete g.measurement},
  g=>{g.measurement!.reverseSum=false},
  g=>{g.extractionStations.left.segmentIndex=1},
  g=>{g.extractionStations.left.segmentIndex=.5},
  g=>{g.extractionStations.right.t=-1},
  g=>{Object.assign(g.extractionStations,{extra:true})},
  g=>{Object.assign(g.extractionStations.left,{extra:true})},
]
for(const parent of [source,joined]){
  const operation=()=>extract(parent,'end',cut)
  const baseline=stats()
  for(const corrupt of intervalCorruptions){
    assert.throws(()=>badReceipt(operation,intervalReceipt,corrupt))
    assert.deepEqual(stats(),baseline)
  }
  for(const corrupt of [
    (g:IntervalReceipt)=>{g.extractionStations.right.t+=Number.EPSILON},
    (g:IntervalReceipt)=>{g.path.startTangentAngleDeg=90},
    (g:IntervalReceipt)=>{g.path.length+=2**-50;g.measurement!.contributions[0]=g.path.length},
  ]){
    assert.throws(()=>badReceipt(operation,intervalReceipt,corrupt),/Native offset join receipt inconsistent/)
    assert.deepEqual(stats(),baseline)
  }
  assert.deepEqual(onLine(operation(),{ratio:.5}),point(7,-2))
}
const seam=offsetLine([arc(point(0,0),10,350,400,'counterclockwise')],3)
const seamStats=stats()
assert.throws(()=>badReceipt(()=>extract(seam,'end','start'),intervalReceipt,g=>{
  const segment=g.path.segments[0] as {length:number;startAngleDeg:number}
  assert.equal(segment.startAngleDeg,400)
  segment.startAngleDeg=40
}),/Native offset join receipt inconsistent/)
assert.deepEqual(stats(),seamStats)
assert.throws(()=>badReceipt(()=>extract(ordinary,'start','end'),intervalReceipt,g=>{g.offsetDerived=true}),/Unknown argument/)
// A released unpublished result is a stale reference even if its slot is reused.
let stale:unknown
assert.throws(()=>badReceipt(()=>extract(source,'start','end'),intervalReceipt,g=>{
  stale=g.reference;g.extra=true
}),/Unknown argument/)
assert.ok(stale)
let saved:IntervalReceipt|undefined
const interval=badReceipt(()=>extract(source,'start','end'),intervalReceipt,g=>{saved=g})
assert.ok(saved)
const {reference,path,measurement,extractionStations}=saved
const proof={reference,path,measurement,extractionStations,source:nativePathReference(source)}
assert.deepEqual(construct('nativePathVerifyOffsetJoined',proof),{})
for(const wrong of [nativePathReference(joined),stale,{...proof.source,generation:'0'},undefined]){
  assert.throws(()=>construct('nativePathVerifyOffsetJoined',{...proof,source:wrong}))
  assert.throws(()=>construct('nativePathVerifyOffsetJoined',{...proof,reference:wrong}))
}
assert.deepEqual(onLine(interval,{ratio:.5}),point(5,-2))
// A malformed response that duplicates a still-live source's native token
// must never revoke that source. A missing actual token cannot be recovered
// from the malformed receipt; terminal disposal owns all remaining data.
const entries=()=> (stats() as {entries:number}).entries
let joinedToken:unknown
const live=badReceipt(()=>join([source]),joinReceipt,g=>{joinedToken=g.reference})
assert.ok(joinedToken)
for(const corrupt of [
  (g:PairReceipt)=>{g.far=g.near},
  (g:PairReceipt)=>{g.near.reference=joinedToken},
  (g:PairReceipt)=>{delete g.far.reference},
]){
  const count=entries()
  assert.throws(()=>badReceipt(()=>split(live,cut),pairReceipt,corrupt))
  assert.equal(entries(),count+1,'only the withheld token remains for terminal disposal')
  assert.deepEqual(onLine(live,{ratio:.5}),point(5,-2))
}
let sourceToken:unknown
const other=badReceipt(()=>offsetLine([segment(point(0,10),point(10,10))],2),offsetReceipt,
  g=>{sourceToken=g.reference})
assert.ok(sourceToken)
assert.throws(()=>badReceipt(()=>join([ordinary]),joinReceipt,g=>{g.reference=sourceToken}))
assert.throws(()=>badReceipt(()=>join([source]),joinReceipt,g=>{delete g.reference}))
assert.throws(()=>badReceipt(()=>reverse(joined),joinReceipt,g=>{g.reference=sourceToken}))
assert.deepEqual(onLine(joined,{ratio:.5}),point(5,-2))
assert.throws(()=>badReceipt(()=>split(source,cut),pairReceipt,g=>{g.near.reference=sourceToken}))
assert.deepEqual(onLine(source,{ratio:.5}),point(5,-2))
assert.deepEqual(onLine(other,{ratio:.5}),point(5,8))
// Compare independent raw and exact WASM lanes before asking the SDK for
// custody. A verified exact output alone need not match the published path.
{
  const a=point(0,0),b=point(10,0)
  for(const seam of [
    source,
    offsetLine([bezier(a,b,{startAngle:45,endAngle:-45,startLength:3,endLength:3})],1),
    offsetLine([arc(a,5,0,90)],1),
    offsetLine([polyline([a,b,point(10,10),point(0,10)],{closed:true})],1,{closed:true}),
  ]){
    const original=structuredClone(canvasGeometry(seam,[]))
    let parent=seam
    for(let i=0;i<2;i++){
      const path=nativePathReference(parent)
      assert.ok(path)
      const raw=construct('reverse',{path}) as NativePeer
      const exact=construct('reverse',{path,exact:true}) as NativePeer
      assert.deepEqual(raw.path,exact.path)
      discardPacket(exact)
      const back=reverse(parent)
      assert.equal(back.kind,'offsetLine')
      assert.equal(back.closed,seam.closed)
      assert.equal(back.length,seam.length)
      assert.deepEqual(back.warnings,[])
      assert.equal(nativePathReference(back),undefined)
      const view=structuredClone(canvasGeometry(back,[]))
      assert.ok(view?.kind==='offsetLine')
      assert.deepEqual(view.segments,Reflect.get(raw.path,'segments'))
      const end=back.closed?onLine(back,{ratio:.125}):back.end
      const section=extract(back,'start',end)
      assert.ok(section.extractionStations)
      assert.deepEqual(section.start,back.start)
      assert.deepEqual(section.end,end)
      assert.ok(nativePathReference(back))
      assert.notDeepEqual(nativePathReference(back),path)
      assert.deepEqual(canvasGeometry(back,[]),view)
      assert.deepEqual(canvasGeometry(seam,[]),original)
      parent=back
    }
  }
  for(const angle of [123,300]){
    const seam=offsetLine([arc(a,5,angle,angle+90)],1)
    const path=nativePathReference(seam)
    const raw=construct('reverse',{path}) as NativePeer
    const exact=construct('reverse',{path,exact:true}) as NativePeer
    assert.notDeepEqual(raw.path,exact.path)
    discardPacket(exact)
    const back=reverse(seam),view=structuredClone(canvasGeometry(back,[])),count=entries()
    assert.ok(view?.kind==='offsetLine')
    assert.deepEqual(view.segments,Reflect.get(raw.path,'segments'))
    assert.throws(()=>extract(back,'start','end'),/differs from published offset geometry/)
    assert.equal(nativePathReference(back),undefined)
    assert.deepEqual(canvasGeometry(back,[]),view)
    assert.equal(entries(),count)
  }
  // Equal geometry from a second constructor cannot certify this origin.
  const twin=offsetLine([segment(a,b)],2)
  const peer=construct('reverse',{path:nativePathReference(twin),exact:true}) as NativePeer
  const outputs=[{path:peer.path,reference:peer.reference}]
  assert.throws(()=>construct('nativePathVerifyExact',{operation:{kind:'reverse',path:nativePathReference(source)},outputs}))
  discardPacket(peer)
  const back=reverse(source)
  assert.throws(()=>badReceipt(()=>extract(back,'start','end'),offsetReceipt,g=>{g.reference=sourceToken}))
  assert.equal(nativePathReference(back),undefined)
  assert.deepEqual(onLine(other,{ratio:.5}),point(5,8))
}
disposeNativePathReferences()
assert.deepEqual(stats(),{entries:0,bytes:0,primitives:0})
console.log('PASS native split response validation and unpublished peer cleanup')
