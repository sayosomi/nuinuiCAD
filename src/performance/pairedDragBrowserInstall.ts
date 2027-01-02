import {createPairedDragBrowserObserver,type PairedDragBrowserObserver,type PairedDragBrowserCaptureReader,type BrowserPairedDragFocus} from "./pairedDragBrowserObserver";
function elementDescription(target:EventTarget|null|undefined):string{
  if(target instanceof Element)return `${target.tagName.toLowerCase()}${target.id?`#${target.id}`:""}${target instanceof HTMLIFrameElement&&target.hidden?"[hidden]":""}`;
  return target===window?"window":target===document?"document":target?"other":"none";
}
export function pairedDragFocusEvidence(root:HTMLElement,event?:Event,activePointerId?:number):BrowserPairedDragFocus{
  const doc=root.ownerDocument,pointer=event instanceof PointerEvent?event:undefined,related=event instanceof FocusEvent?event.relatedTarget:undefined;
  return {documentFocused:doc.hasFocus(),visibility:doc.visibilityState,activeElement:elementDescription(doc.activeElement),target:elementDescription(event?.target),...(event instanceof FocusEvent?{relatedTarget:elementDescription(related)}:{}),...(pointer||activePointerId!==undefined?{pointerCaptured:root.hasPointerCapture(pointer?.pointerId??activePointerId!)}:{})};
}
// Only renderers with the explicitly Test-only bootstrap flag call this.
export function installPairedDragBrowserObserver(root:HTMLElement):PairedDragBrowserObserver|undefined{
  if(document.documentElement.dataset.pairedNativeDragCapture!=="true")return;
  const observer=createPairedDragBrowserObserver(()=>performance.now(),callback=>requestAnimationFrame(callback));
  let activePointerId:number|undefined;
  for(const kind of ["pointerdown","pointermove","pointerup","pointercancel"] as const)root.addEventListener(kind,event=>{if(kind==="pointerdown")activePointerId=event.pointerId;observer.pointer(event,pairedDragFocusEvidence(root,event,activePointerId));},{capture:true});
  const lifecycle=(event:Event)=>observer.lifecycle({type:event.type,trusted:event.isTrusted,focus:pairedDragFocusEvidence(root,event,activePointerId),...(event instanceof PointerEvent?{pointerId:event.pointerId}:{})});
  for(const kind of ["gotpointercapture","lostpointercapture","focusin","focusout","pointercancel"] as const)root.addEventListener(kind,lifecycle,{capture:true});
  root.addEventListener("keydown",event=>{if(event.key==="Escape"&&!event.repeat)observer.lifecycle({type:"key:Escape",trusted:event.isTrusted,focus:pairedDragFocusEvidence(root,event,activePointerId)})},{capture:true});
  for(const kind of ["focus","blur"] as const)window.addEventListener(kind,lifecycle,{capture:true});
  document.addEventListener("visibilitychange",lifecycle,{capture:true});
  // Test-only passive observation of isolation frame creation/removal. No
  // sandbox access or focus change; records the native DOM mutation and
  // current parent focus to distinguish internal Worker vs host focus loss.
  const observeFrame=(type:string,frame:HTMLIFrameElement)=>observer.lifecycle({type,trusted:false,focus:{...pairedDragFocusEvidence(root,undefined,activePointerId),target:elementDescription(frame)}});
  const mutations=new MutationObserver(records=>{for(const record of records){
    for(const node of record.addedNodes)if(node instanceof HTMLIFrameElement&&node.hidden){observeFrame("isolation-frame-added",node);node.addEventListener("load",()=>observeFrame("isolation-frame-load",node),{once:true});}
    for(const node of record.removedNodes)if(node instanceof HTMLIFrameElement&&node.hidden)observeFrame("isolation-frame-removed",node);
  }});
  mutations.observe(document.body,{childList:true});
  (window as Window&{__nuiPairedNativeDrag?:PairedDragBrowserCaptureReader}).__nuiPairedNativeDrag={documentId:crypto.randomUUID(),arm:observer.arm,snapshot:observer.snapshot,settled:observer.settled,disarm:observer.disarm,diagnostics:observer.diagnostics};
  return observer;
}
