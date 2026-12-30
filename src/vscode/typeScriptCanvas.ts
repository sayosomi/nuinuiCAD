import { BrowserWorkerTransport } from '../../packages/pattern-runtime/src/browser'
import { PatternSession } from '../../packages/pattern-runtime/src/session'
import { createCanvasNavigation, type CanvasNavigationSelection, type CanvasSourceTarget } from '../../packages/pattern-runtime/src/canvas-navigation'
import type { SourceSites } from '../../packages/pattern-runtime/src/source-sites'
import type { ExecutionAuthority, ExecutionResult, PreparedPattern } from '../../packages/pattern-runtime/src/contracts'
import type { CanvasGeometry, CanvasPosition, CanvasCubic, SourceOutput, SourceUse } from '@nuinuicad/sdk/development'
import { renderCanvasGeometry } from '../components/canvasRenderer'
import { hitTestCanvasGeometry, sampleBezierCurveScreenPoints } from '../components/DrawingCanvasHitTest'
import { worldToScreen, panViewportByScreenDelta, zoomViewportAt, type Viewport } from '../geometry/viewport'
import { fitCanvasViewportToBounds } from '../geometry/canvasViewportFit'
import { resolveVSCodeCanvasTheme } from './vscodeCanvasTheme'
import type { ComputedPoint } from '../types/geometry'
import type { CanvasGridSettings } from '../components/canvasGrid'
import './typeScriptCanvas.css'

export type PreviewTestInput = {action:'click'|'pan'|'zoom'|'fit'|'cancel';x:number;y:number}
export type PreviewHostMessage = {type:'showReferenceDraft';generation:number;predecessor:number} | {type:'requestReferenceCopy';generation:number;request:number} | {type:'startReferencePick';generation:number;request:number;kind:'point'|'path';site:string;role:string;provisionalGeneration?:number}
  | {type:'verifyReferencePick'|'verifyReferenceCopy';generation:number;request:number;pattern:PreparedPattern;authority:ExecutionAuthority;wasm:number[]}
  | {type:'finishReferenceCopy';generation:number;request:number} | {type:'finishReferencePick';generation:number;request:number} | {type:'revealSource';generation:number;request:number;file:string;offset:number;selectionStart:number;selectionEnd:number} | {type:'definitionSource';generation:number;request:number} | {type:'applyReveal';generation:number;request:number} | {type:'testInput';generation:number;input:PreviewTestInput} | {type:'invalidate';generation:number;diagnostic?:string} | {type:'accept';generation:number} |
  {type:'preview';generation:number;pattern:PreparedPattern;authority:ExecutionAuthority;wasm:number[]}
export type PreviewViewMessage = {type:'referenceDraftFailurePending';generation:number} | {type:'referenceDraftDisplay';generation:number;predecessor:number;geometry:readonly CanvasGeometry[];viewport:Viewport;size:{width:number;height:number};status:string} | {type:'referenceCopyStatus';generation:number;request:number;diagnostic?:string} | {type:'referenceCopyResult';generation:number;request:number;expression:string} | {type:'acceptedDisplay';generation:number;sourceFingerprint:string} | {type:'referencePickStatus';generation:number;request:number;status:string;diagnostic?:string;viewport?:Viewport;size?:{width:number;height:number}} | {type:'referenceCopyChoice';generation:number;request:number;selected?:SourceOutput;uses:readonly SourceUse[]} | {type:'referencePickChoice';generation:number;request:number;selected:SourceOutput;alternatives?:readonly SourceOutput[];uses:readonly SourceUse[]}
  | {type:'referencePickVerified';generation:number;request:number;sourceFingerprint:string;outputs?:readonly SourceOutput[];uses?:readonly SourceUse[];diagnostic?:string} | {type:'referenceCopyVerified';generation:number;request:number;sourceFingerprint:string;outputs?:readonly SourceOutput[];uses?:readonly SourceUse[];diagnostic?:string}
  | {type:'referenceCopyCancelled';generation:number;request:number} | {type:'referencePickCancelled';generation:number;request:number} | {type:'navigation';generation:number;request:number;target?:CanvasSourceTarget} | {type:'revealApplied';generation:number;request:number;paths:readonly (readonly string[])[]} | {type:'ready'} | {type:'candidate';generation:number;sourceFingerprint:string} | {type:'rendered';generation:number;viewName?:string;paths:readonly string[][];geometry?:readonly CanvasGeometry[];viewport?:Viewport;size?:{width:number;height:number};diagnostic?:string} |
  {type:'selection';generation:number;path:readonly string[]|null;viewport:Viewport} | {type:'interaction';generation:number;viewport:Viewport}

const api=(window as Window & {acquireVsCodeApi?:()=>{postMessage(m:PreviewViewMessage):void}}).acquireVsCodeApi?.()
if(!api)throw Error('VS Code Webview API required')
const nonce=document.documentElement.dataset.previewNonce
if(!nonce)throw Error('Trusted Canvas isolation nonce missing')
const observe=document.documentElement.dataset.previewObservation==='true'
const send=(m:PreviewViewMessage)=>{if(m.type==='ready'||m.type==='acceptedDisplay'||m.type==='candidate'||m.type==='navigation'||m.type==='revealApplied'||m.type==='referenceCopyChoice'||m.type==='referencePickChoice'||m.type==='referencePickVerified'||m.type==='referenceCopyVerified'||m.type==='referenceCopyCancelled'||m.type==='referencePickCancelled'||observe)api.postMessage(m)}
const canvas=document.querySelector<HTMLCanvasElement>('canvas')!
const status=document.querySelector<HTMLElement>('[role=status]')!
const diagnostic=document.querySelector<HTMLElement>('[role=alert]')!
const fit=document.querySelector<HTMLButtonElement>('[data-fit]')!
const context=canvas.getContext('2d')
if(!context)throw Error('Canvas context unavailable')
let authority:ExecutionAuthority|undefined
const session=new PatternSession(()=>authority??{projectId:'',revision:'',sourceFingerprint:'',entry:{file:'',exportName:''},dependencies:[],trusted:false},()=>new BrowserWorkerTransport(document,nonce),5000)
let generation=0,selected:string|null=null,geometry:readonly CanvasGeometry[]=[],viewport:Viewport={panX:0,panY:0,zoom:1},fitPending=false
let initialEntry:string|undefined
let pending:{result:ExecutionResult;entry:string;name:string;sites?:SourceSites}|undefined
let navigation:ReturnType<typeof createCanvasNavigation>|undefined
let navigationData:{sites:SourceSites;outputs:readonly SourceOutput[];uses:readonly SourceUse[]}|undefined
let provisionalDisplay=false
let lastDisplay:{generation:number;geometry:readonly CanvasGeometry[];data:NonNullable<typeof navigationData>;viewport:Viewport}|undefined
let activePick:{request:number;kind:'point'|'path';site:string;role:string;claimed:boolean;provisional:boolean;data:NonNullable<typeof navigationData>}|undefined
let proofSession:PatternSession|undefined
let activeCopy:{request:number;selection:string;claimed:boolean}|undefined
function resetCopy(notify=false){
  const copy=activeCopy
  if(!copy)return
  activeCopy=undefined
  if(copy.claimed){proofSession?.stop();proofSession=undefined}
  if(notify)send({type:'referenceCopyCancelled',generation,request:copy.request})
}
function resetPick(){if(activePick?.provisional&&!navigationData){geometry=[];selected=null;provisionalDisplay=false}activePick=undefined;proofSession?.stop();proofSession=undefined}
const currentNavigation=()=>navigation??(navigationData?(navigation=createCanvasNavigation(navigationData.sites,navigationData.outputs,geometry.map(item=>item.path))):undefined)
let selectedNavigation:CanvasNavigationSelection|undefined
let pendingReveal:{request:number;selection:CanvasNavigationSelection}|undefined
let startedGeneration:number|undefined
const data=()=>{
  const points:ComputedPoint[]=[],lines:{elementId:string;name:string;start:CanvasPosition;end:CanvasPosition}[]=[],curves:{elementId:string;name:string;segments:readonly CanvasCubic[]}[]=[]
  const ids:string[]=[],paths=new Map<string,readonly string[]>()
  for(const item of geometry){
    const elementId=JSON.stringify(item.path),name=item.path.join('.')
    ids.push(elementId);paths.set(elementId,item.path)
    if(item.kind==='point')points.push({kind:'point',elementId,name,...item.point})
    else if(item.kind==='segment')lines.push({elementId,name,start:item.start,end:item.end})
    else curves.push({elementId,name,segments:item.segments})
  }
  return {points,lines,curves,ids,paths}
}
const size=()=>({width:canvas.clientWidth,height:canvas.clientHeight})
const fitDrawing=(ids?:ReadonlySet<string>)=>{
  const positions=geometry.filter(item=>!ids||ids.has(JSON.stringify(item.path))).flatMap(item=>item.kind==='point'?[item.point]:item.kind==='segment'?[item.start,item.end]:item.segments.flatMap(s=>[s.start,s.control1,s.control2,s.end]))
  if(!positions.length)return
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity
  for(const p of positions){minX=Math.min(minX,p.x);minY=Math.min(minY,p.y);maxX=Math.max(maxX,p.x);maxY=Math.max(maxY,p.y)}
  const next=fitCanvasViewportToBounds({bounds:{minX,minY,maxX,maxY},size:size(),currentZoom:viewport.zoom,maxZoom:100})
  if(next)viewport=next
}
function paint(){
  canvas.dataset.vscodeContext=JSON.stringify({webviewSection:selected&&!activePick?'element':'canvas'})
  const d=data(),s=size(),dpr=window.devicePixelRatio||1
  if(s.width<=0||s.height<=0)return
  if(fitPending){fitPending=false;fitDrawing()}
  const width=Math.ceil(s.width*dpr),height=Math.ceil(s.height*dpr)
  if(canvas.width!==width)canvas.width=width
  if(canvas.height!==height)canvas.height=height
  context!.setTransform(dpr,0,0,dpr,0,0)
  // A preview is an evaluated geometry presentation, not a synthetic legacy
  // document. Use exactly the existing Canvas painter and viewport mapping.
  const rankById=new Map(d.ids.map((id,index)=>[id,index]))
  const grid:CanvasGridSettings={enabled:false,snapEnabled:false,spacingMm:10,majorEvery:5}
  renderCanvasGeometry({ctx:context!,size:s,viewport,lines:d.lines,curves:d.curves,points:d.points,arcs:[],offsetLines:[],drawingOrder:{ids:d.ids,rankById},
    visibleElementIds:new Set(d.ids),selectedElementIdSet:new Set(selectedNavigation?.paths.map(path=>JSON.stringify(path))??(selected?[selected]:[])),selectedElementId:selected,
    canvasTheme:resolveVSCodeCanvasTheme(getComputedStyle(document.body)),canvasGridSettings:grid,showCanvasPoints:true,isPointPickActive:activePick?.kind==='point',isNumericReferencePickActive:false,isLinePickActive:activePick?.kind==='path'})
}
const observer=new ResizeObserver(paint);observer.observe(canvas)
const themeObserver=new MutationObserver(paint);themeObserver.observe(document.body,{attributes:true,attributeFilter:['class','style']})
function clear(message='Updating Canvas…'){resetCopy();resetPick();session.stop();authority=undefined;pending=undefined;provisionalDisplay=false;geometry=[];selected=null;navigation=undefined;navigationData=undefined;selectedNavigation=undefined;pendingReveal=undefined;diagnostic.textContent='';status.textContent=message;paint()}
function report(error:string){diagnostic.textContent=error;status.textContent='Canvas unavailable';send({type:'rendered',generation,paths:[],diagnostic:error})}
window.addEventListener('message',async event=>{
  const message=event.data as Partial<PreviewHostMessage>
  if(!message||!Number.isSafeInteger(message.generation)||message.generation!<generation)return
  if(message.type==='testInput'){
    if(!observe||message.generation!==generation||!message.input)return
    const {x,y,action}=message.input
    if(!Number.isFinite(x)||!Number.isFinite(y))return
    const r=canvas.getBoundingClientRect(),cx=r.left+x,cy=r.top+y
    if(action==='cancel')canvas.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',cancelable:true}))
    else if(action==='fit')fit.click()
    else if(action==='zoom')canvas.dispatchEvent(new WheelEvent('wheel',{clientX:cx,clientY:cy,deltaY:-100,cancelable:true}))
    else if(action==='click'||action==='pan'){
      canvas.dispatchEvent(new PointerEvent('pointerdown',{pointerId:1,button:0,clientX:cx,clientY:cy}))
      if(action==='pan')canvas.dispatchEvent(new PointerEvent('pointermove',{pointerId:1,clientX:cx+20,clientY:cy+10}))
      canvas.dispatchEvent(new PointerEvent('pointerup',{pointerId:1,button:0,clientX:cx+(action==='pan'?20:0),clientY:cy+(action==='pan'?10:0)}))
    }
    if(action!=='click'&&action!=='cancel')send({type:'interaction',generation,viewport});return
  }
  if(message.type==='showReferenceDraft'){
    const retained=lastDisplay
    if(message.generation!==generation||activePick||navigationData||!retained||retained.generation!==message.predecessor)return
    provisionalDisplay=true;geometry=retained.geometry;viewport=retained.viewport;selected=null;selectedNavigation=undefined
    diagnostic.textContent='';status.textContent='Draft · previous Canvas · Option+Enter to pick';paint()
    send({type:'referenceDraftDisplay',generation,predecessor:retained.generation,geometry,viewport,size:size(),status:status.textContent});return
  }
  if(message.type==='requestReferenceCopy'){
    if(message.generation!==generation||!Number.isSafeInteger(message.request)||activePick)return
    resetCopy(true)
    const selectedOutput=selected&&navigationData?.outputs.find(o=>JSON.stringify(o.path)===selected)
    if(selectedOutput&&selected)activeCopy={request:message.request!,selection:selected,claimed:false}
    send({type:'referenceCopyChoice',generation,request:message.request!,selected:selectedOutput||undefined,uses:navigationData?.uses??[]})
    return
  }
  if(message.type==='startReferencePick'){
    if(message.generation!==generation||!Number.isSafeInteger(message.request)
      ||(message.kind!=='point'&&message.kind!=='path')||typeof message.site!=='string'||typeof message.role!=='string')return
    resetCopy(true);resetPick()
    const provisional=message.provisionalGeneration!==undefined
    const retained=provisional&&lastDisplay?.generation===message.provisionalGeneration?lastDisplay:undefined
    const data=provisional?retained?.data:navigationData
    if(!data)return
    if(retained){geometry=retained.geometry;if(!provisionalDisplay)viewport=retained.viewport;provisionalDisplay=true;selectedNavigation=undefined;selected=null}
    activePick={request:message.request!,kind:message.kind,site:message.site,role:message.role,claimed:false,provisional,data}
    status.textContent=(provisional?'Draft · previous Canvas · ':'')+(message.kind==='point'?'Select a reference point · Esc to cancel':'Select a reference path · Esc to cancel')
    canvas.focus();paint();send({type:'referencePickStatus',generation,request:message.request!,status:'ready',viewport,size:size()});return
  }
  if(message.type==='verifyReferencePick'||message.type==='verifyReferenceCopy'){
    const pick=activePick,copy=activeCopy,isCopy=message.type==='verifyReferenceCopy'
    if(message.generation!==generation||proofSession||!message.pattern||!message.authority||!Array.isArray(message.wasm))return
    if(isCopy){
      if(!copy||copy.claimed||copy.request!==message.request||copy.selection!==selected||pick)return
      copy.claimed=true
    }else if(!pick?.claimed||pick.request!==message.request)return
    const proofAuthority=message.authority,currentGeneration=generation
    const proof=new PatternSession(()=>proofAuthority,()=>new BrowserWorkerTransport(document,nonce),5000)
    proofSession=proof;status.textContent='Verifying reference…'
    const result=await proof.run(message.pattern,Uint8Array.from(message.wasm),{})
    if(proofSession!==proof||currentGeneration!==generation||(isCopy?activeCopy!==copy||copy?.selection!==selected:activePick!==pick)){proof.stop();return}
    proofSession=undefined;proof.stop()
    send({type:isCopy?'referenceCopyVerified':'referencePickVerified',generation,request:message.request!,sourceFingerprint:message.pattern.sourceFingerprint,
      ...(result.status==='success'&&result.sourceOutputs&&result.sourceUses?{outputs:result.sourceOutputs,uses:result.sourceUses}:{}),
      ...(observe&&result.status==='error'?{diagnostic:result.diagnostic}:{})})
    return
  }
  if(message.type==='finishReferenceCopy'){
    if(message.generation!==generation||activeCopy?.request!==message.request)return
    resetCopy();status.textContent=selected?geometry.find(item=>JSON.stringify(item.path)===selected)?.path.join('.')??'':initialEntry?.split(':').at(-1)??'';paint();return
  }
  if(message.type==='finishReferencePick'){
    if(message.generation!==generation||activePick?.request!==message.request)return
    resetPick();status.textContent=initialEntry?.split(':').at(-1)??'';paint();return
  }
  if(message.type==='revealSource'||message.type==='definitionSource'){
    if(message.generation!==generation||!Number.isSafeInteger(message.request)||activePick)return
    resetCopy(true);pendingReveal=undefined
    const index=currentNavigation()
    const prior=selectedNavigation??(selected?index?.fromCanvas(JSON.parse(selected)):undefined)
    const value=message.type==='revealSource'&&typeof message.file==='string'&&Number.isSafeInteger(message.offset)
      ?index?.fromSource(message.file,message.offset!,prior,Number.isSafeInteger(message.selectionStart)&&Number.isSafeInteger(message.selectionEnd)?{start:message.selectionStart!,end:message.selectionEnd!}:undefined):message.type==='definitionSource'?prior:undefined
    if(message.type==='revealSource'){
      if(value)pendingReveal={request:message.request!,selection:value}
      else {selected=null;selectedNavigation=undefined;status.textContent=initialEntry?.split(':').at(-1)??'';paint()}
    }
    send({type:'navigation',generation,request:message.request!,target:value?.target})
    return
  }
  if(message.type==='applyReveal'){
    if(message.generation!==generation||!pendingReveal||pendingReveal.request!==message.request)return
    selectedNavigation=pendingReveal.selection;pendingReveal=undefined
    selected=selectedNavigation.paths.length===1?JSON.stringify(selectedNavigation.paths[0]):null
    status.textContent=selectedNavigation.paths.length===1?selectedNavigation.paths[0]!.join('.'):selectedNavigation.paths.length+' selected'
    fitDrawing(new Set(selectedNavigation.paths.map(path=>JSON.stringify(path))));paint()
    send({type:'revealApplied',generation,request:message.request!,paths:selectedNavigation.paths})
    return
  }
  if(message.type==='invalidate'){
    generation=message.generation!;startedGeneration=undefined;clear();if(message.diagnostic)report(message.diagnostic);return
  }
  if(message.type==='accept'){
    if(message.generation!==generation||!pending)return
    const current=pending;pending=undefined
    if(current.result.status==='cancelled')return
    if(current.result.status==='error'){report(current.result.diagnostic);return}
    geometry=current.result.canvasGeometry??[];navigationData=current.sites&&current.result.sourceOutputs?{sites:current.sites,outputs:current.result.sourceOutputs,uses:current.result.sourceUses??[]}:undefined;fitPending=initialEntry!==current.entry;initialEntry=current.entry
    status.textContent=current.name;diagnostic.textContent='';paint()
    if(navigationData){
      lastDisplay={generation,geometry,data:navigationData,viewport}
      send({type:'acceptedDisplay',generation,sourceFingerprint:navigationData.sites.identity.sourceFingerprint})
    }
    send({type:'rendered',generation,viewName:current.name,paths:geometry.map(item=>[...item.path]),geometry,viewport,size:size()})
    return
  }
  if(message.type!=='preview'||!message.pattern||!message.authority||!Array.isArray(message.wasm)||message.generation!==generation||startedGeneration===generation)return
  startedGeneration=generation
  clear();authority=message.authority
  const current=generation,entry=message.pattern.entry.file+':'+message.pattern.entry.exportName
  const result=await session.run(message.pattern,Uint8Array.from(message.wasm),{})
  if(current!==generation||result.status==='cancelled')return
  pending={result,entry,name:message.pattern.entry.exportName,sites:message.pattern.sourceSites}
  send({type:'candidate',generation,sourceFingerprint:message.pattern.sourceFingerprint})
})
const screen=(event:MouseEvent)=>{const rect=canvas.getBoundingClientRect();return{x:event.clientX-rect.left,y:event.clientY-rect.top}}
fit.addEventListener('click',()=>{fitDrawing();paint()})
canvas.addEventListener('wheel',event=>{event.preventDefault();viewport=zoomViewportAt(viewport,event.deltaY<0?1.1:1/1.1,{...screen(event),...size()},zoom=>Number.isFinite(zoom)&&zoom>0?zoom:null);paint()},{passive:false})
let drag:{id:number;start:CanvasPosition;last:CanvasPosition;moved:boolean}|undefined
canvas.addEventListener('pointerdown',event=>{if(event.button!==0&&event.button!==1)return;const p=screen(event);drag={id:event.pointerId,start:p,last:p,moved:false};if(event.isTrusted)canvas.setPointerCapture(event.pointerId)})
canvas.addEventListener('pointermove',event=>{if(drag?.id!==event.pointerId)return;const p=screen(event);if(Math.hypot(p.x-drag.start.x,p.y-drag.start.y)>3)drag.moved=true;if(drag.moved){viewport=panViewportByScreenDelta(viewport,p.x-drag.last.x,p.y-drag.last.y);paint()}drag.last=p})
canvas.addEventListener('pointercancel',()=>{drag=undefined})
canvas.addEventListener('lostpointercapture',()=>{drag=undefined})
canvas.addEventListener('pointerup',event=>{
  if(drag?.id!==event.pointerId)return
  const moved=drag.moved;drag=undefined
  if(moved||event.button!==0||provisionalDisplay&&!activePick)return
  const d=data(),toScreen=(p:CanvasPosition)=>worldToScreen(p,size(),viewport)
  const lines=(activePick?.kind==='point'?[]:d.lines).map(line=>({line,start:toScreen(line.start),end:toScreen(line.end)}))
  const curves=(activePick?.kind==='point'?[]:d.curves).map(curve=>({curve,points:sampleBezierCurveScreenPoints(curve,toScreen)}))
  const points=(activePick?.kind==='path'?[]:d.points).map(point=>({point,screen:toScreen(point)}))
  const rank=new Map(d.ids.map((id,index)=>[id,index]))
  const hit=(exclude:ReadonlySet<string>=new Set<string>())=>hitTestCanvasGeometry({screen:screen(event),
    lines:lines.filter(v=>!exclude.has(v.line.elementId)),curves:curves.filter(v=>!exclude.has(v.curve.elementId)),
    points:points.filter(v=>!exclude.has(v.point.elementId)),paintRank:rank})
  resetCopy(true);selected=hit()
  const path=selected?d.paths.get(selected)??null:null
  pendingReveal=undefined;selectedNavigation=undefined
  if(activePick){
    const pick=activePick
    if(pick.claimed)return
    const output=path&&pick.data.outputs.find(o=>JSON.stringify(o.path)===JSON.stringify(path))
    if(!output){send({type:'referencePickStatus',generation,request:pick.request,status:'noHit',diagnostic:JSON.stringify({path,screen:screen(event)}),viewport,size:size()});return}
    const excluded=new Set([selected!]),alternatives:SourceOutput[]=[]
    for(let i=0;i<16;i++){
      const next=hit(excluded);if(!next)break
      excluded.add(next)
      const occurrence=pick.data.outputs.find(o=>JSON.stringify(o.path)===next)
      if(occurrence&&![output,...alternatives].some(o=>o.instance===occurrence.instance&&o.site===occurrence.site&&o.ordinal===occurrence.ordinal&&o.projection===occurrence.projection))alternatives.push(occurrence)
    }
    pick.claimed=true;status.textContent=path!.join('.');paint()
    send({type:'referencePickChoice',generation,request:pick.request,selected:output,...(alternatives.length?{alternatives}:{}),uses:pick.data.uses.filter(u=>u.target.site===pick.site&&u.role===pick.role)})
    return
  }
  status.textContent=path?path.join('.'):initialEntry?.split(':').at(-1)??'';paint();send({type:'selection',generation,path,viewport})
})
canvas.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&activeCopy){resetCopy(true);status.textContent=initialEntry?.split(':').at(-1)??'';paint();event.preventDefault();return}
  if(event.key==='Escape'&&activePick){const request=activePick.request;resetPick();status.textContent=initialEntry?.split(':').at(-1)??'';paint();send({type:'referencePickCancelled',generation,request});event.preventDefault()}
})
window.addEventListener('pagehide',()=>{resetCopy();resetPick();session.stop();observer.disconnect();themeObserver.disconnect()})
paint();send({type:'ready'})
