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
  obscuredPointNames?:ReadonlySet<string>
}

// Reserve a selected point's caption space for its own name. This affects
// text only. Every coincident occurrence remains in hit tests and menus.
export function obscuredNamesAtSelection(points:readonly {id:string;name:string;screen:ScreenPoint}[],
  selection:ReadonlySet<string>,primary:string|null){
  const labels=new Map<string,string>()
  const key=(p:ScreenPoint)=>p.x+','+p.y
  for(const p of points){
    if(!selection.has(p.id)||!p.name.trim())continue
    const anchor=key(p.screen)
    if(p.id===primary||!labels.has(anchor))labels.set(anchor,p.id)
  }
  if(!labels.size)return
  const obscured=new Set<string>()
  for(const p of points){
    const label=labels.get(key(p.screen))
    if(label!==undefined&&label!==p.id)obscured.add(p.id)
  }
  return obscured
}

// Like the legacy point overlay, indicate fixed points only when the
// draggable-target aid is on. Coincident aliases must not hide a movable point.
export function pointCursor(hits:readonly CanvasGeometryHitCandidate[],draggable?:ReadonlySet<string>){
  let fixed=false
  for(const hit of hits){
    if(hit.kind!=='point')continue
    if(!draggable||draggable.has(hit.elementId))return 'grab'
    fixed=true
  }
  return fixed?'default':undefined
}

export function createCanvasHover(capture:()=>Frame, labels:(ids:ReadonlySet<string>,repainting:boolean)=>void,
  menu:(popup:CanvasHoverIdentityState)=>void,cursor:(hits:readonly CanvasGeometryHitCandidate[])=>void){
  let pending:{id:number;pointer:ScreenPoint;cursorOnly:boolean}|undefined
  let frame:Frame|undefined
  let ids=new Set<string>()
  let popup:CanvasHoverIdentityState=null

  function present(next:CanvasHoverIdentityState,repainting=false){
    const candidates=next?.candidates??[]
    if(ids.size!==candidates.length||candidates.some(c=>!ids.has(c.elementId))){
      ids=new Set(candidates.map(c=>c.elementId))
      labels(ids,repainting)
    }
    const visible=frame&&next?hoverPopupFor(next,frame.primary,frame.display.showCanvasPointNames,frame.display.showCanvasGeometryNames,frame.obscuredPointNames):null
    if(visible||popup)menu(visible)
    popup=visible
  }
  function clear(repainting=false){
    const pointer=pending?.pointer
    if(pending)window.cancelAnimationFrame(pending.id)
    pending=undefined
    frame=undefined
    cursor([])
    present(null,repainting)
    return pointer
  }
  function hideNames(){
    if(pending)pending.cursorOnly=true
    present(null)
  }
  function move(pointer:ScreenPoint,cursorOnly=false){
    if(pending){pending.pointer=pointer;pending.cursorOnly=cursorOnly;return}
    frame??=capture()
    const request={id:0,pointer,cursorOnly}
    pending=request
    request.id=window.requestAnimationFrame(()=>{
      if(request!==pending)return
      pending=undefined
      if(!frame?.current()){clear();return}
      const hits=frame.hits(request.pointer)
      cursor(hits)
      if(request.cursorOnly)return
      const seen=new Set<string>(),candidates:CanvasIdentityCandidate[]=[]
      for(const hit of hits){
        const path=frame.paths.get(hit.elementId)
        if(!path||!hit.name.trim()||seen.has(hit.elementId))continue
        seen.add(hit.elementId)
        candidates.push({...hit,representativeScreen:request.pointer,ownerPath:path.length>1?path.slice(0,-1).join('.'):'::'})
      }
      present(candidates.length?{pointer:request.pointer,candidates}:null)
    })
  }
  return {move,clear,hideNames}
}
