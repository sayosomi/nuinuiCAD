/** One actual ordinary native drag + native Undo per side. Calibration smoke
 * only; this is NOT the predeclared statistical drag cohort. */
import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import {execFileSync} from "node:child_process";
import {existsSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync,renameSync,rmSync,copyFileSync} from "node:fs";
import {dirname,join,resolve,basename} from "node:path";
import {fileURLToPath} from "node:url";
import {_electron,type Locator} from "playwright";
import {sourceFingerprint} from "../../packages/pattern-runtime/src/source-fingerprint";
import type {PairedDragBrowserCaptureReader,BrowserPairedDragSnapshot} from "../../src/performance/pairedDragBrowserObserver";
import {preparePairedDragFixture,verifyPairedDragReleaseSource,PAIRED_DRAG_TARGET,PAIRED_DRAG_DELTA} from "./preparePairedDragFixture";
import {analyzeNativeDrag,verifyPairedDragRows,type NativeDragRaw} from "./pairedNativeDragProtocol";
import {calibrateNativeDragPointer} from "./pairedNativeDragCalibration";
import {streamNativeDragPointer,type PointerDispatchReceipt,type PointerStreamAbortReceipt} from "./pairedNativePointerStream";
import {browserPaintFrame,pairedDragSourceReceipts,firstCurrentFormalDragFrame,type DragHostSnapshot} from "./pairedNativeDragReceipt";

const root=resolve(dirname(fileURLToPath(import.meta.url)),"../..");
const sha=(text:string|Buffer)=>createHash("sha256").update(text).digest("hex");
const hashFile=(path:string)=>sha(readFileSync(path));
const json=<T>(path:string):T=>JSON.parse(readFileSync(path,"utf8")) as T;
const delay=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms));
const save=(path:string,value:unknown)=>writeFileSync(path,JSON.stringify(value,null,2));
const atomic=(path:string,value:unknown)=>{save(path+".tmp",value);renameSync(path+".tmp",path)};
const git=(...args:string[])=>execFileSync("git",args,{cwd:root,encoding:"utf8"}).trim();
const settings=JSON.stringify({"workbench.startupEditor":"none","workbench.colorTheme":"Dark Modern","window.menuStyle":"custom","security.workspace.trust.enabled":false,"nuinuiCAD.canvas.grid.snapEnabled":false});
const prescribedViewport={zoom:1,panX:0,panY:0};
const prescribedSurface={cssWidthPx:423,cssHeightPx:677,backingWidthPx:423,backingHeightPx:677,devicePixelRatio:1};
const windowSizes={legacy:[1500,800],typescript:[1500,804]} as const;
type Side=keyof typeof windowSizes;
type Settled=NonNullable<ReturnType<PairedDragBrowserCaptureReader["settled"]>>;
// Existing native Host tests focus the actual Canvas and prove both outer
// workbench and inner Webview ownership before physical input. No focus
// restoration or synthetic event occurs during the measured gesture.
async function installOuterFocusTrace(locator:Locator){
  await locator.evaluate(el=>{
    const doc=el.ownerDocument,win=doc.defaultView!;
    const trace:unknown[]=[];const label=(target:unknown)=>{const t=target as {tagName?:string;id?:string}|null;return t?.tagName?`${t.tagName.toLowerCase()}${t.id?`#${t.id}`:""}`:target===win?"window":target===doc?"document":"none"};
    const record=(type:string,target:unknown,related:unknown)=>trace.push({type,at:performance.now(),timeOrigin:performance.timeOrigin,activeElement:label(doc.activeElement),expectedActive:doc.activeElement===el,documentFocused:doc.hasFocus(),visibility:doc.visibilityState,target:label(target),related:label(related)});
    for(const type of ["focus","blur","focusin","focusout","visibilitychange"])win.addEventListener(type,event=>{record(type,event.target,(event as unknown as {relatedTarget?:unknown}).relatedTarget);queueMicrotask(()=>record(type+":settled",event.target,(event as unknown as {relatedTarget?:unknown}).relatedTarget))},{capture:true});
    (win as unknown as {__nuiPairedDragOuterFocus:unknown[]}).__nuiPairedDragOuterFocus=trace;record("initial",el,undefined);
  });
  return ()=>locator.evaluate(el=>(el.ownerDocument.defaultView as unknown as {__nuiPairedDragOuterFocus?:unknown[]}).__nuiPairedDragOuterFocus);
}

async function main(){
  const [arg,executable,nativeRelease,...extra]=process.argv.slice(2);assert(arg&&executable&&nativeRelease&&(extra.length===0||extra.length===1&&extra[0]==="--diagnose-typescript"),"usage: tsx scripts/performance/capturePairedNativeDragSmoke.ts <new-output> <VSCode Electron> <release evaluation_stdio> [--diagnose-typescript]");
  const diagnostic=extra[0]==="--diagnose-typescript",schedule:readonly Side[]=diagnostic?["typescript"]:["legacy","typescript"];
  const output=resolve(arg),extension=join(root,"vscode-extension"),wasm=join(extension,"dist/pattern-runtime/geometry.wasm");
  assert.equal(process.platform,"darwin");assert.equal(git("status","--porcelain"),"","capture requires clean exact HEAD");
  const build=()=>({commit:git("rev-parse","HEAD"),extension:hashFile(join(extension,"dist/extension.js")),legacyWebview:hashFile(join(extension,"dist/webview.js")),typescriptWebview:hashFile(join(extension,"dist/pattern-webview/webview.js")),native:hashFile(nativeRelease),wasm:hashFile(wasm)});
  const pinned=build(),fixture=preparePairedDragFixture();
  const product=json<{version:string;commit:string}>(resolve(dirname(executable),"../Resources/app/product.json"));
  assert(product.version&&/^[a-f0-9]{40}$/.test(product.commit));
  mkdirSync(output);save(join(output,"manifest.json"),{purpose:diagnostic?"TypeScript cancellation diagnosis only, not a paired smoke":"one-trial-per-side correctness/calibration smoke only",scenario:"cartesian",build:pinned,code:product.version,codeCommit:product.commit,settingsSha256:sha(settings),fixtureSourceSha256:fixture.sourceSha256,equivalenceSha256:fixture.equivalenceSha256,surface:prescribedSurface,viewport:prescribedViewport,viewportRecipe:"native Reset View if initial transform differs",windowSizes,schedule});
  const journal:{side:Side;status:"unattempted"|"running"|"failed"|"complete"}[]=schedule.map(side=>({side,status:"unattempted"}));
  const journalPath=join(output,"journal.json");save(journalPath,journal);
  for(const entry of journal){
    const side=entry.side;entry.status="running";save(journalPath,journal);
    const evidence=join(output,side);mkdirSync(evidence);
    const scratch=mkdtempSync("/tmp/nui-paired-drag-"),workspace=join(scratch,"workspace"),profile=join(scratch,"profile"),extensions=join(scratch,"extensions");
    mkdirSync(workspace);mkdirSync(join(profile,"User"),{recursive:true});mkdirSync(extensions);
    writeFileSync(join(profile,"User/settings.json"),settings,{flag:"wx"});
    const files=side==="legacy"?fixture.legacyFiles:fixture.typescriptFiles;for(const [name,text] of files)writeFileSync(join(workspace,name),text,{flag:"wx"});
    const config={side,workspace,rootFile:files[0][0],viewportReady:join(scratch,"viewport-ready"),openedPath:join(scratch,"opened.json"),requestPath:join(scratch,"request.json"),responsePath:join(scratch,"response.json"),failurePath:join(scratch,"failure.json"),idleTimeoutMs:120000};
    const hostConfig=join(scratch,"host.json");save(hostConfig,config);
    let app:Awaited<ReturnType<typeof _electron.launch>>|undefined;
    let readBrowser:(()=>Promise<BrowserPairedDragSnapshot|undefined>)|undefined;
    let readDiagnostics:(()=>Promise<unknown>)|undefined;let readOuterFocus:(()=>Promise<unknown>)|undefined;let diagnoseHost:(()=>Promise<unknown>)|undefined;
    const dispatches:PointerDispatchReceipt[]=[],partial:Record<string,unknown>={};let abort:PointerStreamAbortReceipt|undefined;
    const wait=async<T>(probe:()=>Promise<T|undefined>,label:string,timeout=60000):Promise<T>=>{
      const deadline=performance.now()+timeout;while(performance.now()<deadline){if(existsSync(config.failurePath))throw Error(JSON.stringify(json(config.failurePath)));const value=await probe();if(value!==undefined)return value;await delay(50);}throw Error(label);
    };
    try{
      assert.deepEqual(build(),pinned);assert.equal(git("status","--porcelain"),"");
      app=await _electron.launch({executablePath:executable,args:["--new-window","--user-data-dir",profile,"--extensions-dir",extensions,"--extensionDevelopmentPath",extension,"--extensionTestsPath",join(root,"scripts/performance/pairedNativeDragHost.cjs"),"--skip-welcome","--skip-sessions-welcome","--skip-release-notes","--disable-workspace-trust",workspace],timeout:30000,env:{...process.env,NUINUICAD_RUST_EVALUATION_BINARY:nativeRelease,NUINUICAD_VSCODE_PAIRED_DRAG_CAPTURE:"1",NUINUICAD_VSCODE_PAIRED_DRAG_HOST_CONFIG:hostConfig}});
      const window=await app.firstWindow({timeout:30000});const cdp=await window.context().newCDPSession(window);await cdp.send("Emulation.setFocusEmulationEnabled",{enabled:true});
      const requested=windowSizes[side];const contentSize=await app.evaluate(({BrowserWindow},size)=>{const w=BrowserWindow.getAllWindows().find((w:{isVisible:()=>boolean})=>w.isVisible())??BrowserWindow.getAllWindows()[0]!;w.setContentSize(size[0],size[1]);return w.getContentSize()},requested);
      partial.contentSize=contentSize;assert.deepEqual(contentSize,requested);writeFileSync(config.viewportReady,"ready",{flag:"wx"});
      const opened=await wait(async()=>existsSync(config.openedPath)?json<DragHostSnapshot>(config.openedPath):undefined,"ordinary Open command");partial.opened=opened;assert.equal(opened.text,files[0][1]);
      const canvas=window.frameLocator("iframe.webview").frameLocator("iframe#active-frame").locator("canvas");await canvas.waitFor({state:"visible",timeout:60000});
      readBrowser=()=>canvas.evaluate(el=>(el.ownerDocument.defaultView as unknown as {__nuiPairedNativeDrag?:PairedDragBrowserCaptureReader}).__nuiPairedNativeDrag?.snapshot());
      const settled=()=>canvas.evaluate(el=>(el.ownerDocument.defaultView as unknown as {__nuiPairedNativeDrag?:PairedDragBrowserCaptureReader}).__nuiPairedNativeDrag?.settled());
      const current=async(version:number)=>wait(async()=>{
        const observed=await canvas.evaluate(el=>{const capture=(el.ownerDocument.defaultView as unknown as {__nuiPairedNativeDrag?:PairedDragBrowserCaptureReader}).__nuiPairedNativeDrag;return {accepted:capture?.settled(),cancellation:capture?.diagnostics().lastNotifiedCancellation}});
        if(observed.accepted?.sourceVersion===version)return observed.accepted;
        if(observed.cancellation&&version>opened.version)throw Error(`actual native drag cancelled: ${JSON.stringify(observed.cancellation)}`);
        return undefined;
      },"exact current formal next-rAF");
      readDiagnostics=()=>canvas.evaluate(el=>({capture:(el.ownerDocument.defaultView as unknown as {__nuiPairedNativeDrag?:PairedDragBrowserCaptureReader}).__nuiPairedNativeDrag?.diagnostics(),status:el.ownerDocument.querySelector('[role="status"]')?.textContent,alert:el.ownerDocument.querySelector('[role="alert"]')?.textContent,visibility:el.ownerDocument.visibilityState}));
      let sequence=0;
      const command=async(action:"snapshot"|"undo"|"finish"|"diagnostics",payload:Record<string,unknown>={})=>{
        const id=++sequence;atomic(config.requestPath,{sequence:id,action,...payload});return wait(async()=>{if(!existsSync(config.responsePath))return;const result=json<DragHostSnapshot&{sequence:number}>(config.responsePath);return result.sequence===id?result:undefined},`native Host ${action}`,action==="diagnostics"?5000:60000);
      };
      diagnoseHost=()=>command("diagnostics");
      const initialBeforeCalibration:Settled=await current(opened.version);partial.initialBeforeCalibration=initialBeforeCalibration;
      assert.deepEqual(initialBeforeCalibration.surface,prescribedSurface);assert(verifyPairedDragRows(initialBeforeCalibration.geometry.rows,fixture.initial),"initial complete geometry oracle");
      const calibrated=(frame:Settled)=>frame.zoom===prescribedViewport.zoom&&frame.viewport.panX===prescribedViewport.panX&&frame.viewport.panY===prescribedViewport.panY;
      if(!calibrated(initialBeforeCalibration)){
        const frame=window.frameLocator("iframe.webview").frameLocator("iframe#active-frame");
        await frame.locator('[data-command-id="resetCanvasView"]').click();
      }
      const initial=calibrated(initialBeforeCalibration)?initialBeforeCalibration:await wait(async()=>{const frame=await settled();return frame?.sourceVersion===opened.version&&frame.at>initialBeforeCalibration.at&&calibrated(frame)?frame:undefined},"actual native Reset View formal repaint");
      partial.initial=initial;assert.deepEqual(initial.surface,prescribedSurface);assert(verifyPairedDragRows(initial.geometry.rows,fixture.initial));assert(calibrated(initial));
      const before=await command("snapshot");partial.before=before;assert.equal(before.version,opened.version);assert.equal(before.text,opened.text);assert.equal(before.changes.length,0);
      const canvasBox=await canvas.boundingBox();const localBox=await canvas.evaluate(el=>{const b=el.getBoundingClientRect(),bitmap=el as unknown as {width:number;height:number};return {x:b.x,y:b.y,width:b.width,height:b.height,clientWidth:el.clientWidth,clientHeight:el.clientHeight,backingWidth:bitmap.width,backingHeight:bitmap.height}});partial.pointerCalibration={canvasBox,localBox};assert(canvasBox);
      const {driverPageOrigin,start,end}=calibrateNativeDragPointer(canvasBox,localBox,initial.surface,{zoom:initial.zoom,...initial.viewport},PAIRED_DRAG_TARGET,PAIRED_DRAG_DELTA);partial.pointerCalibration={canvasBox,localBox,start,end,driverPageOrigin};
      await window.bringToFront();await canvas.focus();
      const workbenchFrame=window.locator("iframe.webview"),wrapperFrame=window.frameLocator("iframe.webview").locator("iframe#active-frame");
      const focusOwner=(locator:Locator)=>locator.evaluate(el=>({active:el.ownerDocument.activeElement===el,focused:el.ownerDocument.hasFocus()}));
      const focusChain=await wait(async()=>{const outer=await focusOwner(workbenchFrame),wrapper=await focusOwner(wrapperFrame),inner=await focusOwner(canvas);return outer.active&&outer.focused&&wrapper.active&&inner.active&&inner.focused?{outer,wrapper,inner}:undefined},"actual workbench and Webview focus ownership",5000);
      partial.focusChain=focusChain;const outerTrace=await installOuterFocusTrace(workbenchFrame),wrapperTrace=await installOuterFocusTrace(wrapperFrame);readOuterFocus=async()=>({workbench:await outerTrace(),wrapper:await wrapperTrace()});
      const gesture=randomUUID();const armed=await canvas.evaluate((el,arm)=>(el.ownerDocument.defaultView as unknown as {__nuiPairedNativeDrag?:PairedDragBrowserCaptureReader}).__nuiPairedNativeDrag?.arm(arm),{gesture,targetPath:"Motion.A",sourceVersion:before.version});assert(armed);
      const driver=await streamNativeDragPointer(window.mouse,start,end,{cancelBeforeRelease:()=>window.keyboard.press("Escape"),onDispatch:d=>dispatches.push(d),onAbort:a=>{abort=a}});partial.driver=driver;
      const final=await current(before.version+1);partial.final=final;const after=await command("snapshot");partial.after=after;assert.equal(after.version,before.version+1);
      const browserAfter=await readBrowser();partial.browserAfter=browserAfter;assert(browserAfter?.admission?.ordinary,"actual ordinary native target admitted");assert.equal(browserAfter.admission.targetPath,"Motion.A");
      const down=browserAfter.pointers[0],up=browserAfter.pointers.at(-1),moves=browserAfter.pointers.filter(p=>p.type==="pointermove");assert(down?.type==="pointerdown"&&up?.type==="pointerup"&&moves.length);
      const lastMove=moves.at(-1)!;
      const actualDelta={x:(lastMove.client.x-down.client.x)/initial.zoom,y:(down.client.y-lastMove.client.y)/initial.zoom};
      const expectedFinal=fixture.geometryAt("cartesian",actualDelta);
      assert(verifyPairedDragRows(final.geometry.rows,expectedFinal),"latest accepted final frame oracle");
      const finalFrame=firstCurrentFormalDragFrame(browserAfter,after.version,expectedFinal,initial.surface);assert(finalFrame.at<=final.at);
      const reset=await command("undo",{beforeVersion:after.version,beforeText:after.text});partial.undoResult=reset;
      const resetSettled=await current(before.version+2);partial.resetSettled=resetSettled;const resetSnapshot=await command("snapshot");partial.resetSnapshot=resetSnapshot;
      const browser=await readBrowser();partial.browser=browser;assert(browser);
      assert(verifyPairedDragRows(resetSettled.geometry.rows,fixture.initial),"latest accepted native Undo frame oracle");
      const resetFrame=firstCurrentFormalDragFrame(browser,resetSnapshot.version,fixture.initial,initial.surface);assert(resetFrame.at<=resetSettled.at);
      assert.equal(firstCurrentFormalDragFrame(browser,after.version,expectedFinal,initial.surface).paintId,finalFrame.paintId);
      const hash=(rootText:string)=>sourceFingerprint(new Map([[files[0][0],rootText],files[1]]));
      const receipt=pairedDragSourceReceipts(side,before,after,resetSnapshot,browser,hash);
      const raw:NativeDragRaw={clock:"webview",gesture,targetPath:browser.admission!.targetPath,admitted:true,ordinary:browser.admission!.ordinary,zoom:initial.zoom,surface:initial.surface,snapOff:true,down,moves,up,driver,driverPageOrigin,writesBeforeRelease:receipt.writesBeforeRelease,
        frames:browser.paints.filter(p=>p.at<=up.at).map(browserPaintFrame),unboundFormalFrames:browser.unboundFormalPaints.filter(p=>p.at<=up.at).map(p=>({...p,geometry:p.geometry.rows})),source:receipt.source,finalFrame:browserPaintFrame(finalFrame),reset:receipt.reset,resetFrame:browserPaintFrame(resetFrame)};
      const analysis=analyzeNativeDrag(raw,{scenario:"cartesian",initialSourceSha256:fixture.sourceSha256[side],geometryAt:delta=>fixture.geometryAt("cartesian",delta),verifyReleaseSource:(delta,before,after)=>verifyPairedDragReleaseSource(side,"cartesian",delta,before,after)});
      // Persist exact full raw history before finishing a Host (which can
      // destroy its Webview immediately), irrespective of later admission.
      save(join(evidence,"browser-raw.json"),browser);
      save(join(evidence,"host-receipts.json"),{before,after,resetSnapshot});
      save(join(evidence,"setup.json"),{initialBeforeCalibration,initial,pointerCalibration:partial.pointerCalibration,focusChain:partial.focusChain});
      if(readOuterFocus)save(join(evidence,"outer-focus.json"),await readOuterFocus());
      save(join(evidence,"raw-analysis.json"),analysis);assert(analysis.valid,analysis.problems.join(", "));
      assert(!resetSnapshot.dirty);for(const [name,text] of files)assert.equal(readFileSync(join(workspace,name),"utf8"),text,"no disk mutation");
      await command("finish");assert.deepEqual(build(),pinned);assert.equal(git("status","--porcelain"),"");entry.status="complete";
    }catch(error){entry.status="failed";save(join(evidence,"driver-failure.json"),{error:String(error),dispatches,abort,partial});
      if(readOuterFocus)try{save(join(evidence,"outer-focus.json"),await readOuterFocus())}catch{/* actual failure retained */}
      if(readDiagnostics)try{save(join(evidence,"browser-diagnostics.json"),await readDiagnostics())}catch{/* actual failure retained */}
      if(diagnoseHost)try{save(join(evidence,"host-diagnostics.json"),await diagnoseHost())}catch{/* actual failure retained */}
      throw error;
    }
    finally{
      if(entry.status!=="complete"&&readBrowser)try{save(join(evidence,"browser-last.json"),await readBrowser()??null)}catch{/* retain previous available evidence */}
      await app?.close().catch(()=>undefined);for(const path of [hostConfig,config.openedPath,config.requestPath,config.responsePath,config.failurePath])if(existsSync(path))copyFileSync(path,join(evidence,basename(path)));
      save(join(evidence,"disk-after.json"),files.map(([name])=>[name,readFileSync(join(workspace,name),"utf8")]));rmSync(scratch,{recursive:true,force:true});save(journalPath,journal);
    }
  }
}
main().catch(error=>{console.error(error);process.exitCode=1});
