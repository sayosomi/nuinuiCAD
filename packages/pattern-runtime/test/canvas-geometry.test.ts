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
