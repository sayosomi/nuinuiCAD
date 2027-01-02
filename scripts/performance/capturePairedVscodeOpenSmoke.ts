/** Paired native correctness smoke, or protected opening-only measurement. */
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, copyFileSync } from "node:fs";
import { dirname, join, resolve, basename } from "node:path";
import { fileURLToPath } from "node:url";
import os from "node:os";
import { _electron } from "playwright";
import { preparePair, verifyImportedPairGeometry } from "./prepareImportedPair";
import { runCanvasOpenHost } from "./captureVscodeCanvasOpen";
import { CANVAS_OPEN_CAPTURE_SCHEMA_VERSION,type CanvasOpenHostConfig,type CanvasOpenHostRunResult,type PairedNativeSourceCycleSlot } from "../../src/performance/canvasOpenCapture";
import { CANVAS_OPEN_PHASE_METRICS } from "../../src/performance/canvasOpenPhaseTracker";
import { comparePairedVscodeOperations,pairedManifestSha256,PAIRED_VSCODE_SCHEMA,type PairedOperationManifest,type PairedOperationCapture,type PairedOperationTrial } from "./pairedVscodeOperations";
import type { BenchmarkRenderSurface } from "../../src/performance/benchmarkResultSchema";
import type { PairedCanvasGeometry } from "../../src/performance/pairedCanvasGeometryContract";
import { openingRunPlan, pairedOpeningHostTimeoutMs, openingHostSlots, openingPanelSlot, assertOpeningRows, assertProtectedMeasurementHead, executeOpeningPlan, type OpeningHost } from "./pairedOpeningPlan";
import { DEFAULT_CANVAS_OPEN_COLD_SAMPLES, DEFAULT_CANVAS_OPEN_WARMUPS, DEFAULT_CANVAS_OPEN_WARM_SAMPLES, DEFAULT_CANVAS_OPEN_PANEL_TIMEOUT_MS } from "../../src/performance/canvasOpenCapture";
import { pairedNativeSourceCycleSlots } from "../../src/performance/pairedNativeSourceCycles";
import { sourceFingerprint } from "../../packages/pattern-runtime/src/source-fingerprint.ts";

const root=resolve(dirname(fileURLToPath(import.meta.url)),"../..");
const hash=(value:string|Buffer)=>createHash("sha256").update(value).digest("hex");
const fileHash=(file:string)=>hash(readFileSync(file));
const delay=(ms:number)=>new Promise<void>(r=>setTimeout(r,ms));
const now=()=>performance.now();
const settings=JSON.stringify({"workbench.startupEditor":"none","workbench.colorTheme":"Dark Modern","window.menuStyle":"custom","security.workspace.trust.enabled":false});
type Side="legacy"|"typescript";
type Mode="cold"|"warm";
type TsFrame={phase:"prime"|"warmup"|"measured";index:number;generation:number;documentId:string;sourceFingerprint:string;sourceVersion:number;hostSourceFirstResponseAt?:number;
  commandAt:number;hostReceivedAt:number;hostAcceptedAt:number;hostReadyAt:number;hostPanelOpenedAt:number;drawToRafMs:number;geometry:PairedCanvasGeometry;
  surface:BenchmarkRenderSurface;webviewUserAgent:string;partEvaluations?:number;partReuses?:number;nativeConstructions?:number;workerTransportRequests?:number;workerTransportResponses?:number;previewArtifactPayloadBytes?:number;previewArtifactReferences?:number;previewArtifactSends?:number};
type TsSourceEdit=TsFrame&{inputAt:number;sourceCommitAt:number;editorResultAt:number;beforeVersion:number;afterVersion:number;sourceWrites:number;bufferSourceText:string;direction?:"edit"|"reset"};
type TsRun={status:"complete"|"failed";mode:Mode;hostPid:number;opens:TsFrame[];sourceEdits:TsSourceEdit[];error?:string};
type RawRun={run:OpeningHost;side:Side;mode:Mode;observedBuild:PairedOperationManifest["build"][Side];data:CanvasOpenHostRunResult|TsRun;driverElapsedToResultMs:number;windowContentSize:readonly number[]};

async function main(){
  const [outputArg,vscodeExecutable,nativeRelease,...rest]=process.argv.slice(2);
  assert(outputArg&&vscodeExecutable&&nativeRelease&&(rest.length===0||rest.length===1&&["--measure-opening","--measure-source","--smoke-source-cycles","--verify-source-plan"].includes(rest[0]!)),
    "usage: tsx scripts/performance/capturePairedVscodeOpenSmoke.ts <new-output-dir> <VSCode executable> <verified release evaluation_stdio> [--measure-opening|--measure-source|--smoke-source-cycles|--verify-source-plan]");
  const purpose=rest[0]?.startsWith("--measure-")?"measurement":"smoke";
  const scope=rest[0]?.endsWith("source")||(rest[0]==="--smoke-source-cycles"||rest[0]==="--verify-source-plan")?"source":"opening";
  const runs=openingRunPlan(rest[0]==="--verify-source-plan"?"measurement":purpose,scope);
  const output=resolve(outputArg);mkdirSync(output);
  try{await capture(output,vscodeExecutable,nativeRelease,purpose,runs,scope);}
  catch(error){writeFileSync(join(output,"cohort-failure.json"),JSON.stringify({error:String(error)},null,2),{flag:"wx"});throw error;}
}

async function capture(output:string,vscodeExecutable:string,nativeRelease:string,purpose:"smoke"|"measurement",runs:readonly OpeningHost[],scope:"opening"|"source"){
  const measurement=purpose==="measurement";
  const extension=join(root,"vscode-extension"),wasm=join(extension,"dist/pattern-runtime/geometry.wasm");
  const commit=execFileSync("git",["rev-parse","HEAD"],{cwd:root,encoding:"utf8"}).trim();
  assert.equal(execFileSync("git",["status","--porcelain"],{cwd:root,encoding:"utf8"}).trim(),"","Capture must identify a clean exact source commit");
  const remoteMain=measurement?execFileSync("git",["ls-remote","--exit-code","origin","refs/heads/main"],{cwd:root,encoding:"utf8"}).trim().split(/\s+/)[0]:undefined;
  if(measurement)assertProtectedMeasurementHead(commit,remoteMain??"");
  assert(existsSync(wasm)&&existsSync(nativeRelease)&&existsSync(vscodeExecutable),"Build exact extension and verified release runtime artifacts before capture");
  // The macOS Electron executable is not the Code CLI wrapper. Read the
  // installed bundle metadata directly; never launch the user's normal profile
  // merely to discover the version.
  assert.equal(process.platform,"darwin","This S1 smoke is calibrated for the approved Mac host");
  const appResources=resolve(dirname(vscodeExecutable),"../Resources/app");
  const product=JSON.parse(readFileSync(join(appResources,"product.json"),"utf8")) as {version?:string;commit?:string};
  const packageVersion=(JSON.parse(readFileSync(join(appResources,"package.json"),"utf8")) as {version?:string}).version;
  assert(product.version&&product.version===packageVersion&&product.commit&&/^[a-f0-9]{40}$/.test(product.commit));
  const codeVersion=[product.version,product.commit];
  const pair=preparePair(),sourceCycles=runs[0]?.sourceCycles;
  const openingMeasurement=measurement&&scope==="opening";
  const cases:PairedOperationManifest["cases"]=[
    {id:"cold-first-panel",recipeSha256:hash("open imported first panel in independent Host"),geometrySha256:pair.geometrySha256,hostMode:"independent",clock:"extension-host",warmups:0,measured:openingMeasurement?DEFAULT_CANVAS_OPEN_COLD_SAMPLES:1,inputOutcomes:["accepted"],sourceWrites:0,expectsNewFrame:true,
      source:{legacy:{beforeGraphSha256:pair.sourceSha256.legacy,afterGraphSha256:pair.sourceSha256.legacy},typescript:{beforeGraphSha256:pair.sourceSha256.typescript,afterGraphSha256:pair.sourceSha256.typescript}},requiredCounters:{legacy:[],typescript:[]}},
    {id:"warm-first-panel",recipeSha256:hash("open imported prime panel in warm cohort Host"),geometrySha256:pair.geometrySha256,hostMode:"persistent",hostGroup:"opening-warm",clock:"extension-host",warmups:0,measured:1,inputOutcomes:["accepted"],sourceWrites:0,expectsNewFrame:true,
      source:{legacy:{beforeGraphSha256:pair.sourceSha256.legacy,afterGraphSha256:pair.sourceSha256.legacy},typescript:{beforeGraphSha256:pair.sourceSha256.typescript,afterGraphSha256:pair.sourceSha256.typescript}},requiredCounters:{legacy:[],typescript:[]}},
    {id:"warm-reopen",recipeSha256:hash("close and reopen imported panel in same Host"),geometrySha256:pair.geometrySha256,hostMode:"persistent",hostGroup:"opening-warm",clock:"extension-host",warmups:sourceCycles?0:openingMeasurement?DEFAULT_CANVAS_OPEN_WARMUPS:1,measured:openingMeasurement?DEFAULT_CANVAS_OPEN_WARM_SAMPLES:1,inputOutcomes:["accepted"],sourceWrites:0,expectsNewFrame:true,
      source:{legacy:{beforeGraphSha256:pair.sourceSha256.legacy,afterGraphSha256:pair.sourceSha256.legacy},typescript:{beforeGraphSha256:pair.sourceSha256.typescript,afterGraphSha256:pair.sourceSha256.typescript}},requiredCounters:{legacy:[],typescript:[]}},
    {id:"native-source-edit",recipeSha256:hash("same visible panel, actual native editor.edit Panel000 x -180 to -179, no save"),geometrySha256:pair.afterGeometrySha256,
      hostMode:"persistent",hostGroup:"opening-warm",clock:"extension-host",warmups:sourceCycles?.warmups??0,measured:sourceCycles?.measured??1,inputOutcomes:["accepted"],sourceWrites:1,expectsNewFrame:true,
      source:{legacy:{beforeGraphSha256:pair.sourceSha256.legacy,afterGraphSha256:pair.afterEdit.legacy},typescript:{beforeGraphSha256:pair.sourceSha256.typescript,afterGraphSha256:pair.afterEdit.typescript}},requiredCounters:{legacy:[],typescript:[]}}
  ];
  const selectedCases=sourceCycles?[
    ...cases.filter(c=>c.id!=="cold-first-panel").map(c=>c.id==="native-source-edit"?{...c,cycleRole:"forward" as const}:c),
    {...cases.find(c=>c.id==="native-source-edit")!,id:"native-source-reset",cycleRole:"reset" as const,reportStatistics:false as const,
      recipeSha256:hash("same visible panel actual native editor.edit Panel000 x -179 to -180, no save, reset before next edit"),geometrySha256:pair.geometrySha256,
      source:{legacy:{beforeGraphSha256:pair.afterEdit.legacy,afterGraphSha256:pair.sourceSha256.legacy},typescript:{beforeGraphSha256:pair.afterEdit.typescript,afterGraphSha256:pair.sourceSha256.typescript}}}
  ]:openingMeasurement?cases.filter(c=>c.id!=="native-source-edit"):cases;
  const sourceSlot={caseId:"native-source-edit",phase:"measured" as const,index:0};
  const cycleSlot=(c:PairedNativeSourceCycleSlot)=>({caseId:c.direction==="edit"?"native-source-edit":"native-source-reset",phase:c.phase,index:c.index});
  const sourceOracle=sourceCycles?{...sourceCycles,oraclePath:join(output,"source-oracle.json"),oracleSha256:hash(JSON.stringify({before:pair.geometry,after:pair.changedGeometry}))}:undefined;
  if(sourceOracle)writeFileSync(sourceOracle.oraclePath,JSON.stringify({before:pair.geometry,after:pair.changedGeometry}),{flag:"wx"});
  const metadata={label:measurement?(sourceCycles?"paired native Source forward distribution; setup/reset raw only":"paired opening distribution only; native Source repetitions not included"):"correctness smoke, not representative latency",sourceCommitSha:commit,codeVersion,
    nativeReleaseSha256:fileHash(nativeRelease),wasmSha256:fileHash(wasm),
    extensionSha256:fileHash(join(extension,"dist/extension.js")),legacyWebviewSha256:fileHash(join(extension,"dist/webview.js")),
    typescriptWebviewSha256:fileHash(join(extension,"dist/pattern-webview/webview.js")),
    sourceSha256:pair.sourceSha256,equivalenceSha256:pair.equivalenceSha256,settingsSha256:hash(settings)};
  const protectedBaseSha=execFileSync("git",["merge-base",commit,"origin/main"],{cwd:root,encoding:"utf8"}).trim();
  assert(/^[a-f0-9]{40}$/.test(protectedBaseSha));
  const cohort:PairedOperationManifest["cohort"]=measurement||commit===protectedBaseSha?{kind:"same-protected",protectedSha:commit}:{kind:"same-candidate-smoke",protectedBaseSha};
  const build:PairedOperationManifest["build"]={
    legacy:{sourceCommitSha:commit,extensionBundleSha256:metadata.extensionSha256,webviewBundleSha256:metadata.legacyWebviewSha256,runtimeArtifactSha256:metadata.nativeReleaseSha256,runtimeBuild:"release"},
    typescript:{sourceCommitSha:commit,extensionBundleSha256:metadata.extensionSha256,webviewBundleSha256:metadata.typescriptWebviewSha256,runtimeArtifactSha256:metadata.wasmSha256,runtimeBuild:"release"}
  };
  const manifest:PairedOperationManifest={schema:PAIRED_VSCODE_SCHEMA,purpose,cohort,build,expectedSurface:{cssWidthPx:423,cssHeightPx:677,backingWidthPx:423,backingHeightPx:677,devicePixelRatio:1},windowContentSize:{legacy:[1500,800],typescript:[1500,804]},fixture:{id:"imported-pair",equivalenceSha256:pair.equivalenceSha256,sourceSha256:pair.sourceSha256},cases:selectedCases,
    schedule:runs.flatMap(openingHostSlots)};
  writeFileSync(join(output,"manifest.json"),JSON.stringify(manifest,null,2),{flag:"wx"});
  writeFileSync(join(output,"metadata.json"),JSON.stringify(metadata,null,2),{flag:"wx"});
  const observedBuildFor=(side:Side):PairedOperationManifest["build"][Side]=>{
    const actual={sourceCommitSha:execFileSync("git",["rev-parse","HEAD"],{cwd:root,encoding:"utf8"}).trim(),
      extensionBundleSha256:fileHash(join(extension,"dist/extension.js")),
      webviewBundleSha256:fileHash(join(extension,side==="legacy"?"dist/webview.js":"dist/pattern-webview/webview.js")),
      runtimeArtifactSha256:fileHash(side==="legacy"?nativeRelease:wasm),runtimeBuild:"release" as const};
    assert.deepEqual(actual,manifest.build[side],"actual build bytes changed from predeclared provenance");
    assert.equal(execFileSync("git",["status","--porcelain"],{cwd:root,encoding:"utf8"}).trim(),"","source changed during capture");
    return actual;
  };
  const rawRuns:RawRun[]=[];
  async function run(plan:OpeningHost){
    const {side,mode}=plan;
    const beforeBuild=observedBuildFor(side);
    if(sourceOracle)assert.equal(fileHash(sourceOracle.oraclePath),sourceOracle.oracleSha256);
    const scratch=mkdtempSync(join(process.platform==="darwin"?"/tmp":os.tmpdir(),"nui-paired-open-"));
    const workspace=join(scratch,"workspace"),profile=join(scratch,"profile"),extensions=join(scratch,"extensions");
    mkdirSync(workspace);mkdirSync(join(profile,"User"),{recursive:true});mkdirSync(extensions);
    writeFileSync(join(profile,"User/settings.json"),settings,{flag:"wx"});
    const files=side==="legacy"?pair.legacyFiles:pair.typescriptFiles;
    for(const [name,text] of files)writeFileSync(join(workspace,name),text,{flag:"wx"});
    const resultPath=join(scratch,"result.json"),statusPath=join(scratch,"status.json"),progressPath=join(scratch,"progress.json"),viewportReady=join(scratch,"viewport-ready");
    const hostConfig=join(scratch,"paired-host.json");
    const hostTimeoutMs=pairedOpeningHostTimeoutMs(plan);
    writeFileSync(hostConfig,JSON.stringify({side,mode,warmups:plan.warmups,measured:plan.measured,hostTimeoutMs,nativeSourceEdit:plan.nativeSourceEdit,sourceCycles:sourceOracle,workspace,resultPath,progressPath,viewportReady,beforeFingerprint:pair.sourceSha256.typescript,afterFingerprint:pair.afterEdit.typescript}),{flag:"wx"});
    const marker="instance Panel000 = pattern::Panel(x: ",oldSource=pair.legacyFiles[0][1];
    const markerOffset=oldSource.indexOf(marker);
    assert(markerOffset>=0&&oldSource.slice(markerOffset+marker.length,markerOffset+marker.length+4)==="-180");
    const sourceStart=markerOffset+marker.length;
    const legacyAfter=oldSource.slice(0,sourceStart)+"-179"+oldSource.slice(sourceStart+4);
    const legacyConfig:CanvasOpenHostConfig={schemaVersion:CANVAS_OPEN_CAPTURE_SCHEMA_VERSION,runId:randomUUID(),resultPath,statusPath,mode,
      warmupCount:plan.warmups,measuredSampleCount:plan.measured,panelTimeoutMs:DEFAULT_CANVAS_OPEN_PANEL_TIMEOUT_MS,hostTimeoutMs,capturePairedGeometry:true,
      ...(plan.nativeSourceEdit?{pairedNativeSourceEdit:{start:sourceStart,oldText:"-180",newText:"-179",afterRootSha256:hash(legacyAfter),...(sourceOracle?{cycles:sourceOracle}:{})}}:{}),
      fixture:{id:"imported",hash:pair.legacyTrackerFixtureHash,kind:"imported",rootSourceSha256:hash(pair.legacyFiles[0][1]),
        expectedDependencyCount:1,minimumRuntimeElementCount:1000,minimumComputedGeometryCount:800,minimumDrawablePrimitiveCount:500}};
    let app:Awaited<ReturnType<typeof _electron.launch>>|undefined,windowContentSize:readonly number[]=[],observedResultAt:number|undefined;
    let launchedAt:number|undefined;
    const launch=async()=>{
      assert(launchedAt===undefined,"one launch per predeclared Host");
      launchedAt=now();
      app=await _electron.launch({executablePath:vscodeExecutable,args:["--new-window","--user-data-dir",profile,"--extensions-dir",extensions,
        "--extensionDevelopmentPath",extension,"--extensionTestsPath",join(root,"scripts/performance/pairedVscodeOpenHost.cjs"),
        "--skip-welcome","--skip-sessions-welcome","--skip-release-notes","--disable-workspace-trust",workspace],
        timeout:30000,env:{...process.env,NUINUICAD_RUST_EVALUATION_BINARY:nativeRelease,NUINUICAD_VSCODE_PAIRED_HOST_CONFIG:hostConfig,
          ...(side==="legacy"?{NUINUICAD_VSCODE_CANVAS_OPEN_CAPTURE_CONFIG:JSON.stringify(legacyConfig)}:{NUINUICAD_VSCODE_PAIRED_CAPTURE:"1"})}});
      const win=await app.firstWindow({timeout:30000});
      const cd=await win.context().newCDPSession(win);await cd.send("Emulation.setFocusEmulationEnabled",{enabled:true});
      // Same-Mac setup calibration from the initial protocol smoke:
      // legacy 1440x900 -> 393x777 Canvas, TS 1500x804 -> 423x677.
      // Different shell chrome needs different fixed content sizes.
      // Actual surface equality is mandatory; no sample is resized/retried.
      const requested=manifest.windowContentSize[side];
      windowContentSize=await app.evaluate(({BrowserWindow},size)=>{
        const target=BrowserWindow.getAllWindows().find((w:{isVisible:()=>boolean})=>w.isVisible())??BrowserWindow.getAllWindows()[0]!;
        target.setContentSize(size[0]!,size[1]!);return target.getContentSize();
      },requested);
      assert.deepEqual(windowContentSize,requested,"actual window did not adopt predeclared size");
      writeFileSync(viewportReady,"ready",{flag:"wx"});
      return app;
    };
    const evidenceDir=join(output,plan.id);mkdirSync(evidenceDir);
    const preserve=()=>{
      if(!existsSync(scratch))return;
      for(const p of [resultPath,statusPath,resultPath+".error.json",resultPath+".test-error.json",progressPath])
        if(existsSync(p))copyFileSync(p,join(evidenceDir,basename(p)));
      const oldOrNewSource=files.map(([name])=>[name,readFileSync(join(workspace,name),"utf8")] as const);
      writeFileSync(join(evidenceDir,"source-after.json"),JSON.stringify(oldOrNewSource,null,2));
      writeFileSync(join(evidenceDir,"driver.json"),JSON.stringify({windowContentSize,launchToResultMs:observedResultAt===undefined||launchedAt===undefined?null:observedResultAt-launchedAt},null,2));
      rmSync(scratch,{recursive:true,force:true});
    };
    const found=(p:string)=>{
      const present=existsSync(p);
      if(present&&p===resultPath&&observedResultAt===undefined)observedResultAt=now();
      return present;
    };
    try{
      let data:RawRun["data"];
      if(side==="legacy"){
        data=await runCanvasOpenHost({config:legacyConfig,repositoryPath:root,extensionPath:extension,workspaceRoot:workspace,
          rootFilePath:join(workspace,"imported-root.nui"),rustBinaryPath:nativeRelease,userDataPath:profile,extensionsPath:extensions},
          {launchHost:()=>{
            const running=launch();
            const exit=running.then(a=>new Promise<number>((res,rej)=>{
              const proc=a.process();if(proc.exitCode!==null)res(proc.exitCode);
              else{proc.once("exit",code=>res(code??1));proc.once("error",rej)}
            }));
            return {exit,terminate:()=>{void running.then(a=>a.close()).catch(()=>undefined)}};
          },fileExists:found,readFile:p=>readFileSync(p,"utf8"),now,delay,removeTempDirectory:preserve,cleanupPath:scratch});
      }else{
        await launch();
        const deadline=now()+hostTimeoutMs;
        while(!found(resultPath)&&now()<deadline)await delay(100);
        assert(found(resultPath),"TS actual Host did not provide result");
        data=JSON.parse(readFileSync(resultPath,"utf8")) as TsRun;
        assert.equal(data.status,"complete",JSON.stringify(data));
        await app?.close();app=undefined;
      }
      assert(observedResultAt!==undefined&&launchedAt!==undefined);
      const observedBuild=observedBuildFor(side);assert.deepEqual(observedBuild,beforeBuild);
      if(sourceOracle)assert.equal(fileHash(sourceOracle.oraclePath),sourceOracle.oracleSha256);
      rawRuns.push({run:plan,side,mode,observedBuild,data,driverElapsedToResultMs:observedResultAt-launchedAt,windowContentSize});
      writeFileSync(join(output,"raw-runs.json"),JSON.stringify(rawRuns,null,2));
    }catch(error){
      writeFileSync(join(evidenceDir,"failure.json"),JSON.stringify({error:String(error)},null,2));
      throw error;
    }finally{await app?.close().catch(()=>undefined);preserve()}
  }
  // Fail closed as a cohort: preserve the actual attempted Host/raw prefix,
  // mark the untouched planned slots unattempted, and produce no distributions.
  await executeOpeningPlan(runs,run,journal=>writeFileSync(join(output,"host-journal.json"),JSON.stringify(journal,null,2)));
  const cpus=os.cpus(),machine={platform:process.platform,arch:process.arch,osRelease:os.release(),cpuModel:cpus[0]?.model??"unknown",logicalCpuCount:cpus.length};
  const machineKey=randomUUID();
  const captures:PairedOperationCapture[]=[];
  for(const side of ["legacy","typescript"] as const){
    const trials:PairedOperationTrial[]=[];let surface:BenchmarkRenderSurface|undefined,userAgent:string|undefined;
    for(const run of rawRuns.filter(r=>r.side===side)){
      assert.deepEqual(run.windowContentSize,manifest.windowContentSize[side]);
      const after=JSON.parse(readFileSync(join(output,run.run.id,"source-after.json"),"utf8")) as [string,string][];
      assert.equal(sourceFingerprint(new Map(after)),pair.sourceSha256[side],"actual on-disk Source graph must remain unchanged during capture");
      const coldPhase:NonNullable<Extract<PairedOperationTrial,{status:"complete"}>["phases"]>=run.mode==="cold"?{"driver.launchToResultReceipt":{clock:"driver" as const,status:"complete" as const,ms:run.driverElapsedToResultMs}}:{};
      if(side==="legacy"){
        const data=run.data as CanvasOpenHostRunResult;
        assert(data.pairedSamples);
        assertOpeningRows(run.run,data.pairedSamples.map(p=>({phase:p.phase,index:p.sampleIndex})),data.pairedSourceCycles?.length??(data.pairedSourceEdit?1:0));
        for(const raw of data.pairedSamples){
          const s=openingPanelSlot(run.run,raw.phase,raw.sampleIndex),ordinal=manifest.schedule.findIndex(p=>p.side===side&&p.caseId===s.caseId&&p.phase===s.phase&&p.index===s.index);
          const geometrySha256=verifyImportedPairGeometry(raw.pairedGeometry.rows,pair.geometry);
          const recipeSha256=selectedCases.find(c=>c.id===s.caseId)!.recipeSha256;
          surface??=raw.renderSurface;userAgent??=raw.webviewUserAgent;
          assert.deepEqual(raw.renderSurface,surface);assert.equal(raw.webviewUserAgent,userAgent);
          assert(raw.identity.documentVersion!==null);
          const phases=Object.fromEntries(CANVAS_OPEN_PHASE_METRICS.map(metric=>[metric.phase,{clock:metric.clockOrigin,
            status:raw.phaseEvidence.completeness[metric.phase]??"missing",ms:raw.phaseEvidence.durationsMs[metric.phase]??null}]));
          const observedRustEvents=(name:string)=>{
            const observed=new Set(raw.phaseEvidence.host.events.filter(e=>e.name===name&&e.rustEvaluationRequestId!==null).map(e=>e.rustEvaluationRequestId));
            return observed.size||null;
          };
          trials.push({...s,ordinal,hostId:String(raw.hostPid),operationId:raw.openId,rawEvidenceSha256:hash(JSON.stringify(raw)),recipeSha256,status:"complete",
            inputOutcomes:["accepted"],sourceWrites:0,beforeSourceGraphSha256:pair.sourceSha256.legacy,afterSourceGraphSha256:pair.sourceSha256.legacy,
            beforeVersion:raw.identity.documentVersion,afterVersion:raw.identity.documentVersion,
            finalFrame:{token:raw.openId,current:true,sourceVersion:raw.identity.documentVersion,sourceGraphSha256:pair.sourceSha256.legacy,geometrySha256,surface:raw.renderSurface},
            milestones:{clock:"extension-host",input:0,firstResponse:raw.hostPhases.panelOpenToWebviewReadyMs,currentRaf:raw.hostElapsedMs,sourceCommit:null},
            counters:{
              legacyHostRustRequestsObserved:observedRustEvents("rustRequestReceived"),
              legacyHostRustResponsesDispatched:observedRustEvents("rustResponseDispatched")
            },phases:{...phases,...coldPhase}});
        }
        const edits=data.pairedSourceCycles??(data.pairedSourceEdit?[data.pairedSourceEdit]:[]);
        const plannedCycles=run.run.sourceCycles?pairedNativeSourceCycleSlots(run.run.sourceCycles):[];
        const original=data.pairedSamples.at(-1)!;let previous=original,previousEnd=-1;
        for(const [i,edit] of edits.entries()){
          const cycle=plannedCycles[i],s=cycle?cycleSlot(cycle):sourceSlot,reset=cycle?.direction==="reset";
          if(cycle){assert("direction" in edit&&"phase" in edit&&"index" in edit);assert.deepEqual({phase:edit.phase,index:edit.index,direction:edit.direction},cycle)}
          const beforeGraph=reset?pair.afterEdit.legacy:pair.sourceSha256.legacy,afterGraph=reset?pair.sourceSha256.legacy:pair.afterEdit.legacy;
          assert(edit.inputAt>=previousEnd);
          assert.equal(original.openId,edit.panelOpenId);assert.notEqual(edit.operationId,edit.panelOpenId);
          assert.equal(edit.frame.openId,edit.operationId);assert.equal(edit.frame.identity.documentVersion,edit.afterVersion);
          assert.equal(previous.identity.documentVersion,edit.beforeVersion);assert.equal(edit.sourceWrites,1);assert.equal(edit.afterVersion,edit.beforeVersion+1);
          assert.equal(sourceFingerprint(new Map(pair.legacyFiles.map(([path,text])=>[path,path==="imported-root.nui"?edit.bufferSourceText:text]))),afterGraph);
          const geometrySha256=verifyImportedPairGeometry(edit.frame.pairedGeometry.rows,reset?pair.geometry:pair.changedGeometry);
          assert.deepEqual(edit.frame.renderSurface,surface);assert.equal(edit.frame.webviewUserAgent,userAgent);
          const ordinal=manifest.schedule.findIndex(p=>p.side===side&&p.caseId===s.caseId&&p.phase===s.phase&&p.index===s.index);
          const recipeSha256=selectedCases.find(c=>c.id===s.caseId)!.recipeSha256;
          const observedRustEvents=(name:string)=>{
            const observed=new Set(edit.frame.phaseEvidence.host.events.filter(e=>e.name===name&&e.rustEvaluationRequestId!==null&&
              e.documentVersion===edit.afterVersion&&e.atMs>=edit.inputAt).map(e=>e.rustEvaluationRequestId));
            return observed.size||null;
          };
          trials.push({...s,ordinal,hostId:String(data.hostPid),operationId:edit.operationId,rawEvidenceSha256:hash(JSON.stringify(edit)),recipeSha256,status:"complete",
            inputOutcomes:["accepted"],sourceWrites:1,beforeSourceGraphSha256:beforeGraph,afterSourceGraphSha256:afterGraph,
            beforeVersion:edit.beforeVersion,afterVersion:edit.afterVersion,
            finalFrame:{token:edit.operationId,current:true,sourceVersion:edit.afterVersion,sourceGraphSha256:afterGraph,geometrySha256,surface:edit.frame.renderSurface},
            milestones:{clock:"extension-host",input:edit.inputAt,firstResponse:edit.firstResponseAt,sourceCommit:edit.sourceCommitAt,currentRaf:edit.frameAcceptedAt},
            counters:{legacyHostRustRequestsObserved:observedRustEvents("rustRequestReceived"),legacyHostRustResponsesDispatched:observedRustEvents("rustResponseDispatched")},
            phases:{"host.nativeEditorPromise":{clock:"extension-host",status:"complete",ms:edit.editorResultAt-edit.inputAt}}});
          previous=edit.frame;previousEnd=Math.max(edit.frameAcceptedAt,edit.editorResultAt);
        }
      }else{
        const data=run.data as TsRun;
        assertOpeningRows(run.run,data.opens,data.sourceEdits.length);
        for(const raw of data.opens){
          const s=openingPanelSlot(run.run,raw.phase,raw.index),ordinal=manifest.schedule.findIndex(p=>p.side===side&&p.caseId===s.caseId&&p.phase===s.phase&&p.index===s.index);
          assert.equal(raw.sourceFingerprint,pair.sourceSha256.typescript);
          const geometrySha256=verifyImportedPairGeometry(raw.geometry.rows,pair.geometry);
          const recipeSha256=selectedCases.find(c=>c.id===s.caseId)!.recipeSha256;
          surface??=raw.surface;userAgent??=raw.webviewUserAgent;
          assert.deepEqual(raw.surface,surface);assert.equal(raw.webviewUserAgent,userAgent);
          const frameToken=raw.documentId+":"+raw.generation;
          trials.push({...s,ordinal,hostId:String(data.hostPid),operationId:frameToken,rawEvidenceSha256:hash(JSON.stringify(raw)),recipeSha256,status:"complete",
            inputOutcomes:["accepted"],sourceWrites:0,beforeSourceGraphSha256:raw.sourceFingerprint,afterSourceGraphSha256:raw.sourceFingerprint,beforeVersion:raw.sourceVersion,afterVersion:raw.sourceVersion,
            finalFrame:{token:frameToken,current:true,sourceVersion:raw.sourceVersion,sourceGraphSha256:raw.sourceFingerprint,geometrySha256,surface:raw.surface},
            milestones:{clock:"extension-host",input:raw.hostPanelOpenedAt,firstResponse:raw.hostReadyAt,currentRaf:raw.hostAcceptedAt,sourceCommit:null},
            counters:{partEvaluations:raw.partEvaluations??null,partReuses:raw.partReuses??null,nativeConstructions:raw.nativeConstructions??null,
              workerTransportRequests:raw.workerTransportRequests??null,workerTransportResponses:raw.workerTransportResponses??null,
              previewArtifactPayloadBytes:raw.previewArtifactPayloadBytes??null,previewArtifactReferences:raw.previewArtifactReferences??null,previewArtifactSends:raw.previewArtifactSends??null},
            phases:{...coldPhase,"webview.drawToRaf":{clock:"webview",status:"complete",ms:raw.drawToRafMs},"host.commandToPanel":{clock:"extension-host",status:"complete",ms:raw.hostPanelOpenedAt-raw.commandAt}}});
        }
        const plannedCycles=run.run.sourceCycles?pairedNativeSourceCycleSlots(run.run.sourceCycles):[];
        const original=data.opens.at(-1)!;let previous=original,previousEnd=-1;
        for(const [i,edit] of data.sourceEdits.entries()){
          const cycle=plannedCycles[i],s=cycle?cycleSlot(cycle):sourceSlot,reset=cycle?.direction==="reset";
          if(cycle)assert.deepEqual({phase:edit.phase,index:edit.index,direction:edit.direction},cycle);
          const beforeGraph=reset?pair.afterEdit.typescript:pair.sourceSha256.typescript,afterGraph=reset?pair.sourceSha256.typescript:pair.afterEdit.typescript;
          assert.equal(edit.sourceFingerprint,afterGraph);assert(edit.inputAt>=previousEnd);
          const actualBuffer=new Map(pair.typescriptFiles.map(([path,text])=>[path,path==="imported-root.ts"?edit.bufferSourceText:text]));
          assert.equal(sourceFingerprint(actualBuffer),afterGraph,"actual unsaved buffer and unchanged dependency");
          const geometrySha256=verifyImportedPairGeometry(edit.geometry.rows,reset?pair.geometry:pair.changedGeometry);
          assert.equal(edit.sourceWrites,1);assert.equal(edit.afterVersion,edit.beforeVersion+1);
          assert.equal(edit.documentId,previous.documentId);assert(edit.generation>previous.generation);
          assert.equal(previous.sourceVersion,edit.beforeVersion);assert.equal(edit.sourceVersion,edit.afterVersion);
          assert.deepEqual(edit.surface,surface);assert.equal(edit.webviewUserAgent,userAgent);
          assert(edit.hostSourceFirstResponseAt!==undefined);
          const ordinal=manifest.schedule.findIndex(p=>p.side===side&&p.caseId===s.caseId&&p.phase===s.phase&&p.index===s.index),frameToken=edit.documentId+":"+edit.generation;
          const recipeSha256=selectedCases.find(c=>c.id===s.caseId)!.recipeSha256;
          trials.push({...s,ordinal,hostId:String(data.hostPid),operationId:frameToken,rawEvidenceSha256:hash(JSON.stringify(edit)),recipeSha256,status:"complete",
            inputOutcomes:["accepted"],sourceWrites:1,beforeSourceGraphSha256:beforeGraph,afterSourceGraphSha256:afterGraph,
            beforeVersion:edit.beforeVersion,afterVersion:edit.afterVersion,
            finalFrame:{token:frameToken,current:true,sourceVersion:edit.sourceVersion,sourceGraphSha256:edit.sourceFingerprint,geometrySha256,surface:edit.surface},
            milestones:{clock:"extension-host",input:edit.inputAt,firstResponse:edit.hostSourceFirstResponseAt,sourceCommit:edit.sourceCommitAt,currentRaf:edit.hostAcceptedAt},
            counters:{partEvaluations:edit.partEvaluations??null,partReuses:edit.partReuses??null,nativeConstructions:edit.nativeConstructions??null,
              workerTransportRequests:edit.workerTransportRequests??null,workerTransportResponses:edit.workerTransportResponses??null,
              previewArtifactPayloadBytes:edit.previewArtifactPayloadBytes??null,previewArtifactReferences:edit.previewArtifactReferences??null,previewArtifactSends:edit.previewArtifactSends??null},
            phases:{"host.nativeEditorPromise":{clock:"extension-host",status:"complete",ms:edit.editorResultAt-edit.inputAt},"webview.drawToRaf":{clock:"webview",status:"complete",ms:edit.drawToRafMs}}});
          previous=edit;previousEnd=Math.max(edit.hostAcceptedAt,edit.editorResultAt);
        }
      }
    }
    assert(surface&&userAgent);
    captures.push({schema:PAIRED_VSCODE_SCHEMA,side,manifestSha256:pairedManifestSha256(manifest),fixtureSourceSha256:pair.sourceSha256[side],fixtureEquivalenceSha256:pair.equivalenceSha256,
      ...rawRuns.find(r=>r.side===side)!.observedBuild,windowContentSize:manifest.windowContentSize[side],
      environment:{machine,machineKey,vscodeVersion:codeVersion[0]!,vscodeCommit:codeVersion[1]!,webviewUserAgent:userAgent,surface,theme:"Dark Modern",settingsSha256:hash(settings)},trials});
  }
  for(const capture of captures)writeFileSync(join(output,capture.side+".json"),JSON.stringify(capture,null,2),{flag:"wx"});
  const result=comparePairedVscodeOperations(manifest,captures[0],captures[1]);
  if(measurement){
    if(!result.comparable){
      writeFileSync(join(output,sourceCycles?"source-invalid.json":"opening-invalid.json"),JSON.stringify({comparable:false,cases:result.cases.map(c=>({id:c.id,comparable:c.comparable,legacy:c.legacy.problems,typescript:c.typescript.problems}))},null,2),{flag:"wx"});
      throw Error("paired opening measurement conditions or correctness differ");
    }
    writeFileSync(join(output,sourceCycles?"source-distribution.json":"opening-distribution.json"),JSON.stringify(result,null,2),{flag:"wx"});
    console.log(sourceCycles?"Paired native Source forward distribution complete; resets excluded from timing statistics.":"Paired opening distribution complete; repeated native Source and other operations remain unmeasured.");return;
  }
  // Smoke is protocol evidence only, retain the raw normalized observations
  // but do not publish n=1 comparison ratios as performance findings.
  writeFileSync(join(output,"smoke-correctness.json"),JSON.stringify({comparable:result.comparable,caseResults:result.cases.map(c=>({id:c.id,comparable:c.comparable,
    legacy:c.legacy.problems,typescript:c.typescript.problems})),pairedSourceEdit:result.cases.some(c=>c.id==="native-source-edit"&&c.comparable),...(sourceCycles?{pairedSourceReset:result.cases.some(c=>c.id==="native-source-reset"&&c.comparable)}:{})},null,2),{flag:"wx"});
  assert(result.comparable,"paired smoke conditions or correctness differ");
  console.log("Paired actual legacy/TS open and same-panel native Source smoke PASS; no distribution claim.");
}
void main().catch(error=>{console.error(error);process.exitCode=1});
