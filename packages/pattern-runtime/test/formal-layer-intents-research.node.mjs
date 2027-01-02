// Research-only actual opaque-origin Browser Worker; no ordinary admission,
// author Source write, publication, or selected geometry projection.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createHash,randomUUID} from 'node:crypto'
import {createServer} from 'node:http'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {inspectPatternIdentity} from '../src/compiler.ts'
import {proveDemand} from '../src/demand-proof.ts'
import {inspectFormalLayerMembership} from '../src/formal-source.ts'
const root=fileURLToPath(new URL('../../../',import.meta.url))
const sdkRoot=new URL('../../sdk/src/',import.meta.url)
const sdk=new Map(readdirSync(sdkRoot).filter(name=>name.endsWith('.ts')).map(name=>[name,readFileSync(new URL(name,sdkRoot),'utf8')]))
const wasm=readFileSync(process.env.NUI_GEOMETRY_WASM)
const partEntry={file:'entry.ts',exportName:'Selected'},entry={file:'entry.ts',exportName:'view'}
const descriptor={kind:'private-svg-layout',selection:['box'],placements:[{id:'one',at:{x:0,y:0},scale:1,angleDeg:0,mirror:false}],marginMm:0}
const fixture=(poison=false)=>`import {canvas,definePart,point,segment,layer,inLayer,defaultLayer} from '@nuinuicad/sdk'
export const Selected=definePart({draw:()=>{
 const cut=layer('cut'),unused=layer('unused')
 const selected=segment(point(0,0),point(12,0))
 const guide=segment(point(0,2),point(10,2))
 const excluded=segment(point(${poison?'1/0':'1'},4),point(8,4))
 return {drawing:{cutting:inLayer({edge:selected},cut),guide:inLayer(guide,defaultLayer),excluded:inLayer(excluded,defaultLayer)},refs:{box:{cutting:{edge:selected},guide,excluded},layers:{cut}}}
}})
export const view=canvas({draw:()=>Selected({})})`
const snapshot=text=>({projectId:'research-layer-intents',revision:'1',files:[{path:'entry.ts',text}],dependencies:[]})
function prepare(text,research){
 const input=snapshot(text),sources=new Map(input.files.map(row=>[row.path,row.text]))
 const witness=inspectFormalLayerMembership(sources,sdk,partEntry,descriptor,inspectPatternIdentity(input,partEntry),{kind:'refs',path:['layers','cut']})
 const identity=inspectPatternIdentity(input,entry),plan=proveDemand(identity,sources,sdk,true,undefined,undefined,research?witness.definition:undefined)
 return {witness,identity,plan}
}
async function bundle(prepared,research,metadata){
 const js=(await build({stdin:{contents:`
  import {demand,initializeGeometryWasm,beginSourceEvaluation,endSourceEvaluation,disposeNativePathReferences,runCanvas,serializeSourceResult,canvasGeometry,captureLayerPublication} from '@nuinuicad/sdk/development'
  self.addEventListener('message',async event=>{
   const port=event.ports[0],id=event.data.id,identity=${JSON.stringify(JSON.stringify(prepared.identity))}
   try{
    if(self.origin!=='null')throw Error('Expected opaque isolated Worker')
    initializeGeometryWasm(await WebAssembly.compile(event.data.wasm))
    beginSourceEvaluation(true);demand.begin(true,undefined,undefined,${research?JSON.stringify(metadata?'metadata':'ordinary'):'undefined'})
    const module=await import('nui:entry'),root=runCanvas(module.view)
    if(${metadata})port.postMessage({status:'metadata',receipt:demand.researchLayerIntents(root,id,identity)})
    else{
     const value=demand.project(root),geometry=[]
     const serialized=serializeSourceResult(value,JSON.stringify,(object,path)=>{
       captureLayerPublication(object,path)
       const item=canvasGeometry(object,path);if(item){geometry.push(item);return item.kind}
     },undefined,id,true)
     disposeNativePathReferences()
     const receipt=demand.receipt(id,identity,serialized.outputs,serialized.uses,serialized.pairPaths,serialized.returned)
     port.postMessage({status:'ordinary',json:serialized.json,geometry,returned:serialized.returned,counts:receipt.counts,work:receipt.work.map(row=>({site:row.site,instance:row.instance,native:row.native}))})
    }
   }catch(error){port.postMessage({status:'error',diagnostic:String(error instanceof Error?error.message:error)})}
   finally{try{disposeNativePathReferences()}finally{demand.end();endSourceEvaluation();port.close()}}
  },{once:true})
 `,resolveDir:root},bundle:true,write:false,platform:'browser',format:'iife',target:'es2022',plugins:[{
  name:'checked-research-author',setup(build){
   build.onResolve({filter:/^nui:entry$/},()=>({path:'entry.ts',namespace:'author'}))
   build.onResolve({filter:/^nui:source-trace$/},()=>({path:join(root,'packages/sdk/src/development.ts')}))
   build.onLoad({filter:/.*/,namespace:'author'},args=>({contents:prepared.plan.files.get(args.path),loader:'ts',resolveDir:root}))
  }
 }]})).outputFiles[0].text
 return js
}
async function withBrowser(run){
 const executable=[process.env.CHROME_BIN,'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/usr/bin/google-chrome',chromium.executablePath()].find(path=>path&&existsSync(path))
 assert(executable)
 const server=createServer((_request,response)=>{response.setHeader('Content-Type','text/html');response.end('<!doctype html><body></body>')})
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 let browser
 try{
  browser=await chromium.launch({executablePath:executable,headless:true,chromiumSandbox:true})
  const page=await browser.newPage()
  await page.goto('http://127.0.0.1:'+server.address().port)
  await run(async(js,id)=>page.evaluate(({js,id,wasm64})=>new Promise((resolve,reject)=>{
   const iframe=document.createElement('iframe');iframe.sandbox.add('allow-scripts')
   const nonce=crypto.getRandomValues(new Uint32Array(4)).join('')
   iframe.srcdoc='<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'nonce-'+nonce+'\' blob: \'wasm-unsafe-eval\'; worker-src blob:; connect-src \'none\'; object-src \'none\'; base-uri \'none\'; form-action \'none\'; frame-src \'none\'"><script nonce="'+nonce+'">addEventListener("message",function receive(event){if(event.source!==parent||event.ports.length!==1)return;removeEventListener("message",receive);const port=event.ports[0],url=URL.createObjectURL(new Blob([event.data.js],{type:"text/javascript"})),worker=new Worker(url),channel=new MessageChannel();function finish(value){port.postMessage(value);worker.terminate();URL.revokeObjectURL(url);channel.port1.close();port.close()}channel.port1.onmessage=event=>finish(event.data);worker.onerror=()=>finish({status:"error",diagnostic:"Isolated research Worker failed"});worker.postMessage({id:event.data.id,wasm:event.data.wasm},[channel.port2])},{once:true})<\/script>'
   const channel=new MessageChannel(),timer=setTimeout(()=>{iframe.remove();channel.port1.close();reject(Error('Research Worker deadline'))},10000)
   channel.port1.onmessage=event=>{clearTimeout(timer);iframe.remove();channel.port1.close();resolve(event.data)}
   iframe.onload=()=>iframe.contentWindow.postMessage({js,id,wasm:Uint8Array.from(atob(wasm64),c=>c.charCodeAt(0))},'*',[channel.port2])
   document.body.appendChild(iframe)
  }),{js,id,wasm64:wasm.toString('base64')}))
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve))}
}
test('actual metadata-only Layer intent roster, zero target evaluations and native constructions, ordinary parity',async()=>{
 const poison=prepare(fixture(true),true),valid=prepare(fixture(false),true),oracle=prepare(fixture(false),false)
 await withBrowser(async run=>{
  const metajs=await bundle(poison,true,true)
  for(let i=0;i<2;i++){
   const id=randomUUID(),reply=await run(metajs,id);assert.equal(reply.status,'metadata',JSON.stringify(reply))
   const receipt=reply.receipt,witness=poison.witness
   assert.equal(receipt.id,id);assert.equal(receipt.identity,JSON.stringify(poison.identity))
   assert.equal(receipt.owner.site,'entry.ts:'+fixture(true).indexOf('Selected({})'));assert.equal(receipt.owner.ordinal,0)
   assert(Number.isSafeInteger(receipt.owner.definition)&&receipt.owner.definition>0)
   assert(receipt.declarations.every(row=>row.ordinal===0&&row.frames.length===1&&JSON.stringify(row.frames[0])===JSON.stringify(receipt.owner)))
   assert.equal(receipt.terminal,'research-deferred-layer-intents');assert(!('outputs' in receipt)&&!('geometry' in receipt)&&!('presentation' in receipt))
   assert.deepEqual(receipt.counts,{parts:1,constructions:0,attempts:0,dispatches:0,disposals:0,layerDeclarations:2})
   assert.equal(receipt.targetExecutions,0);assert.equal(receipt.concreteApplications,0);assert.equal(receipt.publications,0)
   assert.equal(receipt.descriptors.length,3);assert.equal(receipt.leaves.length,3)
   assert.deepEqual(receipt.declarations.map(row=>[row.site,row.name,row.instance]),witness.declarations.map(row=>[row.id,row.layerDeclaration.name,receipt.owner.instance]))
   assert.deepEqual(receipt.descriptors.map(row=>[row.site,row.path,row.order,row.wrapper.slot,row.target.executions,row.wrapper.executions,row.wrapper.instance]),witness.applications.map(app=>{
    const call=witness.sourceSites.calls.find(c=>c.id===app.site)
    const leaf=witness.leaves.find(row=>row.application?.site===app.site)
    return [app.site,app.path,call.call.end,leaf.drawingFieldSlots[1],0,0,receipt.owner.instance]
   }))
   assert.deepEqual(receipt.leaves.map(row=>[row.path,row.fieldSlots,row.producerSite,row.cell.executions]),witness.leaves.map(row=>[row.drawingPath,row.drawingFieldSlots,row.site,0]))
   assert.deepEqual(receipt.leaves.map(row=>[row.sourceCell.slot,row.sourceCell.instance,row.sourceCell.executions]),witness.leaves.map(row=>[row.site+'-'+witness.sourceSites.calls.find(call=>call.id===row.site).call.end,receipt.owner.instance,0]))
   assert.deepEqual(receipt.operands.map(row=>[row.site,row.id,row.instance]),witness.applications.map(app=>[app.site,'builtin' in app.handle?'source-layer:builtin:default':receipt.declarations.find(row=>row.site===app.handle.site).id,receipt.owner.instance]))
   const distinct=receipt.descriptors.flatMap(row=>[row.wrapper.cell,row.target.cell,row.operand.cell]);assert.equal(new Set(distinct).size,distinct.length)
   const operandCells=receipt.descriptors.map(row=>row.operand.cell),declarationCells=receipt.declarationCells.map(row=>row.cell)
   assert.deepEqual(receipt.reads.filter(row=>operandCells.includes(row.cell)).map(row=>row.cell),operandCells)
   assert.deepEqual(receipt.reads.map(row=>row.cell),[...declarationCells,operandCells[0],declarationCells[0],...operandCells.slice(1)])
   assert(receipt.reads.every(row=>row.instance===receipt.owner.instance))
   assert(receipt.declarationCells.every(row=>row.executions===1))
   console.log(JSON.stringify({generation:i+1,id,artifact:createHash('sha256').update(wasm).digest('hex'),counts:receipt.counts,reads:receipt.reads.length,descriptors:receipt.descriptors.length,leaves:receipt.leaves.length,targetExecutions:receipt.targetExecutions,concreteApplications:receipt.concreteApplications}))
  }
  const id=randomUUID(),actual=await run(await bundle(valid,true,false),id),expected=await run(await bundle(oracle,false,false),id)
  assert.equal(actual.status,'ordinary',JSON.stringify(actual));assert.equal(expected.status,'ordinary',JSON.stringify(expected));assert.deepEqual(actual,expected)
  assert.equal(actual.counts.constructions,9);assert.equal(actual.counts.dispatches,9);assert.equal(actual.returned.layer.applications.rows.length,3);assert.equal(actual.returned.layer.applications.census.length,3)
  console.log(JSON.stringify({ordinary:actual.counts,concreteApplications:actual.returned.layer.applications.rows.length,geometryRows:actual.geometry.length}))
  const invalid=await run(await bundle(poison,true,false),id),ordinaryInvalid=await run(await bundle(prepare(fixture(true),false),false,false),id)
  assert.equal(invalid.status,'error');assert.equal(ordinaryInvalid.status,'error');assert.equal(invalid.diagnostic,ordinaryInvalid.diagnostic);console.log(JSON.stringify({ordinaryInvalid:invalid.diagnostic}))
 })
})
test('ordinary structural scope holds local record aliases and nested presentation instead of extending the metadata grammar',()=>{
 const aliased=fixture(false).replace('return {drawing:{cutting:inLayer({edge:selected},cut)', 'const cutting={edge:selected}\n return {drawing:{cutting:inLayer(cutting,cut)')
 assert.throws(()=>prepare(aliased,true),/Unsupported selective Canvas/)
 const nested=fixture(false).replace('inLayer({edge:selected},cut)','inLayer({edge:inLayer(selected,defaultLayer)},cut)')
 assert.throws(()=>prepare(nested,true),/Unproven formal public drawing selection|Unsupported selective Canvas/)
})
