import assert from "node:assert/strict";
import { test } from "vitest";
import { createHash } from "node:crypto";
import type { CanvasOpenPairedSample, CanvasOpenPairedSourceCycleOperation } from "./canvasOpenCapture";
import { isPairedNativeSourceCycleConfig, pairedNativeSourceCycleSlots, validLegacySourceCycleResults } from "./pairedNativeSourceCycles";

const config={warmups:1,measured:2,oraclePath:"fixture-oracle",oracleSha256:"a".repeat(64)};
const hash=(s:string)=>createHash("sha256").update(s).digest("hex");
const sample=(openId:string,documentVersion:number,phase:CanvasOpenPairedSample["phase"],sampleIndex:number):CanvasOpenPairedSample=>({
  mode:"warm",sampleIndex,hostElapsedMs:4,hostPid:42,openId,phase,
  identity:{documentVersion,sourceRevision:documentVersion,graphRevision:documentVersion,rustEvaluationRequestId:documentVersion},
  fixtureId:"paired-test",fixtureHash:hash("fixture"),runtimeElementCount:1024,computedGeometryCount:1024,drawablePrimitiveCount:1024,
  webviewElapsedMs:2,webviewUserAgent:"test-webview",
  renderSurface:{cssWidthPx:423,cssHeightPx:677,backingWidthPx:423,backingHeightPx:677,devicePixelRatio:1},
  hostPhases:{panelOpenToWebviewReadyMs:null,panelOpenToAuthoritativeDocumentMs:null,rustRequestServiceMs:null},
  phaseEvidence:{host:{clockOrigin:"extension-host",events:[]},webview:{clockOrigin:"webview",events:[]},durationsMs:{},completeness:{}},
  pairedGeometry:{rows:Array.from({length:1024},(_,index)=>({path:`point-${index}`,kind:"point",coordinates:[index,0]})),transportRows:1024,derivedRows:0}
});
const initial=sample("original-panel",1,"prime",0);
const makeOperations=():CanvasOpenPairedSourceCycleOperation[]=>pairedNativeSourceCycleSlots(config).map((slot,i)=>({
  ...slot,panelOpenId:initial.openId,operationId:`op-${i}`,beforeVersion:1+i,afterVersion:2+i,sourceWrites:1,
  inputAt:i*100,sourceCommitAt:i*100+1,firstResponseAt:i*100+2,firstResponseCurrent:true,firstResponseProjected:false,frameAcceptedAt:i*100+4,editorResultAt:i*100+3,
  bufferSourceText:slot.direction==="edit"?"B":"A",frame:sample(`op-${i}`,2+i,slot.phase,slot.index)
}));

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
