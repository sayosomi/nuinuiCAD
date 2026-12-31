import type { CanvasGeometryHitCandidate, ScreenPoint } from '../components/DrawingCanvasHitTest'
import type { CanvasHoverIdentityState, CanvasIdentityCandidate } from '../components/DrawingCanvasTypes'
import { hoverPopupFor } from '../components/canvasHoverIdentity'
import type { CanvasDisplayDefaults } from '../state/canvasDisplayDefaults'

type Frame = {
  current:()=>boolean
  hits:(pointer:ScreenPoint)=>readonly CanvasGeometryHitCandidate[]
  paths:ReadonlyMap<string,readonly string[]>
  display:CanvasDisplayDefaults
  primary:string|null
}

export function createCanvasHover(capture:()=>Frame, labels:(ids:ReadonlySet<string>,repainting:boolean)=>void,
  menu:(popup:CanvasHoverIdentityState)=>void){
  let pending:{id:number;pointer:ScreenPoint}|undefined
  let frame:Frame|undefined
  let ids=new Set<string>()
  let popup:CanvasHoverIdentityState=null

  function present(next:CanvasHoverIdentityState,repainting=false){
    const candidates=next?.candidates??[]
    if(ids.size!==candidates.length||candidates.some(c=>!ids.has(c.elementId))){
      ids=new Set(candidates.map(c=>c.elementId))
      labels(ids,repainting)
    }
    const visible=frame&&next?hoverPopupFor(next,frame.primary,frame.display.showCanvasPointNames,frame.display.showCanvasGeometryNames):null
    if(visible||popup)menu(visible)
    popup=visible
  }
  function clear(repainting=false){
    if(pending)window.cancelAnimationFrame(pending.id)
    pending=undefined
    frame=undefined
    present(null,repainting)
  }
  function move(pointer:ScreenPoint){
    if(pending){pending.pointer=pointer;return}
    frame??=capture()
    const request={id:0,pointer}
    pending=request
    request.id=window.requestAnimationFrame(()=>{
      if(request!==pending)return
      pending=undefined
      if(!frame?.current()){clear();return}
      const seen=new Set<string>(),candidates:CanvasIdentityCandidate[]=[]
      for(const hit of frame.hits(request.pointer)){
        const path=frame.paths.get(hit.elementId)
        if(!path||!hit.name.trim()||seen.has(hit.elementId))continue
        seen.add(hit.elementId)
        candidates.push({...hit,representativeScreen:request.pointer,ownerPath:path.length>1?path.slice(0,-1).join('.'):'::'})
      }
      present(candidates.length?{pointer:request.pointer,candidates}:null)
    })
  }
  return {move,clear}
}
