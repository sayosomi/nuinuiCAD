import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import { createServer } from 'node:http'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { chromium } from 'playwright'
import test from 'node:test'
import { inspectInstalledDependency, inspectPatternIdentity, inspectNumericDragRoster, inspectBezierDragRoster, inspectBezierDragRosters, selectedBezierDragLiteral, preparePattern, planNumericDragEdits, verifyNumericDragProposal, selectedPolarDragLiteral, selectedCurveSideStepLiteral, selectedTangentDragLiteral, selectedNumericDragLiteral } from '../src/compiler.ts'
import type { PatternSnapshot } from '../src/compiler.ts'
import type { Entry, ExecutionAuthority, WorkerReply, ExecutionResult, PreparedPattern } from '../src/contracts.ts'
import { initializeGeometryWasm, runReusableEvaluation } from '@nuinuicad/sdk/development'
import type { PartTrace } from '@nuinuicad/sdk/development'
import { definePart } from '@nuinuicad/sdk'
import { certifiedDragTargets } from '../src/drag-target.ts'
import { proveReusableParts, proveReusableCanvasParts, applyReuseEdits } from '../src/reuse-proof.ts'

const root=fileURLToPath(new URL('../../../',import.meta.url))
const location=process.env.NUI_GEOMETRY_WASM
if(!location)throw new Error('Set NUI_GEOMETRY_WASM')
const wasm=[...readFileSync(resolve(location))]
const wasmBase64=Buffer.from(wasm).toString('base64')
const entry:Entry={file:'entry.ts',exportName:'view'}
const hand=readFileSync(join(root,'packages/sdk/examples/hand.ts'),'utf8')
const body=`
import { definePart, offset, segment } from '@nuinuicad/sdk'
import type { Point } from '@nuinuicad/sdk'
export const Body = definePart(({base,size}:{base:Point;size:number})=>{
  const tip=offset({from:base,dx:size,dy:2})
  const line=segment({start:base,end:tip})
  return {tip,line}
})
`
const author=`
import { definePart, point, segment } from '@nuinuicad/sdk'
import type { Point } from '@nuinuicad/sdk'
import { Hand } from './hand.ts'
import { Body } from './body.ts'
const Seam = definePart(({from,to}:{from:Point;to:Point})=>{
  return {line:segment({start:from,end:to})}
})
const Connect = definePart(({from,to,flag}:{from:Point;to:Point;flag:boolean})=>{
  if(flag){const result=Seam({from,to});return {result}}
  else {const result=Seam({from:to,to:from});return {result}}
})
const Cycle:(input:{n:number})=>{readonly n:number}=definePart(({n}:{n:number}):{n:number}=>{
  if(n===0){return Cycle({n})}
  return {n}
})
export function view(input:{width:number;leftX:number;chooseLeft:boolean;fail:boolean;cycle:boolean}){
  const left=Hand({notch:point({x:input.leftX,y:8}),width:input.width})
  const right=Hand({notch:point({x:90,y:8}),width:input.width})
  const torso=Body({base:point({x:45,y:10}),size:input.width})
  const connection=Connect({from:input.chooseLeft?left.upper:right.upper,to:torso.tip,flag:input.chooseLeft})
  if(input.fail)throw new Error('synthetic failure')
  if(input.cycle){const cyclic=Cycle({n:0});return {cyclic}}
  return {left,right,torso,connection}
}
export function unrelated(){throw new Error('unselected preview executed')}
`
function snapshot(revision='1',text=author):PatternSnapshot{
  return {projectId:'synthetic-part-graph',revision,files:[{path:'entry.ts',text},{path:'hand.ts',text:hand},{path:'body.ts',text:body}],dependencies:[]}
}
function auth(s:PatternSnapshot,e=entry):ExecutionAuthority{return {...inspectPatternIdentity(s,e),trusted:true}}
async function prepared(s:PatternSnapshot,e=entry){return preparePattern(s,e,auth(s,e))}
const counts=(trace:readonly PartTrace[])=>({evaluated:trace.filter(t=>t.status==='evaluated').length,reused:trace.filter(t=>t.status==='reused').length})
const result=(r:WorkerReply|{status:'cancelled'})=>{
  assert.equal(r.status,'success')
  if(r.status!=='success')throw new Error('Expected success')
  assert.ok(r.trace)
  return {value:r.value,trace:r.trace,counts:counts(r.trace)}
}

test('certified Canvas variant proves a unique original part call-site chain without extending ordinary reuse',()=>{
  const source=`import {canvas,definePart,point,offset} from '@nuinuicad/sdk'
import {Hand as Leaf} from './leaf.ts'
const Parent=definePart((_:object)=>({hand:Leaf({base:point(0,0)})}))
const Sibling=definePart((_:object)=>({mark:point(10,10)}))
const Root=definePart((_:object)=>({parent:Parent({}),a:Sibling({}),b:Sibling({})}))
export const view=canvas({draw:()=>Root({})})
`
  const leaf=`import {definePart,offset} from '@nuinuicad/sdk'
import type {Point} from '@nuinuicad/sdk'
export const Hand=definePart(({base}:{base:Point})=>({tip:offset(base,-18,2)}))
`
  const map=new Map([['entry.ts',source],['leaf.ts',leaf]])
  assert.equal(proveReusableParts(map,entry),undefined)
  const proof=proveReusableCanvasParts(map,entry)!
  assert.ok(proof)
  const target='leaf.ts:'+leaf.indexOf('offset(base')
  assert.deepEqual(proof.uniqueGeometryPaths.get(target),[
    'entry.ts:'+source.indexOf('Root({})'),'entry.ts:'+source.indexOf('Parent({})'),'entry.ts:'+source.indexOf('Leaf({base')])
  assert.equal(proof.uniqueGeometryPaths.has('entry.ts:'+source.indexOf('point(10,10)')),false,'identical siblings share a source occurrence')
  const transformed=applyReuseEdits(map,proof.edits)
  assert.match(transformed.get('entry.ts')!,/Leaf\(\{base:point\(0,0\)\},"entry\.ts:/)
  assert.match(transformed.get('entry.ts')!,/canvas\(\{draw:\(\)=>Root\(\{\},"entry\.ts:/)
  const repeated=source.replace('({parent:Parent({}),a:Sibling({}),b:Sibling({})})','{const ignored=Parent({});return {parent:Parent({}),a:Sibling({}),b:Sibling({})}}')
  const repeatedProof=proveReusableCanvasParts(new Map(map).set('entry.ts',repeated),entry)
  assert.ok(repeatedProof)
  assert.equal(repeatedProof.uniqueGeometryPaths.has(target),false,'non-exported second parent invocation is still ambiguous')
  const conditional=source.replace('parent:Parent({})','parent:true?Parent({}):Parent({})')
  assert.equal(proveReusableCanvasParts(new Map(map).set('entry.ts',conditional),entry),undefined,'dynamic topology not certified')
  const recursive=source.replace('({hand:Leaf({base:point(0,0)})})','({parent:Parent({}),hand:Leaf({base:point(0,0)})})')
  assert.equal(proveReusableCanvasParts(new Map(map).set('entry.ts',recursive),entry),undefined)
  const impostor=source.replace('import {canvas,definePart,point,offset}', 'import {definePart,point,offset}').replace('export const view=canvas','const canvas=1;export const view=canvas')
  assert.equal(proveReusableCanvasParts(new Map(map).set('entry.ts',impostor),entry),undefined)
})

test('Canvas outline membership preserves the original numeric offset target', async () => {
  for (const members of ['', 'edge,tip', 'base,helper']) {
    const text = `import {canvas,definePart,point,offset,segment${members ? ',group' : ''}} from '@nuinuicad/sdk'
const Panel=definePart((_:object)=>{
  const base=point(0,0),tip=offset(base,3,4),edge=segment(base,tip)
  const helper=point(70,70)
  return {tip,edge${members ? ',outline:group(['+members+'])' : ''}}
})
export const view=canvas({draw:()=>Panel({})})`
    const s = {...snapshot(), files:[{path:'entry.ts',text}]}
    const normal = await preparePattern(s,entry,auth(s),{canvasPreview:true})
    const sources = new Map([['entry.ts',text]])
    const proof = proveReusableCanvasParts(sources,entry)
    assert.ok(proof && normal.sourceSites)
    const targets = certifiedDragTargets(normal.sourceSites,sources,proof).filter(t=>t.operation==='offset')
    assert.equal(targets.length,1)
    assert.equal(targets[0]!.site,'entry.ts:'+text.indexOf('offset(base'))
    assert.deepEqual(targets[0]!.path,['entry.ts:'+text.indexOf('Panel({})')])
    assert.deepEqual(targets[0]!.original,{dx:3,dy:4})
  }
})

test('named Style visibility preserves certified numeric geometry targets without admitting captured geometry inputs', async () => {
  for (const visibility of ['', ',visible:true', ',visible:false']) {
    const text=`import {canvas,definePart,point,segment,style} from '@nuinuicad/sdk'
const paint={widthPx:2${visibility}}
const Panel=definePart(()=>{
  const p=point(3,4),q=point(10,12)
  const edge=segment(p,q)
  style(edge,paint)
  return {p,q,edge}
})
export const view=canvas({draw:()=>Panel({})})`
    const sources=new Map([['entry.ts',text]])
    const proof=proveReusableCanvasParts(sources,entry)
    assert.ok(proof)
    const snapshotValue={...snapshot(),files:[{path:'entry.ts',text}]}
    const normal=await preparePattern(snapshotValue,entry,auth(snapshotValue),{canvasPreview:true})
    assert.ok(normal.sourceSites)
    const targets=certifiedDragTargets(normal.sourceSites,sources,proof).filter(t=>t.operation==='point')
    assert.deepEqual(targets.map(t=>t.original),[{dx:3,dy:4},{dx:10,dy:12}])
    assert.equal(proveReusableCanvasParts(new Map([['entry.ts',text.replace('point(3,4)','point(paint.widthPx,4)')]]),entry),undefined)
    if(visibility)assert.equal(proveReusableCanvasParts(new Map([['entry.ts',text.replace(/visible:(?:true|false)/,'visible:1')]]),entry),undefined)
  }
})

test('Cartesian targets retain references and omit calls with no literal coordinate',async()=>{
  const text=`import {canvas,definePart,point,offset} from '@nuinuicad/sdk'
const Panel=definePart(()=>{
  const x=9, fixed=point(x,2 * 3), locked=offset(fixed,1 + 2,x)
  const tip=point({x,y:-4}), mark=offset(tip,x,5)
  return {fixed,locked,tip,mark}
})
export const view=canvas({draw:()=>Panel({})})`
  const s={...snapshot(),files:[{path:'entry.ts',text}]}
  const normal=await preparePattern(s,entry,auth(s),{canvasPreview:true})
  const sources=new Map([['entry.ts',text]])
  const proof=proveReusableCanvasParts(sources,entry)
  assert.ok(proof&&normal.sourceSites)
  const targets=certifiedDragTargets(normal.sourceSites,sources,proof)
  assert.deepEqual(targets.map(t=>[text.slice(t.call.start,t.call.end),t.writable]),[
    ['point({x,y:-4})',['dy']],['offset(tip,x,5)',['dy']],
  ])
  assert.ok(targets[0]?.operation==='point')
  const literal=selectedNumericDragLiteral(normal.sourceSites,'entry.ts',text,targets[0]!.dy!.range)
  assert.equal(literal?.literal.sourceRole,'y')
  assert.equal(literal?.literal.role,'dy')
  const start=text.indexOf('2 * 3')
  assert.equal(selectedNumericDragLiteral(normal.sourceSites,'entry.ts',text,{start,end:start+5}),undefined)
})

test('ordinary Part reuse accepts explicit outline membership', async () => {
  const source = `
import { definePart, point, segment, bezier, group } from '@nuinuicad/sdk'
const Panel = definePart(({width}:{width:number}) => {
  const a = point(0,0), b = point(width,0)
  const edge = segment(a,b), curve = bezier(a,b,{startAngle:40,startLength:3,endAngle:-40,endLength:3})
  const outline = group([edge,curve])
  return {edge,curve,outline}
})
export function view(input:{width:number}) {
  return {left:Panel({width:input.width}),right:Panel({width:30})}
}`
  assert.equal((await prepared(snapshot('1', source))).reusable, true)
})

test('conservative proof accepts direct pure parts and rejects mutable, ambient and identity-observing code',()=>{
  const s=snapshot()
  const map=new Map(s.files.map(f=>[f.path,f.text]))
  const hiddenEntry={file:'entry.js',exportName:'view'}
  const hiddenSource=`import {} from './support.js'
import {definePart} from '@nuinuicad/sdk'
const P=definePart(()=>({probe:({}).probe}))
export function view(){return {p:P({}),probe:({}).probe}}`
  const support=`let counter=0;Object.defineProperty(Object.prototype,'probe',{get(){return ++counter}})`
  assert.equal(proveReusableParts(new Map([['entry.js',hiddenSource],['support.js',support]]),hiddenEntry),undefined)
  const pureEmpty=proveReusableParts(new Map([['entry.js',hiddenSource],['support.js','export const inert=1']]),hiddenEntry)
  assert.ok(pureEmpty?.has('support.js'))
  const namedType=hiddenSource.replace('import {} from', 'import {type T} from').replace('support.js','support.ts')
  assert.equal(proveReusableParts(new Map([['entry.ts',namedType],['support.ts',support+';export type T=number']]),entry),undefined)
  const explicitType=namedType.replace('import {type T} from','import type {T} from')
  assert.ok(proveReusableParts(new Map([['entry.ts',explicitType],['support.ts',support+';export type T=number']]),entry)?.has('entry.ts'))
  const transformed=proveReusableParts(map,entry)
  assert.ok(transformed)
  assert.match(transformed.get('entry.ts')!,/Hand\([^\n]+,"entry\.ts:/)
  for(const unsafe of [
    "import {definePart,point} from '@nuinuicad/sdk';export const view=definePart({draw:()=>({drawing:{a:point(1,2)}})})",
    "let counter=0; export function view(){return ++counter}",
    "import {definePart} from '@nuinuicad/sdk'; const P=definePart(({n}:{n:number})=>({n})); function helper(n:number){return P({n})} export function view(){return helper(1)}",
    "import {definePart} from '@nuinuicad/sdk'; const P=definePart(({x}:{x:number})=>({x,now:Date.now()})); export function view(){return P({x:1})}",
    "import {definePart,point} from '@nuinuicad/sdk';const P=definePart(({p}:{p:unknown})=>({p})); export function view(){const a=point({x:1,y:2});return {same:P({p:a}).p===a}}",
    "import {definePart} from '@nuinuicad/sdk';const P=definePart(({x}:{x:number})=>{ if(x>0){const local=x} return {x:local} }); export function view(){return P({x:1})}",
    "import {definePart} from '@nuinuicad/sdk';const P=definePart(({x}:{x:number})=>{ return {x} }); export function view(){return P({x:1},'forged-site')}",
  ])assert.equal(proveReusableParts(new Map([['entry.ts',unsafe]]),entry),undefined)
})

test('borrowed slots require exact identity, not equal values or set membership',()=>{
  initializeGeometryWasm(new WebAssembly.Module(Uint8Array.from(wasm)))
  const Pick=definePart(({first}:{first:{x:number};second:{x:number}})=>({nested:first}))
  const x={x:1},y={x:1}
  const first=runReusableEvaluation(()=>Pick({first:x,second:y}))
  assert.equal(first.value.nested,x)
  const swapped=runReusableEvaluation(()=>Pick({first:y,second:x}))
  assert.equal(swapped.value.nested,y)
  assert.deepEqual(counts(swapped.trace),{evaluated:1,reused:0})
  const repeated=runReusableEvaluation(()=>Pick({first:y,second:x}))
  assert.equal(repeated.value.nested,y)
  assert.deepEqual(counts(repeated.trace),{evaluated:0,reused:1})
})

test('real same-revision Worker reuses independent instances, tracks branch and dependency receipts, retires on failure or authority change',async()=>{
  const executable=[process.env.CHROME_BIN,'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/usr/bin/google-chrome',chromium.executablePath()].find(p=>p&&existsSync(p))
  if(!executable)throw new Error('Sandbox-enabled Chromium required')
  const host=(await build({entryPoints:[join(root,'packages/pattern-runtime/test/browser-host.ts')],bundle:true,write:false,platform:'browser',format:'iife',target:'es2022'})).outputFiles[0]!.text
  const server=createServer((_req,res)=>{res.setHeader('Content-Type','text/html');res.end('<!doctype html><body></body>')})
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r))
  const addr=server.address();assert.ok(addr&&typeof addr!=='string')
  let browser:Awaited<ReturnType<typeof chromium.launch>>|undefined
  try{
    browser=await chromium.launch({executablePath:executable,headless:true,chromiumSandbox:true})
    const page=await browser.newPage()
    await page.goto('http://127.0.0.1:'+addr.port)
    await page.addScriptTag({content:host})
    assert.deepEqual(await page.evaluate(encoded=>window.patternTest.fixtureArtifactProof(encoded),wasmBase64),{
      byteLength:wasm.length,digest:createHash('sha256').update(Buffer.from(wasm)).digest('hex'),independent:true
    })
    const s=snapshot(),p=await prepared(s),a=auth(s)
    const ordinary=await preparePattern(s,entry,a,{forceFresh:true})
    assert.equal(ordinary.reusable,undefined)
    assert.equal(p.reusable,true)
    await page.evaluate(a=>window.patternTest.reset(a,5000),a)
    const input={width:12,leftX:24,chooseLeft:true,fail:false,cycle:false}
    const run=(pattern:typeof p, i:unknown, bytes:readonly number[]|string=wasmBase64)=>page.evaluate(({pattern,input,wasm})=>window.patternTest.run(pattern,wasm,input),{pattern,input:i,wasm:bytes})
    const fresh=(pattern:typeof p,i:unknown)=>page.evaluate(({pattern,input,wasm})=>window.patternTest.fresh(pattern,wasm,input),{pattern,input:i,wasm:wasmBase64})
    const stats=()=>page.evaluate(()=>window.patternTest.stats())
    const workerCreated=page.waitForEvent('worker')
    const first=result(await run(p,input))
    const retained=await workerCreated
    assert.deepEqual(first.counts,{evaluated:5,reused:0})
    const sameDefinition=first.trace.filter(t=>first.trace.filter(x=>x.definition===t.definition).length===2)
    assert.equal(sameDefinition.length,2)
    assert.notEqual(sameDefinition[0]!.instance,sameDefinition[1]!.instance)
    const values:unknown[]=[]
    const verify=async(i:typeof input, expected:{evaluated:number;reused:number})=>{
      const observed=result(await run(p,i))
      const independent=result(await fresh(p,i))
      assert.deepEqual(observed.value,independent.value)
      assert.deepEqual(await fresh(ordinary,i),{status:'success',value:observed.value})
      assert.equal(independent.counts.reused,0)
      assert.deepEqual(observed.counts,expected)
      values.push(observed.value)
      return observed
    }
    assert.deepEqual(first.value,result(await fresh(p,input)).value)
    assert.deepEqual(await fresh(ordinary,input),{status:'success',value:first.value})
    const twins=result(await fresh(p,{...input,leftX:90}))
    const equalGeometry=twins.value as {left:unknown;right:unknown}
    assert.deepEqual(equalGeometry.left,equalGeometry.right)
    const twinParts=twins.trace.filter(t=>twins.trace.filter(x=>x.definition===t.definition).length===2)
    assert.equal(twinParts.length,2)
    assert.notEqual(twinParts[0]!.instance,twinParts[1]!.instance)
    await verify(input,{evaluated:0,reused:5})
    const moved={...input,leftX:40}
    const local=await verify(moved,{evaluated:3,reused:2})
    const shared={...moved,width:18}
    const sharedResult=await verify(shared,{evaluated:5,reused:0})
    assert.notDeepEqual(local.value,sharedResult.value)
    const switched={...shared,chooseLeft:false}
    const branch=await verify(switched,{evaluated:2,reused:3})
    const connectionBefore=sharedResult.trace.find(t=>t.children.length===1)!
    const connectionAfter=branch.trace.find(t=>t.children.length===1)!
    assert.equal(connectionBefore.instance,connectionAfter.instance)
    assert.notDeepEqual(connectionBefore.children,connectionAfter.children)
    assert.notDeepEqual(connectionBefore.inputs,connectionAfter.inputs)
    assert.ok(!branch.trace.some(t=>t.instance===connectionBefore.children[0]))
    await verify(shared,{evaluated:2,reused:3}) // removed branch must be evaluated again
    assert.deepEqual((await stats()).traffic,[{requests:6,responses:6}])
    // Same Worker remains initialized across input updates (fresh comparison
    // workers are separate and are disposed by the oracle).
    assert.equal((await stats()).frames,1)
    assert.ok(page.workers().includes(retained))
    const failed={...shared,fail:true}
    // Arm the actual terminal event immediately before the operation that
    // must close this still-active Worker. Starting the 30s timer at
    // creation measured unrelated successful comparison work instead, and
    // could reject before the failure/cancellation condition even existed.
    const [,failure]=await Promise.all([retained.waitForEvent('close'),run(p,failed)])
    assert.deepEqual(failure,await fresh(p,failed))
    assert.deepEqual(failure,await fresh(ordinary,failed))
    assert.equal(failure.status,'error')
    assert.equal((await stats()).frames,0)
    await verify(shared,{evaluated:5,reused:0})
    const cyclic={...shared,cycle:true}
    const cycle=await run(p,cyclic)
    assert.deepEqual(cycle,await fresh(p,cyclic))
    assert.deepEqual(cycle,{status:'error',diagnostic:'Part dependency cycle'})
    assert.equal((await fresh(ordinary,cyclic)).status,'error')
    await verify(shared,{evaluated:5,reused:0})
    // Same bytes and another revision cannot keep old initialized modules.
    const next=snapshot('2'),nextPrepared=await prepared(next)
    await page.evaluate(a=>window.patternTest.notifyAuthority(a),auth(next))
    assert.equal((await stats()).frames,0)
    assert.equal((await stats()).latest,undefined)
    assert.deepEqual(result(await run(nextPrepared,shared)).counts,{evaluated:5,reused:0})
    // Trust loss discards retained cache even if authority is immediately restored.
    await page.evaluate(a=>window.patternTest.notifyAuthority(a),{...auth(next),trusted:false})
    await page.evaluate(a=>window.patternTest.notifyAuthority(a),auth(next))
    assert.equal((await stats()).frames,0)
    assert.deepEqual(result(await run(nextPrepared,shared)).counts,{evaluated:5,reused:0})
    // Artifact identity is part of reuse eligibility; a changed invalid binary
    // must not accidentally evaluate using the old initialized WASM.
    const wrong=wasm.slice();wrong[0]=255
    assert.equal((await run(nextPrepared,shared,wrong)).status,'error')
    assert.deepEqual(result(await run(nextPrepared,shared)).counts,{evaluated:5,reused:0})
    // Source content changed even with the same revision string: no retained
    // author modules or part receipts survive. A changed dependency approval
    // also retires the execution session even if source bytes still match.
    const sourceChanged:PatternSnapshot={...next,files:next.files.map(f=>f.path==='hand.ts'?{...f,text:f.text.replace('dx: -18','dx: -19')}:f)}
    const changedPrepared=await prepared(sourceChanged)
    await page.evaluate(a=>window.patternTest.notifyAuthority(a),auth(sourceChanged))
    assert.equal((await stats()).frames,0)
    const changedResult=result(await run(changedPrepared,shared))
    assert.deepEqual(changedResult.counts,{evaluated:5,reused:0})
    assert.notDeepEqual(changedResult.value,sharedResult.value)
    assert.deepEqual(changedResult.value,result(await fresh(changedPrepared,shared)).value)
    const depChanged:PatternSnapshot={...sourceChanged,dependencies:[inspectInstalledDependency(root,'decimal.js','decimal.mjs',['decimal.mjs'])]}
    const depPrepared=await prepared(depChanged)
    assert.equal(depPrepared.reusable,undefined)
    await page.evaluate(a=>window.patternTest.notifyAuthority(a),auth(depChanged))
    assert.equal((await stats()).frames,0)
    assert.deepEqual(await run(depPrepared,shared),{status:'success',value:changedResult.value})
    assert.equal((await stats()).frames,0)
    // A separate part as selected entry must not start the other preview(s).
    // Point arguments require SDK construction; use explicit standalone
    // view in the hand module rather than passing forged point data.
    const standalone:PatternSnapshot={...next,revision:'3',files:[...next.files,{path:'single.ts',text:`
import { point } from '@nuinuicad/sdk'
import { Hand } from './hand.ts'
export function preview(input:{width:number}){return Hand({notch:point({x:1,y:2}),width:input.width})}
`}]}
    const singleEntry:Entry={file:'single.ts',exportName:'preview'}
    const singlePrepared=await prepared(standalone,singleEntry)
    await page.evaluate(a=>window.patternTest.notifyAuthority(a),auth(standalone,singleEntry))
    assert.deepEqual(result(await run(singlePrepared,{width:12})).counts,{evaluated:1,reused:0})
    // Observable identity is unproven, so both calls use fresh execution.
    const unsafe=snapshot('4',`import {definePart,point} from '@nuinuicad/sdk'
const P=definePart(({p}:{p:unknown})=>({p}))
export function view(){const a=point({x:1,y:2});return {same:P({p:a}).p===a}}`)
    const unsafePrepared=await prepared(unsafe)
    assert.equal(unsafePrepared.reusable,undefined)
    await page.evaluate(a=>window.patternTest.notifyAuthority(a),auth(unsafe))
    assert.deepEqual(await run(unsafePrepared,{}),{status:'success',value:{same:true}})
    assert.deepEqual(await run(unsafePrepared,{}),{status:'success',value:{same:true}})
    assert.equal((await stats()).frames,0)
    const unprovenData=snapshot('5',`import {definePart} from '@nuinuicad/sdk'
const P=definePart(({n}:{n:number})=>({n}))
export function view(){return P({n:1/0})}`)
    const unprovenPrepared=await prepared(unprovenData)
    assert.equal(unprovenPrepared.reusable,true)
    await page.evaluate(a=>window.patternTest.notifyAuthority(a),auth(unprovenData))
    assert.deepEqual(await run(unprovenPrepared,{}),{status:'success',value:{n:null},trace:[],reuseFallback:true})
    assert.equal((await stats()).frames,0)
    const thenable=snapshot('6',`import {definePart} from '@nuinuicad/sdk'
const P=definePart(({n}:{n:number})=>({n}))
export function view(){return {then:({}).hasOwnProperty,p:P({n:1})}}`)
    const thenablePrepared=await prepared(thenable)
    const ordinaryPrepared=await preparePattern(thenable,entry,auth(thenable),{forceFresh:true})
    assert.equal(thenablePrepared.reusable,true)
    assert.equal(ordinaryPrepared.reusable,undefined)
    await page.evaluate(a=>window.patternTest.reset(a,1500),auth(thenable))
    assert.deepEqual(await run(ordinaryPrepared,{}),{status:'error',diagnostic:'Pattern execution timed out'})
    await page.evaluate(a=>window.patternTest.reset(a,1500),auth(thenable))
    assert.deepEqual(await run(thenablePrepared,{}),{status:'error',diagnostic:'Pattern execution timed out'})
    const arity=snapshot('7',`import {definePart} from '@nuinuicad/sdk'
const P=definePart(({n}:{n:number})=>({n}))
export function view(){return {arity:P.length,p:P({n:1})}}`)
    const arityPrepared=await prepared(arity)
    assert.equal(arityPrepared.reusable,undefined)
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(arity))
    assert.deepEqual(await run(arityPrepared,{}),{status:'success',value:{arity:1,p:{n:1}}})

    const nested=snapshot('8',`import {definePart} from '@nuinuicad/sdk'
const A=definePart(({n}:{n:number})=>({nested:{x:1},n}))
const B=definePart(({nested}:{nested:{x:number}})=>({x:nested.x}))
export function view({n}:{n:number}){const a=A({n});return {a,b:B({nested:a.nested})}}`)
    const nestedPrepared=await prepared(nested)
    assert.equal(nestedPrepared.reusable,true)
    await page.evaluate(a=>window.patternTest.notifyAuthority(a),auth(nested))
    const nestedFirst=result(await run(nestedPrepared,{n:1}))
    assert.deepEqual(nestedFirst.counts,{evaluated:2,reused:0})
    const producer=nestedFirst.trace[0]!
    const consumer=nestedFirst.trace[1]!
    assert.deepEqual(consumer.inputs,[producer.instance])
    const nestedChanged=result(await run(nestedPrepared,{n:2}))
    assert.deepEqual(nestedChanged.counts,{evaluated:2,reused:0})
    assert.deepEqual(nestedChanged.trace[1]!.inputs,[producer.instance])
    assert.deepEqual(result(await run(nestedPrepared,{n:2})).counts,{evaluated:0,reused:2})
    const nestedOrdinary=await preparePattern(nested,entry,auth(nested),{forceFresh:true})
    assert.deepEqual(await fresh(nestedOrdinary,{n:2}),{status:'success',value:nestedChanged.value})
    // Borrowed input objects do not acquire a false producer receipt merely
    // because another part returned them. Independent child receipts survive.
    const borrowed=snapshot('9',`import {definePart} from '@nuinuicad/sdk'
const A=definePart(({nested,n}:{nested:{x:number};n:number})=>({nested,n}))
const B=definePart(({nested}:{nested:{x:number}})=>({x:nested.x}))
export function view({n}:{n:number}){const nested={x:1};return {a:A({nested,n}),b:B({nested})}}`)
    const borrowedPrepared=await prepared(borrowed)
    assert.equal(borrowedPrepared.reusable,true)
    await page.evaluate(a=>window.patternTest.notifyAuthority(a),auth(borrowed))
    const borrowedFirst=result(await run(borrowedPrepared,{n:1}))
    assert.deepEqual(borrowedFirst.trace[1]!.inputs,[])
    const borrowedChanged=result(await run(borrowedPrepared,{n:2}))
    assert.deepEqual(borrowedChanged.counts,{evaluated:1,reused:1})
    assert.deepEqual(borrowedChanged.trace[1]!.inputs,[])
    const captured=snapshot('10',`import {definePart} from '@nuinuicad/sdk'
const shared={x:1}
const A=definePart(({n}:{n:number})=>({nested:shared,n}))
export function view(){return A({n:1})}`)
    const capturedPrepared=await prepared(captured)
    assert.equal(capturedPrepared.reusable,undefined)
    await page.evaluate(a=>window.patternTest.notifyAuthority(a),auth(captured))
    assert.deepEqual(await run(capturedPrepared,{}),{status:'success',value:{nested:{x:1},n:1}})
    const through=snapshot('11',`import {definePart} from '@nuinuicad/sdk'
const Source=definePart(({n}:{n:number})=>({nested:{x:1},n}))
const Alias=definePart(({nested,m}:{nested:{x:number};m:number})=>({nested,m}))
const Consumer=definePart(({nested}:{nested:{x:number}})=>({x:nested.x}))
export function view({n,m}:{n:number;m:number}){const a=Source({n});const alias=Alias({nested:a.nested,m});return {a,alias,b:Consumer({nested:alias.nested})}}`)
    const throughPrepared=await prepared(through)
    await page.evaluate(a=>window.patternTest.notifyAuthority(a),auth(through))
    const throughFirst=result(await run(throughPrepared,{n:1,m:1}))
    assert.deepEqual(throughFirst.counts,{evaluated:3,reused:0})
    const origin=throughFirst.trace[0]!.instance
    assert.deepEqual(throughFirst.trace[2]!.inputs,[origin])
    const throughChanged=result(await run(throughPrepared,{n:1,m:2}))
    assert.deepEqual(throughChanged.counts,{evaluated:1,reused:2})
    assert.deepEqual(throughChanged.trace[2]!.inputs,[origin])
    // Parent constructs a local object, Child returns the borrowed alias,
    // and the two paths are fed to separate consumers. On parent recompute,
    // no stale borrowed object or its previous producer receipt may survive.
    const parentAlias=snapshot('12',`import {definePart} from '@nuinuicad/sdk'
const Child=definePart(({nested}:{nested:{x:number}})=>({nested}))
const Parent=definePart(({n}:{n:number})=>{const nested={x:1};const child=Child({nested});return {n,child,nested}})
const Consumer=definePart(({nested}:{nested:{x:number}})=>({x:nested.x}))
export function view({n}:{n:number}){const parent=Parent({n});return {parent,a:Consumer({nested:parent.child.nested}),b:Consumer({nested:parent.nested})}}`)
    const parentPrepared=await prepared(parentAlias)
    await page.evaluate(a=>window.patternTest.notifyAuthority(a),auth(parentAlias))
    const aliasFirst=result(await run(parentPrepared,{n:1}))
    assert.deepEqual(aliasFirst.counts,{evaluated:4,reused:0})
    const aliasChanged=result(await run(parentPrepared,{n:2}))
    assert.deepEqual(aliasChanged.counts,{evaluated:4,reused:0})
    const parentReceipt=aliasChanged.trace.find(t=>t.children.length===1)!
    const recipients=aliasChanged.trace.filter(t=>t.inputs.includes(parentReceipt.instance))
    assert.equal(recipients.length,2)
    assert.ok(recipients.every(t=>t.status==='evaluated'))
    const parentOrdinary=await preparePattern(parentAlias,entry,auth(parentAlias),{forceFresh:true})
    assert.deepEqual(await fresh(parentOrdinary,{n:2}),{status:'success',value:aliasChanged.value})
    assert.deepEqual(result(await run(parentPrepared,{n:2})).counts,{evaluated:0,reused:4})
    // Empty named imports in ordinary JS still initialize the relative
    // module. A reachable initializer not represented by a named binding
    // must prevent certification, and each fresh Worker agrees.
    const hidden:PatternSnapshot={projectId:s.projectId,revision:'13',dependencies:[],files:[
      {path:'entry.js',text:`import {} from './support.js'
import {definePart} from '@nuinuicad/sdk'
const P=definePart(()=>({probe:({}).probe}))
export function view(){return {p:P({}),probe:({}).probe}}`},
      {path:'support.js',text:`let counter=0;Object.defineProperty(Object.prototype,'probe',{get(){return ++counter}})`},
    ]}
    const hiddenEntry={file:'entry.js',exportName:'view'}
    const hiddenPrepared=await prepared(hidden,hiddenEntry)
    assert.equal(hiddenPrepared.reusable,undefined)
    const hiddenFresh=await preparePattern(hidden,hiddenEntry,auth(hidden,hiddenEntry),{forceFresh:true})
    await page.evaluate(a=>window.patternTest.notifyAuthority(a),auth(hidden,hiddenEntry))
    const hiddenExpected={status:'success',value:{p:{probe:1},probe:2}}
    assert.deepEqual(await run(hiddenPrepared,{}),hiddenExpected)
    assert.deepEqual(await run(hiddenPrepared,{}),hiddenExpected)
    assert.deepEqual(await fresh(hiddenFresh,{}),hiddenExpected)
    assert.equal((await stats()).frames,0)
    // Valid modules with different synthetic custom sections. Mutating
    // caller bytes after dispatch begins must not split the retained receipt
    // from the bytes sent to the real Worker.
    const aBytes=[...wasm,0,3,1,120,65]
    const bBytes=[...wasm,0,3,1,120,66]
    await page.evaluate(a=>window.patternTest.reset(a,5000),a)
    const mutable=await page.evaluate(({p,wasm,input})=>window.patternTest.runMutatingArtifact(p,wasm,input,66),{p,wasm:aBytes,input})
    assert.deepEqual(result(mutable).counts,{evaluated:5,reused:0})
    const nextArtifact=result(await run(p,input,bBytes))
    assert.deepEqual(nextArtifact.counts,{evaluated:5,reused:0})
    assert.deepEqual(await page.evaluate(({pattern,wasm,input})=>window.patternTest.fresh(pattern,wasm,input),{pattern:ordinary,wasm:bBytes,input}),
      {status:'success',value:nextArtifact.value})
    assert.deepEqual(result(await run(p,input,bBytes)).counts,{evaluated:0,reused:5})
    const direct=await page.evaluate(({p,wasm,input})=>window.patternTest.directArtifactMutation(p,wasm,input),{p,wasm:aBytes,input})
    assert.deepEqual(result(direct.first).counts,{evaluated:5,reused:0})
    assert.deepEqual(result(direct.second).counts,{evaluated:0,reused:5})
    assert.deepEqual(direct.traffic,{requests:2,responses:2})
    assert.equal(values.length,7)

    // SDK call forms are ordinary author TS, including real mixed options,
    // and must neither change part identity/reuse nor add per-operation IPC.
    const forms: PatternSnapshot = { projectId:s.projectId, revision:'argument-forms', dependencies:[], files:[
      {path:'entry.ts', text:`import { point } from '@nuinuicad/sdk'
import { Hand } from './hand.ts'
import { HandPositional, DartNamed, DartMixed } from './argumentForms.ts'
export function view({width}:{width:number}){
  const origin=point(24,8)
  const hand=Hand({notch:origin,width})
  const positional=HandPositional({notch:origin,width})
  const dart=DartNamed({origin,width})
  const mixed=DartMixed({origin,width})
  return {hand,positional,dart,mixed,measurement:hand.curve.length/2+hand.curve.start.x}
}`},
      {path:'hand.ts',text:hand},
      {path:'argumentForms.ts',text:readFileSync(join(root,'packages/sdk/examples/argumentForms.ts'),'utf8')},
    ] }
    const formsPrepared=await prepared(forms)
    assert.equal(formsPrepared.reusable,true)
    const formsFresh=await preparePattern(forms,entry,auth(forms),{forceFresh:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(forms))
    const firstForms=result(await run(formsPrepared,{width:12}))
    const compareForms=(value:unknown)=>{
      const authored=value as {hand:unknown;positional:unknown;dart:unknown;mixed:unknown;measurement:number}
      assert.deepEqual(authored.hand,authored.positional)
      assert.deepEqual(authored.dart,authored.mixed)
      assert.ok(Number.isFinite(authored.measurement))
    }
    compareForms(firstForms.value)
    assert.deepEqual(firstForms.counts,{evaluated:4,reused:0})
    assert.deepEqual(await fresh(formsFresh,{width:12}),{status:'success',value:firstForms.value})
    const unchangedForms=result(await run(formsPrepared,{width:12}))
    assert.deepEqual(unchangedForms.counts,{evaluated:0,reused:4})
    assert.deepEqual(unchangedForms.value,firstForms.value)
    const changedForms=result(await run(formsPrepared,{width:18}))
    compareForms(changedForms.value)
    assert.deepEqual(changedForms.counts,{evaluated:4,reused:0})
    assert.notDeepEqual(changedForms.value,firstForms.value)
    assert.deepEqual(await fresh(formsFresh,{width:18}),{status:'success',value:changedForms.value})
    assert.deepEqual((await stats()).traffic,[{requests:3,responses:3}])
  }finally{
    await browser?.close()
    await new Promise<void>((r,j)=>server.close(e=>e?j(e):r()))
  }
})

async function withCertifiedDragWorker(run:(args:{text:string;snapshot:PatternSnapshot;page:import('playwright').Page;oracle:import('playwright').Page;onPage:(p:import('playwright').Page,pattern:PreparedPattern,input:unknown)=>Promise<ExecutionResult>})=>Promise<void>){
  const executable=[process.env.CHROME_BIN,'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/usr/bin/google-chrome',chromium.executablePath()].find(p=>p&&existsSync(p))
  if(!executable)throw Error('Sandbox-enabled Chromium required')
  const code=(await build({entryPoints:[join(root,'packages/pattern-runtime/test/browser-host.ts')],bundle:true,write:false,platform:'browser',format:'iife',target:'es2022'})).outputFiles[0]!.text
  const server=createServer((_req,res)=>{res.setHeader('Content-Type','text/html');res.end('<!doctype html><body></body>')})
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r))
  const addr=server.address();assert.ok(addr&&typeof addr!=='string')
  const text=`import {canvas,definePart,point,offset,segment} from '@nuinuicad/sdk'
import type {Point} from '@nuinuicad/sdk'
const Leaf=definePart(({base}:{base:Point})=>{
  const tip=offset({from:base,dx:-18,dy:2})
  const discarded=offset(base,19,20)
  return {tip,line:segment(base,tip)}
})
const Parent=definePart((_:object)=>({leaf:Leaf({base:point(0,0)})}))
const Sibling=definePart((_:object)=>({mark:point(10,10)}))
const Dep=definePart(({p}:{p:Point})=>({marker:offset(p,1,2)}))
const Root=definePart((_:object)=>{
  const parent=Parent({}),a=Sibling({}),b=Sibling({})
  const dep=Dep({p:parent.leaf.tip})
  return {parent,a,b,dep}
})
export const view=canvas({draw:()=>Root({})})
`
  const snapshot:PatternSnapshot={projectId:'drag-proof',revision:'1',files:[{path:'entry.ts',text}],dependencies:[]}
  let browser:Awaited<ReturnType<typeof chromium.launch>>|undefined
  try{
    browser=await chromium.launch({executablePath:executable,headless:true,chromiumSandbox:true})
    const page=await browser.newPage(),oracle=await browser.newPage()
    for(const p of [page,oracle]){await p.goto('http://127.0.0.1:'+addr.port);await p.addScriptTag({content:code})}
    const onPage=(p:typeof page,pattern:PreparedPattern,input:unknown)=>p.evaluate(({pattern,input,wasm})=>window.patternTest.run(pattern,wasm,input),{pattern,input,wasm:wasmBase64})
    await run({text,snapshot,page,oracle,onPage})
  }finally{
    await browser?.close()
    await new Promise<void>(r=>server.close(()=>r()))
  }
}

test('actual certified Canvas transient evaluation proves baseline, revisits target ancestry and reuses independent siblings',()=>withCertifiedDragWorker(async({text,snapshot,page,oracle,onPage})=>{
    const normal=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
    const original=await onPage(page,normal,{})
    assert.equal(original.status,'success')
    if(original.status!=='success')throw Error('ordinary Canvas failed')
    const selected=original.sourceOutputs?.find(o=>o.path.join('.')==='parent.leaf.tip')
    assert.ok(selected&&normal.sourceSites)
    const roster=inspectNumericDragRoster(normal.sourceSites,snapshot,entry,auth(snapshot),original.sourceOutputs!)
    assert.ok(roster.some(path=>path.join('.')==='parent.leaf.tip'))
    assert.ok(!roster.some(path=>path.join('.')==='parent.leaf.line.end'||path.join('.')==='a.mark'))
    assert.deepEqual(inspectNumericDragRoster(normal.sourceSites,{...snapshot,revision:'stale'},entry,auth({...snapshot,revision:'stale'}),original.sourceOutputs!),[])
    assert.deepEqual(inspectNumericDragRoster(normal.sourceSites,snapshot,entry,auth(snapshot),[selected,selected]),[])
    assert.deepEqual(inspectNumericDragRoster(normal.sourceSites,snapshot,entry,auth(snapshot),[{...selected,ordinal:1}]),[])
    const drag=await preparePattern(snapshot,entry,auth(snapshot),{numericDrag:{sites:normal.sourceSites,selected}})
    assert.ok(drag.dragTarget?.dx&&drag.dragTarget.dy&&drag.reusable)
    assert.equal(drag.sourceSites,undefined);assert.equal(drag.canvasPreview,undefined)
    assert.deepEqual(drag.dragTarget.original,{dx:-18,dy:2})
    assert.equal(text.slice(drag.dragTarget.dx.range.start,drag.dragTarget.dx.range.end),'-18')
    assert.equal(drag.dragTarget.path.length,3)
    const dx=drag.dragTarget.dx.range,dy=drag.dragTarget.dy.range
    assert.equal(selectedNumericDragLiteral(normal.sourceSites,'entry.ts',text,dx)?.literal.role,'dx')
    assert.equal(selectedNumericDragLiteral(normal.sourceSites,'entry.ts',text,{start:dy.start,end:dy.start})?.literal.role,'dy')
    assert.equal(selectedNumericDragLiteral(normal.sourceSites,'entry.ts',text,{start:dx.end,end:dx.end})?.site,selected.site)
    assert.equal(selectedNumericDragLiteral(normal.sourceSites,'entry.ts',text,{start:dx.start-3,end:dx.end}),undefined)
    assert.equal(selectedNumericDragLiteral(normal.sourceSites,'entry.ts',text+' ',dx),undefined)
    assert.equal(selectedNumericDragLiteral(normal.sourceSites,'other.ts',text,dx),undefined)
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
    const baseline=await onPage(page,drag,{dx:-18,dy:2})
    assert.equal(baseline.status,'success',JSON.stringify(baseline))
    if(baseline.status!=='success'||!baseline.trace)throw Error('cold drag proof failed')
    assert.deepEqual(baseline.value,original.value)
    assert.deepEqual(baseline.canvasGeometry,original.canvasGeometry)
    assert.deepEqual(counts(baseline.trace),{evaluated:6,reused:0})
    assert.equal(baseline.sourceOutputs,undefined);assert.equal(baseline.sourceUses,undefined)
    assert.equal(await page.evaluate(()=>window.patternTest.occurrence(['parent','leaf','tip'])),undefined)
    for(const [index,values] of [{dx:-14.25,dy:-3.5},{dx:-10,dy:8},{dx:-18,dy:2}].entries()){
      const changed=await onPage(page,drag,values)
      assert.equal(changed.status,'success',JSON.stringify(changed))
      if(changed.status!=='success'||!changed.trace)throw Error('transient drag failed')
      assert.deepEqual(counts(changed.trace),{evaluated:4,reused:2},'target and both ancestors plus downstream dependency only')
      assert.equal(changed.sourceOutputs,undefined);assert.equal(changed.sourceUses,undefined)
      const proposed={...snapshot,revision:'oracle'+index,files:[{path:'entry.ts',text:text.replace('dx:-18,dy:2','dx:'+values.dx+',dy:'+values.dy)}]}
      const expectedPattern=await preparePattern(proposed,entry,auth(proposed),{canvasPreview:true})
      await oracle.evaluate(a=>window.patternTest.reset(a,5000),auth(proposed))
      const expected=await onPage(oracle,expectedPattern,{})
      assert.equal(expected.status,'success')
      if(expected.status!=='success')throw Error('ordinary oracle failed')
      assert.deepEqual(changed.value,expected.value)
      assert.deepEqual(changed.canvasGeometry,expected.canvasGeometry)
      const edits=planNumericDragEdits(drag.dragTarget!,text,values)
      assert.ok(edits&&expectedPattern.sourceSites&&expected.sourceOutputs)
      const edited=[...edits].reverse().reduce((source,edit)=>source.slice(0,edit.range.start)+edit.newText+source.slice(edit.range.end),text)
      assert.equal(edited,proposed.files[0]!.text,'atomic literal patch agrees with independently written direct source edit')
      assert.ok(verifyNumericDragProposal(normal.sourceSites,expectedPattern.sourceSites,drag.dragTarget!,selected,edits,edited,values,expected.sourceOutputs))
      const wrongOutput=expected.sourceOutputs.find(output=>output.path.join('.')==='parent.leaf.line.end')!
      assert.ok(!verifyNumericDragProposal(normal.sourceSites,expectedPattern.sourceSites,drag.dragTarget!,selected,edits,edited,values,[{...wrongOutput,path:selected.path}]),'coordinate-identical wrong source occurrence cannot prove final edit')
      assert.ok(!verifyNumericDragProposal(normal.sourceSites,expectedPattern.sourceSites,drag.dragTarget!,selected,edits,edited,{dx:values.dx+1,dy:values.dy},expected.sourceOutputs))
    }
    const stats=await page.evaluate(()=>window.patternTest.stats())
    assert.deepEqual(stats.traffic,[{requests:4,responses:4}],'same compiled Worker, one request per move')
    assert.equal(stats.frames,1,'one retained transient transport')
    assert.deepEqual(stats.latest?.status==='success'?stats.latest.canvasGeometry:undefined,original.canvasGeometry,'A→B→A restored exact geometry')
    // No receipt from a different source version or caller may qualify.
    const stale={...snapshot,revision:'2'}
    await assert.rejects(preparePattern(stale,entry,auth(stale),{numericDrag:{sites:normal.sourceSites,selected}}))
    await assert.rejects(preparePattern(snapshot,entry,auth(snapshot),{numericDrag:{sites:normal.sourceSites,selected:{...selected,ordinal:1}}}))
    const repeated={...snapshot,revision:'duplicate',files:[{path:'entry.ts',text:text.replace('const parent=Parent({}),','const hidden=Parent({}); const parent=Parent({}),')}]}
    const repeatedNormal=await preparePattern(repeated,entry,auth(repeated),{canvasPreview:true})
    await oracle.evaluate(a=>window.patternTest.reset(a,5000),auth(repeated))
    const repeatedResult=await onPage(oracle,repeatedNormal,{})
    assert.equal(repeatedResult.status,'success')
    if(repeatedResult.status!=='success')throw Error('repeated normal failed')
    const repeatedSelected=repeatedResult.sourceOutputs?.find(o=>o.path.join('.')==='parent.leaf.tip')
    assert.ok(repeatedSelected&&repeatedNormal.sourceSites)
    assert.ok(!inspectNumericDragRoster(repeatedNormal.sourceSites,repeated,entry,auth(repeated),repeatedResult.sourceOutputs!)
      .some(path=>path.join('.')==='parent.leaf.tip'))
    await assert.rejects(preparePattern(repeated,entry,auth(repeated),{numericDrag:{sites:repeatedNormal.sourceSites,selected:repeatedSelected}}),'invisible extra instantiation still conflicts with source edit')
    await page.evaluate(a=>window.patternTest.notifyAuthority(a),auth(stale))
    assert.equal((await page.evaluate(()=>window.patternTest.stats())).frames,0)
    assert.equal((await onPage(page,drag,{dx:4,dy:4})).status,'error')
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
    const skippedBaseline=await onPage(page,drag,{dx:4,dy:4})
    assert.equal(skippedBaseline.status,'error')
    if(skippedBaseline.status==='error')assert.match(skippedBaseline.diagnostic,/baseline/)
    assert.equal((await page.evaluate(()=>window.patternTest.stats())).frames,0)
    const discarded=normal.sourceSites.calls.find(call=>call.operation==='offset'&&text.slice(call.call.start,call.call.end)==='offset(base,19,20)')!
    for(const forged of [{...selected,path:['not-emitted']},{...selected,path:['parent','leaf','line','end']},{...selected,site:discarded.id}]){
      const forgedDrag=await preparePattern(snapshot,entry,auth(snapshot),{numericDrag:{sites:normal.sourceSites,selected:forged}})
      await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
      const forgedBaseline=await onPage(page,forgedDrag,forgedDrag.dragTarget!.original)
      assert.equal(forgedBaseline.status,'error','wrong, coordinate-identical, or invisible output cannot establish a drag session')
      if(forgedBaseline.status==='error')assert.match(forgedBaseline.diagnostic,/output path/)
      assert.equal((await page.evaluate(()=>window.patternTest.stats())).frames,0)
    }
    // Same SDK roles in the ordinary positional form, including a
    // decimal/signed literal; expression/variable forms remain refused.
    const positionalText=text.replace('offset({from:base,dx:-18,dy:2})','offset(base,-18.5,2.25)')
    const positional={...snapshot,revision:'positional',files:[{path:'entry.ts',text:positionalText}]}
    const positionalNormal=await preparePattern(positional,entry,auth(positional),{canvasPreview:true})
    await oracle.evaluate(a=>window.patternTest.reset(a,5000),auth(positional))
    const positionalResult=await onPage(oracle,positionalNormal,{})
    assert.equal(positionalResult.status,'success')
    if(positionalResult.status!=='success')throw Error('positional preview failed')
    const positionalSelected=positionalResult.sourceOutputs?.find(o=>o.path.join('.')==='parent.leaf.tip')
    assert.ok(positionalSelected&&positionalNormal.sourceSites)
    const positionalDrag=await preparePattern(positional,entry,auth(positional),{numericDrag:{sites:positionalNormal.sourceSites,selected:positionalSelected}})
    assert.deepEqual(positionalDrag.dragTarget?.original,{dx:-18.5,dy:2.25})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(positional))
    const positionalBaseline=await onPage(page,positionalDrag,{dx:-18.5,dy:2.25})
    assert.equal(positionalBaseline.status,'success')
    if(positionalBaseline.status!=='success')throw Error('positional baseline failed')
    assert.deepEqual(positionalBaseline.canvasGeometry,positionalResult.canvasGeometry)
    const positionalMove=await onPage(page,positionalDrag,{dx:-14.25,dy:-3.5})
    assert.equal(positionalMove.status,'success')
    if(positionalMove.status!=='success'||!positionalMove.trace)throw Error('positional drag failed')
    assert.deepEqual(counts(positionalMove.trace),{evaluated:4,reused:2})
    const tip=positionalMove.canvasGeometry?.find(g=>g.path.join('.')==='parent.leaf.tip')
    assert.deepEqual(tip?.kind==='point'?tip.point:undefined,{x:-14.25,y:-3.5})
    for(const variant of [positionalText.replace('offset(base,-18.5,2.25)','offset(base,-18.5+0.5,2+0.25)'),positionalText.replace('const tip=offset(base,-18.5,2.25)','const dx=-18.5;const tip=offset(base,dx,2+0.25)')]){
      const invalid={...snapshot,revision:'expression',files:[{path:'entry.ts',text:variant}]}
      const invalidNormal=await preparePattern(invalid,entry,auth(invalid),{canvasPreview:true})
      await oracle.evaluate(a=>window.patternTest.reset(a,5000),auth(invalid))
      const invalidResult=await onPage(oracle,invalidNormal,{})
      assert.equal(invalidResult.status,'success')
      if(invalidResult.status!=='success')throw Error('ordinary formula failed')
      const output=invalidResult.sourceOutputs?.find(o=>o.path.join('.')==='parent.leaf.tip')
      assert.ok(output&&invalidNormal.sourceSites)
      assert.ok(!inspectNumericDragRoster(invalidNormal.sourceSites,invalid,entry,auth(invalid),invalidResult.sourceOutputs!)
        .some(path=>path.join('.')==='parent.leaf.tip'))
      await assert.rejects(preparePattern(invalid,entry,auth(invalid),{numericDrag:{sites:invalidNormal.sourceSites,selected:output}}))
    }
}))

test('actual certified Canvas polar drag preserves consumed signed values and exact source occurrence',()=>withCertifiedDragWorker(async({text,snapshot,page,oracle,onPage})=>{
    const polarTemplate=text.replace('point,offset','point,polar,offset').replace('point(0,0)','point(10,-5)')
    for(const {call,edited,initial,motion,roles} of [
      {call:'polar(base,+30,-12)',edited:'polar(base,+90,6)',initial:{angle:30,distance:-12},motion:{angle:90,distance:6},roles:['angle','distance']},
      {call:'polar({distance:-12,\r\n from:base, angle:15 /* fold */ * 2})',edited:'polar({distance:-18,\r\n from:base, angle:15 /* fold */ * 2})',
        initial:{angle:30,distance:-12},motion:{angle:30,distance:-18},roles:['distance']},
      {call:'polar(base,-30,-6 * 2)',edited:'polar(base,90,-6 * 2)',initial:{angle:-30,distance:-12},motion:{angle:90,distance:-12},roles:['angle']},
      {call:'polar({from:base,angle:30+0,distance:0})',edited:'polar({from:base,angle:30+0,distance:7})',
        initial:{angle:30,distance:0},motion:{angle:30,distance:7},roles:['distance']},
    ]){
      const source=polarTemplate.replace('offset({from:base,dx:-18,dy:2})',call)
      const current={...snapshot,files:[{path:'entry.ts',text:source}]}
      const ordinary=await preparePattern(current,entry,auth(current),{canvasPreview:true})
      await page.evaluate(a=>window.patternTest.reset(a,5000),auth(current))
      const before=await onPage(page,ordinary,{})
      if(before.status!=='success')assert.fail(JSON.stringify(before))
      const output=before.sourceOutputs?.find(o=>o.path.join('.')==='parent.leaf.tip')
      const sites=ordinary.sourceSites,inspections=before.sourceInspections
      assert.ok(output&&sites&&inspections)
      assert.ok(inspectNumericDragRoster(sites,current,entry,auth(current),before.sourceOutputs!,inspections).some(path=>path.join('.')==='parent.leaf.tip'))
      if(roles.length===2){
        await assert.rejects(preparePattern(current,entry,auth(current),{numericDrag:{sites,selected:{...output,instance:'wrong'},inspections}}))
        await assert.rejects(preparePattern(current,entry,auth(current),{numericDrag:{sites,selected:output,inspections:[]}}))
      }
      const prepared=await preparePattern(current,entry,auth(current),{numericDrag:{sites,selected:output,inspections}})
      const target=prepared.polarDragTarget
      assert.ok(target&&prepared.reusable)
      assert.deepEqual(target.writable,roles)
      assert.deepEqual(target.original,initial)
      const from={x:10,y:-5}
      for(const role of target.writable)assert.equal(selectedPolarDragLiteral(sites,'entry.ts',source,target[role]!.range)?.literal.role,role)
      const cold=await onPage(page,prepared,initial)
      if(cold.status!=='success'||!cold.trace)assert.fail(JSON.stringify(cold))
      assert.deepEqual(cold.canvasGeometry,before.canvasGeometry)
      assert.deepEqual(cold.value,before.value)
      assert.deepEqual(cold.polarEvidence,{from,...initial})
      assert.deepEqual(counts(cold.trace),{evaluated:6,reused:0})
      const moved=await onPage(page,prepared,motion)
      if(moved.status!=='success'||!moved.trace)assert.fail(JSON.stringify(moved))
      assert.deepEqual(moved.polarEvidence,{from,...motion})
      assert.equal(moved.sourceOutputs,undefined)
      assert.equal(moved.sourceInspections,undefined)
      assert.deepEqual(counts(moved.trace),{evaluated:4,reused:2})
      const edits=planNumericDragEdits(target,source,motion)
      assert.ok(edits)
      assert.equal(planNumericDragEdits(target,source+' ',motion),undefined)
      const next=source.replace(call,edited)
      assert.equal([...edits].reverse().reduce((s,e)=>s.slice(0,e.range.start)+e.newText+s.slice(e.range.end),source),next)
      const proposal={...current,revision:'polar-next',files:[{path:'entry.ts',text:next}]}
      const fresh=await preparePattern(proposal,entry,auth(proposal),{canvasPreview:true})
      await oracle.evaluate(a=>window.patternTest.reset(a,5000),auth(proposal))
      const after=await onPage(oracle,fresh,{})
      if(after.status!=='success')assert.fail(JSON.stringify(after))
      assert.deepEqual(moved.canvasGeometry,after.canvasGeometry)
      assert.deepEqual(moved.value,after.value)
      assert.ok(fresh.sourceSites&&after.sourceOutputs&&after.sourceInspections)
      const verify=(rows:typeof after.sourceInspections)=>verifyNumericDragProposal(sites,fresh.sourceSites!,target,output,edits,next,motion,after.sourceOutputs!,rows)
      assert.ok(verify(after.sourceInspections))
      assert.ok(!verify(after.sourceInspections.filter(row=>row.role!=='from')))
      assert.ok(!verify(after.sourceInspections.map(row=>row.role==='distance'?{...row,value:{kind:'number',value:999}}:row)))
      assert.equal(planNumericDragEdits(target,source,{...motion,angle:Infinity}),undefined)
      assert.equal(planNumericDragEdits(target,source,{dx:1,dy:2}),undefined)
      const invalid=!target.angle?{...motion,angle:31}:!target.distance?{...motion,distance:12}:{angle:0,dy:4}
      assert.equal((await onPage(page,prepared,invalid)).status,'error')
      if(roles.length===2){
        assert.equal((await onPage(page,prepared,{...initial,distance:Infinity})).status,'error')
        const stale=inspections.map(row=>row.target.site===output.site&&row.role==='from'
          ?{...row,value:{kind:'point' as const,point:{x:11,y:-5}}}:row)
        const wrong=await preparePattern(current,entry,auth(current),{numericDrag:{sites,selected:output,inspections:stale}})
        assert.equal((await onPage(page,wrong,initial)).status,'error')
      }
    }
    for(const variant of ['fixed','alias','coincident','zero-fixed-radius'] as const){
      const source=polarTemplate.replace('offset({from:base,dx:-18,dy:2})',variant==='fixed'?'polar(base,30+0,6*2)':variant==='zero-fixed-radius'?'polar(base,30,0*2)':'polar(base,0,12)')
        .replace('return {tip,line:',variant==='alias'?'return {tip,other:tip,line:':'return {tip,other:point(22,-5),line:')
      const current={...snapshot,files:[{path:'entry.ts',text:source}]}
      const ordinary=await preparePattern(current,entry,auth(current),{canvasPreview:true})
      await page.evaluate(a=>window.patternTest.reset(a,5000),auth(current))
      const before=await onPage(page,ordinary,{})
      if(before.status!=='success')assert.fail(JSON.stringify(before))
      const output=before.sourceOutputs?.find(o=>o.path.join('.')==='parent.leaf.tip')
      const sites=ordinary.sourceSites,inspections=before.sourceInspections
      assert.ok(output&&sites&&inspections)
      const selected=variant==='coincident'?{...output,path:['parent','leaf','other']}:output
      const attempt=preparePattern(current,entry,auth(current),{numericDrag:{sites,selected,inspections}})
      if(variant==='fixed')await assert.rejects(attempt)
      else if(variant==='zero-fixed-radius'){
        assert.ok(!inspectNumericDragRoster(sites,current,entry,auth(current),before.sourceOutputs!,inspections).some(path=>path.join('.')==='parent.leaf.tip'),'a fixed zero radius cannot advertise an angular drag')
        const prepared=await attempt
        const cold=await onPage(page,prepared,{angle:30,distance:0})
        assert.equal(cold.status,'success')
        const moved=await onPage(page,prepared,{angle:31,distance:0})
        assert.equal(moved.status,'success')
        if(moved.status==='success')assert.deepEqual(moved.canvasGeometry,before.canvasGeometry,'literal Step remains available without inventing motion')
      }else assert.equal((await onPage(page,await attempt,{angle:0,distance:12})).status,'error',variant)
    }
}))

test('actual ordinary Worker reuses unchanged Panels containing explicit Groups',async()=>{
  const executable=[process.env.CHROME_BIN,'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/usr/bin/google-chrome',chromium.executablePath()].find(p=>p&&existsSync(p))
  if(!executable)throw new Error('Chromium required')
  const host=(await build({entryPoints:[join(root,'packages/pattern-runtime/test/browser-host.ts')],bundle:true,write:false,platform:'browser',format:'iife',target:'es2022'})).outputFiles[0]!.text
  const server=createServer((_req,res)=>{res.setHeader('Content-Type','text/html');res.end('<!doctype html><body></body>')})
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r))
  const addr=server.address();assert.ok(addr&&typeof addr!=='string')
  let browser:Awaited<ReturnType<typeof chromium.launch>>|undefined
  try{
    browser=await chromium.launch({executablePath:executable,headless:true,chromiumSandbox:true})
    const page=await browser.newPage()
    await page.goto('http://127.0.0.1:'+addr.port)
    await page.addScriptTag({content:host})
    const text=`
import {definePart,point,segment,bezier,group} from '@nuinuicad/sdk'
const Panel=definePart(({width}:{width:number})=>{
  const a=point(0,0),b=point(width,0)
  const edge=segment(a,b),curve=bezier(a,b,{startAngle:40,startLength:3,endAngle:-40,endLength:3})
  const outline=group([edge,curve,edge])
  return {edge,curve,outline}
})
export function view(input:{width:number}){
  return {left:Panel({width:input.width}),right:Panel({width:30})}
}`
    const nested=text.replace('const edge=segment(a,b),curve=bezier(a,b,{startAngle:40,startLength:3,endAngle:-40,endLength:3})\n  const outline=group([edge,curve,edge])\n  return {edge,curve,outline}', 'const cutting={outline:{edge:segment(a,b),curve:bezier(a,b,{startAngle:40,startLength:3,endAngle:-40,endLength:3})}}\n  const outline=group([cutting,cutting])\n  return {cutting,outline}')
    for(const [label,author] of [['array',text],['record',nested]] as const){
      const s=snapshot('group-trace-'+label,author),p=await prepared(s),a=auth(s)
      const full=await preparePattern(s,entry,a,{forceFresh:true})
      assert.equal(p.reusable,true)
      await page.evaluate(a=>window.patternTest.reset(a,5000),a)
      const run=(width:number)=>page.evaluate(({pattern,wasm,input})=>window.patternTest.run(pattern,wasm,input),{pattern:p,wasm:wasmBase64,input:{width}})
      const fresh=(width:number)=>page.evaluate(({pattern,wasm,input})=>window.patternTest.fresh(pattern,wasm,input),{pattern:full,wasm:wasmBase64,input:{width}})
      for(const [width,evaluated,reused] of [[20,2,0],[20,0,2],[25,1,1]] as const){
        const current=result(await run(width))
        assert.deepEqual(current.counts,{evaluated,reused})
        const complete=await fresh(width)
        if(complete.status!=='success')assert.fail(JSON.stringify(complete))
        assert.deepEqual(current.value,complete.value)
        type PanelResult={edge?:{length:number};cutting?:{outline:{edge:{length:number}}};outline:object}
        const value=current.value as {left:PanelResult;right:PanelResult}
        assert.equal((value.left.edge??value.left.cutting?.outline.edge)?.length,width)
        assert.equal((value.right.edge??value.right.cutting?.outline.edge)?.length,30)
        assert.deepEqual(value.left.outline,{})
        assert.deepEqual(value.right.outline,{})
      }
    }
  }finally{
    await browser?.close()
    await new Promise<void>(r=>server.close(()=>r()))
  }
})

test('actual Canvas Worker numeric drag with an explicit Group keeps the unchanged sibling reused',async()=>{
  const executable=[process.env.CHROME_BIN,'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/usr/bin/google-chrome',chromium.executablePath()].find(p=>p&&existsSync(p))
  if(!executable)throw new Error('Chromium required')
  const host=(await build({entryPoints:[join(root,'packages/pattern-runtime/test/browser-host.ts')],bundle:true,write:false,platform:'browser',format:'iife',target:'es2022'})).outputFiles[0]!.text
  const server=createServer((_req,res)=>{res.setHeader('Content-Type','text/html');res.end('<!doctype html><body></body>')})
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r))
  const addr=server.address();assert.ok(addr&&typeof addr!=='string')
  let browser:Awaited<ReturnType<typeof chromium.launch>>|undefined
  try{
    browser=await chromium.launch({executablePath:executable,headless:true,chromiumSandbox:true})
    const page=await browser.newPage(),oracle=await browser.newPage()
    for(const p of [page,oracle]){await p.goto('http://127.0.0.1:'+addr.port);await p.addScriptTag({content:host})}
    const template=`
import {canvas,definePart,point,offset,segment,group} from '@nuinuicad/sdk'
const Left=definePart(()=>{
  const base=point(10,-5),tip=offset({from:base,dx:3,dy:4}),edge=segment(base,tip)
  const outline=group([edge,tip])
  return {tip,edge,outline}
})
const Right=definePart(()=>{
  const base=point(50,0),tip=point(80,0),edge=segment(base,tip)
  const outline=group([edge,tip])
  return {tip,edge,outline}
})
const Root=definePart(()=>({left:Left({}),right:Right({})}))
export const view=canvas({draw:()=>Root({})})
`
    const both={initial:{dx:3,dy:4},motion:{dx:6,dy:8},axes:['dx','dy']}
    const horizontal={initial:{dx:3,dy:0},motion:{dx:-16,dy:0},axes:['dx']}
    const vertical={initial:{dx:0,dy:4},motion:{dx:0,dy:18},axes:['dy']}
    for(const {call,editedCall,initial,motion,axes,destination} of [
      {...both,call:'offset({from:base,dx:3,dy:4})',editedCall:'offset({from:base,dx:6,dy:8})',destination:{x:16,y:3}},
      {...both,call:'point(3,4)',editedCall:'point(6,8)',destination:{x:6,y:8}},
      {...horizontal,call:'point({y:2 * 7, x: /* seam */ 3})',editedCall:'point({y:2 * 7, x: /* seam */ -16})',destination:{x:-16,y:14}},
      {...vertical,call:'point(5 + 2, +4)',editedCall:'point(5 + 2, +18)',destination:{x:7,y:18}},
      {...horizontal,call:'offset(base,3, 9 - 2)',editedCall:'offset(base,-16, 9 - 2)',destination:{x:-6,y:2}},
      {...vertical,call:'offset({dy:4, from:base, dx:2 /* fold */ * 3})',editedCall:'offset({dy:18, from:base, dx:2 /* fold */ * 3})',destination:{x:16,y:13}},
    ]){
      const text=template.replace('offset({from:base,dx:3,dy:4})',call)
      const s=snapshot('canvas-group-drag',text),a=auth(s)
      const normal=await preparePattern(s,entry,a,{canvasPreview:true})
      const run=(p:typeof page,pattern:PreparedPattern,input:unknown)=>p.evaluate(({pattern,input,wasm})=>window.patternTest.run(pattern,wasm,input),{pattern,input,wasm:wasmBase64})
      await page.evaluate(a=>window.patternTest.reset(a,5000),a)
      const original=await run(page,normal,{})
      if(original.status!=='success')assert.fail(JSON.stringify(original))
      const selected=original.sourceOutputs?.find(o=>o.path.join('.')==='left.tip')
      assert.ok(selected&&normal.sourceSites)
      assert.ok(inspectNumericDragRoster(normal.sourceSites,s,entry,a,original.sourceOutputs!).some(path=>path.join('.')==='left.tip'))
      const drag=await preparePattern(s,entry,a,{numericDrag:{sites:normal.sourceSites,selected}})
      assert.ok(drag.dragTarget&&drag.reusable)
      await page.evaluate(a=>window.patternTest.reset(a,5000),a)
      assert.deepEqual(drag.dragTarget.original,initial)
      assert.deepEqual(drag.dragTarget.writable,axes)
      const cold=await run(page,drag,initial)
      if(cold.status!=='success'||!cold.trace)assert.fail(JSON.stringify(cold))
      assert.deepEqual(counts(cold.trace),{evaluated:3,reused:0})
      assert.deepEqual(cold.canvasGeometry,original.canvasGeometry)
      for(const values of [motion,initial]){
        const changed=await run(page,drag,values)
        if(changed.status!=='success'||!changed.trace)assert.fail(JSON.stringify(changed))
        assert.deepEqual(counts(changed.trace),{evaluated:2,reused:1})
        const tip=changed.canvasGeometry?.find(g=>g.path.join('.')==='left.tip')
        if(values===motion)assert.deepEqual(tip?.kind==='point'?tip.point:undefined,destination)
        // Reverting to the original coordinates must exactly match the
        // already independently evaluated ordinary baseline. Only the
        // actual changed source needs a new compile/fresh Worker run.
        const proposed=values===motion?snapshot('group-drag-oracle-'+values.dx,text.replace(call,editedCall)):s
        const authFresh=auth(proposed)
        const expectedPattern=values===motion?await preparePattern(proposed,entry,authFresh,{canvasPreview:true}):normal
        if(values===motion)await oracle.evaluate(a=>window.patternTest.reset(a,5000),authFresh)
        const expected:import('../src/contracts.ts').ExecutionResult=values===motion?await run(oracle,expectedPattern,{}):original
        if(expected.status!=='success')assert.fail(JSON.stringify(expected))
        assert.deepEqual(changed.value,expected.value)
        assert.deepEqual(changed.canvasGeometry,expected.canvasGeometry)
        assert.equal(changed.canvasGeometry?.filter(g=>g.kind!=='point').length,2)
        assert.ok(!changed.canvasGeometry?.some(g=>g.path.includes('outline')))
        const edits=planNumericDragEdits(drag.dragTarget,text,values)
        assert.ok(edits&&expectedPattern.sourceSites&&expected.sourceOutputs)
        const edited=[...edits].reverse().reduce((source,edit)=>source.slice(0,edit.range.start)+edit.newText+source.slice(edit.range.end),text)
        assert.equal(edited,proposed.files[0]!.text)
        assert.ok(verifyNumericDragProposal(normal.sourceSites,expectedPattern.sourceSites,drag.dragTarget,selected,edits,edited,values,expected.sourceOutputs))
      }
    }
  }finally{
    await browser?.close()
    await new Promise<void>(r=>server.close(()=>r()))
  }
})

test('actual certified Canvas Bezier handles bind indexed controls and preserve fixed operands',()=>withCertifiedDragWorker(async({text,snapshot,page,oracle,onPage})=>{
  const options=`startAngle:0,startLength:-5,endLength:0,endAngle:45 /* fixed */ * 2,
    intermediates:[{point:point(20,0),angle:0,incoming:2,outgoing:3},
      {outgoing:7,point:point(40,0),incoming:-4,angle:+0}]`.replaceAll('\n','\r\n')
  const source=text.replace('point,offset','point,bezier,offset').replace('offset({from:base,dx:-18,dy:2})',`bezier(base,point(60,0),{${options}})`)
    .replace('tip,line:segment(base,tip)','tip').replace('p:parent.leaf.tip','p:point(parent.leaf.tip.length,0)')
  const current={...snapshot,files:[{path:'entry.ts',text:source}]}
  const ordinary=await preparePattern(current,entry,auth(current),{canvasPreview:true})
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(current))
  const before=await onPage(page,ordinary,{})
  if(before.status!=='success')assert.fail(JSON.stringify(before))
  const {sourceOutputs:outputs,sourceInspections:inspections,canvasGeometry:geometry}=before
  const selected=outputs?.find(o=>o.path.join('.')==='parent.leaf.tip'),sites=ordinary.sourceSites
  assert.ok(sites&&selected&&inspections&&geometry&&outputs)
  const roster=inspectBezierDragRoster(sites,current,entry,auth(current),selected,inspections,outputs,geometry)
  assert.equal(roster.length,6)
  assert.deepEqual(inspectBezierDragRosters(sites,current,entry,auth(current),outputs,inspections,geometry),roster.map(t=>({path:t.outputPath,handle:t.handle})))
  for(const target of roster){
    assert.equal(selectedBezierDragLiteral(sites,'entry.ts',source,target.length!.range)?.handle,target.handle)
    if(target.angle){
      const step=selectedBezierDragLiteral(sites,'entry.ts',source,target.angle.range)
      assert.equal(step?.literal.sourceRole,target.angleRole)
      assert.equal(step?.handle,target.handle.endsWith('.outgoing')?target.handle.replace('.outgoing','.incoming'):target.handle)
    }
  }
  const numericDrag={sites,selected,inspections}
  await assert.rejects(preparePattern(current,entry,auth(current),{numericDrag:{...numericDrag,bezier:{outputs,geometry,handle:'intermediates[2].incoming'}}}))
  await assert.rejects(preparePattern(current,entry,auth(current),{numericDrag:{...numericDrag,bezier:{outputs:[...outputs,selected],geometry,handle:'startLength'}}}))
  const stale=inspections.map(row=>row.role==='endAngle'?{...row,value:{kind:'number' as const,value:91}}:row)
  const wrong=await preparePattern(current,entry,auth(current),{numericDrag:{...numericDrag,inspections:stale,bezier:{outputs,geometry,handle:'startLength'}}})
  assert.equal((await onPage(page,wrong,wrong.bezierDragTarget!.original)).status,'error')
  for(const [handle,initial,motion,edited,index,key,x,y] of [
    ['startLength',[0,-5],[0,5],source.replace('startLength:-5','startLength:5'),0,'control1',5,0],
    ['endLength',[90,0],[90,-6],source.replace('endLength:0','endLength:-6'),2,'control2',60,6],
    ['intermediates[1].incoming',[0,-4],[90,4],source.replace('incoming:-4,angle:+0','incoming:4,angle:+90'),1,'control2',40,-4],
    ['intermediates[0].outgoing',[0,3],[90,0],source.replace('angle:0,incoming:2,outgoing:3','angle:90,incoming:2,outgoing:0'),1,'control1',20,0],
  ] as const){
    const prepared=await preparePattern(current,entry,auth(current),{numericDrag:{...numericDrag,bezier:{outputs,geometry,handle}}})
    const target=prepared.bezierDragTarget
    assert.ok(target)
    assert.deepEqual(target,roster.find(t=>t.handle===handle))
    assert.deepEqual(target.original,{angle:initial[0],length:initial[1]})
    assert.deepEqual(target.writable,handle==='endLength'?['length']:['angle','length'])
    assert.equal(target.length?.sourceRole,handle)
    assert.equal(target.segmentIndex,index)
    assert.equal(target.controlKey,key)
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(current))
    const cold=await onPage(page,prepared,target.original)
    if(cold.status!=='success')assert.fail(JSON.stringify(cold))
    assert.deepEqual(cold.canvasGeometry,geometry)
    const values={angle:motion[0],length:motion[1]}
    const moved=await onPage(page,prepared,values)
    if(moved.status!=='success'||!moved.canvasGeometry||!moved.trace)assert.fail(JSON.stringify(moved))
    assert.deepEqual(moved.bezierEvidence,{...values,anchor:target.anchor})
    assert.deepEqual(counts(moved.trace),{evaluated:4,reused:2})
    const curve=moved.canvasGeometry.find(g=>g.kind==='bezier')
    assert.ok(curve?.kind==='bezier')
    const control=curve.segments[index]![key]
    assert.ok(Math.abs(control.x-x)<1e-9&&Math.abs(control.y-y)<1e-9)
    if(handle==='intermediates[1].incoming')assert.equal(curve.segments[2]!.control1.y,7)
    if(handle==='intermediates[0].outgoing')assert.equal(curve.segments[0]!.control2.y,-2)
    const edits=planNumericDragEdits(target,source,values)
    assert.ok(edits)
    assert.equal([...edits].reverse().reduce((s,e)=>s.slice(0,e.range.start)+e.newText+s.slice(e.range.end),source),edited)
    assert.equal(planNumericDragEdits(target,source+' ',values),undefined)
    assert.equal(planNumericDragEdits(target,source,{...values,length:Infinity}),undefined)
    const proposal={...current,revision:'next',files:[{path:'entry.ts',text:edited}]}
    const fresh=await preparePattern(proposal,entry,auth(proposal),{canvasPreview:true})
    await oracle.evaluate(a=>window.patternTest.reset(a,5000),auth(proposal))
    const after=await onPage(oracle,fresh,{})
    if(after.status!=='success')assert.fail(JSON.stringify(after))
    assert.deepEqual(moved.value,after.value)
    assert.deepEqual(moved.canvasGeometry,after.canvasGeometry)
    assert.ok(fresh.sourceSites&&after.sourceOutputs&&after.sourceInspections&&after.canvasGeometry)
    const verify=(rows:typeof after.sourceInspections,motion=moved.canvasGeometry!)=>verifyNumericDragProposal(sites,fresh.sourceSites!,target,selected,edits,edited,values,after.sourceOutputs!,rows,{geometry:after.canvasGeometry!,motion})
    assert.ok(verify(after.sourceInspections))
    assert.ok(!verify(after.sourceInspections,geometry))
    assert.ok(!verify(after.sourceInspections.map(row=>row.role==='endAngle'?{...row,value:{kind:'number',value:91}}:row)))
    const bad=handle==='endLength'?{angle:91,length:0}:{angle:0,distance:5}
    assert.equal((await onPage(page,prepared,bad)).status,'error')
  }

  // Two coincident cubic results cannot substitute for one another, even
  // with a forged output ledger. Only the start angle admits literal Step.
  const call='bezier({start:base,end:point(60,0),startLength:2*3,startAngle:-0,endAngle:0+0,endLength:2+3})'
  const namedText=source.replace(`bezier(base,point(60,0),{${options}})`,call).replace('return {tip}',`return {tip,other:${call}}`)
  const named={...current,revision:'named',files:[{path:'entry.ts',text:namedText}]}
  const preview=await preparePattern(named,entry,auth(named),{canvasPreview:true})
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(named))
  const result=await onPage(page,preview,{})
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  const tip=result.sourceOutputs?.find(o=>o.path.at(-1)==='tip')
  const other=result.sourceOutputs?.find(o=>o.path.at(-1)==='other')
  assert.ok(tip&&other&&preview.sourceSites&&result.sourceInspections&&result.canvasGeometry&&result.sourceOutputs)
  const only=inspectBezierDragRoster(preview.sourceSites,named,entry,auth(named),tip,result.sourceInspections,result.sourceOutputs,result.canvasGeometry)
  assert.deepEqual(only.map(target=>[target.handle,target.writable]),[['startLength',['angle']]])
  assert.deepEqual(inspectBezierDragRosters(preview.sourceSites,named,entry,auth(named),result.sourceOutputs,result.sourceInspections,result.canvasGeometry),[])
  assert.equal(selectedBezierDragLiteral(preview.sourceSites,'entry.ts',namedText,only[0]!.angle!.range)?.literal.role,'angle')
  for(const path of [tip.path,other.path]){
    const selected={...tip,path}
    const step=await preparePattern(named,entry,auth(named),{numericDrag:{sites:preview.sourceSites,selected,inspections:result.sourceInspections,
      bezier:{handle:'startLength',geometry:result.canvasGeometry,outputs:[selected]}}})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(named))
    const baseline=await onPage(page,step,{angle:-0,length:6})
    if(path===other.path){assert.equal(baseline.status,'error');continue}
    assert.equal(baseline.status,'success')
    assert.equal((await onPage(page,step,{angle:1,length:6})).status,'success')
    assert.equal((await onPage(page,step,{angle:1,length:7})).status,'error')
  }
}))

test('actual certified Canvas station drag retains hidden ordered paths, fixed operands and exact visits',()=>withCertifiedDragWorker(async({text,snapshot,page,oracle,onPage})=>{
  const template=text.replace('point,offset','point,onLine,between,split,polyline,arc,bezier,reverse,join,offsetLine,extract,offset')
  for(const [kind,call,expectedFrom,expectedMode] of [
    ['segment',"onLine(segment(base,point(50,0)),+12,'end')",'end','distance'],
    ['arc',"onLine(arc(base,50,0,90),{distance:-12})",'start','distance'],
    ['bezier',"onLine({path:bezier(base,point(50,0),{startAngle:30,startLength:10,endAngle:10,endLength:10}),ratio:0.25,from:'end'})",'end','ratio'],
    ['polyline',"onLine(reverse(polyline([base,point(10,0),point(20,10),point(30,0),point(40,0)])),{ratio:0.25,from:'end'})",'end','ratio'],
    ['joinedPath',"onLine(join([segment(base,point(10,0)),arc(base,10,0,90)]),{distance:12})",'start','distance'],
    ['offsetLine',"onLine(offsetLine([segment(base,point(50,0))],3),{ratio:0.25})",'start','ratio'],
    ['joinedPath',"onLine(extract(offsetLine([arc(point(0,0),10,350,400,'counterclockwise')],3),'end','start'),{ratio:0.25})",'start','ratio'],
    ['joinedPath',"onLine(extract(offsetLine([arc(point(0,0),10,10,-40,'clockwise')],3),'end','start'),{ratio:0.25})",'start','ratio'],
    ['segment',"between(hidden.end,hidden.start,{ratio:0.25})",'start','ratio'],
    ['segment',"onLine(split(hidden,point(20,0)).far,{distance:12,from:'end'})",'end','distance'],
    ['segment',"between(base,point(50,0),{ratio:0.25})",'start','ratio'],
    ['segment',"between({start:base,end:point(50,0),distance:12})",'start','distance'],
  ] as const){
    const source=template.replace('offset({from:base,dx:-18,dy:2})',call)
      .replace('const tip=',call.includes('hidden')?'const hidden=segment(base,point(50,0))\n  const tip=':'const tip=')
    const current={...snapshot,files:[{path:'entry.ts',text:source}]}
    const ordinary=await preparePattern(current,entry,auth(current),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(current))
    const before=await onPage(page,ordinary,{})
    if(before.status!=='success')assert.fail(call+': '+JSON.stringify(before))
    const selected=before.sourceOutputs?.find(o=>o.path.join('.')==='parent.leaf.tip')
    const sites=ordinary.sourceSites,inspections=before.sourceInspections
    assert.ok(selected&&sites&&inspections)
    const eligible=(rows:typeof inspections)=>inspectNumericDragRoster(sites,current,entry,auth(current),before.sourceOutputs!,rows)
      .some(path=>path.join('.')==='parent.leaf.tip')
    assert.ok(eligible(inspections),call)
    assert.ok(!eligible(inspections.filter(r=>r.target.site!==selected.site||r.role!=='result')))
    assert.ok(!eligible([...inspections,...inspections.filter(r=>r.target.site===selected.site)]))
    const prepared=await preparePattern(current,entry,auth(current),{numericDrag:{sites,selected,inspections}})
    const target=prepared.stationDragTarget
    assert.ok(target&&prepared.reusable)
    assert.equal(target.geometry.kind,kind)
    assert.equal(target.from,expectedFrom,call)
    assert.equal(target.mode,expectedMode,call)
    const cold=await onPage(page,prepared,target.original)
    if(cold.status!=='success'||!cold.trace)assert.fail(call+': '+JSON.stringify(cold))
    assert.deepEqual(cold.canvasGeometry,before.canvasGeometry)
    assert.deepEqual(counts(cold.trace),{evaluated:6,reused:0})
    const motion={station:target.mode==='ratio'?0.625:17}
    const moved=await onPage(page,prepared,motion)
    if(moved.status!=='success'||!moved.trace)assert.fail(call+': '+JSON.stringify(moved))
    assert.deepEqual(counts(moved.trace),{evaluated:4,reused:2})
    assert.equal(moved.sourceInspections,undefined)
    const edits=planNumericDragEdits(target,source,motion)
    assert.ok(edits&&edits.length===1)
    const next=source.replace(call,call.replace(/[-+]?12|0\.25/u,(call.includes('+')?'+':'')+motion.station))
    const edit=edits[0]!
    assert.equal(source.slice(0,edit.range.start)+edit.newText+source.slice(edit.range.end),next)
    const proposal={...current,revision:'station-next',files:[{path:'entry.ts',text:next}]}
    const fresh=await preparePattern(proposal,entry,auth(proposal),{canvasPreview:true})
    await oracle.evaluate(a=>window.patternTest.reset(a,5000),auth(proposal))
    const after=await onPage(oracle,fresh,{})
    if(after.status!=='success')assert.fail(call+': '+JSON.stringify(after))
    assert.deepEqual(moved.canvasGeometry,after.canvasGeometry)
    assert.deepEqual(moved.value,after.value)
    assert.ok(fresh.sourceSites&&after.sourceOutputs&&after.sourceInspections)
    const verify=(rows:typeof inspections)=>verifyNumericDragProposal(sites,fresh.sourceSites!,target,selected,edits,next,motion,after.sourceOutputs!,rows)
    assert.ok(verify(after.sourceInspections))
    assert.ok(!verify(after.sourceInspections.filter(r=>r.role!==target.mode)))
    assert.ok(!verify(after.sourceInspections.map(row=>row.role==='from'?{...row,value:{kind:'choice',value:target.from==='end'?'start':'end'}}:
      row.role==='start'&&row.value.kind==='point'?{...row,value:{kind:'point',point:{...row.value.point,x:999}}}:row)))
    if(kind==='polyline'){
      await assert.rejects(preparePattern(current,entry,auth(current),{numericDrag:{sites,selected:{...selected,instance:'stale'},inspections}}))
      assert.ok(!eligible(inspections.map(row=>row.onLineSource?{...row,onLineSource:{...row.onLineSource,instance:'stale'}}:row)))
      // Mirror only the interior knot. Endpoints, tangents and total length stay equal.
      const mirror=(rows:typeof inspections)=>rows.map(row=>{
        if(row.onLinePath?.kind!=='polyline')return row
        const onLinePath=structuredClone(row.onLinePath)
        for(const segment of onLinePath.segments)for(const p of [segment.start,segment.end])if(p.y===10)Object.assign(p,{y:-10})
        return {...row,onLinePath}
      })
      assert.ok(!verify(mirror(after.sourceInspections)))
      const forged=await preparePattern(current,entry,auth(current),{numericDrag:{sites,selected,inspections:mirror(inspections)}})
      assert.equal((await onPage(page,forged,target.original)).status,'error')
    }
  }
}))

test('actual station receipt sharing keeps 1000 direct points and one complex shared operand',()=>withCertifiedDragWorker(async({snapshot,page,onPage})=>{
  const n=1000,vertices=Array.from({length:129},(_,i)=>'point('+i+','+(i%2===0?0:2)+')')
  const declarations=Array.from({length:n},(_,i)=>'const p'+i+'=onLine(path,{ratio:'+String((i+1)/(n+1))+'})')
  const names=Array.from({length:n},(_,i)=>'p'+i)
  const text="import {canvas,definePart,point,polyline,onLine} from '@nuinuicad/sdk'\nconst Root=definePart(()=>{\nconst path=polyline(["+vertices.join(',')+"])\n"+declarations.join('\n')+"\nreturn {path,"+names.join(',')+"}\n})\nexport const view=canvas({draw:()=>Root({})})"
  const current={...snapshot,files:[{path:'entry.ts',text}]}
  const a=auth(current)
  const ordinary=await preparePattern(current,entry,a,{canvasPreview:true})
  await page.evaluate(a=>window.patternTest.reset(a,5000),a)
  const before=await onPage(page,ordinary,{})
  assert.equal(before.status,'success',JSON.stringify(before).slice(0,900))
  if(before.status!=='success')return
  const rows=before.sourceInspections??[]
  const receipts=rows.filter(r=>r.onLinePath)
  const distinct=new Set(receipts.map(r=>r.onLinePath))
  assert.equal(receipts.length,n,'all 1000 station receipts retained')
  assert.equal(distinct.size,1,'exact same consumed ordered path receipt shared')
  const roster=inspectNumericDragRoster(ordinary.sourceSites!,current,entry,a,before.sourceOutputs!,rows)
  assert.equal(roster.filter(p=>p[0]?.startsWith('p')).length,n)
}))

test('actual bounded distinct station receipts preserve ordinary source inspection',()=>withCertifiedDragWorker(async({snapshot,page,onPage})=>{
  const n=300,vertices=Array.from({length:129},(_,i)=>'point('+i+','+(i%2===0?0:2)+')')
  const declarations=Array.from({length:n},(_,i)=>'const path'+i+'=reverse(path); const p'+i+'=onLine(path'+i+',{ratio:0.5})')
  const names=Array.from({length:n},(_,i)=>'p'+i)
  const text="import {canvas,definePart,point,polyline,reverse,onLine} from '@nuinuicad/sdk'\nconst Root=definePart(()=>{\nconst path=polyline(["+vertices.join(',')+"])\n"+declarations.join('\n')+"\nreturn {"+names.join(',')+"}\n})\nexport const view=canvas({draw:()=>Root({})})"
  const current={...snapshot,files:[{path:'entry.ts',text}]}
  const a=auth(current),ordinary=await preparePattern(current,entry,a,{canvasPreview:true})
  await page.evaluate(a=>window.patternTest.reset(a,5000),a)
  const before=await onPage(page,ordinary,{})
  assert.equal(before.status,'success',JSON.stringify(before).slice(0,900))
  if(before.status!=='success')return
  const rows=before.sourceInspections??[],sites=new Set(ordinary.sourceSites!.calls.filter(c=>c.operation==='onLine').map(c=>c.id))
  assert.equal(rows.filter(r=>sites.has(r.target.site)&&r.role==='result').length,n,'ordinary source inspections remain complete even if optional path data cannot fit')
  assert.equal(before.sourceOutputs?.length,n)
  const receipts=rows.filter(r=>r.onLinePath)
  assert.ok(receipts.length>0&&receipts.length<n,'some station evidence omitted at independent budget')
  const roster=inspectNumericDragRoster(ordinary.sourceSites!,current,entry,a,before.sourceOutputs!,rows)
  assert.equal(roster.length,receipts.length)
}))

test('curveSide Step changes only the signed distance on the same native cubic',()=>withCertifiedDragWorker(async({snapshot,page,oracle,onPage})=>{
  const template=`import {canvas,definePart,point,bezier,tangentOffset} from '@nuinuicad/sdk'
const Drawing=definePart((_:object)=>{
  const line=bezier(point(0,0),point(10,0),{startAngle:90,startLength:10,endAngle:270,endLength:10})
  const base=point(5,7.5)
  const tip=tangentOffset({line,base,distance:/*keep*/DIST,curveSide:'SIDE'})
  return {tip}
})
export const view=canvas({draw:()=>Drawing({})})`
  for(const [raw,side,next] of [['+15','convex','+16'],['-15','concave','-14'],['-1','concave','-0'],['-0','convex','-1'],['0','concave','1'],['3*5','convex',null]] as const){
    const source=template.replace('DIST',raw).replace('SIDE',side)
    const current={...snapshot,files:[{path:'entry.ts',text:source}]}
    const ordinary=await preparePattern(current,entry,auth(current),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(current))
    const before=await onPage(page,ordinary,{})
    if(before.status!=='success')assert.fail(JSON.stringify(before))
    const selected=before.sourceOutputs?.find(o=>o.path.join('.')==='tip')
    const sites=ordinary.sourceSites,inspections=before.sourceInspections
    assert.ok(selected&&sites&&inspections)
    const checkPoint=(result:typeof before,distance:number)=>{
      const tip=result.canvasGeometry?.find(g=>g.path.join('.')==='tip')
      assert.ok(tip?.kind==='point'&&Math.abs(tip.point.x-5)<1e-10&&Math.abs(tip.point.y-(7.5+(side==='convex'?distance:-distance)))<1e-10)
    }
    checkPoint(before,next?Number(raw):15)
    assert.ok(!inspections.some(row=>row.tangentMotion))
    assert.ok(!inspectNumericDragRoster(sites,current,entry,auth(current),before.sourceOutputs!,inspections).length)
    const request={sites,selected,inspections}
    await assert.rejects(preparePattern(current,entry,auth(current),{numericDrag:request}),/not certified/)
    const prepare=(rows=inspections)=>preparePattern(current,entry,auth(current),{numericDrag:{...request,inspections:rows,curveSideStep:true}})
    const start=source.indexOf('/*keep*/')+8,end=start+raw.length
    const select=(a:number,b=a)=>selectedCurveSideStepLiteral(sites,'entry.ts',source,{start:a,end:b})
    assert.equal(select(source.indexOf(side))?.literal.value,side)
    assert.equal(select(end+1),undefined)
    if(!next){
      assert.equal(select(start),undefined)
      await assert.rejects(prepare(),/not certified/)
      continue
    }
    const prepared=await prepare(),target=prepared.curveSideStepTarget
    assert.ok(target&&'distance' in target&&!prepared.tangentDragTarget)
    assert.deepEqual(target.original,{distance:Number(raw)})
    assert.deepEqual(target.writable,['distance'])
    assert.equal(target.curveSide,side)
    assert.equal(target.distance.sourceRole,'distance')
    for(const hit of [select(start),select(end),select(start,end),select(end-1)])assert.deepEqual(hit,{site:selected.site,literal:target.distance})
    assert.equal(selectedTangentDragLiteral(sites,'entry.ts',source,{start,end}),undefined)
    assert.equal(planNumericDragEdits(target,source,{angle:0,distance:1}),undefined)
    assert.deepEqual(planNumericDragEdits(target,source,target.original),[])
    const cold=await onPage(page,prepared,target.original)
    assert.ok(cold.status==='success',JSON.stringify({raw,side,cold}))
    assert.deepEqual(cold.canvasGeometry,before.canvasGeometry)
    const values={distance:Number(next)},motion=await onPage(page,prepared,values)
    if(motion.status!=='success')assert.fail(JSON.stringify(motion))
    checkPoint(motion,values.distance)
    const edits=planNumericDragEdits(target,source,values)
    assert.deepEqual(edits,[{file:'entry.ts',range:{start,end},oldText:raw,newText:next}])
    const text=source.slice(0,start)+next+source.slice(end)
    const proposal={...current,revision:'next',files:[{path:'entry.ts',text}]}
    const fresh=await preparePattern(proposal,entry,auth(proposal),{canvasPreview:true})
    await oracle.evaluate(a=>window.patternTest.reset(a,5000),auth(proposal))
    const after=await onPage(oracle,fresh,{})
    assert.ok(after.status==='success'&&after.sourceInspections)
    assert.deepEqual(motion.canvasGeometry,after.canvasGeometry)
    const verify=(rows:typeof inspections)=>verifyNumericDragProposal(sites,fresh.sourceSites!,target,selected,edits,text,values,after.sourceOutputs!,rows)
    const rows=after.sourceInspections
    assert.ok(verify(rows))
    assert.ok(!verify(rows.map(r=>r.role==='curveSide'?{...r,value:{kind:'choice',value:side==='convex'?'concave':'convex'}}:r)))
    assert.ok(!verify(rows.map(r=>r.curveSideInputs?{...r,curveSideInputs:{...r.curveSideInputs,base:r.curveSideInputs.line}}:r)))
    if(raw==='+15'){
      await assert.rejects(prepare(inspections.filter(r=>!r.curveSideInputs)),/not certified/)
      const changeControl=(input:typeof inspections)=>input.map(row=>{
        if(row.curveSideInputs?.geometry.kind!=='bezier')return row
        const geometry=structuredClone(row.curveSideInputs.geometry)
        Object.assign(geometry.segments[0]!.control1,{y:9})
        return {...row,curveSideInputs:{...row.curveSideInputs,geometry}}
      })
      assert.ok(!verify(changeControl(rows)))
      const forged=await prepare(changeControl(inspections))
      assert.equal((await onPage(page,forged,target.original)).status,'error')
    }
  }
}))

test('actual tangentOffset drag proves the native tangent, fixed operands and literal Step across overloads',()=>withCertifiedDragWorker(async({text,snapshot,page,oracle,onPage})=>{
  const template=text.replace('point,offset','point,tangentOffset,split,reverse,offset').replace('const tip=offset({from:base,dx:-18,dy:2})',
    'const line=segment(base,point(0,50))\n  const tip=CALL').replace('return {tip,line:segment(base,tip)}','return {tip}')
  for(const [args,nextArgs,writable,tangent] of [
    ['line,line.end,-12,+30','line,line.end,17,+45',['angle','distance'],90],
    ['pair.near,pair.near.end,-12,+30','pair.near,pair.near.end,17,+45',['angle','distance'],90],
    ['line,base,-12,+30','line,base,17,+45',['angle','distance'],90],
    ['reverse(line),base,-12','reverse(line),base,17',['distance'],-90],
    ['line,base,{distance:-12,angle:2*15}','line,base,{distance:17,angle:2*15}',['distance'],90],
    ['{line,base,distance:-6*2,angle:+30}','{line,base,distance:-6*2,angle:+45}',['angle'],90],
    ['line,base,-1*0,+30','line,base,-1*0,+45',['angle'],90],
  ] as const){
    const source=template.replace('CALL','tangentOffset('+args+')')
      .replace('const tip=',args.includes('pair')?'const pair=split(line,point(0,20))\n  const tip=':'const tip=')
    const current={...snapshot,files:[{path:'entry.ts',text:source}]}
    const ordinary=await preparePattern(current,entry,auth(current),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(current))
    const before=await onPage(page,ordinary,{})
    if(before.status!=='success')assert.fail(args+JSON.stringify(before))
    const selected=before.sourceOutputs?.find(o=>o.path.join('.')==='parent.leaf.tip')
    const sites=ordinary.sourceSites,inspections=before.sourceInspections
    assert.ok(selected&&sites&&inspections)
    const eligible=(rows:typeof inspections)=>inspectNumericDragRoster(sites,current,entry,auth(current),before.sourceOutputs!,rows).some(path=>path.join('.')==='parent.leaf.tip')
    assert.equal(eligible(inspections),!args.includes('-1*0'),args)
    assert.ok(!eligible(inspections.filter(row=>!row.tangentMotion)))
    assert.ok(!eligible(inspections.map(row=>row.tangentMotion?{...row,tangentMotion:{...row.tangentMotion,base:row.tangentMotion.line}}:row)))
    const prepared=await preparePattern(current,entry,auth(current),{numericDrag:{sites,selected,inspections}})
    const target=prepared.tangentDragTarget
    assert.ok(target)
    assert.deepEqual(target.writable,writable)
    assert.equal(target.original.distance,args.includes('-1*0')?-0:-12)
    assert.equal(target.original.angle,args.endsWith(',-12')?0:30)
    assert.ok(Math.abs(target.tangentAngleDeg-tangent)%360===0)
    for(const role of writable)assert.deepEqual(selectedTangentDragLiteral(sites,'entry.ts',source,target[role]!.range),{site:selected.site,literal:target[role]})
    const cold=await onPage(page,prepared,target.original)
    if(cold.status!=='success')assert.fail(JSON.stringify(cold))
    assert.deepEqual(cold.canvasGeometry,before.canvasGeometry)
    const motion={angle:target.angle?45:target.original.angle,distance:target.distance?17:target.original.distance}
    const moved=await onPage(page,prepared,motion)
    if(moved.status!=='success'||!moved.trace)assert.fail(JSON.stringify(moved))
    assert.deepEqual(counts(moved.trace),{evaluated:4,reused:2})
    const edits=planNumericDragEdits(target,source,motion)
    assert.ok(edits)
    const next=source.replace(args,nextArgs)
    assert.equal(edits.reduceRight((s,e)=>s.slice(0,e.range.start)+e.newText+s.slice(e.range.end),source),next)
    const proposal={...current,revision:'next',files:[{path:'entry.ts',text:next}]}
    const fresh=await preparePattern(proposal,entry,auth(proposal),{canvasPreview:true})
    await oracle.evaluate(a=>window.patternTest.reset(a,5000),auth(proposal))
    const after=await onPage(oracle,fresh,{})
    assert.ok(after.status==='success'&&after.sourceInspections)
    assert.deepEqual(moved.canvasGeometry,after.canvasGeometry)
    const verify=(rows:typeof inspections)=>verifyNumericDragProposal(sites,fresh.sourceSites!,target,selected,edits,next,motion,after.sourceOutputs!,rows)
    assert.ok(verify(after.sourceInspections))
    assert.ok(!verify(after.sourceInspections.map(r=>r.tangentMotion?{...r,tangentMotion:{...r.tangentMotion,tangentAngleDeg:0}}:r)))
    if(!target.distance)assert.equal((await onPage(page,prepared,{...motion,distance:0})).status,'error')
    if(!target.angle){
      const forged=inspections.map(row=>row.tangentMotion?{...row,tangentMotion:{...row.tangentMotion,tangentAngleDeg:0}}:row)
      const changed=await preparePattern(current,entry,auth(current),{numericDrag:{sites,selected,inspections:forged}})
      assert.equal((await onPage(page,changed,target.original)).status,'error')
    }
  }
}))

test('actual tangent receipt overflow preserves ordinary inspection and independent station evidence',()=>withCertifiedDragWorker(async({snapshot,page,onPage})=>{
  const count=300,vertices=Array.from({length:128},(_,i)=>'point('+(i+1)+','+(i%2===0?2:0)+')')
  const declarations=Array.from({length:count},(_,i)=>'const p'+i+'=tangentOffset(reverse(path),base,-3,20)')
  const names=Array.from({length:count},(_,i)=>'p'+i)
  const text=`import {canvas,definePart,point,polyline,reverse,onLine,tangentOffset} from '@nuinuicad/sdk'
const Root=definePart(()=>{
  const base=point(0,0),path=polyline([base,${vertices.join(',')}])
  ${declarations.join('\n')}
  const station=onLine(path,{ratio:0.5})
  return {station,${names.join(',')}}
})
export const view=canvas({draw:()=>Root({})})`
  const current={...snapshot,files:[{path:'entry.ts',text}]},a=auth(current)
  const ordinary=await preparePattern(current,entry,a,{canvasPreview:true})
  await page.evaluate(a=>window.patternTest.reset(a,5000),a)
  const before=await onPage(page,ordinary,{})
  if(before.status!=='success')assert.fail(JSON.stringify(before).slice(0,900))
  const rows=before.sourceInspections??[],receipts=rows.filter(r=>r.tangentMotion)
  assert.equal(rows.filter(r=>r.role==='angle').length,count)
  assert.ok(receipts.length>0&&receipts.length<count)
  assert.equal(rows.filter(r=>r.onLinePath).length,1)
  assert.equal(inspectNumericDragRoster(ordinary.sourceSites!,current,entry,a,before.sourceOutputs!,rows).length,receipts.length+1)
}))

test('named Layer and nested transparent Style preserve certified numeric targets',async()=>{
  const text=`import {canvas,definePart,point,segment,style,layer,inLayer} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
 const box={notches:{tip:point(12,10)},outline:{edge:segment(point(0,0),point(10,0))}}
 const cutLayer=layer("cut")
 return {box:inLayer(style(box,{color:'#cc3311',widthPx:3}),cutLayer),layers:{cut:cutLayer}}
})
export const view=canvas({draw:()=>Drawing({})})`
  const sources=new Map([['entry.ts',text]])
  const proof=proveReusableCanvasParts(sources,entry)
  assert.ok(proof)
  const s={...snapshot(),files:[{path:'entry.ts',text}]}
  const normal=await preparePattern(s,entry,auth(s),{canvasPreview:true})
  assert.ok(normal.sourceSites)
  assert.ok(normal.sourceSites.calls.find(c=>c.operation==='inLayer')?.presentation)
  assert.ok(normal.sourceSites.calls.find(c=>c.operation==='style')?.presentation)
  assert.ok(normal.sourceSites.calls.find(c=>c.operation==='layer')?.layerDeclaration)
  const targets=certifiedDragTargets(normal.sourceSites,sources,proof)
  assert.ok(targets.some(t=>t.operation==='point'&&t.original.dx===12&&t.original.dy===10))
  assert.equal(proof.uniqueGeometryPaths.size,4,'Layer declaration and application are not geometry')
})
