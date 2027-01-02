/** Explicit browser expression: TSX's keep-names transform must not inject
 * Node-only helpers into the serialized Playwright callback. Passive trace;
 * no browser focus is changed here. Each document retains its own clock. */
export const PAIRED_OUTER_FOCUS_TRACE_SCRIPT=String.raw`(el)=>{
  const doc=el.ownerDocument,win=doc.defaultView;
  const trace=[];
  function label(target){return target?.tagName?target.tagName.toLowerCase()+(target.id?'#'+target.id:''):target===win?'window':target===doc?'document':'none'}
  function record(type,target,related){trace.push({type,at:performance.now(),timeOrigin:performance.timeOrigin,activeElement:label(doc.activeElement),expectedActive:doc.activeElement===el,documentFocused:doc.hasFocus(),visibility:doc.visibilityState,target:label(target),related:label(related)})}
  for(const type of ['focus','blur','focusin','focusout','visibilitychange'])win.addEventListener(type,event=>{record(type,event.target,event.relatedTarget);queueMicrotask(()=>record(type+':settled',event.target,event.relatedTarget))},{capture:true});
  win.__nuiPairedDragOuterFocus=trace;record('initial',el,undefined);
}`;
