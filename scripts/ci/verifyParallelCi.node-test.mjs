import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { compareParityExecutableEvidence, compareVitestPhase, verifyParityExecutions, compareCargoObservations, compareReceipts, compareVitest, nextestSkipEvidence, selectLanes, verifyLifecycleLog } from "./verifyParallelCi.mjs";

const ci = readFileSync(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8");
const getJob = (id) => {
  const all = ci.split("\n");
  const start = all.indexOf("  " + id + ":");
  assert.ok(start > 0, "missing real workflow job " + id);
  const end = all.findIndex((x, i) => i > start && /^  [a-z_]+:$/.test(x));
  return all.slice(start, end < 0 ? all.length : end).join("\n");
};
const condition = s => {
  const expr = s.match(/if: \$\{\{ (.*?) \}\}/)?.[1];
  assert.ok(expr, "missing actual workflow condition");
  return expr;
};
const plainFlagNames = ["node","full_node","vscode","rust","parity","workflow","unknown"];
const flagsFrom = mask => Object.fromEntries(plainFlagNames.map((k, i) => [k, String(Boolean(mask & (1 << i)))]));
const context = (flags,q={}) => ({
  "github.event_name": "pull_request",
  "github.event.pull_request.draft": true,
  "github.event.pull_request.head.repo.full_name": "a/b",
  "github.repository": "a/b",
  "github.event.pull_request.head.ref": "dot/issue-2253-independent-ci-lanes",
  "needs.classification.result": "success",
  ...Object.fromEntries(Object.entries(flags).map(([k,v])=>["needs.classification.outputs."+k,v])),
  ...q
});
const value = (token, vars) => {
  if (/^'[^']*'$/.test(token)) return token.slice(1,-1);
  if (token === "true" || token === "false") return token === "true";
  assert.ok(Object.hasOwn(vars,token), "unknown workflow variable " + token);
  return vars[token];
};
// The candidate route is deliberately a conjunction. Refuse any unsupported
// construct rather than testing a separate implementation of its condition.
const actual = (expr, vars) => expr.split(/\s*&&\s*/).map(s => {
  const m=/^(\S+)\s*(==|!=)\s*(\S+)$/.exec(s);
  assert.ok(m, "unsupported actual workflow condition " + s);
  const left=value(m[1],vars),right=value(m[3],vars);
  return m[2]==="==" ? left===right : left!==right;
}).every(Boolean);

test("the actual four candidate conditions and DSL step match all 128 valid flag sets", () => {
  const ids = ["rust","full","lifecycle","parity"];
  for(let n=0;n<128;n++){
    const flags=flagsFrom(n),v=context(flags),expected=selectLanes("success",flags);
    for(const id of ids){
      const job=getJob("proof_"+id);
      assert.match(job,/^    needs: classification$/m);
      assert.doesNotMatch(job.split("\n    steps:")[0], /\brunner\./);
      assert.equal(actual(condition(job),v),expected[id],id + " flags " + JSON.stringify(flags));
      for (const q of [
        {"github.event_name":"push"}, {"github.event.pull_request.draft":false},
        {"github.event.pull_request.head.ref":"dot/other"},
        {"github.event.pull_request.head.repo.full_name":"fork/b"},
        {"needs.classification.result":"failure"}
      ]) assert.equal(actual(condition(job),context(flags,q)),false);
    }
    const dsl=getJob("proof_parity").split("      - name: Check English DSL reference for Rust parity changes")[1];
    assert.equal(actual(condition(dsl),v),expected.dsl);
  }
});

test("normal required aggregate excludes experimental lanes; exact production commands remain", () => {
  const requiredJob=getJob("ci");
  assert.doesNotMatch(getJob("rust_parity").split("\n    steps:")[0], /\brunner\./);
  assert.match(requiredJob,/needs:\s+\- classification\s+\- node\s+\- rust_parity\s+runs-on:/);
  assert.doesNotMatch(requiredJob,/proof_/);
  assert.match(getJob("proof_full"),/collect full npm test\n/);
  assert.doesNotMatch(getJob("proof_full"),/--shard|build:mcp/);
  assert.match(getJob("proof_lifecycle"),/collect lifecycle npm run test:stress:lifecycle\n/);
  assert.doesNotMatch(getJob("proof_lifecycle"),/Setup Rust|Prebuild Rust/);
  assert.match(getJob("proof_parity"),/collect parity npm run test:parity\n/);
  assert.match(getJob("proof_rust"),/collect nextest node scripts\/ci\/runNextestWithJunit.mjs rust-evaluator.xml --manifest-path rust-evaluator\/Cargo.toml/);
  assert.match(getJob("proof_compare"),/needs: \[classification, rust_parity, proof_rust, proof_full, proof_lifecycle, proof_parity\]/);
  assert.match(getJob("proof_compare"),/attempt-\$\{GITHUB_RUN_ATTEMPT\}/);
  assert.doesNotMatch(getJob("proof_compare"),/continue-on-error/);
});

test("failed classification, absent flag and malformed boolean are not accepted", () => {
  assert.throws(()=>selectLanes("failure",flagsFrom(127)),/invalid classification/);
  assert.throws(()=>selectLanes("success",{}),/invalid classification/);
  assert.throws(()=>selectLanes("success",{...flagsFrom(0), workflow:"yes"}),/invalid classification/);
});

const expected={tested:"1".repeat(40),head:"2".repeat(40),base:"3".repeat(40),run:"10",attempt:"1"};
const receipt=part=>({...expected,part,phase:"full",tree:"4".repeat(40),os:"Linux",image:"ubuntu-24.04",arch:"X64",
  node:"24.22.3",rust:"stable",rustLockAfter:"9".repeat(64),locks:["5".repeat(64),"6".repeat(64)],status:0,signal:null,error:null,cleanup:true,
  argv:["npm","test"],start:50,end:60});
const pair=(left=receipt("baseline"),right=receipt("full"))=>compareReceipts(left,right,expected,"full","full",["npm","test"]);
test("same exact attempt/command and two different lanes are comparable",()=>assert.deepEqual(pair(),{baselineMs:10,candidateMs:10}));
for(const [key,value] of Object.entries({
  part:"baseline",phase:"parity",tested:"8".repeat(40),head:"8".repeat(40),base:"8".repeat(40),run:"11",attempt:"2",
  tree:"8".repeat(40),locks:[],os:"macOS",start:null,status:1,signal:"SIGTERM",error:"bad",cleanup:false,argv:["npm"]
}))test("rejects invalid " + key,()=>assert.throws(()=>pair(undefined,{...receipt("full"),[key]:value})));

const specimen = () => ({
  reason:"passed",errors:[],provisioned:[{key:"rustStdioParityBinaryPath",digest:"a".repeat(64),path:"/tmp/snapshot"}],
  modules:[{file:"a.test.ts",project:"src",state:"passed",cases:[["c1","repeat",null,"passed"],["c2","repeat",null,"skipped"]]}]
});
test("matches Vitest repeated case names by actual identity, preserving statuses",()=>{
  assert.equal(compareVitest(specimen(),specimen(),"full").cases,2);
});
for(const [label,fn] of [
  ["missing modules",o=>o.modules=[]],["duplicate module",o=>o.modules.push(o.modules[0])],
  ["missing case",o=>o.modules[0].cases.pop()],["unexpected case",o=>o.modules[0].cases[1][0]="c5"],
  ["status",o=>o.modules[0].cases[1][3]="passed"],["duplicate case",o=>o.modules[0].cases.push(o.modules[0].cases[0])],
  ["unhandled",o=>o.errors.push("outside suite")],["nonpass reason",o=>o.reason="failed"],
  ["missing provision",o=>o.provisioned=[]],["different provision",o=>o.provisioned[0].digest="b".repeat(64)]
]) test("rejects " + label,()=>{
  const o=specimen();fn(o);assert.throws(()=>compareVitest(specimen(),o,"parity"));
});

test("nextest skips are exact names from execution, not the count or final recap",()=>{
  const row="        SKIP [         ] (───────) evaluator tests::ignored\n";
  const log=row+"     Summary [  9.123s] 715 tests run: 715 passed, 1 skipped\n"+row;
  assert.deepEqual(nextestSkipEvidence(log,715),["evaluator tests::ignored"]);
  assert.throws(()=>nextestSkipEvidence(log.slice(row.length),715),/skipped-case identities/);
  assert.throws(()=>nextestSkipEvidence(log,714),/count unproven/);
});

test("existing lifecycle receipts must prove exactly 20 ordered iterations",()=>{
  const log=Array.from({length:20},(_,i)=>"[lifecycle-stress] iteration "+(i+1)+"/20\n").join("")+"[lifecycle-stress] passed 20/20 iterations";
  verifyLifecycleLog(log);
  assert.throws(()=>verifyLifecycleLog(log.replace("[lifecycle-stress] iteration 4/20\n","")),/iteration/);
  assert.throws(()=>verifyLifecycleLog(log.replace("iteration 4/20","iteration 5/20")),/iteration/);
  assert.throws(()=>verifyLifecycleLog(log.replace("passed 20/20","failed 20/20")),/iteration/);
});


test("any extra, missing or modified Cargo call is evidence against parity", () => {
  const worker = [true, "target", "build"];
  const setup = [false, "target", "build"];
  const x = [worker, setup];
  assert.deepEqual(compareCargoObservations(x, [setup, worker], "full"), {workerCargo:1,setupCargo:1});
  assert.throws(()=>compareCargoObservations(x, [setup, worker, worker], "full"), /worker Cargo/);
  assert.throws(()=>compareCargoObservations(x, [setup], "full"), /worker Cargo/);
  assert.throws(()=>compareCargoObservations(x, [setup, [true,"target", "build --release"]], "full"), /worker Cargo/);
  assert.throws(()=>compareCargoObservations(x, [worker], "full"), /setup Cargo/);
  assert.throws(()=>compareCargoObservations(x, [["true", "target", "build"]], "full"), /malformed/);
});

const parityMeta={workspace:"/work/repo",temp:"/runner/temp",osTemp:"/tmp",os:"Linux"};
const parityPaths={fixture:"/work/repo/rust-evaluator/target/debug/examples/evaluate_fixture",
  stdio:"/work/repo/rust-evaluator/target/debug/evaluation_stdio"};
const parityCalls=[
  [true,"unset","build --quiet --manifest-path <workspace>/rust-evaluator/Cargo.toml --example evaluate_fixture "],
  [true,"<workspace>/rust-evaluator/target","build --quiet --message-format=json-render-diagnostics --manifest-path <workspace>/rust-evaluator/Cargo.toml --bin evaluation_stdio "],
];
function parityRows(owner="100:0:1:2",nonce="abc123") {
  return ["fixture","stdio"].flatMap((kind,i)=>{
    const source=parityPaths[kind], path=i ? source : "/tmp/nuinuicad-fixture-parity-"+nonce+"/evaluate_fixture";
    const build=2*i+1,execution=build+1,digest=(i?"b":"a").repeat(64);
    const launch={owner,kind,path,source,build,execution,digest};
    return [{event:"build",owner,kind,path:source,build,digest},{event:"launch",...launch},
      {event:"exec",...launch},{event:"cleanup",owner,execution}];
  });
}
function compareWorker(a=parityRows(),b=parityRows("305:3:7:9","Xx000b"),want=parityCalls,did=parityCalls) {
  return compareParityExecutableEvidence(a,b,parityMeta,parityMeta,want,did);
}
test("existing both Parity worker routes compare without matching runner worker IDs or fixture nonces",()=>{
  assert.equal(compareWorker().fixtureExecutions,1);
  assert.equal(compareWorker().stdioExecutions,1);
});
for (const [name,edit] of [
  ["empty",()=>[]],["build only",a=>a.filter(r=>r.event==="build")],
  ["missing stdio route",a=>a.slice(0,4)],["missing worker build",a=>a.slice(1)],
  ["missing launch",a=>a.filter((_,i)=>i!==1)],["unmatched launch",a=>a.filter((_,i)=>i!==2&&i!==3)],
  ["mismatched digest",a=>a.map((r,i)=>i===2?{...r,digest:"c".repeat(64)}:r)],
  ["successful launch used other file",a=>a.map((r,i)=>i===2?{...r,path:"/tmp/unexpected/evaluate_fixture"}:r)],
  ["non-snapshot fixture path",a=>a.map(r=>r.kind==="fixture"&&r.event!=="build"?{...r,path:r.source}:r)],
  ["wrong stdio artifact",a=>a.map(r=>r.kind==="stdio"?{...r,path:"/tmp/evaluation_stdio"}:r)],
  ["duplicate",a=>[...a.slice(0,3),a[2],...a.slice(3)]],
  ["incorrect worker",a=>a.map((r,i)=>i===2?{...r,owner:"523:0:4:2"}:r)],
  ["missing cleanup",a=>a.filter((_,i)=>i!==3)],
  ["observation error",a=>[...a,{event:"error",owner:a[0].owner,error:"replacement"}]],
]) test("reject Parity "+name,()=>assert.throws(()=>compareWorker(edit(parityRows()))));
test("reject Parity workers with extra Cargo builds, or setup Cargo in the command",()=>{
  assert.throws(()=>compareWorker(undefined,undefined,[...parityCalls,parityCalls[1]]),/match Cargo trace/);
  assert.throws(()=>compareWorker(undefined,undefined,[...parityCalls,[false,...parityCalls[1].slice(1)]]),/setup Cargo/);
});
test("reject actual executable digest difference across otherwise complete Parity executions",()=>{
  const b=parityRows().map(r=>r.kind==="stdio"?{...r,digest:"d".repeat(64)}:r);
  assert.throws(()=>compareWorker(undefined,b),/multiplicity differs/);
});
test("inequivalent executable execution multiplicity is not a throughput comparison",()=>{
  const a=parityRows();
  const x=[...a,...a.slice(1,4).map(r=>({...r,path:r.path?.replace("abc123","000001"),execution:5}))];
  assert.equal(verifyParityExecutions(x,parityMeta,{fixture:1,stdio:1}).length,3);
  assert.throws(()=>compareWorker(x),/multiplicity differs/);
});
test("actual phase comparator never accepts a missing Parity receipt or Full Node provided binary",t=>{
  const root=mkdtempSync(join(tmpdir(),"nui-proof-unit-"));t.after(()=>rmSync(root,{recursive:true,force:true}));
  const v={...specimen(),provisioned:[]};
  writeFileSync(join(root,"vitest.json"),JSON.stringify(v));writeFileSync(join(root,"cargo.tsv"),"");
  assert.throws(()=>compareVitestPhase(root,root,parityMeta,parityMeta,"parity"),/missing Parity worker executable/);
  assert.throws(()=>compareVitestPhase(root,root,parityMeta,parityMeta,"full"),/missing selected Full Node/);
  writeFileSync(join(root,"vitest.json"),JSON.stringify(specimen()));
  assert.throws(()=>compareVitestPhase(root,root,parityMeta,parityMeta,"parity"),/unexpected Parity global setup/);
  assert.throws(()=>compareVitestPhase(root,root,parityMeta,parityMeta,"full"),/missing selected Full Node/);
});
