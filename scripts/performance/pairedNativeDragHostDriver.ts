import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import {existsSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync,renameSync,rmSync,copyFileSync,realpathSync} from "node:fs";
import {join,basename} from "node:path";
import {_electron,type Locator} from "playwright";
import {sourceFingerprint} from "../../packages/pattern-runtime/src/source-fingerprint";
import type {PairedNativeDragHostInteractionStatus} from "../../vscode-extension/src/pairedNativeDragHostObservation";
import type {PairedDragBrowserCaptureReader} from "../../src/performance/pairedDragBrowserObserver";
import {preparePairedDragFixture,verifyPairedDragReleaseSource,PAIRED_DRAG_TARGET,PAIRED_DRAG_DELTA} from "./preparePairedDragFixture";
import {analyzeNativeDrag,verifyPairedDragRows,verifyCancelledNativeDrag,type NativeDragRaw,type UnboundFormalDragFrame} from "./pairedNativeDragProtocol";
import {installPairedOuterFocusTrace} from "./pairedOuterFocusTrace";
import {calibrateNativeDragPointer} from "./pairedNativeDragCalibration";
import {streamNativeDragPointer,streamOfferedNativeDragPointer,cdpNativePointerTransport,type PointerDispatchReceipt,type PointerStreamAbortReceipt} from "./pairedNativePointerStream";
import {browserPaintFrame,pairedDragSourceReceipts,firstCurrentFormalDragFrame,pairedNativeDragInteractionReady,type DragHostSnapshot} from "./pairedNativeDragReceipt";
import {packDragEvidence,type PairedDragGeometryArchive} from "./pairedDragGeometryArchive";
import type {DragCohortSide,DragCohortSlot,DragCohortResult,DragBackendCounters} from "./pairedNativeDragCohort";

const sha=(text:string|Buffer)=>createHash("sha256").update(text).digest("hex");
const json=<T>(path:string):T=>JSON.parse(readFileSync(path,"utf8")) as T;
const delay=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms));
const save=(path:string,value:unknown)=>writeFileSync(path,JSON.stringify(value,null,2));
const atomic=(path:string,value:unknown)=>{save(path+".tmp",value);renameSync(path+".tmp",path)};
export const pairedDragHostSettings=JSON.stringify({"workbench.startupEditor":"none","workbench.colorTheme":"Dark Modern","window.menuStyle":"custom","security.workspace.trust.enabled":false,"nuinuiCAD.canvas.grid.snapEnabled":false});
export const pairedDragViewport={zoom:1,panX:0,panY:0};
export const pairedDragSurface={cssWidthPx:423,cssHeightPx:677,backingWidthPx:423,backingHeightPx:677,devicePixelRatio:1};
export const pairedDragWindowSizes={legacy:[1500,800],typescript:[1500,804]} as const;
type Settled=NonNullable<ReturnType<PairedDragBrowserCaptureReader["settled"]>>;
export type PairedNativeDragHost={run:(slot:DragCohortSlot)=>Promise<DragCohortResult>;close:(completed:boolean)=>Promise<void>};
type Options={side:DragCohortSide;output:string;root:string;executable:string;nativeRelease:string;extension:string;fixture:ReturnType<typeof preparePairedDragFixture>;persistent:boolean;archive?:PairedDragGeometryArchive;verifyBuild:()=>void};
async function installOuterFocusTrace(locator:Locator){await locator.evaluate(installPairedOuterFocusTrace);return ()=>locator.evaluate(el=>(el.ownerDocument.defaultView as unknown as {__nuiPairedDragOuterFocus?:unknown[]}).__nuiPairedDragOuterFocus)}
const exactViewport=(frame:Settled)=>frame.zoom===pairedDragViewport.zoom&&frame.viewport.panX===pairedDragViewport.panX&&frame.viewport.panY===pairedDragViewport.panY;
function assertPhysicalRoot(snapshot:DragHostSnapshot){assert.equal(snapshot.aliasChanges.length,0);assert.deepEqual(snapshot.physicalRootDocuments,[{documentUri:snapshot.documentUri,version:snapshot.version,text:snapshot.text,dirty:snapshot.dirty}]);}

export async function openPairedNativeDragHost(options:Options):Promise<PairedNativeDragHost>{
  const {side,output,root,executable,nativeRelease,extension,fixture,persistent,archive,verifyBuild}=options;
  const hostEvidence=join(output,persistent?`${side}-host`:side);mkdirSync(hostEvidence);
  const scratch=realpathSync(mkdtempSync("/tmp/nui-paired-drag-")),workspace=join(scratch,"workspace"),profile=join(scratch,"profile"),extensions=join(scratch,"extensions");
  mkdirSync(workspace);mkdirSync(join(profile,"User"),{recursive:true});mkdirSync(extensions);writeFileSync(join(profile,"User/settings.json"),pairedDragHostSettings,{flag:"wx"});
  const files=side==="legacy"?fixture.legacyFiles:fixture.typescriptFiles;for(const [name,text] of files)writeFileSync(join(workspace,name),text,{flag:"wx"});
  const config={side,workspace,rootFile:files[0][0],viewportReady:join(scratch,"viewport-ready"),openedPath:join(scratch,"opened.json"),requestPath:join(scratch,"request.json"),responsePath:join(scratch,"response.json"),failurePath:join(scratch,"failure.json"),idleTimeoutMs:120000};
  const hostConfig=join(scratch,"host.json");save(hostConfig,config);
  let app:Awaited<ReturnType<typeof _electron.launch>>|undefined,finished=false;
  const preserve=()=>{for(const path of [hostConfig,config.openedPath,config.requestPath,config.responsePath,config.failurePath])if(existsSync(path))copyFileSync(path,join(hostEvidence,basename(path)));save(join(hostEvidence,"disk-after.json"),files.map(([name])=>[name,readFileSync(join(workspace,name),"utf8")]));rmSync(scratch,{recursive:true,force:true});};
  const wait=async<T>(probe:()=>Promise<T|undefined>,label:string,timeout=60000):Promise<T>=>{const deadline=performance.now()+timeout;while(performance.now()<deadline){if(existsSync(config.failurePath))throw Error(JSON.stringify(json(config.failurePath)));const value=await probe();if(value!==undefined)return value;await delay(50);}throw Error(label);};
  let sequence=0;
  const command=async(action:"snapshot"|"undo"|"finish"|"diagnostics",payload:Record<string,unknown>={})=>{const id=++sequence;atomic(config.requestPath,{sequence:id,action,...payload});return wait(async()=>{if(!existsSync(config.responsePath))return;const result=json<DragHostSnapshot&{sequence:number}>(config.responsePath);return result.sequence===id?result:undefined},`native Host ${action}`,action==="diagnostics"?5000:60000);};
  const readHostInteraction=async()=>{
    const id=++sequence;atomic(config.requestPath,{sequence:id,action:"interaction"});const response=await wait(async()=>{if(!existsSync(config.responsePath))return;const value=json<{sequence:number;status?:PairedNativeDragHostInteractionStatus}>(config.responsePath);return value.sequence===id?value:undefined},"actual Host interaction status",5000);return response.status;
  };
  try{
    verifyBuild();
    app=await _electron.launch({executablePath:executable,args:["--new-window","--user-data-dir",profile,"--extensions-dir",extensions,"--extensionDevelopmentPath",extension,"--extensionTestsPath",join(root,"scripts/performance/pairedNativeDragHost.cjs"),"--skip-welcome","--skip-sessions-welcome","--skip-release-notes","--disable-workspace-trust",workspace],timeout:30000,env:{...process.env,NUINUICAD_RUST_EVALUATION_BINARY:nativeRelease,NUINUICAD_VSCODE_PAIRED_DRAG_CAPTURE:"1",NUINUICAD_VSCODE_PAIRED_DRAG_LEAN_CAPTURE:persistent?"1":"0",NUINUICAD_VSCODE_PAIRED_DRAG_HOST_CONFIG:hostConfig}});
    const window=await app.firstWindow({timeout:30000});const cdp=await window.context().newCDPSession(window);await cdp.send("Emulation.setFocusEmulationEnabled",{enabled:true});
    const requested=pairedDragWindowSizes[side];const contentSize=await app.evaluate(({BrowserWindow},size)=>{const w=BrowserWindow.getAllWindows().find((w:{isVisible:()=>boolean})=>w.isVisible())??BrowserWindow.getAllWindows()[0]!;w.setContentSize(size[0],size[1]);return w.getContentSize()},requested);
    assert.deepEqual(contentSize,requested);writeFileSync(config.viewportReady,"ready",{flag:"wx"});
    const opened=await wait(async()=>existsSync(config.openedPath)?json<DragHostSnapshot>(config.openedPath):undefined,"ordinary Open command");assert.equal(opened.text,files[0][1]);assertPhysicalRoot(opened);
    const frame=window.frameLocator("iframe.webview").frameLocator("iframe#active-frame"),canvas=frame.locator("canvas");await canvas.waitFor({state:"visible",timeout:60000});
    const reader=()=>canvas.evaluate(el=>{const capture=(el.ownerDocument.defaultView as unknown as {__nuiPairedNativeDrag?:PairedDragBrowserCaptureReader}).__nuiPairedNativeDrag;return capture?{documentId:capture.documentId,userAgent:el.ownerDocument.defaultView?.navigator.userAgent}:undefined});
    const identity=await wait(reader,"actual Webview document identity");assert(identity.documentId&&identity.userAgent);
    const checkIdentity=async()=>assert.deepEqual(await reader(),identity,"persistent actual Webview document identity changed");
    const current=async(version:number,afterInput=false)=>wait(async()=>{
      const observed=await canvas.evaluate((el,version)=>{const capture=(el.ownerDocument.defaultView as unknown as {__nuiPairedNativeDrag?:PairedDragBrowserCaptureReader}).__nuiPairedNativeDrag;const accepted=capture?.settled();return {accepted:accepted?.sourceVersion===version?accepted:undefined,cancellation:capture?.diagnostics().lastNotifiedCancellation}},version);
      if(observed.accepted)return observed.accepted;if(afterInput&&observed.cancellation)throw Error(`actual native drag cancelled: ${JSON.stringify(observed.cancellation)}`);return undefined;
    },"exact current formal next-rAF");
    const readBrowser=()=>canvas.evaluate(el=>(el.ownerDocument.defaultView as unknown as {__nuiPairedNativeDrag?:PairedDragBrowserCaptureReader}).__nuiPairedNativeDrag?.snapshot());
    const readDiagnostics=()=>canvas.evaluate(el=>({capture:(el.ownerDocument.defaultView as unknown as {__nuiPairedNativeDrag?:PairedDragBrowserCaptureReader}).__nuiPairedNativeDrag?.diagnostics(),status:el.ownerDocument.querySelector('[role="status"]')?.textContent,alert:el.ownerDocument.querySelector('[role="alert"]')?.textContent,visibility:el.ownerDocument.visibilityState}));
    const hash=(rootText:string)=>sourceFingerprint(new Map([[files[0][0],rootText],files[1]]));
    const oracle={scenario:"cartesian" as const,initialSourceSha256:fixture.sourceSha256[side],geometryAt:(delta:{x:number;y:number})=>fixture.geometryAt("cartesian",delta),verifyReleaseSource:(delta:{x:number;y:number},before:string,after:string)=>verifyPairedDragReleaseSource(side,"cartesian",delta,before,after)};
    let expected=opened;
    save(join(hostEvidence,"identity.json"),{hostPid:opened.hostPid,documentUri:opened.documentUri,documentId:identity.documentId,webviewUserAgent:identity.userAgent,contentSize});
    return {
      async run(slot){
        assert.equal(slot.side,side);assert(!finished);verifyBuild();await checkIdentity();
        const evidence=persistent?join(output,`${slot.phase}-${slot.index}-${side}`):hostEvidence;if(persistent)mkdirSync(evidence);
        const dispatches:PointerDispatchReceipt[]=[],partial:Record<string,unknown>={contentSize,opened,identity};let abort:PointerStreamAbortReceipt|undefined;
        let readOuterFocus:(()=>Promise<unknown>)|undefined;
        const evidenceFiles:{name:string;sha256:string}[]=[];
        const put=(name:string,value:unknown)=>{const bytes=JSON.stringify(archive?packDragEvidence(value,archive):value,null,2);writeFileSync(join(evidence,name),bytes);evidenceFiles.push({name,sha256:sha(bytes)})};
        try{
          // Focus setup is outside the gesture. Both real per-side focus
          // owners are proved, never restored after native pointer down.
          const focusSurface=side==="legacy"?frame.locator('[data-canvas-viewport="true"]'):canvas;assert.equal(await focusSurface.count(),1);await window.bringToFront();await focusSurface.focus();
          partial.focusOwner=side==="legacy"?"legacy-viewport":"typescript-canvas";
          const workbenchFrame=window.locator("iframe.webview"),wrapperFrame=window.frameLocator("iframe.webview").locator("iframe#active-frame");
          const focusOwner=(locator:Locator)=>locator.evaluate(el=>({active:el.ownerDocument.activeElement===el,focused:el.ownerDocument.hasFocus()}));
          const focusChain=await wait(async()=>{const outer=await focusOwner(workbenchFrame),wrapper=await focusOwner(wrapperFrame),inner=await focusOwner(focusSurface);partial.lastFocusChain={outer,wrapper,inner};return outer.active&&outer.focused&&wrapper.active&&inner.active&&inner.focused?{outer,wrapper,inner}:undefined},"actual workbench and Webview focus ownership",5000);partial.focusChain=focusChain;
          const before=await command("snapshot");partial.before=before;assertPhysicalRoot(before);assert.equal(before.hostPid,expected.hostPid);assert.equal(before.documentUri,expected.documentUri);assert.equal(before.version,expected.version);assert.equal(before.text,opened.text);assert.deepEqual(before.changes,expected.changes);assert.deepEqual(before.requests,expected.requests);assert.deepEqual(before.undos,expected.undos);
          const initialBeforeCalibration=await current(before.version);partial.initialBeforeCalibration=initialBeforeCalibration;assert.deepEqual(initialBeforeCalibration.surface,pairedDragSurface);assert(verifyPairedDragRows(initialBeforeCalibration.geometry.rows,fixture.initial));
          if(!exactViewport(initialBeforeCalibration)){await frame.locator('[data-command-id="resetCanvasView"]').click();await focusSurface.focus()}
          const initial=exactViewport(initialBeforeCalibration)?initialBeforeCalibration:await wait(async()=>{const candidate=await current(before.version);return candidate.at>initialBeforeCalibration.at&&exactViewport(candidate)?candidate:undefined},"actual native Reset View formal repaint");
          partial.initial=initial;assert.deepEqual(initial.surface,pairedDragSurface);assert(verifyPairedDragRows(initial.geometry.rows,fixture.initial));assert(exactViewport(initial));
          const confirmedFocus={outer:await focusOwner(workbenchFrame),wrapper:await focusOwner(wrapperFrame),inner:await focusOwner(focusSurface)};assert(confirmedFocus.outer.active&&confirmedFocus.outer.focused&&confirmedFocus.wrapper.active&&confirmedFocus.inner.active&&confirmedFocus.inner.focused);partial.focusChain=confirmedFocus;
          const canvasBox=await canvas.boundingBox(),localBox=await canvas.evaluate(el=>{const b=el.getBoundingClientRect(),bitmap=el as unknown as {width:number;height:number};return {x:b.x,y:b.y,width:b.width,height:b.height,clientWidth:el.clientWidth,clientHeight:el.clientHeight,backingWidth:bitmap.width,backingHeight:bitmap.height}});partial.pointerCalibration={canvasBox,localBox};assert(canvasBox);
          const {driverPageOrigin,start,end}=calibrateNativeDragPointer(canvasBox,localBox,initial.surface,{zoom:initial.zoom,...initial.viewport},PAIRED_DRAG_TARGET,PAIRED_DRAG_DELTA);partial.pointerCalibration={canvasBox,localBox,start,end,driverPageOrigin};
          const outerTrace=await installOuterFocusTrace(workbenchFrame),wrapperTrace=await installOuterFocusTrace(wrapperFrame);readOuterFocus=async()=>({workbench:await outerTrace(),wrapper:await wrapperTrace()});
          if(side==="typescript"){
            // Native editor Undo can leave the Canvas activation IPC pending.
            // Prove actual Host and Webview agree on the current ordinary
            // interaction epoch before down; never restore focus once held.
            const observations:unknown[]=[];partial.interactionPreflight=observations;
            await wait(async()=>{
              const host=await readHostInteraction(),browser=await canvas.evaluate(el=>(el.ownerDocument.defaultView as unknown as {__nuiPairedNativeDrag?:PairedDragBrowserCaptureReader}).__nuiPairedNativeDrag?.diagnostics().latestNumericInteraction);
              observations.push({host,browser});
              return pairedNativeDragInteractionReady(host,browser,before)?{host,browser}:undefined;
            },"actual Host and Webview current numeric interaction epoch",5000);
          }
          const finalFocus={outer:await focusOwner(workbenchFrame),wrapper:await focusOwner(wrapperFrame),inner:await focusOwner(focusSurface)};assert(finalFocus.outer.active&&finalFocus.outer.focused&&finalFocus.wrapper.active&&finalFocus.inner.active&&finalFocus.inner.focused);partial.focusChain=finalFocus;
          const gesture=randomUUID(),armed=await canvas.evaluate((el,arm)=>(el.ownerDocument.defaultView as unknown as {__nuiPairedNativeDrag?:PairedDragBrowserCaptureReader}).__nuiPairedNativeDrag?.arm(arm),{gesture,targetPath:"Motion.A",sourceVersion:before.version});assert(armed);
          const streamOptions={terminal:slot.operation==="cancel"?"native-cancel" as const:"native-release" as const,cancelBeforeRelease:()=>window.keyboard.press("Escape"),onDispatch:(d:PointerDispatchReceipt)=>dispatches.push(d),onAbort:(a:PointerStreamAbortReceipt)=>{abort=a}};
          const driver=persistent?await streamOfferedNativeDragPointer(cdpNativePointerTransport(cdp),start,end,streamOptions):await streamNativeDragPointer(window.mouse,start,end,streamOptions);partial.driver=driver;
          let metrics:DragCohortResult["metrics"],backendCounters:DragBackendCounters|undefined;
          if(slot.operation==="cancel"){
            await wait(async()=>{const status=await canvas.evaluate(el=>(el.ownerDocument.defaultView as unknown as {__nuiPairedNativeDrag?:PairedDragBrowserCaptureReader}).__nuiPairedNativeDrag?.diagnostics());return status?.lastNativeEscape&&status.lastUnboundFormalAt!==undefined&&status.lastUnboundFormalAt>=status.lastNativeEscape.at?status:undefined},"actual native Escape restored current formal frame");
            // Explicit post-cancel observation window, outside distributions.
            await delay(1000);const browser=await readBrowser();partial.browser=browser;assert(browser?.admission?.ordinary&&browser.admission.targetPath==="Motion.A");
            const after=await command("snapshot");partial.after=after;assertPhysicalRoot(after);assert.equal(after.version,before.version);assert.equal(after.text,before.text);assert.deepEqual(after.changes,before.changes);assert.deepEqual(after.requests,before.requests);assert.deepEqual(after.undos,before.undos);assert.equal(browser.releases.length,0);assert(browser.source.every(s=>s.version===before.version&&s.text===before.text));
            const escape=browser.lifecycle.filter(e=>e.type==="key:Escape"&&e.trusted);assert.equal(escape.length,1);
            const afterEscape=browser.unboundFormalPaints.filter(p=>p.at>=escape[0]!.at).map((p):UnboundFormalDragFrame=>({...p,geometry:p.geometry.rows}));assert(afterEscape.length);
            const restoredFrame=afterEscape[0]!,laterFrames=[...afterEscape.slice(1),...browser.paints.filter(p=>p.at>=escape[0]!.at).map(browserPaintFrame)].sort((a,b)=>a.at-b.at);
            const down=browser.pointers[0],up=browser.pointers.at(-1),moves=browser.pointers.filter(p=>p.type==="pointermove");assert(down?.type==="pointerdown"&&up?.type==="pointerup");
            const raw={clock:"webview" as const,gesture,ordinary:true,admitted:true,trustedEscape:true,cancelAt:escape[0]!.at,beforeVersion:before.version,afterVersion:after.version,beforeSourceSha256:hash(before.text),afterSourceSha256:hash(after.text),sourceWrites:0,targetPath:browser.admission.targetPath,snapOff:true,zoom:initial.zoom,down,moves,up,driver,driverPageOrigin,restoredFrame,laterFrames,surface:initial.surface};
            put("browser-raw.json",browser);put("host-receipts.json",{before,after});put("cancel-control.json",{raw,driver,valid:verifyCancelledNativeDrag(raw,oracle)});assert(verifyCancelledNativeDrag(raw,oracle));expected=after;
          }else{
            const final=await current(before.version+1,true);partial.final=final;const after=await command("snapshot");partial.after=after;assert.equal(after.version,before.version+1);
            const browserAfter=await readBrowser();partial.browserAfter=browserAfter;assert(browserAfter?.admission?.ordinary&&browserAfter.admission.targetPath==="Motion.A");
            const down=browserAfter.pointers[0],up=browserAfter.pointers.at(-1),moves=browserAfter.pointers.filter(p=>p.type==="pointermove");assert(down?.type==="pointerdown"&&up?.type==="pointerup"&&moves.length);
            const lastMove=moves.at(-1)!,actualDelta={x:(lastMove.client.x-down.client.x)/initial.zoom,y:(down.client.y-lastMove.client.y)/initial.zoom};const expectedFinal=fixture.geometryAt("cartesian",actualDelta);
            assert(verifyPairedDragRows(final.geometry.rows,expectedFinal));const finalFrame=firstCurrentFormalDragFrame(browserAfter,after.version,expectedFinal,initial.surface);assert(finalFrame.at<=final.at);
            const reset=await command("undo",{beforeVersion:after.version,beforeText:after.text});partial.undoResult=reset;const resetSettled=await current(before.version+2,true);partial.resetSettled=resetSettled;const resetSnapshot=await command("snapshot");partial.resetSnapshot=resetSnapshot;
            const browser=await readBrowser();partial.browser=browser;assert(browser);assert(verifyPairedDragRows(resetSettled.geometry.rows,fixture.initial));const resetFrame=firstCurrentFormalDragFrame(browser,resetSnapshot.version,fixture.initial,initial.surface);assert(resetFrame.at<=resetSettled.at);assert.equal(firstCurrentFormalDragFrame(browser,after.version,expectedFinal,initial.surface).paintId,finalFrame.paintId);
            const receipt=pairedDragSourceReceipts(side,before,after,resetSnapshot,browser,hash);
            const raw:NativeDragRaw={clock:"webview",gesture,targetPath:browser.admission!.targetPath,admitted:true,ordinary:browser.admission!.ordinary,zoom:initial.zoom,surface:initial.surface,snapOff:true,down,moves,up,driver,driverPageOrigin,writesBeforeRelease:receipt.writesBeforeRelease,frames:browser.paints.filter(p=>p.at<=up.at).map(browserPaintFrame),unboundFormalFrames:browser.unboundFormalPaints.filter(p=>p.at<=up.at).map(p=>({...p,geometry:p.geometry.rows})),postReleaseFrames:[...browser.paints.filter(p=>p.at>up.at&&p.paintId!==finalFrame.paintId&&p.paintId!==resetFrame.paintId).map(browserPaintFrame),...browser.unboundFormalPaints.filter(p=>p.at>up.at).map(p=>({...p,geometry:p.geometry.rows}))].sort((a,b)=>a.at-b.at),source:receipt.source,finalFrame:browserPaintFrame(finalFrame),reset:receipt.reset,resetFrame:browserPaintFrame(resetFrame)};
            const analysis=analyzeNativeDrag(raw,oracle);put("browser-raw.json",browser);put("host-receipts.json",{before,after,resetSnapshot});put("raw-analysis.json",analysis);assert(analysis.valid,analysis.problems.join(", "));
            const {raw:discardedRaw,problems,...rest}=analysis;assert(discardedRaw===raw&&problems.length===0);metrics=rest;expected=resetSnapshot;
            const frameWork=browser.worker.filter(w=>w.phase==="motion-frame"),releaseWork=browser.worker.filter(w=>w.phase==="release");
            if(side==="typescript")assert.equal(releaseWork.length,1,"actual retained Worker release observation");
            const releaseCounts=releaseWork[0];backendCounters={motionPartEvaluations:side==="typescript"?frameWork.reduce((n,w)=>n+w.partEvaluations,0):null,motionPartReuses:side==="typescript"?frameWork.reduce((n,w)=>n+w.partReuses,0):null,retainedWorkerStarts:releaseCounts?.workerStarts??null,retainedWorkerRequests:releaseCounts?.workerRequests??null,retainedWorkerResponses:releaseCounts?.workerResponses??null,legacyRustEvaluations:null,nativeConstructions:null,ipcBytes:null};
          }
          put("setup.json",{initialBeforeCalibration,initial,pointerCalibration:partial.pointerCalibration,focusChain:partial.focusChain,focusOwner:partial.focusOwner,interactionPreflight:partial.interactionPreflight,identity});if(readOuterFocus)put("outer-focus.json",await readOuterFocus());
          assert(!expected.dirty);for(const [name,text] of files)assert.equal(readFileSync(join(workspace,name),"utf8"),text,"no disk mutation");await checkIdentity();verifyBuild();
          const evidenceBytes=JSON.stringify(evidenceFiles,null,2);writeFileSync(join(evidence,"evidence.json"),evidenceBytes);
          return {slot,hostId:`${opened.hostPid}:${opened.documentUri}`,documentId:identity.documentId,beforeVersion:before.version,afterVersion:expected.version,evidenceSha256:sha(evidenceBytes),valid:true,...(metrics?{metrics,backendCounters}:{})};
        }catch(error){save(join(evidence,"driver-failure.json"),{error:String(error),dispatches,abort,partial});if(readOuterFocus)try{save(join(evidence,"outer-focus.json"),await readOuterFocus())}catch{/* retain refusal */}try{save(join(evidence,"browser-diagnostics.json"),await readDiagnostics())}catch{/* retain refusal */}try{save(join(evidence,"host-diagnostics.json"),await command("diagnostics"))}catch{/* retain refusal */}try{save(join(evidence,"browser-last.json"),await readBrowser()??null)}catch{/* retain refusal */}throw error;}
      },
      async close(completed){if(finished)return;finished=true;try{if(completed){const last=await command("finish");assertPhysicalRoot(last);assert.equal(last.version,expected.version);assert.equal(last.text,opened.text);assert.deepEqual(last.changes,expected.changes);assert.deepEqual(last.requests,expected.requests);assert.deepEqual(last.undos,expected.undos)}}finally{await app?.close().catch(()=>undefined);preserve()}}
    };
  }catch(error){save(join(hostEvidence,"launch-failure.json"),{error:String(error)});await app?.close().catch(()=>undefined);preserve();throw error;}
}
