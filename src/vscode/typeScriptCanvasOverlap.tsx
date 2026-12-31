import { createPortal } from 'react-dom'
import { createRoot } from 'react-dom/client'
import type { SourceOutput } from '@nuinuicad/sdk/development'
import type { OrderedSelectionUpdateMode } from '../model/documentSelection'
import { CanvasOverlapCandidateMenu } from '../components/CanvasOverlapCandidateMenu'
import { candidateWheelDeltaFor } from '../components/canvasCandidateWheel'
import { CANVAS_ORDINARY_OVERLAP_ROW_PREFIX, canvasOverlapOptionDomId, canvasOverlapRowId, canvasOverlapRowIdentity, canvasOverlapRowsAreUnambiguous } from '../components/canvasOverlapIdentity'
import type { BezierHandleOverlay } from '../components/DrawingCanvasTypes'
import type { CanvasGeometryHitCandidate } from '../components/DrawingCanvasHitTest'
import type { CanvasPresentation } from '../components/canvasPresentation'
import type { ViewportSize } from '../geometry/viewport'

type Opening = {
  hits: readonly (CanvasGeometryHitCandidate & {bezierHandle?:BezierHandleOverlay})[]
  outputs: readonly SourceOutput[]
  anchor: {x:number;y:number}
  size: ViewportSize
  presentation: CanvasPresentation
  current: () => boolean
  mode: OrderedSelectionUpdateMode
}

// The accepted display and its output ledger are immutable for this session.
// Only build the hit-to-output join on an ambiguous release.
function overlapRows({hits,outputs,anchor,presentation}:Opening){
  const candidates=hits.map(hit=>({...hit,representativeScreen:anchor}))
  if(!canvasOverlapRowsAreUnambiguous(candidates))return []
  const ids=new Set(hits.map(hit=>hit.elementId))
  const actual=new Map<string,SourceOutput|null>()
  for(const output of outputs){
    const id=JSON.stringify(output.path)
    if(ids.has(id))actual.set(id,actual.has(id)?null:output)
  }
  return candidates.flatMap(candidate=>{
    const identity=canvasOverlapRowIdentity(candidate),id=canvasOverlapRowId(identity)
    const output=actual.get(candidate.elementId)
    if(!output)return []
    const owner=output.path.slice(0,-1)
    const handle=candidate.bezierHandle
    const knot=handle?.intermediatePointId===undefined?undefined:Number(handle.intermediatePointId)+1
    const detail=handle?presentation.text('canvas.draggableHandle.'+handle.role,handle.role)+(knot===undefined?'':' '+knot):candidate.kind
    return [{id,identity,name:candidate.name,detail,handleId:handle?.id,groupPath:owner.length?owner.join('.'):'::',output}]
  })
}

export function createTypeScriptCanvasOverlap(canvas:HTMLCanvasElement,viewport:HTMLElement,
  repaint:()=>void,commit:(output:SourceOutput,mode:OrderedSelectionUpdateMode,handleId?:string)=>void){
  // Portal preserves the shared direct-child viewport styling and placement.
  const root=createRoot(document.createDocumentFragment())
  type Session=Opening & {rows:ReturnType<typeof overlapRows>;index:number;remainder:number;token:number}
  let active:Session|undefined,sequence=0
  function retire(){
    if(!active)return
    active=undefined
    root.render(null)
  }
  function cancel(){
    if(!active)return
    retire()
    repaint()
  }
  function valid(session:Session){
    if(session!==active)return false
    if(session.current())return true
    cancel()
    return false
  }
  function choose(session:Session,index:number){
    const row=session.rows[index]
    if(!row||!valid(session))return
    retire()
    if(row.handleId)commit(row.output,session.mode,row.handleId)
    else commit(row.output,session.mode)
  }
  function render(session:Session){
    const {presentation,rows,index,anchor,size}=session
    root.render(createPortal(<CanvasOverlapCandidateMenu
      key={session.token} anchor={anchor} viewportSize={size} candidates={rows} activeIndex={index}
      idPrefix={CANVAS_ORDINARY_OVERLAP_ROW_PREFIX} className="canvas-overlap-candidate-menu--ordinary"
      ariaLabel={presentation.text('canvas.candidate.overlapSelection','Overlapping selection candidates')}
      unnamedLabel={presentation.text('canvas.candidate.unnamed','(unnamed)')}
      onFocusViewport={()=>{if(valid(session))canvas.focus()}}
      onActivate={i=>choose(session,i)}
      onKeyDown={event=>{
        if(session!==active)return
        if(event.key===' '){event.preventDefault();event.stopPropagation();return}
        if(!key(event))return
        if(!active){canvas.focus();return}
        const row=document.getElementById(canvasOverlapOptionDomId(rows[session.index]!.identity))
        if(row&&event.currentTarget.contains(row))row.focus({preventScroll:true})
      }}
    />,viewport))
    repaint()
  }
  function cycle(session:Session,delta:number){
    session.index=(session.index+delta+session.rows.length)%session.rows.length
    render(session)
  }
  function key(event:Pick<KeyboardEvent,'key'|'preventDefault'|'stopPropagation'>){
    const session=active
    if(!session||!['Escape','Enter','ArrowDown','ArrowUp'].includes(event.key))return false
    event.preventDefault()
    event.stopPropagation()
    if(!valid(session))return true
    if(event.key==='Escape')cancel()
    else if(event.key==='Enter')choose(session,session.index)
    else cycle(session,event.key==='ArrowDown'?1:-1)
    return true
  }
  function wheel(event:WheelEvent){
    const session=active
    if(!session)return
    event.stopPropagation()
    if(!event.cancelable)return
    event.preventDefault()
    if(!valid(session))return
    const next=candidateWheelDeltaFor({remainder:session.remainder,deltaY:event.deltaY,deltaMode:event.deltaMode,viewportHeight:session.size.height})
    session.remainder=next.remainder
    if(next.cycles)cycle(session,next.cycles)
  }
  viewport.addEventListener('wheel',wheel,{capture:true,passive:false})
  return {
    get preview(){return active?.rows[active.index]?.id},
    get previewChoice(){return active?{output:active.rows[active.index]!.output,mode:active.mode,...(active.rows[active.index]!.handleId?{handleId:active.rows[active.index]!.handleId}:{})}:undefined},
    open(opening:Opening){
      if(opening.hits.length<2||!opening.current())return false
      const rows=overlapRows(opening)
      if(rows.length!==opening.hits.length)return false
      active={...opening,rows,index:0,remainder:0,token:++sequence}
      canvas.focus()
      render(active)
      return true
    },
    invalidate(){if(active&&!active.current())retire()},
    cancel,key,
    dispose(){active=undefined;viewport.removeEventListener('wheel',wheel,true);root.unmount()}
  }
}
