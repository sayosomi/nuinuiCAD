import assert from "node:assert/strict";
import {test} from "vitest";
import {dragCohortPlan,nativeDragManifestPlan,executeNativeDragCohort,validateNativeDragCohort,summarizeNativeDragMeasurement,type DragCohortJournalEntry,type DragCohortResult} from "./pairedNativeDragCohort";
import {createHash} from "node:crypto";
test("cycle and measurement predeclare separate cancel controls and alternating complete AB/BA release slots",()=>{
  for(const [mode,count] of [["cycle-smoke",6],["measurement",48]] as const){const plan=dragCohortPlan(mode);assert.equal(plan.length,count+2);assert.deepEqual(plan.slice(0,2).map(r=>[r.side,r.operation]),[["legacy","cancel"],["typescript","cancel"]]);
    for(let i=2;i<plan.length;i+=2){assert.deepEqual(plan.slice(i,i+2).map(r=>r.side),(i-2)%4===0?["legacy","typescript"]:["typescript","legacy"]);assert.equal(plan[i]!.index,plan[i+1]!.index);}}
});
test("persistent hosts never relaunch and failure leaves unattempted schedule slots, closes each exact owner",async()=>{
  const opens:string[]=[],closed:string[]=[],ran:string[]=[];let raw:readonly DragCohortJournalEntry[]=[];
  await assert.rejects(executeNativeDragCohort("cycle-smoke",async side=>{opens.push(side);return side},async(host,slot)=>{assert.equal(host,slot.side);ran.push(JSON.stringify(slot));if(ran.length===4)throw Error("actual attempt refusal");return slot},async(host,complete)=>{assert(!complete);closed.push(host)},journal=>{raw=structuredClone(journal)}),/actual attempt refusal/);
  assert.deepEqual(opens,["legacy","typescript"]);assert.deepEqual(closed.sort(),["legacy","typescript"]);assert.equal(ran.length,4);assert.deepEqual(raw.map(x=>x.status),["complete","complete","complete","failed","unattempted","unattempted","unattempted","unattempted"]);
});
function fixture():DragCohortResult[]{const versions={legacy:1,typescript:1};return dragCohortPlan("measurement").map((slot,index)=>{const beforeVersion=versions[slot.side],afterVersion=beforeVersion+(slot.operation==="release"?2:0);versions[slot.side]=afterVersion;return {slot,hostId:`host-${slot.side}`,documentId:`doc-${slot.side}`,beforeVersion,afterVersion,evidenceSha256:createHash("sha256").update(String(index)).digest("hex"),valid:true,...(slot.operation==="release"?{metrics:{valid:true,driverTransport:"offered-native-cdp" as const,offeredSpanMs:2950,offeredDownToLastSendMs:3000,deliveredSpanMs:2950,deliveredDownToLastMoveMs:3000,deliveredLastMoveToReleaseMs:1000,dispatchLags:{plannedToSendMs:Array(60).fill(0),plannedToAckMs:Array(60).fill(1),sendToAckMs:Array(60).fill(1)},lastMatchPhase:slot.side==="legacy"?null:"hold" as const,inStreamAdvances:slot.side==="legacy"?0:47,holdAdvances:slot.side==="legacy"?0:1,deliveredMoves:60,driverSentMoves:60,advances:slot.side==="legacy"?0:48,partialFrames:slot.side==="legacy"?80:0,duplicateFrames:0,staleFrames:0,firstAdvanceMs:slot.side==="legacy"?null:20,longestNoAdvanceGapMs:100,lastMoveToMatchingFrameMs:slot.side==="legacy"?null:5,releaseToSourceNotificationMs:80,sourceRequestToNativeWriteMs:40,releaseToFinalFrameMs:200},backendCounters:{motionPartEvaluations:slot.side==="typescript"?100:null,motionPartReuses:null,retainedWorkerStarts:null,retainedWorkerRequests:null,retainedWorkerResponses:null,legacyRustEvaluations:null,nativeConstructions:null,ipcBytes:null}}:{})}})}
test("measurement requires complete exact schedule and persistent identity; null advances report no fabricated samples",()=>{
  const results=fixture();validateNativeDragCohort("measurement",results);const summary=summarizeNativeDragMeasurement("measurement",results);assert.equal(summary.legacy?.timing.firstAdvanceMs.available,0);assert.equal(summary.legacy?.timing.firstAdvanceMs.statistics,null);assert.equal(summary.typescript?.timing.firstAdvanceMs.statistics?.p50,20);assert.equal(summary.typescript?.measuredAttempts,21);assert.equal(summary.legacy?.backend.motionPartEvaluations.statistics,null);assert.equal(summary.typescript?.backend.motionPartEvaluations.available,21);assert.equal(summary.typescript?.dispatchLags.plannedToSendMs.offeredDispatches,1260);assert.equal(summary.typescript?.lastMatchPhases.hold,21);
  assert.throws(()=>summarizeNativeDragMeasurement("cycle-smoke",results));assert.throws(()=>summarizeNativeDragMeasurement("measurement",results.slice(0,-1)));assert.throws(()=>validateNativeDragCohort("measurement",results.map((r,i)=>i===4?{...r,documentId:"reopened"}:r)));assert.throws(()=>validateNativeDragCohort("measurement",results.map((r,i)=>i===4?{...r,beforeVersion:r.beforeVersion+1,afterVersion:r.afterVersion+1}:r)));
});

test("partial availability is counted but never presented as a full-cohort percentile",()=>{
  const results=fixture().map(r=>r.slot.side==="typescript"&&r.slot.phase==="measured"&&r.slot.index===0
    ?{...r,metrics:{...r.metrics!,firstAdvanceMs:null,lastMoveToMatchingFrameMs:null,lastMatchPhase:null},backendCounters:{...r.backendCounters!,motionPartEvaluations:null}}:r);
  const summary=summarizeNativeDragMeasurement("measurement",results);
  for(const metric of [summary.typescript!.timing.firstAdvanceMs,summary.typescript!.timing.lastMoveToMatchingFrameMs,summary.typescript!.backend.motionPartEvaluations]){
    assert.deepEqual(metric,{attempts:21,available:20,unavailable:1,statistics:null});
  }
  assert.equal(summary.typescript!.timing.releaseToFinalFrameMs.statistics?.p50,200);
});

test("manifest distinguishes candidate smoke roles from representative counts and pins physical recipe",()=>{
  const smoke=nativeDragManifestPlan("cycle-smoke"),measurement=nativeDragManifestPlan("measurement");
  assert.deepEqual(smoke.slotCounts,{legacy:{control:1,warmup:1,measured:2},typescript:{control:1,warmup:1,measured:2}});
  assert.deepEqual(measurement.slotCounts,{legacy:{control:1,warmup:3,measured:21},typescript:{control:1,warmup:3,measured:21}});
  assert.deepEqual(smoke.pointerPlan,measurement.pointerPlan);assert.equal(smoke.pointerPlan.moves,60);assert.equal(smoke.pointerPlan.intervalMs,50);assert.equal(smoke.pointerPlan.settleMs,1000);
  assert.deepEqual(smoke.schedule,dragCohortPlan("cycle-smoke"));assert(!("measured" in smoke.pointerPlan));
});
