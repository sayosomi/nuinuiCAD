import assert from 'node:assert/strict'
import fs,{readFileSync,existsSync,mkdtempSync,rmSync,writeFileSync,symlinkSync,linkSync} from 'node:fs'
import {syncBuiltinESMExports} from 'node:module'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import * as compiler from '../src/compiler.ts'
import {formalSavedInputState,prepareSavedFormalSelection} from '../../../vscode-extension/src/typeScriptFormalSavedInputs.ts'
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

test('formal saved Host bridge uses real disk, refuses editor overlays and stale saved dependencies before actual Worker dispatch',()=>actualBrowser(async run=>{
  const projectRoot=mkdtempSync(join(tmpdir(),'nui-formal-saved-host-'))
  const rootFile=join(projectRoot,'entry.ts'),dependency=join(projectRoot,'body.ts')
  try{
    writeFileSync(rootFile,files['entry.ts']);writeFileSync(dependency,files['body.ts'])
    let revision='saved-1',permitted=true,selectedOutput:FormalOutputDeclaration|undefined=declaration
    const buffer={uri:{scheme:'file',fsPath:dependency},isClosed:false,isDirty:false,getText:()=>files['body.ts']}
    const workspace={isTrusted:true,textDocuments:[buffer]}
    const owner={projectRoot,workspace,selection:()=>({revision,permitted,selectedOutput})}
    const first=await prepareSavedFormalSelection(owner,compiler)
    assert.equal(first.exportEligible,false)
    assert.equal(first.discovered.declaration.id,declaration.id)
    const result=await run(first.prepared,first.authority())
    assert.equal(result.status,'drawing-computed')
    if(result.status!=='drawing-computed')throw Error('Expected actual saved drawing')
    assert.equal(result.drawing.demand?.counts.dispatches,3)
    const line=result.drawing.canvasGeometry?.find(row=>row.kind==='segment')
    assert.ok(line&&line.kind==='segment')
    assert.deepEqual([line.start,line.end],[{x:2,y:5},{x:6,y:5}])

    // Even a dirty same-text alias cannot be hidden by a clean buffer.
    const alias=join(projectRoot,'alias.ts')
    symlinkSync(dependency,alias)
    const dirty={...buffer,uri:{scheme:'file',fsPath:alias},isDirty:true}
    workspace.textDocuments.push(dirty)
    assert.equal(first.authority(),undefined)
    await assert.rejects(prepareSavedFormalSelection(owner,compiler),/saved source/)
    assert.equal((await run(first.prepared,first.authority(),'no-dispatch')).status,'cancelled')
    workspace.textDocuments.pop()
    const hardAlias=join(projectRoot,'hard-alias.ts')
    linkSync(dependency,hardAlias)
    assert.equal(fs.statSync(dependency).ino,fs.statSync(hardAlias).ino)
    const hard={...buffer,uri:{scheme:'file',fsPath:hardAlias},isDirty:false}
    workspace.textDocuments.push(hard)
    const cleanAlias=await prepareSavedFormalSelection(owner,compiler)
    assert.ok(cleanAlias.authority())
    hard.isDirty=true
    assert.equal(cleanAlias.authority(),undefined,'dirty same-inode alias, same text')
    await assert.rejects(prepareSavedFormalSelection(owner,compiler),/saved source/)
    assert.equal((await run(cleanAlias.prepared,cleanAlias.authority(),'no-dispatch')).status,'cancelled')
    hard.isDirty=false;hard.getText=()=>files['body.ts']+'\n// stale alias bytes'
    await assert.rejects(prepareSavedFormalSelection(owner,compiler),/saved source/)
    workspace.textDocuments.pop()
    assert.equal(first.authority(),undefined,'observed revocation cannot revive at the same revision')
    const clean=await prepareSavedFormalSelection(owner,compiler)
    assert.ok(clean.authority())
    assert.throws(()=>formalSavedInputState(owner).read('alias.ts'),/symlink/)
    assert.throws(()=>formalSavedInputState(owner).read('../entry.ts'),/escapes/)
    buffer.getText=()=>files['body.ts']+'\n// stale unsaved bytes'
    assert.equal(clean.authority(),undefined)
    buffer.getText=()=>files['body.ts']
    const trusted=await prepareSavedFormalSelection(owner,compiler)
    workspace.isTrusted=false
    assert.equal(trusted.authority(),undefined)
    await assert.rejects(prepareSavedFormalSelection(owner,compiler),/authority/)
    workspace.isTrusted=true
    const allowed=await prepareSavedFormalSelection(owner,compiler)
    permitted=false
    assert.equal(allowed.authority(),undefined)
    permitted=true;selectedOutput=undefined
    await assert.rejects(prepareSavedFormalSelection(owner,compiler),/No explicit/)
    selectedOutput=declaration
    const previous=await prepareSavedFormalSelection(owner,compiler)
    revision='saved-2'
    assert.equal(previous.authority(),undefined)

    // A changed saved dependency under the same revision is independently
    // checked from actual disk, regardless of any open clean buffer.
    workspace.textDocuments=[]
    const second=await prepareSavedFormalSelection(owner,compiler)
    const next=files['body.ts'].replace('point(2,5)','point(3,5)')
    writeFileSync(dependency,next)
    assert.equal(second.authority(),undefined)
    assert.equal((await run(second.prepared,second.authority(),'no-dispatch')).status,'cancelled')
    const fresh=await prepareSavedFormalSelection(owner,compiler)
    const changed=await run(fresh.prepared,fresh.authority())
    assert.equal(changed.status,'drawing-computed')
    if(changed.status!=='drawing-computed')throw Error('Expected fresh saved drawing')
    assert.equal(changed.exportEligible,false)
    assert.equal(changed.drawing.demand?.counts.dispatches,3)
    const updated=changed.drawing.canvasGeometry?.find(row=>row.kind==='segment')
    assert.ok(updated&&updated.kind==='segment')
    assert.deepEqual([updated.start,updated.end],[{x:3,y:5},{x:7,y:5}])
    const cancelled=await prepareSavedFormalSelection(owner,compiler)
    cancelled.retire()
    assert.equal((await run(cancelled.prepared,cancelled.authority(),'no-dispatch')).status,'cancelled')
    rmSync(dependency)
    assert.equal(fresh.authority(),undefined)
  }finally{rmSync(projectRoot,{recursive:true,force:true})}
}))


test('formal saved-source bytes belong to one opened inode under deterministic task-local pathname substitution',()=>{
  const task=mkdtempSync(join(tmpdir(),'nui-formal-inode-')),projectRoot=join(task,'project'),foreign=join(task,'foreign'),held=join(task,'held')
  fs.mkdirSync(projectRoot);fs.mkdirSync(foreign)
  const authored=join(projectRoot,'entry.ts'),other=join(foreign,'entry.ts')
  const text=files['entry.ts']
  writeFileSync(authored,text);writeFileSync(other,'// different task-local contents')
  const owner={projectRoot,workspace:{isTrusted:true,textDocuments:[]},selection:()=>({revision:'1',permitted:true,selectedOutput:declaration})}
  const state=formalSavedInputState(owner),actual=fs.realpathSync(authored)
  const originalOpen=fs.openSync,originalRead=fs.readSync
  const substitute=<T>(operation:()=>T):T=>{
    fs.renameSync(projectRoot,held);fs.symlinkSync(foreign,projectRoot,'dir')
    try{return operation()}finally{fs.unlinkSync(projectRoot);fs.renameSync(held,projectRoot)}
  }
  let opened:number|undefined,swapOpen=false,swapRead=false
  try{
    // Deterministic fault at open: even if the inspected pathname is restored
    // before fstat, the foreign descriptor may not be used and must close.
    fs.openSync=((path,...args)=>{
      if(path!==actual||swapOpen)return (originalOpen as (...values:unknown[])=>number)(path,...args)
      swapOpen=true
      opened=substitute(()=>(originalOpen as (...values:unknown[])=>number)(path,...args))
      return opened
    }) as typeof fs.openSync
    syncBuiltinESMExports()
    assert.throws(()=>state.read('entry.ts'),/changed while opening/)
    assert.equal(swapOpen,true);assert.notEqual(opened,undefined)
    assert.throws(()=>fs.fstatSync(opened!),/EBADF/)
    fs.openSync=originalOpen;syncBuiltinESMExports()

    // Deterministic fault at read: path is temporarily redirected, but
    // a descriptor read still receives the original task-owned source.
    const identity=fs.statSync(authored,{bigint:true})
    fs.readSync=((fd,...args)=>{
      const current=fs.fstatSync(fd,{bigint:true})
      const read=()=> (originalRead as (...values:unknown[])=>number)(fd,...args)
      if(swapRead||current.dev!==identity.dev||current.ino!==identity.ino)return read()
      swapRead=true
      return substitute(read)
    }) as typeof fs.readSync
    syncBuiltinESMExports()
    assert.deepEqual(state.read('entry.ts'),{saved:true,text})
    assert.equal(swapRead,true)
    assert.equal(readFileSync(authored,'utf8'),text)
    // A replacement root with identical path and source text is a different
    // project identity, and an earlier captured state's reader refuses it.
    fs.renameSync(projectRoot,held);fs.mkdirSync(projectRoot);writeFileSync(authored,text)
    assert.notEqual(formalSavedInputState(owner).projectId,state.projectId)
    assert.throws(()=>state.read('entry.ts'),/escapes/)
  }finally{
    fs.openSync=originalOpen;fs.readSync=originalRead;syncBuiltinESMExports()
    rmSync(task,{recursive:true,force:true})
  }
})
