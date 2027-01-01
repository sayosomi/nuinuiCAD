import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { Worker } from 'node:worker_threads'
import { validDemand } from '../src/demand-receipt.ts'
import { PatternSession } from '../src/session.ts'
import { beginSourceEvaluation, demand, endSourceEvaluation } from '@nuinuicad/sdk/development'
import type { CanvasGeometry, DemandReceipt } from '@nuinuicad/sdk/development'
import type { WorkerReply } from '../src/contracts.ts'
import { fixture, fixtureHeader, modules } from './demand-fixture.ts'

const wasm=readFileSync(process.env.NUI_GEOMETRY_WASM!)
async function run(pattern:Awaited<ReturnType<typeof fixture>>){
  // Probe both boundaries independently of the selective receipt, including
  // eager and throwing calls. Only these fixed fixtures run in Node.
  const bundle=pattern.bundle.replace('function traceSourceCall(site, fn, args) {',
    '$& if(!partFunctions.has(fn)) calls.push({site,instance:currentFrame()?.instance??"entry",op:fn.name,native:[]});')
    .replace('const output = wasm.nui_geometry_run()', 'calls.at(-1).native.push(op); $&')
  assert.ok(bundle.includes('calls.push(')&&bundle.includes('calls.at(-1).native.push(op)'))
  const worker=new Worker(`
    const {parentPort}=require('node:worker_threads'),calls=[]
    globalThis.self={origin:'null',addEventListener(_,start){
      parentPort.once('message',data=>start({data,ports:[{
        close(){},postMessage(reply){parentPort.postMessage({...reply,calls})}
      }]}))
    }};
    ${bundle}`,{eval:true,execArgv:[]})
  const timer=setTimeout(()=>void worker.terminate(),10000)
  try{
    return await new Promise<{status:string;json:string;demand?:DemandReceipt;canvasGeometry:CanvasGeometry[];diagnostic?:string;calls:{site:string;op:string;instance:string;native:string[]}[]}>((resolve,reject)=>{
      worker.once('error',reject).once('message',resolve).once('exit',()=>reject(Error('Worker exited')))
      worker.postMessage({wasm,exportName:'view',requestId:1,publication:'test',maxResultChars:1000000})
    })
  }finally{clearTimeout(timer);await worker.terminate()}
}

type Reply=Awaited<ReturnType<typeof run>>
type File=keyof typeof modules
function checkHand(calls:Reply['calls']){
  assert.deepEqual(calls.map(c=>[c.site.split(':')[0],c.op,c.native]),[
    ['BodyFront.ts','point',['point']],['Face.ts','offset',['offset']],['BodyFront.ts','offset',['offset']],
    ['Hand.ts','offset',['offset']],['Hand.ts','segment',['segment']],
  ])
  const [base,neck,joint,hand,line]=calls
  assert.equal(base!.instance,joint!.instance)
  assert.ok(neck!.instance.startsWith(base!.instance+'/'))
  assert.equal(hand!.instance,line!.instance)
  assert.notEqual(hand!.instance,base!.instance)
}
async function compare(file:File,files=modules){
  const pattern=await fixture(file,true,files)
  assert.ok(pattern.selective&&!pattern.reusable&&!pattern.sourceSites)
  const r=await run(pattern)
  assert.equal(r.status,'success',r.diagnostic)
  assert.ok(r.demand&&validDemand(pattern.selective,r.demand,'test',r.canvasGeometry))
  assert.deepEqual(r.demand.work.map(({site,instance,native})=>({site,instance,native})),
    r.calls.map(({site,instance,native})=>({site,instance,native})))
  const eager=await run(await fixture(file,false,files))
  assert.equal(eager.status,'success',eager.diagnostic)
  for(const call of r.calls){
    const matches=eager.calls.filter(row=>row.site===call.site&&row.instance===call.instance)
    assert.deepEqual(matches,[call])
  }
  assert.equal(r.json,eager.json)
  assert.deepEqual(r.canvasGeometry,eager.canvasGeometry)
  return {...r,demand:r.demand}
}
const hand=(text:string)=>({...modules,'Hand.ts':text})
const body=(text:string)=>({...modules,'BodyFront.ts':text})

test('independent cold previews and partial → whole → partial use actual native work',async()=>{
  const first=await compare('Hand.ts')
  checkHand(first.calls)
  assert.deepEqual(JSON.parse(first.json).line.start,{x:6,y:0})
  const whole=await compare('Assembly.ts')
  assert.equal(whole.calls.length,8)
  assert.equal(whole.calls.filter(c=>c.site.startsWith('Face.ts:')).length,2)
  assert.equal(whole.demand.frames.length,4)
  assert.equal(whole.demand.branches[0]?.taken,true)
  const last=await compare('Hand.ts')
  checkHand(last.calls)
  assert.equal(first.json,last.json)
  const front=await compare('BodyFront.ts')
  assert.equal(front.calls.length,5)
  assert.equal(front.demand.branches[0]?.taken,false)
  assert.equal((await compare('Face.ts')).calls.length,3)
})

test('equal separate Part occurrences, shared prerequisites and original producer stack',async()=>{
  const files=hand(modules['Hand.ts'].replace('return Hand({','const second=Body({size,show:false})\n  return Hand({')
    .replace('again:body.alias','again:second.alias'))
  const result=await compare('Hand.ts',files)
  assert.equal(result.calls.length,8)
  const necks=result.calls.filter(c=>c.site.startsWith('Face.ts:'))
  assert.equal(necks.length,2)
  assert.equal(necks[0]!.site,necks[1]!.site)
  assert.notEqual(necks[0]!.instance,necks[1]!.instance)
})

test('local and common changes, alias siblings, short circuit and unused versus demanded invalid work',async()=>{
  const original=modules['Hand.ts']
  const local=await compare('Hand.ts',hand(original.replace('offset(a,4,0)','offset({from:a,dx:9,dy:0})')))
  assert.equal(JSON.parse(local.json).line.end.x,15)
  const common=await compare('Hand.ts',hand(original.replace('size=2-1','size=9-1')))
  assert.equal(JSON.parse(common.json).line.start.x,13)
  const poisoned=body(modules['BodyFront.ts'].replace('point(88,0)','point(0/0,0)'))
  const ok=await run(await fixture('Hand.ts',true,poisoned))
  checkHand(ok.calls)
  assert.equal(ok.status,'success')
  const bad=await run(await fixture('Hand.ts',true,{...poisoned,'Hand.ts':original.replace('body.alias.joint','body.alias.bad')}))
  assert.equal(bad.status,'error')
  assert.equal(bad.calls.at(-1)?.op,'point')
  assert.deepEqual(bad.calls.at(-1)?.native,[])
  assert.equal(bad.demand,undefined)
  const branch=original.replace('offset(a,4,0)','a.x>0 || point(0/0,0).x ? offset(a,4,0) : point(1,0)')
  const short=await run(await fixture('Hand.ts',true,hand(branch)))
  checkHand(short.calls)
  assert.deepEqual(short.demand?.branches.map(x=>x.taken),[true,true])
  const changed=await run(await fixture('Hand.ts',true,hand(branch.replace('a.x>0','a.x<0'))))
  assert.equal(changed.status,'error')
})

test('public path and endpoint aliases share the same real Segment without projecting its Part',async()=>{
  const files=body(modules['BodyFront.ts'].replace('refs:{seam,alias:seam}', 'refs:{seam,alias:seam,outline}'))
  files['Hand.ts']=modules['Hand.ts'].replace('body.seam.joint','body.outline.end').replace('body.alias.joint','body.outline.end')
  const result=await compare('Hand.ts',files)
  assert.equal(result.calls.length,6)
  assert.deepEqual(Object.keys(JSON.parse(result.json)),['line'])
  const endpoints=result.demand.inputs.filter(use=>use.input?.projection==='end')
  assert.equal(endpoints.length,2)
  assert.deepEqual(endpoints[0]!.input,endpoints[1]!.input)
})

// Synthetic topology rather than real-pattern geometry: the upper outline is
// independently required by the attachment point, even though Hand does not
// read its upper-path formal. The other seam/corner/notch must remain cold.
test('required upper path executes once while unrelated Face seam and Body corner/notch remain cold',async()=>{
  const files={...modules,
    'Face.ts':modules['Face.ts'].replace('return {drawing:{eye,neck},refs:{neck}}',
      'const otherSeam=segment(eye,neck)\n  return {drawing:{eye,neck,otherSeam},refs:{neck,otherSeam}}'),
    'BodyFront.ts':`
import {Face} from './Face.ts'
export const Body=definePart({draw:({neck,seamPath}:{neck:Point,seamPath:Path})=>{
  const outline=segment(neck,offset(neck,3,0))
  const joint=offset(outline.end,1,0)
  const corner=segment(seamPath.start,outline.end)
  const drawnNotch=segment(joint,offset(joint,0,1))
  const allowance=offset(joint,0,5)
  const seam={joint,bad:point(88,0)}
  return {drawing:{outline,allowance,corner,drawnNotch},refs:{outline,seam,alias:seam}}
}})
export const view=canvas({draw:()=>{
  const face=Face({base:point(1,0),expression:point(90,0)})
  return Body({neck:face.neck,seamPath:face.otherSeam})
}})`,
    'Hand.ts':modules['Hand.ts'].replace("import {Body} from './BodyFront.ts'", "import {Body} from './BodyFront.ts'\nimport {Face} from './Face.ts'")
      .replace('extra}:{start:Point,again:Point,extra:Point}', 'extra,upper}:{start:Point,again:Point,extra:Point,upper:Path}')
      .replace('const body=Body({size,show:false})', 'const face=Face({base:point(size,0),expression:point(90,0)})\n  const body=Body({neck:face.neck,seamPath:face.otherSeam})')
      .replace('extra:point(91,0)', 'extra:point(91,0),upper:body.outline'),
    'Assembly.ts':modules['Assembly.ts'].replace("import {Body} from './BodyFront.ts'", "import {Body} from './BodyFront.ts'\nimport {Face} from './Face.ts'")
      .replace('const body=Body({size:1,show:true})','const face=Face({base:point(1,0),expression:point(90,0)})\n  const body=Body({neck:face.neck,seamPath:face.otherSeam})')
      .replace('extra:point(91,0)','extra:point(91,0),upper:body.outline')
      .replace('drawing:{body,hand}','drawing:{face,body,hand}'),
  }
  const cold=await compare('Hand.ts',files),whole=await compare('Assembly.ts',files)
  // Independent site oracle: inspect the original common prefix + source
  // positions rather than treating counts of emitted shapes as execution.
  const headerLength=fixtureHeader.length
  const siteFor=(file:keyof typeof files,fragment:string)=>{
    const start=files[file].indexOf(fragment)
    assert.ok(start>=0,fragment)
    const id=file+':'+(headerLength+start)
    return id
  }
  const required=[siteFor('BodyFront.ts','segment(neck,offset'),siteFor('BodyFront.ts','offset(outline.end,1,0)')]
  const unrelated=[siteFor('Face.ts','segment(eye,neck)'),siteFor('BodyFront.ts','segment(seamPath.start,outline.end)'),siteFor('BodyFront.ts','segment(joint,offset')]
  for(const id of required){assert.equal(cold.calls.filter(c=>c.site===id).length,1);assert.equal(whole.calls.filter(c=>c.site===id).length,1)}
  for(const id of unrelated){assert.equal(cold.calls.filter(c=>c.site===id).length,0);assert.equal(whole.calls.filter(c=>c.site===id).length,1)}
  assert.deepEqual(Object.keys(JSON.parse(cold.json)),['line'])
  assert.equal(JSON.parse(cold.json).line.start.x,7)
})

test('module Part call cannot defer an eagerly captured later binding past initialization',async()=>{
 const declaration='const Early=definePart({draw:()=>({drawing:{p:later}})})\n'
 const ending='const later=point(1,2)\n'
 for(const [early,selection] of [['const early=Early({})','early'],['const early={one:Early({})}','early.one']]){
   const files={...modules,'Face.ts':declaration+early+'\n'+ending+'export const view=canvas({draw:()=>'+selection+'})'}
   const ordinary=await run(await fixture('Face.ts',false,files))
   assert.equal(ordinary.status,'success',ordinary.diagnostic)
   assert.deepEqual(JSON.parse(ordinary.json),{})
   await assert.rejects(fixture('Face.ts',true,files),/Unsupported selective Canvas expression/)
 }
 // Calling through the selected draw after the module initialized preserves
 // the ordinary capture and still defers the actual module geometry.
 const files={...modules,'Face.ts':declaration+ending+'export const view=canvas({draw:()=>Early({})})'}
 const result=await compare('Face.ts',files)
 assert.deepEqual(JSON.parse(result.json),{p:{x:1,y:2}})
 assert.equal(result.calls.length,1)
})

test('module const and escaped helper names keep exact original source sites',async()=>{
  const text=modules['Face.ts'].replace('export const Face',String.raw`const __nuiDem\u0061nd=2
export const Face`).replace('offset(base,2,0)','offset(/*base*/base,__nuiDemand,0,)')
  const result=await compare('Hand.ts',{...modules,'Face.ts':text})
  checkHand(result.calls)
  assert.equal(JSON.parse(result.json).line.start.x,6)
})

test('count oracle detects an irrelevant construction even when rendered geometry matches',async()=>{
  const files={...modules,'Face.ts':modules['Face.ts'].replace('offset(base,2,0)','offset(base,eye.x-6,0)')}
  const mutated=await compare('Hand.ts',files)
  assert.equal(JSON.parse(mutated.json).line.start.x,6)
  assert.equal(mutated.calls.length,6)
  assert.throws(()=>checkHand(mutated.calls),assert.AssertionError)
})

test('proof rejects unsupported author code before execution and defers imported top-level geometry',async()=>{
  for(const text of ['let x=0','const x=Date.now()','const x={get y(){return 2}}','const x={...{a:1}}',
    'const x=new Proxy({},{})','const x=y;const y=x','const x=point(0,0);x.x=1','throw Error()']){
    await assert.rejects(fixture('Hand.ts',true,hand(modules['Hand.ts']+'\n'+text)),/Unsupported selective|Cyclic selective/)
  }
  const cycle=modules['Face.ts']+`\nimport {Hand} from './Hand.ts'`
  await assert.rejects(fixture('Hand.ts',true,{...modules,'Face.ts':cycle}),/Cyclic selective/)
  const imported=modules['Face.ts']+'\nexport const unused=point(1/0,0)'
  const result=await run(await fixture('Hand.ts',true,{...modules,'Face.ts':imported}))
  assert.equal(result.status,'success',result.diagnostic)
  checkHand(result.calls)
})

test('failed native dispatch and attempted SDK validation are counted independently',async()=>{
  const text=modules['Hand.ts'].replace('offset(a,4,0)','offset(point(1e308,0),1e308,0)')
  const result=await run(await fixture('Hand.ts',true,hand(text)))
  assert.equal(result.status,'error')
  assert.equal(result.calls.at(-1)?.op,'offset')
  assert.deepEqual(result.calls.at(-1)?.native,['offset'])
  assert.equal(result.demand,undefined)
})

test('cells fail closed on re-entry, failed forcing and a different source transaction',()=>{
  beginSourceEvaluation(true)
  demand.begin()
  const ready=demand.memo('ready',()=>1)
  try{
    const cycle=demand.memo('cycle',():unknown=>cycle.read())
    assert.throws(()=>cycle.read(),/Cyclic/)
    assert.throws(()=>cycle.read(),/failed/)
    assert.equal(ready.read(),1)
    const repeated=demand.memo('x'.repeat(8192),()=>1)
    assert.throws(()=>{for(let i=0;i<300;i++)repeated.read()},/evidence exceeds limit/)
  }finally{demand.end();endSourceEvaluation()}
  beginSourceEvaluation(true)
  demand.begin()
  try{assert.throws(()=>ready.read(),/Stale/)}
  finally{demand.end();endSourceEvaluation()}
})

test('no generic transport can replay selective work, including after cancellation or authority change',async()=>{
  const pattern=await fixture('Hand.ts'),reply=await run(pattern)
  assert.ok(reply.demand&&pattern.selective)
  const receipt=reply.demand
  assert.equal(validDemand(pattern.selective,{...receipt,work:receipt.work.slice(0,-1)},'test',reply.canvasGeometry),false)
  assert.equal(validDemand(pattern.selective,{...receipt,work:receipt.work.slice(1)},'test',reply.canvasGeometry),false)
  assert.equal(validDemand(pattern.selective,{...receipt,inputs:receipt.inputs.slice(1)},'test',reply.canvasGeometry),false)
  assert.equal(validDemand(pattern.selective,receipt,'other',reply.canvasGeometry),false)
  let trusted=true
  let resolve!:(reply:WorkerReply)=>void
  const pending=new Promise<WorkerReply>(done=>{resolve=done})
  const session=new PatternSession(()=>({...pattern,trusted}),()=>({run:()=>pending,dispose(){}}),2000)
  const first=session.run(pattern,wasm,{})
  session.stop()
  const second=session.run(pattern,wasm,{})
  trusted=false
  resolve({status:'success',value:JSON.parse(reply.json),canvasGeometry:reply.canvasGeometry,demand:receipt})
  assert.equal((await first).status,'cancelled')
  assert.equal((await second).status,'cancelled')
  trusted=true
  assert.deepEqual(await session.run(pattern,wasm,{}),{status:'error',diagnostic:'Invalid selective Canvas receipt'})
  assert.equal(session.sourceOccurrence(['line']),undefined)
})
