import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
import {createServer} from 'node:http'
import {fileURLToPath} from 'node:url'
import test from 'node:test'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {discoverFormalOutput,prepareFormalComputation,currentFormalComputation,formalComputationAuthority} from '../src/formal-output.ts'
import type {FormalHostState,FormalOutputDeclaration,PreparedFormalComputation} from '../src/formal-output.ts'
import type {FormalDrawingResult} from '../src/formal-execution.ts'
import {captureFormalPreparation,formalPreparationSeal} from '../src/formal-preparation-seal.ts'

const wasm=readFileSync(process.env.NUI_GEOMETRY_WASM!)
const root=fileURLToPath(new URL('../../../',import.meta.url))
const header="import {canvas,definePart,point,offset,segment} from '@nuinuicad/sdk'\n"
const files={
  'entry.ts':header+`import {Body} from './body.ts'
const Bad=definePart({draw:()=>({drawing:{bad:point(1/0,0)}})})
export const example=canvas({draw:()=>Bad({})})
export const other=definePart({draw:()=>({drawing:{bad:point(1/0,0)}})})
export const Selected=definePart({draw:()=>{
  const body=Body({})
  const endpoint=offset(body.joint,4,0)
  const cold=point(1/0,0)
  return {drawing:{line:segment(body.joint,endpoint)}}
}})`,
  'body.ts':header+`export const Body=definePart({draw:()=>{
  const joint=point(2,5)
  const cold=point(1/0,0)
  return {drawing:{joint,cold},refs:{joint}}
}})`
}
const declaration:FormalOutputDeclaration={kind:'formal-output',id:'chosen-svg',root:{file:'entry.ts',exportName:'Selected'}}
function host(initial:Record<string,string>=files){
  const contents=new Map(Object.entries(initial)),dirty=new Set<string>()
  let revision='1',trusted=true,permitted=true,selectedOutput=declaration
  const state=():FormalHostState=>({projectId:'formal',revision,trusted,permitted,selectedOutput,read:file=>{
    const text=contents.get(file)
    if(text===undefined)throw Error('Missing saved dependency: '+file)
    return {text,saved:!dirty.has(file)}
  }})
  return {state,contents,dirty,rev:(value:string)=>revision=value,trust:(value:boolean)=>trusted=value,permit:(value:boolean)=>permitted=value,select:(value:string,root=declaration.root)=>selectedOutput={kind:'formal-output',id:value,root}}
}

test('formal designation is inert and distinct from Canvas, ordinary TS and copied discovery',async()=>{
  const h=host()
  const discovered=discoverFormalOutput(declaration,h.state())
  assert.equal(discovered.exportEligible,false)
  assert.equal(discovered.identity.entry.exportName,'Selected')
  assert.equal(discovered.identity.entry.file,'entry.ts')
  for(const exportName of ['example','Missing'])assert.throws(()=>discoverFormalOutput({...declaration,root:{...declaration.root,exportName}},h.state()),/directly exported/)
  await assert.rejects(prepareFormalComputation({...discovered},h.state),/Unproven/)
  const typed=host({...files,'entry.ts':files['entry.ts']+'\nexport const ordinary=()=>2'})
  assert.throws(()=>discoverFormalOutput({...declaration,root:{...declaration.root,exportName:'ordinary'}},typed.state()),/directly exported/)
  const prepared=await prepareFormalComputation(discovered,h.state)
  assert.ok(prepared.execution.selective)
  assert.notEqual(prepared.execution.entry.file,discovered.identity.entry.file)
  assert.equal(prepared.exportEligible,false)
  assert.equal(currentFormalComputation(prepared,h.state()),true)
  assert.equal(currentFormalComputation({...prepared},h.state()),false)
  const authority=formalComputationAuthority(prepared,h.state())
  assert.ok(authority?.preparationSeal)
  assert.equal(formalComputationAuthority({...prepared,execution:{...prepared.execution,bundle:prepared.execution.bundle+'\n// substituted'}},h.state()),undefined)
  assert.equal(authority.preparationSeal,await formalPreparationSeal(captureFormalPreparation(structuredClone(prepared)).canonical))
  h.dirty.add('body.ts')
  assert.equal(currentFormalComputation(prepared,h.state()),false)
  h.dirty.clear()
  h.contents.set('body.ts',files['body.ts'].replace('point(2,5)','point(3,5)'))
  assert.equal(currentFormalComputation(prepared,h.state()),false,'same version but changed bytes')
  await assert.rejects(prepareFormalComputation(discovered,h.state),/changed/)
  h.contents.set('body.ts',files['body.ts'])
  h.rev('2')
  assert.equal(currentFormalComputation(prepared,h.state()),false,'same bytes but stale generation')
  h.rev('1');h.select(declaration.id,{...declaration.root,exportName:'other'})
  assert.equal(currentFormalComputation(prepared,h.state()),false,'same designation ID but changed root')
  h.select('other')
  assert.equal(currentFormalComputation(prepared,h.state()),false,'same source root but another formal selection')
  const other=await prepareFormalComputation(discoverFormalOutput({...declaration,id:'other'},h.state()),h.state)
  assert.notEqual(other.execution.sourceFingerprint,prepared.execution.sourceFingerprint)
  h.select(declaration.id);h.trust(false)
  assert.equal(currentFormalComputation(prepared,h.state()),false)
  h.trust(true);h.permit(false)
  assert.equal(currentFormalComputation(prepared,h.state()),false)
})

test('formal seal owns exact data without signed-zero, absent or accessor collisions',async()=>{
  const zero=await formalPreparationSeal(captureFormalPreparation({value:0}).canonical)
  const negativeZero=await formalPreparationSeal(captureFormalPreparation({value:-0}).canonical)
  const absent=await formalPreparationSeal(captureFormalPreparation({}).canonical)
  const undefinedOwn=await formalPreparationSeal(captureFormalPreparation({value:undefined}).canonical)
  assert.notEqual(zero,negativeZero);assert.notEqual(absent,undefinedOwn)
  const original={nested:{value:1}},captured=captureFormalPreparation(original)
  original.nested.value=2
  assert.equal(captured.owned.nested.value,1);assert.ok(Object.isFrozen(captured.owned.nested))
  assert.throws(()=>captureFormalPreparation({get value(){throw Error('getter executed')}}),/own data/)
  assert.throws(()=>captureFormalPreparation({value:Infinity}),/number/)
})

test('formal selection refuses applicable static errors, unresolved or unsaved dependencies and late preparation',async()=>{
  for(const [name,changed] of [
    ['unrelated static error',{...files,'entry.ts':files['entry.ts']+'\nconst unrelated:number="wrong"'}],
    ['imported static error',{...files,'body.ts':files['body.ts']+'\nconst unrelated:number="wrong"'}],
  ] as const)assert.throws(()=>discoverFormalOutput(declaration,host(changed).state()),/static errors/,name)
  const missing=host({'entry.ts':files['entry.ts']})
  assert.throws(()=>discoverFormalOutput(declaration,missing.state()),/Missing saved dependency/)
  const h=host();h.dirty.add('entry.ts')
  assert.throws(()=>discoverFormalOutput(declaration,h.state()),/saved source/)
  h.dirty.clear()
  const discovered=discoverFormalOutput(declaration,h.state())
  const pending=prepareFormalComputation(discovered,h.state);h.dirty.add('body.ts')
  await assert.rejects(pending,/saved source/)
})

async function actualBrowser(check:(run:(prepared:PreparedFormalComputation,authority:ReturnType<typeof formalComputationAuthority>,mode?:'cancel'|'stale'|'cloned'|'abort'|'no-dispatch'|'revoke-seal'|'mutate-candidate'|'mutate-wasm')=>Promise<FormalDrawingResult>)=>Promise<void>){
  const js=(await build({stdin:{contents:`
    import { runFormalDrawing } from './packages/pattern-runtime/src/formal-execution.ts'
    import { BrowserWorkerTransport } from './packages/pattern-runtime/src/browser.ts'
    globalThis.formalRun=async (prepared,initial,encoded,mode)=>{
      let authority=initial
      const signal=new AbortController()
      const wasm=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))
      if(mode==='cancel')signal.abort()
      const pending=runFormalDrawing(prepared,()=>authority,()=>{
        if(mode==='no-dispatch')throw Error('Unexpected altered preparation dispatch')
        const transport=new BrowserWorkerTransport(document)
        if(mode==='revoke-seal')return {run:(...args)=>{
          const pending=transport.run(...args)
          authority={...authority,preparationSeal:'revoked'}
          return pending
        },dispose:()=>transport.dispose()}
        return mode==='cloned'?{run:async(...args)=>({...await transport.run(...args)}),dispose:()=>transport.dispose()}:transport
      },wasm,10000,signal.signal)
      if(mode==='stale')authority=undefined
      if(mode==='abort')signal.abort()
      if(mode==='mutate-candidate')prepared.execution.bundle+=' // later caller mutation'
      // Byte 7 is the final byte of the actual WASM version header. Change
      // it only after invocation, before the asynchronous seal resolves.
      if(mode==='mutate-wasm'){
        if(wasm[7]!==0)throw Error('Expected real WebAssembly version header')
        wasm[7]=255
      }
      return pending
    }`,resolveDir:root,loader:'ts'},bundle:true,write:false,platform:'browser',format:'iife',target:'es2022'})).outputFiles[0]!.text
  const executable=[process.env.CHROME_BIN,'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/usr/bin/google-chrome',chromium.executablePath()].find(p=>p&&existsSync(p))
  if(!executable)throw Error('Sandbox-enabled Chromium required')
  const server=createServer((_req,res)=>{res.setHeader('Content-Type','text/html');res.end('<!doctype html><body></body>')})
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r))
  const addr=server.address();assert.ok(addr&&typeof addr!=='string')
  let browser:Awaited<ReturnType<typeof chromium.launch>>|undefined
  try{
    browser=await chromium.launch({executablePath:executable,headless:true,chromiumSandbox:true})
    const page=await browser.newPage();await page.goto('http://127.0.0.1:'+addr.port);await page.addScriptTag({content:js})
    await check((prepared,authority,mode)=>page.evaluate(({prepared,authority,encoded,mode})=>
      (globalThis as unknown as {formalRun:(p:PreparedFormalComputation,a:typeof authority,w:string,m:typeof mode)=>Promise<FormalDrawingResult>}).formalRun(prepared,authority,encoded,mode),
      {prepared,authority,encoded:wasm.toString('base64'),mode}))
  }finally{
    await browser?.close()
    await new Promise<void>((r,j)=>server.close(e=>e?j(e):r()))
  }
}

test('formal required drawing runs only selected native closure, rejects required failure and stale/cancelled result',()=>actualBrowser(async run=>{
  const h=host(),discovered=discoverFormalOutput(declaration,h.state()),prepared=await prepareFormalComputation(discovered,h.state)
  const authority=formalComputationAuthority(prepared,h.state())
  const started=performance.now(),result=await run(prepared,authority),ms=performance.now()-started
  assert.equal(result.status,'drawing-computed',JSON.stringify(result))
  assert.equal(result.exportEligible,false)
  if(result.status!=='drawing-computed')throw Error('Expected actual demanded drawing')
  assert.deepEqual(result.identity,discovered.identity)
  assert.deepEqual(result.declaration,discovered.declaration)
  assert.equal(result.drawing.demand?.counts.dispatches,3)
  assert.equal(result.drawing.demand?.counts.constructions,3)
  assert.equal(result.drawing.canvasGeometry?.length,3)
  const line=result.drawing.canvasGeometry?.find(item=>item.kind==='segment')
  assert.ok(line&&line.kind==='segment')
  assert.deepEqual([line.start,line.end],[{x:2,y:5},{x:6,y:5}])
  assert.ok(result.drawing.demand?.work.every(row=>!row.site.includes(prepared.execution.entry.file)))
  console.log('Formal required drawing: 3 actual native dispatches, 3 rows; browser dispatch/transfer/admission ms',Math.round(ms))
  assert.equal(currentFormalComputation(prepared,h.state()),true)
  assert.equal((await run(prepared,authority,'cancel')).status,'cancelled')
  assert.equal((await run(prepared,authority,'stale')).status,'cancelled')
  assert.equal((await run(prepared,authority,'abort')).status,'cancelled')
  assert.equal((await run({...prepared,declaration:{...prepared.declaration,id:'not-selected'}},authority)).status,'cancelled')
  assert.equal((await run(prepared,undefined)).status,'cancelled')
  assert.equal((await run(prepared,authority,'cloned')).status,'error')
  const changedBundle={...prepared,execution:{...prepared.execution,bundle:prepared.execution.bundle+'\n// substituted exact bundle'}}
  assert.equal((await run(changedBundle,authority,'no-dispatch')).status,'cancelled')
  // Alter the actual demanded Point's compiled operand without changing
  // its authored site, receipt identity or trusted host authority.
  const pointSite=result.drawing.demand!.work.find(row=>row.site.startsWith('body.ts:'))!.site
  const quoted=JSON.stringify(pointSite).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')
  const compiledPoint=new RegExp('('+quoted+',\\s*point,\\s*\\[)2,\\s*5\\]')
  const substituted=prepared.execution.bundle.replace(compiledPoint,(_match,prefix:string)=>prefix+'9, 5]')
  assert.notEqual(substituted,prepared.execution.bundle,'actual compiled demanded point operand')
  assert.equal((await run({...prepared,execution:{...prepared.execution,bundle:substituted}},authority,'no-dispatch')).status,'cancelled')
  const changedPlan={...prepared,execution:{...prepared.execution,selective:{...prepared.execution.selective!,
    slots:[...prepared.execution.selective!.slots,'forged:0-1']}}}
  assert.equal((await run(changedPlan,authority,'no-dispatch')).status,'cancelled')
  const changedIdentity={...prepared,identity:{...prepared.identity,sourceFingerprint:'forged'}}
  assert.equal((await run(changedIdentity,authority,'no-dispatch')).status,'cancelled')
  // The same legitimate authority and same execution identity cannot
  // authorize an added prepared field, even when ordinary checks ignore it.
  const altered={...prepared,execution:{...prepared.execution,curveSideStepTarget:undefined}} as unknown as PreparedFormalComputation
  assert.equal((await run(altered,authority,'no-dispatch')).status,'cancelled')
  assert.equal((await run(prepared,authority,'revoke-seal')).status,'cancelled')
  const owned=await run(prepared,authority,'mutate-candidate')
  assert.equal(owned.status,'drawing-computed')
  const ownedArtifact=await run(prepared,authority,'mutate-wasm')
  assert.equal(ownedArtifact.status,'drawing-computed')
  if(ownedArtifact.status!=='drawing-computed')throw Error('Expected owned artifact result')
  assert.deepEqual(ownedArtifact.drawing.canvasGeometry,result.drawing.canvasGeometry)
  assert.equal(ownedArtifact.drawing.demand?.counts.dispatches,3)
  const bad=host({...files,'body.ts':files['body.ts'].replace('point(2,5)','point(1/0,5)')})
  const invalid=await prepareFormalComputation(discoverFormalOutput(declaration,bad.state()),bad.state)
  const failure=await run(invalid,formalComputationAuthority(invalid,bad.state()))
  assert.equal(failure.status,'error')
  assert.equal(failure.exportEligible,false)
  // The explicitly designated independent failing formal root is not
  // confused with the valid one or ordinary Canvas sample.
  h.select('other',{...declaration.root,exportName:'other'})
  const other=await prepareFormalComputation(discoverFormalOutput({...declaration,id:'other',root:{...declaration.root,exportName:'other'}},h.state()),h.state)
  assert.equal((await run(other,formalComputationAuthority(other,h.state()))).status,'error')
  h.select(declaration.id)
  h.contents.set('body.ts',files['body.ts']+'\n')
  assert.equal(currentFormalComputation(prepared,h.state()),false)
  assert.equal(formalComputationAuthority(prepared,h.state()),undefined)
}))
