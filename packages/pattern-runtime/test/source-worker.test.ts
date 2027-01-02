import {endpointPolylineMatches} from '../src/demand-polyline-endpoint.ts'
import {privateBetweenEvidence} from '../src/between-motion-evidence.ts'
import {privatePolarEvidence} from '../src/polar-motion-evidence.ts'
import {validCanvasGeometry} from '../src/canvas-geometry.ts'
import {validDemand,sameDemandPathInspection} from '../src/demand-receipt.ts'
import {observedSourceOutputs,observedCenterPaths} from '../src/demand-source-observation.ts'
import { checkReturnedParts } from './returned-parts.ts'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {demandPathDataDigest,createPolylineContourWitness,type PolylineContourTransform,type SourceOutput, type DemandReceipt } from '@nuinuicad/sdk/development'
import { createServer } from 'node:http'
import { Worker } from 'node:worker_threads'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { chromium } from 'playwright'
import test from 'node:test'
import { inspectNumericDragRoster,inspectReturnGeometry,proposeReturnGeometry,inspectPatternIdentity, inspectCanvasEntries, preparePattern, prepareSelectiveMotion, prepareSelectiveMotionFinal, consumePrivatePolarFinalPreparation, consumePrivateBetweenFinalPreparation, consumePrivateWrappedFinalPreparation, selectiveCartesianRoster, selectiveCartesianTarget, selectivePolarRoster, selectivePolarTarget, selectiveBetweenTarget, selectiveBetweenRoster, inspectReferencePick, prepareReferencePick, prepareReferencePickResolver, verifySelectiveReferenceProposal, verifyPrivateReferenceTransportProposal, referencePickExpressions, referencePickExpressionRoster, referenceCopyExpressions, referenceCopyCandidates, planSourceEdit, verifyReferenceProposal, inspectFreshReferenceDraft, inspectExistingReferenceDraft, inspectPrivateReferenceDraftRemoval, preparePrivateDraftReference, freshReferenceExpressions, freshReferenceExpressionRoster, planFreshReference, verifyFreshReferenceProposal, verifyExistingReferenceProposal } from '../src/compiler.ts'
import { inspectSourceEvaluation, validInspectionSites, validBindingInspectionSites } from '../src/source-inspection.ts'
import { matchingScalarLedgers, matchingSpreadAngles, completeScalarRosters } from '../src/scalar-invocation.ts'
import type { CanvasGeometry, CanvasJoinedPrimitive, SourceInspection, SourceUse } from '@nuinuicad/sdk/development'
import type { PatternSnapshot } from '../src/compiler.ts'
import { createCanvasNavigation } from '../src/canvas-navigation.ts'
import {matchesReturnedFiniteNamed} from '../src/returned-parts.ts'
import { PatternSession } from '../src/session.ts'
import type { Entry, ExecutionAuthority, PreparedPattern, PrivateDraftScope } from '../src/contracts.ts'

const root=fileURLToPath(new URL('../../../',import.meta.url))
const location=process.env.NUI_GEOMETRY_WASM
if(!location)throw new Error('Set NUI_GEOMETRY_WASM')
const wasm=[...readFileSync(resolve(location))]
const wasmBase64=Buffer.from(wasm).toString('base64')
const entry:Entry={file:'entry.ts',exportName:'view'}
function auth(s:PatternSnapshot):ExecutionAuthority{return {...inspectPatternIdentity(s,entry),trusted:true}}

async function withSourceWorker(check:(page:import('playwright').Page)=>Promise<void>){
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
    await check(page)
  }finally{
    await browser?.close()
    await new Promise<void>((r,j)=>server.close(e=>e?j(e):r()))
  }
}

test('real Worker binds serialized selection to exact source site and actual part or loop occurrence',()=>withSourceWorker(async page=>{
    assert.deepEqual(await page.evaluate(encoded=>window.patternTest.fixtureArtifactProof(encoded),wasmBase64),{
      byteLength:wasm.length,digest:createHash('sha256').update(Buffer.from(wasm)).digest('hex'),independent:true
    })
    await checkReturnedParts((pattern,matching)=>page.evaluate(({pattern,wasm,matching})=>window.patternTest.parts(pattern,wasm,matching),{pattern,wasm:wasmBase64,matching}))
    const run=(pattern:PreparedPattern,input:unknown)=>page.evaluate(({pattern,input,wasm})=>window.patternTest.run(pattern,wasm,input),{pattern,input,wasm:wasmBase64})
    const fresh=(pattern:PreparedPattern,input:unknown)=>page.evaluate(({pattern,input,wasm})=>window.patternTest.fresh(pattern,wasm,input),{pattern,input,wasm:wasmBase64})
    const stats=()=>page.evaluate(()=>window.patternTest.stats())
    // A fresh provenance run follows the actual executed instances, not
    // identical geometry coordinates or source order. Loop and equal-valued
    // appearances are intentionally not part of the conservative reuse proof.
    const source:PatternSnapshot={projectId:'source-occurrences',revision:'source-occurrences',dependencies:[],files:[
      {path:'entry.ts',text:String.raw`#!/usr/bin/env node
'use strict';
import {point,segment} from '@nuinuicad/sdk'
import {Piece} from './piece.ts'
const __nuiTraceSource\u0043all=point(9,8)
export function view({n}:{n:number}){
  const shared=point(1,2)
  const pieces=[]
  const markers=[]
  for(let i=0;i<n;i++){ pieces.push(Piece({base:shared})); markers.push(point(i, 0)) }
  const other=Piece({base:shared})
  let reads=0
  const visible={get item(){reads++;return shared}}
  return {pieces,markers,other,shared,visible,global:__nuiTraceSource\u0043all,nested:segment(point(0,0),point(1,0)),get reads(){return reads}}
} // End of the author module`},
      {path:'piece.ts',text:`import {definePart,offset,segment,type Point} from '@nuinuicad/sdk'
export const Piece=definePart(({base}:{base:Point})=>{
  const end=offset(base,3,4)
  return {end,line:segment(base,end)}
})`},
    ]}
    const recorded=await preparePattern(source,entry,auth(source),{sourceIdentity:true})
    const sourceOrdinary=await preparePattern(source,entry,auth(source),{forceFresh:true})
    assert.equal(recorded.reusable,undefined)
    assert.ok(recorded.sourceSites)
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(source))
    const traceRun=await run(recorded,{n:2})
    assert.equal(traceRun.status,'success')
    if(traceRun.status!=='success')throw Error('Source run failed')
    assert.deepEqual(await fresh(sourceOrdinary,{n:2}),{status:'success',value:traceRun.value})
    assert.equal((traceRun.value as {reads:number}).reads,1)
    const occurrence=(path:string[])=>page.evaluate(path=>window.patternTest.occurrence(path),path)
    const firstOccurrence=await occurrence(['pieces','0','line'])
    const second=await occurrence(['pieces','1','line'])
    const other=await occurrence(['other','line'])
    assert.ok(firstOccurrence&&second&&other)
    assert.equal(firstOccurrence.site.file,'piece.ts')
    assert.equal(firstOccurrence.site.operation,'segment')
    assert.equal(firstOccurrence.site.id,second.site.id)
    assert.equal(firstOccurrence.site.id,other.site.id)
    assert.notEqual(firstOccurrence.occurrence.instance,second.occurrence.instance)
    const frame=firstOccurrence.occurrence.frames.at(-1)!
    const partSite=recorded.sourceSites.calls.find(c=>c.id===frame.site)!
    assert.equal(partSite.operation,'part')
    assert.equal(partSite.definition?.file,'piece.ts')
    assert.equal(frame.instance,firstOccurrence.occurrence.instance)
    assert.equal(second.occurrence.frames.at(-1)?.site,frame.site)
    assert.notEqual(second.occurrence.frames.at(-1)?.ordinal,frame.ordinal)
    assert.notEqual(firstOccurrence.occurrence.instance,other.occurrence.instance)
    const endpoint=await occurrence(['pieces','0','line','end'])
    assert.equal(endpoint?.occurrence.projection,'end')
    assert.equal(endpoint?.occurrence.instance,firstOccurrence.occurrence.instance)
    const marker0=await occurrence(['markers','0'])
    const marker1=await occurrence(['markers','1'])
    assert.ok(marker0&&marker1)
    assert.equal(marker0.occurrence.site,marker1.occurrence.site)
    assert.equal(marker0.occurrence.instance,marker1.occurrence.instance)
    assert.notEqual(marker0.occurrence.ordinal,marker1.occurrence.ordinal)
    const sharedOccurrence=await occurrence(['shared'])
    const visible=await occurrence(['visible','item'])
    assert.ok(sharedOccurrence&&visible)
    assert.equal(sharedOccurrence.occurrence.site,visible.occurrence.site)
    assert.equal(sharedOccurrence.occurrence.ordinal,visible.occurrence.ordinal)
    assert.notDeepEqual(sharedOccurrence.occurrence.path,visible.occurrence.path)
    assert.equal((await occurrence(['nested']))?.site.operation,'segment')
    assert.equal((await occurrence(['global']))?.site.operation,'point')
    assert.deepEqual((await stats()).traffic,[{requests:1,responses:1}])
    const newer=await run(recorded,{n:1})
    assert.equal(newer.status,'success')
    assert.equal(await page.evaluate(({path,evaluation})=>window.patternTest.occurrence(path,evaluation),{
      path:['pieces','0','line'],evaluation:firstOccurrence.evaluation}),undefined)
    assert.notEqual((await occurrence(['pieces','0','line']))?.evaluation,firstOccurrence.evaluation)
    assert.equal(await occurrence(['pieces','1','line']),undefined)
    await page.evaluate(a=>window.patternTest.authority(a),auth({...source,revision:'new'}))
    assert.equal(await occurrence(['pieces','0','line']),undefined)
    assert.equal((await stats()).latest,undefined)
    // The explicitly selected export may itself be a part. Its direct
    // root occurrence uses the same transaction identity as nested parts.
    const selectedPart:PatternSnapshot={...source,revision:'selected-part',files:[{
      path:'entry.ts',text:`import {definePart,point} from '@nuinuicad/sdk'
export const view=definePart(({n}:{n:number})=>({p:point(n,0)}))`
    }]}
    const selected=await preparePattern(selectedPart,entry,auth(selectedPart),{sourceIdentity:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(selectedPart))
    const selectedResult=await run(selected,{n:3})
    assert.equal(selectedResult.status,'success')
    const selectedOccurrence=await occurrence(['p'])
    assert.ok(selectedOccurrence)
    assert.equal(selectedOccurrence.site.operation,'point')
    assert.notEqual(selectedOccurrence.occurrence.instance,'entry')
    assert.equal(selectedOccurrence.occurrence.frames[0]?.site,'selected-entry')
    assert.equal(selected.sourceSites?.entryDefinition?.file,'entry.ts')
    const preview:PatternSnapshot={projectId:'canvas',revision:'1',dependencies:[],files:[{path:'entry.ts',text:`
import {canvas,definePart,point,bezier,segment} from '@nuinuicad/sdk'
const Piece=definePart((_:object)=>{
  const a=point(0,0),b=point(10,0)
  const c=point(10,0) // coincident with b, but a separate SDK value
  const items=[a,b,c],alias=a
  const generated=[30,40].map(x=>point(x,2))
  const line=segment(a,b)
  const curve=bezier(a,b,{startAngle:0,startLength:2,endAngle:0,endLength:3})
  return {a,b,c,items,generated,alias,curve,line,fake:{x:99,y:99}}
})
export const view=canvas({draw:()=>Piece({})})
export const other=canvas({draw:()=>{throw Error('unselected preview executed')}})
export const none=()=>Piece({})
`}]}
    assert.deepEqual(inspectCanvasEntries(preview,'entry.ts'),['other','view'])
    const candidate=await preparePattern(preview,entry,auth(preview),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(preview))
    const drawn=await run(candidate,{})
    assert.equal(drawn.status,'success')
    if(drawn.status!=='success')throw Error('Canvas preview failed')
    assert.ok(drawn.canvasGeometry)
    assert.ok(drawn.sourceInspections,'actual Canvas Worker must publish inspection receipts')
    assert.equal(validInspectionSites(candidate.sourceSites!,drawn.sourceInspections),true)
    const inspect=(call:import('../src/source-sites.ts').CallSite,role?:string)=>{
      const span=role?call.arguments.find(arg=>arg.role===role)!.value:call.call
      return inspectSourceEvaluation(candidate.sourceSites!,drawn.sourceInspections,{file:call.file,offset:span.start,start:span.start,end:span.end},drawn.sourceOutputs!)
    }
    const actualLine=candidate.sourceSites!.calls.find(call=>call.operation==='segment')!
    const length=inspect(actualLine)
    assert.equal(length.status,'ok')
    if(length.status==='ok')assert.deepEqual(length.rows.find(row=>row.role==='length'),{role:'length',value:'10',unit:'mm',copy:'10'})
    const actualCurve=candidate.sourceSites!.calls.find(call=>call.operation==='bezier')!
    const angle=inspect(actualCurve,'startAngle')
    assert.deepEqual(angle,{status:'ok',rows:[{role:'startAngle',value:'0',unit:'deg',copy:'0'}],path:['curve']})
    const missing=inspectSourceEvaluation(candidate.sourceSites!,undefined,{file:actualLine.file,offset:actualLine.call.start,start:actualLine.call.start,end:actualLine.call.end},drawn.sourceOutputs!)
    assert.equal(missing.status,'unavailable')
    assert.equal(validInspectionSites(candidate.sourceSites!,[...drawn.sourceInspections,drawn.sourceInspections[0]!]),false,'duplicate actual receipt is not authoritative')
    assert.equal(drawn.canvasGeometry.some(g=>g.path[0]==='fake'),false)
    const curve=drawn.canvasGeometry.find(g=>g.kind==='bezier')
    assert.equal(curve?.kind,'bezier')
    if(curve?.kind!=='bezier')throw Error('missing exact cubic')
    assert.equal(curve.segments.length,1)
    const cubic=curve.segments[0]!
    assert.deepEqual(cubic.start,{x:0,y:0});assert.deepEqual(cubic.end,{x:10,y:0})
    assert.deepEqual(cubic.control1,{x:2,y:0});assert.equal(cubic.control2.x,7)
    assert.ok(Math.abs(cubic.control2.y)<1e-12) // actual sin(pi) floating rounding
    assert.equal((await occurrence(['curve']))?.site.operation,'bezier')
    const text=preview.files[0]!.text
    const bindingName=(id:string)=>{const b=candidate.sourceSites?.bindings?.find(b=>b.id===id);return b&&text.slice(b.name.start,b.name.end)}
    const inspectionSnapshot:PatternSnapshot={...preview,revision:'inspection',files:[{path:'entry.ts',text:`
import {canvas,definePart} from '@nuinuicad/sdk'
import {Piece,getReads,getScalarReads} from './inspection-piece.ts'
const Drawing=definePart(()=>({first:Piece({angle:40}),second:Piece({angle:50}),reads:getReads(),scalarReads:getScalarReads()}))
export const view=canvas({draw:()=>Drawing({})})
`},{path:'inspection-piece.ts',text:`
import {definePart,point,polar,bezier,type Point} from '@nuinuicad/sdk'
let reads=0,scalarReads=0
export const getReads=()=>reads
export const getScalarReads=()=>scalarReads
const moduleScale=9.5
const touch=(x:number)=>{scalarReads++;return x*2}
const signed=(x:number)=>{reads++;return x-55}
const Child=definePart(()=>({marker:point(101,103)}))
export const Piece=definePart(({angle}:{angle:number})=>{
  const a=point(0,0), b=point(12,0), c=point(6,3)
  const computed=touch(angle)
  const nonfinite=NaN
  const fake={x:0,y:0} as Point
  const fakeScalar=point(88,88) as unknown as number
  const anyValue:any=42
  let mutable=1
  if(angle>45){const branchValue=angle+2;void branchValue}
  for(const i of [0,1]){const lane=i===0?NaN:i;void lane}
  const loopPoints:Point[]=[]
  for(let i=0;i<2;i++){const original=point(i,10);if(i===0){const only=original;void only}loopPoints.push(original)}
  const hidden=angle>45?point(99,99):undefined
  const nested=angle>45?Child({}):undefined
  const distance=5
  const p=polar({from:a,angle,distance})
  const positional=polar(a,angle,distance)
  const named=polar({distance,angle,from:a})
  const path=bezier(a,b,{startAngle:signed(angle),startLength:2,endAngle:70,endLength:3,intermediates:[{point:c,angle:20,incoming:1,outgoing:4}]})
  const alias=path
  const pointAlias=c
  const choice=angle>45?c:point(123,124)
  return {p,positional,named,path,fakeScalar,loopPoints, ...(hidden?{hidden}:{}), ...(nested?{nested}:{})}
})
`}]}
    const inspectPattern=await preparePattern(inspectionSnapshot,entry,auth(inspectionSnapshot),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(inspectionSnapshot))
    const evaluated=await run(inspectPattern,{})
    assert.equal(evaluated.status,'success',JSON.stringify(evaluated))
    if(evaluated.status!=='success')throw Error('inspection Worker failed')
    assert.equal((evaluated.value as {reads:number}).reads,2,'author numeric expression runs only once per instance')
    assert.equal((evaluated.value as {scalarReads:number}).scalarReads,2,'const initializer executes exactly once per actual instance')
    const sites=inspectPattern.sourceSites!,receipts=evaluated.sourceInspections!,outputs=evaluated.sourceOutputs!
    assert.ok(receipts)
    const bezierSite=sites.calls.find(c=>c.operation==='bezier')!,startAngle=bezierSite.arguments.find(a=>a.role==='startAngle')!
    const firstPath=outputs.find(o=>o.path.join('.')==='first.path')!,secondPath=outputs.find(o=>o.path.join('.')==='second.path')!
    const query=(span:{start:number;end:number},selected?:typeof firstPath)=>inspectSourceEvaluation(sites,receipts,{file:'inspection-piece.ts',offset:span.start,start:span.start,end:span.end},outputs,selected)
    assert.equal(query(startAngle.value).status,'ambiguous')
    assert.equal(query({start:startAngle.value.start,end:startAngle.value.start+1},firstPath).status,'outside','a selected partial expression does not claim the full argument value')
    assert.deepEqual(query(startAngle.value,firstPath),{status:'ok',rows:[{role:'startAngle',value:'-15',unit:'deg',copy:'-15'}],path:['first','path']})
    assert.deepEqual(query(startAngle.key!,secondPath),{status:'ok',rows:[{role:'startAngle',value:'-5',unit:'deg',copy:'-5'}],path:['second','path']})
    const otherAngle=bezierSite.arguments.find(a=>a.role==='endAngle')!
    assert.deepEqual(query(otherAngle.value,firstPath),{status:'ok',rows:[{role:'endAngle',value:'70',unit:'deg',copy:'70'}],path:['first','path']})
    for(const [site,path] of sites.calls.filter(c=>c.operation==='polar').map((c,i)=>[c,['p','positional','named'][i]!] as const)){
      const selected=outputs.find(o=>o.path.join('.')==='first.'+path)!
      for(const [role,value,unit] of [['angle','40','deg'],['distance','5','mm']] as const){
        const span=site.arguments.find(a=>a.role===role)!.value
        assert.deepEqual(query(span,selected),{status:'ok',rows:[{role,value,unit,copy:value}],path:['first',path]})
      }
    }
    const knot=bezierSite.arguments.find(a=>a.role==='intermediates[0].angle')!
    assert.deepEqual(query(knot.value,firstPath),{status:'ok',rows:[{role:'intermediates[0].angle',value:'20',unit:'deg',copy:'20'}],path:['first','path']})
    const bindingReceipts=evaluated.bindingInspections!
    assert.ok(bindingReceipts)
    assert.equal(validBindingInspectionSites(sites,bindingReceipts),true)
    const inspectConst=(name:string,selected?:typeof firstPath)=>{
      const binding=sites.bindings!.find(b=>b.inspectionName===name)!
      return inspectSourceEvaluation(sites,receipts,{file:binding.file,offset:binding.name.start,start:binding.name.start,end:binding.name.end},outputs,selected,bindingReceipts)
    }
    assert.equal(inspectConst('computed').status,'ambiguous')
    assert.deepEqual(inspectConst('computed',firstPath),{status:'ok',rows:[{role:'computed',value:'80',unit:'none',copy:'80'}]})
    assert.deepEqual(inspectConst('computed',secondPath),{status:'ok',rows:[{role:'computed',value:'100',unit:'none',copy:'100'}]})
    const computedBinding=sites.bindings!.find(b=>b.inspectionName==='computed')!
    for(const caret of [computedBinding.name.end,computedBinding.initializer.end]){
      assert.deepEqual(inspectSourceEvaluation(sites,receipts,{file:computedBinding.file,offset:caret,start:caret,end:caret},outputs,firstPath,bindingReceipts),
        {status:'ok',rows:[{role:'computed',value:'80',unit:'none',copy:'80'}]})
    }
    assert.deepEqual(inspectConst('moduleScale',firstPath),{status:'ok',rows:[{role:'moduleScale',value:'9.5',unit:'none',copy:'9.5'}]})
    assert.equal(inspectConst('branchValue',firstPath).status,'not-executed')
    assert.deepEqual(inspectConst('branchValue',secondPath),{status:'ok',rows:[{role:'branchValue',value:'52',unit:'none',copy:'52'}]})
    assert.equal(inspectConst('nonfinite',firstPath).status,'unavailable')
    assert.equal(inspectConst('fake',firstPath).status,'unavailable','unbranded asserted geometry cannot become inspection evidence')
    assert.equal(inspectConst('fakeScalar',firstPath).status,'unavailable','numeric type assertion cannot authorize geometry reference or scalar value')
    assert.ok(outputs.find(o=>o.path.join('.')==='first.fakeScalar'),'numeric binding assertion does not discard valid existing source output')
    const fakeScalar=sites.bindings!.find(b=>b.inspectionName==='fakeScalar')!
    assert.ok(!outputs.some(o=>o.bindings?.some(b=>b.binding===fakeScalar.id)))
    assert.ok(!sites.bindings!.some(b=>b.inspectionName==='anyValue'||b.inspectionName==='mutable'))
    assert.equal(inspectConst('lane',firstPath).status,'ambiguous','unavailable iteration retains its place in the census')
    const firstLoop=outputs.find(o=>o.path.join('.')==='first.loopPoints.0')!,secondLoop=outputs.find(o=>o.path.join('.')==='first.loopPoints.1')!
    assert.equal(inspectConst('only',firstLoop).status,'ok')
    assert.equal(inspectConst('only',secondLoop).status,'not-executed','selected different loop ordinal cannot borrow conditional alias')
    const aliasValue=inspectConst('alias',firstPath)
    assert.equal(aliasValue.status,'ok')
    if(aliasValue.status==='ok')assert.equal(aliasValue.rows.find(r=>r.role==='length')?.copy,String((evaluated.value as {first:{path:{length:number}}}).first.path.length))
    const pointAlias=inspectConst('pointAlias',firstPath)
    assert.equal(pointAlias.status==='ok'&&pointAlias.rows.find(r=>r.role==='result')?.copy,'(6, 3)')
    const choice=sites.bindings!.find(b=>b.inspectionName==='choice')!
    const choiceEnd=choice.initializer.end
    assert.equal(inspectSourceEvaluation(sites,receipts,{file:choice.file,offset:choiceEnd,start:choiceEnd,end:choiceEnd},outputs,firstPath,bindingReceipts).status,'outside','distinct terminal binding and call cannot claim the same caret')
    const entireChoice=inspectSourceEvaluation(sites,receipts,{file:choice.file,offset:choiceEnd,start:choice.initializer.start,end:choiceEnd},outputs,firstPath,bindingReceipts)
    assert.equal(entireChoice.status==='ok'&&entireChoice.rows.find(r=>r.role==='result')?.copy,'(123, 124)')
    const hidden=sites.calls.find(c=>c.file==='inspection-piece.ts'&&inspectionSnapshot.files[1]!.text.slice(c.call.start,c.call.end)==='point(99,99)')!
    assert.equal(query(hidden.call,firstPath).status,'not-executed')
    assert.equal(query(hidden.call,secondPath).status,'ok')
    const nested=sites.calls.find(c=>c.file==='inspection-piece.ts'&&inspectionSnapshot.files[1]!.text.slice(c.call.start,c.call.end)==='point(101,103)')!
    assert.equal(query(nested.call,firstPath).status,'not-executed','wrong repeated parent cannot borrow nested child receipt')
    assert.equal(query(nested.call,secondPath).status,'ok','selected actual parent qualifies its executed child')
    assert.deepEqual((await stats()).traffic,[{requests:1,responses:1}])
    const recursiveSnapshot:PatternSnapshot={...preview,revision:'recursive-inspection',files:[{path:'entry.ts',text:`
import {canvas,definePart,point,segment,type Point,type Segment} from '@nuinuicad/sdk'
const Piece=definePart(({n}:{n:number}):{path:Segment; outer?:Point; inner?:Point; nested?:unknown}=>{
  const local=n*10
  const outer=n===2?point(99,99):undefined
  const inner=n===1?point(77,77):undefined
  const nested=n===2?Piece({n:1}):undefined
  if(nested){const parentAlias=nested.path;void parentAlias}
  const path=segment(point(n,0),point(n,5))
  return {path,...(outer?{outer}:{}),...(inner?{inner}:{}),...(nested?{nested}:{})}
})
export const view=canvas({draw:()=>Piece({n:2})})
`}]}
    const recursivePattern=await preparePattern(recursiveSnapshot,entry,auth(recursiveSnapshot),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(recursiveSnapshot))
    const recursive=await run(recursivePattern,{})
    assert.equal(recursive.status,'success',JSON.stringify(recursive))
    if(recursive.status!=='success')throw Error('recursive Worker failed')
    const recursiveSites=recursivePattern.sourceSites!,recursiveOutputs=recursive.sourceOutputs!,recursiveReceipts=recursive.sourceInspections!
    const outer=recursiveOutputs.find(o=>o.path.join('.')==='path')!,inner=recursiveOutputs.find(o=>o.path.join('.')==='nested.path')!
    const recursiveQuery=(text:string,selected:typeof outer)=>{
      const call=recursiveSites.calls.find(c=>recursiveSnapshot.files[0]!.text.slice(c.call.start,c.call.end)===text)!
      return inspectSourceEvaluation(recursiveSites,recursiveReceipts,{file:'entry.ts',offset:call.call.start,start:call.call.start,end:call.call.end},recursiveOutputs,selected)
    }
    assert.equal(recursiveQuery('point(99,99)',outer).status,'ok')
    assert.equal(recursiveQuery('point(99,99)',inner).status,'not-executed','recursive inner cannot borrow its outer instance')
    assert.equal(recursiveQuery('point(77,77)',outer).status,'not-executed','recursive outer cannot borrow its inner instance')
    assert.equal(recursiveQuery('point(77,77)',inner).status,'ok')
    const outerPoint=recursiveQuery('point(n,0)',outer),innerPoint=recursiveQuery('point(n,0)',inner)
    assert.equal(outerPoint.status==='ok'&&outerPoint.rows.find(row=>row.role==='result.x')?.copy,'2')
    assert.equal(innerPoint.status==='ok'&&innerPoint.rows.find(row=>row.role==='result.x')?.copy,'1')
    const local=recursiveSites.bindings!.find(b=>b.inspectionName==='local')!
    const recursiveConst=(selected:typeof outer)=>inspectSourceEvaluation(recursiveSites,recursiveReceipts,{file:'entry.ts',offset:local.name.start,start:local.name.start,end:local.name.end},recursiveOutputs,selected,recursive.bindingInspections)
    const outerLocal=recursiveConst(outer),innerLocal=recursiveConst(inner)
    assert.equal(outerLocal.status==='ok'&&outerLocal.rows[0]?.copy,'20')
    assert.equal(innerLocal.status==='ok'&&innerLocal.rows[0]?.copy,'10')
    const parentAlias=recursiveSites.bindings!.find(b=>b.inspectionName==='parentAlias')!
    const inspectParentAlias=(selected:typeof outer)=>inspectSourceEvaluation(recursiveSites,recursiveReceipts,{file:'entry.ts',offset:parentAlias.name.start,start:parentAlias.name.start,end:parentAlias.name.end},recursiveOutputs,selected,recursive.bindingInspections)
    assert.equal(inspectParentAlias(inner).status,'ok','unique actual child geometry is authoritative despite outer lexical binding frame')
    assert.equal(inspectParentAlias(outer).status,'not-executed','outer geometry cannot borrow the same constructor site from recursive child')

    const arcSnapshot:PatternSnapshot={...preview,revision:'arc-preview',files:[{path:'entry.ts',text:`
import {canvas,definePart,point,arc,through} from '@nuinuicad/sdk'
const Piece=definePart(({cw}:{cw:boolean})=>{
  const center=point(0,0), radius=10,startAngle=0,endAngle=90
  const direction=cw?'clockwise':'counterclockwise'
  const circle=arc({center,radius,startAngle,endAngle,direction})
  const positional=arc(center,radius,startAngle,endAngle,direction)
  const mixed=arc(center,radius,{endAngle,direction})
  const defaultArc=arc(center,15)
  const full=arc(center,7,0,360)
  const zero=arc(center,3,{endAngle:0})
  const huge=arc(center,10,1e308,1e308)
  const throughCurve=through(point(10,0),point(0,-10),point(-10,0),{startAngle,endAngle})
  const defaultThrough=through(point(20,0),point(0,-20),point(-20,0))
  return {center,circle,positional,mixed,defaultArc,full,zero,huge,throughCurve,defaultThrough}
})
const Drawing=definePart(()=>({first:Piece({cw:false}),second:Piece({cw:true})}))
export const view=canvas({draw:()=>Drawing({})})
`}]}
    const arcPattern=await preparePattern(arcSnapshot,entry,auth(arcSnapshot),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(arcSnapshot))
    const arcResult=await run(arcPattern,{})
    assert.equal(arcResult.status,'success',JSON.stringify(arcResult))
    if(arcResult.status!=='success')throw Error('Arc Worker failed')
    const arcSites=arcPattern.sourceSites!,arcOutputs=arcResult.sourceOutputs!,arcReceipts=arcResult.sourceInspections!
    assert.ok(arcReceipts);assert.ok(arcOutputs);assert.equal(validInspectionSites(arcSites,arcReceipts),true)
    const arcNamed=arcSites.calls.find(c=>c.operation==='arc')!
    const firstArc=arcOutputs.find(o=>o.path.join('.')==='first.circle')!,secondArc=arcOutputs.find(o=>o.path.join('.')==='second.circle')!
    assert.ok(firstArc&&secondArc)
    const arcQuery=(span:{start:number;end:number},selected?:typeof firstArc)=>inspectSourceEvaluation(arcSites,arcReceipts,{file:'entry.ts',offset:span.start,start:span.start,end:span.end},arcOutputs,selected,arcResult.bindingInspections)
    const radiusRole=arcNamed.arguments.find(a=>a.role==='radius')!
    assert.equal(arcQuery(radiusRole.value).status,'ambiguous')
    assert.deepEqual(arcQuery(radiusRole.value,firstArc),{status:'ok',rows:[{role:'radius',value:'10',unit:'mm',copy:'10'}],path:['first','circle']})
    const directionRole=arcNamed.arguments.find(a=>a.role==='direction')!
    assert.deepEqual(arcQuery(directionRole.value,secondArc),{status:'ok',rows:[{role:'direction',value:'clockwise',unit:'none',copy:'clockwise'}],path:['second','circle']})
    const arcMeasure=arcQuery(arcNamed.call,secondArc)
    assert.equal(arcMeasure.status,'ok')
    if(arcMeasure.status==='ok')assert.equal(arcMeasure.rows.find(row=>row.role==='sweepAngle')?.copy,'-270')
    const endAngleRole=arcNamed.arguments.find(a=>a.role==='endAngle')!
    assert.deepEqual(arcQuery(endAngleRole.value,firstArc),{status:'ok',rows:[{role:'endAngle',value:'90',unit:'deg',copy:'90'}],path:['first','circle']})
    const arcShapes=arcResult.canvasGeometry!.filter(g=>g.kind==='arc')
    assert.equal(arcShapes.length,18)
    assert.equal(arcShapes.find(g=>g.path.join('.')==='first.full')?.sweepAngleDeg,360)
    assert.equal(arcShapes.find(g=>g.path.join('.')==='first.zero')?.sweepAngleDeg,0)
    const defaultArc=arcOutputs.find(o=>o.path.join('.')==='first.defaultArc')!
    const defaultThrough=arcOutputs.find(o=>o.path.join('.')==='first.defaultThrough')!
    assert.deepEqual(arcSites.calls.find(c=>c.id===defaultArc.site)?.arguments.map(a=>a.role),['center','radius'])
    assert.deepEqual(arcSites.calls.find(c=>c.id===defaultThrough.site)?.arguments.map(a=>a.role),['point1','point2','point3'])
    assert.equal(arcShapes.find(g=>g.path.join('.')==='first.defaultArc')?.sweepAngleDeg,90)
    assert.equal(arcShapes.find(g=>g.path.join('.')==='first.defaultThrough')?.sweepAngleDeg,90)
    const huge=arcShapes.find(g=>g.path.join('.')==='first.huge')!
    assert.equal(huge.startAngleDeg,1e308)
    assert.ok(Number.isFinite(huge.presentationStartAngleDeg)&&huge.presentationStartAngleDeg>=0&&huge.presentationStartAngleDeg<=360)
    const radians=huge.presentationStartAngleDeg*(Math.PI/180)
    assert.ok(Math.abs(huge.start.x-huge.radius*Math.cos(radians))<1e-9&&Math.abs(huge.start.y-huge.radius*Math.sin(radians))<1e-9)

    const throughOutput=arcOutputs.find(o=>o.path.join('.')==='first.throughCurve')!
    assert.equal(arcSites.calls.find(c=>c.id===throughOutput.site)?.operation,'through')
    assert.ok(arcResult.sourceUses?.some(u=>u.target.site===arcNamed.id&&u.role==='center'&&u.input?.site===arcOutputs.find(o=>o.path.join('.')==='first.center')?.site))
    assert.equal(arcOutputs.find(o=>o.path.join('.')==='first.throughCurve.end')?.projection,'end')
    const generatedCenter=arcOutputs.find(o=>o.path.join('.')==='first.throughCurve.center')!
    const directCenter=arcOutputs.find(o=>o.path.join('.')==='first.circle.center')!
    assert.equal(generatedCenter.projection,'center')
    assert.equal(generatedCenter.site,throughOutput.site)
    assert.ok(generatedCenter.bindings?.some(b=>b.members.join('.')==='center'))
    assert.equal(directCenter.projection,'result','direct center retains the actual input point receipt')
    assert.notEqual(directCenter.site,generatedCenter.site,'coincident circle centers are not the same actual point')
    assert.deepEqual((await stats()).traffic,[{requests:1,responses:1}])
    const polySnapshot:PatternSnapshot={...preview,revision:'polyline-preview',files:[{path:'entry.ts',text:`
import {canvas,definePart,point,polyline} from '@nuinuicad/sdk'
const common=point(0,8)
const Piece=definePart(({x}:{x:number})=>{
  const a=point(x,0),b=point(x+3,0),c=point(x+3,4)
  const named=polyline({points:[a,b,c]})
  const positional=polyline([a,b,c],true)
  const mixed=polyline([a,b,c],{closed:true})
  const list=[a,b,c]
  const dynamic=polyline(list)
  const closureBoundary=polyline([point(0,0),point(3,4),point(9.998955814026944e-10,1.4450823207274258e-11)],true)
  return {a,b,c,named,positional,mixed,dynamic,closureBoundary}
})
const Drawing=definePart(()=>({common,first:Piece({x:0}),second:Piece({x:30})}))
export const view=canvas({draw:()=>Drawing({})})
`}]}
    const polyPattern=await preparePattern(polySnapshot,entry,auth(polySnapshot),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(polySnapshot))
    const polyResult=await run(polyPattern,{})
    assert.equal(polyResult.status,'success',JSON.stringify(polyResult))
    if(polyResult.status!=='success')throw Error('Polyline Worker failed')
    const polySites=polyPattern.sourceSites!,polyOutputs=polyResult.sourceOutputs!,polyReceipts=polyResult.sourceInspections!
    assert.equal(validInspectionSites(polySites,polyReceipts),true)
    const polyFirst=polyOutputs.find(o=>o.path.join('.')==='first.named')!,polySecond=polyOutputs.find(o=>o.path.join('.')==='second.named')!
    assert.ok(polyFirst&&polySecond)
    const namedCall=polySites.calls.find(c=>c.id===polyFirst.site)!
    const pointRole=namedCall.arguments.find(a=>a.role==='points[1]')!
    assert.equal(pointRole.referenceKind,'point')
    assert.ok(polyResult.sourceUses?.some(u=>u.target.site===namedCall.id&&u.role==='points[1]'&&u.input?.site===polyOutputs.find(o=>o.path.join('.')==='first.b')?.site))
    const polyQuery=(span:{start:number;end:number},selected:typeof polyFirst)=>inspectSourceEvaluation(polySites,polyReceipts,{file:'entry.ts',offset:span.start,start:span.start,end:span.end},polyOutputs,selected,polyResult.bindingInspections)
    const pointResult=polyQuery(pointRole.value,polySecond)
    assert.equal(pointResult.status,'ok')
    const namedResult=polyQuery(namedCall.call,polyFirst)
    assert.equal(namedResult.status,'ok')
    if(namedResult.status==='ok')assert.ok(namedResult.rows.some(r=>r.role==='length'&&r.value==='7'))
    for(const name of ['positional','mixed']){
      const output=polyOutputs.find(o=>o.path.join('.')==='first.'+name)!
      const call=polySites.calls.find(c=>c.id===output.site)!
      assert.deepEqual(call.arguments.filter(a=>a.referenceKind).map(a=>a.role),['points[0]','points[1]','points[2]'])
    }
    const dynamic=polyOutputs.find(o=>o.path.join('.')==='first.dynamic')!
    assert.equal(polySites.calls.find(c=>c.id===dynamic.site)?.arguments.some(a=>a.referenceKind),false)
    const polyShapes=polyResult.canvasGeometry!.filter(g=>g.kind==='polyline')
    assert.equal(polyShapes.length,10)
    const boundary=polyShapes.find(g=>g.path.join('.')==='first.closureBoundary')!
    assert.equal(boundary.segments.length,2)
    assert.ok(Math.abs(Math.hypot(boundary.segments[1]!.end.x,boundary.segments[1]!.end.y)-1e-9)<=1e-9*8*Number.EPSILON)
    assert.equal(polyShapes.find(g=>g.path.join('.')==='first.mixed')?.length,12)
    assert.equal(polyShapes.find(g=>g.path.join('.')==='second.named')?.start.x,30)
    assert.deepEqual((await stats()).traffic,[{requests:1,responses:1}])
    const chosenC=polyOutputs.find(o=>o.path.join('.')==='first.c')!
    assert.equal(referencePickExpressions(polySites,polySnapshot,entry,auth(polySnapshot),namedCall.id,pointRole.role,chosenC,polyResult.sourceUses!).some(c=>c.expression==='c'),false,'a distinct per-instance point must not be used for every execution')
    const chosenCommon=polyOutputs.find(o=>o.path.join('.')==='common')!
    assert.ok(referencePickExpressions(polySites,polySnapshot,entry,auth(polySnapshot),namedCall.id,pointRole.role,chosenCommon,polyResult.sourceUses!).some(c=>c.expression==='common'))
    const roster=[chosenC,chosenCommon,polyOutputs.find(o=>o.path.join('.')==='first.named')!]
    assert.deepEqual(referencePickExpressionRoster(polySites,polySnapshot,entry,auth(polySnapshot),namedCall.id,pointRole.role,roster,polyResult.sourceUses!),
      roster.map(selected=>({selected,choices:referencePickExpressions(polySites,polySnapshot,entry,auth(polySnapshot),namedCall.id,pointRole.role,selected,polyResult.sourceUses!)})).filter(v=>v.choices.length))
    const polyEdit=planSourceEdit(polySites,polySnapshot,entry,auth(polySnapshot),namedCall.id,pointRole.role,'common')!
    assert.ok(polyEdit)
    const polyText=polySnapshot.files[0]!.text
    const polyProposed:PatternSnapshot={...polySnapshot,revision:'polyline-pick',files:[{path:'entry.ts',text:polyText.slice(0,polyEdit.range.start)+polyEdit.newText+polyText.slice(polyEdit.range.end)}]}
    const nextPoly=await preparePattern(polyProposed,entry,auth(polyProposed),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(polyProposed))
    const nextPolyResult=await run(nextPoly,{})
    assert.equal(nextPolyResult.status,'success')
    if(nextPolyResult.status!=='success')throw Error('Polyline pick proposal failed')
    assert.equal(verifyReferenceProposal(polySites,nextPoly.sourceSites!,polyEdit,namedCall,pointRole.role,chosenCommon,polyResult.sourceUses!,nextPolyResult.sourceOutputs!,nextPolyResult.sourceUses!),true)
    assert.equal(nextPolyResult.canvasGeometry?.filter(g=>g.kind==='polyline').find(g=>g.path.join('.')==='first.named')?.length,13)
    // A reverse call has a concrete result kind at each execution, not a
    // statically assumed segment. The input receipt proves the exact Path.
    const reverseSnapshot:PatternSnapshot={...preview,revision:'reverse-preview',files:[{path:'entry.ts',text:`
import {canvas,definePart,point,segment,arc,reverse,offsetLine} from '@nuinuicad/sdk'
const common=arc({center:point(0,10),radius:5,startAngle:0,endAngle:90})
const allowance=offsetLine([common],2)
const flippedAllowance=reverse({path:allowance})
const Piece=definePart(({x}:{x:number})=>{
  const a=point(x,0),b=point(x+3,0)
  const line=segment(a,b)
  const reversed=reverse(line)
  const named=reverse({path:reversed})
  return {line,reversed,named}
})
const Drawing=definePart(()=>({common,allowance,flippedAllowance,first:Piece({x:0}),second:Piece({x:30})}))
export const view=canvas({draw:()=>Drawing({})})
`}]}
    const reversePattern=await preparePattern(reverseSnapshot,entry,auth(reverseSnapshot),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(reverseSnapshot))
    const reverseResult=await run(reversePattern,{})
    assert.equal(reverseResult.status,'success',JSON.stringify(reverseResult))
    if(reverseResult.status!=='success')throw Error('Reverse Worker failed')
    const reverseSites=reversePattern.sourceSites!,reverseOutputs=reverseResult.sourceOutputs!,reverseUses=reverseResult.sourceUses!
    assert.equal(validInspectionSites(reverseSites,reverseResult.sourceInspections!),true)
    const allowanceOutput=reverseOutputs.find(o=>o.path.join('.')==='allowance')!
    const flippedAllowanceOutput=reverseOutputs.find(o=>o.path.join('.')==='flippedAllowance')!
    assert.ok(allowanceOutput&&flippedAllowanceOutput)
    const allowanceUse=reverseUses.find(u=>u.target.site===flippedAllowanceOutput.site&&u.role==='path')!
    assert.deepEqual(allowanceUse.pathKinds,{input:'offsetLine',result:'offsetLine'})
    assert.equal(allowanceUse.input?.site,allowanceOutput.site)
    const allowanceShape=reverseResult.canvasGeometry!.find(g=>g.path.join('.')==='allowance')!
    const flippedAllowanceShape=reverseResult.canvasGeometry!.find(g=>g.path.join('.')==='flippedAllowance')!
    assert.equal(allowanceShape.kind,'offsetLine')
    assert.equal(flippedAllowanceShape.kind,'offsetLine')
    assert.equal(flippedAllowanceShape.length,allowanceShape.length)
    assert.deepEqual(flippedAllowanceShape.start,allowanceShape.end)
    assert.deepEqual(flippedAllowanceShape.end,allowanceShape.start)
    const firstReverse=reverseOutputs.find(o=>o.path.join('.')==='first.reversed')!
    assert.ok(firstReverse)
    const reverseCall=reverseSites.calls.find(c=>c.id===firstReverse.site)!
    assert.equal(reverseCall.operation,'reverse')
    assert.equal(reverseCall.arguments.find(a=>a.role==='path')?.referenceKind,'path')
    assert.equal(reverseUses.filter(u=>u.target.site===reverseCall.id).length,2)
    for(const u of reverseUses.filter(u=>u.target.site===reverseCall.id)){
      assert.deepEqual(u.pathKinds,{input:'segment',result:'segment'})
      assert.equal(u.input?.site,reverseOutputs.find(o=>o.path.join('.')==='first.line')?.site)
    }
    // Replay the actual result at the session boundary with only the
    // dynamic-kind evidence corrupted: ordinary geometry may remain, but
    // the affected publication must not authorize navigation or edits.
    const replay=async(reply:typeof reverseResult)=>{
      const session=new PatternSession(()=>auth(reverseSnapshot),()=>({run:async()=>reply,dispose:()=>{}}),5000)
      const accepted=await session.run(reversePattern,new Uint8Array(wasm),{})
      return {accepted,occurrence:session.sourceOccurrence(['first','reversed'])}
    }
    assert.ok((await replay(reverseResult)).occurrence)
    const targetUse=reverseUses.find(u=>u.target.site===reverseCall.id)!
    for(const uses of [
      reverseUses.filter(u=>u!==targetUse),
      [...reverseUses,targetUse],
      reverseUses.map(u=>u===targetUse?{...u,pathKinds:{input:'arc' as const,result:'segment' as const}}:u),
      reverseUses.map(u=>u===targetUse?{...u,pathKinds:{input:'arc' as const,result:'arc' as const}}:u)
    ]){
      const rejected=await replay({...reverseResult,sourceUses:uses})
      assert.equal(rejected.accepted.status,'success')
      assert.equal(rejected.occurrence,undefined)
    }
    const firstReverseShape=reverseResult.canvasGeometry!.find(g=>g.path.join('.')==='first.reversed')!
    assert.equal(firstReverseShape.kind,'segment')
    if(firstReverseShape.kind!=='segment')throw Error('Expected reversed segment')
    assert.deepEqual(firstReverseShape.start,{x:3,y:0})
    assert.deepEqual(firstReverseShape.end,{x:0,y:0})
    const firstLine=reverseOutputs.find(o=>o.path.join('.')==='first.line')!
    assert.equal(referencePickExpressions(reverseSites,reverseSnapshot,entry,auth(reverseSnapshot),reverseCall.id,'path',firstLine,reverseUses).some(c=>c.expression==='line'),false)
    const commonArc=reverseOutputs.find(o=>o.path.join('.')==='common')!
    assert.ok(referencePickExpressions(reverseSites,reverseSnapshot,entry,auth(reverseSnapshot),reverseCall.id,'path',commonArc,reverseUses).some(c=>c.expression==='common'))
    const reverseEdit=planSourceEdit(reverseSites,reverseSnapshot,entry,auth(reverseSnapshot),reverseCall.id,'path','common')!
    assert.ok(reverseEdit)
    const reverseText=reverseSnapshot.files[0]!.text
    const reverseProposed:PatternSnapshot={...reverseSnapshot,revision:'reverse-pick',files:[{path:'entry.ts',text:reverseText.slice(0,reverseEdit.range.start)+reverseEdit.newText+reverseText.slice(reverseEdit.range.end)}]}
    const nextReverse=await preparePattern(reverseProposed,entry,auth(reverseProposed),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(reverseProposed))
    const nextReverseResult=await run(nextReverse,{})
    assert.equal(nextReverseResult.status,'success',JSON.stringify(nextReverseResult))
    if(nextReverseResult.status!=='success')throw Error('Reverse pick proposal failed')
    assert.equal(verifyReferenceProposal(reverseSites,nextReverse.sourceSites!,reverseEdit,reverseCall,'path',commonArc,reverseUses,nextReverseResult.sourceOutputs!,nextReverseResult.sourceUses!),true)
    const nextReverseShape=nextReverseResult.canvasGeometry!.find(g=>g.path.join('.')==='first.reversed')!
    assert.equal(nextReverseShape.kind,'arc')
    if(nextReverseShape.kind==='arc')assert.equal(nextReverseShape.sweepAngleDeg,-90)
    const namedReverse=nextReverseResult.canvasGeometry!.find(g=>g.path.join('.')==='first.named')!
    assert.equal(namedReverse.kind,'arc')
    if(namedReverse.kind==='arc')assert.equal(namedReverse.sweepAngleDeg,90)
    const nonPreview:PatternSnapshot={...preview,revision:'reverse-source-only',files:[{path:'entry.ts',text:`
import {point,segment,reverse} from '@nuinuicad/sdk'
export function view(){
  const a=point(0,0),b=point(3,4),line=segment(a,b),back=reverse(line)
  return {a,b,line,back}
}
`}]}
    const navigationOnly=await preparePattern(nonPreview,entry,auth(nonPreview),{sourceIdentity:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(nonPreview))
    const navResult=await run(navigationOnly,{})
    assert.equal(navResult.status,'success')
    if(navResult.status!=='success')throw Error('Reverse source-only execution failed')
    assert.equal(navResult.sourceUses,undefined)
    assert.ok(await occurrence(['a']))
    assert.equal((await occurrence(['back']))?.occurrence.pathKind,'segment')
    assert.equal((await occurrence(['back','start']))?.occurrence.pathKind,'segment')
    const endpointOnly:PatternSnapshot={...reverseSnapshot,revision:'reverse-endpoint-only',files:[{path:'entry.ts',text:reverseText.replace('return {line,reversed,named}','return {tip:reversed.start}')}]}
    const endpointPattern=await preparePattern(endpointOnly,entry,auth(endpointOnly),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(endpointOnly))
    const endpointResult=await run(endpointPattern,{})
    assert.equal(endpointResult.status,'success')
    if(endpointResult.status!=='success')throw Error('Reverse endpoint execution failed')
    assert.equal((await occurrence(['first','tip']))?.occurrence.pathKind,'segment')
    const endpointSession=new PatternSession(()=>auth(endpointOnly),()=>({run:async()=>({...endpointResult,sourceUses:[]}),dispose:()=>{}}),5000)
    assert.equal((await endpointSession.run(endpointPattern,new Uint8Array(wasm),{})).status,'success')
    assert.equal(endpointSession.sourceOccurrence(['first','tip']),undefined)
    const joinedSnapshot:PatternSnapshot={...preview,revision:'joined-preview',files:[{path:'entry.ts',text:`
import {canvas,definePart,point,segment,arc,join,reverse} from '@nuinuicad/sdk'
const first=segment(point(-12,0),point(0,0))
const common=arc(point(0,10),10,{startAngle:0,endAngle:270,direction:'clockwise'})
const alternative=segment(point(0,0),point(0,20))
const Piece=definePart(()=>{
  const joined=join({paths:[first,common]})
  const flipped=reverse(joined)
  const array=[first,common]
  const dynamic=join(array)
  return {joined,flipped,dynamic}
})
const Drawing=definePart(()=>({first,common,alternative,piece:Piece({})}))
export const view=canvas({draw:()=>Drawing({})})
`}]}
    const joinedPattern=await preparePattern(joinedSnapshot,entry,auth(joinedSnapshot),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(joinedSnapshot))
    const joinedResult=await run(joinedPattern,{})
    assert.equal(joinedResult.status,'success',JSON.stringify(joinedResult))
    if(joinedResult.status!=='success')throw Error('Joined Worker failed')
    const joinSites=joinedPattern.sourceSites!,joinOutputs=joinedResult.sourceOutputs!,joinUses=joinedResult.sourceUses!
    assert.equal(validInspectionSites(joinSites,joinedResult.sourceInspections!),true)
    const actualJoin=joinOutputs.find(o=>o.path.join('.')==='piece.joined')!
    assert.ok(actualJoin)
    const joinCall=joinSites.calls.find(c=>c.id===actualJoin.site)!
    assert.deepEqual(joinCall.arguments.filter(a=>a.referenceKind).map(a=>[a.role,a.referenceKind]),[['paths[0]','path'],['paths[1]','path']])
    const shape=joinedResult.canvasGeometry!.find(g=>g.path.join('.')==='piece.joined')!
    assert.equal(shape.kind,'joinedPath')
    if(shape.kind==='joinedPath'){
      assert.equal(shape.length,12+5*Math.PI)
      assert.equal(shape.segments[1]?.kind,'arc')
    }
    assert.equal(joinOutputs.find(o=>o.path.join('.')==='piece.flipped')?.pathKind,'joinedPath')
    assert.equal(joinSites.calls.find(c=>c.id===joinOutputs.find(o=>o.path.join('.')==='piece.dynamic')?.site)?.arguments.some(a=>a.referenceKind),false)
    const joinChoice=joinOutputs.find(o=>o.path.join('.')==='alternative')!
    assert.ok(referencePickExpressions(joinSites,joinedSnapshot,entry,auth(joinedSnapshot),joinCall.id,'paths[1]',joinChoice,joinUses).some(c=>c.expression==='alternative'))
    const joinEdit=planSourceEdit(joinSites,joinedSnapshot,entry,auth(joinedSnapshot),joinCall.id,'paths[1]','alternative')!
    assert.ok(joinEdit)
    const joinText=joinedSnapshot.files[0]!.text
    const joinProposed:PatternSnapshot={...joinedSnapshot,revision:'joined-pick',files:[{path:'entry.ts',text:joinText.slice(0,joinEdit.range.start)+joinEdit.newText+joinText.slice(joinEdit.range.end)}]}
    const nextJoin=await preparePattern(joinProposed,entry,auth(joinProposed),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(joinProposed))
    const nextJoinResult=await run(nextJoin,{})
    assert.equal(nextJoinResult.status,'success',JSON.stringify(nextJoinResult))
    if(nextJoinResult.status!=='success')throw Error('Join pick proposal failed')
    assert.equal(verifyReferenceProposal(joinSites,nextJoin.sourceSites!,joinEdit,joinCall,'paths[1]',joinChoice,joinUses,nextJoinResult.sourceOutputs!,nextJoinResult.sourceUses!),true)
    const joinedAfter=nextJoinResult.canvasGeometry!.find(g=>g.path.join('.')==='piece.joined')
    assert.equal(joinedAfter?.kind,'joinedPath')
    if(joinedAfter?.kind==='joinedPath')assert.equal(joinedAfter.length,32)
    {
      const text=`import {canvas,definePart,point,bezier,offsetLine,join,reverse,onLine} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const curve=bezier(point(0,0),point(100,0),{startAngle:0,startLength:65,endAngle:45,endLength:65})
  const gap=offsetLine([curve],30,{side:'left'})
  const single=join([gap])
  const twin=join([gap])
  const chain=join({paths:[single]})
  const flipped=reverse(chain)
  const station=onLine(chain,{ratio:.25})
  return {gap,single,twin,chain,flipped,station}
})
export const view=canvas({draw:()=>Drawing({})})
`
      const snapshot={...preview,revision:'offset-join',files:[{path:'entry.ts',text}]}
      const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
      await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
      const result=await run(pattern,{})
      assert.equal(result.status,'success',JSON.stringify(result))
      if(result.status!=='success')throw Error('Offset join Worker failed')
      const sites=pattern.sourceSites!,uses=result.sourceUses!,outputs=result.sourceOutputs!
      assert.equal(validInspectionSites(sites,result.sourceInspections!),true)
      const output=(name:string)=>outputs.find(o=>o.path.join('.')===name)!
      const shape=(name:string)=>result.canvasGeometry!.find(g=>g.path.join('.')===name)!
      const gap=shape('gap'),chain=shape('chain'),flipped=shape('flipped')
      assert.ok(gap.kind==='offsetLine'&&chain.kind==='joinedPath'&&chain.offsetDerived)
      assert.ok(flipped.kind==='joinedPath'&&flipped.offsetDerived)
      assert.deepEqual(chain.segments,gap.segments)
      assert.equal(chain.length,gap.length);assert.equal(flipped.length,chain.length)
      assert.ok(Math.abs(chain.length-94.91516722399469)<1e-9)
      assert.ok(!JSON.stringify(result).includes('nativeRef'))
      const single=output('single'),twin=output('twin'),target=output('chain')
      // A fixed join call identifies its concrete kind through the operation; only dynamic reverse records pathKind.
      assert.equal(target.pathKind,undefined);assert.equal(output('flipped').pathKind,'joinedPath');assert.notEqual(single.site,twin.site)
      const call=sites.calls.find(c=>c.id===target.site)!
      assert.equal(call.operation,'join')
      assert.equal(call.arguments.find(a=>a.role==='paths[0]')?.referenceKind,'path')
      for(const [consumer,role,producer] of [[single,'paths[0]',output('gap')],[target,'paths[0]',single],[output('flipped'),'path',target],[output('station'),'path',target]] as const){
        assert.equal(uses.find(u=>u.target.site===consumer.site&&u.role===role)?.input?.site,producer.site)
      }
      assert.ok(referenceCopyExpressions(sites,snapshot,entry,auth(snapshot),'entry.ts',text.indexOf('return {'),target,uses).some(c=>c.expression==='chain'))
      assert.ok(referencePickExpressions(sites,snapshot,entry,auth(snapshot),call.id,'paths[0]',twin,uses).some(c=>c.expression==='twin'))
      const edit=planSourceEdit(sites,snapshot,entry,auth(snapshot),call.id,'paths[0]','twin')!
      const changed={...snapshot,revision:'offset-join-pick',files:[{path:'entry.ts',text:text.slice(0,edit.range.start)+edit.newText+text.slice(edit.range.end)}]}
      const next=await preparePattern(changed,entry,auth(changed),{canvasPreview:true})
      await page.evaluate(a=>window.patternTest.reset(a,5000),auth(changed))
      const picked=await run(next,{})
      assert.equal(picked.status,'success',JSON.stringify(picked))
      if(picked.status!=='success')throw Error('Offset join pick failed')
      assert.deepEqual(picked.canvasGeometry,result.canvasGeometry)
      for(const choice of [single,twin]){
        assert.equal(verifyReferenceProposal(sites,next.sourceSites!,edit,call,'paths[0]',choice,uses,picked.sourceOutputs!,picked.sourceUses!),choice===twin)
      }
    }
    // Plain native measurements are inspectable through the real numeric
    // binding lane; separate equal-valued part frames are not conflated.
    const measureText=`import {canvas,definePart,point,segment,polar,arc,onLine,distance,angle,pathDistance,tangentAngle,spreadAngle} from '@nuinuicad/sdk'
const Piece=definePart(({width}:{width:number})=>{
  const a=point(0,0)
  const b=point(width,0)
  const edge=segment(a,b)
  const d=distance(a,b)
  const theta=angle(a,point(0,3))
  const path=arc(a,width,0,90)
  const probe=onLine(path,{ratio:.5})
  const routed=pathDistance(path,path.start,probe)
  const tangent=tangentAngle(path,probe)
  const calculated=polar(a,theta,d+routed)
  const inline=polar(a,tangentAngle(path,probe),1)
  const radius=50,chordLength=width*2.5
  const central=spreadAngle({length:radius,spread:chordLength})
  const sector=arc(a,radius,0,central)
  const chord=segment(point(radius,0),polar(a,central,radius))
  for(let i=0;i<2;i++)spreadAngle(radius,chordLength)
  return {edge,path,calculated,inline,sector,chord}
})
const Drawing=definePart(()=>({first:Piece({width:10}),second:Piece({width:20})}))
export const view=canvas({draw:()=>Drawing({})})
`
    const measureSnapshot={...preview,revision:'scalar-measure-preview',files:[{path:'entry.ts',text:measureText}]}
    const measurePattern=await preparePattern(measureSnapshot,entry,auth(measureSnapshot),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(measureSnapshot))
    const measured=await run(measurePattern,{})
    assert.equal(measured.status,'success',JSON.stringify(measured))
    if(measured.status!=='success')throw Error('measurement Worker failed')
    assert.equal(validBindingInspectionSites(measurePattern.sourceSites!,measured.bindingInspections!),true)
    const measSites=measurePattern.sourceSites!, measOutputs=measured.sourceOutputs!
    const queryMeasurement=(name:string,part:string)=>{
      const binding=measSites.bindings!.find(b=>b.inspectionName===name)!
      const selection=measOutputs.find(o=>o.path.join('.')===part+'.edge')!
      const q=inspectSourceEvaluation(measSites,measured.sourceInspections!,{file:binding.file,offset:binding.name.start,start:binding.name.start,end:binding.name.end},measOutputs,selection,measured.bindingInspections)
      assert.equal(q.status,'ok',JSON.stringify(q))
      if(q.status!=='ok')throw Error('numeric inspection missing')
      return Number(q.rows[0]!.copy)
    }
    assert.equal(queryMeasurement('d','first'),10)
    assert.equal(queryMeasurement('d','second'),20)
    assert.equal(queryMeasurement('theta','first'),90)
    assert.ok(Math.abs(queryMeasurement('routed','second')-5*Math.PI)<1e-9)
    assert.ok(Math.abs(queryMeasurement('tangent','first')-135)<1e-9)
    assert.ok(Math.abs(queryMeasurement('tangent','second')-135)<1e-9)
    const measurementCalls=measSites.calls.filter(c=>c.operation==='tangentAngle')
    assert.equal(measurementCalls.length,2)
    assert.equal(validInspectionSites(measSites,measured.sourceInspections!),true)
    const scalarUses=measured.sourceUses!.filter(u=>u.target.projection==='scalar')
    assert.ok(scalarUses.length>0)
    assert.ok(measOutputs.every(o=>measSites.calls.find(c=>c.id===o.site)?.operation!=='tangentAngle'))
    for(const call of measurementCalls){
      const selections:SourceInspection[]=measured.sourceInspections!.filter(r=>r.target.site===call.id&&r.role==='result')
      assert.equal(selections.length,2)
      assert.notEqual(selections[0]!.target.instance,selections[1]!.target.instance)
      assert.equal(inspectSourceEvaluation(measSites,measured.sourceInspections!,{file:call.file,offset:call.call.start,start:call.call.start,end:call.call.end},measOutputs).status,'ambiguous')
      for(const part of ['first','second']){
        const selection=measOutputs.find(o=>o.path.join('.')===part+'.edge')!
        const q=inspectSourceEvaluation(measSites,measured.sourceInspections!,{file:call.file,offset:call.call.start,start:call.call.start,end:call.call.end},measOutputs,selection,measured.bindingInspections)
        assert.equal(q.status,'ok',JSON.stringify(q))
        if(q.status==='ok'){assert.equal(q.path,undefined);assert.equal(q.rows[0]!.unit,'deg');assert.ok(Math.abs(Number(q.rows[0]!.copy)-135)<1e-9)}
      }
    }
    assert.equal(matchingScalarLedgers(measured.sourceUses,measured.sourceInspections),true)
    const omitted=scalarUses[0]!
    assert.equal(completeScalarRosters(measSites,measured.sourceUses!.filter(u=>u!==omitted),false),false)
    assert.equal(matchingScalarLedgers(measured.sourceUses!.filter(u=>u!==omitted),measured.sourceInspections),false)
    const scalarReceipt=measured.sourceInspections!.find(r=>r.target.projection==='scalar')!
    assert.equal(validInspectionSites(measSites,measured.sourceInspections!.filter(r=>r!==scalarReceipt)),false)
    assert.equal(validInspectionSites(measSites,[...measured.sourceInspections!,scalarReceipt]),false)
    assert.equal(validInspectionSites(measSites,measured.sourceInspections!.map(r=>r===scalarReceipt?{...r,target:{...r.target,projection:'result'}}:r)),false)
    const replayScalar=async(reply:typeof measured)=>{
      const session=new PatternSession(()=>auth(measureSnapshot),()=>({run:async()=>reply,dispose:()=>{}}),5000)
      const result=await session.run(measurePattern,new Uint8Array(wasm),{})
      assert.equal(result.status,'success')
      if(result.status!=='success')throw Error('scalar replay rejected geometry')
      return result
    }
    const [namedAngle,loopAngle]=measSites.calls.filter(c=>c.operation==='spreadAngle')
    assert.ok(namedAngle&&loopAngle)
    const angleUses=scalarUses.filter(u=>u.target.site===namedAngle.id)
    assert.deepEqual(angleUses.map(u=>[u.role,u.numeric?.operand,u.input]),[['length',50,undefined],['spread',25,undefined],['length',50,undefined],['spread',50,undefined]])
    assert.deepEqual(scalarUses.filter(u=>u.target.site===loopAngle.id&&u.role==='length').map(u=>u.target.ordinal),[0,1,0,1])
    const selectedSector=measOutputs.find(o=>o.path.join('.')==='second.sector')!
    const inspectAngle=(span:{start:number;end:number})=>inspectSourceEvaluation(measSites,measured.sourceInspections!,{file:'entry.ts',offset:span.start,...span},measOutputs,selectedSector,measured.bindingInspections)
    assert.equal(inspectAngle(loopAngle.call).status,'ambiguous')
    for(const span of [namedAngle.call,measSites.bindings!.find(b=>b.inspectionName==='central')!.name]){
      assert.deepEqual(inspectAngle(span),{status:'ok',rows:[{role:'result',value:'60.00000000000001',copy:'60.00000000000001',unit:'deg'}]})
    }
    for(const arg of namedAngle.arguments){
      assert.equal(inspectReferencePick(measSites,measureSnapshot,entry,auth(measureSnapshot),'entry.ts',arg.value),undefined)
      assert.deepEqual(inspectAngle(arg.value),{status:'ok',rows:[{role:arg.role,value:'50',copy:'50',unit:'mm'}]})
    }
    const census=measured.spreadAngleInvocations!
    assert.equal(census.length,6)
    const isSecondAngle=(item:Pick<SourceInspection,'target'>)=>item.target.site===namedAngle.id&&item.target.instance===selectedSector.instance
    const keep=(item:Pick<SourceInspection,'target'>)=>item.target.site!==namedAngle.id||isSecondAngle(item)
    const actual=census.find(isSecondAngle)!
    assert.deepEqual([actual.length,actual.spread,actual.result],[50,50,60.00000000000001])
    const inspectNamed=(reply:typeof measured,selected?:typeof selectedSector)=>inspectSourceEvaluation(measSites,reply.sourceInspections,
      {file:'entry.ts',offset:namedAngle.call.start,...namedAngle.call},reply.sourceOutputs!,selected,reply.bindingInspections)
    assert.equal(inspectNamed(measured).status,'ambiguous')
    const absent={...measured};delete absent.spreadAngleInvocations
    const uses=measured.sourceUses!,rows=measured.sourceInspections!
    const rejectAngle=async(reply:typeof measured)=>{
      const safe=await replayScalar(reply)
      assert.deepEqual(safe.canvasGeometry,measured.canvasGeometry)
      assert.deepEqual(safe.sourceOutputs,measOutputs)
      assert.ok(safe.sourceUses?.some(u=>u.target.projection==='scalar'&&u.input))
      assert.ok(safe.sourceInspections?.some(r=>r.target.projection==='scalar'&&r.value.kind==='point'))
      assert.ok(!safe.sourceUses?.some(u=>u.target.site===namedAngle.id))
      assert.equal(inspectNamed(safe,selectedSector).status,'not-executed')
      assert.equal(inspectNamed(safe).status,'not-executed')
    }
    await rejectAngle({...measured,
      sourceUses:uses.map(u=>isSecondAngle(u)?{...u,numeric:{...u.numeric!,result:90}}:u),
      sourceInspections:rows.map(r=>isSecondAngle(r)&&r.role==='result'?{...r,value:{kind:'number',value:90}}:r)})
    await rejectAngle({...measured,sourceUses:uses.filter(keep),sourceInspections:rows.filter(keep)})
    await rejectAngle({...measured,
      sourceUses:uses.map(u=>isSecondAngle(u)?{...u,numeric:{...u.numeric!,operand:40}}:u),
      sourceInspections:rows.map(r=>isSecondAngle(r)&&r.role!=='result'?{...r,value:{kind:'number',value:40}}:r)})
    await rejectAngle({...measured,sourceUses:[...uses,...uses.filter(isSecondAngle)],
      sourceInspections:[...rows,...rows.filter(isSecondAngle)]})
    await rejectAngle({...measured,sourceUses:uses.filter(u=>!isSecondAngle(u)||u.role!=='length'),
      sourceInspections:rows.filter(r=>!isSecondAngle(r)||r.role!=='length')})
    await rejectAngle(absent)
    for(const replacement of [census.slice(1),[...census,actual],...[
      {...actual,length:NaN},{...actual,spread:101},{...actual,result:90},
      {...actual,target:{...actual.target,site:'unknown'}},{...actual,target:{...actual.target,ordinal:1}},
      {...actual,target:{...actual.target,frames:[]}},
    ].map(changed=>census.map(c=>c===actual?changed:c))]){
      await rejectAngle({...measured,spreadAngleInvocations:replacement})
    }
    const firstAngle=angleUses[0]!
    for(const replacement of [{...firstAngle,input:selectedSector},{...firstAngle,numeric:{operand:49,result:60}},{...firstAngle,target:{...firstAngle.target,frames:selectedSector.frames}}]){
      const forged=await replayScalar({...measured,sourceUses:measured.sourceUses!.map(u=>u===firstAngle?replacement:u)})
      assert.ok(!forged.sourceInspections?.some(r=>r.target.site===namedAngle.id))
    }
    const checkSector=(geometry:readonly CanvasGeometry[],angle:number,x:number,y:number)=>{
      const sector=geometry.find(g=>g.path.join('.')==='second.sector'),chord=geometry.find(g=>g.path.join('.')==='second.chord')
      assert.ok(sector?.kind==='arc'&&chord?.kind==='segment')
      assert.ok(Math.abs(sector.length-50*angle*Math.PI/180)<1e-9)
      for(const end of [sector.end,chord.end])assert.ok(Math.abs(end.x-x)<1e-9&&Math.abs(end.y-y)<1e-9)
    }
    checkSector(measured.canvasGeometry!,60,25,25*Math.sqrt(3))
    const scalarInvocation=scalarUses[0]!.target
    const missingInvocation=measured.sourceUses!.filter(u=>!(u.target.site===scalarInvocation.site&&u.target.instance===scalarInvocation.instance&&u.target.ordinal===scalarInvocation.ordinal))
    const incomplete=await replayScalar({...measured,sourceUses:missingInvocation})
    assert.ok(incomplete.sourceOutputs?.length)
    assert.equal(incomplete.sourceUses?.some(u=>u.target.projection==='scalar'),false)
    assert.equal(incomplete.sourceInspections?.some(r=>r.target.projection==='scalar'),false)
    const forgedPath=measOutputs.find(o=>o.path.join('.')==='first.edge')!
    const pointUse=scalarUses.find(u=>measSites.calls.find(c=>c.id===u.target.site)?.operation==='distance'&&u.role==='point1')!
    const arcSlot=measured.sourceInspections!.find(r=>r.target.projection==='scalar'&&r.role==='path'&&r.value.kind==='path'&&r.value.pathKind==='arc')!
    const edgeReceipt=measured.sourceInspections!.find(r=>r.target.site===forgedPath.site&&r.target.instance===forgedPath.instance&&r.role==='result')!
    const otherArcSlot=measured.sourceInspections!.find(r=>r.target.site===arcSlot.target.site&&r.target.instance!==arcSlot.target.instance&&r.role==='path')!
    assert.ok(arcSlot&&edgeReceipt&&otherArcSlot)
    for(const different of [edgeReceipt.value,otherArcSlot.value]){
      const forged=await replayScalar({...measured,sourceInspections:measured.sourceInspections!.map(r=>r===arcSlot?{...r,value:different}:r)})
      assert.ok(forged.sourceOutputs?.length)
      assert.equal(forged.sourceUses?.some(u=>u.target.projection==='scalar'),false)
      assert.equal(forged.sourceInspections?.some(r=>r.target.projection==='scalar'),false)
      assert.ok(forged.bindingInspections?.length)
    }
    const wrongKind=await replayScalar({...measured,sourceUses:measured.sourceUses!.map(u=>u===pointUse?{...u,input:forgedPath}:u)})
    assert.equal(wrongKind.sourceOutputs,undefined)
    // Treat the typed union as untrusted at the host boundary: a scalar
    // measurement must not be fabricated into a rendered Point receipt.
    const fakeOutput={...scalarInvocation,path:['first','edge']} as unknown as typeof forgedPath
    const fake=await replayScalar({...measured,sourceOutputs:[...measOutputs.filter(o=>o!==forgedPath),fakeOutput]})
    assert.equal(fake.sourceOutputs,undefined)
    const calculated=measured.canvasGeometry!.find(g=>g.path.join('.')==='second.calculated')
    assert.equal(calculated?.kind,'point')
    if(calculated?.kind==='point')assert.ok(Math.abs(calculated.point.y-(20+5*Math.PI))<1e-9)
    const changedMeasure={...measureSnapshot,revision:'scalar-measure-changed',files:[{path:'entry.ts',text:measureText.replace('width:20','width:30')}]}
    const changedMeasurePattern=await preparePattern(changedMeasure,entry,auth(changedMeasure),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(changedMeasure))
    const measuredAfter=await run(changedMeasurePattern,{})
    assert.equal(measuredAfter.status,'success')
    if(measuredAfter.status!=='success')throw Error('measurement edit failed')
    checkSector(measuredAfter.canvasGeometry!,97.18075578145829,-6.25,49.607837082461074)
    const afterPoint=measuredAfter.canvasGeometry!.find(g=>g.path.join('.')==='second.calculated')
    assert.equal(afterPoint?.kind,'point')
    if(afterPoint?.kind==='point')assert.ok(Math.abs(afterPoint.point.y-(30+7.5*Math.PI))<1e-9)
    // Occupied path and point picks consume genuine measurement operands.
    // Reentrant named getter performs an actual nested call: even when the
    // numerical result coincides, it cannot overwrite outer operand identity.
    const pickMeasureText=`import {canvas,definePart,point,segment,polyline,offset,distance,pathDistance} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const a=point(0,0), b=point(10,0), c=point(0,10), d=point(20,0)
  const edge=segment(a,b)
  const other=polyline([a,c,b])
  const length=pathDistance(edge,a,b)
  const straight=distance(a,b)
  let reads=0
  const nested=distance({get point1(){reads++;distance(b,d);return a},get point2(){reads++;return b}})
  const observed=point(reads,nested)
  const measured=offset(a,length,straight)
  const repeated=[a,b].map(p=>distance(p,d))
  return {a,b,c,d,edge,other,observed,measured,repeated}
})
export const view=canvas({draw:()=>Drawing({})})
`
    const pmSnapshot={...preview,revision:'scalar-pick-preview',files:[{path:'entry.ts',text:pickMeasureText}]}
    const pmPattern=await preparePattern(pmSnapshot,entry,auth(pmSnapshot),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(pmSnapshot))
    const pmRun=await run(pmPattern,{})
    assert.equal(pmRun.status,'success',JSON.stringify(pmRun))
    if(pmRun.status!=='success')throw Error('scalar pick Worker failed')
    const pmSites=pmPattern.sourceSites!,pmOutputs=pmRun.sourceOutputs!,pmUses=pmRun.sourceUses!,pmInspections=pmRun.sourceInspections!
    assert.equal(validInspectionSites(pmSites,pmInspections),true)
    const observed=pmRun.canvasGeometry!.find(g=>g.path.join('.')==='observed')
    assert.ok(observed?.kind==='point');assert.deepEqual(observed.point,{x:2,y:10})
    const byText=(text:string)=>pmSites.calls.find(c=>pickMeasureText.slice(c.call.start,c.call.end)===text)!
    const reentrant=pmSites.calls.find(c=>c.operation==='distance'&&pickMeasureText.slice(c.call.start,c.call.end).startsWith('distance({get point1'))!
    assert.ok(reentrant)
    const nestedSlots=pmUses.filter(u=>u.target.site===reentrant.id)
    assert.equal(nestedSlots.length,2)
    assert.equal(nestedSlots.find(u=>u.role==='point1')?.input?.site,pmOutputs.find(o=>o.path.join('.')==='a')?.site)
    assert.equal(nestedSlots.find(u=>u.role==='point2')?.input?.site,pmOutputs.find(o=>o.path.join('.')==='b')?.site)
    const repeatedCall=byText('distance(p,d)')
    assert.deepEqual(pmUses.filter(u=>u.target.site===repeatedCall.id&&u.role==='point1').map(u=>u.target.ordinal),[0,1])
    for(const [callText,role,path,expected] of [['pathDistance(edge,a,b)','path','other',10+10*Math.SQRT2],['distance(a,b)','point2','c',10]] as const){
      const call=byText(callText), selected=pmOutputs.find(o=>o.path.join('.')===path)!
      assert.ok(call&&selected)
      assert.ok(referencePickExpressions(pmSites,pmSnapshot,entry,auth(pmSnapshot),call.id,role,selected,pmUses).some(c=>c.expression===path))
      const edit=planSourceEdit(pmSites,pmSnapshot,entry,auth(pmSnapshot),call.id,role,path)!
      assert.ok(edit)
      const newSnapshot={...pmSnapshot,revision:'scalar-proposal-'+role,files:[{path:'entry.ts',text:pickMeasureText.slice(0,edit.range.start)+edit.newText+pickMeasureText.slice(edit.range.end)}]}
      const newPattern=await preparePattern(newSnapshot,entry,auth(newSnapshot),{canvasPreview:true})
      await page.evaluate(a=>window.patternTest.reset(a,5000),auth(newSnapshot))
      const newRun=await run(newPattern,{})
      assert.equal(newRun.status,'success',JSON.stringify(newRun))
      if(newRun.status!=='success')throw Error('scalar proposal failed')
      assert.equal(verifyReferenceProposal(pmSites,newPattern.sourceSites!,edit,call,role,selected,pmUses,newRun.sourceOutputs!,newRun.sourceUses!),true)
      const targetSite=newPattern.sourceSites!.calls.find(c=>c.operation===call.operation&&c.call.start===call.call.start)!
      const actual=newRun.sourceInspections!.find(r=>r.target.site===targetSite.id&&r.role==='result')!
      assert.equal(actual.value.kind,'number');if(actual.value.kind==='number')assert.ok(Math.abs(actual.value.value-expected)<1e-9)
      const lost=newRun.sourceUses!.find(u=>u.target.site===targetSite.id&&u.role!==role)!
      assert.equal(verifyReferenceProposal(pmSites,newPattern.sourceSites!,edit,call,role,selected,pmUses,newRun.sourceOutputs!,newRun.sourceUses!.filter(u=>u!==lost)),false)
      const slot=newRun.sourceUses!.find(u=>u.target.site===targetSite.id&&u.role===role)!
      assert.equal(verifyReferenceProposal(pmSites,newPattern.sourceSites!,edit,call,role,selected,pmUses,newRun.sourceOutputs!,[...newRun.sourceUses!,slot]),false)
    }
    // #3544: the fresh scalar multi-slot proposal must carry the entire
    // actual invocation roster, including the operand that was not picked.
    const scalarInsertAt=pickMeasureText.indexOf('  return {')
    const addition='  const freshScalar=pathDistance(other,a,c)\n'
    const insertedScalar={...pmSnapshot,revision:'scalar-fresh-proof',files:[{path:'entry.ts',text:pickMeasureText.slice(0,scalarInsertAt)+addition+pickMeasureText.slice(scalarInsertAt)}]}
    const insertedPattern=await preparePattern(insertedScalar,entry,auth(insertedScalar),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(insertedScalar))
    const insertedRun=await run(insertedPattern,{})
    assert.equal(insertedRun.status,'success',JSON.stringify(insertedRun))
    if(insertedRun.status!=='success')throw Error('fresh scalar proposal failed')
    const freshCall=insertedPattern.sourceSites!.calls.find(c=>c.operation==='pathDistance'&&c.call.start>=scalarInsertAt)!
    const scalarInsertion={file:'entry.ts',range:{start:scalarInsertAt,end:scalarInsertAt},oldText:'',newText:addition}
    const otherPath=pmOutputs.find(o=>o.path.join('.')==='other')!,pointC=pmOutputs.find(o=>o.path.join('.')==='c')!
    const freshPicks=[{role:'path',selected:otherPath},{role:'point2',selected:pointC}]
    assert.equal(verifyFreshReferenceProposal(pmSites,insertedPattern.sourceSites!,scalarInsertion,freshCall.call,'pathDistance',freshPicks,insertedRun.sourceOutputs!,insertedRun.sourceUses!),true)
    const lostFresh=insertedRun.sourceUses!.find(u=>u.target.site===freshCall.id&&u.role==='point1')!
    assert.equal(verifyFreshReferenceProposal(pmSites,insertedPattern.sourceSites!,scalarInsertion,freshCall.call,'pathDistance',freshPicks,insertedRun.sourceOutputs!,insertedRun.sourceUses!.filter(u=>u!==lostFresh)),false)
    assert.equal(verifyFreshReferenceProposal(pmSites,insertedPattern.sourceSites!,scalarInsertion,freshCall.call,'pathDistance',[{role:'path',selected:pointC},freshPicks[1]!],insertedRun.sourceOutputs!,insertedRun.sourceUses!),false)
    const oldScalar=byText('pathDistance(edge,a,b)')
    const oldPathEdit=planSourceEdit(pmSites,pmSnapshot,entry,auth(pmSnapshot),oldScalar.id,'path','other')!
    const oldPointEdit=planSourceEdit(pmSites,pmSnapshot,entry,auth(pmSnapshot),oldScalar.id,'point2','c')!
    const changes=[{role:'path',edit:oldPathEdit},{role:'point2',edit:oldPointEdit}]
    const changedScalarText=[oldPointEdit,oldPathEdit].reduce((text,edit)=>text.slice(0,edit.range.start)+edit.newText+text.slice(edit.range.end),pickMeasureText)
    const erasedScalar={...pmSnapshot,revision:'scalar-erased-proof',files:[{path:'entry.ts',text:changedScalarText}]}
    const erasedScalarPattern=await preparePattern(erasedScalar,entry,auth(erasedScalar),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(erasedScalar))
    const erasedScalarRun=await run(erasedScalarPattern,{})
    assert.equal(erasedScalarRun.status,'success')
    if(erasedScalarRun.status!=='success')throw Error('existing scalar proposal failed')
    const oldScalarUses=pmUses.filter(u=>u.target.site===oldScalar.id)
    const existingPicks=freshPicks.map(p=>({...p,uses:oldScalarUses}))
    assert.equal(verifyExistingReferenceProposal(pmSites,erasedScalarPattern.sourceSites!,oldScalar,changes,existingPicks,erasedScalarRun.sourceOutputs!,erasedScalarRun.sourceUses!),true)
    assert.equal(verifyExistingReferenceProposal(pmSites,erasedScalarPattern.sourceSites!,oldScalar,changes,existingPicks.map(p=>({...p,uses:oldScalarUses.filter(u=>u.role!=='point1')})),erasedScalarRun.sourceOutputs!,erasedScalarRun.sourceUses!),false,'unpicked operand remains in complete precursor census')
    // Intersection returns an actual editable Point, with the actual two
    // Path operands and native candidate options (not screen coordinates).
    const intersectionText=`import {canvas,definePart,point,segment,intersection} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const line=segment(point(0,0),point(10,0))
  const vertical=segment(point(5,-5),point(5,5))
  const alternative=segment(point(8,-5),point(8,5))
  const crossing=intersection(line,vertical,{index:0,extensions:false})
  const dependent=segment(crossing,point(10,8))
  return {line,vertical,alternative,crossing,dependent}
})
export const view=canvas({draw:()=>Drawing({})})
`
    const crossSnapshot={...preview,revision:'intersection-preview',files:[{path:'entry.ts',text:intersectionText}]}
    const crossPattern=await preparePattern(crossSnapshot,entry,auth(crossSnapshot),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(crossSnapshot))
    const crossRun=await run(crossPattern,{})
    assert.equal(crossRun.status,'success',JSON.stringify(crossRun))
    if(crossRun.status!=='success')throw Error('intersection Worker failed')
    const crossSites=crossPattern.sourceSites!,crossOutputs=crossRun.sourceOutputs!,crossUses=crossRun.sourceUses!,crossInspections=crossRun.sourceInspections!
    const crossSite=crossSites.calls.find(c=>c.operation==='intersection')!,crossOutput=crossOutputs.find(o=>o.path.join('.')==='crossing')!
    assert.equal(validInspectionSites(crossSites,crossInspections),true)
    assert.deepEqual(crossSite.arguments.filter(a=>a.referenceKind).map(a=>[a.role,a.referenceKind]),[['line1','path'],['line2','path']])
    for(const [role,value] of [['index','0'],['extensions','false']] as const){
      const span=crossSite.arguments.find(a=>a.role===role)!.value
      assert.deepEqual(inspectSourceEvaluation(crossSites,crossInspections,{file:'entry.ts',offset:span.start,start:span.start,end:span.end},crossOutputs,crossOutput),
        {status:'ok',rows:[{role,value,copy:value,unit:'none'}],path:['crossing']})
    }
    assert.equal(crossUses.find(u=>u.target.site===crossSite.id&&u.role==='line2')?.input?.site,crossOutputs.find(o=>o.path.join('.')==='vertical')?.site)
    const replacement=crossOutputs.find(o=>o.path.join('.')==='alternative')!
    assert.ok(referencePickExpressions(crossSites,crossSnapshot,entry,auth(crossSnapshot),crossSite.id,'line2',replacement,crossUses).some(c=>c.expression==='alternative'))
    const crossEdit=planSourceEdit(crossSites,crossSnapshot,entry,auth(crossSnapshot),crossSite.id,'line2','alternative')!
    const changedCross={...crossSnapshot,revision:'intersection-pick',files:[{path:'entry.ts',text:intersectionText.slice(0,crossEdit.range.start)+crossEdit.newText+intersectionText.slice(crossEdit.range.end)}]}
    const changedCrossPattern=await preparePattern(changedCross,entry,auth(changedCross),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(changedCross))
    const crossAfter=await run(changedCrossPattern,{})
    assert.equal(crossAfter.status,'success',JSON.stringify(crossAfter))
    if(crossAfter.status!=='success')throw Error('intersection pick failed')
    assert.equal(verifyReferenceProposal(crossSites,changedCrossPattern.sourceSites!,crossEdit,crossSite,'line2',replacement,crossUses,crossAfter.sourceOutputs!,crossAfter.sourceUses!),true)
    const newPoint=crossAfter.canvasGeometry!.find(g=>g.path.join('.')==='crossing'),newDependent=crossAfter.canvasGeometry!.find(g=>g.path.join('.')==='dependent')
    assert.ok(newPoint?.kind==='point');assert.deepEqual(newPoint.point,{x:8,y:0})
    assert.ok(newDependent?.kind==='segment');assert.deepEqual(newDependent.start,{x:8,y:0})
    const tangentText=`import {canvas,definePart,point,arc,commonTangent} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const first=arc(point(0,0),5),second=arc(point(20,0),5),alternative=arc(point(30,0),5)
  const tangent=commonTangent(first,second,{kind:'external',side:'left'})
  return {first,second,alternative,tangent}
})
export const view=canvas({draw:()=>Drawing({})})
`
    const tangentSnapshot={...preview,revision:'common-tangent-preview',files:[{path:'entry.ts',text:tangentText}]}
    const tangentPattern=await preparePattern(tangentSnapshot,entry,auth(tangentSnapshot),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(tangentSnapshot))
    const tangentRun=await run(tangentPattern,{})
    assert.equal(tangentRun.status,'success',JSON.stringify(tangentRun))
    if(tangentRun.status!=='success')throw Error('common tangent Worker failed')
    const tangentSites=tangentPattern.sourceSites!,tangentOutputs=tangentRun.sourceOutputs!,tangentUses=tangentRun.sourceUses!,tangentInspections=tangentRun.sourceInspections!
    const tangentSite=tangentSites.calls.find(c=>c.operation==='commonTangent')!,tangentOutput=tangentOutputs.find(o=>o.path.join('.')==='tangent')!
    assert.equal(validInspectionSites(tangentSites,tangentInspections),true)
    for(const [role,value] of [['kind','external'],['side','left']] as const){
      const span=tangentSite.arguments.find(a=>a.role===role)!.value
      assert.deepEqual(inspectSourceEvaluation(tangentSites,tangentInspections,{file:'entry.ts',offset:span.start,start:span.start,end:span.end},tangentOutputs,tangentOutput),{status:'ok',rows:[{role,value,copy:value,unit:'none'}],path:['tangent']})
    }
    const wrongChoice=tangentInspections.map(r=>r.target.site===tangentSite.id&&r.role==='kind'?{...r,value:{kind:'choice',value:'left'}}:r)
    assert.equal(validInspectionSites(tangentSites,wrongChoice as typeof tangentInspections),false)
    const tangentReplacement=tangentOutputs.find(o=>o.path.join('.')==='alternative')!
    assert.ok(referencePickExpressions(tangentSites,tangentSnapshot,entry,auth(tangentSnapshot),tangentSite.id,'second',tangentReplacement,tangentUses).some(c=>c.expression==='alternative'))
    const tangentEdit=planSourceEdit(tangentSites,tangentSnapshot,entry,auth(tangentSnapshot),tangentSite.id,'second','alternative')!
    const changedTangent={...tangentSnapshot,revision:'common-tangent-pick',files:[{path:'entry.ts',text:tangentText.slice(0,tangentEdit.range.start)+tangentEdit.newText+tangentText.slice(tangentEdit.range.end)}]}
    const changedTangentPattern=await preparePattern(changedTangent,entry,auth(changedTangent),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(changedTangent))
    const tangentAfter=await run(changedTangentPattern,{})
    assert.equal(tangentAfter.status,'success',JSON.stringify(tangentAfter))
    if(tangentAfter.status!=='success')throw Error('common tangent pick failed')
    assert.equal(verifyReferenceProposal(tangentSites,changedTangentPattern.sourceSites!,tangentEdit,tangentSite,'second',tangentReplacement,tangentUses,tangentAfter.sourceOutputs!,tangentAfter.sourceUses!),true)
    const newTangent=tangentAfter.canvasGeometry!.find(g=>g.path.join('.')==='tangent')
    assert.ok(newTangent?.kind==='segment');assert.deepEqual(newTangent.end,{x:30,y:5})
    const offsetText=`import {canvas,definePart,point,segment,bezier,tangentOffset} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const a=point(0,0),b=point(10,0),base=point(5,0)
  const line=segment(a,b),alternative=segment(point(5,-5),point(5,5))
  const displaced=tangentOffset(line,base,{distance:2,angle:45})
  const curve=bezier(a,b,{startAngle:90,startLength:10,endAngle:270,endLength:10})
  const side=tangentOffset({line:curve,base:point(5,7.5),distance:1,curveSide:'convex'})
  return {line,alternative,base,displaced,curve,side}
})
export const view=canvas({draw:()=>Drawing({})})
`
    const offsetSnapshot={...preview,revision:'tangent-offset-preview',files:[{path:'entry.ts',text:offsetText}]}
    const offsetPattern=await preparePattern(offsetSnapshot,entry,auth(offsetSnapshot),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(offsetSnapshot))
    const offsetRun=await run(offsetPattern,{})
    assert.equal(offsetRun.status,'success',JSON.stringify(offsetRun))
    if(offsetRun.status!=='success')throw Error('tangent offset Worker failed')
    const offsetSites=offsetPattern.sourceSites!,offsetOutputs=offsetRun.sourceOutputs!,offsetUses=offsetRun.sourceUses!,offsetInspections=offsetRun.sourceInspections!
    const offsetCall=offsetSites.calls.find(c=>c.operation==='tangentOffset'&&c.arguments.some(a=>a.role==='angle'))!,offsetOutput=offsetOutputs.find(o=>o.path.join('.')==='displaced')!
    const sideCall=offsetSites.calls.find(c=>c.operation==='tangentOffset'&&c.arguments.some(a=>a.role==='curveSide'))!,sideOutput=offsetOutputs.find(o=>o.path.join('.')==='side')!
    assert.equal(validInspectionSites(offsetSites,offsetInspections),true)
    for(const [call,output,role,value,unit] of [[offsetCall,offsetOutput,'angle','45','deg'],[sideCall,sideOutput,'curveSide','convex','none']] as const){
      const span=call.arguments.find(a=>a.role===role)!.value
      assert.deepEqual(inspectSourceEvaluation(offsetSites,offsetInspections,{file:'entry.ts',offset:span.start,start:span.start,end:span.end},offsetOutputs,output),{status:'ok',rows:[{role,value,copy:value,unit}],path:output.path})
    }
    const mode=offsetInspections.find(r=>r.target.site===sideCall.id&&r.role==='curveSide')!
    assert.equal(validInspectionSites(offsetSites,offsetInspections.filter(r=>r!==mode)),false)
    assert.equal(validInspectionSites(offsetSites,[...offsetInspections,{...mode,role:'angle',value:{kind:'number',value:0}}]),false)
    const segmentReceipt=offsetInspections.find(r=>r.target.site===offsetCall.id&&r.role==='line')!
    assert.equal(validInspectionSites(offsetSites,offsetInspections.map(r=>r.target.site===sideCall.id&&r.role==='line'?{...r,value:segmentReceipt.value}:r)),false)
    const replacementLine=offsetOutputs.find(o=>o.path.join('.')==='alternative')!
    assert.ok(referencePickExpressions(offsetSites,offsetSnapshot,entry,auth(offsetSnapshot),offsetCall.id,'line',replacementLine,offsetUses).some(c=>c.expression==='alternative'))
    const offsetEdit=planSourceEdit(offsetSites,offsetSnapshot,entry,auth(offsetSnapshot),offsetCall.id,'line','alternative')!
    const changedOffset={...offsetSnapshot,revision:'tangent-offset-pick',files:[{path:'entry.ts',text:offsetText.slice(0,offsetEdit.range.start)+offsetEdit.newText+offsetText.slice(offsetEdit.range.end)}]}
    const changedOffsetPattern=await preparePattern(changedOffset,entry,auth(changedOffset),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(changedOffset))
    const offsetAfter=await run(changedOffsetPattern,{})
    assert.equal(offsetAfter.status,'success',JSON.stringify(offsetAfter))
    if(offsetAfter.status!=='success')throw Error('tangent offset pick failed')
    assert.equal(verifyReferenceProposal(offsetSites,changedOffsetPattern.sourceSites!,offsetEdit,offsetCall,'line',replacementLine,offsetUses,offsetAfter.sourceOutputs!,offsetAfter.sourceUses!),true)
    const displaced=offsetAfter.canvasGeometry!.find(g=>g.path.join('.')==='displaced')
    assert.ok(displaced?.kind==='point');assert.ok(Math.abs(displaced.point.x-(5-Math.SQRT2))<1e-9&&Math.abs(displaced.point.y-Math.SQRT2)<1e-9)
    const featureText=`import {canvas,definePart,point,segment,bezier,bezierExtremePoint,bezierBulgePoint} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const a=point(0,0),b=point(10,0),curve=bezier(a,b,{startAngle:90,startLength:10,endAngle:270,endLength:10})
  const alternative=bezier(point(20,0),point(30,0),{startAngle:90,startLength:8,endAngle:270,endLength:8})
  const wrong=segment(a,b)
  const extreme=bezierExtremePoint(curve,{direction:450,segmentIndex:0})
  const bulge=bezierBulgePoint(alternative)
  return {curve,alternative,wrong,extreme,bulge}
})
export const view=canvas({draw:()=>Drawing({})})
`
    const featureSnapshot={...preview,revision:'bezier-feature-preview',files:[{path:'entry.ts',text:featureText}]}
    const featurePattern=await preparePattern(featureSnapshot,entry,auth(featureSnapshot),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(featureSnapshot))
    const featureRun=await run(featurePattern,{})
    assert.equal(featureRun.status,'success',JSON.stringify(featureRun))
    if(featureRun.status!=='success')throw Error('Bezier feature Worker failed')
    const featureSites=featurePattern.sourceSites!,featureOutputs=featureRun.sourceOutputs!,featureUses=featureRun.sourceUses!,featureInspections=featureRun.sourceInspections!
    const extremeCall=featureSites.calls.find(c=>c.operation==='bezierExtremePoint')!,extremeOutput=featureOutputs.find(o=>o.path.join('.')==='extreme')!
    const bulgeCall=featureSites.calls.find(c=>c.operation==='bezierBulgePoint')!
    assert.equal(validInspectionSites(featureSites,featureInspections),true)
    for(const [role,value,unit] of [['direction','450','deg'],['segmentIndex','0','none']] as const){
      const span=extremeCall.arguments.find(a=>a.role===role)!.value
      assert.deepEqual(inspectSourceEvaluation(featureSites,featureInspections,{file:'entry.ts',offset:span.start,start:span.start,end:span.end},featureOutputs,extremeOutput),{status:'ok',rows:[{role,value,copy:value,unit}],path:['extreme']})
    }
    const wrongReceipt=featureInspections.find(r=>r.target.site===featureSites.calls.find(c=>c.operation==='segment')!.id&&r.role==='result')!
    assert.equal(validInspectionSites(featureSites,featureInspections.map(r=>r.target.site===extremeCall.id&&r.role==='source'?{...r,value:wrongReceipt.value}:r)),false)
    assert.equal(validInspectionSites(featureSites,featureInspections.filter(r=>!(r.target.site===bulgeCall.id&&r.role==='segmentIndex'))),false)
    assert.equal(validInspectionSites(featureSites,featureInspections.map(r=>r.target.site===extremeCall.id&&r.role==='segmentIndex'?{...r,value:{kind:'number',value:.5}}:r)),false)
    const replacementCurve=featureOutputs.find(o=>o.path.join('.')==='alternative')!
    assert.ok(referencePickExpressions(featureSites,featureSnapshot,entry,auth(featureSnapshot),extremeCall.id,'source',replacementCurve,featureUses).some(c=>c.expression==='alternative'))
    const featureEdit=planSourceEdit(featureSites,featureSnapshot,entry,auth(featureSnapshot),extremeCall.id,'source','alternative')!
    const changedFeature={...featureSnapshot,revision:'bezier-feature-pick',files:[{path:'entry.ts',text:featureText.slice(0,featureEdit.range.start)+featureEdit.newText+featureText.slice(featureEdit.range.end)}]}
    const changedFeaturePattern=await preparePattern(changedFeature,entry,auth(changedFeature),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(changedFeature))
    const featureAfter=await run(changedFeaturePattern,{})
    assert.equal(featureAfter.status,'success',JSON.stringify(featureAfter))
    if(featureAfter.status!=='success')throw Error('Bezier feature pick failed')
    assert.equal(verifyReferenceProposal(featureSites,changedFeaturePattern.sourceSites!,featureEdit,extremeCall,'source',replacementCurve,featureUses,featureAfter.sourceOutputs!,featureAfter.sourceUses!),true)
    const extreme=featureAfter.canvasGeometry!.find(g=>g.path.join('.')==='extreme')
    assert.ok(extreme?.kind==='point');assert.ok(Math.abs(extreme.point.x-25)<1e-9&&Math.abs(extreme.point.y-6)<1e-9)
    const extractText=`import {canvas,definePart,point,segment,bezier,join,intersection,extract,offsetLine,arc,reverse,pathDistance} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const lead=segment(point(-8,0),point(0,0))
  const curve=bezier(point(0,0),point(12,0),{startAngle:45,startLength:Math.sqrt(32),endAngle:315,endLength:Math.sqrt(32)})
  const source=join([lead,curve])
  const cut=intersection(source,segment(point(6,1),point(6,5)))
  const alternative=intersection(source,segment(point(8,1),point(8,5)))
  const suffix=extract(source,cut,'end')
  const prefix=extract({source,left:'start',right:cut})
  const allowance=offsetLine([segment(point(0,0),point(10,0))],2)
  const chain=join([allowance])
  const mark=point(4,-2)
  const direct=extract(allowance,mark,'end')
  const backward=extract(chain,'end',mark)
  const forward=reverse(backward)
  const measured=pathDistance(backward,backward.start,backward.end)
  const ccw=extract(offsetLine([arc(point(0,0),10,350,400,'counterclockwise')],3),'end','start')
  const cw=extract(offsetLine([arc(point(0,0),10,10,-40,'clockwise')],3),'end','start')
  return {source,cut,alternative,suffix,prefix,allowance,chain,mark,direct,backward,forward,measured,ccw,cw}
})
export const view=canvas({draw:()=>Drawing({})})
`
    const extractSnapshot={...preview,revision:'extract-preview',files:[{path:'entry.ts',text:extractText}]}
    const extractPattern=await preparePattern(extractSnapshot,entry,auth(extractSnapshot),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(extractSnapshot))
    const extractRun=await run(extractPattern,{})
    assert.equal(extractRun.status,'success',JSON.stringify(extractRun))
    if(extractRun.status!=='success')throw Error('extract Worker failed')
    const extractSites=extractPattern.sourceSites!,extractOutputs=extractRun.sourceOutputs!,extractUses=extractRun.sourceUses!,extractInspections=extractRun.sourceInspections!
    const suffixSite=extractSites.calls.find(c=>c.operation==='extract'&&c.arguments.some(a=>a.role==='left'&&a.referenceKind==='point'))!,suffixOutput=extractOutputs.find(o=>o.path.join('.')==='suffix')!
    assert.equal(validInspectionSites(extractSites,extractInspections),true)
    assert.deepEqual((await stats()).traffic,[{requests:1,responses:1}])
    const intervalValue=extractRun.value as {measured:number;backward:{extractionStations:unknown};forward:object}
    assert.equal(intervalValue.measured,6)
    assert.deepEqual(intervalValue.backward.extractionStations,{left:{segmentIndex:0,t:1},right:{segmentIndex:0,t:.4}})
    assert.ok(!Object.hasOwn(intervalValue.forward,'extractionStations'))
    assert.ok(!JSON.stringify(extractRun).includes('nativeRef'))
    const forwardOutput=extractOutputs.find(o=>o.path.join('.')==='forward')!
    for(const [name,parent] of [['direct','allowance'],['backward','chain']] as const){
      const output=extractOutputs.find(o=>o.path.join('.')===name)!
      assert.equal(extractSites.calls.find(c=>c.id===output.site)?.operation,'extract')
      assert.equal(extractUses.find(u=>u.target.site===output.site&&u.role==='source')?.input?.site,extractOutputs.find(o=>o.path.join('.')===parent)!.site)
      assert.ok(referenceCopyExpressions(extractSites,extractSnapshot,entry,auth(extractSnapshot),'entry.ts',extractText.indexOf('return {'),output,extractUses).some(c=>c.expression===name))
      assert.ok(referencePickExpressions(extractSites,extractSnapshot,entry,auth(extractSnapshot),forwardOutput.site,'path',output,extractUses).some(c=>c.expression===name))
      const row:CanvasGeometry|undefined=extractRun.canvasGeometry!.find(g=>g.path.join('.')===name)
      assert.ok(row?.kind==='joinedPath'&&row.offsetDerived&&!row.closed)
      assert.deepEqual(row.measurement,{contributions:[6],reverseSum:name==='backward'})
      assert.ok(!('source' in row)&&!('extractionStations' in row))
    }
    for(const [name,angle] of [['ccw',40],['cw',320]] as const){
      const row:CanvasGeometry|undefined=extractRun.canvasGeometry!.find(g=>g.path.join('.')===name)
      assert.ok(row?.kind==='joinedPath'&&row.measurement?.reverseSum)
      const primitive:CanvasJoinedPrimitive=row.segments[0]!
      assert.ok(primitive.kind==='arc')
      assert.equal(primitive.startAngleDeg,angle)
    }
    const boundSpan=suffixSite.arguments.find(a=>a.role==='right')!.value
    assert.deepEqual(inspectSourceEvaluation(extractSites,extractInspections,{file:'entry.ts',offset:boundSpan.start,start:boundSpan.start,end:boundSpan.end},extractOutputs,suffixOutput),{status:'ok',rows:[{role:'right',value:'end',copy:'end',unit:'none'}],path:['suffix']})
    const invalidBound=extractInspections.map(r=>r.target.site===suffixSite.id&&r.role==='right'?{...r,value:{kind:'choice' as const,value:'left' as const}}:r)
    assert.equal(validInspectionSites(extractSites,invalidBound),false)
    const replacementBound=extractOutputs.find(o=>o.path.join('.')==='alternative')!
    assert.ok(referencePickExpressions(extractSites,extractSnapshot,entry,auth(extractSnapshot),suffixSite.id,'left',replacementBound,extractUses).some(c=>c.expression==='alternative'))
    const extractEdit=planSourceEdit(extractSites,extractSnapshot,entry,auth(extractSnapshot),suffixSite.id,'left','alternative')!
    const changedExtract={...extractSnapshot,revision:'extract-pick',files:[{path:'entry.ts',text:extractText.slice(0,extractEdit.range.start)+extractEdit.newText+extractText.slice(extractEdit.range.end)}]}
    const changedExtractPattern=await preparePattern(changedExtract,entry,auth(changedExtract),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(changedExtract))
    const extractAfter=await run(changedExtractPattern,{})
    assert.equal(extractAfter.status,'success',JSON.stringify(extractAfter))
    if(extractAfter.status!=='success')throw Error('extract pick failed')
    assert.equal(verifyReferenceProposal(extractSites,changedExtractPattern.sourceSites!,extractEdit,suffixSite,'left',replacementBound,extractUses,extractAfter.sourceOutputs!,extractAfter.sourceUses!),true)
    const suffix=extractAfter.canvasGeometry!.find(g=>g.path.join('.')==='suffix')
    assert.ok(suffix?.kind==='joinedPath'&&suffix.segments.length===1);assert.ok(Math.abs(suffix.start.x-8)<1e-9&&Math.abs(suffix.start.y-8/3)<1e-9)
    assert.deepEqual(extractAfter.canvasGeometry!.find(g=>g.path.join('.')==='source'),extractRun.canvasGeometry!.find(g=>g.path.join('.')==='source'))
    assert.deepEqual(extractAfter.canvasGeometry!.find(g=>g.path.join('.')==='prefix'),extractRun.canvasGeometry!.find(g=>g.path.join('.')==='prefix'))
    const noHit={...extractSnapshot,revision:'extract-no-hit',files:[{path:'entry.ts',text:extractText.replace('point(6,1),point(6,5)','point(6,-4),point(6,-1)')}]}
    const noHitPattern=await preparePattern(noHit,entry,auth(noHit),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(noHit))
    assert.equal((await run(noHitPattern,{})).status,'error')
    // One native call owns both concrete outputs, even when their cut
    // coordinates coincide. The actual source and at operands are consumed once.
    {
    const text=`import {canvas,definePart,point,segment,polyline,corner,reverse,distance} from '@nuinuicad/sdk'
const Piece=definePart(()=>{
  const a=segment(point(0,0),point(100,0)),b=segment(point(100,0),point(100,100))
  const rounds=[0,1].map(()=>corner(a,b,{endpoint1:'end',endpoint2:'start',radius:10,intersectionIndex:0}))
  return {rounds}
})
const Drawing=definePart(()=>{
  const line=segment(point(0,0),point(100,0)),guide=segment(point(100,0),point(100,100))
  const sampled=polyline([point(0,0),point(100,0)])
  const rounded=corner(line,'end',guide,'start',10,0)
  const named=corner({line1:sampled,endpoint1:'end',line2:guide,endpoint2:'start',radius:10,intersectionIndex:0})
  const tangent=rounded.first.end
  const center=rounded.arc.center
  const alias=rounded.arc
  const copied={...center}
  const delta=distance(center,rounded.arc.start)
  const downstream=reverse(rounded.arc)
  return {line,guide,sampled,rounded,tangent,center,alias,copied,delta,downstream,trim:named.first,a:Piece({}),b:Piece({})}
})
export const view=canvas({draw:()=>Drawing({})})`
    const snapshot={...preview,revision:'corner-source',files:[{path:'entry.ts',text}]}
    const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
    const result=await run(pattern,{})
    if(result.status!=='success')throw Error(JSON.stringify(result))
    const sites=pattern.sourceSites!,outputs=result.sourceOutputs!,uses=result.sourceUses!,rows=result.sourceInspections!
    const output=(path:string)=>outputs.find(o=>o.path.join('.')===path)!
    const calls=sites.calls.filter(c=>c.operation==='corner')
    assert.equal(calls.length,3)
    for(const c of calls){
      assert.deepEqual(c.arguments.map(a=>a.role).sort(),['endpoint1','endpoint2','intersectionIndex','line1','line2','radius'])
      assert.deepEqual(c.arguments.filter(a=>a.referenceKind==='path').map(a=>a.role),['line1','line2'])
    }
    assert.equal(result.endpointInvocations!.length,6)
    assert.equal(output('trim').pathKind,'offsetLine')
    assert.equal(output('center').splitId,output('rounded.arc.center').splitId)
    assert.equal(output('alias').splitId,output('rounded.arc').splitId)
    assert.equal(output('copied'),undefined)
    assert.equal(uses.find(u=>u.target.site===output('downstream').site)?.input?.splitId,output('alias').splitId)
    assert.equal((result.value as {delta:number}).delta,10)
    const call=calls.find(c=>c.id===output('rounded.first').site)!
    const rendered=result.canvasGeometry!.find(g=>g.path.join('.')==='rounded.arc')
    assert.ok(rendered?.kind==='arc')
    assert.deepEqual([rendered.startAngleDeg,rendered.endAngleDeg,rendered.startTangentAngleDeg,rendered.endTangentAngleDeg,rendered.presentationStartAngleDeg],[270,0,0,270,270])
    assert.ok(Math.abs(rendered.length-5*Math.PI)<1e-9)
    const arcSummary=rows.find(r=>r.target.site===call.id&&r.target.projection==='arc'&&r.role==='result')!.value
    assert.ok(arcSummary.kind==='path')
    assert.deepEqual([arcSummary.startAngleDeg,arcSummary.endAngleDeg,arcSummary.startRadiusAngleDeg],[0,270,270])
    assert.equal(arcSummary.endRadiusAngleDeg,(result.value as {rounded:{arc:{endRadiusAngleDeg:number}}}).rounded.arc.endRadiusAngleDeg)
    assert.ok(Math.abs(arcSummary.endRadiusAngleDeg!)<1e-9)
    assert.equal(arcSummary.direction,'counterclockwise')
    assert.equal(arcSummary.length,rendered.length)
    const trim=result.canvasGeometry!.find(g=>g.path.join('.')==='trim')
    assert.ok(trim?.kind==='offsetLine')
    assert.equal(trim.length,90)
    assert.deepEqual(trim.end,rendered.start)
    assert.equal(rendered.sweepAngleDeg,90)
    assert.ok(referencePickExpressions(sites,snapshot,entry,auth(snapshot),call.id,'line1',output('sampled'),uses).some(c=>c.expression==='sampled'))
    assert.deepEqual(referencePickExpressions(sites,snapshot,entry,auth(snapshot),call.id,'line1',output('guide'),uses),[])
    const navigation=createCanvasNavigation(sites,outputs,result.canvasGeometry!.map(g=>g.path),result.bindingInspections)
    const revealed=navigation.fromSource('entry.ts',text.indexOf('center='))!.paths
    assert.deepEqual(revealed.map(p=>p.join('.')).sort(),['alias.center','center','rounded.arc.center'])
    const selection={file:'entry.ts',offset:call.call.start,...call.call}
    const members=outputs.filter(o=>o.path[0]==='rounded')
    assert.equal(new Set(members.map(o=>o.splitId)).size,10)
    for(const selected of members){
      const inspected=inspectSourceEvaluation(sites,rows,selection,outputs,selected)
      assert.equal(inspected.status,'ok',selected.projection)
      if(inspected.status==='ok')assert.deepEqual(inspected.path,selected.path)
      assert.ok(referenceCopyExpressions(sites,snapshot,entry,auth(snapshot),'entry.ts',text.lastIndexOf('return {'),selected,uses).some(c=>c.expression===selected.path.join('.')),selected.projection)
    }
    for(const argument of call.arguments){
      const inspected=inspectSourceEvaluation(sites,rows,{file:'entry.ts',offset:argument.value.start,...argument.value},outputs,output('alias'))
      assert.equal(inspected.status,'ok',argument.role)
    }
    assert.equal(planSourceEdit(sites,snapshot,entry,auth({...snapshot,revision:'stale'}),call.id,'radius','12'),undefined)
    const repeated=outputs.filter(o=>o.site===output('a.rounds.0.first').site)
    assert.equal(new Set(repeated.map(o=>o.splitId)).size,40)
    assert.equal(new Set(repeated.map(o=>JSON.stringify([o.instance,o.ordinal]))).size,4)
    const refuse=async(patch:Partial<typeof result>)=>{
      const session=new PatternSession(()=>auth(snapshot),()=>({run:async()=>({...result,...patch}),dispose(){}}),5000)
      const replay=await session.run(pattern,Uint8Array.from(wasm),{})
      assert.equal(replay.status,'success')
      if(replay.status==='success')assert.equal(replay.sourceOutputs,undefined)
    }
    const arc=rows.find(r=>r.target.site===output('trim').site&&r.target.projection==='arc')!
    const packet=rows.filter(r=>r.target.site===call.id)
    assert.equal(packet.length,9)
    for(const row of packet)await refuse({sourceInspections:rows.filter(r=>r!==row)})
    const stale={...output('rounded.arc'),ordinal:1}
    assert.notEqual(inspectSourceEvaluation(sites,rows,selection,outputs,stale).status,'ok')
    await refuse({sourceUses:uses.map(u=>u.target.site===call.id&&u.role==='line1'?{...u,input:uses.find(v=>v.target.site===output('b.rounds.1.arc').site&&v.role==='line1')!.input!}:u)})
    await refuse({sourceInspections:rows.filter(r=>r!==arc)})
    await refuse({sourceInspections:[...rows,arc]})
    await refuse({sourceUses:uses.map(u=>u.target.site===call.id?{...u,role:'line2'}:u)})
    await refuse({endpointInvocations:result.endpointInvocations!.slice(1)})
    await refuse({sourceOutputs:outputs.map(o=>o===output('rounded.arc.start')?{...o,splitId:output('rounded.first.end').splitId!}:o)})
    const left=output('rounded.first.end'),right=output('rounded.arc.start')
    const tangent=sites.bindings!.find(b=>b.name.start===text.indexOf('tangent='))!.id
    const receipt=left.bindings!.find(b=>b.binding===tangent)!
    assert.ok(receipt)
    await refuse({sourceOutputs:outputs.map(o=>o===left?{...o,bindings:o.bindings!.filter(b=>b!==receipt)}:
      o===right?{...o,bindings:[...o.bindings!,receipt]}:o)})
    await refuse({bindingInspections:result.bindingInspections!.filter(b=>b.binding!==tangent)})
    const swapped=outputs.map(o=>o===left?{...o,path:right.path}:o===right?{...o,path:left.path}:o)
    await refuse({sourceOutputs:swapped,pairPaths:swapped.filter(o=>o.splitId!==undefined).map(o=>
      JSON.stringify([o.path,o.splitId,o.site,o.instance,o.ordinal,o.projection]))})
    for(const [role,value] of [['radius',11],['intersectionIndex',1],['endpoint1','start'],['endpoint2','end']] as const)
      await refuse({sourceInspections:rows.map(r=>r.target.site===call.id&&r.role===role?
        {...r,value:typeof value==='number'?{kind:'number',value}:{kind:'choice',value}}:r)})
    const mixed=output('b.rounds.1.arc')
    await refuse({sourceInspections:rows.map(r=>r===arc&&r.target.projection==='arc'?{...r,target:{...r.target,splitId:mixed.splitId!}}:r)})
    const edit=planSourceEdit(sites,snapshot,entry,auth(snapshot),call.id,'line1','sampled')!
    const edited={...snapshot,revision:'corner-repick',files:[{path:'entry.ts',text:text.slice(0,edit.range.start)+edit.newText+text.slice(edit.range.end)}]}
    const next=await preparePattern(edited,entry,auth(edited),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(edited))
    const changed=await run(next,{})
    if(changed.status!=='success')throw Error('Corner proposal failed')
    const verify=(name:string)=>verifyReferenceProposal(sites,next.sourceSites!,edit,call,'line1',output(name),uses,changed.sourceOutputs!,changed.sourceUses!)
    assert.ok(verify('sampled'))
    assert.equal(verify('line'),false)
    }
    // Endpoint construction authority comes from the actual consumed objects.
    {
    const text=`import {canvas,definePart,point,segment,edge,extendTrim,distance,arc,split} from '@nuinuicad/sdk'
const Piece=definePart(()=>{
  const source=segment(point(0,0),point(10,0))
  const guide=segment(point(6,-5),point(6,12))
  const pairs=[0,1].map(()=>edge(source,guide,{endpoint1:'end',endpoint2:'start'}))
  const trimmed=extendTrim(source,'end',pairs[0]!.intersection)
  return {pairs,trimmed}
})
const Drawing=definePart(()=>{
  const source=segment(point(0,0),point(10,0))
  const twin=segment(point(0,0),point(10,0))
  const guide=segment(point(6,-5),point(6,12))
  const target=point(8,0)
  const moved=extendTrim(source,'end',target)
  const pair=edge(source,'end',guide,'start',0)
  const witness=pair.intersection
  const directed=pair.second
  const other=edge({line1:twin,endpoint1:'end',line2:guide,endpoint2:'start'})
  const circ=arc(point(0,0),10,{startAngle:0,endAngle:90,direction:'counterclockwise'})
  const mixed=edge(circ,guide,{endpoint1:'end',endpoint2:'start'})
  const cut=extendTrim({source:twin,endpoint:'end',target:pair.intersection})
  const again=extendTrim(pair.first,{endpoint:'end',target})
  const halves=split(again,point(3,0))
  const separation=distance(pair.first.end,pair.second.start)
  return {source,twin,guide,target,early:moved,moved,alias:pair.first,pair,witness,directed,other,mixed,cut,again,halves,copy:halves.near,deep:[{"odd.key":halves.far}],separation,a:Piece({}),b:Piece({})}
})
export const view=canvas({draw:()=>Drawing({})})
`
    const snapshot={...preview,revision:'endpoint-source',files:[{path:'entry.ts',text}]}
    const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
    const result=await run(pattern,{})
    assert.equal(result.status,'success',JSON.stringify(result))
    if(result.status!=='success')throw Error('Endpoint Worker failed')
    assert.deepEqual((await stats()).traffic,[{requests:1,responses:1}])
    assert.doesNotMatch(JSON.stringify(result),/certificate|nativeReference|nativePathToken/i)
    const sites=pattern.sourceSites!,outputs=result.sourceOutputs!,uses=result.sourceUses!,rows=result.sourceInspections!
    const output=(path:string)=>outputs.find(o=>o.path.join('.')===path)!
    const pair=sites.calls.find(c=>c.id===output('pair.first').site)!
    assert.deepEqual(pair.arguments.map(a=>a.role),['line1','endpoint1','line2','endpoint2','intersectionIndex'])
    assert.deepEqual(sites.calls.filter(c=>c.operation==='extendTrim').map(c=>c.arguments.map(a=>a.role)),Array(4).fill(['source','endpoint','target']))
    assert.equal(result.endpointInvocations!.length,12)
    assert.notEqual(output('a.trimmed').instance,output('b.trimmed').instance)
    assert.equal(output('a.trimmed').site,output('b.trimmed').site)
    assert.equal(planSourceEdit(sites,snapshot,entry,auth(snapshot),pair.id,'endpoint1',"'start'")?.oldText,"'end'")
    assert.equal(planSourceEdit(sites,snapshot,entry,auth(snapshot),pair.id,'endpoint1',"'middle'"),undefined)
    assert.equal(planSourceEdit(sites,snapshot,entry,auth(snapshot),pair.id,'intersectionIndex','1')?.oldText,'0')
    assert.equal(planSourceEdit(sites,snapshot,entry,auth({...snapshot,revision:'stale'}),pair.id,'line1','twin'),undefined)
    assert.equal(output('mixed.first').pathKind,'arc')
    assert.equal(output('mixed.second').pathKind,'segment')
    assert.equal(output('pair.intersection').pathKind,undefined)
    assert.equal(output('again.end').projection,'end')
    assert.equal(output('halves.far').projection,'far')
    const members=outputs.filter(o=>o.path[0]==='pair'||o.path[0]==='other')
    assert.equal(new Set(members.map(o=>o.splitId)).size,14)
    const evidence=result.bindingInspections!
    const visible=result.canvasGeometry!.map(row=>row.path)
    const reveal=(name:string,sourceOutputs=outputs,inspections=evidence)=>
      createCanvasNavigation(sites,sourceOutputs,visible,inspections).fromSource('entry.ts',text.indexOf(name+'='))?.paths
    assert.deepEqual(reveal('witness'),[['pair','intersection'],['witness']])
    assert.deepEqual(reveal('directed'),[['pair','second'],['directed']])
    const id=sites.bindings!.find(b=>b.name.start===text.indexOf('witness='))!.id
    const receipt=output('witness').bindings!.find(b=>b.binding===id)!
    const inspection=evidence.find(b=>b.binding===id)!
    assert.equal(inspection.geometry?.projection,'intersection')
    // Move only the direct binding. All serialized geometry and inspection
    // receipts still describe the genuine intersection.
    const relocated=outputs.map(o=>{
      const bindings=(o.bindings??[]).filter(b=>b.binding!==id)
      if(o===output('pair.first.end'))bindings.push(receipt)
      return {...o,bindings}
    })
    assert.equal(reveal('witness',relocated),undefined)
    assert.equal(reveal('witness',outputs,evidence.filter(b=>b!==inspection)),undefined)
    assert.equal(reveal('witness',outputs,[...evidence,inspection]),undefined)
    assert.equal(reveal('witness',outputs,evidence.map(b=>b===inspection?
      {...b,geometry:{...b.geometry!,splitId:output('pair.first.end').splitId!}}:b)),undefined)
    const selection={file:'entry.ts',offset:pair.call.start,...pair.call}
    for(const member of ['first','second','intersection','first.start','first.end','second.start']){
      const selected=output('pair.'+member)
      assert.equal(selected.projection,member)
      assert.ok(referenceCopyExpressions(sites,snapshot,entry,auth(snapshot),'entry.ts',text.lastIndexOf('return {'),selected,uses).some(c=>c.expression==='pair.'+member))
      const inspected=inspectSourceEvaluation(sites,rows,selection,outputs,selected)
      assert.equal(inspected.status,'ok')
      if(inspected.status==='ok')assert.deepEqual(inspected.path,selected.path)
    }
    for(const path of ['alias','alias.start','alias.end']){
      const selected=output(path)
      const inspected=inspectSourceEvaluation(sites,rows,selection,outputs,selected)
      assert.equal(inspected.status,'ok')
      if(inspected.status==='ok')assert.deepEqual(inspected.path,path.split('.'))
    }
    for(const parent of ['moved','copy','halves.near','halves.far','deep.0.odd.key','pair.second']){
      for(const endpoint of ['start','end']){
        const selected=output(parent+'.'+endpoint)
        const call=sites.calls.find(c=>c.id===selected.site)!.call
        const query={file:'entry.ts',offset:call.start,...call}
        const inspected=inspectSourceEvaluation(sites,rows,query,outputs,selected)
        assert.equal(inspected.status,'ok')
        if(inspected.status==='ok')assert.deepEqual(inspected.path,selected.path)
        const missing=inspectSourceEvaluation(sites,rows,query,outputs,{...selected,path:['missing',endpoint]})
        if(missing.status==='ok')assert.equal(missing.path,undefined)
      }
    }
    for(const argument of pair.arguments){
      const inspection=inspectSourceEvaluation(sites,rows,{file:'entry.ts',offset:argument.value.start,...argument.value},outputs,output('pair.second'))
      assert.equal(inspection.status,'ok',argument.role)
      if(inspection.status==='ok'&&argument.role==='intersectionIndex')assert.equal(inspection.rows[0]!.unit,'none')
    }
    const repeated=output('a.pairs.0.first').site
    const instances=outputs.filter(o=>o.site===repeated&&o.projection==='first')
    assert.equal(new Set(instances.map(o=>JSON.stringify([o.instance,o.ordinal]))).size,4)
    assert.equal(rows.filter(r=>r.target.site===repeated).length,32)
    const refuse=async(patch:Partial<typeof result>)=>{
      const session=new PatternSession(()=>auth(snapshot),()=>({run:async()=>({...result,...patch}),dispose(){}}),5000)
      const replay=await session.run(pattern,Uint8Array.from(wasm),{})
      assert.equal(replay.status,'success')
      if(replay.status==='success')assert.equal(replay.sourceOutputs,undefined)
    }
    const aliasPath=output('alias.end').path
    const aliasRow=result.canvasGeometry!.find(row=>row.path.join('.')==='alias.end')!
    assert.ok('pairOccurrence' in aliasRow)
    assert.deepEqual(aliasRow.path,aliasPath)
    assert.notEqual(aliasRow.path,aliasPath)
    await refuse({canvasGeometry:result.canvasGeometry!.filter(row=>row!==aliasRow)})
    // Rewrite both supplied ledgers together. Keep the real Worker geometry
    // and canonical JSON untouched, even for coincident endpoint swaps.
    const coordinated=(sourceOutputs:typeof outputs)=>refuse({sourceOutputs,
      pairPaths:sourceOutputs.filter(o=>o.splitId!==undefined).map(o=>
        JSON.stringify([o.path,o.splitId,o.site,o.instance,o.ordinal,o.projection]))})
    for(const path of ['alias.end','copy.start','deep.0.odd.key.end','a.pairs.1.second.start']){
      const selected=output(path)
      assert.ok(selected)
      await coordinated(outputs.filter(o=>o!==selected))
      await coordinated([...outputs,selected])
    }
    for(const [a,b] of [['pair.first.end','pair.intersection'],['alias.end','pair.intersection'],
      ['halves.near.end','halves.far.start'],['a.pairs.0.first','b.pairs.0.first']] as const){
      const left=output(a),right=output(b)
      assert.ok(left&&right)
      const swapped=outputs.map(o=>o===left?{...o,path:right.path}:o===right?{...o,path:left.path}:o)
      await refuse({sourceOutputs:swapped})
      await coordinated(swapped)
    }
    await refuse({sourceOutputs:outputs.filter(o=>o!==output('alias.end'))})
    await refuse({sourceOutputs:[...outputs,output('alias.end')]})
    await refuse({pairPaths:result.pairPaths!.slice(1)})
    await refuse({pairPaths:[...result.pairPaths!,result.pairPaths![0]!]})
    await refuse({endpointInvocations:result.endpointInvocations!.slice(1)})
    const missing=instances.at(-1)!
    const keep=(o:{site:string;instance:string;ordinal:number})=>o.site!==missing.site||o.instance!==missing.instance||o.ordinal!==missing.ordinal
    await refuse({sourceUses:uses.filter(u=>keep(u.target)),sourceInspections:rows.filter(r=>keep(r.target)),sourceOutputs:outputs.filter(keep),bindingInspections:[]})
    await refuse({sourceUses:uses.map(u=>u.target.site===pair.id&&u.role==='line1'?{...u,input:uses.find(v=>v.target.site===output('other.first').site&&v.role==='line1')!.input!}:u)})
    await refuse({sourceOutputs:outputs.map(o=>o===output('pair.intersection')?{...o,splitId:output('pair.first.end').splitId!}:o)})
    for(const row of rows.filter(r=>r.target.site===pair.id))await refuse({sourceInspections:rows.filter(r=>r!==row)})
    const cutSite=output('cut').site
    assert.ok(referencePickExpressions(sites,snapshot,entry,auth(snapshot),cutSite,'target',output('other.intersection'),uses).some(c=>c.expression==='other.intersection'))
    assert.ok(referencePickExpressions(sites,snapshot,entry,auth(snapshot),cutSite,'source',output('pair.second'),uses).some(c=>c.expression==='pair.second'))
    const incomplete=uses.filter(u=>u.target.site!==pair.id||u.role!=='line2')
    assert.deepEqual(referenceCopyExpressions(sites,snapshot,entry,auth(snapshot),'entry.ts',text.lastIndexOf('return {'),output('pair.first'),incomplete),[])
    const selected=output('twin')
    assert.ok(referencePickExpressions(sites,snapshot,entry,auth(snapshot),pair.id,'line1',selected,uses).some(c=>c.expression==='twin'))
    assert.deepEqual(referencePickExpressions(sites,snapshot,entry,auth(snapshot),pair.id,'line1',output('guide'),uses),[])
    const edit=planSourceEdit(sites,snapshot,entry,auth(snapshot),pair.id,'line1','twin')!
    const edited={...snapshot,revision:'endpoint-changed',files:[{path:'entry.ts',text:text.slice(0,edit.range.start)+edit.newText+text.slice(edit.range.end)}]}
    const next=await preparePattern(edited,entry,auth(edited),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(edited))
    const changed=await run(next,{})
    assert.equal(changed.status,'success')
    if(changed.status!=='success')throw Error('Endpoint proposal failed')
    const verify=(candidate:typeof selected,after=changed.sourceUses!)=>verifyReferenceProposal(sites,next.sourceSites!,edit,pair,'line1',candidate,uses,changed.sourceOutputs!,after)
    assert.ok(verify(selected))
    assert.equal(verify(output('source')),false)
    assert.equal(verify(selected,changed.sourceUses!.filter(u=>u.role!=='line2')),false)
    const cutCall=sites.calls.find(c=>c.id===cutSite)!
    const replacePoint=planSourceEdit(sites,snapshot,entry,auth(snapshot),cutSite,'target','other.intersection')!
    const updated={...snapshot,revision:'endpoint-point',files:[{path:'entry.ts',text:text.slice(0,replacePoint.range.start)+replacePoint.newText+text.slice(replacePoint.range.end)}]}
    const updatedPattern=await preparePattern(updated,entry,auth(updated),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(updated))
    const consumed=await run(updatedPattern,{})
    if(consumed.status!=='success')throw Error('Intersection proposal failed')
    for(const path of ['other.intersection','pair.intersection','other.first.end','other.second.start']){
      assert.equal(verifyReferenceProposal(sites,updatedPattern.sourceSites!,replacePoint,cutCall,'target',output(path),uses,consumed.sourceOutputs!,consumed.sourceUses!),path==='other.intersection')
    }
    }
    const splitText=`import {canvas,definePart,point,bezier,split,bezierBulgePoint,reverse,distance,pathDistance} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const source=bezier(point(0,0),point(12,0),{startAngle:45,startLength:Math.sqrt(32),endAngle:315,endLength:Math.sqrt(32)})
  const cut=point(6,3)
  const alternative=point(8,8/3)
  const halves=split(source,cut)
  const bulge=bezierBulgePoint(halves.far)
  const flipped=reverse(halves.far)
  const nearLength=pathDistance(halves.near,halves.near.start,halves.near.end)
  const farLength=pathDistance(halves.far,halves.far.start,halves.far.end)
  const separation=distance(halves.near.end,halves.far.start)
  const alias=halves.far
  return {source,cut,alternative,halves,bulge,flipped,nearLength,farLength,separation,alias}
})
export const view=canvas({draw:()=>Drawing({})})
`
    const splitSnapshot={...preview,revision:'split-source',files:[{path:'entry.ts',text:splitText}]}
    const splitPattern=await preparePattern(splitSnapshot,entry,auth(splitSnapshot),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(splitSnapshot))
    const splitRun=await run(splitPattern,{})
    assert.equal(splitRun.status,'success',JSON.stringify(splitRun))
    if(splitRun.status!=='success')throw Error('split geometry Worker failed')
    const near=splitRun.canvasGeometry!.find(g=>g.path.join('.')==='halves.near'),far=splitRun.canvasGeometry!.find(g=>g.path.join('.')==='halves.far')
    assert.ok(near?.kind==='bezier'&&far?.kind==='bezier')
    const splitCubic=far.segments[0]!
    assert.ok(Math.abs(splitCubic.control1.x-8)<1e-9&&Math.abs(splitCubic.control1.y-3)<1e-9&&Math.abs(splitCubic.control2.x-10)<1e-9&&Math.abs(splitCubic.control2.y-2)<1e-9)
    const splitSites=splitPattern.sourceSites!,splitCall=splitSites.calls.find(c=>c.operation==='split')!
    assert.deepEqual(splitCall.arguments.map(a=>[a.role,a.referenceKind]),[['source','path'],['at','point']])
    const splitOutputs=splitRun.sourceOutputs!,splitUses=splitRun.sourceUses!,splitInspections=splitRun.sourceInspections!
    const pairOutputs=splitOutputs.filter(o=>o.site===splitCall.id)
    const nearOutput=pairOutputs.find(o=>o.path.join('.')==='halves.near')!,farOutput=pairOutputs.find(o=>o.path.join('.')==='halves.far')!
    assert.deepEqual(pairOutputs.filter(o=>o.path[0]==='halves').map(o=>o.projection).sort(),['far','far.end','far.start','near','near.end','near.start'])
    assert.ok(pairOutputs.every(o=>o.ordinal===nearOutput.ordinal&&o.instance===nearOutput.instance&&o.pathKind==='bezier'))
    assert.equal(nearOutput.projection,'near');assert.equal(farOutput.projection,'far')
    const nearEnd=pairOutputs.find(o=>o.path.join('.')==='halves.near.end')!,farStart=pairOutputs.find(o=>o.path.join('.')==='halves.far.start')!
    assert.notEqual(nearEnd.splitId,farStart.splitId)
    assert.equal(new Set(pairOutputs.filter(o=>o.path[0]==='halves').map(o=>o.splitId)).size,6)
    const pairRows=splitInspections.filter(r=>r.target.site===splitCall.id)
    assert.equal(pairRows.length,4);assert.equal(splitUses.filter(u=>u.target.site===splitCall.id).length,2)
    assert.ok(validInspectionSites(splitSites,splitInspections))
    assert.ok(matchingScalarLedgers(splitUses,splitInspections))
    const selection={file:'entry.ts',offset:splitCall.call.start,start:splitCall.call.start,end:splitCall.call.end}
    assert.equal(inspectSourceEvaluation(splitSites,splitInspections,selection,splitOutputs).status,'ambiguous')
    assert.deepEqual(inspectSourceEvaluation(splitSites,splitInspections,selection,splitOutputs,nearOutput).status,'ok')
    const farResult=inspectSourceEvaluation(splitSites,splitInspections,selection,splitOutputs,farOutput)
    assert.equal(farResult.status,'ok');if(farResult.status==='ok')assert.deepEqual(farResult.path,['halves','far'])
    for(const r of pairRows){
      assert.equal(validInspectionSites(splitSites,splitInspections.filter(x=>x!==r)),false)
      assert.equal(validInspectionSites(splitSites,[...splitInspections,r]),false)
    }
    const nearRow=pairRows.find(r=>r.target.projection==='near'&&r.role==='result')!,farRow=pairRows.find(r=>r.target.projection==='far'&&r.role==='result')!
    assert.equal(validInspectionSites(splitSites,splitInspections.map(r=>r===farRow?{...r,splitEndpoints:{...r.splitEndpoints!,start:nearRow.splitEndpoints!.end}}:r)),false)
    const wrongFar=splitInspections.map(r=>r.target.site===splitCall.id&&r.target.projection==='far'?{...r,target:{...r.target,projection:'near' as const}}:r)
    assert.equal(validInspectionSites(splitSites,wrongFar),false)
    const copyOffset=splitText.indexOf('return {')
    assert.ok(referenceCopyExpressions(splitSites,splitSnapshot,entry,auth(splitSnapshot),'entry.ts',copyOffset,nearOutput,splitUses).some(c=>c.expression==='halves.near'))
    assert.ok(referenceCopyExpressions(splitSites,splitSnapshot,entry,auth(splitSnapshot),'entry.ts',copyOffset,farOutput,splitUses).some(c=>c.expression==='halves.far'))
    const replaySplit=async(reply:typeof splitRun)=>{
      const session=new PatternSession(()=>auth(splitSnapshot),()=>({run:async()=>reply,dispose:()=>{}}),5000)
      const result=await session.run(splitPattern,new Uint8Array(wasm),{})
      assert.equal(result.status,'success')
      if(result.status!=='success')throw Error('split replay rejected geometry')
      return result
    }
    for(const row of pairRows){
      const missing=await replaySplit({...splitRun,sourceInspections:splitInspections.filter(r=>r!==row)})
      assert.equal(missing.sourceOutputs,undefined)
    }
    for(const slot of splitUses.filter(u=>u.target.site===splitCall.id)){
      assert.equal((await replaySplit({...splitRun,sourceUses:splitUses.filter(u=>u!==slot)})).sourceOutputs,undefined)
    }
    const swapped=splitOutputs.map(o=>o===nearOutput?{...o,projection:'far' as const}:o)
    assert.equal((await replaySplit({...splitRun,sourceOutputs:swapped})).sourceOutputs,undefined)
    const wrongCut=splitOutputs.map(o=>o===nearEnd?{...o,projection:'far.start' as const}:o)
    assert.equal((await replaySplit({...splitRun,sourceOutputs:wrongCut})).sourceOutputs,undefined,'coincident cut endpoints do not share identity')
    const wrongBinding={...nearEnd,bindings:nearEnd.bindings!.map(b=>({...b,members:['far','start']}))}
    assert.equal((await replaySplit({...splitRun,sourceOutputs:splitOutputs.map(o=>o===nearEnd?wrongBinding:o)})).sourceOutputs,undefined)
    assert.equal(referenceCopyExpressions(splitSites,splitSnapshot,entry,auth(splitSnapshot),'entry.ts',splitText.indexOf('return {'),wrongBinding,splitUses).some(c=>c.expression==='halves.far.start'),false)
    const cutUse=splitUses.find(u=>u.target.projection==='scalar'&&u.input?.projection==='near.end')!
    assert.ok(cutUse)
    const wrongCutUse=splitUses.map(u=>u===cutUse?{...u,input:{...u.input!,projection:'far.start' as const}}:u)
    assert.equal(matchingScalarLedgers(wrongCutUse,splitInspections),false,'same-coordinate wrong-half scalar input')
    assert.equal((await replaySplit({...splitRun,sourceUses:wrongCutUse})).sourceOutputs,undefined)
    const scalarPathUse=splitUses.find(u=>u.target.projection==='scalar'&&u.role==='path'&&u.input?.projection==='near')!
    const wrongScalar=splitUses.map(u=>u===scalarPathUse?{...u,input:farOutput}:u)
    // Same kind, different result: use an asymmetric cut below for the
    // numerical mismatch; this checks the separate producer key directly.
    assert.ok(scalarPathUse)
    assert.equal(matchingScalarLedgers(wrongScalar,splitInspections),false)
    const cutReplacement=splitOutputs.find(o=>o.path.join('.')==='alternative')!
    assert.ok(referencePickExpressions(splitSites,splitSnapshot,entry,auth(splitSnapshot),splitCall.id,'at',cutReplacement,splitUses).some(c=>c.expression==='alternative'))
    const splitEdit=planSourceEdit(splitSites,splitSnapshot,entry,auth(splitSnapshot),splitCall.id,'at','alternative')!
    const shiftedSplit={...splitSnapshot,revision:'split-changed',files:[{path:'entry.ts',text:splitText.slice(0,splitEdit.range.start)+splitEdit.newText+splitText.slice(splitEdit.range.end)}]}
    const shiftedSplitPattern=await preparePattern(shiftedSplit,entry,auth(shiftedSplit),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(shiftedSplit))
    const shiftedSplitRun=await run(shiftedSplitPattern,{})
    assert.equal(shiftedSplitRun.status,'success',JSON.stringify(shiftedSplitRun))
    if(shiftedSplitRun.status!=='success')throw Error('changed split failed')
    assert.equal(verifyReferenceProposal(splitSites,shiftedSplitPattern.sourceSites!,splitEdit,splitCall,'at',cutReplacement,splitUses,shiftedSplitRun.sourceOutputs!,shiftedSplitRun.sourceUses!),true)
    const shiftedFar=shiftedSplitRun.canvasGeometry!.find(g=>g.path.join('.')==='halves.far')
    assert.ok(shiftedFar?.kind==='bezier');assert.ok(Math.abs(shiftedFar.segments[0]!.start.x-8)<1e-9)
    assert.deepEqual(shiftedSplitRun.canvasGeometry!.find(g=>g.path.join('.')==='source'),splitRun.canvasGeometry!.find(g=>g.path.join('.')==='source'))
    // Native offset split must preserve the existing paired source identity
    // and the native-derived cumulative length rather than raw fitter sum.
    for(const kind of ['offsetLine','joinedPath'] as const){
    const offsetSplitText=`import {canvas,definePart,point,bezier,offsetLine,join,onLine,split,reverse,pathDistance} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const curve=bezier(point(0,0),point(100,0),{startAngle:0,startLength:65,endAngle:45,endLength:65})
  const source=${kind==='joinedPath'?'join([offsetLine([curve],3)])':'offsetLine([curve],3)'}
  const cut=onLine(source,{ratio:.3})
  const alternative=onLine(source,{ratio:.45})
  const halves=split(source,cut)
  const flipped=reverse(halves.far)
  const station=onLine(halves.far,{ratio:.5})
  const again=split(halves.far,station)
  const length=pathDistance(halves.far,halves.far.start,halves.far.end)
  return {source,cut,alternative,halves,flipped,station,again,length}
})
export const view=canvas({draw:()=>Drawing({})})
`
    const offsetSplitSnapshot={...preview,revision:'offset-split-source-'+kind,files:[{path:'entry.ts',text:offsetSplitText}]}
    const offsetSplitPattern=await preparePattern(offsetSplitSnapshot,entry,auth(offsetSplitSnapshot),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(offsetSplitSnapshot))
    const offsetSplitRun=await run(offsetSplitPattern,{})
    assert.equal(offsetSplitRun.status,'success',JSON.stringify(offsetSplitRun))
    if(offsetSplitRun.status!=='success')throw Error('offset split Worker failed')
    const offsetFar=offsetSplitRun.canvasGeometry!.find(g=>g.path.join('.')==='halves.far'),offsetNear=offsetSplitRun.canvasGeometry!.find(g=>g.path.join('.')==='halves.near')
    assert.ok(offsetFar?.kind===kind&&offsetFar.measurement&&offsetNear?.kind===kind&&offsetNear.measurement)
    if(kind==='joinedPath'){
      assert.ok(offsetNear.kind==='joinedPath'&&offsetNear.offsetDerived&&offsetFar.kind==='joinedPath'&&offsetFar.offsetDerived)
      const flipped=offsetSplitRun.canvasGeometry!.find(g=>g.path.join('.')==='flipped')
      assert.ok(flipped?.kind==='joinedPath'&&flipped.offsetDerived)
      assert.equal(flipped.length,offsetFar.length)
      assert.deepEqual(flipped.measurement,{reverseSum:true,contributions:[...offsetFar.measurement.contributions].reverse()})
    }
    assert.ok(!JSON.stringify(offsetSplitRun).includes('nativeRef'))
    assert.notEqual(offsetFar.length,offsetFar.segments.reduce((a,p)=>a+p.length,0))
    assert.deepEqual(offsetNear.end,offsetFar.start)
    const offsetSites=offsetSplitPattern.sourceSites!,offsetCall=offsetSites.calls.find(c=>c.operation==='split')!
    const offsetOutputs=offsetSplitRun.sourceOutputs!,offsetUses=offsetSplitRun.sourceUses!,offsetInspections=offsetSplitRun.sourceInspections!
    const offsetNearOutput=offsetOutputs.find(o=>o.path.join('.')==='halves.near')!,offsetFarOutput=offsetOutputs.find(o=>o.path.join('.')==='halves.far')!
    assert.equal(offsetNearOutput.pathKind,kind);assert.equal(offsetFarOutput.pathKind,kind)
    const reverseSite=offsetSites.calls.find(c=>c.operation==='reverse')!
    assert.equal(offsetUses.find(u=>u.target.site===reverseSite.id&&u.role==='path')?.input?.splitId,offsetFarOutput.splitId)
    assert.notEqual(offsetNearOutput.splitId,offsetFarOutput.splitId)
    const offsetNearEnd=offsetOutputs.find(o=>o.path.join('.')==='halves.near.end')!,offsetFarStart=offsetOutputs.find(o=>o.path.join('.')==='halves.far.start')!
    assert.notEqual(offsetNearEnd.splitId,offsetFarStart.splitId)
    for(const [output,name] of [[offsetNearOutput,'halves.near'],[offsetFarOutput,'halves.far']] as const){
      assert.ok(referencePickExpressions(offsetSites,offsetSplitSnapshot,entry,auth(offsetSplitSnapshot),reverseSite.id,'path',output,offsetUses).some(c=>c.expression===name))
      assert.ok(referenceCopyExpressions(offsetSites,offsetSplitSnapshot,entry,auth(offsetSplitSnapshot),'entry.ts',offsetSplitText.indexOf('return {'),output,offsetUses).some(c=>c.expression===name))
    }
    const alternateOffset=offsetOutputs.find(o=>o.path.join('.')==='alternative')!
    assert.ok(referencePickExpressions(offsetSites,offsetSplitSnapshot,entry,auth(offsetSplitSnapshot),offsetCall.id,'at',alternateOffset,offsetUses).some(c=>c.expression==='alternative'))
    const offsetEdit=planSourceEdit(offsetSites,offsetSplitSnapshot,entry,auth(offsetSplitSnapshot),offsetCall.id,'at','alternative')!
    const offsetChanged={...offsetSplitSnapshot,revision:'offset-split-pick-'+kind,files:[{path:'entry.ts',text:offsetSplitText.slice(0,offsetEdit.range.start)+offsetEdit.newText+offsetSplitText.slice(offsetEdit.range.end)}]}
    const changedOffsetPattern=await preparePattern(offsetChanged,entry,auth(offsetChanged),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(offsetChanged))
    const changedOffset=await run(changedOffsetPattern,{})
    assert.equal(changedOffset.status,'success',JSON.stringify(changedOffset))
    if(changedOffset.status!=='success')throw Error('offset split Pick failed')
    assert.equal(verifyReferenceProposal(offsetSites,changedOffsetPattern.sourceSites!,offsetEdit,offsetCall,'at',alternateOffset,offsetUses,changedOffset.sourceOutputs!,changedOffset.sourceUses!),true)
    const forgedOffsetOutput=offsetOutputs.map(o=>o===offsetNearEnd?{...o,projection:'far.start' as const}:o)
    const wrongPeer=offsetOutputs.map(o=>o===offsetNearOutput?{...o,splitId:offsetFarOutput.splitId!}:o)
    const replayOffset=async(reply:typeof offsetSplitRun)=>{
      const session=new PatternSession(()=>auth(offsetSplitSnapshot),()=>({run:async()=>reply,dispose:()=>{}}),5000)
      return session.run(offsetSplitPattern,new Uint8Array(wasm),{})
    }
    for(const reply of [{...offsetSplitRun,sourceOutputs:wrongPeer},{...offsetSplitRun,sourceOutputs:forgedOffsetOutput},{...offsetSplitRun,sourceInspections:offsetInspections.filter(r=>r.target.site!==offsetCall.id||r.target.projection!=='far')}]){
      const replay=await replayOffset(reply);assert.equal(replay.status,'success')
      if(replay.status==='success')assert.equal(replay.sourceOutputs,undefined)
    }

    }
    const repeatedSplitText=`import {canvas,definePart,point,segment,split,distance} from '@nuinuicad/sdk'
const Piece=definePart(({y}:{y:number})=>{
  const source=segment(point(0,y),point(12,y))
  const items=[3,8].map(x=>split({source,at:point(x,y)}))
  const only=items[0]!.far
  const lengths=items.map(v=>distance(v.near.start,v.near.end))
  const pair=split(source,point(5,y))
  const hidden=pair.near
  return {source,only,items,lengths,hidden}
})
const Drawing=definePart(()=>({first:Piece({y:0}),second:Piece({y:10})}))
export const view=canvas({draw:()=>Drawing({})})
`
    const repeatedSplitSnapshot={...splitSnapshot,revision:'split-repeated',files:[{path:'entry.ts',text:repeatedSplitText}]}
    const repeatedSplitPattern=await preparePattern(repeatedSplitSnapshot,entry,auth(repeatedSplitSnapshot),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(repeatedSplitSnapshot))
    const repeatedSplit=await run(repeatedSplitPattern,{})
    assert.equal(repeatedSplit.status,'success')
    if(repeatedSplit.status!=='success')throw Error('repeated split failed')
    const repeatedSite=repeatedSplitPattern.sourceSites!.calls.find(c=>c.operation==='split')!
    const repeatedOutputs=repeatedSplit.sourceOutputs!.filter(o=>o.site===repeatedSite.id&&o.projection==='near')
    assert.equal(repeatedOutputs.length,4)
    assert.equal(new Set(repeatedOutputs.map(o=>JSON.stringify([o.instance,o.ordinal]))).size,4)
    assert.equal(repeatedSplit.sourceInspections!.filter(r=>r.target.site===repeatedSite.id).length,16)
    assert.equal(repeatedSplit.sourceUses!.filter(r=>r.target.site===repeatedSite.id).length,8)
    assert.equal(matchingScalarLedgers(repeatedSplit.sourceUses,repeatedSplit.sourceInspections),true)
    const hiddenSite=repeatedSplitPattern.sourceSites!.calls.filter(c=>c.operation==='split')[1]!
    assert.equal(repeatedSplit.sourceInspections!.filter(r=>r.target.site===hiddenSite.id&&r.target.projection==='far').length,2)
    assert.equal(repeatedSplit.sourceOutputs!.filter(o=>o.site===hiddenSite.id&&o.projection==='far').length,0)
    const hiddenOutput=repeatedSplit.sourceOutputs!.find(o=>o.path.join('.')==='first.hidden')!
    const directPair=repeatedSplitPattern.sourceSites!.bindings!.find(b=>b.id===hiddenOutput.bindings!.find(b=>b.members[0]==='near')!.binding)!
    const forgedCount={...hiddenOutput,bindings:hiddenOutput.bindings!.map(b=>b.binding===directPair.id?{...b,totalCount:1}:b)}
    const repeatedReplay=new PatternSession(()=>auth(repeatedSplitSnapshot),()=>({run:async()=>({...repeatedSplit,sourceOutputs:repeatedSplit.sourceOutputs!.map(o=>o===hiddenOutput?forgedCount:o)}),dispose:()=>{}}),5000)
    const refusedRepeated=await repeatedReplay.run(repeatedSplitPattern,new Uint8Array(wasm),{})
    assert.equal(refusedRepeated.status,'success')
    if(refusedRepeated.status==='success')assert.equal(refusedRepeated.sourceOutputs,undefined)

    // Whole-path offset uses a real distinct native carrier. Warnings are
    // actual evaluation receipts, including module-time and hidden paths;
    // suppressed warnings do not change the geometry.
    const offsetLineText=`import {canvas,definePart,point,segment,bezier,offsetLine,onLine,pathDistance} from '@nuinuicad/sdk'
const source=bezier(point(0,0),point(100,0),{startAngle:225,startLength:100,endAngle:270,endLength:100})
const moduleHidden=offsetLine([source],65,{side:'left'})
const Drawing=definePart(()=>{
  const gap=offsetLine({sources:[source],distance:65,side:'left'})
  const hidden=offsetLine([source],65,{side:'left'})
  const quiet=offsetLine([source],65,{side:'left',suppressTrimWarnings:true})
  const seam=offsetLine([segment(point(0,200),point(50,200))],3)
  const station=onLine(seam,{ratio:.5})
  const measure=pathDistance(seam,seam.start,seam.end)
  return {gap,seam,station,measure}
})
export const view=canvas({draw:()=>Drawing({})})
`
    const offsetLineSnapshot={...preview,revision:'path-offset-preview',files:[{path:'entry.ts',text:offsetLineText}]}
    const offsetLinePattern=await preparePattern(offsetLineSnapshot,entry,auth(offsetLineSnapshot),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(offsetLineSnapshot))
    const offsetLineRun=await run(offsetLinePattern,{})
    assert.equal(offsetLineRun.status,'success',JSON.stringify(offsetLineRun))
    if(offsetLineRun.status!=='success')throw Error('Offset Worker failed')
    const gap=offsetLineRun.canvasGeometry!.find(g=>g.path.join('.')==='gap')
    assert.ok(gap?.kind==='offsetLine')
    assert.ok(gap.segments.slice(1).some((s,i)=>Math.hypot(s.start.x-gap.segments[i]!.end.x,s.start.y-gap.segments[i]!.end.y)>100))
    assert.equal(offsetLineRun.offsetWarnings?.length,3);assert.ok(offsetLineRun.offsetWarnings?.every(w=>w.includes('トリム')))
    const invalidWarning=new PatternSession(()=>auth(offsetLineSnapshot),()=>({run:async()=>({...offsetLineRun,offsetWarnings:[42] as unknown as string[]}),dispose:()=>{}}),5000)
    assert.equal((await invalidWarning.run(offsetLinePattern,new Uint8Array(wasm),{})).status,'error')
    assert.deepEqual((offsetLineRun.value as {station:{x:number;y:number};measure:number}).station,{x:25,y:197})
    assert.equal((offsetLineRun.value as {measure:number}).measure,50)
    // The actual Worker exposes only geometry and source receipts, never
    // the private retained native carrier. Synchronous native readers above
    // still use one request/response at the host boundary.
    const publicOffset=JSON.stringify({value:offsetLineRun.value,canvas:offsetLineRun.canvasGeometry,inspections:offsetLineRun.sourceInspections})
    assert.ok(!publicOffset.includes('nativeRef')&&!publicOffset.includes('"generation"'))
    assert.deepEqual((await stats()).traffic,[{requests:1,responses:1}])
    const gapOutput=offsetLineRun.sourceOutputs!.find(o=>o.path.join('.')==='gap')!
    assert.equal(offsetLinePattern.sourceSites!.calls.find(c=>c.id===gapOutput.site)?.operation,'offsetLine')
    const gapReceipts=offsetLineRun.sourceInspections!.filter(r=>r.target.site===gapOutput.site)
    assert.deepEqual(new Set(gapReceipts.map(r=>r.role)),new Set(['sources[0]','distance','side','closed','suppressTrimWarnings','result']))
    assert.deepEqual(gapReceipts.find(r=>r.role==='side')?.value,{kind:'choice',value:'left'})
    assert.deepEqual(gapReceipts.find(r=>r.role==='closed')?.value,{kind:'boolean',value:false})
    assert.equal(offsetLineRun.sourceUses!.filter(u=>u.target.site===gapOutput.site).length,1)
    const cleanOffset={...offsetLineSnapshot,revision:'path-offset-clean',files:[{path:'entry.ts',text:offsetLineText.replaceAll('65','0')}]}
    const cleanOffsetPattern=await preparePattern(cleanOffset,entry,auth(cleanOffset),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(cleanOffset))
    const cleanOffsetRun=await run(cleanOffsetPattern,{})
    assert.equal(cleanOffsetRun.status,'success',JSON.stringify(cleanOffsetRun))
    if(cleanOffsetRun.status!=='success')throw Error('Clean offset Worker failed')
    assert.equal(cleanOffsetRun.offsetWarnings,undefined,'warnings retire with old run')
    {
    const offsetPickText=`import {canvas,definePart,point,segment,offsetLine} from '@nuinuicad/sdk'
import type {Path} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const start=point(0,0), middle=point(10,0), end=point(20,0)
  const first=segment(start,middle), second=segment(middle,end)
  const alternative=segment(middle,point(15,10))
  const equal=segment(start,middle), opaque=offsetLine([first,second].map(p=>p),3)
  const outline=offsetLine([first,second],2,{side:'right',closed:false,suppressTrimWarnings:true})
  const build=(p:Path)=>offsetLine([p,second],2)
  const repeated=build(first)
  build(equal)
  return {first,second,alternative,equal,opaque,outline,tip:outline.end,repeated}
})
export const view=canvas({draw:()=>Drawing({})})
`
    const offsetPickSnapshot={...preview,revision:'offset-pick',files:[{path:'entry.ts',text:offsetPickText}]}
    const offsetPickPattern=await preparePattern(offsetPickSnapshot,entry,auth(offsetPickSnapshot),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(offsetPickSnapshot))
    const offsetPickRun=await run(offsetPickPattern,{})
    assert.equal(offsetPickRun.status,'success')
    if(offsetPickRun.status!=='success')throw Error('Offset Pick Worker failed')
    const offsetSites=offsetPickPattern.sourceSites!,offsetCall=offsetSites.calls.find(c=>c.operation==='offsetLine'&&c.arguments.some(a=>a.role==='sources[1]'))!
    const offsetOutputs=offsetPickRun.sourceOutputs!,offsetUses=offsetPickRun.sourceUses!
    const offsetResult=offsetOutputs.find(o=>o.path.join('.')==='outline')!,offsetTip=offsetOutputs.find(o=>o.path.join('.')==='tip')!
    assert.equal(offsetResult.site,offsetCall.id);assert.equal(offsetTip.site,offsetCall.id);assert.equal(offsetTip.projection,'end')
    assert.deepEqual(offsetCall.arguments.map(a=>a.role),['sources[0]','sources[1]','distance','side','closed','suppressTrimWarnings'])
    const offsetReplacement=offsetOutputs.find(o=>o.path.join('.')==='alternative')!
    assert.ok(referencePickExpressions(offsetSites,offsetPickSnapshot,entry,auth(offsetPickSnapshot),offsetCall.id,'sources[1]',offsetReplacement,offsetUses).some(c=>c.expression==='alternative'))
    assert.deepEqual(referencePickExpressions(offsetSites,offsetPickSnapshot,entry,auth(offsetPickSnapshot),offsetCall.id,'sources[1]',offsetReplacement,offsetUses.filter(u=>u.target.site!==offsetCall.id||u.role!=='sources[0]')),[])
    const offsetEdit=planSourceEdit(offsetSites,offsetPickSnapshot,entry,auth(offsetPickSnapshot),offsetCall.id,'sources[1]','alternative')!
    const changedOffsetPick={...offsetPickSnapshot,revision:'offset-pick-changed',files:[{path:'entry.ts',text:offsetPickText.slice(0,offsetEdit.range.start)+offsetEdit.newText+offsetPickText.slice(offsetEdit.range.end)}]}
    const changedOffsetPickPattern=await preparePattern(changedOffsetPick,entry,auth(changedOffsetPick),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(changedOffsetPick))
    const changedOffsetPickRun=await run(changedOffsetPickPattern,{})
    if(changedOffsetPickRun.status!=='success')throw Error('changed offset failed')
    assert.equal(verifyReferenceProposal(offsetSites,changedOffsetPickPattern.sourceSites!,offsetEdit,offsetCall,'sources[1]',offsetReplacement,offsetUses,changedOffsetPickRun.sourceOutputs!,changedOffsetPickRun.sourceUses!),true)
    const changedOffsetSite=changedOffsetPickPattern.sourceSites!.calls.find(c=>c.operation==='offsetLine'&&c.arguments.some(a=>a.role==='sources[1]'))!
    assert.equal(verifyReferenceProposal(offsetSites,changedOffsetPickPattern.sourceSites!,offsetEdit,offsetCall,'sources[1]',offsetReplacement,offsetUses,changedOffsetPickRun.sourceOutputs!,changedOffsetPickRun.sourceUses!.filter(u=>u.target.site!==changedOffsetSite.id||u.role!=='sources[0]')),false)
    const wrongUntouched=changedOffsetPickRun.sourceOutputs!.find(o=>o.path.join('.')==='second')!
    assert.equal(verifyReferenceProposal(offsetSites,changedOffsetPickPattern.sourceSites!,offsetEdit,offsetCall,'sources[1]',offsetReplacement,offsetUses,changedOffsetPickRun.sourceOutputs!,changedOffsetPickRun.sourceUses!.map(u=>u.target.site===changedOffsetSite.id&&u.role==='sources[0]'?{...u,input:wrongUntouched}:u)),false)
    const malformedOffset=offsetPickRun.sourceInspections!.filter(r=>r.target.site!==offsetCall.id||r.role!=='sources[0]')
    const replay=new PatternSession(()=>auth(offsetPickSnapshot),()=>({run:async()=>({...offsetPickRun,sourceInspections:malformedOffset}),dispose:()=>{}}),5000)
    const rejected=await replay.run(offsetPickPattern,new Uint8Array(wasm),{})
    assert.equal(rejected.status,'success')
    if(rejected.status==='success')assert.equal(rejected.sourceOutputs,undefined,'incomplete offset roster must remove source authority')
    const equalOrigin=offsetOutputs.find(o=>o.path.join('.')==='equal')!
    const equalOccurrence={site:equalOrigin.site,instance:equalOrigin.instance,ordinal:equalOrigin.ordinal,projection:equalOrigin.projection,frames:equalOrigin.frames}
    const forgedUses=offsetUses.map(u=>u.target.site===offsetCall.id&&u.role==='sources[0]'?{...u,input:equalOccurrence}:u)
    const equalReplay=new PatternSession(()=>auth(offsetPickSnapshot),()=>({run:async()=>({...offsetPickRun,sourceUses:forgedUses}),dispose:()=>{}}),5000)
    const rejectedEqual=await equalReplay.run(offsetPickPattern,new Uint8Array(wasm),{})
    if(rejectedEqual.status==='success')assert.equal(rejectedEqual.sourceOutputs,undefined,'same-coordinates distinct source identity is a forged offset use')
    const opaqueSite=offsetOutputs.find(o=>o.path.join('.')==='opaque')!.site
    const omitOpaqueTail=(r:{target:{site:string};role:string})=>r.target.site!==opaqueSite||r.role!=='sources[1]'
    const opaqueReplay=new PatternSession(()=>auth(offsetPickSnapshot),()=>({run:async()=>({...offsetPickRun,sourceUses:offsetUses.filter(omitOpaqueTail),sourceInspections:offsetPickRun.sourceInspections!.filter(omitOpaqueTail)}),dispose:()=>{}}),5000)
    const rejectedOpaque=await opaqueReplay.run(offsetPickPattern,new Uint8Array(wasm),{})
    if(rejectedOpaque.status==='success')assert.equal(rejectedOpaque.sourceOutputs,undefined,'opaque source-list trailing operand cannot disappear from both ledgers')
    const repeatSite=offsetOutputs.find(o=>o.path.join('.')==='repeated')!.site
    assert.deepEqual(offsetPickRun.offsetInvocations!.filter(o=>o.site===repeatSite).map(o=>o.ordinal),[0,1])
    const removeHidden=(r:{target:{site:string;ordinal:number}})=>r.target.site!==repeatSite||r.target.ordinal!==1
    const hiddenReplay=new PatternSession(()=>auth(offsetPickSnapshot),()=>({run:async()=>({...offsetPickRun,sourceUses:offsetUses.filter(removeHidden),sourceInspections:offsetPickRun.sourceInspections!.filter(removeHidden)}),dispose:()=>{}}),5000)
    const rejectedHidden=await hiddenReplay.run(offsetPickPattern,new Uint8Array(wasm),{})
    assert.equal(rejectedHidden.status,'success')
    if(rejectedHidden.status==='success')assert.equal(rejectedHidden.sourceOutputs,undefined,'hidden whole offset invocation suffix cannot disappear')
    }
    const lineDistanceText=`import {canvas,definePart,point,segment,polarLine,reverse,arc,lineDistance,offset} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const p=point(10,3), line=segment(point(0,0),point(1,0))
  const alternative=reverse(polarLine(point(20,0),90,10))
  const curved=arc(point(0,20),5)
  const measured=lineDistance(p,line)
  const result=offset(p,measured,0)
  return {p,line,alternative,curved,result}
})
export const view=canvas({draw:()=>Drawing({})})
`
    const ldSnapshot:PatternSnapshot={...preview,revision:'line-distance',files:[{path:'entry.ts',text:lineDistanceText}]}
    const ldPattern=await preparePattern(ldSnapshot,entry,auth(ldSnapshot),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(ldSnapshot))
    const ldResult=await run(ldPattern,{})
    assert.equal(ldResult.status,'success',JSON.stringify(ldResult))
    if(ldResult.status!=='success')throw Error('Line distance Worker failed')
    const ldSites=ldPattern.sourceSites!,ldOutputs=ldResult.sourceOutputs!,ldUses=ldResult.sourceUses!,ldInspections=ldResult.sourceInspections!
    const ldCall=ldSites.calls.find(c=>c.operation==='lineDistance')!
    const ldReceipt=ldInspections.find(r=>r.target.site===ldCall.id&&r.role==='result')!
    assert.equal(ldReceipt.target.projection,'scalar');assert.deepEqual(ldReceipt.value,{kind:'number',value:3})
    assert.equal(validInspectionSites(ldSites,ldInspections),true)
    const ldQuery=inspectSourceEvaluation(ldSites,ldInspections,{file:'entry.ts',offset:ldCall.call.start,start:ldCall.call.start,end:ldCall.call.end},ldOutputs,undefined,ldResult.bindingInspections)
    assert.equal(ldQuery.status,'ok')
    if(ldQuery.status==='ok')assert.deepEqual(ldQuery.rows,[{role:'result',value:'3',copy:'3',unit:'mm'}])
    assert.deepEqual(ldResult.canvasGeometry!.find(g=>g.path.join('.')==='result'),{kind:'point',path:['result'],point:{x:13,y:3}})
    const ldAlternative=ldOutputs.find(o=>o.path.join('.')==='alternative')!,ldCurved=ldOutputs.find(o=>o.path.join('.')==='curved')!
    assert.equal(ldAlternative.pathKind,'segment')
    assert.ok(referencePickExpressions(ldSites,ldSnapshot,entry,auth(ldSnapshot),ldCall.id,'line',ldAlternative,ldUses).some(c=>c.expression==='alternative'))
    assert.deepEqual(referencePickExpressions(ldSites,ldSnapshot,entry,auth(ldSnapshot),ldCall.id,'line',ldCurved,ldUses),[])
    const ldEdit=planSourceEdit(ldSites,ldSnapshot,entry,auth(ldSnapshot),ldCall.id,'line','alternative')!
    const ldNextSnapshot:PatternSnapshot={...ldSnapshot,revision:'line-distance-repick',files:[{path:'entry.ts',text:lineDistanceText.slice(0,ldEdit.range.start)+ldEdit.newText+lineDistanceText.slice(ldEdit.range.end)}]}
    const ldNext=await preparePattern(ldNextSnapshot,entry,auth(ldNextSnapshot),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(ldNextSnapshot))
    const ldNextResult=await run(ldNext,{})
    assert.equal(ldNextResult.status,'success')
    if(ldNextResult.status!=='success')throw Error('Line distance proposal failed')
    assert.equal(verifyReferenceProposal(ldSites,ldNext.sourceSites!,ldEdit,ldCall,'line',ldAlternative,ldUses,ldNextResult.sourceOutputs!,ldNextResult.sourceUses!),true)
    assert.deepEqual(ldNextResult.canvasGeometry!.find(g=>g.path.join('.')==='result'),{kind:'point',path:['result'],point:{x:20,y:3}})
    const laText=`import {canvas,definePart,point,segment,polarLine,arc,lineAngle,offset} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const p=point(0,0),line=segment(p,point(10,0)),curve=arc(point(0,20),5)
  const diagonal=polarLine(point(3,5),45,10)
  const measured=lineAngle(line,'end',curve,'start')
  const result=offset(p,measured,0)
  return {p,line,curve,diagonal,result}
})
export const view=canvas({draw:()=>Drawing({})})
`
    const laSnapshot:PatternSnapshot={...preview,revision:'line-angle',files:[{path:'entry.ts',text:laText}]}
    const laPattern=await preparePattern(laSnapshot,entry,auth(laSnapshot),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(laSnapshot))
    const laRun=await run(laPattern,{})
    assert.equal(laRun.status,'success',JSON.stringify(laRun))
    if(laRun.status!=='success')throw Error('Line angle Worker failed')
    const laSites=laPattern.sourceSites!,laOutputs=laRun.sourceOutputs!,laUses=laRun.sourceUses!,laInspections=laRun.sourceInspections!
    const laCall=laSites.calls.find(c=>c.operation==='lineAngle')!
    const laRows=laInspections.filter(r=>r.target.site===laCall.id)
    assert.deepEqual(laRows.filter(r=>r.value.kind==='choice').map(r=>[r.role,r.value]),[['endpoint1',{kind:'choice',value:'end'}],['endpoint2',{kind:'choice',value:'start'}]])
    assert.equal(validInspectionSites(laSites,laInspections),true)
    assert.deepEqual(laRows.find(r=>r.role==='result')?.value,{kind:'number',value:90})
    for(const invalid of [
      laInspections.filter(r=>r.target.site!==laCall.id||r.role!=='endpoint2'),
      laInspections.map(r=>r.target.site===laCall.id&&r.role==='endpoint1'?{...r,value:{kind:'choice' as const,value:'left' as const}}:r),
      laInspections.map(r=>r.target.site===laCall.id&&r.role==='result'?{...r,value:{kind:'number' as const,value:91}}:r),
    ])assert.equal(validInspectionSites(laSites,invalid),false)
    const laQuery=inspectSourceEvaluation(laSites,laInspections,{file:'entry.ts',offset:laCall.call.start,start:laCall.call.start,end:laCall.call.end},laOutputs,undefined,laRun.bindingInspections)
    assert.equal(laQuery.status,'ok')
    if(laQuery.status==='ok')assert.deepEqual(laQuery.rows,[{role:'result',value:'90',copy:'90',unit:'deg'}])
    assert.deepEqual(laRun.canvasGeometry!.find(g=>g.path.join('.')==='result'),{kind:'point',path:['result'],point:{x:90,y:0}})
    const laAlternative=laOutputs.find(o=>o.path.join('.')==='diagonal')!,laPoint=laOutputs.find(o=>o.path.join('.')==='p')!
    assert.ok(referencePickExpressions(laSites,laSnapshot,entry,auth(laSnapshot),laCall.id,'line2',laAlternative,laUses).some(c=>c.expression==='diagonal'))
    assert.deepEqual(referencePickExpressions(laSites,laSnapshot,entry,auth(laSnapshot),laCall.id,'line2',laPoint,laUses),[])
    const laEdit=planSourceEdit(laSites,laSnapshot,entry,auth(laSnapshot),laCall.id,'line2','diagonal')!
    const laNextSnapshot:PatternSnapshot={...laSnapshot,revision:'line-angle-repick',files:[{path:'entry.ts',text:laText.slice(0,laEdit.range.start)+laEdit.newText+laText.slice(laEdit.range.end)}]}
    const laNext=await preparePattern(laNextSnapshot,entry,auth(laNextSnapshot),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(laNextSnapshot))
    const laNextRun=await run(laNext,{})
    assert.equal(laNextRun.status,'success',JSON.stringify(laNextRun))
    if(laNextRun.status!=='success')throw Error('Line angle proposal failed')
    assert.equal(verifyReferenceProposal(laSites,laNext.sourceSites!,laEdit,laCall,'line2',laAlternative,laUses,laNextRun.sourceOutputs!,laNextRun.sourceUses!),true)
    const laNextPoint=laNextRun.canvasGeometry!.find(g=>g.path.join('.')==='result')
    assert.ok(laNextPoint?.kind==='point'&&Math.abs(laNextPoint.point.x-45)<1e-9&&laNextPoint.point.y===0)
    const betweenText=`import {canvas,definePart,point,between,offset,polyline} from '@nuinuicad/sdk'
import type {Point} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const a=point(0,0), b=point(10,0), alternative=point(20,10), equal=point(0,0)
  const mid=between(a,b,{ratio:.5}), directed=between({start:a,end:b,distance:-4})
  const center=between(point(0,0),point(20,100),{ratio:.55})
  const printOrigin=offset(center,-60,-60)
  const square=polyline([printOrigin,offset(center,60,-60),offset(center,60,60),offset(center,-60,60)],true)
  const unchanged=point(7,9)
  const opts={ratio:.25}
  const opaque=between(a,b,opts)
  const repeated=(p:Point)=>between(p,b,{ratio:.2})
  const shared=repeated(a)
  repeated(equal)
  return {a,b,alternative,equal,mid,directed,printOrigin,square,unchanged,opaque,shared}
})
export const view=canvas({draw:()=>Drawing({})})
`
    const betweenSnapshot:PatternSnapshot={...preview,revision:'between-preview',files:[{path:'entry.ts',text:betweenText}]}
    const betweenPattern=await preparePattern(betweenSnapshot,entry,auth(betweenSnapshot),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(betweenSnapshot))
    const betweenResult=await run(betweenPattern,{})
    assert.equal(betweenResult.status,'success',JSON.stringify(betweenResult))
    if(betweenResult.status!=='success')throw Error('Between Worker failed')
    const betweenSites=betweenPattern.sourceSites!,betweenOutputs=betweenResult.sourceOutputs!,betweenUses=betweenResult.sourceUses!,betweenInspections=betweenResult.sourceInspections!
    const betweenOutput=betweenOutputs.find(o=>o.path.join('.')==='mid')!
    const betweenCall=betweenSites.calls.find(c=>c.id===betweenOutput.site)!
    assert.equal(betweenCall.operation,'between')
    assert.equal(validInspectionSites(betweenSites,betweenInspections),true)
    assert.equal(validInspectionSites(betweenSites,betweenInspections.filter(r=>r.target.site!==betweenCall.id||r.role!=='ratio')),false)
    assert.equal(validInspectionSites(betweenSites,betweenInspections.map(r=>r.target.site===betweenCall.id&&r.role==='ratio'?{...r,role:'distance'}:r)),false)
    const directedOutput=betweenOutputs.find(o=>o.path.join('.')==='directed')!
    assert.equal(validInspectionSites(betweenSites,betweenInspections.map(r=>r.target.site===directedOutput.site&&r.role==='distance'?{...r,role:'ratio'}:r)),false)
    const opaqueOutput=betweenOutputs.find(o=>o.path.join('.')==='opaque')!
    assert.ok(betweenInspections.some(r=>r.target.site===opaqueOutput.site&&r.role==='ratio'))
    assert.equal(betweenSites.calls.find(c=>c.id===opaqueOutput.site)?.arguments.some(a=>a.role==='ratio'),false)
    const missingStart=betweenUses.filter(u=>u.target.site!==betweenCall.id||u.role!=='start')
    const chosenBetween=betweenOutputs.find(o=>o.path.join('.')==='alternative')!
    assert.deepEqual(referencePickExpressions(betweenSites,betweenSnapshot,entry,auth(betweenSnapshot),betweenCall.id,'end',chosenBetween,missingStart),[])
    const replayBetween=async(reply:typeof betweenResult)=>{
      const session=new PatternSession(()=>auth(betweenSnapshot),()=>({run:async()=>reply,dispose:()=>{}}),5000)
      const accepted=await session.run(betweenPattern,new Uint8Array(wasm),{})
      assert.equal(accepted.status,'success')
      return session.sourceOccurrence(['mid'])
    }
    assert.ok(await replayBetween(betweenResult))
    assert.equal(await replayBetween({...betweenResult,sourceUses:missingStart}),undefined)
    const equalOrigin=betweenOutputs.find(o=>o.path.join('.')==='equal')!
    const samePointOrigin={site:equalOrigin.site,instance:equalOrigin.instance,ordinal:equalOrigin.ordinal,projection:equalOrigin.projection,frames:equalOrigin.frames}
    const forgedUses=betweenUses.map(u=>u.target.site===betweenCall.id&&u.role==='start'?{...u,input:samePointOrigin}:u)
    assert.equal(await replayBetween({...betweenResult,sourceUses:forgedUses}),undefined)
    const sharedOutput=betweenOutputs.find(o=>o.path.join('.')==='shared')!
    const excludeHidden=(r:{target:{site:string;ordinal:number}})=>r.target.site!==sharedOutput.site||r.target.ordinal!==1
    assert.ok(betweenResult.betweenInvocations!.some(o=>o.site===sharedOutput.site&&o.ordinal===1))
    assert.equal(await replayBetween({...betweenResult,sourceUses:betweenUses.filter(excludeHidden),sourceInspections:betweenInspections.filter(excludeHidden)}),undefined)
    assert.equal(await replayBetween({...betweenResult,betweenInvocations:betweenResult.betweenInvocations!.filter(o=>o.site!==sharedOutput.site||o.ordinal!==1)}),undefined)

    assert.deepEqual(betweenUses.filter(u=>u.target.site===betweenCall.id).map(u=>[u.role,u.input?.site]),[['start',betweenOutputs.find(o=>o.path.join('.')==='a')?.site],['end',betweenOutputs.find(o=>o.path.join('.')==='b')?.site]])
    const betweenRatio=betweenCall.arguments.find(a=>a.role==='ratio')!
    const betweenQuery=inspectSourceEvaluation(betweenSites,betweenInspections,{file:'entry.ts',offset:betweenRatio.value.start,start:betweenRatio.value.start,end:betweenRatio.value.end},betweenOutputs,betweenOutput,betweenResult.bindingInspections)
    assert.equal(betweenQuery.status,'ok')
    if(betweenQuery.status==='ok')assert.deepEqual(betweenQuery.rows,[{role:'ratio',value:'0.5',copy:'0.5',unit:'none'}])
    const betweenMid=betweenResult.canvasGeometry!.find(g=>g.path.join('.')==='mid')!
    assert.equal(betweenMid.kind,'point');assert.deepEqual(betweenMid.point,{x:5,y:0})
    const betweenReplacement=betweenOutputs.find(o=>o.path.join('.')==='alternative')!
    assert.ok(referencePickExpressions(betweenSites,betweenSnapshot,entry,auth(betweenSnapshot),betweenCall.id,'end',betweenReplacement,betweenUses).some(c=>c.expression==='alternative'))
    const betweenEdit=planSourceEdit(betweenSites,betweenSnapshot,entry,auth(betweenSnapshot),betweenCall.id,'end','alternative')!
    const betweenProposed:PatternSnapshot={...betweenSnapshot,revision:'between-pick',files:[{path:'entry.ts',text:betweenText.slice(0,betweenEdit.range.start)+betweenEdit.newText+betweenText.slice(betweenEdit.range.end)}]}
    const nextBetween=await preparePattern(betweenProposed,entry,auth(betweenProposed),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(betweenProposed))
    const nextBetweenResult=await run(nextBetween,{})
    assert.equal(nextBetweenResult.status,'success')
    if(nextBetweenResult.status!=='success')throw Error('Between pick proposal failed')
    assert.equal(verifyReferenceProposal(betweenSites,nextBetween.sourceSites!,betweenEdit,betweenCall,'end',betweenReplacement,betweenUses,nextBetweenResult.sourceOutputs!,nextBetweenResult.sourceUses!),true)
    const nextBetweenSite=nextBetweenResult.sourceOutputs!.find(o=>o.path.join('.')==='mid')!.site
    assert.equal(verifyReferenceProposal(betweenSites,nextBetween.sourceSites!,betweenEdit,betweenCall,'end',betweenReplacement,betweenUses,nextBetweenResult.sourceOutputs!,nextBetweenResult.sourceUses!.filter(u=>u.target.site!==nextBetweenSite||u.role!=='start')),false)

    const betweenChanged=nextBetweenResult.canvasGeometry!.find(g=>g.path.join('.')==='mid')!
    assert.equal(betweenChanged.kind,'point');assert.deepEqual(betweenChanged.point,{x:10,y:5})
    const anchorSnapshot:PatternSnapshot={...betweenSnapshot,revision:'between-print-anchor',files:[{path:'entry.ts',text:betweenText.replace('ratio:.55','ratio:.60')}]}
    const anchorPattern=await preparePattern(anchorSnapshot,entry,auth(anchorSnapshot),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(anchorSnapshot))
    const anchorResult=await run(anchorPattern,{})
    assert.equal(anchorResult.status,'success')
    if(anchorResult.status!=='success')throw Error('Between anchor proposal failed')
    for(const r of [betweenResult,anchorResult])assert.ok(!r.canvasGeometry!.some(g=>g.path[0]==='center'))
    const oldSquare=betweenResult.canvasGeometry!.find(g=>g.path.join('.')==='square')!,newSquare=anchorResult.canvasGeometry!.find(g=>g.path.join('.')==='square')!
    assert.equal(oldSquare.kind,'polyline');assert.equal(newSquare.kind,'polyline')
    assert.deepEqual(oldSquare.segments.map(s=>s.length),[120,120,120,120])
    assert.deepEqual(newSquare.segments.map(s=>s.length),[120,120,120,120])
    for(const [i,s] of oldSquare.segments.entries()){
      const n=newSquare.segments[i]!
      for(const role of ['start','end'] as const)assert.ok(Math.abs(n[role].x-s[role].x-1)<1e-9&&Math.abs(n[role].y-s[role].y-5)<1e-9)
    }
    const oldOrigin=betweenResult.canvasGeometry!.find(g=>g.path.join('.')==='printOrigin')!,newOrigin=anchorResult.canvasGeometry!.find(g=>g.path.join('.')==='printOrigin')!
    assert.equal(oldOrigin.kind,'point');assert.equal(newOrigin.kind,'point')
    assert.ok(Math.abs(newOrigin.point.x-oldOrigin.point.x-1)<1e-9&&Math.abs(newOrigin.point.y-oldOrigin.point.y-5)<1e-9)
    assert.deepEqual(anchorResult.canvasGeometry!.find(g=>g.path.join('.')==='unchanged'),betweenResult.canvasGeometry!.find(g=>g.path.join('.')==='unchanged'))

    const polarLineText=`import {canvas,definePart,point,polarLine} from '@nuinuicad/sdk'
import type {Point} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const a=point(0,0), equal=point(0,0), alternative=point(20,10)
  const ray=polarLine(a,90,8), negative=polarLine({start:a,angle:0,length:-5})
  const create=(p:Point)=>polarLine(p,0,3)
  const visible=create(a)
  create(equal)
  return {a,equal,alternative,ray,rayTip:ray.end,negative,visible}
})
export const view=canvas({draw:()=>Drawing({})})
`
    const polarLineSnapshot:PatternSnapshot={...preview,revision:'polar-line',files:[{path:'entry.ts',text:polarLineText}]}
    const polarLinePattern=await preparePattern(polarLineSnapshot,entry,auth(polarLineSnapshot),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(polarLineSnapshot))
    const polarLineResult=await run(polarLinePattern,{})
    assert.equal(polarLineResult.status,'success',JSON.stringify(polarLineResult))
    if(polarLineResult.status!=='success')throw Error('Polar line Worker failed')
    const polarLineSites=polarLinePattern.sourceSites!,polarLineOutputs=polarLineResult.sourceOutputs!,polarLineUses=polarLineResult.sourceUses!,polarLineInspections=polarLineResult.sourceInspections!
    const polarLineOutput=polarLineOutputs.find(o=>o.path.join('.')==='ray')!,polarLineTip=polarLineOutputs.find(o=>o.path.join('.')==='rayTip')!,polarCall=polarLineSites.calls.find(c=>c.id===polarLineOutput.site)!
    assert.equal(polarCall.operation,'polarLine');assert.equal(polarLineTip.projection,'end');assert.equal(polarLineTip.site,polarLineOutput.site)
    assert.equal(validInspectionSites(polarLineSites,polarLineInspections),true)
    assert.equal(validInspectionSites(polarLineSites,polarLineInspections.filter(r=>r.target.site!==polarCall.id||r.role!=='length')),false)
    const polarLength=polarCall.arguments.find(a=>a.role==='length')!
    const polarLineQuery=inspectSourceEvaluation(polarLineSites,polarLineInspections,{file:'entry.ts',offset:polarLength.value.start,start:polarLength.value.start,end:polarLength.value.end},polarLineOutputs,polarLineOutput,polarLineResult.bindingInspections)
    assert.equal(polarLineQuery.status,'ok')
    if(polarLineQuery.status==='ok')assert.equal(polarLineQuery.rows[0]?.copy,'8')
    const ray=polarLineResult.canvasGeometry!.find(g=>g.path.join('.')==='ray')!
    assert.equal(ray.kind,'segment');assert.deepEqual(ray.start,{x:0,y:0});assert.ok(Math.abs(ray.end.x)<1e-9&&Math.abs(ray.end.y-8)<1e-9)
    const polarReplacement=polarLineOutputs.find(o=>o.path.join('.')==='alternative')!
    assert.ok(referencePickExpressions(polarLineSites,polarLineSnapshot,entry,auth(polarLineSnapshot),polarCall.id,'start',polarReplacement,polarLineUses).some(c=>c.expression==='alternative'))
    const editPolar=planSourceEdit(polarLineSites,polarLineSnapshot,entry,auth(polarLineSnapshot),polarCall.id,'start','alternative')!
    const nextPolarSnapshot:PatternSnapshot={...polarLineSnapshot,revision:'polar-line-pick',files:[{path:'entry.ts',text:polarLineText.slice(0,editPolar.range.start)+editPolar.newText+polarLineText.slice(editPolar.range.end)}]}
    const nextPolar=await preparePattern(nextPolarSnapshot,entry,auth(nextPolarSnapshot),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(nextPolarSnapshot))
    const nextPolarResult=await run(nextPolar,{})
    assert.equal(nextPolarResult.status,'success')
    if(nextPolarResult.status!=='success')throw Error('Polar line Pick proposal failed')
    assert.equal(verifyReferenceProposal(polarLineSites,nextPolar.sourceSites!,editPolar,polarCall,'start',polarReplacement,polarLineUses,nextPolarResult.sourceOutputs!,nextPolarResult.sourceUses!),true)
    const changedRay=nextPolarResult.canvasGeometry!.find(g=>g.path.join('.')==='ray')!
    assert.equal(changedRay.kind,'segment');assert.deepEqual(changedRay.start,{x:20,y:10});assert.deepEqual(changedRay.end,{x:20,y:18})
    const replayPolar=async(reply:typeof polarLineResult)=>{
      const session=new PatternSession(()=>auth(polarLineSnapshot),()=>({run:async()=>reply,dispose:()=>{}}),5000)
      const accepted=await session.run(polarLinePattern,new Uint8Array(wasm),{})
      assert.equal(accepted.status,'success')
      return session.sourceOccurrence(['ray'])
    }
    assert.ok(await replayPolar(polarLineResult))
    const equalPolar=polarLineOutputs.find(o=>o.path.join('.')==='equal')!
    const equalPolarOrigin={site:equalPolar.site,instance:equalPolar.instance,ordinal:equalPolar.ordinal,projection:equalPolar.projection,frames:equalPolar.frames}
    assert.equal(await replayPolar({...polarLineResult,sourceUses:polarLineUses.map(u=>u.target.site===polarCall.id&&u.role==='start'?{...u,input:equalPolarOrigin}:u)}),undefined)
    const sharedPolar=polarLineOutputs.find(o=>o.path.join('.')==='visible')!
    const omitHiddenPolar=(r:{target:{site:string;ordinal:number}})=>r.target.site!==sharedPolar.site||r.target.ordinal!==1
    assert.ok(polarLineResult.polarLineInvocations!.some(o=>o.site===sharedPolar.site&&o.ordinal===1))
    assert.equal(await replayPolar({...polarLineResult,sourceUses:polarLineUses.filter(omitHiddenPolar),sourceInspections:polarLineInspections.filter(omitHiddenPolar)}),undefined)
    const stationSnapshot:PatternSnapshot={...preview,revision:'on-line-preview',files:[{path:'entry.ts',text:`
import {canvas,definePart,point,segment,arc,join,onLine} from '@nuinuicad/sdk'
const line=segment(point(0,0),point(10,0))
const alternative=segment(point(0,10),point(20,10))
const Drawing=definePart(()=>{
  const station=onLine({path:line,ratio:.5,from:'end'})
  const pos=onLine(line,3)
  const mixed=onLine(line,{distance:4})
  const derived=segment(station,pos)
  return {line,alternative,station,pos,mixed,derived}
})
export const view=canvas({draw:()=>Drawing({})})
`}]}
    const stationPattern=await preparePattern(stationSnapshot,entry,auth(stationSnapshot),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(stationSnapshot))
    const stationResult=await run(stationPattern,{})
    assert.equal(stationResult.status,'success',JSON.stringify(stationResult))
    if(stationResult.status!=='success')throw Error('OnLine Worker failed')
    const stationSites=stationPattern.sourceSites!,stationOutputs=stationResult.sourceOutputs!,stationUses=stationResult.sourceUses!
    assert.equal(validInspectionSites(stationSites,stationResult.sourceInspections!),true)
    const stationOutput=stationOutputs.find(o=>o.path.join('.')==='station')!
    const stationCall=stationSites.calls.find(c=>c.id===stationOutput.site)!
    assert.equal(stationCall.operation,'onLine')
    assert.equal(stationCall.arguments.find(a=>a.role==='path')?.referenceKind,'path')
    const fromArg=stationCall.arguments.find(a=>a.role==='from')!
    const choiceQuery=inspectSourceEvaluation(stationSites,stationResult.sourceInspections!,{file:'entry.ts',offset:fromArg.value.start,start:fromArg.value.start,end:fromArg.value.end},stationOutputs,stationOutput,stationResult.bindingInspections)
    assert.equal(choiceQuery.status,'ok')
    if(choiceQuery.status==='ok')assert.ok(choiceQuery.rows.some(row=>row.role==='from'&&row.copy==='end'))
    const ratioArg=stationCall.arguments.find(a=>a.role==='ratio')!
    const ratioQuery=inspectSourceEvaluation(stationSites,stationResult.sourceInspections!,{file:'entry.ts',offset:ratioArg.value.start,start:ratioArg.value.start,end:ratioArg.value.end},stationOutputs,stationOutput,stationResult.bindingInspections)
    assert.equal(ratioQuery.status,'ok')
    if(ratioQuery.status==='ok')assert.deepEqual(ratioQuery.rows,[{role:'ratio',value:'0.5',copy:'0.5',unit:'none'}])
    assert.ok(stationUses.some(u=>u.target.site===stationCall.id&&u.role==='path'&&u.input?.site===stationOutputs.find(o=>o.path.join('.')==='line')?.site))
    const placed=stationResult.canvasGeometry!.find(g=>g.path.join('.')==='station')
    assert.equal(placed?.kind,'point')
    if(placed?.kind==='point')assert.deepEqual(placed.point,{x:5,y:0})
    const chosenPath=stationOutputs.find(o=>o.path.join('.')==='alternative')!
    assert.ok(referencePickExpressions(stationSites,stationSnapshot,entry,auth(stationSnapshot),stationCall.id,'path',chosenPath,stationUses).some(c=>c.expression==='alternative'))
    const stationEdit=planSourceEdit(stationSites,stationSnapshot,entry,auth(stationSnapshot),stationCall.id,'path','alternative')!
    assert.ok(stationEdit)
    const stationText=stationSnapshot.files[0]!.text
    const stationProposed:PatternSnapshot={...stationSnapshot,revision:'on-line-pick',files:[{path:'entry.ts',text:stationText.slice(0,stationEdit.range.start)+stationEdit.newText+stationText.slice(stationEdit.range.end)}]}
    const nextStation=await preparePattern(stationProposed,entry,auth(stationProposed),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(stationProposed))
    const nextStationResult=await run(nextStation,{})
    assert.equal(nextStationResult.status,'success',JSON.stringify(nextStationResult))
    if(nextStationResult.status!=='success')throw Error('OnLine pick proposal failed')
    assert.equal(verifyReferenceProposal(stationSites,nextStation.sourceSites!,stationEdit,stationCall,'path',chosenPath,stationUses,nextStationResult.sourceOutputs!,nextStationResult.sourceUses!),true)
    const movedStation=nextStationResult.canvasGeometry!.find(g=>g.path.join('.')==='station')
    if(movedStation?.kind==='point')assert.deepEqual(movedStation.point,{x:10,y:10})
    const derivedLine=nextStationResult.canvasGeometry!.find(g=>g.path.join('.')==='derived')
    assert.equal(derivedLine?.kind,'segment')
    if(derivedLine?.kind==='segment')assert.deepEqual(derivedLine.start,{x:10,y:10})
    // Restore earlier actual Canvas for the existing pick/navigation assertions.
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(preview))
    assert.equal((await run(candidate,{})).status,'success')
    const pointReceipt=await occurrence(['a'])
    assert.ok(pointReceipt)
    const aBindings=pointReceipt.occurrence.bindings?.map(b=>[bindingName(b.binding),b.members] as const)
    assert.ok(aBindings?.some(([name,members])=>name==='a'&&members.length===0))
    assert.ok(aBindings?.some(([name,members])=>name==='items'&&JSON.stringify(members)==='["0"]'))
    assert.ok(aBindings?.some(([name,members])=>name==='alias'&&members.length===0))
    const endpoints=(await occurrence(['line','start']))?.occurrence.bindings
    assert.ok(endpoints?.some(b=>bindingName(b.binding)==='line'&&JSON.stringify(b.members)==='["start"]'))
    assert.ok(!endpoints?.some(b=>bindingName(b.binding)==='a'))
    assert.deepEqual((await occurrence(['items','0']))?.occurrence.bindings,pointReceipt.occurrence.bindings)
    const lineUse=drawn.sourceUses?.find(u=>u.target.site===(candidate.sourceSites?.calls.find(c=>c.operation==='segment')?.id)&&u.role==='start')
    assert.ok(lineUse?.input)
    assert.equal(lineUse.input.site,pointReceipt.occurrence.site)
    assert.equal(lineUse.input.instance,pointReceipt.occurrence.instance)
    assert.equal(lineUse.input.ordinal,pointReceipt.occurrence.ordinal)
    assert.equal(lineUse.input.projection,'result')
    const curveUse=drawn.sourceUses?.filter(u=>u.target.site===candidate.sourceSites?.calls.find(c=>c.operation==='bezier')?.id)
    assert.deepEqual(curveUse?.map(u=>u.role).sort(),['end','start'])
    // The actual selected object differs from its coordinate-identical
    // sibling. Proposal verification uses the consumed SDK object receipt.
    const lineSite=candidate.sourceSites!.calls.find(c=>c.operation==='segment')!
    const end=lineSite.arguments.find(a=>a.role==='end')!
    const selectedC=drawn.sourceOutputs?.find(o=>JSON.stringify(o.path)==='["c"]')
    assert.ok(selectedC)
    assert.equal(inspectReferencePick(candidate.sourceSites!,preview,entry,auth(preview),'entry.ts',{start:end.value.end,end:end.value.end})?.argument.role,'end')
    const choices=referencePickExpressions(candidate.sourceSites!,preview,entry,auth(preview),lineSite.id,'end',selectedC,drawn.sourceUses!)
    assert.ok(choices.some(choice=>choice.expression==='c'))
    assert.ok(choices.some(choice=>choice.expression==='items[2]!'))
    assert.ok(!choices.some(choice=>choice.expression==='b'))
    const generatedPoint=drawn.sourceOutputs?.find(o=>JSON.stringify(o.path)==='["generated","1"]')
    assert.ok(generatedPoint)
    assert.ok(referencePickExpressions(candidate.sourceSites!,preview,entry,auth(preview),lineSite.id,'end',generatedPoint,drawn.sourceUses!)
      .some(choice=>choice.expression==='generated[1]!'))
    const edit=planSourceEdit(candidate.sourceSites!,preview,entry,auth(preview),lineSite.id,'end','c')!
    assert.ok(edit)
    const proposed:PatternSnapshot={...preview,revision:'proposal',files:[{path:'entry.ts',text:text.slice(0,edit.range.start)+edit.newText+text.slice(edit.range.end)}]}
    const proposal=await preparePattern(proposed,entry,auth(proposed),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(proposed))
    const proposedResult=await run(proposal,{})
    assert.equal(proposedResult.status,'success')
    if(proposedResult.status!=='success')throw Error('Proposed preview failed')
    assert.equal(verifyReferenceProposal(candidate.sourceSites!,proposal.sourceSites!,edit,lineSite,'end',selectedC,drawn.sourceUses!,proposedResult.sourceOutputs!,proposedResult.sourceUses!),true)
    // Old unchanged evaluation (same coordinates) consumes b, not c.
    assert.equal(verifyReferenceProposal(candidate.sourceSites!,candidate.sourceSites!,edit,lineSite,'end',selectedC,drawn.sourceUses!,drawn.sourceOutputs!,drawn.sourceUses!),false)
    assert.deepEqual((await stats()).traffic,[{requests:1,responses:1}])
    // A new two-hole declaration is not executed until the last selected
    // reference is ready. Its only provisional geometry is the exact prior
    // real Worker result; verify all picks from the complete real proposal.
    const insertAt=text.indexOf('  return {a,b,c')
    const snippet='  const fresh=segment( , )\n'
    const freshText=text.slice(0,insertAt)+snippet+text.slice(insertAt)
    const freshSnapshot={...preview,revision:'fresh-draft',files:[{path:'entry.ts',text:freshText}]}
    const firstOffset=freshText.indexOf('segment( , )')+'segment( '.length
    const firstSelection={start:firstOffset,end:firstOffset}
    const firstDraft=inspectFreshReferenceDraft(candidate.sourceSites!,preview,freshSnapshot,entry,auth(freshSnapshot),'entry.ts',firstSelection)
    assert.deepEqual(firstDraft?.holes.map(h=>h.role),['start','end'])
    const actualA=drawn.sourceOutputs!.find(o=>o.path.join('.')==='a')!
    const firstChoices=freshReferenceExpressions(candidate.sourceSites!,preview,freshSnapshot,entry,auth(freshSnapshot),'entry.ts',firstSelection,actualA,firstDraft)
    assert.ok(firstChoices.some(c=>c.expression==='a'))
    assert.deepEqual(freshReferenceExpressions(candidate.sourceSites!,preview,freshSnapshot,entry,auth(freshSnapshot),'entry.ts',firstSelection,actualA,{...firstDraft!}),[],'shape alone cannot authorize a cached role proof')
    assert.ok(!firstChoices.some(c=>c.expression==='items[0]!'),'partial pick must not assume mutable array membership')
    const wholePath=drawn.sourceOutputs!.find(o=>o.path.join('.')==='line')!
    assert.deepEqual(freshReferenceExpressions(candidate.sourceSites!,preview,freshSnapshot,entry,auth(freshSnapshot),'entry.ts',firstSelection,wholePath),[],'a path cannot fill a point hole')
    const freshRoster=[wholePath,actualA]
    assert.deepEqual(freshReferenceExpressionRoster(candidate.sourceSites!,preview,freshSnapshot,entry,auth(freshSnapshot),'entry.ts',firstSelection,freshRoster,firstDraft!,drawn.sourceUses!),
      freshRoster.map(selected=>({selected,choices:freshReferenceExpressions(candidate.sourceSites!,preview,freshSnapshot,entry,auth(freshSnapshot),'entry.ts',firstSelection,selected,firstDraft,drawn.sourceUses!)})).filter(v=>v.choices.length))
    const firstPick=planFreshReference(candidate.sourceSites!,preview,freshSnapshot,entry,auth(freshSnapshot),'entry.ts',firstSelection,firstChoices.find(c=>c.expression==='a')!,firstDraft)!
    assert.ok(firstPick&&!firstPick.completed)
    const partialText=freshText.slice(0,firstPick.write.range.start)+firstPick.write.newText+freshText.slice(firstPick.write.range.end)
    const partial={...freshSnapshot,revision:'fresh-partial',files:[{path:'entry.ts',text:partialText}]}
    const secondOffset=partialText.indexOf('segment( a, )')+'segment( a, '.length
    const secondSelection={start:secondOffset,end:secondOffset}
    assert.equal(inspectFreshReferenceDraft(candidate.sourceSites!,preview,partial,entry,auth(partial),'entry.ts',secondSelection)?.selected.role,'end')
    const secondChoices=freshReferenceExpressions(candidate.sourceSites!,preview,partial,entry,auth(partial),'entry.ts',secondSelection,selectedC)
    const secondPick=planFreshReference(candidate.sourceSites!,preview,partial,entry,auth(partial),'entry.ts',secondSelection,secondChoices.find(c=>c.expression==='c')!)!
    assert.ok(secondPick?.completed)
    const finalText=partialText.slice(0,secondPick.write.range.start)+secondPick.write.newText+partialText.slice(secondPick.write.range.end)
    const finalSnapshot={...partial,revision:'fresh-complete',files:[{path:'entry.ts',text:finalText}]}
    const finalPattern=await preparePattern(finalSnapshot,entry,auth(finalSnapshot),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(finalSnapshot))
    const finalRun=await run(finalPattern,{})
    assert.equal(finalRun.status,'success',JSON.stringify(finalRun))
    if(finalRun.status!=='success')throw Error('fresh proposal failed')
    const insertion={file:'entry.ts',range:{start:secondPick.insertion.start,end:secondPick.insertion.start},oldText:'',newText:finalText.slice(secondPick.insertion.start,secondPick.insertion.end)}
    const selectedBoth=[{role:'start',selected:actualA},{role:'end',selected:selectedC}]
    assert.equal(verifyFreshReferenceProposal(candidate.sourceSites!,finalPattern.sourceSites!,insertion,secondPick.call,'segment',selectedBoth,finalRun.sourceOutputs!,finalRun.sourceUses!),true)
    const otherB=drawn.sourceOutputs!.find(o=>o.path.join('.')==='b')!
    assert.equal(verifyFreshReferenceProposal(candidate.sourceSites!,finalPattern.sourceSites!,insertion,secondPick.call,'segment',[{role:'start',selected:actualA},{role:'end',selected:otherB}],finalRun.sourceOutputs!,finalRun.sourceUses!),false,'equal coordinates cannot prove a different point')
    assert.equal(verifyFreshReferenceProposal(candidate.sourceSites!,finalPattern.sourceSites!,insertion,secondPick.call,'segment',selectedBoth,finalRun.sourceOutputs!,finalRun.sourceUses!.filter(u=>u.role!=='start'||u.target.site!=='entry.ts:'+secondPick.call.start)),false,'every picked role needs an actual use')
    // Erasing two previously evaluated values is a distinct draft
    // origin, not a newly inserted statement. The ledger maps each old
    // value range and retains the actual old target-use roster per role.
    const erasedText=text.replace('const line=segment(a,b)','const line=segment(  ,  )')
    const erased={...preview,revision:'erased-two',files:[{path:'entry.ts',text:erasedText}]}
    const er1=erasedText.indexOf('segment(  ,  )')+'segment( '.length
    const erSel1={start:er1,end:er1+1}
    const erDraft1=inspectExistingReferenceDraft(candidate.sourceSites!,preview,erased,entry,auth(erased),'entry.ts',erSel1)!
    assert.deepEqual(erDraft1.holes.map(h=>h.role),['start','end'])
    const erChoices1=freshReferenceExpressions(candidate.sourceSites!,preview,erased,entry,auth(erased),'entry.ts',erSel1,otherB,erDraft1,drawn.sourceUses!)
    const erPlan1=planFreshReference(candidate.sourceSites!,preview,erased,entry,auth(erased),'entry.ts',erSel1,erChoices1.find(c=>c.expression==='b')!,erDraft1)!
    assert.ok(erPlan1&&!erPlan1.completed&&erPlan1.changes)
    const erPartialText=erasedText.slice(0,erPlan1.write.range.start)+erPlan1.write.newText+erasedText.slice(erPlan1.write.range.end)
    const erPartial={...erased,revision:'erased-partial',files:[{path:'entry.ts',text:erPartialText}]}
    const er2=erPartialText.indexOf('segment( b,  )')+'segment( b, '.length
    const erSel2={start:er2,end:er2+1}
    assert.equal(inspectExistingReferenceDraft(candidate.sourceSites!,preview,erPartial,entry,auth(erPartial),'entry.ts',erSel2,[...erPlan1.changes!]),undefined,'changed value without genuine partial ledger is inadmissible')
    const erDraft2=inspectExistingReferenceDraft(candidate.sourceSites!,preview,erPartial,entry,auth(erPartial),'entry.ts',erSel2,erPlan1.changes)!
    assert.equal(erDraft2.selected.role,'end')
    const erChoices2=freshReferenceExpressions(candidate.sourceSites!,preview,erPartial,entry,auth(erPartial),'entry.ts',erSel2,selectedC,erDraft2,drawn.sourceUses!)
    const erPlan2=planFreshReference(candidate.sourceSites!,preview,erPartial,entry,auth(erPartial),'entry.ts',erSel2,erChoices2.find(c=>c.expression==='c')!,erDraft2)!
    assert.ok(erPlan2?.completed&&erPlan2.changes)
    const erFinalText=erPartialText.slice(0,erPlan2.write.range.start)+erPlan2.write.newText+erPartialText.slice(erPlan2.write.range.end)
    assert.ok(erFinalText.includes('const line=segment( b, c)'),'exact placeholder bytes replaced, surrounding whitespace retained')
    const erFinal={...erased,revision:'erased-final',files:[{path:'entry.ts',text:erFinalText}]}
    const erPattern=await preparePattern(erFinal,entry,auth(erFinal),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(erFinal))
    const erRun=await run(erPattern,{})
    assert.equal(erRun.status,'success',JSON.stringify(erRun))
    if(erRun.status!=='success')throw Error('existing two-slot proposal failed')
    const erPicks=[{role:'start',selected:otherB,uses:drawn.sourceUses!},{role:'end',selected:selectedC,uses:drawn.sourceUses!}]
    assert.equal(verifyExistingReferenceProposal(candidate.sourceSites!,erPattern.sourceSites!,lineSite,erPlan2.changes,erPicks,erRun.sourceOutputs!,erRun.sourceUses!),true)
    assert.equal(verifyExistingReferenceProposal(candidate.sourceSites!,erPattern.sourceSites!,lineSite,erPlan2.changes,[erPicks[0]!,{...erPicks[1]!,selected:otherB}],erRun.sourceOutputs!,erRun.sourceUses!),false,'coincident endpoint identity differs')
    assert.equal(verifyExistingReferenceProposal(candidate.sourceSites!,erPattern.sourceSites!,lineSite,erPlan2.changes,[erPicks[0]!,{...erPicks[1]!,uses:[]}],erRun.sourceOutputs!,erRun.sourceUses!),false,'every role retains its old actual roster')
    const copyText=`import {canvas,definePart,point,segment} from '@nuinuicad/sdk'
const Frozen=definePart((_:object)=>({mark:point(-5,8)}))
const Piece=definePart((_:object)=>{
  const a=point(0,0), b=point(10,0)
  const items=[a], wrapper={p:a}, frozen=Frozen({})
  const l=segment(a,a)
  items[0]=b
  wrapper.p=point(10,0)
  const later=point(5,3)
  return { l,b,items,wrapper,frozen,later }
})
export const view=canvas({draw:()=>Piece({})})
`
    const copySnapshot={...preview,revision:'copy',files:[{path:'entry.ts',text:copyText}]}
    const copyPattern=await preparePattern(copySnapshot,entry,auth(copySnapshot),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(copySnapshot))
    const copyRun=await run(copyPattern,{})
    assert.equal(copyRun.status,'success')
    if(copyRun.status!=='success')throw Error('copy run failed')
    const copyTarget=copyPattern.sourceSites!.calls.find(c=>c.operation==='segment')!
    const copyEnd=copyTarget.arguments.find(a=>a.role==='end')!
    const later=copyRun.sourceOutputs!.find(o=>o.path.join('.')==='later')!
    const b=copyRun.sourceOutputs!.find(o=>o.path.join('.')==='b')!
    const copyLater=referenceCopyExpressions(copyPattern.sourceSites!,copySnapshot,entry,auth(copySnapshot),'entry.ts',copyEnd.value.start,later,copyRun.sourceUses!)
    const copyB=referenceCopyExpressions(copyPattern.sourceSites!,copySnapshot,entry,auth(copySnapshot),'entry.ts',copyEnd.value.start,b,copyRun.sourceUses!)
    assert.equal(planSourceEdit(copyPattern.sourceSites!,copySnapshot,entry,auth(copySnapshot),copyTarget.id,'end','later'),undefined)
    const invalidCopy=planSourceEdit(copyPattern.sourceSites!,copySnapshot,entry,auth(copySnapshot),copyTarget.id,'end','items[0]!')!
    const mutated={...copySnapshot,revision:'copy-proposed',files:[{path:'entry.ts',text:copyText.slice(0,invalidCopy.range.start)+invalidCopy.newText+copyText.slice(invalidCopy.range.end)}]}
    const mutatedPattern=await preparePattern(mutated,entry,auth(mutated),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(mutated))
    const mutatedRun=await run(mutatedPattern,{})
    assert.equal(mutatedRun.status,'success')
    if(mutatedRun.status!=='success')throw Error('mutated run failed')
    assert.equal(verifyReferenceProposal(copyPattern.sourceSites!,mutatedPattern.sourceSites!,invalidCopy,copyTarget,'end',b,copyRun.sourceUses!,mutatedRun.sourceOutputs!,mutatedRun.sourceUses!),false)
    const copySlot={start:copyEnd.value.start,end:copyEnd.value.end}
    const copyCandidates=referenceCopyCandidates(copyPattern.sourceSites!,copySnapshot,entry,auth(copySnapshot),'entry.ts',copySlot,b,copyRun.sourceUses!)
    assert.equal(copyCandidates.target?.call.id,copyTarget.id)
    assert.equal(copyCandidates.choices.find(c=>c.expression==='b')?.requiresProposal,false)
    assert.equal(copyCandidates.choices.find(c=>c.expression==='items[0]!')?.requiresProposal,true)
    const frozen=copyRun.sourceOutputs!.find(o=>o.path.join('.')==='frozen.mark')!
    const frozenChoices=referenceCopyCandidates(copyPattern.sourceSites!,copySnapshot,entry,auth(copySnapshot),'entry.ts',copySlot,frozen,copyRun.sourceUses!)
    assert.equal(frozenChoices.choices.find(c=>c.expression==='frozen.mark')?.requiresProposal,false,'direct frozen SDK part property is stable')
    const wrapper=copyRun.sourceOutputs!.find(o=>o.path.join('.')==='wrapper.p')!
    const objectChoices=referenceCopyCandidates(copyPattern.sourceSites!,copySnapshot,entry,auth(copySnapshot),'entry.ts',copySlot,wrapper,copyRun.sourceUses!)
    assert.deepEqual(objectChoices.choices,[],'ordinary author objects do not carry SDK binding authority')
    const genericObject=referenceCopyCandidates(copyPattern.sourceSites!,copySnapshot,entry,auth(copySnapshot),'entry.ts',{start:copyText.indexOf('const l=segment'),end:copyText.indexOf('const l=segment')},wrapper,copyRun.sourceUses!)
    assert.deepEqual(genericObject.choices,[],'no exact target for a mutable property proposal')

    const repeatText=`import {canvas,definePart,point,segment} from '@nuinuicad/sdk'
const Piece=definePart((_:object)=>{
  const a=point(0,0),b=point(10,0)
  const hidden=point.call(undefined,{x:20,y:0})
  const list=[b]
  const lines=[]
  for(let i=0;i<2;i++){
    if(i===1)list[0]=hidden
    const old=i===0?a:hidden
    lines.push(segment(a,old))
  }
  list[0]=b
  return {lines,b,list}
})
export const view=canvas({draw:()=>Piece({})})
`
    const repeatSnapshot={...preview,revision:'repeat',files:[{path:'entry.ts',text:repeatText}]}
    const repeatPattern=await preparePattern(repeatSnapshot,entry,auth(repeatSnapshot),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(repeatSnapshot))
    const repeatRun=await run(repeatPattern,{})
    assert.equal(repeatRun.status,'success')
    if(repeatRun.status!=='success')throw Error('repeat run failed')
    const repeatTarget=repeatPattern.sourceSites!.calls.find(c=>c.operation==='segment')!
    const repeatSelected=repeatRun.sourceOutputs!.find(o=>o.path.join('.')==='b')!
    const repeatChoices=referencePickExpressions(repeatPattern.sourceSites!,repeatSnapshot,entry,auth(repeatSnapshot),repeatTarget.id,'end',repeatSelected,repeatRun.sourceUses!)
    assert.deepEqual(repeatChoices,[])
    const oldRoster=repeatRun.sourceUses!.filter(u=>u.target.site===repeatTarget.id&&u.role==='end')
    assert.equal(oldRoster.length,2)
    assert.deepEqual(oldRoster.map(u=>[u.target.ordinal,!!u.input]),[[0,true],[1,false]])
    const repeatEdit=planSourceEdit(repeatPattern.sourceSites!,repeatSnapshot,entry,auth(repeatSnapshot),repeatTarget.id,'end','list[0]!')!
    const repeatProposal={...repeatSnapshot,revision:'repeat-proposed',files:[{path:'entry.ts',text:repeatText.slice(0,repeatEdit.range.start)+repeatEdit.newText+repeatText.slice(repeatEdit.range.end)}]}
    const repeatNew=await preparePattern(repeatProposal,entry,auth(repeatProposal),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(repeatProposal))
    const repeatNewRun=await run(repeatNew,{})
    assert.equal(repeatNewRun.status,'success')
    if(repeatNewRun.status!=='success')throw Error('repeat proposal failed')
    const repeatVerified=verifyReferenceProposal(repeatPattern.sourceSites!,repeatNew.sourceSites!,repeatEdit,repeatTarget,'end',repeatSelected,repeatRun.sourceUses!,repeatNewRun.sourceOutputs!,repeatNewRun.sourceUses!)
    const newRoster=repeatNewRun.sourceUses!.filter(u=>u.target.site===repeatTarget.id&&u.role==='end')
    assert.equal(newRoster.length,2)
    assert.deepEqual(newRoster.map(u=>[u.target.ordinal,!!u.input]),[[0,true],[1,false]])
    assert.equal(repeatVerified,false,'second target consumes untraceable hidden SDK point, must refuse entire edit')
    assert.deepEqual(copyLater,[])
    assert.deepEqual(copyB.map(x=>x.expression),['b'])
    const orderText=`import {canvas,definePart,point,segment} from '@nuinuicad/sdk'
const Piece=definePart((_:object)=>{
const a=point(0,0)
const early=run()
const later=point(5,3)
function run(){return segment(a,a)}
return {early,later,a}
})
export const view=canvas({draw:()=>Piece({})})
`
    const orderSnapshot={...preview,revision:'copy-order',files:[{path:'entry.ts',text:orderText}]}
    const orderPattern=await preparePattern(orderSnapshot,entry,auth(orderSnapshot),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(orderSnapshot))
    const orderRun=await run(orderPattern,{})
    assert.equal(orderRun.status,'success',JSON.stringify(orderRun))
    if(orderRun.status!=='success')throw Error('order run failed')
    const orderTarget=orderPattern.sourceSites!.calls.find(c=>c.operation==='segment')!
    const orderEnd=orderTarget.arguments.find(a=>a.role==='end')!
    const orderSelected=orderRun.sourceOutputs!.find(o=>o.path.join('.')==='later')!
    assert.ok(orderSelected)
    const orderChoices=referenceCopyExpressions(orderPattern.sourceSites!,orderSnapshot,entry,auth(orderSnapshot),'entry.ts',orderEnd.value.start,orderSelected,orderRun.sourceUses!)
    const orderEdit=planSourceEdit(orderPattern.sourceSites!,orderSnapshot,entry,auth(orderSnapshot),orderTarget.id,'end','later')!
    assert.ok(orderEdit)
    const orderProposal={...orderSnapshot,revision:'copy-order-proposed',files:[{path:'entry.ts',text:orderText.slice(0,orderEdit.range.start)+orderEdit.newText+orderText.slice(orderEdit.range.end)}]}
    const orderNew=await preparePattern(orderProposal,entry,auth(orderProposal),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(orderProposal))
    const orderNewRun=await run(orderNew,{})
    assert.equal(orderNewRun.status,'error')
    assert.deepEqual(orderChoices,[],'Copy must not offer const initialized only after actual call')
    const consumedA=orderRun.sourceOutputs!.find(o=>o.path.join('.')==='a')!
    const consumedChoices=referenceCopyExpressions(orderPattern.sourceSites!,orderSnapshot,entry,auth(orderSnapshot),'entry.ts',orderEnd.value.start,consumedA,orderRun.sourceUses!)
    assert.deepEqual(consumedChoices.map(c=>c.expression),['a'],'the actual consumed outer binding remains copyable')

    // Independent generic Copy scope boundary witness: caret after a closed ordinary block.
    const boundaryText=`import {canvas,definePart,point,type Point} from '@nuinuicad/sdk'
const rootPoint=point(7,4)
const Piece=definePart((_:object)=>{
let output:Point
{
const inner=point(5,3)
output=inner
} // after this brace, inner is out of lexical scope
return {output,rootPoint}
})
export const view=canvas({draw:()=>Piece({})})
`
    const boundarySnapshot={...preview,revision:'copy-boundary',files:[{path:'entry.ts',text:boundaryText}]}
    const boundaryPattern=await preparePattern(boundarySnapshot,entry,auth(boundarySnapshot),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(boundarySnapshot))
    const boundaryRun=await run(boundaryPattern,{})
    assert.equal(boundaryRun.status,'success',JSON.stringify(boundaryRun))
    if(boundaryRun.status!=='success')throw Error('boundary run failed')
    const boundarySelected=boundaryRun.sourceOutputs!.find(o=>o.path.join('.')==='output')!
    const closeBrace=boundaryText.indexOf('} // after')
    const insideChoices=referenceCopyExpressions(boundaryPattern.sourceSites!,boundarySnapshot,entry,auth(boundarySnapshot),'entry.ts',closeBrace,boundarySelected,boundaryRun.sourceUses!)
    assert.deepEqual(insideChoices.map(c=>c.expression),['inner'],'Copy immediately before closing brace retains lexical binding')
    const cursor=closeBrace+1
    const boundaryChoices=referenceCopyExpressions(boundaryPattern.sourceSites!,boundarySnapshot,entry,auth(boundarySnapshot),'entry.ts',cursor,boundarySelected,boundaryRun.sourceUses!)
    assert.deepEqual(boundaryChoices,[],'Copy after closing brace must not offer now-out-of-scope inner')
    const rootSelected=boundaryRun.sourceOutputs!.find(o=>o.path.join('.')==='rootPoint')!
    const eofChoices=referenceCopyExpressions(boundaryPattern.sourceSites!,boundarySnapshot,entry,auth(boundarySnapshot),'entry.ts',boundaryText.length,rootSelected,boundaryRun.sourceUses!)
    assert.deepEqual(eofChoices.map(c=>c.expression),['rootPoint'],'source EOF retains module scope')
    const eofInner=referenceCopyExpressions(boundaryPattern.sourceSites!,boundarySnapshot,entry,auth(boundarySnapshot),'entry.ts',boundaryText.length,boundarySelected,boundaryRun.sourceUses!)
    assert.deepEqual(eofInner,[],'source EOF excludes nested locals')

    const otherEntry={file:'entry.ts',exportName:'other'}
    const otherAuthority={...inspectPatternIdentity(preview,otherEntry),trusted:true}
    const next=await preparePattern(preview,otherEntry,otherAuthority,{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.notifyAuthority(a),otherAuthority)
    assert.equal((await stats()).latest,undefined)
    assert.equal((await run(next,{})).status,'error')
}))

test('actual isolated Worker retains SDK native path owners across cached part runs without extra host traffic',async()=>{
  const executable=[process.env.CHROME_BIN,'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/usr/bin/google-chrome',chromium.executablePath()].find(p=>p&&existsSync(p))
  if(!executable)throw new Error('Sandbox-enabled Chromium required')
  const host=(await build({entryPoints:[join(root,'packages/pattern-runtime/test/browser-host.ts')],bundle:true,write:false,platform:'browser',format:'iife',target:'es2022'})).outputFiles[0]!.text
  // Trusted test-only bootstrap observes retention using the exact SDK
  // module and the same opaque-origin BrowserWorkerTransport. Ordinary
  // authored code cannot import the development API or this harness.
  const probe=(await build({stdin:{contents:`
import {point,segment,offsetLine,onLine,definePart} from '@nuinuicad/sdk'
import {initializeGeometryWasm,runReusableEvaluation,nativePathReferenceStats,sweepNativePathReferences,disposeNativePathReferences} from '@nuinuicad/sdk/development'
self.addEventListener('message',async event=>{
  const port=event.ports[0],data=event.data
  if(self.origin!=='null')throw Error('Expected actual opaque-origin Worker')
  initializeGeometryWasm(await WebAssembly.compile(data.wasm))
  const make=()=>offsetLine([segment(point(0,0),point(10,0))],2)
  const root=make()
  const Part=definePart(({show,source})=>({source,path:show?make():null}))
  let saved
  const evaluate=({input,requestId})=>{
    sweepNativePathReferences()
    if(input.finish){
      disposeNativePathReferences()
      let invalidated=false
      try{onLine(root,{ratio:.5})}catch{invalidated=true}
      port.postMessage({status:'success',requestId,json:JSON.stringify({stats:nativePathReferenceStats(),invalidated}),trace:[],reuseFallback:false})
      port.close();return
    }
    const result=runReusableEvaluation(()=>Part({show:input.show,source:root}))
    if(input.show)saved=result.value.path
    const observed={stats:nativePathReferenceStats(),trace:result.trace,root:onLine(root,{ratio:.5}),old:onLine(saved,{ratio:.5}),value:result.value}
    port.postMessage({status:'success',requestId,json:JSON.stringify(observed),trace:result.trace,reuseFallback:result.fallback})
  }
  port.onmessage=event=>evaluate(event.data)
  evaluate(data)
},{once:true})
`,resolveDir:root,loader:'ts'},bundle:true,write:false,platform:'browser',format:'iife',target:'es2022'})).outputFiles[0]!.text
  const server=createServer((_req,res)=>{res.setHeader('Content-Type','text/html');res.end('<!doctype html><body></body>')})
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r))
  const addr=server.address();assert.ok(addr&&typeof addr!=='string')
  let browser:Awaited<ReturnType<typeof chromium.launch>>|undefined
  try{
    browser=await chromium.launch({executablePath:executable,headless:true,chromiumSandbox:true})
    const page=await browser.newPage();await page.goto('http://127.0.0.1:'+addr.port);await page.addScriptTag({content:host})
    const observed=await page.evaluate(({probe,wasm})=>window.patternTest.nativeReferenceProbe(probe,wasm,[{show:true},{show:true},{show:false},{finish:true}]),{probe,wasm:wasmBase64})
    const records=observed.values.map(result=>{
      assert.equal(result.status,'success',JSON.stringify(result))
      if(result.status!=='success')throw Error('Native reference Worker probe failed')
      return result.value as {stats:{entries:number;bytes:number;primitives:number};trace?:readonly {status:string}[];root?:{x:number;y:number};old?:{x:number;y:number};invalidated?:boolean}
    })
    assert.deepEqual(observed.traffic,{requests:4,responses:4})
    for(const record of records.slice(0,3)){
      assert.equal(record.stats.entries,2)
      assert.deepEqual(record.root,{x:5,y:-2})
      assert.deepEqual(record.old,{x:5,y:-2})
    }
    assert.equal(records[0]!.trace?.[0]?.status,'evaluated')
    assert.equal(records[1]!.trace?.[0]?.status,'reused')
    assert.equal(records[2]!.trace?.[0]?.status,'evaluated')
    assert.deepEqual(records[3],{stats:{entries:0,bytes:0,primitives:0},invalidated:true})
    assert.ok(!JSON.stringify(observed).includes('nativeRef'))
  }finally{await browser?.close();await new Promise<void>(r=>server.close(()=>r()))}
})

test('spreadAngle captures only successful outer operands once, including signed zero',async()=>{
  const {beginSourceEvaluation,endSourceEvaluation,traceSourceCall,initializeGeometryWasm,serializeSourceResult}=await import('../../sdk/src/development.ts')
  const {spreadAngle}=await import('../../sdk/src/index.ts')
  initializeGeometryWasm(new WebAssembly.Module(new Uint8Array(wasm)))
  beginSourceEvaluation(true)
  try{
    const reads:string[]=[]
    const invoke=(...args:unknown[])=>traceSourceCall('site',spreadAngle,args as never[])
    assert.throws(()=>invoke(50,101))
    const angle=invoke({
      get length(){reads.push('length');return 50},
      get spread(){reads.push('spread');spreadAngle(3,3);return -0},
    })
    assert.deepEqual(reads,['length','spread'])
    assert.equal(angle,-0)
    const data=serializeSourceResult({angle},JSON.stringify)
    assert.deepEqual(data.outputs,[])
    assert.deepEqual(data.spreadAngleInvocations,[{target:{site:'site',instance:'entry',ordinal:0,frames:[],projection:'scalar'},length:50,spread:-0,result:-0}])
    assert.notEqual(data.spreadAngleInvocations![0]!.target,data.uses[0]!.target)
    assert.ok(matchingSpreadAngles(data.spreadAngleInvocations!,data.uses,data.inspections!))
    const plusZeroUses=data.uses.map(u=>({...u,numeric:{operand:u.role==='spread'?0:50,result:0}}))
    const plusZeroRows=data.inspections!.map(r=>({...r,value:{kind:'number' as const,value:r.role==='length'?50:0}}))
    assert.ok(matchingScalarLedgers(plusZeroUses,plusZeroRows))
    assert.equal(matchingSpreadAngles(data.spreadAngleInvocations!,plusZeroUses,plusZeroRows),false)
    assert.deepEqual(data.uses.map(u=>[u.target.ordinal,u.role,u.numeric]),[[0,'length',{operand:50,result:-0}],[0,'spread',{operand:-0,result:-0}]])
    assert.ok(matchingScalarLedgers(data.uses,data.inspections))
    assert.equal(matchingScalarLedgers(data.uses,data.inspections!.map(r=>r.role==='spread'?{...r,value:{kind:'number',value:0}}:r)),false)
    // Each call consumes three inspection slots and two use slots. The
    // independent 10,000-item inspection budget runs out first.
    for(let i=1;i<=3333;i++)invoke(50,50)
    invoke(50,100)
    const captureOnly=serializeSourceResult({},JSON.stringify)
    assert.equal(captureOnly.inspections,undefined)
    assert.deepEqual(captureOnly.uses.slice(-2).map(u=>[u.target.ordinal,u.role,u.numeric]),[[3334,'length',{operand:50,result:180}],[3334,'spread',{operand:100,result:180}]])
    assert.equal(matchingScalarLedgers(captureOnly.uses,captureOnly.inspections),false)
    assert.equal(captureOnly.spreadAngleInvocations?.length,3335)
    for(let i=0;i<100;i++)traceSourceCall('x'.repeat(16000),spreadAngle,[50,25] as never[])
    assert.equal(serializeSourceResult({},JSON.stringify).spreadAngleInvocations,undefined)
    assert.equal(data.spreadAngleInvocations?.length,1)
  }finally{endSourceEvaluation()}
})

test('single-target transforms preserve live Point and Path occurrences in the Canvas Worker',()=>withSourceWorker(async page=>{
  const text=`
import {canvas,definePart,point,segment,arc,bezier,polyline,join,offsetLine,transform as move,mirrorMove,reverse,distance,lineDistance} from '@nuinuicad/sdk'
const Piece=definePart(({factor}:{factor:number})=>{
  const anchor=point(0,0),marker=point(1,0)
  const placed=move(marker,{from:anchor,scale:factor})
  return {anchor,placed}
})
const Drawing=definePart(()=>{
  const a=point(0,0),b=point(4,0),c=point(4,3)
  const line=segment(a,b),circle=arc(a,2,{startAngle:0,endAngle:90})
  const curve=bezier(a,c,{startAngle:0,startLength:1,endAngle:90,endLength:1})
  const chain=polyline([a,b,c]),joined=join([line,segment(b,c)]),allowance=offsetLine([line],1)
  const originals=[c,line,circle,curve,chain,joined,allowance,c]
  const copies=originals.map(source=>move(source,{from:a}))
  const reflected=originals.map(source=>mirrorMove({source,axisPoint1:a,axisPoint2:b}))
  const twins=[c,c].map(source=>move(source,{from:a}))
  const left=segment(a,twins[0]!),right=segment(b,twins[1]!)
  const shifted=move({source:c,from:a,to:b,angle:0,scale:2,mirrorX:false})
  const alias=shifted
  const moved=move(line,{from:a,to:c})
  const flipped=mirrorMove(moved,a,b)
  const sweep=move(circle,{from:a,to:c})
  const link=segment(shifted,flipped.end)
  const back=reverse(flipped)
  const parallel=offsetLine([flipped],1,{side:'left'})
  const again=move(shifted,{from:b})
  const options={from:a,scale:2,mirrorX:true}
  const opaque=move(line,options)
  const arcs=[circle,circle].map(source=>{
    const placedArc=move(source,{from:a})
    const arcAlias=placedArc
    return {arcAlias,origin:arcAlias.center}
  })
  return {arcs,first:Piece({factor:2}),second:Piece({factor:3}),opaque,arcStart:sweep.start,arcEnd:sweep.end,twins,left,right,parallel,again,originals,copies,reflected,shifted,alias,moved,flipped,sweep,center:sweep.center,link,back,
    length:distance(shifted,flipped.end),height:lineDistance(shifted,flipped)}
})
export const view=canvas({draw:()=>Drawing({})})
`
  const snapshot:PatternSnapshot={projectId:'moves',revision:'moves',dependencies:[],files:[{path:'entry.ts',text}]}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
  await page.evaluate(a=>window.patternTest.reset(a,10000),auth(snapshot))
  const result=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  const {sourceOutputs:outputs,sourceUses:uses,sourceInspections:rows,bindingInspections:bindings}=result
  assert.ok(outputs&&uses&&rows&&bindings)
  const sites=pattern.sourceSites!
  const at=(path:string)=>outputs.find(o=>o.path.join('.')===path)!
  const kinds=['point','segment','arc','bezier','polyline','joinedPath','offsetLine','point']
  for(const [name,operation] of [['copies','transform'],['reflected','mirrorMove']] as const){
    const site=at(name+'.0').site
    const call=sites.calls.find(c=>c.id===site)!
    assert.equal(call.operation,operation)
    assert.deepEqual(call.arguments.map(a=>a.role),name==='copies'?['source','from']:['source','axisPoint1','axisPoint2'])
    kinds.forEach((kind,i)=>{
      const output=at(name+'.'+i),original=at('originals.'+i)
      assert.equal(output.site,site)
      assert.equal(output.ordinal,i)
      assert.equal(output.pathKind,kind==='point'?undefined:kind)
      assert.equal(output.resultKind,kind==='point'?'point':undefined)
      assert.notEqual(output.site,original.site)
      const input=uses.find(u=>u.target.site===site&&u.target.ordinal===i&&u.role==='source')!.input!
      assert.deepEqual([input.site,input.ordinal],[original.site,original.ordinal])
      assert.deepEqual(rows.filter(r=>r.target.site===site&&r.target.ordinal===i).map(r=>r.role),[...call.arguments.map(a=>a.role),'result'])
    })
  }
  for(const [i,line] of ['left','right'].entries()){
    const end:import('@nuinuicad/sdk/development').SourceOccurrence=uses.find(u=>u.target.site===at(line).site&&u.role==='end')!.input!
    assert.equal(end.site,at('twins.0').site)
    assert.equal(end.ordinal,i)
  }
  const inspectSpan=(span:{start:number;end:number},selected?:typeof outputs[number])=>
    inspectSourceEvaluation(sites,rows,{file:'entry.ts',offset:span.end,...span},outputs,selected,bindings)
  const spanFor=(name:string,role='result')=>{
    const call=sites.calls.find(c=>c.id===at(name).site)!
    return role==='result'?call.call:call.arguments.find(a=>a.role===role)!.value
  }
  const checkRow=(span:{start:number;end:number},path:string,role:string,copy:string,unit:'mm'|'deg'|'none'='mm')=>{
    const query=inspectSpan(span,at(path))
    if(query.status!=='ok')assert.fail(JSON.stringify({path,role,query}))
    assert.deepEqual(query.path,path.split('.'))
    assert.deepEqual(query.rows.find(row=>row.role===role),{role,value:copy,copy,unit})
  }
  for(const [role,copy,unit] of [['source','(4, 3)','mm'],['from','(0, 0)','mm'],['to','(4, 0)','mm'],
    ['angle','0','deg'],['scale','2','none'],['mirrorX','false','none'],['result','(12, 6)','mm']] as const)
    checkRow(spanFor('shifted',role),'shifted',role,copy,unit)
  for(const name of ['shifted','alias']){
    const start=text.indexOf(name+'=')
    checkRow({start,end:start+name.length},'alias','result.x','12')
  }
  checkRow(spanFor('flipped','source'),'flipped','start','(4, 3)')
  checkRow(spanFor('flipped','axisPoint1'),'flipped','axisPoint1','(0, 0)')
  checkRow(spanFor('flipped','axisPoint2'),'flipped','axisPoint2','(4, 0)')
  checkRow(spanFor('flipped'),'flipped','end','(8, -3)')
  for(const path of ['center','arcStart','arcEnd'])checkRow(spanFor('sweep'),path,'center','(4, 3)')
  for(const name of ['copies','reflected']){
    const span=spanFor(name+'.0'),source=spanFor(name+'.0','source')
    assert.equal(inspectSpan(span).status,'ambiguous')
    assert.equal(inspectSpan(source).status,'ambiguous')
    for(const index of [0,7]){
      checkRow(span,name+'.'+index,'result',name==='copies'?'(4, 3)':'(4, -3)')
      checkRow(source,name+'.'+index,'source','(4, 3)')
    }
    for(let index=1;index<=6;index++){
      const path=name+'.'+index
      const values=result.value as Record<string,{length:number}[]>
      checkRow(span,path,'length',String(values[name]![index]!.length))
      checkRow(source,path,'length',String(values.originals![index]!.length))
    }
  }
  checkRow(spanFor('reflected.2'),'reflected.2','direction','clockwise','none')
  checkRow(spanFor('reflected.2'),'reflected.2','sweepAngle','-90','deg')
  assert.equal(inspectSpan(spanFor('twins.0')).status,'ambiguous')
  checkRow(spanFor('twins.0'),'twins.1','result','(4, 3)')
  assert.equal(inspectSpan(spanFor('twins.0'),{...at('twins.1'),path:['twins','0']}).status,'unavailable')
  assert.deepEqual(rows.filter(r=>r.target.site===at('opaque').site).map(r=>r.role),['source','from','scale','mirrorX','result'])
  assert.equal(inspectSpan(spanFor('opaque','options'),at('opaque')).status,'outside')
  checkRow(spanFor('opaque'),'opaque','length','8')
  const aliasStart=text.indexOf('arcAlias=')
  const arcAlias={start:aliasStart,end:aliasStart+'arcAlias'.length}
  assert.equal(inspectSpan(arcAlias).status,'ambiguous')
  checkRow(arcAlias,'arcs.1.origin','radius','2')
  assert.equal(inspectSpan(arcAlias,{...at('arcs.1.origin'),path:at('arcs.0.origin').path}).status,'unavailable')
  const factor=spanFor('first.placed','scale')
  assert.equal(inspectSpan(factor).status,'ambiguous')
  for(const [name,copy] of [['first','2'],['second','3']] as const){
    assert.deepEqual(inspectSpan(factor,at(name+'.anchor')),
      {status:'ok',path:[name,'placed'],rows:[{role:'scale',copy,value:copy,unit:'none'}]})
  }
  const settings=rows.filter(r=>r.target.site===at('shifted').site)
  assert.deepEqual(settings.map(r=>r.role),['source','from','to','angle','scale','mirrorX','result'])
  assert.deepEqual(settings.slice(3,6).map(r=>r.value),[{kind:'number',value:0},{kind:'number',value:2},{kind:'boolean',value:false}])
  assert.equal(at('center').site,at('sweep').site)
  assert.equal(at('center').projection,'center')
  assert.equal(at('center').pathKind,'arc')
  assert.equal(at('alias').site,at('shifted').site)
  const inputs=uses.filter(u=>u.target.site===at('link').site)
  assert.deepEqual(inputs.map(u=>[u.input?.site,u.input?.projection]),[[at('shifted').site,'result'],[at('flipped').site,'end']])
  assert.equal(uses.find(u=>u.target.site===at('parallel').site)?.input?.site,at('flipped').site)
  assert.equal(uses.find(u=>u.target.site===at('again').site&&u.role==='source')?.input?.site,at('shifted').site)
  assert.notEqual(at('again').site,at('shifted').site)
  const value=result.value as {parallel:{start:unknown};length:number;height:number;link:{start:unknown;end:unknown};center:unknown;copies:unknown;originals:unknown}
  assert.deepEqual(value.copies,value.originals)
  assert.deepEqual(value.center,{x:4,y:3})
  assert.deepEqual(value.link.start,{x:12,y:6})
  assert.deepEqual(value.link.end,{x:8,y:-3})
  assert.deepEqual(value.parallel.start,{x:4,y:-2})
  assert.equal(value.length,Math.sqrt(97))
  assert.equal(value.height,9)
  const navigation=createCanvasNavigation(sites,outputs,result.canvasGeometry!.map(g=>g.path),bindings)
  assert.equal(navigation.fromCanvas(['copies','7'])?.target.site,at('copies.7').site)
  assert.deepEqual(navigation.fromSource('entry.ts',text.indexOf('alias='))?.paths,[['shifted'],['alias']])

  const revisedText=text.replace('angle:0,scale:2,mirrorX:false','angle:0,scale:3,mirrorX:false')
  const revised={...snapshot,revision:'moves-revised',files:[{path:'entry.ts',text:revisedText}]}
  const revisedPattern=await preparePattern(revised,entry,auth(revised),{canvasPreview:true})
  await page.evaluate(a=>window.patternTest.reset(a,10000),auth(revised))
  const updated=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:revisedPattern,wasm:wasmBase64})
  if(updated.status!=='success')assert.fail(JSON.stringify(updated))
  const updatedValue=updated.value as {shifted:unknown;alias:unknown;link:{start:unknown};copies:unknown;reflected:unknown}
  assert.deepEqual(updatedValue.shifted,{x:16,y:9})
  assert.deepEqual(updatedValue.link.start,updatedValue.shifted)
  assert.deepEqual(updatedValue.alias,updatedValue.shifted)
  assert.deepEqual(updatedValue.copies,value.copies)
  assert.deepEqual(updatedValue.reflected,(result.value as {reflected:unknown}).reflected)
  const updatedPoint=updated.sourceOutputs!.find(o=>o.path.join('.')==='shifted')!
  const updatedAlias=updated.sourceOutputs!.find(o=>o.path.join('.')==='alias')!
  assert.equal(updatedPoint.resultKind,'point')
  assert.equal(updatedAlias.site,updatedPoint.site)
  assert.equal(updatedPoint.site,at('shifted').site)
  assert.notEqual(revisedPattern.sourceFingerprint,pattern.sourceFingerprint)
  const scale=spanFor('shifted','scale')
  assert.deepEqual(inspectSourceEvaluation(revisedPattern.sourceSites!,updated.sourceInspections,
    {file:'entry.ts',offset:scale.start,...scale},updated.sourceOutputs!,updatedAlias,updated.bindingInspections),
    {status:'ok',path:['alias'],rows:[{role:'scale',value:'3',copy:'3',unit:'none'}]})

  const nonPreview={...snapshot,revision:'moves-navigation-only',files:[{path:'entry.ts',text:text.replace('export const view=canvas({draw:()=>Drawing({})})','export const view=Drawing')}]}
  const navigationOnly=await preparePattern(nonPreview,entry,auth(nonPreview),{sourceIdentity:true})
  await page.evaluate(a=>window.patternTest.reset(a,10000),auth(nonPreview))
  const navRun=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:navigationOnly,wasm:wasmBase64})
  if(navRun.status!=='success')assert.fail(JSON.stringify(navRun))
  assert.deepEqual(navRun.value,result.value)
  assert.equal(navRun.sourceOutputs!.find(o=>o.path.join('.')==='copies.0')?.resultKind,'point')
  assert.equal(navRun.sourceOutputs!.find(o=>o.path.join('.')==='copies.2')?.pathKind,'arc')
}))

test('transform reference picks preserve actual source and anchor occurrences through Worker proposals',()=>withSourceWorker(async page=>{
  const text=`
import {canvas,definePart,point,segment,arc,transform as move,mirrorMove} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const a=point(0,0),b=point(5,0),twin=point(0,0),c=point(2,3)
  const source=segment(a,b),other=segment(twin,b),circle=arc(a,2,{startAngle:0,endAngle:90})
  const shifted=move(a,{from:b,to:c,scale:2})
  const moved=move({source,from:a})
  const reflected=mirrorMove(source,a,b)
  const flipped=mirrorMove({source:c,axisPoint1:a,axisPoint2:b})
  const sweep=move(circle,{from:a})
  const mixed=[a,source].map(item=>move(item,{from:b}))
  const copies=[a,b].map(from=>move(source,{from,to:c}))
  return {a,b,twin,c,source,other,circle,shifted,moved,reflected,flipped,sweep,center:sweep.center,mixed,copies}
})
export const view=canvas({draw:()=>Drawing({})})
`
  const snapshot=(text:string,revision:string):PatternSnapshot=>({projectId:'transform-pick',revision,dependencies:[],files:[{path:'entry.ts',text}]})
  async function evaluate(s:PatternSnapshot){
    const pattern=await preparePattern(s,entry,auth(s),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,10000),auth(s))
    const run=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
    if(run.status!=='success')assert.fail(JSON.stringify(run))
    return {sites:pattern.sourceSites!,outputs:run.sourceOutputs!,uses:run.sourceUses!}
  }
  const prior=snapshot(text,'base'),{sites,outputs,uses}=await evaluate(prior)
  const at=(path:string)=>outputs.find(o=>o.path.join('.')===path)!
  const target=(path:string)=>sites.calls.find(call=>call.id===at(path).site)!
  const candidates=(path:string,role:string,value:string)=>referencePickExpressions(sites,prior,entry,auth(prior),target(path).id,role,at(value),uses)
  assert.equal(target('moved').arguments.some(a=>a.role==='to'),false)
  assert.deepEqual(candidates('mixed.0','from','a'),[])
  assert.deepEqual(candidates('shifted','source','other'),[])
  assert.deepEqual(candidates('moved','source','circle'),[])
  const sourceSlot=target('reflected').arguments.find(a=>a.role==='source')!.value
  const copyAtSource=(name:string)=>referenceCopyCandidates(sites,prior,entry,auth(prior),'entry.ts',sourceSlot,at(name),uses).choices
  assert.ok(copyAtSource('moved').some(c=>c.expression==='moved'&&!c.requiresProposal))
  assert.deepEqual(copyAtSource('shifted'),[])
  for(const [path,expression] of [['shifted','shifted'],['moved','moved'],['moved.end','moved.end'],['center','sweep.center']] as const){
    const copy=referenceCopyExpressions(sites,prior,entry,auth(prior),'entry.ts',text.indexOf('return {'),at(path),uses)
    assert.ok(copy.some(c=>c.expression===expression),expression)
  }
  for(const [path,role,name] of [
    ['copies.0','source','other'],['copies.0','to','b'],
    ['shifted','source','twin'],['shifted','to','twin'],['moved','source','other'],['moved','from','twin'],
    ['reflected','axisPoint1','c'],['flipped','axisPoint2','c'],['reflected','source','other'],['flipped','source','a'],
  ] as const){
    const call=target(path),argument=call.arguments.find(a=>a.role===role)!
    assert.equal(inspectReferencePick(sites,prior,entry,auth(prior),'entry.ts',argument.value)?.argument.role,role)
    assert.ok(candidates(path,role,name).some(c=>c.expression===name),path+'.'+role)
    const edit=planSourceEdit(sites,prior,entry,auth(prior),call.id,role,name)!
    assert.ok(edit)
    const next=await evaluate(snapshot(text.slice(0,edit.range.start)+edit.newText+text.slice(edit.range.end),path+role))
    const oldRoster=uses.filter(u=>u.target.site===call.id)
    if(path==='copies.0')assert.equal(oldRoster.filter(u=>u.role==='source').length,2)
    const verify=(selected:string)=>verifyReferenceProposal(sites,next.sites,edit,call,role,at(selected),oldRoster,next.outputs,next.uses)
    assert.equal(verify(name),true,path+'.'+role)
    if(name==='twin')assert.equal(verify('a'),false)
  }
  const insertion=text.indexOf('  return {')
  const snippet='  const extra=move(source,{from: ,to:b})\n'
  const blank=text.slice(0,insertion)+snippet+text.slice(insertion)
  const draft=snapshot(blank,'draft'),start=blank.indexOf(' ,to:b'),selection={start,end:start}
  const proof=inspectFreshReferenceDraft(sites,prior,draft,entry,auth(draft),'entry.ts',selection)
  assert.equal(proof?.selected.role,'from')
  const choice=freshReferenceExpressions(sites,prior,draft,entry,auth(draft),'entry.ts',selection,at('twin'),proof,uses).find(c=>c.expression==='twin')!
  const plan=planFreshReference(sites,prior,draft,entry,auth(draft),'entry.ts',selection,choice,proof)!
  assert.ok(plan.completed)
  const complete=blank.slice(0,start)+plan.write.newText+blank.slice(start)
  const next=await evaluate(snapshot(complete,'fresh'))
  const edit={file:'entry.ts',oldText:'',range:{start:plan.insertion.start,end:plan.insertion.start},newText:complete.slice(plan.insertion.start,plan.insertion.end)}
  assert.ok(verifyFreshReferenceProposal(sites,next.sites,edit,plan.call,'transform',[{role:'from',selected:at('twin')}],next.outputs,next.uses))

  const erased=text.replace('mirrorMove(source,a,b)','mirrorMove( , ,b)')
  const first=snapshot(erased,'existing'),pos=erased.indexOf(' ,b)'),axis={start:pos,end:pos+1}
  const initial=inspectExistingReferenceDraft(sites,prior,first,entry,auth(first),'entry.ts',axis)!
  assert.deepEqual(initial.holes.map(h=>[h.role,h.referenceKind]),[['source','path'],['axisPoint1','point']])
  const anchor=freshReferenceExpressions(sites,prior,first,entry,auth(first),'entry.ts',axis,at('c'),initial,uses).find(c=>c.expression==='c')!
  const partial=planFreshReference(sites,prior,first,entry,auth(first),'entry.ts',axis,anchor,initial)!
  assert.ok(partial.changes&&!partial.completed)
  const middle=erased.slice(0,pos)+partial.write.newText+erased.slice(pos+1)
  const second=snapshot(middle,'partial'),slot=middle.indexOf(' ,c,b)'),hole={start:slot,end:slot+1}
  const retained=inspectExistingReferenceDraft(sites,prior,second,entry,auth(second),'entry.ts',hole,partial.changes)!
  const path=freshReferenceExpressions(sites,prior,second,entry,auth(second),'entry.ts',hole,at('other'),retained,uses).find(c=>c.expression==='other')!
  const final=planFreshReference(sites,prior,second,entry,auth(second),'entry.ts',hole,path,retained)!
  assert.ok(final.completed&&final.changes)
  const proposed=await evaluate(snapshot(middle.slice(0,slot)+final.write.newText+middle.slice(slot+1),'completed'))
  assert.ok(verifyExistingReferenceProposal(sites,proposed.sites,target('reflected'),final.changes,
    [{role:'axisPoint1',selected:at('c'),uses},{role:'source',selected:at('other'),uses}],proposed.outputs,proposed.uses))
}))

test('direct collection transform computes each actual geometry once in the Canvas Worker',{timeout:120000},()=>withSourceWorker(async page=>{
  const text=`
import {canvas,definePart,point,segment,transform,mirrorMove} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const a=point(4,2),b=point(20,10),line=segment(a,b)
  const moved=transform([a,line,a] as const,{from:a,to:b})
  const reflected=mirrorMove({source:moved,axisPoint1:point(0,0),axisPoint2:point(1,0)})
  return {a,line,moved,reflected,same:moved[0]===moved[2],different:moved[0]!==a,reflectedSame:reflected[0]===reflected[2]}
})
export const view=canvas({draw:()=>Drawing({})})
`
  const snapshot:PatternSnapshot={projectId:'collection-transform',revision:'collection-transform',dependencies:[],files:[{path:'entry.ts',text}]}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
  await page.evaluate(a=>window.patternTest.reset(a,10000),auth(snapshot))
  const result=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  const value=result.value as {a:{x:number;y:number};line:{length:number};moved:[{x:number;y:number},{length:number},{x:number;y:number}];reflected:[{x:number;y:number},{length:number},{x:number;y:number}];same:boolean;different:boolean;reflectedSame:boolean}
  assert.deepEqual(value.a,{x:4,y:2})
  assert.equal(value.same,true)
  assert.equal(value.different,true)
  assert.equal(value.reflectedSame,true)
  assert.deepEqual(value.moved[0],{x:20,y:10})
  assert.deepEqual(value.moved[2],value.moved[0])
  assert.deepEqual(value.reflected[0],{x:20,y:-10})
  assert.deepEqual(value.reflected[2],value.reflected[0])
  assert.equal(value.moved[1].length,value.line.length)
  assert.equal(value.reflected[1].length,value.line.length)
  assert.ok(result.sourceOutputs?.some(o=>o.path.join('.')==='a'))
  for(const key of ['moved','reflected']){
    const members=result.sourceOutputs!.filter(o=>o.path[0]===key)
    assert.ok(members.length)
    assert.ok(members.every(o=>o.site===members[0]!.site&&o.ordinal===0&&o.member!==undefined))
  }
}))

test('named nested transforms preserve shared geometry and container identity in the Canvas Worker',{timeout:120000},()=>withSourceWorker(async page=>{
  const text=`
import {canvas,definePart,point,segment,transform,mirrorMove} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const base=point(4,2),end=point(8,2),line=segment(base,end)
  const selected={base,edge:line,tip:line.end},list=[selected,base] as const
  const moved=transform({front:selected,back:selected,a:list,b:list},{from:base,to:end})
  const reflected=mirrorMove(moved,point(0,0),point(1,0))
  const copies=[selected,selected].map(item=>transform(item,{from:base}))
  return {base,line,moved,reflected,copies,
    same:moved.front===moved.back&&moved.a===moved.b&&moved.a[0]===moved.front,
    shared:moved.a[1]===moved.front.base&&moved.front.tip===moved.front.edge.end,
    reflectionShared:reflected.front===reflected.back&&reflected.front.tip===reflected.front.edge.end}
})
export const view=canvas({draw:()=>Drawing({})})
`
  const snapshot:PatternSnapshot={projectId:'named-collection',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
  await page.evaluate(a=>window.patternTest.reset(a,10000),auth(snapshot))
  const result=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  const value=result.value as {base:{x:number;y:number};same:boolean;shared:boolean;reflectionShared:boolean;moved:{front:{base:{x:number;y:number};tip:{x:number;y:number}}};reflected:{front:{tip:{x:number;y:number}}}}
  assert.equal(value.same,true)
  assert.equal(value.shared,true)
  assert.equal(value.reflectionShared,true)
  assert.deepEqual(value.base,{x:4,y:2})
  assert.deepEqual(value.moved.front.base,{x:8,y:2})
  assert.deepEqual(value.moved.front.tip,{x:12,y:2})
  assert.deepEqual(value.reflected.front.tip,{x:12,y:-2})
  const outputs=result.sourceOutputs!
  assert.ok(outputs.some(o=>o.path.join('.')==='base'))
  const copies=outputs.filter(o=>o.path[0]==='copies'&&o.path.length===3)
  assert.deepEqual(copies.map(o=>[o.ordinal,o.member,o.projection]),[
    [0,0,'result'],[0,1,'result'],[0,1,'end'],[1,0,'result'],[1,1,'result'],[1,1,'end']
  ])
  assert.equal(new Set(copies.map(o=>o.site)).size,1)
  assert.ok(result.sourceUses!.filter(u=>u.target.site===copies[0]!.site).every(u=>u.invocationCount===2))
  for(const key of ['moved','reflected']){
    const members=result.sourceOutputs!.filter(o=>o.path[0]===key)
    assert.ok(members.length)
    assert.ok(members.every(o=>o.site===members[0]!.site&&o.ordinal===0&&o.member!==undefined))
  }
}))

test('explicit Group metadata does not add Canvas drawing bodies',async()=>{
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
import {canvas,definePart,point,segment,arc,group} from '@nuinuicad/sdk'
const Piece=definePart(({base}:{base:ReturnType<typeof point>})=>{
  const edge=segment(base,point(8,1)),curve=arc(base,3),helper=point(99,99)
  const outline=group([curve,edge,base,edge,helper])
  return {edge,base,curve,outline}
})
const Hidden=definePart(({base}:{base:ReturnType<typeof point>})=>({held:group([base])}))
const Root=definePart(()=>{
  const base=point(0,0),left=Piece({base}),right=Piece({base})
  const outlines=group([right.outline,left.outline,right.outline])
  return {forward:right.outline,left,right,outlines,held:Hidden({base}).held,empty:group([])}
})
export const view=canvas({draw:()=>Root({})})
`
    const snapshot:PatternSnapshot={projectId:'explicit-group',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
    const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
    const {result,tree}=await page.evaluate(({pattern,wasm})=>window.patternTest.parts(pattern,wasm),{pattern,wasm:wasmBase64})
    if(result.status!=='success')assert.fail(JSON.stringify(result))
    assert.ok(tree&&result.canvasGeometry)
    assert.deepEqual(tree.bodies.map(b=>b.path),[['left','edge'],['left','base'],['left','curve'],['right','edge'],['right','base'],['right','curve']])
    assert.equal(tree.bodies[1]!.object,tree.bodies[4]!.object)
    assert.notEqual(tree.bodies[0]!.object,tree.bodies[3]!.object)
    assert.deepEqual(tree.groups,{
      aliases:[
        {path:['forward'],id:0},{path:['left','outline'],id:1},{path:['right','outline'],id:0},
        {path:['outlines'],id:2},{path:['held'],id:3},{path:['empty'],id:4}
      ],
      members:[[3,4,5],[0,1,2],[0,1,2,3,4,5],null,[]]
    })
    assert.deepEqual(result.canvasGeometry.filter(g=>g.kind!=='point').map(g=>g.path),[['left','edge'],['left','curve'],['right','edge'],['right','curve']])
    assert.ok(!result.canvasGeometry.some(g=>g.path.includes('outline')||g.path.includes('outlines')||g.path.includes('helper')))
    const value=result.value as {left:{outline:object};right:{outline:object};outlines:object}
    assert.deepEqual(value.left.outline,{})
    assert.deepEqual(value.right.outline,{})
    assert.deepEqual(value.outlines,{})

    const plain={...snapshot,revision:'2',files:[{path:'entry.ts',text:`
import {canvas,definePart,point,segment,arc} from '@nuinuicad/sdk'
const Piece=definePart(({base}:{base:ReturnType<typeof point>})=>({
  edge:segment(base,point(8,1)),base,curve:arc(base,3)
}))
const Root=definePart(()=>{
  const base=point(0,0)
  return {left:Piece({base}),right:Piece({base})}
})
export const view=canvas({draw:()=>Root({})})
`}]}
    const ordinary=await preparePattern(plain,entry,auth(plain),{canvasPreview:true})
    const baseline=await page.evaluate(({pattern,wasm})=>window.patternTest.parts(pattern,wasm),{pattern:ordinary,wasm:wasmBase64})
    assert.equal(baseline.result.status,'success')
    assert.ok(baseline.tree)
    assert.equal(baseline.tree.groups,undefined)
    assert.deepEqual(baseline.tree.bodies,tree.bodies)
    assert.deepEqual(baseline.result.canvasGeometry,result.canvasGeometry)
  }finally{
    await browser?.close()
    await new Promise<void>(r=>server.close(()=>r()))
  }
})

test('public Group properties across modules retain concrete membership in the Canvas Worker',()=>withSourceWorker(async page=>{
  const piece=`
import {definePart,point,segment,group} from '@nuinuicad/sdk'
import type {Point} from '@nuinuicad/sdk'
export const Piece=definePart(({base,width}:{base:Point;width:number})=>{
  const tip=point(base.x+width,base.y),edge=segment(base,tip)
  const helper=point(99,99),outline=group([edge,base,helper])
  return {base,edge,outline}
})
`
  const text=`
import {canvas,definePart,point,group} from '@nuinuicad/sdk'
import {Piece} from './piece.ts'
const Drawing=definePart(()=>{
  const base=point(0,0),left=Piece({base,width:8}),right=Piece({base,width:8})
  const combined=group([right.outline,left.outline])
  return {forward:left.outline,left,right,combined,base}
})
export const view=canvas({draw:()=>Drawing({})})
`
  const snapshot:PatternSnapshot={projectId:'group-module',revision:'1',dependencies:[],files:[{path:'entry.ts',text},{path:'piece.ts',text:piece}]}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
  const {result,tree}=await page.evaluate(({pattern,wasm})=>window.patternTest.parts(pattern,wasm),{pattern,wasm:wasmBase64})
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  assert.ok(tree?.groups)
  const groups=tree.groups
  const bodies=tree.bodies.map(b=>b.path.join('.'))
  assert.deepEqual(bodies,['left.base','left.edge','right.base','right.edge','base'])
  const group=(path:string)=>{
    const id=groups.aliases.find(a=>a.path.join('.')===path)?.id
    assert.notEqual(id,undefined)
    const members=groups.members[id!]
    assert.ok(members)
    return {id,members:members.map(index=>bodies[index])}
  }
  assert.deepEqual(group('forward'),group('left.outline'))
  assert.notEqual(group('left.outline').id,group('right.outline').id)
  assert.deepEqual(group('left.outline').members,['left.base','left.edge'])
  assert.deepEqual(group('right.outline').members,['right.base','right.edge'])
  assert.deepEqual(group('combined').members,['left.base','left.edge','right.base','right.edge'])
  assert.equal(result.canvasGeometry?.filter(g=>g.kind!=='point').length,2)
  assert.ok(!result.canvasGeometry?.some(g=>g.path.includes('helper')||g.path.includes('outline')))
}))

test('actual Canvas Worker projects named record Groups without extra drawing or sibling conflation',()=>withSourceWorker(async page=>{
  const piece=`import {definePart,point,segment,group} from '@nuinuicad/sdk'
export const Piece=definePart(()=>{
  const a=point(0,0),b=point(10,0),d=point(0,20),helper=point(99,99)
  const cutting={outline:{top:segment(a,b),left:segment(a,d)},notches:{center:segment(point(5,0),point(5,2))}}
  return {cutting,selected:group([cutting,{helper}])}
})`
  const text=`import {canvas,definePart,group} from '@nuinuicad/sdk'
import {Piece} from './piece.ts'
const Drawing=definePart(()=>{
  const first=Piece({}),second=Piece({})
  return {first,second,combined:group([first.cutting,second.cutting,first.cutting])}
})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'named-group-record',revision:'1',dependencies:[],files:[{path:'entry.ts',text},{path:'piece.ts',text:piece}]}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
  const {result,tree}=await page.evaluate(({pattern,wasm})=>window.patternTest.parts(pattern,wasm),{pattern,wasm:wasmBase64})
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  assert.ok(tree?.groups)
  const bodies=['first','second'].flatMap(side=>['outline.top','outline.left','notches.center'].map(key=>side+'.cutting.'+key))
  assert.deepEqual(tree.bodies.map(b=>b.path.join('.')),bodies)
  assert.notEqual(tree.bodies[0]!.object,tree.bodies[3]!.object)
  const members=(path:string)=>{
    const row=tree.groups!.aliases.find(a=>a.path.join('.')===path)
    assert.ok(row)
    return tree.groups!.members[row.id]?.map(index=>bodies[index])
  }
  assert.deepEqual(members('first.selected'),bodies.slice(0,3))
  assert.deepEqual(members('second.selected'),bodies.slice(3))
  assert.deepEqual(members('combined'),bodies)
  assert.ok(!result.canvasGeometry?.some(g=>g.path.includes('helper')||g.path.includes('selected')||g.path.includes('combined')))
  assert.deepEqual(result.canvasGeometry?.filter(g=>g.kind!=='point').map(g=>g.path.join('.')),bodies)
}))

test('aggregate transform follows actual Part and geometry aliases through a mirror',()=>withSourceWorker(async page=>{
  const text=`
import {canvas,definePart,point,segment,group,transform,mirrorMove} from '@nuinuicad/sdk'
const Piece=definePart(({width}:{width:number})=>{
  const edge=segment(point(0,0),point(width,0))
  const outline=group([edge,point(99,99)])
  return {edge,outline}
})
const Drawing=definePart(()=>{
  const left=Piece({width:5}),right=Piece({width:5})
  const from=point(0,0),to=point(2,3)
  const moved=transform({left,right,alias:left,edge:left.edge},{from,to})
  const mixed=group([left.outline,moved.right.outline])
  const flipped=mirrorMove(moved,from,point(0,1))
  return {left,right,moved,mixed,flipped}
})
export const view=canvas({draw:()=>Drawing({})})
`
  const snapshot:PatternSnapshot={projectId:'aggregate',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
  const {result,tree}=await page.evaluate(({pattern,wasm})=>window.patternTest.parts(pattern,wasm),{pattern,wasm:wasmBase64})
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  assert.ok(tree&&result.sourceOutputs&&result.sourceUses&&tree.groups)
  const {sourceOutputs:outputs,sourceUses:uses}=result
  const at=(key:string)=>outputs.find(o=>o.path.join('.')===key)!
  const body=(key:string)=>tree.bodies.find(b=>b.path.join('.')===key)!
  const part=(key:string)=>tree.parts.find(p=>p.path.join('.')===key)!
  const navigation=createCanvasNavigation(pattern.sourceSites!,outputs,tree.bodies.map(b=>b.path))
  assert.deepEqual(tree.bodies.map(b=>b.path.join('.')),['left.edge','right.edge',
    ...['moved','flipped'].flatMap(k=>['left.edge','right.edge','alias.edge','edge'].map(p=>k+'.'+p))])
  const membership=(key:string)=>tree.groups!.members[tree.groups!.aliases.find(g=>g.path.join('.')===key)!.id]
  assert.deepEqual(membership('mixed'),[0,3])
  assert.deepEqual(membership('moved.left.outline'),[2,4])
  assert.deepEqual(membership('flipped.left.outline'),[6,8])
  assert.deepEqual(outputs.map(o=>o.path),tree.bodies.flatMap(({path})=>[path,[...path,'start'],[...path,'end']]))
  for(const [prefix,original,operation] of [['moved','','transform'],['flipped','moved.','mirrorMove']] as const){
    const left=at(prefix+'.left.edge'),right=at(prefix+'.right.edge')
    const producer=pattern.sourceSites!.calls.find(c=>c.id===left.site)!
    assert.equal(producer.operation,operation)
    const anchor=producer.arguments.find(a=>a.role===(prefix==='moved'?'from':'axisPoint1'))!.value
    const query=inspectSourceEvaluation(pattern.sourceSites!,result.sourceInspections,
      {file:'entry.ts',offset:anchor.start,...anchor},outputs,right,result.bindingInspections)
    assert.equal(query.status,'ok')
    if(query.status==='ok')assert.deepEqual(query.path,right.path)
    assert.equal(navigation.fromCanvas(right.path)?.target.site,left.site)
    assert.deepEqual([left.ordinal,right.ordinal],[0,0])
    assert.deepEqual(left.frames,part('').frames)
    assert.notEqual(left.member,right.member)
    assert.equal(left.member,at(prefix+'.edge').member)
    assert.equal(left.member,at(prefix+'.alias.edge').member)
    assert.equal(body(prefix+'.left.edge').object,body(prefix+'.edge').object)
    assert.equal(body(prefix+'.left.edge').object,body(prefix+'.alias.edge').object)
    assert.notEqual(body(prefix+'.left.edge').object,body(prefix+'.right.edge').object)
    assert.equal(tree.parts[body(prefix+'.left.edge').owner],part(prefix+'.left'))
    assert.equal(tree.parts[body(prefix+'.alias.edge').owner],part(prefix+'.alias'))
    assert.equal(body(prefix+'.edge').owner,0)
    assert.equal(part(prefix+'.left').object,part(prefix+'.alias').object)
    assert.notEqual(part(prefix+'.left').object,part(prefix+'.right').object)
    assert.notEqual(part(prefix+'.left').object,part(original+'left').object)
    const roster=uses.filter(u=>u.target.site===left.site)
    assert.ok(roster.every(u=>u.invocationCount===1&&u.target.ordinal===0))
    assert.equal(roster.filter(u=>u.role==='source').length,4)
    assert.equal(roster.filter(u=>u.role!=='source').length,2)
    for(const side of ['left','right']){
      const derived=part(prefix+'.'+side).derived!
      assert.deepEqual(derived.original,part(side).frames)
      assert.deepEqual(derived.steps.map(s=>s.site),[...(original?[at('moved.left.edge').site]:[]),left.site])
      const prior=at(original+side+'.edge')
      const input=roster.find(u=>u.role==='source'&&u.target.member===at(prefix+'.'+side+'.edge').member)!.input!
      assert.deepEqual([input.site,input.frames,input.member],[prior.site,prior.frames,prior.member])
    }
  }
  assert.deepEqual((result.value as {flipped:{edge:{end:unknown}}}).flipped.edge.end,{x:-7,y:3})
  const changed={...snapshot,revision:'2',files:[{path:'entry.ts',text:text.replace('left=Piece({width:5})','left=Piece({width:8})')}]}
  const next=await preparePattern(changed,entry,auth(changed),{canvasPreview:true})
  const fresh=await page.evaluate(({pattern,wasm})=>window.patternTest.parts(pattern,wasm),{pattern:next,wasm:wasmBase64})
  if(fresh.result.status!=='success')assert.fail(JSON.stringify(fresh.result))
  assert.deepEqual(fresh.tree,tree)
  assert.deepEqual(fresh.result.sourceOutputs,outputs)
  const reflected=(fresh.result.value as {flipped:{edge:{end:unknown};right:{edge:{end:unknown}}}}).flipped
  assert.deepEqual(reflected.edge.end,{x:-10,y:3})
  assert.deepEqual(reflected.right.edge.end,{x:-7,y:3})
}))

test('empty aggregate calls preserve later same-site navigation',()=>withSourceWorker(async page=>{
  const text=`
import {canvas,definePart,point,segment,group,transform} from '@nuinuicad/sdk'
const Label=definePart(()=>({size:7}))
const Piece=definePart(()=>({edge:segment(point(0,0),point(4,0))}))
const Drawing=definePart(()=>{
  const label=Label({}),piece=Piece({})
  const move=(item:typeof label|typeof piece|ReturnType<typeof group>)=>transform(item,{from:point(0,0),to:point(2,3)})
  const empty=move(group([])),note=move(label),moved=move(piece)
  return {empty,note,moved}
})
export const view=canvas({draw:()=>Drawing({})})
`
  const snapshot:PatternSnapshot={projectId:'empty',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
  const {result,tree}=await page.evaluate(({pattern,wasm})=>window.patternTest.parts(pattern,wasm),{pattern,wasm:wasmBase64})
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  assert.ok(tree&&result.sourceOutputs&&result.sourceUses&&result.sourceInspections)
  assert.deepEqual(tree.bodies.map(b=>b.path),[['moved','edge']])
  assert.deepEqual(tree.parts.map(p=>p.path),[[],['note'],['moved']])
  const note=tree.parts[1]!.derived!
  assert.equal(note.steps[0]!.ordinal,1)
  assert.equal((result.value as {note:{size:number}}).note.size,7)
  const output=result.sourceOutputs.find(o=>o.path.join('.')==='moved.edge')!
  assert.equal(output.site,note.steps[0]!.site)
  assert.equal(output.ordinal,2)
  assert.equal(output.member,0)
  for(const rows of [result.sourceUses,result.sourceInspections]){
    assert.deepEqual(rows.filter(r=>r.target.site===output.site&&r.role==='source').map(r=>[r.target.ordinal,r.emptyOrdinals]),[[2,[0,1]]])
  }
  assert.equal(result.sourceUses.find(r=>r.target.site===output.site)!.invocationCount,3)
  const navigation=createCanvasNavigation(pattern.sourceSites!,result.sourceOutputs,tree.bodies.map(b=>b.path))
  assert.equal(navigation.fromCanvas(output.path)?.target.site,output.site)
}))

test('empty and scalar and aggregate calls share actual same-site navigation',()=>withSourceWorker(async page=>{
  for(const [members,paths,ordinals,empty] of [
    ['group([]),a',['moved.1'],[1],[0]],
    ['a,group([]),[a]',['moved.0','moved.2.0'],[0,2],[1]],
    ['group([]),[a],a',['moved.1.0','moved.2'],[1,2],[0]],
  ] as const){
    const text=`
import {canvas,definePart,point,group,transform} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const a=point(4,5),from=point(0,0),to=point(1,3)
  const values=[${members}] as const
  const moved=values.map(item=>transform(item,{from,to}))
  return {moved}
})
export const view=canvas({draw:()=>Drawing({})})
`
    const snapshot:PatternSnapshot={projectId:'mixed-empty',revision:members,dependencies:[],files:[{path:'entry.ts',text}]}
    const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
    const {result,tree}=await page.evaluate(({pattern,wasm})=>window.patternTest.parts(pattern,wasm),{pattern,wasm:wasmBase64})
    if(result.status!=='success')assert.fail(JSON.stringify(result))
    assert.ok(tree&&result.sourceOutputs&&result.sourceUses&&result.sourceInspections)
    assert.deepEqual(result.sourceOutputs.map(o=>o.path.join('.')),paths)
    assert.deepEqual(result.sourceOutputs.map(o=>o.ordinal),ordinals)
    const site=result.sourceOutputs[0]!.site
    for(const rows of [result.sourceUses,result.sourceInspections]){
      const sources=rows.filter(r=>r.target.site===site&&r.role==='source')
      assert.deepEqual(sources.map(r=>r.target.ordinal),ordinals)
      assert.deepEqual(sources[0]!.emptyOrdinals,empty)
      assert.equal(sources.filter(r=>r.emptyOrdinals).length,1)
    }
    assert.ok(result.sourceUses.filter(r=>r.target.site===site).every(r=>r.invocationCount===ordinals.length+empty.length))
    const nav=createCanvasNavigation(pattern.sourceSites!,result.sourceOutputs,tree.bodies.map(b=>b.path))
    for(const output of result.sourceOutputs)assert.equal(nav.fromCanvas(output.path)?.target.site,site)
  }
}))

test('ordinary transformed Part dependencies reuse unchanged geometry',()=>withSourceWorker(async page=>{
  const text=`
import {definePart,point,segment,group,transform,mirrorMove} from '@nuinuicad/sdk'
const Piece=definePart(({width}:{width:number})=>{
  const edge=segment(point(0,0),point(width,0))
  return {edge,outline:group([edge,point(0,1)]),length:edge.length}
})
const Layout=definePart(({piece}:{piece:ReturnType<typeof Piece>})=>{
  const origin=point(0,0)
  const moved=transform(piece,{from:origin,scale:2})
  const flipped=mirrorMove(moved,origin,point(0,1))
  return {flipped,measured:flipped.edge.length}
})
export function view(input:{width:number}){
  const left=Piece({width:input.width}),right=Piece({width:5})
  return {left:Layout({piece:left}),right:Layout({piece:right})}
}
`
  const snapshot:PatternSnapshot={projectId:'layout',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const a=auth(snapshot),pattern=await preparePattern(snapshot,entry,a)
  const fresh=await preparePattern(snapshot,entry,a,{forceFresh:true})
  assert.equal(pattern.reusable,true)
  assert.equal(fresh.reusable,undefined)
  await page.evaluate(a=>window.patternTest.reset(a,5000),a)
  for(const [width,left,right] of [[5,'evaluated','evaluated'],[5,'reused','reused'],[8,'evaluated','reused']] as const){
    const result=await page.evaluate(({pattern,wasm,width})=>window.patternTest.run(pattern,wasm,{width}),{pattern,wasm:wasmBase64,width})
    const expected=await page.evaluate(({fresh,wasm,width})=>window.patternTest.fresh(fresh,wasm,{width}),{fresh,wasm:wasmBase64,width})
    if(result.status!=='success'||expected.status!=='success')assert.fail(JSON.stringify({result,expected}))
    assert.deepEqual(result.value,expected.value)
    assert.equal(result.reuseFallback,false)
    assert.deepEqual(result.trace?.map(t=>t.status),[left,right,left,right])
    type LayoutValue={measured:number;flipped:{length:number;edge:{end:{x:number}}}}
    const layouts=result.value as Record<'left'|'right',LayoutValue>
    for(const [side,index,length] of [['left',0,width],['right',1,5]] as const){
      assert.deepEqual(result.trace![index+2]!.inputs,[result.trace![index]!.instance])
      const layout:LayoutValue=layouts[side]
      assert.equal(layout.flipped.length,length)
      assert.equal(layout.measured,2*length)
      assert.equal(layout.flipped.edge.end.x,-2*length)
    }
  }
}))

test('actual transformed Part members are available to ordinary reference copy and pick',()=>withSourceWorker(async page=>{
  const text=`
import {canvas,definePart,point,segment,group,transform} from '@nuinuicad/sdk'
const Piece=definePart(()=>{const edge=segment(point(0,0),point(5,0));return {edge,outline:group([edge])}})
const Drawing=definePart(()=>{
  const left=Piece({}),right=Piece({}),base=point(0,0),end=point(9,9)
  const moved=transform({left,right,alias:left},{from:base,to:point(2,3)})
  const row=transform([left.edge,right.edge] as const,{from:base})
  const consumer=segment(base,end)
  return {left,right,moved,row,consumer}
})
export const view=canvas({draw:()=>Drawing({})})
`
  const make=(text:string,revision:string):PatternSnapshot=>({projectId:'aggregate-ref',revision,dependencies:[],files:[{path:'entry.ts',text}]})
  async function evaluate(snapshot:PatternSnapshot){
    const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,10000),auth(snapshot))
    const run=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
    if(run.status!=='success')assert.fail(JSON.stringify(run))
    return {sites:pattern.sourceSites!,outputs:run.sourceOutputs!,uses:run.sourceUses!}
  }
  const snapshot=make(text,'1'),{sites,outputs,uses}=await evaluate(snapshot)
  const at=(path:string)=>outputs.find(o=>o.path.join('.')===path)!
  const right=at('moved.right.edge.end'),left=at('moved.left.edge.end')
  assert.notEqual(right.member,left.member)
  const consumer=sites.calls.find(c=>c.id===at('consumer').site)!
  const argument=consumer.arguments.find(a=>a.role==='end')!
  const expression='moved.right.edge.end'
  const copies=referenceCopyCandidates(sites,snapshot,entry,auth(snapshot),'entry.ts',{start:text.indexOf('return {left'),end:text.indexOf('return {left')},right,uses).choices
  assert.ok(copies.some(c=>c.expression===expression&&!c.requiresProposal),JSON.stringify(copies))
  assert.ok(!copies.some(c=>c.expression==='moved.left.edge.end'))
  const array=referenceCopyExpressions(sites,snapshot,entry,auth(snapshot),'entry.ts',text.indexOf('return {left'),at('row.1.start'),uses)
  assert.ok(array.some(c=>c.expression==='row[1].start'),JSON.stringify(array))
  const candidates=referencePickExpressions(sites,snapshot,entry,auth(snapshot),consumer.id,'end',right,uses)
  assert.ok(candidates.some(c=>c.expression===expression),JSON.stringify(candidates))
  const edit=planSourceEdit(sites,snapshot,entry,auth(snapshot),consumer.id,'end',expression)!
  assert.equal(edit.range.start,argument.value.start)
  const proposed=await evaluate(make(text.slice(0,edit.range.start)+edit.newText+text.slice(edit.range.end),'2'))
  const roster=uses.filter(u=>u.target.site===consumer.id)
  assert.equal(verifyReferenceProposal(sites,proposed.sites,edit,consumer,'end',right,roster,proposed.outputs,proposed.uses),true)
  assert.equal(verifyReferenceProposal(sites,proposed.sites,edit,consumer,'end',left,roster,proposed.outputs,proposed.uses),false)
}))

test('independent named copies retain coincident Part owners and projected inputs',()=>withSourceWorker(async page=>{
  const text=`
import {canvas,definePart,point,segment,group,transform} from '@nuinuicad/sdk'
const Piece=definePart(()=>{
  const tip=point(5,2),edge=segment(point(0,2),tip)
  return {edge,tip,outline:group([edge,tip])}
})
const Drawing=definePart(()=>{
  const original=Piece({}),from=point(0,0),to=point(10,3)
  const first=transform(original,{from,to})
  const second=transform(original,{from,to})
  const alias=first
  const third=transform({nested:{piece:original,edge:original.edge},tip:original.tip},{from,to:point(30,3)})
  const guide=segment(second.edge.end,third.nested.edge.start)
  const seam=segment(first.tip,third.tip)
  return {original,first,second,alias,third,guide,seam}
})
export const view=canvas({draw:()=>Drawing({})})
`
  const snapshot:PatternSnapshot={projectId:'named-copies',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
  const {result,tree}=await page.evaluate(({pattern,wasm})=>window.patternTest.parts(pattern,wasm),{pattern,wasm:wasmBase64})
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  assert.ok(tree&&tree.groups&&result.sourceOutputs&&result.sourceUses)
  const {sourceOutputs:outputs,sourceUses:uses}=result
  const at=(key:string)=>outputs.find(o=>o.path.join('.')===key)!
  const body=(key:string)=>tree.bodies.find(b=>b.path.join('.')===key)!
  const part=(key:string)=>tree.parts.find(p=>p.path.join('.')===key)!
  const sites=pattern.sourceSites!
  const navigation=createCanvasNavigation(sites,outputs,tree.bodies.map(b=>b.path))
  const names=['original','first','second','third.nested.piece']
  assert.equal(new Set(names.map(n=>part(n).object)).size,4)
  for(const field of ['edge','tip']){
    assert.equal(new Set(names.map(n=>body(n+'.'+field).object)).size,4)
    assert.equal(body('alias.'+field).object,body('first.'+field).object)
    assert.equal(body('third.nested.piece.'+field).object,body(field==='edge'?'third.nested.edge':'third.tip').object)
  }
  assert.equal(part('alias').object,part('first').object)
  assert.equal(at('alias.edge.end').site,at('first.edge.end').site)
  assert.equal(new Set(names.map(n=>at(n+'.edge.end').site)).size,4)
  for(const name of [...names,'alias']){
    const edge=body(name+'.edge'),tip=body(name+'.tip')
    assert.equal(tree.parts[edge.owner],part(name))
    assert.equal(tree.parts[tip.owner],part(name))
    const group=tree.groups.aliases.find(g=>g.path.join('.')===name+'.outline')!
    const members:readonly number[]=tree.groups.members[group.id]!
    const paths=name==='first'||name==='alias'?['first','alias']:[name]
    assert.deepEqual(members.map(i=>tree.bodies[i]!.path.join('.')),paths.flatMap(n=>[n+'.edge',n+'.tip']))
    if(name==='original')continue
    const end=at(name+'.edge.end')
    assert.equal(end.projection,'end')
    const binding=name==='alias'?'first':name.split('.')[0]
    const call=sites.calls.find(c=>c.id===end.site)!
    assert.equal(call.call.start,text.indexOf('transform(',text.indexOf('const '+binding+'=')))
    assert.equal(navigation.fromCanvas(edge.path)?.target.site,end.site)
    const derived=part(name).derived!
    assert.deepEqual(derived.original,part('original').frames)
    assert.deepEqual(derived.steps.map(s=>s.site),[end.site])
    const input=uses.find(u=>u.target.site===end.site&&u.target.member===end.member&&u.role==='source')!.input!
    assert.equal(input.site,at('original.edge').site)
    assert.deepEqual(input.frames,part('original').frames)
  }
  for(const [line,role,key] of [['guide','start','second.edge.end'],['guide','end','third.nested.edge.start'],
    ['seam','start','first.tip'],['seam','end','third.tip']] as const){
    const input=uses.find(u=>u.target.site===at(line).site&&u.role===role)!.input!
    const target=at(key)
    assert.deepEqual([input.site,input.member,input.projection,input.frames],[target.site,target.member,target.projection,target.frames])
  }
  const second=at('second.edge.end')
  const offset=text.indexOf('return {original')
  const copies=referenceCopyExpressions(sites,snapshot,entry,auth(snapshot),'entry.ts',offset,second,uses)
  const picks=referencePickExpressions(sites,snapshot,entry,auth(snapshot),at('seam').site,'start',second,uses)
  for(const choices of [copies,picks]){
    assert.ok(choices.some(c=>c.expression==='second.edge.end'),JSON.stringify(choices))
    assert.ok(!choices.some(c=>c.expression==='first.edge.end'||c.expression==='alias.edge.end'))
  }
  const value=result.value as Record<'guide'|'seam',{start:unknown;end:unknown}>&Record<'original'|'first'|'second',{tip:unknown}>
  assert.deepEqual(value.original.tip,{x:5,y:2})
  assert.deepEqual(value.first.tip,{x:15,y:5})
  assert.deepEqual(value.second.tip,value.first.tip)
  assert.deepEqual([value.guide.start,value.guide.end],[{x:15,y:5},{x:30,y:5}])
  assert.deepEqual([value.seam.start,value.seam.end],[{x:15,y:5},{x:35,y:5}])
}))

test('independent named copies reuse only unaffected Parts across destination and original edits',()=>withSourceWorker(async page=>{
  const text=`
import {definePart,point,segment,transform} from '@nuinuicad/sdk'
const Piece=definePart(({width}:{width:number})=>{
  const edge=segment(point(0,0),point(width,0))
  return {edge,length:edge.length}
})
const Place=definePart(({piece,x}:{piece:ReturnType<typeof Piece>;x:number})=>{
  const copy=transform(piece,{from:point(0,0),to:point(x,3)})
  return {copy}
})
export function view(input:{width:number;a:number;b:number}){
  const original=Piece({width:input.width}),other=Piece({width:7})
  const first=Place({piece:original,x:input.a}),second=Place({piece:original,x:input.b})
  return {original,other,first,second,guide:segment(first.copy.edge.start,second.copy.edge.end)}
}
`
  const snapshot:PatternSnapshot={projectId:'copy-reuse',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const a=auth(snapshot),pattern=await preparePattern(snapshot,entry,a)
  const fresh=await preparePattern(snapshot,entry,a,{forceFresh:true})
  assert.equal(pattern.reusable,true)
  assert.equal(fresh.reusable,undefined)
  await page.evaluate(a=>window.patternTest.reset(a,5000),a)
  const run='evaluated',reuse='reused'
  for(const [width,x,y,statuses] of [
    [5,10,10,[run,run,run,run]],
    [5,10,10,[reuse,reuse,reuse,reuse]],
    [5,12,10,[reuse,reuse,run,reuse]],
    [5,12,30,[reuse,reuse,reuse,run]],
    [8,12,30,[run,reuse,run,run]],
  ] as const){
    const input={width,a:x,b:y}
    const result=await page.evaluate(({pattern,wasm,input})=>window.patternTest.run(pattern,wasm,input),{pattern,wasm:wasmBase64,input})
    const expected=await page.evaluate(({fresh,wasm,input})=>window.patternTest.fresh(fresh,wasm,input),{fresh,wasm:wasmBase64,input})
    if(result.status!=='success'||expected.status!=='success')assert.fail(JSON.stringify({result,expected}))
    assert.deepEqual(result.value,expected.value)
    assert.equal(result.reuseFallback,false)
    assert.deepEqual(result.trace?.map(t=>t.status),statuses)
    for(const placement of result.trace!.slice(2))assert.deepEqual(placement.inputs,[result.trace![0]!.instance])
    type Edge={start:unknown;end:unknown}
    type PieceValue={edge:Edge;length:number}
    const value=result.value as {original:PieceValue;other:PieceValue;first:{copy:PieceValue};second:{copy:PieceValue};guide:Edge}
    assert.deepEqual(value.original.edge.end,{x:width,y:0})
    assert.deepEqual(value.other.edge.end,{x:7,y:0})
    for(const [copy,destination] of [[value.first.copy,x],[value.second.copy,y]] as const){
      assert.equal(copy.length,width)
      assert.deepEqual(copy.edge.start,{x:destination,y:3})
      assert.deepEqual(copy.edge.end,{x:destination+width,y:3})
    }
    assert.deepEqual([value.guide.start,value.guide.end],[{x,y:3},{x:y+width,y:3}])
  }
}))

test('separate named members of one copy can meet in ordinary endpoint processing',()=>withSourceWorker(async page=>{
  const text=`
import {canvas,definePart,point,segment,transform,edge,corner} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const horizontal=segment(point(0,0),point(10,0))
  const vertical=segment(point(6,-5),point(6,12))
  const copied=transform({horizontal,vertical},{from:point(0,0),to:point(20,10)})
  const joined=edge(copied.horizontal,'end',copied.vertical,'start',0)
  const rounded=corner(copied.horizontal,'end',copied.vertical,'start',2,0)
  return {copied,joined,rounded}
})
export const view=canvas({draw:()=>Drawing({})})
`
  const snapshot:PatternSnapshot={projectId:'copied-meeting',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
  const {result}=await page.evaluate(({pattern,wasm})=>window.patternTest.parts(pattern,wasm),{pattern,wasm:wasmBase64})
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  assert.ok(result.sourceOutputs&&result.sourceUses,'actual endpoint-processing source correspondence')
  const at=(key:string)=>result.sourceOutputs!.find(o=>o.path.join('.')===key)!
  const first=at('copied.horizontal'),second=at('copied.vertical')
  assert.equal(first.site,second.site);assert.notEqual(first.member,second.member)
  for(const name of ['joined','rounded']){
    const site=at(name+'.first').site
    const uses:readonly SourceUse[]=result.sourceUses.filter(u=>u.target.site===site)
    assert.equal(uses.find(u=>u.role==='line1')?.input?.member,first.member)
    assert.equal(uses.find(u=>u.role==='line2')?.input?.member,second.member)
  }
  const value=result.value as {joined:{intersection:unknown}}
  assert.deepEqual(value.joined.intersection,{x:26,y:10})
}))

test('standalone named Point and Path copies retain distinct actual references',()=>withSourceWorker(async page=>{
  const text=`
import {canvas,definePart,point,segment,transform} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const origin=point(0,0),to=point(10,5),far=point(30,5)
  const mark=point(3,2),edge=segment(point(0,0),point(6,0))
  const firstPoint=transform(mark,{from:origin,to}),secondPoint=transform(mark,{from:origin,to})
  const firstPath=transform(edge,{from:origin,to}),secondPath=transform(edge,{from:origin,to})
  const distant=transform(edge,{from:origin,to:far})
  const guide=segment(secondPoint,secondPath.end),other=segment(secondPath.end,distant.start)
  return {mark,edge,firstPoint,secondPoint,firstPath,secondPath,distant,guide,other}
})
export const view=canvas({draw:()=>Drawing({})})
`
  const snapshot:PatternSnapshot={projectId:'standalone-copies',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
  const {result,tree}=await page.evaluate(({pattern,wasm})=>window.patternTest.parts(pattern,wasm),{pattern,wasm:wasmBase64})
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  assert.ok(tree&&result.sourceOutputs&&result.sourceUses)
  const at=(name:string)=>result.sourceOutputs!.find(o=>o.path.join('.')===name)!
  const body=(name:string)=>tree.bodies.find(o=>o.path.join('.')===name)!
  assert.notEqual(body('firstPoint').object,body('secondPoint').object)
  assert.notEqual(body('firstPath').object,body('secondPath').object)
  assert.notEqual(at('firstPoint').site,at('secondPoint').site)
  assert.notEqual(at('firstPath').site,at('secondPath').site)
  const guide=at('guide'),sites=pattern.sourceSites!
  assert.equal(result.sourceUses.find(u=>u.target.site===guide.site&&u.role==='start')!.input!.site,at('secondPoint').site)
  assert.equal(result.sourceUses.find(u=>u.target.site===guide.site&&u.role==='end')!.input!.site,at('secondPath.end').site)
  const value=result.value as {mark:unknown;firstPoint:unknown;secondPoint:unknown;edge:{end:unknown};firstPath:{end:unknown};secondPath:{end:unknown};distant:{start:unknown}}
  assert.deepEqual(value.mark,{x:3,y:2});assert.deepEqual(value.edge.end,{x:6,y:0})
  assert.deepEqual(value.firstPoint,value.secondPoint);assert.deepEqual(value.secondPoint,{x:13,y:7})
  assert.deepEqual(value.firstPath.end,value.secondPath.end);assert.deepEqual(value.secondPath.end,{x:16,y:5})
  assert.deepEqual(value.distant.start,{x:30,y:5})
  const choices=referencePickExpressions(sites,snapshot,entry,auth(snapshot),guide.site,'end',at('secondPath.end'),result.sourceUses)
  assert.ok(choices.some(c=>c.expression==='secondPath.end'))
  assert.ok(!choices.some(c=>c.expression==='firstPath.end'))
}))

test('C53 explicit root coordinate creation in the real Worker',()=>withSourceWorker(async page=>{
  const {planCoordinatePointCreation,prepareCoordinatePointCreation,verifyCoordinatePointCreation}=await import('../src/compiler.ts')
  async function evaluate(snapshot:PatternSnapshot,plan?:ReturnType<typeof planCoordinatePointCreation>){
    const pattern=plan?await prepareCoordinatePointCreation(plan,entry,auth(snapshot)):await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
    const result=await page.evaluate(({pattern,wasm})=>window.patternTest.fresh(pattern,wasm,{}),{pattern,wasm:wasmBase64})
    if(result.status!=='success')throw Error(JSON.stringify(result))
    return {sites:pattern.sourceSites!,evidence:{geometry:result.canvasGeometry!,outputs:result.sourceOutputs!,uses:result.sourceUses!}}
  }
  const text=`import {canvas,definePart,point as pt} from '@nuinuicad/sdk'
const Root=definePart(()=>{
  const P1 = pt(3, 4);
  return { P1 };
})
export const view=canvas({draw:()=>Root({})})`
  const snapshot={projectId:'creation',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const old=await evaluate(snapshot)
  const plan=planCoordinatePointCreation(old.sites,snapshot,entry,auth(snapshot),old.evidence,3,-2.75,undefined,'2')
  assert.ok(plan)
  assert.equal(plan.snapshot.revision,'2')
  const next=await evaluate(plan.snapshot,plan)
  const {geometry,outputs}=next.evidence
  assert.deepEqual(verifyCoordinatePointCreation(plan,next.sites,next.evidence)?.path,['P2'])
  assert.equal(verifyCoordinatePointCreation(plan,{...next.sites,identity:{...next.sites.identity,revision:'1'}},next.evidence),undefined)
  const mutableBefore=plan.before as {identity:typeof plan.before.identity}
  const originalIdentity=mutableBefore.identity
  for(const changed of [{...originalIdentity,entry:{...entry,exportName:'other'}},{...originalIdentity,projectId:'foreign'},{...originalIdentity,dependencies:[{name:'foreign',version:'1',fingerprint:'foreign'}]}]){
    mutableBefore.identity=changed
    assert.equal(verifyCoordinatePointCreation(plan,next.sites,next.evidence),undefined)
  }
  mutableBefore.identity=originalIdentity
  assert.deepEqual(verifyCoordinatePointCreation(plan,next.sites,next.evidence)?.path,['P2'])
  assert.deepEqual(geometry.at(-1),{kind:'point',point:{x:3,y:-2.75},path:['P2']})
  for(const index of [0,1]){
    const changed=geometry.map((g,i)=>i===index?{kind:'point' as const,path:g.path,point:{x:3,y:5}}:g)
    assert.equal(verifyCoordinatePointCreation(plan,next.sites,{...next.evidence,geometry:changed}),undefined)
    const wrong=outputs.map((o,i)=>i===index?{...o,site:outputs[1-i]!.site}:o)
    assert.equal(verifyCoordinatePointCreation(plan,next.sites,{...next.evidence,outputs:wrong}),undefined)
  }
  assert.equal(verifyCoordinatePointCreation(plan,old.sites,next.evidence),undefined)
  assert.equal(verifyCoordinatePointCreation(plan,next.sites,{...next.evidence,outputs:outputs.slice(1)}),undefined)
  const wrongOwner=outputs.map(o=>o.path[0]==='P2'?{...o,frames:[],instance:'entry'}:o)
  assert.equal(verifyCoordinatePointCreation(plan,next.sites,{...next.evidence,outputs:wrongOwner}),undefined)
  const again=planCoordinatePointCreation(next.sites,plan.snapshot,entry,auth(plan.snapshot),next.evidence,3,-2.75,undefined,'3',plan)
  assert.ok(again)
  const repeated=await evaluate(again.snapshot,again)
  assert.deepEqual(verifyCoordinatePointCreation(again,repeated.sites,repeated.evidence)?.path,['P3'])
  assert.equal(verifyCoordinatePointCreation(plan,repeated.sites,repeated.evidence),undefined)
  const direct={...snapshot,files:[{path:'entry.ts',text:`import * as cad from '@nuinuicad/sdk'
const Root=cad.definePart(()=>({line:cad.segment(cad.point(1,2),cad.point(3,4))}))
export const view=cad.canvas({draw:()=>Root({})})`}]}
  const initial=await evaluate(direct)
  const proposal=planCoordinatePointCreation(initial.sites,direct,entry,auth(direct),initial.evidence,1,2)
  assert.ok(proposal)
  const actual=await evaluate(proposal.snapshot,proposal)
  assert.deepEqual(verifyCoordinatePointCreation(proposal,actual.sites,actual.evidence)?.path,['P1'])
  assert.ok(actual.evidence.uses.length)
  assert.equal(verifyCoordinatePointCreation(proposal,actual.sites,{...actual.evidence,uses:[]}),undefined)
}))


test('C53 anchored root coordinate creation advances without changing subsequent dependency in the real Worker',()=>withSourceWorker(async page=>{
  const {planCoordinatePointCreation,prepareCoordinatePointCreation,verifyCoordinatePointCreation}=await import('../src/compiler.ts')
  async function evaluate(snapshot:PatternSnapshot,plan?:ReturnType<typeof planCoordinatePointCreation>){
    const pattern=plan?await prepareCoordinatePointCreation(plan,entry,auth(snapshot)):await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
    const result=await page.evaluate(({pattern,wasm})=>window.patternTest.fresh(pattern,wasm,{}),{pattern,wasm:wasmBase64})
    if(result.status!=='success')throw Error(JSON.stringify(result))
    return {sites:pattern.sourceSites!,evidence:{geometry:result.canvasGeometry!,outputs:result.sourceOutputs!,uses:result.sourceUses!}}
  }
  const text=`import {canvas,definePart,point,segment} from '@nuinuicad/sdk'
const Root=definePart(()=>{
  const a=point(1,2)

  const b=point(a.x+2,a.y+3)
  const line=segment(a,b)
  return {a,b,line}
})
export const view=canvas({draw:()=>Root({})})`
  const snapshot={projectId:'anchored-creation',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const old=await evaluate(snapshot)
  const anchor={file:'entry.ts',offset:text.indexOf('\n\n  const b')+1}
  const first=planCoordinatePointCreation(old.sites,snapshot,entry,auth(snapshot),old.evidence,10,20,anchor)
  assert.ok(first?.nextAnchor)
  assert.ok(first.snapshot.files[0]!.text.includes('const P1 = point(10, 20)\n\n  const b'))
  const next=await evaluate(first.snapshot,first)
  assert.deepEqual(verifyCoordinatePointCreation(first,next.sites,next.evidence)?.path,['P1'])
  assert.deepEqual(next.evidence.geometry.filter(g=>g.path[0]!=='P1'),old.evidence.geometry)
  const second=planCoordinatePointCreation(next.sites,first.snapshot,entry,auth(first.snapshot),next.evidence,30,40,first.nextAnchor,'2',first)
  assert.ok(second?.nextAnchor)
  assert.ok(second.snapshot.files[0]!.text.includes('const P1 = point(10, 20)\n  const P2 = point(30, 40)\n\n  const b'))
  const final=await evaluate(second.snapshot,second)
  assert.deepEqual(verifyCoordinatePointCreation(second,final.sites,final.evidence)?.path,['P2'])
  assert.deepEqual(final.evidence.geometry.filter(g=>g.path[0]!=='P2'),next.evidence.geometry)
  assert.equal(verifyCoordinatePointCreation(first,final.sites,final.evidence),undefined)
}))

test('actual Canvas Worker keeps imported Part drawings private and preserves public producer aliases',()=>withSourceWorker(async page=>{
  const piece=`import {definePart,group,point,segment} from '@nuinuicad/sdk'
export const Piece=definePart({draw:()=>{
  const helper=point(77,99),edge=segment(point(0,0),point(10,0))
  const outline={edge,side:segment(edge.end,point(10,4))}
  return {drawing:{outline,selection:group([outline,helper])},refs:{seam:{edge},joint:edge.end,width:edge.length,guide:point(8,8)}}
}})`
  const text=`import {canvas,definePart,point,transform,group} from '@nuinuicad/sdk'
import {Piece} from './piece.ts'
const Drawing=definePart(()=>{
  const left=Piece({}),right=Piece({})
  if(Reflect.get(left,'drawing')||Reflect.get(left,'outline')||Reflect.get(left,'helper'))throw Error('private')
  const moved=transform(left,{from:point(0,0),to:point(3,4)})
  if(moved.joint!==moved.seam.edge.end||moved.joint.x!==13||left.width!==10||moved.guide===left.guide||moved.guide.x!==11||moved.guide.y!==12)throw Error('refs')
  return {left,right,moved,again:left,chosen:group([left.seam.edge,moved.seam.edge]),drawing:point(1,1),refs:point(2,2)}
})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'private-drawing',revision:'1',dependencies:[],files:[{path:'entry.ts',text},{path:'piece.ts',text:piece}]}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
  const {result,tree}=await page.evaluate(({pattern,wasm})=>window.patternTest.parts(pattern,wasm),{pattern,wasm:wasmBase64})
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  assert.ok(tree?.groups&&result.sourceOutputs)
  assert.deepEqual(tree.bodies.map(b=>b.path.join('.')),[
    ...['left','right','moved','again'].flatMap(name=>[name+'.outline.edge',name+'.outline.side']),'drawing','refs'])
  assert.notEqual(tree.bodies[0]!.object,tree.bodies[2]!.object)
  assert.equal(tree.bodies[0]!.object,tree.bodies[6]!.object)
  const members=(name:string)=>tree.groups!.members[tree.groups!.aliases.find(g=>g.path.join('.')===name)!.id]
  assert.deepEqual(members('left.selection'),[0,1,6,7])
  assert.deepEqual(members('right.selection'),[2,3])
  assert.deepEqual(members('moved.selection'),[4,5])
  assert.deepEqual(members('chosen'),[0,4,6])
  const at=(name:string)=>result.sourceOutputs!.find(o=>o.path.join('.')===name+'.outline.edge')!
  assert.ok(at('left').bindings?.some(b=>b.members.join('.')==='seam.edge'))
  assert.ok(!at('left').bindings?.some(b=>b.members.includes('outline')))
  assert.equal(at('again').instance,at('left').instance)
  assert.equal(at('left').site,at('right').site)
  assert.notEqual(at('left').instance,at('right').instance)
  const producer=(name:string)=>pattern.sourceSites!.calls.find(c=>c.id===at(name).site)!
  assert.equal(producer('left').file,'piece.ts')
  assert.equal(producer('left').operation,'segment')
  assert.equal(producer('moved').operation,'transform')
}))


test('ordinary Worker source recording preserves explicit public result instead of projecting private drawing',()=>withSourceWorker(async page=>{
 const text=`import {definePart,point} from '@nuinuicad/sdk'
 const Piece=definePart({draw:()=>({drawing:{hidden:point(7,8)},refs:{joint:point(3,4)}})})
 const Empty=definePart({draw:()=>({drawing:{hidden:point(9,10)}})})
 export function view(){return {piece:Piece({}),empty:Empty({})}}`
 const snapshot:PatternSnapshot={projectId:'explicit-part-ordinary',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
 const traced=await preparePattern(snapshot,entry,auth(snapshot),{sourceIdentity:true})
 const ordinary=await preparePattern(snapshot,entry,auth(snapshot),{forceFresh:true})
 await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
 const result=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:traced,wasm:wasmBase64})
 assert.equal(result.status,'success')
 if(result.status!=='success')throw Error('Expected actual source execution')
 assert.deepEqual(result.value,{piece:{joint:{x:3,y:4}},empty:{}})
 assert.deepEqual(await page.evaluate(({pattern,wasm})=>window.patternTest.fresh(pattern,wasm,{}),{pattern:ordinary,wasm:wasmBase64}),{status:'success',value:result.value})
}))

test('selective Canvas binds actual cold work to the private Worker reply and denies source authority',()=>withSourceWorker(async page=>{
  const {fixture,stationModules,allowanceModules}=await import('./demand-fixture.ts')
  let initial=true
  for(const [file,files] of [['Hand.ts'],['Assembly.ts'],['Hand.ts'],['Hand.ts',stationModules],['Hand.ts',allowanceModules]] as const){
    const pattern=await fixture(file,true,files),ordinary=await fixture(file,false,files)
    const authority={...pattern.selective!.identity,trusted:true}
    if(initial)await page.evaluate(auth=>window.patternTest.reset(auth,5000),authority)
    else await page.evaluate(auth=>window.patternTest.notifyAuthority(auth),authority)
    initial=false
    const selected=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
    if(selected.status!=='success')assert.fail(JSON.stringify(selected))
    assert.equal(selected.sourceOutputs,undefined)
    assert.equal(selected.sourceUses,undefined)
    assert.ok(selected.demand)
    const work=selected.demand.work
    if(files===allowanceModules){
      assert.equal(selected.demand.counts.disposals,1)
      assert.deepEqual(work.map(row=>row.native),[
        ['point'],['point'],['segment'],['nativePathInit','offsetLine'],
        ['extract','nativePathVerifyOffsetJoined'],['reverse','nativePathVerifyOffsetJoined'],['pathDistance'],['onLine'],['spreadAngle'],['offset'],
      ])
    }else if(files){
      assert.equal(await page.evaluate(()=>window.patternTest.occurrence(['line'])),undefined)
      assert.deepEqual(work.map(row=>row.native),['point','offset','offset','between','bezier','pathDistance','onLine','offset','segment'].map(op=>[op]))
    }else if(file==='Hand.ts'){
      assert.equal(await page.evaluate(()=>window.patternTest.occurrence(['line'])),undefined)
      assert.deepEqual(work.map(row=>[row.site.split(':')[0],row.native]),[
        ['BodyFront.ts',['point']],['Face.ts',['offset']],['BodyFront.ts',['offset']],['Hand.ts',['offset']],['Hand.ts',['segment']],
      ])
      assert.equal(work[0]!.instance,work[2]!.instance)
      assert.equal(work[1]!.origin.frames[0]!.instance,work[0]!.instance)
    }else assert.equal(work.length,8)
    const eager=await page.evaluate(({ordinary,wasm})=>window.patternTest.fresh(ordinary,wasm,{}),{ordinary,wasm:wasmBase64})
    if(eager.status!=='success')assert.fail(JSON.stringify(eager))
    assert.deepEqual(selected.value,eager.value)
    assert.deepEqual(selected.canvasGeometry,eager.canvasGeometry)
  }
}))

test('actual compact private receipt supports 1024 native constructions with exact geometry and navigation',()=>withSourceWorker(async page=>{
  const {fixture,scaleDemandModules}=await import('./demand-fixture.ts')
  const files=scaleDemandModules(256),pattern=await fixture('Hand.ts',true,files,true),ordinary=await fixture('Hand.ts',false,files)
  const authority={...pattern.selective!.identity,trusted:true}
  await page.evaluate(auth=>window.patternTest.reset(auth,10000),authority)
  // Return a small summary rather than copying the expanded receipt back
  // over the test CDP channel. This is the real isolated browser session.
  const selected=await page.evaluate(async({pattern,wasm})=>{
    const started=performance.now(),result=await window.patternTest.run(pattern,wasm,{})
    if(result.status!=='success')throw Error(result.status==='error'?result.diagnostic:'Cancelled')
    return {value:result.value,geometry:result.canvasGeometry,elapsed:performance.now()-started,work:result.demand?.counts.constructions,
      navigation:window.patternTest.selectiveNavigation({path:['u255','line']}),ordinaryAuthority:window.patternTest.occurrence(['u255','line'])}
  },{pattern,wasm:wasmBase64})
  const eager=await page.evaluate(async({ordinary,wasm})=>{
    const started=performance.now(),result=await window.patternTest.fresh(ordinary,wasm,{})
    if(result.status!=='success')throw Error(result.status==='error'?result.diagnostic:'Cancelled')
    return {value:result.value,geometry:result.canvasGeometry,elapsed:performance.now()-started}
  },{ordinary,wasm:wasmBase64})
  console.log('Compact actual Chromium acceptance (single sample, no timing threshold):',JSON.stringify({selectedMs:selected.elapsed,allDrawingEagerMs:eager.elapsed,nativeCalls:selected.work}))
  assert.equal(selected.work,1024)
  assert.equal(selected.geometry?.length,1536)
  assert.deepEqual(selected.value,eager.value)
  assert.deepEqual(selected.geometry,eager.geometry)
  assert.deepEqual(selected.navigation?.selection.paths,[['u255','line']])
  assert.equal(selected.ordinaryAuthority,undefined)
}))

test('actual independent Hand preview never draws unused large Body during Source observation',()=>withSourceWorker(async page=>{
  const {fixture,scaleIndependentDemandModules}=await import('./demand-fixture.ts')
  const files=scaleIndependentDemandModules(256),pattern=await fixture('Hand.ts',true,files,true),ordinary=await fixture('Hand.ts',false,files)
  const authority={...pattern.selective!.identity,trusted:true}
  await page.evaluate(auth=>window.patternTest.reset(auth,10000),authority)
  const compare=await page.evaluate(async({pattern,ordinary,wasm})=>{
    const samples=[]
    for(let i=0;i<3;i++){
      const start=performance.now(),a=await window.patternTest.run(pattern,wasm,{}),selectedMs=performance.now()-start
      const middle=performance.now(),b=await window.patternTest.fresh(ordinary,wasm,{}),eagerMs=performance.now()-middle
      if(a.status!=='success'||b.status!=='success')throw Error(JSON.stringify([a,b]))
      samples.push({selectedMs,eagerMs,work:a.demand?.counts.constructions,selected:a.canvasGeometry,eager:b.canvasGeometry})
    }
    return samples
  },{pattern,ordinary,wasm:wasmBase64})
  for(const sample of compare){assert.equal(sample.work,3);assert.equal(sample.selected?.length,3);assert.deepEqual(sample.selected,sample.eager)}
  console.log('Actual private independent Hand acceptance (three samples, no timing threshold):',JSON.stringify(compare.map(({selectedMs,eagerMs,work})=>({selectedMs,eagerMs,work}))))
}))

test('actual private selective publication seals signed and own-data payload and cannot be replayed by a cloned wrapper',()=>withSourceWorker(async page=>{
  const {fixture}=await import('./demand-fixture.ts'),pattern=await fixture('Hand.ts')
  await page.evaluate(auth=>window.patternTest.reset(auth,5000),{...pattern.selective!.identity,trusted:true})
  const original=await page.evaluate(({pattern,wasm})=>window.patternTest.selectiveCustodyProbe(pattern,wasm,false),{pattern,wasm:wasmBase64})
  assert.ok(original.frozen);assert.equal(original.blocked,3);assert.equal(original.result.status,'success')
  const cloned=await page.evaluate(({pattern,wasm})=>window.patternTest.selectiveCustodyProbe(pattern,wasm,true),{pattern,wasm:wasmBase64})
  assert.ok(cloned.frozen);assert.equal(cloned.blocked,3)
  assert.deepEqual(cloned.result,{status:'error',diagnostic:'Invalid selective Canvas receipt'})
}))

test('private selective Source observation is admitted only through the actual Worker and does not grant ordinary edit authority',()=>withSourceWorker(async page=>{
  const {fixture}=await import('./demand-fixture.ts')
  const pattern=await fixture('Hand.ts',true,undefined,true)
  const authority={...pattern.selective!.identity,trusted:true}
  await page.evaluate(auth=>window.patternTest.reset(auth,5000),authority)
  const result=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  assert.equal(result.sourceOutputs,undefined)
  assert.equal(result.sourceUses,undefined)
  assert.equal(await page.evaluate(()=>window.patternTest.occurrence(['line'])),undefined)
  assert.equal(result.demand?.counts.constructions,5)
  assert.equal(result.canvasGeometry?.length,3)
  const observations=result.demand?.sourceObservation?.bindings
  assert.ok(observations?.some(({binding})=>binding.members.join('.')==='seam.joint'))
  assert.ok(observations?.some(({binding})=>binding.members.join('.')==='alias.joint'))
  assert.ok(!observations?.some(({binding})=>binding.members.includes('bad')))
  const site=pattern.selective!.sourceObservationSites!.calls.find(call=>call.operation==='segment'&&call.file==='Hand.ts')!
  const navigation=await page.evaluate(()=>window.patternTest.selectiveNavigation({path:['line']}))
  assert.deepEqual(navigation?.location,{file:site.file,range:site.call})
  assert.deepEqual(navigation?.selection.paths,[['line']])
  const reference=await page.evaluate(({file,offset})=>window.patternTest.selectiveNavigation({file,offset}),{file:site.file,offset:site.call.start+1})
  assert.deepEqual(reference?.selection.paths,[['line']])
  // Demand-only inputs may appear as consumed origins, but are not emitted
  // or silently made revealable by a different public binding.
  assert.equal(await page.evaluate(()=>window.patternTest.selectiveNavigation({path:['body','seam','joint']})),undefined)
  await page.evaluate(auth=>window.patternTest.notifyAuthority({...auth,trusted:false}),authority)
  assert.equal(await page.evaluate(()=>window.patternTest.selectiveNavigation({path:['line']})),undefined)
  assert.equal(await page.evaluate(()=>window.patternTest.occurrence(['line'])),undefined)
}))

test('selective complete Pick proposal uses actual demanded geometry and requires unique static ownership in both revisions',()=>withSourceWorker(async page=>{
  const {fixtureHeader,modules}=await import('./demand-fixture.ts')
  const files={...modules,'Hand.ts':modules['Hand.ts'].replace('return {drawing:{line:segment(again,end)}}','const alternative=offset(a,9,2)\n  return {drawing:{alternative,line:segment(again,end)}}')}
  const snapshot:PatternSnapshot={projectId:'demand-pick',revision:'old',dependencies:[],files:Object.entries(files).map(([path,text])=>({path,text:fixtureHeader+text}))}
  const entry={file:'Hand.ts',exportName:'view'},authority={...inspectPatternIdentity(snapshot,entry),trusted:true}
  const pattern=await preparePattern(snapshot,entry,authority,{canvasPreview:true,selective:true,selectiveObserveSource:true})
  await page.evaluate(auth=>window.patternTest.reset(auth,5000),authority)
  const result=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  assert.ok(pattern.selective?.sourceObservationSites&&result.demand?.sourceObservation)
  const sites=pattern.selective.sourceObservationSites,old=result.demand
  const site=sites.calls.find(call=>call.operation==='segment'&&call.file==='Hand.ts')!
  const selected=observedSourceOutputs(old)!.find(output=>output.path.join('.')==='alternative')!
  assert.ok(selected)
  assert.ok(referencePickExpressions(sites,snapshot,entry,authority,site.id,'end',selected,old.inputs).some(choice=>choice.expression==='alternative'))
  const proposal=await prepareReferencePick(sites,snapshot,entry,authority,site.id,'end','alternative','new',pattern.selective)
  assert.ok(proposal?.pattern.selective)
  await page.evaluate(auth=>window.patternTest.notifyAuthority(auth),proposal.authority)
  const candidate=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:proposal.pattern,wasm:wasmBase64})
  if(candidate.status!=='success')assert.fail(JSON.stringify(candidate))
  assert.ok(candidate.demand?.sourceObservation)
  assert.ok(verifySelectiveReferenceProposal(pattern.selective,proposal.pattern.selective,old,candidate.demand,proposal.edit,site,'end',selected))
  assert.equal(old.counts.constructions,6)
  assert.equal(candidate.demand.counts.constructions,5)
  assert.equal(candidate.sourceOutputs,undefined)
  assert.equal(await page.evaluate(()=>window.patternTest.occurrence(['line'])),undefined)
  assert.equal(verifySelectiveReferenceProposal({...pattern.selective,sourceUniquePaths:[]},proposal.pattern.selective,old,candidate.demand,proposal.edit,site,'end',selected),false)
  assert.equal(verifySelectiveReferenceProposal(pattern.selective,{...proposal.pattern.selective,sourceUniquePaths:[]},old,candidate.demand,proposal.edit,site,'end',selected),false)
}))

test('private proposal-backed Copy has an actual current imported origin and only demanded construction work',()=>withSourceWorker(async page=>{
  const baseText="import {point} from '@nuinuicad/sdk'\nexport const origin=point(3,4)"
  const text=`import {canvas,definePart,offset,segment,point} from '@nuinuicad/sdk'
import {origin} from './base.ts'
const Draw=definePart({draw:()=>{
  const tip=offset(origin,12,0)
  const edge=segment(origin,tip)
  const anchor=point(20,10)
  const tail=segment(tip,anchor)
  const cold=point(99,99)
  return {drawing:{origin,tip,edge,tail}}
}})
export const view=canvas({draw:()=>Draw({})})`
  const snapshot:PatternSnapshot={projectId:'private-copy-origin',revision:'1',dependencies:[],files:[{path:'entry.ts',text},{path:'base.ts',text:baseText}]}
  const authority=auth(snapshot),opts={canvasPreview:true,selective:true,selectiveObserveSource:true}
  const before=await preparePattern(snapshot,entry,authority,opts)
  await page.evaluate(a=>window.patternTest.reset(a,5000),authority)
  const original=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:before,wasm:wasmBase64})
  if(original.status!=='success')assert.fail(JSON.stringify(original))
  const old=original.demand!,sites=before.selective!.sourceObservationSites!,selected=observedSourceOutputs(old)!.find(output=>output.path.join('.')==='origin')!
  const target=sites.calls.find(call=>call.operation==='segment'&&call.call.start===text.indexOf('segment(tip,anchor)'))!,arg=target.arguments.find(a=>a.role==='end')!
  assert.ok(selected)
  const choices=referenceCopyCandidates(sites,snapshot,entry,authority,'entry.ts',arg.value,selected,old.inputs,before.selective)
  assert.equal(choices.target?.call.id,target.id)
  assert.equal(choices.choices.find(c=>c.expression==='origin')?.requiresProposal,true,JSON.stringify(choices))
  assert.ok(!choices.choices.some(c=>c.expression.includes('cold')))
  const proposal=await prepareReferencePick(sites,snapshot,entry,authority,target.id,'end','origin','hypothetical-copy',before.selective)
  assert.ok(proposal?.pattern.selective)
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),proposal.authority)
  const candidate=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:proposal.pattern,wasm:wasmBase64})
  if(candidate.status!=='success')assert.fail(JSON.stringify(candidate))
  assert.ok(verifySelectiveReferenceProposal(before.selective!,proposal.pattern.selective!,old,candidate.demand!,proposal.edit,target,'end',selected))
  assert.equal(old.counts.constructions,5)
  assert.equal(candidate.demand!.counts.constructions,4)
  assert.equal(original.sourceOutputs,undefined);assert.equal(candidate.sourceOutputs,undefined)
  const wrong=observedSourceOutputs(old)!.find(output=>output.path.join('.')==='tip')!
  assert.equal(verifySelectiveReferenceProposal(before.selective!,proposal.pattern.selective!,old,candidate.demand!,proposal.edit,target,'end',wrong),false)
  const proposed={...snapshot,revision:'fresh-copy-oracle',files:snapshot.files.map(file=>file.path===proposal.edit.file?{...file,
    text:file.text.slice(0,proposal.edit.range.start)+proposal.edit.newText+file.text.slice(proposal.edit.range.end)}:file)}
  const ordinary=await preparePattern(proposed,entry,auth(proposed),{canvasPreview:true})
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),auth(proposed))
  const fresh=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:ordinary,wasm:wasmBase64})
  if(fresh.status!=='success')assert.fail(JSON.stringify(fresh))
  assert.deepEqual(candidate.canvasGeometry,fresh.canvasGeometry,'hypothetical selected scene matches independent fresh ordinary geometry')
}))

test('private existing single draft hole has one detached actual predecessor and exact fresh insertion proof',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,offset,segment,point} from '@nuinuicad/sdk'
import {origin} from './base.ts'
const Draw=definePart({draw:()=>{
  const tip=offset(origin,12,0)
  const edge=segment(origin,tip)
  const anchor=point(20,10)
  const tail=segment(tip,anchor)
  const doubleOrigin=point(3,4)
  const cold=point(99,99)
  return {drawing:{origin,doubleOrigin,tip,edge,tail}}
}})
export const view=canvas({draw:()=>Draw({})})`
  const before:PatternSnapshot={projectId:'private-draft',revision:'1',dependencies:[],files:[{path:'entry.ts',text},{path:'base.ts',text:"import {point} from '@nuinuicad/sdk'\nexport const origin=point(3,4)"}]}
  const pattern=await preparePattern(before,entry,auth(before),{canvasPreview:true,selective:true,selectiveObserveSource:true})
  const draft:PatternSnapshot={...before,revision:'2',files:[{path:'entry.ts',text:text.replace('segment(tip,anchor)','segment(tip,  )')},before.files[1]!]}
  const plan=pattern.selective!
  const hole=inspectPrivateReferenceDraftRemoval(plan,before,draft,entry,auth(draft),'entry.ts')
  assert.ok(hole)
  assert.equal(hole.argument.role,'end');assert.equal(hole.whitespace,'  ')
  const at=hole.argument.value.start+1
  const proposal=await preparePrivateDraftReference(plan,before,draft,entry,auth(draft),'entry.ts',at,'origin','3')
  assert.ok(proposal?.pattern.selective)
  assert.equal(proposal.edit.newText,' origin ')
  assert.deepEqual(proposal.write,{file:'entry.ts',range:{start:at,end:at},oldText:'',newText:'origin'})
  const scope:PrivateDraftScope={prior:plan.identity,draft:inspectPatternIdentity(draft,entry),predecessor:1,generation:2,version:2,file:'entry.ts',site:hole.target.id,role:'end',hole:{start:at-1,end:at+1},holeText:'  ',removed:'anchor'}
  for(const mode of ['valid','wrongSelection','wrongScope','wrongWrite','forged','revoked','wrongCandidate'] as const){
    const result:{attempt:boolean;replay:boolean;duplicateClaim:boolean;retired:boolean;duplicate:boolean;counts:(number|undefined)[]}=await page.evaluate(args=>window.patternTest.selectiveDraftProbe(args.pattern,args.after,args.wasm,args.scope,args.edit,args.write,args.mode),
      {pattern,after:proposal.pattern,wasm:wasmBase64,scope,edit:proposal.edit,write:proposal.write,mode})
    assert.equal(result.attempt,mode==='valid',mode)
    assert.equal(result.replay,mode==='forged'||mode==='wrongScope',mode) // a failed non-owner claim never consumes the real one
    assert.equal(result.duplicateClaim,false)
    assert.equal(result.retired,true);assert.equal(result.duplicate,false);assert.deepEqual(result.counts,[6,5])
  }
  const unrelated={...draft,files:[draft.files[0]!,{...draft.files[1]!,text:draft.files[1]!.text+'\n'}]}
  assert.equal(inspectPrivateReferenceDraftRemoval(plan,before,unrelated,entry,auth(unrelated),'entry.ts'),undefined)
  assert.equal(await preparePrivateDraftReference(plan,before,draft,entry,auth(draft),'entry.ts',at-2,'origin','3'),undefined)
  const extraSource={...draft,files:[{...draft.files[0]!,text:draft.files[0]!.text+'\n'},draft.files[1]!]}
  assert.equal(inspectPrivateReferenceDraftRemoval(plan,before,extraSource,entry,auth(extraSource),'entry.ts'),undefined)
  const repeatedText=text.replace('export const view=canvas({draw:()=>Draw({})})','const Scene=definePart({draw:()=>({drawing:{first:Draw({}),second:Draw({})}})})\nexport const view=canvas({draw:()=>Scene({})})')
  const repeated={...before,files:[{path:'entry.ts',text:repeatedText},before.files[1]!]}
  const repeatedDraft={...repeated,revision:'2',files:[{path:'entry.ts',text:repeatedText.replace('segment(tip,anchor)','segment(tip,)')},before.files[1]!]}
  const repeatedPattern=await preparePattern(repeated,entry,auth(repeated),{canvasPreview:true,selective:true,selectiveObserveSource:true})
  assert.ok(repeatedPattern.selective?.sourceObservationSites)
  assert.equal(inspectPrivateReferenceDraftRemoval(repeatedPattern.selective,repeated,repeatedDraft,entry,auth(repeatedDraft),'entry.ts'),undefined)
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(repeated))
  const repeatedResult=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:repeatedPattern,wasm:wasmBase64})
  assert.equal(repeatedResult.status,'success')
  if(repeatedResult.status==='success'){
    const repeatedSite=repeatedPattern.selective.sourceObservationSites.calls.find(call=>call.call.start===text.indexOf('segment(tip,anchor)'))
    assert.ok(repeatedSite)
    assert.equal(repeatedResult.demand?.inputs.filter(use=>use.target.site===repeatedSite.id&&use.role==='end').length,2)
  }
}))

test('ordinary nested literal can copy exact source reference without listing the geometry twice',()=>withSourceWorker(async page=>{
 const text=`import {canvas,definePart,point,segment,group} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
 const a=point(0,0),b=point(5,0),c=point(0,5)
 const cutting={outline:{top:segment(a,b),left:segment(a,c)},notches:{guide:point(2,1)}}
 const selectedGroup=group([{inside:cutting}])
 const consumer=segment(c,a)
 return {cutting,consumer}
})
export const view=canvas({draw:()=>Drawing({})})`
 const snapshot:PatternSnapshot={projectId:'direct-nested-reference',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
 const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
 await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
 const result=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
 if(result.status!=='success')assert.fail(JSON.stringify(result))
 const selected=result.sourceOutputs!.find(o=>o.path.join('.')==='cutting.outline.top.end')!
 assert.ok(selected)
 const consumer=pattern.sourceSites!.calls.filter(c=>c.operation==='segment').at(-1)!
 const end=consumer.arguments.find(a=>a.role==='end')!.value
 const choices=referenceCopyCandidates(pattern.sourceSites!,snapshot,entry,auth(snapshot),'entry.ts',end,selected,result.sourceUses!)
 assert.equal(choices.choices.find(c=>c.expression==='cutting.outline.top.end')?.requiresProposal,false,'missing stable nested direct reference')
 const generic=referenceCopyExpressions(pattern.sourceSites!,snapshot,entry,auth(snapshot),'entry.ts',consumer.call.start,selected,result.sourceUses!)
 assert.ok(generic.some(c=>c.expression==='cutting.outline.top.end'))
 const edit=planSourceEdit(pattern.sourceSites!,snapshot,entry,auth(snapshot),consumer.id,'end','cutting.outline.top.end')!
 assert.ok(edit)
 const proposed={...snapshot,revision:'2',files:[{path:'entry.ts',text:text.slice(0,edit.range.start)+edit.newText+text.slice(edit.range.end)}]}
 const next=await preparePattern(proposed,entry,auth(proposed),{canvasPreview:true})
 await page.evaluate(a=>window.patternTest.reset(a,5000),auth(proposed))
 const evaluated=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:next,wasm:wasmBase64})
 if(evaluated.status!=='success')assert.fail(JSON.stringify(evaluated))
 assert.equal(verifyReferenceProposal(pattern.sourceSites!,next.sourceSites!,edit,consumer,'end',selected,result.sourceUses!,evaluated.sourceOutputs!,evaluated.sourceUses!),true)
 for(const extra of [
   'cutting.outline.top=segment(a,c)',
   'const alias=cutting.outline;alias.top=segment(a,c)',
   'function mutate(x:typeof cutting){x.outline.top=segment(a,c)};mutate(cutting)',
   'const alias=cutting.outline;alias.top=segment(a,c);alias.top=segment(a,b)',
   'for(cutting.outline.top of [segment(a,c)]){}',
   'for([cutting.outline.top] of [[segment(a,c)]]){}',
   ';({line:cutting.outline.top}={line:segment(a,c)})',
   ';[cutting.outline.top]=[segment(a,c)]',
 ]){
   const changed={...snapshot,revision:extra,files:[{path:'entry.ts',text:text.replace('return {cutting,consumer}',extra+'\n return {cutting,consumer}')}]}
   const changedPattern=await preparePattern(changed,entry,auth(changed),{canvasPreview:true})
   await page.evaluate(a=>window.patternTest.reset(a,5000),auth(changed))
   const changedResult=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:changedPattern,wasm:wasmBase64})
   if(changedResult.status!=='success')assert.fail(JSON.stringify(changedResult))
   const value=changedResult.sourceOutputs!.find(o=>o.path.join('.')==='cutting.outline.top.end')!
   assert.ok(value)
   const binding=changedPattern.sourceSites!.bindings?.find(b=>changed.files[0]!.text.slice(b.name.start,b.name.end)==='cutting')
   assert.equal(binding?.recordLiteral,undefined)
   assert.ok(!(value.bindings??[]).some(b=>b.binding===binding?.id))
 }
 // Capturing the final record alone cannot prove the current binding at
 // a previous consumer: the original leaf can be restored after that call.
 for(const assignment of ['cutting.outline.top','[cutting.outline.top]']){
   const values=assignment.startsWith('[')?'[[other]]':'[other]'
   const restores=assignment.startsWith('[')?'[[original]]':'[original]'
   const restoredText=text.replace('const consumer=segment(c,a)',`const original=cutting.outline.top,other=segment(a,c)
 for(${assignment} of ${values}){}
 const consumer=segment(c,a)
 for(${assignment} of ${restores}){}`)
   const changed={...snapshot,revision:assignment,files:[{path:'entry.ts',text:restoredText}]}
   const changedPattern=await preparePattern(changed,entry,auth(changed),{canvasPreview:true})
   await page.evaluate(a=>window.patternTest.reset(a,5000),auth(changed))
   const changedResult=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:changedPattern,wasm:wasmBase64})
   if(changedResult.status!=='success')assert.fail(JSON.stringify(changedResult))
   const value=changedResult.sourceOutputs!.find(o=>o.path.join('.')==='cutting.outline.top.end')!
   assert.ok(value)
   const binding=changedPattern.sourceSites!.bindings?.find(b=>restoredText.slice(b.name.start,b.name.end)==='cutting')
   assert.equal(binding?.recordLiteral,undefined)
   const call=changedPattern.sourceSites!.calls.find(c=>c.operation==='segment'&&restoredText.slice(c.call.start,c.call.end)==='segment(c,a)')!
   assert.ok(!referenceCopyExpressions(changedPattern.sourceSites!,changed,entry,auth(changed),'entry.ts',call.call.start,value,changedResult.sourceUses!).some(c=>c.expression==='cutting.outline.top.end'))
 }
}))


test('imported explicit Part permits exact nested public copy, not internal private names or coincident sibling',()=>withSourceWorker(async page=>{
 const piece=`import {definePart,point,segment} from '@nuinuicad/sdk'
export const Piece=definePart({draw:()=>{
 const cutting={outline:{top:segment(point(0,0),point(5,0))}}
 const hidden=point(9,9)
 return {drawing:{cutting,hidden},refs:{cutting}}
}})`
 const text=`import {canvas,definePart,point,segment} from '@nuinuicad/sdk'
import {Piece} from './piece.ts'
const Drawing=definePart(()=>{
 const front=Piece({}),other=Piece({}),a=point(0,5)
 const consumer=segment(a,a)
 return {front,other,consumer}
})
export const view=canvas({draw:()=>Drawing({})})`
 const snapshot:PatternSnapshot={projectId:'public-nested-reference',revision:'1',dependencies:[],files:[{path:'entry.ts',text},{path:'piece.ts',text:piece}]}
 const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
 await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
 const result=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
 if(result.status!=='success')assert.fail(JSON.stringify(result))
 const front=result.sourceOutputs!.find(o=>o.path.join('.')==='front.cutting.outline.top.end')!
 const other=result.sourceOutputs!.find(o=>o.path.join('.')==='other.cutting.outline.top.end')!
 const hidden=result.sourceOutputs!.find(o=>o.path.join('.')==='front.hidden')!
 assert.ok(front&&other&&hidden)
 assert.notEqual(front.instance,other.instance)
 const consumer=pattern.sourceSites!.calls.find(c=>c.file==='entry.ts'&&c.operation==='segment')!
 const offset=consumer.call.start
 const copy=(selected:SourceOutput)=>referenceCopyExpressions(pattern.sourceSites!,snapshot,entry,auth(snapshot),'entry.ts',offset,selected,result.sourceUses!).map(c=>c.expression)
 assert.deepEqual(copy(front),['front.cutting.outline.top.end'])
 assert.deepEqual(copy(other),['other.cutting.outline.top.end'])
 assert.deepEqual(copy(hidden),[])
 const actual=await page.evaluate(()=>window.patternTest.occurrence(['front','cutting','outline','top']))
 assert.equal(actual?.site.file,'piece.ts')
 assert.equal(actual?.site.operation,'segment')
}))

test('selective ordinary arc centers use their actual producer through the private Chromium transport',()=>withSourceWorker(async page=>{
  const {fixture,modules}=await import('./demand-fixture.ts')
  const files={...modules,'Hand.ts':`
import {arc,through,reverse} from '@nuinuicad/sdk'
const Hand=definePart({draw:()=>{
 const a=point(0,0),b=point(0,0)
 const first=arc(a,3),second=arc(b,5)
 const back=reverse(first)
 const third=through(point(1,0),point(0,1),point(-1,0))
 return {drawing:{first,second,back,third}}
}})
export const view=canvas({draw:()=>Hand({})})`}
  const selective=await fixture('Hand.ts',true,files),ordinary=await fixture('Hand.ts',false,files)
  await page.evaluate(a=>window.patternTest.reset(a,5000),{...selective.selective!.identity,trusted:true})
  const result=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:selective,wasm:wasmBase64})
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  assert.ok(result.demand)
  assert.equal(result.sourceOutputs,undefined)
  const outputs=result.demand.outputs
  const first=outputs.find(o=>o.path.join('.')==='first.center')!,second=outputs.find(o=>o.path.join('.')==='second.center')!,back=outputs.find(o=>o.path.join('.')==='back.center')!
  assert.notEqual(first.site,second.site)
  assert.equal(first.site,back.site)
  assert.equal(await page.evaluate(()=>window.patternTest.occurrence(['first','center'])),undefined)
  const eager=await page.evaluate(({pattern,wasm})=>window.patternTest.fresh(pattern,wasm,{}),{pattern:ordinary,wasm:wasmBase64})
  if(eager.status!=='success')assert.fail(JSON.stringify(eager))
  assert.deepEqual(result.value,eager.value)
  assert.deepEqual(result.canvasGeometry,eager.canvasGeometry)
}))

test('selective multi-result arc center receipts travel on the private Chromium Worker channel without author edit authority',()=>withSourceWorker(async page=>{
  const {fixture,modules}=await import('./demand-fixture.ts')
  const files={...modules,'Hand.ts':`
import {corner,split,onLine} from '@nuinuicad/sdk'
const Hand=definePart({draw:()=>{
  const base=segment(point(0,0),point(20,0))
  const side=segment(point(20,-4),point(20,20))
  const round=corner(base,'end',side,'start',3)
  const halves=split(round.arc,onLine(round.arc,1))
  const radius=segment(halves.near.center,halves.far.end)
  const unused=split(base,point(5,0))
  return {drawing:{half:halves.near,other:halves.far,again:halves.near.center,original:round.arc.center,radius}}
}})
export const view=canvas({draw:()=>Hand({})})`}
  const selective=await fixture('Hand.ts',true,files),ordinary=await fixture('Hand.ts',false,files)
  const authority={...selective.selective!.identity,trusted:true}
  await page.evaluate(a=>window.patternTest.reset(a,5000),authority)
  const result=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:selective,wasm:wasmBase64})
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  assert.ok(result.demand)
  assert.equal(result.sourceOutputs,undefined)
  assert.equal(result.sourceUses,undefined)
  assert.equal(await page.evaluate(()=>window.patternTest.occurrence(['half','center'])),undefined)
  const {counts,outputs,work,inputs}=result.demand
  assert.equal(counts.constructions,10)
  assert.equal(counts.disposals,1)
  const arcs=work.find(row=>row.members?.length===8)!
  const near=arcs.members![6]!,far=arcs.members![7]!
  assert.notEqual(near.splitId,far.splitId)
  assert.equal(outputs.find(o=>o.path.join('.')==='half.center')?.splitId,near.splitId)
  assert.equal(outputs.find(o=>o.path.join('.')==='other.center')?.splitId,far.splitId)
  assert.equal(outputs.find(o=>o.path.join('.')==='again')?.splitId,near.splitId)
  assert.equal(inputs.find(use=>use.input?.projection==='center')?.input?.splitId,near.splitId)
  const eager=await page.evaluate(({pattern,wasm})=>window.patternTest.fresh(pattern,wasm,{}),{pattern:ordinary,wasm:wasmBase64})
  if(eager.status!=='success')assert.fail(JSON.stringify(eager))
  assert.deepEqual(result.value,eager.value)
  // The two generated centers have no ordinary pair receipt. Keep all
  // ordinary projection IDs byte-identical and remove only the new receipt.
  const added=new Set([near.splitId,far.splitId])
  const comparable=result.canvasGeometry!.map(item=>{
    if(!('pairOccurrence'in item))return item
    const {pairOccurrence,...rest}=item
    const [id]=JSON.parse(pairOccurrence as string)
    return added.has(id)?rest:item
  })
  assert.deepEqual(comparable,eager.canvasGeometry)
}))

test('reference Pick transport retains the exact selected construction census for mouse and keyboard',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,segment,split,reverse} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
 const source=segment(point(0,0),point(12,0))
 const cut=point(5,0)
 const pieces=split(source,cut)
 const other=split(source,cut)
 const flipped=reverse(pieces.far)
 return {pieces,other,flipped,cut}
})
export const view=canvas({draw:()=>Drawing({})})`
  const snap:PatternSnapshot={projectId:'pick-census',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const run=async(snapshot:PatternSnapshot)=>{
    const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
    const result=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
    if(result.status!=='success')assert.fail(JSON.stringify(result))
    assert.ok(pattern.sourceSites&&result.sourceOutputs&&result.sourceUses)
    return {sites:pattern.sourceSites,outputs:result.sourceOutputs,uses:result.sourceUses}
  }
  const {referencePickUseRoster}=await import('../src/reference-pick.ts')
  const {sites,outputs,uses}=await run(snap)
  const target=sites.calls.find(c=>c.operation==='reverse')!
  const near=outputs.find(o=>o.path.join('.')==='pieces.near')!,far=outputs.find(o=>o.path.join('.')==='pieces.far')!,other=outputs.find(o=>o.path.join('.')==='other.near')!
  const expression=(output:SourceOutput,ledger:typeof uses)=>referencePickExpressions(sites,snap,entry,auth(snap),target.id,'path',output,ledger).map(c=>c.expression)
  const former=uses.filter(u=>u.target.site===target.id)
  assert.deepEqual(expression(near,former),[])
  const mouse=referencePickUseRoster(sites,uses,target.id,'path',[near])
  assert.deepEqual(mouse,uses.filter(u=>u.target.site===target.id||u.target.site===near.site))
  assert.deepEqual(expression(near,mouse),['pieces.near'])
  assert.deepEqual(expression(far,mouse),['pieces.far'])
  assert.deepEqual(expression(other,mouse),[])
  for(const proof of mouse.filter(u=>u.target.site===near.site))assert.deepEqual(expression(near,mouse.filter(u=>u!==proof)),[])
  const forged={...near,bindings:near.bindings!.map(b=>({...b,members:['far']}))}
  assert.deepEqual(expression(forged,mouse),[])
  const keyboard=referencePickUseRoster(sites,uses,target.id,'path',[near,far,other])
  assert.deepEqual(keyboard,uses.filter(u=>[target.id,near.site,other.site].includes(u.target.site)))
  const roster=referencePickExpressionRoster(sites,snap,entry,auth(snap),target.id,'path',[near,far,other],keyboard)
  assert.deepEqual(roster.map(row=>row.choices.map(c=>c.expression)),[['pieces.near'],['pieces.far'],['other.near']])
  const edit=planSourceEdit(sites,snap,entry,auth(snap),target.id,'path','pieces.near')!
  const revised={...snap,revision:'2',files:[{path:'entry.ts',text:text.slice(0,edit.range.start)+edit.newText+text.slice(edit.range.end)}]}
  const next=await run(revised)
  assert.equal(verifyReferenceProposal(sites,next.sites,edit,target,'path',near,mouse,next.outputs,next.uses),true)
  assert.equal(verifyReferenceProposal(sites,next.sites,edit,target,'path',other,keyboard,next.outputs,next.uses),false)
}))

test('selective single-shape transformations preserve actual centers and geometry in Chromium without Source authority',()=>withSourceWorker(async page=>{
  const {fixture,modules}=await import('./demand-fixture.ts')
  const files={...modules,'Hand.ts':`
import {arc,transform,mirrorMove,split,onLine} from '@nuinuicad/sdk'
const Hand=definePart({draw:()=>{
 const base=point(0,0),dest=point(12,0)
 const ring=arc(base,4)
 const moved=transform(ring,{from:base,to:dest,angle:25})
 const reflected=mirrorMove(moved,base,point(0,10))
 const centerLine=segment(moved.center,reflected.center)
 const path=segment(base,dest)
 const pieces=split(path,onLine(path,.5))
 const half=transform(pieces.near,{from:base,to:dest})
 const unused=transform(point(99,99),{from:base})
 return {drawing:{moved,reflected,centerLine,half}}
}})
export const view=canvas({draw:()=>Hand({})})`}
  const selective=await fixture('Hand.ts',true,files),ordinary=await fixture('Hand.ts',false,files)
  await page.evaluate(a=>window.patternTest.reset(a,5000),{...selective.selective!.identity,trusted:true})
  const result=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:selective,wasm:wasmBase64})
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  assert.ok(result.demand)
  assert.equal(result.sourceOutputs,undefined)
  assert.equal(result.sourceUses,undefined)
  assert.equal(await page.evaluate(()=>window.patternTest.occurrence(['moved','center'])),undefined)
  const {work,outputs,inputs}=result.demand
  const transformation=work.filter(row=>['transform','mirrorMove'].includes(selective.selective!.calls.find(c=>c.id===row.site)!.operation))
  assert.equal(transformation.length,3)
  const first=outputs.find(o=>o.path.join('.')==='moved.center')!,second=outputs.find(o=>o.path.join('.')==='reflected.center')!
  assert.equal(first.site,transformation[0]!.site)
  assert.equal(second.site,transformation[1]!.site)
  assert.notEqual(first.site,second.site)
  const centers=inputs.filter(use=>use.input?.projection==='center')
  assert.deepEqual(centers.map(use=>use.input?.site),[first.site,second.site])
  const eager=await page.evaluate(({pattern,wasm})=>window.patternTest.fresh(pattern,wasm,{}),{pattern:ordinary,wasm:wasmBase64})
  if(eager.status!=='success')assert.fail(JSON.stringify(eager))
  assert.deepEqual(result.value,eager.value)
  assert.deepEqual(result.canvasGeometry,eager.canvasGeometry)
}))

test('actual named presentation capture distinguishes aliases of the same returned Part and its private record',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,segment,style,type Style} from '@nuinuicad/sdk'
const red:Style={color:'#ff0000',widthPx:0},blue:Style={color:'#0000ff'}
const Child=definePart({draw:()=>{
 const edge=segment(point(0,0),point(10,0))
 const cutting={top:edge,bottom:segment(point(0,5),point(10,5))}
 style(cutting,red)
 return {drawing:{cutting,plain:edge},refs:{edge}}
}})
const Root=definePart(()=>{
 const child=Child({})
 return {plain:child,painted:style(child,blue)}
})
export const view=canvas({draw:()=>Root({})})`
  const snap:PatternSnapshot={projectId:'style-identity',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const pattern=await preparePattern(snap,entry,auth(snap),{canvasPreview:true})
  assert.deepEqual(pattern.sourceSites!.calls.filter(c=>c.operation==='style').map(c=>c.presentation?.path),[['cutting'],['painted']])
  const actual=await page.evaluate(({pattern,wasm})=>window.patternTest.parts(pattern,wasm),{pattern,wasm:wasmBase64})
  assert.equal(actual.result.status,'success',JSON.stringify(actual.result))
  if(actual.result.status!=='success')assert.fail(JSON.stringify(actual.result))
  assert.ok(actual.tree&&actual.tree.styles,JSON.stringify(actual))
  const {tree}=actual
  assert.deepEqual(tree.styles!.map(row=>[row.ownerPath,row.path,row.members.map(i=>tree.bodies[i]!.path),row.properties.color]).sort((a,b)=>JSON.stringify(a[1]).localeCompare(JSON.stringify(b[1]))),[
    [[],['painted'],[['painted','cutting','top'],['painted','cutting','bottom'],['painted','plain']],'#0000ff'],
    [['plain'],['plain','cutting'],[['plain','cutting','top'],['plain','cutting','bottom']],'#ff0000'],
    [['painted'],['painted','cutting'],[['painted','cutting','top'],['painted','cutting','bottom']],'#ff0000']
  ].sort((a,b)=>JSON.stringify(a[1]).localeCompare(JSON.stringify(b[1]))))
  const {acceptReturnedParts}=await import('../src/returned-parts.ts')
  assert.ok(actual.receipt&&actual.publication)
  const accept=(raw:unknown)=>acceptReturnedParts(raw,actual.publication!,pattern.sourceSites!,actual.result.status==='success'?actual.result.value:{},actual.result.status==='success'?actual.result.canvasGeometry!:[])
  const wire=actual.receipt as {style:{rows:{ownerPath:string[];path:string[];properties:Record<string,string|number>}[];census:unknown[]}}
  assert.deepEqual(accept(wire),tree)
  for(const mutate of [
    (r:typeof wire)=>{r.style.rows.pop()},
    (r:typeof wire)=>{r.style.rows[0]!.path=['different',...r.style.rows[0]!.path]},
    (r:typeof wire)=>{r.style.rows[0]!.ownerPath=['different',...r.style.rows[0]!.ownerPath]},
    (r:typeof wire)=>{r.style.rows[0]!.properties.color='#111111'},
    (r:typeof wire)=>{r.style.census.pop()}
  ]){const bad=structuredClone(wire);mutate(bad);assert.notDeepEqual(bad,wire);assert.equal(accept(bad),undefined,String(mutate))}
  const outputs=actual.result.sourceOutputs!
  const origin=outputs.find(o=>o.path.join('.')==='plain.cutting.top')!
  assert.ok(origin)
  for(const path of ['plain.plain','painted.cutting.top','painted.plain']){
    const alias=outputs.find(o=>o.path.join('.')===path)!
    assert.equal(alias.site,origin.site);assert.equal(alias.instance,origin.instance)
  }

}))

test('actual transparent inline and Group styles preserve source identity and reject ambiguous standalone applications',()=>withSourceWorker(async page=>{
  const source=`import {canvas,definePart,point,segment,group,style} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
 const edge=segment(point(0,0),point(10,0))
 const other=segment(point(0,10),point(10,10))
 const crossing=group([other])
 style(crossing,{color:'accent'})
 return {plain:edge,painted:style(edge,{color:'#123456'}),other,crossing}
})
export const view=canvas({draw:()=>Drawing({})})`
  const snap:PatternSnapshot={projectId:'style-group',revision:'1',dependencies:[],files:[{path:'entry.ts',text:source}]}
  const prepare=(s:PatternSnapshot)=>preparePattern(s,entry,auth(s),{canvasPreview:true})
  const pattern=await prepare(snap)
  const actual=await page.evaluate(({pattern,wasm})=>window.patternTest.parts(pattern,wasm),{pattern,wasm:wasmBase64})
  if(actual.result.status!=='success')assert.fail(JSON.stringify(actual.result))
  assert.ok(actual.tree?.styles)
  const {tree}=actual
  assert.deepEqual(tree.styles!.map(row=>[row.path,row.members.map(i=>tree.bodies[i]!.path)]),[[['painted'],[['painted']]],[['crossing'],[['other']]]])
  const plain=actual.result.sourceOutputs!.find(o=>o.path.join('.')==='plain')!,painted=actual.result.sourceOutputs!.find(o=>o.path.join('.')==='painted')!
  assert.equal(plain.site,painted.site);assert.equal(plain.instance,painted.instance)
  const ordinary={...snap,revision:'2',files:[{path:'entry.ts',text:source.replace("style(crossing,{color:'accent'})",'').replace("style(edge,{color:'#123456'})",'edge')}]}
  const freshPattern=await prepare(ordinary)
  const fresh=await page.evaluate(({pattern,wasm})=>window.patternTest.parts(pattern,wasm),{pattern:freshPattern,wasm:wasmBase64})
  if(fresh.result.status!=='success')assert.fail(JSON.stringify(fresh.result))
  assert.deepEqual(actual.result.canvasGeometry,fresh.result.canvasGeometry)
  const bad={...snap,revision:'3',files:[{path:'entry.ts',text:source.replace("style(crossing,{color:'accent'})","style(edge,{color:'accent'})").replace("style(edge,{color:'#123456'})",'edge')}]}
  const badPattern=await prepare(bad)
  const rejected=await page.evaluate(({pattern,wasm})=>window.patternTest.parts(pattern,wasm),{pattern:badPattern,wasm:wasmBase64})
  assert.equal(rejected.result.status,'error')
  if(rejected.result.status==='error')assert.match(rejected.result.diagnostic,/Style requires a certified drawing occurrence/)
}))

test('mandatory Style census rejects complete omission and coordinated transfer to a different same-file Part',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,segment,style} from '@nuinuicad/sdk'
const A=definePart(()=>({edge:style(segment(point(0,0),point(10,0)),{color:'#cc3311'})}))
const B=definePart(()=>({edge:segment(point(0,0),point(10,0))}))
const Root=definePart(()=>({a:A({}),b:B({})}))
export const view=canvas({draw:()=>Root({})})`
  const snap:PatternSnapshot={projectId:'style-mandatory',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const pattern=await preparePattern(snap,entry,auth(snap),{canvasPreview:true})
  const actual=await page.evaluate(({pattern,wasm})=>window.patternTest.parts(pattern,wasm),{pattern,wasm:wasmBase64})
  if(actual.result.status!=='success')assert.fail(JSON.stringify(actual.result))
  assert.ok(actual.tree?.styles&&actual.receipt&&actual.publication)
  assert.deepEqual(actual.tree.styles.map(row=>row.path),[['a','edge']])
  const {acceptReturnedParts}=await import('../src/returned-parts.ts')
  const accept=(raw:unknown)=>acceptReturnedParts(raw,actual.publication!,pattern.sourceSites!,actual.result.status==='success'?actual.result.value:{},actual.result.status==='success'?actual.result.canvasGeometry!:[])
  type StyleRow={owner:SourceOutput['frames'][number];ownerPath?:string[];path?:string[]}
  const raw=actual.receipt as {style?:{rows:StyleRow[];census:StyleRow[]}}
  assert.deepEqual(accept(raw),actual.tree)
  const omitted=structuredClone(raw);delete omitted.style
  assert.equal(accept(omitted),undefined)
  assert.equal(accept({...raw,style:{rows:[],census:[]}}),undefined)
  const moved=structuredClone(raw),other=actual.tree.parts.find(part=>part.path.join('.')==='b')!.frames.at(-1)!
  moved.style!.census[0]!.owner=other
  moved.style!.rows[0] = {...moved.style!.rows[0]!,owner:other,ownerPath:['b'],path:['b','edge']}
  assert.equal(accept(moved),undefined)
}))

test('named record Style coexists with a Group wrapper but never partially styles a mixed crossing record',()=>withSourceWorker(async page=>{
  const prefix=`import {canvas,definePart,point,segment,group,style} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
 const edge=segment(point(0,0),point(10,0)),other=segment(point(0,10),point(10,10))\n`
  const suffix=`\n})\nexport const view=canvas({draw:()=>Drawing({})})`
  const run=async(text:string,revision:string)=>{
    const snap:PatternSnapshot={projectId:'style-record-safety',revision,dependencies:[],files:[{path:'entry.ts',text:prefix+text+suffix}]}
    const pattern=await preparePattern(snap,entry,auth(snap),{canvasPreview:true})
    return page.evaluate(({pattern,wasm})=>window.patternTest.parts(pattern,wasm),{pattern,wasm:wasmBase64})
  }
  const actual=await run(`const cutting={edge};style(cutting,{color:'accent'});const selected=group([cutting]);return {cutting,selected}`,'1')
  if(actual.result.status!=='success')assert.fail(JSON.stringify(actual.result))
  assert.ok(actual.tree?.styles&&actual.tree.groups)
  assert.deepEqual(actual.tree.styles.map(row=>row.members),[[0]])
  assert.deepEqual(actual.tree.groups.members,[[0]])
  const mixed=await run(`const set={edge,cross:group([other])};style(set,{color:'accent'});return {set,other}`,'2')
  assert.equal(mixed.result.status,'error')
  const mutated=await run(`const box={edge};const styled=style(box,{color:'accent'});box.edge=other;return {styled}`,'3')
  assert.equal(mutated.result.status,'error')
  if(mutated.result.status==='error')assert.match(mutated.result.diagnostic,/Style requires a certified drawing occurrence/)
}))

test('selective Style supplies checked private presentation without ordinary Source authority',()=>withSourceWorker(async page=>{
  const {fixture,modules}=await import('./demand-fixture.ts')
  const files={...modules,'Hand.ts':`
import {style,distance} from '@nuinuicad/sdk'
const Piece=definePart({draw:({origin}:{origin:Point})=>{
 const tip=offset(origin,5,3)
 const edge=segment(origin,tip)
 const cutting={edge}
 style(cutting,{widthPx:distance(origin,tip)})
 return {drawing:{cutting,helper:style(edge,{color:'#123456'})},refs:{tip}}
}})
const Root=definePart({draw:()=>{
 const base=point(0,0)
 const cold=Piece({origin:base}),visible=Piece({origin:offset(base,10,0)})
 const link=segment(base,cold.tip)
 return {drawing:{visible,link}}
}})
export const view=canvas({draw:()=>Root({})})`}
  const selective=await fixture('Hand.ts',true,files),ordinary=await fixture('Hand.ts',false,files)
  await page.evaluate(a=>window.patternTest.reset(a,5000),{...selective.selective!.identity,trusted:true})
  const result=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:selective,wasm:wasmBase64})
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  assert.ok(result.demand?.presentation)
  assert.equal(result.sourceOutputs,undefined)
  assert.equal(result.sourceUses,undefined)
  assert.equal(await page.evaluate(()=>window.patternTest.occurrence(['visible','cutting','edge'])),undefined)
  const {acceptReturnedParts}=await import('../src/returned-parts.ts')
  const checked=acceptReturnedParts(result.demand.presentation.returned,result.demand.id,selective.selective!.presentationSites!,result.value,result.canvasGeometry!)
  assert.deepEqual(checked?.styles?.map(s=>s.path.join('.')),['visible.cutting','visible.helper'])
  assert.equal(result.demand.work.filter(w=>selective.selective!.calls.find(c=>c.id===w.site)?.operation==='distance').length,1)
  const eager=await page.evaluate(({pattern,wasm})=>window.patternTest.parts(pattern,wasm),{pattern:ordinary,wasm:wasmBase64})
  if(eager.result.status!=='success')assert.fail(JSON.stringify(eager.result))
  assert.deepEqual(result.value,eager.result.value)
  assert.deepEqual(result.canvasGeometry,eager.result.canvasGeometry)
  assert.deepEqual(checked?.styles,eager.tree?.styles)
  const styleProjection=await page.evaluate(()=>window.patternTest.selectivePresentation())
  assert.ok(styleProjection)
  assert.equal(await page.evaluate(()=>window.patternTest.membership()),undefined)
  const {drawingStyleProjection}=await import('../src/returned-parts.ts')
  assert.deepEqual(styleProjection,drawingStyleProjection(eager.tree!))
  await page.evaluate(a=>window.patternTest.notifyAuthority({...a,trusted:false}),{...selective.selective!.identity,trusted:true})
  assert.equal(await page.evaluate(()=>window.patternTest.selectivePresentation()),undefined)
}))

test('literal-only Style revision reuses verified geometry with zero native execution, never stale Source authority',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,segment,style,type Style} from '@nuinuicad/sdk'
const paint:Style={color:'#ff0000',widthPx:1,visible:false}
const Hand=definePart({draw:()=>{
 const a=point(0,0),b=point(7,0)
 const cutting={edge:segment(a,b)}
 style(cutting,paint)
 return {drawing:{cutting,guide:style(a,{color:'accent'})}}
}})
export const view=canvas({draw:()=>Hand({})})`
  const snap:PatternSnapshot={projectId:'style-revision',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const prepare=(s:PatternSnapshot)=>preparePattern(s,entry,auth(s),{canvasPreview:true,selective:true})
  const initial=await prepare(snap)
  assert.ok(initial.selective?.styleRevision)
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snap))
  const first=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:initial,wasm:wasmBase64})
  if(first.status!=='success')assert.fail(JSON.stringify(first))
  assert.equal(first.demand?.counts.constructions,3)
  assert.equal(first.presentationReuse,undefined)
  const nextText=text.replace('widthPx:1','widthPx:25').replace('visible:false','visible:true').replace("'accent'","'#123456'")
  const revised={...snap,revision:'2',files:[{path:'entry.ts',text:nextText}]}
  const current=await prepare(revised)
  assert.equal(current.selective!.styleRevision!.geometryKey,initial.selective!.styleRevision!.geometryKey)
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),auth(revised))
  assert.equal(await page.evaluate(()=>window.patternTest.stats().latest),undefined)
  const reused=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:current,wasm:wasmBase64})
  if(reused.status!=='success')assert.fail(JSON.stringify(reused))
  assert.equal(reused.presentationReuse?.nativeDispatches,0)
  assert.equal(reused.presentationReuse?.geometrySource.revision,'1')
  assert.equal(reused.presentationReuse?.identity.revision,'2')
  assert.equal(reused.demand,undefined)
  assert.equal(reused.sourceOutputs,undefined)
  assert.equal(reused.sourceUses,undefined)
  assert.equal(await page.evaluate(()=>window.patternTest.membership()),undefined)
  assert.equal(await page.evaluate(()=>window.patternTest.occurrence(['cutting','edge'])),undefined)
  const actual=await page.evaluate(()=>({projection:window.patternTest.selectivePresentation(),traffic:window.patternTest.stats().traffic}))
  assert.equal(actual.traffic.length,1,'no second Worker created')
  assert.deepEqual(actual.projection?.styles.map(s=>s.properties),[{color:'#ff0000',widthPx:25,visible:true},{color:'#123456'}])
  assert.deepEqual(reused.value,first.value)
  assert.deepEqual(reused.canvasGeometry,first.canvasGeometry)
  const ordinary=await preparePattern(revised,entry,auth(revised),{canvasPreview:true})
  const oracle=await page.evaluate(({pattern,wasm})=>window.patternTest.parts(pattern,wasm),{pattern:ordinary,wasm:wasmBase64})
  if(oracle.result.status!=='success')assert.fail(JSON.stringify(oracle.result))
  const {drawingStyleProjection}=await import('../src/returned-parts.ts')
  assert.deepEqual(actual.projection,drawingStyleProjection(oracle.tree!))
  assert.deepEqual(reused.canvasGeometry,oracle.result.canvasGeometry)
  const geom={...revised,revision:'3',files:[{path:'entry.ts',text:nextText.replace('point(7,0)','point(8,0)')}]}
  const changed=await prepare(geom)
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),auth(geom))
  const fresh=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:changed,wasm:wasmBase64})
  if(fresh.status!=='success')assert.fail(JSON.stringify(fresh))
  assert.equal(fresh.presentationReuse,undefined)
  assert.equal(fresh.demand?.counts.constructions,3)
  assert.notDeepEqual(fresh.canvasGeometry,reused.canvasGeometry)
  const fourth={...geom,revision:'4',files:[{path:'entry.ts',text:geom.files[0]!.text.replace('widthPx:25','widthPx:3')}]}
  const afterRevoke=await prepare(fourth)
  await page.evaluate(a=>window.patternTest.notifyAuthority({...a,trusted:false}),auth(geom))
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),auth(fourth))
  const revoked=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:afterRevoke,wasm:wasmBase64})
  if(revoked.status!=='success')assert.fail(JSON.stringify(revoked))
  assert.equal(revoked.presentationReuse,undefined)
  assert.equal(revoked.demand?.counts.constructions,3)
  // Corrupt only compiled artifact text: seal no longer matches, so a
  // same-geometry revision cannot bypass actual isolated evaluation.
  const fifth={...fourth,revision:'5',files:[{path:'entry.ts',text:fourth.files[0]!.text.replace('widthPx:3','widthPx:4')}]}
  const tampered=await prepare(fifth)
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),auth(fifth))
  const rerun=await page.evaluate(({pattern,wasm})=>window.patternTest.run({...pattern,bundle:pattern.bundle+'\n// different compiler artifact'},wasm,{}),{pattern:tampered,wasm:wasmBase64})
  if(rerun.status!=='success')assert.fail(JSON.stringify(rerun))
  assert.equal(rerun.presentationReuse,undefined)
  assert.equal(rerun.demand?.counts.constructions,3)
}))

test('literal Style revision remaps paired-path carriers and nested Part frames exactly to fresh Worker',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,segment,split,style} from '@nuinuicad/sdk'
const paint={widthPx:1}
const Piece=definePart({draw:()=>{
 const a=point(0,0),b=point(10,0),path=segment(a,b),halves=split(path,point(4,0))
 const cutting={near:halves.near,far:halves.far}
 style(cutting,paint)
 return {drawing:{cutting}}
}})
const Root=definePart({draw:()=>({drawing:{first:Piece({}),second:Piece({})}})})
export const view=canvas({draw:()=>Root({})})`
  const snapshot:PatternSnapshot={projectId:'style-pair-revision',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const prepare=(s:PatternSnapshot)=>preparePattern(s,entry,auth(s),{canvasPreview:true,selective:true})
  const first=await prepare(snapshot)
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const original=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:first,wasm:wasmBase64})
  if(original.status!=='success')assert.fail(JSON.stringify(original))
  assert.ok(original.canvasGeometry?.some(item=>'pairOccurrence'in item))
  const second={...snapshot,revision:'2',files:[{path:'entry.ts',text:text.replace('widthPx:1','widthPx:10000')}]}
  const next=await prepare(second)
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),auth(second))
  const reused=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:next,wasm:wasmBase64})
  if(reused.status!=='success')assert.fail(JSON.stringify(reused))
  assert.equal(reused.presentationReuse?.nativeDispatches,0)
  assert.notDeepEqual(reused.canvasGeometry,original.canvasGeometry,'source IDs changed even though physical geometry did not')
  const actual=await page.evaluate(({pattern,wasm})=>window.patternTest.fresh(pattern,wasm,{}),{pattern:next,wasm:wasmBase64})
  if(actual.status!=='success')assert.fail(JSON.stringify(actual))
  assert.deepEqual(reused.value,actual.value)
  assert.deepEqual(reused.canvasGeometry,actual.canvasGeometry)
  assert.equal((await page.evaluate(()=>window.patternTest.stats())).traffic.length,1)
  const third={...second,revision:'3',files:[{path:'entry.ts',text:second.files[0]!.text.replace('widthPx:10000','widthPx:2')}]}
  const nextAgain=await prepare(third)
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),auth(third))
  const again=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:nextAgain,wasm:wasmBase64})
  const oracle=await page.evaluate(({pattern,wasm})=>window.patternTest.fresh(pattern,wasm,{}),{pattern:nextAgain,wasm:wasmBase64})
  if(again.status!=='success'||oracle.status!=='success')assert.fail(JSON.stringify({again,oracle}))
  assert.equal(again.presentationReuse?.geometrySource.revision,'1')
  assert.equal(again.presentationReuse?.nativeDispatches,0)
  assert.deepEqual(again.canvasGeometry,oracle.canvasGeometry)
}))


const computedRevealFixture=`import {canvas,definePart,point,offset,segment,arc,bezier,polyline,join,offsetLine} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
 const a=point(0,0),shown=point(15,25)
 const hidden=offset(a,15,25)
 const hiddenLine=segment(a,hidden)
 const hiddenArc=arc(a,10,{startAngle:0,endAngle:90,direction:'counterclockwise'})
 const hiddenCurve=bezier(a,hidden,{startAngle:0,startLength:5,endAngle:90,endLength:7})
 const hiddenPolyline=polyline([a,point(8,11),hidden])
 const hiddenJoined=join([segment(a,point(8,11)),segment(point(8,11),hidden)])
 const hiddenOffset=offsetLine([segment(a,point(10,0))],3)
 const alias=hidden,aliasCurve=hiddenCurve
 return {a,shown}
})
export const view=canvas({draw:()=>Drawing({})})`

test('real private Worker computed Reveal keeps unreturned geometry separate from ordinary Source authority',()=>withSourceWorker(async page=>{
  const text=computedRevealFixture
  const snapshot:PatternSnapshot={projectId:'computed-reveal',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const result=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  assert.deepEqual(result.canvasGeometry?.map(g=>g.path),[['a'],['shown']])
  assert.deepEqual(result.sourceOutputs?.map(g=>g.path),[['a'],['shown']])
  const reveals=await page.evaluate(()=>window.patternTest.computedReveals())
  assert.ok(reveals,JSON.stringify({sites:pattern.sourceSites?.bindings,inspections:result.sourceInspections}))
  assert.deepEqual(reveals.map(r=>[r.name,r.geometry.kind]),[['hidden','point'],['hiddenLine','segment'],['hiddenArc','arc'],['hiddenCurve','bezier'],['hiddenPolyline','polyline'],['hiddenJoined','joinedPath'],['hiddenOffset','offsetLine'],['alias','point'],['aliasCurve','bezier']])
  assert.deepEqual(reveals[0]!.geometry,{path:[],kind:'point',point:{x:15,y:25}})
  const nameOffset=text.indexOf('hidden=offset')
  const {computedRevealAt}=await import('../src/computed-reveal.ts')
  assert.equal(computedRevealAt(pattern.sourceSites!,reveals,'entry.ts',nameOffset)?.name,'hidden')
  assert.equal(computedRevealAt(pattern.sourceSites!,reveals,'entry.ts',text.indexOf('shown=point')),undefined)
  assert.equal(await page.evaluate(()=>window.patternTest.occurrence(['hidden'])),undefined)
  // Actual result geometry is identical to an independent preview explicitly
  // returning the same authored values. Only membership has changed.
  const all={...snapshot,revision:'2',files:[{path:'entry.ts',text:text.replace('return {a,shown}','return {a,shown,hidden,hiddenLine,hiddenArc,hiddenCurve,hiddenPolyline,hiddenJoined,hiddenOffset,alias,aliasCurve}')}]}
  const full=await preparePattern(all,entry,auth(all),{canvasPreview:true})
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),auth(all))
  assert.equal(await page.evaluate(()=>window.patternTest.computedReveals()),undefined)
  const displayed=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:full,wasm:wasmBase64})
  if(displayed.status!=='success')assert.fail(JSON.stringify(displayed))
  for(const row of reveals)assert.deepEqual({...displayed.canvasGeometry!.find(g=>g.path.join('.')===row.name)!,path:[]},row.geometry)
  assert.equal(await page.evaluate(()=>window.patternTest.computedReveals()),undefined)
  // Repeated instances of one declaration cannot be silently reduced to one.
  const repeatedText=text.replace('export const view=canvas({draw:()=>Drawing({})})','const Root=definePart(()=>({left:Drawing({}),right:Drawing({})})); export const view=canvas({draw:()=>Root({})})')
  const repeated={...snapshot,revision:'3',files:[{path:'entry.ts',text:repeatedText}]}
  const repeat=await preparePattern(repeated,entry,auth(repeated),{canvasPreview:true})
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),auth(repeated))
  const repeats=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:repeat,wasm:wasmBase64})
  assert.equal(repeats.status,'success',JSON.stringify(repeats))
  assert.equal(await page.evaluate(()=>window.patternTest.computedReveals()),undefined)
}))


async function probeSourceNativeDispatches(pattern:PreparedPattern,capture=true){
    let bundle=pattern.bundle.replace('const output = wasm.nui_geometry_run()', 'dispatches++; $&')
    assert.ok(bundle.includes('dispatches++; const output'))
    if(!capture){
      const marker='function computedBindingReveals(source, emitted, capture, stringify) {'
      assert.ok(bundle.includes(marker))
      bundle=bundle.replace(marker,marker+' return;')
    }
    const worker=new Worker(`
      const {parentPort}=require('node:worker_threads');let dispatches=0;
      globalThis.self={origin:'null',addEventListener(_,start){
        parentPort.once('message',data=>start({data,ports:[{
          close(){},postMessage(reply){parentPort.postMessage({...reply,dispatches})}
        }]}))
      }};
      ${bundle}`,{eval:true,execArgv:[]})
    const timer=setTimeout(()=>void worker.terminate(),10000)
    try{
      return await new Promise<import('../src/contracts.ts').WorkerReply&{dispatches:number;computedBindings?:import('@nuinuicad/sdk/development').ComputedBindingReveal[]} >((resolve,reject)=>{
        worker.once('error',reject).once('message',resolve).once('exit',()=>reject(Error('Worker exited')))
        worker.postMessage({wasm:Uint8Array.from(wasm),exportName:'view',requestId:1,publication:'computed-test',maxResultChars:2000000})
      })
    }finally{clearTimeout(timer);await worker.terminate()}
  }

test('calculation-only Reveal captures actual hidden SDK values with no extra native dispatch and rejects malformed rows',async()=>{
  const snapshot:PatternSnapshot={projectId:'computed-reveal-native-probe',revision:'1',dependencies:[],files:[{path:'entry.ts',text:computedRevealFixture}]}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})

  const actual=await probeSourceNativeDispatches(pattern,true),baseline=await probeSourceNativeDispatches(pattern,false)
  assert.equal(actual.status,'success',JSON.stringify(actual));assert.equal(baseline.status,'success')
  if(actual.status!=='success'||baseline.status!=='success')assert.fail('native probe failed')
  assert.ok(actual.dispatches>0)
  assert.equal(actual.dispatches,baseline.dispatches)
  assert.deepEqual(actual.canvasGeometry,baseline.canvasGeometry)
  assert.deepEqual(actual.sourceOutputs,baseline.sourceOutputs)
  assert.equal(baseline.computedBindings,undefined)
  const raw=actual.computedBindings!
  assert.equal(raw.length,9)
  const {acceptComputedReveals}=await import('../src/computed-reveal.ts')
  const accept=(rows:unknown,inspections=actual.sourceInspections,outputs=actual.sourceOutputs)=>acceptComputedReveals(rows,pattern.sourceSites!,inspections,outputs,actual.bindingInspections)
  assert.equal(accept(raw)?.length,9)
  assert.equal(acceptComputedReveals(raw,pattern.sourceSites!,actual.sourceInspections,actual.sourceOutputs,[]),undefined,'alias receipt must match independent binding inspection')
  for(const bad of [[...raw,raw[0]],raw.map((row,i)=>i?row:{...row,callCount:2}),raw.map((row,i)=>i?row:{...row,bindingCount:2}),raw.map((row,i)=>i?row:{...row,valueJson:'{"x":123,"y":456}'})])assert.equal(accept(bad),undefined)
  const arc=raw.find(r=>r.geometry.kind==='arc')!,curve=raw.find(r=>r.geometry.kind==='bezier')!
  assert.ok(arc.geometry.kind==='arc'&&curve.geometry.kind==='bezier')
  const center={x:100,y:100}
  const {validCanvasGeometry}=await import('../src/canvas-geometry.ts')
  const forgedArc={...arc,geometry:{...arc.geometry,center},producerGeometry:{...arc.geometry,center},valueJson:JSON.stringify({...JSON.parse(arc.valueJson),center})}
  assert.ok(validCanvasGeometry(JSON.parse(forgedArc.valueJson),[forgedArc.geometry]))
  assert.equal(accept(raw.map(row=>row===arc?forgedArc:row)),undefined,'independent source inspection rejects altered Arc center')
  const forgedCurve={...curve,geometry:{...curve.geometry,segments:curve.geometry.segments.map((s,i)=>i?s:{...s,control1:{x:100,y:100}})}}
  assert.ok(validCanvasGeometry(JSON.parse(curve.valueJson),[forgedCurve.geometry]))
  assert.equal(accept(raw.map(row=>row===curve?forgedCurve:row)),undefined,'independent actual producer geometry rejects altered Bezier control')
  const poly=raw.find(r=>r.geometry.kind==='polyline')!
  assert.ok(poly.geometry.kind==='polyline')
  const forgedPolyline={...poly,geometry:{...poly.geometry,segments:poly.geometry.segments.map((s,i)=>i===0?{...s,end:center}:i===1?{...s,start:center}:s)}}
  assert.ok(validCanvasGeometry(JSON.parse(poly.valueJson),[forgedPolyline.geometry]))
  assert.equal(accept(raw.map(row=>row===poly?forgedPolyline:row)),undefined,'independent actual producer geometry rejects changed interior polyline')

  assert.equal(accept(raw,actual.sourceInspections!.filter(row=>row.target.site!==raw[0]!.origin.site)),undefined)
  assert.equal(accept(raw,actual.sourceInspections,[...actual.sourceOutputs!,{...raw[0]!.origin,path:['forged']}]),undefined)
  const replay=new PatternSession(()=>auth(snapshot),()=>({run:async()=>({...actual,value:JSON.parse((actual as unknown as {json:string}).json)}),dispose(){}}),5000)
  const reply=await replay.run(pattern,Uint8Array.from(wasm),{})
  assert.equal(replay.computedReveals(reply),undefined,'generic transport cannot mint private computed geometry')
})

const layerMembershipFixture=`import {canvas,definePart,point,segment,style,layer,inLayer,defaultLayer} from '@nuinuicad/sdk'
const shared=layer("shared")
const Panel=definePart(({x}:{x:number})=>{
 const cutLayer=layer("cut"),guideLayer=layer("guide")
 const anchor=point(x,0)
 const cutting={top:segment(anchor,point(x+10,0))}
 const guide=segment(anchor,point(x,10))
 const marker=point(x+2,2)
 return {anchor,cutting:inLayer(style(cutting,{color:'#cc3311'}),cutLayer),guide:inLayer(guide,guideLayer),marker:inLayer(marker,shared),layers:{cut:cutLayer,guide:guideLayer}}
})
const Root=definePart(()=>{
 const left=Panel({x:0}),right=Panel({x:30})
 const outer=layer("outer")
 return {left,right:inLayer(right,outer),layers:{outer,base:defaultLayer}}
})
export const view=canvas({draw:()=>Root({})})`

test('actual Worker Layer identities share the emitted Style target and preserve formal selection',()=>withSourceWorker(async page=>{
  const text=layerMembershipFixture
  const snapshot:PatternSnapshot={projectId:'layer-membership',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
  const actual=await page.evaluate(({pattern,wasm})=>window.patternTest.parts(pattern,wasm),{pattern,wasm:wasmBase64})
  const result=actual.result
  if(result.status!=='success')assert.fail(JSON.stringify({result,sites:pattern.sourceSites?.calls.filter(c=>['layer','inLayer','style'].includes(c.operation))}))
  const tree:import('../src/returned-parts.ts').ReturnedParts|undefined=actual.tree
  assert.ok(tree?.layers&&tree.styles,JSON.stringify(tree))
  const cut=tree.layers.definitions.filter(d=>d.name==='cut')
  assert.equal(cut.length,2);assert.notEqual(cut[0]!.id,cut[1]!.id)
  const members=(row:import('../src/returned-parts.ts').ReturnedLayerApplication)=>row.members.map(i=>tree.bodies[i]!.path.join('.'))
  const right=tree.layers.applications.find(a=>a.path.join('.')==='right')!
  assert.equal(tree.layers.definitions.find(d=>d.id===right.layer)?.name,'outer')
  assert.deepEqual(members(right),['right.anchor','right.cutting.top','right.guide','right.marker'])
  for(const side of ['left','right']){
    const assignment:import('../src/returned-parts.ts').ReturnedLayerApplication=tree.layers.applications.find(a=>a.path.join('.')===side+'.cutting')!
    assert.equal(tree.layers.definitions.find(d=>d.id===assignment.layer)?.name,'cut')
    assert.deepEqual(members(assignment),[side+'.cutting.top'])
    const marker:import('../src/returned-parts.ts').ReturnedLayerApplication=tree.layers.applications.find(a=>a.path.join('.')===side+'.marker')!
    assert.equal(tree.layers.definitions.find(d=>d.id===marker.layer)?.name,'shared')
    assert.deepEqual(members(marker),[side+'.marker'])
  }
  assert.ok(tree.layers.published.some(row=>row.path.join('.')==='layers.base'&&row.id==='source-layer:builtin:default'))
  assert.equal(result.canvasGeometry!.some(g=>g.path.includes('layers')),false)
  assert.equal(result.sourceOutputs!.some(g=>g.path.includes('layers')),false)
  const {acceptReturnedParts}=await import('../src/returned-parts.ts')
  const accept=(raw:unknown)=>acceptReturnedParts(raw,actual.publication!,pattern.sourceSites!,result.value,result.canvasGeometry!)
  type LayerWire={layer?:{declarations:{id:string;name:string}[];published:{id:string;path:string[]}[];publishedCensus:{id:string;path:string[]}[];applications:{rows:unknown[];census:unknown[]}}}
  const raw=actual.receipt as LayerWire
  assert.deepEqual(accept(raw),tree)
  const omitted=structuredClone(raw);delete omitted.layer
  assert.equal(accept(omitted),undefined)
  const missing=structuredClone(raw);missing.layer!.declarations.splice(1,1)
  assert.equal(accept(missing),undefined)
  const forged=structuredClone(raw);forged.layer!.declarations[0]!.name='wrong'
  assert.equal(accept(forged),undefined)
  const publication=structuredClone(raw);publication.layer!.published[0]!.id=cut[1]!.id
  assert.equal(accept(publication),undefined)
  assert.equal(accept({...raw,layer:{...raw.layer,applications:{rows:[],census:[]}}}),undefined)
  // Both application ledgers must not be able to substitute a genuine
  // same-named handle defined by another concrete Part.
  const switched=structuredClone(raw)
  for(const row of [...switched.layer!.applications.rows,...switched.layer!.applications.census] as {properties:{layer:string}}[]){
    if(row.properties.layer===cut[0]!.id)row.properties.layer=cut[1]!.id
  }
  assert.equal(accept(switched),undefined)


}))

test('actual Worker Layer applies crossing Group without duplicated geometry and imports only explicit public handle',()=>withSourceWorker(async page=>{
  const piece=`import {definePart,point,segment,group,layer,inLayer} from '@nuinuicad/sdk'
export const Piece=definePart({draw:()=>{
 const cut=layer("cut"),privateLayer=layer("private")
 const outer={top:segment(point(0,0),point(10,0))}
 const notches={mark:segment(point(2,2),point(3,2))}
 const hidden=point(99,99)
 const outline=group([outer,notches,hidden])
 return {drawing:{outer,notches,groups:{outline:inLayer(outline,cut)},privateMark:inLayer(point(4,4),privateLayer)},refs:{layers:{cut}}}
}})
`
  const text=`import {canvas,definePart,point,inLayer} from '@nuinuicad/sdk'
import {Piece} from './piece.ts'
const Root=definePart(()=>{
 const front=Piece({})
 return {front,marker:inLayer(point(20,20),front.layers.cut)}
})
export const view=canvas({draw:()=>Root({})})`
  const snapshot:PatternSnapshot={projectId:'layer-public-group',revision:'1',dependencies:[],files:[{path:'entry.ts',text},{path:'piece.ts',text:piece}]}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
  const actual=await page.evaluate(({pattern,wasm})=>window.patternTest.parts(pattern,wasm),{pattern,wasm:wasmBase64})
  if(actual.result.status!=='success')assert.fail(JSON.stringify(actual.result))
  const tree=actual.tree
  assert.ok(tree?.layers)
  const cut=tree.layers.definitions.find(d=>d.name==='cut')!,privateLayer=tree.layers.definitions.find(d=>d.name==='private')!
  assert.ok(cut&&privateLayer)
  const apps=tree.layers.applications.filter(a=>a.layer===cut.id)
  assert.equal(apps.length,2)
  assert.deepEqual(apps.flatMap(a=>a.members.map(i=>tree.bodies[i]!.path.join('.'))).sort(),['front.notches.mark','front.outer.top','marker'])
  assert.deepEqual(tree.layers.applications.filter(a=>a.layer===privateLayer.id).flatMap(a=>a.members.map(i=>tree.bodies[i]!.path.join('.'))),['front.privateMark'])
  assert.equal(actual.result.canvasGeometry!.some(g=>g.path.join('.').includes('hidden')||g.path.includes('groups')),false)
  const {acceptReturnedParts}=await import('../src/returned-parts.ts')
  const wrongPublic=structuredClone(actual.receipt) as {layer:{applications:{rows:{path:string[];site:string;properties:{layer:string}}[];census:{site:string;properties:{layer:string}}[]}}}
  const markerRow=wrongPublic.layer.applications.rows.find(row=>row.path.join('.')==='marker')!
  markerRow.properties.layer=privateLayer.id
  wrongPublic.layer.applications.census.find(row=>row.site===markerRow.site)!.properties.layer=privateLayer.id
  assert.equal(acceptReturnedParts(wrongPublic,actual.publication!,pattern.sourceSites!,actual.result.value,actual.result.canvasGeometry!),undefined)

  assert.deepEqual(actual.result.canvasGeometry!.filter(g=>g.kind==='segment').map(g=>g.path.join('.')),['front.outer.top','front.notches.mark'])
  const unavailable={...snapshot,revision:'2',files:[{path:'entry.ts',text:text.replace('front.layers.cut','front.layers.privateLayer')},{path:'piece.ts',text:piece}]}
  const bad=await preparePattern(unavailable,entry,auth(unavailable),{canvasPreview:true})
  const denied=await page.evaluate(({pattern,wasm})=>window.patternTest.parts(pattern,wasm),{pattern:bad,wasm:wasmBase64})
  assert.equal(denied.result.status,'error')
}))


test('actual Worker Layer root and builtin publications cannot disappear and direct record copy is retained',()=>withSourceWorker(async page=>{
  for(const [declaration,publication] of [['const outside=layer("outside")','outside'],['const outside=defaultLayer','outside'],['','outside: defaultLayer']]){
    const text=`import {canvas,definePart,point,segment,layer,defaultLayer,inLayer} from '@nuinuicad/sdk'
${declaration}
const Drawing=definePart({draw:()=>{
 const a=point(0,0),b=point(5,0),c=point(0,5)
 const cutting={outline:{top:segment(a,b),left:segment(a,c)}}
 const consumer=segment(c,a)
 return {drawing:{cutting,consumer,${publication}}}
}})
export const view=canvas({draw:()=>Drawing({})})`
    const snapshot:PatternSnapshot={projectId:'layer-root-only',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
    const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
    const actual=await page.evaluate(({pattern,wasm})=>window.patternTest.parts(pattern,wasm),{pattern,wasm:wasmBase64})
    if(actual.result.status!=='success')assert.fail(JSON.stringify(actual.result))
    assert.ok(actual.tree?.layers?.published.some(r=>r.path.join('.')==='outside'))
    const {acceptReturnedParts}=await import('../src/returned-parts.ts')
    const raw=structuredClone(actual.receipt) as {layer?:unknown;census:string}
    delete raw.layer
    raw.census=JSON.stringify(JSON.parse(raw.census).slice(0,3))
    assert.equal(acceptReturnedParts(raw,actual.publication!,pattern.sourceSites!,actual.result.value,actual.result.canvasGeometry!),undefined)
  }
  for(const nested of [false,true]){
    const text=`import {canvas,definePart,point,segment,layer,inLayer} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
 const first=layer("first"),second=layer("second")
 const a=point(0,0),b=point(5,0),c=point(0,5)
 const cutting={outline:{top:segment(a,b),left:segment(a,c)}}
 const consumer=segment(c,a)
 return {cutting:${nested?'inLayer(inLayer(cutting,first),second)':'inLayer(cutting,first)'},consumer}
})
export const view=canvas({draw:()=>Drawing({})})`
    const snapshot:PatternSnapshot={projectId:'layer-direct-record',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
    const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
    const actual=await page.evaluate(({pattern,wasm})=>window.patternTest.parts(pattern,wasm),{pattern,wasm:wasmBase64})
    const result=actual.result
    if(result.status!=='success')assert.fail(JSON.stringify(result))
    assert.equal(actual.tree?.layers?.applications.length,nested?2:1)
    const selected=result.sourceOutputs!.find(o=>o.path.join('.')==='cutting.outline.top.end')!
    assert.ok(selected)
    const consumer=pattern.sourceSites!.calls.filter(c=>c.operation==='segment').at(-1)!
    const end=consumer.arguments.find(a=>a.role==='end')!.value
    assert.equal(referenceCopyCandidates(pattern.sourceSites!,snapshot,entry,auth(snapshot),'entry.ts',end,selected,result.sourceUses!).choices.find(c=>c.expression==='cutting.outline.top.end')?.requiresProposal,false)
    assert.ok(referenceCopyExpressions(pattern.sourceSites!,snapshot,entry,auth(snapshot),'entry.ts',consumer.call.start,selected,result.sourceUses!).some(c=>c.expression==='cutting.outline.top.end'))
  }
}))

test('actual Worker Layer root requirements use executable imports, not type-only modules',()=>withSourceWorker(async page=>{
  const moduleText=`import {layer} from '@nuinuicad/sdk'
export const root=layer("root")
export type Marker=number`
  const unusedText=`import {layer} from '@nuinuicad/sdk'
export const unused=layer("unused")
export type Data=number`
  const text=`import {canvas,definePart,point} from '@nuinuicad/sdk'
import {root} from './root.ts'
import type {Data} from './unused.ts'
const Drawing=definePart(()=>({marker:point(0 as Data,0),root}))
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'layer-imported-root',revision:'1',dependencies:[],files:[{path:'entry.ts',text},{path:'root.ts',text:moduleText},{path:'unused.ts',text:unusedText}]}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
  assert.deepEqual(pattern.sourceSites?.rootLayerSites?.map(site=>site.split(':')[0]),['root.ts'])
  const actual=await page.evaluate(({pattern,wasm})=>window.patternTest.parts(pattern,wasm),{pattern,wasm:wasmBase64})
  if(actual.result.status!=='success')assert.fail(JSON.stringify(actual.result))
  assert.ok(actual.tree?.layers?.published.some(r=>r.path.join('.')==='root'))
  assert.deepEqual(actual.tree?.layers?.definitions.map(d=>d.name),['default','root'])
  const {acceptReturnedParts}=await import('../src/returned-parts.ts')
  const missing=structuredClone(actual.receipt) as {census:string;layer?:unknown}
  delete missing.layer
  missing.census=JSON.stringify(JSON.parse(missing.census).slice(0,3))
  assert.equal(acceptReturnedParts(missing,actual.publication!,pattern.sourceSites!,actual.result.value,actual.result.canvasGeometry!),undefined)
}))

test('Layer declaration, public handles and assignment add no native dispatch or extra Canvas occurrence',async()=>{
  const plain=`import {canvas,definePart,point,segment} from '@nuinuicad/sdk'
const Panel=definePart(({x}:{x:number})=>{
 const anchor=point(x,0)
 const cutting={top:segment(anchor,point(x+10,0))}
 const guide=segment(anchor,point(x,10))
 const marker=point(x+2,2)
 return {anchor,cutting,guide,marker}
})
const Root=definePart(()=>({left:Panel({x:0}),right:Panel({x:30})}))
export const view=canvas({draw:()=>Root({})})`
  const snapshot:PatternSnapshot={projectId:'layer-native-count',revision:'1',dependencies:[],files:[{path:'entry.ts',text:layerMembershipFixture}]}
  const baseline={...snapshot,revision:'2',files:[{path:'entry.ts',text:plain}]}
  const decorated=await probeSourceNativeDispatches(await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true}))
  const bare=await probeSourceNativeDispatches(await preparePattern(baseline,entry,auth(baseline),{canvasPreview:true}))
  assert.equal(decorated.status,'success',JSON.stringify(decorated));assert.equal(bare.status,'success')
  if(decorated.status!=='success'||bare.status!=='success')assert.fail('actual native Worker failure')
  assert.ok(decorated.dispatches>0)
  assert.equal(decorated.dispatches,bare.dispatches)
  assert.deepEqual(decorated.canvasGeometry,bare.canvasGeometry)
})

test('persistent Pick markers start cold, resolve in either order and preserve independent drawing',()=>withSourceWorker(async page=>{
  const initial=`import {canvas,definePart,point,segment,pathDistance,offset,pick} from '@nuinuicad/sdk'
const Piece=definePart(()=>{
  const a=point(0,0), b=point(20,0), c=point(0,20), twin=point(20,0)
  const edge=segment(a,pick.point())
  const guide=segment({start:a,end:pick.point()})
  const length=pathDistance(/* keep */ pick.path(),a,pick.point())
  const marker=offset(a,length,-8)
  return {a,b,c,twin,edge,guide,marker}
})
export const view=canvas({draw:()=>Piece({})})`
  async function evaluate(text:string){
    const snapshot:PatternSnapshot={projectId:'markers',revision:'m',dependencies:[],files:[{path:'entry.ts',text}]}
    const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
    const result=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
    if(result.status!=='success')throw Error(JSON.stringify(result).slice(0,480))
    return {text,snapshot,sites:pattern.sourceSites!,outputs:result.sourceOutputs!,uses:result.sourceUses!,geometry:result.canvasGeometry!}
  }
  async function choose(state:Awaited<ReturnType<typeof evaluate>>,prefix:string,name:string){
    const {text,sites,snapshot,outputs,uses}=state
    const start=text.indexOf(prefix)+prefix.length
    const target=inspectReferencePick(sites,snapshot,entry,auth(snapshot),entry.file,{start,end:start})
    assert.ok(target,prefix)
    const selected=outputs.find(o=>o.path.join('.')===name)!
    const {call,argument}=target
    assert.ok(referencePickExpressions(sites,snapshot,entry,auth(snapshot),call.id,argument.role,selected,uses).some(c=>c.expression===name))
    const edit=planSourceEdit(sites,snapshot,entry,auth(snapshot),call.id,argument.role,name)!
    assert.ok(edit);assert.match(edit.oldText,/^pick\.(path|point)\(\)$/)
    const next=await evaluate(text.slice(0,edit.range.start)+edit.newText+text.slice(edit.range.end))
    const proof=(value:typeof selected)=>verifyReferenceProposal(sites,next.sites,edit,call,argument.role,value,uses,next.outputs,next.uses)
    assert.equal(proof(selected),true)
    assert.equal(proof(outputs.find(o=>o.path.join('.')===(name==='b'?'twin':'b'))!),false)
    const withoutReceipts=next.outputs.map(o=>({...o,bindings:[]}))
    assert.equal(verifyReferenceProposal(sites,next.sites,edit,call,argument.role,selected,uses,withoutReceipts,[]),false)
    return next
  }
  const cold=await evaluate(initial)
  assert.deepEqual(cold.geometry.map(g=>g.path.join('.')),['a','b','c','twin'])
  const guide=await choose(cold,'end:','b')
  assert.ok(guide.geometry.some(g=>g.path.join('.')==='guide'))
  const endpoint=await choose(guide,'pick.path(),a,','b')
  const reopened=await evaluate(endpoint.text.replace('0,20','0,30'))
  assert.ok(reopened.geometry.some(g=>g.path.join('.')==='c'&&g.kind==='point'&&g.point.y===30))
  const done=await choose(reopened,'/* keep */ ','guide')
  assert.ok(done.geometry.some(g=>g.kind==='point'&&g.path.join('.')==='marker'&&g.point.x===20))
  const pathFirst=await choose(guide,'/* keep */ ','guide')
  await choose(pathFirst,'guide,a,','b')
  await assert.rejects(()=>choose(pathFirst,'guide,a,','c'),/path|Path/)
  const dependent=await evaluate(initial.replace('/* keep */ pick.path()','/* keep */ edge'))
  const first=await choose(dependent,'edge,a,','b')
  const resolved=await choose(first,'segment(a,','b')
  assert.ok(resolved.geometry.some(g=>g.path.join('.')==='marker'))

  const mixed=await evaluate(`import {canvas,definePart,point,bezier,between,pick} from '@nuinuicad/sdk'
const Piece=definePart(()=>{
  const a=point(0,0), b=point(20,0), twin=point(20,0)
  const k=point(10,5)
  const curveOpts={startAngle:0,startLength:2,endAngle:0,endLength:2,
    intermediates:[{point:k,angle:0,incoming:1,outgoing:1}]}
  const stationOpts={ratio:.5}
  const curve=bezier(a,pick.point(),curveOpts)
  const station=between(a,pick.point(),stationOpts)
  return {a,b,twin,curve,station}
})
export const view=canvas({draw:()=>Piece({})})`)
  const curved=await choose(mixed,'bezier(a,','b')
  assert.ok(curved.geometry.some(g=>g.path.join('.')==='curve'&&g.kind==='bezier'&&g.segments.length===2))
  const both=await choose(curved,'between(a,','b')
  assert.ok(both.geometry.some(g=>g.kind==='point'&&g.path.join('.')==='station'&&g.point.x===10))
  assert.equal(both.text,mixed.text.replaceAll('pick.point()','b'))

  const shared=`import {canvas,definePart,point,segment,offset,pick} from '@nuinuicad/sdk'
const Child=definePart({draw:()=>{
  const a=point(10,0), b=point(20,0)
  const edge=segment(a,pick.point())
  return {drawing:{a,b,edge},refs:{a}}
}})
const Parent=definePart(()=>{
  const piece=Child({})
  const mark=offset(piece.a,2,3)
  return {piece,mark}
})
export const view=canvas({draw:()=>Parent({})})`
  const child=await evaluate(shared)
  assert.ok(child.geometry.some(g=>g.kind==='point'&&g.path.join('.')==='mark'&&g.point.x===12))
  assert.ok(!child.geometry.some(g=>g.path.includes('edge')))
  await assert.rejects(()=>evaluate(shared.replace('refs:{a}', 'refs:{a,edge}')),/Pick marker/)
  // Reject before the Worker can publish a transient fallback as pickable.
  for(const record of [
    '{a,b,edge,guide,get flag(){return this.edge?.end ?? fallback}}',
    '{a,b,...prior,edge,guide}',
  ]){
    await assert.rejects(()=>evaluate(initial.replace('return {a,b,c,twin,edge,guide,marker}',
      'const fallback=point(999,3),prior={edge:segment(a,fallback)}; return '+record)),/Pick marker/)
  }
  await assert.rejects(()=>evaluate(shared.replace('refs:{a}', 'get refs(){return {a:this.drawing.edge?.end ?? a}}')),/Pick marker/)
  await assert.rejects(()=>evaluate(shared.replace('drawing:{a,b,edge}', 'drawing:{a,b,nested:{...{edge:segment(a,b)},edge}}')),/Pick marker/)
}))

test('actual Worker Layer membership and independent geometry remain current while saved Pick markers suspend a construction',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,segment,layer,inLayer,pick} from '@nuinuicad/sdk'
const Piece=definePart(()=>{
  const cutLayer=layer("cut")
  const a=point(0,0), b=point(12,0)
  const guide=segment(a,b)
  const pending=segment(a,pick.point())
  return {a,b,guide:inLayer(guide,cutLayer),pending,layers:{cut:cutLayer}}
})
export const view=canvas({draw:()=>Piece({})})`
  async function evaluate(source:string){
    const snapshot:PatternSnapshot={projectId:'layer-marker',revision:'1',dependencies:[],files:[{path:'entry.ts',text:source}]}
    const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
    const actual=await page.evaluate(({pattern,wasm})=>window.patternTest.parts(pattern,wasm),{pattern,wasm:wasmBase64})
    assert.equal(actual.result.status,'success',JSON.stringify(actual.result).slice(0,700))
    assert.ok(actual.tree?.layers)
    if(actual.result.status!=='success')throw Error('Layer marker Worker failed')
    return {tree:actual.tree,result:actual.result}
  }
  const held=await evaluate(text)
  assert.equal(held.result.canvasGeometry?.some(g=>g.path[0]==='pending'),false)
  assert.ok(held.tree.layers!.applications.some(a=>a.path.join('.')==='guide'))
  const shown=await evaluate(text.replace('pick.point()','b'))
  assert.ok(shown.result.canvasGeometry?.some(g=>g.path[0]==='pending'))
  assert.ok(shown.tree.layers!.applications.some(a=>a.path.join('.')==='guide'))
  for(const state of [held,shown]){
    const currentCut=state.tree.layers!.definitions.find(d=>d.name==='cut')
    const currentApplication=state.tree.layers!.applications.find(a=>a.path.join('.')==='guide')
    assert.ok(currentCut&&currentApplication)
    assert.equal(currentApplication.layer,currentCut.id)
    assert.deepEqual(currentApplication.members.map(member=>state.tree.bodies[member]!.path.join('.')),['guide'])
    assert.ok(state.tree.layers!.published.some(p=>p.path.join('.')==='layers.cut'&&p.id===currentCut.id))
  }
}))

test('omitted Layer receipt cannot admit an unproved derived Part with a builtin Layer application',async()=>{
  const text=`import {canvas,definePart,point,transform,inLayer,defaultLayer} from '@nuinuicad/sdk'
const Leaf=definePart(()=>({dot:inLayer(point(1,2),defaultLayer)}))
const Root=definePart(()=>{const child=Leaf({});const moved=transform(child,{from:point(0,0),to:point(2,3)});return {moved}})
export const view=canvas({draw:()=>Root({})})`
  const snapshot:PatternSnapshot={projectId:'omitted-derived-layer',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true}),sites=pattern.sourceSites!
  const {acceptReturnedParts}=await import('../src/returned-parts.ts')
  const partCalls=sites.calls.filter(c=>c.operation==='part')
  const leaf=partCalls.find(c=>text.slice(c.call.start,c.call.end).startsWith('Leaf'))!
  const root=partCalls.find(c=>text.slice(c.call.start,c.call.end).startsWith('Root'))!
  const transform=sites.calls.find(c=>c.operation==='transform')!
  assert.ok(sites.calls.some(c=>c.operation==='inLayer'&&c.presentation?.path.join('.')==='dot'))
  const frame=(prefix:string,site:string,definition:number)=>{
    const component=definition+':'+site
    return {instance:prefix+'/'+component.length+':'+component+'#0',site,definition,ordinal:0}
  }
  const r=frame('entry',root.id,1),l=frame(r.instance,leaf.id,2)
  const derived={frames:[r,l],derived:[[transform.id,0,0,r]]}
  const rows=[[[],-1,0,[r]],[['moved'],0,1,derived],[['moved','dot'],1,2,'point']]
  const raw={rows,census:JSON.stringify(['probe',rows.slice(0,2).map(([path,,obj,evidence])=>[path,obj,evidence]),[[['moved','dot'],2,'point']]])}
  assert.equal(acceptReturnedParts(raw,'probe',sites,{moved:{dot:{x:3,y:5}}},[{path:['moved','dot'],kind:'point',point:{x:3,y:5}}]),undefined)
})

test('selective local Layer exposes only current read-only membership from actual Chromium Worker',()=>withSourceWorker(async page=>{
  const {fixture,modules}=await import('./demand-fixture.ts')
  const files={...modules,'Hand.ts':`
import {layer,inLayer,style,defaultLayer} from '@nuinuicad/sdk'
const Piece=definePart({draw:({base}:{base:Point})=>{
 const cut=layer("cut"),unused=layer("unused")
 const tip=offset(base,5,3)
 const edge=segment(base,tip),guide=segment(tip,offset(tip,0,5))
 return {drawing:{edge:inLayer(style(edge,{color:'#123456'}),cut),guide:inLayer(guide,defaultLayer)},refs:{tip}}
}})
const Drawing=definePart({draw:()=>{
 const base=point(0,0)
 const cold=Piece({base}),left=Piece({base:offset(base,10,0)}),right=Piece({base:offset(base,20,0)})
 const outside=layer("outside")
 const link=segment(base,cold.tip)
 return {drawing:{left,right:inLayer(right,outside),link}}
}})
export const view=canvas({draw:()=>Drawing({})})`}
  const selective=await fixture('Hand.ts',true,files),ordinary=await fixture('Hand.ts',false,files)
  assert.ok(selective.selective!.styleRevision?.layerProof,'Layer-bearing certificate seals the exact presentation proof')
  await page.evaluate(a=>window.patternTest.reset(a,5000),{...selective.selective!.identity,trusted:true})
  const result=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:selective,wasm:wasmBase64})
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  assert.equal(result.sourceOutputs,undefined)
  assert.equal(result.sourceUses,undefined)
  assert.equal(await page.evaluate(()=>window.patternTest.membership()),undefined)
  assert.equal(await page.evaluate(()=>window.patternTest.occurrence(['left','edge'])),undefined)
  const layers=await page.evaluate(()=>window.patternTest.selectiveLayerPresentation())
  assert.ok(layers?.layers)
  assert.equal(layers.layers.definitions.filter(d=>d.name==='cut').length,2)
  assert.equal(layers.layers.definitions.filter(d=>d.name==='unused').length,2)
  assert.equal(result.demand?.counts.layerDeclarations,5)
  assert.equal(result.demand?.work.filter(w=>selective.selective!.calls.find(c=>c.id===w.site)?.operation==='segment').length,5)
  const eager=await page.evaluate(({pattern,wasm})=>window.patternTest.parts(pattern,wasm),{pattern:ordinary,wasm:wasmBase64})
  if(eager.result.status!=='success')assert.fail(JSON.stringify(eager.result))
  assert.deepEqual(result.value,eager.result.value)
  assert.deepEqual(result.canvasGeometry,eager.result.canvasGeometry)
  const {drawingLayerProjection}=await import('../src/returned-parts.ts')
  assert.ok(eager.tree?.layers)
  const eagerProjection=drawingLayerProjection(eager.tree)
  assert.deepEqual(layers.bodies,eagerProjection.bodies)
  assert.deepEqual(layers.layers.applications,eager.tree.layers.applications)
  for(const definition of layers.layers.definitions){
    assert.deepEqual(definition,eager.tree.layers.definitions.find(row=>row.id===definition.id))
  }
  // Old metadata cannot be observed again after permission changes; no
  // ordinary source edits or generic transport authority are granted.
  await page.evaluate(a=>window.patternTest.notifyAuthority({...a,trusted:false}),{...selective.selective!.identity,trusted:true})
  assert.equal(await page.evaluate(()=>window.patternTest.selectiveLayerPresentation()),undefined)
}))

test('selective imported root Layer and published drawing handles retain the exact current Chromium membership',()=>withSourceWorker(async page=>{
  const {fixture,modules}=await import('./demand-fixture.ts')
  const files={...modules,
    'Face.ts':`
import {layer} from '@nuinuicad/sdk'
export const shared=layer("shared")
export const empty=layer("importEmpty")
`,
    'Assembly.ts':`
import {layer} from '@nuinuicad/sdk'
export type Marker=number
export const never=layer("typeOnly")
`,
    'Hand.ts':`
import {layer,inLayer,defaultLayer} from '@nuinuicad/sdk'
import {shared} from './Face.ts'
import type {Marker} from './Assembly.ts'
const rootEmpty=layer("rootEmpty")
const baseLayer=defaultLayer
const Piece=definePart({draw:({n}:{n:Marker})=>{
 const cut=layer("cut")
 return {drawing:{edge:inLayer(segment(point(n,0),point(n+4,0)),shared),layers:{cut,default:baseLayer}}}
}})
const Drawing=definePart({draw:()=>({drawing:{piece:Piece({n:3}),layers:{shared,empty:rootEmpty}}})})
export const view=canvas({draw:()=>Drawing({})})`}
  const selected=await fixture('Hand.ts',true,files),ordinary=await fixture('Hand.ts',false,files)
  await page.evaluate(a=>window.patternTest.reset(a,5000),{...selected.selective!.identity,trusted:true})
  const result=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:selected,wasm:wasmBase64})
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  const projection=await page.evaluate(()=>window.patternTest.selectiveLayerPresentation())
  assert.ok(projection?.layers)
  assert.deepEqual(projection.layers.definitions.map(item=>item.name).sort(),['cut','default','importEmpty','rootEmpty','shared'])
  assert.equal(projection.layers.published.length,4)
  assert.equal(result.sourceOutputs,undefined)
  assert.equal(await page.evaluate(()=>window.patternTest.membership()),undefined)
  assert.equal(await page.evaluate(()=>window.patternTest.occurrence(['piece','edge'])),undefined)
  const eager=await page.evaluate(({pattern,wasm})=>window.patternTest.parts(pattern,wasm),{pattern:ordinary,wasm:wasmBase64})
  if(eager.result.status!=='success')assert.fail(JSON.stringify(eager.result))
  assert.deepEqual(result.canvasGeometry,eager.result.canvasGeometry)
  assert.ok(eager.tree?.layers)
  const {drawingLayerProjection}=await import('../src/returned-parts.ts')
  assert.deepEqual(projection,drawingLayerProjection(eager.tree))
  await page.evaluate(a=>window.patternTest.notifyAuthority({...a,trusted:false}),{...selected.selective!.identity,trusted:true})
  assert.equal(await page.evaluate(()=>window.patternTest.selectiveLayerPresentation()),undefined)
}))

test('builtin-only published Layer has exact current read-only Worker projection and a sealed Style certificate when needed',()=>withSourceWorker(async page=>{
  const {fixture,modules}=await import('./demand-fixture.ts')
  for(const drawing of ["a:point(1,2),published:defaultLayer","a:style(point(1,2),{color:'#111111'}),published:defaultLayer"]){
    const files={...modules,'Hand.ts':`
import {defaultLayer,style} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>({drawing:{${drawing}}})})
export const view=canvas({draw:()=>Drawing({})})`}
    const plan=await fixture('Hand.ts',true,files)
    assert.equal(plan.selective?.layerPresentation,true)
    assert.equal(!!plan.selective?.styleRevision?.layerProof,drawing.includes('style('))
    await page.evaluate(a=>window.patternTest.reset(a,5000),{...plan.selective!.identity,trusted:true})
    const result=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:plan,wasm:wasmBase64})
    if(result.status!=='success')assert.fail(JSON.stringify(result))
    const layers=await page.evaluate(()=>window.patternTest.selectiveLayerPresentation())
    assert.deepEqual(layers?.layers?.published,[{id:'source-layer:builtin:default',path:['published']}])
    assert.equal(await page.evaluate(()=>window.patternTest.membership()),undefined)
    assert.equal(result.presentationReuse,undefined)
  }
  const dynamic={...modules,'Hand.ts':`
import {defaultLayer} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>({drawing:{a:point(1,2),published:true?defaultLayer:defaultLayer}})})
export const view=canvas({draw:()=>Drawing({})})`}
  const plan=await fixture('Hand.ts',true,dynamic)
  await page.evaluate(a=>window.patternTest.reset(a,5000),{...plan.selective!.identity,trusted:true})
  const result=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:plan,wasm:wasmBase64})
  assert.equal(result.status,'error')
  assert.equal(await page.evaluate(()=>window.patternTest.selectiveLayerPresentation()),undefined)
}))

test('literal Style revision retains exact current Layer identities and does not recalculate geometry',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,segment,layer,defaultLayer,inLayer,style,transform} from '@nuinuicad/sdk'
const paint={widthPx:1,color:'#110000'}
const rootLayer=layer('outer')
const Piece=definePart({draw:({n}:{n:number})=>{
 const cut=layer('cut')
 const edge=style(segment(point(n,0),point(n+4,0)),paint)
 const guide=segment(point(n,8),point(n+4,8)),moved=transform({guide,alias:guide,points:[point(n,10),point(n+1,10)]},{from:point(n,0),to:point(n,5)})
 return {drawing:{edge:inLayer(edge,rootLayer),local:inLayer(point(n,4),cut),moved:inLayer(style(moved,paint),cut),picked:moved.points[1],layers:{cut,base:defaultLayer}}}
}})
const Drawing=definePart({draw:()=>({drawing:{left:Piece({n:0}),right:Piece({n:10}),rootLayer}})})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'style-layer-revision',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const prepare=(s:PatternSnapshot)=>preparePattern(s,entry,auth(s),{canvasPreview:true,selective:true})
  const first=await prepare(snapshot)
  assert.ok(first.selective?.styleRevision,'Layer-bearing literal Style requires a sealed current Layer proof')
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const initial=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:first,wasm:wasmBase64})
  if(initial.status!=='success')assert.fail(JSON.stringify(initial))
  const before=await page.evaluate(()=>window.patternTest.selectiveLayerPresentation())
  assert.ok(before?.layers)
  assert.equal(before.layers.definitions.filter(row=>row.name==='cut').length,2)
  const changed:PatternSnapshot={...snapshot,revision:'2',files:[{path:'entry.ts',text:text.replace('widthPx:1','widthPx:25').replace('#110000','#123456')} ]}
  const plan=await prepare(changed)
  assert.equal(plan.selective!.styleRevision!.geometryKey,first.selective!.styleRevision!.geometryKey)
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),auth(changed))
  assert.equal(await page.evaluate(()=>window.patternTest.selectiveLayerPresentation()),undefined)
  const result=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:plan,wasm:wasmBase64})
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  assert.equal(result.presentationReuse?.nativeDispatches,0)
  assert.equal(result.sourceOutputs,undefined)
  assert.equal(await page.evaluate(()=>window.patternTest.membership()),undefined)
  assert.equal(await page.evaluate(()=>window.patternTest.occurrence(['left','edge'])),undefined)
  const current=await page.evaluate(()=>({layer:window.patternTest.selectiveLayerPresentation(),style:window.patternTest.selectivePresentation(),traffic:window.patternTest.stats().traffic}))
  assert.equal(current.traffic.length,1)
  assert.notDeepEqual(current.layer?.layers?.definitions,before.layers.definitions,'offset-shifted Layer ids must be current')
  assert.equal(current.layer?.layers?.published.filter(row=>row.id==='source-layer:builtin:default').length,2)
  const ordinary=await preparePattern(changed,entry,auth(changed),{canvasPreview:true})
  const actual=await page.evaluate(({pattern,wasm})=>window.patternTest.parts(pattern,wasm),{pattern:ordinary,wasm:wasmBase64})
  if(actual.result.status!=='success')assert.fail(JSON.stringify(actual.result))
  const {drawingLayerProjection,drawingStyleProjection}=await import('../src/returned-parts.ts')
  assert.deepEqual(current.layer,drawingLayerProjection(actual.tree!))
  assert.deepEqual(current.style,drawingStyleProjection(actual.tree!))
  assert.deepEqual(result.canvasGeometry,actual.result.canvasGeometry)
  // An actual Layer change cannot inherit the prior geometry receipt.
  const layerEdit:PatternSnapshot={...changed,revision:'3',files:[{path:'entry.ts',text:changed.files[0]!.text.replace("layer('outer')","layer('outerChanged')")} ]}
  const changedLayer=await prepare(layerEdit)
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),auth(layerEdit))
  const fresh=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:changedLayer,wasm:wasmBase64})
  if(fresh.status!=='success')assert.fail(JSON.stringify(fresh))
  assert.equal(fresh.presentationReuse,undefined)
  assert.ok(fresh.demand?.counts.constructions)
  const fourth:PatternSnapshot={...layerEdit,revision:'4',files:[{path:'entry.ts',text:layerEdit.files[0]!.text.replace('widthPx:25','widthPx:30')}]}
  const correct=await prepare(fourth),tampered=structuredClone(correct)
  const forged={...tampered,selective:{...tampered.selective!,presentationSites:{...tampered.selective!.presentationSites!,rootLayerSites:[]}}}
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),auth(fourth))
  const rejected=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:forged,wasm:wasmBase64})
  assert.equal(rejected.status,'error','missing source-certified root Layer cannot be admitted by Style cache')
  assert.equal(await page.evaluate(()=>window.patternTest.selectiveLayerPresentation()),undefined)
}))

test('actual selective aggregate Worker retains native members and refuses altered authored roster without Source authority',()=>withSourceWorker(async page=>{
  const {fixture,modules}=await import('./demand-fixture.ts')
  const files={...modules,'Hand.ts':`
import {transform,reverse,arc,split} from '@nuinuicad/sdk'
const Piece=definePart({draw:({n}:{n:number})=>{
 const from=point(0,0),to=point(10,0),a=point(n,2),edge=segment(a,point(n+4,2)),equal=point(n,2)
 const unused=transform([point(n,50),point(n,51)],{from,to})
 const center=point(n,8),round=reverse(arc(center,3))
 const moved=transform({edge,start:edge.start,alias:edge,points:[a,a,equal],round,center:round.center,centerAlias:center},{from,to})
 const fromMember=arc(moved.centerAlias,2)
 const halves=split(edge,point(n+2,2)),fromPair=arc(halves.near.end,1)
 const later=transform({fromMember,memberCenter:fromMember.center,fromPair,pairCenter:fromPair.center},{from,to})
 return {drawing:{moved,reversed:reverse(moved.edge),later,picked:moved.points[2]}}
}})
const Drawing=definePart({draw:()=>({drawing:{first:Piece({n:1}),second:Piece({n:20})}})})
export const view=canvas({draw:()=>Drawing({})})`}
  const selected=await fixture('Hand.ts',true,files),ordinary=await fixture('Hand.ts',false,files)
  const authority={...selected.selective!.identity,trusted:true}
  await page.evaluate(a=>window.patternTest.reset(a,5000),authority)
  const result=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:selected,wasm:wasmBase64})
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  assert.equal(result.demand?.work.filter(row=>row.aggregate).length,4)
  assert.equal(result.demand?.counts.collectionExtra,8)
  assert.equal(result.sourceOutputs,undefined);assert.equal(result.sourceUses,undefined)
  assert.equal(await page.evaluate(()=>window.patternTest.membership()),undefined)
  assert.equal(await page.evaluate(()=>window.patternTest.occurrence(['first','moved','edge'])),undefined)
  const full=await page.evaluate(({pattern,wasm})=>window.patternTest.parts(pattern,wasm),{pattern:ordinary,wasm:wasmBase64})
  if(full.result.status!=='success')assert.fail(JSON.stringify(full.result))
  assert.deepEqual(result.value,full.result.value);assert.deepEqual(result.canvasGeometry,full.result.canvasGeometry)
  const forged={...selected,selective:{...selected.selective!,calls:selected.selective!.calls.map(c=>c.aggregateSource?{...c,aggregateSource:c.aggregateSource.slice(0,1)}:c)}}
  const failed=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:forged,wasm:wasmBase64})
  assert.equal(failed.status,'error')
  assert.equal(await page.evaluate(()=>window.patternTest.occurrence(['first','moved','edge'])),undefined)
}))

test('selective Cartesian motion retains one real Worker but creates independent author module transactions',()=>withSourceWorker(async page=>{
  const baseText=`import {point} from '@nuinuicad/sdk'
export const origin=point(3,4)
export const width=12
`
  const text=`import {canvas,definePart,offset,point,segment} from '@nuinuicad/sdk'
import {origin,width} from './base.ts'
const Draw=definePart({draw:()=>{
  const tip=offset(origin,width,0)
  const unused=point(50,60)
  return {drawing:{tip,edge:segment(origin,tip)}}
}})
export const view=canvas({draw:()=>Draw({})})
`
  const snapshot:PatternSnapshot={projectId:'selective-motion',revision:'1',dependencies:[],files:[{path:'entry.ts',text},{path:'base.ts',text:baseText}]}
  const authority=auth(snapshot)
  const before=await preparePattern(snapshot,entry,authority,{canvasPreview:true,selective:true,selectiveObserveSource:true})
  const site=before.selective!.sourceObservationSites!.calls.find(c=>c.operation==='offset')!
  const request={site:site.id,roles:['dy' as const],path:['tip']}
  const motion=await preparePattern(snapshot,entry,authority,{canvasPreview:true,selective:true,selectiveObserveSource:true,selectiveMotion:request})
  assert.ok(motion.selective?.motion&&!motion.reusable&&!motion.sourceSites)
  await page.evaluate(a=>window.patternTest.reset(a,5000),authority)
  const run=(pattern:PreparedPattern,input:unknown)=>page.evaluate(({pattern,input,wasm})=>window.patternTest.run(pattern,wasm,input),{pattern,input,wasm:wasmBase64})
  const fresh=(pattern:PreparedPattern,input:unknown)=>page.evaluate(({pattern,input,wasm})=>window.patternTest.fresh(pattern,wasm,input),{pattern,input,wasm:wasmBase64})
  const frames=[]
  for(const value of [0,9,0,'-0',-6] as const){
    const actual=await run(motion,{values:[value]})
    if(actual.status!=='success')assert.fail(actual.status==='error'?actual.diagnostic:'unexpected cancellation')
    const independent=await fresh(motion,{values:[value]})
    if(independent.status!=='success')assert.fail(independent.status==='error'?independent.diagnostic:'fresh cancelled')
    assert.deepEqual(actual.canvasGeometry,independent.canvasGeometry)
    assert.deepEqual(actual.canvasGeometry!.find(g=>g.path.join('.')==='tip'),{kind:'point',path:['tip'],point:{x:15,y:4+(value==='-0'?-0:value)}})
    assert.equal(actual.demand?.counts.constructions,3)
    assert.deepEqual(actual.demand?.work,independent.demand?.work)
    const consumed=actual.demand?.sourceObservation?.inspections.find(i=>i.target.site===site.id&&i.role==='dy')?.value
    assert.equal(consumed?.kind,'number')
    if(consumed?.kind==='number')assert.ok(Object.is(consumed.value,value==='-0'?-0:value))
    const stats=await page.evaluate(()=>window.patternTest.stats())
    assert.equal(stats.traffic.length,1)
    assert.equal(stats.frames,1)
    assert.equal(stats.traffic[0]!.requests,frames.length+1)
    assert.equal(stats.traffic[0]!.responses,frames.length+1)
    assert.equal(await page.evaluate(()=>window.patternTest.selectiveNavigation({path:['tip']})),undefined)
    assert.equal(await page.evaluate(()=>window.patternTest.occurrence(['tip'])),undefined)
    frames.push(actual.canvasGeometry)
  }
  assert.deepEqual(frames[0],frames[2])
  assert.equal(new Set(frames.map(row=>JSON.stringify(row))).size,3)
  const burst=await page.evaluate(({pattern,wasm,geometry})=>window.patternTest.selectiveMotionBurst(pattern,wasm,geometry,{dx:12,dy:0},false),{pattern:motion,wasm:wasmBase64,geometry:frames[0]!})
  assert.equal(burst.runs,3)
  assert.deepEqual(burst.traffic,[{requests:3,responses:3}])
  assert.deepEqual((burst.frames as {values:unknown;selectiveNativeCalls:number}[]).map(f=>[f.values,f.selectiveNativeCalls]),[[{dx:12,dy:3},3]])
  assert.deepEqual((burst.final as {values:unknown}).values,{dx:12,dy:3})
  const cancelled=await page.evaluate(({pattern,wasm,geometry})=>window.patternTest.selectiveMotionBurst(pattern,wasm,geometry,{dx:12,dy:0},true),{pattern:motion,wasm:wasmBase64,geometry:frames[0]!})
  assert.equal(cancelled.runs,2)
  assert.deepEqual(cancelled.frames,[])
  assert.equal(cancelled.active,1,'only the unrelated ongoing test session can remain')
  const invalid=await run(motion,{values:[3],extra:true})
  assert.equal(invalid.status,'error')
  assert.equal((await page.evaluate(()=>window.patternTest.stats())).frames,0)
  assert.equal((await run(motion,{values:[0]})).status,'success')
  const falsePath=await preparePattern(snapshot,entry,authority,{canvasPreview:true,selective:true,selectiveObserveSource:true,selectiveMotion:{...request,path:['unused']}})
  assert.equal((await run(falsePath,{values:[4]})).status,'error')
  assert.equal((await page.evaluate(()=>window.patternTest.stats())).frames,0)
  const unused=before.selective!.sourceObservationSites!.calls.find(c=>c.operation==='point'&&c.file==='entry.ts')!
  const unconsumed=await preparePattern(snapshot,entry,authority,{canvasPreview:true,selective:true,selectiveObserveSource:true,selectiveMotion:{site:unused.id,roles:['x'],path:['unused']}})
  assert.equal((await run(unconsumed,{values:[4]})).status,'error')
  assert.equal((await page.evaluate(()=>window.patternTest.stats())).frames,0)
  assert.equal((await run(motion,{values:[0]})).status,'success')
  const killed=await page.evaluate(async({pattern,wasm,authority})=>{
    const pending=window.patternTest.run(pattern,wasm,{values:[8]})
    window.patternTest.notifyAuthority({...authority,trusted:false})
    const result=await pending
    return {result,stats:window.patternTest.stats()}
  },{pattern:motion,wasm:wasmBase64,authority})
  assert.equal(killed.result.status,'cancelled')
  assert.equal(killed.stats.frames,0)
  assert.equal(killed.stats.latest,undefined)
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),authority)
  const recovered=await run(motion,{values:[0]})
  assert.equal(recovered.status,'success')
  if(recovered.status==='success')assert.deepEqual(recovered.canvasGeometry,frames[0])
  assert.equal((await page.evaluate(()=>window.patternTest.stats())).frames,1)
}))


test('selective motion literal compilation refuses expressions or multiple static instances and preserves named signed zero',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point} from '@nuinuicad/sdk'
const Draw=definePart({draw:()=>{
  const mark=point({x:-0,y:1+2})
  return {drawing:{mark}}
}})
export const view=canvas({draw:()=>Draw({})})
`
  const snapshot:PatternSnapshot={projectId:'motion-point',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const authority=auth(snapshot)
  const before=await preparePattern(snapshot,entry,authority,{canvasPreview:true,selective:true,selectiveObserveSource:true})
  const mark=before.selective!.sourceObservationSites!.calls.find(c=>c.operation==='point')!
  const opts={canvasPreview:true,selective:true,selectiveObserveSource:true}
  await assert.rejects(preparePattern(snapshot,entry,authority,{...opts,selectiveMotion:{site:mark.id,roles:['y'],path:['mark']}}),/Unproven selective numeric motion literal/)
  const duplicated={...snapshot,files:[{path:'entry.ts',text:text.replace('export const view=canvas({draw:()=>Draw({})})','const Assembly=definePart({draw:()=>{const left=Draw({});const right=Draw({});return {drawing:{left,right}}}})\nexport const view=canvas({draw:()=>Assembly({})})')}]}
  await assert.rejects(preparePattern(duplicated,entry,auth(duplicated),{...opts,selectiveMotion:{site:mark.id,roles:['x'],path:['left','mark']}}),/Unproven selective motion topology/)
  const pattern=await preparePattern(snapshot,entry,authority,{...opts,selectiveMotion:{site:mark.id,roles:['x'],path:['mark']}})
  assert.equal(pattern.selective!.motion!.operands[0]!.original,'-0')
  await page.evaluate(a=>window.patternTest.reset(a,5000),authority)
  for(const value of ['-0',6,'-0'] as const){
    const result=await page.evaluate(({pattern,wasm,value})=>window.patternTest.run(pattern,wasm,{values:[value]}),{pattern,wasm:wasmBase64,value})
    if(result.status!=='success')assert.fail(result.status==='error'?result.diagnostic:'unexpected cancellation')
    const operand=result.demand?.sourceObservation?.inspections.find(i=>i.target.site===mark.id&&i.role==='x')?.value
    assert.ok(operand?.kind==='number'&&Object.is(operand.value,value==='-0'?-0:value))
    assert.equal(result.demand?.counts.constructions,1)
  }
  assert.deepEqual((await page.evaluate(()=>window.patternTest.stats())).traffic,[{requests:3,responses:3}])
}))

test('private Cartesian compiler only admits canonical wrappers from its exact owned checked plan',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,numeric} from '@nuinuicad/sdk'
const Draw=definePart({draw:()=>{
  const mark=point(numeric(1,{step:1}),2)
  const fixed=point(numeric(3,{min:0}),numeric(4,{max:5}))
  return {drawing:{mark,fixed}}
}})
export const view=canvas({draw:()=>Draw({})})
`
  const snapshot:PatternSnapshot={projectId:'private-wrapped-fixed-axis',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const authority=auth(snapshot),opts={canvasPreview:true,selective:true,selectiveObserveSource:true}
  const before=await preparePattern(snapshot,entry,authority,opts)
  await page.evaluate(a=>window.patternTest.reset(a,5000),authority)
  const rendered=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:before,wasm:wasmBase64})
  if(rendered.status!=='success')assert.fail(JSON.stringify(rendered))
  const plan=before.selective!,outputs=observedSourceOutputs(rendered.demand!)!
  const mark=outputs.find(o=>o.path.join('.')==='mark')!,fixed=outputs.find(o=>o.path.join('.')==='fixed')!
  assert.ok(mark&&fixed)
  assert.deepEqual(selectiveCartesianRoster(plan,snapshot,entry,authority,outputs),[['mark'],['fixed']])
  assert.deepEqual(selectiveCartesianRoster(structuredClone(plan),snapshot,entry,authority,outputs),[['mark']])
  const target=selectiveCartesianTarget(plan,snapshot,entry,authority,mark,'dy')!
  assert.deepEqual(target.request.roles,['y']);assert.deepEqual(target.target.writable,['dy'])
  assert.equal(target.target.dx,undefined)
  assert.ok(selectiveCartesianTarget(plan,snapshot,entry,authority,mark,'dx')?.target.dx?.wrapper)
  assert.equal(selectiveCartesianTarget(structuredClone(plan),snapshot,entry,authority,mark,'dx'),undefined)
  assert.deepEqual(selectiveCartesianTarget(plan,snapshot,entry,authority,fixed)?.request.roles,['x','y'])
  const motion=await prepareSelectiveMotion(plan,snapshot,entry,authority,target.request)
  assert.deepEqual(motion.selective!.motion!.operands.map(o=>o.role),['y'])
  const moved=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{values:[7]}),{pattern:motion,wasm:wasmBase64})
  if(moved.status!=='success')assert.fail(JSON.stringify(moved))
  const p=moved.canvasGeometry?.find(row=>row.path.join('.')==='mark')
  assert.ok(p?.kind==='point');assert.deepEqual(p.point,{x:1,y:7})
}))

test('selective retained motion skips 1024 unrelated native constructions in large Hand witness',()=>withSourceWorker(async page=>{
  const {fixtureHeader,scaleIndependentDemandModules}=await import('./demand-fixture.ts')
  const text=fixtureHeader+scaleIndependentDemandModules(256)['Hand.ts'].replace('return {drawing:{line:segment(start,end)}}','return {drawing:{end,line:segment(start,end)}}')
  const snapshot:PatternSnapshot={projectId:'large-selective-motion',revision:'1',dependencies:[],files:[{path:'Hand.ts',text}]}
  const entry={file:'Hand.ts',exportName:'view'},authority={...inspectPatternIdentity(snapshot,entry),trusted:true}
  const options={canvasPreview:true,selective:true,selectiveObserveSource:true}
  const baseline=await preparePattern(snapshot,entry,authority,options)
  const site=baseline.selective!.sourceObservationSites!.calls.find(c=>c.call.start===text.indexOf('offset(start,4,0)'))!
  assert.equal(site.operation,'offset')
  const motion=await preparePattern(snapshot,entry,authority,{...options,selectiveMotion:{site:site.id,roles:['dy'],path:['end']}})
  const measurements=await page.evaluate(({motion,baseline,wasm,authority})=>window.patternTest.selectiveMotionSamples(motion,baseline,wasm,[0,1,2,3,4,5,6,7,0],authority),{motion,baseline,wasm:wasmBase64,authority})
  assert.equal(measurements.base.status,'success')
  for(let i=0;i<measurements.retained.length;i++){
    const actual=measurements.retained[i]!.result,independent=measurements.fresh[i]!.result
    if(actual.status!=='success')assert.fail(actual.status==='error'?actual.diagnostic:'cancelled')
    if(independent.status!=='success')assert.fail(independent.status==='error'?independent.diagnostic:'fresh cancelled')
    assert.deepEqual(actual.canvasGeometry,independent.canvasGeometry)
    assert.deepEqual(actual.demand?.work,independent.demand?.work)
    assert.equal(actual.demand?.counts.constructions,3)
    assert.deepEqual(actual.demand?.work.map(row=>row.site),[text.indexOf('point(0,0)'),text.indexOf('offset(start,4,0)'),text.indexOf('segment(start,end)')].map(offset=>'Hand.ts:'+offset))
    if(i===0&&measurements.base.status==='success')assert.deepEqual(actual.canvasGeometry,measurements.base.canvasGeometry)
  }
  assert.deepEqual(measurements.stats.traffic,[{requests:9,responses:9}])
  assert.equal(measurements.stats.frames,1)
  // Raw browser-session measurements, not Extension Host input latency.
  console.log('selective motion retained/fresh actual Browser samples ms',JSON.stringify({
    retained:measurements.retained.map(x=>Math.round(x.ms)),fresh:measurements.fresh.map(x=>Math.round(x.ms))
  }))
}))

test('exact selective motion final compiler and private publication preserve source revision and consume candidate once',()=>withSourceWorker(async page=>{
  const baseText="import {point} from '@nuinuicad/sdk'\nexport const origin=point(3,4)"
  const text=`import {canvas,definePart,offset,segment} from '@nuinuicad/sdk'
import {origin} from './base.ts'
const Draw=definePart({draw:()=>{
  const tip=offset(origin,12,0)
  return {drawing:{tip,edge:segment(origin,tip)}}
}})
export const view=canvas({draw:()=>Draw({})})`
  const snapshot:PatternSnapshot={projectId:'final-motion',revision:'1',dependencies:[],files:[{path:'entry.ts',text},{path:'base.ts',text:baseText}]}
  const opts={canvasPreview:true,selective:true,selectiveObserveSource:true}
  const baseline=await preparePattern(snapshot,entry,auth(snapshot),opts)
  const site=baseline.selective!.sourceObservationSites!.calls.find(c=>c.operation==='offset')!
  const motion=()=>preparePattern(snapshot,entry,auth(snapshot),{...opts,selectiveMotion:{site:site.id,roles:['dy'],path:['tip']}})
  const request={site:site.id,roles:['dy' as const],path:['tip']}
  const moving=await prepareSelectiveMotion(baseline.selective!,snapshot,entry,auth(snapshot),request)
  assert.deepEqual(moving,await motion())
  assert.deepEqual(await prepareSelectiveMotion(baseline.selective!,snapshot,entry,auth(snapshot),request),moving)
  assert.deepEqual(await prepareSelectiveMotion(structuredClone(baseline.selective!),snapshot,entry,auth(snapshot),request),moving)
  await assert.rejects(prepareSelectiveMotion(baseline.selective!,snapshot,entry,{...auth(snapshot),trusted:false},request))
  const sourceChanged={...snapshot,revision:'source changed',files:[{path:'entry.ts',text},{path:'base.ts',text:baseText.replace('3,4','8,9')}]}
  assert.deepEqual(await prepareSelectiveMotion(baseline.selective!,sourceChanged,entry,auth(sourceChanged),request),await preparePattern(sourceChanged,entry,auth(sourceChanged),{...opts,selectiveMotion:request}))
  const range=moving.selective!.motion!.operands[0]!.range
  const edit={file:'entry.ts',range,oldText:'0',newText:'-17.5'}
  const edited=text.slice(0,range.start)+edit.newText+text.slice(range.end)
  const proposed={...snapshot,revision:'2',files:[{path:'entry.ts',text:edited},{path:'base.ts',text:baseText}]}
  const final=await prepareSelectiveMotionFinal(moving,proposed,entry,auth(proposed),[edit])
  const fresh=await preparePattern(proposed,entry,auth(proposed),opts)
  assert.deepEqual(final,fresh)
  assert.deepEqual(await prepareSelectiveMotionFinal(moving,proposed,entry,auth(proposed),[edit]),fresh,'consumed receipt must safely compile fresh')
  const changed={...proposed,files:[{path:'entry.ts',text:edited},{path:'base.ts',text:baseText.replace('3,4','8,9')}]}
  assert.deepEqual(await prepareSelectiveMotionFinal(await motion(),changed,entry,auth(changed),[edit]),await preparePattern(changed,entry,auth(changed),opts))
  const broken={...proposed,files:[{path:'entry.ts',text:edited},{path:'base.ts',text:baseText.replace('point(3,4)','"wrong"')}]}
  await assert.rejects(prepareSelectiveMotionFinal(await motion(),broken,entry,auth(broken),[edit]))
  await assert.rejects(prepareSelectiveMotionFinal(await motion(),proposed,entry,{...auth(proposed),trusted:false},[edit]))
  const result=await page.evaluate(({pattern,motion,wasm,authority})=>window.patternTest.selectiveFinalAdoption(pattern,motion,wasm,authority),{pattern:final,motion:moving,wasm:wasmBase64,authority:auth(proposed)})
  assert.deepEqual(result,{status:'success',rejectsTransient:true,rejectsClone:true,rejectsSelf:true,rejectsUntrusted:true,rejectsWrongRevision:true,accepted:true,hasRead:true,consumed:true,revoked:true,rejectsRevokedCandidate:true})
}))

test('selective Cartesian vector authenticates reversed named operands, exact changed subset and signed zero',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,segment} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
  const a=point({y:12, x:-0})
  const other=point({x:-0, y:12})
  return {drawing:{a,other,edge:segment(a,other)}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'selective-vector',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const opts={canvasPreview:true,selective:true,selectiveObserveSource:true}
  const before=await preparePattern(snapshot,entry,auth(snapshot),opts)
  const site=before.selective!.sourceObservationSites!.calls.find(c=>c.operation==='point')!
  const motion=()=>prepareSelectiveMotion(before.selective!,snapshot,entry,auth(snapshot),{site:site.id,roles:['x','y'],path:['a']})
  for(const roles of [['x','x'],['y','x'],['x','dy'],[]] as const)
    await assert.rejects(prepareSelectiveMotion(before.selective!,snapshot,entry,auth(snapshot),{site:site.id,roles,path:['a']}),/Unproven selective numeric motion literal/)
  const prepared=await motion()
  assert.deepEqual(prepared.selective!.motion!.operands.map(o=>[o.role,o.original]),[['x','-0'],['y',12]])
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  for(const values of [[0], [0,1,2], [0,NaN], [0,Infinity], ['invalid',1], [0,1]] as const){
    const result=await page.evaluate(({pattern,wasm,values})=>window.patternTest.run(pattern,wasm,{values}),{pattern:prepared,wasm:wasmBase64,values})
    assert.equal(result.status,values.length===2&&values[0]===0&&values[1]===1?'success':'error')
  }
  for(const [x,y] of [[-7,123.45],[-0,-0],[11,12]] as const){
    const moving=await motion(),operands=[{role:'x' as const,original:-0,value:x},{role:'y' as const,original:12,value:y}]
    const edits=moving.selective!.motion!.operands.flatMap((o,i)=>Object.is(operands[i]!.original,operands[i]!.value)?[]:[{file:'entry.ts',range:o.range,oldText:text.slice(o.range.start,o.range.end),newText:Object.is(operands[i]!.value,-0)?'-0':String(operands[i]!.value)}]).sort((a,b)=>a.range.start-b.range.start)
    const edited=[...edits].reverse().reduce((src,edit)=>src.slice(0,edit.range.start)+edit.newText+src.slice(edit.range.end),text)
    const proposed={...snapshot,revision:'2',files:[{path:'entry.ts',text:edited}]}
    const final=await prepareSelectiveMotionFinal(moving,proposed,entry,auth(proposed),edits)
    assert.deepEqual(final,await preparePattern(proposed,entry,auth(proposed),opts))
    const witness=await page.evaluate(({before,after,motion,wasm,edits,operands})=>window.patternTest.selectiveCartesianTransition(before,after,motion,wasm,edits,operands),{before,after:final,motion:moving,wasm:wasmBase64,edits,operands})
    assert.equal(witness.verified,true);assert.equal(witness.wrongValue,false);assert.equal(witness.missingEdits,false);assert.equal(witness.wrongRoles,false);assert.equal(witness.transientRejected,true)
    assert.deepEqual(witness.last,witness.live);assert.equal(witness.counts,3)
    const got=witness.last!.find(g=>g.path.join('.')==='a')
    assert.ok(got?.kind==='point'&&got.point.x===x&&got.point.y===y)
    const other=witness.last!.find(g=>g.path.join('.')==='other')
    assert.ok(other?.kind==='point'&&other.point.x===0&&other.point.y===12)
  }
}))

test('private selective polyline observation proves ordered repeated vertices, closure and imported public endpoints',()=>withSourceWorker(async page=>{
  const piece=`import {definePart,point,polyline} from '@nuinuicad/sdk'
export const Piece=definePart({draw:()=>{
  const a=point(0,0),b=point(4,0),equal=point(4,0),d=point(4,3)
  const outline=polyline({points:[a,b,b,equal,d],closed:true})
  const hidden=point(99,99)
  return {drawing:{outline},refs:{outline}}
}})`
  const text=`import {canvas,definePart,point,segment,polyline} from '@nuinuicad/sdk'
import {Piece} from './piece.ts'
const Drawing=definePart({draw:()=>{
  const first=Piece({}),second=Piece({}),unused=Piece({})
  const mark=point(2,5)
  const consumer=segment(mark,first.outline.end)
  const secondUse=segment(mark,second.outline.start)
  const open=polyline([mark,point(5,5),point(5,8)])
  return {drawing:{first,second,consumer,secondUse,open,mark}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'private-polyline',revision:'1',dependencies:[],files:[{path:'entry.ts',text},{path:'piece.ts',text:piece}]}
  const opts={canvasPreview:true,selective:true,selectiveObserveSource:true}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),opts)
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const run=(pattern:PreparedPattern)=>page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
  const result=await run(pattern)
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  assert.equal(result.sourceOutputs,undefined);assert.equal(result.demand?.counts.constructions,16)
  const old=result.demand!,sites=pattern.selective!.sourceObservationSites!,outputs=observedSourceOutputs(old)!
  const mark=sites.calls.find(c=>c.operation==='point'&&c.file==='entry.ts')!
  const roster=selectiveCartesianRoster(pattern.selective!,snapshot,entry,auth(snapshot),outputs)
  assert.ok(roster.some(path=>path.join('.')==='mark'))
  assert.ok(!roster.some(path=>path[0]==='first'||path[0]==='second'),'multiple static Part instances and derived endpoints remain non-writable')
  const motion=await prepareSelectiveMotion(pattern.selective!,snapshot,entry,auth(snapshot),{site:mark.id,roles:['x','y'],path:['mark']})
  assert.ok(motion.selective?.motion)
  const first=outputs.find(o=>o.path.join('.')==='first.outline.end')!,second=outputs.find(o=>o.path.join('.')==='second.outline.end')!
  assert.ok(first&&second&&first.instance!==second.instance)
  const expected=result.canvasGeometry!.find(row=>row.path.join('.')==='first.outline')
  assert.ok(expected?.kind==='polyline'&&expected.closed&&expected.segments.length===5)
  assert.equal(expected.segments[1]!.length,0);assert.equal(expected.segments[2]!.length,0)
  const open=result.canvasGeometry!.find(row=>row.path.join('.')==='open')
  assert.ok(open?.kind==='polyline'&&!open.closed&&open.segments.length===2)
  const use=old.inputs.filter(row=>row.target.site===first.site&&row.target.instance===first.instance)
  assert.equal(use.length,5);assert.ok(use[1]!.input&&use[2]!.input&&use[3]!.input)
  assert.equal(use[1]!.input!.site,use[2]!.input!.site);assert.notEqual(use[2]!.input!.site,use[3]!.input!.site)
  const roleRows=old.sourceObservation!.inspections.filter(row=>row.target.site===first.site&&row.target.instance===first.instance)
  assert.deepEqual(roleRows.map(row=>row.role),['points[0]','points[1]','points[2]','points[3]','points[4]','closed','result'])
  assert.ok(validDemand(pattern.selective!,old,old.id,result.canvasGeometry!,result.value))
  const badGeometry=structuredClone(result.canvasGeometry!)
  const firstPath=badGeometry.find(row=>row.path.join('.')==='first.outline')!
  assert.ok(firstPath.kind==='polyline')
  // Same origin/roster, wrong interior vertex. Endpoint equality alone
  // must not authorize this publication.
  const corruptPath={...firstPath,segments:firstPath.segments.map((edge,i)=>i===1?{...edge,end:{x:8,y:8}}:edge)}
  assert.equal(validDemand(pattern.selective!,old,old.id,badGeometry.map(row=>row===firstPath?corruptPath:row),result.value),false)
  assert.equal(validDemand(pattern.selective!,old,old.id,badGeometry.map(row=>row===firstPath?{...firstPath,closed:false}:row),result.value),false)
  const observation=old.sourceObservation!
  const closed=roleRows.find(row=>row.role==='closed')!
  assert.equal(validDemand(pattern.selective!,{...old,sourceObservation:{...observation,inspections:observation.inspections.filter(row=>row!==closed)}},old.id,result.canvasGeometry!,result.value),false)
  const indexed=roleRows.find(row=>row.role==='points[4]')!
  assert.equal(validDemand(pattern.selective!,{...old,sourceObservation:{...observation,inspections:observation.inspections.map(row=>row===indexed?{...row,value:{kind:'point',point:{x:0,y:0}} as const}:row)}},old.id,result.canvasGeometry!,result.value),false)
  const publicEndpoint=(instance:string)=>observation.bindings.find(row=>row.origin.site===first.site&&row.origin.instance===instance&&row.binding.members.join('.')==='outline.end')!
  const publicBinding=publicEndpoint(second.instance),coincident=publicEndpoint(first.instance)
  assert.ok(publicBinding&&coincident)
  assert.equal(validDemand(pattern.selective!,{...old,sourceObservation:{...observation,bindings:observation.bindings.map(row=>row===publicBinding?{...row,origin:coincident.origin}:row)}},old.id,result.canvasGeometry!,result.value),false)
  const call=sites.calls.find(c=>c.id===first.site)!
  const nav=await page.evaluate(()=>window.patternTest.selectiveNavigation({path:['first','outline','end']}))
  assert.deepEqual(nav?.location,{file:'piece.ts',range:call.call})
  const consumer=sites.calls.find(c=>c.operation==='segment'&&c.file==='entry.ts')!
  const choices=referenceCopyExpressions(sites,snapshot,entry,auth(snapshot),'entry.ts',consumer.call.start,second,old.inputs).map(c=>c.expression)
  assert.ok(choices.includes('second.outline.end'));assert.ok(!choices.includes('first.outline.end'))
  const proposal=await prepareReferencePick(sites,snapshot,entry,auth(snapshot),consumer.id,'end','second.outline.end','2',pattern.selective)
  assert.ok(proposal?.pattern.selective)
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),proposal.authority)
  const next=await run(proposal.pattern)
  if(next.status!=='success')assert.fail(JSON.stringify(next))
  assert.ok(verifySelectiveReferenceProposal(pattern.selective!,proposal.pattern.selective!,old,next.demand!,proposal.edit,consumer,'end',second))
  assert.equal(verifySelectiveReferenceProposal(pattern.selective!,proposal.pattern.selective!,old,next.demand!,proposal.edit,consumer,'end',first),false)
  assert.deepEqual(next.canvasGeometry,result.canvasGeometry,'coincident geometry cannot substitute for origin proof')
  const full=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const ordinary=await run(full)
  if(ordinary.status!=='success')assert.fail(JSON.stringify(ordinary))
  assert.deepEqual(result.value,ordinary.value)
  assert.deepEqual(result.canvasGeometry,ordinary.canvasGeometry)
}))

test('private selective Bezier observation proves ordered knots and exact public path and endpoint occurrences',()=>withSourceWorker(async page=>{
  const piece=`import {definePart,point,bezier} from '@nuinuicad/sdk'
export const Piece=definePart({draw:()=>{
  const a=point(0,0),mid=point(10,8),d=point(20,0)
  const unused=point(99,99)
  const curve=bezier(a,d,{startAngle:0,startLength:4,intermediates:[{point:mid,angle:90,incoming:2,outgoing:3}],endAngle:180,endLength:5})
  return {drawing:{curve},refs:{curve}}
}})`
  const text=`import {canvas,definePart,point,segment} from '@nuinuicad/sdk'
import {Piece} from './piece.ts'
const Drawing=definePart({draw:()=>{
  const first=Piece({}),second=Piece({}),unused=Piece({})
  const mark=point(2,5)
  const consumer=segment(mark,first.curve.end)
  const other=segment(mark,second.curve.start)
  return {drawing:{first,second,consumer,other}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'private-bezier',revision:'1',dependencies:[],files:[{path:'entry.ts',text},{path:'piece.ts',text:piece}]}
  const opts={canvasPreview:true,selective:true,selectiveObserveSource:true}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),opts)
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const run=(pattern:PreparedPattern)=>page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
  const result=await run(pattern)
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  assert.equal(result.sourceOutputs,undefined);assert.equal(result.demand?.counts.constructions,11)
  const receipt=result.demand!,sites=pattern.selective!.sourceObservationSites!,outputs=observedSourceOutputs(receipt)!
  const first=outputs.find(o=>o.path.join('.')==='first.curve.end')!,second=outputs.find(o=>o.path.join('.')==='second.curve.end')!
  assert.ok(first&&second&&first.instance!==second.instance)
  const shape=result.canvasGeometry!.find(g=>g.path.join('.')==='first.curve')
  assert.ok(shape?.kind==='bezier'&&shape.segments.length===2)
  const near=(a:{x:number;y:number},b:{x:number;y:number})=>Math.abs(a.x-b.x)<1e-9&&Math.abs(a.y-b.y)<1e-9
  assert.ok(near(shape.segments[0]!.control1,{x:4,y:0}))
  assert.ok(near(shape.segments[0]!.control2,{x:10,y:6}))
  assert.ok(near(shape.segments[1]!.control1,{x:10,y:11}))
  assert.ok(near(shape.segments[1]!.control2,{x:25,y:0}))
  const roles=receipt.sourceObservation!.inspections.filter(row=>row.target.site===first.site&&row.target.instance===first.instance)
  const values=Object.fromEntries(roles.map(row=>[row.role,row.value]))
  assert.deepEqual(values['intermediates[0].incoming'],{kind:'number',value:2})
  assert.deepEqual(values['intermediates[0].outgoing'],{kind:'number',value:3})
  const wrong=roles.find(row=>row.role==='intermediates[0].point')!
  const observation=receipt.sourceObservation!
  assert.equal(validDemand(pattern.selective!,{...receipt,sourceObservation:{...observation,inspections:observation.inspections.map(row=>row===wrong?{...row,value:{kind:'point',point:{x:10,y:7}} as const}:row)}},receipt.id,result.canvasGeometry!,result.value),false)
  assert.equal(validDemand(pattern.selective!,{...receipt,sourceObservation:{...observation,inspections:observation.inspections.filter(row=>row!==roles.find(row=>row.role==='intermediates[0].incoming'))}},receipt.id,result.canvasGeometry!,result.value),false)
  assert.equal(validDemand(pattern.selective!,receipt,receipt.id,result.canvasGeometry!.map(row=>row===shape?{...shape,segments:shape.segments.slice(1)}:row),result.value),false)
  const call=sites.calls.find(c=>c.id===first.site)!
  const nav=await page.evaluate(()=>window.patternTest.selectiveNavigation({path:['first','curve']}))
  assert.deepEqual(nav?.location,{file:'piece.ts',range:call.call})
  const consumer=sites.calls.find(c=>c.operation==='segment'&&c.file==='entry.ts')!
  const choices=referenceCopyExpressions(sites,snapshot,entry,auth(snapshot),'entry.ts',consumer.call.start,second,receipt.inputs).map(c=>c.expression)
  assert.ok(choices.includes('second.curve.end'));assert.ok(!choices.includes('first.curve.end'))
  const proposal=await prepareReferencePick(sites,snapshot,entry,auth(snapshot),consumer.id,'end','second.curve.end','2',pattern.selective)
  assert.ok(proposal?.pattern.selective)
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),proposal.authority)
  const next=await run(proposal.pattern)
  if(next.status!=='success')assert.fail(JSON.stringify(next))
  assert.ok(verifySelectiveReferenceProposal(pattern.selective!,proposal.pattern.selective!,receipt,next.demand!,proposal.edit,consumer,'end',second))
  assert.equal(verifySelectiveReferenceProposal(pattern.selective!,proposal.pattern.selective!,receipt,next.demand!,proposal.edit,consumer,'end',first),false)
  assert.deepEqual(next.canvasGeometry,result.canvasGeometry)
  const full=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const ordinary=await run(full)
  if(ordinary.status!=='success')assert.fail(JSON.stringify(ordinary))
  assert.deepEqual(result.value,ordinary.value);assert.deepEqual(result.canvasGeometry,ordinary.canvasGeometry)
  // Swap two differently sized handle arguments in actual author source.
  // The native controls follow their respective role, not a coincident
  // shape guess or the preceding revision's private evidence.
  const swapped={...snapshot,revision:'swapped handles',files:[{path:'entry.ts',text},{path:'piece.ts',text:piece.replace('incoming:2,outgoing:3','incoming:3,outgoing:2')}]}
  const swappedPattern=await preparePattern(swapped,entry,auth(swapped),opts)
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(swapped))
  const changed=await run(swappedPattern)
  if(changed.status!=='success')assert.fail(JSON.stringify(changed))
  const changedCurve=changed.canvasGeometry!.find(g=>g.path.join('.')==='first.curve')
  assert.ok(changedCurve?.kind==='bezier'&&near(changedCurve.segments[0]!.control2,{x:10,y:5})&&near(changedCurve.segments[1]!.control1,{x:10,y:10}))
  assert.notDeepEqual(changed.canvasGeometry,result.canvasGeometry)
  assert.equal(validDemand(swappedPattern.selective!,receipt,receipt.id,result.canvasGeometry!,result.value),false,'previous revision source observation is not transferable')
}))

test('private selective arc center bindings distinguish a supplied outer Point and generated through center',()=>withSourceWorker(async page=>{
  const piece=`import {definePart,point,arc,through,type Point} from '@nuinuicad/sdk'
export const Piece=definePart({draw:({anchor}:{anchor:Point})=>{
  const ring=arc(anchor,5,{startAngle:0,endAngle:360})
  const generated=through(point(5,0),point(0,5),point(-5,0),{startAngle:0,endAngle:90})
  const unused=point(99,99)
  return {drawing:{ring,generated},refs:{ring,generated,center:ring.center}}
}})`
  const text=`import {canvas,definePart,point,segment} from '@nuinuicad/sdk'
import {Piece} from './piece.ts'
const Drawing=definePart({draw:()=>{
  const base=point(0,0),equal=point(0,0)
  const first=Piece({anchor:base}),second=Piece({anchor:equal})
  const consumer=segment(point(2,8),first.center)
  const ringUse=segment(point(3,7),first.ring.center)
  const generatedUse=segment(point(4,6),first.generated.center)
  const other=segment(point(5,7),second.ring.center)
  return {drawing:{first,second,consumer,ringUse,generatedUse,other}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'private-arc-centers',revision:'1',dependencies:[],files:[{path:'entry.ts',text},{path:'piece.ts',text:piece}]}
  const opts={canvasPreview:true,selective:true,selectiveObserveSource:true}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),opts)
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const run=(pattern:PreparedPattern)=>page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
  const result=await run(pattern)
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  const receipt=result.demand!,sites=pattern.selective!.sourceObservationSites!,outputs=observedSourceOutputs(receipt)!
  assert.equal(receipt.counts.constructions,20)
  const ring=outputs.find(o=>o.path.join('.')==='first.ring.center')!,generated=outputs.find(o=>o.path.join('.')==='first.generated.center')!,other=outputs.find(o=>o.path.join('.')==='second.ring.center')!
  assert.ok(ring&&generated&&other)
  assert.equal(sites.calls.find(c=>c.id===ring.site)?.operation,'point')
  assert.equal(sites.calls.find(c=>c.id===generated.site)?.operation,'through')
  assert.notEqual(ring.site,other.site);assert.notEqual(ring.site,generated.site)
  assert.equal(generated.projection,'center')
  const nav=await page.evaluate(()=>window.patternTest.selectiveNavigation({path:['first','ring','center']}))
  assert.deepEqual(nav?.location,{file:'entry.ts',range:sites.calls.find(c=>c.id===ring.site)!.call})
  const arcNav=await page.evaluate(()=>window.patternTest.selectiveNavigation({path:['first','generated','center']}))
  assert.deepEqual(arcNav?.location,{file:'piece.ts',range:sites.calls.find(c=>c.id===generated.site)!.call})
  const consumer=sites.calls.find(c=>c.operation==='segment'&&c.file==='entry.ts')!
  const choices=referenceCopyExpressions(sites,snapshot,entry,auth(snapshot),'entry.ts',consumer.call.start,generated,receipt.inputs).map(c=>c.expression)
  assert.ok(choices.includes('first.generated.center'));assert.ok(!choices.includes('first.center')&&!choices.includes('second.ring.center'))
  const proposal=await prepareReferencePick(sites,snapshot,entry,auth(snapshot),consumer.id,'end','first.generated.center','2',pattern.selective)
  assert.ok(proposal?.pattern.selective)
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),proposal.authority)
  const next=await run(proposal.pattern)
  if(next.status!=='success')assert.fail(JSON.stringify(next))
  assert.ok(verifySelectiveReferenceProposal(pattern.selective!,proposal.pattern.selective!,receipt,next.demand!,proposal.edit,consumer,'end',generated))
  assert.equal(verifySelectiveReferenceProposal(pattern.selective!,proposal.pattern.selective!,receipt,next.demand!,proposal.edit,consumer,'end',ring),false)
  assert.deepEqual(result.canvasGeometry,next.canvasGeometry)
  const observation=receipt.sourceObservation!,publicCenter=observation.bindings.find(b=>b.origin.site===ring.site&&b.binding.members.join('.')==='ring.center')!
  assert.ok(publicCenter)
  const generatedCenter=observation.bindings.find(b=>b.origin.site===generated.site&&b.binding.members.join('.')==='generated.center')!
  assert.ok(generatedCenter)
  assert.equal(validDemand(pattern.selective!,{...receipt,sourceObservation:{...observation,bindings:observation.bindings.map(row=>row===publicCenter?{...row,origin:generatedCenter.origin}:row)}},receipt.id,result.canvasGeometry!,result.value),false)
  // The direct-call-only private lane deliberately does not grant alias
  // binding authority. Compare the actual invocation against the ordinary
  // Worker's real alias inspection, then vary only arc-specific metadata.
  const observed=observation.inspections.find(row=>row.role==='result'&&row.target.site===generated.site&&row.target.instance===generated.instance)!.value
  assert.ok(observed.kind==='path'&&observed.center&&observed.radius)
  const aliasSnapshot={...snapshot,revision:'ordinary alias',files:[{path:'entry.ts',text},{path:'piece.ts',text:piece.replace('  const unused=','  const alias=generated\n  const unused=').replace('drawing:{ring,generated}','drawing:{ring,generated:alias}')} ]}
  const aliasPattern=await preparePattern(aliasSnapshot,entry,auth(aliasSnapshot),{canvasPreview:true})
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(aliasSnapshot))
  const aliasResult=await run(aliasPattern)
  if(aliasResult.status!=='success')assert.fail(JSON.stringify(aliasResult))
  const alias=aliasResult.bindingInspections?.find(row=>row.geometry&&row.value.kind==='path'&&row.value.pathKind==='arc')
  assert.ok(alias?.value.kind==='path'&&alias.value.center&&alias.value.radius)
  assert.equal(sameDemandPathInspection(observed,alias.value),true)
  for(const value of [
    {...alias.value,radius:alias.value.radius+1},
    {...alias.value,center:{x:alias.value.center.x+1,y:alias.value.center.y}},
    {...alias.value,sweepAngleDeg:(alias.value.sweepAngleDeg??0)+1},
    {...alias.value,startRadiusAngleDeg:(alias.value.startRadiusAngleDeg??0)+1},
    {...alias.value,endRadiusAngleDeg:(alias.value.endRadiusAngleDeg??0)+1},
    {...alias.value,direction:alias.value.direction==='clockwise'?'counterclockwise' as const:'clockwise' as const}
  ])assert.equal(sameDemandPathInspection(observed,value),false)
  assert.equal(validDemand(pattern.selective!,{...receipt,sourceObservation:{...observation,bindingInspections:[...observation.bindingInspections,alias]}},receipt.id,result.canvasGeometry!,result.value),false,'ordinary alias authority is not transferable')
  const ordinary=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const full=await run(ordinary)
  if(full.status!=='success')assert.fail(JSON.stringify(full))
  assert.deepEqual(result.value,full.value);assert.deepEqual(result.canvasGeometry,full.canvasGeometry)
}))

test('private path observation preserves native near closure, zero and full sweep and signed input evidence',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,polyline,bezier,arc,through} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
  const a=point(-0,0),b=point(5,0),c=point(0,5),near=point(0.0000000005,0)
  const open=polyline([a,b,c])
  const repeated=polyline([a,b,c,a],true)
  const almost=polyline([a,b,c,near],true)
  const curved=bezier(a,b,{startAngle:0,startLength:0,endAngle:0,endLength:-2})
  const zero=arc(a,5,{startAngle:90,endAngle:90,direction:'clockwise'})
  const full=arc(a,5,{startAngle:0,endAngle:360})
  const passed=through(b,c,point(-5,0),{startAngle:0,endAngle:360})
  return {drawing:{a,open,repeated,almost,curved,zero,full,passed}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'private-curve-boundaries',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const opts={canvasPreview:true,selective:true,selectiveObserveSource:true}
  const privatePattern=await preparePattern(snapshot,entry,auth(snapshot),opts),ordinary=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
  const run=async(pattern:PreparedPattern)=>{await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot));return page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})}
  const result=await run(privatePattern),eager=await run(ordinary)
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  if(eager.status!=='success')assert.fail(JSON.stringify(eager))
  assert.deepEqual(result.value,eager.value);assert.deepEqual(result.canvasGeometry,eager.canvasGeometry)
  for(const name of ['repeated','almost']){
    const row=result.canvasGeometry!.find(g=>g.path.join('.')===name)
    assert.ok(row?.kind==='polyline'&&row.closed&&row.segments.length===3)
  }
  const zero=result.canvasGeometry!.find(g=>g.path.join('.')==='zero'),full=result.canvasGeometry!.find(g=>g.path.join('.')==='full')
  assert.ok(zero?.kind==='arc'&&zero.sweepAngleDeg===0&&full?.kind==='arc'&&full.sweepAngleDeg===360)
  const line=privatePattern.selective!.sourceObservationSites!.calls.find(c=>c.operation==='polyline')!
  const input=result.demand!.sourceObservation!.inspections.find(i=>i.target.site===line.id&&i.role==='points[0]')?.value
  assert.ok(input?.kind==='point'&&Object.is(input.point.x,-0),'actual authored signed-zero operand retained')
}))

test('private demanded scalar inspection retains exact native measure and declared number owner',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,segment,distance,angle,lineDistance,lineAngle,pathDistance,tangentAngle,spreadAngle} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
  const a=point(0,0),b=point(10,0),c=point(0,10),equal=point(10,0)
  const line=segment(a,b),vertical=segment(a,c)
  const length=distance(a,b)
  const orientation=angle(a,b)
  const perpendicular=lineDistance(c,line)
  const crossing=lineAngle(line,'start',vertical,'end')
  const station=pathDistance(line,a,b)
  const tangent=tangentAngle(line,a)
  const central=spreadAngle(10,10)
  const unused=distance(point(98,99),point(99,99))
  return {drawing:{a,b,c,equal,line,vertical,values:{length:point(length,1),orientation:point(orientation,2),perpendicular:point(perpendicular,3),crossing:point(crossing,4),station:point(station,5),tangent:point(tangent,6),central:point(central,7),repeated:point(length,8)}}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'private-scalar-inspection',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const opts={canvasPreview:true,selective:true,selectiveObserveSource:true}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),opts)
  assert.ok(pattern.selective?.sourceObservationSites)
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const run=(pattern:PreparedPattern)=>page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
  const result=await run(pattern)
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  const receipt=result.demand!,sites=pattern.selective!.sourceObservationSites!,observation=receipt.sourceObservation!
  const measures=observation.inspections.filter(row=>row.target.projection==='scalar'&&row.role==='result')
  assert.equal(measures.length,7)
  assert.equal(receipt.counts.constructions,21)
  const values=new Map(measures.map(row=>[sites.calls.find(site=>site.id===row.target.site)?.operation,row.value]))
  for(const [op,expected] of [['distance',10],['angle',0],['lineDistance',10],['lineAngle',90],['pathDistance',10],['tangentAngle',0],['spreadAngle',60]] as const){
    const actual=values.get(op)
    assert.ok(actual?.kind==='number'&&Math.abs(actual.value-expected)<1e-8,`${op}: ${JSON.stringify(actual)}`)
  }
  const distanceSite=sites.calls.find(site=>site.operation==='distance')!
  const distanceResult=measures.find(row=>row.target.site===distanceSite.id)!
  const actual=receipt.work.find(row=>row.site===distanceSite.id)!
  assert.ok(actual)
  assert.equal(validDemand(pattern.selective!,{...receipt,sourceObservation:{...observation,inspections:observation.inspections.map(row=>row===distanceResult?{...row,value:{kind:'number',value:123}}:row)}},receipt.id,result.canvasGeometry!,result.value),false,'wrong scalar result is not admitted')
  const reject=(candidate:typeof receipt)=>assert.equal(validDemand(pattern.selective!,candidate,receipt.id,result.canvasGeometry!,result.value),false)
  assert.equal(actual.scalarResult,10)
  reject({...receipt,work:receipt.work.map(row=>row===actual?{...row,scalarResult:11}:row)})
  const missingResult={...actual};delete missingResult.scalarResult
  reject({...receipt,work:receipt.work.map(row=>row===actual?missingResult:row)})
  const crossing=receipt.work.find(row=>sites.calls.find(site=>site.id===row.site)?.operation==='lineAngle')!
  assert.deepEqual(crossing.scalarSelectors,{endpoint1:'start',endpoint2:'end'})
  reject({...receipt,work:receipt.work.map(row=>row===crossing?{...row,scalarSelectors:{endpoint1:'end',endpoint2:'end'}}:row)})
  reject({...receipt,sourceObservation:{...observation,inspections:observation.inspections.map(row=>row.target.site===crossing.site&&row.role==='endpoint1'?{...row,value:{kind:'choice',value:'end'}}:row)}})
  reject({...receipt,sourceObservation:{...observation,inspections:observation.inspections.filter(row=>row!==distanceResult)}})
  const duplicate=observation.inspections.find(row=>row.target.site===distanceSite.id&&row.role==='point2')!
  reject({...receipt,sourceObservation:{...observation,inspections:observation.inspections.map(row=>row===duplicate?{...row,value:{kind:'point',point:{x:0,y:0}}}:row)}})
  assert.equal(receipt.work.filter(row=>row.site===distanceSite.id).length,1,'repeated reads do not repeat native measurement')
  const bindingSite=sites.bindings!.find(site=>site.initializer.start===distanceSite.call.start&&site.initializer.end===distanceSite.call.end)!
  const binding=observation.bindingInspections.find(row=>row.binding===bindingSite.id)!
  assert.ok(binding?.value.kind==='number'&&binding.value.value===10&&!binding.geometry)
  assert.equal(validDemand(pattern.selective!,{...receipt,sourceObservation:{...observation,bindingInspections:observation.bindingInspections.map(row=>row===binding?{...row,value:{kind:'number',value:99}}:row)}},receipt.id,result.canvasGeometry!,result.value),false,'wrong direct numeric declaration inspection is not admitted')
  const outputs=observedSourceOutputs(receipt)!,equal=outputs.find(row=>row.path.join('.')==='equal')!,previous=outputs.find(row=>row.path.join('.')==='b')!
  assert.ok(equal&&previous)
  assert.ok(referencePickExpressions(sites,snapshot,entry,auth(snapshot),distanceSite.id,'point2',equal,receipt.inputs).some(choice=>choice.expression==='equal'))
  const proposal=await prepareReferencePick(sites,snapshot,entry,auth(snapshot),distanceSite.id,'point2','equal','2',pattern.selective)
  assert.ok(proposal?.pattern.selective)
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),proposal.authority)
  const next=await run(proposal.pattern)
  if(next.status!=='success')assert.fail(JSON.stringify(next))
  assert.ok(verifySelectiveReferenceProposal(pattern.selective!,proposal.pattern.selective!,receipt,next.demand!,proposal.edit,distanceSite,'point2',equal))
  assert.equal(verifySelectiveReferenceProposal(pattern.selective!,proposal.pattern.selective!,receipt,next.demand!,proposal.edit,distanceSite,'point2',previous),false,'equal scalar values do not establish matching geometry input')
  assert.deepEqual(next.canvasGeometry,result.canvasGeometry)
  // Scalar measurements are now admitted as passive dependencies of
  // Cartesian motion, never as editable targets. Only the literal axes of
  // the drawn, uniquely owned point calls may be admitted.
  const directPaths=['a','b','c','equal']
  const measuredPaths=['length','orientation','perpendicular','crossing','station','tangent','central','repeated']
  assert.deepEqual(selectiveCartesianRoster(pattern.selective!,snapshot,entry,auth(snapshot),outputs),[
    ...directPaths.map(name=>[name]),...measuredPaths.map(name=>['values',name])])
  for(const output of outputs){
    const name=output.path.join('.')
    const target=selectiveCartesianTarget(pattern.selective!,snapshot,entry,auth(snapshot),output)
    if(directPaths.includes(name))assert.deepEqual(target?.request.roles,['x','y'])
    else if(output.path.length===2&&output.path[0]==='values'&&measuredPaths.includes(output.path[1]!)){
      assert.deepEqual(target?.request.roles,['y'],'measured x expression must not be independently writable')
      assert.equal(selectiveCartesianTarget(pattern.selective!,snapshot,entry,auth(snapshot),output,'dx'),undefined)
      assert.deepEqual(selectiveCartesianTarget(pattern.selective!,snapshot,entry,auth(snapshot),output,'dy')?.request.roles,['y'])
    }else assert.equal(target,undefined,'non-point or derived output must not be writable: '+name)
  }
  const ordinary=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const full=await run(ordinary)
  if(full.status!=='success')assert.fail(JSON.stringify(full))
  assert.deepEqual(result.value,full.value);assert.deepEqual(result.canvasGeometry,full.canvasGeometry)
}))

test('private scalar observations distinguish equal Part occurrences and reject stale or failed generations',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,segment,bezier,distance,lineAngle,spreadAngle} from '@nuinuicad/sdk'
const Piece=definePart({draw:({width}:{width:number})=>{
  const a=point(0,0),b=point(width,0),c=point(0,10)
  const curve=bezier(a,b,{startAngle:0,startLength:4,endAngle:90,endLength:4})
  const reversed=segment(c,a)
  const size=distance(a,b)
  const startAngle=lineAngle(curve,'start',reversed,'end')
  const endAngle=lineAngle(curve,'end',reversed,'start')
  const central=spreadAngle(width,width)
  return {drawing:{a,b,c,curve,reversed,measure:point(size,1),s:point(startAngle,2),e:point(endAngle,3),z:point(central,4)},refs:{size}}
}})
const Drawing=definePart({draw:()=>{
  const first=Piece({width:10}),second=Piece({width:10})
  return {drawing:{first,second,publicSize:point(first.size,second.size)}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'private-scalar-occurrences',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const opts={canvasPreview:true,selective:true,selectiveObserveSource:true}
  const make=(snapshot:PatternSnapshot)=>preparePattern(snapshot,entry,auth(snapshot),opts)
  const pattern=await make(snapshot)
  const run=(pattern:PreparedPattern)=>page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  assert.ok(pattern.selective?.sourcePublicPaths?.every(row=>!row.members.includes('size')),'numeric public refs are not geometry binding paths')
  const result=await run(pattern)
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  const receipt=result.demand!,sites=pattern.selective!.sourceObservationSites!,observation=receipt.sourceObservation!
  const distanceSite=sites.calls.find(call=>call.operation==='distance')!
  const rows=receipt.work.filter(row=>row.site===distanceSite.id)
  assert.equal(rows.length,2);assert.notEqual(rows[0]!.instance,rows[1]!.instance)
  assert.deepEqual(rows.map(row=>row.scalarResult),[10,10])
  const publicSize=result.canvasGeometry!.find(row=>row.path.join('.')==='publicSize')
  assert.ok(publicSize?.kind==='point'&&publicSize.point.x===10&&publicSize.point.y===10)
  assert.ok(observation.bindings.every(row=>!row.binding.members.includes('size')))
  const angleSites=sites.calls.filter(call=>call.operation==='lineAngle')
  const angles=receipt.work.filter(row=>angleSites.some(site=>site.id===row.site))
  assert.equal(angles.length,4)
  assert.notEqual(angles[0]!.scalarResult,angles[1]!.scalarResult,'different endpoint tangents on same curve must remain distinct')
  const bindingSite=sites.bindings!.find(site=>site.initializer.start===distanceSite.call.start&&site.initializer.end===distanceSite.call.end)!
  const bindings=observation.bindingInspections.filter(row=>row.binding===bindingSite.id)
  assert.equal(bindings.length,2);assert.notEqual(bindings[0]!.instance,bindings[1]!.instance)
  assert.equal(validDemand(pattern.selective!,{...receipt,sourceObservation:{...observation,bindingInspections:observation.bindingInspections.map(row=>row===bindings[0]?{...row,instance:bindings[1]!.instance,frames:bindings[1]!.frames}:row)}},receipt.id,result.canvasGeometry!,result.value),false)
  const changed={...snapshot,revision:'changed first',files:[{path:'entry.ts',text:text.replace('first=Piece({width:10})','first=Piece({width:20})')}]}
  const nextPattern=await make(changed)
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(changed))
  const next=await run(nextPattern)
  if(next.status!=='success')assert.fail(JSON.stringify(next))
  assert.deepEqual(next.demand!.work.filter(row=>row.site===distanceSite.id).map(row=>row.scalarResult),[20,10])
  const changedSize=next.canvasGeometry!.find(row=>row.path.join('.')==='publicSize')
  assert.ok(changedSize?.kind==='point'&&changedSize.point.x===20&&changedSize.point.y===10)
  const ordinary=await preparePattern(changed,entry,auth(changed),{canvasPreview:true})
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(changed))
  const full=await run(ordinary)
  if(full.status!=='success')assert.fail(JSON.stringify(full))
  assert.deepEqual(next.value,full.value);assert.deepEqual(next.canvasGeometry,full.canvasGeometry)
  assert.equal(validDemand(nextPattern.selective!,receipt,receipt.id,result.canvasGeometry!,result.value),false)
  const failed={...snapshot,revision:'invalid measurement',files:[{path:'entry.ts',text:text.replace('spreadAngle(width,width)','spreadAngle(0,width)')}]}
  const failedPattern=await make(failed)
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(failed))
  const failure=await run(failedPattern)
  assert.equal(failure.status,'error','failed measurement cannot publish stale successful proof')
}))

test('private derived point and polar line retain actual signed inputs and fixed construction origins',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,polar,between,polarLine,segment} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
  const base=point(0,0),tip=point(10,0),equal=point(10,0)
  const p=polar(base,90,-3)
  const zero=polar(base,-0,-0)
  const inside=between(base,tip,{ratio:.5})
  const beyond=between({start:base,end:tip,distance:-4})
  const line=polarLine({start:tip,angle:90,length:-6})
  const connected=segment(p,line.end)
  const unused=polar(point(90,90),90,100)
  return {drawing:{base,tip,equal,p,zero,inside,beyond,line,connected}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'private-derived-points',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const opts={canvasPreview:true,selective:true,selectiveObserveSource:true}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),opts)
  assert.ok(pattern.selective?.sourceObservationSites)
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const run=(pattern:PreparedPattern)=>page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
  const result=await run(pattern)
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  const receipt=result.demand!,sites=pattern.selective!.sourceObservationSites!,observation=receipt.sourceObservation!
  assert.equal(receipt.counts.constructions,9)
  const output=(name:string)=>result.canvasGeometry!.find(row=>row.path.join('.')===name)
  const p=output('p'),inside=output('inside'),beyond=output('beyond'),line=output('line')
  assert.ok(p?.kind==='point'&&Math.abs(p.point.x)<1e-9&&p.point.y===-3)
  assert.ok(inside?.kind==='point'&&inside.point.x===5&&inside.point.y===0)
  assert.ok(beyond?.kind==='point'&&beyond.point.x===-4&&beyond.point.y===0)
  assert.ok(line?.kind==='segment'&&line.start.x===10&&line.start.y===0&&Math.abs(line.end.x-10)<1e-9&&line.end.y===-6)
  const reject=(candidate:typeof receipt)=>assert.equal(validDemand(pattern.selective!,candidate,receipt.id,result.canvasGeometry!,result.value),false)
  for(const operation of ['polar','between','polarLine']){
    const site=sites.calls.find(site=>site.operation===operation)!,work=receipt.work.find(row=>row.site===site.id)!
    const numbers=work.constructionNumbers!
    assert.ok(numbers?.length)
    const numeric=numbers[0]!
    reject({...receipt,work:receipt.work.map(row=>row===work?{...row,constructionNumbers:[{...numeric,value:numeric.value+1},...numbers.slice(1)]}:row)})
    reject({...receipt,sourceObservation:{...observation,inspections:observation.inspections.map(row=>row.target.site===site.id&&row.role===numeric.role?{...row,value:{kind:'number',value:numeric.value+1}}:row)}})
    const incomplete={...work};delete incomplete.constructionNumbers
    reject({...receipt,work:receipt.work.map(row=>row===work?incomplete:row)})
  }
  const zeroWork=receipt.work.find(row=>row.constructionNumbers?.length===2&&row.constructionNumbers.every(number=>Object.is(number.value,-0)))!
  assert.ok(zeroWork)
  reject({...receipt,work:receipt.work.map(row=>row===zeroWork?{...row,constructionNumbers:row.constructionNumbers!.map(number=>({...number,value:0}))}:row)})
  const betweenSite=sites.calls.find(site=>site.operation==='between')!
  const measured=observation.inspections.find(row=>row.target.site===betweenSite.id&&row.role==='result')!
  assert.ok(measured.betweenSources?.length===2)
  const equal=observedSourceOutputs(receipt)!.find(row=>row.path.join('.')==='equal')!
  const tip=observedSourceOutputs(receipt)!.find(row=>row.path.join('.')==='tip')!
  const equalOrigin={site:equal.site,instance:equal.instance,ordinal:equal.ordinal,projection:equal.projection,frames:equal.frames}
  assert.equal(validDemand(pattern.selective!,{...receipt,sourceObservation:{...observation,inspections:observation.inspections.map(row=>row===measured?{...row,betweenSources:[measured.betweenSources![0]!,equalOrigin]}:row)}},receipt.id,result.canvasGeometry!,result.value),false,'same coordinates do not establish actual consumed origin')
  const proposal=await prepareReferencePick(sites,snapshot,entry,auth(snapshot),betweenSite.id,'end','equal','2',pattern.selective)
  assert.ok(proposal?.pattern.selective)
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),proposal.authority)
  const next=await run(proposal.pattern)
  if(next.status!=='success')assert.fail(JSON.stringify(next))
  assert.ok(verifySelectiveReferenceProposal(pattern.selective!,proposal.pattern.selective!,receipt,next.demand!,proposal.edit,betweenSite,'end',equal))
  assert.equal(verifySelectiveReferenceProposal(pattern.selective!,proposal.pattern.selective!,receipt,next.demand!,proposal.edit,betweenSite,'end',tip),false)
  assert.deepEqual(next.canvasGeometry,result.canvasGeometry)
  const ordinary=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const full=await run(ordinary)
  if(full.status!=='success')assert.fail(JSON.stringify(full))
  assert.deepEqual(result.value,full.value);assert.deepEqual(result.canvasGeometry,full.canvasGeometry)
}))

test('private derived public Part members keep concrete occurrences and do not force unused geometry',()=>withSourceWorker(async page=>{
  const piece=`import {definePart,point,polar,between,polarLine} from '@nuinuicad/sdk'
export const Piece=definePart({draw:({width}:{width:number})=>{
  const base=point(0,0),end=point(width,0)
  const anchor=polar(base,180,5)
  const middle=between(base,end,{ratio:.5})
  const arm=polarLine(middle,90,4)
  const unused=polar(point(99,99),30,3)
  return {drawing:{anchor,middle,arm},refs:{anchor,middle,arm,unused}}
}})`
  const text=`import {canvas,definePart,segment} from '@nuinuicad/sdk'
import {Piece} from './piece.ts'
const Drawing=definePart({draw:()=>{
  const left=Piece({width:10}),right=Piece({width:10})
  const one=segment(left.anchor,left.arm.end),two=segment(right.anchor,right.arm.end)
  return {drawing:{left,right,one,two}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'private-derived-members',revision:'1',dependencies:[],files:[{path:'entry.ts',text},{path:'piece.ts',text:piece}]}
  const opts={canvasPreview:true,selective:true,selectiveObserveSource:true}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),opts)
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const run=(pattern:PreparedPattern)=>page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
  const result=await run(pattern)
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  const receipt=result.demand!,sites=pattern.selective!.sourceObservationSites!,outputs=observedSourceOutputs(receipt)!
  assert.equal(receipt.counts.constructions,12)
  assert.ok(!receipt.sourceObservation!.bindings.some(row=>row.binding.members.includes('unused')))
  const left=outputs.find(row=>row.path.join('.')==='left.arm.end')!,right=outputs.find(row=>row.path.join('.')==='right.arm.end')!
  assert.ok(left&&right&&left.instance!==right.instance&&left.site===right.site)
  const args=sites.calls.find(site=>site.operation==='segment'&&site.file==='entry.ts')!
  assert.ok(referenceCopyExpressions(sites,snapshot,entry,auth(snapshot),'entry.ts',args.call.start,right,receipt.inputs).some(choice=>choice.expression==='right.arm.end'))
  const proposal=await prepareReferencePick(sites,snapshot,entry,auth(snapshot),args.id,'end','right.arm.end','2',pattern.selective)
  assert.ok(proposal?.pattern.selective)
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),proposal.authority)
  const next=await run(proposal.pattern)
  if(next.status!=='success')assert.fail(JSON.stringify(next))
  assert.ok(verifySelectiveReferenceProposal(pattern.selective!,proposal.pattern.selective!,receipt,next.demand!,proposal.edit,args,'end',right))
  assert.equal(verifySelectiveReferenceProposal(pattern.selective!,proposal.pattern.selective!,receipt,next.demand!,proposal.edit,args,'end',left),false)
  assert.deepEqual(next.canvasGeometry,result.canvasGeometry)
}))

test('private onLine read admits actual path consumption without station motion evidence',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,segment,polyline,onLine} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
  const a=point(0,0),b=point(10,0),c=point(10,10)
  const path=polyline([a,b,c]),equal=polyline([a,b,c]),back=polyline([c,b,a])
  const forward=onLine(path,4)
  const rear=onLine({path,ratio:.25,from:'end'})
  const reverse=onLine(back,{distance:4})
  return {drawing:{a,b,c,path,equal,back,forward,rear,reverse}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'private-station-read',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const opts={canvasPreview:true,selective:true,selectiveObserveSource:true}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),opts)
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const run=(pattern:PreparedPattern)=>page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
  const result=await run(pattern)
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  const receipt=result.demand!,sites=pattern.selective!.sourceObservationSites!,observation=receipt.sourceObservation!,outputs=observedSourceOutputs(receipt)!
  assert.equal(receipt.counts.constructions,9)
  const points=result.canvasGeometry!.filter(row=>row.kind==='point'&&['forward','rear','reverse'].includes(row.path.join('.')))
  assert.deepEqual(points.map(row=>row.kind==='point'&&row.point),[{x:4,y:0},{x:10,y:5},{x:10,y:6}])
  const stationSites=sites.calls.filter(site=>site.operation==='onLine')
  const works=receipt.work.filter(row=>stationSites.some(site=>site.id===row.site))
  assert.deepEqual(works.map(row=>row.constructionChoices),[[{role:'from',value:'start'}],[{role:'from',value:'end'}],[{role:'from',value:'start'}]])
  assert.ok(observation.inspections.every(row=>!row.onLinePath&&!row.onLineSource))
  const forward=stationSites[0]!,work=works[0]!
  const reject=(candidate:typeof receipt)=>assert.equal(validDemand(pattern.selective!,candidate,receipt.id,result.canvasGeometry!,result.value),false)
  reject({...receipt,work:receipt.work.map(row=>row===work?{...row,constructionChoices:[{role:'from',value:'end'}]}:row)})
  reject({...receipt,sourceObservation:{...observation,inspections:observation.inspections.map(row=>row.target.site===forward.id&&row.role==='path'&&row.value.kind==='path'?{...row,value:{...row.value,length:row.value.length+1}}:row)}})
  const original=outputs.find(row=>row.path.join('.')==='path')!,equal=outputs.find(row=>row.path.join('.')==='equal')!
  const proposal=await prepareReferencePick(sites,snapshot,entry,auth(snapshot),forward.id,'path','equal','2',pattern.selective)
  assert.ok(proposal?.pattern.selective)
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),proposal.authority)
  const next=await run(proposal.pattern)
  if(next.status!=='success')assert.fail(JSON.stringify(next))
  assert.ok(verifySelectiveReferenceProposal(pattern.selective!,proposal.pattern.selective!,receipt,next.demand!,proposal.edit,forward,'path',equal))
  assert.equal(verifySelectiveReferenceProposal(pattern.selective!,proposal.pattern.selective!,receipt,next.demand!,proposal.edit,forward,'path',original),false)
  assert.deepEqual(next.canvasGeometry,result.canvasGeometry)
  assert.deepEqual(selectiveCartesianRoster(pattern.selective!,snapshot,entry,auth(snapshot),outputs),[])
  const ordinary=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const full=await run(ordinary)
  if(full.status!=='success')assert.fail(JSON.stringify(full))
  assert.deepEqual(result.value,full.value);assert.deepEqual(result.canvasGeometry,full.canvasGeometry)
  const fullStation=full.sourceInspections!.find(row=>row.target.site===forward.id&&row.role==='result')!
  assert.ok(fullStation.onLinePath&&fullStation.onLineSource,'ordinary station motion evidence remains present')
  reject({...receipt,sourceObservation:{...observation,inspections:observation.inspections.map(row=>row.target.site===forward.id&&row.role==='result'?{...row,onLinePath:fullStation.onLinePath!,onLineSource:fullStation.onLineSource!}:row)}})
}))

test('private tangent offset read keeps angular and curvature choice without station geometry',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,segment,bezier,tangentOffset} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
  const a=point(0,0),b=point(10,0),base=point(5,0)
  const line=segment(a,b),vertical=segment(point(5,-5),point(5,5))
  const displaced=tangentOffset(line,base,2,90)
  const defaultAngle=tangentOffset({line,base,distance:-2})
  const curve=bezier(a,b,{startAngle:90,startLength:10,endAngle:270,endLength:10})
  const arcBase=point(5,7.5)
  const convex=tangentOffset({line:curve,base:arcBase,distance:1,curveSide:'convex'})
  const concave=tangentOffset(curve,arcBase,{distance:1,curveSide:'concave'})
  return {drawing:{a,b,base,line,vertical,curve,arcBase,displaced,defaultAngle,convex,concave}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'private-tangent-read',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const opts={canvasPreview:true,selective:true,selectiveObserveSource:true}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),opts)
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const run=(pattern:PreparedPattern)=>page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
  const result=await run(pattern)
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  const receipt=result.demand!,sites=pattern.selective!.sourceObservationSites!,observation=receipt.sourceObservation!,outputs=observedSourceOutputs(receipt)!
  const points=result.canvasGeometry!.filter(row=>row.kind==='point'&&['displaced','defaultAngle','convex','concave'].includes(row.path.join('.')))
  assert.ok(points.length===4)
  const approx=(name:string,x:number,y:number)=>{const p=points.find(row=>row.path.join('.')===name);assert.ok(p?.kind==='point'&&Math.abs(p.point.x-x)<1e-9&&Math.abs(p.point.y-y)<1e-9)}
  approx('displaced',5,2);approx('defaultAngle',3,0)
  const tangentSites=sites.calls.filter(site=>site.operation==='tangentOffset')
  const works=receipt.work.filter(row=>tangentSites.some(site=>site.id===row.site))
  assert.deepEqual(works.map(row=>row.constructionChoices??null),[null,null,[{role:'curveSide',value:'convex'}],[{role:'curveSide',value:'concave'}]])
  assert.ok(observation.inspections.every(row=>!row.tangentMotion&&!row.curveSideInputs))
  const reject=(candidate:typeof receipt)=>assert.equal(validDemand(pattern.selective!,candidate,receipt.id,result.canvasGeometry!,result.value),false)
  const convex=works[2]!
  reject({...receipt,work:receipt.work.map(row=>row===convex?{...row,constructionChoices:[{role:'curveSide',value:'concave'}]}:row)})
  const tangent=tangentSites[0]!,vertical=outputs.find(row=>row.path.join('.')==='vertical')!
  const proposal=await prepareReferencePick(sites,snapshot,entry,auth(snapshot),tangent.id,'line','vertical','2',pattern.selective)
  assert.ok(proposal?.pattern.selective)
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),proposal.authority)
  const next=await run(proposal.pattern)
  if(next.status!=='success')assert.fail(JSON.stringify(next))
  assert.ok(verifySelectiveReferenceProposal(pattern.selective!,proposal.pattern.selective!,receipt,next.demand!,proposal.edit,tangent,'line',vertical))
  const moved=next.canvasGeometry!.find(row=>row.path.join('.')==='displaced')
  assert.ok(moved?.kind==='point'&&Math.abs(moved.point.x-3)<1e-9&&Math.abs(moved.point.y)<1e-9)
  const ordinary=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const full=await run(ordinary)
  if(full.status!=='success')assert.fail(JSON.stringify(full))
  assert.deepEqual(result.value,full.value);assert.deepEqual(result.canvasGeometry,full.canvasGeometry)
  const ordinaryOffset=full.sourceInspections!.find(row=>row.target.site===tangent.id&&row.role==='result')!
  assert.ok(ordinaryOffset.tangentMotion,'ordinary angular drag evidence stays present')
  const ordinarySide=full.sourceInspections!.find(row=>row.target.site===convex.site&&row.role==='result')!
  assert.ok(ordinarySide.curveSideInputs,'ordinary curve-side motion evidence stays present')
  reject({...receipt,sourceObservation:{...observation,inspections:observation.inspections.map(row=>row.target.site===tangent.id&&row.role==='result'?{...row,tangentMotion:ordinaryOffset.tangentMotion!}:row)}})
}))

test('private intersection tangent and Bezier feature observations prove actual path occurrence and option roles',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,segment,arc,bezier,intersection,commonTangent,bezierExtremePoint,bezierBulgePoint} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
  const a=point(-10,0),b=point(10,0),c=point(0,-10),d=point(0,10)
  const horizontal=segment(a,b),vertical=segment(c,d),twin=segment(c,d)
  const shortened=segment(point(0,2),point(0,8))
  const cross=intersection(horizontal,vertical)
  const extension=intersection({line1:horizontal,line2:shortened,extensions:true})
  const first=arc(point(0,0),5,{startAngle:0,endAngle:360})
  const second=arc(point(30,0),5,{startAngle:0,endAngle:360})
  const crossing1=intersection(horizontal,first,{index:0}),crossing2=intersection(horizontal,first,{index:1})
  const tangent=commonTangent(first,second,{kind:'external',side:'left'})
  const curve=bezier(a,b,{startAngle:90,endAngle:270,startLength:10,endLength:10})
  const extreme=bezierExtremePoint(curve,{direction:90,segmentIndex:0})
  const bulge=bezierBulgePoint(curve)
  return {drawing:{horizontal,vertical,twin,shortened,cross,extension,first,second,crossing1,crossing2,tangent,curve,extreme,bulge}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'private-path-features',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const opts={canvasPreview:true,selective:true,selectiveObserveSource:true}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),opts)
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const run=(pattern:PreparedPattern)=>page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
  const result=await run(pattern)
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  const receipt=result.demand!,sites=pattern.selective!.sourceObservationSites!,observation=receipt.sourceObservation!,outputs=observedSourceOutputs(receipt)!
  const get=(name:string)=>result.canvasGeometry!.find(row=>row.path.join('.')===name)
  const pointAt=(name:string,x:number,y:number)=>{const g=get(name);assert.ok(g?.kind==='point'&&Math.abs(g.point.x-x)<1e-8&&Math.abs(g.point.y-y)<1e-8,JSON.stringify(g))}
  pointAt('cross',0,0);pointAt('extension',0,0);pointAt('extreme',0,7.5);pointAt('bulge',0,7.5)
  const crossings=['crossing1','crossing2'].map(get);assert.ok(crossings.every(g=>g?.kind==='point'&&Math.abs(Math.abs(g.point.x)-5)<1e-8&&Math.abs(g.point.y)<1e-8));assert.ok(crossings[0]?.kind==='point'&&crossings[1]?.kind==='point'&&Math.abs(Math.abs(crossings[0].point.x-crossings[1].point.x)-10)<1e-8)
  const tangent=get('tangent');assert.ok(tangent?.kind==='segment'&&Math.abs(tangent.start.x)<1e-8&&Math.abs(tangent.end.x-30)<1e-8&&Math.abs(Math.abs(tangent.start.y)-5)<1e-8&&Math.abs(tangent.start.y-tangent.end.y)<1e-8)
  const intersectionSites=sites.calls.filter(site=>site.operation==='intersection'),cross=intersectionSites[0]!
  const extension=receipt.work.find(row=>row.site===intersectionSites[1]!.id)!,tangentWork=receipt.work.find(row=>sites.calls.find(site=>site.id===row.site)?.operation==='commonTangent')!
  assert.deepEqual(extension.constructionChoices,[{role:'extensions',value:true}]);assert.deepEqual(tangentWork.constructionNumbers,[])
  const reject=(candidate:typeof receipt)=>assert.equal(validDemand(pattern.selective!,candidate,receipt.id,result.canvasGeometry!,result.value),false)
  reject({...receipt,work:receipt.work.map(row=>row===extension?{...row,constructionChoices:[{role:'extensions',value:false}]}:row)})
  reject({...receipt,work:receipt.work.map(row=>row===tangentWork?{...row,constructionChoices:[{role:'kind',value:'external'},{role:'side',value:'right'}]}:row)})
  reject({...receipt,sourceObservation:{...observation,inspections:observation.inspections.map(row=>row.target.site===extension.site&&row.role==='extensions'?{...row,value:{kind:'boolean',value:false}}:row)}})
  const feature=receipt.work.find(row=>sites.calls.find(site=>site.id===row.site)?.operation==='bezierExtremePoint')!
  reject({...receipt,work:receipt.work.map(row=>row===feature?{...row,constructionNumbers:[{role:'direction',value:90},{role:'segmentIndex',value:1}]}:row)})
  reject({...receipt,sourceObservation:{...observation,inspections:observation.inspections.map(row=>row.target.site===tangentWork.site&&row.role==='result'&&row.value.kind==='path'?{...row,value:{...row.value,length:row.value.length+1}}:row)}})
  const malformed=new Array<{role:string;value:number}>(2);malformed[1]={role:'segmentIndex',value:0}
  reject({...receipt,work:receipt.work.map(row=>row===feature?{...row,constructionNumbers:malformed}:row)})
  let accessorRead=false
  const accessor={role:'direction',value:90}
  Object.defineProperty(accessor,'value',{enumerable:true,get(){accessorRead=true;return 90}})
  reject({...receipt,work:receipt.work.map(row=>row===feature?{...row,constructionNumbers:[accessor,{role:'segmentIndex',value:0}]}:row)})
  assert.equal(accessorRead,false)
  const inherited=Object.assign(Object.create({get constructionChoices(){accessorRead=true;return []}}),feature)
  reject({...receipt,work:receipt.work.map(row=>row===feature?inherited:row)})
  assert.equal(accessorRead,false)

  const twin=outputs.find(row=>row.path.join('.')==='twin')!,vertical=outputs.find(row=>row.path.join('.')==='vertical')!
  const proposal=await prepareReferencePick(sites,snapshot,entry,auth(snapshot),cross.id,'line2','twin','2',pattern.selective)
  assert.ok(proposal?.pattern.selective)
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),proposal.authority)
  const next=await run(proposal.pattern)
  if(next.status!=='success')assert.fail(JSON.stringify(next))
  assert.ok(verifySelectiveReferenceProposal(pattern.selective!,proposal.pattern.selective!,receipt,next.demand!,proposal.edit,cross,'line2',twin))
  assert.equal(verifySelectiveReferenceProposal(pattern.selective!,proposal.pattern.selective!,receipt,next.demand!,proposal.edit,cross,'line2',vertical),false)
  assert.deepEqual(next.canvasGeometry,result.canvasGeometry)
  const ordinary=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const full=await run(ordinary)
  if(full.status!=='success')assert.fail(JSON.stringify(full))
  assert.deepEqual(full.value,result.value);assert.deepEqual(full.canvasGeometry,result.canvasGeometry)
}))

test('private path-feature public bindings distinguish repeated Part and unused failing construction',()=>withSourceWorker(async page=>{
  const piece=`import {definePart,point,segment,arc,bezier,intersection,commonTangent,bezierExtremePoint,bezierBulgePoint} from '@nuinuicad/sdk'
export const Piece=definePart({draw:()=>{
  const a=point(0,0),b=point(10,0)
  const curve=bezier(a,b,{startAngle:90,startLength:10,endAngle:270,endLength:10})
  const extreme=bezierExtremePoint(curve,90),bulge=bezierBulgePoint(curve,{segmentIndex:0})
  const first=arc(a,2,{startAngle:0,endAngle:360}),second=arc(b,2,{startAngle:0,endAngle:360})
  const edge=commonTangent(first,second,'external','left')
  const unused=intersection(segment(a,b),segment(a,b))
  return {drawing:{curve,extreme,bulge,first,second,edge},refs:{extreme,edge,unused}}
}})`
  const text=`import {canvas,definePart,segment} from '@nuinuicad/sdk'
import {Piece} from './piece.ts'
const Drawing=definePart({draw:()=>{
  const first=Piece({}),second=Piece({})
  const one=segment(first.extreme,first.edge.end),two=segment(second.extreme,second.edge.end)
  return {drawing:{first,second,one,two}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'private-path-feature-parts',revision:'1',dependencies:[],files:[{path:'entry.ts',text},{path:'piece.ts',text:piece}]}
  const opts={canvasPreview:true,selective:true,selectiveObserveSource:true}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),opts)
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const run=(pattern:PreparedPattern)=>page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
  const result=await run(pattern)
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  const receipt=result.demand!,sites=pattern.selective!.sourceObservationSites!,outputs=observedSourceOutputs(receipt)!
  assert.equal(receipt.counts.constructions,18)
  assert.ok(!receipt.work.some(row=>sites.calls.find(site=>site.id===row.site)?.operation==='intersection'))
  assert.ok(!receipt.sourceObservation!.bindings.some(row=>row.binding.members.includes('unused')))
  const first=outputs.find(row=>row.path.join('.')==='first.edge.end')!,second=outputs.find(row=>row.path.join('.')==='second.edge.end')!
  assert.ok(first&&second&&first.instance!==second.instance&&first.site===second.site)
  const consumer=sites.calls.find(site=>site.operation==='segment'&&site.file==='entry.ts')!
  assert.ok(referenceCopyExpressions(sites,snapshot,entry,auth(snapshot),'entry.ts',consumer.call.start,second,receipt.inputs).some(choice=>choice.expression==='second.edge.end'))
  const proposal=await prepareReferencePick(sites,snapshot,entry,auth(snapshot),consumer.id,'end','second.edge.end','2',pattern.selective)
  assert.ok(proposal?.pattern.selective)
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),proposal.authority)
  const next=await run(proposal.pattern)
  if(next.status!=='success')assert.fail(JSON.stringify(next))
  assert.ok(verifySelectiveReferenceProposal(pattern.selective!,proposal.pattern.selective!,receipt,next.demand!,proposal.edit,consumer,'end',second))
  assert.equal(verifySelectiveReferenceProposal(pattern.selective!,proposal.pattern.selective!,receipt,next.demand!,proposal.edit,consumer,'end',first),false)
  assert.deepEqual(result.canvasGeometry,next.canvasGeometry)
}))

test('private joined path read binds exact native primitive data and ordered hidden input occurrences',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,segment,bezier,join,onLine} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
  const a=point(0,0),b=point(10,0),c=point(20,0),d=point(25,-5)
  const hidden=segment(a,b),curve=bezier(b,c,{startAngle:90,startLength:5,endAngle:270,endLength:5})
  const reverseInput=segment(d,c)
  const path=join([hidden,curve,reverseInput])
  const alternate=join({paths:[segment(a,b),bezier(b,c,{startAngle:270,startLength:5,endAngle:90,endLength:5}),reverseInput]})
  const station=onLine(path,4)
  return {drawing:{a,b,c,d,path,station,alternate}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'private-complex-path-data',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const opts={canvasPreview:true,selective:true,selectiveObserveSource:true}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),opts)
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const run=(pattern:PreparedPattern)=>page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
  const result=await run(pattern)
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  const receipt=result.demand!,sites=pattern.selective!.sourceObservationSites!,outputs=observedSourceOutputs(receipt)!
  assert.ok(receipt.sourceObservation?.pathDataDigest&&validDemand(pattern.selective!,receipt,receipt.id,result.canvasGeometry!,result.value))
  const missing={...receipt.sourceObservation};delete missing.pathDataDigest
  assert.equal(validDemand(pattern.selective!,{...receipt,sourceObservation:missing},receipt.id,result.canvasGeometry!,result.value),false)
  assert.equal(validDemand(pattern.selective!,{...receipt,sourceObservation:{...receipt.sourceObservation,pathDataDigest:'0'.repeat(64)}},receipt.id,result.canvasGeometry!,result.value),false)
  const path=result.canvasGeometry!.find(row=>row.path.join('.')==='path')!,alternate=result.canvasGeometry!.find(row=>row.path.join('.')==='alternate')!
  assert.ok(path.kind==='joinedPath'&&alternate.kind==='joinedPath')
  assert.equal(path.length,alternate.length);assert.deepEqual(path.start,alternate.start);assert.deepEqual(path.end,alternate.end)
  assert.notDeepEqual(path.segments,alternate.segments)
  // Same public endpoint and length summary; only the Bezier interior is replaced.
  const replaced=result.canvasGeometry!.map(row=>row===path?{...path,segments:alternate.segments}:row)
  assert.ok(validCanvasGeometry(result.value,replaced),'same endpoints and measured length still satisfy ordinary transport shape')
  assert.equal(validDemand(pattern.selective!,receipt,receipt.id,replaced,result.value),false)
  const stationSite=sites.calls.find(site=>site.operation==='onLine')!,alternative=outputs.find(row=>row.path.join('.')==='alternate')!
  assert.ok(!outputs.some(row=>['hidden','curve','reverseInput'].includes(row.path.join('.'))),'hidden native inputs do not need display rows')
  const proposal=await prepareReferencePick(sites,snapshot,entry,auth(snapshot),stationSite.id,'path','alternate','2',pattern.selective)
  assert.ok(proposal?.pattern.selective)
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),proposal.authority)
  const next=await run(proposal.pattern)
  if(next.status!=='success')assert.fail(JSON.stringify(next))
  assert.ok(verifySelectiveReferenceProposal(pattern.selective!,proposal.pattern.selective!,receipt,next.demand!,proposal.edit,stationSite,'path',alternative))
  assert.deepEqual(next.canvasGeometry,result.canvasGeometry)
  const ordinary=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const full=await run(ordinary)
  if(full.status!=='success')assert.fail(JSON.stringify(full))
  assert.deepEqual(full.value,result.value);assert.deepEqual(full.canvasGeometry,result.canvasGeometry)
}))

test('private join witnesses reject substituted equal-summary hidden inputs and preserve repeated closed occurrence',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,segment,bezier,join} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
  const a=point(0,0),b=point(10,0),c=point(20,0)
  const high=bezier(a,b,{startAngle:0,endAngle:0,startLength:2,endLength:2,intermediates:[{point:point(5,3),angle:0,incoming:2,outgoing:2}]})
  const low=bezier(a,b,{startAngle:0,endAngle:0,startLength:2,endLength:2,intermediates:[{point:point(5,-3),angle:0,incoming:2,outgoing:2}]})
  const tail=segment(b,c),line=segment(a,b)
  const first=join([high,tail]),second=join([low,tail])
  const repeated=join([line,line],true)
  return {drawing:{first,second,repeated}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'private-joined-hidden-inputs',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true,selective:true,selectiveObserveSource:true})
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const result=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  const receipt=result.demand!,sites=pattern.selective!.sourceObservationSites!,observation=receipt.sourceObservation!
  const joins=sites.calls.filter(site=>site.operation==='join'),first=joins[0]!,second=joins[1]!,repeat=joins[2]!
  const one=observation.inspections.find(row=>row.target.site===first.id&&row.role==='paths[0]')!,two=observation.inspections.find(row=>row.target.site===second.id&&row.role==='paths[0]')!
  assert.deepEqual(one.value,two.value,'actual hidden paths have identical public summaries')
  const firstWork=receipt.work.find(row=>row.site===first.id)!,secondWork=receipt.work.find(row=>row.site===second.id)!
  const firstUse=receipt.inputs.find(row=>row.target.site===first.id&&row.role==='paths[0]')!,secondUse=receipt.inputs.find(row=>row.target.site===second.id&&row.role==='paths[0]')!
  assert.notEqual(firstUse.input?.site,secondUse.input?.site)
  // Alter both the ordinary use and the Work role witness consistently,
  // keeping the actual native result and public summaries unchanged.
  const altered={...receipt,inputs:receipt.inputs.map(row=>row===firstUse?{...row,input:secondUse.input!}:row),work:receipt.work.map(row=>row===firstWork?{...row,operands:[secondWork.operands[0]!,...row.operands.slice(1)]}:row)}
  assert.equal(validDemand(pattern.selective!,altered,receipt.id,result.canvasGeometry!,result.value),false)
  const repeats=receipt.inputs.filter(row=>row.target.site===repeat.id)
  assert.equal(repeats.length,2);assert.deepEqual(repeats[0]!.input,repeats[1]!.input)
  const closed=result.canvasGeometry!.find(row=>row.path.join('.')==='repeated')
  assert.ok(closed?.kind==='joinedPath'&&closed.closed&&closed.segments.length===2&&closed.start.x===0&&closed.end.x===0)
  const closedWork=receipt.work.find(row=>row.site===repeat.id)!
  assert.equal(validDemand(pattern.selective!,{...receipt,work:receipt.work.map(row=>row===closedWork?{...row,constructionChoices:[{role:'closed',value:false}]}:row)},receipt.id,result.canvasGeometry!,result.value),false)
  assert.equal(validDemand(pattern.selective!,{...receipt,inputs:receipt.inputs.filter(row=>row!==repeats[1])},receipt.id,result.canvasGeometry!,result.value),false)
}))

test('private extract retains literal and point boundary roles, native stations and interval data',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,segment,join,extract} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
  const a=point(0,0),b=point(10,0),c=point(10,10),d=point(20,10)
  const rail=join([segment(a,b),segment(b,c),segment(c,d)])
  const left=point(3,0),right=point(10,6),equal=point(10,6)
  const middle=extract(rail,left,right)
  const head=extract({source:rail,left:'start',right})
  const tail=extract(rail,left,'end')
  const full=extract(rail,'start','end')
  return {drawing:{rail,left,right,equal,middle,head,tail,full}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'private-interval-data',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const opts={canvasPreview:true,selective:true,selectiveObserveSource:true}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),opts)
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const run=(pattern:PreparedPattern)=>page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
  const result=await run(pattern)
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  const receipt=result.demand!,sites=pattern.selective!.sourceObservationSites!,outputs=observedSourceOutputs(receipt)!
  const results=result.canvasGeometry!.filter(row=>row.kind==='joinedPath'&&['middle','head','tail','full'].includes(row.path.join('.')))
  assert.deepEqual(results.map(row=>row.kind==='joinedPath'&&row.length),[13,16,27,30])
  const extracts=sites.calls.filter(site=>site.operation==='extract'),middle=extracts[0]!,head=extracts[1]!,rows=receipt.work.filter(row=>extracts.some(site=>site.id===row.site))
  assert.deepEqual(rows.map(row=>row.constructionChoices??[]),[[],[{role:'left',value:'start'}],[{role:'right',value:'end'}],[{role:'left',value:'start'},{role:'right',value:'end'}]])
  const stations=rows[0]!.extractionStations!
  assert.ok(stations.left.segmentIndex===0&&Math.abs(stations.left.t-.3)<1e-9&&stations.right.segmentIndex===1&&Math.abs(stations.right.t-.6)<1e-9)
  assert.equal(validDemand(pattern.selective!,{...receipt,work:receipt.work.map(row=>row===rows[0]?{...row,extractionStations:{...stations,right:{...stations.right,t:.7}}}:row)},receipt.id,result.canvasGeometry!,result.value),false)
  const changedValue=structuredClone(result.value) as {middle:{extractionStations:{right:{t:number}}}}
  changedValue.middle.extractionStations.right.t=.7
  assert.equal(validDemand(pattern.selective!,receipt,receipt.id,result.canvasGeometry!,changedValue),false)
  const right=outputs.find(row=>row.path.join('.')==='right')!,equal=outputs.find(row=>row.path.join('.')==='equal')!
  const proposal=await prepareReferencePick(sites,snapshot,entry,auth(snapshot),head.id,'right','equal','2',pattern.selective)
  assert.ok(proposal?.pattern.selective)
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),proposal.authority)
  const next=await run(proposal.pattern)
  if(next.status!=='success')assert.fail(JSON.stringify(next))
  assert.ok(verifySelectiveReferenceProposal(pattern.selective!,proposal.pattern.selective!,receipt,next.demand!,proposal.edit,head,'right',equal))
  assert.equal(verifySelectiveReferenceProposal(pattern.selective!,proposal.pattern.selective!,receipt,next.demand!,proposal.edit,head,'right',right),false)
  assert.deepEqual(result.canvasGeometry,next.canvasGeometry)
  assert.ok(middle)
  const ordinary=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const full=await run(ordinary)
  if(full.status!=='success')assert.fail(JSON.stringify(full))
  assert.deepEqual(full.value,result.value);assert.deepEqual(full.canvasGeometry,result.canvasGeometry)
}))

test('private extract protects interior Bezier primitives across a native joined boundary',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,segment,bezier,join,onLine,extract} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
  const a=point(0,0),b=point(10,0),c=point(20,0)
  const line=segment(a,b),curve=bezier(b,c,{startAngle:90,endAngle:270,startLength:10,endLength:10})
  const rail=join([line,curve]),left=point(4,0),mid=onLine(curve,{ratio:.5})
  const interval=extract(rail,left,mid)
  return {drawing:{rail,left,mid,interval}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'private-extracted-curve-interior',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const opts={canvasPreview:true,selective:true,selectiveObserveSource:true}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),opts)
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const run=(pattern:PreparedPattern)=>page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
  const result=await run(pattern)
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  const receipt=result.demand!,interval=result.canvasGeometry!.find(row=>row.path.join('.')==='interval')!
  assert.ok(interval.kind==='joinedPath'&&interval.segments.length===2&&interval.segments[0]?.kind==='line'&&interval.segments[1]?.kind==='bezier')
  const part=interval.segments[1]
  const modified=result.canvasGeometry!.map(row=>row===interval?{...interval,segments:[interval.segments[0]!,{...part,control1:{...part.control1,y:part.control1.y+1}}]}:row)
  assert.ok(validCanvasGeometry(result.value,modified),'modified interior retains structurally valid data-plane summary')
  assert.equal(validDemand(pattern.selective!,receipt,receipt.id,modified,result.value),false)
  const ordinary=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const full=await run(ordinary)
  if(full.status!=='success')assert.fail(JSON.stringify(full))
  assert.deepEqual(result.value,full.value);assert.deepEqual(result.canvasGeometry,full.canvasGeometry)
}))


test('hidden extract still requires exact complementary literal boundary witness without visible digest',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,segment,extract,onLine} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
  const a=point(0,0),b=point(10,0),right=point(8,0)
  const hidden=extract(segment(a,b),'start',right)
  const p=onLine(hidden,3)
  return {drawing:{p}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'private-hidden-extract',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true,selective:true,selectiveObserveSource:true})
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const result=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  const receipt=result.demand!,site=pattern.selective!.sourceObservationSites!.calls.find(site=>site.operation==='extract')!
  const work=receipt.work.find(row=>row.site===site.id)!
  assert.deepEqual(work.constructionChoices,[{role:'left',value:'start'}])
  assert.ok(!receipt.sourceObservation?.pathDataDigest)
  const missing={...work};delete missing.constructionChoices
  assert.equal(validDemand(pattern.selective!,{...receipt,work:receipt.work.map(row=>row===work?missing:row)},receipt.id,result.canvasGeometry!,result.value),false)
  assert.equal(validDemand(pattern.selective!,{...receipt,work:receipt.work.map(row=>row===work?{...row,constructionChoices:[{role:'right',value:'start'}]}:row)},receipt.id,result.canvasGeometry!,result.value),false)
}))

test('private reverse observes the actual path kind and center custody across native shapes',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,segment,polyline,bezier,arc,through,join,extract,reverse} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
  const a=point(0,0),b=point(10,0),c=point(10,10),d=point(0,10)
  const line=segment(a,b),twin=segment(a,b)
  const polygon=polyline([a,b,c,d],true)
  const curve=bezier(a,b,{startAngle:90,endAngle:270,startLength:5,endLength:5})
  const circle=arc(a,5,{startAngle:0,endAngle:180})
  const generated=through(point(5,0),point(0,5),point(-5,0),{startAngle:0,endAngle:180})
  const joined=join([line,segment(b,c)])
  const interval=extract(joined,point(2,0),point(10,7))
  const rline=reverse(line),rpoly=reverse(polygon),rbez=reverse(curve),rarc=reverse(circle),rthrough=reverse(generated),rjoin=reverse(joined),rextract=reverse(interval)
  return {drawing:{a,b,c,d,line,twin,polygon,curve,circle,generated,joined,interval,rline,rpoly,rbez,rarc,rthrough,rjoin,rextract}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'private-dynamic-reverse',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true,selective:true,selectiveObserveSource:true})
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const run=(pattern:PreparedPattern)=>page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
  const result=await run(pattern)
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  const receipt=result.demand!,sites=pattern.selective!.sourceObservationSites!,outputs=observedSourceOutputs(receipt)!
  const reverses=sites.calls.filter(site=>site.operation==='reverse')
  const kinds=receipt.work.filter(row=>reverses.some(site=>site.id===row.site)).map(row=>row.origin.pathKind)
  assert.deepEqual(kinds,['segment','polyline','bezier','arc','arc','joinedPath','joinedPath'])
  const out=(name:string)=>outputs.find(row=>row.path.join('.')===name)!
  assert.equal(out('rarc.center').site,out('a').site)
  // A reverse may retain a raw arc center or generate a derived one,
  // according to the actual native route; its source is not the coincident a.
  assert.notEqual(out('rthrough.center').site,out('a').site)
  const bez=result.canvasGeometry!.find(row=>row.path.join('.')==='rbez')!
  assert.ok(bez.kind==='bezier')
  const modified=result.canvasGeometry!.map(row=>row===bez?{...bez,segments:bez.segments.map((segment,index)=>index?segment:{...segment,control1:{...segment.control1,x:segment.control1.x+1}})}:row)
  assert.equal(validDemand(pattern.selective!,receipt,receipt.id,modified,result.value),false)
  const target=reverses[0]!,twin=out('twin'),line=out('line')
  const proposal=await prepareReferencePick(sites,snapshot,entry,auth(snapshot),target.id,'path','twin','2',pattern.selective)
  assert.ok(proposal?.pattern.selective)
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),proposal.authority)
  const next=await run(proposal.pattern)
  if(next.status!=='success')assert.fail(JSON.stringify(next))
  assert.ok(verifySelectiveReferenceProposal(pattern.selective!,proposal.pattern.selective!,receipt,next.demand!,proposal.edit,target,'path',twin))
  assert.equal(verifySelectiveReferenceProposal(pattern.selective!,proposal.pattern.selective!,receipt,next.demand!,proposal.edit,target,'path',line),false)
  assert.deepEqual(next.canvasGeometry,result.canvasGeometry)
  const ordinary=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const full=await run(ordinary)
  if(full.status!=='success')assert.fail(JSON.stringify(full))
  assert.deepEqual(full.value,result.value);assert.deepEqual(full.canvasGeometry,result.canvasGeometry)
}))

test('private reverse public centers follow exact concrete native kind and supplied or generated Point owner',()=>withSourceWorker(async page=>{
  const piece=`import {definePart,point,segment,arc,through,reverse,type Point} from '@nuinuicad/sdk'
export const Piece=definePart({draw:({anchor}:{anchor:Point})=>{
  const ring=arc(anchor,5,{startAngle:0,endAngle:180}),rev=reverse(ring)
  const generated=through(point(5,0),point(0,5),point(-5,0),{startAngle:0,endAngle:180}),gen=reverse(generated)
  const straight=reverse(segment(anchor,point(10,0)))
  return {drawing:{rev,gen,straight},refs:{rev,gen,straight,center:rev.center}}
}})`
  const text=`import {canvas,definePart,point,segment} from '@nuinuicad/sdk'
import {Piece} from './piece.ts'
const Drawing=definePart({draw:()=>{
  const base=point(0,0),equal=point(0,0),first=Piece({anchor:base}),second=Piece({anchor:equal})
  const a=segment(point(3,4),first.rev.center),b=segment(point(5,4),second.rev.center),c=segment(point(7,4),first.gen.center)
  return {drawing:{base,equal,first,second,a,b,c}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'private-reverse-center-owners',revision:'1',dependencies:[],files:[{path:'entry.ts',text},{path:'piece.ts',text:piece}]}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true,selective:true,selectiveObserveSource:true})
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const run=(pattern:PreparedPattern)=>page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
  const result=await run(pattern)
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  const receipt=result.demand!,sites=pattern.selective!.sourceObservationSites!,outputs=observedSourceOutputs(receipt)!
  const out=(name:string)=>outputs.find(row=>row.path.join('.')===name)!
  assert.equal(out('first.rev.center').site,out('base').site);assert.equal(out('second.rev.center').site,out('equal').site)
  assert.notEqual(out('first.gen.center').site,out('base').site)
  assert.ok(!receipt.sourceObservation!.bindings.some(row=>row.binding.members.join('.')==='straight.center'))
  const firstCenter=out('first.rev.center'),secondCenter=out('second.rev.center')
  const consumer=sites.calls.find(site=>site.operation==='segment'&&site.file==='entry.ts')!
  const choices=referenceCopyExpressions(sites,snapshot,entry,auth(snapshot),'entry.ts',consumer.call.start,secondCenter,receipt.inputs).map(choice=>choice.expression)
  assert.ok(choices.includes('second.rev.center')&&!choices.includes('first.rev.center'))
  const proposal=await prepareReferencePick(sites,snapshot,entry,auth(snapshot),consumer.id,'end','second.rev.center','2',pattern.selective)
  assert.ok(proposal?.pattern.selective)
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),proposal.authority)
  const next=await run(proposal.pattern)
  if(next.status!=='success')assert.fail(JSON.stringify(next))
  assert.ok(verifySelectiveReferenceProposal(pattern.selective!,proposal.pattern.selective!,receipt,next.demand!,proposal.edit,consumer,'end',secondCenter))
  assert.equal(verifySelectiveReferenceProposal(pattern.selective!,proposal.pattern.selective!,receipt,next.demand!,proposal.edit,consumer,'end',firstCenter),false)
  assert.deepEqual(result.canvasGeometry,next.canvasGeometry)
}))

test('private reverse preserves actual near-closed and signed-zero physical polyline seams through hidden double reversal',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,polyline,reverse} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
  const a=point(-0,0),b=point(5,0),c=point(0,5),near=point(5e-10,0),signed=point(0,0)
  const original=polyline([a,b,c,near],true),signedOriginal=polyline([a,b,c,signed],true)
  const r=reverse(original),rr=reverse({path:r}),s=reverse(signedOriginal),ss=reverse(s)
  return {drawing:{rr,s,ss}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'private-reverse-polyline-seam',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true,selective:true,selectiveObserveSource:true})
  const run=async(pattern:PreparedPattern)=>{await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot));return page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})}
  const result=await run(pattern),ordinary=await run(await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true}))
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  if(ordinary.status!=='success')assert.fail(JSON.stringify(ordinary))
  assert.deepEqual(result.value,ordinary.value);assert.deepEqual(result.canvasGeometry,ordinary.canvasGeometry)
  const receipt=result.demand!,row=receipt.work.find(w=>w.reversePolylineSeam&&w.reversePolylineSeam.sourceEnd.x===5e-10)!
  assert.ok(row?.reversePolylineSeam?.closed&&Object.is(row.reversePolylineSeam.resultEnd.x,-0))
  const rejected=(mutate:(workRow:typeof row)=>void)=>{const altered=structuredClone(receipt),selected=altered.work.find(w=>w.site===row.site&&w.instance===row.instance)!;mutate(selected);assert.equal(validDemand(pattern.selective!,altered,altered.id,result.canvasGeometry!,result.value),false)}
  rejected(w=>{delete w.reversePolylineSeam})
  rejected(w=>{w.reversePolylineSeam={...w.reversePolylineSeam!,sourceEnd:{x:-0,y:0}}})
  rejected(w=>{w.reversePolylineSeam={...w.reversePolylineSeam!,resultEnd:{x:0,y:0}}})
  rejected(w=>{w.reversePolylineSeam={...w.reversePolylineSeam!,closed:false}})
  rejected(w=>{Object.defineProperty(w,'reversePolylineSeam',{enumerable:true,get(){assert.fail('Do not invoke untrusted seam accessor')}})})
  rejected(w=>{Object.defineProperty(w.reversePolylineSeam!,Symbol('extra'),{value:1})})
  rejected(w=>{Object.defineProperty(w.reversePolylineSeam!.sourceEnd,'x',{enumerable:true,get(){assert.fail('Do not invoke untrusted physical endpoint accessor')}})})

}))

test('private offsetLine retains native ordered sources and option evidence through hidden and reversed retained paths',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,segment,offsetLine,reverse,join,extract} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
  const a=point(0,0),b=point(10,0),c=point(10,10),d=point(0,10)
  const line=segment(a,b),twin=segment(a,b),side=segment(b,c),top=segment(c,d),end=segment(d,a)
  const seam=offsetLine([line,side],2)
  const closed=offsetLine({sources:[line,side,top,end],distance:1,side:'left',closed:true,suppressTrimWarnings:true})
  const flipped=reverse(seam),twice=reverse(flipped)
  const assembled=join([twice])
  return {drawing:{a,b,c,d,line,twin,closed,flipped,twice,assembled}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'private-offset-line',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true,selective:true,selectiveObserveSource:true})
  const run=async(pattern:PreparedPattern)=>{await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot));return page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})}
  const result=await run(pattern),ordinary=await run(await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true}))
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  if(ordinary.status!=='success')assert.fail(JSON.stringify(ordinary))
  assert.deepEqual(result.value,ordinary.value);assert.deepEqual(result.canvasGeometry,ordinary.canvasGeometry)
  const receipt=result.demand!,sites=pattern.selective!.sourceObservationSites!
  const calls=sites.calls.filter(c=>c.operation==='offsetLine'),closed=receipt.work.find(row=>row.site===calls[1]!.id)!
  assert.deepEqual(closed.constructionNumbers,[{role:'distance',value:1}])
  assert.deepEqual(closed.constructionChoices,[{role:'side',value:'left'},{role:'closed',value:true},{role:'suppressTrimWarnings',value:true}])
  const mutate=(change:(row:typeof closed)=>void)=>{
    const altered=structuredClone(receipt),target=altered.work.find(r=>r.site===closed.site&&r.instance===closed.instance)!
    change(target);assert.equal(validDemand(pattern.selective!,altered,altered.id,result.canvasGeometry!,result.value),false)
  }
  mutate(row=>{row.constructionChoices=row.constructionChoices!.map(c=>c.role==='closed'?{...c,value:false}:c)})
  mutate(row=>{row.constructionNumbers=[{role:'distance',value:2}]})
  const altered=structuredClone(receipt)
  const target=altered.sourceObservation!.inspections.find(row=>row.target.site===closed.site&&row.role==='result')!
  assert.equal(target.offsetSources?.length,4)
  Object.assign(target,{offsetSources:[...target.offsetSources!].reverse()})
  assert.equal(validDemand(pattern.selective!,altered,altered.id,result.canvasGeometry!,result.value),false)
  const outputs=observedSourceOutputs(receipt)!,twin=outputs.find(row=>row.path.join('.')==='twin')!,original=outputs.find(row=>row.path.join('.')==='line')!
  const proposal=await prepareReferencePick(sites,snapshot,entry,auth(snapshot),calls[0]!.id,'sources[0]','twin','2',pattern.selective)
  assert.ok(proposal?.pattern.selective)
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),proposal.authority)
  const next=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:proposal.pattern,wasm:wasmBase64})
  if(next.status!=='success')assert.fail(JSON.stringify(next))
  assert.ok(verifySelectiveReferenceProposal(pattern.selective!,proposal.pattern.selective!,receipt,next.demand!,proposal.edit,calls[0]!,'sources[0]',twin))
  assert.equal(verifySelectiveReferenceProposal(pattern.selective!,proposal.pattern.selective!,receipt,next.demand!,proposal.edit,calls[0]!,'sources[0]',original),false)
  assert.deepEqual(next.canvasGeometry,result.canvasGeometry)

}))

test('private extendTrim observes exact endpoint choices and actual retained, joined, Bezier, segment and arc result kinds',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,segment,arc,bezier,offsetLine,join,extract,reverse,extendTrim} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
  const a=point(0,0),b=point(10,0),cut=point(8,0),same=point(8,0),more=point(12,0)
  const base=segment(a,b),rail=join([base]),curve=bezier(a,b,{startAngle:0,startLength:3,endAngle:0,endLength:3})
  const circle=arc(a,5,{startAngle:0,endAngle:180}),arcTarget=point(0,5)
  const seam=offsetLine([base],2,{side:'left'}),seamTarget=point(8,2)
  const line=extendTrim(base,'end',cut),curveEdit=extendTrim(curve,{endpoint:'end',target:more}),railEdit=extendTrim({source:rail,endpoint:'end',target:cut})
  const arcEdit=extendTrim(circle,'end',arcTarget),seamEdit=extendTrim(seam,'end',seamTarget)
  const doubled=reverse(reverse(seamEdit))
  return {drawing:{a,b,cut,same,base,line,curveEdit,railEdit,arcEdit,seamEdit,doubled}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'private-extend-trim',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true,selective:true,selectiveObserveSource:true})
  const run=async(pattern:PreparedPattern)=>{await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot));return page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})}
  const result=await run(pattern),ordinary=await run(await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true}))
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  if(ordinary.status!=='success')assert.fail(JSON.stringify(ordinary))
  assert.deepEqual(result.value,ordinary.value);assert.deepEqual(result.canvasGeometry,ordinary.canvasGeometry)
  const receipt=result.demand!,sites=pattern.selective!.sourceObservationSites!
  const calls=sites.calls.filter(call=>call.operation==='extendTrim')
  const kinds=receipt.work.filter(row=>calls.some(call=>call.id===row.site)).map(row=>row.origin.pathKind)
  assert.deepEqual(kinds,['segment','bezier','joinedPath','arc','offsetLine'])
  const mutate=(change:(row:DemandReceipt['work'][number])=>void)=>{
    const altered=structuredClone(receipt),target=altered.work.find(r=>r.site===calls[0]!.id)!
    change(target);assert.equal(validDemand(pattern.selective!,altered,altered.id,result.canvasGeometry!,result.value),false)
  }
  mutate(row=>{row.constructionChoices=[{role:'endpoint',value:'start'}]})
  mutate(row=>{delete row.constructionChoices})
  const altered=structuredClone(receipt)
  const target=altered.sourceObservation!.inspections.find(row=>row.target.site===calls[0]!.id&&row.role==='result')!
  assert.equal(target.endpointSources?.length,2)
  Object.assign(target,{endpointSources:[...target.endpointSources!].reverse()})
  assert.equal(validDemand(pattern.selective!,altered,altered.id,result.canvasGeometry!,result.value),false)
  const outputs=observedSourceOutputs(receipt)!,same=outputs.find(row=>row.path.join('.')==='same')!,cut=outputs.find(row=>row.path.join('.')==='cut')!
  const proposal=await prepareReferencePick(sites,snapshot,entry,auth(snapshot),calls[0]!.id,'target','same','2',pattern.selective)
  assert.ok(proposal?.pattern.selective)
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),proposal.authority)
  const next=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:proposal.pattern,wasm:wasmBase64})
  if(next.status!=='success')assert.fail(JSON.stringify(next))
  assert.ok(verifySelectiveReferenceProposal(pattern.selective!,proposal.pattern.selective!,receipt,next.demand!,proposal.edit,calls[0]!,'target',same))
  assert.equal(verifySelectiveReferenceProposal(pattern.selective!,proposal.pattern.selective!,receipt,next.demand!,proposal.edit,calls[0]!,'target',cut),false)
  assert.deepEqual(next.canvasGeometry,result.canvasGeometry)

}))

test('private extendTrim public arc centers keep the generated concrete Part occurrence',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,arc,extendTrim,offset,type Point} from '@nuinuicad/sdk'
const Piece=definePart({draw:({center}:{center:Point})=>{
  const circle=arc(center,5,{startAngle:0,endAngle:180})
  const cut=extendTrim(circle,'end',point(0,5))
  return {drawing:{cut},refs:{cut}}
}})
const Drawing=definePart({draw:()=>{
  const a=point(0,0),b=point(0,0),first=Piece({center:a}),second=Piece({center:b})
  const p=offset(first.cut.center,1,0),q=offset(second.cut.center,1,0)
  return {drawing:{first,second,p,q}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'private-extend-trim-centers',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true,selective:true,selectiveObserveSource:true})
  const run=async(pattern:PreparedPattern)=>{await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot));return page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})}
  const result=await run(pattern),ordinary=await run(await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true}))
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  if(ordinary.status!=='success')assert.fail(JSON.stringify(ordinary))
  assert.deepEqual(result.value,ordinary.value);assert.deepEqual(result.canvasGeometry,ordinary.canvasGeometry)
  const outputs=observedSourceOutputs(result.demand!)!
  const first=outputs.find(row=>row.path.join('.')==='first.cut.center')!,second=outputs.find(row=>row.path.join('.')==='second.cut.center')!
  assert.ok(first&&second&&first.instance!==second.instance)
  assert.equal(first.projection,'center');assert.equal(second.projection,'center')
}))

test('private generated endpoint arc centers feed fixed Point constructions with exact native custody',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,arc,extendTrim,between,polarLine} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
  const a=point(0,0),b=point(10,0),same=point(0,0)
  const original=arc(a,5,{startAngle:0,endAngle:180})
  const cut=extendTrim(original,'end',point(0,5))
  const midpoint=between(cut.center,b,{ratio:.5}),ray=polarLine(cut.center,0,2),extra=between(same,b,{ratio:.5})
  return {drawing:{a,b,same,cut,midpoint,ray,extra}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'private-extend-center-use',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true,selective:true,selectiveObserveSource:true})
  const run=async(pattern:PreparedPattern)=>{await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot));return page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})}
  const result=await run(pattern),ordinary=await run(await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true}))
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  if(ordinary.status!=='success')assert.fail(JSON.stringify(ordinary))
  assert.deepEqual(result.value,ordinary.value);assert.deepEqual(result.canvasGeometry,ordinary.canvasGeometry)
  const receipt=result.demand!,sites=pattern.selective!.sourceObservationSites!,outputs=observedSourceOutputs(receipt)!
  const center=outputs.find(row=>row.path.join('.')==='cut.center')!,same=outputs.find(row=>row.path.join('.')==='same')!
  const between=sites.calls.find(call=>call.operation==='between')!,polar=sites.calls.find(call=>call.operation==='polarLine')!
  for(const operation of [between,polar]){
    const actual=receipt.inputs.find(use=>use.target.site===operation.id&&use.role==='start')!
    assert.equal(actual.input?.site,center.site);assert.equal(actual.input?.projection,'center')
    const altered=structuredClone(receipt)
    const inspection=altered.sourceObservation!.inspections.find(row=>row.target.site===operation.id&&row.role==='result')!
    const roster=operation.operation==='between'?'betweenSources':'polarLineSources'
    const origin={site:same.site,instance:same.instance,ordinal:same.ordinal,frames:same.frames,projection:same.projection}
    Object.assign(inspection,{[roster]:[origin,...inspection[roster]!.slice(1)]})
    assert.equal(validDemand(pattern.selective!,altered,altered.id,result.canvasGeometry!,result.value),false)
  }
  const extra=sites.calls.filter(call=>call.operation==='between')[1]!
  const scope=prepareReferencePickResolver(sites,snapshot,entry,auth(snapshot),extra.id,'start',pattern.selective)
  assert.ok(scope?.([center],receipt.inputs)[0]?.choices.some(choice=>choice.expression==='cut.center'))
  assert.equal(prepareReferencePickResolver(sites,snapshot,entry,auth(snapshot),extra.id,'start')?.([center],receipt.inputs).length,0)
  const proposal=await prepareReferencePick(sites,snapshot,entry,auth(snapshot),extra.id,'start','cut.center','2',pattern.selective)
  assert.ok(proposal?.pattern.selective)
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),proposal.authority)
  const next=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:proposal.pattern,wasm:wasmBase64})
  if(next.status!=='success')assert.fail(JSON.stringify(next))
  assert.ok(verifySelectiveReferenceProposal(pattern.selective!,proposal.pattern.selective!,receipt,next.demand!,proposal.edit,extra,'start',center))
  assert.equal(verifySelectiveReferenceProposal(pattern.selective!,proposal.pattern.selective!,receipt,next.demand!,proposal.edit,extra,'start',same),false)
  const alternative=prepareReferencePickResolver(sites,snapshot,entry,auth(snapshot),between.id,'start',pattern.selective)
  assert.ok(alternative?.([same],receipt.inputs)[0]?.choices.some(choice=>choice.expression==='same'))
  const replacement=await prepareReferencePick(sites,snapshot,entry,auth(snapshot),between.id,'start','same','3',pattern.selective)
  assert.ok(replacement?.pattern.selective)
  await page.evaluate(a=>window.patternTest.reset(a,5000),replacement.authority)
  const replaced=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:replacement.pattern,wasm:wasmBase64})
  if(replaced.status!=='success')assert.fail(JSON.stringify(replaced))
  assert.ok(verifySelectiveReferenceProposal(pattern.selective!,replacement.pattern.selective!,receipt,replaced.demand!,replacement.edit,between,'start',same))
  const updated=observedSourceOutputs(replaced.demand!)!
  assert.ok(verifyPrivateReferenceTransportProposal(pattern.selective!,replacement.pattern.selective!,replacement.edit,between,'start',same,receipt.inputs,updated,replaced.demand!.inputs))
  assert.equal(verifyPrivateReferenceTransportProposal(pattern.selective!,replacement.pattern.selective!,replacement.edit,between,'start',center,receipt.inputs,updated,replaced.demand!.inputs),false)
  assert.equal(verifyReferenceProposal(sites,replacement.pattern.selective!.sourceObservationSites!,replacement.edit,between,'start',same,receipt.inputs,updated,replaced.demand!.inputs),false)


}))

test('private split direct pair line and raw arc preserve actual member identities',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,segment,arc,split} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
  const a=point(0,0),b=point(10,0),cut=point(4,0)
  const source=segment(a,b),halves=split(source,cut)
  const circle=arc(a,5,{startAngle:0,endAngle:180}),arcHalves=split(circle,point(0,5))
  const consumer=segment(b,cut)
  return {drawing:{a,b,cut,source,halves,arcHalves,consumer}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'private-split-direct',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true,selective:true,selectiveObserveSource:true})
  const run=async(pattern:PreparedPattern)=>{await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot));return page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})}
  const result=await run(pattern),ordinary=await run(await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true}))
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  if(ordinary.status!=='success')assert.fail(JSON.stringify(ordinary))
  assert.deepEqual(result.value,ordinary.value);assert.deepEqual(result.canvasGeometry,ordinary.canvasGeometry)
  const outputs=observedSourceOutputs(result.demand!)!,a=outputs.find(row=>row.path.join('.')==='a')!
  const near=outputs.find(row=>row.path.join('.')==='halves.near')!,far=outputs.find(row=>row.path.join('.')==='halves.far')!
  assert.ok(near&&far&&near.splitId!==far.splitId)
  for(const name of ['arcHalves.near.center','arcHalves.far.center']){
    const actual=outputs.find(row=>row.path.join('.')===name)!
    assert.ok(actual&&actual.site===a.site&&actual.instance===a.instance)
  }
  const receipt=result.demand!,sites=pattern.selective!.sourceObservationSites!
  const center=outputs.find(row=>row.path.join('.')==='arcHalves.near.center')!
  const target=sites.calls.filter(call=>call.operation==='segment').at(-1)!
  const resolver=prepareReferencePickResolver(sites,snapshot,entry,auth(snapshot),target.id,'end',pattern.selective)
  assert.ok(resolver?.([center],receipt.inputs)[0]?.choices.some(choice=>choice.expression==='arcHalves.near.center'))
  const proposal=await prepareReferencePick(sites,snapshot,entry,auth(snapshot),target.id,'end','arcHalves.near.center','2',pattern.selective)
  assert.ok(proposal?.pattern.selective)
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),proposal.authority)
  const next=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:proposal.pattern,wasm:wasmBase64})
  if(next.status!=='success')assert.fail(JSON.stringify(next))
  assert.ok(verifySelectiveReferenceProposal(pattern.selective!,proposal.pattern.selective!,receipt,next.demand!,proposal.edit,target,'end',center))

}))

test('private split public one-member and pair aliases preserve actual Part instance and do not force unrelated refs',()=>withSourceWorker(async page=>{
  const piece=`import {definePart,point,offset,segment,split,type Point} from '@nuinuicad/sdk'
export const Piece=definePart({draw:({base}:{base:Point})=>{
  const end=offset(base,10,0),source=segment(base,end),at=offset(base,4,0)
  const pair=split(source,at)
  return {drawing:{half:pair.near},refs:{selected:pair.far,container:pair,bad:point(99,99)}}
}})`
  const text=`import {canvas,definePart,point,reverse} from '@nuinuicad/sdk'
import {Piece} from './piece.ts'
const Drawing=definePart({draw:()=>{
 const first=Piece({base:point(0,0)}),second=Piece({base:point(0,0)})
 const near=reverse(first.selected),far=reverse(second.container.far)
 return {drawing:{first,second,near,far}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'private-split-public',revision:'1',dependencies:[],files:[{path:'entry.ts',text},{path:'piece.ts',text:piece}]}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true,selective:true,selectiveObserveSource:true})
  const run=async(pattern:PreparedPattern,snapshot:PatternSnapshot)=>{await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot));return page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})}
  const result=await run(pattern,snapshot),ordinary=await run(await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true}),snapshot)
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  if(ordinary.status!=='success')assert.fail(JSON.stringify(ordinary))
  assert.deepEqual(result.value,ordinary.value);assert.deepEqual(result.canvasGeometry,ordinary.canvasGeometry)
  const hidden={...snapshot,revision:'2',files:[{path:'entry.ts',text},{path:'piece.ts',text:piece.replace('point(99,99)','point(0/0,0)')}]}
  const resultHidden=await run(await preparePattern(hidden,entry,auth(hidden),{canvasPreview:true,selective:true,selectiveObserveSource:true}),hidden)
  if(resultHidden.status!=='success')assert.fail(JSON.stringify(resultHidden))
  assert.deepEqual(resultHidden.canvasGeometry,result.canvasGeometry)
  const outputs=observedSourceOutputs(result.demand!)!
  const first=outputs.find(row=>row.path.join('.')==='first.half')!,second=outputs.find(row=>row.path.join('.')==='second.half')!
  assert.ok(first&&second&&first.instance!==second.instance)
  assert.ok(result.demand!.sourceObservation!.bindings.some(row=>row.binding.members.join('.')==='selected'&&row.origin.instance===first.instance&&row.origin.projection==='far'))
  assert.ok(result.demand!.sourceObservation!.bindings.some(row=>row.binding.members.join('.')==='container.far'&&row.origin.instance===second.instance&&row.origin.projection==='far'))
  assert.ok(!result.demand!.sourceObservation!.bindings.some(row=>row.binding.members.includes('bad')))
}))

test('private split certified arc centers preserve distinct generated identities and fixed construction use',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,arc,extendTrim,split,between} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
  const a=point(0,0),b=point(10,0)
  const circle=extendTrim(arc(a,5,{startAngle:0,endAngle:180}),'end',point(0,5))
  const pair=split(circle,point(3,4))
  const p=between(pair.near.center,b,{ratio:.5}),q=between(pair.far.center,b,{ratio:.5})
  return {drawing:{a,b,circle,pair,p,q}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'private-split-certified-centers',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true,selective:true,selectiveObserveSource:true})
  const run=async(pattern:PreparedPattern)=>{await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot));return page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})}
  const result=await run(pattern),ordinary=await run(await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true}))
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  if(ordinary.status!=='success')assert.fail(JSON.stringify(ordinary))
  assert.deepEqual(result.value,ordinary.value)
  // Private transport adds actual generated-center object IDs; ordinary
  // geometry has the same positions but no pairOccurrence for those IDs.
  assert.deepEqual(result.canvasGeometry!.map(row=>{
    if(row.path.join('.')!=='pair.near.center'&&row.path.join('.')!=='pair.far.center')return row
    const copy:CanvasGeometry&{pairOccurrence?:string}={...row};delete copy.pairOccurrence;return copy
  }),ordinary.canvasGeometry)
  const outputs=observedSourceOutputs(result.demand!)!
  const near=outputs.find(row=>row.path.join('.')==='pair.near.center')!,far=outputs.find(row=>row.path.join('.')==='pair.far.center')!
  assert.ok(near&&far&&near.splitId!==far.splitId&&near.member!==far.member)
  const swapped=structuredClone(result.demand!)
  const wrongBinding=swapped.sourceObservation!.bindings.find(row=>row.binding.members.join('.')==='near.center')!
  assert.ok(wrongBinding)
  const farOrigin=swapped.work.flatMap(row=>row.members??[]).find(row=>row.projection==='center'&&row.splitId===far.splitId)!
  Object.assign(wrongBinding,{origin:farOrigin})
  assert.equal(validDemand(pattern.selective!,swapped,swapped.id,result.canvasGeometry!,result.value),false)
  const receipt=result.demand!,sites=pattern.selective!.sourceObservationSites!
  const target=sites.calls.find(row=>row.operation==='between')!
  const resolver=prepareReferencePickResolver(sites,snapshot,entry,auth(snapshot),target.id,'start',pattern.selective)
  assert.ok(resolver?.([far],receipt.inputs)[0]?.choices.some(row=>row.expression==='pair.far.center'))
  const proposal=await prepareReferencePick(sites,snapshot,entry,auth(snapshot),target.id,'start','pair.far.center','2',pattern.selective)
  assert.ok(proposal?.pattern.selective)
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),proposal.authority)
  const next=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:proposal.pattern,wasm:wasmBase64})
  if(next.status!=='success')assert.fail(JSON.stringify(next))
  assert.ok(verifySelectiveReferenceProposal(pattern.selective!,proposal.pattern.selective!,receipt,next.demand!,proposal.edit,target,'start',far))
  assert.equal(verifySelectiveReferenceProposal(pattern.selective!,proposal.pattern.selective!,receipt,next.demand!,proposal.edit,target,'start',near),false)

}))

test('private split retains native polyline, Bezier, joined and offset members with open interval reversal',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,polyline,bezier,segment,join,offsetLine,split,reverse} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
  const a=point(0,0),b=point(10,0),c=point(10,10),d=point(0,10),cut=point(4,0)
  const l=segment(a,b),r=segment(b,c)
  const open=polyline([a,b,c]),closed=polyline([a,b,c,d],true)
  const curve=bezier(a,b,{startAngle:0,startLength:3,endAngle:0,endLength:3})
  const joined=join([l,r]),seam=offsetLine([l],2,{side:'left'})
  const openPair=split(open,cut),closedPair=split(closed,cut),bezPair=split(curve,cut),joinPair=split(joined,cut),offsetPair=split(seam,point(4,2))
  const flipped=reverse(closedPair.near)
  return {drawing:{openPair,closedPair,bezPair,joinPair,offsetPair,flipped}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'private-split-native-kinds',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true,selective:true,selectiveObserveSource:true})
  const run=async(pattern:PreparedPattern)=>{await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot));return page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})}
  const result=await run(pattern),ordinary=await run(await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true}))
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  if(ordinary.status!=='success')assert.fail(JSON.stringify(ordinary))
  assert.deepEqual(result.value,ordinary.value);assert.deepEqual(result.canvasGeometry,ordinary.canvasGeometry)
}))

test('private edge and corner preserve actual independent member and generated arc ownership',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,segment,edge,corner,split,onLine,between} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
  const a=point(0,0),b=point(20,0),base=segment(a,b),twin=segment(a,b)
  const side=segment(point(20,-4),point(20,20))
  const joint=edge(base,'end',side,'start')
  const round=corner(base,side,{endpoint1:'end',endpoint2:'start',radius:3})
  const rounded=round.first
  const halves=split(round.arc,onLine(round.arc,1))
  const mark=between(halves.far.center,b,{ratio:.5})
  return {drawing:{a,b,base,twin,side,joint,round,rounded,halves,mark}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'private-edge-corner',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true,selective:true,selectiveObserveSource:true})
  const run=async(pattern:PreparedPattern)=>{await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot));return page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})}
  const result=await run(pattern),ordinary=await run(await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true}))
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  if(ordinary.status!=='success')assert.fail(JSON.stringify(ordinary))
  assert.deepEqual(result.value,ordinary.value)
  assert.deepEqual(result.canvasGeometry!.map(row=>{
    if(row.path.join('.')!=='halves.near.center'&&row.path.join('.')!=='halves.far.center')return row
    const copy:CanvasGeometry&{pairOccurrence?:string}={...row};delete copy.pairOccurrence;return copy
  }),ordinary.canvasGeometry)
  const outputs=observedSourceOutputs(result.demand!)!,intersection=outputs.find(row=>row.path.join('.')==='joint.intersection')!,arc=outputs.find(row=>row.path.join('.')==='round.arc')!,center=outputs.find(row=>row.path.join('.')==='round.arc.center')!
  assert.ok(intersection?.projection==='intersection'&&arc?.projection==='arc'&&center?.projection==='arc.center')
  const receipt=result.demand!,sites=pattern.selective!.sourceObservationSites!,twin=outputs.find(row=>row.path.join('.')==='twin')!,base=outputs.find(row=>row.path.join('.')==='base')!
  for(const operation of ['edge','corner']){
    const target=sites.calls.find(call=>call.operation===operation)!
    const proposal=await prepareReferencePick(sites,snapshot,entry,auth(snapshot),target.id,'line1','twin','2-'+operation,pattern.selective)
    assert.ok(proposal?.pattern.selective)
    await page.evaluate(a=>window.patternTest.reset(a,5000),proposal.authority)
    const next=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:proposal.pattern,wasm:wasmBase64})
    if(next.status!=='success')assert.fail(JSON.stringify(next))
    assert.ok(verifySelectiveReferenceProposal(pattern.selective!,proposal.pattern.selective!,receipt,next.demand!,proposal.edit,target,'line1',twin))
    assert.equal(verifySelectiveReferenceProposal(pattern.selective!,proposal.pattern.selective!,receipt,next.demand!,proposal.edit,target,'line1',base),false)
  }
  const bad=structuredClone(receipt),edge=bad.work.find(row=>row.site===sites.calls.find(call=>call.operation==='edge')!.id)!
  edge.constructionChoices=edge.constructionChoices!.map(choice=>choice.role==='endpoint1'?{...choice,value:'start'}:choice)
  assert.equal(validDemand(pattern.selective!,bad,bad.id,result.canvasGeometry!,result.value),false)

}))

test('private edge and corner retain mixed retained and ordinary paths and cold hidden siblings',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,segment,offsetLine,edge,corner,split,onLine,reverse,extract} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
  const base=segment(point(0,0),point(20,0)),seam=offsetLine([base],1)
  const side=segment(point(20,-4),point(20,20))
  const meet=edge(seam,'end',side,'start')
  const round=corner(meet.first,'end',meet.second,'start',3)
  const halves=split(round.first,onLine(round.first,4))
  const back=reverse(halves.far),section=extract(round.second,'start','end'),mid=onLine(round.arc,1)
  return {drawing:{back,section,mid,center:round.arc.center,hit:meet.intersection}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'private-pair-mixed',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true,selective:true,selectiveObserveSource:true})
  const run=async(pattern:PreparedPattern)=>{await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot));return page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})}
  const result=await run(pattern),ordinary=await run(await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true}))
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  if(ordinary.status!=='success')assert.fail(JSON.stringify(ordinary))
  assert.deepEqual(result.value,ordinary.value);assert.deepEqual(result.canvasGeometry,ordinary.canvasGeometry)
  const receipt=result.demand!,sites=pattern.selective!.sourceObservationSites!,corner=sites.calls.find(call=>call.operation==='corner')!
  const bad=structuredClone(receipt)
  const row=bad.sourceObservation!.inspections.find(i=>i.target.site===corner.id&&i.role==='radius')!
  Object.assign(row,{value:{kind:'number',value:4}})
  assert.equal(validDemand(pattern.selective!,bad,bad.id,result.canvasGeometry!,result.value),false)
}))

test('private split named local member alias preserves actual point and Path identity',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,segment,split,onLine} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
  const a=point(0,0),b=point(10,0),cut=point(4,0),source=segment(a,b)
  const pair=split(source,cut),renamed=pair.near,again=renamed,start=renamed.start
  const measured=onLine(source,1)
  return {drawing:{again,start,pair,measured}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'private-split-alias',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true,selective:true,selectiveObserveSource:true})
  const run=async(pattern:PreparedPattern)=>{await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot));return page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})}
  const result=await run(pattern),ordinary=await run(await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true}))
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  if(ordinary.status!=='success')assert.fail(JSON.stringify(ordinary))
  assert.deepEqual(result.value,ordinary.value);assert.deepEqual(result.canvasGeometry,ordinary.canvasGeometry)
  const receipt=result.demand!,sites=pattern.selective!.sourceObservationSites!,outputs=observedSourceOutputs(receipt)!
  const near=outputs.find(row=>row.path.join('.')==='again')!,far=outputs.find(row=>row.path.join('.')==='pair.far')!
  const call=sites.calls.find(row=>row.operation==='onLine')!
  assert.ok(prepareReferencePickResolver(sites,snapshot,entry,auth(snapshot),call.id,'path',pattern.selective)?.([near],receipt.inputs)[0]?.choices.some(choice=>choice.expression==='again'))
  const proposal=await prepareReferencePick(sites,snapshot,entry,auth(snapshot),call.id,'path','again','2',pattern.selective)
  assert.ok(proposal?.pattern.selective)
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),proposal.authority)
  const next=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:proposal.pattern,wasm:wasmBase64})
  if(next.status!=='success')assert.fail(JSON.stringify(next))
  assert.ok(verifySelectiveReferenceProposal(pattern.selective!,proposal.pattern.selective!,receipt,next.demand!,proposal.edit,call,'path',near))
  assert.equal(verifySelectiveReferenceProposal(pattern.selective!,proposal.pattern.selective!,receipt,next.demand!,proposal.edit,call,'path',far),false)

}))

test('private generated pair center Pick maps actual semantic member across changed demand allocation order',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,arc,extendTrim,split,between} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
  const a=point(0,0),b=point(10,0),same=point(0,0),end=point(0,5),cut=point(3,4)
  const c1=extendTrim(arc(a,5,{startAngle:0,endAngle:180}),'end',end)
  const c2=extendTrim(arc(same,5,{startAngle:0,endAngle:180}),'end',end)
  const first=split(c1,cut),second=split(c2,cut)
  const mark=between(first.near.center,b,{ratio:.5})
  return {drawing:{mark,first,second,b}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'private-pair-allocation-order',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true,selective:true,selectiveObserveSource:true})
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const run=(pattern:PreparedPattern)=>page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
  const result=await run(pattern)
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  const receipt=result.demand!,sites=pattern.selective!.sourceObservationSites!,outputs=observedSourceOutputs(receipt)!
  const selected=outputs.find(row=>row.path.join('.')==='second.far.center')!,wrong=outputs.find(row=>row.path.join('.')==='second.near.center')!
  const target=sites.calls.find(call=>call.operation==='between')!
  const proposal=await prepareReferencePick(sites,snapshot,entry,auth(snapshot),target.id,'start','second.far.center','2',pattern.selective)
  assert.ok(proposal?.pattern.selective)
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),proposal.authority)
  const next=await run(proposal.pattern)
  if(next.status!=='success')assert.fail(JSON.stringify(next))
  const actual=observedSourceOutputs(next.demand!)!,newCenter=actual.find(row=>row.path.join('.')==='second.far.center')!
  assert.notEqual(selected.member,newCenter.member,'demand order must actually change allocation IDs')
  assert.ok(verifySelectiveReferenceProposal(pattern.selective!,proposal.pattern.selective!,receipt,next.demand!,proposal.edit,target,'start',selected))
  assert.equal(verifySelectiveReferenceProposal(pattern.selective!,proposal.pattern.selective!,receipt,next.demand!,proposal.edit,target,'start',wrong),false)
  assert.ok(verifyPrivateReferenceTransportProposal(pattern.selective!,proposal.pattern.selective!,proposal.edit,target,'start',selected,receipt.inputs,actual,next.demand!.inputs,observedCenterPaths(receipt),observedCenterPaths(next.demand!)))
  assert.equal(verifyPrivateReferenceTransportProposal(pattern.selective!,proposal.pattern.selective!,proposal.edit,target,'start',selected,receipt.inputs,actual,next.demand!.inputs),false)
  assert.equal(verifyPrivateReferenceTransportProposal(pattern.selective!,proposal.pattern.selective!,proposal.edit,target,'start',wrong,receipt.inputs,actual,next.demand!.inputs,observedCenterPaths(receipt),observedCenterPaths(next.demand!)),false)
}))

test('private single transform public aliases retain exact same-coordinate Part identity, Copy, navigation and complete Pick',()=>withSourceWorker(async page=>{
  const piece=`import {definePart,point,offset,segment,arc,transform,mirrorMove,type Point} from '@nuinuicad/sdk'
export const Piece=definePart({draw:({base}:{base:Point})=>{
  const tip=offset(base,3,4)
  const source=segment(base,tip)
  const moved=transform(source,{from:base,to:base,angle:0})
  const alias=moved
  const ring=mirrorMove(arc(base,5,{startAngle:0,endAngle:180}),base,point(10,0))
  const center=ring.center
  const cold=point(99,99)
  return {drawing:{moved,alias,ring},refs:{moved,alias,center,cold}}
}})`
  const text=`import {canvas,definePart,point,segment,transform,mirrorMove} from '@nuinuicad/sdk'
import {Piece} from './piece.ts'
const Drawing=definePart({draw:()=>{
 const a=point(0,0),b=point(0,0)
 const first=Piece({base:a}),second=Piece({base:b})
 const consumer=segment(a,first.moved.end)
 const other=segment(b,second.alias.end)
 const axes=segment(first.center,second.center)
 const shifted=transform(first.moved,{from:a})
 const reflected=mirrorMove({source:first.moved,axisPoint1:a,axisPoint2:point(10,0)})
 return {drawing:{first,second,consumer,other,axes,shifted,reflected}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'private-transform-public',revision:'1',dependencies:[],files:[{path:'entry.ts',text},{path:'piece.ts',text:piece}]}
  const opts={canvasPreview:true,selective:true,selectiveObserveSource:true}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),opts)
  const run=(pattern:PreparedPattern)=>page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const result=await run(pattern)
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  const plan=pattern.selective!,receipt=result.demand!,sites=plan.sourceObservationSites!,outputs=observedSourceOutputs(receipt)!
  assert.ok(receipt.sourceObservation)
  const at=(name:string)=>outputs.find(row=>row.path.join('.')===name)!
  const first=at('first.moved'),second=at('second.moved'),firstEnd=at('first.moved.end'),secondEnd=at('second.moved.end')
  const firstCenter=at('first.ring.center'),secondCenter=at('second.ring.center')
  assert.ok(first&&second&&firstEnd&&secondEnd&&firstCenter&&secondCenter)
  assert.equal(first.site,second.site);assert.notEqual(first.instance,second.instance)
  assert.equal(firstCenter.site,secondCenter.site);assert.notEqual(firstCenter.instance,secondCenter.instance)
  assert.equal(firstCenter.projection,'center');assert.equal(firstCenter.pathKind,'arc')
  assert.ok(secondEnd.bindings?.some(binding=>binding.members.join('.')==='alias.end'))
  assert.ok(!secondEnd.bindings?.some(binding=>binding.members.includes('cold')))
  assert.equal(await page.evaluate(()=>window.patternTest.selectiveNavigation({path:['first','source']})),undefined)
  assert.equal(await page.evaluate(()=>window.patternTest.occurrence(['second','moved'])),undefined)
  const location={file:'piece.ts',range:sites.calls.find(call=>call.id===second.site)!.call}
  const nav=await page.evaluate(()=>window.patternTest.selectiveNavigation({path:['second','moved','end']}))
  assert.deepEqual(nav?.location,location)
  assert.ok(nav)
  const inverse=await page.evaluate(({file,offset,previous})=>window.patternTest.selectiveNavigation({file,offset,previous}),
    {file:location.file,offset:location.range.start+1,previous:{evaluation:nav.evaluation,selection:nav.selection}})
  assert.ok(inverse?.selection.paths.some(path=>path[0]==='second'))
  assert.ok(!inverse?.selection.paths.some(path=>path[0]==='first'))
  const target=sites.calls.find(call=>call.id===at('consumer').site)!
  const copy=referenceCopyExpressions(sites,snapshot,entry,auth(snapshot),'entry.ts',target.call.start,secondEnd,receipt.inputs)
  assert.ok(copy.some(choice=>choice.expression==='second.alias.end'))
  assert.ok(!copy.some(choice=>choice.expression.startsWith('first.')))
  const selection=prepareReferencePickResolver(sites,snapshot,entry,auth(snapshot),target.id,'end',plan)
  assert.ok(selection?.([secondEnd],receipt.inputs)[0]?.choices.some(choice=>choice.expression==='second.alias.end'))
  const proposal=await prepareReferencePick(sites,snapshot,entry,auth(snapshot),target.id,'end','second.alias.end','2',plan)
  assert.ok(proposal?.pattern.selective)
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),proposal.authority)
  const next=await run(proposal.pattern)
  if(next.status!=='success')assert.fail(JSON.stringify(next))
  assert.ok(verifySelectiveReferenceProposal(plan,proposal.pattern.selective!,receipt,next.demand!,proposal.edit,target,'end',secondEnd))
  assert.equal(verifySelectiveReferenceProposal(plan,proposal.pattern.selective!,receipt,next.demand!,proposal.edit,target,'end',firstEnd),false)
  assert.deepEqual(next.canvasGeometry,result.canvasGeometry)
  // The transformed Path's own source role requires complete actual source
  // and anchor roster, rather than merely the coincident selected Path.
  const shifted=sites.calls.find(call=>call.id===at('shifted').site)!
  const resolver=prepareReferencePickResolver(sites,snapshot,entry,auth(snapshot),shifted.id,'source',plan)
  assert.ok(resolver?.([second],receipt.inputs)[0]?.choices.some(choice=>choice.expression==='second.alias'))
  const changed=await prepareReferencePick(sites,snapshot,entry,auth(snapshot),shifted.id,'source','second.alias','3',plan)
  assert.ok(changed?.pattern.selective)
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),changed.authority)
  const nextTransform=await run(changed.pattern)
  if(nextTransform.status!=='success')assert.fail(JSON.stringify(nextTransform))
  assert.ok(verifySelectiveReferenceProposal(plan,changed.pattern.selective!,receipt,nextTransform.demand!,changed.edit,shifted,'source',second))
  assert.equal(verifySelectiveReferenceProposal(plan,changed.pattern.selective!,receipt,nextTransform.demand!,changed.edit,shifted,'source',first),false)
  assert.deepEqual(nextTransform.canvasGeometry,result.canvasGeometry)
  const reflected=sites.calls.find(call=>call.id===at('reflected').site)!
  const mirrorResolver=prepareReferencePickResolver(sites,snapshot,entry,auth(snapshot),reflected.id,'axisPoint1',plan)
  assert.ok(mirrorResolver?.([secondCenter],receipt.inputs)[0]?.choices.some(choice=>choice.expression==='second.center'))
  const mirrorProposal=await prepareReferencePick(sites,snapshot,entry,auth(snapshot),reflected.id,'axisPoint1','second.center','5',plan)
  assert.ok(mirrorProposal?.pattern.selective)
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),mirrorProposal.authority)
  const mirrorNext=await run(mirrorProposal.pattern)
  if(mirrorNext.status!=='success')assert.fail(JSON.stringify(mirrorNext))
  assert.ok(verifySelectiveReferenceProposal(plan,mirrorProposal.pattern.selective!,receipt,mirrorNext.demand!,mirrorProposal.edit,reflected,'axisPoint1',secondCenter))
  assert.equal(verifySelectiveReferenceProposal(plan,mirrorProposal.pattern.selective!,receipt,mirrorNext.demand!,mirrorProposal.edit,reflected,'axisPoint1',firstCenter),false)
  assert.deepEqual(mirrorNext.canvasGeometry,result.canvasGeometry)
  const shared=sites.calls.find(call=>call.id===first.site)!
  assert.equal(await prepareReferencePick(sites,snapshot,entry,auth(snapshot),shared.id,'source','source','4',plan),undefined,'shared authored transform is not a unique writable invocation')
  const observation=receipt.sourceObservation!,binding=observation.bindings.find(row=>row.binding.members.join('.')==='alias.end'&&row.origin.instance===second.instance)!
  assert.ok(binding)
  assert.equal(validDemand(plan,{...receipt,sourceObservation:{...observation,bindings:observation.bindings.map(row=>row===binding?{...row,origin:firstEnd}:row)}},receipt.id,result.canvasGeometry!,result.value),false)
  await page.evaluate(a=>window.patternTest.notifyAuthority({...a,trusted:false}),mirrorProposal.authority)
  assert.equal(await page.evaluate(()=>window.patternTest.selectiveNavigation({path:['second','moved']})),undefined)
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const ordinary=await run(await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true}))
  if(ordinary.status!=='success')assert.fail(JSON.stringify(ordinary))
  assert.deepEqual(result.value,ordinary.value);assert.deepEqual(result.canvasGeometry,ordinary.canvasGeometry)
  const hidden={...snapshot,revision:'hidden',files:[{path:'entry.ts',text},{path:'piece.ts',text:piece.replace('point(99,99)','point(0/0,0)')}]}
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(hidden))
  const hiddenResult=await run(await preparePattern(hidden,entry,auth(hidden),opts))
  if(hiddenResult.status!=='success')assert.fail(JSON.stringify(hiddenResult))
  assert.deepEqual(hiddenResult.canvasGeometry,result.canvasGeometry)
  assert.equal(hiddenResult.demand?.counts.constructions,receipt.counts.constructions)
}))

test('private transformed polyline physical terminal survives hidden reverse and rejects altered custody',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,polyline,transform,mirrorMove,reverse} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
  const a=point(-0,0),b=point(5,0),c=point(0,5),near=point(5e-10,0),signed=point(0,0)
  const open=polyline([a,b,c]),closed=polyline([a,b,c,near],true),signedClosed=polyline([a,b,c,signed],true)
  const moved=transform(open,{from:a,to:b}),reflected=mirrorMove(closed,a,b),signedMoved=transform(signedClosed,{from:a})
  const r=reverse(moved),s=reverse(reflected),t=reverse(signedMoved),ss=reverse(s)
  return {drawing:{r,ss,t}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'private-transform-polyline-terminal',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true,selective:true,selectiveObserveSource:true})
  const run=async(pattern:PreparedPattern)=>{await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot));return page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})}
  const result=await run(pattern),ordinary=await run(await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true}))
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  if(ordinary.status!=='success')assert.fail(JSON.stringify(ordinary))
  assert.deepEqual(result.value,ordinary.value);assert.deepEqual(result.canvasGeometry,ordinary.canvasGeometry)
  const receipt=result.demand!,terminals=receipt.work.filter(w=>w.transformPolylineTerminal)
  assert.equal(terminals.length,3)
  assert.equal(terminals.filter(w=>w.transformPolylineTerminal!.closed).length,2)
  for(const row of terminals){
    const rejected=(mutate:(workRow:typeof row)=>void)=>{const altered=structuredClone(receipt),selected=altered.work.find(w=>w.site===row.site&&w.instance===row.instance)!;mutate(selected);assert.equal(validDemand(pattern.selective!,altered,altered.id,result.canvasGeometry!,result.value),false)}
    rejected(w=>{delete w.transformPolylineTerminal})
    rejected(w=>{w.transformPolylineTerminal={...w.transformPolylineTerminal!,end:{x:12345,y:0}}})
    rejected(w=>{w.transformPolylineTerminal={...w.transformPolylineTerminal!,closed:!w.transformPolylineTerminal!.closed}})
    rejected(w=>{Object.defineProperty(w,'transformPolylineTerminal',{enumerable:true,get(){assert.fail('Do not invoke untrusted terminal accessor')}})})
  }
}))

test('private aggregate transform retains actual named and array members, public aliases and complete downstream Pick',()=>withSourceWorker(async page=>{
  const piece=`import {definePart,point,offset,segment,arc,polyline,transform,mirrorMove,reverse,type Point} from '@nuinuicad/sdk'
export const Piece=definePart({draw:({base}:{base:Point})=>{
  const a=offset(base,3,4),b=offset(base,3,4),dest=offset(base,10,0)
  const edge=segment(base,a),ring=arc(base,5),poly=polyline([base,a,dest],{closed:true})
  const moved=transform({edge,alias:edge,end:edge.end,points:[a,a,b],ring,center:ring.center,poly},{from:base,to:dest,angle:0,mirrorX:false})
  const reflected=mirrorMove({edge,ring,center:ring.center},base,dest)
  const seam=reverse(moved.poly),alias=moved,chosen=alias.points[2],center=reflected.center
  const cold=transform([point(99,0),point(99,1)],{from:base,to:dest})
  return {drawing:{moved:{edge:moved.edge,alias:moved.alias,end:moved.end,points:moved.points,ring:moved.ring,center:moved.center},reflected,seam,chosen},refs:{moved:{edge:moved.edge},alias:{edge:alias.edge},reflected,center}}
}})`
  const text=`import {canvas,definePart,point,segment,transform} from '@nuinuicad/sdk'
import {Piece} from './piece.ts'
const Drawing=definePart({draw:()=>{
 const a=point(0,0),b=point(0,0),first=Piece({base:a}),second=Piece({base:b})
 const consumer=segment(a,first.moved.edge.end),other=segment(b,second.alias.edge.end)
 const axes=segment(first.center,second.center)
 const row=transform([a,b,a],{from:a})
 return {drawing:{first,second,consumer,other,axes,row}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'private-aggregate-public',revision:'1',dependencies:[],files:[{path:'entry.ts',text},{path:'piece.ts',text:piece}]}
  const opts={canvasPreview:true,selective:true,selectiveObserveSource:true}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),opts)
  const run=(pattern:PreparedPattern)=>page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const result=await run(pattern)
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  const plan=pattern.selective!,receipt=result.demand!,sites=plan.sourceObservationSites!,outputs=observedSourceOutputs(receipt)!
  const at=(name:string)=>outputs.find(row=>row.path.join('.')===name)!
  const first=at('first.moved.edge.end'),second=at('second.moved.edge.end')
  const firstCenter=at('first.reflected.center'),secondCenter=at('second.reflected.center')
  assert.ok(first&&second&&firstCenter&&secondCenter)
  assert.equal(first.site,second.site);assert.notEqual(first.instance,second.instance)
  assert.equal(second.member,at('second.moved.alias.end').member)
  assert.equal(at('second.moved.points.0').member,at('second.moved.points.1').member)
  assert.notEqual(at('second.moved.points.0').member,at('second.moved.points.2').member)
  assert.equal(secondCenter.member,at('second.reflected.ring.center').member)
  assert.ok(second.bindings?.some(binding=>binding.members.join('.')==='alias.edge.end'))
  const coldSite=sites.calls.find(call=>call.file==='piece.ts'&&piece.slice(call.call.start,call.call.end).startsWith('transform([point(99'))!
  assert.ok(coldSite);assert.ok(!receipt.work.some(row=>row.site===coldSite.id))
  assert.ok(!at('second.moved.poly'));assert.ok(at('second.seam'))
  const location={file:'piece.ts',range:sites.calls.find(call=>call.id===second.site)!.call}
  const nav=await page.evaluate(()=>window.patternTest.selectiveNavigation({path:['second','moved','edge','end']}))
  assert.deepEqual(nav?.location,location);assert.ok(nav)
  const inverse=await page.evaluate(({file,offset,previous})=>window.patternTest.selectiveNavigation({file,offset,previous}),
    {file:location.file,offset:location.range.start+1,previous:{evaluation:nav.evaluation,selection:nav.selection}})
  assert.ok(inverse?.selection.paths.some(path=>path[0]==='second'));assert.ok(!inverse?.selection.paths.some(path=>path[0]==='first'))
  const target=sites.calls.find(call=>call.id===at('consumer').site)!
  const copy=referenceCopyExpressions(sites,snapshot,entry,auth(snapshot),'entry.ts',target.call.start,second,receipt.inputs)
  assert.ok(copy.some(choice=>choice.expression==='second.alias.edge.end'),JSON.stringify(copy))
  assert.ok(!copy.some(choice=>choice.expression.startsWith('first.')))
  const array=referenceCopyExpressions(sites,snapshot,entry,auth(snapshot),'entry.ts',text.indexOf('return {drawing'),at('row.1'),receipt.inputs)
  assert.ok(array.some(choice=>choice.expression==='row[1]!'),JSON.stringify(array))
  assert.ok(!array.some(choice=>choice.expression==='row[0]!'))
  const selection=prepareReferencePickResolver(sites,snapshot,entry,auth(snapshot),target.id,'end',plan)
  assert.ok(selection?.([second],receipt.inputs)[0]?.choices.some(choice=>choice.expression==='second.alias.edge.end'))
  const proposal=await prepareReferencePick(sites,snapshot,entry,auth(snapshot),target.id,'end','second.alias.edge.end','2',plan)
  assert.ok(proposal?.pattern.selective)
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),proposal.authority)
  const next=await run(proposal.pattern)
  if(next.status!=='success')assert.fail(JSON.stringify(next))
  assert.ok(verifySelectiveReferenceProposal(plan,proposal.pattern.selective!,receipt,next.demand!,proposal.edit,target,'end',second))
  assert.equal(verifySelectiveReferenceProposal(plan,proposal.pattern.selective!,receipt,next.demand!,proposal.edit,target,'end',first),false)
  assert.deepEqual(next.canvasGeometry,result.canvasGeometry)
  const aggregate=sites.calls.find(call=>call.id===at('row.1').site)!
  assert.ok(plan.sourceUniquePaths?.some(row=>row.site===aggregate.id))
  assert.equal(prepareReferencePickResolver(sites,snapshot,entry,auth(snapshot),aggregate.id,'from',plan)?.([secondCenter],receipt.inputs)[0]?.choices.length??0,0)
  // Even a direct request to prepare the complete candidate cannot grant
  // whole-aggregate write authority: the ordinary transform roster gate
  // requires a single typed source, not member zero plus aliases.
  const aggregateProposal=await prepareReferencePick(sites,snapshot,entry,auth(snapshot),aggregate.id,'from','second.center','3',plan)
  if(aggregateProposal?.pattern.selective){
    await page.evaluate(a=>window.patternTest.notifyAuthority(a),aggregateProposal.authority)
    const evaluated=await run(aggregateProposal.pattern)
    if(evaluated.status!=='success')assert.fail(JSON.stringify(evaluated))
    assert.equal(verifySelectiveReferenceProposal(plan,aggregateProposal.pattern.selective,receipt,evaluated.demand!,aggregateProposal.edit,aggregate,'from',secondCenter),false)
  }
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const current=await run(pattern)
  if(current.status!=='success')assert.fail(JSON.stringify(current))
  assert.ok(await page.evaluate(()=>window.patternTest.selectiveNavigation({path:['second','moved','edge','end']})))
  await page.evaluate(a=>window.patternTest.notifyAuthority({...a,revision:'stale'}),auth(snapshot))
  assert.equal(await page.evaluate(()=>window.patternTest.selectiveNavigation({path:['second','moved','edge','end']})),undefined)
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const ordinary=await run(await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true}))
  if(ordinary.status!=='success')assert.fail(JSON.stringify(ordinary))
  assert.deepEqual(result.value,ordinary.value);assert.deepEqual(result.canvasGeometry,ordinary.canvasGeometry)
  assert.equal(receipt.work.filter(row=>row.aggregate).length,5)
  const mutate=(change:(altered:typeof receipt)=>void)=>{const altered=structuredClone(receipt);change(altered);assert.equal(validDemand(plan,altered,altered.id,result.canvasGeometry!,result.value),false)}
  mutate(r=>{const row=r.work.find(w=>w.aggregate)!;row.aggregate={...row.aggregate!,leaves:row.aggregate!.leaves.slice(1)}})
  mutate(r=>{const row=r.work.find(w=>w.aggregatePolylineTerminals?.length)!;delete row.aggregatePolylineTerminals})
  mutate(r=>{const row=r.work.find(w=>w.aggregatePolylineTerminals?.length)!;row.aggregatePolylineTerminals=row.aggregatePolylineTerminals!.map(entry=>({...entry,terminal:{...entry.terminal,end:{x:999,y:999}}}))})
  mutate(r=>{const packet=r.sourceObservation!;const row=packet.inspections.find(i=>i.target.member===second.member&&i.target.instance===second.instance&&i.target.site===second.site&&i.role==='result')!;assert.ok(row);r.sourceObservation={...packet,inspections:packet.inspections.filter(i=>i!==row)}})
  mutate(r=>{const row=r.work.find(w=>w.aggregate)!;row.constructionNumbers=[{role:'angle',value:99}]})
  mutate(r=>{const packet=r.sourceObservation!;const binding=packet.bindings.find(b=>b.origin.instance===second.instance&&b.origin.member===second.member)!;r.sourceObservation={...packet,bindings:packet.bindings.map(b=>b===binding?{...b,origin:{...b.origin,member:123}}:b)}})
}))

test('joint private Source presentation shares exact cold/visible native ownership, current Copy and Pick',()=>withSourceWorker(async page=>{
  const piece=`import {definePart,point,offset,segment,layer,style,inLayer,defaultLayer,type Point} from '@nuinuicad/sdk'
export const Piece=definePart({draw:({base,hidden}:{base:Point;hidden:boolean})=>{
 const cut=layer("cut"),empty=layer("empty"),tip=offset(base,5,3)
 const edge=segment(base,tip),outline={top:edge}
 style(outline,{widthPx:2})
 const guide=style(segment(tip,offset(tip,0,5)),{color:'#123456',visible:!hidden})
 return {drawing:{outline:inLayer(outline,cut),guide:inLayer(guide,defaultLayer)},refs:{tip,edge}}
}})`
  const text=`import {canvas,definePart,point,segment,layer,inLayer} from '@nuinuicad/sdk'
import {Piece} from './piece.ts'
const root=layer('outer')
const Drawing=definePart({draw:()=>{
 const a=point(0,0),b=point(0,0)
 const cold=Piece({base:a,hidden:true}),first=Piece({base:a,hidden:false}),second=Piece({base:b,hidden:true})
 const consumer=segment(first.edge.start,cold.tip),other=segment(b,second.edge.end)
 return {drawing:{first,second:inLayer(second,root),consumer,other}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'joint-private-style-layer',revision:'1',dependencies:[],files:[{path:'entry.ts',text},{path:'piece.ts',text:piece}]}
  const opts={canvasPreview:true,selective:true,selectiveObserveSource:true}
  const plan=await preparePattern(snapshot,entry,auth(snapshot),opts)
  assert.ok(plan.selective?.sourceObservationSites&&plan.selective.presentationSites)
  const run=(pattern:PreparedPattern)=>page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const result=await run(plan)
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  const receipt=result.demand!,selected=plan.selective!,sites=selected.sourceObservationSites!,outputs=observedSourceOutputs(receipt)!
  const at=(key:string)=>outputs.find(row=>row.path.join('.')===key)!
  const first=at('first.outline.top.end'),second=at('second.outline.top.end')
  assert.ok(first&&second);assert.equal(first.site,second.site);assert.notEqual(first.instance,second.instance)
  const current=await page.evaluate(()=>({style:window.patternTest.selectivePresentation(),layer:window.patternTest.selectiveLayerPresentation(),ordinary:window.patternTest.membership()}))
  assert.ok(current.style&&current.layer?.layers);assert.equal(current.ordinary,undefined)
  assert.equal(current.layer.layers.definitions.filter(row=>row.name==='cut').length,2)
  assert.equal(current.layer.layers.definitions.filter(row=>row.name==='empty').length,2)
  assert.equal(current.style.styles.filter(row=>row.properties.visible===false).length,1)
  assert.equal(receipt.work.filter(row=>selected.calls.find(c=>c.id===row.site)?.operation==='segment').length,6)
  assert.ok(!receipt.work.some(row=>['style','layer','inLayer'].includes(selected.calls.find(c=>c.id===row.site)!.operation)))
  const location={file:'piece.ts',range:sites.calls.find(call=>call.id===second.site)!.call}
  const nav=await page.evaluate(()=>window.patternTest.selectiveNavigation({path:['second','outline','top','end']}))
  assert.deepEqual(nav?.location,location);assert.ok(nav)
  const inverse=await page.evaluate(({file,offset,previous})=>window.patternTest.selectiveNavigation({file,offset,previous}),
    {file:location.file,offset:location.range.start+1,previous:{evaluation:nav.evaluation,selection:nav.selection}})
  assert.ok(inverse?.selection.paths.some(path=>path[0]==='second'));assert.ok(!inverse?.selection.paths.some(path=>path[0]==='first'))
  const target=sites.calls.find(call=>call.id===at('consumer').site)!
  const copy=referenceCopyExpressions(sites,snapshot,entry,auth(snapshot),'entry.ts',target.call.start,second,receipt.inputs)
  assert.ok(copy.some(choice=>choice.expression==='second.edge.end'),JSON.stringify(copy))
  const proposal=await prepareReferencePick(sites,snapshot,entry,auth(snapshot),target.id,'end','second.edge.end','2',selected)
  assert.ok(proposal?.pattern.selective)
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),proposal.authority)
  const next=await run(proposal.pattern)
  if(next.status!=='success')assert.fail(JSON.stringify(next))
  assert.ok(verifySelectiveReferenceProposal(selected,proposal.pattern.selective,receipt,next.demand!,proposal.edit,target,'end',second))
  assert.equal(verifySelectiveReferenceProposal(selected,proposal.pattern.selective,receipt,next.demand!,proposal.edit,target,'end',first),false)
  const stale=await page.evaluate(()=>window.patternTest.selectiveNavigation({path:['second','outline','top','end']}))
  assert.ok(stale)
  await page.evaluate(a=>window.patternTest.notifyAuthority({...a,trusted:false}),proposal.authority)
  assert.equal(await page.evaluate(()=>window.patternTest.selectiveNavigation({path:['second','outline','top','end']})),undefined)
  assert.equal(await page.evaluate(()=>window.patternTest.selectiveLayerPresentation()),undefined)
  const eager=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const ordinary=await page.evaluate(({pattern,wasm})=>window.patternTest.parts(pattern,wasm),{pattern:eager,wasm:wasmBase64})
  if(ordinary.result.status!=='success')assert.fail(JSON.stringify(ordinary.result))
  const {drawingLayerProjection,drawingStyleProjection}=await import('../src/returned-parts.ts')
  assert.deepEqual(result.canvasGeometry,ordinary.result.canvasGeometry);assert.deepEqual(result.value,ordinary.result.value)
  assert.deepEqual(current.style,drawingStyleProjection(ordinary.tree!))
  const eagerLayers=drawingLayerProjection(ordinary.tree!)
  assert.deepEqual(current.layer.bodies,eagerLayers.bodies)
  assert.deepEqual(current.layer.layers.applications,eagerLayers.layers!.applications)
  for(const definition of current.layer.layers.definitions)assert.deepEqual(definition,eagerLayers.layers!.definitions.find(row=>row.id===definition.id))
  const mutate=(change:(altered:typeof receipt)=>void)=>{const altered=structuredClone(receipt);change(altered);assert.equal(validDemand(selected,altered,altered.id,result.canvasGeometry!,result.value),false)}
  mutate(r=>{const packet=r.sourceObservation!,record=selected.sourceRecordPaths!.find(row=>row.members.join('.')==='top')!;assert.ok(record);r.sourceObservation={...packet,bindings:packet.bindings.filter(b=>b.binding.binding!==record.binding)}})
  mutate(r=>{const returned=r.presentation!.returned as {style:{census:{owner:{instance:string}}[]}};returned.style.census[0]!.owner.instance='forged'})
  mutate(r=>{r.counts.layerDeclarations!++})
  const changed:PatternSnapshot={...snapshot,revision:'3',files:snapshot.files.map(file=>file.path==='piece.ts'?{...file,text:file.text.replace('widthPx:2','widthPx:25')}:file)}
  const changedPlan=await preparePattern(changed,entry,auth(changed),opts)
  assert.equal(changedPlan.selective?.styleRevision,undefined)
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),auth(changed))
  const changedResult=await run(changedPlan)
  if(changedResult.status!=='success')assert.fail(JSON.stringify(changedResult))
  assert.ok(changedResult.demand?.sourceObservation);assert.equal(changedResult.presentationReuse,undefined)
}))

test('fresh private forwarded record member retains current concrete public occurrence and never reads cold sibling',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,segment,style} from '@nuinuicad/sdk'
const Piece=definePart({draw:()=>{
 const a=point(0,0),b=point(10,0),line=segment(a,b)
 const rec={nested:{visible:line,cold:point(1/0,0)}}
 const s=style(rec.nested.visible,{widthPx:3})
 return {drawing:{s},refs:{shown:rec.nested.visible}}
}})
const Drawing=definePart({draw:()=>{
 const piece=Piece({}),guide=segment(point(0,10),piece.shown.end)
 return {drawing:{piece,guide}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'private-forwarded-record-member',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const plan=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true,selective:true,selectiveObserveSource:true})
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const result=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:plan,wasm:wasmBase64})
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  assert.equal(result.demand?.work.length,5)
  const outputs=observedSourceOutputs(result.demand!)!,shown=outputs.find(row=>row.path.join('.')==='piece.s.end')!
  assert.ok(shown.bindings?.some(row=>row.members.join('.')==='shown.end'))
  assert.ok(shown.bindings?.some(row=>row.members.join('.')==='nested.visible.end'))
  assert.ok(!result.demand!.sourceObservation!.bindings.some(row=>row.binding.members.includes('cold')))
  const alias=plan.selective!.sourceAliases!.find(row=>row.site===shown.site&&row.fieldSlots?.length)!
  assert.ok(alias?.fieldSlots?.length===3)
  const copy=referenceCopyExpressions(plan.selective!.sourceObservationSites!,snapshot,entry,auth(snapshot),'entry.ts',text.indexOf('return {drawing:{piece'),shown,result.demand!.inputs)
  assert.ok(copy.some(row=>row.expression==='piece.shown.end'),JSON.stringify(copy))
  const nav=await page.evaluate(()=>window.patternTest.selectiveNavigation({path:['piece','s','end']}))
  assert.ok(nav);assert.equal(text.slice(nav.location.range.start,nav.location.range.end),'segment(a,b)')
}))

test('certified literal Style revision reuses only native geometry, retires Source until fresh actual observation',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,segment,style,layer,inLayer,defaultLayer} from '@nuinuicad/sdk'
const paint={color:'#110000',widthPx:1,visible:true}
const Piece=definePart({draw:({n}:{n:number})=>{
 const cut=layer('cut'),a=point(n,0),b=point(n+4,0)
 const box={edge:segment(a,b)}
 style(box,paint)
 return {drawing:{box:inLayer(box,cut),layers:{cut,base:defaultLayer}},refs:{edge:box.edge}}
}})
const Drawing=definePart({draw:()=>{
 const first=Piece({n:0}),second=Piece({n:0}),consumer=segment(point(0,10),first.edge.end),other=segment(point(0,20),second.edge.end)
 return {drawing:{first,second,consumer,other}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'joint-source-paint-revision',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const opts={canvasPreview:true,selective:true,selectiveObserveSource:true}
  const first=await preparePattern(snapshot,entry,auth(snapshot),opts)
  assert.ok(first.selective?.styleRevision)
  const run=(pattern:PreparedPattern,freshSource=false)=>page.evaluate(({pattern,wasm,freshSource})=>window.patternTest.run(pattern,wasm,{},freshSource),{pattern,wasm:wasmBase64,freshSource})
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const initial=await run(first)
  if(initial.status!=='success')assert.fail(JSON.stringify(initial))
  assert.ok(initial.demand?.sourceObservation)
  const priorNav=await page.evaluate(()=>window.patternTest.selectiveNavigation({path:['second','box','edge','end']}))
  assert.ok(priorNav)
  const changed={...snapshot,revision:'2',files:[{path:'entry.ts',text:text.replace('widthPx:1','widthPx:25').replace('#110000','#123456').replace('visible:true','visible:false')}]}
  const compiled=await preparePattern(changed,entry,auth(changed),opts)
  assert.equal(compiled.selective!.styleRevision!.geometryKey,first.selective!.styleRevision!.geometryKey)
  await page.evaluate(()=>window.patternTest.retireForPresentationRevision())
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),auth(changed))
  assert.equal(await page.evaluate(()=>window.patternTest.selectiveNavigation({path:['second','box','edge','end']})),undefined)
  const start=performance.now(),painted=await run(compiled),paintMs=performance.now()-start
  if(painted.status!=='success')assert.fail(JSON.stringify(painted))
  assert.equal(painted.presentationReuse?.nativeDispatches,0)
  assert.deepEqual(painted.presentationReuse?.geometrySource,first.selective!.identity)
  assert.deepEqual(painted.presentationReuse?.identity,compiled.selective!.identity)
  assert.equal(painted.demand,undefined);assert.equal(painted.sourceOutputs,undefined)
  assert.equal(await page.evaluate(()=>window.patternTest.selectiveNavigation({path:['second','box','edge','end']})),undefined)
  assert.equal(await page.evaluate(()=>window.patternTest.occurrence(['second','box','edge'])),undefined)
  const paint=await page.evaluate(()=>({styles:window.patternTest.selectivePresentation(),layers:window.patternTest.selectiveLayerPresentation(),owners:window.patternTest.selectiveLayerOwners(),traffic:window.patternTest.stats().traffic}))
  assert.equal(paint.traffic.length,1)
  assert.ok(paint.styles?.styles.every(row=>row.properties.visible===false))
  assert.ok(paint.owners?.some(row=>row.path.join('.')==='second'))
  const begin=performance.now(),fresh=await run(compiled,true),freshMs=performance.now()-begin
  if(fresh.status!=='success')assert.fail(JSON.stringify(fresh))
  assert.ok(fresh.demand?.sourceObservation);assert.equal(fresh.presentationReuse,undefined)
  assert.deepEqual(fresh.canvasGeometry,painted.canvasGeometry);assert.deepEqual(fresh.value,painted.value)
  const actual=await page.evaluate(()=>({styles:window.patternTest.selectivePresentation(),layers:window.patternTest.selectiveLayerPresentation(),owners:window.patternTest.selectiveLayerOwners(),traffic:window.patternTest.stats().traffic}))
  assert.deepEqual(actual.styles,paint.styles);assert.deepEqual(actual.layers,paint.layers);assert.deepEqual(actual.owners,paint.owners)
  assert.equal(actual.traffic.length,2)
  const nav=await page.evaluate(()=>window.patternTest.selectiveNavigation({path:['second','box','edge','end']}))
  assert.ok(nav);assert.notEqual(nav.location.range.start,priorNav.location.range.start)
  assert.equal(changed.files[0]!.text.slice(nav.location.range.start,nav.location.range.end),'segment(a,b)')
  console.log('joint paint-only Browser latency ms',JSON.stringify({paintMs,freshMs,workerRequests:actual.traffic.length,nativeDispatches:fresh.demand!.counts.dispatches,parts:fresh.demand!.counts.parts}))
  const undone={...snapshot,revision:'3'}
  const undoPlan=await preparePattern(undone,entry,auth(undone),opts)
  await page.evaluate(()=>window.patternTest.retireForPresentationRevision())
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),auth(undone))
  const undo=await run(undoPlan)
  if(undo.status!=='success')assert.fail(JSON.stringify(undo))
  assert.equal(undo.presentationReuse?.nativeDispatches,0)
  assert.equal(undo.demand,undefined)
  assert.equal(await page.evaluate(()=>window.patternTest.selectiveNavigation({path:['second','box','edge','end']})),undefined)
  await page.evaluate(a=>window.patternTest.notifyAuthority({...a,trusted:false}),auth(undone))
  assert.equal(await page.evaluate(()=>window.patternTest.selectivePresentation()),undefined)
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),auth(undone))
  const afterTrust=await run(undoPlan)
  if(afterTrust.status!=='success')assert.fail(JSON.stringify(afterTrust))
  assert.ok(afterTrust.demand?.sourceObservation);assert.equal(afterTrust.presentationReuse,undefined)
  await page.evaluate(a=>window.patternTest.retireWithAuthority({...a,trusted:false}),auth(undone))
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),auth(undone))
  const afterDirectRetirement=await run(undoPlan)
  if(afterDirectRetirement.status!=='success')assert.fail(JSON.stringify(afterDirectRetirement))
  assert.ok(afterDirectRetirement.demand);assert.equal(afterDirectRetirement.presentationReuse,undefined)
  const shared={...changed,revision:'4',files:[{path:'entry.ts',text:changed.files[0]!.text.replace('point(n+4,0)','point(n+paint.widthPx,0)')}]}
  const unproved=await preparePattern(shared,entry,auth(shared),opts)
  assert.equal(unproved.selective?.styleRevision,undefined)
  await page.evaluate(()=>window.patternTest.retireForPresentationRevision())
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),auth(shared))
  const recomputed=await run(unproved)
  if(recomputed.status!=='success')assert.fail(JSON.stringify(recomputed))
  assert.ok(recomputed.demand);assert.equal(recomputed.presentationReuse,undefined)
}))

test('mixed passive geometry stays exact during unique Cartesian motion with cold Part omitted',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,offset,segment,polar,between,polarLine,polyline,bezier,arc,through,distance} from '@nuinuicad/sdk'
const Cold=definePart({draw:()=>({drawing:{extra:point(99,99)}})})
const Draw=definePart({draw:()=>{
 const mark=point(-0,4), a=point(-4,0), b=point(6,0)
 const t=polar(mark,25,3), mid=between(mark,t,{ratio:0.5}), ray=polarLine(mid,45,distance(mark,a))
 const outline=polyline([a,mark,t,b]), curved=bezier(mark,b,{startAngle:0,endAngle:45,startLength:1,endLength:2})
 const circle=arc(t,2), passed=through(a,mark,b), edge=segment(mark,b)
 const cold=Cold({}), unused=offset(mark,50,50)
 return {drawing:{mark,t,mid,ray,outline,curved,circle,passed,edge}}
}})
export const view=canvas({draw:()=>Draw({})})`
  const snapshot:PatternSnapshot={projectId:'mixed-passive-motion',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const opts={canvasPreview:true,selective:true,selectiveObserveSource:true}
  const before=await preparePattern(snapshot,entry,auth(snapshot),opts)
  const sites=before.selective!.sourceObservationSites!,site=sites.calls.find(c=>c.operation==='point'&&text.slice(c.call.start,c.call.end)==='point(-0,4)')!
  assert.ok(site)
  const motion=await prepareSelectiveMotion(before.selective!,snapshot,entry,auth(snapshot),{site:site.id,roles:['x','y'],path:['mark']})
  const run=(pattern:PreparedPattern,values:unknown)=>page.evaluate(({pattern,wasm,values})=>window.patternTest.run(pattern,wasm,values),{pattern,wasm:wasmBase64,values})
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const baseline=await run(before,{})
  if(baseline.status!=='success')assert.fail(JSON.stringify(baseline))
  const selected=observedSourceOutputs(baseline.demand!)!.find(o=>o.path.join('.')==='mark')!
  assert.ok(selectiveCartesianTarget(before.selective!,snapshot,entry,auth(snapshot),selected,'dx'))
  const derived=observedSourceOutputs(baseline.demand!)!.find(o=>o.path.join('.')==='t')!
  assert.equal(selectiveCartesianTarget(before.selective!,snapshot,entry,auth(snapshot),derived),undefined)
  const workSites=new Set(baseline.demand!.work.map(row=>row.site))
  assert.equal(baseline.demand!.counts.parts,1)
  for(const call of sites.calls.filter(c=>c.operation==='offset'||text.slice(c.call.start,c.call.end)==='point(99,99)'))assert.ok(!workSites.has(call.id))
  for(const [x,y] of [[-0,4],[2,6],[0,3],[-3,8]] as const){
    const actual=await run(motion,{values:[Object.is(x,-0)?'-0':x,y]})
    if(actual.status!=='success')assert.fail(JSON.stringify(actual))
    assert.deepEqual(actual.demand!.counts,baseline.demand!.counts)
    assert.equal(await page.evaluate(()=>window.patternTest.selectiveNavigation({path:['mark']})),undefined)
    const operands=[{role:'x' as const,original:-0,value:x!},{role:'y' as const,original:4,value:y!}]
    const edits=motion.selective!.motion!.operands.flatMap((operand,i)=>Object.is(operands[i]!.original,operands[i]!.value)?[]:[{file:'entry.ts',range:operand.range,oldText:text.slice(operand.range.start,operand.range.end),newText:Object.is(operands[i]!.value,-0)?'-0':String(operands[i]!.value)}]).sort((a,b)=>a.range.start-b.range.start)
    const changed=[...edits].reverse().reduce((src,edit)=>src.slice(0,edit.range.start)+edit.newText+src.slice(edit.range.end),text)
    const next={...snapshot,revision:'2',files:[{path:'entry.ts',text:changed}]}
    const ordinary=await preparePattern(next,entry,auth(next),{canvasPreview:true})
    const independent=await page.evaluate(({pattern,wasm})=>window.patternTest.parts(pattern,wasm),{pattern:ordinary,wasm:wasmBase64})
    if(independent.result.status!=='success')assert.fail(JSON.stringify(independent.result))
    assert.deepEqual(actual.canvasGeometry,independent.result.canvasGeometry)
    if(edits.length){
      const candidate=await preparePattern(next,entry,auth(next),opts)
      const witness=await page.evaluate(({before,after,motion,wasm,edits,operands})=>window.patternTest.selectiveCartesianTransition(before,after,motion,wasm,edits,operands),{before,after:candidate,motion,wasm:wasmBase64,edits,operands})
      assert.equal(witness.verified,true)
      assert.equal(witness.wrongValue,false)
      assert.equal(witness.missingEdits,false)
      assert.equal(witness.transientRejected,true)
      assert.deepEqual(witness.last,actual.canvasGeometry)
    }
  }
  const singular=await run(motion,{values:[1,0]})
  assert.equal(singular.status,'error')
  assert.equal(await page.evaluate(()=>window.patternTest.selectiveNavigation({path:['mark']})),undefined)
  const recovered=await run(motion,{values:['-0',4]})
  if(recovered.status!=='success')assert.fail(JSON.stringify(recovered))
  assert.deepEqual(recovered.canvasGeometry,baseline.canvasGeometry)
  const killed=await page.evaluate(async({pattern,wasm,authority})=>{
    const pending=window.patternTest.run(pattern,wasm,{values:[2,9]})
    window.patternTest.notifyAuthority({...authority,trusted:false})
    return await pending
  },{pattern:motion,wasm:wasmBase64,authority:auth(snapshot)})
  assert.equal(killed.status,'cancelled')
  assert.equal(await page.evaluate(()=>window.patternTest.selectiveNavigation({path:['mark']})),undefined)
  console.log('mixed passive motion actual native/Part census',JSON.stringify(baseline.demand!.counts))
}))

test('mixed Cartesian admission retains explicit read-only graph families',()=>withSourceWorker(async page=>{
  const opts={canvasPreview:true,selective:true,selectiveObserveSource:true}
  for(const [operation,expression] of [
    ['style','style(mark,{widthPx:2+2})'],
    ['transform','transform(mark,{from:a,to:b})'],
    ['split','split(edge,mark).near'],
    ['onLine','onLine(edge,{ratio:0.5})'],
  ] as const){
    const text=`import {canvas,definePart,point,segment,${operation}} from '@nuinuicad/sdk'
const Draw=definePart({draw:()=>{
  const a=point(0,0),b=point(8,0),mark=point(4,0),edge=segment(a,b)
  return {drawing:{mark,edge,passive:${expression}}}
}})
export const view=canvas({draw:()=>Draw({})})`
    const snapshot:PatternSnapshot={projectId:'held-motion-'+operation,revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
    const pattern=await preparePattern(snapshot,entry,auth(snapshot),opts)
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
    const result=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
    if(result.status!=='success')assert.fail(operation+': '+JSON.stringify(result))
    const outputs=observedSourceOutputs(result.demand!)!
    const mark=outputs.find(o=>o.path.join('.')==='mark')!
    assert.deepEqual(selectiveCartesianRoster(pattern.selective!,snapshot,entry,auth(snapshot),outputs),[])
    assert.equal(selectiveCartesianTarget(pattern.selective!,snapshot,entry,auth(snapshot),mark),undefined)
    await assert.rejects(prepareSelectiveMotion(pattern.selective!,snapshot,entry,auth(snapshot),{site:mark.site,roles:['x'],path:['mark']}),/Unproven selective motion topology/)
  }
}))

test('fresh styled Cartesian frames require the current exact presentation predecessor and keep only transient geometry',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,offset,segment,through,style,layer,inLayer} from '@nuinuicad/sdk'
const cut=layer('cut')
const paint={widthPx:3,color:'#ff0000'}
const Cold=definePart({draw:()=>({drawing:{cold:point(999,999)}})})
const Draw=definePart({draw:()=>{
 const mark=point(-0,4), a=point(-4,0), b=point(6,0)
 const guide=layer('guide')
 const tip=offset(mark,3,2), edge=segment(mark,tip), round=through(a,mark,b), hidden=point(99,99)
 inLayer(mark,cut); inLayer(edge,cut); style(edge,paint)
 inLayer(round,guide); style(round,{color:'#00ff00',widthPx:2})
 inLayer(hidden,guide); style(hidden,{visible:false})
 const alias=mark, unused=Cold({})
 return {drawing:{mark,tip,edge,round,hidden,alias}}
}})
export const view=canvas({draw:()=>Draw({})})`
  const snapshot:PatternSnapshot={projectId:'styled-cartesian',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const opts={canvasPreview:true,selective:true,selectiveObserveSource:true}
  const before=await preparePattern(snapshot,entry,auth(snapshot),opts)
  assert.ok(before.selective?.styleRevision&&before.selective?.layerPresentation)
  const site=before.selective!.sourceObservationSites!.calls.find(c=>c.operation==='point'&&text.slice(c.call.start,c.call.end)==='point(-0,4)')!
  const motion=await prepareSelectiveMotion(before.selective!,snapshot,entry,auth(snapshot),{site:site.id,roles:['x','y'],path:['mark']})
  assert.ok(motion.selective?.motion?.presentation&&!motion.selective.styleRevision)
  const vectors=[['-0',4],[2,6],[1,0],['-0',4]]
  const altered={...motion,bundle:motion.bundle.replace(/("widthPx": [^\n]+?=> )3(\))/u,(_match,prefix,suffix)=>prefix+'7'+suffix)}
  assert.notEqual(altered.bundle,motion.bundle,'actual author bundle Style property mutation witness')
  const witness=await page.evaluate(({before,motion,wasm,vectors,altered})=>window.patternTest.styledCartesianFrames(before,motion,wasm,vectors,altered),{before,motion,wasm:wasmBase64,vectors,altered})
  assert.equal(witness.wrongPresentation?.status,'error')
  if(witness.wrongPresentation?.status==='error')assert.match(witness.wrongPresentation.diagnostic,/presentation changed/)
  if(witness.initial.status!=='success')assert.fail(JSON.stringify(witness.initial))
  assert.equal(witness.absent.status,'error');assert.equal(witness.forged.status,'error');assert.equal(witness.stale.status,'error');assert.notEqual(witness.staleDuring.status,'success')
  assert.ok(witness.style&&witness.layers&&witness.owners)
  assert.equal(witness.initial.demand?.counts.parts,1)
  assert.equal(witness.initial.demand?.work.some(row=>row.site===before.selective!.sourceObservationSites!.calls.find(c=>c.operation==='point'&&text.slice(c.call.start,c.call.end)==='point(999,999)')!.id),false)
  const {drawingStyleProjection,drawingLayerProjection,drawingLayerOwners}=await import('../src/returned-parts.ts')
  for(const [index,row] of witness.frames.entries()){
    assert.equal(row.nav,undefined);assert.equal(row.style,undefined);assert.equal(row.layers,undefined);assert.equal(row.owners,undefined)
    if(index===2){assert.equal(row.result.status,'error');continue}
    if(row.result.status!=='success')assert.fail(JSON.stringify(row.result))
    assert.deepEqual(row.result.demand!.counts,witness.initial.demand!.counts)
    const [x,y]=vectors[index]!
    const next={...snapshot,revision:'2',files:[{path:'entry.ts',text:text.replace('point(-0,4)',`point(${x},${y})`)}]}
    const ordinary=await preparePattern(next,entry,auth(next),{canvasPreview:true})
    const fresh=await page.evaluate(({pattern,wasm})=>window.patternTest.parts(pattern,wasm),{pattern:ordinary,wasm:wasmBase64})
    if(fresh.result.status!=='success')assert.fail(JSON.stringify(fresh.result))
    assert.deepEqual(row.result.canvasGeometry,fresh.result.canvasGeometry)
    // Ordinary and selective current identity are independently authenticated.
    const current=await preparePattern(next,entry,auth(next),opts)
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(next))
    const evaluated=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:current,wasm:wasmBase64})
    if(evaluated.status!=='success')assert.fail(JSON.stringify(evaluated))
    assert.deepEqual(await page.evaluate(()=>window.patternTest.selectivePresentation()),drawingStyleProjection(fresh.tree!))
    assert.deepEqual(await page.evaluate(()=>window.patternTest.selectiveLayerPresentation()),drawingLayerProjection(fresh.tree!))
    assert.deepEqual(await page.evaluate(()=>window.patternTest.selectiveLayerOwners()),drawingLayerOwners(fresh.tree!))
  }
  const edits=motion.selective!.motion!.operands.map((o,i)=>({file:'entry.ts',range:o.range,oldText:text.slice(o.range.start,o.range.end),newText:i===0?'2':'6'}))
  const changed=[...edits].sort((a,b)=>b.range.start-a.range.start).reduce((src,edit)=>src.slice(0,edit.range.start)+edit.newText+src.slice(edit.range.end),text)
  const proposed={...snapshot,revision:'2',files:[{path:'entry.ts',text:changed}]}
  const candidate=await prepareSelectiveMotionFinal(motion,proposed,entry,auth(proposed),edits)
  const verified=await page.evaluate(({before,after,motion,wasm,edits})=>window.patternTest.selectiveCartesianTransition(before,after,motion,wasm,edits,[{role:'x',original:-0,value:2},{role:'y',original:4,value:6}]),{before,after:candidate,motion,wasm:wasmBase64,edits})
  assert.equal(verified.verified,true);assert.equal(verified.transientRejected,true);assert.deepEqual(verified.last,verified.live)
  const paintSnapshot={...snapshot,revision:'3',files:[{path:'entry.ts',text:text.replace('widthPx:3','widthPx:17')}]}
  const painted=await preparePattern(paintSnapshot,entry,auth(paintSnapshot),opts)
  const paintedSite=painted.selective!.sourceObservationSites!.calls.find(c=>c.operation==='point'&&paintSnapshot.files[0]!.text.slice(c.call.start,c.call.end)==='point(-0,4)')!
  const paintedMotion=await prepareSelectiveMotion(painted.selective!,paintSnapshot,entry,auth(paintSnapshot),{site:paintedSite.id,roles:['x','y'],path:['mark']})
  const negative=await page.evaluate(({before,painted,motion,wasm})=>window.patternTest.styledPaintOnlyMotion(before,painted,motion,wasm),{before,painted,motion:paintedMotion,wasm:wasmBase64})
  assert.equal(negative.paint.status,'success')
  if(negative.paint.status==='success')assert.equal(negative.paint.presentationReuse?.nativeDispatches,0)
  assert.equal(negative.read,undefined);assert.equal(negative.rejected.status,'error')
}))

test('styled Cartesian admits bounded style-only and layer-only graphs without a paint snapshot',()=>withSourceWorker(async page=>{
  const opts={canvasPreview:true,selective:true,selectiveObserveSource:true}
  for(const [imports,body] of [
    ['style','style(edge,{widthPx:4})'],
    ['layer,inLayer',"const cut=layer('cut');inLayer(edge,cut)"],
  ] as const){
    const text=`import {canvas,definePart,point,segment,${imports}} from '@nuinuicad/sdk'
const Draw=definePart({draw:()=>{
 const mark=point(0,4), edge=segment(mark,point(8,0))
 ${body}
 return {drawing:{mark,edge}}
}})
export const view=canvas({draw:()=>Draw({})})`
    const snapshot:PatternSnapshot={projectId:'single-presentation-'+imports,revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
    const normal=await preparePattern(snapshot,entry,auth(snapshot),opts)
    const target=normal.selective!.sourceObservationSites!.calls.find(c=>c.operation==='point')!
    const motion=await prepareSelectiveMotion(normal.selective!,snapshot,entry,auth(snapshot),{site:target.id,roles:['x','y'],path:['mark']})
    const witness=await page.evaluate(({normal,motion,wasm})=>window.patternTest.styledCartesianFrames(normal,motion,wasm,[[3,7]]),{normal,motion,wasm:wasmBase64})
    assert.ok(witness.style&&witness.layers&&witness.owners)
    if(witness.frames[0]!.result.status!=='success')assert.fail(JSON.stringify(witness.frames[0]!.result))
    assert.equal(witness.absent.status,'error');assert.equal(witness.stale.status,'error')
    assert.equal(witness.frames[0]!.nav,undefined);assert.equal(witness.frames[0]!.style,undefined)
  }
}))

test('private closed drawing arrays preserve actual Part occurrences and public member identity',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,segment} from '@nuinuicad/sdk'
const Piece=definePart({draw:()=>{const a=point(0,0),b=point(4,0),line=segment(a,b);return {drawing:{a,line},refs:{a,line}}}})
const Drawing=definePart({draw:()=>{
  const first=Piece({}),second=Piece({}),unused=Piece({})
  const box=[{panel:first},{panel:second}],tip=point(8,6)
  const used=segment(second.a,tip),extra=segment(first.a,tip)
  return {drawing:{box,used,extra}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'private-array-part',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const opts={canvasPreview:true,selective:true,selectiveObserveSource:true}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),opts)
  const eager=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
  const ordinary=await page.evaluate(({pattern,wasm})=>window.patternTest.parts(pattern,wasm),{pattern:eager,wasm:wasmBase64})
  if(ordinary.result.status!=='success')assert.fail(JSON.stringify(ordinary.result))
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const result=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  assert.deepEqual(result.value,ordinary.result.value);assert.deepEqual(result.canvasGeometry,ordinary.result.canvasGeometry)
  assert.equal(result.demand!.counts.parts,3);assert.equal(result.demand!.counts.constructions,9)
  const selected=observedSourceOutputs(result.demand!)!
  const first=selected.find(o=>o.path.join('.')==='box.0.panel.a')!,second=selected.find(o=>o.path.join('.')==='box.1.panel.a')!
  assert.notEqual(first.instance,second.instance)
  const navigation=await page.evaluate(()=>window.patternTest.selectiveNavigation({path:['box','1','panel','a']}))
  assert.ok(navigation);assert.deepEqual(navigation.selection.paths,[['box','1','panel','a']])
  const sites=pattern.selective!.sourceObservationSites!,target=sites.calls.filter(c=>c.operation==='segment').at(-1)!
  const scope=prepareReferencePickResolver(sites,snapshot,entry,auth(snapshot),target.id,'start',pattern.selective)
  assert.ok(scope?.([second],result.demand!.inputs)[0]?.choices.some(choice=>choice.expression==='second.a'))
  const proposal=await prepareReferencePick(sites,snapshot,entry,auth(snapshot),target.id,'start','second.a','2',pattern.selective)
  assert.ok(proposal?.pattern.selective)
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),proposal.authority)
  assert.equal(await page.evaluate(()=>window.patternTest.selectiveNavigation({path:['box','1','panel','a']})),undefined)
  const next=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:proposal.pattern,wasm:wasmBase64})
  if(next.status!=='success')assert.fail(JSON.stringify(next))
  assert.ok(verifySelectiveReferenceProposal(pattern.selective!,proposal.pattern.selective!,result.demand!,next.demand!,proposal.edit,target,'start',second))
  assert.equal(verifySelectiveReferenceProposal(pattern.selective!,proposal.pattern.selective!,result.demand!,next.demand!,proposal.edit,target,'start',first),false)
  const unreadText=text.replace('const used=segment(second.a,tip),extra=','const extra=').replace('drawing:{box,used,extra}','drawing:{box,extra}')
  const unread={...snapshot,revision:'3',files:[{path:'entry.ts',text:unreadText}]}
  const unreadPattern=await preparePattern(unread,entry,auth(unread),opts)
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),auth(unread))
  const unreadResult=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:unreadPattern,wasm:wasmBase64})
  if(unreadResult.status!=='success')assert.fail(JSON.stringify(unreadResult))
  assert.equal(unreadResult.demand!.counts.constructions,8)
  const unreadSecond=observedSourceOutputs(unreadResult.demand!)!.find(row=>row.path.join('.')==='box.1.panel.a')!
  const unreadSites=unreadPattern.selective!.sourceObservationSites!,unreadTarget=unreadSites.calls.filter(c=>c.operation==='segment').at(-1)!
  assert.equal(prepareReferencePickResolver(unreadSites,unread,entry,auth(unread),unreadTarget.id,'start',unreadPattern.selective)?.([unreadSecond],unreadResult.demand!.inputs).length,0)
  for(const invalid of [
    text.replace('[{panel:first},{panel:second}]','[...[{panel:first}],{panel:second}]'),
    text.replace('[{panel:first},{panel:second}]','[{panel:first},,{panel:second}]'),
    text.replace('return {drawing:{box,used,extra}}','box.push({panel:unused});return {drawing:{box,used,extra}}'),
  ]){
    const changed={...snapshot,files:[{path:'entry.ts',text:invalid}]}
    await assert.rejects(preparePattern(changed,entry,auth(changed),opts),/Unsupported selective Canvas/)
  }
}))

test('private static Group captures exact drawn membership without additional native work',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,segment,group,layer,inLayer} from '@nuinuicad/sdk'
const Piece=definePart({draw:()=>{
  const marks=layer('marks'),a=point(0,0),b=point(4,0),line=segment(a,b),other=point(0,0)
  const cutting=group([{a,line},a])
  return {drawing:{box:{a:inLayer(a,marks),line,cutting,alias:cutting,other}}}
}})
const Drawing=definePart({draw:()=>{const first=Piece({}),second=Piece({});return {drawing:{first,alias:first,second}}}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'private-static-groups',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const opts={canvasPreview:true,selective:true,selectiveObserveSource:true}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),opts)
  const eager=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
  const ordinary=await page.evaluate(({pattern,wasm})=>window.patternTest.parts(pattern,wasm),{pattern:eager,wasm:wasmBase64})
  if(ordinary.result.status!=='success')assert.fail(JSON.stringify(ordinary.result))
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const result=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  assert.deepEqual(result.value,ordinary.result.value);assert.deepEqual(result.canvasGeometry,ordinary.result.canvasGeometry)
  assert.equal(result.demand!.counts.parts,3);assert.equal(result.demand!.counts.constructions,8)
  assert.ok(ordinary.tree?.groups)
  const groupTarget=observedSourceOutputs(result.demand!)!.find(row=>row.path.join('.')==='first.box.a')!
  assert.equal(selectiveCartesianTarget(pattern.selective!,snapshot,entry,auth(snapshot),groupTarget),undefined)
  await assert.rejects(prepareSelectiveMotion(pattern.selective!,snapshot,entry,auth(snapshot),{site:groupTarget.site,roles:['x','y'],path:groupTarget.path}),/Unproven selective/)
  const packet=result.demand!.presentation!.returned as {groups:{aliases:{path:string[];id:number}[];members:number[][]}}
  assert.deepEqual(packet.groups.aliases,ordinary.tree.groups.aliases)
  assert.deepEqual(packet.groups.members.map(row=>[...row].sort((a,b)=>a-b)),ordinary.tree.groups.members)
  const membership=await page.evaluate(()=>({ranges:window.patternTest.selectiveRanges(),ordinary:window.patternTest.membership()}))
  assert.ok(membership.ranges);assert.equal(membership.ordinary,undefined)
  assert.ok(membership.ranges.bodies.every(row=>!Object.hasOwn(row,'object')))
  const choices=await page.evaluate(()=>window.patternTest.selectiveRangeChoices(['first','box','line']))
  assert.deepEqual(choices?.selection?.paths,[['first','box','a'],['first','box','line'],['alias','box','a'],['alias','box','line']])
  const hidden=await page.evaluate(()=>window.patternTest.selectiveRangeChoices(['second','box','line'],[['second','box','a']]))
  assert.deepEqual(hidden?.selection?.paths,[['second','box','line']])
  const missing=await page.evaluate(()=>window.patternTest.selectiveRangeChoices(['second','box','a'],[['second','box','a']]))
  assert.deepEqual(missing?.choices,[])
  for(const mutate of [
    (p:typeof packet)=>p.groups.members[0]!.push(2),
    (p:typeof packet)=>p.groups.aliases[1]!.id=1,
    (p:typeof packet)=>p.groups.aliases[0]!.path[0]='second',
    (p:typeof packet)=>Reflect.deleteProperty(p,'groups'),
  ]){
    const changed:DemandReceipt=structuredClone(result.demand!)
    mutate(changed.presentation!.returned as typeof packet)
    assert.equal(validDemand(pattern.selective!,changed,changed.id,result.canvasGeometry!,result.value),false)
  }
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),auth({...snapshot,revision:'2'}))
  assert.equal(await page.evaluate(()=>window.patternTest.selectiveRanges()),undefined)
  assert.equal(await page.evaluate(()=>window.patternTest.selectiveRangeChoices(['first','box','line'])),undefined)
  for(const bad of [
    text.replace('const cutting=group([{a,line},a])','const cutting=group([{a,line},point(1/0,0)])'),
    text.replace('const cutting=group([{a,line},a])','const cutting=group([{a,line},b])'),
    text.replace('const cutting=group([{a,line},a])','const cutting=group([a,...[line]])'),
  ]){
    const next={...snapshot,files:[{path:'entry.ts',text:bad}]}
    await assert.rejects(preparePattern(next,entry,auth(next),opts),/Unsupported selective Canvas/)
  }
}))

test('explicit return authoring appends only chosen drawing member and refreshes private native authority',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,segment} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
  const a=point(0,0),b=point(4,0),line=segment(a,b),cold=point(1/0,0)
  const more=[{a:b},{line}]
  return {drawing:{a},refs:{a}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'private-return-helper',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const opts={canvasPreview:true,selective:true,selectiveObserveSource:true}
  const before=await preparePattern(snapshot,entry,auth(snapshot),opts)
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const old=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:before,wasm:wasmBase64})
  if(old.status!=='success')assert.fail(JSON.stringify(old))
  assert.equal(old.demand!.counts.constructions,1)
  const offset=text.indexOf('drawing:{a}')+'drawing:{'.length
  assert.ok(inspectReturnGeometry(snapshot,'entry.ts',offset)?.some(row=>row.name==='more'))
  const edits=proposeReturnGeometry(snapshot,'entry.ts',offset,['more'])
  assert.ok(edits)
  const nextText=[...edits].reverse().reduce((source,edit)=>source.slice(0,edit.range.start)+edit.newText+source.slice(edit.range.end),text)
  assert.equal(nextText,text.replace('drawing:{a}','drawing:{a, more}'))
  const next={...snapshot,revision:'2',files:[{path:'entry.ts',text:nextText}]}
  const after=await preparePattern(next,entry,auth(next),opts)
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),auth(next))
  assert.equal(await page.evaluate(()=>window.patternTest.selectiveNavigation({path:['a']})),undefined)
  const actual=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:after,wasm:wasmBase64})
  if(actual.status!=='success')assert.fail(JSON.stringify(actual))
  assert.equal(actual.demand!.counts.constructions,3)
  assert.deepEqual(actual.canvasGeometry!.map(row=>row.path),[['a'],['more','0','a'],['more','1','line'],['more','1','line','start'],['more','1','line','end']])
  const fresh={...next,files:[{path:'entry.ts',text:nextText.replace(',cold=point(1/0,0)','')}]}
  const ordinary=await preparePattern(fresh,entry,auth(fresh),{canvasPreview:true})
  const oracle=await page.evaluate(({pattern,wasm})=>window.patternTest.parts(pattern,wasm),{pattern:ordinary,wasm:wasmBase64})
  if(oracle.result.status!=='success')assert.fail(JSON.stringify(oracle.result))
  assert.deepEqual(actual.canvasGeometry,oracle.result.canvasGeometry)
}))

test('explicit draw ordinary coordinate creation retains exact refs, geometry and native conversion evidence',()=>withSourceWorker(async page=>{
  const {planCoordinatePointCreation,prepareCoordinatePointCreation,verifyCoordinatePointCreation,planPointConversion,verifyPointConversion}=await import('../src/compiler.ts')
  const text=`import {canvas,definePart,point,offset,segment} from '@nuinuicad/sdk'
const Root=definePart({draw:()=>{
  const base=point(0,0),tip=point(base.x+4,base.y-3)
  const edge=segment(base,tip)
  return {drawing:{base,tip,edge},refs:{tip}}
}})
export const view=canvas({draw:()=>Root({})})`
  const snapshot:PatternSnapshot={projectId:'explicit-ordinary-authoring',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  async function evaluate(source:PatternSnapshot,pattern?:PreparedPattern){
    pattern??=await preparePattern(source,entry,auth(source),{canvasPreview:true})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(source))
    const result=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
    if(result.status!=='success')assert.fail(JSON.stringify(result))
    return {sites:pattern.sourceSites!,evidence:{geometry:result.canvasGeometry!,outputs:result.sourceOutputs!,uses:result.sourceUses!,inspections:result.sourceInspections!}}
  }
  const prior=await evaluate(snapshot)
  const proposal=planCoordinatePointCreation(prior.sites,snapshot,entry,auth(snapshot),prior.evidence,8,9,undefined,'2')
  assert.ok(proposal)
  assert.ok(proposal.snapshot.files[0]!.text.includes('drawing:{base,tip,edge, P1},refs:{tip}'))
  const prepared=await prepareCoordinatePointCreation(proposal,entry,auth(proposal.snapshot))
  const next=await evaluate(proposal.snapshot,prepared)
  assert.deepEqual(verifyCoordinatePointCreation(proposal,next.sites,next.evidence)?.path,['P1'])
  const wrong=next.evidence.outputs.map(o=>o.path[0]==='P1'?{...o,site:prior.evidence.outputs[0]!.site}:o)
  assert.equal(verifyCoordinatePointCreation(proposal,next.sites,{...next.evidence,outputs:wrong}),undefined)
  const target=next.sites.calls.find(c=>c.operation==='point'&&proposal.snapshot.files[0]!.text.slice(c.call.start,c.call.end)==='point(base.x+4,base.y-3)')!
  const converted=planPointConversion(next.sites,proposal.snapshot,entry,auth(proposal.snapshot),next.evidence,'entry.ts',target.call,'offset')
  assert.ok(converted,'existing direct ordinary point conversion should keep working on explicit draw')
  const actual=await evaluate(converted.snapshot)
  assert.deepEqual(verifyPointConversion(converted,actual.sites,actual.evidence)?.path,['tip'])
  assert.deepEqual(actual.evidence.geometry,next.evidence.geometry)
  assert.ok(converted.snapshot.files[0]!.text.includes('refs:{tip}'))
}))

test('private explicit coordinate creation proves one new actual native Point between live sessions and skips cold work',()=>withSourceWorker(async page=>{
  const {planSelectiveCoordinatePointCreation,prepareSelectiveCoordinatePointCreation,prepareCoordinatePointCreation,verifyCoordinatePointCreation}=await import('../src/compiler.ts')
  const text=`import {canvas,definePart,point,offset,segment} from '@nuinuicad/sdk'
const Root=definePart({draw:()=>{
  const base=point(0,0),tip=offset(base,12,3)
  const edge=segment(base,tip)
  const cold=point(1/0,0)
  return {drawing:{base,tip,edge},refs:{tip}}
}})
export const view=canvas({draw:()=>Root({})})`
  const snapshot:PatternSnapshot={projectId:'private-coordinate-create',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const before=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true,selective:true,selectiveObserveSource:true})
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const result=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:before,wasm:wasmBase64})
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  assert.equal(result.demand!.counts.constructions,3)
  const evidence={outputs:observedSourceOutputs(result.demand!)!,uses:result.demand!.inputs,geometry:result.canvasGeometry!}
  const plan=planSelectiveCoordinatePointCreation(before.selective!,snapshot,entry,auth(snapshot),evidence,-0,7,undefined,'2')
  assert.ok(plan)
  assert.ok(plan.snapshot.files[0]!.text.includes('const P1 = point(-0, 7)'))
  assert.ok(plan.snapshot.files[0]!.text.includes('drawing:{base,tip,edge, P1},refs:{tip}'))
  await assert.rejects(prepareCoordinatePointCreation(plan,entry,auth(plan.snapshot)),/cannot prepare ordinary/)
  await assert.rejects(prepareSelectiveCoordinatePointCreation({...plan},entry,auth(plan.snapshot)),/stale/)
  const next=await prepareSelectiveCoordinatePointCreation(plan,entry,auth(plan.snapshot))
  const witness=await page.evaluate(({before,next,wasm})=>window.patternTest.selectiveCreationWitness(before,next.pattern,next.scope,wasm),{before,next,wasm:wasmBase64})
  if(witness.original.status!=='success'||witness.updated.status!=='success')assert.fail(JSON.stringify(witness))
  assert.equal(witness.updated.demand!.counts.constructions,4)
  assert.equal(witness.updated.demand!.counts.dispatches,witness.original.demand!.counts.dispatches+1)
  assert.equal(witness.updated.demand!.counts.parts,witness.original.demand!.counts.parts)
  assert.deepEqual(witness.verified?.path,['P1'])
  assert.equal(verifyCoordinatePointCreation(plan,next.pattern.selective!.sourceObservationSites!,{
    outputs:observedSourceOutputs(witness.updated.demand!)!,uses:witness.updated.demand!.inputs,geometry:witness.updated.canvasGeometry!
  }),undefined)
  assert.equal(witness.wrong,undefined);assert.equal(witness.same,undefined);assert.equal(witness.copied,undefined);assert.equal(witness.repeated,undefined);assert.equal(witness.retired,undefined)
  assert.equal(witness.ordinary,undefined);assert.equal(witness.ordinarySource,undefined)
  const created=witness.updated.canvasGeometry!.find(g=>g.path[0]==='P1')
  assert.ok(created?.kind==='point'&&Object.is(created.point.x,-0)&&created.point.y===7)
  const ordinary={...plan.snapshot,files:[{path:'entry.ts',text:plan.snapshot.files[0]!.text.replace('const cold=point(1/0,0)','')}]}
  const eager=await preparePattern(ordinary,entry,auth(ordinary),{canvasPreview:true})
  const fresh=await page.evaluate(({pattern,wasm})=>window.patternTest.parts(pattern,wasm),{pattern:eager,wasm:wasmBase64})
  if(fresh.result.status!=='success')assert.fail(JSON.stringify(fresh.result))
  assert.deepEqual(witness.updated.canvasGeometry,fresh.result.canvasGeometry)
  const undo={...snapshot,revision:'3'}
  const restored=await preparePattern(undo,entry,auth(undo),{canvasPreview:true,selective:true,selectiveObserveSource:true})
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),auth(undo))
  const restoredResult=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:restored,wasm:wasmBase64})
  if(restoredResult.status!=='success')assert.fail(JSON.stringify(restoredResult))
  assert.deepEqual(restoredResult.canvasGeometry,result.canvasGeometry)
  assert.equal(restoredResult.demand!.counts.constructions,3)
  const undoEvidence={outputs:observedSourceOutputs(restoredResult.demand!)!,uses:restoredResult.demand!.inputs,geometry:restoredResult.canvasGeometry!}
  assert.equal(planSelectiveCoordinatePointCreation(before.selective!,undo,entry,auth(undo),undoEvidence,1,2,undefined,'4'),undefined)
  // Current unchanged text after Undo is independently admitted, not the
  // original old proof. A newly selected creation may be planned only now.
  assert.ok(planSelectiveCoordinatePointCreation(restored.selective!,undo,entry,auth(undo),undoEvidence,1,2,undefined,'4'))
  const {verifySelectiveCreation}=await import('../src/selective-point-creation.ts')
  const verify=(old:DemandReceipt,current:DemandReceipt,geometry=restoredResult.canvasGeometry!)=>verifySelectiveCreation(next.scope,before.selective!,next.pattern.selective!,old,current,geometry,witness.updated.status==='success'?witness.updated.canvasGeometry!:[])
  const old=witness.original.demand!,newReceipt=witness.updated.demand!
  assert.ok(verify(old,newReceipt,result.canvasGeometry!))
  const oldGeometry=structuredClone(result.canvasGeometry!) as CanvasGeometry[]
  const changedPoint=oldGeometry.find(g=>g.path[0]==='base')!
  assert.ok(changedPoint.kind==='point');Object.assign(changedPoint,{point:{x:50,y:0}})
  assert.equal(verify(old,newReceipt,oldGeometry),undefined)
  const changedWork=structuredClone(newReceipt)
  changedWork.work[0]!.native.push('point')
  assert.equal(verify(old,changedWork,result.canvasGeometry!),undefined)
  const wrongPresentation=structuredClone(newReceipt);wrongPresentation.presentation={returned:{},parts:[]}
  assert.equal(verify(old,wrongPresentation,result.canvasGeometry!),undefined)
  const ambiguous={...snapshot,files:[{path:'entry.ts',text:text+'\nexport const duplicate=canvas({draw:()=>Root({})})'}]}
  const ambiguousPattern=await preparePattern(ambiguous,entry,auth(ambiguous),{canvasPreview:true,selective:true,selectiveObserveSource:true})
  assert.equal(planSelectiveCoordinatePointCreation(ambiguousPattern.selective!,ambiguous,entry,auth(ambiguous),evidence,1,2,undefined,'2'),undefined)
  const styled={...snapshot,files:[{path:'entry.ts',text:text.replace('point,offset,segment','point,offset,segment,style').replace('drawing:{base,tip,edge}','drawing:{base,tip,edge:style(edge,{widthPx:3})}')} ]}
  const styledPattern=await preparePattern(styled,entry,auth(styled),{canvasPreview:true,selective:true,selectiveObserveSource:true})
  assert.equal(planSelectiveCoordinatePointCreation(styledPattern.selective!,styled,entry,auth(styled),evidence,1,2,undefined,'2'),undefined)
}))


test('private direct polar target observes exact actual fixed origin and numeric roles without granting edit authority',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,polar,segment} from '@nuinuicad/sdk'
const Draw=definePart({draw:()=>{
  const first=point(3,4),same=point(3,4),cold=point(1/0,0)
  const tip=polar({from:first,angle:-0,distance:-8})
  return {drawing:{tip,edge:segment(same,tip)}}
}})
export const view=canvas({draw:()=>Draw({})})`
  const snapshot:PatternSnapshot={projectId:'polar-private-target',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const authority=auth(snapshot)
  const plan=await preparePattern(snapshot,entry,authority,{canvasPreview:true,selective:true,selectiveObserveSource:true})
  await page.evaluate(a=>window.patternTest.reset(a,5000),authority)
  const witness=await page.evaluate(({plan,wasm})=>window.patternTest.selectivePolarTarget(plan,wasm,['tip']),{plan,wasm:wasmBase64})
  assert.equal(witness.actual.status,'success')
  if(witness.actual.status!=='success')return
  const e=witness.evidence
  assert.ok(e)
  assert.equal(witness.signedZero,true)
  assert.deepEqual(witness.roster,[['tip']])
  assert.equal(e.original.distance,-8)
  assert.deepEqual(e.from,{x:3,y:4})
  assert.deepEqual(e.result,{x:-5,y:4})
  assert.deepEqual(e.operands.map(o=>[o.role,text.slice(o.range.start,o.range.end)]),[['angle','-0'],['distance','-8']])
  assert.equal(witness.wrongPath,undefined);assert.equal(witness.clone,undefined);assert.equal(witness.revoked,undefined)
  assert.equal(witness.actual.demand!.counts.constructions,4)
  const sites=plan.selective!.sourceObservationSites!
  const actualOrigin=sites.calls.find(c=>c.id===e.origin.site)!
  assert.equal(actualOrigin.call.start,text.indexOf('point(3,4)'))
  // Equal coordinates from another actual occurrence are not the fixed operand.
  const wrong=sites.calls.find(c=>c.operation==='point'&&c.call.start!==actualOrigin.call.start&&text.slice(c.call.start,c.call.end)==='point(3,4)')!
  const receipt=structuredClone(witness.actual.demand!)
  const use=receipt.inputs.find(u=>u.target.site===e.selected.site)!
  // Changing just the consumed origin never produces motion evidence. Raw
  // receipt validators additionally reconcile the native operand key.
  const altered=structuredClone(receipt)
  const originWork=altered.work.find(w=>w.site===wrong.id)!
  altered.inputs=altered.inputs.map(u=>u.target.site===e.selected.site?{...u,input:{...originWork.origin,projection:'result' as const}}:u)
  assert.equal(validDemand(plan.selective!,altered,receipt.id,witness.actual.canvasGeometry!,witness.actual.value),false)
  assert.equal(use.input?.site,e.origin.site)
  const missing=structuredClone(receipt)
  missing.sourceObservation={...missing.sourceObservation!,inspections:missing.sourceObservation!.inspections.filter(i=>i.target.site!==e.selected.site||i.role!=='distance')}
  assert.equal(privatePolarEvidence(plan.selective!,missing,witness.actual.canvasGeometry!,['tip']),undefined)
  const ambiguous={...plan.selective!,sourceUniquePaths:plan.selective!.sourceUniquePaths!.filter(row=>row.site!==e.selected.site)}
  assert.equal(privatePolarEvidence(ambiguous,receipt,witness.actual.canvasGeometry!,['tip']),undefined)
}))


test('private polar transient frames and final proposal require exact live fixed-origin predecessor and independent fresh geometry',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,polar,segment} from '@nuinuicad/sdk'
const Draw=definePart({draw:()=>{
  const origin=point(3,4),cold=point(1/0,0)
  const tip=polar({from:origin,distance:-8,angle:-0})
  return {drawing:{tip,edge:segment(origin,tip)}}
}})
export const view=canvas({draw:()=>Draw({})})`
  const snapshot:PatternSnapshot={projectId:'private-polar-motion',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const options={canvasPreview:true,selective:true,selectiveObserveSource:true} as const
  const before=await preparePattern(snapshot,entry,auth(snapshot),options)
  const call=before.selective!.sourceObservationSites!.calls.find(c=>c.operation==='polar')!
  const request={site:call.id,path:['tip'],roles:['angle','distance'] as const}
  const motion=await prepareSelectiveMotion(before.selective!,snapshot,entry,auth(snapshot),request)
  assert.equal(motion.selective?.motion?.polar,true);assert.equal(motion.sourceSites,undefined)
  await assert.rejects(prepareSelectiveMotion(before.selective!,snapshot,entry,auth(snapshot),{...request,roles:['distance','angle']}),/Unproven selective numeric motion literal/)
  const vectors=[['-0',-8],[45,9],[90,-3]] as const
  const edits=request.roles.map((role,i)=>{const arg=call.arguments.find(a=>a.role===role)!;return {file:call.file,range:arg.value,oldText:text.slice(arg.value.start,arg.value.end),newText:String(vectors.at(-1)![i])}})
  const revise=(source:string,revision:string):PatternSnapshot=>({...snapshot,revision,files:[{path:'entry.ts',text:source}]})
  const replace=(v:readonly (number|'-0')[],cold=true)=>{const out=text.replace('distance:-8','distance:'+v[1]).replace('angle:-0','angle:'+v[0]);return cold?out:out.replace('point(1/0,0)','point(91,99)')}
  const final=revise(replace(vectors.at(-1)!), '2')
  const wrongFinal=revise(replace(vectors.at(-1)!,false),'3')
  // Use a separate compiler motion owner for the rejected extra-source edit.
  const wrongMotion=await prepareSelectiveMotion(before.selective!,snapshot,entry,auth(snapshot),request)
  await assert.rejects(prepareSelectiveMotionFinal(wrongMotion,wrongFinal,entry,auth(wrongFinal),edits),/Unproven private polar final source edit/)
  const after=await prepareSelectiveMotionFinal(motion,final,entry,auth(final),edits)
  await assert.rejects(prepareSelectiveMotionFinal(motion,final,entry,auth(final),edits),/Unproven private polar final source edit/)
  // Ordinary eager oracle cannot retain the intentionally invalid cold point;
  // use a distinct valid cold fixture, never a second required computation in the private lane.
  const ordinary=await Promise.all(vectors.map(async (v,i)=>{const own=revise(replace(v,false),'oracle'+i);return preparePattern(own,entry,auth(own),{canvasPreview:true,forceFresh:true})}))
  const witness=await page.evaluate(({before,motion,after,ordinary,wasm,edits,vectors})=>window.patternTest.selectivePolarFrames(before,motion,after,ordinary,wasm,edits,vectors),{before,motion,after,ordinary,wasm:wasmBase64,edits,vectors})
  assert.equal(witness.initial.status,'success');assert.equal(witness.absent.status,'error');assert.equal(witness.stale.status,'error')
  assert.equal(witness.final.status,'success')
  for(const frame of witness.frames){assert.equal(frame.result.status,'success');assert.equal(frame.independent.status,'success');if(frame.result.status!=='success'||frame.independent.status!=='success')continue;assert.deepEqual(frame.result.canvasGeometry,frame.independent.canvasGeometry);assert.equal(frame.result.demand?.counts.constructions,3);assert.equal(frame.read,undefined);assert.equal(frame.target,undefined)}
  assert.equal(witness.verified,true);assert.equal(witness.wrongValue,false);assert.equal(witness.missing,false);assert.equal(witness.earlier,false);assert.equal(witness.retired,false)
  assert.equal(consumePrivatePolarFinalPreparation(motion,structuredClone(after),edits),false)
  assert.equal(consumePrivatePolarFinalPreparation(structuredClone(motion),after,edits),false)
  assert.equal(consumePrivatePolarFinalPreparation(motion,after,edits.slice(1)),false)
  assert.equal(consumePrivatePolarFinalPreparation(motion,after,edits),true)
  assert.equal(consumePrivatePolarFinalPreparation(motion,after,edits),false)
}))


test('private polar fixed angle and distance slots retain exact consumed values; alias, unread repeated instance and zero-radius angle refuse',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,polar} from '@nuinuicad/sdk'
const Draw=definePart({draw:()=>{
  const origin=point(3,4),cold=point(1/0,0)
  const tip=polar({from:origin,angle:90+0,distance:-8})
  const circle=polar(origin,45,-3*2)
  const collapsed=polar(origin,15,0*2)
  return {drawing:{tip,circle,collapsed}}
}})
export const view=canvas({draw:()=>Draw({})})`
  const snapshot:PatternSnapshot={projectId:'private-polar-fixed',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const opts={canvasPreview:true,selective:true,selectiveObserveSource:true} as const
  const before=await preparePattern(snapshot,entry,auth(snapshot),opts)
  const site=before.selective!.sourceObservationSites!.calls.find(c=>c.operation==='polar')!
  const request={site:site.id,path:['tip'],roles:['distance'] as const}
  const pattern=await prepareSelectiveMotion(before.selective!,snapshot,entry,auth(snapshot),request)
  await assert.rejects(prepareSelectiveMotion(before.selective!,snapshot,entry,auth(snapshot),{...request,roles:['angle']}),/Unproven selective numeric motion literal/)
  const arg=site.arguments.find(a=>a.role==='distance')!,edits=[{file:site.file,range:arg.value,oldText:'-8',newText:'7'}]
  const vectors=[[-8],[0],[7]] as const
  const revise=(source:string,revision:string):PatternSnapshot=>({...snapshot,revision,files:[{path:'entry.ts',text:source}]})
  const next=revise(text.replace('distance:-8','distance:7'),'2')
  const after=await prepareSelectiveMotionFinal(pattern,next,entry,auth(next),edits)
  const ordinary=await Promise.all(vectors.map(async(v,i)=>{const own=revise(text.replace('distance:-8','distance:'+v[0]).replace('point(1/0,0)','point(99,99)'),'fresh'+i);return preparePattern(own,entry,auth(own),{canvasPreview:true,forceFresh:true})}))
  const result=await page.evaluate(({before,pattern,after,ordinary,wasm,edits,vectors})=>window.patternTest.selectivePolarFrames(before,pattern,after,ordinary,wasm,edits,vectors),{before,pattern,after,ordinary,wasm:wasmBase64,edits,vectors})
  assert.equal(result.verified,true)
  for(const frame of result.frames){assert.equal(frame.result.status,'success');assert.equal(frame.independent.status,'success');if(frame.result.status!=='success'||frame.independent.status!=='success')continue;assert.deepEqual(frame.result.canvasGeometry,frame.independent.canvasGeometry);assert.equal(frame.result.demand?.counts.constructions,4)}
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const witness=await page.evaluate(({before,wasm})=>window.patternTest.selectivePolarTarget(before,wasm,['tip']),{before,wasm:wasmBase64})
  assert.deepEqual(witness.roster,[['tip'],['circle']])
  assert.ok(witness.evidence&&witness.actual.status==='success')
  if(witness.actual.status!=='success')return
  const receipt=witness.actual.demand!,outputs=observedSourceOutputs(receipt)!,inspections=receipt.sourceObservation!.inspections
  const target=selectivePolarTarget(before.selective!,snapshot,entry,auth(snapshot),outputs.find(o=>o.path.join('.')==='tip')!,inspections)
  assert.deepEqual(target?.target.writable,['distance']);assert.equal(target?.target.original.angle,90)
  assert.deepEqual(selectivePolarRoster(before.selective!,snapshot,entry,auth(snapshot),outputs,inspections),[['tip'],['circle']])
  const alias=revise(text.replace('tip,circle,collapsed','tip,alias:tip,circle,collapsed'),'alias')
  const aliased=await preparePattern(alias,entry,auth(alias),opts)
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(alias))
  const aliasWitness=await page.evaluate(({aliased,wasm})=>window.patternTest.selectivePolarTarget(aliased,wasm,['tip']),{aliased,wasm:wasmBase64})
  assert.equal(aliasWitness.actual.status,'success');assert.equal(aliasWitness.evidence,undefined)
  const repeated=revise(text.replace('export const view=canvas({draw:()=>Draw({})})',`const Outer=definePart({draw:()=>{const live=Draw({}),unread=Draw({});return {drawing:{live}}}})
export const view=canvas({draw:()=>Outer({})})`),'repeated')
  const repeatedPlan=await preparePattern(repeated,entry,auth(repeated),opts)
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(repeated))
  const repeatedWitness=await page.evaluate(({repeatedPlan,wasm})=>window.patternTest.selectivePolarTarget(repeatedPlan,wasm,['live','tip']),{repeatedPlan,wasm:wasmBase64})
  assert.equal(repeatedWitness.actual.status,'success');assert.equal(repeatedWitness.evidence,undefined)
}))

test('actual isolated multifile previews retire partial authority and distinguish coincident Parts across whole and partial entries',()=>withSourceWorker(async page=>{
  const {multifileSnapshot}=await import('./demand-fixture.ts')
  const initial=multifileSnapshot()
  type MultiFile='Face.ts'|'BodyFront.ts'|'Hand.ts'|'Assembly.ts'
  const authFor=(snapshot:PatternSnapshot,file:MultiFile)=>({...inspectPatternIdentity(snapshot,{file,exportName:'view'}),trusted:true})
  const run=async(snapshot:PatternSnapshot,file:MultiFile,previous?:readonly string[])=>{
    const selectedEntry={file,exportName:'view'},authority=authFor(snapshot,file)
    if(previous){
      await page.evaluate(authority=>window.patternTest.notifyAuthority(authority),authority)
      assert.equal(await page.evaluate(path=>window.patternTest.selectiveNavigation({path}),[...previous]),undefined,'old publication retired before next entry')
    }else await page.evaluate(authority=>window.patternTest.reset(authority,5000),authority)
    const privatePattern=await preparePattern(snapshot,selectedEntry,authority,{canvasPreview:true,selective:true,selectiveObserveSource:true})
    const ordinaryPattern=await preparePattern(snapshot,selectedEntry,authority,{canvasPreview:true})
    const result=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:privatePattern,wasm:wasmBase64})
    const eager=await page.evaluate(({pattern,wasm})=>window.patternTest.fresh(pattern,wasm,{}),{pattern:ordinaryPattern,wasm:wasmBase64})
    if(result.status!=='success'||eager.status!=='success')assert.fail(JSON.stringify({result,eager}))
    assert.deepEqual(result.canvasGeometry,eager.canvasGeometry)
    assert.deepEqual(result.value,eager.value)
    assert.equal(result.sourceOutputs,undefined)
    const receipt=result.demand,plan=privatePattern.selective
    assert.ok(receipt?.sourceObservation&&plan?.sourceObservationSites)
    return {result,receipt,plan,sites:plan.sourceObservationSites,authority,entry:selectedEntry,outputs:observedSourceOutputs(receipt)!}
  }
  const face=await run(initial,'Face.ts')
  assert.equal(face.receipt.counts.constructions,3)
  assert.deepEqual(face.outputs.map(o=>o.path.join('.')).sort(),['eye','neck'])
  const body=await run(initial,'BodyFront.ts',['eye'])
  assert.equal(body.receipt.counts.constructions,5)
  assert.ok(body.outputs.every(o=>!o.path.includes('eye')))
  const first=await run(initial,'Hand.ts',['outline'])
  assert.equal(first.receipt.counts.constructions,5)
  assert.deepEqual(first.outputs.map(o=>o.path.join('.')).sort(),['line','line.end','line.start','tip'])
  assert.equal(await page.evaluate(()=>window.patternTest.selectiveNavigation({path:['seam','joint']})),undefined)
  const whole=await run(initial,'Assembly.ts',['tip'])
  assert.equal(whole.receipt.counts.constructions,16)
  const left=whole.outputs.find(o=>o.path.join('.')==='left.joint')!,right=whole.outputs.find(o=>o.path.join('.')==='right.joint')!
  assert.ok(left&&right)
  assert.equal(left.site,right.site)
  assert.notEqual(left.instance,right.instance)
  const geometry=(path:string)=>whole.result.canvasGeometry!.find(row=>row.path.join('.')===path)!
  const lg=geometry('left.joint'),rg=geometry('right.joint')
  assert.equal(lg.kind,'point');assert.equal(rg.kind,'point')
  if(lg.kind==='point'&&rg.kind==='point')assert.deepEqual(lg.point,rg.point)
  for(const side of ['left','right']){
    const nav=await page.evaluate(path=>window.patternTest.selectiveNavigation({path}),[side,'joint'])
    assert.equal(nav?.location?.file,'BodyFront.ts')
    assert.deepEqual(nav?.selection.paths,[[side,'joint']])
    assert.ok(nav?.location)
    const inverse=await page.evaluate(({file,offset,previous})=>window.patternTest.selectiveNavigation({file,offset,previous}),
      {file:nav.location.file,offset:nav.location.range.start+1,previous:{evaluation:nav.evaluation,selection:nav.selection}})
    assert.deepEqual(inverse?.selection.paths,[[side,'joint']],'Reveal must return exact prior coincident instance')
  }
  const consumer=whole.sites.calls.find(c=>c.file==='Assembly.ts'&&c.operation==='segment')!
  const reference=(selected:SourceOutput)=>referenceCopyExpressions(whole.sites,initial,whole.entry,whole.authority,'Assembly.ts',consumer.call.start,selected,whole.receipt.inputs).map(choice=>choice.expression)
  assert.deepEqual(reference(left),['left.seam.joint'])
  assert.deepEqual(reference(right),['right.seam.joint'])
  for(const path of ['left.allowance','right.outline','face.eye']){
    const hidden=whole.outputs.find(o=>o.path.join('.')===path)!
    assert.ok(hidden)
    assert.deepEqual(reference(hidden),[],path+' is private')
  }
  const proposal=await prepareReferencePick(whole.sites,initial,whole.entry,whole.authority,consumer.id,'start','left.seam.joint','pick',whole.plan)
  assert.ok(proposal?.pattern.selective)
  await page.evaluate(authority=>window.patternTest.notifyAuthority(authority),proposal.authority)
  const candidate=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:proposal.pattern,wasm:wasmBase64})
  if(candidate.status!=='success')assert.fail(JSON.stringify(candidate))
  assert.ok(candidate.demand)
  assert.deepEqual(candidate.canvasGeometry,whole.result.canvasGeometry,'coincident candidate has exactly same geometry')
  assert.equal(verifySelectiveReferenceProposal(whole.plan,proposal.pattern.selective,whole.receipt,candidate.demand,proposal.edit,consumer,'start',left),true)
  assert.equal(verifySelectiveReferenceProposal(whole.plan,proposal.pattern.selective,whole.receipt,candidate.demand,proposal.edit,consumer,'start',right),false,'same-coordinate wrong instance must not certify')
  const again=await run(initial,'Hand.ts',['left','joint'])
  assert.equal(again.receipt.counts.constructions,5)
  assert.deepEqual(again.result.canvasGeometry,first.result.canvasGeometry)
  assert.equal(await page.evaluate(()=>window.patternTest.selectiveNavigation({path:['left','joint']})),undefined)
  const changed={...initial,revision:'2',files:initial.files.map(file=>file.path==='BodyFront.ts'?{...file,text:file.text.replace('offset(face.neck,3,0)','offset(face.neck,5,0)')}:file)}
  const updated=await run(changed,'Hand.ts',['tip'])
  assert.equal(updated.receipt.counts.constructions,5)
  const tip=updated.result.canvasGeometry!.find(row=>row.path.join('.')==='tip')!
  assert.equal(tip.kind,'point')
  if(tip.kind==='point')assert.deepEqual(tip.point,{x:12,y:0})
  const updatedWhole=await run(changed,'Assembly.ts',['tip'])
  assert.equal(updatedWhole.receipt.counts.constructions,16)
  const updatedRight=updatedWhole.result.canvasGeometry!.find(row=>row.path.join('.')==='right.joint')!
  assert.equal(updatedRight.kind,'point')
  if(updatedRight.kind==='point')assert.deepEqual(updatedRight.point,{x:8,y:0})
  const final=await run(changed,'Hand.ts',['right','joint'])
  assert.equal(final.receipt.counts.constructions,5)
  assert.deepEqual(final.result.canvasGeometry,updated.result.canvasGeometry)
  // This valid dynamic export is in an unrelated file, not Hand's reachable
  // import closure. It must not force ordinary execution or poison Hand.
  const unrelated={...changed,revision:'3',files:changed.files.map(file=>file.path==='Assembly.ts'?{...file,text:file.text+`
const Dynamic=definePart({draw:()=>{const marks=[];for(let i=0;i<2;i++)marks.push(point(i,9));return {drawing:{marks}}}})
export const unsupported=canvas({draw:()=>Dynamic({})})
`}:file)}
  const isolated=await run(unrelated,'Hand.ts',['tip'])
  assert.equal(isolated.receipt.counts.constructions,5)
  assert.deepEqual(isolated.result.canvasGeometry,final.result.canvasGeometry)
}))


test('private between station verifies exact distinct endpoint receipt, signed distance and ratio frames, final source and stale refusal',()=>withSourceWorker(async page=>{
  const options={canvasPreview:true,selective:true,selectiveObserveSource:true} as const
  for(const mode of ['ratio','distance'] as const){
    const source=`import {canvas,definePart,point,between,segment} from '@nuinuicad/sdk'
const Draw=definePart({draw:()=>{
  const first=point(0,0),same=point(0,0),last=point(10,0),cold=point(1/0,0)
  const tip=between({start:first,end:last,${mode}:-0})
  return {drawing:{tip,edge:segment(same,last)}}
}})
export const view=canvas({draw:()=>Draw({})})`
    const snapshot:PatternSnapshot={projectId:'between-private-'+mode,revision:'1',dependencies:[],files:[{path:'entry.ts',text:source}]}
    const revise=(text:string,revision:string):PatternSnapshot=>({...snapshot,revision,files:[{path:'entry.ts',text}]})
    const before=await preparePattern(snapshot,entry,auth(snapshot),options)
    const call=before.selective!.sourceObservationSites!.calls.find(c=>c.operation==='between')!,arg=call.arguments.find(a=>a.role===mode)!
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
    const read=await page.evaluate(({before,wasm})=>window.patternTest.selectiveBetweenTarget(before,wasm,['tip']),{before,wasm:wasmBase64})
    assert.equal(read.actual.status,'success');assert.ok(read.evidence);assert.equal(read.clone,undefined);assert.equal(read.revoked,undefined);assert.equal(read.signedZero,true);assert.deepEqual(read.roster,[['tip']])
    if(read.actual.status!=='success'||!read.evidence)continue
    assert.deepEqual(read.evidence.geometry,{kind:'segment',path:[],start:{x:0,y:0},end:{x:10,y:0}})
    const sites=before.selective!.sourceObservationSites!,receipt=read.actual.demand!
    const outputs=observedSourceOutputs(receipt)!,rows=receipt.sourceObservation!.inspections
    const target=selectiveBetweenTarget(before.selective!,snapshot,entry,auth(snapshot),outputs.find(o=>o.path.join('.')==='tip')!,rows)
    assert.equal(target?.target.mode,mode);assert.deepEqual(target?.target.writable,['station']);assert.ok(Object.is(target?.target.station.value,-0));assert.deepEqual(selectiveBetweenRoster(before.selective!,snapshot,entry,auth(snapshot),outputs,rows),[['tip']])
    const equalOther=sites.calls.find(c=>c.operation==='point'&&c.call.start===source.lastIndexOf('point(0,0)'))!
    const wrongOrigin=receipt.work.find(w=>w.site===equalOther.id)!.origin
    const mutated=structuredClone(receipt)
    mutated.inputs=mutated.inputs.map(use=>use.target.site===call.id&&use.role==='start'?{...use,input:{...wrongOrigin,projection:'result' as const}}:use)
    assert.equal(privateBetweenEvidence(before.selective!,mutated,read.actual.canvasGeometry!,['tip']),undefined)
    assert.equal(validDemand(before.selective!,mutated,receipt.id,read.actual.canvasGeometry!,read.actual.value),false)
    const request={site:call.id,path:['tip'],roles:[mode]}
    const motion=await prepareSelectiveMotion(before.selective!,snapshot,entry,auth(snapshot),request)
    assert.equal(motion.selective!.motion!.between,true)
    await assert.rejects(prepareSelectiveMotion(before.selective!,snapshot,entry,auth(snapshot),{...request,roles:[mode,mode]}),/Unproven selective numeric motion literal/)
    const vectors=[['-0'],[-0.5],[1.25]] as const
    const replace=(v:number|'-0',cold=true)=>{const out=source.replace(mode+':-0',mode+':'+v);return cold?out:out.replace('point(1/0,0)','point(99,99)')}
    const final=revise(replace(vectors.at(-1)![0]),'2'),edits=[{file:call.file,range:arg.value,oldText:'-0',newText:'1.25'}]
    const after=await prepareSelectiveMotionFinal(motion,final,entry,auth(final),edits)
    const ordinary=await Promise.all(vectors.map(async (v,i)=>{const own=revise(replace(v[0],false),'fresh'+i);return preparePattern(own,entry,auth(own),{canvasPreview:true,forceFresh:true})}))
    const result=await page.evaluate(({before,motion,after,ordinary,wasm,edits,vectors})=>window.patternTest.selectivePolarFrames(before,motion,after,ordinary,wasm,edits,vectors),{before,motion,after,ordinary,wasm:wasmBase64,edits,vectors})
    assert.equal(result.initial.status,'success');assert.equal(result.absent.status,'error');assert.equal(result.alteredArtifact.status,'error');assert.equal(result.stale.status,'error');assert.equal(result.final.status,'success')
    for(const frame of result.frames){assert.equal(frame.result.status,'success');assert.equal(frame.independent.status,'success');if(frame.result.status!=='success'||frame.independent.status!=='success')continue;assert.deepEqual(frame.result.canvasGeometry,frame.independent.canvasGeometry);assert.equal(frame.result.demand?.counts.constructions,5);assert.equal(frame.read,undefined);assert.equal(frame.target,undefined)}
    assert.equal(result.verified,true);assert.equal(result.wrongValue,false);assert.equal(result.missing,false);assert.equal(result.earlier,false);assert.equal(result.retired,false)
    assert.equal(consumePrivateBetweenFinalPreparation(structuredClone(motion),after,edits),false);assert.equal(consumePrivatePolarFinalPreparation(motion,after,edits),false);assert.equal(consumePrivateBetweenFinalPreparation(motion,after,edits),true);assert.equal(consumePrivateBetweenFinalPreparation(motion,after,edits),false)
  }
}))


test('private wrapped Cartesian motion edits only canonical SDK inner literals and preserves actual native and source custody',()=>withSourceWorker(async page=>{
  const source=`import {canvas,definePart,point,offset,segment,numeric as n} from '@nuinuicad/sdk'
const Draw=definePart({draw:()=>{
  const base=point(3,4),cold=point(1/0,0)
  const mark=offset({from:base,dx:n((/* keep */ -0),{step:2,min:-4,max:4}),dy:n(2,{max:5})})
  return {drawing:{mark,edge:segment(base,mark)}}
}})
export const view=canvas({draw:()=>Draw({})})`
  const snapshot:PatternSnapshot={projectId:'private-wrapped-motion',revision:'1',dependencies:[],files:[{path:'entry.ts',text:source}]}
  const opts={canvasPreview:true,selective:true,selectiveObserveSource:true} as const
  const before=await preparePattern(snapshot,entry,auth(snapshot),opts)
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const initial=await page.evaluate(({before,wasm})=>window.patternTest.run(before,wasm,{}),{before,wasm:wasmBase64})
  assert.equal(initial.status,'success');if(initial.status!=='success')return
  const selected=observedSourceOutputs(initial.demand!)!.find(o=>o.path.join('.')==='mark')!
  const target=selectiveCartesianTarget(before.selective!,snapshot,entry,auth(snapshot),selected)!
  assert.ok(target.target.dx?.wrapper&&target.target.dy?.wrapper)
  assert.deepEqual(target.request.roles,['dx','dy'])
  assert.equal(selectiveCartesianTarget(structuredClone(before.selective!),snapshot,entry,auth(snapshot),selected),undefined)
  const motion=await prepareSelectiveMotion(before.selective!,snapshot,entry,auth(snapshot),target.request)
  const planned=motion.selective!.motion!
  assert.equal(planned.wrapped,true);assert.deepEqual(planned.operands.map(o=>source.slice(o.range.start,o.range.end)),['-0','2'])
  assert.deepEqual(planned.operands.map(o=>source.slice(o.wrapper!.call.start,o.wrapper!.call.end)),['n((/* keep */ -0),{step:2,min:-4,max:4})','n(2,{max:5})'])
  const revise=(v:readonly (number|'-0')[],revision:string,cold=true):PatternSnapshot=>({...snapshot,revision,files:[{path:'entry.ts',text:(cold?source:source.replace('point(1/0,0)','point(99,99)')).replace('/* keep */ -0','/* keep */ '+v[0]).replace('n(2,{max:5})','n('+v[1]+',{max:5})')}]})
  const vectors=[['-0',2],[-6,7],[3,'-0']] as const
  const afterSnapshot=revise(vectors.at(-1)!,'2')
  const edits=planned.operands.map((o,i)=>({file:'entry.ts',range:o.range,oldText:source.slice(o.range.start,o.range.end),newText:String(vectors.at(-1)![i])}))
  const wrongMotion=await prepareSelectiveMotion(before.selective!,snapshot,entry,auth(snapshot),target.request)
  const changedOptions={...afterSnapshot,revision:'bad',files:[{path:'entry.ts',text:afterSnapshot.files[0]!.text.replace('step:2','step:3')}]}
  await assert.rejects(prepareSelectiveMotionFinal(wrongMotion,changedOptions,entry,auth(changedOptions),edits),/Unproven private wrapped final source edit/)
  const callerEdits=structuredClone(edits),finalPreparation=prepareSelectiveMotionFinal(motion,afterSnapshot,entry,auth(afterSnapshot),callerEdits)
  callerEdits[0]!.newText='999'
  const after=await finalPreparation
  const ordinary=await Promise.all(vectors.map(async(v,i)=>{const own=revise(v,'fresh'+i,false);return preparePattern(own,entry,auth(own),{canvasPreview:true,forceFresh:true})}))
  const result=await page.evaluate(({before,motion,after,ordinary,wasm,edits,vectors})=>window.patternTest.selectivePolarFrames(before,motion,after,ordinary,wasm,edits,vectors),{before,motion,after,ordinary,wasm:wasmBase64,edits,vectors})
  assert.equal(result.initial.status,'success');assert.equal(result.absent.status,'error');assert.equal(result.alteredArtifact.status,'error');assert.equal(result.stale.status,'error');assert.equal(result.final.status,'success')
  for(const frame of result.frames){assert.equal(frame.result.status,'success');assert.equal(frame.independent.status,'success');if(frame.result.status!=='success'||frame.independent.status!=='success')continue;assert.deepEqual(frame.result.canvasGeometry,frame.independent.canvasGeometry);assert.equal(frame.result.demand?.counts.constructions,3);assert.equal(frame.read,undefined)}
  assert.equal(result.verified,true);assert.equal(result.genericWrapperAccepted,false);assert.equal(result.wrongValue,false);assert.equal(result.missing,false);assert.equal(result.earlier,false);assert.equal(result.retired,false)
  assert.equal(consumePrivateWrappedFinalPreparation(motion,structuredClone(after),edits),false);assert.equal(consumePrivateWrappedFinalPreparation(motion,after,callerEdits),false);assert.equal(consumePrivateWrappedFinalPreparation(motion,after,edits),true);assert.equal(consumePrivateWrappedFinalPreparation(motion,after,edits),false)
  const alias={...snapshot,revision:'alias',files:[{path:'entry.ts',text:source.replace('const base=point','const fake=n; const base=point').replace('dx:n(','dx:fake(')}]}
  await assert.rejects(preparePattern(alias,entry,auth(alias),opts),/Unsupported selective Canvas/)
}))

test('private plain nested Part belonging ranges use current actual emitted occurrences without cold work or ordinary authority',()=>withSourceWorker(async page=>{
  const {canvasRangeMembership}=await import('../src/returned-parts.ts')
  const text=`import {canvas,definePart,point,offset,segment} from '@nuinuicad/sdk'
const Piece=definePart({draw:()=>{const a=point(0,0),b=offset(a,4,0),line=segment(a,b),cold=point(97,98);return {drawing:{a,line},refs:{a}}}})
const Wrapper=definePart({draw:()=>{const panel=Piece({}),mark=point(2,3);return {drawing:{panel,mark}}}})
const Drawing=definePart({draw:()=>{const left=Wrapper({}),right=Wrapper({}),unused=Wrapper({});return {drawing:{box:{left,right},alias:left}}}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'plain-part-ranges',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const opts={canvasPreview:true,selective:true,selectiveObserveSource:true}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),opts)
  assert.equal(pattern.selective?.partRanges,true)
  assert.equal(pattern.selective?.presentationSites,undefined)
  assert.equal(pattern.sourceSites,undefined)
  const eager=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
  const ordinary=await page.evaluate(({pattern,wasm})=>window.patternTest.parts(pattern,wasm),{pattern:eager,wasm:wasmBase64})
  if(ordinary.result.status!=='success'||!ordinary.tree)assert.fail(JSON.stringify(ordinary.result))
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const observed=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
  if(observed.status!=='success'||!observed.demand)assert.fail(JSON.stringify(observed))
  assert.deepEqual(observed.canvasGeometry,ordinary.result.canvasGeometry)
  assert.equal(observed.demand.counts.parts,5)
  assert.equal(observed.demand.counts.constructions,8)
  assert.equal(observed.demand.presentation,undefined)
  assert.ok(observed.demand.partRanges)
  const range=await page.evaluate(()=>({private:window.patternTest.selectiveRanges(),ordinary:window.patternTest.membership()}))
  assert.deepEqual(range.private,canvasRangeMembership(ordinary.tree));assert.equal(range.ordinary,undefined)
  assert.notEqual(range.private!.parts.find(p=>p.path.join('.')==='box.left.panel')!.frames.at(-1)!.instance,range.private!.parts.find(p=>p.path.join('.')==='box.right.panel')!.frames.at(-1)!.instance)
  assert.equal(range.private!.parts.find(p=>p.path.join('.')==='box.left.panel')!.frames.at(-1)!.instance,range.private!.parts.find(p=>p.path.join('.')==='alias.panel')!.frames.at(-1)!.instance)
  const left=await page.evaluate(()=>window.patternTest.selectiveRangeChoices(['box','left','panel','line']))
  assert.ok(left?.choices.some(choice=>JSON.stringify(choice.paths)===JSON.stringify([['box','left','panel','a'],['box','left','panel','line']])))
  const alias=await page.evaluate(()=>window.patternTest.selectivePartRangeSequence(['alias','panel','line']))
  assert.deepEqual(alias?.first,{path:['alias','panel'],paths:[['alias','panel','a'],['alias','panel','line']]})
  assert.deepEqual(alias?.next,[{path:['alias'],paths:[['alias','panel','a'],['alias','panel','line'],['alias','mark']]}])
  const hidden=await page.evaluate(()=>window.patternTest.selectiveRangeChoices(['box','right','panel','line'],[['box','right','panel','a']]))
  assert.ok(hidden?.choices.some(choice=>JSON.stringify(choice.paths)===JSON.stringify([['box','right','panel','line']])))
  assert.deepEqual((await page.evaluate(()=>window.patternTest.selectiveRangeChoices(['box','right','panel','a'],[['box','right','panel','a']])))?.choices,[])
  assert.deepEqual((await page.evaluate(()=>window.patternTest.selectiveRangeChoices(['unused','panel','line'])))?.choices,[])
  const receipt=observed.demand
  const check=(bad:DemandReceipt)=>validDemand(pattern.selective!,bad,bad.id,observed.canvasGeometry!,observed.value)
  const missing=structuredClone(receipt);delete missing.partRanges;assert.equal(check(missing),false)
  const missingPlan={...pattern.selective!};delete missingPlan.partRanges
  assert.equal(validDemand(missingPlan,missing,missing.id,observed.canvasGeometry!,observed.value),false)
  const wrong=structuredClone(receipt);const rows=wrong.partRanges!.parts as {path:readonly string[];frame:DemandReceipt['frames'][number]}[]
  const l=rows.find(row=>row.path.join('.')==='box.left.panel')!,r=rows.find(row=>row.path.join('.')==='box.right.panel')!;l.frame=r.frame
  assert.equal(check(wrong),false)
  const extra=structuredClone(receipt);(extra.partRanges!.parts as typeof rows).push({...rows[0]!,path:['unsupported']});assert.equal(check(extra),false)
  const wrongLane=structuredClone(receipt);wrongLane.presentation=wrongLane.partRanges!;delete wrongLane.partRanges;assert.equal(check(wrongLane),false)
  const unobserved=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true,selective:true})
  assert.equal(unobserved.selective?.partRanges,undefined)
  const other=await page.evaluate(({pattern,wasm})=>window.patternTest.fresh(pattern,wasm,{}),{pattern:unobserved,wasm:wasmBase64})
  if(other.status!=='success')assert.fail(JSON.stringify(other))
  assert.deepEqual(other.canvasGeometry,observed.canvasGeometry)
  assert.deepEqual(other.demand!.counts,receipt.counts)
  assert.deepEqual(other.demand!.work.map(row=>[row.site,row.instance,row.native]),receipt.work.map(row=>[row.site,row.instance,row.native]))
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),auth({...snapshot,revision:'2'}))
  assert.equal(await page.evaluate(()=>window.patternTest.selectiveRanges()),undefined)
  assert.equal(await page.evaluate(()=>window.patternTest.selectiveRangeChoices(['box','left','panel','line'])),undefined)
}))

const selectiveComputedFixture=`import {canvas,definePart,point,offset} from '@nuinuicad/sdk'
const Draw=definePart({draw:()=>{
 const anchor=point(0,0),hiddenPoint=point(3,4)
 const hiddenOffset=offset(hiddenPoint,2,0)
 const cold=point(91,91),alias=hiddenOffset
 const tip=offset(hiddenOffset,5,6)
 return {drawing:{anchor,tip}}
}})
export const view=canvas({draw:()=>Draw({})})`

test('private computed Reveal captures only uniquely demanded direct root geometry with no ordinary Pick or cold target authority',()=>withSourceWorker(async page=>{
  const text=selectiveComputedFixture
  const snapshot:PatternSnapshot={projectId:'private-computed-reveal',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const options={canvasPreview:true,selective:true,selectiveObserveSource:true} as const
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),options)
  const ordinary=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const result=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  assert.equal(result.demand?.counts.constructions,4)
  assert.deepEqual(result.canvasGeometry?.map(g=>g.path),[['anchor'],['tip']])
  assert.equal(result.sourceOutputs,undefined)
  assert.deepEqual(observedSourceOutputs(result.demand!)?.map(g=>g.path),[['anchor'],['tip']])
  const reveals=await page.evaluate(()=>window.patternTest.computedReveals())
  assert.deepEqual(reveals?.map(r=>[r.name,r.geometry]),[
    ['hiddenPoint',{path:[],kind:'point',point:{x:3,y:4}}],
    ['hiddenOffset',{path:[],kind:'point',point:{x:5,y:4}}]
  ])
  const {computedRevealAt}=await import('../src/computed-reveal.ts')
  const sites=pattern.selective!.sourceObservationSites!
  for(const name of ['hiddenPoint','hiddenOffset']){
    assert.equal(computedRevealAt(sites,reveals,'entry.ts',text.indexOf(name+'='))?.name,name)
    assert.equal(await page.evaluate(path=>window.patternTest.selectiveNavigation({path}),[name]),undefined)
    assert.equal(await page.evaluate(path=>window.patternTest.occurrence(path),[name]),undefined)
  }
  for(const name of ['anchor','tip','cold','alias'])assert.equal(computedRevealAt(sites,reveals,'entry.ts',text.indexOf(name+'=')),undefined)
  await page.evaluate(a=>window.patternTest.notifyAuthority({...a,revision:'2'}),auth(snapshot))
  assert.equal(await page.evaluate(()=>window.patternTest.computedReveals()),undefined)
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const eager=await page.evaluate(({ordinary,wasm})=>window.patternTest.run(ordinary,wasm,{}),{ordinary,wasm:wasmBase64})
  if(eager.status!=='success')assert.fail(JSON.stringify(eager))
  assert.deepEqual(eager.canvasGeometry,result.canvasGeometry)
  const ordinaryReveals=await page.evaluate(()=>window.patternTest.computedReveals())
  assert.deepEqual(ordinaryReveals?.filter(r=>r.name==='hiddenPoint'||r.name==='hiddenOffset'),reveals)
  const repeatedText=text.replace('export const view=canvas({draw:()=>Draw({})})','const Scene=definePart({draw:()=>{const left=Draw({}),right=Draw({});return {drawing:{left}}}})\nexport const view=canvas({draw:()=>Scene({})})')
  const repeated={...snapshot,revision:'3',files:[{path:'entry.ts',text:repeatedText}]}
  const repeatedPattern=await preparePattern(repeated,entry,auth(repeated),options)
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(repeated))
  const repeatedResult=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:repeatedPattern,wasm:wasmBase64})
  assert.equal(repeatedResult.status,'success')
  assert.equal(await page.evaluate(()=>window.patternTest.computedReveals()),undefined,'unread sibling cannot make ambiguous static owner unique')
}))

test('private computed overlay receipt reuses actual native producer geometry with zero new dispatches and refuses forged cold or wrong occurrence',async()=>{
  const snapshot:PatternSnapshot={projectId:'private-computed-native',revision:'1',dependencies:[],files:[{path:'entry.ts',text:selectiveComputedFixture}]}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true,selective:true,selectiveObserveSource:true})
  const actual=await probeSourceNativeDispatches(pattern,true),without=await probeSourceNativeDispatches(pattern,false)
  assert.equal(actual.status,'success');assert.equal(without.status,'success')
  assert.equal(actual.dispatches,4)
  assert.equal(actual.dispatches,without.dispatches)
  assert.deepEqual(actual.canvasGeometry,without.canvasGeometry)
  const raw=actual.computedBindings!
  assert.equal(raw.length,2);assert.equal(without.computedBindings,undefined)
  const {decodeDemandReceipt}=await import('@nuinuicad/sdk/development')
  const receipt=decodeDemandReceipt((actual as unknown as {demandWire:string}).demandWire)
  const {acceptPrivateComputedReveals}=await import('../src/computed-reveal.ts')
  const accept=(rows:unknown)=>acceptPrivateComputedReveals(rows,pattern.selective!,receipt)
  assert.equal(accept(raw)?.length,2)
  assert.equal(accept(raw.slice(1)),undefined)
  assert.equal(accept([...raw,raw[0]]),undefined)
  const cold=pattern.selective!.sourceObservationSites!.bindings!.find(b=>b.computed?.name==='cold')!
  assert.equal(accept([{...raw[0],binding:cold.id},raw[1]]),undefined)
  assert.equal(accept([{...raw[0],origin:raw[1]!.origin},raw[1]]),undefined)
  assert.equal(accept([{...raw[0],geometry:{...raw[0]!.geometry,point:{x:111,y:222}}},raw[1]]),undefined)
})

test('combined private plain Part range and already-demanded computed overlay remain separate on one live publication',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,offset,segment} from '@nuinuicad/sdk'
const Leaf=definePart({draw:()=>{const mark=point(0,0),end=offset(mark,4,0),stroke=segment(mark,end);return {drawing:{mark,stroke}}}})
const Root=definePart({draw:()=>{const leaf=Leaf({}),unused=Leaf({});const hidden=point(3,4),shown=offset(hidden,5,0),cold=point(97,98);return {drawing:{leaf,shown}}}})
export const view=canvas({draw:()=>Root({})})`
  const snapshot:PatternSnapshot={projectId:'combined-part-range-computed',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const ordinary=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
  const eager=await page.evaluate(({pattern,wasm})=>window.patternTest.parts(pattern,wasm),{pattern:ordinary,wasm:wasmBase64})
  if(eager.result.status!=='success'||!eager.tree)assert.fail(JSON.stringify(eager.result))
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true,selective:true,selectiveObserveSource:true})
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const actual=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
  if(actual.status!=='success'||!actual.demand)assert.fail(JSON.stringify(actual))
  assert.equal(actual.demand.counts.parts,2);assert.equal(actual.demand.counts.constructions,5)
  assert.ok(actual.demand.partRanges);assert.equal(actual.demand.presentation,undefined)
  assert.deepEqual(actual.canvasGeometry,eager.result.canvasGeometry)
  assert.equal(actual.sourceOutputs,undefined)
  const evidence=await page.evaluate(()=>({ranges:window.patternTest.selectiveRanges(),computed:window.patternTest.computedReveals(),ordinary:window.patternTest.membership()}))
  const {canvasRangeMembership}=await import('../src/returned-parts.ts')
  assert.deepEqual(evidence.ranges,canvasRangeMembership(eager.tree));assert.equal(evidence.ordinary,undefined)
  assert.deepEqual(evidence.computed?.map(row=>[row.name,row.geometry]),[['hidden',{path:[],kind:'point',point:{x:3,y:4}}]])
  assert.ok(!observedSourceOutputs(actual.demand)!.some(row=>row.path.includes('hidden')||row.path.includes('cold')))
  assert.equal(await page.evaluate(()=>window.patternTest.selectiveNavigation({path:['hidden']})),undefined)
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),auth({...snapshot,revision:'2'}))
  assert.equal(await page.evaluate(()=>window.patternTest.selectiveRanges()),undefined)
  assert.equal(await page.evaluate(()=>window.patternTest.computedReveals()),undefined)
}))

test('cold computed topology admits one direct local dependency slice without minting runtime authority',()=>withSourceWorker(async page=>{
  const {inspectColdComputedTopology}=await import('../src/compiler.ts')
  const text=`import {canvas,definePart,point,offset} from '@nuinuicad/sdk'
const Draw=definePart({draw:()=>{
 const scalar=2+3
 const base=point(scalar,0)
 const hidden=offset({from:base,dx:scalar,dy:2})
 const visible=point(90,90)
 const poison=point(1/0,0)
 const alias=hidden
 return {drawing:{visible}}
}})
export const view=canvas({draw:()=>Draw({})})`
  const snapshot:PatternSnapshot={projectId:'cold-topology',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const opts={canvasPreview:true,selective:true,selectiveObserveSource:true} as const
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),opts)
  const plan=pattern.selective!
  // The actual selected preview runs independently from the requested
  // topology and leaves the cold closure untouched. This is a baseline
  // witness, not a target-only terminal execution.
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const baseline=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
  if(baseline.status!=='success')assert.fail(JSON.stringify(baseline))
  assert.equal(baseline.demand?.counts.constructions,1)
  assert.deepEqual(baseline.canvasGeometry,[{path:['visible'],kind:'point',point:{x:90,y:90}}])
  assert.equal(await page.evaluate(()=>window.patternTest.computedReveals()),undefined)
  const pos=text.indexOf('hidden=offset')
  const inspect=(at:number)=>inspectColdComputedTopology(plan,snapshot,entry,auth(snapshot),'entry.ts',at)
  const actual=inspect(pos)
  assert.ok(actual)
  assert.deepEqual(actual.producers,[text.indexOf('point(scalar,0)'),text.indexOf('offset({from:base')].map(n=>'entry.ts:'+n).sort())
  assert.ok(actual.slots.some(slot=>slot.startsWith('entry.ts:'+text.indexOf('2+3')+'-')))
  assert.ok(!actual.slots.some(slot=>slot.startsWith('entry.ts:'+text.indexOf('point(90,90)')+'-')||slot.startsWith('entry.ts:'+text.indexOf('point(1/0,0)')+'-')))
  assert.ok(inspect(text.indexOf('base=point')))
  assert.equal(inspect(text.indexOf('alias=hidden')),undefined)
  assert.equal(inspectColdComputedTopology(structuredClone(plan),snapshot,entry,auth(snapshot),'entry.ts',pos),undefined)
  assert.equal(inspectColdComputedTopology(plan,{...snapshot,revision:'2'},entry,{...auth(snapshot),revision:'2'},'entry.ts',pos),undefined)
  for(const source of [text.replace('2+3','true?2:3'),text.replace('base=point(scalar,0)','base=point(0,0)').replace('from:base','from:point(3,4)'),text.replace('()=>Draw({})','()=>{const root=Draw({});return root}')]){
    const next={...snapshot,revision:source,files:[{path:'entry.ts',text:source}]}
    const candidate=await preparePattern(next,entry,auth(next),opts)
    assert.equal(inspectColdComputedTopology(candidate.selective!,next,entry,auth(next),'entry.ts',source.indexOf('hidden=offset')),undefined)
  }
}))

test('actual isolated Chromium cold probe uses exact current independent session and leaves accepted Canvas untouched',()=>withSourceWorker(async page=>{
  const {prepareColdComputedProbe,verifyColdComputedProbe,retireColdComputedProbe,retireColdComputedProbeSession}=await import('../src/compiler.ts')
  const {decodeColdProbeReceipt}=await import('@nuinuicad/sdk/development')
  const text=`import {canvas,definePart,point,offset} from '@nuinuicad/sdk'
const Draw=definePart({draw:()=>{
 const scalar=2+3
 const base=point(scalar,0)
 const hidden=offset({from:base,dx:scalar,dy:2})
 const visible=point(90,90)
 const poison=point(1/0,0)
 return {drawing:{visible}}
}})
export const view=canvas({draw:()=>Draw({})})`
  const snapshot:PatternSnapshot={projectId:'actual-cold-probe',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]},authority=auth(snapshot)
  const baseline=await preparePattern(snapshot,entry,authority,{canvasPreview:true,selective:true,selectiveObserveSource:true})
  await page.evaluate(a=>window.patternTest.reset(a,5000),authority)
  const setup=(slot:number,forged=false)=>page.evaluate(({slot,baseline,wasm,forged})=>window.patternTest.coldSetup(slot,baseline,wasm,forged),{slot,baseline,wasm:wasmBase64,forged})
  const issue=(slot:number,offset:number)=>page.evaluate(({slot,offset})=>window.patternTest.coldIssue(slot,'entry.ts',offset),{slot,offset})
  const prepare=async(slot:number,offset:number)=>{
    const intent=await issue(slot,offset);assert.ok(intent)
    return prepareColdComputedProbe(baseline.selective!,snapshot,entry,authority,'entry.ts',offset,Uint8Array.from(wasm),intent)
  }
  const run=(slot:number,prepared:Awaited<ReturnType<typeof prepare>>,offset=prepared.offset,bytes=wasmBase64)=>page.evaluate(({slot,prepared,offset,wasm})=>window.patternTest.coldRun(slot,prepared,wasm,'entry.ts',offset),{slot,prepared,offset,wasm:bytes})
  const state=(slot:number)=>page.evaluate(slot=>window.patternTest.coldState(slot),slot)
  const base=text.indexOf('base=point'),hidden=text.indexOf('hidden=offset'),poison=text.indexOf('poison=point')
  const initial=await setup(0),separate=await setup(1)
  for(const result of [initial,separate]){
    if(result.status!=='success')assert.fail(JSON.stringify(result))
    assert.equal(result.demand?.counts.constructions,1)
    assert.deepEqual(result.canvasGeometry,[{path:['visible'],kind:'point',point:{x:90,y:90}}])
  }
  assert.equal(await issue(0,text.indexOf('visible=point')),undefined)
  const ordinaryText=text.replace('point(1/0,0)','point(99,99)').replace('drawing:{visible}','drawing:{visible,base,hidden}')
  const ordinarySnapshot={...snapshot,revision:'ordinary',files:[{path:'entry.ts',text:ordinaryText}]}
  const ordinary=await preparePattern(ordinarySnapshot,entry,auth(ordinarySnapshot),{canvasPreview:true})
  const oracle=await page.evaluate(({ordinary,wasm,authority})=>window.patternTest.coldOracle(ordinary,wasm,authority),{ordinary,wasm:wasmBase64,authority:auth(ordinarySnapshot)})
  if(oracle.status!=='success')assert.fail(JSON.stringify(oracle))
  const independentlyPrepared=await Promise.all([prepare(0,base),prepare(1,hidden)])
  for(const [slot,at,name,count] of [[0,base,'base',1],[1,hidden,'hidden',2]] as const){
    const prepared=independentlyPrepared[slot]!
    const wrong=await run(slot===0?1:0,prepared);assert.equal(wrong.result,undefined)
    const result=await run(slot,prepared);assert.ok(result.result)
    const expected:CanvasGeometry|undefined=oracle.canvasGeometry?.find(g=>g.path[0]===name)
    assert.ok(expected);assert.deepEqual(result.overlay?.geometry,{...expected,path:[]})
    assert.equal(result.current,true);assert.equal(result.readUnchanged,true);assert.equal(result.ordinaryReveals,undefined)
    const receipt=decodeColdProbeReceipt(result.result.reply.coldProbeWire)
    assert.equal(receipt.counts.dispatches,count);assert.deepEqual(receipt.work.map(row=>row.site).sort(),[...prepared.target.producers].sort())
    assert.deepEqual(verifyColdComputedProbe(prepared,baseline.selective!,snapshot,entry,authority,'entry.ts',at,Uint8Array.from(wasm),result.result.reply),result.overlay)
    const replay=await run(slot,prepared);assert.equal(replay.result,undefined);assert.deepEqual(replay.overlay,result.overlay)
  }
  const changed=await prepare(0,hidden),badBytes=Buffer.from(wasm);badBytes[0]=badBytes[0]!^1
  const beforeMismatch=await state(0)
  const mismatch=await run(0,changed,hidden,badBytes.toString('base64'));assert.equal(mismatch.result,undefined);assert.equal(mismatch.current,true)
  assert.deepEqual(mismatch.traffic,beforeMismatch.traffic)
  assert.equal((await run(0,changed)).result,undefined,'invalid exact-intent attempt cannot be reused')
  const wrongCaret=await prepare(0,hidden);assert.equal((await run(0,wrongCaret,base)).result,undefined)
  for(const tamper of [
    (p:Awaited<ReturnType<typeof prepare>>)=>({...p,bundle:p.bundle+'\n// changed'}),
    (p:Awaited<ReturnType<typeof prepare>>)=>({...p,predecessorBundleHash:'0'.repeat(64)}),
    (p:Awaited<ReturnType<typeof prepare>>)=>({...p,plan:{...p.plan,identity:{...p.plan.identity,entry:{...p.plan.identity.entry,exportName:'other'}}}}),
  ]){
    const exact=await prepare(0,hidden),before=await state(0),refused=await run(0,tamper(exact))
    assert.equal(refused.result,undefined);assert.deepEqual(refused.traffic,before.traffic);assert.equal(refused.current,true)
  }
  const old=await prepare(0,base)
  await page.evaluate(()=>window.patternTest.coldHold(0))
  const oldRun=run(0,old)
  await page.waitForFunction(()=>window.patternTest.coldHeld(0))
  const newer=await prepare(0,hidden)
  assert.equal(retireColdComputedProbe(baseline.selective!,old.intent),false)
  assert.equal(await page.evaluate(intent=>window.patternTest.coldRetire(0,intent),old.intent!),false)
  const latest=await run(0,newer);assert.ok(latest.result);assert.deepEqual((await state(0)).overlay,latest.overlay)
  assert.deepEqual(verifyColdComputedProbe(newer,baseline.selective!,snapshot,entry,authority,'entry.ts',hidden,Uint8Array.from(wasm),latest.result.reply),latest.overlay)
  assert.equal(await page.evaluate(intent=>window.patternTest.coldRetire(0,intent),old.intent!),false)
  // The older actual isolated reply was held after arrival, not fabricated.
  // Releasing it after a new accepted overlay must preserve the newer one.
  await page.evaluate(()=>window.patternTest.coldRelease(0))
  const oldCompletion=await oldRun;assert.equal(oldCompletion.result,undefined);assert.deepEqual(oldCompletion.overlay,latest.overlay)
  const oldReplay=await run(0,old);assert.equal(oldReplay.result,undefined);assert.deepEqual(oldReplay.overlay,latest.overlay)
  const retired=await prepare(0,base)
  await page.evaluate(()=>window.patternTest.coldHold(0));const retiredRun=run(0,retired)
  await page.waitForFunction(()=>window.patternTest.coldHeld(0))
  assert.equal(retireColdComputedProbe(baseline.selective!,retired.intent),true)
  assert.equal(await page.evaluate(intent=>{const result=window.patternTest.coldRetire(0,intent);window.patternTest.coldRelease(0);return result},retired.intent!),true)
  const cancelled=await retiredRun;assert.equal(cancelled.result,undefined);assert.equal(cancelled.overlay,undefined);assert.equal(cancelled.current,true)
  const wrongKind=await page.evaluate(({prepared,ordinary,wasm})=>window.patternTest.coldWrongKind(prepared,ordinary,wasm),{prepared:retired,ordinary,wasm:wasmBase64})
  assert.equal(wrongKind.status,'error')
  const invalid=await prepare(0,poison),failed=await run(0,invalid);assert.equal(failed.result,undefined);assert.equal(failed.current,true)
  await setup(2,true);const forged=await prepare(2,base),forgedResult=await run(2,forged);assert.equal(forgedResult.result,undefined);assert.equal(forgedResult.current,true)
  const stale=await prepare(0,hidden)
  await page.evaluate(()=>window.patternTest.coldHold(0));const staleRun=run(0,stale)
  await page.waitForFunction(()=>window.patternTest.coldHeld(0))
  await page.evaluate(a=>{window.patternTest.coldChangeAuthority(a);window.patternTest.coldRelease(0)},{...authority,sourceFingerprint:'different-source'})
  assert.equal((await staleRun).result,undefined);assert.equal((await state(0)).current,false)
  await page.evaluate(a=>window.patternTest.coldChangeAuthority(a),authority)
  await setup(3);await setup(1);const closing=await prepare(3,base),other=await prepare(1,base)
  assert.equal(retireColdComputedProbeSession(baseline.selective!,closing.intent!.predecessor),true)
  await page.evaluate(()=>window.patternTest.coldClose(3))
  assert.equal((await run(3,closing)).result,undefined)
  const surviving=await run(1,other);assert.ok(surviving.result)
  assert.deepEqual(verifyColdComputedProbe(other,baseline.selective!,snapshot,entry,authority,'entry.ts',base,Uint8Array.from(wasm),surviving.result.reply),surviving.overlay)
}))

test('private sequential named box authenticates selected nested leaf and branch in actual Browser Worker, without ordinary or write authority',()=>withSourceWorker(async page=>{
  const piece=`import {definePart,point,offset,segment,type Path,type Named} from '@nuinuicad/sdk'
type Paths=Named<Path>
export const Piece=definePart({draw:()=>{
  const cutting={outline:{} as Paths,notches:{} as Named<Path>,data:{} as Named<number>}
  cutting.data.width=10
  cutting.data.unused=1/0
  const base=point(0,0)
  const tip=offset(base,cutting.data.width,5)
  cutting.outline.sideLine=segment(base,tip)
  const upper=offset(cutting.outline.sideLine.end,-3,7)
  cutting.outline.upperLine=segment(cutting.outline.sideLine.end,upper)
  cutting.notches.neckMark=segment(point(1/0,0),point(3,4))
  return {drawing:{cutting},refs:{cutting}}
}})`
  const text=`import {canvas,definePart} from '@nuinuicad/sdk'
import {Piece} from './piece.ts'
const Drawing=definePart({draw:()=>{
  const first=Piece({}), second=Piece({}), unused=Piece({})
  return {drawing:{leaf:first.cutting.outline.sideLine,branch:second.cutting.outline}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'sequential-box',revision:'1',dependencies:[],files:[{path:'entry.ts',text},{path:'piece.ts',text:piece}]}
  const opts={canvasPreview:true,selective:true,selectiveObserveSource:true}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),opts)
  assert.ok(pattern.selective?.sequentialMembers?.length)
  assert.deepEqual(pattern.selective.sourceUniquePaths,[])
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const run=(pattern:PreparedPattern)=>page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
  const result=await run(pattern)
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  const receipt=result.demand!,plan=pattern.selective
  assert.equal(result.sourceOutputs,undefined);assert.equal(receipt.counts.dispatches,8);assert.equal(receipt.counts.parts,3)
  assert.ok(validDemand(plan,receipt,receipt.id,result.canvasGeometry!,result.value))
  assert.deepEqual(result.canvasGeometry!.filter(row=>row.kind==='segment').map(row=>[row.path.join('.'),row.start,row.end]),[
    ['leaf',{x:0,y:0},{x:10,y:5}],['branch.sideLine',{x:0,y:0},{x:10,y:5}],['branch.upperLine',{x:10,y:5},{x:7,y:12}]
  ])
  const side=plan.sequentialMembers!.find(member=>member.members.join('.')==='outline.sideLine')!
  const notch=plan.sequentialMembers!.find(member=>member.members.join('.')==='notches.neckMark')!
  assert.equal(piece.slice(side.key.start,side.key.end),'sideLine')
  assert.equal(piece.slice(side.initializer.start,side.initializer.end),'segment(base,tip)')
  assert.deepEqual(side.reads.filter(read=>read.file==='entry.ts').map(read=>text.slice(read.range.start,read.range.end)),['sideLine'])
  assert.equal(receipt.reads.some(read=>read.slot===notch.slot),false)
  const outputs=observedSourceOutputs(receipt)!
  const leaf=outputs.find(row=>row.path.join('.')==='leaf')!,branch=outputs.find(row=>row.path.join('.')==='branch.sideLine')!
  assert.equal(leaf.site,'piece.ts:'+side.initializer.start);assert.equal(branch.site,leaf.site);assert.notEqual(leaf.instance,branch.instance)
  const location=await page.evaluate(()=>window.patternTest.selectiveNavigation({path:['branch','sideLine']}))
  assert.deepEqual(location?.location,{file:'piece.ts',range:side.initializer})
  assert.equal(await page.evaluate(()=>window.patternTest.occurrence(['branch','sideLine'])),undefined)
  await page.evaluate(a=>window.patternTest.notifyAuthority(a),{...auth(snapshot),trusted:false})
  assert.equal(await page.evaluate(()=>window.patternTest.selectiveNavigation({path:['branch','sideLine']})),undefined)
  const badSnapshot={...snapshot,revision:'mixed data selected',files:[{path:'entry.ts',text:text.replace('leaf:first.cutting.outline.sideLine,branch:second.cutting.outline','data:first.cutting.data')},{path:'piece.ts',text:piece}]}
  const badPattern=await preparePattern(badSnapshot,entry,auth(badSnapshot),opts)
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(badSnapshot))
  const badResult=await run(badPattern)
  assert.equal(badResult.status,'error')
  if(badResult.status==='error')assert.equal(badResult.diagnostic,'Non-drawable selected member: '+JSON.stringify(['data','width']))
  assert.equal(await page.evaluate(()=>window.patternTest.selectiveNavigation({path:['data','width']})),undefined)
  // Independent ordinary eager computation with the cold-only invalid value
  // replaced: the actually selected native geometry must be identical.
  const ordinarySource={...snapshot,revision:'fresh oracle',files:[{path:'entry.ts',text},{path:'piece.ts',text:piece.replace('point(1/0,0)','point(2,0)').replace('cutting.data.unused=1/0','cutting.data.unused=123')}]}
  const ordinary=await preparePattern(ordinarySource,entry,auth(ordinarySource),{canvasPreview:true})
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(ordinarySource))
  const fresh=await run(ordinary)
  if(fresh.status!=='success')assert.fail(JSON.stringify(fresh))
  assert.deepEqual(result.canvasGeometry,fresh.canvasGeometry)
}))

test('actual Chromium ordinary and private explicit drawing reject only selected scalar members at their exact paths',()=>withSourceWorker(async page=>{
  const make=(sequential:boolean,displayChild:boolean)=>`import {canvas,definePart,point,segment,type Named,type Path} from '@nuinuicad/sdk'
const Child=definePart({draw:()=>{
  ${sequential?'const box:Named<Path|number>={};box.edge=segment(point(0,0),point(10,0));box.width=12':'const box={edge:segment(point(0,0),point(10,0)),width:12}'}
  return {drawing:{nested:{box}},refs:{width:12}}
}})
const Drawing=definePart({draw:()=>{
  const child=Child({})
  return {drawing:{${displayChild?'child':'selected:point(child.width,0)'}}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const run=async(text:string,selective:boolean)=>{
    const snapshot:PatternSnapshot={projectId:'strict-explicit-drawing',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
    const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true,...(selective?{selective:true,selectiveObserveSource:true}:{})})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
    return {pattern,result:await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})}
  }
  for(const sequential of [false,true]){
    for(const selective of [false,true]){
      const bad=await run(make(sequential,true),selective)
      assert.equal(bad.result.status,'error')
      if(bad.result.status==='error')assert.equal(bad.result.diagnostic,'Non-drawable selected member: '+JSON.stringify(['child','nested','box','width']))
      assert.equal(await page.evaluate(()=>window.patternTest.selectiveNavigation({path:['child','nested','box','edge']})),undefined)
    }
    const {result:ordinary}=await run(make(sequential,false),false)
    const {pattern,result:selected}=await run(make(sequential,false),true)
    if(ordinary.status!=='success')assert.fail(JSON.stringify(ordinary))
    if(selected.status!=='success')assert.fail(JSON.stringify(selected))
    assert.deepEqual(selected.canvasGeometry,ordinary.canvasGeometry)
    assert.deepEqual(selected.canvasGeometry,[{kind:'point',path:['selected'],point:{x:12,y:0}}])
    assert.equal(selected.demand?.counts.dispatches,1)
    assert.ok(validDemand(pattern.selective!,selected.demand!,selected.demand!.id,selected.canvasGeometry!,selected.value))
  }
}))

test('private open polyline endpoint processing preserves geometry, exact source slots and excludes cold work',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,polyline,segment,extendTrim,edge,reverse} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
  const a=point(0,0),b=point(10,0),c=point(10,10),target=point(10,6)
  const duplicate=point(10,-0)
  const original=polyline([a,b,duplicate,c]),twin=polyline([a,b,duplicate,c])
  const guide=segment(point(4,6),point(14,6))
  const shortened=extendTrim(original,'end',target),connected=edge(original,'end',guide,'start')
  const reversed=reverse(shortened),again=extendTrim(reversed,'start',point(10,8)),atJoint=extendTrim(original,'end',b)
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const cold=polyline([point(99,99),point(100,100)])
  return {drawing:{original,twin,target,guide,shortened,connected,reversed,again,atJoint}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'private-polyline-endpoint',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true,selective:true,selectiveObserveSource:true})
  const run=async(pattern:PreparedPattern)=>{await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot));return page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})}
  const result=await run(pattern),ordinary=await run(await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true}))
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  if(ordinary.status!=='success')assert.fail(JSON.stringify(ordinary))
  assert.deepEqual(result.value,ordinary.value);assert.deepEqual(result.canvasGeometry,ordinary.canvasGeometry)
  const joint=result.canvasGeometry!.find(item=>item.path.join('.')==='atJoint')
  assert.ok(joint?.kind==='polyline'&&joint.segments.length===2&&joint.length===10)
  assert.ok(Object.is(joint.segments[1]!.end.y,-0))
  const receipt=result.demand!,sites=pattern.selective!.sourceObservationSites!
  const cold=sites.calls.filter(call=>['polyline([point(99','point(99,99)','point(100,100)'].some(prefix=>text.slice(call.call.start,call.call.end).startsWith(prefix)))
  assert.equal(cold.length,3)
  assert.ok(cold.every(call=>!receipt.work.some(row=>row.site===call.id)))
  for(const mutate of [
    (row:DemandReceipt['work'][number])=>{delete row.endpointPolylineContours},
    (row:DemandReceipt['work'][number])=>{Object.assign(row.endpointPolylineContours![0]!.source[1]!,{x:11})},
    (row:DemandReceipt['work'][number])=>{Object.assign(row.endpointPolylineContours![0]!.result[1]!,{x:9})},
  ]){
    const forged=structuredClone(receipt)
    mutate(forged.work.find(row=>row.endpointPolylineContours?.length)!)
    assert.equal(validDemand(pattern.selective!,forged,forged.id,result.canvasGeometry!,result.value),false)
  }
  const outputs=observedSourceOutputs(receipt)!,original=outputs.find(row=>row.path.join('.')==='original')!,twin=outputs.find(row=>row.path.join('.')==='twin')!
  for(const [operation,role] of [['extendTrim','source'],['edge','line1']] as const){
    const call=sites.calls.find(call=>call.operation===operation)!
    assert.ok(call)
    const proposal=await prepareReferencePick(sites,snapshot,entry,auth(snapshot),call.id,role,'twin','2-'+operation,pattern.selective)
    assert.ok(proposal?.pattern.selective)
    await page.evaluate(a=>window.patternTest.reset(a,5000),proposal.authority)
    const next=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern:proposal.pattern,wasm:wasmBase64})
    if(next.status!=='success')assert.fail(JSON.stringify(next))
    assert.ok(verifySelectiveReferenceProposal(pattern.selective!,proposal.pattern.selective!,receipt,next.demand!,proposal.edit,call,role,twin))
    assert.equal(verifySelectiveReferenceProposal(pattern.selective!,proposal.pattern.selective!,receipt,next.demand!,proposal.edit,call,role,original),false)
    const contours=(geometry:typeof result.canvasGeometry)=>geometry?.map(item=>
      Object.fromEntries(Object.entries(item).filter(([key])=>key!=='pairOccurrence')))
    assert.deepEqual(contours(next.canvasGeometry),contours(result.canvasGeometry))
  }
}))


test('private polyline endpoint receipt retains complete equal-coordinate station ordinals in both directions',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,polyline,extendTrim} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
  const a=point(0,0),b=point(10,0),c=point(10,10)
  const original=polyline([a,a,b,b,c,c])
  const jointEnd=extendTrim(original,'end',b),jointStart=extendTrim(original,'start',b)
  const innerEnd=extendTrim(original,'end',point(10,6)),innerStart=extendTrim(original,'start',point(4,0))
  const outerEnd=extendTrim(original,'end',point(10,14)),outerStart=extendTrim(original,'start',point(-4,0))
  return {drawing:{original,jointEnd,jointStart,innerEnd,innerStart,outerEnd,outerStart}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'private-polyline-station-ordinals',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true,selective:true,selectiveObserveSource:true})
  const run=async(pattern:PreparedPattern)=>{await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot));return page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})}
  const result=await run(pattern),ordinary=await run(await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true}))
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  if(ordinary.status!=='success')assert.fail(JSON.stringify(ordinary))
  assert.deepEqual(result.canvasGeometry,ordinary.canvasGeometry)
  const receipt=result.demand!,sites=pattern.selective!.sourceObservationSites!
  assert.equal(validDemand(pattern.selective!,receipt,receipt.id,result.canvasGeometry!,result.value),true)
  const a={x:0,y:0},b={x:10,y:0},c={x:10,y:10}
  const cases=[
    {name:'jointEnd',vertices:[a,a,b,b],remove:2},
    {name:'jointStart',vertices:[b,b,c,c],remove:1},
    {name:'innerEnd',vertices:[a,a,b,b,{x:10,y:6}],remove:2},
    {name:'innerStart',vertices:[{x:4,y:0},b,b,c,c],remove:1},
    {name:'outerEnd',vertices:[a,a,b,b,{x:10,y:14},{x:10,y:14}],remove:4},
    {name:'outerStart',vertices:[{x:-4,y:0},{x:-4,y:0},b,b,c,c],remove:1},
  ]
  for(const item of cases){
    const output=observedSourceOutputs(receipt)!.find(row=>row.path.join('.')===item.name)!
    const row=receipt.work.find(work=>work.origin.site===output.site&&work.origin.instance===output.instance)!
    assert.equal(sites.calls.find(call=>call.id===row.site)?.operation,'extendTrim')
    const witness=row.endpointPolylineContours![0]!
    assert.deepEqual(witness.source,[a,a,b,b,c,c],item.name)
    assert.deepEqual(witness.result,item.vertices,item.name)
    const roles=new Map(receipt.sourceObservation!.inspections.filter(i=>i.target.site===row.site&&i.target.instance===row.instance).map(i=>[i.role,i.value]))
    const matches=(contour:typeof witness)=>endpointPolylineMatches(contour,roles.get('source'),roles.get('result'),roles.get('endpoint'),roles.get('target'))
    assert.equal(matches(witness),true,item.name)
    // Omitting just one member of a repeated equal-coordinate run leaves
    // endpoint and length summaries unchanged; the ordinal proof must reject
    // independently of the outer visible geometry correspondence check.
    const truncated={...witness,result:witness.result.filter((_,i)=>i!==item.remove)}
    assert.equal(matches(truncated),false,item.name)
    const forged=structuredClone(receipt)
    const altered=forged.work.find(work=>work.site===row.site&&work.instance===row.instance)!
    altered.endpointPolylineContours=[truncated]
    assert.equal(validDemand(pattern.selective!,forged,forged.id,result.canvasGeometry!,result.value),false,item.name)
  }
}))

test('private polyline endpoint proof rejects a target with an alternate finite station or terminal ray',()=>withSourceWorker(async page=>{
  // Native controls differ only at the target. The projected result itself
  // cannot detect either a competing ray or a tolerance-overlapping segment.
  const fixtures=[
    {name:'ray',points:[[0,0],[10,0],[10,10],[5,10],[5,5]],valid:[4,0],invalid:[5,0],forgedEnd:{x:5,y:0}},
    {name:'near',points:[[0,0],[10,0],[10,.0015],[0,.0015],[0,10]],valid:[5,.00025],invalid:[5,.00075],forgedEnd:{x:5,y:0}},
  ]
  for(const fixture of fixtures)for(const endpoint of ['end','start'] as const){
    const vertices=endpoint==='start'?[...fixture.points].reverse():fixture.points
    const source=(target:number[])=>`import {canvas,definePart,point,polyline,extendTrim} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
 const original=polyline([${vertices.map(p=>'point('+p.join(',')+')').join(',')}])
 const moved=extendTrim(original,'${endpoint}',point(${target.join(',')}))
 return {drawing:{original,moved}}
}})
export const view=canvas({draw:()=>Drawing({})})`
    const snap=(target:number[],revision:string):PatternSnapshot=>({projectId:'polyline-ambiguity-'+fixture.name+'-'+endpoint,revision,dependencies:[],files:[{path:'entry.ts',text:source(target)}]})
    const run=async(snapshot:PatternSnapshot,selective:boolean)=>{
      const authority=auth(snapshot),pattern=await preparePattern(snapshot,entry,authority,{canvasPreview:true,...(selective?{selective:true,selectiveObserveSource:true}:{})})
      await page.evaluate(a=>window.patternTest.reset(a,5000),authority)
      return {pattern,result:await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})}
    }
    const label=fixture.name+' '+endpoint,snapshot=snap(fixture.valid,'1')
    const {pattern,result}=await run(snapshot,true),ordinary=(await run(snapshot,false)).result
    if(result.status!=='success')assert.fail(label+' '+JSON.stringify(result))
    if(ordinary.status!=='success')assert.fail(label+' '+JSON.stringify(ordinary))
    assert.deepEqual(result.canvasGeometry,ordinary.canvasGeometry)
    const receipt=result.demand!,row=receipt.work.find(work=>work.endpointPolylineContours?.length)!,witness=row.endpointPolylineContours![0]!
    const roles=new Map(receipt.sourceObservation!.inspections.filter(i=>i.target.site===row.site&&i.target.instance===row.instance).map(i=>[i.role,i.value]))
    const observed=roles.get('result')!
    if(observed.kind!=='path')assert.fail(label)
    assert.equal(endpointPolylineMatches(witness,roles.get('source'),observed,roles.get('endpoint'),roles.get('target')),true,label)
    const forgedPoint={x:fixture.invalid[0]!,y:fixture.invalid[1]!},end=fixture.forgedEnd
    const forged={...witness,result:endpoint==='end'?[{x:0,y:0},end]:[end,{x:0,y:0}]}
    const summary={...observed,...(endpoint==='end'?{end}:{start:end}),length:end.x}
    assert.equal(endpointPolylineMatches(forged,roles.get('source'),summary,roles.get('endpoint'),{kind:'point',point:forgedPoint}),false,label)
    const altered=structuredClone(receipt)
    altered.work.find(work=>work.site===row.site&&work.instance===row.instance)!.endpointPolylineContours=[forged]
    altered.sourceObservation={...altered.sourceObservation!,inspections:altered.sourceObservation!.inspections.map(i=>
      i.target.site===row.site&&i.target.instance===row.instance?
        i.role==='target'?{...i,value:{kind:'point' as const,point:forgedPoint}}:i.role==='result'?{...i,value:summary}:i:i)}
    assert.equal(validDemand(pattern.selective!,altered,altered.id,result.canvasGeometry!,result.value),false,label)
    const invalid=snap(fixture.invalid,'2')
    for(const privateRoute of [false,true]){
      const rejected=(await run(invalid,privateRoute)).result
      assert.equal(rejected.status,'error',label)
      if(rejected.status==='error')assert.match(rejected.diagnostic,/Ambiguous polyline target station/i,label)
    }
  }
}))

test('private polyline endpoint custody requires independent full operand vertices including a hidden open reversal',()=>withSourceWorker(async page=>{
  const make=(kind:'reverse'|'transform'|'split',visible=false)=>`import {canvas,definePart,point,polyline,extendTrim,${kind}} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
 const a=point(0,0),original=polyline([a,point(10,0),point(15,5),point(20,0),point(30,0)])
 const derived=${kind==='reverse'?'reverse(original)':kind==='transform'?'transform(original,{from:a,to:point(5,0)})':'split(original,point(25,0)).near'}
 const moved=extendTrim(derived,'end',point(${kind==='reverse'?25:kind==='transform'?32:23},0))
 return {drawing:{${visible?'derived,':''}moved}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const run=async(text:string,selective:boolean)=>{
    const snapshot:PatternSnapshot={projectId:'polyline-input-contour',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
    const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true,...(selective?{selective:true,selectiveObserveSource:true}:{})})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
    return {pattern,result:await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})}
  }
  const {pattern,result}=await run(make('reverse'),true),ordinary=(await run(make('reverse'),false)).result
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  if(ordinary.status!=='success')assert.fail(JSON.stringify(ordinary))
  assert.deepEqual(result.canvasGeometry,ordinary.canvasGeometry)
  assert.deepEqual(result.canvasGeometry!.map(item=>item.path.join('.')).sort(),['moved','moved.end','moved.start'])
  assert.equal(result.canvasGeometry!.filter(item=>item.kind==='polyline').length,1)
  const receipt=result.demand!,row=receipt.work.find(work=>work.endpointPolylineContours?.length)!,witness=row.endpointPolylineContours![0]!
  assert.deepEqual(witness.source,[{x:30,y:0},{x:20,y:0},{x:15,y:5},{x:10,y:0},{x:0,y:0}])
  const roles=new Map(receipt.sourceObservation!.inspections.filter(i=>i.target.site===row.site&&i.target.instance===row.instance).map(i=>[i.role,i.value]))
  const counterfeit={...witness,source:witness.source.map((v,i)=>i===2?{x:15,y:-5}:v)}
  // The reflected hidden middle vertex leaves summary endpoints, tangents,
  // length and the retained result untouched. Local station proof alone
  // accepts it; the independent consumed reversal must reject it.
  assert.equal(endpointPolylineMatches(counterfeit,roles.get('source'),roles.get('result'),roles.get('endpoint'),roles.get('target')),true)
  const forged=structuredClone(receipt)
  forged.work.find(work=>work.site===row.site&&work.instance===row.instance)!.endpointPolylineContours=[counterfeit]
  forged.sourceObservation={...forged.sourceObservation!,pathDataDigest:demandPathDataDigest(forged,result.canvasGeometry!)}
  assert.equal(validDemand(pattern.selective!,forged,forged.id,result.canvasGeometry!,result.value),false)
  for(const kind of ['transform','split'] as const)for(const visible of [false,true]){
    const text=make(kind,visible),eager=(await run(text,false)).result
    assert.equal(eager.status,'success',kind)
    const selected=(await run(text,true)).result
    if(kind==='transform'){
      if(eager.status!=='success'||selected.status!=='success')assert.fail(JSON.stringify(selected))
      assert.deepEqual(selected.canvasGeometry,eager.canvasGeometry)
    }else{
      assert.equal(selected.status,'error',kind)
      if(selected.status==='error')assert.match(selected.diagnostic,/Unsupported private polyline endpoint: complete input contour proof unavailable/,kind)
    }
  }
}))

test('private polyline transform endpoint custody uses one independent native contour witness per actual producer',()=>withSourceWorker(async page=>{
  const fixtures:readonly {name:string;call:(subject:string)=>string;spec:PolylineContourTransform}[]=[
    {name:'move',call:subject=>`transform(${subject},{from:a,to:destination,angle,scale,mirrorX})`,spec:{kind:'move',from:[-0,-0],to:[3,-4],angle:37,scale:1.25,mirrorX:true}},
    {name:'axis',call:subject=>`mirrorMove(${subject},point(2,3),point(7,11))`,spec:{kind:'reflect',axisPoint1:[2,3],axisPoint2:[7,11]}},
    {name:'zero',call:subject=>`transform(${subject},{from:a,angle:-0})`,spec:{kind:'move',from:[-0,-0],to:[-0,-0],angle:-0,scale:1,mirrorX:false}},
  ]
  const module=new WebAssembly.Module(Uint8Array.from(wasm))
  for(const fixture of fixtures)for(const visible of [false,true]){
    // Use the actual native coordinates as authored literal targets rather
    // than granting a new proof to a computed Point expression.
    const targets=createPolylineContourWitness(()=>module)([{x:5,y:0},{x:6,y:0}],fixture.spec)
    const literal=(index:number)=>'point('+[targets[index]!.x,targets[index]!.y].map(v=>Object.is(v,-0)?'-0':String(v)).join(',')+')'
    const source=(other:boolean)=>`import {canvas,definePart,point,polyline,extendTrim,transform,mirrorMove} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
 const a=point(-0,-0),original=polyline([a,a,point(10,0),point(15,${other?-5:5}),point(20,0),point(30,0),point(30,0)])
 ${fixture.name==='move'?'const destination=point(3,-4),angle=37,scale=1.25,mirrorX=true':''}
 const moved=${fixture.call('original')}
 const first=extendTrim(moved,'end',${literal(0)})
 const second=extendTrim(moved,'end',${literal(1)})
 // eslint-disable-next-line @typescript-eslint/no-unused-vars
 const cold=polyline([point(100,100),point(101,101)])
 return {drawing:{${visible||other?'moved,':''}first,alias:first,second}}
}})
export const view=canvas({draw:()=>Drawing({})})`
    const run=async(text:string,selective:boolean)=>{
      const snapshot:PatternSnapshot={projectId:'transform-contour-'+fixture.name+'-'+visible,revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
      const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true,...(selective?{selective:true,selectiveObserveSource:true}:{})})
      await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
      return {pattern,result:await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})}
    }
    const text=source(false),{pattern,result}=await run(text,true),ordinary=(await run(text,false)).result
    if(result.status!=='success')assert.fail(fixture.name+' '+JSON.stringify(result))
    if(ordinary.status!=='success')assert.fail(JSON.stringify(ordinary))
    assert.deepEqual(result.canvasGeometry,ordinary.canvasGeometry)
    const receipt=result.demand!,sites=pattern.selective!.sourceObservationSites!
    const cold=sites.calls.filter(call=>['polyline([point(100','point(100,100)','point(101,101)'].some(prefix=>text.slice(call.call.start,call.call.end).startsWith(prefix)))
    assert.equal(cold.length,3)
    assert.ok(cold.every(call=>!receipt.work.some(row=>row.site===call.id)))
    const actualRows=receipt.work.filter(row=>row.endpointPolylineContours?.length)
    assert.equal(actualRows.length,2)
    const witness=createPolylineContourWitness(()=>module)
    let calls=0
    const verify=(r:DemandReceipt,id=r.id)=>validDemand(pattern.selective!,r,id,result.canvasGeometry!,result.value,undefined,undefined,undefined,(points,spec)=>{calls++;return witness(points,spec)})
    assert.equal(verify(receipt),true,fixture.name)
    assert.equal(calls,1,'two consumers and an output alias must share one verified transformed contour')
    assert.equal(validDemand(pattern.selective!,receipt,receipt.id,result.canvasGeometry!,result.value),false,'missing independent native witness')
    calls=0
    assert.equal(verify(receipt,'retired'),false)
    assert.equal(calls,0,'retired publication cannot invoke the trusted verifier')
    const alternate=(await run(source(true),false)).result
    if(alternate.status!=='success')assert.fail(JSON.stringify(alternate))
    const body=alternate.canvasGeometry!.find(item=>item.path.join('.')==='moved')
    assert.ok(body?.kind==='polyline')
    const counterfeitSource=[body.start,...body.segments.map(edge=>edge.end)]
    const row=actualRows[1]!,contour=row.endpointPolylineContours![0]!
    const roles=new Map(receipt.sourceObservation!.inspections.filter(i=>i.target.site===row.site&&i.target.instance===row.instance).map(i=>[i.role,i.value]))
    const counterfeit={...contour,source:counterfeitSource}
    assert.equal(endpointPolylineMatches(counterfeit,roles.get('source'),roles.get('result'),roles.get('endpoint'),roles.get('target')),true,'the removed tail alone does not disprove the endpoint summary')
    const forged=structuredClone(receipt)
    forged.work.find(work=>work.site===row.site&&work.instance===row.instance)!.endpointPolylineContours=[counterfeit]
    forged.sourceObservation={...forged.sourceObservation!,pathDataDigest:demandPathDataDigest(forged,result.canvasGeometry!)}
    // The first genuine consumer has already verified the source; the second
    // still has to compare its own submitted complete contour after a hit.
    calls=0
    assert.equal(verify(forged),false)
    assert.equal(calls,1)
  }
}))

test('private contour verifier does not grant endpoint authority to unresolved aggregate member lineage',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,polyline,transform,reverse,extendTrim} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
 const a=point(0,0),b=point(10,0),c=point(10,10)
 const line=polyline([a,b,c]),twin=polyline([a,b,c])
 const copied=transform({line,alias:line,twin},{from:a,to:point(4,3)})
 const backwards=reverse(copied.alias)
 const cut=extendTrim(backwards,'end',point(14,7))
 return {drawing:{cut,copy:copied.line,other:copied.twin}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const run=async(text:string,selective:boolean)=>{
    const snapshot:PatternSnapshot={projectId:'contour-aggregate',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
    const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true,...(selective?{selective:true,selectiveObserveSource:true}:{})})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
    return {pattern,result:await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})}
  }
  const module=new WebAssembly.Module(Uint8Array.from(wasm))
  for(const demanded of [true,false]){
    const selected=demanded?text:text.replace('cut,copy:','copy:').replace(" const cut=extendTrim(backwards,'end',point(14,7))\n",'')
      .replace(" const backwards=reverse(copied.alias)\n",'').replace(',reverse,extendTrim','')
    const {pattern,result}=await run(selected,true),ordinary=(await run(selected,false)).result
    if(ordinary.status!=='success')assert.fail(JSON.stringify(ordinary))
    if(demanded){
      assert.equal(result.status,'error')
      if(result.status==='error')assert.match(result.diagnostic,/Unsupported private polyline endpoint: complete input contour proof unavailable/)
      continue
    }
    if(result.status!=='success')assert.fail(JSON.stringify(result))
    assert.deepEqual(result.canvasGeometry,ordinary.canvasGeometry)
    const receipt=result.demand!,aggregate=receipt.work.find(row=>row.aggregate)!
    assert.equal(aggregate.aggregate?.members.length,2)
    const witness=createPolylineContourWitness(()=>module)
    let count=0
    assert.ok(validDemand(pattern.selective!,receipt,receipt.id,result.canvasGeometry!,result.value,undefined,undefined,undefined,(points,spec)=>{
      count++;return witness(points,spec)
    }))
    assert.equal(count,0,'no endpoint demand means no contour witness')
  }
}))

test('private contour witness memo shares exact inputs but not equal-coordinate independent sources',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,polyline,transform,extendTrim} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
 const a=point(0,0),b=point(10,0),c=point(10,10)
 const line=polyline([a,b,c]),twin=polyline([a,b,c])
 const first=transform(line,{from:a,to:point(4,3)})
 const second=transform(line,{from:a,to:point(4,3)})
 const other=transform(twin,{from:a,to:point(4,3)})
 const cut1=extendTrim(first,'end',point(14,7))
 const cut2=extendTrim(second,'end',point(14,7))
 const cut3=extendTrim(other,'end',point(14,7))
 return {drawing:{cut1,cut2,cut3}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const snapshot:PatternSnapshot={projectId:'contour-memo',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true,selective:true,selectiveObserveSource:true})
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const result=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  const receipt=result.demand!,witness=createPolylineContourWitness(()=>new WebAssembly.Module(Uint8Array.from(wasm)))
  let calls=0
  assert.ok(validDemand(pattern.selective!,receipt,receipt.id,result.canvasGeometry!,result.value,undefined,undefined,undefined,(points,spec)=>{
    calls++;return witness(points,spec)
  }))
  assert.equal(calls,2)
}))

test('private polyline transform contour options are independently pinned to checked authored values',()=>withSourceWorker(async page=>{
  const program=(expression:string,displayOnly=false)=>`import {canvas,definePart,point,offset,polyline,transform,mirrorMove,extendTrim} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
 const initial=polyline([point(0,0),point(0,10),point(10,10),point(10,20),point(0,20),point(0,30)])
 const derived=${expression}
 ${displayOnly?'':'const moved=extendTrim(derived,\'end\',point(0,5))'}
 return {drawing:{${displayOnly?'derived':'moved'}}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const run=async(text:string,selective:boolean)=>{
    const snapshot:PatternSnapshot={projectId:'polyline-authored-transform-options',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
    const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true,...(selective?{selective:true,selectiveObserveSource:true}:{})})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
    return {pattern,result:await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})}
  }
  const module=new WebAssembly.Module(Uint8Array.from(wasm))
  const cases=[
    {expression:'transform(initial,{from:point(0,0),to:point(0,0),angle:0,scale:1,mirrorX:false})',roles:['angle','scale','mirrorX','from','to']},
    {expression:'mirrorMove(initial,point(0,0),point(0,10))',roles:['axisPoint1','axisPoint2']},
  ]
  for(const fixture of cases){
    const text=program(fixture.expression),{pattern,result}=await run(text,true),ordinary=(await run(text,false)).result
    if(result.status!=='success')assert.fail(JSON.stringify(result))
    if(ordinary.status!=='success')assert.fail(JSON.stringify(ordinary))
    assert.deepEqual(result.canvasGeometry,ordinary.canvasGeometry)
    const receipt=result.demand!,plan=pattern.selective!,transformed=receipt.work.find(row=>plan.calls.find(call=>call.id===row.site)?.contourTransform)!
    assert.ok(transformed)
    const expected=plan.calls.find(call=>call.id===transformed.site)!.contourTransform!
    const verify=(r:DemandReceipt)=>{
      let calls=0
      const witness=createPolylineContourWitness(()=>module)
      const ok=validDemand(plan,r,r.id,result.canvasGeometry!,result.value,undefined,undefined,undefined,(points,spec)=>{
        calls++;return witness(points,spec)
      })
      return {ok,calls}
    }
    assert.deepEqual(verify(receipt),{ok:true,calls:1})
    for(const role of fixture.roles){
      const forged=structuredClone(receipt),work=forged.work.find(row=>row.site===transformed.site)!
      const packet=forged.sourceObservation!
      let inspections=packet.inspections
      if(role==='mirrorX'){
        assert.ok(expected.kind==='move'&&expected.mirrorX===false)
        work.constructionChoices=work.constructionChoices!.map(choice=>choice.role===role?{...choice,value:true}:choice)
        inspections=inspections.map(i=>i.target.site===work.site&&i.role===role?{...i,value:{kind:'boolean',value:true}}:i)
        const endpoint=forged.work.find(row=>row.endpointPolylineContours?.length)!,contour=endpoint.endpointPolylineContours![0]!
        const alternate={...contour,source:contour.source.map(p=>({x:p.x===0?p.x:-p.x,y:p.y}))}
        // Exact historical attack: transform mirror choice and inspection are
        // both altered, only the subsequently discarded contour changes.
        const actualRoles=new Map(packet.inspections.filter(i=>i.target.site===endpoint.site).map(i=>[i.role,i.value]))
        assert.equal(endpointPolylineMatches(alternate,actualRoles.get('source'),actualRoles.get('result'),actualRoles.get('endpoint'),actualRoles.get('target')),true)
        endpoint.endpointPolylineContours=[alternate]
      }else if(role==='angle'||role==='scale'){
        const value=role==='angle'?37:2
        work.constructionNumbers=work.constructionNumbers!.map(number=>number.role===role?{...number,value}:number)
        inspections=inspections.map(i=>i.target.site===work.site&&i.role===role?{...i,value:{kind:'number',value}}:i)
      }else{
        const input=forged.inputs.find(use=>use.target.site===work.site&&use.role===role)?.input
        assert.ok(input)
        const original=inspections.find(i=>i.target.site===input.site&&i.role==='result')?.value
        assert.ok(original?.kind==='point')
        const point={x:original.point.x+1,y:original.point.y}
        inspections=inspections.map(i=>i.target.site===input.site?
          i.role==='x'?{...i,value:{kind:'number',value:point.x}}:i.role==='result'?{...i,value:{kind:'point',point}}:i:
          i.target.site===work.site&&i.role===role?{...i,value:{kind:'point',point}}:i)
      }
      forged.sourceObservation={...packet,inspections}
      forged.sourceObservation={...forged.sourceObservation,pathDataDigest:demandPathDataDigest(forged,result.canvasGeometry!)}
      // Even if every supplied field now agrees, no native witness may run
      // against a spec that differs from the host's checked authored proof.
      assert.deepEqual(verify(forged),{ok:false,calls:0},role)
    }
    if(expected.kind==='move'){
      // The transform option proof alone is not enough: independently
      // ground the original ordered Point constructor values as well.
      const alteredSource=structuredClone(receipt)
      const poly=plan.calls.find(call=>call.contourGrounding?.kind==='polyline')!
      const proof=poly.contourGrounding!
      if(proof.kind!=='polyline')assert.fail('missing polyline proof')
      const changedPoints=new Set(proof.points.filter(point=>point.x===10).map(point=>point.site))
      const changedRoles=new Set(proof.points.flatMap((point,i)=>changedPoints.has(point.site)?['points['+i+']']:[]))
      assert.equal(changedPoints.size,2)
      alteredSource.sourceObservation={...alteredSource.sourceObservation!,inspections:alteredSource.sourceObservation!.inspections.map(i=>{
        if(changedPoints.has(i.target.site)&&i.role==='x')return {...i,value:{kind:'number',value:-10}}
        if(changedPoints.has(i.target.site)&&i.role==='result'&&i.value.kind==='point')return {...i,value:{kind:'point',point:{...i.value.point,x:-10}}}
        if(i.target.site===poly.id&&changedRoles.has(i.role)&&i.value.kind==='point')return {...i,value:{kind:'point',point:{...i.value.point,x:-10}}}
        return i
      })}
      const endpoint=alteredSource.work.find(row=>row.endpointPolylineContours?.length)!,contour=endpoint.endpointPolylineContours![0]!
      endpoint.endpointPolylineContours=[{...contour,source:contour.source.map(p=>({x:p.x===0?p.x:-p.x,y:p.y}))}]
      alteredSource.sourceObservation={...alteredSource.sourceObservation,pathDataDigest:demandPathDataDigest(alteredSource,result.canvasGeometry!)}
      assert.deepEqual(verify(alteredSource),{ok:false,calls:0},'coordinated changed original hidden Point roles')
      const forged=structuredClone(receipt),row=forged.work.find(work=>work.site===transformed.site)!
      const input=forged.inputs.find(use=>use.target.site===row.site&&use.role==='from')!,other=forged.inputs.find(use=>use.target.site===row.site&&use.role==='to')!
      assert.ok(input.input&&other.input&&!Object.is(input.input.site,other.input.site))
      // Equal-valued points must not be interchangeable option producers,
      // including when all Worker copies of the operand occurrence change.
      const index=row.operands.findIndex(key=>JSON.parse(key)[0]==='from')
      assert.ok(index>=0)
      Object.assign(input,{input:other.input})
      row.operands[index]=JSON.stringify(['from',other.input.instance,other.input.site,other.input.projection,other.input.splitId,input.cornerArguments])
      row.authoredTransform![index]=other.input
      forged.sourceObservation={...forged.sourceObservation!,pathDataDigest:demandPathDataDigest(forged,result.canvasGeometry!)}
      assert.deepEqual(verify(forged),{ok:false,calls:0},'same-coordinate wrong Point occurrence')
    }
  }
  for(const expression of [
    'transform(initial,{from:point(0,0),scale:1+0})',
    'transform(initial,{from:offset(point(0,0),0,0)})',
  ]){
    const ordinary=(await run(program(expression),false)).result
    assert.equal(ordinary.status,'success')
    const rejected=(await run(program(expression),true)).result
    assert.equal(rejected.status,'error')
    if(rejected.status==='error')assert.match(rejected.diagnostic,/Unsupported private polyline endpoint: complete input contour proof unavailable/)
    // A display-only transform keeps the existing private drawing contract.
    const display=(await run(program(expression,true),true)).result
    assert.equal(display.status,'success')
  }
}))

test('private transformed contour chains promote only independently grounded exact retained vertex runs',()=>withSourceWorker(async page=>{
  const common=`const a=point(0,0),b=point(10,0),c=point(10,10)
 const initial=polyline([a,b,b,c])`
  const cases=[
    {name:'vertex-prerequisite',body:`${common}
 const trimmed=extendTrim(initial,'end',b)
 const moved=transform(trimmed,{from:a,to:point(2,2)})
 const final=extendTrim(moved,'end',point(7,2))`,accept:true},
    {name:'prior-interior',body:`${common}
 const trimmed=extendTrim(initial,'end',point(10,5))
 const moved=transform(trimmed,{from:a,to:point(2,2)})
 const final=extendTrim(moved,'end',point(12,4))`,accept:false},
    {name:'transformed-vertex-then-trim',body:`${common}
 const moved=transform(initial,{from:a,to:point(2,2)})
 const trimmed=extendTrim(moved,'end',point(12,2))
 const final=extendTrim(trimmed,'end',point(7,2))`,accept:true},
    {name:'transformed-interior-then-trim',body:`${common}
 const moved=transform(initial,{from:a,to:point(2,2)})
 const trimmed=extendTrim(moved,'end',point(12,7))
 const final=extendTrim(trimmed,'end',point(12,4))`,accept:false},
    {name:'transformed-extension-then-trim',body:`${common}
 const moved=transform(initial,{from:a,to:point(2,2)})
 const extended=extendTrim(moved,'end',point(12,15))
 const final=extendTrim(extended,'end',point(12,14))`,accept:false},
    {name:'computed-target',body:`${common}
 const moved=transform(initial,{from:a,to:point(2,2)})
 const final=extendTrim(moved,'end',offset(point(12,2),0,5))`,accept:false},
    {name:'computed-input',body:`const a=point(0,0),b=point(5+5,0),c=point(10,10)
 const initial=polyline([a,b,c])
 const moved=transform(initial,{from:a,to:point(2,2)})
 const final=extendTrim(moved,'end',point(12,7))`,accept:false},
    {name:'transformed-edge',body:`${common}
 const moved=transform(initial,{from:a,to:point(2,2)})
 const final=edge(moved,'end',segment(point(9,7),point(15,7)),'start').first`,accept:false},
  ]
  const run=async(body:string,name:string,selective:boolean)=>{
    const text=`import {canvas,definePart,point,offset,polyline,segment,transform,extendTrim,edge} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
 ${body}
 return {drawing:{final}}
}})
export const view=canvas({draw:()=>Drawing({})})`
    const snapshot:PatternSnapshot={projectId:'grounded-chain-'+name,revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
    const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true,...(selective?{selective:true,selectiveObserveSource:true}:{})})
    await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
    return {pattern,result:await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})}
  }
  for(const item of cases){
    const ordinary=(await run(item.body,item.name,false)).result,{pattern,result}=await run(item.body,item.name,true)
    if(ordinary.status!=='success')assert.fail(item.name+' '+JSON.stringify(ordinary))
    if(item.accept){
      if(result.status!=='success')assert.fail(item.name+' '+JSON.stringify(result))
      assert.deepEqual(result.canvasGeometry,ordinary.canvasGeometry,item.name)
      const receipt=result.demand!,native=createPolylineContourWitness(()=>new WebAssembly.Module(Uint8Array.from(wasm)))
      assert.ok(validDemand(pattern.selective!,receipt,receipt.id,result.canvasGeometry!,result.value,undefined,undefined,undefined,native),item.name)
    }else{
      assert.equal(result.status,'error',item.name)
      if(result.status==='error')assert.match(result.diagnostic,/Unsupported private polyline endpoint: complete input contour proof unavailable/,item.name)
    }
  }
}))

test('ordinary local Named final-write binding proves exact Copy/Pick/Reveal and rejects same-kind forged members',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,segment,offset,type Named,type Path,type Point} from '@nuinuicad/sdk'
const Draw=definePart({draw:()=>{
 const cutting={lines:{} as Named<Path>,data:{} as Named<number>}
 cutting.data.width=10
 cutting.lines.side=segment(point(0,0),point(cutting.data.width,0))
 const early=offset(cutting.lines.side.end,2,3)
 cutting.lines.upper=segment(cutting.lines.side.end,point(10,5))
 const other:Named<Path>={}
 other.side=segment(point(0,0),point(10,0))
 const marks:Named<Point>={}
 marks.alt=point(2,3)
 marks.alias=marks.alt
 const picked=offset(cutting.lines.side.end,1,2)
 return {drawing:{cutting:cutting.lines,other,marks,picked,early}}
}})
export const view=canvas({draw:()=>Draw({})})`
  const snapshot:PatternSnapshot={projectId:'ordinary-local-named',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
  const run=async(pattern:PreparedPattern,authority:ExecutionAuthority)=>{
    await page.evaluate(a=>window.patternTest.reset(a,5000),authority)
    return page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
  }
  const result=await run(pattern,auth(snapshot))
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  const sites=pattern.sourceSites!,outputs=result.sourceOutputs!,uses=result.sourceUses!
  assert.ok(outputs&&uses,'ordinary session must admit the actual Named binding receipt')
  const record=sites.bindings!.find(b=>text.slice(b.name.start,b.name.end)==='cutting')!
  const sideMember=record.sequential!.members.find(row=>row.members.join('.')==='lines.side')!
  assert.equal(text.slice(sideMember.key.start,sideMember.key.end),'side')
  assert.equal(text.slice(sideMember.initializer.start,sideMember.initializer.end),'segment(point(0,0),point(cutting.data.width,0))')
  assert.equal(record.sequential!.captureAt,text.indexOf('cutting.lines.upper=segment(cutting.lines.side.end,point(10,5))')+'cutting.lines.upper=segment(cutting.lines.side.end,point(10,5))'.length)
  const output=(path:string)=>outputs.find(o=>o.path.join('.')===path)!
  const local=output('cutting.side'),twin=output('other.side'),alias=output('marks.alias'),alt=output('marks.alt')
  assert.notEqual(local.site,twin.site)
  assert.equal(alias.site,alt.site)
  assert.equal(local.bindings?.find(row=>row.binding===record.id)?.members.join('.'),'lines.side')
  const geometry=(name:string)=>result.canvasGeometry!.find(row=>row.path.join('.')===name)!
  assert.deepEqual({...geometry('cutting.side'),path:[]},{...geometry('other.side'),path:[]})
  assert.ok(result.canvasGeometry!.every(row=>!row.path.includes('data')))
  const earlyAt=text.indexOf('offset(cutting.lines.side.end')+'offset('.length
  const endAt=text.indexOf('return {drawing:')
  const copy=(selected:SourceOutput,at:number)=>referenceCopyExpressions(sites,snapshot,entry,auth(snapshot),'entry.ts',at,selected,uses).map(row=>row.expression)
  const earlyCopyAt=text.indexOf('const early')
  assert.deepEqual(copy(local,earlyCopyAt),['cutting.lines.side'])
  assert.deepEqual(copy(output('cutting.upper'),earlyCopyAt),[])
  assert.deepEqual(copy(twin,endAt),['other.side'])
  assert.deepEqual(copy(output('cutting.side.end'),endAt),['cutting.lines.side.end'])
  assert.deepEqual(copy(alt,endAt),['marks.alt','marks.alias'])
  const nav=createCanvasNavigation(sites,outputs,result.canvasGeometry!.map(row=>row.path),result.bindingInspections)
  assert.deepEqual(nav.fromSource('entry.ts',sideMember.key.start)?.paths,[['cutting','side']])
  assert.deepEqual(nav.fromSource('entry.ts',earlyAt+'cutting.lines.side.'.length)?.paths,[['cutting','side','end']])
  assert.equal(nav.fromCanvas(['cutting','side'])?.target.site,local.site)
  const target=sites.calls.filter(call=>call.operation==='offset').at(-1)!
  const from=target.arguments.find(arg=>arg.role==='from')!
  assert.equal(from.kind,'reference')
  assert.deepEqual(from.definition,{file:'entry.ts',range:sideMember.key})
  const choices=referencePickExpressions(sites,snapshot,entry,auth(snapshot),target.id,'from',alt,uses)
  assert.ok(choices.some(row=>row.expression==='marks.alt'))
  const proposal=await prepareReferencePick(sites,snapshot,entry,auth(snapshot),target.id,'from','marks.alt','picked')
  assert.ok(proposal)
  const fresh=await run(proposal.pattern,proposal.authority)
  if(fresh.status!=='success')assert.fail(JSON.stringify(fresh))
  assert.equal(verifyReferenceProposal(sites,proposal.pattern.sourceSites!,proposal.edit,target,'from',alt,uses,fresh.sourceOutputs!,fresh.sourceUses!),true)
  assert.deepEqual(fresh.canvasGeometry!.find(row=>row.path.join('.')==='picked'),{kind:'point',path:['picked'],point:{x:3,y:5}})
  assert.equal(verifyReferenceProposal(sites,proposal.pattern.sourceSites!,proposal.edit,target,'from',output('cutting.side.end'),uses,fresh.sourceOutputs!,fresh.sourceUses!),false)
  // Runtime replay with a same-coordinate different source path's binding
  // must strip source authority without discarding the correct geometry.
  const forged=outputs.map(row=>row===twin?{...row,bindings:local.bindings!}:row)
  const replay=new PatternSession(()=>auth(snapshot),()=>({run:async()=>({...result,sourceOutputs:forged}),dispose(){}}),5000)
  const refused=await replay.run(pattern,Uint8Array.from(wasm),{})
  assert.equal(refused.status,'success')
  if(refused.status==='success'){assert.equal(refused.sourceOutputs,undefined);assert.deepEqual(refused.canvasGeometry,result.canvasGeometry)}
  assert.deepEqual(referenceCopyExpressions(sites,{...snapshot,revision:'stale'},entry,auth({...snapshot,revision:'stale'}),'entry.ts',endAt,local,uses),[])
}))

test('ordinary Named retained binding census rejects hidden repeated Part count and switched frames',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,segment,type Named,type Path} from '@nuinuicad/sdk'
const Piece=definePart({draw:()=>{
 const box:Named<Path>={}
 box.side=segment(point(0,0),point(10,0))
 return {drawing:{box}}
}})
const Draw=definePart({draw:()=>{
 const first=Piece({}),second=Piece({}),hidden=Piece({})
 return {drawing:{first,second}}
}})
export const view=canvas({draw:()=>Draw({})})`
  const snapshot:PatternSnapshot={projectId:'named-repeated-census',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const result=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  const sites=pattern.sourceSites!,outputs=result.sourceOutputs!
  assert.ok(outputs,'ordinary session accepts real root occurrence census')
  const binding=sites.bindings!.find(row=>row.sequential)!
  const first=outputs.find(row=>row.path.join('.')==='first.box.side')!,second=outputs.find(row=>row.path.join('.')==='second.box.side')!
  const left=first.bindings!.find(row=>row.binding===binding.id)!,right=second.bindings!.find(row=>row.binding===binding.id)!
  assert.equal(left.totalCount,3);assert.equal(right.totalCount,3)
  assert.equal(left.count,1);assert.equal(right.count,1)
  assert.notEqual(left.instance,right.instance)
  const nav=createCanvasNavigation(sites,outputs,result.canvasGeometry!.map(row=>row.path),result.bindingInspections)
  const key=binding.sequential!.members[0]!.key
  assert.equal(nav.fromSource('entry.ts',key.start),undefined)
  assert.deepEqual(nav.fromSource('entry.ts',key.start,nav.fromCanvas(second.path))?.paths,[second.path])
  const replay=async(sourceOutputs:typeof outputs)=>{
    const session=new PatternSession(()=>auth(snapshot),()=>({run:async()=>({...result,sourceOutputs}),dispose(){}}),5000)
    const response=await session.run(pattern,Uint8Array.from(wasm),{})
    assert.equal(response.status,'success')
    if(response.status==='success')assert.equal(response.sourceOutputs,undefined)
  }
  await replay(outputs.map(row=>row.bindings?{...row,bindings:row.bindings.map(b=>b.binding===binding.id?{...b,totalCount:2}:b)}:row))
  await replay(outputs.map(row=>row===first?{...row,bindings:row.bindings!.map(b=>b===left?right:b)}:row))
}))

test('ordinary finite Named public bulk proves actual caller occurrence, alias and fresh Pick without indexed authority',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,segment,offset,type Named,type Path} from '@nuinuicad/sdk'
const Piece=definePart({draw:()=>{
 const side=segment(point(0,0),point(40,0))
 const upper=segment(side.end,point(40,30))
 const privateMark=segment(point(0,0),point(40,0))
 const cutting={side,upper} satisfies Named<Path>
 return {drawing:{cutting,privateMark},refs:{cutting}}
}})
const Draw=definePart({draw:()=>{
 const first=Piece({}),second=Piece({}),hidden=Piece({})
 const alias=second
 const seed=point(10,30)
 const guide=offset(alias.cutting.upper.end,2,3)
 const picked=offset(seed,1,2)
 return {drawing:{first,second,guide,picked,seed}}
}})
export const view=canvas({draw:()=>Draw({})})`
  const snapshot:PatternSnapshot={projectId:'named-public-finite',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
  const run=async(pattern:PreparedPattern,authority:ExecutionAuthority)=>{
    await page.evaluate(a=>window.patternTest.reset(a,5000),authority)
    return page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
  }
  const result=await run(pattern,auth(snapshot))
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  const sites=pattern.sourceSites!,outputs=result.sourceOutputs!,uses=result.sourceUses!
  assert.ok(outputs&&uses,'actual ordinary finite publication admitted')
  const bind=(name:string)=>sites.bindings!.find(b=>text.slice(b.name.start,b.name.end)===name)!
  const child=bind('cutting'),firstBinding=bind('first'),secondBinding=bind('second'),aliasBinding=bind('alias')
  assert.ok(child.recordLiteral&&child.finiteNamed&&firstBinding.publicNamed&&secondBinding.publicNamed&&aliasBinding.publicNamed)
  assert.equal(child.finiteNamed.members.find(member=>member.members.join('.')==='side')?.producer?.site,'entry.ts:'+text.indexOf('segment(point(0,0),point(40,0))'))
  assert.equal(firstBinding.publicNamed.callerSite,'entry.ts:'+text.indexOf('Piece({})',text.indexOf('const first')))
  assert.equal(secondBinding.publicNamed.callerSite,aliasBinding.publicNamed.callerSite)
  assert.notEqual(firstBinding.publicNamed.callerSite,secondBinding.publicNamed.callerSite)
  const output=(name:string)=>outputs.find(o=>o.path.join('.')===name)!
  const first=output('first.cutting.side'),second=output('second.cutting.side')
  const firstReceipt=first.bindings!.find(b=>b.binding===firstBinding.id)!,secondReceipt=second.bindings!.find(b=>b.binding===secondBinding.id)!
  assert.equal(first.site,second.site);assert.notEqual(first.instance,second.instance)
  assert.equal(firstReceipt.frames.length+1,first.frames.length)
  assert.equal(second.bindings!.find(b=>b.binding===child.id)?.totalCount,3)
  // Exercise the returned-body contract on actual independently accepted
  // membership, not a replay lacking its publication. Both legitimate
  // coincident children pass; the other caller/other local body path does not.
  const membership=await page.evaluate(()=>window.patternTest.membership())
  assert.ok(membership)
  assert.equal(matchesReturnedFiniteNamed(sites,[first,second,output('second.cutting.side.end')],membership),true)
  assert.equal(matchesReturnedFiniteNamed(sites,[{...second,path:first.path}],membership),false)
  assert.equal(matchesReturnedFiniteNamed(sites,[{...second,path:output('second.privateMark').path}],membership),false)

  const copyAt=text.indexOf('return {drawing:{first')
  const copy=(row:SourceOutput)=>referenceCopyExpressions(sites,snapshot,entry,auth(snapshot),'entry.ts',copyAt,row,uses).map(c=>c.expression)
  assert.deepEqual(copy(first),['first.cutting.side'])
  assert.deepEqual(copy(second),['alias.cutting.side','second.cutting.side'])
  assert.deepEqual(copy(output('second.privateMark')),[])
  const localAt=text.indexOf('return {drawing:{cutting,privateMark}')
  assert.ok(referenceCopyExpressions(sites,snapshot,entry,auth(snapshot),'entry.ts',localAt,second,uses).every(row=>row.binding!==child.id),'public-custody-only finite record never becomes local Copy candidate')
  assert.deepEqual(referenceCopyExpressions(sites,snapshot,entry,auth(snapshot),'entry.ts',text.indexOf('const first'),first,uses),[])
  assert.deepEqual(referenceCopyExpressions(sites,{...snapshot,revision:'stale'},entry,auth({...snapshot,revision:'stale'}),'entry.ts',copyAt,second,uses),[])

  const nav=createCanvasNavigation(sites,outputs,result.canvasGeometry!.map(o=>o.path),result.bindingInspections)
  const use=text.indexOf('alias.cutting.upper.end')
  assert.deepEqual(nav.fromSource('entry.ts',use+'alias.cutting.'.length)?.paths,[['second','cutting','upper']])
  assert.deepEqual(nav.fromSource('entry.ts',use+'alias.cutting.upper.'.length)?.paths,[['second','cutting','upper','end']])
  assert.equal(nav.fromCanvas(second.path)?.target.site,second.site)
  const target=sites.calls.filter(c=>c.operation==='offset').at(-1)!,end=output('second.cutting.side.end')
  const choices=referencePickExpressions(sites,snapshot,entry,auth(snapshot),target.id,'from',end,uses)
  assert.ok(choices.some(row=>row.expression==='alias.cutting.side.end'))
  const proposal=await prepareReferencePick(sites,snapshot,entry,auth(snapshot),target.id,'from','alias.cutting.side.end','public-pick')
  assert.ok(proposal)
  const fresh=await run(proposal.pattern,proposal.authority)
  if(fresh.status!=='success')assert.fail(JSON.stringify(fresh))
  assert.equal(verifyReferenceProposal(sites,proposal.pattern.sourceSites!,proposal.edit,target,'from',end,uses,fresh.sourceOutputs!,fresh.sourceUses!),true)
  assert.equal(verifyReferenceProposal(sites,proposal.pattern.sourceSites!,proposal.edit,target,'from',output('first.cutting.side.end'),uses,fresh.sourceOutputs!,fresh.sourceUses!),false)
  assert.deepEqual(fresh.canvasGeometry!.find(row=>row.path.join('.')==='picked'),{kind:'point',path:['picked'],point:{x:41,y:2}})
  const replay=async(sourceOutputs:typeof outputs)=>{
    const session=new PatternSession(()=>auth(snapshot),()=>({run:async()=>({...result,sourceOutputs}),dispose(){}}),5000)
    const response=await session.run(pattern,Uint8Array.from(wasm),{})
    assert.equal(response.status,'success')
    if(response.status==='success'){assert.equal(response.sourceOutputs,undefined);assert.deepEqual(response.canvasGeometry,result.canvasGeometry)}
  }
  await replay(outputs.map(row=>row===second?{...row,bindings:row.bindings!.map(b=>b===secondReceipt?firstReceipt:b)}:row))
  await replay(outputs.map(row=>row===second?{...row,bindings:row.bindings!.map(b=>b===secondReceipt?{...b,members:['cutting','upper']}:b)}:row))
  await replay(outputs.map(row=>row===second?{...row,bindings:row.bindings!.map(b=>b===secondReceipt?{...b,members:['cutting','typo']}:b)}:row))
  await replay(outputs.map(row=>row===second?{...row,bindings:row.bindings!.map(b=>b.binding===child.id?{...b,totalCount:2}:b)}:row))
  await replay(outputs.map(row=>row===second?{...row,bindings:row.bindings!.filter(b=>b.binding!==child.id)}:row))
}))

test('ordinary finite Named publication follows actual imported child definition and nested public path in Browser Worker',()=>withSourceWorker(async page=>{
  const piece=`import {definePart,point,segment,type Named,type Path} from '@nuinuicad/sdk'
export const Piece=definePart({draw:()=>{
 const body=segment(point(0,0),point(40,0))
 const cutting={body} satisfies Named<Path>
 return {drawing:{contour:cutting},refs:{outline:{cutting}}}
}})`
  const text=`import {canvas,definePart,point,offset} from '@nuinuicad/sdk'
import {Piece} from './piece.ts'
const Draw=definePart({draw:()=>{
 const first=Piece({}),second=Piece({})
 const guide=offset(second.outline.cutting.body.end,1,2)
 return {drawing:{first,second,guide}}
}})
export const view=canvas({draw:()=>Draw({})})`
  const snapshot:PatternSnapshot={projectId:'named-public-import',revision:'1',dependencies:[],files:[{path:'entry.ts',text},{path:'piece.ts',text:piece}]}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const result=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  const sites=pattern.sourceSites!,outputs=result.sourceOutputs!,uses=result.sourceUses!
  const second=outputs.find(o=>o.path.join('.')==='second.contour.body')!
  const membership=await page.evaluate(()=>window.patternTest.membership())
  const body=membership?.bodies.find(row=>row.path.join('.')==='second.contour.body')
  assert.ok(body&&membership)
  assert.deepEqual(membership.parts[body.owner]?.frames,second.frames)
  assert.deepEqual(membership.parts[body.owner]?.path,['second'])
  const binding=sites.bindings!.find(b=>b.file==='entry.ts'&&text.slice(b.name.start,b.name.end)==='second')!
  assert.equal(binding.publicNamed?.part.definition.file,'piece.ts')
  assert.equal(binding.publicNamed?.part.members[0]?.origin.site,'piece.ts:'+piece.indexOf('segment(point'))
  const choices=referenceCopyExpressions(sites,snapshot,entry,auth(snapshot),'entry.ts',text.indexOf('return {drawing:{first'),second,uses)
  assert.deepEqual(choices.map(row=>row.expression),['second.outline.cutting.body'])
  const nav=createCanvasNavigation(sites,outputs,result.canvasGeometry!.map(row=>row.path),result.bindingInspections)
  assert.deepEqual(nav.fromSource('entry.ts',text.indexOf('second.outline.cutting.body.end')+'second.outline.cutting.body.'.length)?.paths,[['second','contour','body','end']])
  assert.equal(sites.calls.find(call=>call.operation==='offset')?.arguments[0]?.definition?.file,'piece.ts')
  assert.equal(nav.fromCanvas(second.path)?.target.site,second.site)
}))


test('ordinary finite Named public custody refuses an unsupported borrowed body owner while retaining actual geometry',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,segment,type Named,type Path} from '@nuinuicad/sdk'
const Piece=definePart({draw:()=>{
 const side=segment(point(0,0),point(40,0))
 const cutting={side} satisfies Named<Path>
 return {drawing:{cutting},refs:{cutting}}
}})
const Draw=definePart({draw:()=>{
 const child=Piece({})
 const borrowed=child.cutting.side
 return {drawing:{child,borrowed}}
}})
export const view=canvas({draw:()=>Draw({})})`
  const snapshot:PatternSnapshot={projectId:'named-public-borrowed-owner',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const pattern=await preparePattern(snapshot,entry,auth(snapshot),{canvasPreview:true})
  await page.evaluate(a=>window.patternTest.reset(a,5000),auth(snapshot))
  const result=await page.evaluate(({pattern,wasm})=>window.patternTest.run(pattern,wasm,{}),{pattern,wasm:wasmBase64})
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  assert.equal(result.sourceOutputs,undefined,'unproved borrowed public geometry must not gain new source authority')
  const membership=await page.evaluate(()=>window.patternTest.membership())
  const borrowed=membership?.bodies.find(row=>row.path.join('.')==='borrowed'),owned=membership?.bodies.find(row=>row.path.join('.')==='child.cutting.side')
  assert.ok(membership&&borrowed&&owned)
  assert.deepEqual(membership.parts[borrowed.owner]?.path,[])
  assert.deepEqual(membership.parts[owned.owner]?.path,['child'])
  assert.deepEqual(result.canvasGeometry!.find(g=>g.path.join('.')==='borrowed'),{kind:'segment',path:['borrowed'],start:{x:0,y:0},end:{x:40,y:0}})
  assert.deepEqual(result.canvasGeometry!.find(g=>g.path.join('.')==='child.cutting.side'),{kind:'segment',path:['child','cutting','side'],start:{x:0,y:0},end:{x:40,y:0}})
}))

test('ordinary hidden points expose only actual proved draggable rings in the real TS browser Canvas',()=>withSourceWorker(async page=>{
  const text=`import {canvas,definePart,point,segment,layer,inLayer} from '@nuinuicad/sdk'
const Draw=definePart((_:object)=>{
 const a=point(0,0),b=point(70,0),tip=point(25,55),other=point(45,55),onEdge=point(35,0)
 const fixed=point(15+5,20+5),twin=point(60,35),blocked=point(30+30,30+5)
 const hidden=point(10,45)
 const guide=layer('guide')
 inLayer(hidden,guide)
 const edge=segment(a,b)
 return {edge,tip,other,fixed,twin,blocked,hidden,onEdge}
})
export const view=canvas({draw:()=>Draw({})})`
  const snapshot:PatternSnapshot={projectId:'hidden-draggable-view',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const authority=auth(snapshot),pattern=await preparePattern(snapshot,entry,authority,{canvasPreview:true})
  assert.ok(pattern.sourceSites)
  const compiled=await build({entryPoints:[join(root,'src/vscode/typeScriptCanvas.ts')],bundle:true,write:false,platform:'browser',format:'iife',target:'es2022',jsx:'automatic',outfile:'canvas.js',define:{'process.env.NODE_ENV':'"production"','import.meta.env.VITE_EVALUATION_ENGINE':'"rust"','import.meta.env.DEV':'false','import.meta.hot':'undefined'}})
  await page.setViewportSize({width:1000,height:760})
  await page.setContent(`<!doctype html><html data-preview-nonce="trustedCanvasFixture123" data-preview-observation="true"><body class="vscode-canvas-webview"><header><span role="status"></span></header><div role="alert"></div><div class="canvas-viewport" data-preview-viewport><canvas aria-label="Canvas" tabindex="0"></canvas><div data-display-root></div><div data-ribbon-root></div></div></body></html>`)
  // Browser-owned fixture setup must not depend on TSX's Node-only
  // inferred function-name helper when Playwright serializes callbacks.
  await page.addScriptTag({content:'window.fixtureMessages=[];window.acquireVsCodeApi=()=>({postMessage:message=>window.fixtureMessages.push(message)})'})
  await page.addStyleTag({content:compiled.outputFiles.find(file=>file.path.endsWith('.css'))!.text})
  await page.addScriptTag({content:compiled.outputFiles.find(file=>file.path.endsWith('.js'))!.text})
  // A test-only observation projection; do not bring the app's JSX/DOM
  // ownership graph into the strict pattern-runtime compiler project.
  type Message={type:'ready';documentId:string}|{type:'candidate'}|{type:'rendered';geometry?:readonly CanvasGeometry[];diagnostic?:string;viewport:{zoom:number;panX:number;panY:number};size:{width:number;height:number}}|
    {type:'draggableRosterRequest';request:number;outputs:readonly SourceOutput[]}|
    {type:'selection';path:readonly string[]|null;paths?:readonly (readonly string[])[]}|
    {type:'numericDragStart';request:number;selected:SourceOutput}|{type:'numericDragCancelled';request:number}|{type:'numericDragCommit'}|
    {type:'previewArtifactObserved';phase:string}
  const messages=()=>page.evaluate(()=>(window as unknown as {fixtureMessages:Message[]}).fixtureMessages)
  const wait=async <T extends Message['type']>(type:T,after=0)=>{
    await page.waitForFunction(({type,after})=>(window as unknown as {fixtureMessages:Message[]}).fixtureMessages.slice(after).some(row=>row.type===type),{type,after})
    return (await messages()).slice(after).find((row):row is Extract<Message,{type:T}>=>row.type===type)!
  }
  const post=(message:unknown)=>page.evaluate(detail=>window.postMessage(detail,'*'),message)
  const ready=await wait('ready')
  await post({type:'invalidate',generation:1})
  await post({type:'preview',generation:1,pattern,authority,artifact:{key:{documentId:ready.documentId,sha256:createHash('sha256').update(Buffer.from(wasm)).digest('hex')},seed:wasm}})
  await wait('candidate');await post({type:'accept',generation:1});const rendered=await wait('rendered')
  assert.ok(rendered.geometry&&!rendered.diagnostic,JSON.stringify(rendered))
  const view=page.locator('canvas'),ring=page.locator('[data-draggable-point]')
  const rings=()=>ring.evaluateAll(rows=>rows.map(row=>row.getAttribute('data-draggable-point')).sort())
  const invoke=(commandId:string)=>post({type:'canvasCommand',generation:1,commandId})
  const pointPosition=async(name:string)=>{
    const shape=rendered.geometry!.find(row=>row.path.join('.')===name)
    assert.ok(shape?.kind==='point')
    const {worldToScreen}=await import('../../../src/geometry/viewport.ts')
    return worldToScreen(shape.point,rendered.size,rendered.viewport)
  }
  await invoke('toggleCanvasPoints')
  await page.locator('[data-command-id="toggleCanvasPoints"][aria-pressed="false"]').waitFor()
  const offOffset=(await messages()).length
  await view.click({position:await pointPosition('tip')})
  assert.equal((await wait('selection',offOffset)).path,null,'without explicit aid a suppressed point is never an ordinary hit')
  const before=(await messages()).length
  await invoke('toggleCanvasDraggableTargets')
  const request=await wait('draggableRosterRequest',before)
  const paths=inspectNumericDragRoster(pattern.sourceSites!,snapshot,entry,authority,request.outputs)
  assert.ok(paths.some(path=>path.join('.')==='tip'))
  assert.ok(!paths.some(path=>path.join('.')==='fixed'||path.join('.')==='blocked'))
  await post({type:'draggableRoster',generation:1,request:request.request,paths})
  await page.locator('svg[data-draggable-roster-generation="1"]').waitFor()
  const actual=await rings()
  assert.ok(actual.includes('["tip"]')&&actual.includes('["other"]')&&actual.includes('["onEdge"]'),JSON.stringify(actual))
  assert.ok(!actual.includes('["twin"]')&&!actual.includes('["fixed"]')&&!actual.includes('["blocked"]'),JSON.stringify(actual))
  for(const name of ['fixed','twin']){
    const rejected=(await messages()).length,position=await pointPosition(name)
    await view.click({position})
    assert.equal((await wait('selection',rejected)).path,null,'noneligible or ambiguous coincident points remain unselectable')
  }
  const center=async(id:string)=>{
    return page.locator(`[data-draggable-point='${JSON.stringify([id])}']`).evaluate(row=>({x:Number(row.getAttribute('cx')),y:Number(row.getAttribute('cy'))}))
  }
  const tip=await center('tip'),other=await center('other'),hidden=await center('hidden')
  assert.ok(tip.x>0&&tip.y>0)
  const layer=page.getByRole('checkbox',{name:/Show (?:all layers named|layer) guide$/})
  assert.equal(await layer.count(),1)
  const layerOffset=(await messages()).length
  await layer.uncheck()
  const nextRequest=await wait('draggableRosterRequest',layerOffset)
  await post({type:'draggableRoster',generation:1,request:request.request,paths})
  await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
  assert.equal(await ring.count(),0,'retired roster does not restore overlay after Layer visibility changes')
  const currentPaths=inspectNumericDragRoster(pattern.sourceSites!,snapshot,entry,authority,nextRequest.outputs)
  await post({type:'draggableRoster',generation:1,request:nextRequest.request,paths:currentPaths})
  await page.locator('svg[data-draggable-roster-generation="1"]').waitFor()
  assert.deepEqual(await rings(),actual.filter(id=>id!=='["hidden"]'))
  const rejectedOffset=(await messages()).length
  await view.click({position:hidden})
  assert.equal((await wait('selection',rejectedOffset)).path,null,'Layer-hidden point does not become an explicit hit')
  await view.hover({position:tip});await page.waitForFunction(()=>document.querySelector('canvas')?.dataset.pointCursor==='grab')
  let offset=(await messages()).length;await view.click({position:tip});assert.deepEqual((await wait('selection',offset)).path,['tip'])
  offset=(await messages()).length;await view.click({position:other,modifiers:['Shift']});assert.deepEqual((await wait('selection',offset)).paths,[['tip'],['other']])
  offset=(await messages()).length
  await view.dragTo(view,{sourcePosition:{x:tip.x-20,y:tip.y-20},targetPosition:{x:other.x+20,y:other.y+20}})
  assert.deepEqual((await wait('selection',offset)).paths,[['tip'],['other']],'only actual drawn and explicit ring bodies enter the range')
  await post({type:'numericInteraction',generation:1,epoch:1,enabled:true})
  const box=await view.boundingBox();assert.ok(box)
  offset=(await messages()).length
  await page.mouse.move(box.x+tip.x,box.y+tip.y);await page.mouse.down();await page.mouse.move(box.x+tip.x+15,box.y+tip.y)
  const started=await wait('numericDragStart',offset)
  assert.deepEqual(started.selected.path,['tip'])
  await page.keyboard.press('Escape');await page.mouse.up()
  const cancelled=await wait('numericDragCancelled',offset)
  assert.equal(cancelled.request,started.request)
  assert.equal((await messages()).filter(row=>row.type==='numericDragCommit').length,0)
  const onEdge=await center('onEdge')
  await view.click({position:onEdge})
  const chooser=page.getByRole('listbox')
  await chooser.waitFor({state:'visible'})
  assert.ok((await chooser.getByRole('option').allTextContents()).some(text=>text.includes('onEdge')))
  assert.ok((await chooser.getByRole('option').allTextContents()).some(text=>text.includes('edge')))
  const selectionsBefore=(await messages()).filter(row=>row.type==='selection').length
  await invoke('toggleCanvasDraggableTargets');await ring.first().waitFor({state:'detached'})
  await chooser.waitFor({state:'detached'})
  await page.keyboard.press('Enter')
  await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
  assert.equal((await messages()).filter(row=>row.type==='selection').length,selectionsBefore,'retired overlap is not a hidden point selection permit')
  offset=(await messages()).length;await view.click({position:onEdge});assert.deepEqual((await wait('selection',offset)).path,['edge'])
  offset=(await messages()).length;await view.click({position:tip});assert.equal((await wait('selection',offset)).path,null)
  assert.equal((await messages()).filter(row=>row.type==='previewArtifactObserved'&&row.phase==='workerStart').length,1,'view-only overlay uses the original Worker')
  assert.equal((await messages()).filter(row=>row.type==='numericDragStart').length,1,'only explicit held movement dispatches a drag request')
}))
