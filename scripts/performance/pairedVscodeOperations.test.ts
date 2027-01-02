import assert from "node:assert/strict";
import { test } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join,resolve } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { openingRunPlan, openingHostSlots } from "./pairedOpeningPlan";
import {
  comparePairedVscodeOperations, pairedManifestSha256, PAIRED_VSCODE_SCHEMA,
  type PairedOperationManifest, type PairedOperationCapture, type PairedOperationTrial
} from "./pairedVscodeOperations";

const sha = (char: string) => char.repeat(64);
const commit = (char: string) => char.repeat(40);
const surface = { cssWidthPx: 423, cssHeightPx: 677, backingWidthPx: 846, backingHeightPx: 1354, devicePixelRatio: 2 };
const spec = () => {
  const manifest: PairedOperationManifest = {
    schema: PAIRED_VSCODE_SCHEMA,purpose:"measurement",cohort:{kind:"same-protected",protectedSha:commit("a")},
    build:{legacy:{sourceCommitSha:commit("a"),extensionBundleSha256:sha("a"),webviewBundleSha256:sha("b"),runtimeArtifactSha256:sha("c"),runtimeBuild:"release"},
      typescript:{sourceCommitSha:commit("a"),extensionBundleSha256:sha("a"),webviewBundleSha256:sha("d"),runtimeArtifactSha256:sha("e"),runtimeBuild:"release"}},
    expectedSurface:surface,windowContentSize:{legacy:[1440,900],typescript:[1440,904]},
    fixture: { id: "synthetic-pair", equivalenceSha256: sha("a"), sourceSha256: { legacy: sha("b"), typescript: sha("c") } },
    cases: [{
      id: "source-edit", recipeSha256: sha("d"), geometrySha256: sha("e"),
      hostMode: "persistent", clock: "extension-host", warmups: 1, measured: 2,
      inputOutcomes: ["accepted"], sourceWrites: 1, expectsNewFrame: true,
      source: { legacy: { beforeGraphSha256: sha("b"), afterGraphSha256: sha("1") }, typescript: { beforeGraphSha256: sha("c"), afterGraphSha256: sha("2") } },
      requiredCounters: { legacy: ["staleFramesPublished"], typescript: ["staleFramesPublished"] }
    }],
    schedule: ["legacy", "typescript"].flatMap(side => [
      { side, caseId: "source-edit", phase: "warmup", index: 0 },
      { side, caseId: "source-edit", phase: "measured", index: 0 },
      { side, caseId: "source-edit", phase: "measured", index: 1 }
    ]) as PairedOperationManifest["schedule"]
  };
  const make = (side: "legacy" | "typescript"): PairedOperationCapture => ({
    schema: PAIRED_VSCODE_SCHEMA, side, manifestSha256: pairedManifestSha256(manifest),
    fixtureSourceSha256: manifest.fixture.sourceSha256[side], fixtureEquivalenceSha256: manifest.fixture.equivalenceSha256,
    ...manifest.build[side],windowContentSize:manifest.windowContentSize[side],
    environment: {
      machine: { platform: "darwin", arch: "arm64", osRelease: "synthetic", cpuModel: "synthetic", logicalCpuCount: 8 },
      machineKey: "opaque-same-host", vscodeVersion: "synthetic-test-only", vscodeCommit: commit("d"), webviewUserAgent: "same-test-agent",
      surface, theme: "same", settingsSha256: sha("f")
    },
    trials: manifest.schedule.flatMap((slot, ordinal) => {
      if (slot.side !== side) return [];
      const c = manifest.cases[0]!, n = ordinal % 3, version = 1 + n*2;
      const elapsed = (side === "legacy" ? 10 : 20) + n;
      return [{
        caseId: slot.caseId, phase: slot.phase, index: slot.index, ordinal, hostId: side+"-host", operationId: "op-"+n,
        rawEvidenceSha256: sha("9"), recipeSha256: c.recipeSha256, status: "complete",
        inputOutcomes: ["accepted"], sourceWrites: 1, beforeSourceGraphSha256: c.source[side].beforeGraphSha256,
        afterSourceGraphSha256: c.source[side].afterGraphSha256, beforeVersion: version, afterVersion: version+1,
        finalFrame: { token: "frame-"+n, current: true, sourceGraphSha256: c.source[side].afterGraphSha256, sourceVersion: version+1, geometrySha256: c.geometrySha256, surface },
        milestones: { clock: c.clock, input: n*100, firstResponse: n*100+1, sourceCommit: n*100+2, currentRaf: n*100+elapsed },
        counters: { staleFramesPublished: 0, partEvaluations: n, ipcBytes: side === "legacy" ? 100 : null }
      } as PairedOperationTrial];
    })
  });
  return { manifest, legacy: make("legacy"), typescript: make("typescript") };
};
type Complete = Extract<PairedOperationTrial, { status: "complete" }>;
const trial = (c: PairedOperationCapture, i: number) => c.trials[i] as Complete;
const compare = ({ manifest, legacy, typescript }: ReturnType<typeof spec>) => comparePairedVscodeOperations(manifest, legacy, typescript);

test("separate Source commit and exact current-RAF distributions, no missing-counter zero substitution", () => {
  const data = spec(), result = compare(data), c = result.cases[0]!;
  assert.equal(result.comparable, true); assert.equal(c.legacy.metrics.currentRaf.count, 2);
  assert.deepEqual(c.legacy.metrics.currentRaf.statistics?.samples, [11, 12]);
  assert.equal(c.legacy.metrics.currentRaf.statistics?.p50, 11);
  assert.equal(c.legacy.metrics.currentRaf.statistics?.p95, 12);
  assert.equal(c.p95Ratios.currentRaf, 22/12);
  assert.deepEqual(c.typescript.metrics.sourceCommit.statistics?.samples, [2, 2]);
  assert.equal(c.typescript.counters.ipcBytes.count, 0);
  assert.equal(c.typescript.counters.ipcBytes.missing, 2);
  assert.equal(c.typescript.counters.ipcBytes.statistics, null);
  assert.equal(c.legacy.counters.staleFramesPublished.statistics?.p95, 0);
  assert.equal(result.captures.legacy.trials.length, 3); // warmup raw evidence retained
});

test("same coordinates but stale version, wrong geometry, unexpected Source write, or stale publication are not comparable", () => {
  for (const change of [
    (t: Complete) => { t.finalFrame.sourceVersion--; },
    (t: Complete) => { t.finalFrame.geometrySha256 = sha("0"); },
    (t: Complete) => { t.sourceWrites = 2; },
    (t: Complete) => { t.finalFrame.current = false; },
    (t: Complete) => { t.counters.staleFramesPublished = 1; },
    (t: Complete) => { t.counters.staleFramesPublished = null; },
    (t: Complete) => { t.milestones.currentRaf = null; },
    (t: Complete) => { t.milestones.clock = "webview"; },
    (t: Complete) => { t.inputOutcomes = ["rejected"]; }
  ]) {
    const data = spec(); change(trial(data.typescript, 2));
    const result = compare(data);
    assert.equal(result.comparable, false); assert.equal(result.cases[0]!.p95Ratios.currentRaf, null);
    assert.equal(result.cases[0]!.typescript.metrics.currentRaf.statistics, null);
    assert.ok(result.cases[0]!.typescript.problems.length);
  }
});

test("failures, timeouts, and omitted trials remain visible and cannot be replaced or cherry-picked", () => {
  const data = spec(), { typescript } = data;
  const failed = { ...trial(typescript, 1), status: "failed", reason: "actual refusal" } as const;
  typescript.trials = [typescript.trials[0]!, failed];
  let result = compare(data);
  assert.equal(result.comparable, false); assert.equal(result.cases[0]!.typescript.failed, 1);
  assert.equal(result.cases[0]!.typescript.missing, 1);
  const timeout = { ...trial(spec().typescript, 2), status: "timeout", reason: "actual timeout" } as const;
  typescript.trials = [...typescript.trials, timeout];
  result = compare(data); assert.equal(result.cases[0]!.typescript.timedOut, 1);
  typescript.trials = [...typescript.trials, timeout];
  assert.throws(() => compare(data), /Duplicate/);
});

test("incompatible machine, VS Code, render surface, manifest or operation recipe rejects comparison", () => {
  for (const change of [
    (data: ReturnType<typeof spec>) => { data.typescript.environment.machineKey = "other"; },
    (data: ReturnType<typeof spec>) => { data.typescript.environment.vscodeCommit = commit("0"); },
    (data: ReturnType<typeof spec>) => { data.typescript.environment.surface = { ...surface, cssWidthPx: 422 }; },
    (data: ReturnType<typeof spec>) => { data.manifest.cases[0]!.geometrySha256 = sha("0"); },
    (data: ReturnType<typeof spec>) => { trial(data.typescript, 1).recipeSha256 = sha("0"); },
    (data: ReturnType<typeof spec>) => { trial(data.typescript, 1).ordinal = 0; },
    (data: ReturnType<typeof spec>) => { trial(data.typescript, 1).operationId = trial(data.typescript, 0).operationId; }
  ]) {
    const data = spec(); change(data); assert.throws(() => compare(data));
  }
});

test("independent cold host vs persistent warm cohort, and exact new frame identity", () => {
  let data = spec();
  trial(data.typescript, 2).hostId = "other-host";
  assert.equal(compare(data).cases[0]!.typescript.invalidHostMode, true);
  data = spec(); trial(data.typescript, 2).finalFrame.token = trial(data.typescript, 1).finalFrame.token;
  assert.ok(compare(data).cases[0]!.typescript.problems.some(p => p.reasons.includes("reused-current-frame")));
  data = spec(); data.manifest.cases[0]!.hostMode = "independent";
  for (const c of [data.legacy, data.typescript]) {
    c.manifestSha256 = pairedManifestSha256(data.manifest);
    c.trials.forEach((t, i) => { t.hostId += "-" + i; });
  }
  assert.equal(compare(data).comparable, true);
});

test("declared rejection has first response but no source commit or fabricated current-RAF timing", () => {
  const data = spec(), c = data.manifest.cases[0]!;
  c.inputOutcomes = ["rejected"]; c.sourceWrites = 0; c.expectsNewFrame = false;
  for (const capture of [data.legacy, data.typescript]) {
    const expected = c.source[capture.side]; expected.afterGraphSha256 = expected.beforeGraphSha256;
    capture.trials.forEach(raw => {
      const t = raw as Complete;
      t.inputOutcomes = ["rejected"]; t.sourceWrites = 0; t.afterVersion = t.beforeVersion;
      t.afterSourceGraphSha256 = t.beforeSourceGraphSha256;
      t.finalFrame = { ...t.finalFrame, sourceGraphSha256: t.beforeSourceGraphSha256, sourceVersion: t.beforeVersion };
      t.milestones.sourceCommit = null; t.milestones.currentRaf = null;
    });
  }
  for (const capture of [data.legacy, data.typescript]) capture.manifestSha256 = pairedManifestSha256(data.manifest);
  const result = compare(data), pair = result.cases[0]!;
  assert.equal(pair.comparable, true); assert.equal(pair.legacy.outcomes.rejected, 2);
  assert.equal(pair.p95Ratios.sourceCommit, null); assert.equal(pair.p95Ratios.currentRaf, null);
  assert.equal(pair.legacy.metrics.firstResponse.statistics?.p95, 1);
});

test("phase completeness never substitutes preexisting, unknown, or different clocks for zero", () => {
  const data = spec();
  trial(data.legacy, 1).phases = { "host.graphBuild": { clock:"extension-host",status:"preexisting",ms:null } };
  trial(data.legacy, 2).phases = { "host.graphBuild": { clock:"extension-host",status:"complete",ms:5 } };
  trial(data.typescript, 1).phases = { "worker.compute": { clock:"webview",status:"complete",ms:10 } };
  trial(data.typescript, 2).phases = { "worker.compute": { clock:"extension-host",status:"complete",ms:15 } };
  const r = compare(data).cases[0]!;
  assert.deepEqual(r.legacy.phases["host.graphBuild"]!.completeness,{complete:1,missing:0,preexisting:1,unknown:0,invalid:0});
  assert.equal(r.legacy.phases["host.graphBuild"]!.distribution.statistics,null);
  assert.equal(r.typescript.phases["worker.compute"]!.clock,null);
  assert.equal(r.typescript.phases["worker.compute"]!.distribution.statistics,null);
});

test("CLI preserves raw paired evidence, writes invalid comparison report, and never overwrites inputs/output",()=>{
  const root=mkdtempSync(join(tmpdir(),"nui-paired-report-"));
  try{
    const data=spec(), paths=["manifest.json","legacy.json","typescript.json"].map(p=>join(root,p));
    [data.manifest,data.legacy,data.typescript].forEach((obj,i)=>writeFileSync(paths[i]!,JSON.stringify(obj)));
    const target=join(root,"report.json"), script=resolve(process.cwd(),"scripts/performance/compareVscodeOperations.ts");
    const run=(output:string)=>spawnSync(process.execPath,["--import","tsx",script,...paths,output],{cwd:process.cwd(),encoding:"utf8"});
    const valid=run(target);
    assert.equal(valid.status,0,valid.stderr);
    const report=readFileSync(target,"utf8");
    assert.equal(JSON.parse(report).comparable,true);
    assert.equal(run(target).status,1);assert.equal(readFileSync(target,"utf8"),report);
    trial(data.typescript,2).finalFrame.current=false;
    writeFileSync(paths[2]!,JSON.stringify(data.typescript));
    const invalidPath=join(root,"invalid.json"),invalid=run(invalidPath);
    assert.equal(invalid.status,1,invalid.stderr);
    const invalidReport=JSON.parse(readFileSync(invalidPath,"utf8"));
    assert.equal(invalidReport.comparable,false);
    assert.equal(invalidReport.captures.typescript.trials.length,3);
  }finally{rmSync(root,{recursive:true,force:true})}
});

test("correctness smoke reports observed counts without representative percentile distributions",()=>{
  const data=spec();
  data.manifest.purpose="smoke";
  for(const c of [data.legacy,data.typescript])c.manifestSha256=pairedManifestSha256(data.manifest);
  const result=compare(data),c=result.cases[0]!;
  assert.equal(result.comparable,true);assert.equal(c.legacy.metrics.currentRaf.count,2);
  assert.equal(c.legacy.metrics.currentRaf.statistics,null);assert.equal(c.p95Ratios.currentRaf,null);
});

test("manifest pins all actual per-side build artifacts and distinguishes protected and historical cohorts",()=>{
  for(const field of ["sourceCommitSha","extensionBundleSha256","webviewBundleSha256","runtimeArtifactSha256"] as const){
    for(const side of ["legacy","typescript"] as const){
      const data=spec();data[side][field]=field==="sourceCommitSha"?commit("f"):sha("f");
      assert.throws(()=>compare(data),/Invalid capture provenance/);
    }
  }
  const data=spec();
  data.manifest.build.typescript.sourceCommitSha=commit("b");
  data.typescript.sourceCommitSha=commit("b");
  for(const c of [data.legacy,data.typescript])c.manifestSha256=pairedManifestSha256(data.manifest);
  assert.throws(()=>compare(data),/Same-protected cohort/);
  data.manifest.cohort={kind:"historical",legacyProtectedSha:commit("a"),typescriptProtectedSha:commit("b")};
  for(const c of [data.legacy,data.typescript])c.manifestSha256=pairedManifestSha256(data.manifest);
  assert.equal(compare(data).comparable,true);
  data.manifest.cohort={kind:"same-candidate-smoke",protectedBaseSha:commit("a")};
  for(const c of [data.legacy,data.typescript])c.manifestSha256=pairedManifestSha256(data.manifest);
  assert.throws(()=>compare(data),/Candidate cohorts/);
});

test("one warm prime is a raw observation even in a measurement cohort, not a p95 distribution",()=>{
  const data=spec(),c=data.manifest.cases[0]!;
  c.warmups=0;c.measured=1;
  data.manifest.schedule=data.manifest.schedule.filter(s=>s.phase==="measured"&&s.index===0);
  for(const capture of [data.legacy,data.typescript]){
    capture.manifestSha256=pairedManifestSha256(data.manifest);
    capture.trials=capture.trials.filter(t=>t.phase==="measured"&&t.index===0).map(t=>({...t,ordinal:capture.side==="legacy"?0:1}));
  }
  const result=compare(data),r=result.cases[0]!;
  assert(result.comparable);assert.equal(r.legacy.metrics.currentRaf.count,1);assert.equal(r.legacy.metrics.currentRaf.statistics,null);
  assert.equal(r.p95Ratios.currentRaf,null);assert.equal(result.captures.legacy.trials.length,1);
});


test("full opening measurement verifies cold5 and warm3+21, one shared warm Host, and driver clock separate",()=>{
  const data=spec(),base=data.manifest.cases[0]!;
  const source={legacy:{beforeGraphSha256:sha("b"),afterGraphSha256:sha("b")},typescript:{beforeGraphSha256:sha("c"),afterGraphSha256:sha("c")}};
  const makeCase=(id:string,warmups:number,measured:number,hostMode:"independent"|"persistent")=>({...base,id,warmups,measured,hostMode,...(hostMode==="persistent"?{hostGroup:"warm"}:{}),sourceWrites:0,source,requiredCounters:{legacy:[],typescript:[]}});
  data.manifest.cases=[makeCase("cold-first-panel",0,5,"independent"),makeCase("warm-first-panel",0,1,"persistent"),makeCase("warm-reopen",3,21,"persistent")];
  data.manifest.schedule=openingRunPlan("measurement").flatMap(openingHostSlots);
  for(const capture of [data.legacy,data.typescript]){
    const template=trial(capture,0);capture.manifestSha256=pairedManifestSha256(data.manifest);
    capture.trials=data.manifest.schedule.flatMap((s,ordinal)=>{
      if(s.side!==capture.side)return [];
      const c=data.manifest.cases.find(c=>c.id===s.caseId)!,cold=s.caseId==="cold-first-panel";
      const hostId=cold?`${s.side}-cold-${s.index}`:`${s.side}-warm`,operationId=`${s.side}-${ordinal}`;
      const n=s.index+1,graph=c.source[s.side].afterGraphSha256;
      const phases:Complete["phases"]=cold?{"driver.launchToResultReceipt":{clock:"driver",status:"complete",ms:100+n*10}}:{};
      return [{...template,...s,ordinal,hostId,operationId,recipeSha256:c.recipeSha256,sourceWrites:0,beforeVersion:1,afterVersion:1,
        beforeSourceGraphSha256:graph,afterSourceGraphSha256:graph,finalFrame:{...template.finalFrame,token:operationId,sourceVersion:1,sourceGraphSha256:graph},
        milestones:{clock:"extension-host" as const,input:0,firstResponse:1,sourceCommit:null,currentRaf:n*10},
        phases}];
    });
  }
  let result=compare(data);assert(result.comparable);
  const cold=result.cases[0]!,prime=result.cases[1]!,warm=result.cases[2]!;
  assert.equal(cold.legacy.measuredComplete,5);assert.equal(cold.legacy.metrics.currentRaf.statistics?.p95,50);
  assert.equal(cold.legacy.phases["driver.launchToResultReceipt"]?.clock,"driver");
  assert.equal(cold.legacy.phases["driver.launchToResultReceipt"]?.distribution.statistics?.p95,150);
  assert.equal(prime.legacy.measuredComplete,1);assert.equal(prime.legacy.metrics.currentRaf.statistics,null);
  assert.equal(warm.legacy.measuredComplete,21);assert.equal(warm.legacy.metrics.currentRaf.statistics?.p95,200);
  assert.equal(result.captures.legacy.trials.length,30);
  const tsPrime=data.typescript.trials.find(t=>t.caseId==="warm-first-panel")!;tsPrime.hostId="different-warm-host";
  result=compare(data);assert(!result.comparable);assert(result.cases[1]!.typescript.invalidHostMode);assert(result.cases[2]!.typescript.invalidHostMode);
  assert.equal(result.cases[2]!.typescript.metrics.currentRaf.statistics,null);
});

test("native forward/reset is one complete paired chain: inverse exact graph/version/frame, reset never contributes statistics",()=>{
  const data=spec(),base=data.manifest.cases[0]!;
  const source=base.source;
  data.manifest.cases=[{...base,id:"native-source-edit",hostGroup:"source",cycleRole:"forward"},
    {...base,id:"native-source-reset",hostGroup:"source",cycleRole:"reset",reportStatistics:false,geometrySha256:sha("f"),
      source:{legacy:{beforeGraphSha256:source.legacy.afterGraphSha256,afterGraphSha256:source.legacy.beforeGraphSha256},typescript:{beforeGraphSha256:source.typescript.afterGraphSha256,afterGraphSha256:source.typescript.beforeGraphSha256}}}];
  const setup={...base,id:"setup",hostGroup:"source",warmups:0,measured:1,sourceWrites:0,requiredCounters:{legacy:[],typescript:[]},
    source:{legacy:{beforeGraphSha256:source.legacy.beforeGraphSha256,afterGraphSha256:source.legacy.beforeGraphSha256},typescript:{beforeGraphSha256:source.typescript.beforeGraphSha256,afterGraphSha256:source.typescript.beforeGraphSha256}}};
  data.manifest.cases=[...data.manifest.cases,setup];
  data.manifest.schedule=(["legacy","typescript"] as const).flatMap(side=>[{side,caseId:"setup",phase:"measured" as const,index:0},...(["warmup","measured"] as const).flatMap(phase=>Array.from({length:phase==="warmup"?1:2},(_,index)=>
    data.manifest.cases.filter(c=>c.cycleRole!==undefined).map(c=>({side,caseId:c.id,phase,index}))).flat())]);
  for(const capture of [data.legacy,data.typescript]){
    const template=trial(capture,0);capture.manifestSha256=pairedManifestSha256(data.manifest);
    capture.trials=data.manifest.schedule.flatMap((s,ordinal)=>{
      if(s.side!==capture.side)return [];
      const c=data.manifest.cases.find(c=>c.id===s.caseId)!,i=ordinal%7,version=Math.max(i,1),graph=c.source[s.side];
      return [{...template,...s,ordinal,hostId:s.side+"-host",operationId:`op-${i}`,recipeSha256:c.recipeSha256,beforeVersion:version,afterVersion:version+c.sourceWrites,sourceWrites:c.sourceWrites,
        beforeSourceGraphSha256:graph.beforeGraphSha256,afterSourceGraphSha256:graph.afterGraphSha256,finalFrame:{...template.finalFrame,token:`frame-${i}`,sourceVersion:version+c.sourceWrites,sourceGraphSha256:graph.afterGraphSha256,geometrySha256:c.geometrySha256},
        milestones:{clock:"extension-host" as const,input:i*100,firstResponse:i*100+2,sourceCommit:c.sourceWrites?i*100+1:null,currentRaf:i*100+3}}];
    });
  }
  const result=compare(data);assert(result.comparable);assert.equal(result.cases[0]!.legacy.metrics.currentRaf.statistics?.p95,3);
  assert.equal(result.cases[1]!.legacy.metrics.currentRaf.count,2);assert.equal(result.cases[1]!.legacy.metrics.currentRaf.statistics,null);
  // A reset with correct geometry but a skipped document version cannot license
  // the next measured forward edit; even forward-only statistics are invalid.
  const broken=trial(data.typescript,4);broken.beforeVersion++;broken.afterVersion++;broken.finalFrame.sourceVersion++;
  let invalid=compare(data);assert(!invalid.comparable);assert.equal(invalid.cases[0]!.typescript.metrics.currentRaf.statistics,null);
  broken.beforeVersion--;broken.afterVersion--;broken.finalFrame.sourceVersion--;
  const before=trial(data.typescript,0);before.beforeVersion--;before.afterVersion--;before.finalFrame.sourceVersion--;
  invalid=compare(data);assert(!invalid.comparable);assert.equal(invalid.cases[0]!.typescript.metrics.currentRaf.statistics,null);
  before.beforeVersion++;before.afterVersion++;before.finalFrame.sourceVersion++;
  data.typescript.trials=data.typescript.trials.slice(0,-1);
  invalid=compare(data);assert(!invalid.comparable);assert.equal(invalid.cases[0]!.typescript.metrics.currentRaf.statistics,null);
});
