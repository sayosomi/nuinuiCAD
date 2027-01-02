import assert from "node:assert/strict";
import {test} from "vitest";
import {pairedDragSourceReceipts,firstCurrentFormalDragFrame,pairedNativeDragInteractionReady,type DragHostSnapshot} from "./pairedNativeDragReceipt";
import type {BrowserPairedDragSnapshot} from "../../src/performance/pairedDragBrowserObserver";

const documentUri="file:///synthetic/root.ts";
function fixture(){
  const before:DragHostSnapshot={hostPid:4,documentUri,version:1,text:"A",dirty:false,physicalRootDocuments:[{documentUri,version:1,text:"A",dirty:false}],aliasChanges:[],changes:[],requests:[],undos:[]};
  const after:DragHostSnapshot={...before,version:2,text:"B",dirty:true,physicalRootDocuments:[{documentUri,version:2,text:"B",dirty:true}],changes:[{version:2,text:"B",sourceWrittenAt:102,changes:[{rangeOffset:0,rangeLength:1,text:"B"}]}],requests:[{side:"typescript",documentUri,version:1,operationId:7,requestReceivedAt:100}]};
  const reset:DragHostSnapshot={...after,version:3,text:"A",dirty:false,physicalRootDocuments:[{documentUri,version:3,text:"A",dirty:false}],changes:[...after.changes,{version:3,text:"A",reason:1,sourceWrittenAt:201,changes:[{rangeOffset:0,rangeLength:1,text:"A"}]}],undos:[{beforeVersion:2,requestReceivedAt:200,commandReturnedAt:202}]};
  const browser:BrowserPairedDragSnapshot={gesture:"g",admission:{ordinary:true,pointerId:1,producer:"7",targetPath:"Motion.A"},pointers:[{sequence:0,at:500,gesture:"g",pointerId:1,type:"pointerdown",buttons:1,client:{x:0,y:0},trusted:true,sourceVersion:1},{sequence:1,at:510,gesture:"g",pointerId:1,type:"pointerup",buttons:0,client:{x:1,y:1},trusted:true,sourceVersion:1}],releases:[{producer:"7",operationId:7,sourceVersion:1,at:511}],lifecycle:[],cancellations:[],worker:[],interactions:[],pointerPlans:[],pointerRetirements:[],source:[{version:2,text:"B",receivedAt:520},{version:2,text:"B",receivedAt:525},{version:3,text:"A",receivedAt:650}],inputs:[],paints:[],unboundFormalPaints:[],discardedPaints:0,unmatchedPaints:0};
  return {before,after,reset,browser};
}
const hash=(value:string)=>`hash:${value}`;
test("joins only actual native operation and exact same-document write/reset receipts, retaining independent clocks",()=>{
  const {before,after,reset,browser}=fixture();const result=pairedDragSourceReceipts("typescript",before,after,reset,browser,hash);
  assert.equal(result.source.host.requestReceivedAt,100);assert.equal(result.source.host.sourceWrittenAt,102);assert.equal(result.source.webviewReceivedAt,520);assert.equal(result.reset.webviewReceivedAt,650);assert.equal(result.writesBeforeRelease,0);
  const premature={...after,changes:[{...after.changes[0]!,sourceWrittenAt:99}]};const prematureReset={...reset,changes:[...premature.changes,reset.changes[1]!]};
  assert.equal(pairedDragSourceReceipts("typescript",before,premature,prematureReset,browser,hash).writesBeforeRelease,1);
});
test("refuses a foreign operation, extra write, non-native reset or contradictory source notification",()=>{
  const {before,after,reset,browser}=fixture();
  for(const [a,r,b] of [
    [{...after,requests:[{...after.requests[0]!,operationId:8}]},reset,browser],
    [after,{...reset,changes:[...reset.changes,{...reset.changes[1]!}]},browser],
    [after,{...reset,physicalRootDocuments:[...reset.physicalRootDocuments,{...reset.physicalRootDocuments[0]!,documentUri:"file:///alias/root.ts"}]},browser],
    [after,{...reset,aliasChanges:[{documentUri:"file:///alias/root.ts",version:3,text:"A",sourceWrittenAt:201}]},browser],
    [after,{...reset,changes:[reset.changes[0]!,{...reset.changes[1]!,reason:undefined}]},browser],
    [after,reset,{...browser,source:[...browser.source,{version:2,text:"wrong",receivedAt:550}]}],
    [after,reset,{...browser,releases:[{...browser.releases[0]!,at:509}]}]
  ] as const)assert.throws(()=>pairedDragSourceReceipts("typescript",before,a,r,b,hash));
});

test("first actual accepted current frame, not latest duplicate, is the response and every repaint is oracle checked",()=>{
  const {browser}=fixture(),surface={cssWidthPx:10,cssHeightPx:10,backingWidthPx:10,backingHeightPx:10,devicePixelRatio:1};
  const rows=[{path:"Motion.A",kind:"point" as const,coordinates:[1,2]}];
  const frame={paintId:"p1",at:530,gesture:browser.gesture,inputSequence:1,kind:"formal" as const,sourceVersion:2,geometry:{rows,transportRows:1,derivedRows:0},surface,current:true as const,producer:"7"};
  const later={...frame,paintId:"p2",at:550};
  const observed={...browser,paints:[frame,later]};assert.equal(firstCurrentFormalDragFrame(observed,2,rows,surface).paintId,"p1");
  assert.throws(()=>firstCurrentFormalDragFrame({...observed,paints:[frame,{...later,geometry:{...frame.geometry,rows:[{...rows[0]!,coordinates:[3,4]}]}}]},2,rows,surface));
});

test("native activation requires exact current Host and delivered renderer epoch, not DOM focus alone",()=>{
  const {before}=fixture(),scope={session:'webview',generation:3,revision:1,fingerprint:'accepted'},host={documentUri,documentVersion:1,generation:3,numericEpoch:7,focused:true,visible:true,active:true,numericActive:true,ordinaryCurrent:true,pendingNativeEdit:false,scope},browser={generation:3,epoch:7,enabled:true,active:true,awaitingOwner:false,scope,at:123};
  assert(pairedNativeDragInteractionReady(host,browser,before));assert(!pairedNativeDragInteractionReady(host,{...browser,epoch:6},before));assert(!pairedNativeDragInteractionReady({...host,active:false},browser,before));assert(!pairedNativeDragInteractionReady({...host,documentVersion:2},browser,before));assert(!pairedNativeDragInteractionReady({...host,ordinaryCurrent:false},browser,before));assert(!pairedNativeDragInteractionReady({...host,pendingNativeEdit:true},browser,before));assert(!pairedNativeDragInteractionReady(host,{...browser,enabled:false},before));assert(!pairedNativeDragInteractionReady(undefined,browser,before));
  assert(!pairedNativeDragInteractionReady(host,{...browser,active:false},before));assert(!pairedNativeDragInteractionReady(host,{...browser,awaitingOwner:true},before));assert(!pairedNativeDragInteractionReady(host,{...browser,generation:2},before));assert(!pairedNativeDragInteractionReady(host,{...browser,scope:undefined},before));assert(!pairedNativeDragInteractionReady(host,{...browser,scope:{...scope,session:'other'}},before));assert(!pairedNativeDragInteractionReady(host,{...browser,scope:{...scope,fingerprint:'other'}},before));assert(!pairedNativeDragInteractionReady({...host,scope:{...scope,revision:2}},browser,before));
});
