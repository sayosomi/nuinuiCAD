import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { point,segment,polarLine,bezier,arc,through } from '@nuinuicad/sdk'
import { initializeGeometryWasm,ordinaryPathCertificateStats,ensureOrdinaryPathCertificate,disposeNativePathReferences } from '@nuinuicad/sdk/development'
const wasm=process.env.NUI_GEOMETRY_WASM
if(!wasm)throw Error('Expected actual geometry WASM')
initializeGeometryWasm(new WebAssembly.Module(readFileSync(wasm)))
const values=[
  segment(point(-0,0),point(10,0)),segment(point(10,0),point(0,0)),
  polarLine(point(0,0),-45,-12),
  arc(point(0,0),10,{startAngle:350,endAngle:40,direction:'counterclockwise'}),
  arc(point(1,2),5,{startAngle:90,endAngle:0,direction:'clockwise'}),
  through(point(10,0),point(0,10),point(-10,0),30,150),
  bezier(point(0,0),point(10,0),{startAngle:0,startLength:-3,endAngle:0,endLength:3}),
  bezier(point(0,0),point(10,0),{startAngle:45,startLength:0,endAngle:0,endLength:3}),
  bezier(point(0,0),point(10,0),{startAngle:135,startLength:0,endAngle:0,endLength:3}),
  bezier(point(0,0),point(10,0),{startAngle:0,startLength:3,intermediates:[{point:point(5,3),angle:0,incoming:1,outgoing:2}],endAngle:0,endLength:3}),
]
const stats=()=>ordinaryPathCertificateStats() as {entries:number}
assert.equal(stats().entries,0,'ordinary drawing must not allocate certificates')
const issued=values.map(p=>ensureOrdinaryPathCertificate(p))
assert.equal(stats().entries,values.length)
assert.equal(new Set(issued.map(v=>(v as {generation:string}).generation)).size,values.length)
for(let i=0;i<values.length;i++){
  assert.strictEqual(ensureOrdinaryPathCertificate(values[i]!),issued[i])
  assert.ok(!JSON.stringify(values[i]).includes('ordinarySlot'))
}
assert.equal(stats().entries,values.length,'existing owner is reused without re-issuing')
disposeNativePathReferences()
assert.throws(()=>ensureOrdinaryPathCertificate(values[0]!),/disposed/)
console.log('PASS lazy authored native construction receipts for actual SDK primitives')
