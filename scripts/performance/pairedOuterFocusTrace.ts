/** Self-contained browser callback. Object methods avoid TSX's keep-names
 * transform injecting Node-only helpers into serialized nested callbacks.
 * Passive trace, no browser focus changes. Each document owns its clock. */
export function installPairedOuterFocusTrace(element:unknown):void{
  type FocusEventLike={target:unknown;relatedTarget?:unknown};
  type WindowLike={addEventListener:(type:string,listener:(event:FocusEventLike)=>void,options:{capture:true})=>void;__nuiPairedDragOuterFocus?:unknown[]};
  const el=element as {ownerDocument:{defaultView:WindowLike;activeElement:unknown;hasFocus:()=>boolean;visibilityState:string}};
  const doc=el.ownerDocument,win=doc.defaultView;
  const trace:unknown[]=[];
  const recording={
    label(target:unknown){const t=target as {tagName?:string;id?:string}|null;return t?.tagName?`${t.tagName.toLowerCase()}${t.id?`#${t.id}`:""}`:target===win?"window":target===doc?"document":"none"},
    record(type:string,target:unknown,related:unknown){trace.push({type,at:performance.now(),timeOrigin:performance.timeOrigin,activeElement:this.label(doc.activeElement),expectedActive:doc.activeElement===el,documentFocused:doc.hasFocus(),visibility:doc.visibilityState,target:this.label(target),related:this.label(related)})}
  };
  for(const type of ["focus","blur","focusin","focusout","visibilitychange"])win.addEventListener(type,event=>{recording.record(type,event.target,event.relatedTarget);queueMicrotask(()=>recording.record(type+":settled",event.target,event.relatedTarget))},{capture:true});
  win.__nuiPairedDragOuterFocus=trace;recording.record("initial",el,undefined);
}
