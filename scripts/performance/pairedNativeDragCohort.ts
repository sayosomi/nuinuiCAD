import assert from "node:assert/strict";
import {calculateBenchmarkStatistics} from "../../src/performance/benchmarkStatistics";
import {pairedNativeDragSchedule,PAIRED_NATIVE_DRAG_PLAN,type NativeDragAnalysis} from "./pairedNativeDragProtocol";
import {PAIRED_DRAG_TARGET,PAIRED_DRAG_DELTA} from "./preparePairedDragFixture";
export type DragCohortMode="single-smoke"|"diagnostic"|"cycle-smoke"|"measurement";
export type DragCohortSide="legacy"|"typescript";
export type DragCohortSlot=Readonly<{side:DragCohortSide;phase:"control"|"warmup"|"measured";index:number;operation:"release"|"cancel"}>;
export type DragCohortJournalEntry={slot:DragCohortSlot;status:"unattempted"|"running"|"complete"|"failed";error:string|null};
export const dragCohortPersistent=(mode:DragCohortMode)=>mode==="measurement"||mode==="cycle-smoke";
export function dragCohortPlan(mode:DragCohortMode):readonly DragCohortSlot[]{
  const sides:readonly DragCohortSide[]=mode==="diagnostic"?["typescript"]:["legacy","typescript"];
  if(!dragCohortPersistent(mode))return sides.map(side=>({side,phase:"measured",index:0,operation:"release"}));
  return [...sides.map(side=>({side,phase:"control" as const,index:0,operation:"cancel" as const})),...pairedNativeDragSchedule(mode==="measurement"?"measurement":"smoke").map(slot=>({...slot,operation:"release" as const}))];
}
/** Manifest pins physical recipe and *actual* scheduled attempt counts.
 * Representative defaults never label candidate-smoke roles as measured
 * representative attempts. */
export function nativeDragManifestPlan(mode:DragCohortMode){
  const schedule=dragCohortPlan(mode),{moves,intervalMs,settleMs}=PAIRED_NATIVE_DRAG_PLAN;
  const slotCounts=Object.fromEntries((["legacy","typescript"] as const).map(side=>[side,Object.fromEntries((["control","warmup","measured"] as const).map(phase=>[phase,schedule.filter(slot=>slot.side===side&&slot.phase===phase).length]))]));
  return {schedule,slotCounts,pointerPlan:{moves,intervalMs,settleMs,targetPath:"Motion.A",target:PAIRED_DRAG_TARGET,worldDelta:PAIRED_DRAG_DELTA}};
}
/** One fixed predeclared attempt per slot. No fallback/replacement, no native
 * input overlap. Persistent cohort retains exactly one live Host per side. */
export async function executeNativeDragCohort<Result,Host>(mode:DragCohortMode,open:(side:DragCohortSide)=>Promise<Host>,run:(host:Host,slot:DragCohortSlot)=>Promise<Result>,close:(host:Host,completed:boolean)=>Promise<void>,persist:(journal:readonly DragCohortJournalEntry[])=>void):Promise<readonly Result[]>{
  const journal=dragCohortPlan(mode).map(slot=>({slot,status:"unattempted" as DragCohortJournalEntry["status"],error:null as string|null}));persist(journal);
  const hosts=new Map<DragCohortSide,Host>(),results:Result[]=[];let complete=false,cleanupFailure:unknown;
  try{
    for(const entry of journal){entry.status="running";persist(journal);
      try{
        let host=hosts.get(entry.slot.side);if(host===undefined){host=await open(entry.slot.side);hosts.set(entry.slot.side,host)}
        const result=await run(host,entry.slot);
        if(!dragCohortPersistent(mode)){hosts.delete(entry.slot.side);await close(host,true)}
        results.push(result);entry.status="complete";persist(journal);
      }catch(error){entry.status="failed";entry.error=String(error);persist(journal);throw error}
    }
    complete=true;
  }finally{
    const cleanup=await Promise.allSettled([...hosts.values()].map(host=>close(host,complete)));
    const refusal=cleanup.find(r=>r.status==="rejected");if(refusal?.status==="rejected")cleanupFailure=refusal.reason;
  }
  if(cleanupFailure!==undefined)throw cleanupFailure;
  return results;
}
export type DragTrialMetrics=Omit<NativeDragAnalysis,"raw"|"problems">;
export type DragBackendCounters=Readonly<{
  // Trace counts cover observed actual motion-frame results, not unobserved
  // baseline, proof, or ordinary publication. Distinct backend semantics.
  motionPartEvaluations:number|null;motionPartReuses:number|null;retainedWorkerStarts:number|null;retainedWorkerRequests:number|null;retainedWorkerResponses:number|null;
  legacyRustEvaluations:number|null;nativeConstructions:number|null;ipcBytes:number|null;
}>;
export type DragCohortResult=Readonly<{slot:DragCohortSlot;hostId:string;documentId:string;beforeVersion:number;afterVersion:number;evidenceSha256:string;valid:boolean;metrics?:DragTrialMetrics;backendCounters?:DragBackendCounters}>;
export function validateNativeDragCohort(mode:DragCohortMode,results:readonly DragCohortResult[]){
  assert.deepEqual(results.map(r=>r.slot),dragCohortPlan(mode),"every predeclared attempt must complete in order");
  const previous=new Map<DragCohortSide,DragCohortResult>();const evidence=new Set<string>();
  for(const result of results){
    assert(result.valid&&result.hostId&&result.documentId&&/^[a-f0-9]{64}$/.test(result.evidenceSha256)&&!evidence.has(result.evidenceSha256));evidence.add(result.evidenceSha256);
    assert(Number.isSafeInteger(result.beforeVersion)&&result.beforeVersion>=1&&result.afterVersion===result.beforeVersion+(result.slot.operation==="release"?2:0));
    const prior=previous.get(result.slot.side);if(prior){assert.equal(result.hostId,prior.hostId);assert.equal(result.documentId,prior.documentId);assert.equal(result.beforeVersion,prior.afterVersion)}
    if(result.slot.operation==="release"){
      assert(result.metrics?.valid&&result.metrics.driverSentMoves===PAIRED_NATIVE_DRAG_PLAN.moves&&result.backendCounters);
      assert.equal(result.metrics.driverTransport,dragCohortPersistent(mode)?"offered-native-cdp":"sequential-playwright-mouse");
      for(const lags of Object.values(result.metrics.dispatchLags))assert(lags.length===PAIRED_NATIVE_DRAG_PLAN.moves&&lags.every(n=>Number.isFinite(n)&&n>=0));
      for(const count of Object.values(result.backendCounters))assert(count===null||Number.isSafeInteger(count)&&count>=0);
    }else {assert.equal(result.metrics,undefined,"cancel control must not enter timing distribution");assert.equal(result.backendCounters,undefined); }
    previous.set(result.slot.side,result);
  }
  if(previous.size===2){assert.notEqual(previous.get("legacy")!.hostId,previous.get("typescript")!.hostId);assert.notEqual(previous.get("legacy")!.documentId,previous.get("typescript")!.documentId)}
}
const timingKeys=["offeredSpanMs","offeredDownToLastSendMs","deliveredSpanMs","deliveredDownToLastMoveMs","deliveredLastMoveToReleaseMs","firstAdvanceMs","longestNoAdvanceGapMs","lastMoveToMatchingFrameMs","releaseToSourceNotificationMs","sourceRequestToNativeWriteMs","releaseToFinalFrameMs"] as const;
const countKeys=["deliveredMoves","driverSentMoves","advances","inStreamAdvances","holdAdvances","partialFrames","duplicateFrames","staleFrames"] as const;
/** Protected measurement callers only. Null is an explicitly unavailable
 * observation (for example zero complete advances), not a failed/replaced
 * trial and never a manufactured zero latency. */
export function summarizeNativeDragMeasurement(mode:DragCohortMode,results:readonly DragCohortResult[]){
  assert.equal(mode,"measurement","smoke has no statistical distribution");validateNativeDragCohort(mode,results);
  return Object.fromEntries((["legacy","typescript"] as const).map(side=>{
    const measured=results.filter(r=>r.slot.side===side&&r.slot.phase==="measured"),rows=measured.map(r=>r.metrics!);assert.equal(rows.length,PAIRED_NATIVE_DRAG_PLAN.measured);
    const timing=Object.fromEntries(timingKeys.map(key=>{const available=rows.flatMap(r=>r[key]===null?[]:[r[key]!]);return [key,{attempts:rows.length,available:available.length,unavailable:rows.length-available.length,statistics:available.length===rows.length?calculateBenchmarkStatistics(available):null}]}));
    const counts=Object.fromEntries(countKeys.map(key=>[key,calculateBenchmarkStatistics(rows.map(r=>r[key]))]));
    const backendKeys=Object.keys(measured[0]!.backendCounters!) as (keyof DragBackendCounters)[];
    const backend=Object.fromEntries(backendKeys.map(key=>{const values=measured.flatMap(r=>r.backendCounters![key]===null?[]:[r.backendCounters![key]!]);return [key,{attempts:measured.length,available:values.length,unavailable:measured.length-values.length,statistics:values.length===measured.length?calculateBenchmarkStatistics(values):null}]}));
    const lagKeys=["plannedToSendMs","plannedToAckMs","sendToAckMs"] as const;
    const dispatchLags=Object.fromEntries(lagKeys.map(key=>{const samples=rows.flatMap(r=>r.dispatchLags[key]);return [key,{measuredTrials:rows.length,offeredDispatches:samples.length,pooledDispatchStatistics:calculateBenchmarkStatistics(samples),perTrialP95Statistics:calculateBenchmarkStatistics(rows.map(r=>calculateBenchmarkStatistics(r.dispatchLags[key]).p95))}]}));
    const lastMatchPhases=Object.fromEntries((["stream","hold","post-release-preview",null] as const).map(phase=>[phase??"unavailable",rows.filter(r=>r.lastMatchPhase===phase).length]));
    return [side,{measuredAttempts:rows.length,timing,counts,backend,dispatchLags,lastMatchPhases}];
  }));
}
