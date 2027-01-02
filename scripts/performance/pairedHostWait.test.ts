import assert from "node:assert/strict";
import { test } from "vitest";
import { waitForPairedHost } from "./pairedHostWait.cjs";
import { openingRunPlan, pairedOpeningHostTimeoutMs } from "./pairedOpeningPlan";

const clock=()=>{
  let time=0;
  return {now:()=>time,sleep:async(ms:number)=>{time+=ms;}};
};

test("legacy result observation waits beyond a single frame budget without replaying a native input",async()=>{
  const wholeHost=pairedOpeningHostTimeoutMs(openingRunPlan("measurement","source")[0]!);
  const virtual=clock();
  // An independently valid native cohort can finish after 60 seconds.
  assert.equal(await waitForPairedHost(()=>virtual.now()>=61_000?"complete":null,"whole Host",wholeHost,virtual),"complete");
  assert(virtual.now()>=61_000);
});

test("single frame and whole Host waits fail closed on their own original budget",async()=>{
  const single=clock();
  await assert.rejects(waitForPairedHost(()=>false,"single frame",60_000,single),/single frame/);
  assert.equal(single.now(),60_000);
  const whole=clock(),wholeHost=pairedOpeningHostTimeoutMs(openingRunPlan("measurement","source")[0]!);
  await assert.rejects(waitForPairedHost(()=>false,"whole Host",wholeHost,whole),/whole Host/);
  assert.equal(whole.now(),wholeHost);
  await assert.rejects(waitForPairedHost(()=>true,"invalid",0),/invalid paired Host wait budget/);
});


test("an observation arriving after its predeclared deadline is not accepted",async()=>{
  const virtual=clock();
  await assert.rejects(waitForPairedHost(async()=>{await virtual.sleep(61_000);return "late";},"single frame",60_000,virtual),/single frame/);
});
