import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { build } from 'esbuild'
import type { CanvasGeometry } from '@nuinuicad/sdk/development'
import { inspectPatternIdentity, planPointConversion, preparePattern, verifyPointConversion } from '../src/compiler.ts'
import type { PatternSnapshot, PointOperation } from '../src/compiler.ts'
import { instrumentSourceSites } from '../src/source-sites.ts'

const wasm=new WebAssembly.Module(readFileSync(process.env.NUI_GEOMETRY_WASM!))
const entry={file:'entry.ts',exportName:'view'}
let serial=0
async function evaluate(snapshot:PatternSnapshot){
  const authority={...inspectPatternIdentity(snapshot,entry),trusted:true}
  const {sourceSites:sites}=await preparePattern(snapshot,entry,authority,{canvasPreview:true})
  assert.ok(sites)
  // Only fixed test fixtures, using the same source instrumentation and
  // native SDK serialization as the ordinary Canvas worker.
  const text=instrumentSourceSites(sites,entry.file,snapshot.files[0]!.text)
    .replace('nui:source-trace','@nuinuicad/sdk/development')
  const bundle=await build({stdin:{contents:text+"\nexport * as runtime from '@nuinuicad/sdk/development'",resolveDir:process.cwd()},
    bundle:true,write:false,format:'esm',platform:'node'})
  // Each ordinary Worker starts with fresh Part definition identities.
  const {view,runtime}: {view:unknown;runtime:typeof import('@nuinuicad/sdk/development')}=
    await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0]!.contents).toString('base64')+'#'+serial++)
  const {initializeGeometryWasm,beginSourceEvaluation,serializeSourceResult,runCanvas,canvasGeometry,sourceBindingLeaves,endSourceEvaluation}=runtime
  initializeGeometryWasm(wasm)
  beginSourceEvaluation(true)
  try{
    const geometry:CanvasGeometry[]=[]
    const {outputs,uses,inspections}=serializeSourceResult(runCanvas(view),JSON.stringify,(value,path)=>{
      const item=canvasGeometry(value,path)
      if(item)geometry.push(item)
      return item?.kind
    },sourceBindingLeaves)
    assert.ok(inspections)
    return {authority,sites,evidence:{outputs,uses,inspections,geometry}}
  }finally{endSourceEvaluation()}
}

async function fixture(call:string,namespace=false,returned='A,C,tip:B',repeat=false,exportRoot=false){
  const text=[
    namespace?"import * as cad from '@nuinuicad/sdk'":"import {canvas, definePart, point as pt, offset as xy, polar as ray} from '@nuinuicad/sdk'",
    (exportRoot?'export ':'')+'const Root='+(namespace?'cad.':'')+'definePart(()=>{',
    '  const A='+(namespace?'cad.point':'pt')+'(10,20), C='+(namespace?'cad.point':'pt')+'(10,20), dx=3',
    '  const B='+call+' // keep',
    '  return {'+returned+'}',
    '})','export const view='+(namespace?'cad.':'')+'canvas({draw:()=>'+(repeat?'(Root({}),Root({}))':'Root({})')+'})',
  ].join('\r\n')
  const snapshot={projectId:'3634',revision:'1',dependencies:[],files:[{path:entry.file,text}]}
  const old=await evaluate(snapshot),start=text.indexOf(call)
  const plan=(to:PointOperation,selection={start,end:start+call.length},evidence=old.evidence,authority=old.authority)=>
    planPointConversion(old.sites,snapshot,entry,authority,evidence,entry.file,selection,to,wasm)
  return {text,old,start,plan}
}

for(const [call,to,expected,approximate] of [
  ['xy(A, /*keep*/ dx, dx + 2)','point','pt(/*keep*/ A.x + dx, A.y + (dx + 2))',false],
  ['cad.offset({from: A, dx, dy: 4})','point','cad.point({x: A.x + dx, y: A.y + 4})',false],
  ['pt(A.x + dx, A.y - 2)','offset','xy(A, dx, -2)',false],
  ['pt({x: A.x + 3, y: A.y + 0})','polar','ray({from: A, angle: 0, distance: 3})',false],
  ['xy(A, 0, 4)','polar','ray(A, 90, 4)',true],
  ['ray({from:A, angle:0, distance:-4})','offset','xy({from:A, dx:-4, dy:-0})',false],
  ['xy({dy: 3, from: A, dx: dx > 0 ? 4 : 1})','point','pt({y: A.y + 3, x: A.x + (dx > 0 ? 4 : 1)})',false],
  ['pt({y:A.y - dx, x:A.x + /*mm*/ 1})','offset','xy({from: A, dy:-dx, dx:/*mm*/ 1})',false],
  ['ray(A, 0, 4)','point','pt(A.x + 4, A.y + 0)',false],
] as const)test(call+' to '+to,async()=>{
  const {text,old,plan}=await fixture(call,call.startsWith('cad.'))
  const proposal=plan(to)
  assert.ok(proposal)
  assert.equal(proposal.snapshot.files[0]!.text,text.replace(call,expected))
  assert.equal(proposal.edits.reduceRight((s,e)=>{
    assert.equal(s.slice(e.range.start,e.range.end),e.oldText)
    return s.slice(0,e.range.start)+e.newText+s.slice(e.range.end)
  },text),text.replace(call,expected))
  assert.equal(proposal.requiresConfirmation,approximate)
  const {sites,evidence}=await evaluate(proposal.snapshot)
  if(approximate)assert.equal(verifyPointConversion(proposal,sites,evidence),undefined)
  assert.deepEqual(verifyPointConversion(proposal,sites,evidence,approximate)?.path,['tip'])
  assert.equal(verifyPointConversion(proposal,old.sites,evidence,true),undefined)
  assert.equal(verifyPointConversion(proposal,sites,{...evidence,geometry:evidence.geometry.slice(1)},true),undefined)
  if(to!=='point')assert.equal(verifyPointConversion(proposal,sites,{...evidence,uses:[]},true),undefined)
})

test('caret, exact source authority, one occurrence and one selected output are required',async()=>{
  const {text,start,old,plan}=await fixture('xy(A, 3, 4)')
  const caret={start:start+2,end:start+2}
  assert.ok(plan('point',caret))
  const name=text.indexOf('const B=')+'const '.length
  assert.ok(plan('point',{start:name,end:name}))
  assert.ok(plan('point',{start:name,end:name+1}))
  assert.ok(plan('point',{start:start+'xy(A, 3, 4)'.length,end:start+'xy(A, 3, 4)'.length}))
  assert.equal(plan('point',{start,end:start+2}),undefined)
  assert.equal(plan('point',{start:start-1,end:start-1}),undefined)
  assert.equal(plan('point',caret,old.evidence,{...old.authority,trusted:false}),undefined)
  assert.equal(plan('point',caret,old.evidence,{...old.authority,revision:'2'}),undefined)
  const {outputs,uses,geometry,inspections}=old.evidence
  for(const wrong of [
    {outputs:outputs.slice(0,-1)},{geometry:geometry.slice(0,-1)},{uses:[]},{inspections:inspections.slice(0,-1)},
    {outputs:outputs.map(o=>o.path[0]==='tip'?{...o,ordinal:2}:o)},
    {uses:uses.map(u=>({...u,input:outputs[1]!}))},
  ])assert.equal(plan('point',caret,{...old.evidence,...wrong}),undefined)
  assert.equal((await fixture('xy(A, 3, 4)',false,'B,alias:B')).plan('point'),undefined)
  assert.equal((await fixture('xy(A, 3, 4)',false,'B',true)).plan('point'),undefined)
})

test('exact dependency and unchanged downstream uses, bindings and geometry survive confirmation',async()=>{
  const {plan}=await fixture('pt(A.x + 1, A.y + 2)',false,'A,C,tip:B,other:xy(B,1,1)')
  const proposal=plan('offset')
  assert.ok(proposal)
  const {sites,evidence}=await evaluate(proposal.snapshot)
  assert.deepEqual(verifyPointConversion(proposal,sites,evidence)?.path,['tip'])
  const {uses,geometry,outputs}=evidence
  assert.equal(uses.length,2)
  for(const change of [
    {uses:uses.map((u,i)=>i?u:{...u,input:outputs[1]!})},
    {uses:uses.map((u,i)=>i?{...u,input:outputs[1]!}:u)},
    {uses:uses.slice(0,1)},
    {geometry:geometry.map((g,i)=>i?g:{...g,point:{x:10,y:20.0000000001}})},
    {outputs:outputs.map((o,i)=>i?o:{...o,bindings:[]})},
    {outputs:outputs.map((o,i)=>i?o:{...o,instance:'entry'})},
    {outputs:outputs.map((o,i)=>i?o:{...o,path:['renamed']})},
  ])assert.equal(verifyPointConversion(proposal,sites,{...evidence,...change},true),undefined)
  assert.equal(verifyPointConversion({...proposal},sites,evidence,true),undefined)
  assert.equal(verifyPointConversion(proposal,{...sites,calls:sites.calls.slice(1)},evidence,true),undefined)
})

test('no base search, inverse solving, dynamic polar operands, or sign-changing approximation',async()=>{
  for(const [call,to] of [
    ['pt(3,4)','offset'],['pt(A.x+1,C.y+2)','offset'],['pt(2*A.x,A.y+2)','offset'],
    ['pt(A.x+dx,A.y+2)','polar'],['xy(A,dx,2)','polar'],['ray(A,dx,2)','point'],
    ['ray(A,0,dx)','offset'],['xy(A,-0,4)','polar'],['xy(A,1e-30,1e20)','polar'],
  ] as const)assert.equal((await fixture(call)).plan(to),undefined,call)
})

test('approximate conversion requires a private exclusive Part owner',async()=>{
  assert.ok((await fixture('xy(A, 0, 4)')).plan('polar')?.requiresConfirmation)
  assert.equal((await fixture('xy(A, 0, 4)',false,'A,C,tip:B',false,true)).plan('polar'),undefined)
  assert.ok((await fixture('xy(A, 3, 4)',false,'A,C,tip:B',false,true)).plan('point'))
})
