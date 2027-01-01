import type {CanvasGeometry} from '@nuinuicad/sdk/development'
import {canvasBodyKeys} from '../../packages/pattern-runtime/src/canvas-geometry'
import type {TypeScriptDrawingPresentation} from '../geometry/typeScriptPresentation'
import type {ImmutableGeometryReveal} from './canvasImmutableGeometryReveal'
import type {SourceSegment} from '../geometry/offsetPathTypes'
import type {CanvasLayerPresentation} from '../model/canvasLayerPresentation'

// Style and Layer view visibility are presentation only. Preserve actual canonical occurrence paths
// and let a synthetic path projection inherit the visible state of its own
// path body; a separately returned alias is a different drawing occurrence.
export function styleVisibleGeometry(geometry:readonly CanvasGeometry[],presentation:TypeScriptDrawingPresentation|undefined,layers?:CanvasLayerPresentation){
  const hidden=new Set<string>()
  for(const [id,value] of presentation?.resolutions??[])if(value.visible.value===false)hidden.add(id)
  if(layers?.hiddenLayerIds.size)for(const [body,id] of layers.layerIdByElementId)if(layers.hiddenLayerIds.has(id))hidden.add(body)
  if(!hidden.size)return geometry
  const bodies=canvasBodyKeys(geometry)
  return geometry.filter(item=>{
    const id=JSON.stringify(item.path)
    if(hidden.has(id))return false
    if(bodies.has(id)||item.kind!=='point')return true
    return !hidden.has(JSON.stringify(item.path.slice(0,-1)))
  })
}

// The existing read-only temporary Reveal overlay consumes exact native
// paths. Do not synthesize a legacy editable element or a hit-test region.
export function typeScriptRevealShape(item:CanvasGeometry):ImmutableGeometryReveal{
  const displayName=item.path.join('.')
  if(item.kind==='point')return {kind:'point',point:item.point,displayName}
  let segments:readonly SourceSegment[]
  switch(item.kind){
    case 'segment':segments=[{kind:'line',start:item.start,end:item.end}];break
    case 'bezier':segments=item.segments.map(s=>({...s,kind:'bezier'}));break
    case 'arc':segments=[{kind:'arc',center:item.center,radius:item.radius,startAngleDeg:item.presentationStartAngleDeg,sweepAngleDeg:item.sweepAngleDeg}];break
    case 'polyline':segments=item.segments.map(s=>({kind:'line',start:s.start,end:s.end}));break
    case 'joinedPath':case 'offsetLine':segments=item.segments;break
  }
  return {kind:'path',segments,displayName}
}
