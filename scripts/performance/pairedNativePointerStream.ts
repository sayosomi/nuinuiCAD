import assert from "node:assert/strict";
import type { Mouse } from "playwright";
import type { DragPoint } from "./preparePairedDragFixture";
import { PAIRED_NATIVE_DRAG_PLAN } from "./pairedNativeDragProtocol";

export type PointerDispatchReceipt={sequence:number;plannedAt:number;sentAt:number;transportReturnedAt:number;client:DragPoint};
export type PointerStreamDriverReceipt={clock:"driver";terminal:"native-release"|"native-cancel";downReturnedAt:number;plannedStartAt:number;dispatches:readonly PointerDispatchReceipt[];escapeSentAt?:number;escapeReturnedAt?:number;upSentAt:number;upReturnedAt:number};
export type PointerStreamAbortReceipt={clock:"driver";attemptedSequence:number|null;attemptedAt:number|null;completedDispatches:readonly PointerDispatchReceipt[];releaseAttempted:boolean;error:string;cleanup:"not-replayed"|"cancelled-and-lifted"|"close-host-required"};
export type PointerClock={now:()=>number;wait:(ms:number)=>Promise<void>};
const systemClock:PointerClock={now:()=>performance.now(),wait:ms=>new Promise(resolve=>setTimeout(resolve,ms))};

/** Actual Playwright Mouse input route (CDP native browser input), never a
 * synthetic DOM PointerEvent. Only transport completion is awaited on the
 * fixed monotonic cadence, never evaluation, rendering or receipt polling. */
export async function streamNativeDragPointer(mouse:Pick<Mouse,"move"|"down"|"up">,start:DragPoint,end:DragPoint,options:{
  cancelBeforeRelease:()=>Promise<void>;terminal?:"native-release"|"native-cancel";clock?:PointerClock;onDispatch?:(receipt:PointerDispatchReceipt)=>void;onAbort?:(receipt:PointerStreamAbortReceipt)=>void
}):Promise<PointerStreamDriverReceipt>{
  assert([start.x,start.y,end.x,end.y].every(Number.isFinite));
  const clock=options.clock??systemClock;
  await mouse.move(start.x,start.y);await mouse.down({button:"left"});
  const downReturnedAt=clock.now(),plannedStartAt=downReturnedAt;
  const dispatches:PointerDispatchReceipt[]=[];let releaseAttempted=false,attemptedSequence:number|null=null,attemptedAt:number|null=null;
  try{
    for(let sequence=1;sequence<=PAIRED_NATIVE_DRAG_PLAN.moves;sequence++){
      const plannedAt=plannedStartAt+sequence*PAIRED_NATIVE_DRAG_PLAN.intervalMs;
      while(clock.now()<plannedAt)await clock.wait(plannedAt-clock.now());
      const ratio=sequence/PAIRED_NATIVE_DRAG_PLAN.moves,client={x:start.x+(end.x-start.x)*ratio,y:start.y+(end.y-start.y)*ratio};
      const sentAt=clock.now();attemptedSequence=sequence;attemptedAt=sentAt;await mouse.move(client.x,client.y,{steps:1});
      const receipt={sequence,plannedAt,sentAt,transportReturnedAt:clock.now(),client};
      dispatches.push(receipt);options.onDispatch?.(receipt);
    }
    // Fixed predeclared hold, not a latency gate. Release even when the
    // latest matching geometry has not arrived; that absence is evidence.
    const releaseAt=clock.now()+PAIRED_NATIVE_DRAG_PLAN.settleMs;
    while(clock.now()<releaseAt)await clock.wait(releaseAt-clock.now());
    const terminal=options.terminal??"native-release";attemptedSequence=null;attemptedAt=null;releaseAttempted=true;
    let escapeSentAt:number|undefined,escapeReturnedAt:number|undefined;
    if(terminal==="native-cancel"){escapeSentAt=clock.now();await options.cancelBeforeRelease();escapeReturnedAt=clock.now();}
    const upSentAt=clock.now();await mouse.up({button:"left"});
    return {clock:"driver",terminal,downReturnedAt,plannedStartAt,dispatches,...(escapeSentAt===undefined?{}:{escapeSentAt,escapeReturnedAt}),upSentAt,upReturnedAt:clock.now()};
  }catch(error){
    // On pre-release failure cancel by the actual Escape route before lifting
    // the pointer. If cancellation fails the isolated Host owner closes it.
    // Never replay an attempted release, which might have committed Source.
    let cleanup:PointerStreamAbortReceipt["cleanup"]="not-replayed";
    if(!releaseAttempted){
      try{await options.cancelBeforeRelease();await mouse.up({button:"left"});cleanup="cancelled-and-lifted";}catch{cleanup="close-host-required";}
    }
    options.onAbort?.({clock:"driver",attemptedSequence,attemptedAt,completedDispatches:dispatches,releaseAttempted,error:String(error),cleanup});
    throw error;
  }
}
