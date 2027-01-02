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
import {layoutSource,assertLayoutPhysicalOracle,printCases,assertPrintPhysicalOracle} from './formal-layout-oracle.ts'
import {createHash} from 'node:crypto'
import {MAX_CANVAS_GEOMETRY_ITEMS} from '../src/canvas-geometry.ts'
import {formalLayoutInputs} from '../src/formal-layout-evidence.ts'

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

type BrowserMode='cancel'|'stale'|'cloned'|'abort'|'no-dispatch'|'revoke-seal'|'mutate-candidate'|'mutate-wasm'|'mutate-layout'|'mutate-layout-shared'|'changed-layout-authority'
type PhysicalMode='normal'|'stale-after'|'stale-during'|'abort-after'|'wrong-format'|'last-print-page'
type PhysicalWitness=Readonly<{drawing:FormalDrawingResult;copied:unknown;physical:unknown;repeated:unknown}>
type BrowserRun=(prepared:PreparedFormalComputation,authority:ReturnType<typeof formalComputationAuthority>,mode?:BrowserMode)=>Promise<FormalDrawingResult>
type PhysicalRun=(prepared:PreparedFormalComputation,authority:ReturnType<typeof formalComputationAuthority>,mode?:BrowserMode,project?:PhysicalMode)=>Promise<PhysicalWitness>
async function actualBrowser(check:(run:BrowserRun,physical:PhysicalRun)=>Promise<void>){
  const js=(await build({stdin:{contents:`
    import { runFormalDrawing } from './packages/pattern-runtime/src/formal-execution.ts'
    import { BrowserWorkerTransport } from './packages/pattern-runtime/src/browser.ts'
    import { computeFormalPhysicalSvg,computeFormalPhysicalPrint } from './src/output/formalPhysicalLayout.ts'
    globalThis.formalRun=async (prepared,initial,encoded,mode,project)=>{
      let authority=initial,projecting=false,projectionChecks=0
      // A caller-only mutation differs from changing the live authority's
      // aliased descriptor. The page bridge preserves shared references.
      if(mode==='mutate-layout')prepared=structuredClone(prepared)
      if(mode==='mutate-layout-shared'&&prepared.declaration.layout!==authority.declaration.layout)throw Error('Expected actual aliased handoff')
      const signal=new AbortController()
      const wasm=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))
      if(mode==='cancel')signal.abort()
      const pending=runFormalDrawing(prepared,()=>project==='stale-during'&&projecting&&++projectionChecks>1?undefined:authority,()=>{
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
      if(mode==='mutate-layout'||mode==='mutate-layout-shared')prepared.declaration.layout.placements[0].at.x=999
      if(mode==='changed-layout-authority')authority={...authority,declaration:{...authority.declaration,layout:{...authority.declaration.layout,marginMm:99}}}
      // Byte 7 is the final byte of the actual WASM version header. Change
      // it only after invocation, before the asynchronous seal resolves.
      if(mode==='mutate-wasm'){
        if(wasm[7]!==0)throw Error('Expected real WebAssembly version header')
        wasm[7]=255
      }
      const drawing=await pending
      if(!project)return drawing
      if(project==='stale-after')authority=undefined
      if(project==='abort-after')signal.abort()
      const isPrint=prepared.declaration.layout?.kind==='private-print-layout'
      const compute=isPrint?computeFormalPhysicalPrint:computeFormalPhysicalSvg
      const copied=compute({...drawing})
      projecting=true
      if(project==='wrong-format'){
        const physical=(isPrint?computeFormalPhysicalSvg:computeFormalPhysicalPrint)(drawing)
        return {drawing,copied,physical,repeated:compute(drawing)}
      }
      let physical=compute(drawing)
      if(isPrint&&physical.status==='physical-computed'){
        const grid=physical.physical.print.grid
        if('pages' in grid||'rustPayload' in physical.physical)throw Error('Unexpected eager private print result')
        // Only the known tiny independent matrix is materialized by this
        // test observer, each page obtained through the exact lazy API.
        const {pageAt,...summary}=grid
        const requested=project==='last-print-page'?[grid.pageCount-1]:
          grid.pageCount<=16?Array.from({length:grid.pageCount},(_,i)=>i):[]
        if(!requested.length)throw Error('Unexpected print fixture size')
        physical={...physical,physical:{...physical.physical,print:{...physical.physical.print,grid:summary,
          observedPages:requested.map(pageAt)}}}
      }
      const repeated=compute(drawing)
      return {drawing,copied,physical,repeated}
    }`,resolveDir:root,loader:'ts'},bundle:true,write:false,platform:'browser',format:'iife',target:'es2022',define:{'import.meta.env.VITE_EVALUATION_ENGINE':'undefined'}})).outputFiles[0]!.text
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
      {prepared,authority,encoded:wasm.toString('base64'),mode}),
      (prepared,authority,mode,project='normal')=>page.evaluate(({prepared,authority,encoded,mode,project})=>
      (globalThis as unknown as {formalRun:(p:PreparedFormalComputation,a:typeof authority,w:string,m:typeof mode,x:typeof project)=>Promise<PhysicalWitness>}).formalRun(prepared,authority,encoded,mode,project),
      {prepared,authority,encoded:wasm.toString('base64'),mode,project}))
  }finally{
    await browser?.close()
    await new Promise<void>((r,j)=>server.close(e=>e?j(e):r()))
  }
}

test('formal required drawing runs only selected native closure, rejects required failure and stale/cancelled result',()=>actualBrowser(async(run,project)=>{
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
  assert.deepEqual((await project(prepared,authority)).physical,{status:'cancelled',exportEligible:false},'whole formal drawing is not a Layout projection')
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

const layoutDeclaration={...declaration,layout:{kind:'private-svg-layout',selection:['cutting'],origin:['origin'],placements:[
  {id:'one',at:{x:40,y:226},scale:2,angleDeg:90,mirror:'both'},
  {id:'two',at:{x:400,y:30},scale:1,angleDeg:0,mirror:true}
],marginMm:4}} satisfies FormalOutputDeclaration
function layoutHost(text=layoutSource,selected:FormalOutputDeclaration=layoutDeclaration){
  const contents=new Map([['entry.ts',text]])
  let state:FormalHostState={projectId:'private-layout',revision:'1',trusted:true,permitted:true,selectedOutput:selected,read:file=>{
    const source=contents.get(file);if(source===undefined)throw Error('Missing saved file')
    return {saved:true,text:source}
  }}
  return {current:()=>state,contents,update:(patch:Partial<FormalHostState>)=>{state={...state,...patch}}}
}
test('private saved formal SVG selects one actual public drawing box, skips cold drawn sibling and consumes physical evidence once',()=>actualBrowser(async(_run,project)=>{
  const projectRoot=mkdtempSync(join(tmpdir(),'nui-formal-layout-saved-')),entry=join(projectRoot,'entry.ts')
  try{
    writeFileSync(entry,layoutSource)
    let selectedOutput=layoutDeclaration,revision='layout-saved-1'
    const buffer={uri:{scheme:'file',fsPath:entry},isClosed:false,isDirty:false,getText:()=>layoutSource}
    const workspace={isTrusted:true,textDocuments:[buffer]}
    const owner={projectRoot,workspace,selection:()=>({revision,permitted:true,selectedOutput})}
    const saved=await prepareSavedFormalSelection(owner,compiler)
    const {prepared}=saved
    assert.ok(prepared.layoutProof)
    assert.equal(prepared.layoutProof.leaves.length,6)
    assert.deepEqual(prepared.layoutProof.leaves.map(l=>l.publicPath[1]),['line','same','curve','sweep','open','joined'])
    const authority=saved.authority()
    const result=await project(prepared,authority)
    assert.equal(result.drawing.status,'drawing-computed',JSON.stringify(result.drawing))
    if(result.drawing.status!=='drawing-computed')throw Error('Expected formal Layout drawing')
    console.log('formal selected box native work',result.drawing.drawing.demand?.counts)
    assert.equal(result.drawing.drawing.demand?.counts.dispatches,13)
    assert.equal(result.drawing.drawing.demand?.frames.filter(f=>f.site===prepared.layoutProof?.rootCallSite).length,1)
    for(const cold of ['segment(point(1/0,0)','point(1/0,0)','segment(a,c)'])assert.equal(result.drawing.drawing.demand?.work.some(w=>w.site==='entry.ts:'+layoutSource.indexOf(cold)),false)
    assert.deepEqual(result.copied,{status:'cancelled',exportEligible:false})
    assert.deepEqual(result.repeated,{status:'cancelled',exportEligible:false})
    const physical=result.physical as {status:string;exportEligible:boolean;placements:{id:string;drawables:{name:string;elementId:string;kind:string;start?:{x:number;y:number}}[]}[];physical:{svg:{widthMm:number;heightMm:number};renderedBounds:unknown;bounds:unknown};artifactFingerprint:string;preparationSeal:string;origin:{position:{x:number;y:number};occurrence:{site:string}}}
    assert.equal(physical.status,'physical-computed',JSON.stringify(physical))
    assert.equal(physical.exportEligible,false)
    assertLayoutPhysicalOracle(physical.placements,physical.physical)
    assert.equal(physical.artifactFingerprint,createHash('sha256').update(wasm).digest('hex'))
    assert.equal(physical.preparationSeal,authority?.preparationSeal)
    assert.deepEqual(physical.origin.position,{x:2,y:3})
    const twinSite='entry.ts:'+layoutSource.indexOf('point(2,3)')
    assert.ok(result.drawing.drawing.demand?.work.some(w=>w.site===twinSite))
    assert.equal(physical.origin.occurrence.site,'entry.ts:'+layoutSource.indexOf('point(2,3)',layoutSource.indexOf('const origin=')))
    assert.notEqual(physical.origin.occurrence.site,twinSite)
    // Pure roster validator negative from the actual publication's rows.
    // It does not itself authenticate raw data or mint a physical lease.
    const drawing=result.drawing.drawing,demand=drawing.demand!,geometry=drawing.canvasGeometry!
    const originIndex=geometry.findIndex(r=>r.path.length===1&&r.path[0]==='origin')
    assert.ok(originIndex>=0)
    const alteredOrigin=demand.outputs.map((o,i)=>i===originIndex?{...o,site:twinSite}:o)
    assert.throws(()=>formalLayoutInputs(prepared.declaration,prepared.identity,prepared.layoutProof!,
      {...drawing,demand:{...demand,outputs:alteredOrigin}},physical.preparationSeal,physical.artifactFingerprint),/Unproven current/)
    const retainedGeometry=geometry.filter((_,i)=>i!==originIndex),retainedOutputs=demand.outputs.filter((_,i)=>i!==originIndex)
    assert.throws(()=>formalLayoutInputs(prepared.declaration,prepared.identity,prepared.layoutProof!,
      {...drawing,canvasGeometry:retainedGeometry,demand:{...demand,outputs:retainedOutputs}},physical.preparationSeal,physical.artifactFingerprint),/Unproven current/)
    assert.deepEqual(physical.placements.map(p=>[p.id,p.drawables.length]),[['one',12],['two',6]])
    assert.notEqual(physical.placements[0]!.drawables[0]!.elementId,physical.placements[0]!.drawables[1]!.elementId)
    assert.deepEqual(physical.placements[0]!.drawables[0]!.start,{x:34,y:236})
    assert.deepEqual(physical.placements[0]!.drawables[6]!.start,{x:34,y:216})
    assert.deepEqual(physical.placements[1]!.drawables[0]!.start,{x:395,y:33})
    assert.equal(physical.placements[0]!.drawables[0]!.elementId,physical.placements[1]!.drawables[0]!.elementId)
    assert.deepEqual((await project(prepared,authority,undefined,'stale-after')).physical,{status:'cancelled',exportEligible:false})
    assert.deepEqual((await project(prepared,authority,undefined,'stale-during')).physical,{status:'cancelled',exportEligible:false})
    assert.deepEqual((await project(prepared,authority,undefined,'abort-after')).physical,{status:'cancelled',exportEligible:false})
    assert.equal((await project({...prepared,layoutProof:{...prepared.layoutProof,leaves:prepared.layoutProof.leaves.slice(1)}},authority,'no-dispatch')).drawing.status,'cancelled')
    assert.equal((await project(prepared,authority,'cloned')).drawing.status,'error')
    const altered={...prepared,declaration:{...prepared.declaration,layout:{...prepared.declaration.layout!,marginMm:99}}}
    assert.equal((await project(altered,authority,'no-dispatch')).drawing.status,'cancelled')
    assert.equal((await project(prepared,authority,'changed-layout-authority')).drawing.status,'cancelled')
    assert.equal((await project(prepared,authority,'mutate-layout-shared')).drawing.status,'cancelled')
    for(const mode of ['mutate-layout','mutate-wasm'] as const){
      const owned=await project(prepared,authority,mode)
      const actual=owned.physical as typeof physical
      assert.equal(actual.status,'physical-computed')
      assert.deepEqual(actual.physical,physical.physical)
      assert.equal(actual.artifactFingerprint,physical.artifactFingerprint)
    }
    const hardAlias=join(projectRoot,'hard-alias.ts');linkSync(entry,hardAlias)
    workspace.textDocuments.push({...buffer,uri:{scheme:'file',fsPath:hardAlias},isDirty:true})
    assert.equal(saved.authority(),undefined,'same-inode dirty alias revokes even same text')
    assert.equal((await project(prepared,saved.authority(),'no-dispatch')).drawing.status,'cancelled')
    await assert.rejects(prepareSavedFormalSelection(owner,compiler),/saved source/)
    workspace.textDocuments.pop()
    assert.equal(saved.authority(),undefined,'observed stale saved projection never revives')
    const clean=await prepareSavedFormalSelection(owner,compiler)
    const changed={...layoutDeclaration,layout:{...layoutDeclaration.layout!,marginMm:5}}
    selectedOutput=changed
    assert.equal(clean.authority(),undefined,'changed private descriptor under same revision')
    assert.equal((await project(clean.prepared,clean.authority(),'no-dispatch')).drawing.status,'cancelled')
    selectedOutput=layoutDeclaration;revision='layout-saved-2'
    const fresh=await prepareSavedFormalSelection(owner,compiler)
    writeFileSync(entry,layoutSource+'\n// changed saved root')
    assert.equal(fresh.authority(),undefined)
    assert.equal((await project(fresh.prepared,fresh.authority(),'no-dispatch')).drawing.status,'cancelled')
    const invalid=layoutHost(layoutSource.replace('const origin=point(2,3)','const origin=point(1/0,3)'))
    const needed=await prepareFormalComputation(discoverFormalOutput(layoutDeclaration,invalid.current()),invalid.current)
    assert.equal((await project(needed,formalComputationAuthority(needed,invalid.current()))).drawing.status,'error')
    const operand=layoutHost(layoutSource.replace('point(17,6)','point(1/0,6)'))
    const required=await prepareFormalComputation(discoverFormalOutput(layoutDeclaration,operand.current()),operand.current)
    assert.equal((await project(required,formalComputationAuthority(required,operand.current()))).drawing.status,'error')
    const overflowSelection={...layoutDeclaration,layout:{...layoutDeclaration.layout!,placements:[{...layoutDeclaration.layout!.placements[0]!,scale:Number.MAX_VALUE}]}}
    const overflow=layoutHost(layoutSource,overflowSelection)
    const overflowPrepared=await prepareFormalComputation(discoverFormalOutput(overflowSelection,overflow.current()),overflow.current)
    const impossible=await project(overflowPrepared,formalComputationAuthority(overflowPrepared,overflow.current()))
    assert.equal(impossible.drawing.status,'drawing-computed')
    assert.equal((impossible.physical as {status:string}).status,'error')
    // Six path rows contain eight primitives. Repeated sides exceed the
    // existing native receipt budget without duplicating native computation.
    const manySelection={...layoutDeclaration,layout:{...layoutDeclaration.layout!,placements:Array.from({
      length:Math.floor(MAX_CANVAS_GEOMETRY_ITEMS/8)+1
    },(_,i)=>({id:'repeat'+i,at:{x:0,y:0},scale:1,angleDeg:0,mirror:false}))}}
    const many=layoutHost(layoutSource,manySelection)
    const manyPrepared=await prepareFormalComputation(discoverFormalOutput(manySelection,many.current()),many.current)
    const over=await project(manyPrepared,formalComputationAuthority(manyPrepared,many.current()))
    assert.equal(over.drawing.status,'drawing-computed')
    if(over.drawing.status!=='drawing-computed')throw Error('Expected actual required box before projection budget')
    assert.equal(over.drawing.drawing.demand?.counts.dispatches,13)
    assert.deepEqual(over.physical,{status:'error',diagnostic:'Formal SVG projection exceeds the private geometry receipt budget.',exportEligible:false})
  }finally{rmSync(projectRoot,{recursive:true,force:true})}
}))

test('private formal SVG discovery refuses missing, refs-only, mismatched drawing and unproved origin before dispatch',async()=>{
  for(const layout of [
    {...layoutDeclaration.layout!,selection:['missing']},
    {...layoutDeclaration.layout!,selection:['notDrawn']},
    {...layoutDeclaration.layout!,origin:['cutting','line']},
    {...layoutDeclaration.layout!,selection:[]},
    {...layoutDeclaration.layout!,placements:[]},
    {...layoutDeclaration.layout!,marginMm:Infinity},
    {...layoutDeclaration.layout!,kind:'private-print-layout' as 'private-svg-layout'}
  ]){
    const selected={...layoutDeclaration,layout},h=layoutHost(layoutSource,selected)
    assert.throws(()=>discoverFormalOutput(selected,h.current()))
  }
  const bad=layoutHost(layoutSource.replace('drawing:{cutting,cold}','drawing:{only:same,cold}'))
  assert.throws(()=>discoverFormalOutput(layoutDeclaration,bad.current()),/Unproven formal public drawing/)
  const empty=layoutHost(layoutSource.replace('const cutting={line,same,alias:line,curve,sweep,open,joined}','const cutting={}'))
  assert.throws(()=>discoverFormalOutput(layoutDeclaration,empty.current()),/Unproven formal public drawing/)
  const styled=layoutHost(layoutSource.replace('polyline,join}', 'polyline,join,style}').replace('const cutting=', 'const paint=style(line,{widthPx:2});const cutting='))
  assert.throws(()=>discoverFormalOutput(layoutDeclaration,styled.current()),/Unproven formal public drawing/)
  const derivedJoin=layoutHost(layoutSource.replace('polyline,join}', 'polyline,join,offsetLine}').replace('join([line,tail],false)','join([offsetLine([line],2),tail],false)'))
  assert.throws(()=>discoverFormalOutput(layoutDeclaration,derivedJoin.current()),/Unproven formal public drawing/)
  const mutable=structuredClone(layoutDeclaration),mutableHost=layoutHost(layoutSource,mutable)
  const pending=prepareFormalComputation(discoverFormalOutput(mutable,mutableHost.current()),mutableHost.current)
  mutableHost.update({selectedOutput:{...mutable,layout:{...mutable.layout!,marginMm:99}}})
  await assert.rejects(pending,/selection changed/)
  const staticError=layoutHost(layoutSource+'\nconst wrong:number="bad"')
  assert.throws(()=>discoverFormalOutput(layoutDeclaration,staticError.current()),/static errors/)
})

test('actual formal SVG refuses unrepresentable cubic and arc extrema before union, but preserves finite large geometry',()=>actualBrowser(async(_run,project)=>{
  const sourceFor=(body:string)=>`import {definePart,point,segment,bezier,arc} from '@nuinuicad/sdk'
export const Selected=definePart({draw:()=>{
  const origin=point(0,0)
  ${body}
  return {drawing:{cutting},refs:{cutting,origin}}
}})`
  const cubic=sourceFor('const a=point(0,0),b=point(0,0.1);const curve=bezier(a,b,{startAngle:0,startLength:1,endAngle:180,endLength:1});const cutting={curve}')
  const mixedArc=sourceFor("const curve=arc(point(1,0),1,0,10,'counterclockwise');const line=segment(point(0,0),point(0,0.1));const cutting={curve,line}")
  const hugeLine=sourceFor('const line=segment(point(1,0),point(1,1));const cutting={line}')
  const tinyLine=sourceFor('const line=segment(point(0,0),point(0.1,0));const cutting={line}')
  async function placed(text:string,scale:number,marginMm=4){
    const selected:FormalOutputDeclaration={...layoutDeclaration,layout:{...layoutDeclaration.layout!,marginMm,
      placements:[{id:'p',at:{x:0,y:0},scale,angleDeg:0,mirror:false}]}}
    const h=layoutHost(text,selected)
    const prepared=await prepareFormalComputation(discoverFormalOutput(selected,h.current()),h.current)
    const result=await project(prepared,formalComputationAuthority(prepared,h.current()))
    assert.equal(result.drawing.status,'drawing-computed',JSON.stringify(result.drawing))
    return result.physical as {status:string;diagnostic?:string;exportEligible:false;physical?:{svg:{widthMm:number;heightMm:number}}}
  }
  // Actual local cubic has x(0.5)=0.75. The placed controls are finite at
  // 1e308, but the ordinary analytic coefficient arithmetic can overflow.
  const largeCubic=await placed(cubic,1e308)
  assert.equal(largeCubic.status,'error')
  assert.match(largeCubic.diagnostic!,/cubic coefficient/)
  // Arc endpoints overflow even though center, radius and sweep are finite;
  // the following valid line must not hide that invalid selected primitive.
  const largeArc=await placed(mixedArc,1e308)
  assert.equal(largeArc.status,'error')
  assert.match(largeArc.diagnostic!,/arc bounds/)
  const moderate=await placed(cubic,1e6)
  assert.equal(moderate.status,'physical-computed',JSON.stringify(moderate))
  assert.ok(Math.abs(moderate.physical!.svg.widthMm-(750000+25.4/96+8))<1e-8)
  const stroke=await placed(hugeLine,1e16)
  assert.equal(stroke.status,'error')
  assert.match(stroke.diagnostic!,/stroke expansion/)
  const collapse=await placed(tinyLine,Number.MIN_VALUE)
  assert.equal(collapse.status,'error')
  assert.match(collapse.diagnostic!,/placement collapse/)
  const margin=await placed(cubic,1e6,Number.MIN_VALUE)
  assert.equal(margin.status,'error')
  assert.match(margin.diagnostic!,/margin expansion/)
  for(const outcome of [largeCubic,largeArc,moderate,stroke,collapse,margin])assert.equal(outcome.exportEligible,false)
}))

const parameterCaller=`import {definePart,point} from '@nuinuicad/sdk'
import {Hand} from './hand.ts'
export const Selected=definePart({draw:()=>{
  const base=point(2,3)
  const hand=Hand({base})
  const badBase=point(1/0,0),coldHand=Hand({base:badBase})
  return {drawing:{hand,coldHand},refs:{cutting:hand.cutting,origin:hand.base}}
}})`
const parameterHand=`import {definePart,point,offset,segment,bezier,arc,polyline,join,type Point} from '@nuinuicad/sdk'
export const Hand=definePart({draw:({base}:{base:Point})=>{
  const twin=point(2,3),a=offset(base,5,3),twinA=offset(twin,5,3),b=point(17,6),c=point(17,16)
  const line=segment(a,b),same=segment(twinA,b)
  const curve=bezier(a,b,{startAngle:90,startLength:2,endAngle:180,endLength:3})
  const sweep=arc(point(12,10),4,15,105,'counterclockwise')
  const open=polyline([a,b,c],false),tail=segment(b,c),joined=join([line,tail],false)
  const cutting={outline:{line,same},curves:{curve,sweep},paths:{open,joined},alias:line}
  const cold=segment(point(1/0,0),b),notDrawn=segment(a,c)
  return {drawing:{cutting,cold},refs:{cutting,base,notDrawn}}
}})`
function parameterHost(caller=parameterCaller,hand=parameterHand,selected:FormalOutputDeclaration=layoutDeclaration){
  const files=new Map([['entry.ts',caller],['hand.ts',hand]])
  return {current:():FormalHostState=>({projectId:'saved-parameter',revision:'1',trusted:true,permitted:true,selectedOutput:selected,read:file=>{
    const text=files.get(file);if(text===undefined)throw Error('Missing saved dependency')
    return {saved:true,text}
  }})}
}

test('private saved formal SVG selects one authored parameterized Part and exact nested box plus caller point origin',()=>actualBrowser(async(_run,project)=>{
  const projectRoot=mkdtempSync(join(tmpdir(),'nui-formal-parameter-saved-')),entry=join(projectRoot,'entry.ts'),dependency=join(projectRoot,'hand.ts')
  try{
    writeFileSync(entry,parameterCaller);writeFileSync(dependency,parameterHand)
    const buffer={uri:{scheme:'file',fsPath:dependency},isClosed:false,isDirty:false,getText:()=>parameterHand}
    const workspace={isTrusted:true,textDocuments:[buffer]}
    const owner={projectRoot,workspace,selection:()=>({revision:'parameter-1',permitted:true,selectedOutput:layoutDeclaration})}
    const saved=await prepareSavedFormalSelection(owner,compiler),{prepared}=saved,proof=prepared.layoutProof!
    assert.ok(proof.receiver)
    assert.equal(proof.receiver.site,'entry.ts:'+parameterCaller.indexOf('Hand({base})'))
    assert.equal(proof.receiver.callerPointSite,'entry.ts:'+parameterCaller.indexOf('point(2,3)'))
    assert.deepEqual(proof.receiver.requiredPointUses,[{site:'hand.ts:'+parameterHand.indexOf('offset(base,5,3)'),role:'from'}])
    assert.deepEqual(proof.leaves.map(l=>l.publicPath),[
      ['cutting','outline','line'],['cutting','outline','same'],['cutting','curves','curve'],
      ['cutting','curves','sweep'],['cutting','paths','open'],['cutting','paths','joined']
    ])
    const authority=saved.authority(),result=await project(prepared,authority)
    assert.equal(result.drawing.status,'drawing-computed',JSON.stringify(result.drawing))
    if(result.drawing.status!=='drawing-computed')throw Error('Expected actual parameterized drawing')
    const drawing=result.drawing.drawing,demand=drawing.demand!,geometry=drawing.canvasGeometry!
    assert.equal(demand.counts.dispatches,14)
    assert.equal(demand.counts.parts,3) // private wrapper, actual saved caller and one actual Hand
    const receiver=demand.frames.filter(f=>f.site===proof.receiver!.site)
    assert.equal(receiver.length,1)
    assert.ok(demand.reads.some(r=>r.slot===proof.receiver!.inputSlot))
    for(const [file,text,cold] of [
      ['entry.ts',parameterCaller,'point(1/0,0)'],['entry.ts',parameterCaller,'Hand({base:badBase})'],
      ['hand.ts',parameterHand,'point(1/0,0)'],['hand.ts',parameterHand,'segment(a,c)']
    ] as const)assert.equal(demand.work.some(w=>w.site===file+':'+text.indexOf(cold)),false)
    assert.equal(demand.frames.some(f=>f.site==='entry.ts:'+parameterCaller.indexOf('Hand({base:badBase})')),false)
    const rootFrame=demand.frames.find(f=>f.site===proof.rootCallSite)!
    const originIndex=geometry.findIndex(row=>row.path.length===1&&row.path[0]==='origin'),actualOrigin=demand.outputs[originIndex]!
    assert.equal(actualOrigin.site,proof.receiver.callerPointSite)
    assert.equal(actualOrigin.instance,rootFrame.instance)
    const uses=demand.inputs.filter(u=>u.input?.site===actualOrigin.site&&u.target.instance===receiver[0]!.instance)
    assert.deepEqual(uses.map(u=>[u.target.site,u.role]),[[proof.receiver.requiredPointUses[0]!.site,'from']])
    const twinSite='hand.ts:'+parameterHand.indexOf('point(2,3)'),twin=demand.work.find(w=>w.site===twinSite)!
    assert.ok(twin)
    const twinOrigin=twin.origin
    if(twinOrigin.projection==='scalar')throw Error('Expected independent actual Point occurrence')
    assert.notEqual(twinOrigin.instance,actualOrigin.instance)
    const physical=result.physical as {status:string;exportEligible:boolean;placements:{id:string;drawables:{name:string;elementId:string}[]}[];
      physical:{svg:unknown;renderedBounds:unknown;bounds:unknown};artifactFingerprint:string;preparationSeal:string;origin:{position:{x:number;y:number};occurrence:{site:string;instance:string}}}
    assert.equal(physical.status,'physical-computed',JSON.stringify(physical))
    assert.equal(physical.exportEligible,false)
    assertLayoutPhysicalOracle(physical.placements,physical.physical)
    assert.deepEqual(physical.placements[0]!.drawables.slice(0,6).map(d=>d.name),proof.leaves.map(l=>l.publicPath.join('.')))
    assert.deepEqual(physical.origin.position,{x:2,y:3})
    assert.equal(physical.origin.occurrence.site,actualOrigin.site)
    assert.equal(physical.origin.occurrence.instance,rootFrame.instance)
    assert.notEqual(physical.placements[0]!.drawables[0]!.elementId,physical.placements[0]!.drawables[1]!.elementId)
    assert.deepEqual(result.copied,{status:'cancelled',exportEligible:false})
    assert.deepEqual(result.repeated,{status:'cancelled',exportEligible:false})
    const alteredOutputs=demand.outputs.map((o,i)=>i===originIndex?{...o,...twinOrigin}:o)
    assert.throws(()=>formalLayoutInputs(prepared.declaration,prepared.identity,proof,
      {...drawing,demand:{...demand,outputs:alteredOutputs}},physical.preparationSeal,physical.artifactFingerprint),/Unproven current/)
    const alteredUses=demand.inputs.map(use=>uses.includes(use)?{...use,input:twinOrigin}:use)
    assert.throws(()=>formalLayoutInputs(prepared.declaration,prepared.identity,proof,
      {...drawing,demand:{...demand,inputs:alteredUses}},physical.preparationSeal,physical.artifactFingerprint),/Unproven current/)
    const missingRead=demand.reads.filter(read=>read.slot!==proof.receiver!.inputSlot)
    assert.throws(()=>formalLayoutInputs(prepared.declaration,prepared.identity,proof,
      {...drawing,demand:{...demand,reads:missingRead}},physical.preparationSeal,physical.artifactFingerprint),/Unproven current/)
    assert.deepEqual((await project(prepared,authority,undefined,'stale-during')).physical,{status:'cancelled',exportEligible:false})
    const modified={...prepared,layoutProof:{...proof,receiver:{...proof.receiver,callerPointSite:twinSite}}}
    assert.equal((await project(modified,authority,'no-dispatch')).drawing.status,'cancelled')
    writeFileSync(dependency,parameterHand+'\n// saved dependency changed')
    assert.equal(saved.authority(),undefined)
    assert.equal((await project(prepared,saved.authority(),'no-dispatch')).drawing.status,'cancelled')
    writeFileSync(dependency,parameterHand)
    assert.equal(saved.authority(),undefined)
  }finally{rmSync(projectRoot,{recursive:true,force:true})}
}))

test('parameterized formal SVG needs the exact caller operand only where selected, including origin-only physical placement',()=>actualBrowser(async(_run,project)=>{
  async function selected(path:readonly string[],caller=parameterCaller,hand=parameterHand){
    const declaration={...layoutDeclaration,layout:{...layoutDeclaration.layout!,selection:path}}
    const h=parameterHost(caller,hand,declaration)
    const prepared=await prepareFormalComputation(discoverFormalOutput(declaration,h.current()),h.current)
    const result=await project(prepared,formalComputationAuthority(prepared,h.current()))
    return {prepared,result}
  }
  const line=await selected(['cutting','outline','line'])
  assert.equal(line.result.drawing.status,'drawing-computed',JSON.stringify(line.result.drawing))
  if(line.result.drawing.status!=='drawing-computed')throw Error('Expected direct selected dependent shape')
  assert.equal(line.result.drawing.drawing.demand?.counts.dispatches,4) // caller base, offset, b, line
  assert.equal(line.prepared.layoutProof?.receiver?.requiredPointUses.length,1)
  assert.equal((line.result.physical as {status:string}).status,'physical-computed')
  const arc=await selected(['cutting','curves','sweep'])
  assert.equal(arc.result.drawing.status,'drawing-computed',JSON.stringify(arc.result.drawing))
  if(arc.result.drawing.status!=='drawing-computed')throw Error('Expected origin-only selected arc')
  assert.equal(arc.result.drawing.drawing.demand?.counts.dispatches,3) // caller origin, arc center, arc
  assert.deepEqual(arc.prepared.layoutProof?.receiver?.requiredPointUses,[])
  assert.equal((arc.result.physical as {status:string}).status,'physical-computed')
  const badOrigin=await selected(['cutting','curves','sweep'],parameterCaller.replace('const base=point(2,3)','const base=point(1/0,3)'))
  assert.equal(badOrigin.result.drawing.status,'error')
  const badOperand=await selected(['cutting','outline','line'],parameterCaller,parameterHand.replace('b=point(17,6)','b=point(1/0,6)'))
  assert.equal(badOperand.result.drawing.status,'error')
}))

test('parameterized formal SVG refuses opaque caller inputs, decoy re-export and mismatched drawing receiver before dispatch',()=>{
  for(const [caller,hand] of [
    [parameterCaller.replace('Hand({base})','Hand({base:point(2,3)})'),parameterHand],
    [parameterCaller.replace('Hand({base})','Hand({...{base}})'),parameterHand],
    [parameterCaller.replace('origin:hand.base','origin:coldHand.base'),parameterHand],
    [parameterCaller.replace('drawing:{hand,coldHand}','drawing:{coldHand}'),parameterHand],
    [parameterCaller,parameterHand.replace('refs:{cutting,base,notDrawn}','refs:{cutting,base:twin,notDrawn}')],
    [parameterCaller,parameterHand.replace('offset(base,5,3)','point(base.x+5,base.y+3)')],
    [parameterCaller,parameterHand.replace('drawing:{cutting,cold}','drawing:{cold}')]
  ] as const){
    const h=parameterHost(caller,hand)
    assert.throws(()=>discoverFormalOutput(layoutDeclaration,h.current()),/Unproven formal public drawing selection|static errors/)
  }
})

test('private selected print uses exact saved native receipt, separate format and canonical lazy physical pages',()=>actualBrowser(async(_run,project)=>{
  const {selection:paths,origin,placements}=layoutDeclaration.layout
  const selection={selection:paths,origin,placements}
  const projectRoot=mkdtempSync(join(tmpdir(),'nui-private-print-saved-')),entry=join(projectRoot,'entry.ts')
  const printSource=layoutSource+'\nexport const Ignored=definePart({draw:()=>({drawing:{bad:point(1/0,0)}})})'
  writeFileSync(entry,printSource)
  try{
  for(const settings of printCases){
    const layout={...selection,kind:'private-print-layout' as const,paper:settings.paper,orientation:settings.orientation,overlapMm:10}
    const selected:FormalOutputDeclaration={...declaration,id:'chosen-print',layout}
    let selectedOutput=selected
    const workspace={isTrusted:true,textDocuments:[]}
    const owner={projectRoot,workspace,selection:()=>({revision:'print-saved',permitted:true,selectedOutput})}
    const saved=await prepareSavedFormalSelection(owner,compiler)
    const {prepared}=saved,authority=saved.authority()
    assert(authority)
    const result=await project(prepared,authority)
    assert.equal(result.drawing.status,'drawing-computed')
    if(result.drawing.status!=='drawing-computed')assert.fail()
    const demand=result.drawing.drawing.demand!
    assert.equal(demand.counts.dispatches,13)
    assert.equal(demand.frames.filter(f=>f.site===prepared.layoutProof?.rootCallSite).length,1)
    for(const cold of ['segment(point(1/0,0)','point(1/0,0)','segment(a,c)'])
      assert.equal(demand.work.some(w=>w.site==='entry.ts:'+printSource.indexOf(cold)),false)
    assert.equal(demand.work.some(w=>w.site==='entry.ts:'+printSource.lastIndexOf('point(1/0,0)')),false)
    const physical=result.physical as {status:string;exportEligible:boolean;artifactFingerprint:string;preparationSeal:string;placements:Parameters<typeof assertPrintPhysicalOracle>[0];physical:Parameters<typeof assertPrintPhysicalOracle>[1]&{print:{observedPages:Parameters<typeof assertPrintPhysicalOracle>[3];grid:{pageCount:number}}}}
    assert.equal(physical.status,'physical-computed',JSON.stringify(physical))
    assert.equal(physical.exportEligible,false);assert.equal(physical.preparationSeal,authority.preparationSeal)
    assert.equal(physical.artifactFingerprint,createHash('sha256').update(wasm).digest('hex'))
    assertPrintPhysicalOracle(physical.placements,physical.physical,settings,physical.physical.print.observedPages)
    assert.equal(physical.physical.print.grid.pageCount,settings.columns*settings.rows)
    assert.deepEqual(result.copied,{status:'cancelled',exportEligible:false})
    assert.deepEqual(result.repeated,{status:'cancelled',exportEligible:false})
    if(settings.paper==='a4'&&settings.orientation==='portrait'){
      for(const mode of ['stale-after','stale-during','abort-after'] as const)
        assert.deepEqual((await project(prepared,authority,undefined,mode)).physical,{status:'cancelled',exportEligible:false})
      const wrong=await project(prepared,authority,undefined,'wrong-format')
      assert.deepEqual(wrong.physical,{status:'error',diagnostic:'Formal Layout format mismatch.',exportEligible:false})
      assert.deepEqual(wrong.repeated,{status:'cancelled',exportEligible:false})
      selectedOutput=layoutDeclaration
      assert.equal(saved.authority(),undefined)
      assert.equal((await project(prepared,saved.authority(),'no-dispatch')).drawing.status,'cancelled')
      selectedOutput=selected
      assert.equal(saved.authority(),undefined,'format selection cannot revive retired custody')
      const current=await prepareSavedFormalSelection(owner,compiler)
      writeFileSync(entry,printSource+'\n// changed saved print source')
      assert.equal(current.authority(),undefined)
      writeFileSync(entry,printSource)
      assert.equal(current.authority(),undefined)
      const wrongKind={...prepared,declaration:{...prepared.declaration,layout:layoutDeclaration.layout}}
      assert.equal((await project(wrongKind,authority,'no-dispatch')).drawing.status,'cancelled')
      selectedOutput=layoutDeclaration
      const svg=await prepareSavedFormalSelection(owner,compiler)
      const wrongSvg=await project(svg.prepared,svg.authority(),undefined,'wrong-format')
      assert.deepEqual(wrongSvg.physical,{status:'error',diagnostic:'Formal Layout format mismatch.',exportEligible:false})
      assert.deepEqual(wrongSvg.repeated,{status:'cancelled',exportEligible:false})
      selectedOutput=selected
      writeFileSync(entry,printSource.replace('point(17,6)','point(1/0,6)'))
      const invalid=await prepareSavedFormalSelection(owner,compiler)
      assert.equal((await project(invalid.prepared,invalid.authority())).drawing.status,'error')
      writeFileSync(entry,printSource)
    }
    console.log(JSON.stringify({settings,counts:demand.counts,pageCount:physical.physical.print.grid.pageCount}))
  }
  }finally{rmSync(projectRoot,{recursive:true,force:true})}
}))

test('private print rejects foreign format, paper, orientation, empty or unusable settings before native computation',()=>{
  const {selection:paths,origin,placements}=layoutDeclaration.layout
  const selection={selection:paths,origin,placements}
  const base={...selection,kind:'private-print-layout' as const,paper:'a4' as const,orientation:'portrait' as const,overlapMm:10}
  for(const layout of [{...base,marginMm:4},{...base,paper:'letter'},{...base,orientation:'sideways'},{...base,overlapMm:105},{...base,overlapMm:-1},{...base,overlapMm:NaN},{...base,selection:[]},{...base,selection:['notDrawn']}]) {
    const selected={...declaration,id:'chosen-print',layout} as FormalOutputDeclaration
    assert.throws(()=>discoverFormalOutput(selected,layoutHost(layoutSource,selected).current()))
  }
})

test('private print fails closed on geometric overflow; extreme representable page uses one exact lazy index',()=>actualBrowser(async(_run,project)=>{
  const {selection:paths,origin,placements}=layoutDeclaration.layout
  const selection={selection:paths,origin,placements}
  const base={...selection,kind:'private-print-layout' as const,paper:'a4' as const,orientation:'portrait' as const,overlapMm:10}
  async function compute(placements:typeof base.placements,mode:PhysicalMode='normal'){
    const selected={...declaration,id:'chosen-print-bounds',layout:{...base,placements}}
    const h=layoutHost(layoutSource,selected)
    const prepared=await prepareFormalComputation(discoverFormalOutput(selected,h.current()),h.current)
    const result=await project(prepared,formalComputationAuthority(prepared,h.current()),undefined,mode)
    assert.equal(result.drawing.status,'drawing-computed')
    if(result.drawing.status!=='drawing-computed')assert.fail()
    assert.equal(result.drawing.drawing.demand!.counts.dispatches,13)
    return result.physical
  }
  const placement=base.placements[0]!
  const impossible=await compute([{...placement,scale:Number.MAX_VALUE}])
  assert.equal((impossible as {status:string}).status,'error')
  const outside=await compute([{...placement,at:{x:-40,y:226}}])
  assert.equal((outside as {status:string}).status,'physical-computed')
  assert.deepEqual((outside as {physical:{print:{warning:unknown}}}).physical.print.warning,{kind:'physical-paper-overflow'})
  // Shift the same selected finite shape to a far page. No array of pages
  // is created. Page count is fixed analytically by x/y extent.
  const farColumns=10_000_000,farRows=10_000_000
  const far=await compute([{...placement,at:{x:farColumns*190-100,y:farRows*277-100}}],'last-print-page')
  const physical=far as {status:string;physical:{print:{grid:{columns:number;rows:number;pageCount:number};observedPages:{index:number;row:number;column:number;origin:{x:number;y:number}}[]}}}
  assert.equal(physical.status,'physical-computed',JSON.stringify(physical))
  const grid=physical.physical.print.grid
  assert.deepEqual([grid.columns,grid.rows,grid.pageCount],[farColumns,farRows,farColumns*farRows])
  assert.equal(physical.physical.print.observedPages.length,1)
  const page=physical.physical.print.observedPages[0]!
  assert.deepEqual([page.index,page.row,page.column,page.origin],[grid.pageCount-1,farRows-1,farColumns-1,{x:(farColumns-1)*190-10,y:(farRows-1)*277-10}])
}))

test('same saved graph keeps two independent private format selections and placements separately current',()=>actualBrowser(async(_run,project)=>{
  const projectRoot=mkdtempSync(join(tmpdir(),'nui-independent-layouts-')),entry=join(projectRoot,'entry.ts')
  const printPart=`
export const PrintOnly=definePart({draw:()=>{
  const origin=point(2,3)
  const cutting={edge:segment(origin,point(12,3))}
  const cold=segment(point(1/0,0),origin)
  return {drawing:{cutting,cold},refs:{cutting,origin}}
}})`
  const source=layoutSource+printPart
  const svg:FormalOutputDeclaration={...layoutDeclaration,id:'svg-sheet'}
  const print:FormalOutputDeclaration={kind:'formal-output',id:'pdf-sheet',root:{file:'entry.ts',exportName:'PrintOnly'},
    layout:{kind:'private-print-layout',selection:['cutting'],origin:['origin'],placements:[
      {id:'pdf-place',at:{x:40,y:80},scale:2,angleDeg:90,mirror:'both'}
    ],paper:'a4',orientation:'portrait',overlapMm:10}}
  let selectedOutput=svg,revision='1'
  const workspace={isTrusted:true,textDocuments:[]}
  const owner={projectRoot,workspace,selection:()=>({revision,permitted:true,selectedOutput})}
  const cancelled={status:'cancelled',exportEligible:false}
  try{
    writeFileSync(entry,source)
    const a=await prepareSavedFormalSelection(owner,compiler)
    const aAuthority=a.authority();assert(aAuthority)
    const aResult=await project(a.prepared,aAuthority)
    assert.equal(aResult.drawing.status,'drawing-computed')
    if(aResult.drawing.status!=='drawing-computed')assert.fail()
    const aDemand=aResult.drawing.drawing.demand!
    assert.equal(aDemand.counts.dispatches,13)
    const rootOffset=layoutSource.length
    assert(aDemand.work.every(w=>w.site.startsWith('entry.ts:')&&Number(w.site.slice('entry.ts:'.length))<rootOffset),'no work from unselected PrintOnly')
    const aPhysical=aResult.physical as {status:string;designationId:string;preparationSeal:string;exportEligible:boolean;placements:Parameters<typeof assertLayoutPhysicalOracle>[0];physical:Parameters<typeof assertLayoutPhysicalOracle>[1]}
    assert.equal(aPhysical.status,'physical-computed');assert.equal(aPhysical.designationId,svg.id)
    assert.equal(aPhysical.preparationSeal,aAuthority.preparationSeal);assert.equal(aPhysical.exportEligible,false)
    assertLayoutPhysicalOracle(aPhysical.placements,aPhysical.physical)
    assert.deepEqual(aResult.copied,cancelled);assert.deepEqual(aResult.repeated,cancelled)
    assert.equal(readFileSync(entry,'utf8'),source)

    // Selection changes, not source bytes. A stale result cannot authorize
    // the newly selected independent layout, even in this same saved graph.
    selectedOutput=print;revision='2'
    assert.equal(a.authority(),undefined)
    assert.equal((await project(a.prepared,a.authority(),'no-dispatch')).drawing.status,'cancelled')
    const b=await prepareSavedFormalSelection(owner,compiler)
    const bAuthority=b.authority();assert(bAuthority)
    assert.equal(a.prepared.identity.projectId,b.prepared.identity.projectId)
    assert.equal(a.prepared.identity.sourceFingerprint,b.prepared.identity.sourceFingerprint)
    assert.deepEqual(a.prepared.identity.dependencies,b.prepared.identity.dependencies)
    assert.deepEqual([a.prepared.identity.entry.exportName,b.prepared.identity.entry.exportName],['Selected','PrintOnly'])
    assert.notEqual(aAuthority.preparationSeal,bAuthority.preparationSeal)
    assert.equal((await project(a.prepared,bAuthority,'no-dispatch')).drawing.status,'cancelled')
    const bResult=await project(b.prepared,bAuthority)
    assert.equal(bResult.drawing.status,'drawing-computed')
    if(bResult.drawing.status!=='drawing-computed')assert.fail()
    const bDemand=bResult.drawing.drawing.demand!
    assert.equal(bDemand.counts.dispatches,3)
    const required=['point(2,3)','segment(origin,point(12,3))','point(12,3)'].map(token=>'entry.ts:'+(rootOffset+printPart.indexOf(token))).sort()
    assert.deepEqual(bDemand.work.map(w=>w.site).sort(),required,'only the selected print line and endpoints')
    const bPhysical=bResult.physical as {status:string;designationId:string;preparationSeal:string;exportEligible:boolean;
      placements:readonly {id:string;drawables:readonly {kind:string;start:unknown;end:unknown;elementId:string}[]}[];
      physical:{svg?:unknown;renderedBounds:{minX:number;minY:number;maxX:number;maxY:number};print:{grid:{pageCount:number};observedPages:readonly {index:number;origin:unknown}[]}}}
    assert.equal(bPhysical.status,'physical-computed',JSON.stringify(bPhysical))
    assert.equal(bPhysical.designationId,print.id);assert.equal(bPhysical.preparationSeal,bAuthority.preparationSeal);assert.equal(bPhysical.exportEligible,false)
    assert.equal(bPhysical.physical.svg,undefined)
    assert.deepEqual(bPhysical.placements.map(p=>p.id),['pdf-place'])
    const lines=bPhysical.placements[0]!.drawables
    assert.deepEqual(lines.map(l=>[l.kind,l.start,l.end]),[
      ['line',{x:40,y:80},{x:40,y:100}],['line',{x:40,y:80},{x:40,y:60}]
    ])
    assert.equal(lines[0]!.elementId,lines[1]!.elementId,'both sides share the actual selected constructor')
    const half=25.4/96/2,bounds=bPhysical.physical.renderedBounds
    assert(Math.abs(bounds.minX-(40-half))<1e-9&&Math.abs(bounds.maxX-(40+half))<1e-9)
    assert(Math.abs(bounds.minY-(60-half))<1e-9&&Math.abs(bounds.maxY-(100+half))<1e-9)
    assert.equal(bPhysical.physical.print.grid.pageCount,1)
    assert.equal(bPhysical.physical.print.observedPages.length,1)
    assert.deepEqual([bPhysical.physical.print.observedPages[0]!.index,bPhysical.physical.print.observedPages[0]!.origin],[0,{x:-10,y:-10}])
    assert.deepEqual(bResult.copied,cancelled);assert.deepEqual(bResult.repeated,cancelled)

    // Changing placement in the *same* revision is still not the same
    // sealed selection. Restore cannot revive observed retired custody.
    assert(print.layout?.kind==='private-print-layout')
    selectedOutput={...print,layout:{...print.layout,placements:[{...print.layout.placements[0]!,at:{x:60,y:80}}]}}
    assert.equal(b.authority(),undefined)
    assert.equal((await project(b.prepared,b.authority(),'no-dispatch')).drawing.status,'cancelled')
    selectedOutput=print;assert.equal(b.authority(),undefined)
    const clean=await prepareSavedFormalSelection(owner,compiler)
    const cleanAuthority=clean.authority();assert(cleanAuthority)
    const altered={...clean.prepared,declaration:{...clean.prepared.declaration,layout:{...print.layout,placements:[{...print.layout.placements[0]!,at:{x:60,y:80}}]}}}
    assert.equal((await project(altered,cleanAuthority,'no-dispatch')).drawing.status,'cancelled')
    const wrongFormat=await project(clean.prepared,cleanAuthority,undefined,'wrong-format')
    assert.deepEqual(wrongFormat.physical,{status:'error',diagnostic:'Formal Layout format mismatch.',exportEligible:false})
    assert.deepEqual(wrongFormat.repeated,cancelled)
    writeFileSync(entry,source.replace('point(12,3)','point(13,3)'))
    assert.equal(clean.authority(),undefined)
    writeFileSync(entry,source);assert.equal(clean.authority(),undefined)
    selectedOutput=svg;revision='3';assert.equal(a.authority(),undefined)
    assert.equal(readFileSync(entry,'utf8'),source)
    console.log(JSON.stringify({selectedSvgNative:aDemand.counts.dispatches,selectedPrintNative:bDemand.counts.dispatches,printPageCount:1,distinctSourceEntries:true,unchangedGraph:true}))
  }finally{rmSync(projectRoot,{recursive:true,force:true})}
}))
