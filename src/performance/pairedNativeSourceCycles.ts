import type { PairedNativeSourceCycleConfig, PairedNativeSourceCycleSlot } from "./canvasOpenCapture";

export const isPairedNativeSourceCycleConfig=(c:unknown):c is PairedNativeSourceCycleConfig=>{
  if(!c||typeof c!=="object")return false;
  const v=c as Partial<PairedNativeSourceCycleConfig>;
  return Number.isSafeInteger(v.warmups)&&v.warmups!>=0&&Number.isSafeInteger(v.measured)&&v.measured!>0&&
    typeof v.oraclePath==="string"&&v.oraclePath.length>0&&typeof v.oracleSha256==="string"&&/^[0-9a-f]{64}$/.test(v.oracleSha256);
};
export const pairedNativeSourceCycleSlots=(counts:Pick<PairedNativeSourceCycleConfig,"warmups"|"measured">):readonly PairedNativeSourceCycleSlot[]=>
  (["warmup","measured"] as const).flatMap(phase=>Array.from({length:phase==="warmup"?counts.warmups:counts.measured},(_,index)=>
    (["edit","reset"] as const).map(direction=>({phase,index,direction}))).flat());

import { createHash } from "node:crypto";
import type { CanvasOpenPairedSample, CanvasOpenPairedSourceCycleOperation } from "./canvasOpenCapture";

export function validLegacySourceCycleResults(config:PairedNativeSourceCycleConfig,initial:CanvasOpenPairedSample|undefined,operations:readonly CanvasOpenPairedSourceCycleOperation[]|undefined,beforeRootSha256:string,afterRootSha256:string):boolean{
  const slots=pairedNativeSourceCycleSlots(config);
  if(!initial||!operations||operations.length!==slots.length||initial.identity.documentVersion===null)return false;
  let previousVersion=initial.identity.documentVersion,previousEnd=-1;
  const seen=new Set([initial.openId]);
  return operations.every((operation,i)=>{
    const slot=slots[i]!;
    if(!operation||operation.phase!==slot.phase||operation.index!==slot.index||operation.direction!==slot.direction||
      operation.panelOpenId!==initial.openId||typeof operation.operationId!=="string"||!operation.operationId||seen.has(operation.operationId)||
      operation.frame?.openId!==operation.operationId||operation.frame.hostPid!==initial.hostPid||operation.frame.phase!==slot.phase||operation.frame.sampleIndex!==slot.index||
      operation.beforeVersion!==previousVersion||operation.afterVersion!==previousVersion+1||operation.frame.identity.documentVersion!==operation.afterVersion||operation.sourceWrites!==1||
      operation.frame.pairedGeometry?.rows.length!==1024||typeof operation.bufferSourceText!=="string"||
      createHash("sha256").update(operation.bufferSourceText,"utf8").digest("hex")!==(slot.direction==="edit"?afterRootSha256:beforeRootSha256)||
      ![operation.inputAt,operation.sourceCommitAt,operation.firstResponseAt,operation.frameAcceptedAt,operation.editorResultAt].every(Number.isFinite)||
      operation.inputAt<previousEnd||operation.inputAt>operation.sourceCommitAt||operation.sourceCommitAt>operation.firstResponseAt||operation.firstResponseAt>operation.frameAcceptedAt||operation.sourceCommitAt>operation.editorResultAt)return false;
    seen.add(operation.operationId);previousVersion=operation.afterVersion;previousEnd=Math.max(operation.frameAcceptedAt,operation.editorResultAt);return true;
  });
}
