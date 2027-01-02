import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { Worker } from 'node:worker_threads'
import { build } from 'esbuild'
import type { CanvasGeometry } from '@nuinuicad/sdk/development'
import { absolutePointBaseTargetOffer, pointConversionBaseCandidates, planBaseConversion, verifyBaseConversion, inspectPatternIdentity, planPointConversion, preparePattern, verifyPointConversion } from '../src/compiler.ts'
import type { PatternSnapshot, PointOperation } from '../src/compiler.ts'
import { instrumentSourceSites } from '../src/source-sites.ts'
import { PatternSession } from '../src/session.ts'
import type { WorkerReply } from '../src/contracts.ts'

const bytes=readFileSync(process.env.NUI_GEOMETRY_WASM!)
const wasm=new WebAssembly.Module(bytes)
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
  const bundle=await build({stdin:{contents:text+"\nexport * as runtime from '@nuinuicad/sdk/development'",resolveDir:process.cwd(),loader:'ts'},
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

async function absolute(body:string,returned:string,namespace=false,exportRoot=false){
  const text=[
    namespace?"import * as cad from '@nuinuicad/sdk'":"import {canvas, definePart, point as pt, offset as xy, polar as ray} from '@nuinuicad/sdk'",
    (exportRoot?'export ':'')+'const Root='+(namespace?'cad.':'')+'definePart(()=>{',
    body,'  return {'+returned+'}','})','export const view='+(namespace?'cad.':'')+'canvas({draw:()=>Root({})})',
  ].join('\r\n')
  const snapshot={projectId:'3634',revision:'1',dependencies:[],files:[{path:entry.file,text}]}
  const old=await evaluate(snapshot)
  function search(to:'offset'|'polar',selection:import('../src/compiler.ts').BaseSelection,authority=old.authority,evidence=old.evidence){
    return pointConversionBaseCandidates(old.sites,snapshot,entry,authority,evidence,selection,to,wasm)
  }
  const select=(...paths:string[])=>({outputs:paths.map(p=>old.evidence.outputs.find(o=>o.path[0]===p)!)})
  return {text,old,search,select}
}

test('one common base, hidden and coincident identities, skipped formula and exact dependent uses',async()=>{
  const {search,select,text,old}=await absolute([
    '  const A=pt(10,20), hidden=pt(10,20), C=pt(10,20)',
    '  const B=pt({y: 24, x: 12 /*mm*/ + 1}) // keep',
    '  const later=pt(0,0), D=pt(20/2, -(2*4)), formula=pt(A.x,0)',
    '  const tail=xy(B,2,3)',
  ].join('\r\n'),'origin:A,C,tip:B,later,D,formula,tail')
  const roster=search('offset',select('D','tip','formula'))
  assert.ok(roster)
  assert.deepEqual(roster.skipped.map(o=>o.path),[['formula']])
  assert.deepEqual(roster.candidates.map(c=>[c.label,c.path]),[['A',['origin']],['hidden',undefined],['C',['C']]])
  const plan=planBaseConversion(roster.candidates[1]!)
  assert.ok(plan)
  assert.equal(plan.snapshot.files[0]!.text,text.replace('pt({y: 24, x: 12 /*mm*/ + 1})','xy({from: hidden, dy: 4, dx: /*mm*/ 3})')
    .replace('pt(20/2, -(2*4))','xy(hidden, 0, -28)'))
  const {sites,evidence}=await evaluate(plan.snapshot)
  assert.deepEqual(verifyBaseConversion(plan,sites,evidence)?.map(o=>o.path),[['D'],['tip']])
  assert.equal(verifyBaseConversion(plan,old.sites,evidence),undefined)
  assert.equal(verifyBaseConversion(plan,sites,old.evidence),undefined)
  for(const change of [
    {uses:evidence.uses.slice(1)},{uses:evidence.uses.slice(0,-1)},
    {uses:evidence.uses.map(u=>({...u,input:evidence.outputs[0]!}))},
    {geometry:evidence.geometry.slice(1)},{outputs:evidence.outputs.slice(1)},
    {inspections:evidence.inspections.slice(1)},
  ])assert.equal(verifyBaseConversion(plan,sites,{...evidence,...change}),undefined)
})

test('Source declaration and reversed call select the same namespace point, with Y-up approval',async()=>{
  const call='cad.point(13,16)'
  const {search,text,old,select}=await absolute('  const A=cad.point(10,20), B='+call,'A,tip:B',true)
  const start=text.indexOf(call),name=text.indexOf('B=')
  const source=(start:number,end=start)=>({file:entry.file,selection:{start,end}})
  for(const selection of [source(name,name+1),source(start+call.length,start),select('tip')]){
    const candidate=search('polar',selection)?.candidates[0]
    assert.ok(candidate)
    assert.equal(planBaseConversion({...candidate}),undefined)
    const plan=planBaseConversion(candidate)
    assert.ok(plan)
    assert.equal(plan.requiresConfirmation,true)
    assert.equal(plan.snapshot.files[0]!.text,text.replace(call,'cad.polar(A, 306.86989764584405,5)'))
    const {sites,evidence}=await evaluate(plan.snapshot)
    assert.equal(verifyBaseConversion(plan,sites,evidence),undefined)
    assert.equal(verifyBaseConversion({...plan},sites,evidence,true),undefined)
    assert.deepEqual(verifyBaseConversion(plan,sites,evidence,true)?.[0]?.path,['tip'])
    assert.equal(verifyBaseConversion(plan,{...sites,identity:old.sites.identity},evidence,true),undefined)
  }
  assert.equal(search('offset',source(start,start+3)),undefined)
  assert.equal(search('offset',select('tip'),{...old.authority,revision:'other'}),undefined)
  assert.equal(search('offset',select('tip','tip')),undefined)
  assert.equal(search('offset',{outputs:[{...select('tip').outputs[0]!,ordinal:1}]}),undefined)
})

test('zero displacement, signed zero, cancellation and native agreement',async()=>{
  const {search,select,old}=await absolute('  const A=pt(0,0), B=pt(0,0), C=pt(-0,4), huge=pt(1e20,0), D=pt(1,2)','A,B,C,huge,D')
  const plan=planBaseConversion(search('polar',select('B'))!.candidates[0]!)
  assert.ok(plan)
  assert.equal(plan.requiresConfirmation,false)
  assert.match(plan.snapshot.files[0]!.text,/B=ray\(A, 0,0\)/)
  const {sites,evidence}=await evaluate(plan.snapshot)
  assert.ok(verifyBaseConversion(plan,sites,evidence))
  assert.deepEqual(search('offset',select('C'))?.candidates,[])
  assert.deepEqual(search('polar',select('C'))?.candidates,[])
  assert.ok(!search('offset',select('D'))?.candidates.some(c=>c.label==='huge'))
  const d=select('D').outputs[0]!
  const inspections=old.evidence.inspections.map(r=>r.target.site!==d.site?r:r.role==='x'?{...r,value:{kind:'number' as const,value:2}}:r)
  assert.equal(search('offset',select('D'),old.authority,{...old.evidence,inspections}),undefined)
})

test('no approximation through exported Part, unproved reads, aliases or repeated outputs',async()=>{
  for(const [extra,exported,returned] of [
    ['',true,'A,B'],['const read=B.x',false,'A,B'],['',false,'A,B,alias:B'],
  ] as const){
    const {search,select}=await absolute('  const A=pt(10,20), B=pt(10,24); '+extra,returned,false,exported)
    assert.equal(search('polar',select('B'))?.candidates.length??0,0)
  }
})

test('a mixed exact and approximate polar selection needs one approval and the exact proposed snapshot',async()=>{
  const {search,select,old}=await absolute('  const A=pt(10,20), B=pt(13,20), C=pt(10,24)','A,B,C')
  const roster=search('polar',select('B','C'))
  assert.ok(roster)
  assert.deepEqual(roster.candidates.map(c=>c.expression),['A'])
  const plan=planBaseConversion(roster.candidates[0]!)
  assert.ok(plan)
  assert.deepEqual(plan.witnesses.map(w=>w?.requiresConfirmation),[false,true])
  const {sites,evidence}=await evaluate(plan.snapshot)
  assert.notEqual(sites.identity.sourceFingerprint,old.sites.identity.sourceFingerprint)
  assert.equal(verifyBaseConversion(plan,sites,evidence,false),undefined)
  assert.deepEqual(verifyBaseConversion(plan,sites,evidence,true)?.map(o=>o.path),[['B'],['C']])
  const wrong=evidence.uses.map((u,i)=>i?{...u,input:evidence.outputs[1]!}:u)
  assert.equal(verifyBaseConversion(plan,sites,{...evidence,uses:wrong},true),undefined)
  Object.assign(plan.snapshot.files[0]!,{text:'// replaced'})
  assert.equal(verifyBaseConversion(plan,sites,evidence,true),undefined)
})

test('selected skipped bases, local aliases, later declarations and shadowed names cannot enter the intersection',async()=>{
  const {search,select}=await absolute([
    '  const A=pt(10,20), alias=A, dynamic=pt(A.x,0)',
    '  { const A=1; const B=pt(12,13), later=pt(2,3); return {B,dynamic,later} }',
  ].join('\r\n'),'dynamic')
  assert.deepEqual(search('offset',select('B','dynamic'))?.candidates,[])
})

test('new dependency must not change an unobserved shared Part with a dynamic base',async()=>{
  const text=[
    "import {canvas, definePart, point, offset, polar} from '@nuinuicad/sdk'",
    'export const Root=definePart(({x}:{x:number})=>{',
    '  const A=point(x,20), B=point(13,24), Fixed=point(10,20), C=point(13,24)',
    '  return {A,B,Fixed,C}',
    '})',
    'export const view=canvas({draw:()=>Root({x:10})})',
  ].join('\n')
  const snapshot={projectId:'3634',revision:'1',dependencies:[],files:[{path:entry.file,text}]}
  const old=await evaluate(snapshot)
  const select=(path:string)=>({outputs:[old.evidence.outputs.find(o=>o.path[0]===path)!]})
  const query=(path:string)=>pointConversionBaseCandidates(old.sites,snapshot,entry,old.authority,old.evidence,select(path),'offset',wasm)
  assert.deepEqual(query('B')?.candidates.map(c=>c.label),[])
  assert.deepEqual(query('C')?.candidates.map(c=>c.label),['B','Fixed'])
  const plan=planBaseConversion(query('C')!.candidates[1]!)
  assert.ok(plan)
  const {sites,evidence}=await evaluate(plan.snapshot)
  assert.ok(verifyBaseConversion(plan,sites,evidence))
  const other=(s:PatternSnapshot)=>({...s,files:s.files.map(f=>({...f,text:f.text.replace('Root({x:10})','Root({x:30})')}))})
  assert.deepEqual((await evaluate(other(plan.snapshot))).evidence.geometry,(await evaluate(other(snapshot))).evidence.geometry)
})


test('static base-conversion offer omits nonconstant and nonpoint source sites without running a proposal',async()=>{
  const {old,text}=await absolute('  const A=pt(10,20), B=pt(12+1,24), C=pt(A.x,24), D=xy(A,1,2)','A,B,C,D')
  const snapshot={projectId:'3634',revision:'1',dependencies:[],files:[{path:entry.file,text}]}
  const offered=(name:string)=>absolutePointBaseTargetOffer(old.sites,snapshot,old.evidence.outputs.find(o=>o.path[0]===name)!.site)
  assert.equal(offered('A'),true)
  assert.equal(offered('B'),true)
  assert.equal(offered('C'),false)
  assert.equal(offered('D'),false)
})

for(const to of ['offset','polar'] as const)test(to+' binds coincident endpoints by projection and rejects a sibling operand',async()=>{
  const {search,select,old}=await absolute([
    '  const A=cad.point(10,20), L=cad.segment(A,cad.point(10,20))',
    '  const B=cad.point(15,20), cyclic=cad.segment(B,A)',
  ].join('\n'),'A,edge:L,B,cyclic',true)
  const roster=search(to,select('B'))
  assert.deepEqual(roster?.candidates.map(c=>[c.expression,c.path]),[
    ['A',['A']],['L.start',['edge','start']],['L.end',['edge','end']],
  ])
  for(const candidate of roster!.candidates.slice(1)){
    const plan=planBaseConversion(candidate)
    assert.ok(plan)
    assert.equal(plan.requiresConfirmation,false)
    assert.ok(plan.snapshot.files[0]!.text.includes('B=cad.'+to+'('+candidate.expression+(to==='offset'?', 5,0)':', 0,5)')))
    const {sites,evidence}=await evaluate(plan.snapshot)
    assert.deepEqual(evidence.geometry,old.evidence.geometry)
    assert.deepEqual(verifyBaseConversion(plan,sites,evidence)?.[0]?.path,['B'])
    const sibling:'start'|'end'=candidate.occurrence.projection==='start'?'end':'start'
    const uses=evidence.uses.map(u=>u.role==='from'&&u.input?{...u,input:{...u.input,projection:sibling}}:u)
    assert.equal(verifyBaseConversion(plan,sites,{...evidence,uses}),undefined)
  }
})

test('hidden endpoint preserves source direction before reverse and private polar confirmation',async()=>{
  const body='  const L=cad.segment(cad.point(0,0),cad.point(10,20)), B=cad.point(13,16), R=cad.reverse(L)'
  const {search,select}=await absolute(body,'B,R',true)
  for(const to of ['offset','polar'] as const){
    const end=search(to,select('B'))?.candidates.find(c=>c.expression==='L.end')
    assert.ok(end)
    assert.equal(end.path,undefined)
    assert.deepEqual(end.point,{x:10,y:20})
    const plan=planBaseConversion(end)
    assert.ok(plan)
    assert.equal(plan.requiresConfirmation,to==='polar')
    assert.ok(plan.snapshot.files[0]!.text.includes(to==='offset'?'cad.offset(L.end, 3,-4)':'cad.polar(L.end, 306.86989764584405,5)'))
    const {sites,evidence}=await evaluate(plan.snapshot)
    if(to==='polar')assert.equal(verifyBaseConversion(plan,sites,evidence),undefined)
    assert.ok(verifyBaseConversion(plan,sites,evidence,true))
    const authority={...inspectPatternIdentity(plan.snapshot,entry),trusted:true}
    const start=plan.snapshot.files[0]!.text.indexOf('cad.'+to+'(')
    const direct=planPointConversion(sites,plan.snapshot,entry,authority,evidence,entry.file,{start,end:start},'point',wasm)
    assert.ok(direct)
    const next=await evaluate(direct.snapshot)
    assert.deepEqual(verifyPointConversion(direct,next.sites,next.evidence,true)?.path,['B'])
  }
  const shared=await absolute(body,'B,R',true,true)
  assert.deepEqual(shared.search('offset',shared.select('B'))?.candidates,[])
  const dependent=await absolute(body+', D=cad.offset(B,1,2)','B,R,D',true)
  assert.equal(dependent.search('polar',dependent.select('B'))?.candidates.some(c=>c.expression==='L.end'),false)
})

test('only direct prior endpoint bindings with unique current receipts can be proposed',async()=>{
  const {old,search,select}=await absolute([
    '  const L=cad.segment(cad.point(0,0),cad.point(10,20)), alias=L, nested={L}',
    '  const B=cad.point(13,16), later=cad.segment(B,L.end)',
  ].join('\n'),'L,B,later',true)
  const selection=select('B'),{outputs,inspections}=old.evidence
  const candidates=(evidence=old.evidence)=>search('offset',selection,old.authority,evidence)?.candidates
  assert.deepEqual(candidates()?.map(c=>c.label),['L.start','L.end'])
  const output=outputs.find(o=>o.projection==='end')!
  assert.deepEqual(candidates({...old.evidence,outputs:outputs.map(o=>o===output?{...o,ordinal:1}:o)}),[])
  const row=inspections.find(r=>r.target.site===output.site&&r.role==='result')!
  assert.equal(candidates({...old.evidence,inspections:[...inspections,row]}),undefined)
  const plan=planBaseConversion(candidates()![1]!)
  assert.ok(plan)
  const changed=await evaluate({...plan.snapshot,files:plan.snapshot.files.map(f=>({...f,text:f.text+'\n'}))})
  assert.equal(verifyBaseConversion(plan,changed.sites,changed.evidence),undefined)
})

async function endpoint(call:string,shared=false){
  const body=[
    '  const L=cad.segment(cad.point(10,20),cad.point(10,20)), dx=5',
    '  const M=cad.segment(L.start,L.end), alias=L, nested={L}',
    '  const B=cad.'+call,
  ].join('\n')
  const {old,text}=await absolute(body,'L,B',true,shared)
  const snapshot={projectId:'3634',revision:'1',dependencies:[],files:[{path:entry.file,text}]}
  const start=text.indexOf('cad.'+call)
  const plan=(to:PointOperation,evidence=old.evidence)=>planPointConversion(old.sites,snapshot,entry,old.authority,
    evidence,entry.file,{start,end:start},to,wasm)
  return {old,text,plan}
}

for(const [call,to,expected,approximate] of [
  ['offset(L /*edge*/ .end, dx, 0)','point','point(/*edge*/ L.end.x + dx, L.end.y + 0)',false],
  ['offset(L.start, 0, 5)','polar','polar(L.start, 90, 5)',true],
  ['polar({from: L.end, "angle":0, distance:5})','offset','offset({from: L.end, "dx":5, dy:0})',false],
  ['polar(L.start, 0, 5)','point','point(L.start.x + 5, L.start.y + 0)',false],
  ["point({'y':L.end.y + 0, x:L.end.x + /*mm*/ dx})",'offset',"offset({from: L.end, 'dy':0, dx:/*mm*/ dx})",false],
  ['point(L.start.x + 5, L.start.y + 0)','polar','polar(L.start, 0, 5)',false],
] as const)test('direct endpoint '+call+' to '+to,async()=>{
  const {old,text,plan}=await endpoint(call)
  const proposal=plan(to)
  assert.ok(proposal)
  assert.equal(proposal.snapshot.files[0]!.text,text.replace(call,expected))
  assert.equal(proposal.requiresConfirmation,approximate)
  const {sites,evidence}=await evaluate(proposal.snapshot)
  assert.deepEqual(evidence.geometry,old.evidence.geometry)
  if(approximate)assert.equal(verifyPointConversion(proposal,sites,evidence),undefined)
  assert.deepEqual(verifyPointConversion(proposal,sites,evidence,approximate)?.path,['B'])
  const sibling:'start'|'end'=call.includes('.start')?'end':'start'
  const swap=(e:typeof evidence)=>({...e,uses:e.uses.map(u=>u.role==='from'&&u.input?
    {...u,input:{...u.input,projection:sibling as typeof sibling}}:u)})
  if(!call.startsWith('point'))assert.equal(plan(to,swap(old.evidence)),undefined)
  if(to!=='point')assert.equal(verifyPointConversion(proposal,sites,swap(evidence),true),undefined)
})

test('direct endpoint refuses ambiguous axes, indirect origins and shared ownership',async()=>{
  for(const call of ['point(L.start.x + 5, L.end.y + 0)','point(L.end.x + 5, M.end.y + 0)',
    'offset(alias.end,5,0)','offset(nested.L.end,5,0)','offset(L["end"],5,0)','offset(L?.end,5,0)']){
    assert.equal((await endpoint(call)).plan(call.startsWith('point')?'offset':'point'),undefined,call)
  }
  assert.equal((await endpoint('offset(L.end,5,0)',true)).plan('point'),undefined)
})

test('direct endpoint needs the exact path result, publication and proposed source',async()=>{
  const {old,plan}=await endpoint('point(L.end.x + 5, L.end.y + 0)')
  const {outputs,inspections,geometry}=old.evidence
  const end=outputs.find(o=>o.projection==='end')!
  const result=inspections.find(r=>r.target.site===end.site&&r.role==='result')!
  for(const wrong of [
    {inspections:inspections.filter(r=>r!==result)},
    {inspections:[...inspections,result]},
    {outputs:outputs.map(o=>o===end?{...o,projection:'start' as const}:o)},
    {geometry:geometry.filter(g=>g.path[1]!=='end')},
  ])assert.equal(plan('offset',{...old.evidence,...wrong}),undefined)
  const proposal=plan('offset')
  assert.ok(proposal)
  const {sites,evidence}=await evaluate(proposal.snapshot)
  const sibling=await evaluate({...proposal.snapshot,files:proposal.snapshot.files.map(f=>({...f,text:f.text.replace('offset(L.end','offset(L.start')}))})
  assert.equal(verifyPointConversion(proposal,sibling.sites,sibling.evidence),undefined)
  assert.equal(verifyPointConversion(proposal,sites,{...evidence,inspections:evidence.inspections.filter(r=>r.target.site!==end.site)}),undefined)
  assert.deepEqual(verifyPointConversion(proposal,sites,evidence)?.path,['B'])
})

test('coincident independent and dependent path ends retain the independent emitted reference and downstream curve',async()=>{
  const {search,select,old}=await absolute([
    '  const independent=cad.segment(cad.point(10,3),cad.point(-10,3))',
    '  const P=cad.point(16,7)',
    '  const dependent=cad.segment(cad.offset(P,-6,-4),cad.point(25,-10))',
    '  const downstream=cad.bezier(P,cad.point(30,20),{startAngle:45,startLength:8,endAngle:90,endLength:6})',
  ].join('\n'),'independent,P,dependent,downstream',true)
  const pointAt=(name:string)=>old.evidence.geometry.find(g=>g.path.join('.')===name)
  const a=pointAt('independent.start'),b=pointAt('dependent.start')
  assert.ok(a?.kind==='point'&&b?.kind==='point')
  assert.deepEqual(a.point,{x:10,y:3});assert.deepEqual(b.point,a.point)
  const roster=search('offset',select('P'))
  assert.ok(roster)
  const chosen=roster.candidates.find(c=>c.expression==='independent.start')
  assert.ok(chosen&&chosen.path?.join('.')==='independent.start')
  assert.ok(!roster.candidates.some(c=>c.expression.startsWith('dependent.')))
  const plan=planBaseConversion(chosen)
  assert.ok(plan&&!plan.requiresConfirmation)
  assert.ok(plan.snapshot.files[0]!.text.includes('P=cad.offset(independent.start, 6,4)'))
  const {sites,evidence}=await evaluate(plan.snapshot)
  assert.deepEqual(evidence.geometry,old.evidence.geometry)
  assert.deepEqual(verifyBaseConversion(plan,sites,evidence)?.[0]?.path,['P'])
})

async function publication(snapshot:PatternSnapshot){
  const authority={...inspectPatternIdentity(snapshot,entry),trusted:true}
  const pattern=await preparePattern(snapshot,entry,authority,{canvasPreview:true})
  // As in projected-drag.node.ts, run the actual bootstrap so recording
  // starts before module-scope point initializers execute.
  const worker=new Worker(`
    const {parentPort,workerData}=require('node:worker_threads')
    globalThis.self={origin:'null',addEventListener(_,receive){
      receive({ports:[parentPort],data:workerData})
    }};
    ${pattern.bundle}`,{eval:true,workerData:{wasm:bytes,input:{},exportName:entry.exportName,maxResultChars:1000000}})
  const reply=new Promise<WorkerReply>((resolve,reject)=>{
    worker.once('message',message=>{
      try{resolve(message.status==='success'?{...message,value:JSON.parse(message.json)}:message)}
      catch(error){reject(error)}
    })
    worker.once('error',reject)
    worker.once('exit',code=>reject(Error('Worker exited before reply '+code)))
  })
  const session=new PatternSession(()=>authority,()=>({run:()=>reply,dispose(){}}),10000)
  const result=await session.run(pattern,bytes,{}).finally(async()=>{session.stop();await worker.terminate()})
  if(result.status!=='success')assert.fail(JSON.stringify(result))
  const {sourceOutputs:outputs,sourceUses:uses,sourceInspections:inspections,canvasGeometry:geometry}=result
  const sites=pattern.sourceSites
  assert.ok(sites&&outputs&&uses&&inspections&&geometry)
  return {authority,sites,evidence:{outputs,uses,inspections,geometry}}
}

const points=`import {point as make} from '@nuinuicad/sdk'
export const origin=make(10,20), twin=make(10,20)`

async function imported(call:string,definition=points,imports='import {origin as A, twin} from "./points.ts"',extra:PatternSnapshot['files']=[]){
  const text=`import {canvas,definePart,point as pt,offset as xy,polar as ray} from '@nuinuicad/sdk'
${imports}
const Root=definePart(()=>{
  const B=${call} // keep
  return {B,other:xy(twin,1,2),twin}
})
export const view=canvas({draw:()=>Root({})})`
  const snapshot={projectId:'3634',revision:'1',dependencies:[],files:[{path:entry.file,text},{path:'points.ts',text:definition},...extra]}
  const old=await publication(snapshot),start=text.indexOf(call)
  const plan=(to:PointOperation,evidence=old.evidence)=>planPointConversion(old.sites,snapshot,entry,old.authority,evidence,entry.file,{start,end:start+call.length},to,wasm)
  return {snapshot,old,plan}
}

for(const [call,to,expected] of [
  ['xy(twin, 3, 0)','point','pt(twin.x + 3, twin.y + 0)'],
  ['xy(A, /*mm*/ 3, 0)','point','pt(/*mm*/ A.x + 3, A.y + 0)'],
  ['xy(A, 0, 4)','polar','ray(A, 90, 4)'],
  ['ray(A, 0, 3)','point','pt(A.x + 3, A.y + 0)'],
  ['ray(A, 0, 3)','offset','xy(A, 3, 0)'],
  ['pt(A.x + 3, A.y + 0)','offset','xy(A, 3, 0)'],
  ['pt(A.x + 3, A.y + 0)','polar','ray(A, 0, 3)'],
] as const)test('imported '+call+' to '+to,async()=>{
  const {snapshot,old,plan}=await imported(call)
  const proposal=plan(to)
  assert.ok(proposal)
  assert.deepEqual(proposal.snapshot.files,snapshot.files.map(f=>({...f,text:f.text.replace(call,expected)})))
  const {sites,evidence}=await publication(proposal.snapshot)
  assert.deepEqual(evidence.geometry,old.evidence.geometry)
  assert.equal(proposal.requiresConfirmation,call==='xy(A, 0, 4)')
  if(proposal.requiresConfirmation)assert.equal(verifyPointConversion(proposal,sites,evidence),undefined)
  assert.deepEqual(verifyPointConversion(proposal,sites,evidence,true)?.path,['B'])
  assert.equal(verifyPointConversion(proposal,old.sites,evidence,true),undefined)
})

test('imported named point requires its exact occurrence and preserves other uses',async()=>{
  const {old,plan,snapshot}=await imported('xy(origin, 3, 0)',points,'import {origin, twin} from "./points.ts"')
  const {evidence:before}=old
  const [first,second]=before.uses
  assert.ok(first?.input&&second?.input)
  assert.notEqual(first.input.site,second.input.site)
  assert.equal(plan('point',{...before,uses:[{...first,input:second.input},second]}),undefined)
  const rows=before.inspections.filter(r=>r.target.site===first.input!.site)
  assert.equal(rows.length,3)
  assert.equal(plan('point',{...before,inspections:before.inspections.filter(r=>r!==rows[0])}),undefined)
  assert.equal(plan('point',{...before,inspections:[...before.inspections,...rows.map(r=>({...r,target:{...r.target,ordinal:1}}))]}),undefined)
  const proposal=plan('polar')
  assert.ok(proposal)
  const {sites,evidence}=await publication(proposal.snapshot)
  const [a,b]=evidence.uses
  assert.ok(a?.input&&b?.input)
  for(const uses of [[{...a,input:b.input},b],[a,{...b,input:a.input}],[a]]){
    assert.equal(verifyPointConversion(proposal,sites,{...evidence,uses},true),undefined)
  }
  const redirected=await publication({...proposal.snapshot,files:proposal.snapshot.files.map(f=>({...f,text:f.text.replace('ray(origin,','ray(twin,')}))})
  assert.deepEqual(redirected.evidence.geometry,evidence.geometry)
  assert.equal(verifyPointConversion(proposal,redirected.sites,redirected.evidence,true),undefined)
  const stale={...snapshot,files:snapshot.files.slice(0,1)}
  assert.equal(planPointConversion(old.sites,stale,entry,old.authority,before,entry.file,old.sites.calls.find(c=>c.id===first.target.site)!.call,'point',wasm),undefined)
})

test('imported dependency refuses mixed axes, indirect, projected and cyclic imports',async()=>{
  const call='xy(A, 3, 0)'
  assert.equal((await imported('pt(A.x + 3, twin.y + 0)')).plan('offset'),undefined)
  assert.equal((await imported('xy(A, 1+2, 0)')).plan('polar'),undefined)
  assert.equal((await imported(call,points.replace('export const origin=make','const alias=make\nexport const origin=alias'))).plan('point'),undefined)
  assert.equal((await imported(call,points.replace('origin=','original=')+'\nexport const origin=original')).plan('point'),undefined)
  assert.equal((await imported(call,'export {origin,twin} from "./inner.ts"',undefined,[{path:'inner.ts',text:points}])).plan('point'),undefined)
  assert.equal((await imported(call,points+'\nimport "./entry.ts"')).plan('point'),undefined)
  assert.equal((await imported(call,points+'\nexport const load=()=>import("./entry.ts")')).plan('point'),undefined)
  assert.equal((await imported('xy(ns.origin,3,0)',points,'import * as ns from "./points.ts"\nimport {twin} from "./points.ts"')).plan('point'),undefined)
  assert.equal((await imported('xy(A.end,3,0)',points+'\nimport {segment} from "@nuinuicad/sdk"\nexport const edge=segment(origin,make(13,20))',
    'import {edge as A,twin} from "./points.ts"')).plan('point'),undefined)
})

async function shared(call:string,modify=(text:string)=>text){
  const text=modify(`import {canvas,definePart,point,offset,polar} from '@nuinuicad/sdk'
const Child=definePart(({x,y,dx}:{x:number,y:number,dx:number})=>{
  const A=point(x,y), twin=point(x,y)
  const B=${call}
  return {A,B,twin,other:offset(twin,1,2)}
})
const Root=definePart(()=>{
  const first=Child({x:10,y:20,dx:3})
  const second=Child({x:30,y:40,dx:5})
  return {first,second}
})
export const view=canvas({draw:()=>Root({})})`)
  const snapshot={projectId:'3634',revision:'1',dependencies:[],files:[{path:entry.file,text}]}
  const old=await publication(snapshot),start=text.indexOf(call)
  const plan=(to:PointOperation,evidence=old.evidence,observed?:typeof evidence.outputs[number])=>
    planPointConversion(old.sites,snapshot,entry,old.authority,evidence,entry.file,{start,end:start+call.length},to,wasm,observed)
  const search=(to:'offset'|'polar',selection:import('../src/compiler.ts').BaseSelection,evidence=old.evidence)=>
    pointConversionBaseCandidates(old.sites,snapshot,entry,old.authority,evidence,selection,to,wasm)
  return {old,text,plan,search,source:{file:entry.file,selection:{start,end:start+call.length}}}
}

for(const [call,to,expected] of [
  ['point(A.x + dx, A.y + 4)','offset','offset(A, dx, 4)'],
  ['offset(A, dx, 4)','point','point(A.x + dx, A.y + 4)'],
  ['point(A.x + 3, A.y + 0)','polar','polar(A, 0, 3)'],
  ['polar(A, 0, 3)','point','point(A.x + 3, A.y + 0)'],
  ['offset(A, 3, 0)','polar','polar(A, 0, 3)'],
  ['polar(A, 0, 3)','offset','offset(A, 3, 0)'],
] as const)test('shared '+call+' to '+to,async()=>{
  const {old,text,plan}=await shared(call)
  const targets=old.evidence.outputs.filter(o=>o.path[1]==='B')
  const proposal=plan(to)
  assert.ok(proposal)
  assert.deepEqual(proposal.selected,targets[0])
  assert.equal(proposal.snapshot.files[0]!.text,text.replace(call,expected))
  const next=await publication(proposal.snapshot)
  assert.deepEqual(next.evidence.geometry,old.evidence.geometry)
  assert.deepEqual(next.evidence.geometry.filter(g=>g.path[1]==='B').map(g=>g.kind==='point'&&g.point),
    call.includes('dx')?[{x:13,y:24},{x:35,y:44}]:[{x:13,y:20},{x:33,y:40}])
  assert.deepEqual(verifyPointConversion(proposal,next.sites,next.evidence)?.path,['first','B'])
  const second=plan(to,old.evidence,targets[1])
  assert.ok(second)
  assert.deepEqual(second.edits,proposal.edits)
  assert.deepEqual(verifyPointConversion(second,next.sites,next.evidence)?.path,['second','B'])
})

test('shared proof rejects incomplete, duplicate, cyclic and coincident substituted receipts',async()=>{
  const {old,plan}=await shared('point(A.x + dx, A.y + 4)')
  const e=old.evidence,second=e.outputs.find(o=>o.path.join('.')==='second.B')!
  assert.equal(plan('offset',e,{...second,path:['first','B']}),undefined)
  assert.equal(plan('offset',{...e,outputs:e.outputs.filter(o=>o!==second)}),undefined)
  assert.equal(plan('offset',{...e,inspections:e.inspections.filter(r=>r.target.instance!==second.instance)}),undefined)
  assert.equal(plan('offset',{...e,outputs:[...e.outputs,{...second,path:['extra']}]}),undefined)
  for(const change of [{count:2},{totalCount:1},{ordinal:1},{members:['B']},{frames:[]}]){
    const forged=structuredClone(e)
    Object.assign(forged.outputs.find(o=>o.path.join('.')==='second.B')!.bindings![0]!,change)
    assert.equal(plan('offset',forged),undefined)
  }
  const proposal=plan('offset')
  assert.ok(proposal)
  const {sites,evidence}=await publication(proposal.snapshot)
  const verify=(actual:typeof evidence)=>verifyPointConversion(proposal,sites,actual)
  const b=evidence.outputs.find(o=>o.path.join('.')==='second.B')!
  const use=evidence.uses.find(u=>u.target.site===b.site&&u.target.instance===b.instance)!
  const other=evidence.uses.find(u=>u.target.site!==b.site&&u.target.instance===b.instance)!
  for(const input of [other.input!,{...use.target,projection:'result' as const},evidence.uses[0]!.input!]){
    assert.equal(verify({...evidence,uses:evidence.uses.map(u=>u===use?{...u,input}:u)}),undefined)
  }
  assert.equal(verify({...evidence,uses:evidence.uses.filter(u=>u!==use)}),undefined)
  assert.equal(verify({...evidence,uses:[...evidence.uses,use]}),undefined)
  assert.equal(verify({...evidence,uses:evidence.uses.map(u=>u===other?{...u,input:use.input!}:u)}),undefined)
  const changed=structuredClone(evidence)
  Object.assign(changed.inspections.find(r=>r.target.site===other.target.site&&r.role==='dx')!.value,{value:2})
  assert.equal(verify(changed),undefined)
  const forged=structuredClone(evidence)
  Object.assign(forged.outputs.find(o=>o.path.join('.')==='second.B')!.frames[1]!,{ordinal:1})
  assert.equal(verify(forged),undefined)
})

test('shared owners require closed unconditional direct calls and complete publications',async()=>{
  for(const modify of [
    (s:string)=>s.replace('const Root','export const Root'),
    (s:string)=>s+'\nexport {Child as Other}',
    (s:string)=>s+'\nexport const alternate=canvas({draw:()=>Root({})})',
    (s:string)=>s.replace('const first','const escape={Child}\n  const first'),
    (s:string)=>s.replace('const second=','const second=true ? ').replace('dx:5})','dx:5}) : first'),
    (s:string)=>s.replace('return {first,second}','const third=Child({x:1,y:2,dx:3})\n  return {first,second}'),
    (s:string)=>s.replace('return {A,B','return {B'),
    (s:string)=>s.replace('return {A,B','return {A'),
    (s:string)=>s.replace('return {A,B','return {A,B,alias:B'),
    (s:string)=>s.replace(/ {2}const first=[\s\S]*?return \{first,second\}/,'  const both=[1,2].map(x=>Child({x,y:20,dx:3}))\n  return {both}'),
  ]){
    assert.equal((await shared('offset(A, dx, 4)',modify)).plan('point'),undefined,String(modify))
  }
  assert.equal((await shared('point(A.x + dx, twin.y + 4)')).plan('offset'),undefined)
  assert.equal((await shared('point(13,24)')).plan('offset'),undefined)
  assert.equal((await shared('offset(A, 0, 4)')).plan('polar'),undefined)
})

test('three static sites require three complete instances even with consistent truncated counts',async()=>{
  const {old,plan}=await shared('offset(A, dx, 4)',s=>s.replace('return {first,second}',
    'const third=Child({x:30,y:40,dx:5})\n  return {first,second,third}'))
  const proposal=plan('point')
  assert.ok(proposal)
  const next=await publication(proposal.snapshot)
  assert.ok(verifyPointConversion(proposal,next.sites,next.evidence))
  const e=structuredClone(old.evidence)
  const last=e.outputs.find(o=>o.path[0]==='third')!.instance
  const outputs=e.outputs.filter(o=>o.instance!==last)
  for(const output of outputs)Object.assign(output.bindings![0]!,{totalCount:2})
  assert.equal(plan('point',{
    outputs,geometry:e.geometry.filter(g=>g.path[0]!=='third'),
    inspections:e.inspections.filter(r=>r.target.instance!==last),uses:e.uses.filter(u=>u.target.instance!==last),
  }),undefined)
  const changed=structuredClone(next.evidence)
  Object.assign(changed.geometry.find(g=>g.path.join('.')==='third.B')!,{point:{x:36,y:44}})
  assert.equal(verifyPointConversion(proposal,next.sites,changed),undefined)
})

test('shared source identity follows the observed child even when returned in reverse order',async()=>{
  const call='point(A.x + 3, A.y + 4)'
  const {old,text,plan}=await shared(call,s=>s
    .replace('({x,y,dx}:{x:number,y:number,dx:number})','({base}:{base:ReturnType<typeof point>})')
    .replaceAll('point(x,y)','point(base.x,base.y)')
    .replace('x:10,y:20,dx:3','base:point(10,20)').replace('x:30,y:40,dx:5','base:point(30,40)')
    .replace('return {first,second}','return {second,first}'))
  const second=old.evidence.outputs.find(o=>o.path.join('.')==='second.B')!
  const proposal=plan('offset',old.evidence,second)
  assert.ok(proposal)
  assert.equal(proposal.snapshot.files[0]!.text,text.replace(call,'offset(A, 3, 4)'))
  const next=await publication(proposal.snapshot)
  assert.deepEqual(next.evidence.geometry,old.evidence.geometry)
  assert.deepEqual(next.evidence.geometry.filter(g=>g.path[1]==='B').map(g=>g.kind==='point'&&g.point),
    [{x:33,y:44},{x:13,y:24}])
  assert.deepEqual(verifyPointConversion(proposal,next.sites,next.evidence)?.path,second.path)
})

test('shared conversion remaps dependent inspection sources without accepting a coincident sibling',async()=>{
  const {old,plan}=await shared('offset(A, dx, 4)',s=>s
    .replace('offset,polar}','offset,polar,between}')
    .replace('return {A,B,twin,other:', 'const copy=offset(A,dx,4)\n  const station=between(B,twin,{ratio:0.5})\n  return {A,B,twin,copy,station,other:'))
  const proposal=plan('point')
  assert.ok(proposal)
  const {sites,evidence}=await publication(proposal.snapshot)
  assert.deepEqual(evidence.geometry,old.evidence.geometry)
  assert.ok(verifyPointConversion(proposal,sites,evidence))
  const forged=structuredClone(evidence)
  const row=forged.inspections.find(r=>r.betweenSources&&r.target.instance===forged.outputs.find(o=>o.path.join('.')==='second.station')!.instance)!
  assert.ok(row?.betweenSources)
  const twin=forged.outputs.find(o=>o.path.join('.')==='second.copy')!
  const b=evidence.geometry.find(g=>g.path.join('.')==='second.B'),copy=evidence.geometry.find(g=>g.path.join('.')==='second.copy')
  assert.ok(b?.kind==='point'&&copy?.kind==='point')
  assert.deepEqual(b.point,copy.point)
  const wrong={site:twin.site,instance:twin.instance,ordinal:twin.ordinal,frames:twin.frames,projection:twin.projection}
  Object.assign(row,{betweenSources:[wrong,row.betweenSources[1]]})
  assert.equal(verifyPointConversion(proposal,sites,forged),undefined)
})

test('shared conversion preserves downstream station and tangent receipt identity',async()=>{
  const {old,plan}=await shared('offset(A, dx, 4)',s=>s
    .replace('offset,polar}','offset,polar,segment,onLine,tangentOffset}')
    .replace('return {A,B,twin,other:', `const copy=offset(A,dx,4)
  const line=segment(B,twin), lineCopy=segment(B,twin)
  const station=onLine(line,{ratio:0.5})
  const tip=tangentOffset(line,B,2)
  return {A,B,twin,copy,line,lineCopy,station,tip,other:`))
  const proposal=plan('point')
  assert.ok(proposal)
  const {sites,evidence}=await publication(proposal.snapshot)
  assert.deepEqual(evidence.geometry,old.evidence.geometry)
  assert.ok(verifyPointConversion(proposal,sites,evidence))
  const second=evidence.outputs.find(o=>o.path.join('.')==='second.B')!.instance
  const station=evidence.inspections.find(r=>r.target.instance===second&&r.onLineSource)!
  const tangent=evidence.inspections.find(r=>r.target.instance===second&&r.tangentMotion)!
  const lineCopy=evidence.outputs.find(o=>o.path.join('.')==='second.lineCopy')!
  const pointCopy=evidence.outputs.find(o=>o.path.join('.')==='second.copy')!
  assert.ok(station?.onLineSource&&tangent?.tangentMotion&&lineCopy&&pointCopy)
  const redirect=(o:typeof station.onLineSource,copy:typeof lineCopy)=>({...o!,site:copy.site,instance:copy.instance,frames:copy.frames,ordinal:copy.ordinal})
  for(const [row,patch] of [
    [station,{onLineSource:redirect(station.onLineSource,lineCopy)}],
    [tangent,{tangentMotion:{...tangent.tangentMotion,base:redirect(tangent.tangentMotion.base,pointCopy)}}],
    [tangent,{tangentMotion:{...tangent.tangentMotion,tangentAngleDeg:tangent.tangentMotion.tangentAngleDeg+1}}]
  ] as const){
    const changed={...evidence,inspections:evidence.inspections.map(r=>r===row?{...r,...patch}:r)}
    assert.equal(verifyPointConversion(proposal,sites,changed),undefined)
  }
})

const sameBase=(s:string)=>s.replace('x:30,y:40','x:10,y:20')
const threeChildren=(s:string)=>sameBase(s).replace('return {first,second}',
  'const third=Child({x:10,y:20,dx:9})\n  return {third,second,first}')

for(const to of ['offset','polar'] as const)test('shared absolute '+to+' uses the selected frame and one exact literal rewrite',async()=>{
  const call='point(13, 20)'
  const {old,text,source,search}=await shared(call,to==='offset'?sameBase:threeChildren)
  const b=old.evidence.outputs.filter(o=>o.path[1]==='B')
  const second=b.find(o=>o.path[0]==='second')!
  assert.deepEqual(search(to,source)?.selected[0]?.path,['first','B'])
  assert.equal(search(to,{outputs:b}),undefined)
  assert.equal(search(to,{...source,observed:{...second,path:['first','B']}}),undefined)
  for(const selection of [{outputs:[second]},{...source,observed:second}]){
    const result=search(to,selection)
    assert.deepEqual(result?.selected,[second])
    assert.deepEqual(result?.candidates.map(c=>c.path),[['second','A'],['second','twin']])
    const candidate=result!.candidates[1]!
    assert.deepEqual(candidate.occurrence.frames,second.frames)
    const plan=planBaseConversion(candidate)
    assert.ok(plan&&!plan.requiresConfirmation)
    assert.equal(plan.snapshot.files[0]!.text,text.replace(call,to==='offset'?'offset(twin, 3, 0)':'polar(twin, 0, 3)'))
    const {sites,evidence}=await publication(plan.snapshot)
    assert.deepEqual(evidence.geometry,old.evidence.geometry)
    assert.deepEqual(verifyBaseConversion(plan,sites,evidence)?.map(o=>o.path),[second.path])
    assert.equal(verifyBaseConversion(plan,old.sites,evidence),undefined)
    const uses=evidence.uses.filter(u=>u.target.site===evidence.outputs.find(o=>o.path[1]==='B')!.site)
    assert.equal(uses.length,to==='offset'?2:3)
    for(const u of uses){
      assert.equal(u.input?.site,candidate.occurrence.site)
      assert.equal(u.input?.instance,u.target.instance)
    }
  }
})

test('shared absolute requires unanimous exact displacement and a direct literal target',async()=>{
  for(const modify of [(s:string)=>s,(s:string)=>threeChildren(s).replace('x:10,y:20,dx:9','x:11,y:20,dx:9'),
    (s:string)=>sameBase(s).replace('const Child','export const Child'),
    (s:string)=>sameBase(s).replace('return {A,B,twin,','return {B,')]){
    const {search,source}=await shared('point(13,20)',modify)
    for(const to of ['offset','polar'] as const)assert.ok(!search(to,source)?.candidates.length)
  }
  for(const call of ['point(10+3,20)','point(dx,20)','point(1e-20,20)']){
    const {search,source,old,text}=await shared(call,sameBase)
    assert.ok(!search('offset',source)?.candidates.length)
    if(call!=='point(1e-20,20)'){
      const site=old.sites.calls.find(c=>c.call.start===source.selection.start)!
      assert.equal(absolutePointBaseTargetOffer(old.sites,{projectId:'3634',revision:'1',dependencies:[],files:[{path:entry.file,text}]},site.id),false)
    }
  }
  const {search,source}=await shared('point(10,24)',sameBase)
  assert.ok(search('offset',source)?.candidates.length)
  assert.ok(!search('polar',source)?.candidates.length)
})

test('shared absolute rejects truncated static coverage, forged bindings and incomplete target evidence',async()=>{
  const {old,search,source}=await shared('point(13,20)',threeChildren)
  const e=structuredClone(old.evidence)
  const third=e.outputs.find(o=>o.path.join('.')==='third.B')!
  const reject=(evidence:typeof e)=>assert.ok(!search('offset',source,evidence)?.candidates.length)
  reject({...e,outputs:[...e.outputs,third]})
  reject({...e,geometry:e.geometry.filter(g=>g.path.join('.')!=='third.B')})
  reject({...e,inspections:e.inspections.filter(r=>r.target.instance!==third.instance||r.target.site!==third.site)})
  reject({...e,uses:[...e.uses,{...e.uses[0]!,target:third}]})
  Object.assign(third.bindings![0]!,{totalCount:2})
  reject(e)
  const outputs=e.outputs.filter(o=>o.instance!==third.instance)
  for(const output of outputs)Object.assign(output.bindings![0]!,{totalCount:2})
  reject({outputs,geometry:e.geometry.filter(g=>g.path[0]!=='third'),
    inspections:e.inspections.filter(r=>r.target.instance!==third.instance),uses:e.uses.filter(u=>u.target.instance!==third.instance)})
})

test('shared absolute verifies unselected uses, exact operands, nested downstream metadata and stale proposals',async()=>{
  const {old,search,source}=await shared('point(13,20)',s=>threeChildren(s)
    .replace('offset,polar}','offset,polar,between}')
    .replace('return {A,B,twin,other:', 'const copy=point(13,20), station=between(B,twin,{ratio:0.5})\n  return {A,B,twin,copy,station,other:'))
  const candidate=search('offset',source)!.candidates.find(c=>c.label==='A')!
  const plan=planBaseConversion(candidate)
  assert.ok(plan)
  const {sites,evidence:e}=await publication(plan.snapshot)
  assert.deepEqual(e.geometry,old.evidence.geometry)
  assert.deepEqual(verifyBaseConversion(plan,sites,e)?.[0]?.path,['first','B'])
  const output=(path:string)=>e.outputs.find(o=>o.path.join('.')===path)!
  const third=output('third.B')
  const use=e.uses.find(u=>u.target.instance===third.instance&&u.target.site===third.site)!
  assert.ok(use.input)
  const reject=(patch:Partial<typeof e>)=>assert.equal(verifyBaseConversion(plan,sites,{...e,...patch},true),undefined)
  reject({uses:e.uses.filter(u=>u!==use)})
  reject({uses:[...e.uses,use]})
  for(const path of ['third.twin','second.A','third.B']){
    const {site,frames,instance}=output(path)
    reject({uses:e.uses.map(u=>u===use?{...u,input:{...use.input!,site,frames,instance}}:u)})
  }
  const station=e.inspections.find(r=>r.target.instance===third.instance&&r.betweenSources)!
  assert.ok(station.betweenSources)
  const forged=structuredClone(station)
  Object.assign(forged.betweenSources![0]!,{site:output('third.copy').site})
  reject({inspections:e.inspections.map(r=>r===station?forged:r)})
  const dy=e.inspections.find(r=>r.target.instance===third.instance&&r.target.site===third.site&&r.role==='dy')!
  assert.deepEqual(dy.value,{kind:'number',value:0})
  reject({inspections:e.inspections.map(r=>r===dy?{...r,value:{kind:'number',value:-0}}:r)})
  const changed=structuredClone(e)
  Object.assign(changed.outputs.find(o=>o.path.join('.')==='third.A')!.bindings![0]!,{count:2})
  reject(changed)
  Object.assign(candidate,{path:['second','A']})
  assert.equal(planBaseConversion(candidate),undefined)
  Object.assign(plan.snapshot,{revision:'stale'})
  reject({})
})


test('mixed selection still skips unsupported shared formula and converts a valid singleton',async()=>{
  const {old,search}=await shared('point(dx,20)',s=>s.replace('return {first,second}',
    'const S=point(10,20), single=point(13,20)\n  return {first,second,S,single}'))
  const single=old.evidence.outputs.find(o=>o.path.join('.')==='single')!
  const formula=old.evidence.outputs.find(o=>o.path.join('.')==='second.B')!
  assert.ok(single&&formula)
  for(const outputs of [[single,formula],[formula,single]]){
    const mixed=search('offset',{outputs})
    assert.ok(mixed)
    assert.deepEqual(mixed.selected,[single]);assert.deepEqual(mixed.skipped,[formula])
    const candidate=mixed.candidates.find(c=>c.label==='S')!
    assert.ok(candidate)
    const plan=planBaseConversion(candidate);assert.ok(plan)
    const {sites,evidence}=await publication(plan.snapshot)
    assert.deepEqual(evidence.geometry,old.evidence.geometry)
    assert.deepEqual(verifyBaseConversion(plan,sites,evidence)?.map(o=>o.path),[['single']])
  }
})

test('eligible shared and singleton cannot be combined into a multi-authored rewrite',async()=>{
  const {old,search}=await shared('point(13,20)',s=>sameBase(s).replace('return {first,second}',
    'const S=point(10,20), single=point(13,20)\n  return {first,second,S,single}'))
  const single=old.evidence.outputs.find(o=>o.path.join('.')==='single')!
  const sharedPoint=old.evidence.outputs.find(o=>o.path.join('.')==='second.B')!
  assert.ok(single&&sharedPoint)
  for(const to of ['offset','polar'] as const){
    assert.ok(search(to,{outputs:[single]})?.candidates.length)
    assert.ok(search(to,{outputs:[sharedPoint]})?.candidates.length)
    for(const outputs of [[single,sharedPoint],[sharedPoint,single]])assert.equal(search(to,{outputs}),undefined)
  }
})


for(const [call,to,expected] of [
  ['pt(A.x, A.y + 4)','offset','xy(A, 0, 4)'],
  ['pt({y: A.y, x: A.x + 3})','offset','xy({from: A, dy: 0, dx: 3})'],
  ['pt(A.x + 3, A.y)','polar','ray(A, 0, 3)'],
  ['pt(A.x, A.y)','offset','xy(A, 0, 0)'],
  ['pt(A /*base*/ .x, A.y + 4)','offset','xy(/*base*/ A, 0, 4)'],
] as const)test('bare finite literal point axis '+call,async()=>{
  const {text,old,plan}=await fixture(call)
  const proposal=plan(to);assert.ok(proposal)
  const next=await evaluate(proposal.snapshot)
  assert.deepEqual(next.evidence.geometry,old.evidence.geometry)
  assert.ok(verifyPointConversion(proposal,next.sites,next.evidence))
  assert.equal(proposal.snapshot.files[0]!.text,text.replace(call,expected))
})

test('bare coordinate axis refuses changing, projected, imported and mismatched base identities',async()=>{
  const call='point(A.x, A.y + 4)'
  const {plan}=await shared(call)
  assert.equal(plan('offset'),undefined)
  assert.equal((await endpoint('point(L.start.x, L.start.y + 4)')).plan('offset'),undefined)
  assert.equal((await fixture('pt(A.x, C.y + 4)')).plan('offset'),undefined)
  assert.equal((await imported('pt(A.x, A.y + 4)')).plan('offset'),undefined)
  const text=`import {canvas,definePart,point,offset,polar} from '@nuinuicad/sdk'
const Root=definePart(()=>{
  const width=10, A=point(width*2,20), B=${call}
  return {A,B}
})
export const view=canvas({draw:()=>Root({})})`
  const snapshot={projectId:'3634',revision:'1',dependencies:[],files:[{path:entry.file,text}]}
  const old=await publication(snapshot),start=text.indexOf(call)
  assert.equal(planPointConversion(old.sites,snapshot,entry,old.authority,old.evidence,entry.file,{start,end:start+call.length},'offset',wasm),undefined)
})

async function aliasPoint(call:string,alias='const Base=A, Relay=Base'){
  const text=`import {canvas,definePart,point,offset,polar} from '@nuinuicad/sdk'
const Root=definePart(()=>{
  const A=point(10,20), twin=point(10,20)
  ${alias}
  const tip=${call}, dependent=offset(tip,1,2)
  return {Base,tip,twin,dependent}
})
export const view=canvas({draw:()=>Root({})})`
  const snapshot={projectId:'3634',revision:'1',dependencies:[],files:[{path:entry.file,text}]}
  const old=await publication(snapshot),start=text.indexOf(call)
  const plan=(to:PointOperation)=>planPointConversion(old.sites,snapshot,entry,old.authority,old.evidence,entry.file,{start,end:start+call.length},to,wasm)
  return {text,old,plan}
}
for(const [call,to,expected] of [
  ['point(Relay.x + 3, Relay.y + 0)','offset','offset(Relay, 3, 0)'],
  ['point(Relay.x + 3, Relay.y + 0)','polar','polar(Relay, 0, 3)'],
  ['offset(Relay, 3, 0)','point','point(Relay.x + 3, Relay.y + 0)'],
  ['offset(Relay, 3, 0)','polar','polar(Relay, 0, 3)'],
  ['polar(Relay, 0, 3)','point','point(Relay.x + 3, Relay.y + 0)'],
  ['polar(Relay, 0, 3)','offset','offset(Relay, 3, 0)'],
] as const)test('local immutable alias '+call+' to '+to,async()=>{
  const {text,old,plan}=await aliasPoint(call)
  const proposal=plan(to);assert.ok(proposal)
  assert.equal(proposal.snapshot.files[0]!.text,text.replace(call,expected))
  const {sites,evidence}=await publication(proposal.snapshot)
  assert.deepEqual(evidence.geometry,old.evidence.geometry)
  assert.deepEqual(verifyPointConversion(proposal,sites,evidence)?.path,['tip'])
  const wrong=await publication({...proposal.snapshot,files:proposal.snapshot.files.map(f=>({...f,text:f.text.replace('Relay=Base','Relay=twin')}))})
  assert.deepEqual(wrong.evidence.geometry,evidence.geometry)
  assert.equal(verifyPointConversion(proposal,wrong.sites,wrong.evidence),undefined)
})

test('local immutable alias refuses mutable, computed, mismatched and bare-axis routes',async()=>{
  assert.equal((await aliasPoint('offset(Relay, 3, 0)','const Base=A; let Relay=Base')).plan('point'),undefined)
  assert.equal((await aliasPoint('offset(Relay, 3, 0)','const Base=A, Relay=true?Base:twin')).plan('point'),undefined)
  assert.equal((await aliasPoint('point(Relay.x + 3, Base.y + 0)')).plan('offset'),undefined)
  assert.equal((await aliasPoint('point(Relay.x, Relay.y + 4)')).plan('offset'),undefined)
})

test('shared alias binding roster remains outside ordinary local alias proof',async()=>{
  const {old,plan}=await shared('offset(Relay, dx, 4)',s=>s.replace('const B=','const Base=A, Relay=Base\n  const B='))
  const second=old.evidence.outputs.find(o=>o.path.join('.')==='second.B')!
  assert.equal(plan('point',old.evidence,second),undefined)
})

test('bare-axis rewrite refuses sign-changing zero in fresh native result',async()=>{
  const call='point(A.x, A.y + 4)'
  const text=`import {canvas,definePart,point,offset,polar} from '@nuinuicad/sdk'
const Root=definePart(()=>{
  const A=point(-0,20), B=${call}
  return {A,B}
})
export const view=canvas({draw:()=>Root({})})`
  const snapshot={projectId:'3634',revision:'1',dependencies:[],files:[{path:entry.file,text}]}
  const old=await publication(snapshot),start=text.indexOf(call)
  const proposal=planPointConversion(old.sites,snapshot,entry,old.authority,old.evidence,entry.file,{start,end:start+call.length},'offset',wasm)
  assert.ok(proposal)
  const next=await publication(proposal.snapshot)
  assert.equal(verifyPointConversion(proposal,next.sites,next.evidence),undefined)
})

test('immutable alias rejects fresh from receipt redirected to a coincident twin',async()=>{
  const {plan}=await aliasPoint('point(Relay.x + 3, Relay.y + 0)')
  const proposal=plan('offset');assert.ok(proposal)
  const {sites,evidence}=await publication(proposal.snapshot)
  assert.ok(verifyPointConversion(proposal,sites,evidence))
  const tip=evidence.outputs.find(o=>o.path.join('.')==='tip')!,twin=evidence.outputs.find(o=>o.path.join('.')==='twin')!
  const u=evidence.uses.find(u=>u.target.site===tip.site&&u.role==='from')!
  assert.ok(u.input&&twin)
  const changed={...evidence,uses:evidence.uses.map(x=>x===u?{...x,input:{...u.input!,site:twin.site,frames:twin.frames,instance:twin.instance,ordinal:twin.ordinal}}:x)}
  assert.equal(verifyPointConversion(proposal,sites,changed),undefined)
})

async function arcCenter(call:string,arcDeclaration='const A=arc(point(10,20),10,0,90)',returned='A,B,Center,twin,dependent'){
  const text=`import {canvas,definePart,point,offset,polar,arc,through} from '@nuinuicad/sdk'
const Root=definePart(()=>{
  const Center=point(10,20), twin=point(10,20)
  ${arcDeclaration}
  const B=${call}, dependent=offset(B,1,2)
  return {${returned}}
})
export const view=canvas({draw:()=>Root({})})`
  const snapshot={projectId:'3634',revision:'1',dependencies:[],files:[{path:entry.file,text}]}
  const old=await publication(snapshot),start=text.indexOf(call)
  const plan=(to:PointOperation,evidence=old.evidence)=>planPointConversion(old.sites,snapshot,entry,old.authority,evidence,entry.file,{start,end:start+call.length},to,wasm)
  return {text,old,plan}
}
for(const [call,to,expected] of [
  ['point(A.center.x + 3, A.center.y + 4)','offset','offset(A.center, 3, 4)'],
  ['point(A.center.x + 3, A.center.y + 0)','polar','polar(A.center, 0, 3)'],
  ['offset(A.center, 3, 4)','point','point(A.center.x + 3, A.center.y + 4)'],
  ['offset(A.center, 3, 0)','polar','polar(A.center, 0, 3)'],
  ['polar(A.center, 0, 3)','point','point(A.center.x + 3, A.center.y + 0)'],
  ['polar(A.center, 0, 3)','offset','offset(A.center, 3, 0)'],
] as const)test('direct authored arc center '+call+' to '+to,async()=>{
  for(const declaration of ['const A=arc(point(10,20),10,0,90)','const A=arc(Center,10,0,90)','const center=point(10,20), A=arc({center,radius:10,startAngle:0,endAngle:90})','const A=through(point(20,20),point(10,30),point(0,20))']){
    const {text,old,plan}=await arcCenter(call,declaration)
    const proposal=plan(to);assert.ok(proposal,declaration)
    assert.equal(proposal.snapshot.files[0]!.text,text.replace(call,expected))
    const {sites,evidence}=await publication(proposal.snapshot)
    assert.deepEqual(evidence.geometry,old.evidence.geometry)
    assert.deepEqual(verifyPointConversion(proposal,sites,evidence)?.path,['B'])
  }
})


test('direct arc center refuses coincident forged center/source receipt and supports hidden authored arc',async()=>{
  const {old,plan}=await arcCenter('offset(A.center, 3, 4)','const A=arc(Center,10,0,90)')
  const proposal=plan('point');assert.ok(proposal)
  const {sites,evidence}=await publication(proposal.snapshot)
  assert.ok(verifyPointConversion(proposal,sites,evidence))
  const forged=(e:typeof old.evidence)=>{
    const twin=e.outputs.find(o=>o.path.join('.')==='twin')!
    const center=e.outputs.find(o=>o.path.join('.')==='A.center')!
    assert.ok(twin&&center)
    return {...e,uses:e.uses.map(u=>u.input?.site===center.site?{...u,input:{...u.input,site:twin.site,frames:twin.frames,instance:twin.instance,ordinal:twin.ordinal}}:u)}
  }
  assert.equal(plan('point',forged(old.evidence)),undefined)
  assert.equal(verifyPointConversion(proposal,sites,forged(evidence)),undefined)
  const hidden=await arcCenter('point(A.center.x + 3, A.center.y + 4)','const A=arc(point(10,20),10,0,90)','B,Center,twin,dependent')
  const hiddenPlan=hidden.plan('offset');assert.ok(hiddenPlan)
  const next=await publication(hiddenPlan.snapshot)
  assert.deepEqual(next.evidence.geometry,hidden.old.evidence.geometry)
  assert.ok(verifyPointConversion(hiddenPlan,next.sites,next.evidence))
  assert.equal((await arcCenter('point(A.center.x + 3, twin.y + 4)')).plan('offset'),undefined)
  assert.equal((await arcCenter('point(A.center.x, A.center.y + 4)')).plan('offset'),undefined)
  assert.equal((await arcCenter('offset(A.center, 3, 4)','const alias=Center, A=arc(alias,10,0,90)')).plan('point'),undefined)
})

function qualifiedSnapshot(call:string,local=false){
  const child=`const Child=definePart(({x,y}:{x:number,y:number})=>{
  const Anchor=point(x,y), edge=segment(Anchor,point(x+5,y))
  return {Anchor,edge}
})`
  const text=`import {canvas,definePart,point,offset,polar,segment} from '@nuinuicad/sdk'
${local?child:'import {Child} from "./child.ts"'}
const Root=definePart(()=>{
  const first=Child({x:10,y:20}), second=Child({x:30,y:40})
  const T=${call}
  return {second,first,T}
})
export const view=canvas({draw:()=>Root({})})`
  const files=[{path:entry.file,text}]
  if(!local)files.push({path:'child.ts',text:"import {definePart,point,segment} from '@nuinuicad/sdk'\nexport "+child})
  return {projectId:'3634',revision:'1',dependencies:[],files}
}

async function qualified(snapshot:PatternSnapshot){
  const old=await publication(snapshot),start=snapshot.files[0]!.text.indexOf('const T=')+8
  const plan=(to:PointOperation,evidence=old.evidence)=>planPointConversion(old.sites,snapshot,entry,old.authority,
    evidence,entry.file,{start,end:start},to,wasm)
  return {old,plan}
}

for(const [base,local] of [['second.Anchor',false],['second.edge.start',true],['second.edge.end',false]] as const)
  test('qualified Part '+base+' keeps the second input in six directions',async()=>{
    const calls={point:`point(${base}.x + 3, ${base}.y + 0)`,offset:`offset(${base}, 3, 0)`,polar:`polar(${base}, 0, 3)`}
    const snapshot=qualifiedSnapshot(calls.point,local)
    let current:PatternSnapshot=snapshot
    let result=await qualified(current)
    for(const to of ['offset','polar','point','polar','offset','point'] as const){
      const proposal=result.plan(to)
      assert.ok(proposal&&!proposal.requiresConfirmation,to)
      assert.deepEqual(proposal.snapshot.files,qualifiedSnapshot(calls[to],local).files)
      current=proposal.snapshot
      result=await qualified(current)
      const {sites,evidence}=result.old
      const selected=verifyPointConversion(proposal,sites,evidence)
      assert.deepEqual(selected?.path,['T'])
      assert.deepEqual(evidence.geometry.find(g=>g.path[0]==='T'),{kind:'point',path:['T'],point:{x:base.endsWith('.end')?38:33,y:40}})
      if(to!=='point'){
        const input=evidence.uses.find(u=>u.target.site===selected?.site)?.input
        const expected=evidence.outputs.find(o=>o.path.join('.')===base)
        assert.ok(input&&expected)
        assert.equal(input.site,expected.site)
        assert.deepEqual(input.frames,expected.frames)
        assert.equal(input.projection,expected.projection)
      }
    }
    const moved=await publication({...current,files:current.files.map(f=>({...f,text:f.text.replace('x:30,y:40','x:50,y:60')}))})
    assert.deepEqual(moved.evidence.geometry.find(g=>g.path[0]==='T'),{kind:'point',path:['T'],point:{x:base.endsWith('.end')?58:53,y:60}})
  })

test('qualified Part refuses coincident sibling substitution and incomplete receipts on both sides',async()=>{
  const snapshot=qualifiedSnapshot('offset(second.edge.end, 3, 0)')
  snapshot.files[0]!.text=snapshot.files[0]!.text.replace('x:30,y:40','x:10,y:20')
  const {old,plan}=await qualified(snapshot)
  const proposal=plan('polar')
  assert.ok(proposal)
  const fresh=await publication(proposal.snapshot)
  assert.ok(verifyPointConversion(proposal,fresh.sites,fresh.evidence))
  function corrupt(e:typeof old.evidence){
    const {outputs,geometry,inspections,uses}=e
    const end=outputs.find(o=>o.path.join('.')==='second.edge.end')!
    const first=outputs.find(o=>o.path.join('.')==='first.edge.end')!
    const from=uses.find(u=>u.role==='from')!
    const wrong={...from.input!,frames:first.frames,instance:first.instance}
    const bindings=end.bindings!
    return [
      {uses:uses.map(u=>u===from?{...u,input:wrong}:u)},
      {uses:uses.map(u=>u===from?{...u,input:{...u.input!,projection:'start' as const}}:u)},
      {uses:uses.slice(1)},{uses:[...uses,from]},
      {uses:uses.map(u=>u.role==='end'?{...u,input:uses[1]!.input!}:u)},
      {outputs:outputs.filter(o=>o!==first)},{outputs:[...outputs,{...end,path:['extra']}]},
      ...[bindings.slice(0,1),[bindings[0]!,first.bindings![1]!],[...bindings,bindings[1]!],
        [{...bindings[0]!,totalCount:1},bindings[1]!],
        [bindings[0]!,{...bindings[1]!,members:['edge','start']}]].map(b=>({
          outputs:outputs.map(o=>o===end?{...o,bindings:b}:o)
        })),
      {inspections:inspections.slice(1)},{inspections:[...inspections,inspections[0]!]},
      {inspections:inspections.map(r=>r.target.instance===end.instance?{...r,target:{...r.target,instance:first.instance,frames:first.frames}}:r)},
      {geometry:geometry.slice(1)},{geometry:geometry.map(g=>g.path.join('.')==='first.Anchor'?{...g,point:{x:99,y:20}}:g)}
    ].map(change=>({...e,...change}))
  }
  for(const wrong of corrupt(old.evidence))assert.equal(plan('polar',wrong),undefined)
  for(const wrong of corrupt(fresh.evidence))assert.equal(verifyPointConversion(proposal,fresh.sites,wrong),undefined)
  const changed=await publication({...proposal.snapshot,files:proposal.snapshot.files.map(f=>({...f,text:f.text.replace('second=Child','second= Child')}))})
  assert.equal(verifyPointConversion(proposal,changed.sites,changed.evidence),undefined)
  assert.equal(verifyPointConversion(proposal,fresh.sites,changed.evidence),undefined)
  const edited=await publication({...proposal.snapshot,files:proposal.snapshot.files.map(f=>f.path===entry.file?f:{...f,text:f.text+'\n'})})
  assert.equal(verifyPointConversion(proposal,edited.sites,fresh.evidence),undefined)
})

test('qualified Part rejects indirect, hidden, mixed and non-exclusive references',async()=>{
  for(const [call,before,after] of [
    ['point(second.Anchor.x + 3, first.Anchor.y + 0)'],
    ['point(second.edge.start.x + 3, second.edge.end.y + 0)'],
    ['point(second.Anchor.x, second.Anchor.y + 3)'],
    ['offset(second["Anchor"], 3, 0)'],
    ['offset(second?.Anchor, 3, 0)'],
    ['offset([second][0]!.Anchor, 3, 0)'],
    ['offset(second.Anchor, 3, 0)','second,first,T','first,T'],
    ['offset(second.Anchor, 3, 0)','const Root','export const Root'],
    ['offset(second.Anchor, 3, 0)','second=Child({x:30,y:40})','other=Child({x:30,y:40}), second=other'],
    ['offset(second.Anchor, 3, 0)','second=Child({x:30,y:40})','second=true?Child({x:30,y:40}):first'],
    ['offset(second.Anchor, 3, 0)','const first','let first'],
    ['offset(second.Anchor, 3, 0)','return {Anchor,edge}','const alias=Anchor;return {Anchor:alias,edge}'],
    ['offset(second.Anchor, 3, 0)','export const Child','import "./entry.ts"\nexport const Child'],
  ] as const){
    const snapshot=qualifiedSnapshot(call)
    if(before)for(const file of snapshot.files)file.text=file.text.replace(before,after)
    assert.equal((await qualified(snapshot)).plan(call.startsWith('point')?'offset':'point'),undefined,call+' '+after)
  }
})

test('qualified Part approximation needs confirmation and unchanged siblings',async()=>{
  const {plan}=await qualified(qualifiedSnapshot('offset(second.Anchor, 0, 4)',true))
  const proposal=plan('polar')
  assert.ok(proposal?.requiresConfirmation)
  const {sites,evidence}=await publication(proposal.snapshot)
  assert.equal(verifyPointConversion(proposal,sites,evidence),undefined)
  assert.ok(verifyPointConversion(proposal,sites,evidence,true))
  assert.equal(verifyPointConversion(proposal,sites,{...evidence,geometry:evidence.geometry.slice(1)},true),undefined)
  const observed=qualifiedSnapshot('offset(second.Anchor, 0, 4)')
  observed.files[0]!.text=observed.files[0]!.text.replace('first,T}', 'first,T,read:T.x}')
  assert.equal((await qualified(observed)).plan('polar'),undefined)
})

test('qualified Part binds the inline public point of a saved provider with Point inputs',async()=>{
  const snapshot=qualifiedSnapshot('point(second.Anchor.x + 3, second.Anchor.y + 4)')
  snapshot.files[0]!.text=snapshot.files[0]!.text.replace('Child({x:10,y:20})','Child({Base:point(10,20)})')
    .replace('Child({x:30,y:40})','Child({Base:point(30,40)})')
  snapshot.files[1]!.text=`import {definePart,point,type Point} from '@nuinuicad/sdk'
export const Child=definePart(({Base}:{Base:Point})=>({Anchor:point(Base.x,Base.y)}))`
  const {plan}=await qualified(snapshot)
  const proposal=plan('offset')
  assert.ok(proposal)
  assert.ok(proposal.snapshot.files[0]!.text.includes('offset(second.Anchor, 3, 4)'))
  const {old:{sites,evidence},plan:reverse}=await qualified(proposal.snapshot)
  assert.ok(verifyPointConversion(proposal,sites,evidence))
  assert.deepEqual(evidence.geometry.find(g=>g.path[0]==='T'),{kind:'point',path:['T'],point:{x:33,y:44}})
  const restored=reverse('point')
  assert.ok(restored)
  assert.deepEqual(restored.snapshot.files,snapshot.files)
  const next=await publication(restored.snapshot)
  assert.ok(verifyPointConversion(restored,next.sites,next.evidence))
  const moved=await publication({...restored.snapshot,files:restored.snapshot.files.map(f=>({...f,text:f.text.replace('point(30,40)','point(50,60)')}))})
  assert.deepEqual(moved.evidence.geometry.find(g=>g.path[0]==='T'),{kind:'point',path:['T'],point:{x:53,y:64}})
})

test('qualified Part verifies an ordinary curve endpoint and retains all controls',async()=>{
  const snapshot=qualifiedSnapshot('offset(second.edge.end, 3, 0)')
  snapshot.files[1]!.text=snapshot.files[1]!.text.replace('segment}', 'bezier}').replace('segment(Anchor,point(x+5,y))',
    'bezier(Anchor,point(x+5,y),{startAngle:90,startLength:10,endAngle:270,endLength:10})')
  const {plan}=await qualified(snapshot)
  const proposal=plan('point')
  assert.ok(proposal)
  const {sites,evidence}=await publication(proposal.snapshot)
  assert.ok(verifyPointConversion(proposal,sites,evidence))
  const geometry=evidence.geometry.map(g=>g.kind==='bezier'?{...g,segments:g.segments.map(s=>({...s,control1:s.control2}))}:g)
  assert.equal(verifyPointConversion(proposal,sites,{...evidence,geometry}),undefined)
})

test('qualified Part coordinate axes cannot rebind to an equal point in the first caller',async()=>{
  const snapshot=qualifiedSnapshot('point(second.Anchor.x + 3, second.Anchor.y + 4)',true)
  snapshot.files[0]!.text=snapshot.files[0]!.text.replace('x:30,y:40','x:10,y:20')
  const {old,plan}=await qualified(snapshot)
  const proposal=plan('offset')
  assert.ok(proposal)
  const {sites,evidence}=await publication(proposal.snapshot)
  assert.ok(verifyPointConversion(proposal,sites,evidence))
  const first=evidence.outputs.find(o=>o.path.join('.')==='first.Anchor')!
  const from=evidence.uses.find(u=>u.role==='from')!
  const input={...from.input!,frames:first.frames,instance:first.instance}
  assert.equal(verifyPointConversion(proposal,sites,{...evidence,uses:evidence.uses.map(u=>u===from?{...u,input}:u)}),undefined)
  const {outputs,geometry,inspections,uses}=old.evidence
  const removed=outputs.find(o=>o.path.join('.')==='first.Anchor')!.instance
  assert.equal(plan('offset',{
    outputs:outputs.filter(o=>o.instance!==removed).map(o=>({...o,bindings:o.bindings!.map(b=>({...b,totalCount:1}))})),
    geometry:geometry.filter(g=>g.path[0]!=='first'),
    inspections:inspections.filter(r=>r.target.instance!==removed),
    uses:uses.filter(u=>u.target.instance!==removed)
  }),undefined)
})


test('qualified source conversion preserves direct downstream root point and line uses',async()=>{
  const snapshot=qualifiedSnapshot('point(second.Anchor.x + 3, second.Anchor.y + 0)')
  snapshot.files[0]!.text=snapshot.files[0]!.text.replace('return {second,first,T}',
    'const same=point(33,40), dependent=offset(T,1,0), line=segment(T,point(90,90))\n  return {second,first,T,same,dependent,line}')
  const {old,plan}=await qualified(snapshot)
  const proposal=plan('offset');assert.ok(proposal)
  const {sites,evidence}=await publication(proposal.snapshot)
  assert.deepEqual(evidence.geometry,old.evidence.geometry)
  assert.ok(verifyPointConversion(proposal,sites,evidence))
  const same=evidence.outputs.find(o=>o.path.join('.')==='same')!,dependent=evidence.outputs.find(o=>o.path.join('.')==='dependent')!
  const u=evidence.uses.find(u=>u.target.site===dependent.site&&u.role==='from')!
  assert.ok(u.input)
  const forged={...evidence,uses:evidence.uses.map(x=>x===u?{...x,input:{...u.input!,site:same.site,frames:same.frames,instance:same.instance,ordinal:same.ordinal}}:x)}
  assert.equal(verifyPointConversion(proposal,sites,forged),undefined)
  const approximate=qualifiedSnapshot('offset(second.Anchor, 0, 4)',true)
  approximate.files[0]!.text=approximate.files[0]!.text.replace('return {second,first,T}','const dependent=offset(T,1,0)\n  return {second,first,T,dependent}')
  assert.equal((await qualified(approximate)).plan('polar'),undefined)
})


test('qualified public point names start end and center are not path projections',async()=>{
  for(const member of ['start','end','center']){
    const snapshot=qualifiedSnapshot(`offset(second.${member}, 3, 0)`)
    snapshot.files[1]!.text=snapshot.files[1]!.text.replace('return {Anchor,edge}',`return {${member}:Anchor,edge}`)
    const {old,plan}=await qualified(snapshot)
    const proposal=plan('point');assert.ok(proposal,member)
    assert.ok(proposal.snapshot.files[0]!.text.includes(`point(second.${member}.x + 3, second.${member}.y + 0)`))
    const fresh=await qualified(proposal.snapshot)
    assert.deepEqual(fresh.old.evidence.geometry,old.evidence.geometry)
    assert.ok(verifyPointConversion(proposal,fresh.old.sites,fresh.old.evidence))
    const reverse=fresh.plan('offset');assert.ok(reverse)
    assert.deepEqual(reverse.snapshot.files,snapshot.files)
    const roundtrip=await publication(reverse.snapshot)
    assert.ok(verifyPointConversion(reverse,roundtrip.sites,roundtrip.evidence))
  }
})

test('qualified public Path named start retains its end projection',async()=>{
  const snapshot=qualifiedSnapshot('offset(second.start.end, 3, 0)',true)
  snapshot.files[0]!.text=snapshot.files[0]!.text.replace('return {Anchor,edge}','return {Anchor,start:edge}')
  const {old,plan}=await qualified(snapshot)
  const proposal=plan('point');assert.ok(proposal)
  assert.ok(proposal.snapshot.files[0]!.text.includes('point(second.start.end.x + 3, second.start.end.y + 0)'))
  const fresh=await qualified(proposal.snapshot)
  assert.deepEqual(fresh.old.evidence.geometry,old.evidence.geometry)
  assert.ok(verifyPointConversion(proposal,fresh.old.sites,fresh.old.evidence))
  const reverse=fresh.plan('offset');assert.ok(reverse)
  const next=await publication(reverse.snapshot)
  assert.ok(verifyPointConversion(reverse,next.sites,next.evidence))
  assert.deepEqual(reverse.snapshot.files,snapshot.files)
})

async function absolutePart(snapshot:PatternSnapshot){
  const old=await publication(snapshot)
  const search=(to:'offset'|'polar',paths=['T'],evidence=old.evidence)=>
    pointConversionBaseCandidates(old.sites,snapshot,entry,old.authority,evidence,
      {outputs:paths.map(name=>old.evidence.outputs.find(o=>o.path[0]===name)!)},to,wasm)
  return {old,search}
}

test('absolute Part chooses the second coincident local endpoint and preserves downstream uses',async()=>{
  const snapshot=qualifiedSnapshot('point(15+3,20)',true)
  const text=snapshot.files[0]!.text=sameBase(snapshot.files[0]!.text)
    .replace('return {Anchor,edge}','return {edge,Anchor}')
    .replace('return {second,first,T}','const D=offset(T,2,3)\n  return {right:second,first,T,D}')
  const {old,search}=await absolutePart(snapshot)
  const choices=search('offset')!.candidates
  assert.deepEqual(choices.map(c=>c.expression),['first.Anchor','first.edge.start','first.edge.end',
    'second.Anchor','second.edge.start','second.edge.end'])
  const start=text.indexOf('point(15+3,20)')
  const source=pointConversionBaseCandidates(old.sites,snapshot,entry,old.authority,old.evidence,
    {file:entry.file,selection:{start,end:start}},'offset',wasm)
  assert.deepEqual(source?.candidates,choices)
  const chosen=choices[5]!
  assert.deepEqual(chosen.path,['right','edge','end'])
  assert.notEqual(chosen.binding,choices[2]!.binding)
  assert.notEqual(chosen.occurrence.instance,choices[2]!.occurrence.instance)
  const plan=planBaseConversion(chosen)
  assert.ok(plan)
  assert.equal(plan.snapshot.files[0]!.text,text.replace('point(15+3,20)','offset(second.edge.end, 3,0)'))
  const {sites,evidence}=await publication(plan.snapshot)
  assert.deepEqual(verifyBaseConversion(plan,sites,evidence)?.map(o=>o.path),[['T']])
  const sibling=evidence.outputs.find(o=>o.path.join('.')==='first.edge.end')!
  const target=evidence.outputs.find(o=>o.path[0]==='T')!
  const uses=evidence.uses.map(u=>u.role==='from'&&u.target.site===target.site
    ?{...u,input:{...u.input!,instance:sibling.instance,frames:sibling.frames}}:u)
  assert.equal(verifyBaseConversion(plan,sites,{...evidence,uses}),undefined)
  for(const e of [old.evidence,evidence]){
    const first=e.outputs.find(o=>o.path.join('.')==='first.edge.end')!
    const right=e.outputs.find(o=>o.path.join('.')==='right.edge.end')!
    for(const wrong of [
      {...e,outputs:e.outputs.filter(o=>o!==first),geometry:e.geometry.filter(g=>g.path.join('.')!=='first.edge.end')},
      {...e,outputs:e.outputs.map(o=>o===right?{...o,bindings:first.bindings!}:o)},
      {...e,inspections:e.inspections.slice(1)},
    ]){
      if(e===old.evidence)assert.deepEqual(search('offset',['T'],wrong)?.candidates,[])
      else assert.equal(verifyBaseConversion(plan,sites,wrong),undefined)
    }
  }
})

test('absolute Part keeps caller proofs separate and rechecks the entire roster on each request',async()=>{
  const snapshot=qualifiedSnapshot('point(33,40)',true)
  const text=snapshot.files[0]!.text=snapshot.files[0]!.text
    .replace('const T=', 'const third=Child({x:50,y:60}), T=')
    .replace('second,first,T','third,second,first,T')
  const {old,search}=await absolutePart(snapshot)
  const choices=search('offset')!.candidates
  assert.deepEqual(choices.map(c=>c.expression),['first.Anchor','first.edge.start','first.edge.end',
    'second.Anchor','second.edge.start','second.edge.end','third.Anchor','third.edge.start','third.edge.end'])
  const {geometry}=old.evidence
  const forged=geometry.map(g=>g.path.join('.')==='third.edge.end'?{...g,point:{x:15,y:20}}:g)
  assert.deepEqual(search('offset',['T'],{...old.evidence,geometry:forged})?.candidates,[])
  for(const [index,replacement] of [[8,'offset(third.edge.end, -22,-20)'],[0,'offset(first.Anchor, 23,20)']] as const){
    const plan=planBaseConversion(choices[index]!)
    assert.ok(plan)
    assert.equal(plan.snapshot.files[0]!.text,text.replace('point(33,40)',replacement))
    const fresh=await publication(plan.snapshot)
    assert.ok(verifyBaseConversion(plan,fresh.sites,fresh.evidence))
  }
})

test('absolute Part uses saved named import, moved sibling and confirmed polar displacement',async()=>{
  const snapshot=qualifiedSnapshot('point(30,44)')
  snapshot.files[1]!.text=snapshot.files[1]!.text.replace('segment}', 'bezier}').replace('segment(Anchor,point(x+5,y))',
    'bezier(Anchor,point(x+5,y),{startAngle:90,startLength:10,endAngle:270,endLength:10})')
  const {search}=await absolutePart(snapshot)
  for(const [to,expression,replacement] of [['offset','second.edge.start','offset(second.edge.start, 0,4)'],
    ['polar','second.Anchor','polar(second.Anchor, 90,4)']] as const){
    const candidate=search(to)!.candidates.find(c=>c.expression===expression)
    assert.ok(candidate)
    assert.deepEqual(candidate.point,{x:30,y:40})
    const plan=planBaseConversion(candidate)
    assert.ok(plan)
    assert.deepEqual(plan.snapshot.files,[{path:entry.file,text:snapshot.files[0]!.text.replace('point(30,44)',replacement)},snapshot.files[1]])
    const {sites,evidence}=await publication(plan.snapshot)
    if(to==='polar')assert.equal(verifyBaseConversion(plan,sites,evidence),undefined)
    assert.ok(verifyBaseConversion(plan,sites,evidence,true))
  }
})

test('absolute Part excludes later callers and intersects qualified and ordinary bases',async()=>{
  const snapshot=qualifiedSnapshot('point(13,20)',true)
  snapshot.files[0]!.text=snapshot.files[0]!.text.replace('const first=', 'const A=point(0,0), first=')
    .replace(', second=', ', U=point(8,9), second=').replace('first,T}', 'first,T,A,U}')
  const {search}=await absolutePart(snapshot)
  assert.deepEqual(search('offset',['U'])!.candidates.map(c=>c.expression),['A','first.Anchor','first.edge.start','first.edge.end'])
  const common=search('offset',['T','U'])!.candidates
  assert.deepEqual(common.map(c=>c.expression),['A','first.Anchor','first.edge.start','first.edge.end'])
  const plan=planBaseConversion(common[2]!)
  assert.ok(plan)
  const {sites,evidence}=await publication(plan.snapshot)
  assert.deepEqual(verifyBaseConversion(plan,sites,evidence)?.map(o=>o.path),[['T'],['U']])
})

test('absolute Part rejects hidden, aliased, dynamic and non-private caller rosters',async()=>{
  for(const [before,after] of [
    ['second,first,T','first,T'],
    ['const Root','export const Root'],
    ['second=Child({x:30,y:40})','other=Child({x:30,y:40}), second=other'],
    ['second=Child({x:30,y:40})','second=true?Child({x:30,y:40}):first'],
  ] as const){
    const snapshot=qualifiedSnapshot('point(33,40)')
    snapshot.files[0]!.text=snapshot.files[0]!.text.replace(before,after)
    const {search}=await absolutePart(snapshot)
    assert.deepEqual(search('offset')?.candidates,[],after)
  }
})

function indexedRelativeSnapshot(call:string,point2='point(30,40)',indices='const i=1, j=1'){
  return {projectId:'3634',revision:'1',dependencies:[],files:[{path:entry.file,text:`import {canvas,definePart,point,offset,polar,segment} from '@nuinuicad/sdk'
const Root=definePart(()=>{
  const P=point(10,20), Q=${point2}
  const Points=[P,Q] as const
  ${indices}
  const T=${call}
  const D=offset(T,2,3)
  return {Points,T,D}
})
export const view=canvas({draw:()=>Root({})})`}]}
}

for(const [from,to,replacement] of [
  ['point(Points[i].x + 3, Points[(i)].y + 4)','offset','offset(Points[i], 3, 4)'],
  ['point(Points[0 + i]!.x + 3, Points[0 + i]!.y + 0)','polar','polar(Points[0 + i]!, 0, 3)'],
  ['offset(Points[i], 3, 4)','point','point(Points[i].x + 3, Points[i].y + 4)'],
  ['polar(Points[i], 0, 3)','offset','offset(Points[i], 3, 0)']
] as const)test('indexed relative exact prior immutable point '+from+' to '+to,async()=>{
  const snapshot=indexedRelativeSnapshot(from)
  const {old,plan}=await qualified(snapshot)
  const proposal=plan(to)
  assert.ok(proposal)
  assert.equal(proposal.snapshot.files[0]!.text,snapshot.files[0]!.text.replace(from,replacement))
  const next=await publication(proposal.snapshot)
  assert.deepEqual(next.evidence.geometry,old.evidence.geometry)
  assert.ok(verifyPointConversion(proposal,next.sites,next.evidence,true))
})

test('indexed relative same numeric index is not identity; wrong sibling receipts refused',async()=>{
  const wrong=indexedRelativeSnapshot('point(Points[i].x + 3, Points[j].y + 0)','point(10,20)')
  assert.equal((await qualified(wrong)).plan('offset'),undefined)
  const snapshot=indexedRelativeSnapshot('offset(Points[i], 3, 0)','point(10,20)')
  const {old,plan}=await qualified(snapshot),base=old.evidence.outputs.find(o=>o.path.join('.')==='Points.0')!
  const use=old.evidence.uses.find(u=>u.role==='from'&&u.target.site===old.evidence.outputs.find(o=>o.path.join('.')==='T')!.site)!
  const {path,bindings:priorBindings,...wrongOrigin}=base
  assert.deepEqual(path,['Points','0'])
  assert.ok(priorBindings?.length)
  const forged={...old.evidence,uses:old.evidence.uses.map(u=>u===use?{...u,input:wrongOrigin}:u)}
  assert.equal(plan('point',forged),undefined)
  const proposal=plan('point')
  assert.ok(proposal)
  const fresh=await publication(proposal.snapshot)
  assert.ok(verifyPointConversion(proposal,fresh.sites,fresh.evidence))
  const output=fresh.evidence.outputs.find(o=>o.path.join('.')==='Points.1')!
  const other=fresh.evidence.outputs.find(o=>o.path.join('.')==='Points.0')!
  const bindings=other.bindings
  assert.ok(bindings?.length)
  assert.equal(verifyPointConversion(proposal,fresh.sites,{...fresh.evidence,outputs:fresh.evidence.outputs.map(o=>o===output?{...o,bindings}:o)}),undefined)
})

test('indexed relative excludes mutable or effectful index',async()=>{
  for(const [call,indices] of [
    ['point(Points[i].x + 3, Points[i].y + 0)','let i:0|1=1'],
    ['point(Points[pick()].x + 3, Points[pick()].y + 0)','const pick=():0|1=>1'],
  ] as const){
    const {plan}=await qualified(indexedRelativeSnapshot(call,'point(30,40)',indices))
    assert.equal(plan('offset'),undefined)
  }
})

test('indexed relative inline return preserves index spelling, comments and negative zero',async()=>{
  const call='offset(Points[i + 1]!, -0, 4)'
  const snapshot=indexedRelativeSnapshot(call,'point(-0,40)','const i=0')
  const text=snapshot.files[0]!.text=snapshot.files[0]!.text.replace(/ {2}const T=[\s\S]*?return \{Points,T,D\}/,
    '  return {Points,T: /*keep*/ '+call+'}')
  const old=await publication(snapshot),start=text.indexOf(call)
  const proposal=planPointConversion(old.sites,snapshot,entry,old.authority,old.evidence,entry.file,{start,end:start},'point',wasm)
  assert.ok(proposal)
  assert.equal(proposal.snapshot.files[0]!.text,text.replace(call,'point(Points[i + 1]!.x + -0, Points[i + 1]!.y + 4)'))
  const fresh=await publication(proposal.snapshot)
  assert.ok(verifyPointConversion(proposal,fresh.sites,fresh.evidence))
  const target=fresh.evidence.geometry.find(g=>g.path[0]==='T')
  assert.ok(target?.kind==='point'&&Object.is(target.point.x,-0))
})

test('indexed relative checks every member and fresh from even with coincident points',async()=>{
  const {old,plan}=await qualified(indexedRelativeSnapshot('point(Points[1].x + 3, Points[1].y + 0)','point(10,20)'))
  const sibling=old.evidence.outputs.find(o=>o.path.join('.')==='Points.0')!
  assert.equal(plan('offset',{...old.evidence,outputs:old.evidence.outputs.filter(o=>o!==sibling),
    geometry:old.evidence.geometry.filter(g=>g.path.join('.')!=='Points.0')}),undefined)
  const proposal=plan('offset')
  assert.ok(proposal)
  const {sites,evidence}=await publication(proposal.snapshot)
  assert.ok(verifyPointConversion(proposal,sites,evidence))
  const {path,bindings,...input}=evidence.outputs.find(o=>o.path.join('.')==='Points.0')!
  assert.deepEqual(path,['Points','0'])
  assert.ok(bindings?.length)
  const target=evidence.outputs.find(o=>o.path[0]==='T')!
  const uses=evidence.uses.map(u=>u.target.site===target.site?{...u,input}:u)
  assert.equal(verifyPointConversion(proposal,sites,{...evidence,uses}),undefined)
  const wrongSign=evidence.inspections.map(r=>r.target.site===target.site&&r.role==='dy'
    ?{...r,value:{kind:'number' as const,value:-0}}:r)
  assert.equal(verifyPointConversion(proposal,sites,{...evidence,inspections:wrongSign}),undefined)
  const inspections=evidence.inspections.filter(r=>r.target.site!==input.site)
  assert.equal(verifyPointConversion(proposal,sites,{...evidence,inspections}),undefined)
})

test('indexed relative refuses an observable zero sign change',async()=>{
  const {plan}=await qualified(indexedRelativeSnapshot('point(Points[i].x, Points[i].y + 4)','point(-0,20)'))
  const proposal=plan('offset')
  assert.ok(proposal)
  const fresh=await publication(proposal.snapshot)
  assert.equal(verifyPointConversion(proposal,fresh.sites,fresh.evidence),undefined)
})

test('indexed relative excludes escapes, unsafe intermediates, casts and different expression trees',async()=>{
  for(const [before,after] of [
    ['const i=', 'const escaped={Points}; const i='],
    ['const i=', 'const alias=Points; const i='],
    ['const i=', 'Reflect.set(Points,0,Q); const i='],
    [' as const',''],
    ['Points[i].x','Points[i as 1].x'],
    ['Points[i].x','Points[0 + i]!.x'],
    ['const Root','export const Root'],
    ['const i=', 'const unrelated:number="invalid"; const i='],
    ['[P,Q]','[P,P]'],
    ['Points[i]', 'Points[9007199254740991 + 2 - 9007199254740991]!'],
  ] as const){
    const snapshot=indexedRelativeSnapshot('point(Points[i].x + 3, Points[i].y + 4)')
    snapshot.files[0]!.text=snapshot.files[0]!.text.replaceAll(before,after)
    const {plan}=await qualified(snapshot)
    assert.equal(plan('offset'),undefined,after)
  }
})

test('indexed relative keeps typed readonly tuple, renamed publication and index comments',async()=>{
  const snapshot=indexedRelativeSnapshot('point(Points[i - 1]!.x + 3, Points[(i /*index*/ - 1)]!.y + 4)')
  snapshot.files[0]!.text=snapshot.files[0]!.text.replace('Points=[P,Q] as const','Points:readonly [typeof P,typeof Q]=[P,Q]')
    .replace('return {Points,T,D}','return {list:Points,T,D}')
  const {plan}=await qualified(snapshot)
  const proposal=plan('offset')
  assert.ok(proposal)
  assert.ok(proposal.snapshot.files[0]!.text.includes('offset(Points[i - 1]!, 3, /*index*/ 4)'))
  const fresh=await publication(proposal.snapshot)
  assert.ok(verifyPointConversion(proposal,fresh.sites,fresh.evidence))
})

test('indexed relative requires valid TS and does not trust a non-null assertion alone',async()=>{
  const invalid=indexedRelativeSnapshot('point(Points[0 + i].x + 3, Points[0 + i].y + 0)')
  const {plan}=await qualified(invalid)
  assert.equal(plan('offset'),undefined)
  const outOfBounds=indexedRelativeSnapshot('point(Points[2]!.x + 3, Points[2]!.y + 0)')
  await assert.rejects(qualified(outOfBounds))
})

test('qualified multi absolute ordinary targets use exact common second caller and preserve downstream',async()=>{
  const snapshot=qualifiedSnapshot('point(13,20)',true)
  const original=snapshot.files[0]!.text=sameBase(snapshot.files[0]!.text)
    .replace('return {second,first,T}','const U=point(14,21), D=offset(T,2,3), E=offset(U,1,1)\n  return {second,first,T,U,D,E}')
  const {old,search}=await absolutePart(snapshot)
  const choices=search('offset',['T','U'])!.candidates
  const candidate=choices.find(c=>c.expression==='second.edge.start')
  assert.ok(candidate)
  assert.deepEqual(candidate.path,['second','edge','start'])
  assert.ok(choices.some(c=>c.expression==='first.edge.start'))
  const plan=planBaseConversion(candidate)
  assert.ok(plan)
  assert.equal(plan.snapshot.files[0]!.text,original.replace('point(13,20)','offset(second.edge.start, 3,0)').replace('point(14,21)','offset(second.edge.start, 4,1)'))
  const fresh=await publication(plan.snapshot)
  assert.deepEqual(fresh.evidence.geometry,old.evidence.geometry)
  assert.deepEqual(verifyBaseConversion(plan,fresh.sites,fresh.evidence)?.map(o=>o.path),[['T'],['U']])
  const other=fresh.evidence.outputs.find(o=>o.path.join('.')==='first.edge.start')!
  const {path,bindings,...wrong}=other
  assert.deepEqual(path,['first','edge','start']); assert.ok(bindings)
  for(const name of ['T','U']){
    const target=fresh.evidence.outputs.find(o=>o.path[0]===name)!
    const uses=fresh.evidence.uses.map(use=>use.target.site===target.site&&use.role==='from'?{...use,input:wrong}:use)
    assert.equal(verifyBaseConversion(plan,fresh.sites,{...fresh.evidence,uses}),undefined)
    const inspections=fresh.evidence.inspections.map(r=>r.target.site===target.site&&r.role==='dx'
      ?{...r,value:{kind:'number' as const,value:99}}:r)
    assert.equal(verifyBaseConversion(plan,fresh.sites,{...fresh.evidence,inspections}),undefined)
  }
  assert.equal(verifyBaseConversion(plan,old.sites,fresh.evidence),undefined)
  for(const e of [old.evidence,fresh.evidence]){
    const downstream=e.outputs.find(o=>o.path[0]==='E')!
    for(const incomplete of [
      {...e,uses:e.uses.filter(u=>u.target.site!==downstream.site)},
      {...e,inspections:e.inspections.filter(r=>r.target.site!==downstream.site)},
      {...e,outputs:e.outputs.filter(o=>o.path[0]!=='first'),geometry:e.geometry.filter(g=>g.path[0]!=='first')},
    ]){
      if(e===old.evidence)assert.ok(!search('offset',['T','U'],incomplete)?.candidates.some(c=>c.expression.includes('.')))
      else assert.equal(verifyBaseConversion(plan,fresh.sites,incomplete),undefined)
    }
  }
})

test('qualified multi saved child preserves selection order and requires each approximate witness',async()=>{
  const snapshot=qualifiedSnapshot('point(30,44)')
  snapshot.files[0]!.text=snapshot.files[0]!.text.replace('return {second,first,T}',
    'const U=point(30,48), V=point(35,40)\n  return {second,first,T,U,V}')
  const {search}=await absolutePart(snapshot)
  const choice=search('polar',['U','V','T'])!.candidates.find(c=>c.expression==='second.Anchor')
  assert.ok(choice)
  const plan=planBaseConversion(choice)
  assert.ok(plan?.requiresConfirmation)
  assert.deepEqual(plan.snapshot.files[1],snapshot.files[1])
  assert.deepEqual(plan.witnesses.map(p=>p?.requiresConfirmation),[true,false,true])
  const {sites,evidence}=await publication(plan.snapshot)
  assert.equal(verifyBaseConversion(plan,sites,evidence),undefined)
  assert.deepEqual(verifyBaseConversion(plan,sites,evidence,true)?.map(o=>o.path),[['U'],['V'],['T']])
  for(const index of [0,2]){
    const witness=plan.witnesses[index]!
    Object.assign(witness,{requiresConfirmation:false})
    assert.equal(verifyBaseConversion(plan,sites,evidence,true),undefined)
    Object.assign(witness,{requiresConfirmation:true})
  }
})

test('qualified multi rejects approximation of a downstream reader on either target',async()=>{
  for(const name of ['T','U']){
    const snapshot=qualifiedSnapshot('point(30,44)',true)
    snapshot.files[0]!.text=snapshot.files[0]!.text.replace('return {second,first,T}',
      `const U=point(30,48), D=offset(${name},1,1)\n  return {second,first,T,U,D}`)
    const {search}=await absolutePart(snapshot)
    assert.ok(search('offset',['T','U'])!.candidates.some(c=>c.expression==='second.Anchor'))
    assert.ok(!search('polar',['T','U'])!.candidates.some(c=>c.expression==='second.Anchor'))
  }
})

test('qualified multi saved Bezier endpoint keeps the provider and both downstream inputs',async()=>{
  const snapshot=qualifiedSnapshot('point(36,40)')
  snapshot.files[1]!.text=snapshot.files[1]!.text.replace('segment}', 'bezier}').replace('segment(Anchor,point(x+5,y))',
    'bezier(Anchor,point(x+5,y),{startAngle:90,startLength:10,endAngle:270,endLength:10})')
  snapshot.files[0]!.text=snapshot.files[0]!.text.replace('return {second,first,T}',
    'const U=point(37,41), D=segment(T,U)\n  return {second,first,T,U,D}')
  const {old,search}=await absolutePart(snapshot)
  const choice=search('offset',['T','U'])!.candidates.find(c=>c.expression==='second.edge.end')
  assert.ok(choice)
  const plan=planBaseConversion(choice)
  assert.ok(plan)
  assert.deepEqual(plan.snapshot.files[1],snapshot.files[1])
  const {sites,evidence}=await publication(plan.snapshot)
  assert.deepEqual(evidence.geometry,old.evidence.geometry)
  assert.deepEqual(verifyBaseConversion(plan,sites,evidence)?.map(o=>o.path),[['T'],['U']])
  assert.equal(verifyBaseConversion(plan,sites,old.evidence),undefined)
})

async function pointParameter(call:string,modify=(text:string)=>text){
  const text=modify(`import {canvas,definePart,point,offset,polar} from '@nuinuicad/sdk'
import type {Point} from '@nuinuicad/sdk'
const Child=definePart(({Base,h}:{Base:Point,h:number})=>{
  const Target=${call}
  const D=offset(Target,1,0)
  return {Target,D}
})
const Root=definePart(()=>{
  const P=point(10,20), Q=point(30,40), Twin=point(30,40)
  const first=Child({Base:P,h:4})
  const second=Child({Base:Q,h:8})
  return {P,Q,Twin,first,second}
})
export const view=canvas({draw:()=>Root({})})`)
  const snapshot={projectId:'3634',revision:'1',dependencies:[],files:[{path:entry.file,text}]}
  const old=await publication(snapshot),start=text.indexOf(call),targets=old.evidence.outputs.filter(o=>o.path[1]==='Target')
  const plan=(to:PointOperation,evidence=old.evidence,observed=targets[1])=>
    planPointConversion(old.sites,snapshot,entry,old.authority,evidence,entry.file,{start,end:start+call.length},to,wasm,observed)
  return {old,text,targets,plan}
}

for(const [call,to,expected] of [
  ['point(Base.x + 3, Base.y + h)','offset','offset(Base, 3, h)'],
  ['offset(Base, 3, h)','point','point(Base.x + 3, Base.y + h)'],
  ['point(Base.x + 3, Base.y + 0)','polar','polar(Base, 0, 3)'],
  ['polar(Base, 0, 3)','point','point(Base.x + 3, Base.y + 0)'],
  ['offset(Base, 3, 0)','polar','polar(Base, 0, 3)'],
  ['polar(Base, 0, 3)','offset','offset(Base, 3, 0)'],
] as const)test('shared direct Point parameter '+call+' to '+to,async()=>{
  const {old,text,plan,targets}=await pointParameter(call)
  assert.equal(targets.length,2)
  const proposal=plan(to)
  assert.ok(proposal)
  assert.equal(proposal.selected,targets[1])
  assert.equal(proposal.requiresConfirmation,false)
  assert.deepEqual(old.evidence.geometry.filter(g=>g.path[1]==='Target').map(g=>g.kind==='point'&&g.point),
    call.includes('h')?[{x:13,y:24},{x:33,y:48}]:[{x:13,y:20},{x:33,y:40}])
  assert.equal(proposal.snapshot.files[0]!.text,text.replace(call,expected))
  const next=await publication(proposal.snapshot)
  assert.deepEqual(next.evidence.geometry,old.evidence.geometry)
  assert.deepEqual(verifyPointConversion(proposal,next.sites,next.evidence)?.path,['second','Target'])
})

test('shared direct Point parameter requires exact root, caller and downstream records on both sides',async()=>{
  const {old,plan,targets}=await pointParameter('offset(Base, 3, h)')
  const proposal=plan('point')
  assert.ok(proposal)
  const next=await publication(proposal.snapshot)
  assert.equal(plan('point',old.evidence,{...targets[1]!,instance:targets[0]!.instance}),undefined)
  assert.equal(verifyPointConversion(proposal,old.sites,next.evidence),undefined)
  assert.equal(verifyPointConversion(proposal,next.sites,old.evidence),undefined)
  for(const stage of [old,next]){
    const e=stage.evidence
    const check=(changed:typeof e)=>assert.equal(stage===old?plan('point',changed):
      verifyPointConversion(proposal,next.sites,changed),undefined)
    const first=e.outputs.find(o=>o.path.join('.')==='first.Target')!
    const twin=e.outputs.find(o=>o.path[0]==='Twin')!
    const down=e.outputs.find(o=>o.path.join('.')==='first.D')!
    check({...e,outputs:e.outputs.filter(o=>o!==twin)})
    check({...e,outputs:e.outputs.map(o=>o===first?{...o,bindings:o.bindings!.slice(1)}:o)})
    check({...e,outputs:e.outputs.map(o=>o===twin?{...o,site:first.site}:o)})
    check({...e,geometry:e.geometry.slice(1)})
    check({...e,uses:e.uses.filter(u=>u.target.site!==down.site)})
    check({...e,inspections:e.inspections.slice(1)})
    check({...e,inspections:e.inspections.filter(r=>r.target.site!==first.site||r.role!=='result')})
    check({...e,inspections:[...e.inspections,e.inspections[0]!]})
    check({...e,outputs:e.outputs.filter(o=>o.instance!==first.instance),
      geometry:e.geometry.filter(g=>g.path[0]!=='first'),uses:e.uses.filter(u=>u.target.instance!==first.instance),
      inspections:e.inspections.filter(r=>r.target.instance!==first.instance)})
    for(const [site,role] of [[down.site,'dy'],[first.site,stage===old?'dy':'y'],[twin.site,'x']]){
      const changed=structuredClone(e)
      Object.assign(changed.inspections.find(r=>r.target.site===site&&r.role===role)!.value,{value:NaN})
      check(changed)
    }
    const forged=structuredClone(e)
    Object.assign(forged.uses.find(u=>u.target.site===down.site)!.input!,{site:twin.site})
    check(forged)
  }
})

test('shared direct Point parameter refuses coincident sibling, missing input and signed zero swaps',async()=>{
  const {plan}=await pointParameter('point(Base.x + 3, Base.y + 0)')
  const proposal=plan('offset')
  assert.ok(proposal)
  const {sites,evidence:e}=await publication(proposal.snapshot)
  const check=(changed:typeof e)=>assert.equal(verifyPointConversion(proposal,sites,changed),undefined)
  const reverse=await pointParameter('offset(Base, 3, 0)')
  assert.deepEqual(reverse.old.evidence,e)
  const twin=e.outputs.find(o=>o.path[0]==='Twin')!
  const q=e.outputs.find(o=>o.path[0]==='Q')!
  const use=e.uses.find(u=>u.input?.site===q.site)!
  for(const changed of [
    {...e,uses:e.uses.map(u=>u===use?{...u,input:{...use.input!,site:twin.site}}:u)},
    {...e,uses:e.uses.filter(u=>u!==use)},
    {...e,uses:e.uses.map(u=>u===use?{...u,input:{...use.input!,frames:[]}}:u)},
    {...e,inspections:e.inspections.filter(r=>r.role!=='from')},
    ...['from','dy'].map(role=>{
      const forged=structuredClone(e)
      Object.assign(forged.inspections.find(r=>r.target.site===use.target.site&&r.role===role)!.value,
        role==='dy'?{value:-0}:{point:{x:30,y:41}})
      return forged
    }),
  ]){
    check(changed)
    assert.equal(reverse.plan('point',changed),undefined)
  }
  assert.equal((await pointParameter('offset(Base, 0, 3)')).plan('polar'),undefined)
  assert.equal((await pointParameter('offset(Base, 3, h)')).plan('polar'),undefined)
})

test('shared direct Point parameter closes callers, lexical scope and SDK type',async()=>{
  const call='offset(Base, 3, h)'
  for(const modify of [
    (s:string)=>s.replace('Base:Q','Base:P'),
    (s:string)=>s.replace('Base:Q','Base:point(30,40)'),
    (s:string)=>s.replace('P,Q,Twin','P,Twin'),
    (s:string)=>s.replace('const second','const Alias=Q;const second').replace('Base:Q','Base:Alias'),
    (s:string)=>s.replace('Base:Q','Base:hChoice()?Q:Twin').replace('const second','const hChoice=()=>true;const second'),
    (s:string)=>s.replace('Base:Q','...{Base:Q}'),
    (s:string)=>s.replace('const second=Child','const invoke=Child;const second=invoke'),
    (s:string)=>s.replace('const second','const escape={Child};const second'),
    (s:string)=>s.replace('const Target='+call,'const Target=((Base:Point)=>'+call+')(Base)'),
    (s:string)=>s.replace('const Child','type Alias=Point;const Child').replace('Base:Point','Base:Alias'),
    (s:string)=>s.replace('const Child','export const Child'),
    (s:string)=>s.replace('const Target','const saved=Base;const Target'),
    (s:string)=>s.replace('return {Target,D}','return {D}'),
  ])assert.equal((await pointParameter(call,modify)).plan('point'),undefined,String(modify))
  const mixed=await pointParameter('point(Base.x + 3, Other.y + h)',s=>s
    .replace('{Base,h}:{Base:Point','{Base,Other,h}:{Other:Point,Base:Point')
    .replace('Base:P,h','Base:P,Other:P,h').replace('Base:Q,h','Base:Q,Other:Twin,h'))
  assert.equal(mixed.plan('offset'),undefined)
})

test('shared direct Point parameter keeps distinct coincident producers and reversed publication order',async()=>{
  const {old,plan,targets}=await pointParameter('point(Base.x + 3, Base.y + h)',s=>s
    .replace('10,20','30,40').replace('h:4','h:8').replace('first,second','second,first'))
  assert.deepEqual(targets[0]!.path,['second','Target'])
  const proposal=plan('offset',old.evidence,targets[0])
  assert.ok(proposal)
  const {sites,evidence}=await publication(proposal.snapshot)
  assert.deepEqual(verifyPointConversion(proposal,sites,evidence)?.path,['second','Target'])
  const bases=evidence.outputs.filter(o=>['P','Q'].includes(o.path[0]!))
  const uses=evidence.uses.filter(u=>u.target.site===evidence.outputs.find(o=>o.path[1]==='Target')!.site)
  assert.deepEqual(uses.map(u=>u.input?.site),bases.map(b=>b.site))
  assert.notEqual(bases[0]!.site,bases[1]!.site)
  assert.equal(verifyPointConversion(proposal,sites,{...evidence,uses:evidence.uses.map(u=>
    u===uses[0]?{...u,input:uses[1]!.input!}:u)}),undefined)
})

test('shared direct Point parameter preserves native negative zero and rejects stale evidence',async()=>{
  const call='offset(Base, -0, h)'
  const {old,plan,text}=await pointParameter(call,s=>s.replace('10,20','-0,20'))
  const proposal=plan('point')
  assert.ok(proposal)
  assert.equal(proposal.snapshot.files[0]!.text,text.replace(call,'point(Base.x + -0, Base.y + h)'))
  const {sites,evidence}=await publication(proposal.snapshot)
  const target=evidence.geometry.find(g=>g.path.join('.')==='first.Target')
  assert.ok(target?.kind==='point'&&Object.is(target.point.x,-0))
  assert.deepEqual(verifyPointConversion(proposal,sites,evidence)?.path,['second','Target'])
  const stale={...sites,identity:{...sites.identity,revision:'2'}}
  assert.equal(verifyPointConversion(proposal,stale,evidence),undefined)
  const changed=structuredClone(old.evidence)
  Object.assign(changed.inspections.find(r=>r.role==='dx')!.value,{value:0})
  assert.equal(plan('point',changed),undefined)
  const malformed=structuredClone(evidence)
  Object.assign(malformed.outputs[0]!,{frames:null})
  assert.equal(verifyPointConversion(proposal,sites,malformed),undefined)
  Object.assign(proposal.snapshot.files[0]!,{text})
  assert.equal(verifyPointConversion(proposal,sites,evidence),undefined)
})

// Independent synthetic endpoint geometry, using the actual compiled Worker.
// Positive zero is mathematically produced by cancellation of nonzero
// opposite components; the existing absolute tolerance is not expanded.
function cancellationSnapshot(p='point(0,-10)',extra='',returned='edge,p,q',exported=false):PatternSnapshot{
  const text=[
    "import {canvas,definePart,point,segment,offset,polar} from '@nuinuicad/sdk'",
    (exported?'export ':'')+'const Drawing=definePart(()=>{',
    '  const hidden=segment(point(-40,-10),point(-10,-10))',
    '  const edge=segment(point(-20,20),point(10,20))',
    '  const p='+p,
    '  const q=point(45,20)',
    extra,'  return {'+returned+'}','})','export const view=canvas({draw:()=>Drawing({})})'
  ].join('\n')
  return {projectId:'3853',revision:'1',dependencies:[],files:[{path:entry.file,text}]}
}

test('positive zero cancellation preserves the same hidden and visible polar base roster with explicit confirmation',async()=>{
  const snapshot=cancellationSnapshot(),{authority,sites,evidence}=await publication(snapshot)
  const text=snapshot.files[0]!.text,selected=evidence.outputs.find(o=>o.path.join('.')==='p')!
  const start=text.indexOf('point(0,-10)')
  const expectNames=['hidden.start','hidden.end','edge.start','edge.end']
  const expectPaths=[undefined,undefined,['edge','start'],['edge','end']]
  for(const to of ['offset','polar'] as const){
    const search=(selection:import('../src/compiler.ts').BaseSelection)=>pointConversionBaseCandidates(sites,snapshot,entry,authority,evidence,selection,to,wasm)
    const source=search({file:entry.file,selection:{start,end:start}}),canvas=search({outputs:[selected]})
    assert.ok(source&&canvas)
    assert.deepEqual(source.candidates.map(c=>c.expression),expectNames)
    assert.deepEqual(source.candidates.map(c=>c.path),expectPaths)
    assert.deepEqual(source.candidates,canvas.candidates)
    for(const [index,candidate] of canvas.candidates.entries()){
      const plan=planBaseConversion(candidate)
      assert.ok(plan)
      assert.equal(plan.requiresConfirmation,to==='polar'&&index>=2)
      const fresh=await publication(plan.snapshot)
      const point=fresh.evidence.geometry.find(row=>row.path.join('.')==='p')
      assert.ok(point?.kind==='point')
      assert.ok(Math.abs(point.point.x)<=1e-9&&Math.abs(point.point.y+10)<=1e-9)
      if(!plan.requiresConfirmation)assert.deepEqual(point.point,{x:0,y:-10})
      if(plan.requiresConfirmation){
        assert.equal(verifyBaseConversion(plan,fresh.sites,fresh.evidence),undefined)
        assert.equal(verifyBaseConversion(plan,fresh.sites,fresh.evidence,false),undefined)
        // A rounded-looking coordinate is not the exact witnessed native
        // candidate. The actual fresh native output must be verified.
        const rounded=fresh.evidence.geometry.map(row=>row===point?{...row,point:{x:0,y:-10}}:row)
        assert.notDeepEqual(point.point,{x:0,y:-10})
        assert.equal(verifyBaseConversion(plan,fresh.sites,{...fresh.evidence,geometry:rounded},true),undefined)
      }
      assert.deepEqual(verifyBaseConversion(plan,fresh.sites,fresh.evidence,true)?.map(o=>o.path),[['p']])
      assert.equal(verifyBaseConversion(plan,sites,fresh.evidence,true),undefined)
      assert.equal(verifyBaseConversion({...plan},fresh.sites,fresh.evidence,true),undefined)
    }
    assert.equal(pointConversionBaseCandidates(sites,snapshot,entry,{...authority,revision:'stale'},evidence,{outputs:[selected]},to,wasm),undefined)
  }
})

test('positive zero cancellation does not weaken signed zero, nonzero crossing, tolerance, readers or shared ownership',async()=>{
  for(const [snapshot,offsetRequired] of [
    [cancellationSnapshot('point(-0,-10)'),false],
    [cancellationSnapshot('point(3.552713678800501e-15,-10)'),true],
    [cancellationSnapshot(undefined,'  const read=offset(p,1,2)','edge,p,q,read'),true],
    [cancellationSnapshot(undefined,'  const alias=p','edge,p,q,alias'),false],
    [cancellationSnapshot(undefined,'','edge,p,q',true),false]
  ] as const){
    const {authority,sites,evidence}=await publication(snapshot)
    const p=evidence.outputs.find(o=>o.path.join('.')==='p')!
    const search=(to:'offset'|'polar')=>pointConversionBaseCandidates(sites,snapshot,entry,authority,evidence,{outputs:[p]},to,wasm)
    if(offsetRequired)assert.ok(search('offset')?.candidates.some(c=>c.expression==='edge.start'),snapshot.files[0]!.text)
    assert.equal(search('polar')?.candidates.some(c=>c.expression==='edge.start')??false,false)
  }
  // An exact common XY displacement in multiple instances is not enough
  // to admit an approximate polar rewrite of a shared source literal.
  const multi=await shared('point(0,-10)',s=>s.replace('x:10,y:20','x:-20,y:20').replace('x:30,y:40','x:-20,y:20'))
  for(const selected of multi.old.evidence.outputs.filter(o=>o.path[1]==='B')){
    const offset=multi.search('offset',{outputs:[selected]})
    assert.ok(offset?.candidates.some(c=>c.expression==='A'))
    assert.equal(multi.search('polar',{outputs:[selected]})?.candidates.some(c=>c.expression==='A')??false,false)
  }
  const large=await absolute('  const A=pt(-20000000,30000000), P=pt(0,-10000000)','A,P')
  assert.ok(large.search('offset',large.select('P'))?.candidates.some(c=>c.expression==='A'))
  assert.equal(large.search('polar',large.select('P'))?.candidates.some(c=>c.expression==='A')??false,false)
})
