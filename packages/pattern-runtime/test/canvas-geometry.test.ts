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
