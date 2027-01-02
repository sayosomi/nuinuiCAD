import type { CanvasGeometry } from '@nuinuicad/sdk/development'
import type { CanvasRangeMembership } from '../../packages/pattern-runtime/src/returned-parts'
import { canvasPathSegmentsDrawingBounds } from '../geometry/canvasDrawingBounds'
import { createPartRangeResolver } from './typeScriptCanvasBelonging'
import { canvasSelection } from './typeScriptCanvasSelection'

function extentPoints(item:CanvasGeometry,fit:boolean){
  if(item.kind==='point')return [item.point]
  if(item.kind==='segment')return [item.start,item.end]
  if(item.kind==='polyline')return item.segments.flatMap(s=>[s.start,s.end])
  const bounds=canvasPathSegmentsDrawingBounds(
    item.kind==='bezier'?item.segments.map(segment=>({...segment,kind:'bezier' as const})):
    item.kind==='arc'?[{kind:'arc',center:item.center,radius:item.radius,startAngleDeg:item.presentationStartAngleDeg,sweepAngleDeg:item.sweepAngleDeg}]:
    item.segments
  )
  const endpoints=item.kind==='bezier'?[]:[item.start,item.end]
  if(!bounds)return fit?endpoints:[]
  return [...endpoints,{x:bounds.minX,y:bounds.minY},{x:bounds.maxX,y:bounds.maxY}]
}

// Fit retains its existing endpoint fallback. A logical frame requires a
// complete extent for every visible member, including interior extrema.
export function drawingBounds(geometry:readonly CanvasGeometry[],fit?:{showPoints:boolean;ids?:ReadonlySet<string>}){
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity
  for(const item of geometry){
    if(fit&&(fit.ids?!fit.ids.has(JSON.stringify(item.path)):!fit.showPoints&&item.kind==='point'))continue
    const points=extentPoints(item,!!fit)
    if(!fit&&!points.length)return
    for(const p of points){
      minX=Math.min(minX,p.x);minY=Math.min(minY,p.y)
      maxX=Math.max(maxX,p.x);maxY=Math.max(maxY,p.y)
    }
  }
  if([minX,minY,maxX,maxY].every(Number.isFinite))return {minX,minY,maxX,maxY}
}

// One accepted publication. Pan, zoom, hover and label preferences change
// neither structural ownership nor which bodies are visible.
export function createCanvasRanges(tree:CanvasRangeMembership,geometry:readonly CanvasGeometry[],isPartSite:(site:string)=>boolean,styleVisible?:ReadonlySet<string>){
  const resolver=createPartRangeResolver(tree,geometry)
  let projected:{all:Set<string>;nonPoints:Set<string>;items:Map<string,CanvasGeometry>}|undefined
  function projection(){
    if(!projected){
      const items=new Map<string,CanvasGeometry>(),nonPoints=new Set<string>()
      for(const item of geometry){
        const key=JSON.stringify(item.path)
        if(styleVisible&&!styleVisible.has(key))continue
        items.set(key,item)
        if(item.kind!=='point')nonPoints.add(key)
      }
      projected={items,nonPoints,all:new Set(items.keys())}
    }
    return projected
  }
  type Selection=ReturnType<typeof canvasSelection>
  let cached:{selection:Selection;showPoints:boolean;next:ReturnType<typeof resolver.resolve>}|undefined
  function next(selection:Selection,showPoints:boolean){
    if(cached?.selection!==selection||cached.showPoints!==showPoints){
      const visible=showPoints?projection().all:projection().nonPoints
      const {paths,range}=selection
      const site=selection.navigation?.target.site
      const instanceSite=site&&isPartSite(site)?site:undefined
      cached={selection,showPoints,next:resolver.resolve({paths,range,instanceSite},visible)}
    }
    return cached.next
  }
  function select(value:NonNullable<ReturnType<typeof next>>[number]){
    if(!cached?.next?.includes(value))return
    const {items}=projection()
    const paths=value.paths
    const members=paths.map(path=>items.get(JSON.stringify(path))!)
    const bounds=drawingBounds(members)
    if(bounds)return canvasSelection(paths,undefined,{...value.range,path:value.path,bounds})
  }
  return {geometry,next,select}
}
