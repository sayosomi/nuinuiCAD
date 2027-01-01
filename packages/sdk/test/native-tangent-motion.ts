import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { bezier, point, segment, tangentOffset } from '@nuinuicad/sdk'
import { beginSourceEvaluation, endSourceEvaluation, initializeGeometryWasm } from '@nuinuicad/sdk/development'
import { requireGeometryWasm } from '../src/binding.ts'

test('only inspected angle offsets request the selected tangent, in the same native call',()=>{
  const wasm=process.env.NUI_GEOMETRY_WASM
  if(!wasm)throw Error('Set NUI_GEOMETRY_WASM')
  initializeGeometryWasm(new WebAssembly.Module(readFileSync(wasm)))
  const a=point(0,0),b=point(10,0),line=segment(a,b),mid=point(5,7.5)
  const curve=bezier(a,b,{startAngle:90,startLength:10,endAngle:270,endLength:10})
  const native=requireGeometryWasm(),prepare=native.nui_geometry_prepare,run=native.nui_geometry_run
  const requests:unknown[]=[]
  let start=0,size=0
  native.nui_geometry_prepare=length=>{
    size=length
    start=prepare(length)
    return start
  }
  native.nui_geometry_run=()=>{
    const bytes=new Uint8Array(native.memory.buffer,start,size)
    const {geometry}=JSON.parse(new TextDecoder().decode(bytes))
    requests.push([geometry.op,geometry.mode])
    return run()
  }
  try{
    const ordinary=tangentOffset(line,a,-0)
    beginSourceEvaluation(true)
    try{
      const inspected=tangentOffset(line,a,-0)
      assert.deepEqual(inspected,ordinary)
      assert.ok(!('tangentAngleDeg' in inspected))
      assert.equal(tangentOffset(curve,mid,{distance:1,curveSide:'convex'}).y,8.5)
    }finally{endSourceEvaluation()}
    assert.deepEqual(requests,[
      ['tangentOffset',{kind:'angle',angle:'0'}],
      ['tangentOffset',{kind:'angle',angle:'0',includeTangent:true}],
      ['tangentOffset',{kind:'curveSide',side:'convex'}],
    ])
  }finally{
    native.nui_geometry_prepare=prepare
    native.nui_geometry_run=run
  }
})
