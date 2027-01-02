import {createPairedDragBrowserObserver,type PairedDragBrowserObserver,type PairedDragBrowserCaptureReader} from "./pairedDragBrowserObserver";
// Only renderers with the explicitly Test-only bootstrap flag call this.
export function installPairedDragBrowserObserver(root:HTMLElement):PairedDragBrowserObserver|undefined{
  if(document.documentElement.dataset.pairedNativeDragCapture!=="true")return;
  const observer=createPairedDragBrowserObserver(()=>performance.now(),callback=>requestAnimationFrame(callback));
  for(const kind of ["pointerdown","pointermove","pointerup","pointercancel"] as const)root.addEventListener(kind,event=>observer.pointer(event),{capture:true});
  (window as Window&{__nuiPairedNativeDrag?:PairedDragBrowserCaptureReader}).__nuiPairedNativeDrag={arm:observer.arm,snapshot:observer.snapshot,settled:observer.settled,disarm:observer.disarm,diagnostics:observer.diagnostics};
  return observer;
}
