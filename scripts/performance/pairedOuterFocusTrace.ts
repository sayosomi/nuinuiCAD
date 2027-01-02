/** Self-contained browser callback. Object methods avoid TSX's keep-names
 * transform injecting Node-only helpers into serialized nested callbacks.
 * Passive trace, no browser focus changes. Each document owns its clock. */
export function installPairedOuterFocusTrace(element:unknown):void{
  type FocusEventLike={type:string;target:unknown;relatedTarget?:unknown};
  type WindowLike={addEventListener:(type:string,listener:(event:FocusEventLike)=>void,options:{capture:true})=>void;removeEventListener:(type:string,listener:(event:FocusEventLike)=>void,options:{capture:true})=>void;__nuiPairedDragOuterFocus?:unknown[];__nuiPairedDragOuterFocusDispose?:()=>void};
  const el=element as {ownerDocument:{defaultView:WindowLike;activeElement:unknown;hasFocus:()=>boolean;visibilityState:string}};
  const doc=el.ownerDocument,win=doc.defaultView;
  win.__nuiPairedDragOuterFocusDispose?.();
  const trace:unknown[]=[],kinds=["focus","blur","focusin","focusout","visibilitychange"];
  const recording={
    label(target:unknown){const t=target as {tagName?:string;id?:string}|null;return t?.tagName?`${t.tagName.toLowerCase()}${t.id?`#${t.id}`:""}`:target===win?"window":target===doc?"document":"none"},
    record(type:string,target:unknown,related:unknown){trace.push({type,at:performance.now(),timeOrigin:performance.timeOrigin,activeElement:this.label(doc.activeElement),expectedActive:doc.activeElement===el,documentFocused:doc.hasFocus(),visibility:doc.visibilityState,target:this.label(target),related:this.label(related)})},
    handle(event:FocusEventLike){recording.record(event.type,event.target,event.relatedTarget);queueMicrotask(()=>recording.record(event.type+":settled",event.target,event.relatedTarget))},
    dispose(){for(const type of kinds)win.removeEventListener(type,recording.handle,{capture:true})}
  };
  for(const type of kinds)win.addEventListener(type,recording.handle,{capture:true});
  win.__nuiPairedDragOuterFocus=trace;win.__nuiPairedDragOuterFocusDispose=recording.dispose;recording.record("initial",el,undefined);
}
