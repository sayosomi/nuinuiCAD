import type { PairedNamedGeometry } from "../../src/performance/pairedCanvasGeometryContract";
import type { BenchmarkRenderSurface } from "../../src/performance/benchmarkResultSchema";
import type { PointerStreamDriverReceipt } from "./pairedNativePointerStream";
import { PAIRED_DRAG_DELTA, PAIRED_DRAG_BACKGROUND_TOLERANCE_MM, PAIRED_DRAG_GEOMETRY_TOLERANCE_MM, type DragPoint, type PairedDragScenario } from "./preparePairedDragFixture";

export const PAIRED_NATIVE_DRAG_PLAN={moves:60,intervalMs:50,settleMs:1000,warmups:3,measured:21} as const;
export type DragRenderKind="projected"|"preview"|"formal";
export type DeliveredPointer={sequence:number;at:number;pointerId:number;trusted:boolean;buttons:number;client:DragPoint;sourceVersion:number;gesture:string};
export type DragFrame={paintId:string;at:number;gesture:string;inputSequence:number;kind:DragRenderKind;sourceVersion:number;geometry:readonly PairedNamedGeometry[];surface:BenchmarkRenderSurface;current:boolean};
export type UnboundFormalDragFrame=Omit<DragFrame,"inputSequence"|"kind">&{kind:"formal"};
export type DragSourceReceipt={gesture:string;operation:"native-release"|"native-undo";beforeVersion:number;afterVersion:number;writes:number;beforeSourceSha256:string;afterSourceSha256:string;beforeRootText:string;afterRootText:string;
  // Webview observes the actual Host notification; this includes IPC. The
  // actual native write and request timestamps below use only Host clock.
  webviewReceivedAt:number;host:{clock:"extension-host";requestReceivedAt:number;sourceWrittenAt:number};};
export type NativeDragRaw={clock:"webview";gesture:string;targetPath:string;admitted:boolean;ordinary:boolean;zoom:number;surface:BenchmarkRenderSurface;snapOff:boolean;
  down:DeliveredPointer;moves:readonly DeliveredPointer[];up:DeliveredPointer;driver:PointerStreamDriverReceipt;driverPageOrigin:DragPoint;writesBeforeRelease:number;frames:readonly DragFrame[];unboundFormalFrames:readonly UnboundFormalDragFrame[];postReleaseFrames:readonly (DragFrame|UnboundFormalDragFrame)[];
  source:DragSourceReceipt;finalFrame:DragFrame;reset:DragSourceReceipt;resetFrame:DragFrame};
export type NativeDragOracle={scenario:PairedDragScenario;initialSourceSha256:string;verifyReleaseSource:(delta:DragPoint,beforeRootText:string,afterRootText:string)=>string|undefined;
  geometryAt:(delta:DragPoint)=>readonly PairedNamedGeometry[]};
export type NativeDragAnalysis={valid:boolean;problems:string[];driverTransport:PointerStreamDriverReceipt["transport"];deliveredMoves:number;driverSentMoves:number;advances:number;inStreamAdvances:number;holdAdvances:number;partialFrames:number;duplicateFrames:number;staleFrames:number;
  offeredSpanMs:number|null;offeredDownToLastSendMs:number|null;deliveredSpanMs:number|null;deliveredDownToLastMoveMs:number|null;deliveredLastMoveToReleaseMs:number|null;
  dispatchLags:{plannedToSendMs:readonly number[];plannedToAckMs:readonly number[];sendToAckMs:readonly number[]};lastMatchPhase:"stream"|"hold"|"post-release-preview"|null;
  firstAdvanceMs:number|null;longestNoAdvanceGapMs:number|null;lastMoveToMatchingFrameMs:number|null;releaseToSourceNotificationMs:number|null;
  sourceRequestToNativeWriteMs:number|null;releaseToFinalFrameMs:number|null;raw:NativeDragRaw};
const finite=(n:number)=>Number.isFinite(n)&&n>=0;
const sameSurface=(a:BenchmarkRenderSurface,b:BenchmarkRenderSurface)=>a.cssWidthPx===b.cssWidthPx&&a.cssHeightPx===b.cssHeightPx&&a.backingWidthPx===b.backingWidthPx&&a.backingHeightPx===b.backingHeightPx&&a.devicePixelRatio===b.devicePixelRatio;
const pointDelta=(start:DeliveredPointer,move:DeliveredPointer,zoom:number):DragPoint=>({x:(move.client.x-start.client.x)/zoom,y:(start.client.y-move.client.y)/zoom});
const sameNumbers=(a:readonly number[],b:readonly number[],tol:number)=>a.length===b.length&&a.every((x,i)=>Number.isFinite(x)&&Math.abs(x-b[i]!)<=tol);
const isMotion=(path:string)=>path.startsWith("Motion.");
function namedRows(actual:readonly PairedNamedGeometry[],expected:readonly PairedNamedGeometry[]){
  const rows=new Map(actual.map(r=>[r.path,r]));
  if(rows.size!==actual.length||rows.size!==expected.length)return;
  if(expected.some(want=>{const got=rows.get(want.path);return !got||got.kind!==want.kind||got.coordinates.length!==want.coordinates.length||!got.coordinates.every(Number.isFinite)}))return;
  return rows;
}
export function verifyPairedDragRows(actual:readonly PairedNamedGeometry[],expected:readonly PairedNamedGeometry[],backgroundOnly=false){
  const rows=namedRows(actual,expected);if(!rows)return false;
  return expected.every(want=>backgroundOnly&&isMotion(want.path)||sameNumbers(rows.get(want.path)!.coordinates,want.coordinates,isMotion(want.path)?PAIRED_DRAG_GEOMETRY_TOLERANCE_MM:PAIRED_DRAG_BACKGROUND_TOLERANCE_MM));
}
const targetCoordinates=(scenario:PairedDragScenario,rows:readonly PairedNamedGeometry[])=>{
  const row=rows.find(r=>r.path===(scenario==="cartesian"?"Motion.A":"Motion.Curve"));
  return scenario==="cartesian"?row?.coordinates:row?.coordinates.slice(2,4);
};
const sameTarget=(a:readonly number[]|undefined,b:readonly number[]|undefined)=>!!a&&!!b&&sameNumbers(a,b,PAIRED_DRAG_GEOMETRY_TOLERANCE_MM);
const validReceipt=(receipt:DragSourceReceipt,gesture:string,operation:DragSourceReceipt["operation"],before:number,oldHash:string,newHash:string)=>receipt.gesture===gesture&&receipt.operation===operation&&
  receipt.beforeVersion===before&&receipt.afterVersion===before+1&&receipt.writes===1&&receipt.beforeSourceSha256===oldHash&&receipt.afterSourceSha256===newHash&&
  finite(receipt.webviewReceivedAt)&&receipt.host.clock==="extension-host"&&finite(receipt.host.requestReceivedAt)&&finite(receipt.host.sourceWrittenAt)&&receipt.host.sourceWrittenAt>=receipt.host.requestReceivedAt;

type NativeDragPointerRaw=Pick<NativeDragRaw,"gesture"|"zoom"|"down"|"moves"|"up"|"driver"|"driverPageOrigin">;
/** Same native input custody for release and negative Escape controls. */
export function inspectNativeDragPointerStream(raw:NativeDragPointerRaw,terminal:PointerStreamDriverReceipt["terminal"]){
  const problems:string[]=[];const fail=(reason:string)=>{if(!problems.includes(reason))problems.push(reason)};const base=raw.down.sourceVersion;
  const sent=raw.driver.dispatches,driverSentMoves=sent.length;
  const localClient=(p:DragPoint):DragPoint=>({x:p.x-raw.driverPageOrigin.x,y:p.y-raw.driverPageOrigin.y});
  if(raw.driver.clock!=="driver"||!["sequential-playwright-mouse","offered-native-cdp"].includes(raw.driver.transport)||raw.driver.terminal!==terminal||driverSentMoves!==PAIRED_NATIVE_DRAG_PLAN.moves||raw.driver.plannedStartAt!==raw.driver.downReturnedAt)fail("driver-move-count");
  let previousTransport=raw.driver.plannedStartAt,previousSend=raw.driver.plannedStartAt,latestAck=raw.driver.plannedStartAt;
  for(const [i,d] of sent.entries()){
    if(d.sequence!==i+1||d.plannedAt!==raw.driver.plannedStartAt+(i+1)*PAIRED_NATIVE_DRAG_PLAN.intervalMs||!finite(d.sentAt)||!finite(d.transportReturnedAt)||
      d.sentAt<d.plannedAt||d.sentAt<previousSend||raw.driver.transport==="sequential-playwright-mouse"&&d.sentAt<previousTransport||d.transportReturnedAt<d.sentAt)fail("driver-cadence");
    const local=localClient(d.client),t=(i+1)/PAIRED_NATIVE_DRAG_PLAN.moves;
    if(!Number.isFinite(local.x)||!Number.isFinite(local.y)||Math.hypot(local.x-raw.down.client.x-PAIRED_DRAG_DELTA.x*raw.zoom*t,local.y-raw.down.client.y+PAIRED_DRAG_DELTA.y*raw.zoom*t)>1)fail("driver-planned-position");
    previousTransport=d.transportReturnedAt;previousSend=d.sentAt;latestAck=Math.max(latestAck,d.transportReturnedAt);
  }
  if(terminal==="native-release"){
    if(raw.driver.escapeSentAt!==undefined||raw.driver.escapeReturnedAt!==undefined||raw.driver.upSentAt<latestAck+PAIRED_NATIVE_DRAG_PLAN.settleMs)fail("driver-release-hold");
  }else{
    const {escapeSentAt,escapeReturnedAt}=raw.driver;
    if(escapeSentAt===undefined||escapeReturnedAt===undefined||!finite(escapeSentAt)||!finite(escapeReturnedAt)||escapeSentAt<latestAck+PAIRED_NATIVE_DRAG_PLAN.settleMs||escapeReturnedAt<escapeSentAt||raw.driver.upSentAt<escapeReturnedAt)fail("driver-cancel-order");
  }
  if(!finite(raw.driver.upSentAt)||!finite(raw.driver.upReturnedAt)||raw.driver.upReturnedAt<raw.driver.upSentAt)fail("driver-release-hold");
  if(!raw.moves.length||raw.moves.length>driverSentMoves)fail("delivered-moves");
  const pointerMatches=(p:DeliveredPointer)=>p.trusted&&p.pointerId===raw.down.pointerId&&p.gesture===raw.gesture&&finite(p.at)&&Number.isFinite(p.client.x)&&Number.isFinite(p.client.y)&&p.sourceVersion===base;
  if(!pointerMatches(raw.down)||raw.down.sequence!==0||raw.down.buttons!==1||!pointerMatches(raw.up)||raw.up.buttons!==0)fail("pointer-identity-or-pre-release-write");
  const pointerToleranceCssPx=1;
  let lastDispatch=-1,previous=raw.down;
  for(const move of raw.moves){
    if(!pointerMatches(move)||move.buttons!==1||move.sequence!==previous.sequence+1||move.at<previous.at)fail("input-order-or-pre-release-write");
    const dispatchIndex=sent.findIndex((d,i)=>i>lastDispatch&&Math.hypot(localClient(d.client).x-move.client.x,localClient(d.client).y-move.client.y)<=pointerToleranceCssPx);
    if(dispatchIndex<0)fail("delivered-move-not-in-driver-stream");else lastDispatch=dispatchIndex;
    previous=move;
  }
  if(raw.up.sequence!==previous.sequence+1||raw.up.at<previous.at)fail("release-order");
  const lastMove=raw.moves.at(-1);
  const lastDelta=lastMove?pointDelta(raw.down,lastMove,raw.zoom):{x:0,y:0};
  const lastSent=sent.at(-1);
  if(!lastMove||!lastSent||Math.hypot(lastMove.client.x-localClient(lastSent.client).x,lastMove.client.y-localClient(lastSent.client).y)>pointerToleranceCssPx||
    Math.hypot((lastDelta.x-PAIRED_DRAG_DELTA.x)*raw.zoom,(lastDelta.y-PAIRED_DRAG_DELTA.y)*raw.zoom)>pointerToleranceCssPx)fail("final-delivered-displacement");
  // A physical release is part of the input recipe too. Coalesced moves
  // need not have byte-identical positions, but the actual up must agree
  // with the delivered endpoint and the independently planned displacement.
  const upDelta=pointDelta(raw.down,raw.up,raw.zoom);
  if(!lastMove||!lastSent||Math.hypot(raw.up.client.x-localClient(lastSent.client).x,raw.up.client.y-localClient(lastSent.client).y)>pointerToleranceCssPx||
    Math.hypot(raw.up.client.x-lastMove.client.x,raw.up.client.y-lastMove.client.y)>pointerToleranceCssPx||
    Math.hypot((upDelta.x-PAIRED_DRAG_DELTA.x)*raw.zoom,(upDelta.y-PAIRED_DRAG_DELTA.y)*raw.zoom)>pointerToleranceCssPx)fail("release-endpoint");
  return {problems,driverSentMoves,lastDelta};
}

/** Pure evidence admission. Receipts must originate from the real native
 * gesture and production draw; Workers/queued responses are not frames. */
export function analyzeNativeDrag(raw:NativeDragRaw,oracle:NativeDragOracle):NativeDragAnalysis{
  const problems:string[]=[];const fail=(reason:string)=>{if(!problems.includes(reason))problems.push(reason);};
  const initial=oracle.geometryAt({x:0,y:0}),base=raw.down.sourceVersion;
  const target=oracle.scenario==="cartesian"?"Motion.A":"Motion.Curve/start";
  if(!Number.isSafeInteger(base)||base<1||raw.clock!=="webview"||!raw.ordinary||!raw.admitted||raw.targetPath!==target||!raw.snapOff||!Number.isFinite(raw.zoom)||raw.zoom<=0||!raw.gesture)fail("gesture-admission");
  if(raw.writesBeforeRelease!==0)fail("pre-release-native-write");
  const pointerProof=inspectNativeDragPointerStream(raw,"native-release");for(const problem of pointerProof.problems)fail(problem);
  const {driverSentMoves,lastDelta}=pointerProof,byMove=new Map(raw.moves.map(m=>[m.sequence,m])),lastMove=raw.moves.at(-1),firstMove=raw.moves[0];
  const expectedAfter=oracle.geometryAt(lastDelta),expectedSource=oracle.verifyReleaseSource(lastDelta,raw.source.beforeRootText,raw.source.afterRootText);
  const seenPaint=new Set<string>();let lastPaintAt=raw.down.at,lastAdvanced=-1,lastAdvancedTarget=targetCoordinates(oracle.scenario,initial);
  let maxTargetProgress=0;
  const initialTarget=lastAdvancedTarget,finalTarget=targetCoordinates(oracle.scenario,expectedAfter);
  const advanceTimes:number[]=[];let partialFrames=0,duplicateFrames=0,staleFrames=0,lastMatchingAt:number|null=null;
  if(raw.frames.some((f,i)=>i>0&&f.at<raw.frames[i-1]!.at)||raw.unboundFormalFrames.some((f,i)=>i>0&&f.at<raw.unboundFormalFrames[i-1]!.at))fail("invalid-motion-frame");
  for(const frame of [...raw.frames,...raw.unboundFormalFrames].sort((a,b)=>a.at-b.at)){
    if(!frame.paintId||seenPaint.has(frame.paintId)||!finite(frame.at)||frame.at<lastPaintAt||frame.at>raw.up.at||frame.gesture!==raw.gesture||frame.sourceVersion!==base||!sameSurface(frame.surface,raw.surface)||!frame.current||!["projected","preview","formal"].includes(frame.kind)){fail("invalid-motion-frame");continue;}
    seenPaint.add(frame.paintId);lastPaintAt=frame.at;
    if(!verifyPairedDragRows(frame.geometry,initial,true)){fail("background-or-roster-changed");continue;}
    if(!("inputSequence" in frame)){
      // A real stationary formal repaint is evidence, but not a motion
      // completion. If it regresses an already displayed target, refuse.
      if(frame.kind!=="formal"||!verifyPairedDragRows(frame.geometry,initial)){fail("unbound-formal-geometry");continue;}
      if(maxTargetProgress>PAIRED_DRAG_GEOMETRY_TOLERANCE_MM){staleFrames++;fail("reversed-visible-target");}
      continue;
    }
    const move=byMove.get(frame.inputSequence);
    if(!move||frame.at<move.at){fail("unrelated-frame-input");continue;}
    const expected=oracle.geometryAt(pointDelta(raw.down,move,raw.zoom));
    const actualTarget=targetCoordinates(oracle.scenario,frame.geometry);
    if(initialTarget&&finalTarget&&actualTarget){
      const dx=finalTarget[0]!-initialTarget[0]!,dy=finalTarget[1]!-initialTarget[1]!,length=Math.hypot(dx,dy);
      const progress=length>0?((actualTarget[0]!-initialTarget[0]!)*dx+(actualTarget[1]!-initialTarget[1]!)*dy)/length:0;
      if(progress+PAIRED_DRAG_GEOMETRY_TOLERANCE_MM<maxTargetProgress){staleFrames++;fail("reversed-visible-target");continue;}
      maxTargetProgress=Math.max(maxTargetProgress,progress);
    }
    if(!verifyPairedDragRows(frame.geometry,expected)){partialFrames++;continue;}
    if(frame.inputSequence<lastAdvanced){staleFrames++;fail("stale-motion-frame");continue;}
    if(frame.inputSequence===lastAdvanced||sameTarget(actualTarget,lastAdvancedTarget)){duplicateFrames++;}
    else{advanceTimes.push(frame.at);lastAdvanced=frame.inputSequence;lastAdvancedTarget=actualTarget;}
    if(lastMove&&frame.inputSequence===lastMove.sequence&&lastMatchingAt===null)lastMatchingAt=frame.at;
  }
  // Post-release paints are retained separately: late legitimate final-motion
  // previews may arrive before the new Source frame, but cannot regress or
  // repaint stale geometry after formal release/Undo publication.
  let postAt=raw.up.at;
  for(const frame of raw.postReleaseFrames){
    if(!finite(frame.at)||frame.at<postAt||frame.at<=raw.up.at||frame.gesture!==raw.gesture||!frame.current||!frame.paintId||seenPaint.has(frame.paintId)||!sameSurface(frame.surface,raw.surface)){fail("invalid-post-release-frame");continue;}
    seenPaint.add(frame.paintId);postAt=frame.at;
    if(frame.kind==="formal"&&frame.sourceVersion===base+1){if(!verifyPairedDragRows(frame.geometry,expectedAfter)||frame.at<raw.finalFrame.at||frame.at>raw.resetFrame.at)fail("release-frame-regression");continue;}
    if(frame.kind==="formal"&&frame.sourceVersion===base+2){if(!verifyPairedDragRows(frame.geometry,initial)||frame.at<raw.resetFrame.at)fail("reset-frame-regression");continue;}
    // Legacy can retain the exact released target as a projected visual
    // while real Source has advanced and current Rust formal geometry is
    // pending. This is observed release-phase projection, not final or
    // in-motion advancement. Only the exact final producer/target qualifies.
    if(frame.kind==="projected"&&frame.sourceVersion===base+1&&frame.at>=raw.source.webviewReceivedAt&&frame.at<raw.finalFrame.at&&"inputSequence" in frame&&frame.inputSequence===lastMove?.sequence&&verifyPairedDragRows(frame.geometry,initial,true)&&sameTarget(targetCoordinates(oracle.scenario,frame.geometry),finalTarget))continue;
    if(frame.sourceVersion!==base||frame.at>=raw.finalFrame.at||!verifyPairedDragRows(frame.geometry,initial,true)){staleFrames++;fail("stale-post-release-frame");continue;}
    if(!("inputSequence" in frame)){if(!verifyPairedDragRows(frame.geometry,initial)||maxTargetProgress>PAIRED_DRAG_GEOMETRY_TOLERANCE_MM){staleFrames++;fail("reversed-visible-target");}continue;}
    const move=byMove.get(frame.inputSequence);if(!move||frame.at<move.at){fail("unrelated-frame-input");continue;}
    const actualTarget=targetCoordinates(oracle.scenario,frame.geometry);
    if(initialTarget&&finalTarget&&actualTarget){const dx=finalTarget[0]!-initialTarget[0]!,dy=finalTarget[1]!-initialTarget[1]!,length=Math.hypot(dx,dy),progress=length>0?((actualTarget[0]!-initialTarget[0]!)*dx+(actualTarget[1]!-initialTarget[1]!)*dy)/length:0;
      if(progress+PAIRED_DRAG_GEOMETRY_TOLERANCE_MM<maxTargetProgress){staleFrames++;fail("reversed-visible-target");continue;}maxTargetProgress=Math.max(maxTargetProgress,progress);}
    if(frame.inputSequence<lastAdvanced){staleFrames++;fail("stale-motion-frame");continue;}
    if(lastMove&&frame.inputSequence===lastMove.sequence&&lastMatchingAt===null&&verifyPairedDragRows(frame.geometry,expectedAfter))lastMatchingAt=frame.at;
  }
  let longestNoAdvanceGapMs:number|null=null;
  if(firstMove&&lastMove){
    const edges=[firstMove.at,...advanceTimes.filter(t=>t>=firstMove.at&&t<=lastMove.at),lastMove.at];
    longestNoAdvanceGapMs=Math.max(...edges.slice(1).map((t,i)=>t-edges[i]!));
  }
  if(!expectedSource||!validReceipt(raw.source,raw.gesture,"native-release",base,oracle.initialSourceSha256,expectedSource)||raw.source.webviewReceivedAt<raw.up.at)fail("native-release-source-receipt");
  if(raw.finalFrame.gesture!==raw.gesture||raw.finalFrame.kind!=="formal"||!raw.finalFrame.current||!raw.finalFrame.paintId||seenPaint.has(raw.finalFrame.paintId)||
    !finite(raw.finalFrame.at)||raw.finalFrame.sourceVersion!==base+1||raw.finalFrame.inputSequence!==lastMove?.sequence||raw.finalFrame.at<raw.source.webviewReceivedAt||!sameSurface(raw.finalFrame.surface,raw.surface)||!verifyPairedDragRows(raw.finalFrame.geometry,expectedAfter))fail("release-current-frame");
  if(!expectedSource||raw.reset.beforeRootText!==raw.source.afterRootText||raw.reset.afterRootText!==raw.source.beforeRootText||!validReceipt(raw.reset,raw.gesture,"native-undo",base+1,expectedSource,oracle.initialSourceSha256)||raw.reset.webviewReceivedAt<raw.finalFrame.at||
    raw.resetFrame.gesture!==raw.gesture||raw.resetFrame.kind!=="formal"||!raw.resetFrame.current||raw.resetFrame.sourceVersion!==base+2||!raw.resetFrame.paintId||seenPaint.has(raw.resetFrame.paintId)||raw.resetFrame.paintId===raw.finalFrame.paintId||
    !finite(raw.resetFrame.at)||raw.resetFrame.at<raw.reset.webviewReceivedAt||!sameSurface(raw.resetFrame.surface,raw.surface)||!verifyPairedDragRows(raw.resetFrame.geometry,initial))fail("native-undo-reset");
  const firstSent=raw.driver.dispatches[0],lastSent=raw.driver.dispatches.at(-1);
  const inStreamAdvances=lastMove?advanceTimes.filter(t=>t<=lastMove.at).length:0,holdAdvances=advanceTimes.length-inStreamAdvances;
  return {valid:problems.length===0,problems,driverTransport:raw.driver.transport,deliveredMoves:raw.moves.length,driverSentMoves,advances:advanceTimes.length,inStreamAdvances,holdAdvances,partialFrames,duplicateFrames,staleFrames,
    offeredSpanMs:firstSent&&lastSent?lastSent.sentAt-firstSent.sentAt:null,offeredDownToLastSendMs:lastSent?lastSent.sentAt-raw.driver.downReturnedAt:null,
    deliveredSpanMs:firstMove&&lastMove?lastMove.at-firstMove.at:null,deliveredDownToLastMoveMs:lastMove?lastMove.at-raw.down.at:null,deliveredLastMoveToReleaseMs:lastMove?raw.up.at-lastMove.at:null,
    dispatchLags:{plannedToSendMs:raw.driver.dispatches.map(d=>d.sentAt-d.plannedAt),plannedToAckMs:raw.driver.dispatches.map(d=>d.transportReturnedAt-d.plannedAt),sendToAckMs:raw.driver.dispatches.map(d=>d.transportReturnedAt-d.sentAt)},
    lastMatchPhase:lastMove&&lastMatchingAt!==null?lastMatchingAt<=lastMove.at?"stream":lastMatchingAt<=raw.up.at?"hold":"post-release-preview":null,
    firstAdvanceMs:firstMove&&advanceTimes.length?advanceTimes[0]!-firstMove.at:null,longestNoAdvanceGapMs,
    lastMoveToMatchingFrameMs:lastMove&&lastMatchingAt!==null?lastMatchingAt-lastMove.at:null,
    releaseToSourceNotificationMs:problems.includes("native-release-source-receipt")?null:raw.source.webviewReceivedAt-raw.up.at,
    sourceRequestToNativeWriteMs:problems.includes("native-release-source-receipt")?null:raw.source.host.sourceWrittenAt-raw.source.host.requestReceivedAt,
    releaseToFinalFrameMs:problems.includes("release-current-frame")?null:raw.finalFrame.at-raw.up.at,raw};
}

export type PairedDragScheduleSlot=Readonly<{side:"legacy"|"typescript";phase:"warmup"|"measured";index:number}>;
/** Both sides keep one persistent Host. Each round resets current state before
 * switching side; alternating AB/BA keeps the predeclared ordinal balance. */
export function pairedNativeDragSchedule(purpose:"smoke"|"measurement"):readonly PairedDragScheduleSlot[]{
  const warmups=purpose==="measurement"?PAIRED_NATIVE_DRAG_PLAN.warmups:1,measured=purpose==="measurement"?PAIRED_NATIVE_DRAG_PLAN.measured:2;
  return Array.from({length:warmups+measured},(_,i)=>{
    const phase=i<warmups?"warmup":"measured",index=i<warmups?i:i-warmups;
    const sides=i%2===0?["legacy","typescript"] as const:["typescript","legacy"] as const;
    return sides.map(side=>({side,phase,index} as const));
  }).flat();
}

export type CancelledNativeDragRaw=Readonly<NativeDragPointerRaw&{clock:"webview";gesture:string;ordinary:boolean;admitted:boolean;trustedEscape:boolean;cancelAt:number;beforeVersion:number;afterVersion:number;
  beforeSourceSha256:string;afterSourceSha256:string;sourceWrites:number;targetPath:string;snapOff:boolean;restoredFrame:UnboundFormalDragFrame;laterFrames:readonly (DragFrame|UnboundFormalDragFrame)[];surface:BenchmarkRenderSurface}>;
/** Cancellation/delayed-response negative control, never a timing sample. */
export function verifyCancelledNativeDrag(raw:CancelledNativeDragRaw,oracle:NativeDragOracle):boolean{
  const initial=oracle.geometryAt({x:0,y:0});
  const restored=(frame:DragFrame|UnboundFormalDragFrame)=>!("inputSequence" in frame)&&frame.gesture===raw.gesture&&frame.current&&frame.kind==="formal"&&frame.sourceVersion===raw.beforeVersion&&
    sameSurface(frame.surface,raw.surface)&&verifyPairedDragRows(frame.geometry,initial)&&finite(frame.at);
  return inspectNativeDragPointerStream(raw,"native-cancel").problems.length===0&&raw.clock==="webview"&&!!raw.gesture&&raw.targetPath===(oracle.scenario==="cartesian"?"Motion.A":"Motion.Curve/start")&&raw.snapOff&&raw.ordinary&&raw.admitted&&raw.trustedEscape&&finite(raw.cancelAt)&&raw.cancelAt>=raw.moves.at(-1)!.at&&raw.up.at>=raw.cancelAt&&raw.beforeVersion===raw.down.sourceVersion&&raw.sourceWrites===0&&raw.afterVersion===raw.beforeVersion&&
    raw.beforeSourceSha256===oracle.initialSourceSha256&&raw.afterSourceSha256===oracle.initialSourceSha256&&restored(raw.restoredFrame)&&raw.restoredFrame.at>=raw.cancelAt&&
    raw.laterFrames.every(frame=>restored(frame)&&frame.at>=raw.restoredFrame.at);
}
