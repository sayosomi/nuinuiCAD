import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { Worker } from 'node:worker_threads'
import { validDemand } from '../src/demand-receipt.ts'
import { PatternSession } from '../src/session.ts'
import { beginSourceEvaluation, demand, endSourceEvaluation } from '@nuinuicad/sdk/development'
import type { CanvasGeometry, DemandReceipt } from '@nuinuicad/sdk/development'
import type { WorkerReply } from '../src/contracts.ts'
import { fixture, fixtureHeader, modules, stationModules } from './demand-fixture.ts'

const wasm=readFileSync(process.env.NUI_GEOMETRY_WASM!)
async function run(pattern:Awaited<ReturnType<typeof fixture>>){
  // Probe both boundaries independently of the selective receipt, including
  // eager and throwing calls. Only these fixed fixtures run in Node.
  const bundle=pattern.bundle.replace('function traceSourceCall(site, fn, args) {',
    `$& if(partFunctions.has(fn)) return probedCall(site,fn,args);
      const previous=activeCall;
      activeCall={site,instance:currentFrame()?.instance??"entry",op:fn.name,native:[]};
      calls.push(activeCall);
      try{return probedCall(site,fn,args)}finally{activeCall=previous}
    }
    function probedCall(site, fn, args) {`)
    .replace('const output = wasm.nui_geometry_run()', '(activeCall?.native??outside).push(op); $&')
  assert.ok(bundle.includes('calls.push(')&&bundle.includes('(activeCall?.native??outside).push(op)'))
  const worker=new Worker(`
    const {parentPort}=require('node:worker_threads'),calls=[],outside=[];let activeCall;
    globalThis.self={origin:'null',addEventListener(_,start){
      parentPort.once('message',data=>start({data,ports:[{
        close(){},postMessage(reply){parentPort.postMessage({...reply,calls,outside})}
      }]}))
    }};
    ${bundle}`,{eval:true,execArgv:[]})
  const timer=setTimeout(()=>void worker.terminate(),10000)
  try{
    return await new Promise<{outside:string[];status:string;json:string;demand?:DemandReceipt;canvasGeometry:CanvasGeometry[];diagnostic?:string;calls:{site:string;op:string;instance:string;native:string[]}[]}>((resolve,reject)=>{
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
  assert.deepEqual(r.outside,[])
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
  return {...r,demand:r.demand,plan:pattern.selective,eagerCalls:eager.calls}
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
  const files=stationModules
  const cold=await compare('Hand.ts',files),whole=await compare('Assembly.ts',files)
  const expected=['point','offset','offset','between','bezier','pathDistance','onLine','offset','segment']
  assert.equal(cold.eagerCalls.length,18)
  assert.equal(cold.eagerCalls.flatMap(c=>c.native).length,18)
  assert.deepEqual(cold.calls.map(c=>c.native),expected.map(op=>[op]))
  const anchor=cold.demand.work.find(row=>row.native[0]==='onLine')!
  assert.equal(cold.demand.inputs.filter(use=>use.input?.site===anchor.site).length,2)
  const twice={...files,'Hand.ts':files['Hand.ts'].replace('return Hand({','const second=Body({neck:face.neck,seamPath:face.otherSeam})\n  return Hand({')
    .replace('again:body.alias','again:second.alias')}
  const pair=await compare('Hand.ts',twice)
  assert.equal(pair.calls.length,14)
  for(const op of ['bezier','pathDistance','onLine']){
    const rows=pair.calls.filter(c=>c.op===op)
    assert.equal(rows.length,2)
    assert.notEqual(rows[0]!.instance,rows[1]!.instance)
  }
  // Independent site oracle: inspect the original common prefix + source
  // positions rather than treating counts of emitted shapes as execution.
  const headerLength=fixtureHeader.length
  const siteFor=(file:keyof typeof files,fragment:string)=>{
    const start=files[file].indexOf(fragment)
    assert.ok(start>=0,fragment)
    const id=file+':'+(headerLength+start)
    return id
  }
  const required=[siteFor('BodyFront.ts','bezier(neck,end'),siteFor('BodyFront.ts','onLine(outline,')]
  const unrelated=[siteFor('Face.ts','segment(eye,neck)'),siteFor('BodyFront.ts','segment(seamPath.start,outline.end)'),siteFor('BodyFront.ts','segment(joint,offset')]
  for(const id of required){assert.equal(cold.calls.filter(c=>c.site===id).length,1);assert.equal(whole.calls.filter(c=>c.site===id).length,1)}
  for(const id of unrelated){assert.equal(cold.calls.filter(c=>c.site===id).length,0);assert.equal(whole.calls.filter(c=>c.site===id).length,1)}
  assert.deepEqual(Object.keys(JSON.parse(cold.json)),['line'])
  assert.ok(Math.abs(JSON.parse(cold.json).line.start.x-7)<1e-9)
  const bezier=cold.demand.work.find(row=>row.native[0]==='bezier')!
  const operands=cold.demand.inputs.filter(use=>use.target.site===bezier.site)
  assert.deepEqual(operands.map(use=>use.role),['intermediates[0].point','start','end'])
  assert.equal(validDemand(cold.plan,{...cold.demand,inputs:cold.demand.inputs.filter(use=>use!==operands[0])},'test',cold.canvasGeometry),false)
  const station=cold.demand.inputs.find(use=>use.target.site===anchor.site)!
  assert.deepEqual(station.input,bezier.origin)
  const wrongPath=cold.demand.inputs.map(use=>use===station?{...use,input:{...station.input!,projection:'end' as const}}:use)
  assert.equal(validDemand(cold.plan,{...cold.demand,inputs:wrongPath},'test',cold.canvasGeometry),false)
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
  for(const text of ['const x=[...[]]','const x=[,]', 'const x=['+'1,'.repeat(257)+']','let x=0','const x=Date.now()','const x={get y(){return 2}}','const x={...{a:1}}',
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

test('ordinary geometry and scalar calls retain exact operands and native identities',async()=>{
  const files=hand(`
import {polarLine,through,arc,polyline,join,reverse,tangentOffset,intersection,distance,angle,lineDistance,lineAngle,pathDistance,tangentAngle} from '@nuinuicad/sdk'
const Hand=definePart({draw:()=>{
  const a=point(0,0)
  const b=point(10,0)
  const c=point(10,10)
  const d=point(0,10)
  const side=polarLine(a,0,10)
  const tail=polyline([b,c,d])
  const border=join([side,tail])
  const back=reverse(border)
  const circle=through(a,b,c,0,90)
  const round=arc(circle.center,3,0,90)
  const cross=intersection(segment(a,c),segment(b,d))
  const along=tangentOffset(side,side.start,3)
  const width=distance(a,b)
  const height=distance(b,c)
  const turn=angle(a,c)+lineAngle(side,'end',tail,'start')+tangentAngle(side,b)
  const size=lineDistance(c,side)+pathDistance(back,back.start,back.end)
  const mark=offset(cross,width+height+size,turn)
  return {drawing:{back,round,circle,cross,along,mark}}
}})
export const view=canvas({draw:()=>Hand({})})`)
  const result=await compare('Hand.ts',files)
  const expected=['point','polarLine','point','point','point','polyline','join','reverse','through','arc',
    'segment','segment','intersection','tangentOffset','distance','distance','lineDistance','pathDistance','angle','lineAngle','tangentAngle','offset']
  assert.deepEqual(result.calls.map(c=>[c.op,c.native]),expected.map(op=>[op,[op]]))
  const {work,inputs}=result.demand
  const scalars=work.filter(row=>row.origin.projection==='scalar')
  assert.deepEqual(scalars.map(row=>row.native[0]),expected.slice(14,21))
  assert.notEqual(scalars[0]!.site,scalars[1]!.site)
  const reject=(change:Partial<DemandReceipt>)=>assert.equal(validDemand(result.plan,{...result.demand,...change},'test',result.canvasGeometry),false)
  for(const row of work){
    reject({work:work.map(item=>item===row?{...item,native:['nativePathInit',...item.native]}:item)})
    if(row.inputCount)reject({inputs:inputs.filter(use=>use.target.site!==row.site)})
  }
  for(const use of inputs){
    reject({inputs:inputs.map(item=>item===use?{...item,role:item.role+'0'}:item)})
    if(use.pathKinds)reject({inputs:inputs.map(item=>item===use?{...item,pathKinds:{input:'segment',result:'segment'}}:item)})
  }
  reject({work:work.map(row=>row===scalars[0]?{...row,origin:scalars[1]!.origin}:row)})
  const invalid=hand(files['Hand.ts'].replace('const mark=', 'const invalid=pathDistance(side,a,c)\n  const mark='))
  const unused=await run(await fixture('Hand.ts',true,invalid))
  assert.equal(unused.status,'success')
  assert.equal(unused.json,result.json)
  assert.deepEqual(unused.calls.map(c=>c.op),expected)
  const failed=await run(await fixture('Hand.ts',true,hand(invalid['Hand.ts'].replace('size,turn','size,invalid'))))
  assert.equal(failed.status,'error')
  assert.deepEqual(failed.calls.at(-1)?.native,['pathDistance'])
  assert.equal(failed.demand,undefined)
})

test('retained path issuance, verification and disposal stay outside ordinary selective proof',async()=>{
  const files=hand(`
import {offsetLine,extract} from '@nuinuicad/sdk'
const Hand=definePart({draw:()=>{
  const base=segment(point(0,0),point(10,0))
  const seam=offsetLine([base],1)
  const section=extract(seam,'start','end')
  return {drawing:{section}}
}})
export const view=canvas({draw:()=>Hand({})})`)
  const eager=await run(await fixture('Hand.ts',false,files))
  assert.equal(eager.status,'success',eager.diagnostic)
  assert.deepEqual(eager.calls.slice(-2).map(c=>c.native),[['nativePathInit','offsetLine'],['extract','nativePathVerifyOffsetJoined']])
  assert.deepEqual(eager.outside,['nativePathDispose'])
  await assert.rejects(fixture('Hand.ts',true,files),/Unsupported selective/)
})
