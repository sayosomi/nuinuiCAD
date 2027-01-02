import assert from "node:assert/strict";
import { test } from "vitest";
import { createHash } from "node:crypto";
import type { CanvasOpenPairedSample, CanvasOpenPairedSourceCycleOperation } from "./canvasOpenCapture";
import { isPairedNativeSourceCycleConfig, pairedNativeSourceCycleSlots, validLegacySourceCycleResults } from "./pairedNativeSourceCycles";

const config={warmups:1,measured:2,oraclePath:"fixture-oracle",oracleSha256:"a".repeat(64)};
const hash=(s:string)=>createHash("sha256").update(s).digest("hex");
const initial={openId:"original-panel",hostPid:42,identity:{documentVersion:1}} as CanvasOpenPairedSample;
const makeOperations=()=>pairedNativeSourceCycleSlots(config).map((slot,i)=>({
  ...slot,panelOpenId:initial.openId,operationId:`op-${i}`,beforeVersion:1+i,afterVersion:2+i,sourceWrites:1,
  inputAt:i*100,sourceCommitAt:i*100+1,firstResponseAt:i*100+2,frameAcceptedAt:i*100+4,editorResultAt:i*100+3,
  bufferSourceText:slot.direction==="edit"?"B":"A",frame:{openId:`op-${i}`,hostPid:42,phase:slot.phase,sampleIndex:slot.index,
    identity:{documentVersion:2+i},pairedGeometry:{rows:Array.from({length:1024},()=>({}))}}
}) as CanvasOpenPairedSourceCycleOperation);

test("source cycle legacy admission pins initial panel, exact ordered native writes and root restoration",()=>{
  assert(isPairedNativeSourceCycleConfig(config));assert(!isPairedNativeSourceCycleConfig({...config,measured:0}));
  const valid=(operations:CanvasOpenPairedSourceCycleOperation[])=>validLegacySourceCycleResults(config,initial,operations,hash("A"),hash("B"));
  assert(valid(makeOperations()));
  assert(!valid(makeOperations().slice(0,-1)));
  for(const change of [
    (op:CanvasOpenPairedSourceCycleOperation)=>{op.panelOpenId="new-panel";},
    (op:CanvasOpenPairedSourceCycleOperation)=>{op.operationId="original-panel";},
    (op:CanvasOpenPairedSourceCycleOperation)=>{op.beforeVersion++;},
    (op:CanvasOpenPairedSourceCycleOperation)=>{op.bufferSourceText="B";},
    (op:CanvasOpenPairedSourceCycleOperation)=>{op.inputAt=0;},
    (op:CanvasOpenPairedSourceCycleOperation)=>{op.frame.hostPid=43;},
    (op:CanvasOpenPairedSourceCycleOperation)=>{op.frame.identity.documentVersion=1;}
  ]){const operations=makeOperations();change(operations[3]!);assert(!valid(operations));}
});
