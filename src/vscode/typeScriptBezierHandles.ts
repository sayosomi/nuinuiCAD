import type { BezierHandle, CanvasGeometry, CanvasPosition } from '@nuinuicad/sdk/development'
import type { BezierHandleOverlay } from '../components/DrawingCanvasTypes'
import type { Viewport, ViewportSize } from '../geometry/viewport'
import { worldToScreen } from '../geometry/viewport'
export type TypeScriptBezierHandle = BezierHandleOverlay & {
  handle:BezierHandle;path:readonly string[];draggable?:boolean;highlighted?:boolean
}
export const TS_BEZIER_HANDLE_HIT_RADIUS=9
/** Derive screen controls only from the actual selected SDK curve. The
 * independently requested roster determines editability, never geometry. */
export function typeScriptBezierHandles(geometry:readonly CanvasGeometry[],selected:ReadonlySet<string>,
  size:ViewportSize,viewport:Viewport,roster:ReadonlySet<string>,highlighted?:string,showAll=false):TypeScriptBezierHandle[]{
  const result:TypeScriptBezierHandle[]=[]
  if(!selected.size&&!showAll)return result
  for(const item of geometry){
    const curveId=JSON.stringify(item.path)
    if(item.kind!=='bezier'||(!showAll&&!selected.has(curveId))||!item.segments.length)continue
    const add=(handle:BezierHandle,role:BezierHandleOverlay['role'],anchor:CanvasPosition,control:CanvasPosition,index?:number)=>{
      const id=JSON.stringify([curveId,handle])
      if(!selected.has(curveId)&&!roster.has(id))return
      result.push({id,curveId,role,handle,path:item.path,...(index!==undefined?{intermediatePointId:String(index)}:{}),
        anchor:worldToScreen(anchor,size,viewport),control:worldToScreen(control,size,viewport),
        draggable:showAll&&roster.has(id),highlighted:highlighted===id})
    }
    const first=item.segments[0]!,last=item.segments.at(-1)!
    add('startLength','start',first.start,first.control1)
    for(let i=0;i<item.segments.length-1;i++){
      const incoming=item.segments[i]!,outgoing=item.segments[i+1]!
      add(`intermediates[${i}].incoming`,'intermediateIncoming',incoming.end,incoming.control2,i)
      add(`intermediates[${i}].outgoing`,'intermediateOutgoing',outgoing.start,outgoing.control1,i)
    }
    add('endLength','end',last.end,last.control2)
  }
  return result
}
export const typeScriptBezierHandleId=(path:readonly string[],handle:BezierHandle)=>JSON.stringify([JSON.stringify(path),handle])
