import assert from "node:assert/strict";
import type { Mouse, CDPSession } from "playwright";
import type { DragPoint } from "./preparePairedDragFixture";
import { PAIRED_NATIVE_DRAG_PLAN } from "./pairedNativeDragProtocol";

export type PointerDispatchAttempt={sequence:number;plannedAt:number;sentAt:number;client:DragPoint};
export type PointerDispatchReceipt=PointerDispatchAttempt&{transportReturnedAt:number};
export type PointerStreamDriverReceipt={clock:"driver";transport:"sequential-playwright-mouse"|"offered-native-cdp";terminal:"native-release"|"native-cancel";downReturnedAt:number;plannedStartAt:number;dispatches:readonly PointerDispatchReceipt[];escapeSentAt?:number;escapeReturnedAt?:number;upSentAt:number;upReturnedAt:number};
export type PointerStreamAbortReceipt={clock:"driver";attemptedSequence:number|null;attemptedAt:number|null;completedDispatches:readonly PointerDispatchReceipt[];attemptedDispatches?:readonly PointerDispatchAttempt[];releaseAttempted:boolean;error:string;cleanup:"not-replayed"|"cancelled-and-lifted"|"close-host-required"};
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
      // One monotonic sample per remaining wait; a deadline that passed
      // between samples must not become a negative timer or extra delay.
      for(let remaining=plannedAt-clock.now();remaining>0;remaining=plannedAt-clock.now())await clock.wait(remaining);
      const ratio=sequence/PAIRED_NATIVE_DRAG_PLAN.moves,client={x:start.x+(end.x-start.x)*ratio,y:start.y+(end.y-start.y)*ratio};
      const sentAt=clock.now();attemptedSequence=sequence;attemptedAt=sentAt;await mouse.move(client.x,client.y,{steps:1});
      const receipt={sequence,plannedAt,sentAt,transportReturnedAt:clock.now(),client};
      dispatches.push(receipt);options.onDispatch?.(receipt);
    }
    // Fixed predeclared hold, not a latency gate. Release even when the
    // latest matching geometry has not arrived; that absence is evidence.
    const releaseAt=clock.now()+PAIRED_NATIVE_DRAG_PLAN.settleMs;
    for(let remaining=releaseAt-clock.now();remaining>0;remaining=releaseAt-clock.now())await clock.wait(remaining);
    const terminal=options.terminal??"native-release";attemptedSequence=null;attemptedAt=null;releaseAttempted=true;
    let escapeSentAt:number|undefined,escapeReturnedAt:number|undefined;
    if(terminal==="native-cancel"){escapeSentAt=clock.now();await options.cancelBeforeRelease();escapeReturnedAt=clock.now();}
    const upSentAt=clock.now();await mouse.up({button:"left"});
    return {clock:"driver",transport:"sequential-playwright-mouse",terminal,downReturnedAt,plannedStartAt,dispatches,...(escapeSentAt===undefined?{}:{escapeSentAt,escapeReturnedAt}),upSentAt,upReturnedAt:clock.now()};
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

export type OfferedNativePointerTransport={position:(point:DragPoint)=>Promise<void>;down:(point:DragPoint)=>Promise<void>;move:(point:DragPoint)=>Promise<void>;up:(point:DragPoint)=>Promise<void>};
/** Chromium's native input command, also the implementation used by
 * Playwright RawMouseImpl. All phases use the same session so the explicit
 * final release point cannot accidentally reuse Playwright's last position.
 * No JS event dispatch, no user window, no alternate product gesture. */
export function cdpNativePointerTransport(cdp:Pick<CDPSession,"send">):OfferedNativePointerTransport{
  const send=async(type:"mouseMoved"|"mousePressed"|"mouseReleased",point:DragPoint,held:boolean,button:"none"|"left",clickCount?:number)=>{
    await cdp.send("Input.dispatchMouseEvent",{type,x:point.x,y:point.y,button,buttons:held?1:0,modifiers:0,pointerType:"mouse",...(clickCount===undefined?{}:{clickCount}),...(type==="mouseReleased"?{}:{force:held ? 0.5 : 0})});
  };
  return {position:point=>send("mouseMoved",point,false,"none"),down:point=>send("mousePressed",point,true,"left",1),move:point=>send("mouseMoved",point,true,"left"),up:point=>send("mouseReleased",point,false,"left",1)};
}

/** Equal intended offered cadence, not an assumption of equal renderer
 * delivery. Send at absolute times without awaiting earlier acknowledgments.
 * All known sends must settle before the fixed hold and terminal event; a
 * failed/uncertain transport cannot be replayed or fabricate a release. */
export async function streamOfferedNativeDragPointer(transport:OfferedNativePointerTransport,start:DragPoint,end:DragPoint,options:{cancelBeforeRelease:()=>Promise<void>;terminal?:"native-release"|"native-cancel";clock?:PointerClock;onDispatch?:(receipt:PointerDispatchReceipt)=>void;onAbort?:(receipt:PointerStreamAbortReceipt)=>void}):Promise<PointerStreamDriverReceipt>{
  assert([start.x,start.y,end.x,end.y].every(Number.isFinite));const clock=options.clock??systemClock;
  const attempts:PointerDispatchAttempt[]=[],dispatches:PointerDispatchReceipt[]=[],pending:Promise<void>[]=[];
  let failure:unknown,failed=false,downStarted=false,downConfirmed=false,terminalAttempted=false,drainConfirmed=false,lastPosition=start;
  const remember=(error:unknown)=>{if(!failed){failed=true;failure=error}};
  const bounded=async<T>(operation:Promise<T>):Promise<T>=>{let timeout:ReturnType<typeof setTimeout>|undefined;try{return await Promise.race([operation,new Promise<never>((_,reject)=>{timeout=setTimeout(()=>reject(Error("native pointer transport acknowledgments unavailable")),60000);})]);}finally{if(timeout)clearTimeout(timeout)}};
  const drain=async()=>{await bounded(Promise.all(pending));drainConfirmed=true;};
  try{
    await bounded(transport.position(start));downStarted=true;await bounded(transport.down(start));downConfirmed=true;
    const downReturnedAt=clock.now(),plannedStartAt=downReturnedAt;
    for(let sequence=1;sequence<=PAIRED_NATIVE_DRAG_PLAN.moves;sequence++){
      const plannedAt=plannedStartAt+sequence*PAIRED_NATIVE_DRAG_PLAN.intervalMs;
      for(let remaining=plannedAt-clock.now();remaining>0;remaining=plannedAt-clock.now())await clock.wait(remaining);if(failed)break;
      const ratio=sequence/PAIRED_NATIVE_DRAG_PLAN.moves,client={x:start.x+(end.x-start.x)*ratio,y:start.y+(end.y-start.y)*ratio};
      const attempt={sequence,plannedAt,sentAt:clock.now(),client};attempts.push(attempt);lastPosition=client;
      try{pending.push(transport.move(client).then(()=>{const receipt={...attempt,transportReturnedAt:clock.now()};dispatches.push(receipt);try{options.onDispatch?.(receipt)}catch(error){remember(error)}},remember));}catch(error){remember(error);break;}
    }
    await drain();if(failed)throw failure;assert.equal(dispatches.length,PAIRED_NATIVE_DRAG_PLAN.moves);
    const releaseAt=clock.now()+PAIRED_NATIVE_DRAG_PLAN.settleMs;for(let remaining=releaseAt-clock.now();remaining>0;remaining=releaseAt-clock.now())await clock.wait(remaining);
    const terminal=options.terminal??"native-release";terminalAttempted=true;
    let escapeSentAt:number|undefined,escapeReturnedAt:number|undefined;if(terminal==="native-cancel"){escapeSentAt=clock.now();await bounded(options.cancelBeforeRelease());escapeReturnedAt=clock.now();}
    const upSentAt=clock.now();await bounded(transport.up(end));
    return {clock:"driver",transport:"offered-native-cdp",terminal,downReturnedAt,plannedStartAt,dispatches:dispatches.sort((a,b)=>a.sequence-b.sequence),...(escapeSentAt===undefined?{}:{escapeSentAt,escapeReturnedAt}),upSentAt,upReturnedAt:clock.now()};
  }catch(error){
    let cleanup:PointerStreamAbortReceipt["cleanup"]=terminalAttempted||!downStarted?"not-replayed":"close-host-required";
    if(!terminalAttempted&&downConfirmed&&drainConfirmed){try{await bounded(options.cancelBeforeRelease());await bounded(transport.up(lastPosition));cleanup="cancelled-and-lifted";}catch{cleanup="close-host-required";}}
    const last=attempts.at(-1);options.onAbort?.({clock:"driver",attemptedSequence:last?.sequence??null,attemptedAt:last?.sentAt??null,attemptedDispatches:[...attempts],completedDispatches:[...dispatches].sort((a,b)=>a.sequence-b.sequence),releaseAttempted:terminalAttempted,error:String(error),cleanup});throw error;
  }
}
