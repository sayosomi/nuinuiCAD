// Native workbench focus loss is distinct from a Source caret change or a
// webview/browser blur. Retire unsubmitted gestures and queued Step tails;
// never revoke a native editor write that has already been claimed.
export function nextNumericInteraction(epoch:number,focused:boolean,visible:boolean){
  return {epoch:epoch+1,enabled:focused&&visible}
}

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

type NumericMessage={generation:number;epoch:number;request:number;stepRequest?:number}

// A pointer can be in transit before the Host owns any request. Step already
// has a Host-issued identity and must match it before consuming the watchdog.
export function admitsNumericStart(message:NumericMessage,generation:number,epoch:number,pendingStepId?:number){
  return message.generation===generation&&message.epoch===epoch&&Number.isSafeInteger(message.request)
    &&message.stepRequest===pendingStepId
}

export function matchesNumericDrag(message:NumericMessage,request:{id:number;generation:number;epoch:number}|undefined){
  return !!request&&message.request===request.id&&message.generation===request.generation&&message.epoch===request.epoch
}
