import assert from "node:assert/strict";
import { test } from "vitest";
import { assertOpeningRows, assertProtectedMeasurementHead, executeOpeningPlan, type OpeningHostJournal, openingHostSlots, openingPanelSlot, openingRunPlan, pairedOpeningHostTimeoutMs } from "./pairedOpeningPlan";

test("predeclares five independent cold AB/BA pairs, then two persistent opposite-order warm cohorts",()=>{
  const runs=openingRunPlan("measurement"),cold=runs.slice(0,10),warm=runs.slice(10);
  assert.equal(runs.length,12);assert.equal(new Set(runs.map(r=>r.id)).size,12);
  assert.deepEqual(cold.map(r=>[r.side,r.index]),[["legacy",0],["typescript",0],["typescript",1],["legacy",1],["legacy",2],["typescript",2],["typescript",3],["legacy",3],["legacy",4],["typescript",4]]);
  assert(cold.every(r=>r.mode==="cold"&&r.warmups===0&&r.measured===1&&!r.nativeSourceEdit));
  assert.deepEqual(warm.map(r=>r.side),["typescript","legacy"]);
  assert(warm.every(r=>r.mode==="warm"&&r.warmups===3&&r.measured===21&&!r.nativeSourceEdit));
  const slots=runs.flatMap(openingHostSlots);assert.equal(slots.length,60);
  assert.equal(new Set(slots.map(s=>JSON.stringify(s))).size,60);
  for(const side of ["legacy","typescript"]){
    assert.equal(slots.filter(s=>s.side===side&&s.caseId==="cold-first-panel").length,5);
    assert.equal(slots.filter(s=>s.side===side&&s.caseId==="warm-first-panel").length,1);
    assert.equal(slots.filter(s=>s.side===side&&s.caseId==="warm-reopen"&&s.phase==="warmup").length,3);
    assert.equal(slots.filter(s=>s.side===side&&s.caseId==="warm-reopen"&&s.phase==="measured").length,21);
  }
  assert(!slots.some(s=>s.caseId==="native-source-edit"));
});

test("local raw index never impersonates a different cold slot, and warm attempts are exact ordered rows",()=>{
  const runs=openingRunPlan("measurement"),cold=runs[8]!,warm=runs[10]!;
  assert.deepEqual(openingPanelSlot(cold,"measured",0),{side:"legacy",caseId:"cold-first-panel",phase:"measured",index:4});
  assert.throws(()=>openingPanelSlot(cold,"measured",4));assert.throws(()=>openingPanelSlot(cold,"prime",-1));
  const rows=[{phase:"prime" as const,index:-1},...Array.from({length:3},(_,index)=>({phase:"warmup" as const,index})),...Array.from({length:21},(_,index)=>({phase:"measured" as const,index}))];
  assertOpeningRows(warm,rows,0);
  assert.throws(()=>assertOpeningRows(warm,rows.slice(1),0));
  assert.throws(()=>assertOpeningRows(warm,[...rows.slice(0,-1),rows[rows.length-2]!],0));
  assert.throws(()=>assertOpeningRows(warm,[rows[1]!,rows[0]!,...rows.slice(2)],0));
  assert.throws(()=>assertOpeningRows(warm,rows,1));
  assert.throws(()=>openingPanelSlot(warm,"measured",21));
});

test("smoke retains exact existing one-edit per warm Host and never expands to measurement slots",()=>{
  const runs=openingRunPlan("smoke");
  assert.deepEqual(runs.map(r=>[r.side,r.mode]),[["legacy","cold"],["legacy","warm"],["typescript","cold"],["typescript","warm"]]);
  assert.equal(runs.flatMap(openingHostSlots).length,10);
  const warm=runs[1]!,rows=[{phase:"prime" as const,index:-1},{phase:"warmup" as const,index:0},{phase:"measured" as const,index:0}];
  assertOpeningRows(warm,rows,1);assert.throws(()=>assertOpeningRows(warm,rows,0));
});

test("measurement rejects local candidate, stale revision, missing and malformed protected revision",()=>{
  const main="a".repeat(40);assertProtectedMeasurementHead(main,main);
  assert.throws(()=>assertProtectedMeasurementHead("b".repeat(40),main));
  assert.throws(()=>assertProtectedMeasurementHead(main,""));
  assert.throws(()=>assertProtectedMeasurementHead("HEAD","HEAD"));
});


test("failed Host never retries, replaces or silently omits planned slots; raw journal retains actual prefix",async()=>{
  const plan=openingRunPlan("measurement"),attempted:string[]=[],snapshots:OpeningHostJournal[][]=[];
  await assert.rejects(executeOpeningPlan(plan,async run=>{
    attempted.push(run.id);if(attempted.length===3)throw Error("native Host timeout");
  },journal=>snapshots.push(structuredClone(journal) as OpeningHostJournal[])),/native Host timeout/);
  assert.deepEqual(attempted,plan.slice(0,3).map(r=>r.id));
  const before=snapshots[0]!,after=snapshots.at(-1)!;
  assert(before.every(e=>e.status==="unattempted"));
  assert.deepEqual(after.map(e=>e.run),plan);
  assert.deepEqual(after.slice(0,3).map(e=>e.status),["complete","complete","failed"]);
  assert.match(after[2]!.error!,/timeout/);assert(after.slice(3).every(e=>e.status==="unattempted"));
});

test("native Source cohorts predeclare forward/reset pairs after two setup opens; no cold or reopen between cycles",()=>{
  for(const purpose of ["smoke","measurement"] as const){
    const runs=openingRunPlan(purpose,"source"),warmups=purpose==="smoke"?1:3,measured=purpose==="smoke"?2:21;
    assert.deepEqual(runs.map(r=>r.side),["legacy","typescript"]);
    for(const run of runs){
      assert.equal(run.mode,"warm");assert.equal(run.warmups,0);assert.equal(run.measured,1);
      assert.deepEqual(run.sourceCycles,{warmups,measured});
      const slots=openingHostSlots(run);assert.equal(slots.length,2+2*(warmups+measured));
      assert.deepEqual(slots.slice(0,2).map(s=>s.caseId),["warm-first-panel","warm-reopen"]);
      for(let i=2;i<slots.length;i+=2){assert.equal(slots[i]!.caseId,"native-source-edit");assert.deepEqual(slots[i+1],{...slots[i]!,caseId:"native-source-reset"});}
      const rows=[{phase:"prime" as const,index:-1},{phase:"measured" as const,index:0}];
      assertOpeningRows(run,rows,2*(warmups+measured));assert.throws(()=>assertOpeningRows(run,rows,2*(warmups+measured)-1));
    }
  }
});


test("paired Source full plan uses the same whole-Host deadline as the driver; per-frame budget stays fixed",()=>{
  for(const host of openingRunPlan("measurement","source")){
    assert.equal(pairedOpeningHostTimeoutMs(host),120_000+48*60_000);
  }
  for(const host of openingRunPlan("smoke","source")){
    assert.equal(pairedOpeningHostTimeoutMs(host),120_000+6*60_000);
  }
  assert(openingRunPlan("smoke").every(host=>pairedOpeningHostTimeoutMs(host)===120_000));
});
