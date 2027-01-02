import assert from "node:assert/strict";
import { test } from "vitest";
import { streamNativeDragPointer, type PointerStreamAbortReceipt } from "./pairedNativePointerStream";

test("native movement uses exactly 60 single pointer transports at absolute cadence; delayed transport never skips or retries",async()=>{
  let time=0,moved=0,downs=0,ups=0,cancelled=0;
  const receipt=await streamNativeDragPointer({
    move:async(_x,_y,options)=>{moved++;if(moved>1)assert.equal(options?.steps,1);if(moved===11)time+=180;else time+=2;},
    down:async()=>{downs++},up:async()=>{ups++}
  },{x:100,y:100},{x:160,y:160},{clock:{now:()=>time,wait:async ms=>{time+=ms}},cancelBeforeRelease:async()=>{cancelled++}});
  assert.equal(downs,1);assert.equal(ups,1);assert.equal(cancelled,0);assert.equal(receipt.dispatches.length,60);
  assert.deepEqual(receipt.dispatches.map(r=>r.sequence),Array.from({length:60},(_,i)=>i+1));
  assert.deepEqual(receipt.dispatches.map(r=>r.plannedAt-receipt.plannedStartAt),Array.from({length:60},(_,i)=>(i+1)*50));
  assert(receipt.dispatches[10]!.sentAt>receipt.dispatches[10]!.plannedAt);assert.ok(receipt.upSentAt-receipt.dispatches.at(-1)!.transportReturnedAt>=1000);assert.deepEqual(receipt.dispatches.at(-1)!.client,{x:160,y:160});
});

test("native transport failure releases pointer once and never replaces later planned moves",async()=>{
  let time=0,moves=0,ups=0,cancelled=false;const observed:number[]=[];let abort:PointerStreamAbortReceipt|undefined;
  await assert.rejects(streamNativeDragPointer({move:async()=>{if(++moves===5)throw Error("real transport refused");},down:async()=>{},up:async()=>{ups++}},
    {x:0,y:0},{x:20,y:20},{clock:{now:()=>time,wait:async ms=>{time+=ms}},cancelBeforeRelease:async()=>{cancelled=true},onDispatch:r=>observed.push(r.sequence),onAbort:r=>{abort=r}}),/real transport refused/);
  assert.equal(moves,5);assert.equal(ups,1);assert.equal(cancelled,true);assert.deepEqual(observed,[1,2,3]);assert.equal(abort?.attemptedSequence,4);assert.equal(abort?.completedDispatches.length,3);assert.equal(abort?.cleanup,"cancelled-and-lifted");
});


test("a release transport refusal is not replayed or converted into another native commit",async()=>{
  let time=0,ups=0,cancels=0;
  await assert.rejects(streamNativeDragPointer({move:async()=>{},down:async()=>{},up:async()=>{ups++;throw Error("release uncertain")}},
    {x:0,y:0},{x:20,y:20},{clock:{now:()=>time,wait:async ms=>{time+=ms}},cancelBeforeRelease:async()=>{cancels++}}),/release uncertain/);
  assert.equal(ups,1);assert.equal(cancels,0);
});

test("predeclared cancel control sends native Escape exactly once before the actual pointer lift",async()=>{
  let time=0;const terminal:string[]=[];
  const receipt=await streamNativeDragPointer({move:async()=>{},down:async()=>{},up:async()=>{terminal.push("up");time++}},{x:0,y:0},{x:20,y:20},{terminal:"native-cancel",clock:{now:()=>time,wait:async ms=>{time+=ms}},cancelBeforeRelease:async()=>{terminal.push("Escape");time++}});
  assert.deepEqual(terminal,["Escape","up"]);assert.equal(receipt.terminal,"native-cancel");assert.equal(receipt.dispatches.length,60);assert(receipt.escapeSentAt!==undefined&&receipt.escapeReturnedAt!==undefined&&receipt.escapeReturnedAt<=receipt.upSentAt);
});
