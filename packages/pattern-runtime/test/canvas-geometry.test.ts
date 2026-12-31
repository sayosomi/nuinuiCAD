import assert from 'node:assert/strict'
import { test } from 'vitest'
import { validCanvasGeometry } from '../src/canvas-geometry.ts'
import type { CanvasGeometry } from '@nuinuicad/sdk/development'

test('arc canvas evidence agrees with the actual serialized result and rejects invalid geometry',()=>{
  const center={x:0,y:0},start={x:10,y:0},end={x:0,y:10}
  const geometry:CanvasGeometry={kind:'arc',path:['arc'],center,start,end,radius:10,startAngleDeg:0,endAngleDeg:90,sweepAngleDeg:-270,
    startTangentAngleDeg:270,endTangentAngleDeg:180,length:15*Math.PI,presentationStartAngleDeg:0}
  const value={arc:{kind:'arc',center,start,end,radius:10,sweepAngleDeg:-270,length:15*Math.PI,direction:'clockwise'}}
  assert.equal(validCanvasGeometry(value,[geometry]),true)
  for(const bad of [{...geometry,radius:-1},{...geometry,center:{x:1,y:0}},{...geometry,sweepAngleDeg:90},
    {...geometry,presentationStartAngleDeg:1e308},{...geometry,length:Infinity},{...geometry,startAngleDeg:NaN},{...geometry,end:{x:1,y:10}},{...geometry,sweepAngleDeg:361}]){
    assert.equal(validCanvasGeometry(value,[bad]),false)
  }
  assert.equal(validCanvasGeometry(value,[geometry,geometry]),false)
  assert.equal(validCanvasGeometry({arc:{...value.arc,kind:'bezier'}},[geometry]),false)
  const full={...geometry,sweepAngleDeg:360,length:20*Math.PI}
  assert.equal(validCanvasGeometry({arc:{...value.arc,sweepAngleDeg:360,length:20*Math.PI,direction:'counterclockwise'}},[full]),true)
})

test('polyline canvas evidence preserves ordered edges and native closure',()=>{
  const a={x:0,y:0},b={x:3,y:0},c={x:3,y:4}
  const shape:CanvasGeometry={kind:'polyline',path:['shape'],start:a,end:a,closed:true,reverseSum:false,length:12,startTangentAngleDeg:0,endTangentAngleDeg:53.13010235415598,segments:[{start:a,end:b,length:3},{start:b,end:c,length:4},{start:c,end:a,length:5}]}
  const value={shape:{kind:'polyline',start:a,end:a,closed:true,length:12,startAngleDeg:0,endAngleDeg:53.13010235415598}}
  assert.equal(validCanvasGeometry(value,[shape]),true)
  for(const bad of [{...shape,closed:false},{...shape,segments:[]},{...shape,segments:[shape.segments[1],shape.segments[0],shape.segments[2]]},
    {...shape,segments:[...shape.segments.slice(0,2),{...shape.segments[2],length:8}]},{...shape,segments:shape.segments.slice(0,2)},
    {...shape,endTangentAngleDeg:NaN}]){
    assert.equal(validCanvasGeometry(value,[bad]),false)
  }
  const last={x:5e-10,y:0},near={...shape,segments:[{start:a,end:b,length:3},{start:b,end:last,length:2.9999999995}],length:5.9999999995,endTangentAngleDeg:0}
  assert.equal(validCanvasGeometry({shape:{...value.shape,length:near.length,endAngleDeg:0}},[near]),true)
  // The independently reproduced actual native two-edge path lies at the
  // closure threshold; JS Math.hypot rounds one ULP above it.
  const boundary={x:9.998955814026944e-10,y:1.4450823207274258e-11}
  const closeBoundary={...near,length:9.999999999388502,startTangentAngleDeg:53.13010235415598,endTangentAngleDeg:53.130102363222996,segments:[{start:a,end:c,length:5},{start:c,end:boundary,length:4.999999999388502}]}
  const boundaryValue={shape:{...value.shape,length:closeBoundary.length,startAngleDeg:closeBoundary.startTangentAngleDeg,endAngleDeg:closeBoundary.endTangentAngleDeg}}
  assert.ok(Math.abs(Math.hypot(boundary.x,boundary.y)-1e-9)<=1e-9*8*Number.EPSILON)
  assert.equal(validCanvasGeometry(boundaryValue,[closeBoundary]),true)
  assert.equal(validCanvasGeometry(boundaryValue,[{...closeBoundary,segments:[closeBoundary.segments[0],{...closeBoundary.segments[1],end:{x:2e-9,y:0}}]}]),false)
})

test('joined geometry validates mixed primitives, physical continuity and reverse summation proof',()=>{
  const a={x:-12,y:0},b={x:0,y:0},c={x:10,y:10},center={x:0,y:10}
  const arcLength=5*Math.PI,length=12+arcLength
  const shape:Extract<CanvasGeometry,{kind:'joinedPath'}>={kind:'joinedPath',path:['shape'],start:a,end:c,closed:false,length,reverseSum:false,startTangentAngleDeg:0,endTangentAngleDeg:270,
    segments:[{kind:'line',start:a,end:b,length:12},{kind:'arc',start:b,end:c,center,radius:10,startAngleDeg:270,sweepAngleDeg:90,length:arcLength}]}
  const value={shape:{kind:'joinedPath',start:a,end:c,closed:false,length,startAngleDeg:0,endAngleDeg:270}}
  assert.equal(validCanvasGeometry(value,[shape]),true)
  for(const bad of [
    {...shape,segments:[]},
    {...shape,segments:[shape.segments[0],{...shape.segments[1],start:{x:1,y:0}}]},
    {...shape,segments:[shape.segments[0],{...shape.segments[1],end:{x:20,y:10}}]},
    {...shape,segments:[shape.segments[0],{...shape.segments[1],length:0}]},
    {...shape,reverseSum:true,segments:[shape.segments[0],{...shape.segments[1],length:0}]}
  ])assert.equal(validCanvasGeometry(value,[bad]),false)
  const sampledEnd={x:9.995,y:10}
  const sampled={...shape,offsetDerived:true,end:sampledEnd,segments:[shape.segments[0],{...shape.segments[1],end:sampledEnd}]}
  const sampledValue={shape:{...value.shape,end:sampledEnd}}
  assert.equal(validCanvasGeometry(sampledValue,[sampled]),true)
  const interval={...sampled,measurement:{contributions:[12,arcLength],reverseSum:true},reverseSum:true}
  assert.equal(validCanvasGeometry(sampledValue,[interval]),true)
  for(const startAngleDeg of [-40,400]){
    assert.equal(validCanvasGeometry(sampledValue,[{...interval,segments:[interval.segments[0],{...interval.segments[1],startAngleDeg}]}]),false)
  }
  for(const proof of [{source:{kind:'nativeRef'}},{extractionStations:{}}]){
    assert.equal(validCanvasGeometry(sampledValue,[{...interval,...proof}]),false)
  }
  assert.equal(validCanvasGeometry({shape:{...sampledValue.shape,length:length-1}},[{...sampled,length:length-1,
    segments:[sampled.segments[0],{...sampled.segments[1],length:arcLength-1}]}]),false)
  const altered={...shape,segments:[shape.segments[0]!,{...shape.segments[1]!,length:arcLength-1}]}
  assert.equal(validCanvasGeometry(value,[altered]),false)
  const twoUnit:Extract<CanvasGeometry,{kind:'joinedPath'}>={kind:'joinedPath',path:['shape'],start:{x:0,y:0},end:{x:2,y:0},closed:false,length:2,reverseSum:false,startTangentAngleDeg:0,endTangentAngleDeg:180,segments:[
    {kind:'line',start:{x:0,y:0},end:{x:1,y:0},length:1},{kind:'line',start:{x:1,y:0},end:{x:2,y:0},length:1}]}
  const twoValue={shape:{kind:'joinedPath',start:twoUnit.start,end:twoUnit.end,closed:false,length:2,startAngleDeg:0,endAngleDeg:180}}
  assert.equal(validCanvasGeometry(twoValue,[twoUnit]),true)
  assert.equal(validCanvasGeometry(twoValue,[{...twoUnit,reverseSum:true,segments:twoUnit.segments.map((s,i)=>({...s,length:i*2}))}]),false)
  // Actual native reversal of [1e16,1,1] preserves the original sum.
  const p0={x:0,y:0},p1={x:1e16,y:0},p2={x:1e16,y:1},p3={x:1e16,y:2}
  const reverseShape:Extract<CanvasGeometry,{kind:'joinedPath'}>={kind:'joinedPath',path:['shape'],start:p3,end:p0,closed:false,length:1e16,
    startTangentAngleDeg:270,endTangentAngleDeg:0,segments:[{kind:'line',start:p3,end:p2,length:1},{kind:'line',start:p2,end:p1,length:1},{kind:'line',start:p1,end:p0,length:1e16}],reverseSum:true}
  const reverseValue={shape:{kind:'joinedPath',start:p3,end:p0,closed:false,length:1e16,startAngleDeg:270,endAngleDeg:0}}
  assert.equal(validCanvasGeometry(reverseValue,[reverseShape]),true)
  assert.equal(validCanvasGeometry(reverseValue,[{...reverseShape,reverseSum:false}]),false)
  const offsetShape={...reverseShape,kind:'offsetLine' as const}
  const offsetValue={shape:{...reverseValue.shape,kind:'offsetLine',warnings:[]}}
  assert.equal(validCanvasGeometry(offsetValue,[offsetShape]),true)
  assert.equal(validCanvasGeometry(offsetValue,[{...offsetShape,reverseSum:false}]),false)

})

test('native offset carrier admits genuine discontinuities without relaxing joined path continuity',()=>{
  const a={x:0,y:0},b={x:20,y:0},c={x:80,y:0},d={x:100,y:0}
  const shape:Extract<CanvasGeometry,{kind:'offsetLine'}>={kind:'offsetLine',path:['offset'],start:a,end:d,closed:false,length:40,reverseSum:false,startTangentAngleDeg:0,endTangentAngleDeg:180,segments:[{kind:'line',start:a,end:b,length:20},{kind:'line',start:c,end:d,length:20}]}
  const value={offset:{kind:'offsetLine',start:a,end:d,closed:false,length:40,startAngleDeg:0,endAngleDeg:180,warnings:[]}}
  assert.equal(validCanvasGeometry(value,[shape]),true)
  assert.equal(validCanvasGeometry({offset:{...value.offset,kind:'joinedPath'}},[{...shape,kind:'joinedPath'}]),false)
  const joined={...shape,kind:'joinedPath',offsetDerived:true}
  const selected={offset:{...value.offset,kind:'joinedPath'}}
  assert.equal(validCanvasGeometry(selected,[joined]),true)
  assert.equal(validCanvasGeometry(value,[{...shape,offsetDerived:true}]),false)
  for(const offsetDerived of [false,1,'true',null,undefined])assert.equal(validCanvasGeometry(selected,[{...joined,offsetDerived}]),false)
  for(const patch of [{reference:{kind:'nativeRef'}},{reverseSum:true},{measurement:{}},{segments:[shape.segments[0],{...shape.segments[1],length:0}]}]){
    assert.equal(validCanvasGeometry(selected,[{...joined,...patch}]),false)
  }
  assert.equal(validCanvasGeometry({offset:{...selected.offset,length:41}},[{...joined,length:41}]),false)
  assert.equal(validCanvasGeometry({offset:{...selected.offset,closed:true}},[{...joined,closed:true}]),false)
  assert.equal(validCanvasGeometry(value,[{...shape,reverseSum:true}]),false)
  assert.equal(validCanvasGeometry(value,[{...shape,segments:[shape.segments[0]!,{...shape.segments[1]!,length:0}]}]),false)
})

test('native derived offset measurement is a bounded distinct transport lane',()=>{
  const a={x:0,y:0},b={x:3,y:0},c={x:6,y:0},d={x:4,y:2},e={x:5,y:2}
  const shape:Extract<CanvasGeometry,{kind:'offsetLine'}>={kind:'offsetLine',path:['far'],start:a,end:c,closed:false,length:7.25,reverseSum:false,startTangentAngleDeg:0,endTangentAngleDeg:0,
    segments:[{kind:'line',start:a,end:b,length:3},{kind:'bezier',start:b,end:c,control1:d,control2:e,length:4.2}],measurement:{contributions:[3,4.25],reverseSum:false}}
  const value={far:{kind:'offsetLine',start:a,end:c,closed:false,length:shape.length,startAngleDeg:0,endAngleDeg:0,warnings:[]}}
  assert.equal(validCanvasGeometry(value,[shape]),true)
  const joined={...shape,kind:'joinedPath',offsetDerived:true}
  const selected={far:{...value.far,kind:'joinedPath'}}
  assert.equal(validCanvasGeometry(selected,[joined]),true)
  assert.equal(validCanvasGeometry(selected,[{...joined,reference:{}}]),false)
  const closed={...joined,closed:true,end:a,segments:[shape.segments[0],{...shape.segments[1],end:a}]}
  assert.equal(validCanvasGeometry({far:{...selected.far,closed:true,end:a}},[closed]),false)
  for(const measurement of [undefined,{contributions:[3,4.24],reverseSum:false},{contributions:[2,5.25],reverseSum:false},
    {contributions:[3,4.25],reverseSum:true},{contributions:[7.25],reverseSum:false},{contributions:[3,Infinity],reverseSum:false},
    {contributions:[3,4.25],reverseSum:false,nativeRef:'not a transport field'}]){
    assert.equal(validCanvasGeometry(value,[{...shape,measurement}]),false)
    assert.equal(validCanvasGeometry(selected,[{...joined,measurement}]),false)
  }
  assert.equal(validCanvasGeometry({far:{...value.far,kind:'joinedPath'}},[{...shape,kind:'joinedPath'}]),false)
})
