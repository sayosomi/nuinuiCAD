import type {CanvasGeometry} from '@nuinuicad/sdk/development'
import {orderedPathStationFor,orderedSegmentStationFor,type OrderedPathStation} from '../geometry/linePaths'

// Adapt the certified consumed SDK operand, not the displayed Canvas item.
// Traversal remains owned by the legacy ordered path implementation.
export function typeScriptStationTraversal(geometry:Exclude<CanvasGeometry,{kind:'point'}>,from:'start'|'end',length:number):OrderedPathStation|null{
  if(!Number.isFinite(length)||length<=0)return null
  switch(geometry.kind){
    case 'segment':return from==='start'?orderedSegmentStationFor(geometry.start,geometry.end):orderedSegmentStationFor(geometry.end,geometry.start)
    case 'arc':return orderedPathStationFor({...geometry,kind:'arcLine'},from)
    case 'bezier':return orderedPathStationFor({kind:'bezierCurve',segments:[...geometry.segments],length},from)
    case 'polyline':return orderedPathStationFor({...geometry,segments:[...geometry.segments]},from)
    case 'joinedPath':case 'offsetLine':return orderedPathStationFor({...geometry,segments:geometry.segments.map(segment=>({...segment}))},from)
  }
}
