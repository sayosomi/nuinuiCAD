import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { chromium } from 'playwright'
import test from 'node:test'
import { inspectInstalledDependency, inspectPatternIdentity, preparePattern } from '../src/compiler.ts'
import type { PatternSnapshot } from '../src/compiler.ts'
import {canonicalMotionRoles,selectiveMotionValues} from '../src/contracts.ts'
import type { Entry, ExecutionAuthority, WorkerReply } from '../src/contracts.ts'
import { PatternSession } from '../src/session.ts'
import { dependencyFingerprint } from '../src/dependencies.ts'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const location = process.env.NUI_GEOMETRY_WASM
if (!location) throw new Error('Set NUI_GEOMETRY_WASM')
const wasm = [...readFileSync(resolve(location))]
const entry: Entry = { file: 'entry.ts', exportName: 'view' }
const dependency = inspectInstalledDependency(root, 'decimal.js', 'decimal.mjs', ['decimal.mjs'])
const syntheticHand = readFileSync(join(root, 'packages/sdk/examples/hand.ts'), 'utf8')
const source = `
import Decimal from 'decimal.js'
import { point, offset } from '@nuinuicad/sdk'
import { Hand } from './hand.ts'
export function view({ count, width }: { count: number; width: number }) {
  const h = Hand({ notch: point({x: 24, y: 8}), width })
  const distance = h.curve.length / 2 + h.curve.start.x
  let last = h.tip
  for (let i = 0; i < count; i++) last = offset({ from: last, dx: 1, dy: 0 })
  return { length: h.curve.length, distance, last, rounded: new Decimal(distance).toFixed(3) }
}
export function output() { throw Error('Unselected entry ran') }
`
function snapshot(text = source, revision = '1', deps = [dependency]): PatternSnapshot {
  return {projectId: 'synthetic-project', revision, files: [{path:'entry.ts', text}, {path:'hand.ts', text:syntheticHand}], dependencies: deps}
}
function authority(s: PatternSnapshot, selected = entry, trusted = true): ExecutionAuthority {
  return {...inspectPatternIdentity(s, selected), trusted}
}
async function prepared(s: PatternSnapshot, selected = entry) {
  return preparePattern(s, selected, authority(s, selected))
}

test('read-only preparation, trust, selected entry and sealed dependencies', async () => {
  const s = snapshot()
  await assert.rejects(preparePattern(s, entry, authority(s, entry, false)), /not authorized/)
  await assert.rejects(preparePattern(s, {file: 'entry.ts', exportName:'output'}, authority(s)), /not authorized/)
  await assert.rejects(preparePattern(snapshot(source + '\n// changed'), entry, authority(s)), /not authorized/)
  await assert.rejects(preparePattern(snapshot(source, '2'), entry, authority(s)), /not authorized/)
  const missing = snapshot(source, '1', [])
  await assert.rejects(prepared(missing), /unapproved dependency: decimal.js/)
  const changed = {...dependency, files: dependency.files.map(f=>({...f, text:f.text+'\n// changed'}))}
  await assert.rejects(prepared(snapshot(source, '1', [changed])), /approval no longer matches/)
  const changedIdentity = {...changed, fingerprint:dependencyFingerprint(changed.name, changed.version, changed.entry, changed.files)}
  await assert.rejects(preparePattern(snapshot(source, '1', [changedIdentity]), entry, authority(s)), /not authorized/)
  await assert.rejects(prepared(snapshot("import x from 'node:fs'; export function view(){return x}",'2')), /unapproved dependency/)
  await assert.rejects(prepared(snapshot("import x from '../outside.ts'; export function view(){return x}",'2')), /Invalid project-relative/)
  await assert.rejects(prepared(snapshot("import x from '@nuinuicad/sdk/development'; export function view(){return x}",'2')), /unapproved dependency/)
  await assert.rejects(prepared(snapshot("export function view(){const name='decimal.js';return import(name)}",'2')), /Computed imports/)
  await assert.rejects(prepared(snapshot('export function view( {','2')), /Build failed/)
  assert.throws(() => inspectInstalledDependency(root, 'missing-module', 'index.js', ['index.js']))
  // Top-level code is never evaluated when inspecting or bundling.
  const readOnly = snapshot("throw new Error('Top-level code ran'); export function view(){return 1}")
  assert.equal(inspectPatternIdentity(readOnly, entry).entry.file, 'entry.ts')
  assert.ok((await prepared(readOnly)).bundle.length > 0)
})

test('same-revision late responses cannot replace the newer accepted run', async () => {
  const s = snapshot(), p = await prepared(s)
  const releases: ((value: WorkerReply) => void)[] = []
  let disposals = 0
  // Deterministic hostile-to-ordering transport double: disposal deliberately
  // does not prevent the old response. Actual browser delivery/teardown is
  // tested separately below.
  const session = new PatternSession(() => authority(s), () => ({
    run: () => new Promise(resolve => releases.push(resolve)),
    dispose: () => { disposals++ },
  }), 1000)
  const old = session.run(p, new Uint8Array([1]), {})
  const fresh = session.run(p, new Uint8Array([1]), {})
  releases[1]!({status:'success',value:{newer:true}})
  assert.deepEqual(await fresh,{status:'success',value:{newer:true}})
  releases[0]!({status:'success',value:{old:true}})
  assert.deepEqual(await old,{status:'cancelled'})
  assert.deepEqual(session.result,{status:'success',value:{newer:true}})
  assert.ok(disposals >= 2)
})

test('actual isolated browser Worker: SDK, dependency, denied access, stop, stale result, recovery and constant host traffic', async () => {
  const executable = [process.env.CHROME_BIN, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome', chromium.executablePath()].find(p => p && existsSync(p))
  if (!executable) throw new Error('A sandbox-enabled Chromium executable is required')
  const compiledHost = await build({entryPoints:[join(root,'packages/pattern-runtime/test/browser-host.ts')],
    bundle:true,write:false,platform:'browser',format:'iife',target:'es2022',logLevel:'silent'})
  const hostBundle = compiledHost.outputFiles[0]!.text
  let deniedRequests = 0
  let deniedUpgrades = 0
  const server = createServer((req,res)=>{
    if (req.url === '/') {
      res.setHeader('Content-Type','text/html')
      res.end('<!doctype html><html><body></body></html>')
    } else {
      if(req.url === '/denied') deniedRequests++
      res.end('synthetic')
    }
  })
  server.on('upgrade', (_req,socket) => { deniedUpgrades++; socket.destroy() })
  await new Promise<void>(r => server.listen(0,'127.0.0.1',r))
  const address=server.address()
  assert.ok(address && typeof address!=='string')
  const url='http://127.0.0.1:'+address.port
  const sentinel=mkdtempSync(join(tmpdir(),'nui-worker-sentinel-'))
  const output=join(sentinel,'existing.txt')
  writeFileSync(output,'preserve me')
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined
  try {
    browser = await chromium.launch({ executablePath: executable, headless:true, chromiumSandbox:true })
    const page=await browser.newPage()
    await page.goto(url)
    await page.addScriptTag({content:hostBundle})
    const s=snapshot(), p=await prepared(s), a=authority(s)
    const reset=(auth:ExecutionAuthority,timeout=4000)=>page.evaluate(({auth,timeout})=>window.patternTest.reset(auth,timeout),{auth,timeout})
    const run=(pattern:Awaited<ReturnType<typeof prepared>>,input:unknown)=>page.evaluate(({pattern,wasm,input})=>window.patternTest.run(pattern,wasm,input),{pattern,wasm,input})
    const stats=()=>page.evaluate(()=>window.patternTest.stats())
    await reset({...a,trusted:false})
    assert.equal((await run(p,{count:1,width:12})).status,'error')
    assert.equal((await stats()).traffic.length,0)
    await reset({...a,entry:{...a.entry,exportName:'output'}})
    assert.equal((await run(p,{count:1,width:12})).status,'error')
    assert.equal((await stats()).traffic.length,0)
    await reset(a)
    // Read-only setup has opened no Worker and has written no file.
    assert.equal((await stats()).frames,0)
    assert.equal((await stats()).traffic.length,0)
    const first=await run(p,{count:1,width:12})
    const many=await run(p,{count:1000,width:12})
    assert.equal(first.status,'success')
    assert.equal(many.status,'success')
    if(first.status!=='success'||many.status!=='success') throw Error('Worker result missing')
    const value=first.value as {length:number;distance:number;last:{x:number;y:number};rounded:string}
    const large=many.value as typeof value
    assert.ok(Math.abs(value.length-44.204582243572844)<1e-9)
    assert.ok(Math.abs(value.distance-46.10229112178642)<1e-9)
    assert.equal(value.rounded,'46.102')
    assert.equal(value.last.x,7);assert.equal(large.last.x,1006)
    assert.deepEqual((await stats()).traffic,[{requests:1,responses:1},{requests:1,responses:1}])
    assert.equal((await stats()).frames,0)
    // A completed result must not remain current after a host authority
    // change, even without starting another run first.
    await page.evaluate(a=>window.patternTest.authority(a),authority(snapshot(source+'\n// revised','2')))
    assert.equal((await stats()).latest,undefined)
    await page.evaluate(a=>window.patternTest.authority(a),a)
    assert.equal((await stats()).latest,undefined)
    assert.deepEqual(await run(p,{count:1,width:12}),first)
    await page.evaluate(a=>window.patternTest.authority(a),{...a,trusted:false})
    assert.equal((await stats()).latest,undefined)
    await page.evaluate(a=>window.patternTest.authority(a),a)
    assert.equal((await stats()).latest,undefined)
    assert.deepEqual(await run(p,{count:1,width:12}),first)
    await page.evaluate(a=>window.patternTest.authority(a),authority(snapshot(source+'\n// same revision changed bytes')))
    assert.equal((await stats()).latest,undefined)

    // This author attempts only synthetic, local test operations. The browser
    // CSP and opaque origin, not filtering the source text, deny capabilities.
    const probe=snapshot(`
export async function view(input: {url:string}) {
  const result = { origin:self.origin, process:typeof process, require:typeof globalThis.require,
    document:typeof document, filePicker:typeof globalThis.showOpenFilePicker, network:'unexpected', socket:'unexpected', script:'unexpected', storage:'unexpected' }
  try { await fetch(input.url); } catch { result.network='blocked' }
  try { await new Promise((resolve,reject) => {
    const socket = new WebSocket(input.url.replace(/^http/,'ws'))
    socket.onopen = () => { socket.close(); resolve() }
    socket.onerror = () => reject(new Error('socket denied'))
  }) } catch { result.socket='blocked' }
  try { importScripts(input.url) } catch { result.script='blocked' }
  try { await navigator.storage.getDirectory(); } catch { result.storage='blocked' }
  // An unrelated global message is not the trusted result protocol.
  postMessage({status:'success',json:'"forged"'})
  return result
}`,'2')
    const compiledProbe=await prepared(probe)
    await reset(authority(probe))
    const denied=await run(compiledProbe,{url:url+'/denied'})
    assert.deepEqual(denied,{status:'success',value:{origin:'null',process:'undefined',require:'undefined',document:'undefined',filePicker:'undefined',network:'blocked',socket:'blocked',script:'blocked',storage:'blocked'}})
    assert.equal(deniedRequests,0)
    assert.equal(deniedUpgrades,0)

    const topLevel=snapshot("throw new Error('Top-level code ran'); export function view(){return 1}",'top-level')
    await reset(authority(topLevel))
    assert.equal((await stats()).traffic.length,0)
    assert.deepEqual(await run(await prepared(topLevel),{}),{status:'error',diagnostic:'Top-level code ran'})

    const exception=snapshot("export function view(){throw new Error('synthetic exception')}",'3')
    await reset(authority(exception))
    const failed=await run(await prepared(exception),{})
    assert.deepEqual(failed,{status:'error',diagnostic:'synthetic exception'})
    const nonexistent=snapshot("export function other(){return 1}",'4')
    await reset(authority(nonexistent))
    const wrongEntry=await run(await prepared(nonexistent),{})
    assert.equal(wrongEntry.status,'error')

    const loop=snapshot("export function view(){console.log('synthetic-loop-entered');while(true){} }",'5')
    const loopPattern=await prepared(loop)
    await reset(authority(loop),1500)
    const loopEntered=page.waitForEvent('console',{predicate:m=>m.text()==='synthetic-loop-entered'})
    const timeoutWorker=page.waitForEvent('worker')
    const timeOut=run(loopPattern,{})
    const timedWorker=await timeoutWorker
    const timedClosed=timedWorker.waitForEvent('close')
    await loopEntered
    assert.deepEqual(await timeOut,{status:'error',diagnostic:'Pattern execution timed out'})
    await timedClosed
    assert.equal((await stats()).frames,0)

    await reset(authority(loop),10000)
    const stopEntered=page.waitForEvent('console',{predicate:m=>m.text()==='synthetic-loop-entered'})
    const stoppingWorker=page.waitForEvent('worker')
    const stopping=run(loopPattern,{})
    const stoppedWorker=await stoppingWorker
    const stoppedClosed=stoppedWorker.waitForEvent('close')
    await stopEntered
    await page.evaluate(()=>window.patternTest.stop())
    assert.deepEqual(await stopping,{status:'cancelled'})
    await stoppedClosed
    assert.equal((await stats()).frames,0)
    assert.equal((await stats()).latest,undefined)

    // Host trust revocation must terminate an already running operation,
    // and restoring trust alone cannot resume it.
    await reset(authority(loop),10000)
    const revokedEntered=page.waitForEvent('console',{predicate:m=>m.text()==='synthetic-loop-entered'})
    const revokedWorkerPromise=page.waitForEvent('worker')
    const revoking=run(loopPattern,{})
    const revokedWorker=await revokedWorkerPromise
    const revokedClosed=revokedWorker.waitForEvent('close')
    await revokedEntered
    await page.evaluate(a=>window.patternTest.notifyAuthority(a),{...authority(loop),trusted:false})
    assert.deepEqual(await revoking,{status:'cancelled'})
    await revokedClosed
    await page.evaluate(a=>window.patternTest.notifyAuthority(a),authority(loop))
    assert.equal((await stats()).frames,0)
    assert.equal((await stats()).latest,undefined)

    // Real late response arrives after the trusted source revision changes.
    const delayed=snapshot("export async function view(){console.log('synthetic-delay-entered');await new Promise(r=>setTimeout(r,300));return {old:true}}",'6')
    const current=snapshot("export function view(){return {current:true}}",'7')
    await reset(authority(delayed))
    const delayEntered=page.waitForEvent('console',{predicate:m=>m.text()==='synthetic-delay-entered'})
    const old=run(await prepared(delayed),{})
    await delayEntered
    await page.evaluate(a=>window.patternTest.authority(a),authority(current))
    assert.deepEqual(await old,{status:'cancelled'})
    assert.equal((await stats()).latest,undefined)
    assert.deepEqual((await stats()).traffic,[{requests:1,responses:1}])
    assert.deepEqual(await run(await prepared(current),{}),{status:'success',value:{current:true}})
    assert.deepEqual((await stats()).latest,{status:'success',value:{current:true}})

    // Correct the failed author code, explicitly restart, then compare original.
    await reset(a)
    assert.deepEqual(await run(p,{count:1,width:12}),first)
    assert.equal((await stats()).frames,0)
    assert.equal(readFileSync(output,'utf8'),'preserve me')
    assert.deepEqual(readdirSync(sentinel),['existing.txt'])
    assert.equal(deniedRequests,0)
    assert.equal(deniedUpgrades,0)
  } finally {
    await browser?.close()
    await new Promise<void>((r,j)=>server.close(e=>e?j(e):r()))
    rmSync(sentinel,{recursive:true,force:true})
  }
})

test('selective motion vectors accept only exact own finite signed operands in canonical role order',()=>{
  const pair=selectiveMotionValues({values:[0,'-0']},2)
  assert.ok(pair&&Object.is(pair[0],0)&&Object.is(pair[1],-0))
  assert.deepEqual(selectiveMotionValues({values:[7]},1),[7])
  const inherited=Object.create([1,2]),hole=new Array<number>(2),extra=Object.assign([1,2],{extra:1})
  hole[1]=2
  const accessor=Object.defineProperty([1,2],'0',{get(){throw Error('must not read accessor')},enumerable:true})
  const hidden=Object.defineProperty([1,2],'1',{value:2,enumerable:false})
  const outer=Object.defineProperty({},'values',{get(){throw Error('must not read accessor')},enumerable:true})
  for(const input of [{values:[-0,2]}, {values:[1,Infinity]}, {values:[1,NaN]}, {values:hole}, {values:inherited}, {values:extra}, {values:accessor}, {values:hidden}, outer, Object.create({values:[1,2]}), {values:[1,2],unexpected:true}])
    assert.equal(selectiveMotionValues(input,2),undefined)
  assert.ok(canonicalMotionRoles(['x','y'],'point')&&canonicalMotionRoles(['dy'],'offset'))
  assert.equal(canonicalMotionRoles(['y','x'],'point'),false)
  assert.equal(canonicalMotionRoles(['x','x'],'point'),false)
  assert.equal(canonicalMotionRoles(['x','dy'],'point'),false)
  assert.equal(canonicalMotionRoles(new Array(2),'point'),false)
  const accessorRole=Object.defineProperty(['x','y'],'0',{get(){throw Error('must not evaluate role getter')},enumerable:true})
  const hiddenRole=Object.defineProperty(['x','y'],'1',{value:'y',enumerable:false})
  const fakeOrder=Object.setPrototypeOf(['x','x'],{every:()=>true})
  for(const roles of [accessorRole,hiddenRole,fakeOrder,Object.assign(['x','y'],{extra:true})])
    assert.equal(canonicalMotionRoles(roles,'point'),false)
})
