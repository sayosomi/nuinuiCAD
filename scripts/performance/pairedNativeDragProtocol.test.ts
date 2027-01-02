import assert from "node:assert/strict";
import { test } from "vitest";
import { analyzeNativeDrag, PAIRED_NATIVE_DRAG_PLAN, pairedNativeDragSchedule, verifyCancelledNativeDrag, type NativeDragRaw, type NativeDragOracle, type DragFrame } from "./pairedNativeDragProtocol";
import { expectedPairedDragSource, PAIRED_DRAG_DELTA, PAIRED_DRAG_TARGET, pairedDragMotionOracle, preparePairedDragFixture, verifyPairedDragReleaseSource } from "./preparePairedDragFixture";

const fixture=preparePairedDragFixture(),side="typescript" as const,gesture="native-pointer-1",before=fixture.typescriptFiles[0][1];
const initialHash=fixture.sourceSha256.typescript,final=expectedPairedDragSource(side,before,"cartesian",{x:PAIRED_DRAG_TARGET.x+PAIRED_DRAG_DELTA.x,y:PAIRED_DRAG_TARGET.y+PAIRED_DRAG_DELTA.y});
const finalHash=verifyPairedDragReleaseSource(side,"cartesian",PAIRED_DRAG_DELTA,before,final)!;
const oracle:NativeDragOracle={scenario:"cartesian",initialSourceSha256:initialHash,geometryAt:delta=>fixture.geometryAt("cartesian",delta),verifyReleaseSource:(delta,a,b)=>verifyPairedDragReleaseSource(side,"cartesian",delta,a,b)};
const surface={cssWidthPx:423,cssHeightPx:677,backingWidthPx:423,backingHeightPx:677,devicePixelRatio:1};
const deltaAt=(sequence:number)=>({x:PAIRED_DRAG_DELTA.x*sequence/60,y:PAIRED_DRAG_DELTA.y*sequence/60});
const pointAt=(sequence:number)=>({x:100+deltaAt(sequence).x,y:100-deltaAt(sequence).y});
const pointer=(sequence:number,at:number,buttons:number)=>({sequence,at,buttons,pointerId:1,gesture,trusted:true,client:pointAt(Math.min(60,sequence)),sourceVersion:10});
const frame=(sequence:number,at:number,kind:DragFrame["kind"]="preview",sourceVersion=10):DragFrame=>({gesture,inputSequence:sequence,paintId:`paint-${sequence}-${at}`,at,kind,sourceVersion,geometry:oracle.geometryAt(deltaAt(sequence)),surface,current:true});
const rawFixture=():NativeDragRaw=>({clock:"webview",gesture,targetPath:"Motion.A",ordinary:true,admitted:true,zoom:1,surface,snapOff:true,writesBeforeRelease:0,
  down:pointer(0,100,1),moves:Array.from({length:60},(_,i)=>pointer(i+1,100+(i+1)*50,1)),up:pointer(61,4100,0),
  driverPageOrigin:{x:25,y:40},driver:{clock:"driver",transport:"sequential-playwright-mouse",terminal:"native-release",downReturnedAt:10000,plannedStartAt:10000,dispatches:Array.from({length:60},(_,i)=>({sequence:i+1,plannedAt:10000+(i+1)*50,sentAt:10000+(i+1)*50,transportReturnedAt:10001+(i+1)*50,client:{x:pointAt(i+1).x+25,y:pointAt(i+1).y+40}})),upSentAt:14001,upReturnedAt:14002},
  frames:[frame(1,170,"projected"),frame(20,1120),frame(40,2120),frame(60,3120)],unboundFormalFrames:[],postReleaseFrames:[],
  source:{gesture,operation:"native-release",beforeVersion:10,afterVersion:11,writes:1,beforeRootText:before,afterRootText:final,beforeSourceSha256:initialHash,afterSourceSha256:finalHash,webviewReceivedAt:4130,host:{clock:"extension-host",requestReceivedAt:50000,sourceWrittenAt:50007}},
  finalFrame:frame(60,4150,"formal",11),
  reset:{gesture,operation:"native-undo",beforeVersion:11,afterVersion:12,writes:1,beforeRootText:final,afterRootText:before,beforeSourceSha256:finalHash,afterSourceSha256:initialHash,webviewReceivedAt:4200,host:{clock:"extension-host",requestReceivedAt:50100,sourceWrittenAt:50105}},
  resetFrame:frame(0,4220,"formal",12)});

test("actual frame correlation counts independent full dependent advances, separate local clocks and exact native Undo",()=>{
  const raw=rawFixture(),r=analyzeNativeDrag(raw,oracle);assert.equal(r.valid,true,JSON.stringify(r.problems));assert.equal(r.advances,4);
  assert.equal(r.firstAdvanceMs,20);assert.equal(r.lastMoveToMatchingFrameMs,20);assert.equal(r.longestNoAdvanceGapMs,1000);
  assert.equal(r.releaseToSourceNotificationMs,30);assert.equal(r.sourceRequestToNativeWriteMs,7);assert.equal(r.releaseToFinalFrameMs,50);
  assert.equal(r.deliveredMoves,60);assert.equal(r.driverSentMoves,60);assert.equal(r.deliveredSpanMs,2950);assert.equal(r.offeredSpanMs,2950);assert.equal(r.inStreamAdvances,3);assert.equal(r.holdAdvances,1);assert.equal(r.lastMatchPhase,"hold");assert.equal(r.dispatchLags.sendToAckMs.length,60);
});

test("zero complete dependent advancements is explicit missing timing and full stream gap, not a frame success",()=>{
  const raw=rawFixture(),base=oracle.geometryAt({x:0,y:0});
  raw.frames=[frame(10,620),frame(60,3120)].map(f=>({...f,geometry:base.map(row=>row.path==="Motion.A"?f.geometry.find(g=>g.path===row.path)!:row)}));
  const r=analyzeNativeDrag(raw,oracle);assert.equal(r.valid,true,JSON.stringify(r.problems));assert.equal(r.advances,0);assert.equal(r.partialFrames,2);
  assert.equal(r.firstAdvanceMs,null);assert.equal(r.lastMoveToMatchingFrameMs,null);assert.equal(r.longestNoAdvanceGapMs,2950);assert.equal(r.releaseToFinalFrameMs,50);
});

test("duplicates and coalesced delivered events are accounted without manufacturing additional frames",()=>{
  const raw=rawFixture();raw.moves=raw.moves.filter(m=>m.sequence%2===0).map((m,i)=>({...m,sequence:i+1}));raw.up={...raw.up,sequence:31};
  raw.frames=[{...frame(20,1120),inputSequence:10},{...frame(20,1125),inputSequence:10},{...frame(60,3120),inputSequence:30}];raw.finalFrame={...raw.finalFrame,inputSequence:30};
  const r=analyzeNativeDrag(raw,oracle);assert.equal(r.valid,true,JSON.stringify(r.problems));assert.equal(r.deliveredMoves,30);assert.equal(r.driverSentMoves,60);assert.equal(r.advances,2);assert.equal(r.duplicateFrames,1);
});

test("actual physical up endpoint must agree with the planned and delivered end within existing pointer tolerance",()=>{
  const raw=rawFixture();
  raw.up={...raw.up,client:{x:raw.up.client.x+0.5,y:raw.up.client.y}};
  assert(analyzeNativeDrag(raw,oracle).valid,"subpixel up need not exactly equal the last delivered move");
  raw.up={...raw.up,client:{x:raw.up.client.x+2,y:raw.up.client.y}};
  assert(analyzeNativeDrag(raw,oracle).problems.includes("release-endpoint"),"unchanged correct Source and final frame cannot admit wrong physical up");
  const altered=rawFixture();
  altered.up={...altered.up,client:altered.down.client};
  assert(analyzeNativeDrag(altered,oracle).problems.includes("release-endpoint"));
});

test("reject wrong/ambiguous target, synthetic/other gesture, private route, missing planned input, altered background, stale frame, pre-release write and unverified reset",()=>{
  const changes:((r:NativeDragRaw)=>void)[]=[
    r=>{r.targetPath="Motion.B"},r=>{r.admitted=false},r=>{r.ordinary=false},r=>{r.down.trusted=false},r=>{r.writesBeforeRelease=1},
    r=>{r.driver={...r.driver,dispatches:r.driver.dispatches.slice(0,-1)}},r=>{r.driver={...r.driver,upSentAt:13002}},
    r=>{r.moves=r.moves.slice(0,-1);r.up.sequence=60},r=>{r.frames=[{...r.frames[0]!,gesture:"other"}]},
    r=>{const f=r.frames[0]!;r.frames=[{...f,geometry:f.geometry.map(g=>g.path==="Panel000.Start"?{...g,coordinates:[99,99]}:g)}]},
    r=>{r.frames=[frame(40,2120),frame(20,2130)]},r=>{r.finalFrame.current=false},r=>{r.finalFrame.at=4120},
    r=>{r.source.writes=2},r=>{r.source.afterRootText+="\n// unexpected"},r=>{r.reset.operation="native-release"},r=>{r.reset.afterRootText=final},r=>{r.resetFrame.geometry=r.finalFrame.geometry}
  ];
  for(const change of changes){const raw=rawFixture();change(raw);assert(!analyzeNativeDrag(raw,oracle).valid,change.toString());}
});

test("paired drag plan and fixture preserve imported Panels and independent curve/dependency oracle, including fixed-angle alternative",()=>{
  assert.deepEqual(PAIRED_NATIVE_DRAG_PLAN,{moves:60,intervalMs:50,settleMs:1000,warmups:3,measured:21});
  assert.equal(fixture.background.length,1024);assert.equal(fixture.initial.length,1031);
  assert(fixture.legacyFiles[0][1].includes("startAngle: 25+0"));assert(fixture.typescriptFiles[0][1].includes("startAngle: 25+0"));
  const zero=pairedDragMotionOracle("cartesian",{x:0,y:0}),move=pairedDragMotionOracle("cartesian",PAIRED_DRAG_DELTA);
  for(const [i,row] of zero.entries())assert(row.coordinates.every((v,j)=>Math.abs(move[i]!.coordinates[j]!-v-(j%2?PAIRED_DRAG_DELTA.y:PAIRED_DRAG_DELTA.x))<1e-7));
  const locked=pairedDragMotionOracle("locked-start-bezier",PAIRED_DRAG_DELTA),get=(rows:typeof zero,path:string)=>rows.find(r=>r.path===path)!.coordinates;
  assert.deepEqual(get(locked,"Motion.A"),get(zero,"Motion.A"));assert.deepEqual(get(locked,"Motion.B"),get(zero,"Motion.B"));
  assert.deepEqual(get(locked,"Motion.Curve").slice(4),get(zero,"Motion.Curve").slice(4));assert.notDeepEqual(get(locked,"Motion.Follower"),get(zero,"Motion.Follower"));
  for(const engine of ["legacy","typescript"] as const){const text=engine==="legacy"?fixture.legacyFiles[0][1]:fixture.typescriptFiles[0][1];
    const next=expectedPairedDragSource(engine,text,"cartesian",{x:PAIRED_DRAG_TARGET.x+PAIRED_DRAG_DELTA.x,y:PAIRED_DRAG_TARGET.y+PAIRED_DRAG_DELTA.y});assert(verifyPairedDragReleaseSource(engine,"cartesian",PAIRED_DRAG_DELTA,text,next));
    assert(!verifyPairedDragReleaseSource(engine,"cartesian",PAIRED_DRAG_DELTA,text,next.replace("Panel000","Other")));
    assert(!verifyPairedDragReleaseSource(engine,"cartesian",PAIRED_DRAG_DELTA,text,text));
    const len=24+PAIRED_DRAG_DELTA.x*Math.cos(25*Math.PI/180)+PAIRED_DRAG_DELTA.y*Math.sin(25*Math.PI/180),lockedSource=expectedPairedDragSource(engine,text,"locked-start-bezier",len);
    assert(verifyPairedDragReleaseSource(engine,"locked-start-bezier",PAIRED_DRAG_DELTA,text,lockedSource));assert(!verifyPairedDragReleaseSource(engine,"locked-start-bezier",PAIRED_DRAG_DELTA,text,lockedSource.replace("25+0","25")));
  }
});

test("predeclared smoke/measurement order is alternating paired AB/BA with exact distinct warmups and measured trials",()=>{
  for(const purpose of ["smoke","measurement"] as const){
    const plan=pairedNativeDragSchedule(purpose),warmups=purpose==="smoke"?1:3,measured=purpose==="smoke"?2:21;
    assert.equal(plan.length,2*(warmups+measured));assert.equal(new Set(plan.map(s=>JSON.stringify(s))).size,plan.length);
    for(let i=0;i<plan.length;i+=2){assert.deepEqual(plan.slice(i,i+2).map(s=>s.side),i%4===0?["legacy","typescript"]:["typescript","legacy"]);assert.equal(plan[i]!.phase,plan[i+1]!.phase);assert.equal(plan[i]!.index,plan[i+1]!.index);}
  }
});

test("cancel and delayed-response negative require zero native writes and original current geometry; late projected geometry is refused",()=>{
  const base=frame(0,250,"formal",10),{inputSequence,...unbound}=base;assert.equal(inputSequence,0);
  const restored={...unbound,kind:"formal" as const};
  const input=rawFixture();const good={clock:"webview" as const,gesture,ordinary:true,admitted:true,trustedEscape:true,cancelAt:4050,beforeVersion:10,afterVersion:10,beforeSourceSha256:initialHash,afterSourceSha256:initialHash,
    sourceWrites:0,targetPath:"Motion.A",snapOff:true,zoom:input.zoom,down:input.down,moves:input.moves,up:input.up,driverPageOrigin:input.driverPageOrigin,driver:{...input.driver,terminal:"native-cancel" as const,escapeSentAt:14001,escapeReturnedAt:14002,upSentAt:14003,upReturnedAt:14004},restoredFrame:{...restored,at:4060},laterFrames:[{...restored,paintId:"after-cancel",at:4300}],surface};
  assert(verifyCancelledNativeDrag(good,oracle));assert(!verifyCancelledNativeDrag({...good,up:{...good.up,client:good.down.client}},oracle));assert(!verifyCancelledNativeDrag({...good,sourceWrites:1},oracle));assert(!verifyCancelledNativeDrag({...good,afterVersion:11},oracle));
  assert(!verifyCancelledNativeDrag({...good,laterFrames:[frame(20,350,"preview",10)]},oracle));
  assert(!verifyCancelledNativeDrag({...good,restoredFrame:{...good.restoredFrame,geometry:oracle.geometryAt(deltaAt(20))}},oracle));
});

// At the predeclared native Reset View transform, both sides must see the
// entire pointer path, with no imported background element near the target.
test("gesture start and endpoint lie inside the fixed actual viewport outside the imported background",()=>{
  const ys=fixture.background.flatMap(row=>row.coordinates.filter((_,index)=>index%2===1));
  const backgroundBottom=Math.min(...ys);
  for(const p of [PAIRED_DRAG_TARGET,{x:PAIRED_DRAG_TARGET.x+PAIRED_DRAG_DELTA.x,y:PAIRED_DRAG_TARGET.y+PAIRED_DRAG_DELTA.y}]){
    assert(p.y<backgroundBottom-24);
    const pixel={x:surface.cssWidthPx/2+p.x,y:surface.cssHeightPx/2-p.y};
    assert(pixel.x>24&&pixel.x<surface.cssWidthPx-24&&pixel.y>24&&pixel.y<surface.cssHeightPx-24);
  }
});

test("unbound stationary formal paints are not motion advances and cannot hide a visible regression",()=>{
  const raw=rawFixture();const {inputSequence,...before}=frame(0,130,"formal");assert.equal(inputSequence,0);
  raw.unboundFormalFrames=[{...before,kind:"formal"}];const valid=analyzeNativeDrag(raw,oracle);assert(valid.valid);assert.equal(valid.advances,4);
  raw.unboundFormalFrames=[{...before,paintId:"late-stationary",at:1130,kind:"formal"}];assert(analyzeNativeDrag(raw,oracle).problems.includes("reversed-visible-target"));
});

test("late final-motion preview may prove last matching timing, but stale repaint after current release is refused",()=>{
  const raw=rawFixture();raw.frames=raw.frames.slice(0,-1);raw.postReleaseFrames=[frame(60,4110)];
  const result=analyzeNativeDrag(raw,oracle);assert(result.valid,JSON.stringify(result.problems));assert.equal(result.lastMoveToMatchingFrameMs,1010);assert.equal(result.lastMatchPhase,"post-release-preview");
  raw.postReleaseFrames=[frame(60,4140,"projected",11)];assert(analyzeNativeDrag(raw,oracle).valid,"exact released target projection before formal is distinct from stale paint");
  raw.postReleaseFrames=[frame(40,4140,"projected",11)];assert(analyzeNativeDrag(raw,oracle).problems.includes("stale-post-release-frame"));
  raw.postReleaseFrames=[frame(60,4160)];assert(analyzeNativeDrag(raw,oracle).problems.includes("stale-post-release-frame"));
});
