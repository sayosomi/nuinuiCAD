import {createPairedDragBrowserObserver,type PairedDragBrowserObserver,type PairedDragBrowserCaptureReader,type BrowserPairedDragFocus} from "./pairedDragBrowserObserver";
function elementDescription(target:EventTarget|null|undefined):string{
  if(target instanceof Element)return `${target.tagName.toLowerCase()}${target.id?`#${target.id}`:""}${target instanceof HTMLIFrameElement&&target.hidden?"[hidden]":""}`;
  return target===window?"window":target===document?"document":target?"other":"none";
}
export function pairedDragFocusEvidence(root:HTMLElement,event?:Event):BrowserPairedDragFocus{
  const doc=root.ownerDocument,pointer=event instanceof PointerEvent?event:undefined,related=event instanceof FocusEvent?event.relatedTarget:undefined;
  return {documentFocused:doc.hasFocus(),visibility:doc.visibilityState,activeElement:elementDescription(doc.activeElement),target:elementDescription(event?.target),...(event instanceof FocusEvent?{relatedTarget:elementDescription(related)}:{}),...(pointer?{pointerCaptured:root.hasPointerCapture(pointer.pointerId)}:{})};
}
// Only renderers with the explicitly Test-only bootstrap flag call this.
export function installPairedDragBrowserObserver(root:HTMLElement):PairedDragBrowserObserver|undefined{
  if(document.documentElement.dataset.pairedNativeDragCapture!=="true")return;
  const observer=createPairedDragBrowserObserver(()=>performance.now(),callback=>requestAnimationFrame(callback));
  for(const kind of ["pointerdown","pointermove","pointerup","pointercancel"] as const)root.addEventListener(kind,event=>observer.pointer(event,pairedDragFocusEvidence(root,event)),{capture:true});
  const lifecycle=(event:Event)=>observer.lifecycle({type:event.type,trusted:event.isTrusted,focus:pairedDragFocusEvidence(root,event),...(event instanceof PointerEvent?{pointerId:event.pointerId}:{})});
  for(const kind of ["gotpointercapture","lostpointercapture","focusin","focusout","pointercancel"] as const)root.addEventListener(kind,lifecycle,{capture:true});
  for(const kind of ["focus","blur"] as const)window.addEventListener(kind,lifecycle,{capture:true});
  document.addEventListener("visibilitychange",lifecycle,{capture:true});
  (window as Window&{__nuiPairedNativeDrag?:PairedDragBrowserCaptureReader}).__nuiPairedNativeDrag={arm:observer.arm,snapshot:observer.snapshot,settled:observer.settled,disarm:observer.disarm,diagnostics:observer.diagnostics};
  return observer;
}
