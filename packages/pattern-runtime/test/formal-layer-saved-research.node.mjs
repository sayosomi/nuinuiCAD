import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {prepareSavedLayerResearch,currentSavedLayerResearch} from './formal-layer-saved-research.ts'
import {captureFormalPreparation,formalPreparationSeal} from '../src/formal-preparation-seal.ts'
const sdkRoot=new URL('../../sdk/src/',import.meta.url)
const sdk=new Map(readdirSync(sdkRoot).filter(name=>name.endsWith('.ts')).map(name=>[name,readFileSync(new URL(name,sdkRoot),'utf8')]))
const declaration={kind:'formal-output',id:'selected-layer',root:{file:'entry.ts',exportName:'Selected'},layout:{kind:'private-svg-layout',selection:['box'],placements:[{id:'one',at:{x:12,y:5},scale:1,angleDeg:0,mirror:false}],marginMm:2}}
const named={kind:'refs',path:['layers','cut']},defaults={kind:'default'}
const fixture=(useDefault=false,noNamed=false)=>`import {definePart,point,segment,layer,inLayer,defaultLayer} from '@nuinuicad/sdk'
export const Selected=definePart({draw:()=>{
 ${noNamed?'':"const cut=layer('cut')"}
 const a=point(-0,1),b=point(12,1)
 const selected=segment(a,b)
 ${noNamed?'':"const c=point(1/0,4),d=point(8,4),excluded=segment(c,d)"}
 return {drawing:{cutting:inLayer(${useDefault?'selected':'{edge:selected}'},${useDefault?'defaultLayer':'cut'})${noNamed?'':',excluded:inLayer(excluded,'+(useDefault?'cut':'defaultLayer')+')'}},refs:{box:{cutting:${useDefault?'selected':'{edge:selected}'}${noNamed?'':',excluded'}}${noNamed?'':',layers:{cut}'}}}
}})`
function host(text,selector,savedFile){
 let saved=true,revision='1',selected=declaration,permit=true
 if(savedFile)writeFileSync(savedFile,text)
 return {state:()=>({projectId:'saved-layer-research',revision,trusted:true,permitted:permit,selectedOutput:selected,selector,read:file=>{
   if(file!=='entry.ts')throw Error('Unexpected fixture file')
   return {text:savedFile?readFileSync(savedFile,'utf8'):text,saved}
 }}),
  source(value){text=value;if(savedFile)writeFileSync(savedFile,value)},select(value){selector=value},dirty(){saved=false},revision(value){revision=value},permit(value){permit=value},layout(value){selected=value}}
}
test('saved Layer research owns the exact checked original Part and signed literal Point roles, with current private designation',async()=>{
 for(const [source,selector,path] of [[fixture(false),named,['cutting','edge']],[fixture(true),defaults,['cutting']],[fixture(true,true),undefined,['cutting']]]){
  const h=host(source,selector),prepared=await prepareSavedLayerResearch(declaration,h.state,sdk)
  assert.equal(prepared.plan.exportEligible,false);assert.deepEqual(prepared.plan.selection.path,path)
  assert.equal(prepared.plan.selection.points.length,2);assert(Object.is(prepared.plan.selection.points[0].x,-0))
  assert.deepEqual(prepared.plan.selection.points.map(({role,x,y})=>[role,x,y]),[['start',-0,1],['end',12,1]])
  assert(prepared.plan.rootSite.startsWith('__nui_formal_layer_research.ts:'));assert.equal(prepared.plan.identity.entry.exportName,'Selected')
  assert.equal(prepared.plan.executionIdentity.entry.exportName,'selected');assert.notEqual(prepared.plan.identity.sourceFingerprint,prepared.plan.executionIdentity.sourceFingerprint)
  assert.equal(await formalPreparationSeal(captureFormalPreparation(prepared.plan).canonical),prepared.seal)
  assert(currentSavedLayerResearch(prepared));assert(!currentSavedLayerResearch({...prepared}))
  h.select(selector===defaults?named:defaults);assert(!currentSavedLayerResearch(prepared))
  h.select(selector);h.source(source+'\n');assert(!currentSavedLayerResearch(prepared))
 }
})
test('saved Layer research refuses named omission or unsupported checked selected scope before any Worker dispatch',async()=>{
 for(const [source,selector,reason] of [
  [fixture(false),undefined,/omission/],
  [fixture(false).replace('point(-0,1)','point(0+0,1)'),named,/literal/],
  [fixture(false).replace('point(-0,1)','point({x:-0,y:1})'),named,/positional Point coordinates/],
  [fixture(false).replace('segment(a,b)','segment({end:b,start:a})'),named,/ordered positional Segment roles/],
  [fixture(false).replace('segment(a,b)','segment({start:a,end:b})'),named,/ordered positional Segment roles/],
  [fixture(false).replace('cutting:inLayer({edge:selected},cut)','cutting:inLayer({edge:selected,also:excluded},cut)').replace('excluded:inLayer(excluded,defaultLayer)',''),named,/selection|geometry|public body/]
 ]){
  const h=host(source,selector)
  await assert.rejects(prepareSavedLayerResearch(declaration,h.state,sdk),reason)
 }
 const implicit=fixture(true,true).replace('inLayer(selected,defaultLayer)','selected')
 const missing=host(implicit,undefined)
 await assert.rejects(prepareSavedLayerResearch(declaration,missing.state,sdk),/complete one-leaf record/)
 const pendingHost=host(fixture(false),named),pending=prepareSavedLayerResearch(declaration,pendingHost.state,sdk);pendingHost.source(fixture(false)+'\n')
 await assert.rejects(pending,/changed/)
 const h=host(fixture(false),named);h.dirty()
 await assert.rejects(prepareSavedLayerResearch(declaration,h.state,sdk),/saved source/)
})

import {existsSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {createServer} from 'node:http'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {prepareSavedLayerExecutable,beginSavedLayerExecutable} from './formal-layer-saved-executable-research.ts'
import {preparePattern,inspectPatternIdentity} from '../src/compiler.ts'
const root=fileURLToPath(new URL('../../../',import.meta.url))
async function actualBrowser(check){
 const wasm=readFileSync(process.env.NUI_GEOMETRY_WASM)
 const js=(await build({stdin:{contents:`
   import {SavedLayerResearchSession} from './packages/pattern-runtime/test/formal-layer-saved-browser-research.ts'
   import {BrowserWorkerTransport} from './packages/pattern-runtime/src/browser.ts'
   import {PatternSession} from './packages/pattern-runtime/src/session.ts'
   globalThis.runSavedLayer=async (executable,encoded,mode)=>{
     const artifact=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0)),signal=new AbortController()
     let checks=0,appended=0,readTraffic,dispatchTraffic,dispatchWait=Promise.resolve()
     const observer=new MutationObserver(records=>{
       for(const row of records)for(const node of row.addedNodes)if(node instanceof HTMLIFrameElement){
         appended++
         if(mode==='abort')signal.abort()
         if(mode.startsWith('stale-'))node.addEventListener('load',()=>{
           // The transport's earlier load handler has posted the real opaque
           // request. Before its separate response event, change the actual
           // trusted Node saved authority. No Worker/test reply is fabricated.
           dispatchTraffic=readTraffic?.()
           dispatchWait=globalThis.changeSavedLayerAuthority(executable.id,dispatchTraffic)
         },{once:true})
       }
     })
     observer.observe(document.body,{childList:true})
     const session=new SavedLayerResearchSession(document)
     const current=async()=>{checks++;await dispatchWait;return globalThis.readSavedLayerAuthority(executable.id)}
     try{
       const result=await session.run(executable,current,artifact,signal.signal,traffic=>{readTraffic=traffic})
       const repeated=await session.run(executable,current,artifact)
       const newSession=await new SavedLayerResearchSession(document).run(executable,current,artifact)
       await dispatchWait
       return {result,repeated,newSession,appended,remaining:document.querySelectorAll('iframe').length,checks,dispatchTraffic}
     }finally{observer.disconnect()}
   }
   globalThis.runOrdinary=async (pattern,encoded)=>{
     const artifact=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))
     const session=new PatternSession(()=>({...pattern,trusted:true}),()=>new BrowserWorkerTransport(document),10000)
     try{return await session.run(pattern,artifact,{})}finally{session.stop()}
   }
 `,resolveDir:root,loader:'ts'},bundle:true,write:false,platform:'browser',format:'iife',target:'es2022'})).outputFiles[0].text
 const executable=[process.env.CHROME_BIN,'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/usr/bin/google-chrome',chromium.executablePath()].find(path=>path&&existsSync(path))
 assert(executable)
 const server=createServer((_req,res)=>{res.setHeader('Content-Type','text/html');res.end('<!doctype html><body></body>')})
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 let browser
 const directory=mkdtempSync(join(tmpdir(),'nui-saved-layer-current-'))
 try{
  browser=await chromium.launch({executablePath:executable,headless:true,chromiumSandbox:true})
  const page=await browser.newPage();await page.goto('http://127.0.0.1:'+server.address().port);await page.addScriptTag({content:js})
  const encoded=wasm.toString('base64')
  let active,serial=0
  await page.exposeBinding('readSavedLayerAuthority',(origin,id)=>{
   assert.equal(origin.frame,page.mainFrame());assert.equal(active?.id,id)
   active.reads++;return active.lease.current()
  })
  await page.exposeBinding('changeSavedLayerAuthority',(origin,id,traffic)=>{
   assert.equal(origin.frame,page.mainFrame());assert.equal(active?.id,id)
   assert.deepEqual(traffic,{requests:1,responses:0},'actual request dispatched, response outstanding')
   assert.equal(active.changes,0);assert(active.lease.current(),'previous exact saved state current')
   assert(active.mutate);active.mutate();active.changes++
   assert(!active.lease.current(),'actual saved selection/graph change retires authority')
   active.restore?.();assert(!active.lease.current(),'observed loss cannot be restored')
  })
  const diskHost=(source,selector)=>host(source,selector,join(directory,'entry-'+(++serial)+'.ts'))
  await check(wasm,async(executable,lease,mode='normal',mutate,restore)=>{
   assert(!active);active={id:executable.id,lease,mutate,restore,reads:0,changes:0}
   try{
    const result=await page.evaluate(({executable,encoded,mode})=>globalThis.runSavedLayer(executable,encoded,mode),{executable,encoded,mode})
    assert.equal(result.checks,active.reads);assert(active.reads>=2)
    if(result.result.status==='selected-layer-research')assert(lease.current(),'trusted live host rechecks terminal acceptance')
    return {...result,hostChanges:active.changes,hostReads:active.reads}
   }finally{active=undefined}
  },pattern=>page.evaluate(({pattern,encoded})=>globalThis.runOrdinary(pattern,encoded),{pattern,encoded}),diskHost)
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));rmSync(directory,{recursive:true,force:true})}
}
test('actual saved named/default Layer research terminal owns exact native geometry and retires normal stale/cancelled completion',async()=>{
 await actualBrowser(async(wasm,run,ordinary,diskHost)=>{
  const pendingHost=host(fixture(false),named),pendingSource=await prepareSavedLayerResearch(declaration,pendingHost.state,sdk)
  const pendingExecutable=prepareSavedLayerExecutable(pendingSource,wasm);pendingHost.select(defaults)
  await assert.rejects(pendingExecutable,/changed|unavailable/)
  for(const [source,selector] of [[fixture(false),named],[fixture(true),defaults],[fixture(true,true),undefined]]){
   const h=diskHost(source,selector),prepared=await prepareSavedLayerResearch(declaration,h.state,sdk),executable=await prepareSavedLayerExecutable(prepared,wasm)
   const lease=beginSavedLayerExecutable(executable);assert(lease);assert(!beginSavedLayerExecutable(executable))
   const actual=await run(executable,lease)
   assert.equal(actual.result.status,'selected-layer-research',JSON.stringify(actual))
   assert.equal(actual.result.exportEligible,false);assert.equal(actual.repeated.status,'cancelled');assert.equal(actual.newSession.status,'cancelled');assert.equal(actual.appended,1);assert.equal(actual.remaining,0)
   const {geometry,evidence,metadata}=actual.result.proof
   assert(Object.is(geometry.start.x,-0));assert.equal(evidence.counts.dispatches,3);assert.equal(evidence.excludedExecutions,0);assert.equal(metadata.counts.dispatches,0)
   assert(!('outputs' in evidence)&&!('presentation' in evidence));assert(lease.current());lease.retire();assert(!lease.current())
   const valid=source.replace('point(1/0,4)','point(100,4)')+'\nimport {canvas} from "@nuinuicad/sdk"\nexport const view=canvas({draw:()=>Selected({})})\n'
   const ordinarySnapshot={projectId:'ordinary-layer-oracle',revision:'1',files:[{path:'entry.ts',text:valid}],dependencies:[]},entry={file:'entry.ts',exportName:'view'},identity=inspectPatternIdentity(ordinarySnapshot,entry)
   const oracle=await preparePattern(ordinarySnapshot,entry,{...identity,trusted:true},{canvasPreview:true,selective:true,selectiveObserveSource:true})
   const normal=await ordinary(oracle)
   assert.equal(normal.status,'success',JSON.stringify(normal))
   assert.deepEqual(normal.canvasGeometry.find(row=>row.kind==='segment'&&JSON.stringify(row.path)===JSON.stringify(geometry.path)),geometry)
   assert.equal(normal.demand.counts.dispatches,selector===undefined?3:6)
   const actualApplication=normal.demand.presentation.returned.layer.applications.rows.find(row=>row.site===evidence.application.site)
   assert(actualApplication);assert.deepEqual(actualApplication.path,evidence.application.path);assert.equal(actualApplication.kind,evidence.application.kind)
   if(selector?.kind==='refs'){
    const actualDeclaration=normal.demand.presentation.returned.layer.declarations.find(row=>row.id===actualApplication.properties.layer)
    const observedDeclaration=metadata.declarations.find(row=>row.id===evidence.application.properties.layer)
    assert(actualDeclaration&&observedDeclaration)
    assert.equal(actualDeclaration.site,observedDeclaration.site);assert.equal(actualDeclaration.name,observedDeclaration.name)
    assert.equal(actualDeclaration.instance,actualApplication.owner.instance);assert.equal(observedDeclaration.instance,evidence.application.owner.instance)
   }else assert.deepEqual(actualApplication.properties,evidence.application.properties)
   if(selector===undefined){assert.equal(metadata.declarations.length,0);assert.equal(metadata.declarationCells.length,0);assert.equal(evidence.counts.layerDeclarations,undefined)}
   if(source.includes('1/0')){
    const poison={...ordinarySnapshot,files:[{path:'entry.ts',text:source+'\nimport {canvas} from "@nuinuicad/sdk"\nexport const view=canvas({draw:()=>Selected({})})\n'}]}
    const poisonIdentity=inspectPatternIdentity(poison,entry),ordinaryInvalid=await preparePattern(poison,entry,{...poisonIdentity,trusted:true},{canvasPreview:true,selective:true,selectiveObserveSource:true})
    const refused=await ordinary(ordinaryInvalid);assert.equal(refused.status,'error');assert.match(refused.diagnostic,/finite number/)
   }
   console.log(JSON.stringify({selector:selector?.kind??'omitted',native:evidence.counts,ordinary:normal.demand.counts,excluded:evidence.excludedExecutions,actualReads:evidence.reads.length,actualGeometry:geometry,signedZero:Object.is(geometry.start.x,-0),seal:executable.seal}))
  }
  for(const mode of ['stale-source','stale-selector','stale-permit','abort']){
   const source=fixture(false),h=diskHost(source,named),prepared=await prepareSavedLayerResearch(declaration,h.state,sdk),executable=await prepareSavedLayerExecutable(prepared,wasm)
   const lease=beginSavedLayerExecutable(executable);assert(lease)
   const mutate=mode==='stale-source'?()=>h.source(source+'\n'):mode==='stale-selector'?()=>h.select(defaults):mode==='stale-permit'?()=>h.permit(false):undefined
   const restore=mode==='stale-source'?()=>h.source(source):mode==='stale-selector'?()=>h.select(named):mode==='stale-permit'?()=>h.permit(true):undefined
   const actual=await run(executable,lease,mode,mutate,restore)
   assert.equal(actual.result.status,'cancelled',JSON.stringify(actual));assert.equal(actual.appended,1);assert.equal(actual.remaining,0);assert.equal(actual.repeated.status,'cancelled');assert.equal(actual.newSession.status,'cancelled')
   if(mode!=='abort'){assert.deepEqual(actual.dispatchTraffic,{requests:1,responses:0});assert.equal(actual.hostChanges,1);assert(!lease.current())}
   else {assert.equal(actual.hostChanges,0);lease.retire()}
   assert(!lease.current());assert(!beginSavedLayerExecutable(executable))
   console.log(JSON.stringify({mode,dispatchTraffic:actual.dispatchTraffic,hostChanges:actual.hostChanges,hostReads:actual.hostReads,result:actual.result.status,remaining:actual.remaining}))
  }
 })
})
