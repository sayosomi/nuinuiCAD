/** Correctness/protocol smoke, deliberately NOT a timing distribution. */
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
import { CANVAS_OPEN_CAPTURE_SCHEMA_VERSION,type CanvasOpenHostConfig,type CanvasOpenHostRunResult } from "../../src/performance/canvasOpenCapture";
import { CANVAS_OPEN_PHASE_METRICS } from "../../src/performance/canvasOpenPhaseTracker";
import { comparePairedVscodeOperations,pairedManifestSha256,PAIRED_VSCODE_SCHEMA,type PairedOperationManifest,type PairedOperationCapture,type PairedOperationTrial } from "./pairedVscodeOperations";
import type { BenchmarkRenderSurface } from "../../src/performance/benchmarkResultSchema";
import type { PairedCanvasGeometry } from "../../src/performance/pairedCanvasGeometryContract";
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
type TsSourceEdit=TsFrame&{inputAt:number;sourceCommitAt:number;editorResultAt:number;beforeVersion:number;afterVersion:number;sourceWrites:number;bufferSourceText:string};
type TsRun={status:"complete"|"failed";mode:Mode;hostPid:number;opens:TsFrame[];sourceEdits:TsSourceEdit[];error?:string};
type RawRun={side:Side;mode:Mode;observedBuild:PairedOperationManifest["build"][Side];data:CanvasOpenHostRunResult|TsRun;driverElapsedToResultMs:number;windowContentSize:readonly number[]};

async function main(){
  const [outputArg,vscodeExecutable,nativeRelease,...rest]=process.argv.slice(2);
  assert(outputArg&&vscodeExecutable&&nativeRelease&&!rest.length,
    "usage: tsx scripts/performance/capturePairedVscodeOpenSmoke.ts <new-output-dir> <VSCode executable> <verified release evaluation_stdio>");
  const output=resolve(outputArg);mkdirSync(output);
  const extension=join(root,"vscode-extension"),wasm=join(extension,"dist/pattern-runtime/geometry.wasm");
  assert(existsSync(wasm)&&existsSync(nativeRelease)&&existsSync(vscodeExecutable),"Build exact extension and verified release runtime artifacts before smoke");
  const commit=execFileSync("git",["rev-parse","HEAD"],{cwd:root,encoding:"utf8"}).trim();
  assert.equal(execFileSync("git",["status","--porcelain"],{cwd:root,encoding:"utf8"}).trim(),"","Smoke must identify a clean exact source commit");
  // The macOS Electron executable is not the Code CLI wrapper. Read the
  // installed bundle metadata directly; never launch the user's normal profile
  // merely to discover the version.
  assert.equal(process.platform,"darwin","This S1 smoke is calibrated for the approved Mac host");
  const appResources=resolve(dirname(vscodeExecutable),"../Resources/app");
  const product=JSON.parse(readFileSync(join(appResources,"product.json"),"utf8")) as {version?:string;commit?:string};
  const packageVersion=(JSON.parse(readFileSync(join(appResources,"package.json"),"utf8")) as {version?:string}).version;
  assert(product.version&&product.version===packageVersion&&product.commit&&/^[a-f0-9]{40}$/.test(product.commit));
  const codeVersion=[product.version,product.commit];
  const pair=preparePair();
  const cases:PairedOperationManifest["cases"]=[
    {id:"cold-first-panel",recipeSha256:hash("open imported first panel in independent Host"),geometrySha256:pair.geometrySha256,hostMode:"independent",clock:"extension-host",warmups:0,measured:1,inputOutcomes:["accepted"],sourceWrites:0,expectsNewFrame:true,
      source:{legacy:{beforeGraphSha256:pair.sourceSha256.legacy,afterGraphSha256:pair.sourceSha256.legacy},typescript:{beforeGraphSha256:pair.sourceSha256.typescript,afterGraphSha256:pair.sourceSha256.typescript}},requiredCounters:{legacy:[],typescript:[]}},
    {id:"warm-first-panel",recipeSha256:hash("open imported prime panel in warm cohort Host"),geometrySha256:pair.geometrySha256,hostMode:"persistent",clock:"extension-host",warmups:0,measured:1,inputOutcomes:["accepted"],sourceWrites:0,expectsNewFrame:true,
      source:{legacy:{beforeGraphSha256:pair.sourceSha256.legacy,afterGraphSha256:pair.sourceSha256.legacy},typescript:{beforeGraphSha256:pair.sourceSha256.typescript,afterGraphSha256:pair.sourceSha256.typescript}},requiredCounters:{legacy:[],typescript:[]}},
    {id:"warm-reopen",recipeSha256:hash("close and reopen imported panel in same Host"),geometrySha256:pair.geometrySha256,hostMode:"persistent",clock:"extension-host",warmups:1,measured:1,inputOutcomes:["accepted"],sourceWrites:0,expectsNewFrame:true,
      source:{legacy:{beforeGraphSha256:pair.sourceSha256.legacy,afterGraphSha256:pair.sourceSha256.legacy},typescript:{beforeGraphSha256:pair.sourceSha256.typescript,afterGraphSha256:pair.sourceSha256.typescript}},requiredCounters:{legacy:[],typescript:[]}},
    {id:"native-source-edit",recipeSha256:hash("same visible panel, actual native editor.edit Panel000 x -180 to -179, no save"),geometrySha256:pair.afterGeometrySha256,
      hostMode:"persistent",clock:"extension-host",warmups:0,measured:1,inputOutcomes:["accepted"],sourceWrites:1,expectsNewFrame:true,
      source:{legacy:{beforeGraphSha256:pair.sourceSha256.legacy,afterGraphSha256:pair.afterEdit.legacy},typescript:{beforeGraphSha256:pair.sourceSha256.typescript,afterGraphSha256:pair.afterEdit.typescript}},requiredCounters:{legacy:[],typescript:[]}}
  ];
  const slot=(phase:string,index:number,mode:Mode)=>({caseId:mode==="cold"?"cold-first-panel":phase==="prime"?"warm-first-panel":"warm-reopen",
    phase:phase==="warmup"?"warmup" as const:"measured" as const,index:phase==="prime"?0:index});
  const sourceSlot={caseId:"native-source-edit",phase:"measured" as const,index:0};
  const metadata={label:"correctness smoke, not representative latency",sourceCommitSha:commit,codeVersion,
    nativeReleaseSha256:fileHash(nativeRelease),wasmSha256:fileHash(wasm),
    extensionSha256:fileHash(join(extension,"dist/extension.js")),legacyWebviewSha256:fileHash(join(extension,"dist/webview.js")),
    typescriptWebviewSha256:fileHash(join(extension,"dist/pattern-webview/webview.js")),
    sourceSha256:pair.sourceSha256,equivalenceSha256:pair.equivalenceSha256,settingsSha256:hash(settings)};
  const protectedBaseSha=execFileSync("git",["merge-base",commit,"origin/main"],{cwd:root,encoding:"utf8"}).trim();
  assert(/^[a-f0-9]{40}$/.test(protectedBaseSha));
  const cohort:PairedOperationManifest["cohort"]=commit===protectedBaseSha?{kind:"same-protected",protectedSha:commit}:{kind:"same-candidate-smoke",protectedBaseSha};
  const build:PairedOperationManifest["build"]={
    legacy:{sourceCommitSha:commit,extensionBundleSha256:metadata.extensionSha256,webviewBundleSha256:metadata.legacyWebviewSha256,runtimeArtifactSha256:metadata.nativeReleaseSha256,runtimeBuild:"release"},
    typescript:{sourceCommitSha:commit,extensionBundleSha256:metadata.extensionSha256,webviewBundleSha256:metadata.typescriptWebviewSha256,runtimeArtifactSha256:metadata.wasmSha256,runtimeBuild:"release"}
  };
  const manifest:PairedOperationManifest={schema:PAIRED_VSCODE_SCHEMA,purpose:"smoke",cohort,build,expectedSurface:{cssWidthPx:423,cssHeightPx:677,backingWidthPx:423,backingHeightPx:677,devicePixelRatio:1},windowContentSize:{legacy:[1500,800],typescript:[1500,804]},fixture:{id:"imported-pair",equivalenceSha256:pair.equivalenceSha256,sourceSha256:pair.sourceSha256},cases,
    schedule:(["legacy","typescript"] as const).flatMap(side=>[{side,...slot("measured",0,"cold")},{side,...slot("prime",-1,"warm")},{side,...slot("warmup",0,"warm")},{side,...slot("measured",0,"warm")},{side,...sourceSlot}])};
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
  async function run(side:Side,mode:Mode){
    const beforeBuild=observedBuildFor(side);
    const scratch=mkdtempSync(join(process.platform==="darwin"?"/tmp":os.tmpdir(),"nui-paired-open-"));
    const workspace=join(scratch,"workspace"),profile=join(scratch,"profile"),extensions=join(scratch,"extensions");
    mkdirSync(workspace);mkdirSync(join(profile,"User"),{recursive:true});mkdirSync(extensions);
    writeFileSync(join(profile,"User/settings.json"),settings,{flag:"wx"});
    const files=side==="legacy"?pair.legacyFiles:pair.typescriptFiles;
    for(const [name,text] of files)writeFileSync(join(workspace,name),text,{flag:"wx"});
    const resultPath=join(scratch,"result.json"),statusPath=join(scratch,"status.json"),progressPath=join(scratch,"progress.json"),viewportReady=join(scratch,"viewport-ready");
    const hostConfig=join(scratch,"paired-host.json");
    writeFileSync(hostConfig,JSON.stringify({side,mode,workspace,resultPath,progressPath,viewportReady,beforeFingerprint:pair.sourceSha256.typescript,afterFingerprint:pair.afterEdit.typescript}),{flag:"wx"});
    const marker="instance Panel000 = pattern::Panel(x: ",oldSource=pair.legacyFiles[0][1];
    const markerOffset=oldSource.indexOf(marker);
    assert(markerOffset>=0&&oldSource.slice(markerOffset+marker.length,markerOffset+marker.length+4)==="-180");
    const sourceStart=markerOffset+marker.length;
    const legacyAfter=oldSource.slice(0,sourceStart)+"-179"+oldSource.slice(sourceStart+4);
    const legacyConfig:CanvasOpenHostConfig={schemaVersion:CANVAS_OPEN_CAPTURE_SCHEMA_VERSION,runId:randomUUID(),resultPath,statusPath,mode,
      warmupCount:mode==="warm"?1:0,measuredSampleCount:1,panelTimeoutMs:60000,hostTimeoutMs:120000,capturePairedGeometry:true,
      ...(mode==="warm"?{pairedNativeSourceEdit:{start:sourceStart,oldText:"-180",newText:"-179",afterRootSha256:hash(legacyAfter)}}:{}),
      fixture:{id:"imported",hash:pair.legacyTrackerFixtureHash,kind:"imported",rootSourceSha256:hash(pair.legacyFiles[0][1]),
        expectedDependencyCount:1,minimumRuntimeElementCount:1000,minimumComputedGeometryCount:800,minimumDrawablePrimitiveCount:500}};
    let app:Awaited<ReturnType<typeof _electron.launch>>|undefined,windowContentSize:readonly number[]=[],observedResultAt:number|undefined;
    const launchedAt=now();
    const launch=async()=>{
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
    const evidenceDir=join(output,side+"-"+mode);mkdirSync(evidenceDir);
    const preserve=()=>{
      if(!existsSync(scratch))return;
      for(const p of [resultPath,statusPath,resultPath+".error.json",resultPath+".test-error.json",progressPath])
        if(existsSync(p))copyFileSync(p,join(evidenceDir,basename(p)));
      const oldOrNewSource=files.map(([name])=>[name,readFileSync(join(workspace,name),"utf8")] as const);
      writeFileSync(join(evidenceDir,"source-after.json"),JSON.stringify(oldOrNewSource,null,2));
      writeFileSync(join(evidenceDir,"driver.json"),JSON.stringify({windowContentSize,launchToResultMs:observedResultAt===undefined?null:observedResultAt-launchedAt},null,2));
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
        const deadline=now()+120000;
        while(!found(resultPath)&&now()<deadline)await delay(100);
        assert(found(resultPath),"TS actual Host did not provide result");
        data=JSON.parse(readFileSync(resultPath,"utf8")) as TsRun;
        assert.equal(data.status,"complete",JSON.stringify(data));
        await app?.close();app=undefined;
      }
      assert(observedResultAt!==undefined);
      const observedBuild=observedBuildFor(side);assert.deepEqual(observedBuild,beforeBuild);
      rawRuns.push({side,mode,observedBuild,data,driverElapsedToResultMs:observedResultAt-launchedAt,windowContentSize});
      writeFileSync(join(output,"raw-runs.json"),JSON.stringify(rawRuns,null,2));
    }catch(error){
      writeFileSync(join(evidenceDir,"failure.json"),JSON.stringify({error:String(error)},null,2));
      throw error;
    }finally{await app?.close().catch(()=>undefined);preserve()}
  }
  // Smoke protocol: independently cold Host and one warm prime/warmup/sample
  // per side. Do not use these n=1 results as distribution claims.
  for(const side of ["legacy","typescript"] as const)for(const mode of ["cold","warm"] as const)await run(side,mode);
  const cpus=os.cpus(),machine={platform:process.platform,arch:process.arch,osRelease:os.release(),cpuModel:cpus[0]?.model??"unknown",logicalCpuCount:cpus.length};
  const machineKey=randomUUID();
  const captures:PairedOperationCapture[]=[];
  for(const side of ["legacy","typescript"] as const){
    const trials:PairedOperationTrial[]=[];let surface:BenchmarkRenderSurface|undefined,userAgent:string|undefined;
    for(const run of rawRuns.filter(r=>r.side===side)){
      assert.deepEqual(run.windowContentSize,manifest.windowContentSize[side]);
      const after=JSON.parse(readFileSync(join(output,side+"-"+run.mode,"source-after.json"),"utf8")) as [string,string][];
      assert.equal(sourceFingerprint(new Map(after)),pair.sourceSha256[side],"actual on-disk Source graph must remain unchanged in unsaved-edit smoke");
      if(side==="legacy"){
        const data=run.data as CanvasOpenHostRunResult;
        assert(data.pairedSamples);
        for(const raw of data.pairedSamples){
          const s=slot(raw.phase,raw.sampleIndex,run.mode),ordinal=manifest.schedule.findIndex(p=>p.side===side&&p.caseId===s.caseId&&p.phase===s.phase&&p.index===s.index);
          const geometrySha256=verifyImportedPairGeometry(raw.pairedGeometry.rows,pair.geometry);
          const recipeSha256=cases.find(c=>c.id===s.caseId)!.recipeSha256;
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
            },phases});
        }
        const edit=data.pairedSourceEdit;
        assert.equal(!!edit,run.mode==="warm","exact planned legacy native Source attempt count");
        if(edit){
          const previous=data.pairedSamples.at(-1)!;
          assert.equal(previous.openId,edit.panelOpenId);assert.notEqual(edit.operationId,edit.panelOpenId);
          assert.equal(edit.frame.openId,edit.operationId);assert.equal(edit.frame.identity.documentVersion,edit.afterVersion);
          assert.equal(previous.identity.documentVersion,edit.beforeVersion);assert.equal(edit.sourceWrites,1);assert.equal(edit.afterVersion,edit.beforeVersion+1);
          assert.equal(sourceFingerprint(new Map(pair.legacyFiles.map(([path,text])=>[path,path==="imported-root.nui"?edit.bufferSourceText:text]))),pair.afterEdit.legacy);
          const geometrySha256=verifyImportedPairGeometry(edit.frame.pairedGeometry.rows,pair.changedGeometry);
          assert.deepEqual(edit.frame.renderSurface,surface);assert.equal(edit.frame.webviewUserAgent,userAgent);
          const ordinal=manifest.schedule.findIndex(p=>p.side===side&&p.caseId===sourceSlot.caseId);
          const recipeSha256=cases.find(c=>c.id===sourceSlot.caseId)!.recipeSha256;
          const observedRustEvents=(name:string)=>{
            const observed=new Set(edit.frame.phaseEvidence.host.events.filter(e=>e.name===name&&e.rustEvaluationRequestId!==null&&
              e.documentVersion===edit.afterVersion&&e.atMs>=edit.inputAt).map(e=>e.rustEvaluationRequestId));
            return observed.size||null;
          };
          trials.push({...sourceSlot,ordinal,hostId:String(data.hostPid),operationId:edit.operationId,rawEvidenceSha256:hash(JSON.stringify(edit)),recipeSha256,status:"complete",
            inputOutcomes:["accepted"],sourceWrites:1,beforeSourceGraphSha256:pair.sourceSha256.legacy,afterSourceGraphSha256:pair.afterEdit.legacy,
            beforeVersion:edit.beforeVersion,afterVersion:edit.afterVersion,
            finalFrame:{token:edit.operationId,current:true,sourceVersion:edit.afterVersion,sourceGraphSha256:pair.afterEdit.legacy,geometrySha256,surface:edit.frame.renderSurface},
            milestones:{clock:"extension-host",input:edit.inputAt,firstResponse:edit.firstResponseAt,sourceCommit:edit.sourceCommitAt,currentRaf:edit.frameAcceptedAt},
            counters:{legacyHostRustRequestsObserved:observedRustEvents("rustRequestReceived"),legacyHostRustResponsesDispatched:observedRustEvents("rustResponseDispatched")},
            phases:{"host.nativeEditorPromise":{clock:"extension-host",status:"complete",ms:edit.editorResultAt-edit.inputAt}}});
        }
      }else{
        const data=run.data as TsRun;
        assert.equal(data.sourceEdits.length,run.mode==="warm"?1:0,"exact planned TS native Source attempt count");
        for(const raw of data.opens){
          const s=slot(raw.phase,raw.index,run.mode),ordinal=manifest.schedule.findIndex(p=>p.side===side&&p.caseId===s.caseId&&p.phase===s.phase&&p.index===s.index);
          assert.equal(raw.sourceFingerprint,pair.sourceSha256.typescript);
          const geometrySha256=verifyImportedPairGeometry(raw.geometry.rows,pair.geometry);
          const recipeSha256=cases.find(c=>c.id===s.caseId)!.recipeSha256;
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
            phases:{"webview.drawToRaf":{clock:"webview",status:"complete",ms:raw.drawToRafMs},"host.commandToPanel":{clock:"extension-host",status:"complete",ms:raw.hostPanelOpenedAt-raw.commandAt}}});
        }
        for(const edit of data.sourceEdits){
          assert.equal(edit.sourceFingerprint,pair.afterEdit.typescript);
          const actualBuffer=new Map(pair.typescriptFiles.map(([path,text])=>[path,path==="imported-root.ts"?edit.bufferSourceText:text]));
          assert.equal(sourceFingerprint(actualBuffer),pair.afterEdit.typescript,"actual unsaved buffer and unchanged dependency");
          const geometrySha256=verifyImportedPairGeometry(edit.geometry.rows,pair.changedGeometry);
          assert.equal(edit.sourceWrites,1);assert.equal(edit.afterVersion,edit.beforeVersion+1);
          const previous=data.opens.at(-1)!;
          assert.equal(edit.documentId,previous.documentId);assert(edit.generation>previous.generation);
          assert.equal(previous.sourceVersion,edit.beforeVersion);assert.equal(edit.sourceVersion,edit.afterVersion);
          assert.deepEqual(edit.surface,surface);assert.equal(edit.webviewUserAgent,userAgent);
          assert(edit.hostSourceFirstResponseAt!==undefined);
          const ordinal=manifest.schedule.findIndex(p=>p.side===side&&p.caseId===sourceSlot.caseId),frameToken=edit.documentId+":"+edit.generation;
          const recipeSha256=cases.find(c=>c.id===sourceSlot.caseId)!.recipeSha256;
          trials.push({...sourceSlot,ordinal,hostId:String(data.hostPid),operationId:frameToken,rawEvidenceSha256:hash(JSON.stringify(edit)),recipeSha256,status:"complete",
            inputOutcomes:["accepted"],sourceWrites:1,beforeSourceGraphSha256:pair.sourceSha256.typescript,afterSourceGraphSha256:pair.afterEdit.typescript,
            beforeVersion:edit.beforeVersion,afterVersion:edit.afterVersion,
            finalFrame:{token:frameToken,current:true,sourceVersion:edit.sourceVersion,sourceGraphSha256:edit.sourceFingerprint,geometrySha256,surface:edit.surface},
            milestones:{clock:"extension-host",input:edit.inputAt,firstResponse:edit.hostSourceFirstResponseAt,sourceCommit:edit.sourceCommitAt,currentRaf:edit.hostAcceptedAt},
            counters:{partEvaluations:edit.partEvaluations??null,partReuses:edit.partReuses??null,nativeConstructions:edit.nativeConstructions??null,
              workerTransportRequests:edit.workerTransportRequests??null,workerTransportResponses:edit.workerTransportResponses??null,
              previewArtifactPayloadBytes:edit.previewArtifactPayloadBytes??null,previewArtifactReferences:edit.previewArtifactReferences??null,previewArtifactSends:edit.previewArtifactSends??null},
            phases:{"host.nativeEditorPromise":{clock:"extension-host",status:"complete",ms:edit.editorResultAt-edit.inputAt},"webview.drawToRaf":{clock:"webview",status:"complete",ms:edit.drawToRafMs}}});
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
  // Smoke is protocol evidence only, retain the raw normalized observations
  // but do not publish n=1 comparison ratios as performance findings.
  writeFileSync(join(output,"smoke-correctness.json"),JSON.stringify({comparable:result.comparable,caseResults:result.cases.map(c=>({id:c.id,comparable:c.comparable,
    legacy:c.legacy.problems,typescript:c.typescript.problems})),pairedSourceEdit:result.cases.some(c=>c.id==="native-source-edit"&&c.comparable)},null,2),{flag:"wx"});
  assert(result.comparable,"paired smoke conditions or correctness differ");
  console.log("Paired actual legacy/TS open and same-panel native Source smoke PASS; no distribution claim.");
}
void main().catch(error=>{console.error(error);process.exitCode=1});
