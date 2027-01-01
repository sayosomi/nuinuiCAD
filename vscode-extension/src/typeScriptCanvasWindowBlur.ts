// Native workbench focus loss is distinct from a Source caret change or a
// webview/browser blur. Retire unsubmitted gestures and queued Step tails;
// never revoke a native editor write that has already been claimed.
export function typeScriptCanvasWindowBlurActions(focused:boolean,state:Readonly<{
  stepPending:boolean
  stepContinuation:boolean
  pointer?:'preparing'|'moving'|'verifying'|'claimed'
}>){
  return {
    recoverStep:!focused&&state.stepPending,
    retireContinuation:!focused&&state.stepContinuation,
    finishPointer:!focused&&state.pointer!==undefined&&state.pointer!=='claimed'
  }
}
