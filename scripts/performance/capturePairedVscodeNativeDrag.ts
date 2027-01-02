/** Actual ordinary native paired Cartesian drag. Single correctness smoke
 * and persistent warm cycles share the exact same native Host and gestures.
 * Representative distributions require the exact current protected main. */
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {execFileSync} from "node:child_process";
import {existsSync,mkdirSync,readFileSync,writeFileSync} from "node:fs";
import {dirname,join,resolve} from "node:path";
import {fileURLToPath} from "node:url";
import os from "node:os";
import {preparePairedDragFixture,PAIRED_DRAG_TARGET,PAIRED_DRAG_DELTA} from "./preparePairedDragFixture";
import {PAIRED_NATIVE_DRAG_PLAN} from "./pairedNativeDragProtocol";
import {assertProtectedMeasurementHead} from "./pairedOpeningPlan";
import {dragCohortPlan,dragCohortPersistent,executeNativeDragCohort,summarizeNativeDragMeasurement,validateNativeDragCohort,type DragCohortMode,type DragCohortResult} from "./pairedNativeDragCohort";
import {createPairedDragGeometryArchive,restoreDragEvidence} from "./pairedDragGeometryArchive";
import {openPairedNativeDragHost,pairedDragHostSettings,pairedDragViewport,pairedDragSurface,pairedDragWindowSizes,type PairedNativeDragHost} from "./pairedNativeDragHostDriver";

const root=resolve(dirname(fileURLToPath(import.meta.url)),"../..");
const sha=(bytes:string|Buffer)=>createHash("sha256").update(bytes).digest("hex");
const json=<T>(path:string):T=>JSON.parse(readFileSync(path,"utf8")) as T;
const save=(path:string,value:unknown)=>writeFileSync(path,JSON.stringify(value,null,2));
const git=(...args:string[])=>execFileSync("git",args,{cwd:root,encoding:"utf8"}).trim();
const protectedSha=()=>git("ls-remote","--exit-code","origin","refs/heads/main").split(/\s+/)[0]!;
export async function main(){
  const [arg,executable,nativeRelease,...extra]=process.argv.slice(2);
  const modes:Readonly<Record<string,DragCohortMode>>={"--diagnose-typescript":"diagnostic","--smoke-cycles":"cycle-smoke","--measure-cartesian":"measurement"};
  assert(arg&&executable&&nativeRelease&&(extra.length===0||extra.length===1&&modes[extra[0]!]!==undefined),"usage: tsx scripts/performance/capturePairedVscodeNativeDrag.ts <new-output> <VSCode Electron> <release evaluation_stdio> [--diagnose-typescript|--smoke-cycles|--measure-cartesian]");
  const mode=extra.length?modes[extra[0]!]!:"single-smoke",persistent=dragCohortPersistent(mode),measurement=mode==="measurement";
  const output=resolve(arg),extension=join(root,"vscode-extension"),wasm=join(extension,"dist/pattern-runtime/geometry.wasm");
  assert.equal(process.platform,"darwin");assert.equal(git("status","--porcelain"),"","capture requires clean exact HEAD");
  const build=()=>({commit:git("rev-parse","HEAD"),extension:sha(readFileSync(join(extension,"dist/extension.js"))),legacyWebview:sha(readFileSync(join(extension,"dist/webview.js"))),typescriptWebview:sha(readFileSync(join(extension,"dist/pattern-webview/webview.js"))),native:sha(readFileSync(nativeRelease)),wasm:sha(readFileSync(wasm))});
  const pinned=build(),fixture=preparePairedDragFixture(),protectedBase=git("merge-base",pinned.commit,"origin/main");
  if(measurement)assertProtectedMeasurementHead(pinned.commit,protectedSha());
  const verifyBuild=()=>{assert.deepEqual(build(),pinned);assert.equal(git("status","--porcelain"),"")};
  const product=json<{version:string;commit:string}>(resolve(dirname(executable),"../Resources/app/product.json"));
  const packageVersion=json<{version:string}>(resolve(dirname(executable),"../Resources/app/package.json")).version;
  assert(product.version===packageVersion&&/^[a-f0-9]{40}$/.test(product.commit));
  const cpus=os.cpus(),machine={platform:process.platform,arch:process.arch,osRelease:os.release(),cpuModel:cpus[0]?.model??"unknown",logicalCpuCount:cpus.length};
  mkdirSync(output);
  const manifest={schema:"paired-native-cartesian-drag-v1",purpose:measurement?"representative protected measurement":mode==="diagnostic"?"TypeScript cancellation diagnosis only, not a paired smoke":"correctness smoke only, no distribution",mode,scenario:"cartesian",build:pinned,cohort:measurement?{kind:"same-protected",protectedSha:pinned.commit}:{kind:"same-candidate-smoke",protectedBaseSha:protectedBase},
    code:product.version,codeCommit:product.commit,machine,settingsSha256:sha(pairedDragHostSettings),fixtureSourceSha256:fixture.sourceSha256,equivalenceSha256:fixture.equivalenceSha256,surface:pairedDragSurface,viewport:pairedDragViewport,viewportRecipe:"native Reset View if initial transform differs",windowSizes:pairedDragWindowSizes,schedule:dragCohortPlan(mode),pointerPlan:{...PAIRED_NATIVE_DRAG_PLAN,targetPath:"Motion.A",target:PAIRED_DRAG_TARGET,worldDelta:PAIRED_DRAG_DELTA},persistentHost:persistent,leanCapture:persistent,inputTransport:persistent?"offered-native-cdp":"sequential-playwright-mouse",realizedCadence:"measured separately; offered recipe does not imply equal delivered span",cancelObservationMs:1000};
  save(join(output,"manifest.json"),manifest);
  const archive=persistent?createPairedDragGeometryArchive(join(output,"geometry-chunks")):undefined;
  const results:DragCohortResult[]=[];
  try{
    const captured=await executeNativeDragCohort<DragCohortResult,PairedNativeDragHost>(mode,async side=>openPairedNativeDragHost({side,output,root,executable,nativeRelease,extension,fixture,persistent,archive,verifyBuild}),async(owner,slot)=>{
      const result=await owner.run(slot);results.push(result);save(join(output,"completed-results.json"),results);return result;
    },async(owner,completed)=>owner.close(completed),journal=>save(join(output,"journal.json"),journal));
    validateNativeDragCohort(mode,captured);verifyBuild();
    // Read back every raw artifact and every digest-addressed geometry chunk
    // before any statistics. No missing or substituted evidence is accepted.
    for(const result of captured){const path=join(output,persistent?`${result.slot.phase}-${result.slot.index}-${result.slot.side}`:result.slot.side),evidence=readFileSync(join(path,"evidence.json"));assert.equal(sha(evidence),result.evidenceSha256);
      for(const item of JSON.parse(evidence.toString("utf8")) as {name:string;sha256:string}[]){const raw=readFileSync(join(path,item.name));assert.equal(sha(raw),item.sha256);if(archive)restoreDragEvidence(JSON.parse(raw.toString("utf8")),archive);}}
    if(measurement){assertProtectedMeasurementHead(pinned.commit,protectedSha());save(join(output,"statistics.json"),summarizeNativeDragMeasurement(mode,captured));}
    save(join(output,"result.json"),{status:"complete",mode,slots:captured.length,statistics:measurement?"statistics.json":null});
  }catch(error){assert(!existsSync(join(output,"statistics.json")),"failed cohort must not produce statistics");save(join(output,"cohort-failure.json"),{error:String(error),completed:results.length});throw error;}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(error=>{console.error(error);process.exitCode=1});
