import {inspectSourceEvaluation} from '../src/source-inspection.ts'
import {observedSourceOutputs} from '../src/demand-source-observation.ts'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {demandPathSha256} from '@nuinuicad/sdk/development'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { Worker } from 'node:worker_threads'
import { validDemand } from '../src/demand-receipt.ts'
import { PatternSession } from '../src/session.ts'
import { beginSourceEvaluation, demand, endSourceEvaluation, encodeDemandReceipt, decodeDemandReceipt, DEMAND_WIRE_BYTES, DEMAND_WIRE_MAX_UNIQUE_NODES } from '@nuinuicad/sdk/development'
import type { CanvasGeometry, DemandReceipt } from '@nuinuicad/sdk/development'
import type { WorkerReply } from '../src/contracts.ts'
import { inspectPatternIdentity,preparePattern } from '../src/compiler.ts'
import { multifileNames,multifileSnapshot,allowanceModules, fixture, fixtureHeader, modules, stationModules, scaleDemandModules, scaleIndependentDemandModules } from './demand-fixture.ts'

const wasm=readFileSync(process.env.NUI_GEOMETRY_WASM!)
async function run(pattern:Awaited<ReturnType<typeof fixture>>,stationProbe=false,pathDataProbe=false){
  // Probe both boundaries independently of the selective receipt, including
  // eager and throwing calls. Only these fixed fixtures run in Node.
  let bundle=pattern.bundle.replace('function traceSourceCall(site, fn, args) {',
    `$& if(partFunctions.has(fn)) return probedCall(site,fn,args);
      const previous=activeCall;
      activeCall={site,instance:currentFrame()?.instance??"entry",op:fn.name,native:[]};
      calls.push(activeCall);
      try{return probedCall(site,fn,args)}finally{activeCall=previous}
    }
    function probedCall(site, fn, args) {`)
    .replace('const output = wasm.nui_geometry_run()', '(activeCall?.native??outside).push(op); $&')
  assert.ok(bundle.includes('calls.push(')&&bundle.includes('(activeCall?.native??outside).push(op)'))
  if(stationProbe){
    bundle=bundle.replace('function stationPath(path) {','$& stationCalls++;').replace('const geometry = geometryEvidence(path, [], true);','$& if(geometry) stationElements += "segments" in geometry ? geometry.segments.length : 1;')
    assert.ok(bundle.includes('stationCalls++')&&bundle.includes('stationElements +='),'probe the actual station materialization boundary')
  }
  if(pathDataProbe){
    bundle=bundle.replace('function demandPathDataDigest(receipt, geometry) {',`$& digestCalls++;const begin=performance.now();try{return probedPathData(receipt,geometry)}finally{digestMs+=performance.now()-begin}}
function probedPathData(receipt, geometry) {`)
      .replace('function demandPathSha256(bytes) {','$& digestBytes+=bytes.byteLength;')
    assert.ok(bundle.includes('digestCalls++')&&bundle.includes('digestBytes+='))
  }
  const worker=new Worker(`
    const {parentPort}=require('node:worker_threads'),calls=[],outside=[];let activeCall,stationCalls=0,stationElements=0,digestCalls=0,digestBytes=0,digestMs=0;
    globalThis.self={origin:'null',addEventListener(_,start){
      parentPort.once('message',data=>start({data,ports:[{
        close(){},postMessage(reply){parentPort.postMessage({...reply,calls,outside,stationCalls,stationElements,digestCalls,digestBytes,digestMs})}
      }]}))
    }};
    ${bundle}`,{eval:true,execArgv:[]})
  const timer=setTimeout(()=>void worker.terminate(),10000)
  try{
    return await new Promise<{outside:string[];status:string;json:string;demand?:DemandReceipt;wireBytes?:number;stationCalls:number;stationElements:number;digestCalls:number;digestBytes:number;digestMs:number;canvasGeometry:CanvasGeometry[];diagnostic?:string;calls:{site:string;op:string;instance:string;native:string[]}[]}>((resolve,reject)=>{
      worker.once('error',reject).once('message',message=>{
        const {demandWire,...reply}=message
        try{resolve(demandWire===undefined?reply:{...reply,demand:decodeDemandReceipt(demandWire),wireBytes:Buffer.byteLength(demandWire)})}catch(error){reject(error)}
      }).once('exit',()=>reject(Error('Worker exited')))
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
// Unused eager pair calls allocate object numbers. Renumber only those
// transaction-local IDs by first display, preserving every alias and owner.
function displayedPairs(rows:CanvasGeometry[]){
  const ids=new Map<number,number>()
  return rows.map(row=>{
    if(!('pairOccurrence' in row))return row
    assert.equal(typeof row.pairOccurrence,'string')
    const [id,...owner]=JSON.parse(row.pairOccurrence as string)
    assert.ok(Number.isSafeInteger(id)&&id>=0)
    if(!ids.has(id))ids.set(id,ids.size)
    return {...row,pairOccurrence:[ids.get(id),...owner]}
  })
}

async function compare(file:File,files=modules,comparison?:'renumberPairs'|'generatedCenters'){
  const pattern=await fixture(file,true,files)
  assert.ok(pattern.selective&&!pattern.reusable&&!pattern.sourceSites)
  const r=await run(pattern)
  assert.equal(r.status,'success',r.diagnostic)
  assert.deepEqual(r.outside,r.calls.some(c=>c.native.includes('nativePathInit'))?['nativePathDispose']:[])
  assert.equal(r.demand?.counts.dispatches,r.calls.flatMap(c=>c.native).length)
  assert.equal(r.demand?.counts.disposals,r.outside.length)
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
  if(comparison==='generatedCenters'){
    // Ordinary Canvas allocates no IDs for these generated centers.
    // Remove only those slots, preserving every other ID and owner.
    const extra=r.demand.work.flatMap(w=>w.members??[]).filter(m=>m.projection==='center').map(m=>m.splitId!)
    const rows=r.canvasGeometry.map(item=>{
      if(!('pairOccurrence' in item))return item
      const {pairOccurrence,...geometry}=item
      assert.equal(typeof pairOccurrence,'string')
      const [id,...owner]=JSON.parse(pairOccurrence as string)
      if(extra.includes(id)){
        assert.equal(owner[3],'center')
        return geometry
      }
      return {...geometry,pairOccurrence:JSON.stringify([id-extra.filter(slot=>slot<id).length,...owner])}
    })
    assert.deepEqual(rows,eager.canvasGeometry)
  }else if(comparison==='renumberPairs')assert.deepEqual(displayedPairs(r.canvasGeometry),displayedPairs(eager.canvasGeometry))
  else assert.deepEqual(r.canvasGeometry,eager.canvasGeometry)
  return {...r,demand:r.demand,plan:pattern.selective,eagerCalls:eager.calls}
}
test('resolved public binding observations do not force unused drawing, refs or arguments',async()=>{
  const pattern=await fixture('Hand.ts')
  const baseline=await run(pattern),prepared=await fixture('Hand.ts',true,modules,true),observed=await run(prepared)
  assert.equal(baseline.status,'success',baseline.diagnostic)
  assert.equal(observed.status,'success',observed.diagnostic)
  assert.deepEqual(observed.calls,baseline.calls)
  checkHand(observed.calls)
  assert.deepEqual(observed.canvasGeometry,baseline.canvasGeometry)
  assert.ok(observed.demand?.sourceObservation&&prepared.selective)
  const {sourceObservation,partRanges,...baseReceipt}=observed.demand
  assert.ok(partRanges)
  assert.equal(partRanges.parts.length,1,'only the selected root Part is emitted; imported hidden dependencies remain unprojected')
  assert.deepEqual(baseReceipt,baseline.demand)
  assert.ok(validDemand(prepared.selective,observed.demand,'test',observed.canvasGeometry,JSON.parse(observed.json)))
  const rows=sourceObservation.bindings.map(row=>row.binding)
  const bodyMembers=rows.filter(row=>row.members.length&&row.binding.startsWith('Hand.ts:')).map(row=>row.members.join('.'))
  assert.ok(bodyMembers.includes('seam.joint'),JSON.stringify(rows))
  assert.ok(bodyMembers.includes('alias.joint'),JSON.stringify(rows))
  assert.ok(!rows.some(row=>row.members.includes('bad')||row.members.includes('eye')||row.members.includes('allowance')))
  const aliases=sourceObservation.bindings.filter(({binding})=>binding.binding.startsWith('Hand.ts:')&&['seam.joint','alias.joint'].includes(binding.members.join('.')))
  assert.equal(aliases.length,2)
  assert.deepEqual(aliases[0]!.origin,aliases[1]!.origin)
  assert.ok(observed.demand!.inputs.some(use=>JSON.stringify(use.input)===JSON.stringify(aliases[0]!.origin)), 'public observation must name an actually consumed geometry origin')
  const receipt=observed.demand,plan=prepared.selective
  const argument=sourceObservation.inspections.find(row=>row.role==='from'&&row.value.kind==='point')!
  const invalid=sourceObservation.inspections.map(row=>row===argument?{...row,value:{kind:'point' as const,point:{x:999,y:999}}}:row)
  assert.equal(validDemand(plan,{...receipt,sourceObservation:{...sourceObservation,inspections:invalid}},'test',observed.canvasGeometry,JSON.parse(observed.json)),false)
  assert.equal(validDemand(plan,{...receipt,sourceObservation:{...sourceObservation,inspections:sourceObservation.inspections.slice(1)}},'test',observed.canvasGeometry,JSON.parse(observed.json)),false)
  const numeric=sourceObservation.inspections.find(row=>row.role==='dx'&&row.value.kind==='number')!
  const forgedNumeric=sourceObservation.inspections.map(row=>row===numeric?{...row,value:{kind:'number' as const,value:999}}:row)
  assert.equal(validDemand(plan,{...receipt,sourceObservation:{...sourceObservation,inspections:forgedNumeric}},'test',observed.canvasGeometry,JSON.parse(observed.json)),false)
  assert.ok(sourceObservation.bindingInspections.length)
  assert.equal(validDemand(plan,{...receipt,sourceObservation:{...sourceObservation,bindingInspections:[]}},'test',observed.canvasGeometry,JSON.parse(observed.json)),false)
  const scalar=sourceObservation.bindingInspections.find(row=>row.value.kind==='number')!
  assert.ok(scalar)
  assert.equal(validDemand(plan,{...receipt,sourceObservation:{...sourceObservation,bindingInspections:sourceObservation.bindingInspections.map(row=>row===scalar?{...row,geometry:aliases[0]!.origin}:row)}},'test',observed.canvasGeometry,JSON.parse(observed.json)),false)
})

test('static write census excludes a second potential Part execution even if demand leaves it unread',async()=>{
  const baseline=await fixture('Hand.ts',true,undefined,true)
  const text=modules['Hand.ts'].replace('return Hand({start:body.seam.joint,again:body.alias.joint,extra:point(91,0)})','const unread=Hand({start:body.seam.joint,again:body.alias.joint,extra:point(92,0)})\n  return Hand({start:body.seam.joint,again:body.alias.joint,extra:point(91,0)})')
  const alternative=await fixture('Hand.ts',true,{...modules,'Hand.ts':text},true)
  const first=await run(baseline),second=await run(alternative)
  assert.equal(first.status,'success',first.diagnostic)
  assert.equal(second.status,'success',second.diagnostic)
  checkHand(first.calls);checkHand(second.calls)
  assert.deepEqual(first.canvasGeometry,second.canvasGeometry)
  assert.ok(baseline.selective&&first.demand&&alternative.selective&&second.demand)
  assert.ok(validDemand(baseline.selective,first.demand,'test',first.canvasGeometry,JSON.parse(first.json)))
  assert.ok(validDemand(alternative.selective,second.demand,'test',second.canvasGeometry,JSON.parse(second.json)))
  const site=first.calls.at(-1)!.site
  assert.equal(site,second.calls.at(-1)!.site)
  assert.ok(baseline.selective.sourceUniquePaths?.some(row=>row.site===site))
  assert.ok(!alternative.selective.sourceUniquePaths?.some(row=>row.site===site))
})

test('compact demanded proof fits the 1024-call scale without changing geometry or native work',async()=>{

  for(const count of [64,128,192,256]){
    const files=scaleDemandModules(count),pattern=await fixture('Hand.ts',true,files,true)
    const baseline=await run(await fixture('Hand.ts',true,files)),observed=await run(pattern)
    assert.equal(baseline.status,'success',baseline.diagnostic);assert.equal(observed.status,'success',observed.diagnostic)
    assert.deepEqual(observed.calls,baseline.calls);assert.equal(observed.calls.length,count*4)
    assert.deepEqual(observed.canvasGeometry,baseline.canvasGeometry);assert.equal(observed.canvasGeometry.length,count*6)
    assert.ok(pattern.selective&&observed.demand?.sourceObservation&&observed.wireBytes)
    assert.ok(observed.wireBytes<=DEMAND_WIRE_BYTES)
    console.log('Compact demanded proof evidence:',JSON.stringify({parts:count,nativeCalls:observed.calls.length,renderRows:observed.canvasGeometry.length,baseWireBytes:baseline.wireBytes,observedWireBytes:observed.wireBytes,observedExpandedChars:JSON.stringify(observed.demand).length}))
    assert.ok(validDemand(pattern.selective,observed.demand,'test',observed.canvasGeometry,JSON.parse(observed.json)))
    if(count===256){assert.ok(JSON.stringify(observed.demand).length>DEMAND_WIRE_BYTES);assert.ok(JSON.stringify(baseline.demand).length>DEMAND_WIRE_BYTES)}
  }
})

test('independent Hand leaves 1024 unrelated Body native constructions cold with current Source proof',async()=>{
  const files=scaleIndependentDemandModules(256),pattern=await fixture('Hand.ts',true,files,true)
  const selected=await run(pattern),eager=await run(await fixture('Hand.ts',false,files))
  assert.equal(selected.status,'success',selected.diagnostic);assert.equal(eager.status,'success',eager.diagnostic)
  assert.equal(selected.calls.length,3);assert.equal(eager.calls.length,1027)
  assert.deepEqual(selected.canvasGeometry,eager.canvasGeometry)
  assert.equal(selected.canvasGeometry.length,3)
  assert.ok(pattern.selective&&selected.demand?.sourceObservation&&validDemand(pattern.selective,selected.demand,'test',selected.canvasGeometry,JSON.parse(selected.json)))
})

test('bounded observation preserves signed-zero operands and requires exact compiler proof for direct aliases',async()=>{
  const text=`const Drawing=definePart({draw:()=>{const a=point(-0,0);const b=offset(a,-0,2);return {drawing:{a,b,line:segment(a,b)}}}})\nexport const view=canvas({draw:()=>Drawing({})})`
  const files={'Hand.ts':text},plan=await fixture('Hand.ts',true,files,true),result=await run(plan)
  assert.equal(result.status,'success',result.diagnostic)
  assert.ok(plan.selective&&result.demand?.sourceObservation)
  assert.ok(result.demand.sourceObservation.inspections.some(row=>row.value.kind==='number'&&Object.is(row.value.value,-0)))
  assert.ok(validDemand(plan.selective,result.demand,'test',result.canvasGeometry),JSON.stringify({inspections:result.demand.sourceObservation.inspections,geometry:result.canvasGeometry},(_key,value)=>Object.is(value,-0)?'NEGZERO':value))
  const alias={'Hand.ts':text.replace('return {drawing:{a,b,line:segment(a,b)}}','const another=a;return {drawing:{a,b,another,line:segment(a,b)}}')}
  const unproved=await fixture('Hand.ts',true,alias,true),reply=await run(unproved)
  assert.equal(reply.status,'success',reply.diagnostic)
  assert.ok(unproved.selective&&reply.demand)
  assert.ok(unproved.selective.sourceAliases?.some(alias=>alias.projection==='result'))
  assert.equal(validDemand(unproved.selective,reply.demand,'test',reply.canvasGeometry),true)
  assert.equal(validDemand({...unproved.selective,sourceAliases:[]},reply.demand,'test',reply.canvasGeometry),false)
})

test('rendered direct line retains exact binding and endpoint projections in the private packet',async()=>{
  const text=modules['Hand.ts'].replace('return {drawing:{line:segment(again,end)}}','const line=segment(again,end)\n  return {drawing:{line}}')
  const files={...modules,'Hand.ts':text},prepared=await fixture('Hand.ts',true,files,true),baseline=await run(await fixture('Hand.ts',true,files)),observed=await run(prepared)
  assert.equal(observed.status,'success',observed.diagnostic)
  assert.deepEqual(observed.calls,baseline.calls)
  assert.ok(observed.demand?.sourceObservation&&prepared.selective)
  assert.ok(validDemand(prepared.selective,observed.demand,'test',observed.canvasGeometry,JSON.parse(observed.json)))
  const output=observedSourceOutputs(observed.demand)!
  for(const [path,member] of [[['line'],[]],[['line','start'],['start']],[['line','end'],['end']]] as const){
    const row=output.find(row=>JSON.stringify(row.path)===JSON.stringify(path))
    assert.ok(row?.bindings?.some(binding=>JSON.stringify(binding.members)===JSON.stringify(member)))
  }
  assert.equal(validDemand(prepared.selective,{...observed.demand,sourceObservation:{...observed.demand.sourceObservation,bindings:observed.demand.sourceObservation.bindings.slice(1)}},'test',observed.canvasGeometry,JSON.parse(observed.json)),false)
})

test('same-coordinate public references remain separate observed origins and unread aliases stay cold',async()=>{
  const text=modules['Hand.ts'].replace('const body=Body({size,show:false})','const body=Body({size,show:false})\n  const second=Body({size,show:false})')
    .replace('again:body.alias.joint','again:second.alias.joint')
  const pattern=await fixture('Hand.ts',true,{...modules,'Hand.ts':text})
  const baseline=await run(pattern),prepared=await fixture('Hand.ts',true,{...modules,'Hand.ts':text},true),observed=await run(prepared)
  assert.equal(baseline.status,'success',baseline.diagnostic)
  assert.equal(observed.status,'success',observed.diagnostic)
  assert.deepEqual(observed.calls,baseline.calls)
  assert.ok(observed.demand?.sourceObservation&&prepared.selective)
  const {sourceObservation,partRanges,...baseReceipt}=observed.demand
  assert.ok(partRanges)
  assert.equal(partRanges.parts.length,1,'only the selected root Part is emitted; imported hidden dependencies remain unprojected')
  assert.deepEqual(baseReceipt,baseline.demand)
  assert.ok(validDemand(prepared.selective,observed.demand,'test',observed.canvasGeometry,JSON.parse(observed.json)))
  assert.deepEqual(observed.canvasGeometry,baseline.canvasGeometry)
  const publicRows=sourceObservation.bindings.filter(({binding})=>binding.binding.startsWith('Hand.ts:')&&binding.members.length)
  assert.equal(publicRows.length,2,JSON.stringify(publicRows))
  const seam=publicRows.find(({binding})=>binding.members.join('.')==='seam.joint')!,alias=publicRows.find(({binding})=>binding.members.join('.')==='alias.joint')!
  assert.ok(seam&&alias)
  assert.equal(seam.origin.site,alias.origin.site)
  assert.notEqual(seam.origin.instance,alias.origin.instance)
  assert.notEqual(seam.binding.binding,alias.binding.binding)
  for(const {origin} of [seam,alias])assert.ok(observed.demand!.inputs.some(use=>JSON.stringify(use.input)===JSON.stringify(origin)))
  const receipt=observed.demand,plan=prepared.selective
  const refuse=(bindings:typeof sourceObservation.bindings)=>assert.equal(validDemand(plan,{...receipt,sourceObservation:{...sourceObservation,bindings}},'test',observed.canvasGeometry,JSON.parse(observed.json)),false)
  // Same-coordinate sibling origin, static public but not read alias,
  // unused ref and private drawing name, and duplicate execution row.
  const replace=(binding:typeof seam)=>sourceObservation.bindings.map(row=>row===seam?binding:row)
  refuse(replace({...seam,origin:alias.origin}))
  refuse(replace({...seam,binding:{...seam.binding,members:['alias','joint']}}))
  refuse(replace({...seam,binding:{...seam.binding,members:['seam','bad']}}))
  refuse(replace({...seam,binding:{...seam.binding,members:['outline']}}))
  refuse(replace({...seam,binding:{...seam.binding,binding:'unknown'}}))
  refuse([...sourceObservation.bindings,seam])
  refuse(sourceObservation.bindings.filter(row=>row!==seam))
  const bindingSite=plan.sourceObservationSites!.bindings!.find(site=>site.id===seam.binding.binding)!
  const bindingSlot=bindingSite.file+':'+bindingSite.initializer.start+'-'+bindingSite.initializer.end
  const read=receipt.reads.find(row=>row.slot===bindingSlot&&row.instance===seam.binding.instance)!
  assert.ok(read)
  const fabricated={...receipt,reads:[...receipt.reads,{...read,cell:Math.max(...receipt.reads.map(row=>row.cell))+1}],sourceObservation:{...sourceObservation,bindings:replace({...seam,binding:{...seam.binding,totalCount:2}})}}
  assert.equal(validDemand(plan,fabricated,'test',observed.canvasGeometry,JSON.parse(observed.json)),false)
  assert.equal(validDemand(plan,{...baseReceipt,partRanges},'test',observed.canvasGeometry,JSON.parse(observed.json)),false)
  assert.equal(validDemand(pattern.selective!,{...baseReceipt,sourceObservation},'test',observed.canvasGeometry,JSON.parse(observed.json)),false)
  assert.equal(validDemand(plan,{...receipt,outputs:receipt.outputs.slice(1)},'test',observed.canvasGeometry,JSON.parse(observed.json)),false)
})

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

test('literal numeric metadata preserves real selective work and geometry without clamping',async()=>{
  const baseline=await compare('Hand.ts')
  const wrapped=hand("import {numeric as n} from '@nuinuicad/sdk'\n"+modules['Hand.ts']
    .replace('size=2-1','size=n(1,{step:0.5,min:2,max:3})')
    .replace('offset(a,4,0)','offset(a,n(4,{max:2}),0)'))
  const result=await compare('Hand.ts',wrapped)
  checkHand(result.calls)
  assert.equal(result.json,baseline.json)
  assert.deepEqual(result.calls.map(row=>[row.op,row.native]),baseline.calls.map(row=>[row.op,row.native]))
  assert.equal(result.demand.counts.dispatches,baseline.demand.counts.dispatches)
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
   // The actual earlier binding remains undefined: strict selected drawing
   // now diagnoses that member rather than silently serializing an empty Part.
   assert.equal(ordinary.status,'error')
   assert.equal(ordinary.diagnostic,'Non-drawable selected member: '+JSON.stringify(['p']))
   assert.equal(ordinary.demand,undefined)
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

test('private compact receipt decoder rejects noncanonical, malformed, cyclic and expanding graphs',async()=>{
  const reply=await run(await fixture('Hand.ts',true,undefined,true))
  assert.equal(reply.status,'success',reply.diagnostic)
  const receipt=reply.demand!
  const wire=encodeDemandReceipt(receipt),decoded=decodeDemandReceipt(wire)
  assert.deepEqual(decoded,receipt)
  assert.equal(encodeDemandReceipt(decoded),wire)
  assert.ok(Object.isFrozen(decoded)&&Object.isFrozen(decoded.outputs)&&Object.isFrozen(decoded.outputs[0]!.frames))
  assert.throws(()=>{(decoded.outputs as unknown[]).push({})},TypeError)
  const raw=JSON.parse(wire)
  const reject=(value:unknown)=>assert.throws(()=>decodeDemandReceipt(JSON.stringify(value)),/Invalid selective wire evidence/)
  reject({...raw,version:2});reject({...raw,root:0});reject({...raw,extra:true})
  reject({...raw,nodes:[...raw.nodes,['s','unused']],root:raw.nodes.length})
  reject({...raw,nodes:[...raw.nodes,raw.nodes[0]],root:raw.nodes.length})
  reject({version:1,nodes:[['a',[0]]],root:0})
  reject({version:1,nodes:[['a',[1]],['0']],root:1})
  reject({version:1,nodes:[['s','key'],['n',1],['o',[[0,1],[0,1]]]],root:2})
  reject({version:1,nodes:[['s','x'],['a',[0]],['a',[0]],['a',[1,2]]],root:3})
  reject({version:1,nodes:[['s','x'],['n',1],['a',[1,0]]],root:2})
  reject({version:1,nodes:[['n','NaN']],root:0})
  assert.throws(()=>decodeDemandReceipt(wire+' '),/noncanonical/)
  assert.throws(()=>decodeDemandReceipt('x'.repeat(DEMAND_WIRE_BYTES+1)),/wire limit/)
  const tooMany=Array.from({length:DEMAND_WIRE_MAX_UNIQUE_NODES},(_,i)=>['n',i]) as unknown[]
  tooMany.push(['a',Array.from({length:DEMAND_WIRE_MAX_UNIQUE_NODES},(_,i)=>i)])
  const oversizedNodes=JSON.stringify({version:1,nodes:tooMany,root:tooMany.length-1})
  assert.ok(Buffer.byteLength(oversizedNodes)<DEMAND_WIRE_BYTES)
  assert.throws(()=>decodeDemandReceipt(oversizedNodes),/unique node limit/)
  assert.throws(()=>decodeDemandReceipt('"'+'é'.repeat(DEMAND_WIRE_BYTES/2)+'"'),/wire limit/)
  const doubling:unknown[]=[['s','a']]
  for(let i=0;i<24;i++)doubling.push(['a',[i,i]])
  reject({version:1,nodes:doubling,root:doubling.length-1})
  const repeated:unknown[]=[['s','x'.repeat(100000)]]
  for(let i=0;i<8;i++)repeated.push(['a',[i,i]])
  reject({version:1,nodes:repeated,root:repeated.length-1})
  const cycle={...receipt};Object.assign(cycle,{sourceObservation:cycle})
  assert.throws(()=>encodeDemandReceipt(cycle),/cyclic/)
  const accessor={...receipt};Object.defineProperty(accessor,'id',{get(){throw Error('accessor executed')},enumerable:true})
  assert.throws(()=>encodeDemandReceipt(accessor),/non-data property/)
  assert.throws(()=>encodeDemandReceipt({...receipt,counts:{...receipt.counts,parts:Infinity}}),/nonfinite/)
  const signed={...receipt,counts:{...receipt.counts,parts:-0}}
  assert.ok(Object.is(decodeDemandReceipt(encodeDemandReceipt(signed)).counts.parts,-0))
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

test('retained path issuance and verification are attributed separately from terminal disposal',async()=>{
  const files=hand(`
import {offsetLine,extract} from '@nuinuicad/sdk'
const Hand=definePart({draw:()=>{
  const base=segment(point(0,0),point(10,0))
  const seam=offsetLine([base],1)
  const section=extract(seam,'start','end')
  return {drawing:{section}}
}})
export const view=canvas({draw:()=>Hand({})})`)
  const cold=await compare('Hand.ts',files)
  assert.deepEqual(cold.calls.slice(-2).map(c=>c.native),[['nativePathInit','offsetLine'],['extract','nativePathVerifyOffsetJoined']])
  assert.deepEqual(cold.outside,['nativePathDispose'])
})

const drafting=(drawing:string,flag=true)=>hand(`
import {offsetLine,extract,reverse,join,extendTrim,bezier,bezierExtremePoint,bezierBulgePoint,spreadAngle,arc,commonTangent,onLine,pathDistance} from '@nuinuicad/sdk'
const Hand=definePart({draw:({flag}:{flag:boolean})=>{
  const a=point(0,0)
  const b=point(10,0)
  const base=segment(a,b)
  const seam=offsetLine([base],1,{side:'left'})
  const alias=flag?seam:base
  const section=extract(alias,alias.start,'end')
  const back=reverse(section)
  const border=join([back])
  const span=pathDistance(border,border.start,border.end)
  const station=onLine(border,span/2)
  const trimmed=extendTrim(seam,'end',point(12,1))
  const exact=reverse(extract(trimmed,'start',trimmed.end))
  const curve=bezier(a,b,{startAngle:90,startLength:10,endAngle:270,endLength:10})
  const peak=bezierExtremePoint(curve,90)
  const bulge=bezierBulgePoint(reverse(curve))
  const first=arc(a,2)
  const second=arc(b,2)
  const tangent=commonTangent(first,second,'external','left')
  const turn=spreadAngle(10,10)
  const equal=spreadAngle({length:20,spread:20})
  const mark=offset(peak,turn,equal)
  return {drawing:{${drawing}}}
}})
export const view=canvas({draw:()=>Hand({flag:${flag}})})`)

const endpoints=hand(`
import {extendTrim,extract,reverse,offsetLine,join,bezier,onLine,pathDistance} from '@nuinuicad/sdk'
const Hand=definePart({draw:()=>{
  const a=point(0,0)
  const b=point(10,0)
  const target=point(8,0)
  const base=segment(a,b)
  const alias=base
  const raw=extract(reverse(base),'start','end')
  const cut=extendTrim(raw,'start',target)
  const moved=extendTrim(alias,'end',target)
  const back=reverse(base)
  const exact=extract(moved,moved.start,moved.end)
  const joined=join([exact])
  const seam=offsetLine([joined],2)
  const contour=join([seam])
  const station=onLine(moved,pathDistance(moved,moved.start,moved.end)/2)
  const curve=bezier(a,b,{startAngle:0,startLength:3,endAngle:0,endLength:3})
  const longer=extendTrim(curve,'end',point(12,0))
  const reversed=reverse(longer)
  return {drawing:{cut,moved,back,exact,joined,seam,contour,station,longer,reversed}}
}})
export const view=canvas({draw:()=>Hand({})})`)

function checkDispatches(result:Awaited<ReturnType<typeof compare>>,expected:(string|string[])[]){
  assert.deepEqual(result.calls.map(c=>c.native),expected.map(value=>typeof value==='string'?[value]:value))
  const {work,counts}=result.demand
  const reject=(change:Partial<DemandReceipt>)=>assert.equal(validDemand(result.plan,{...result.demand,...change},'test',result.canvasGeometry),false)
  // Balance the total to isolate the per-invocation proof.
  for(const row of work){
    const substitute=(native:string[])=>reject({
      work:work.map(item=>item===row?{...row,native}:item),
      counts:{...counts,dispatches:counts.dispatches+native.length-row.native.length},
    })
    row.native.forEach((_,i)=>substitute(row.native.filter((_,j)=>i!==j)))
    substitute([...row.native,'nativePathVerifyExact'])
    if(row.native.length>1)substitute([...row.native].reverse())
  }
  reject({counts:{...counts,disposals:counts.disposals+1}})
  return reject
}

test('ordinary aliases issue each prerequisite once and preserve exact derived path kinds',async()=>{
  const result=await compare('Hand.ts',endpoints)
  const derive=['ordinaryDerive','ordinaryVerifyDerived']
  const curve=['bezierProcess','bezierVerify']
  const view='ordinaryPresentation'
  const reject=checkDispatches(result,[
    'point','point','segment','reverse','extract','point',
    ['nativePathInit','certifiedPrimitive','verifyCertifiedPrimitive',...derive,...derive,'ordinaryExtendTrim','ordinaryVerifyEndpoint',view],
    [...derive,view],[...derive,view],derive,derive,['offsetLine','nativePathVerifyExact'],['join','nativePathVerifyExact'],
    'pathDistance','onLine','bezier','point',[...curve,...curve,view],[...curve,view],
  ])
  const {inputs}=result.demand
  for(const use of inputs){
    if(use.invocationCount)reject({inputs:inputs.map(item=>item===use?{...item,invocationCount:2}:item)})
    if(use.pathKinds)reject({inputs:inputs.map(item=>item===use?{...item,pathKinds:{input:'arc',result:'arc'}}:item)})
  }
})

test('branch-selected seam station leaves unused retention, feature and angle calls cold',async()=>{
  for(const flag of [false,true]){
    const result=await compare('Hand.ts',drafting('station',flag))
    assert.equal(result.eagerCalls.length,23)
    const path=(op:string)=>flag?[op,'nativePathVerifyOffsetJoined']:op
    checkDispatches(result,['point','point','segment',...(flag?[['nativePathInit','offsetLine']]:[]),
      path('extract'),path('reverse'),path('join'),'pathDistance','onLine'])
    assert.deepEqual(JSON.parse(result.json).station,{x:5,y:flag?1:0})
  }
})

test('full drafting preserves retained verification, tangent, feature points and equal scalar invocations',async()=>{
  const result=await compare('Hand.ts',drafting('station,border,trimmed,exact,bulge,tangent,mark'))
  const verified=(op:string)=>[op,'nativePathVerifyOffsetJoined']
  const reject=checkDispatches(result,[
    'point','point','segment',['nativePathInit','offsetLine'],verified('extract'),verified('reverse'),verified('join'),
    'pathDistance','onLine','point',['extendTrim','nativePathVerifyEndpoint'],verified('extract'),['reverse','nativePathVerifyExact'],
    'bezier','reverse','bezierBulgePoint','arc','arc','commonTangent','bezierExtremePoint','spreadAngle','spreadAngle','offset',
  ])
  const {inputs,angles}=result.demand
  assert.equal(angles.length,2)
  assert.equal(angles[0]!.result,angles[1]!.result)
  assert.notEqual(angles[0]!.target.site,angles[1]!.target.site)
  reject({angles:[...angles].reverse()})
  reject({angles:angles.slice(1)})
  for(const use of inputs){
    reject({inputs:inputs.map(item=>item===use?{...item,role:'wrong'}:item)})
    if(use.numeric)reject({inputs:inputs.map(item=>item===use?{...item,numeric:{...use.numeric!,operand:1}}:item)})
    if(use.role==='first')reject({inputs:inputs.map(item=>item===use?{...item,input:inputs.find(u=>u.role==='second')!.input!}:item)})
  }
  assert.equal(validDemand(result.plan,result.demand,'stale',result.canvasGeometry),false)
  reject({identity:JSON.stringify({...result.plan.identity,revision:'other'})})
  const boundary=inputs.find(use=>use.role==='left')!
  reject({inputs:inputs.map(use=>use===boundary?{...use,role:'right'}:use)})
})

test('invalid demanded calls abort and dispose only initialized stores',async()=>{
  for(const [drawing,original,invalid,operation,cleanup] of [
    ['trimmed','point(12,1)','point(0,1)','extendTrim',true],
    ['mark','spreadAngle(10,10)','spreadAngle(10,30)','spreadAngle',false],
    ['bulge','reverse(curve)','reverse(base)','bezierBulgePoint',false],
  ] as const){
    const files=(output:string)=>hand(drafting(output)['Hand.ts'].replace(original,invalid))
    const cold=await run(await fixture('Hand.ts',true,files('a')))
    assert.equal(cold.status,'success')
    assert.deepEqual(cold.calls.map(c=>c.op),['point'])
    assert.deepEqual(cold.outside,[])
    const failed=await run(await fixture('Hand.ts',true,files(drawing)))
    assert.equal(failed.status,'error')
    assert.equal(failed.demand,undefined)
    assert.deepEqual(failed.calls.at(-1)?.native,[operation])
    assert.deepEqual(failed.outside,cleanup?['nativePathDispose']:[])
  }
})

test('cross-Part seam aliases preserve the station without eager endpoint certification',async()=>{
  const pattern=await fixture('Hand.ts',true,allowanceModules)
  const cold=await run(pattern)
  const eager=await run(await fixture('Hand.ts',false,allowanceModules))
  assert.equal(cold.status,'success',cold.diagnostic)
  assert.equal(eager.status,'success',eager.diagnostic)
  assert.ok(pattern.selective&&cold.demand&&validDemand(pattern.selective,cold.demand,'test',cold.canvasGeometry))
  assert.deepEqual(cold.calls.map(c=>c.native),[
    ['point'],['point'],['segment'],['nativePathInit','offsetLine'],
    ['extract','nativePathVerifyOffsetJoined'],['reverse','nativePathVerifyOffsetJoined'],['pathDistance'],['onLine'],['spreadAngle'],['offset'],
  ])
  assert.deepEqual(eager.calls.slice(4,8).map(c=>c.native),[
    ['nativePathInit','certifiedPrimitive','verifyCertifiedPrimitive','ordinaryDerive','ordinaryVerifyDerived','ordinaryPresentation'],
    ['offsetLine','nativePathVerifyExact'],['extract','nativePathVerifyOffsetJoined'],['reverse','nativePathVerifyExact'],
  ])
  assert.deepEqual(cold.outside,['nativePathDispose'])
  assert.deepEqual(eager.outside,cold.outside)
  assert.equal(cold.json,eager.json)
  assert.deepEqual(cold.canvasGeometry,eager.canvasGeometry)
  assert.deepEqual(JSON.parse(cold.json).station,{x:5,y:-2})
})

test('cross-Part raw reversal extracts without the unused endpoint or its certification',async()=>{
  const text=allowanceModules['Hand.ts'].replace("reverse(extract(path,'start',end))","extract(reverse(path),end,'end')")
  const graph={...allowanceModules,'Hand.ts':text}
  const bodyText=graph['BodyFront.ts']
  const clean={...graph,'BodyFront.ts':bodyText.replace("const unused=extendTrim(base,'end',point(8,0))",'').replace('unused,seam','seam')}
  const baseline=await compare('Hand.ts',clean)
  checkDispatches(baseline,['point','point','segment',['nativePathInit','offsetLine'],'reverse',
    ['reverse','nativePathVerifyExact','extract','nativePathVerifyOffsetJoined'],'pathDistance','onLine','spreadAngle','offset'])
  const eager=await run(await fixture('Hand.ts',false,graph))
  assert.equal(eager.status,'success',eager.diagnostic)
  assert.deepEqual(eager.calls.find(c=>c.op==='reverse')?.native,['reverse','nativePathVerifyExact'])
  assert.equal(eager.json,baseline.json)
  assert.deepEqual(eager.canvasGeometry,baseline.canvasGeometry)
  const poison={...graph,'BodyFront.ts':bodyText.replace('point(8,0)','point(8,9)')}
  assert.equal((await run(await fixture('Hand.ts',false,poison))).status,'error')
  for(const files of [graph,poison]){
    const pattern=await fixture('Hand.ts',true,files)
    const cold=await run(pattern)
    assert.equal(cold.status,'success',cold.diagnostic)
    assert.ok(pattern.selective&&cold.demand&&validDemand(pattern.selective,cold.demand,'test',cold.canvasGeometry))
    assert.deepEqual(cold.calls.map(c=>c.native),baseline.calls.map(c=>c.native))
    assert.deepEqual(cold.outside,['nativePathDispose'])
    assert.equal(cold.json,baseline.json)
    assert.deepEqual(cold.canvasGeometry,baseline.canvasGeometry)
  }
})

test('two reversals issue both proofs once and aliases reuse only their own reference',async()=>{
  const result=await compare('Hand.ts',hand(`
import {offsetLine,reverse,extract,extendTrim} from '@nuinuicad/sdk'
const Panel=definePart({draw:()=>{
  const seam=offsetLine([segment(point(0,0),point(10,0))],2)
  const back=reverse(seam)
  const twice=reverse(back)
  return {drawing:{seam,back,twice},refs:{back,twice,alias:twice}}
}})
const Hand=definePart({draw:()=>{
  const panel=Panel({})
  const cut=extendTrim(panel.twice,'end',point(8,-2))
  const section=extract(panel.alias,'start','end')
  const other=extract(panel.back,'start','end')
  return {drawing:{cut,section,other}}
}})
export const view=canvas({draw:()=>Hand({})})`))
  const proof=['reverse','nativePathVerifyExact'],interval=['extract','nativePathVerifyOffsetJoined']
  checkDispatches(result,['point','point','segment',['nativePathInit','offsetLine'],'reverse','reverse',
    'point',[...proof,...proof,'extendTrim','nativePathVerifyEndpoint'],interval,interval])
  const {section,other,cut}=JSON.parse(result.json)
  assert.deepEqual(section.start,other.end)
  assert.equal(cut.length,8)
})

test('normalized raw arc refuses mismatched custody and releases the unpublished reference',async()=>{
  const files=hand(`
import {arc,offsetLine,reverse,extract} from '@nuinuicad/sdk'
const Panel=definePart({draw:()=>{
  const seam=offsetLine([arc(point(0,0),5,300,390)],1)
  const section=extract(reverse(seam),'start','end')
  return {drawing:{section}}
}})
export const view=canvas({draw:()=>Panel({})})`)
  for(const selective of [false,true]){
    const failed=await run(await fixture('Hand.ts',selective,files))
    assert.equal(failed.status,'error')
    assert.match(failed.diagnostic!,/differs from published offset geometry/)
    assert.equal(failed.demand,undefined)
    assert.deepEqual(failed.calls.at(-1)?.native,['reverse','nativePathVerifyExact','nativePathRelease'])
    assert.deepEqual(failed.outside,['nativePathDispose'])
  }
})

test('two Part instances certify independent ordinary joins and retain their own endpoint inputs',async()=>{
  const files=hand(`
import {join,offsetLine,extendTrim} from '@nuinuicad/sdk'
const Panel=definePart({draw:()=>{
  const line=segment(point(0,0),point(10,0))
  const path=join([join([line])])
  const cut=extendTrim({source:path,endpoint:'end',target:point(8,0)})
  const seam=offsetLine({sources:[cut],distance:1})
  return {drawing:{seam}}
}})
const Both=definePart({draw:()=>({drawing:{left:Panel({}),right:Panel({})}})})
export const view=canvas({draw:()=>Both({})})`)
  const result=await compare('Hand.ts',files)
  const panel=(init:string[])=>['point','point','segment','join','join','point',
    [...init,'join','ordinaryVerifyJoin','ordinaryDerive','ordinaryVerifyDerived','ordinaryExtendTrim','ordinaryVerifyEndpoint','ordinaryPresentation'],
    ['offsetLine','nativePathVerifyExact']]
  const reject=checkDispatches(result,[...panel(['nativePathInit']),...panel([])])
  const {inputs}=result.demand
  const cuts=inputs.filter(use=>use.role==='source')
  assert.deepEqual(cuts.map(c=>c.invocationCount),[2,2])
  reject({inputs:inputs.map(use=>use===cuts[1]?{...use,input:cuts[0]!.input!}:use)})
})

const multi=(body:string)=>hand(`
import {arc,distance,split,edge,corner,reverse,extendTrim,onLine,offsetLine,join,extract} from '@nuinuicad/sdk'
const Hand=definePart({draw:()=>{
  const base=segment(point(0,0),point(20,0))
  ${body}
}})
export const view=canvas({draw:()=>Hand({})})`)

test('multi-result split shares lazy certification and preserves coincident cut objects',async()=>{
  const result=await compare('Hand.ts',multi(`
  const halves=split(base,point(10,0))
  const first=extendTrim(halves.near,'start',point(-2,0))
  const other=reverse(halves.far)
  const unused=split(other,onLine(other,2))
  return {drawing:{first,other,a:halves.near.end,b:halves.far.start,again:halves.near}}`))
  const derive=['ordinaryDerive','ordinaryVerifyDerived','ordinaryPresentation']
  const reject=checkDispatches(result,[
    'point','point','segment','point','split','point',
    ['nativePathInit','certifiedPrimitive','verifyCertifiedPrimitive','ordinaryDerive','ordinaryVerifyDerived','ordinaryVerifyDerived',...derive],
    derive,
  ])
  assert.equal(result.eagerCalls.length,result.calls.length+2)
  const {outputs,inputs}=result.demand
  const a=outputs.find(o=>o.path[0]==='a')!,b=outputs.find(o=>o.path[0]==='b')!
  assert.deepEqual([a.projection,b.projection],['near.end','far.start'])
  assert.notEqual(a.splitId,b.splitId)
  reject({outputs:outputs.map(o=>o===a?{...b,path:a.path}:o)})
  reject({pairPaths:[]})
  const near=inputs.find(u=>u.input?.projection==='near')!.input!
  reject({inputs:inputs.map(u=>u.input?.projection==='far'?{...u,input:near}:u)})
  rejectMembers(result,reject)
})

test('multi-result mixed edge and corner feed derived paths',async()=>{
  const result=await compare('Hand.ts',multi(`
  const seam=offsetLine([base],1)
  const side=segment(point(20,-4),point(20,20))
  const meet=edge(seam,'end',side,'start')
  const round=corner(meet.first,'end',meet.second,'start',3)
  const halves=split(round.first,onLine(round.first,4))
  const back=reverse(halves.far)
  const section=extract(round.second,'start','end')
  const mid=onLine(round.arc,1)
  return {drawing:{back,section,mid,center:round.arc.center,hit:meet.intersection}}`))
  const view='ordinaryPresentation'
  const reject=checkDispatches(result,[
    'point','point','segment',['nativePathInit','offsetLine'],'point','point','segment',
    ['certifiedPrimitive','verifyCertifiedPrimitive','retainedEdge','verifyRetainedEdge',view],
    ['retainedCorner','verifyRetainedCorner',view,view],'onLine',['split','nativePathVerifyExact'],
    ['reverse','nativePathVerifyExact'],['ordinaryDerive','ordinaryVerifyDerived'],'onLine',
  ])
  rejectMembers(result,reject)
  const {inputs}=result.demand
  reject({inputs:inputs.map(u=>u.cornerArguments?{...u,cornerArguments:{...u.cornerArguments,radius:4}}:u)})
  reject({inputs:inputs.map(u=>u.role==='line2'?{...u,target:inputs.find(v=>v.target.site===u.target.site)!.target}:u)})
})

function rejectMembers(result:Awaited<ReturnType<typeof compare>>,reject:ReturnType<typeof checkDispatches>){
  const {work}=result.demand
  for(const row of work){
    if(!row.members)continue
    const members=row.members
    const change=(replacement:typeof members)=>reject({work:work.map(w=>w===row?{...w,members:replacement}:w)})
    change([])
    for(const [i,member] of members.entries()){
      change(members.filter((_,j)=>i!==j))
      change(members.with(i,members[(i+1)%members.length]!))
      change(members.with(i,{...member,instance:'entry'}))
      change(members.with(i,{...member,projection:'result'}))
      change(members.with(i,{...member,pathKind:member.pathKind==='arc'?'segment':'arc'}))
      change(members.with(i,{...member,splitId:members[(i+1)%members.length]!.splitId!}))
    }
  }
}

test('multi-result Part refs keep independent instances and leave unused pairs cold',async()=>{
  const result=await compare('Hand.ts',hand(`
import {split,edge,corner} from '@nuinuicad/sdk'
const Child=definePart({draw:()=>{
  const base=segment(point(0,0),point(20,0))
  const halves=split({source:base,at:point(10,0)})
  const side=segment(point(20,-4),point(20,20))
  const meet=edge(base,'end',side,'start')
  const round=corner(base,'end',side,'start',2)
  return {drawing:{meet,round},refs:{halves}}
}})
const Hand=definePart({draw:()=>{
  const left=Child({})
  const right=Child({})
  return {drawing:{a:left.halves.near,b:right.halves.near,c:left.halves.far}}
}})
export const view=canvas({draw:()=>Hand({})})`),'renumberPairs')
  const one=['point','point','segment','point','split']
  const reject=checkDispatches(result,[...one,...one])
  assert.equal(result.eagerCalls.filter(c=>c.op==='edge'||c.op==='corner').length,4)
  const [left,right]=result.demand.work.filter(w=>w.members)
  assert.equal(left!.site,right!.site)
  assert.notEqual(left!.instance,right!.instance)
  reject({work:result.demand.work.map(w=>w===left?{...w,members:right!.members!}:w)})
})

test('multi-result ordinary edge and corner certify both lines and split the exact arc',async()=>{
  const result=await compare('Hand.ts',multi(`
  const side=segment(point(20,-4),point(20,20))
  const meet=edge(base,side,{endpoint1:'end',endpoint2:'start'})
  const round=corner({line1:meet.first,line2:meet.second,endpoint1:'end',endpoint2:'start',radius:3})
  const halves=split(round.arc,onLine(round.arc,1))
  return {drawing:{meet,round,a:halves.near.end,b:halves.far.start}}`))
  const view='ordinaryPresentation',primitive=['certifiedPrimitive','verifyCertifiedPrimitive']
  checkDispatches(result,[
    'point','point','segment','point','point','segment',
    ['nativePathInit',...primitive,...primitive,'retainedEdge','verifyRetainedEdge',view,view],
    ['retainedCorner','verifyRetainedCorner',view,view,view],'onLine',
    ['ordinaryDerive','ordinaryVerifyDerived',view,'ordinaryVerifyDerived',view],
  ])
  const {outputs}=result.demand
  const first=outputs.find(row=>row.projection==='first.end')!
  const second=outputs.find(row=>row.projection==='second.start')!
  const hit=outputs.find(row=>row.projection==='intersection')!
  assert.equal(new Set([first.splitId,second.splitId,hit.splitId]).size,3)
  const geometry=result.canvasGeometry.map(row=>row.path[0]==='a'?{...row,pairOccurrence:'[]'}:row)
  assert.equal(validDemand(result.plan,result.demand,'test',geometry),false)
})

test('multi-result raw retained halves and joined halves preserve native verification',async()=>{
  const result=await compare('Hand.ts',multi(`
  const seam=offsetLine([base],1)
  const halves=split(seam,onLine(seam,10))
  const joined=join([halves.near,halves.far])
  const parts=split(joined,onLine(joined,8))
  const back=reverse(parts.far)
  const section=extract(parts.near,'start','end')
  return {drawing:{back,section}}`))
  const verify='nativePathVerifyOffsetJoined'
  checkDispatches(result,[
    'point','point','segment',['nativePathInit','offsetLine'],'onLine','split',['join',verify],
    'onLine',['split',verify,verify],['reverse',verify],['extract',verify],
  ])
})

test('multi-result missing certified arc center still fails before Canvas publication',async()=>{
  const files=multi(`
  const side=segment(point(20,-4),point(20,20))
  const round=corner(base,'end',side,'start',3)
  const halves=split(round.arc,onLine(round.arc,1))
  return {drawing:{half:halves.near}}`)
  const pattern=await fixture('Hand.ts',true,files)
  // Simulate a lost receipt at serialization after construction succeeded.
  const bundle=pattern.bundle.replace('source.receipts.get(current)',"current === holder?.center ? undefined : $&")
  assert.notEqual(bundle,pattern.bundle)
  const result=await run({...pattern,bundle})
  assert.equal(result.status,'error')
  assert.match(result.diagnostic!,/Missing selective Canvas geometry projection/)
  assert.equal(result.demand,undefined)
  assert.deepEqual(result.outside,['nativePathDispose'])
  const eager=await run(await fixture('Hand.ts',false,files))
  assert.equal(eager.status,'success',eager.diagnostic)
  assert.deepEqual(eager.canvasGeometry.filter(item=>item.path.at(-1)==='center').map(item=>item.path),[['half','center']])
})

test('multi-result certified arc centers preserve distinct owners and actual aliases',async()=>{
  const result=await compare('Hand.ts',multi(`
  const side=segment(point(20,-4),point(20,20))
  const round=corner(base,'end',side,'start',3)
  const halves=split(round.arc,onLine(round.arc,1))
  const radius=segment(halves.near.center,halves.far.end)
  const unused=split(base,point(5,0))
  return {drawing:{half:halves.near,other:halves.far,again:halves.near.center,original:round.arc.center,radius}}`),'generatedCenters')
  const view='ordinaryPresentation',primitive=['certifiedPrimitive','verifyCertifiedPrimitive']
  const reject=checkDispatches(result,[
    'point','point','segment','point','point','segment',
    ['nativePathInit',...primitive,...primitive,'retainedCorner','verifyRetainedCorner',view,view,view],'onLine',
    ['ordinaryDerive','ordinaryVerifyDerived',view,'ordinaryVerifyDerived',view],'segment',
  ])
  assert.equal(result.eagerCalls.length,result.calls.length+2)
  const {inputs,outputs,work}=result.demand
  const centers=outputs.filter(o=>o.projection==='center')
  assert.deepEqual(centers.map(o=>[o.path,o.member,o.splitId]),[[['half','center'],10,16],[['other','center'],13,17],[['again'],10,16]])
  assert.equal(outputs.find(o=>o.path[0]==='original')!.splitId,9)
  const points=result.canvasGeometry.filter(o=>o.kind==='point'&&['center','again','original'].includes(o.path.at(-1)!))
  assert.deepEqual(points.map(o=>o.kind==='point'&&o.point),Array(4).fill({x:17,y:-3}))
  const row=work.find(w=>w.members?.length===8)!,members=row.members!
  const near=members[6]!,far=members[7]!
  assert.deepEqual(inputs.find(u=>u.input?.projection==='center')!.input,near)
  reject({inputs:inputs.map(u=>u.input?.projection==='center'?{...u,input:far}:u)})
  reject({outputs:outputs.map(o=>o===centers[0]?{...o,...far}:o)})
  reject({work:work.map(w=>w===row?{...w,members:members.with(6,{...near,member:far.member!})}:w)})
  // Swap all three transport records together. Only the actual owning
  // path distinguishes these coincident centers.
  const swapped=outputs.map(o=>o===centers[0]?{...o,...far}:o===centers[1]?{...o,...near}:o)
  const pairPaths=swapped.filter(o=>o.splitId!==undefined).map(o=>JSON.stringify([o.path,o.splitId,o.site,o.instance,o.ordinal,o.projection]))
  const geometry=result.canvasGeometry.map((item,i)=>{
    const o=swapped[i]!
    return o===outputs[i]?item:{...item,pairOccurrence:JSON.stringify([o.splitId,o.site,o.instance,o.ordinal,o.projection,o.pathKind])}
  })
  assert.equal(validDemand(result.plan,{...result.demand,outputs:swapped,pairPaths},'test',geometry),false)
  rejectMembers(result,reject)
})

test('multi-result raw arc split shares the authored center and keeps both triples',async()=>{
  const result=await compare('Hand.ts',multi(`
  const origin=point(0,0)
  const circle=arc(origin,10,0,90)
  const halves=split(circle,point(6,8))
  const radius=segment(halves.far.center,halves.near.end)
  return {drawing:{halves,origin,radius}}`))
  const reject=checkDispatches(result,['point','arc','point','split','segment'])
  const {outputs,work}=result.demand
  const aliases=outputs.filter(o=>o.path.at(-1)==='center'||o.path[0]==='origin')
  assert.equal(aliases.length,3)
  assert.ok(aliases.every(o=>o.site===aliases[0]!.site&&o.projection==='result'&&o.splitId===undefined))
  assert.deepEqual(work[3]!.members!.map(o=>o.splitId),[0,1,2,3,4,5])
  rejectMembers(result,reject)
})

for(const first of [true,false])test('multi-result edge arc center and outer trim '+(first?'first':'second'),async()=>{
  const result=await compare('Hand.ts',multi(`
  const circle=arc(point(0,0),10,0,90)
  const guide=segment(point(6,-4),point(6,12))
  const meet=edge(${first?"circle,'end',guide,'start'":"guide,'start',circle,'end'"})
  const curve=meet.${first?'first':'second'}
  const trimmed=extendTrim(curve,'end',point(8,6))
  const back=reverse(trimmed)
  const radius=segment(curve.center,trimmed.end)
  const diagonal=segment(point(-1,-1),point(1,1))
  const cut=split(diagonal,curve.center)
  const length=distance(curve.center,trimmed.end)
  return {drawing:{meet,trimmed,back,radius,anchor:cut.near.end,mark:point(length,0)}}`),'generatedCenters')
  const view='ordinaryPresentation',primitive=['certifiedPrimitive','verifyCertifiedPrimitive']
  const reject=checkDispatches(result,[
    ...(first?['point','arc','point','point','segment']:['point','point','segment','point','arc']),
    ['nativePathInit',...primitive,...primitive,'retainedEdge','verifyRetainedEdge',view,view],
    'point',['ordinaryDerive','ordinaryVerifyDerived',view],['ordinaryDerive','ordinaryVerifyDerived',view],'segment',
    'point','point','segment','split','distance','point',
  ])
  const centers=result.demand.outputs.filter(o=>o.projection==='center')
  assert.deepEqual(centers.map(o=>[o.member,o.splitId]),[[first?0:3,7],[undefined,undefined],[undefined,undefined]])
  assert.equal(result.demand.outputs.find(o=>o.path[0]==='anchor')!.splitId,10)
  assert.deepEqual(result.demand.inputs.filter(u=>u.input?.splitId===7).map(u=>u.role),['start','at','point1'])
  rejectMembers(result,reject)
})

test('multi-result invalid demanded corner cleans up the native store, unused corner stays cold',async()=>{
  const files=(drawing:string)=>multi(`
  const side=segment(point(20,-4),point(20,20))
  const round=corner(base,'end',side,'start',3,999)
  return {drawing:{value:${drawing}}}`)
  const cold=await run(await fixture('Hand.ts',true,files('base')))
  assert.equal(cold.status,'success')
  assert.deepEqual(cold.calls.map(c=>c.op),['point','point','segment'])
  assert.deepEqual(cold.outside,[])
  const failed=await run(await fixture('Hand.ts',true,files('round.arc')))
  assert.equal(failed.status,'error')
  assert.equal(failed.demand,undefined)
  assert.equal(failed.calls.at(-1)?.native.at(-1),'retainedCorner')
  assert.deepEqual(failed.outside,['nativePathDispose'])
})

test('multi-result lazy joined split certifies both members before an exact second split',async()=>{
  const result=await compare('Hand.ts',multi(`
  const joined=join([base])
  const halves=split(joined,onLine(joined,10))
  const moved=extendTrim(halves.near,'start',point(-1,0))
  const pieces=split(halves.far,onLine(halves.far,3))
  return {drawing:{moved,a:pieces.near,b:pieces.far}}`))
  const verify='ordinaryVerifyDerived',view='ordinaryPresentation'
  checkDispatches(result,[
    'point','point','segment','join','onLine','split','point',
    ['nativePathInit','join','ordinaryVerifyJoin','ordinaryDerive',verify,verify,'ordinaryExtendTrim','ordinaryVerifyEndpoint',view],
    'onLine',['ordinaryDerive',verify,view,verify,view],
  ])
})

test('multi-result Bézier split shares both lazy peer proofs and keeps exact derived dispatches',async()=>{
  const result=await compare('Hand.ts',hand(`
import {bezier,split,onLine,extendTrim} from '@nuinuicad/sdk'
const Hand=definePart({draw:()=>{
  const curve=bezier(point(0,0),point(20,0),{startAngle:0,endAngle:0,startLength:5,endLength:5})
  const halves=split(curve,onLine(curve,10))
  const moved=extendTrim(halves.near,'start',point(-1,0))
  const pieces=split(halves.far,onLine(halves.far,3))
  return {drawing:{moved,a:pieces.near,b:pieces.far}}
}})
export const view=canvas({draw:()=>Hand({})})`))
  const process='bezierProcess',verify='bezierVerify',view='ordinaryPresentation'
  checkDispatches(result,[
    'point','point','bezier','onLine','split','point',
    ['nativePathInit',process,verify,process,verify,verify,process,verify,view],
    'onLine',[process,verify,view,verify,view],
  ])
})

test('displayed ordinary path endpoints retain their exact producer and projection',async()=>{
  const result=await compare('Hand.ts',hand(`
import {reverse} from '@nuinuicad/sdk'
const Hand=definePart({draw:()=>{
 const line=segment(point(0,0),point(10,0))
 const other=reverse(segment(point(20,0),point(10,0)))
 return {drawing:{line,other}}
}})
export const view=canvas({draw:()=>Hand({})})`))
  const {outputs}=result.demand
  const geometry=result.canvasGeometry
  const at=(path:string)=>outputs.findIndex(o=>o.path.join('.')===path)
  for(const [a,b] of [['line.start','line.end'],['line.end','other.start'],['other.start','other.end']] as const){
    const left=at(a),right=at(b)
    assert.ok(left>=0&&right>=0)
    const swapped=outputs.map((o,i)=>i===left?{...outputs[right]!,path:o.path}:i===right?{...outputs[left]!,path:o.path}:o)
    assert.equal(validDemand(result.plan,{...result.demand,outputs:swapped},'test',geometry),false,a)
    assert.equal(validDemand(result.plan,{...result.demand,outputs:outputs.filter((_,i)=>i!==left)},'test',geometry.filter((_,i)=>i!==left)),false,a+' missing')
  }
})

test('displayed arc centers match actual authored, independently derived and shared reverse identities',async()=>{
  const result=await compare('Hand.ts',hand(`
import {arc,through,reverse} from '@nuinuicad/sdk'
const Hand=definePart({draw:()=>{
 const a=point(0,0),b=point(0,0)
 const first=arc(a,3),second=arc(b,5)
 const back=reverse(first)
 const third=through(point(1,0),point(0,1),point(-1,0))
 return {drawing:{first,second,back,third}}
}})
export const view=canvas({draw:()=>Hand({})})`))
  const {outputs}=result.demand
  const geometry=result.canvasGeometry
  const at=(path:string)=>outputs.findIndex(o=>o.path.join('.')===path)
  const first=outputs[at('first.center')]!,back=outputs[at('back.center')]!
  assert.equal(first.site,back.site)
  assert.equal(first.projection,back.projection)
  for(const [a,b] of [['first.center','second.center'],['first.center','third.center'],['back.center','second.center']] as const){
    const left=at(a),right=at(b)
    assert.ok(left>=0&&right>=0)
    const swapped=outputs.map((o,i)=>i===left?{...outputs[right]!,path:o.path}:i===right?{...outputs[left]!,path:o.path}:o)
    assert.equal(validDemand(result.plan,{...result.demand,outputs:swapped},'test',geometry),false,a)
    assert.equal(validDemand(result.plan,{...result.demand,outputs:outputs.filter((_,i)=>i!==left)},'test',geometry.filter((_,i)=>i!==left)),false,a+' missing')
  }
})

test('displayed path endpoint evidence cannot be swapped with a coincident sibling',async()=>{
  const result=await compare('Hand.ts',multi(`
  const halves=split(base,point(10,0))
  const side=segment(point(20,-4),point(20,20))
  const meet=edge(base,'end',side,'start')
  const ordinaryA=segment(point(30,0),point(40,0))
  const ordinaryB=segment(point(40,0),point(50,0))
  return {drawing:{halves,meet,ordinaryA,ordinaryB}}`))
  const {outputs,pairPaths}=result.demand
  const geometry=result.canvasGeometry
  const at=(path:string)=>outputs.findIndex(o=>o.path.join('.')===path)
  const ledger=(rows:typeof outputs)=>rows.filter(o=>o.splitId!==undefined).map(o=>JSON.stringify([o.path,o.splitId,o.site,o.instance,o.ordinal,o.projection]))
  assert.deepEqual(ledger(outputs),pairPaths)
  for(const [a,b] of [['halves.near.end','halves.far.start'],['meet.first.end','meet.second.start'],['ordinaryA.end','ordinaryB.start']] as const){
    const left=at(a),right=at(b)
    assert.ok(left>=0&&right>=0)
    const one=geometry[left]!,two=geometry[right]!
    assert.ok(one.kind==='point'&&two.kind==='point')
    assert.deepEqual(one.point,two.point)
    // Coordinated substitution changes all replicated identity carriers,
    // while retaining the original displayed path and exactly equal geometry.
    const swapped=outputs.map((o,i)=>i===left?{...outputs[right]!,path:o.path}:i===right?{...outputs[left]!,path:o.path}:o)
    const changedGeometry=geometry.map((row,i)=>{
      if(i!==left&&i!==right)return row
      const output=swapped[i]!
      if(output.splitId===undefined)return row
      return {...row,pairOccurrence:JSON.stringify([output.splitId,output.site,output.instance,output.ordinal,output.projection,output.pathKind])}
    })
    assert.equal(validDemand(result.plan,{...result.demand,outputs:swapped,pairPaths:ledger(swapped)},'test',changedGeometry),false,a)
    const missing=outputs.filter((_,i)=>i!==left)
    assert.equal(validDemand(result.plan,{...result.demand,outputs:missing,pairPaths:ledger(missing)},'test',geometry.filter((_,i)=>i!==left)),false,a+' missing')
  }
})

test('selective single Point and Path transformations preserve exact native dispatch and independent centers',async()=>{
  const result=await compare('Hand.ts',hand(`
import {transform,mirrorMove,arc,bezier,polyline,join,offsetLine} from '@nuinuicad/sdk'
const Hand=definePart({draw:()=>{
 const base=point(0,0),dest=point(12,0),a=point(3,4)
 const moved=transform(a,{from:base,to:dest})
 const edge=segment(base,a)
 const rotated=transform(edge,{from:base,to:dest,angle:90})
 const circle=arc(base,4)
 const reflected=mirrorMove(circle,base,dest)
 const curve=bezier(base,a,{startAngle:30,endAngle:10,startLength:2,endLength:2})
 const curveCopy=transform({source:curve,from:base,to:dest,scale:2})
 const poly=polyline([base,a,dest])
 const polyCopy=mirrorMove({source:poly,axisPoint1:base,axisPoint2:dest})
 const joined=join([edge,segment(a,dest)])
 const joinedCopy=transform(joined,{from:base,angle:30})
 const allowance=offsetLine([edge],2)
 const allowanceCopy=transform(allowance,{from:base,to:dest,mirrorX:true})
 const unused=transform(point(99,0),{from:base,to:dest})
 return {drawing:{moved,rotated,reflected,curveCopy,polyCopy,joinedCopy,allowanceCopy}}
}})
export const view=canvas({draw:()=>Hand({})})`))
  const transforms=result.demand.work.filter(w=>['transform','mirrorMove'].includes(result.plan.calls.find(c=>c.id===w.site)!.operation))
  assert.equal(transforms.length,7)
  assert.equal(transforms[0]!.origin.resultKind,'point')
  assert.deepEqual(transforms[0]!.native,['transformPoint'])
  const outputs=result.demand.outputs,geometry=result.canvasGeometry
  const input=result.demand.inputs.find(use=>use.target.site===transforms[1]!.site&&use.role==='from')!
  assert.ok(input)
  assert.equal(validDemand(result.plan,{...result.demand,inputs:result.demand.inputs.map(use=>use===input?{...use,invocationCount:999}:use)},'test',geometry),false)
  const center=outputs.find(o=>o.path.join('.')==='reflected.center')!
  assert.equal(center.site,transforms[2]!.site)
  assert.equal(validDemand(result.plan,{...result.demand,outputs:outputs.map(o=>o===center?{...o,site:transforms[1]!.site}:o)},'test',geometry),false)
})

test('single transform certification keeps the exact authored operand roster across repeated Part instances',async()=>{
  const result=await compare('Hand.ts',hand(`
import {transform} from '@nuinuicad/sdk'
const Piece=definePart({draw:({origin}:{origin:Point})=>{
 const p=offset(origin,3,4)
 const moved=transform(p,{from:origin})
 const unused=transform(offset(origin,99,0),{from:origin})
 return {drawing:{moved}}
}})
const Drawing=definePart({draw:()=>{
 const a=Piece({origin:point(0,0)}),b=Piece({origin:point(10,10)})
 return {drawing:{a,b}}
}})
export const view=canvas({draw:()=>Drawing({})})`))
  const rows=result.demand.work.filter(w=>result.plan.calls.find(c=>c.id===w.site)?.operation==='transform')
  assert.equal(rows.length,2);assert.equal(rows[0]!.site,rows[1]!.site);assert.notEqual(rows[0]!.instance,rows[1]!.instance)
  const inputs=result.demand.inputs.filter(use=>use.target.site===rows[0]!.site)
  assert.equal(inputs.length,4);assert.ok(inputs.every(use=>use.invocationCount===2))
  const wrong=result.demand.inputs.map(use=>use===inputs[0]?{...use,invocationCount:1}:use)
  assert.equal(validDemand(result.plan,{...result.demand,inputs:wrong},'test',result.canvasGeometry),false)
  const swapped=result.demand.inputs.map(use=>use===inputs[0]?{...use,input:inputs[2]!.input!}:use)
  assert.equal(validDemand(result.plan,{...result.demand,inputs:swapped},'test',result.canvasGeometry),false)
  // Changing both the consumed ledger and its serialized work duplicate
  // cannot substitute the other Part's local source object.
  const forged=structuredClone(result.demand)
  const targets=forged.work.filter(w=>w.site===rows[0]!.site)
  const prior=forged.inputs.find(use=>use.target.site===rows[0]!.site&&use.target.instance===rows[0]!.instance&&use.role==='source')!
  const index=forged.inputs.findIndex(use=>use.target.site===rows[1]!.site&&use.target.instance===rows[1]!.instance&&use.role==='source')
  const use={...forged.inputs[index]!,input:prior.input!}
  const changedInputs=forged.inputs.map((row,i)=>i===index?use:row)
  targets[1]!.operands[0]=JSON.stringify([use.role,use.input.instance,use.input.site,use.input.projection,use.input.splitId,use.cornerArguments])
  assert.equal(validDemand(result.plan,{...forged,inputs:changedInputs},'test',result.canvasGeometry),false)
  // Even a coordinated edit to the independent authored operand witness
  // cannot violate the compiler's exact lexical source and current frame.
  targets[1]!.authoredTransform![0]=prior.input!
  const site=result.plan.calls.find(c=>c.id===rows[0]!.site)!
  assert.equal(site.transformLocalSources?.source,prior.input!.site)
  assert.equal(validDemand(result.plan,{...forged,inputs:changedInputs},'test',result.canvasGeometry),false)

})

test('unproved aggregate sources and opaque transform options remain outside the bounded selective contract',async()=>{
  for(const expr of ['transform({...{a,b}},{from:a})',"transform({['a']:a,b},{from:a})",'transform({a,b},opts)','transform(a,opts)','mirrorMove([a,,b],a,b)']){
    const files=hand(`
import {transform,mirrorMove} from '@nuinuicad/sdk'
const Hand=definePart({draw:()=>{
 const a=point(1,2),b=point(2,3),opts={from:a}
 const selected=${expr}
 return {drawing:{selected}}
}})
export const view=canvas({draw:()=>Hand({})})`)
    await assert.rejects(fixture('Hand.ts',true,files),/Unsupported selective Canvas/,expr)
    await assert.rejects(fixture('Hand.ts',true,files,true),/Unsupported selective Canvas|Unproven selective Source observation/,expr)
  }
})

test('selective aggregate transform verifies source identities, distinct members, aliases and path projections',async()=>{
  const files=hand(`
import {transform,reverse} from '@nuinuicad/sdk'
const Piece=definePart({draw:({n}:{n:number})=>{
 const from=point(0,0),to=point(10,0),a=point(n,2),b=point(n+4,2),edge=segment(a,b),equal=point(n,2)
 const cold=transform([point(n,50),point(n,51)],{from,to})
 const moved=transform({edge,start:edge.start,alias:edge,points:[a,a,equal]},{from,to})
 const reversed=reverse(moved.edge)
 return {drawing:{moved,reversed}}
}})
const Drawing=definePart({draw:()=>({drawing:{first:Piece({n:1}),second:Piece({n:20})}})})
export const view=canvas({draw:()=>Drawing({})})`)
  const r=await compare('Hand.ts',files)
  const rows=r.demand.work.filter(w=>w.aggregate),value=JSON.parse(r.json)
  const privatePlan=await fixture('Hand.ts',true,files,true),privateResult=await run(privatePlan)
  assert.equal(privateResult.status,'success',privateResult.diagnostic)
  assert.deepEqual(privateResult.calls,r.calls)
  assert.deepEqual(privateResult.canvasGeometry,r.canvasGeometry)
  assert.equal(privateResult.json,r.json)
  assert.equal(rows.length,2);assert.equal(rows[0]!.site,rows[1]!.site);assert.notEqual(rows[0]!.instance,rows[1]!.instance)
  assert.equal(r.demand.counts.collectionExtra,4)
  assert.equal(r.eagerCalls.filter(c=>c.op==='transform').length,4)
  assert.equal(r.calls.filter(c=>c.op==='transform').length,2,'cold aggregate does not construct')
  assert.deepEqual(value.first.moved.edge.start,{x:11,y:2});assert.deepEqual(value.second.moved.edge.start,{x:30,y:2})
  assert.deepEqual(value.first.reversed.start,{x:15,y:2})
  for(const row of rows){
    const proof=row.aggregate!,leaves=proof.leaves
    assert.equal(proof.members.length,3)
    assert.deepEqual(proof.members.map(m=>m.output.member),[0,1,2])
    assert.deepEqual(leaves.map(l=>[l.path.join('.'),l.output.member,l.output.projection]),[
      ['edge',0,'result'],['start',0,'start'],['alias',0,'result'],['points.0',1,'result'],['points.1',1,'result'],['points.2',2,'result']])
    assert.equal(row.native.filter(op=>op==='transformPoint').length,2)
  }
  const validate=(mutate:(d:typeof r.demand)=>void)=>{const d=structuredClone(r.demand);mutate(d);assert.equal(validDemand(r.plan,d,'test',r.canvasGeometry,value),false)}
  const get=(d:typeof r.demand)=>d.work.find(w=>w.aggregate)!
  validate(d=>{const w=get(d);w.aggregate={...w.aggregate!,leaves:w.aggregate!.leaves.slice(1)}})
  validate(d=>{const w=get(d);w.aggregate={...w.aggregate!,members:w.aggregate!.members.slice(0,2)}})
  validate(d=>{get(d).native.push('transformPoint');d.counts.dispatches++})
  validate(d=>{d.counts.collectionExtra=0})
  validate(d=>{const w=get(d);w.aggregate={...w.aggregate!,leaves:w.aggregate!.leaves.map(l=>l.path.join('.')==='points.2'?{...l,output:w.aggregate!.leaves[3]!.output}:l)}})
  validate(d=>{const w=get(d);w.aggregate={...w.aggregate!,leaves:w.aggregate!.leaves.map(l=>l.path.join('.')==='start'?{...l,output:w.aggregate!.leaves[3]!.output}:l)}})
  validate(d=>{const [w,z]=d.work.filter(w=>w.aggregate);w!.aggregate={...w!.aggregate!,options:z!.aggregate!.options}})
  const wrongPlan={...r.plan,calls:r.plan.calls.map(c=>c.id===rows[0]!.site?{...c,aggregateSource:c.aggregateSource!.slice(0,2)}:c)}
  assert.equal(validDemand(wrongPlan,r.demand,'test',r.canvasGeometry,value),false)
  const wrongOptions={...r.plan,calls:r.plan.calls.map(c=>c.id===rows[0]!.site?{...c,aggregateOptions:[]}:c)}
  assert.equal(validDemand(wrongOptions,r.demand,'test',r.canvasGeometry,value),false)
})

test('aggregate centers retain actual prior Point producer and canonical projection aliases',async()=>{
  const r=await compare('Hand.ts',hand(`
import {transform,arc,reverse,through} from '@nuinuicad/sdk'
const Hand=definePart({draw:()=>{
 const center=point(5,4),round=arc(center,3),otherCenter=point(8,7),reversed=reverse(arc(otherCenter,4))
 const a=point(1,2),equal=point(1,2),from=point(0,0),to=point(3,4)
 const moved=transform({round,center:round.center,alias:center,a,again:a,equal},{from,to})
 const movedReverse=transform([reversed.center,reversed,otherCenter],{from,to})
 const centerOnly=transform({center:round.center},{from,to})
 const generated=through(point(6,0),point(8,2),point(6,4))
 const movedGenerated=transform({generated,center:generated.center},{from,to})
 const chosen=moved.a
 return {drawing:{moved,movedReverse,centerOnly,movedGenerated,chosen}}
}})
export const view=canvas({draw:()=>Hand({})})`))
  const rows=r.demand.work.filter(row=>row.aggregate)
  assert.deepEqual(rows.map(row=>row.aggregate!.members.length),[3,1,1,1])
  const leaves=rows[0]!.aggregate!.leaves
  assert.equal(leaves[1]!.source.site,leaves[2]!.source.site)
  assert.equal(leaves[1]!.output.projection,'center')
  assert.deepEqual(leaves[1]!.output,leaves[2]!.output)
  const data=JSON.parse(r.json)
  assert.deepEqual(data.moved.center,{x:8,y:8});assert.deepEqual(data.movedReverse[0],{x:11,y:11})
  assert.deepEqual(data.centerOnly.center,{x:8,y:8})
  const index=r.demand.outputs.findIndex(o=>o.path.join('.')==='moved.a')
  assert.ok(index>=0)
  const equalOutput=r.demand.outputs.find(o=>o.path.join('.')==='moved.equal')!
  assert.ok(equalOutput&&equalOutput.member!==r.demand.outputs[index]!.member)
  const forged=structuredClone(r.demand)
  forged.outputs=forged.outputs.map((item,i)=>i===index?{...item,member:equalOutput.member!}:item)
  assert.equal(validDemand(r.plan,forged,'test',r.canvasGeometry,data),false)
  const missing=structuredClone(r.demand)
  missing.aggregateOutputs=missing.aggregateOutputs!.filter(row=>row.path.join('.')!=='moved.a')
  assert.equal(validDemand(r.plan,missing,'test',r.canvasGeometry,data),false)
})

test('aggregate center projection may retain a previously certified aggregate member',async()=>{
  const r=await compare('Hand.ts',hand(`
import {transform,arc,reverse,split} from '@nuinuicad/sdk'
const Hand=definePart({draw:()=>{
 const center=point(5,4),other=point(5,4),from=point(0,0),to=point(3,4)
 const first=transform({center,other},{from,to})
 const round=reverse(arc(first.center,3))
 const moved=transform({round,center:round.center},{from,to:point(1,1)})
 const centerOnly=transform({center:round.center},{from,to})
 const half=split(segment(point(0,0),point(10,0)),point(4,0))
 const paired=arc(half.near.end,3)
 const fromPair=transform({paired,center:paired.center},{from,to:point(1,1)})
 const pairCenterOnly=transform({center:paired.center},{from,to})
 return {drawing:{first,moved,centerOnly,fromPair,pairCenterOnly}}
}})
export const view=canvas({draw:()=>Hand({})})`))
  const rows=r.demand.work.filter(row=>row.aggregate)
  assert.deepEqual(rows.map(row=>row.aggregate!.members.length),[2,1,1,1,1])
  const actual=rows[1]!.aggregate!.leaves[1]!.source
  assert.deepEqual(actual,rows[0]!.aggregate!.leaves[0]!.output)
  assert.equal(actual.member,0)
  assert.deepEqual(JSON.parse(r.json).moved.center,{x:9,y:9})
  assert.deepEqual(JSON.parse(r.json).centerOnly.center,{x:11,y:12})
  assert.deepEqual(JSON.parse(r.json).fromPair.center,{x:5,y:1})
  assert.deepEqual(JSON.parse(r.json).pairCenterOnly.center,{x:7,y:4})
  assert.notEqual(rows[3]!.aggregate!.leaves[1]!.source.splitId,undefined)
  const forged=structuredClone(r.demand),target=forged.work.filter(row=>row.aggregate)[1]!
  target.aggregate={...target.aggregate!,leaves:target.aggregate!.leaves.map((leaf,i)=>i===1?{...leaf,source:rows[0]!.aggregate!.leaves[1]!.output}:leaf)}
  assert.equal(validDemand(r.plan,forged,'test',r.canvasGeometry,JSON.parse(r.json)),false)
})

test('dense array length is a generation-owned count without demanding any element geometry',async()=>{
  const source=`
const Hand=definePart({draw:()=>{
 const items:readonly [Point,Point]=[point(1,1),point(2,2)], alias=items, count=alias.length
 const empty:Point[]=[], zero=empty.length
 return {drawing:count===2&&zero===0?{}:{unexpected:point(99,99)}}
}})
export const view=canvas({draw:()=>Hand({})})`
  const files=hand(source),ordinary=await compare('Hand.ts',files)
  assert.equal(ordinary.eagerCalls.filter(c=>c.op==='point').length,2)
  assert.equal(ordinary.demand.counts.dispatches,0)
  assert.deepEqual(ordinary.canvasGeometry,[])
  const pattern=await fixture('Hand.ts',true,files,true),observed=await run(pattern)
  assert.equal(observed.status,'success',observed.diagnostic)
  assert.ok(pattern.selective&&observed.demand?.sourceObservation)
  const plan=pattern.selective,receipt=observed.demand,packet=receipt.sourceObservation!
  assert.equal(receipt.counts.dispatches,0)
  assert.ok(validDemand(plan,receipt,'test',observed.canvasGeometry,JSON.parse(observed.json)))
  const sites=plan.sourceObservationSites!
  const count=sites.bindings!.find(b=>b.inspectionName==='count')!,zero=sites.bindings!.find(b=>b.inspectionName==='zero')!
  const proof=plan.sourceArrayLengths!.find(row=>row.binding===count.id)!
  assert.equal(proof.count,2);assert.equal(proof.reads.length,2)
  assert.equal(plan.sourceArrayLengths!.find(row=>row.binding===zero.id)?.count,0)
  for(const [binding,value] of [[count,'2'],[zero,'0']] as const){
    assert.deepEqual(inspectSourceEvaluation(sites,packet.inspections,{file:binding.file,offset:binding.name.start,start:binding.name.start,end:binding.name.start},[],undefined,packet.bindingInspections),{status:'ok',rows:[{role:binding.inspectionName,value,unit:'none',copy:value}]})
  }
  const changed={...receipt,sourceObservation:{...packet,bindingInspections:packet.bindingInspections.map(row=>row.binding===count.id?{...row,value:{kind:'number' as const,value:3}}:row)}}
  assert.equal(validDemand(plan,changed,'test',observed.canvasGeometry,JSON.parse(observed.json)),false)
  const signed={...receipt,sourceObservation:{...packet,bindingInspections:packet.bindingInspections.map(row=>row.binding===zero.id?{...row,value:{kind:'number' as const,value:-0}}:row)}}
  assert.equal(validDemand(plan,signed,'test',observed.canvasGeometry,JSON.parse(observed.json)),false)
  const wrongPlan={...plan,sourceArrayLengths:plan.sourceArrayLengths!.map(row=>row===proof?{...row,count:3}:row)}
  assert.equal(validDemand(wrongPlan,receipt,'test',observed.canvasGeometry,JSON.parse(observed.json)),false)
  const {sourceArrayLengths:omitted,...missingProof}=plan;assert.ok(omitted?.length)
  assert.equal(validDemand(missingProof,receipt,'test',observed.canvasGeometry,JSON.parse(observed.json)),false)
  const first=receipt.reads.find(row=>row.slot===count.file+':'+proof.reads[0]!.start+'-'+proof.reads[0]!.end)!
  assert.ok(first.consumer>0)
  const missingEdge={...receipt,reads:receipt.reads.map(row=>row===first?{...row,consumer:0}:row)}
  assert.equal(validDemand(plan,missingEdge,'test',observed.canvasGeometry,JSON.parse(observed.json)),false)
  const invalidFiles=hand(source.replace('point(2,2)','point(1/0,2)'))
  const cold=await run(await fixture('Hand.ts',true,invalidFiles,true)),eager=await run(await fixture('Hand.ts',false,invalidFiles))
  assert.equal(cold.status,'success',cold.diagnostic);assert.equal(cold.demand!.counts.dispatches,0)
  assert.equal(eager.status,'error','ordinary array construction really executes its invalid member')
})

test('array count and actual Path length stay distinct with existing record and index semantics',async()=>{
  const files=hand(`
const Hand=definePart({draw:()=>{
 const a=point(0,0),b=point(2,0),line=segment(a,b)
 const items=[point(99,0),point(5,4)],count=items.length,selected=items[1]
 const measured=line.length,record={length:41},data=record.length
 const inline=([1,2]).length
 return {drawing:{line,selected,result:point(count,measured),other:point(data,inline)}}
}})
export const view=canvas({draw:()=>Hand({})})`)
  const ordinary=await compare('Hand.ts',files)
  assert.equal(ordinary.eagerCalls.filter(c=>c.op==='point').length-ordinary.calls.filter(c=>c.op==='point').length,1)
  assert.deepEqual(JSON.parse(ordinary.json).result,{x:2,y:2})
  assert.deepEqual(JSON.parse(ordinary.json).other,{x:41,y:2})
  const pattern=await fixture('Hand.ts',true,files,true),actual=await run(pattern)
  assert.equal(actual.status,'success',actual.diagnostic)
  assert.ok(actual.demand?.sourceObservation&&pattern.selective)
  const receipt=actual.demand,packet=receipt.sourceObservation!,plan=pattern.selective,sites=plan.sourceObservationSites!
  assert.ok(validDemand(plan,receipt,'test',actual.canvasGeometry,JSON.parse(actual.json)))
  const count=sites.bindings!.find(b=>b.inspectionName==='count')!,line=sites.bindings!.find(b=>b.id.includes(':binding:')&&sites.calls.some(c=>c.operation==='segment'&&c.call.start===b.initializer.start))!
  const outputs=observedSourceOutputs(receipt)!
  const inspect=(binding:typeof count)=>inspectSourceEvaluation(sites,packet.inspections,{file:binding.file,offset:binding.name.start,start:binding.name.start,end:binding.name.start},outputs,undefined,packet.bindingInspections)
  assert.deepEqual(inspect(count),{status:'ok',rows:[{role:'count',value:'2',unit:'none',copy:'2'}]})
  const path=inspect(line);assert.equal(path.status,'ok');if(path.status==='ok')assert.ok(path.rows.some(row=>row.role==='length'&&row.unit==='mm'&&row.value==='2'))
  assert.equal(plan.sourceArrayLengths!.length,2,'only checked actual array length, not Path or record property')
  for(const expr of ['items?.length','record.length as number','(items as unknown as Path[]).length','unknownItems.length','moved.length','record.items.length']){
    const unsupported=hand(`
import {transform} from '@nuinuicad/sdk'
const Hand=definePart({draw:()=>{
 const items=[point(1,2),point(3,4)],record={length:3,items},unknownItems:unknown=items,moved=transform(items,{from:point(0,0)})
 const count=${expr};return {drawing:{result:point(count,0)}}
}})
export const view=canvas({draw:()=>Hand({})})`)
    await assert.rejects(fixture('Hand.ts',true,unsupported),/Unsupported selective Canvas/,expr)
  }
  const textLength=await run(await fixture('Hand.ts',true,hand(`
const Hand=definePart({draw:()=>{const count='abc'.length;return {drawing:{p:point(count,0)}}}})
export const view=canvas({draw:()=>Hand({})})`)))
  assert.equal(textLength.status,'error','string length remains outside selective member admission')
  for(const elements of ['point(1,2),,point(3,4)','...other','point(1,2),point(3,4)']){
    const mutate=elements==='point(1,2),point(3,4)'?'items.push(point(5,6));':''
    await assert.rejects(fixture('Hand.ts',true,hand(`
const Hand=definePart({draw:()=>{const other=[point(1,2)],items=[${elements}];${mutate}return {drawing:{p:point(items.length,0)}}}})
export const view=canvas({draw:()=>Hand({})})`)),/Unsupported selective Canvas/,elements)
  }
})

test('array length refuses another current literal, wrong count, fake object and stale generation',()=>{
  beginSourceEvaluation(true);demand.begin()
  let reads=0
  const element=demand.memo('unused',()=>{reads++;throw Error('unexpected read')})
  const first=demand.array('first',[element]),second=demand.array('second',[element])
  try{
    assert.equal(demand.arrayLength(first,'first',1),1)
    assert.equal(demand.arrayLength(second,'second',1),1)
    assert.throws(()=>demand.arrayLength(first,'second',1),/Unproven/)
    assert.throws(()=>demand.arrayLength(first,'first',2),/Unproven/)
    assert.throws(()=>demand.arrayLength({length:1},'first',1),/Unproven/)
    assert.equal(reads,0)
  }finally{demand.end();endSourceEvaluation()}
  beginSourceEvaluation(true);demand.begin()
  try{assert.throws(()=>demand.arrayLength(first,'first',1),/Unproven/);assert.equal(reads,0)}
  finally{demand.end();endSourceEvaluation()}
})

test('bounded literal array access forces only selected lazy cells and retains aggregate member identity',async()=>{
  const r=await compare('Hand.ts',hand(`
import {transform} from '@nuinuicad/sdk'
const Hand=definePart({draw:()=>{
 const candidates=[point(98,0),point(5,4),point(99,0)]
 const selected=candidates[1]
 const a=point(1,2),b=point(1,2),from=point(0,0),to=point(3,4)
 const moved=transform([a,b,a],{from,to})
 return {drawing:{selected,chosen:moved[1],alias:moved[2]}}
}})
export const view=canvas({draw:()=>Hand({})})`))
  assert.equal(r.eagerCalls.filter(c=>c.op==='point').length-r.calls.filter(c=>c.op==='point').length,2)
  const row=r.demand.work.find(w=>w.aggregate)!
  const chosen=r.demand.outputs.find(o=>o.path.join('.')==='chosen')!,alias=r.demand.outputs.find(o=>o.path.join('.')==='alias')!
  assert.equal(chosen.member,1);assert.equal(alias.member,0)
  assert.deepEqual(JSON.parse(r.json),{selected:{x:5,y:4},chosen:{x:4,y:6},alias:{x:4,y:6}})
  const wrong=structuredClone(r.demand)
  wrong.outputs=wrong.outputs.map(o=>o.path.join('.')==='chosen'?{...o,member:alias.member!}:o)
  assert.equal(validDemand(r.plan,wrong,'test',r.canvasGeometry,JSON.parse(r.json)),false)
  assert.equal(row.aggregate!.members.length,2)
  for(const expr of ['items[i]','items?.[0]','items[256]']){
    const files=hand(`
const Hand=definePart({draw:()=>{const items=[point(1,2),point(3,4)],i=1;return {drawing:{chosen:${expr}}}}})
export const view=canvas({draw:()=>Hand({})})`)
    await assert.rejects(fixture('Hand.ts',true,files),/Unsupported selective Canvas/,expr)
  }
  for(const expr of ['items[8]','moved[8]']){
    const files=hand(`
import {transform} from '@nuinuicad/sdk'
const Hand=definePart({draw:()=>{
 const items=[point(1,2),point(3,4)],moved=transform(items,{from:point(0,0)})
 return {drawing:{chosen:${expr}}}
}})
export const view=canvas({draw:()=>Hand({})})`)
    const result=await run(await fixture('Hand.ts',true,files))
    assert.equal(result.status,'error',expr)
  }
  const numerals=await compare('Hand.ts',hand(`
const Hand=definePart({draw:()=>{
 const items=[${Array.from({length:11},(_,n)=>`point(${n},4)`).join(',')}]
 return {drawing:{decimal:items[1_0],binary:items[0b1_0],hex:items[0xA],exponent:items[1e1]}}
}})
export const view=canvas({draw:()=>Hand({})})`))
  assert.equal(numerals.calls.filter(c=>c.op==='point').length,2)
  assert.deepEqual(JSON.parse(numerals.json),{decimal:{x:10,y:4},binary:{x:2,y:4},hex:{x:10,y:4},exponent:{x:10,y:4}})
})

test('selective mirror aggregate validates ordered array members and native alias dedup',async()=>{
  const r=await compare('Hand.ts',hand(`
import {mirrorMove} from '@nuinuicad/sdk'
const Hand=definePart({draw:()=>{
 const a=point(0,0),b=point(10,0),standalone=point(4,3),path=segment(point(0,2),point(10,2))
 const flipped=mirrorMove([standalone,path,path.end,standalone],a,b)
 return {drawing:{flipped}}
}})
export const view=canvas({draw:()=>Hand({})})`))
  const row=r.demand.work.find(w=>w.aggregate)!
  assert.equal(row.aggregate!.members.length,2)
  assert.deepEqual(row.aggregate!.members.map(m=>[m.output.member,m.output.resultKind??m.output.pathKind]),[[0,'point'],[1,'segment']])
  assert.equal(row.native.at(-1),'transformPoint','native paths precede standalone points even when authored order differs')
  assert.deepEqual(JSON.parse(r.json).flipped[2],{x:10,y:-2})
})

test('selective aggregate preserves native retained and ordinary path kinds in one call',async()=>{
  const r=await compare('Hand.ts',hand(`
import {transform,arc,bezier,offsetLine,polyline,join} from '@nuinuicad/sdk'
const Hand=definePart({draw:()=>{
 const a=point(0,0),b=point(10,0),c=point(20,0),to=point(5,3)
 const line=segment(a,b),curve=bezier(b,c,{startAngle:20,endAngle:-20,startLength:3,endLength:3})
 const round=arc(point(40,0),5),fold=polyline([point(0,20),point(10,22),point(16,20)]),compound=join([line,curve]),seam=offsetLine([line],2)
 const moved=transform({line,curve,round,fold,compound,seam},{from:a,to})
 return {drawing:{moved}}
}})
export const view=canvas({draw:()=>Hand({})})`))
  const row=r.demand.work.find(w=>w.aggregate)!
  assert.deepEqual(row.aggregate!.members.map(m=>m.output.pathKind),['segment','bezier','arc','polyline','joinedPath','offsetLine'])
  assert.ok(row.native.includes('nativePathTransform'))
  assert.ok(row.native.includes('ordinaryDerive'))
  assert.equal(row.aggregate!.members.length,6)
})

test('selective transforms can consume paired paths, exact transformed centers and another transformed result',async()=>{
  const result=await compare('Hand.ts',hand(`
import {transform,mirrorMove,arc,split,onLine,reverse} from '@nuinuicad/sdk'
const Hand=definePart({draw:()=>{
 const base=point(0,0),dest=point(10,0)
 const circle=arc(base,4)
 const moved=transform(circle,{from:base,to:dest,angle:25})
 const reflected=mirrorMove(moved,base,dest)
 const centerLine=segment(moved.center,reflected.center)
 const side=segment(base,dest)
 const pieces=split(side,onLine(side,.5))
 const near=transform(pieces.near,{from:base,to:dest})
 const far=reverse(transform(pieces.far,{from:base,to:dest}))
 const marker=mirrorMove(dest,base,point(0,10))
 return {drawing:{moved,reflected,centerLine,near,far,marker}}
}})
export const view=canvas({draw:()=>Hand({})})`))
  const outputs=result.demand.outputs
  const center1=outputs.find(o=>o.path.join('.')==='moved.center')!,center2=outputs.find(o=>o.path.join('.')==='reflected.center')!
  assert.notEqual(center1.site,center2.site)
  const uses=result.demand.inputs.filter(u=>u.input?.projection==='center')
  assert.equal(uses.length,2)
  assert.equal(uses[0]!.input?.site,center1.site);assert.equal(uses[1]!.input?.site,center2.site)
})

test('selective authored transform operands keep real public-reference owners without forcing child drawings',async()=>{
  const result=await compare('Hand.ts',hand(`
import {transform,mirrorMove} from '@nuinuicad/sdk'
const Piece=definePart({draw:({origin}:{origin:Point})=>{
 const p=offset(origin,3,4)
 const unused=segment(origin,p)
 return {drawing:{unused},refs:{p}}
}})
const Drawing=definePart({draw:()=>{
 const base=point(0,0),dest=point(10,0)
 const left=Piece({origin:base}),right=Piece({origin:dest})
 const x=transform({source:left.p,from:base,to:dest})
 const y=mirrorMove({source:right.p,axisPoint1:base,axisPoint2:dest})
 return {drawing:{x,y}}
}})
export const view=canvas({draw:()=>Drawing({})})`))
  const rows=result.demand.work.filter(w=>['transform','mirrorMove'].includes(result.plan.calls.find(c=>c.id===w.site)!.operation))
  assert.equal(rows.length,2)
  assert.notEqual(rows[0]!.authoredTransform![0]!.instance,rows[1]!.authoredTransform![0]!.instance)
  assert.notEqual(rows[0]!.instance,rows[0]!.authoredTransform![0]!.instance)
  assert.equal(result.demand.work.some(w=>result.plan.calls.find(c=>c.id===w.site)?.operation==='segment'),false)
  const forged=structuredClone(result.demand)
  // Substitute an earlier already-certified producer into the later call.
  // A later producer would fail the topological work check for another reason.
  const target=forged.work.find(w=>w.site===rows[1]!.site)!
  const source=rows[0]!.authoredTransform![0]!
  const inputs=forged.inputs.map(use=>use.target.site===target.site&&use.role==='source'?{...use,input:source}:use)
  target.operands[0]=JSON.stringify(['source',source.instance,source.site,source.projection,source.splitId,undefined])
  assert.equal(validDemand(result.plan,{...forged,inputs},'test',result.canvasGeometry),false)
})

test('selective Style projects only drawn named occurrences, with authored order and no cold private computation',async()=>{
  const files=hand(`
import {style,type Style} from '@nuinuicad/sdk'
const cuttingStyle:Style={color:'#ff0000',widthPx:0,fill:'#123456'}
const Piece=definePart({draw:({origin}:{origin:Point})=>{
 const tip=offset(origin,5,3)
 const outline={edge:segment(origin,tip),guide:segment(tip,offset(tip,1,0))}
 style(outline,cuttingStyle)
 const marked=style(outline.edge,{color:'#0000ff'})
 return {drawing:{outline,marked},refs:{tip}}
}})
const Drawing=definePart({draw:()=>{
 const base=point(0,0)
 const cold=Piece({origin:base}),visible=Piece({origin:offset(base,10,0)})
 const connector=segment(base,cold.tip)
 return {drawing:{first:style(visible,{widthPx:3}),connector,second:visible}}
}})
export const view=canvas({draw:()=>Drawing({})})`)
  const plan=await fixture('Hand.ts',true,files)
  assert.ok(plan.selective?.presentationSites&&!plan.sourceSites)
  const result=await run(plan)
  assert.equal(result.status,'success',result.diagnostic)
  assert.ok(result.demand?.presentation)
  const value=JSON.parse(result.json)
  assert.equal(validDemand(plan.selective!,result.demand,'test',result.canvasGeometry,value),true)
  const ordinary=await run(await fixture('Hand.ts',false,files))
  assert.equal(ordinary.status,'success',ordinary.diagnostic)
  assert.equal(result.json,ordinary.json)
  assert.deepEqual(result.canvasGeometry,ordinary.canvasGeometry)
  assert.equal(result.calls.filter(c=>c.op==='segment').length,3)
  assert.equal(ordinary.calls.filter(c=>c.op==='segment').length,5)
  const packet=result.demand.presentation
  const {acceptReturnedParts}=await import('../src/returned-parts.ts')
  const tree=acceptReturnedParts(packet.returned,'test',plan.selective!.presentationSites!,value,result.canvasGeometry)
  assert.ok(tree?.styles)
  assert.deepEqual(tree.styles.map(s=>[s.path.join('.'),s.order]),[['first',0],['first.outline',0],['first.marked',1],['second.outline',0],['second.marked',1]])
  assert.equal(validDemand(plan.selective!,{...result.demand,presentation:{...packet,parts:packet.parts.slice(1)}},'test',result.canvasGeometry,value),false)
  const actualChild=packet.parts.find(part=>part.path.join('.')==='first')!
  assert.notEqual(actualChild.frame.instance,result.demand.root)
  assert.equal(validDemand(plan.selective!,{...result.demand,root:actualChild.frame.instance},'test',result.canvasGeometry,value),false)
  // The ordinary eager parser allows a Style census row from an executed
  // undrawn Part; selective evaluation cannot claim that execution.
  const emitted=new Set(packet.parts.map(part=>part.frame.instance))
  const coldFrame=result.demand.frames.find(frame=>!emitted.has(frame.instance))!
  assert.ok(coldFrame)
  const extra=structuredClone(packet.returned) as {style:{census:{owner:typeof coldFrame}[]}}
  extra.style.census.push({...extra.style.census.find(row=>row.owner.instance===actualChild.frame.instance)!,owner:coldFrame})
  assert.equal(validDemand(plan.selective!,{...result.demand,presentation:{...packet,returned:extra}},'test',result.canvasGeometry,value),false)

  const omitted=structuredClone(packet.returned) as {style?:unknown};delete omitted.style
  assert.equal(validDemand(plan.selective!,{...result.demand,presentation:{...packet,returned:omitted}},'test',result.canvasGeometry,value),false)
})

test('a style in an undrawn Part never forces its target or property-only measurement',async()=>{
  const files=hand(`
import {style,distance} from '@nuinuicad/sdk'
const Piece=definePart({draw:({origin}:{origin:Point})=>{
 const tip=offset(origin,5,3)
 const edge=segment(origin,tip)
 const outline={edge}
 style(outline,{widthPx:distance(point(0,0),point(7,0))})
 return {drawing:{outline},refs:{tip}}
}})
const Drawing=definePart({draw:()=>{
 const base=point(0,0)
 const cold=Piece({origin:base})
 const link=segment(base,cold.tip)
 return {drawing:{link}}
}})
export const view=canvas({draw:()=>Drawing({})})`)
  const plan=await fixture('Hand.ts',true,files),result=await run(plan)
  assert.equal(result.status,'success',result.diagnostic)
  assert.ok(result.demand?.presentation)
  const value=JSON.parse(result.json)
  let projection:import('../src/returned-parts.ts').DrawingStyleProjection|undefined
  assert.equal(validDemand(plan.selective!,result.demand,'test',result.canvasGeometry,value,p=>{projection=p}),true)
  assert.deepEqual(projection,{bodies:[],styles:[]})
  assert.deepEqual(result.calls.map(c=>c.op),['point','offset','segment'])
  assert.equal(result.demand.frames.length,2)
  assert.equal(result.demand.presentation.parts.length,1)
})

test('selective Style on an entire private drawing and forwarded local record uses its exact emitted slot',async()=>{
  const files=hand(`
import {style} from '@nuinuicad/sdk'
const Hand=definePart({draw:()=>{
 const a=point(0,0),b=point(5,0),edge=segment(a,b)
 const outline={edge}
 const forwarded=style(outline,{color:'#ff0000'})
 return {drawing:{forwarded},refs:{a}}
}})
const Root=definePart({draw:()=>{
 const child=Hand({})
 const plain=segment(child.a,offset(child.a,5,0))
 return {drawing:style({child,plain},{widthPx:2})}
}})
export const view=canvas({draw:()=>Root({})})`)
  const plan=await fixture('Hand.ts',true,files),result=await run(plan)
  assert.equal(result.status,'success',result.diagnostic)
  assert.ok(result.demand?.presentation)
  const value=JSON.parse(result.json)
  let styleProjection:import('../src/returned-parts.ts').DrawingStyleProjection|undefined
  assert.equal(validDemand(plan.selective!,result.demand,'test',result.canvasGeometry,value,p=>{styleProjection=p}),true)
  assert.deepEqual(styleProjection?.styles.map(s=>[s.path,s.order,s.members]),[[[],0,[0,1]],[['child','forwarded'],0,[0]]])
  const fake=structuredClone(result.demand.presentation)
  const raw=fake.returned as {style:{rows:{path:string[]}[]}}
  raw.style.rows.find(row=>row.path.join('.')==='child.forwarded')!.path=['plain']
  assert.equal(validDemand(plan.selective!,{...result.demand,presentation:fake},'test',result.canvasGeometry,value),false)
})

test('style-only revision certificate masks exact immutable literal paint slots, never geometry or shared values',async()=>{
  const source=`
import {style,type Style} from '@nuinuicad/sdk'
const paint:Style={color:'#ff0000',widthPx:1}
const Hand=definePart({draw:()=>{
 const a=point(0,0),b=point(7,0)
 const cutting={edge:segment(a,b)}
 style(cutting,paint)
 return {drawing:{cutting,guide:style(a,{color:'accent'})}}
}})
export const view=canvas({draw:()=>Hand({})})`
  const plan=(text:string)=>fixture('Hand.ts',true,hand(text))
  const a=(await plan(source)).selective!.styleRevision!
  const b=(await plan(source.replace("widthPx:1","widthPx:250").replace("'accent'","'#123456'"))).selective!.styleRevision!
  assert.ok(a&&b);assert.equal(a.geometryKey,b.geometryKey)
  assert.notEqual(a.styles[0]!.site,b.styles[0]!.site)
  assert.deepEqual(a.styles.map(s=>s.key),b.styles.map(s=>s.key))
  assert.deepEqual(b.styles.map(s=>s.properties),[{color:'#ff0000',widthPx:250},{color:'#123456'}])
  const geometryChanged=(await plan(source.replace('point(7,0)','point(8,0)'))).selective!.styleRevision!
  assert.notEqual(a.geometryKey,geometryChanged.geometryKey)
  const shared=(await plan(source.replace('point(7,0)','point(paint.widthPx??7,0)'))).selective!
  assert.equal(shared.styleRevision,undefined)
  const dynamic=(await plan(source.replace("{color:'accent'}","{widthPx:a.x}"))).selective!
  assert.equal(dynamic.styleRevision,undefined)
})

test('imported literal Style binding is eligible only with exclusive paint uses and an exact compiler artifact seal',async()=>{
  const source=`
import {style} from '@nuinuicad/sdk'
import {paint as cuttingStyle} from './Face.ts'
const Hand=definePart({draw:()=>{
 const a=point(0,0),b=point(7,0),edge=segment(a,b)
 const cutting={edge}
 style(cutting,cuttingStyle)
 return {drawing:{cutting}}
}})
export const view=canvas({draw:()=>Hand({})})`
  const files={...hand(source),'Face.ts':"export const paint={color:'#123456',widthPx:1}"}
  const first=await fixture('Hand.ts',true,files)
  const next=await fixture('Hand.ts',true,{...files,'Face.ts':"export const paint={color:'#654321',widthPx:250}"})
  const old=first.selective!.styleRevision!,changed=next.selective!.styleRevision!
  assert.ok(old&&changed);assert.equal(old.geometryKey,changed.geometryKey)
  const {verifyStyleRevision}=await import('../src/style-revision-cache.ts')
  assert.equal(await verifyStyleRevision(changed,next.selective!.identity,next.bundle),true)
  assert.equal(await verifyStyleRevision({...changed,styles:changed.styles.map(row=>({...row,properties:{color:'#ffffff'}}))},next.selective!.identity,next.bundle),false)
  assert.equal(await verifyStyleRevision(changed,next.selective!.identity,next.bundle+'//changed'),false)
  assert.equal(await verifyStyleRevision(changed,{...next.selective!.identity,revision:'other'},next.bundle),false)
  const shared=await fixture('Hand.ts',true,{...files,'Hand.ts':source.replace('point(7,0)','point(cuttingStyle.widthPx,0)')})
  assert.equal(shared.selective!.styleRevision,undefined)
})

// The Layer definitions in drawn Parts are intentionally observable even
// when unused. A cold Part used only for a public Point must never force
// its drawing, or execute its private Layer applications.
const selectiveLayerFixture=hand(`
import {layer,inLayer,defaultLayer} from '@nuinuicad/sdk'
const Piece=definePart({draw:({base}:{base:Point})=>{
  const cut=layer("cut"),empty=layer("empty")
  const tip=offset(base,5,3)
  const outline={edge:segment(base,tip)}
  const guide=segment(tip,offset(tip,0,5))
  return {drawing:{outline:inLayer(outline,cut),guide:inLayer(guide,defaultLayer)},refs:{tip}}
}})
const Drawing=definePart({draw:()=>{
  const base=point(0,0)
  const cold=Piece({base}),left=Piece({base:offset(base,10,0)}),right=Piece({base:offset(base,20,0)})
  const outer=layer("outer")
  const connector=segment(base,cold.tip)
  return {drawing:{left,right:inLayer(right,outer),connector}}
}})
export const view=canvas({draw:()=>Drawing({})})`)

test('ordinary Layer fixture has two emitted distinct same-name occurrences and actual native cold work',async()=>{
  const ordinary=await run(await fixture('Hand.ts',false,selectiveLayerFixture))
  assert.equal(ordinary.status,'success',ordinary.diagnostic)
  assert.equal(ordinary.calls.filter(call=>call.op==='segment').length,7)
  assert.deepEqual(ordinary.canvasGeometry.map(g=>g.path.join('.')),['left.outline.edge','left.guide','right.outline.edge','right.guide','connector'].flatMap(path=>[path,path+'.start',path+'.end']))
})

test('selective Layer drawing preserves concrete membership and skips cold private geometry',async()=>{
  const plan=await fixture('Hand.ts',true,selectiveLayerFixture)
  assert.ok(plan.selective?.presentationSites&&!plan.sourceSites)
  const result=await run(plan)
  assert.equal(result.status,'success',result.diagnostic)
  assert.ok(result.demand?.presentation)
  const value=JSON.parse(result.json)
  assert.equal(validDemand(plan.selective!,result.demand,'test',result.canvasGeometry,value),true)
  const ordinary=await run(await fixture('Hand.ts',false,selectiveLayerFixture))
  assert.equal(ordinary.status,'success',ordinary.diagnostic)
  assert.equal(result.json,ordinary.json)
  assert.deepEqual(result.canvasGeometry,ordinary.canvasGeometry)
  assert.equal(result.calls.filter(call=>call.op==='segment').length,5)
  assert.equal(ordinary.calls.filter(call=>call.op==='segment').length,7)
  const packet=result.demand.presentation
  const {acceptReturnedParts}=await import('../src/returned-parts.ts')
  const tree=acceptReturnedParts(packet.returned,'test',plan.selective!.presentationSites!,value,result.canvasGeometry)
  assert.ok(tree?.layers)
  const cut=tree.layers.definitions.filter(d=>d.name==='cut')
  const empty=tree.layers.definitions.filter(d=>d.name==='empty')
  assert.equal(cut.length,2);assert.notEqual(cut[0]!.id,cut[1]!.id)
  assert.equal(empty.length,2)
  const emitted=new Set(packet.parts.map(p=>p.frame.instance))
  assert.ok(tree.layers.definitions.every(d=>!d.frames.length||emitted.has(d.frames.at(-1)!.instance)))
  const byPath=(path:string)=>tree.layers!.applications.find(row=>row.path.join('.')===path)!
  const name=(id:string)=>tree.layers!.definitions.find(d=>d.id===id)?.name
  assert.equal(name(byPath('left.outline').layer),'cut')
  assert.equal(name(byPath('right.outline').layer),'cut')
  assert.notEqual(byPath('left.outline').layer,byPath('right.outline').layer)
  assert.equal(name(byPath('right').layer),'outer')
  assert.equal(byPath('left.guide').layer,'source-layer:builtin:default')
  assert.equal(result.demand.counts.layerDeclarations,5)
  assert.equal(result.demand.counts.dispatches,result.calls.flatMap(call=>call.native).length)
  const forgedCount={...result.demand,counts:{...result.demand.counts,layerDeclarations:4}}
  assert.equal(validDemand(plan.selective!,forgedCount,'test',result.canvasGeometry,value),false)
  const omitted=structuredClone(packet.returned) as {layer?:unknown};delete omitted.layer
  assert.equal(validDemand(plan.selective!,{...result.demand,presentation:{...packet,returned:omitted}},'test',result.canvasGeometry,value),false)
  const switched=structuredClone(packet.returned) as {layer:{applications:{rows: {properties:{layer:string}}[];census:{properties:{layer:string}}[]}}}
  for(const row of [...switched.layer.applications.rows,...switched.layer.applications.census]){
    if(row.properties.layer===byPath('left.outline').layer)row.properties.layer=byPath('right.outline').layer
  }
  assert.equal(validDemand(plan.selective!,{...result.demand,presentation:{...packet,returned:switched}},'test',result.canvasGeometry,value),false)
})

test('selective Layer keeps opaque constructor and unproved cross-Part handles outside the certified lane',async()=>{
  const dynamic=hand(`
import {layer,inLayer} from '@nuinuicad/sdk'
const name='cut'
const Drawing=definePart({draw:()=>{
 const cut=layer(name)
 return {drawing:{a:inLayer(point(0,0),cut)}}
}})
export const view=canvas({draw:()=>Drawing({})})`)
  await assert.rejects(fixture('Hand.ts',true,dynamic),/Unsupported selective Canvas/)
  const opaque=hand(`
import {inLayer,defaultLayer,type Layer} from '@nuinuicad/sdk'
const Drawing=definePart({draw:({handle}:{handle:Layer})=>({drawing:{a:inLayer(point(0,0),handle)}})})
export const view=canvas({draw:()=>Drawing({handle:defaultLayer})})`)
  await assert.rejects(fixture('Hand.ts',true,opaque),/Unsupported selective Canvas/)
})

test('selective receipt refuses unproved dynamic Layer publication even when actual serializer observed a genuine handle',async()=>{
  const files=hand(`
import {layer} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
 const first=layer("first"),second=layer("second")
 return {drawing:{a:point(0,0),handle:1===1?first:second}}
}})
export const view=canvas({draw:()=>Drawing({})})`)
  const plan=await fixture('Hand.ts',true,files)
  const result=await run(plan)
  if(result.status==='success'){
    assert.ok(result.demand?.presentation)
    assert.equal(validDemand(plan.selective!,result.demand,'test',result.canvasGeometry,JSON.parse(result.json)),false)
  }else assert.equal(result.status,'error')
})

test('selective builtin Layer needs no native or declaration work',async()=>{
  const files=hand(`
import {inLayer,defaultLayer} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>({drawing:{a:inLayer(point(0,0),defaultLayer)}})})
export const view=canvas({draw:()=>Drawing({})})`)
  const plan=await fixture('Hand.ts',true,files)
  const result=await run(plan)
  assert.equal(result.status,'success',result.diagnostic)
  assert.equal(result.demand?.counts.layerDeclarations,undefined)
  assert.equal(result.demand?.counts.constructions,1)
  const value=JSON.parse(result.json),packet=result.demand!.presentation!
  const {acceptReturnedParts}=await import('../src/returned-parts.ts')
  const tree=acceptReturnedParts(packet.returned,'test',plan.selective!.presentationSites!,value,result.canvasGeometry)
  assert.equal(tree?.layers?.definitions.length,1)
  assert.equal(tree?.layers?.applications[0]?.layer,'source-layer:builtin:default')
  assert.equal(validDemand(plan.selective!,result.demand!,'test',result.canvasGeometry,value),true)
})

test('nested selective presentation calls retain inner-before-outer authored application order',async()=>{
  const files=hand(`
import {layer,inLayer,style} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
 const first=layer('first'),second=layer('second')
 return {drawing:{a:inLayer(inLayer(style(style(point(1,2),{color:'#111111'}),{color:'#222222'}),first),second)}}
}})
export const view=canvas({draw:()=>Drawing({})})`)
  const plan=await fixture('Hand.ts',true,files),result=await run(plan)
  assert.equal(result.status,'success',result.diagnostic)
  const value=JSON.parse(result.json),packet=result.demand!.presentation!
  const {acceptReturnedParts}=await import('../src/returned-parts.ts')
  const tree=acceptReturnedParts(packet.returned,'test',plan.selective!.presentationSites!,value,result.canvasGeometry)
  assert.ok(tree?.layers&&tree.styles)
  assert.deepEqual(tree.layers.applications.map(row=>[row.order,tree.layers!.definitions.find(d=>d.id===row.layer)?.name]),[[0,'first'],[1,'second']])
  assert.deepEqual(tree.styles.map(row=>[row.order,row.properties.color]),[[0,'#111111'],[1,'#222222']])
  assert.equal(validDemand(plan.selective!,result.demand!,'test',result.canvasGeometry,value),true)
})

test('selective root Layer metadata and concrete public drawing handles preserve actual executable import roster',async()=>{
  const files={...modules,
    'Face.ts':`
import {layer} from '@nuinuicad/sdk'
export const common=layer("shared")
export const spare=layer("importEmpty")
`,
    'Assembly.ts':`
import {layer} from '@nuinuicad/sdk'
export type Marker=number
export const never=layer("typeOnly")
`,
    'Hand.ts':`
import {layer,inLayer,defaultLayer} from '@nuinuicad/sdk'
import {common} from './Face.ts'
import type {Marker} from './Assembly.ts'
const rootEmpty=layer("rootEmpty")
const baseLayer=defaultLayer
const Piece=definePart({draw:({n}:{n:Marker})=>{
 const cut=layer("cut")
 const a=point(n,0),b=offset(a,4,0)
 return {drawing:{outline:inLayer(segment(a,b),common),layers:{cut,default:baseLayer}}}
}})
const Drawing=definePart({draw:()=>({drawing:{piece:Piece({n:3}),layers:{shared:common,empty:rootEmpty}}})})
export const view=canvas({draw:()=>Drawing({})})` }
  const ordinary=await run(await fixture('Hand.ts',false,files))
  assert.equal(ordinary.status,'success',ordinary.diagnostic)
  const plan=await fixture('Hand.ts',true,files),result=await run(plan)
  assert.equal(result.status,'success',result.diagnostic)
  assert.equal(result.json,ordinary.json)
  assert.deepEqual(result.canvasGeometry,ordinary.canvasGeometry)
  const {acceptReturnedParts}=await import('../src/returned-parts.ts')
  const value=JSON.parse(result.json),packet=result.demand!.presentation!
  const tree=acceptReturnedParts(packet.returned,'test',plan.selective!.presentationSites!,value,result.canvasGeometry)
  assert.ok(tree?.layers,JSON.stringify({layer:(packet.returned as {layer?:unknown}).layer,sites:plan.selective!.presentationSites!.calls.filter(c=>['layer','inLayer'].includes(c.operation)),root:plan.selective!.presentationSites!.rootLayerSites,pubs:plan.selective!.presentationSites!.layerPublications,value}))
  assert.deepEqual(tree.layers.definitions.map(d=>d.name).sort(),['cut','default','importEmpty','rootEmpty','shared'])
  assert.deepEqual(tree.layers.published.map(row=>[row.path.join('.'),tree.layers!.definitions.find(d=>d.id===row.id)?.name]),[['piece.layers.cut','cut'],['piece.layers.default','default'],['layers.shared','shared'],['layers.empty','rootEmpty']])
  assert.equal(result.demand!.counts.layerDeclarations,4)
  assert.equal(result.demand!.counts.constructions,3)
  assert.equal(validDemand(plan.selective!,result.demand!,'test',result.canvasGeometry,value),true)
  const forged=structuredClone(packet.returned) as {layer:{published:{id:string;path:string[]}[];publishedCensus:{id:string;path:string[]}[]}}
  const wrong=tree.layers.definitions.find(d=>d.name==='cut')!.id
  for(const rows of [forged.layer.published,forged.layer.publishedCensus]){
    rows.find(row=>row.path.join('.')==='layers.shared')!.id=wrong
  }
  assert.equal(validDemand(plan.selective!,{...result.demand!,presentation:{...packet,returned:forged}},'test',result.canvasGeometry,value),false)
})

test('builtin-only Layer publication activates exact receipt independently of constructor or application calls',async()=>{
  for(const [drawing,path] of [
    ["a:point(1,2),published:defaultLayer",['published']],
    ["a:style(point(1,2),{color:'#111111'}),published:defaultLayer",['published']],
    ["a:point(1,2),layers:{nested:alias}",['layers','nested']],
  ] as const){
    const files=hand(`
import {defaultLayer,style} from '@nuinuicad/sdk'
const alias=defaultLayer
const Drawing=definePart({draw:()=>({drawing:{${drawing}}})})
export const view=canvas({draw:()=>Drawing({})})`)
    const plan=await fixture('Hand.ts',true,files),result=await run(plan)
    assert.equal(result.status,'success',result.diagnostic)
    assert.ok(result.demand?.presentation)
    assert.equal(!!plan.selective!.styleRevision?.layerProof,drawing.includes('style('))
    const certificate=plan.selective!.styleRevision
    if(certificate){
      const {verifyStyleRevision}=await import('../src/style-revision-cache.ts')
      assert.equal(await verifyStyleRevision(certificate,plan.selective!.identity,plan.bundle,plan.selective!.presentationSites),true)
      assert.equal(await verifyStyleRevision(certificate,plan.selective!.identity,plan.bundle),false)
      assert.equal(await verifyStyleRevision(certificate,plan.selective!.identity,plan.bundle,{...plan.selective!.presentationSites!,layerPublications:[]}),false)
      assert.equal(await verifyStyleRevision({...certificate,layerProof:'unproved'},plan.selective!.identity,plan.bundle,plan.selective!.presentationSites),false)
    }
    const value=JSON.parse(result.json)
    assert.equal(validDemand(plan.selective!,result.demand,'test',result.canvasGeometry,value),true)
    const {acceptReturnedParts}=await import('../src/returned-parts.ts')
    const tree=acceptReturnedParts(result.demand.presentation.returned,'test',plan.selective!.presentationSites!,value,result.canvasGeometry)
    assert.deepEqual(tree?.layers?.published,[{id:'source-layer:builtin:default',path}])
    const withoutLayer={...plan.selective!};delete withoutLayer.layerPresentation
    assert.equal(validDemand(withoutLayer,result.demand,'test',result.canvasGeometry,value),false)
    assert.equal(result.demand.counts.layerDeclarations,undefined)
  }
})

test('dynamic builtin-only Layer publication cannot bypass selective receipt activation',async()=>{
  const files=hand(`
import {defaultLayer} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>({drawing:{a:point(1,2),published:1===1?defaultLayer:{}}})})
export const view=canvas({draw:()=>Drawing({})})`)
  const plan=await fixture('Hand.ts',true,files),result=await run(plan)
  if(result.status==='success'){
    assert.ok(result.demand?.presentation)
    assert.equal(validDemand(plan.selective!,result.demand,'test',result.canvasGeometry,JSON.parse(result.json)),false)
  }else assert.equal(result.status,'error')
})

test('aggregate native sequence accounts for distinct path members before standalone points',async()=>{
  const {nativeSequence}=await import('../src/demand-native.ts')
  const key=(id:string)=>(projection:string)=>id+':'+projection
  function initial(){
    const seq=nativeSequence()
    assert.equal(seq.check(key('path'), 'segment', 'segment', [], ['segment']),true)
    return seq
  }
  const members=[{key:key('point1'),kind:undefined},{key:key('moved'),kind:'segment' as const,input:'path:result'},{key:key('point2'),kind:undefined}]
  const expected=['nativePathInit','certifiedPrimitive','verifyCertifiedPrimitive','ordinaryDerive','ordinaryVerifyDerived','ordinaryPresentation','transformPoint','transformPoint']
  const seq=initial()
  assert.equal(seq.checkTransforms('transform',members,expected),true)
  assert.equal(seq.disposals(),1)
  assert.equal(seq.check(key('again'),'transform','segment',['moved:result'],['ordinaryDerive','ordinaryVerifyDerived','ordinaryPresentation']),true)
  assert.equal(initial().checkTransforms('transform',members,['transformPoint',...expected.slice(0,-1)]),false)
  assert.equal(initial().checkTransforms('transform',members,[...expected,'transformPoint']),false)
  assert.equal(initial().checkTransforms('transform',members.slice(0,2),expected),false)
  assert.equal(initial().checkTransforms('transform',[{key:key('bad'),kind:'segment',input:'missing:result'}],expected),false)
})

test('aggregate result Style and Layer share the ordinary named record occurrence proof',async()=>{
  const files=hand(`
import {transform,style,layer,inLayer} from '@nuinuicad/sdk'
const Hand=definePart({draw:()=>{
 const cut=layer('cut'),a=point(0,0),b=point(10,0),line=segment(a,b)
 const moved=transform({line,edge:line.end,points:[a,a,a]},{from:a,to:b})
 return {drawing:{moved:inLayer(style(moved,{color:'#123456'}),cut),layers:{cut},picked:moved.points[2]}}
}})
export const view=canvas({draw:()=>Hand({})})`)
  const plan=await fixture('Hand.ts',true,files),result=await run(plan)
  assert.equal(result.status,'success',result.diagnostic)
  assert.ok(result.demand?.presentation)
  const value=JSON.parse(result.json)
  assert.equal(validDemand(plan.selective!,result.demand,'test',result.canvasGeometry,value),true)
  const ordinary=await run(await fixture('Hand.ts',false,files))
  assert.equal(ordinary.status,'success',ordinary.diagnostic)
  assert.equal(result.json,ordinary.json)
  assert.deepEqual(result.canvasGeometry,ordinary.canvasGeometry)
  const {acceptReturnedParts}=await import('../src/returned-parts.ts')
  const tree=acceptReturnedParts(result.demand.presentation.returned,'test',plan.selective!.presentationSites!,value,result.canvasGeometry)
  assert.ok(tree?.layers&&tree.styles)
  assert.deepEqual(tree.styles.map(s=>s.path.join('.')),['moved'])
  assert.deepEqual(tree.layers.applications.map(s=>s.path.join('.')),['moved'])
  assert.deepEqual(tree.styles[0]!.members,tree.layers.applications[0]!.members)
  assert.equal(tree.styles[0]!.members.length,5,'line, explicit endpoint and three named Point aliases')
  const bad=structuredClone(result.demand)
  const actual=bad.presentation!.returned as {style:{rows:{path:string[]}[]}}
  actual.style.rows[0]!.path=['moved','line']
  assert.equal(validDemand(plan.selective!,bad,'test',result.canvasGeometry,value),false)

})

test('transformed record presentation uses its exact occurrence and leaves unsupported aliases or factories held',async()=>{
  const template=(setup:string,drawing:string)=>hand(`
import {transform,mirrorMove,style} from '@nuinuicad/sdk'
const Hand=definePart({draw:()=>{
 const a=point(0,0),b=point(10,0),line=segment(a,b)
 ${setup}
 return {drawing:${drawing}}
}})
export const view=canvas({draw:()=>Hand({})})`)
  const same=template('const moved=mirrorMove({line},a,b)','{styled:style(moved,{widthPx:3}),plain:moved}')
  const plan=await fixture('Hand.ts',true,same),result=await run(plan)
  assert.equal(result.status,'success',result.diagnostic)
  const value=JSON.parse(result.json)
  assert.ok(result.demand?.presentation)
  assert.equal(validDemand(plan.selective!,result.demand,'test',result.canvasGeometry,value),true)
  const {acceptReturnedParts}=await import('../src/returned-parts.ts')
  const tree=acceptReturnedParts(result.demand.presentation.returned,'test',plan.selective!.presentationSites!,value,result.canvasGeometry)
  assert.ok(tree?.styles)
  assert.deepEqual(tree.styles.map(row=>[row.path.join('.'),row.members]),[['styled',[0]]])
  const ordinary=await run(await fixture('Hand.ts',false,same))
  assert.equal(ordinary.status,'success',ordinary.diagnostic)
  assert.equal(ordinary.json,result.json)
  for(const [setup,drawing] of [
    ['const moved=transform([line],{from:a})','{moved:style(moved,{widthPx:3})}'],
    ['const moved=transform({line},{from:a});style(moved,{widthPx:3})','{one:moved,two:moved}'],
    ['const fake=(x:{line:typeof line})=>x;const moved=fake({line})','{moved:style(moved,{widthPx:3})}'],
  ]){
    const files=template(setup!,drawing!)
    await assert.rejects(fixture('Hand.ts',true,files),/Unsupported selective Canvas/)
    const rejected=await run(await fixture('Hand.ts',false,files))
    assert.equal(rejected.status,'error',setup)
    assert.match(rejected.diagnostic??'',/Style requires a certified drawing occurrence/)
  }
})

test('transformed record presentation rejects hidden actual Part and Group brands despite erased structural types',async()=>{
  for(const which of ['part','group']){
    const setup=which==='part'
      ?'const Child=definePart(()=>({dot:point(9,9)}));const hidden:{dot:Point}=Child({})'
      :'const hidden=group([line]) as unknown as {dot:Point}'
    const files=hand(`
import {transform,style,layer,inLayer,group} from '@nuinuicad/sdk'
const Hand=definePart({draw:()=>{
 const a=point(0,0),b=point(10,0),line=segment(a,b),cut=layer('cut')
 ${setup}
 const moved=transform({hidden,line},{from:a,to:b})
 return {drawing:{moved:inLayer(style(moved,{widthPx:3}),cut)}}
}})
export const view=canvas({draw:()=>Hand({})})`)
    const ordinary=await fixture('Hand.ts',false,files)
    assert.ok(ordinary.sourceSites?.calls.some(call=>call.presentation?.transformRecord),'type-erased value reaches actual runtime guard')
    const rejected=await run(ordinary)
    assert.equal(rejected.status,'error',which)
    assert.match(rejected.diagnostic??'',/Expected the certified named drawing target/)
    await assert.rejects(fixture('Hand.ts',true,files),/Unsupported selective Canvas/)
  }
})

test('literal records with legitimate Parts remain styled but cannot masquerade as geometry-only transform records',async()=>{
  const files=hand(`
import {style} from '@nuinuicad/sdk'
const Child=definePart({draw:()=>({drawing:{dot:point(9,9)}})})
const Hand=definePart({draw:()=>{
 const child=Child({}),line=segment(point(0,0),point(10,0))
 const box={child,line}
 return {drawing:{box:style(box,{widthPx:3})}}
}})
export const view=canvas({draw:()=>Hand({})})`)
  const plan=await fixture('Hand.ts',true,files),result=await run(plan)
  assert.equal(result.status,'success',result.diagnostic)
  assert.ok(result.demand?.presentation&&plan.selective?.presentationSites)
  const value=JSON.parse(result.json)
  assert.equal(validDemand(plan.selective,result.demand,'test',result.canvasGeometry,value),true)
  const ordinary=await run(await fixture('Hand.ts',false,files))
  assert.equal(ordinary.status,'success',ordinary.diagnostic)
  assert.equal(ordinary.json,result.json)
  const sites=plan.selective.presentationSites
  const forged={...plan.selective,presentationSites:{...sites,calls:sites.calls.map(call=>call.operation==='style'&&call.presentation?{...call,presentation:{...call.presentation,transformRecord:true as const}}:call)}}
  assert.equal(validDemand(forged,result.demand,'test',result.canvasGeometry,value),false)
})

test('private station read does not materialize optional motion path or add native work on short and long paths',async()=>{
  for(const count of [4,200]){
    const files={'Hand.ts':`import {polyline,onLine,tangentOffset} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
  const rail=polyline([${Array.from({length:count},(_,i)=>`point(${i},0)`).join(',')}])
  const station=onLine(rail,{ratio:.5})
  const offsetPoint=tangentOffset(rail,point(2.5,0),2,90)
  return {drawing:{rail,station,offsetPoint}}
}})
export const view=canvas({draw:()=>Drawing({})})`}
    const ordinary=await run(await fixture('Hand.ts',false,files),true)
    const unobserved=await run(await fixture('Hand.ts',true,files),true)
    const pattern=await fixture('Hand.ts',true,files,true)
    const observed=await run(pattern,true)
    for(const result of [ordinary,unobserved,observed])assert.equal(result.status,'success',result.diagnostic)
    assert.ok(observed.demand&&pattern.selective&&validDemand(pattern.selective,observed.demand,'test',observed.canvasGeometry,JSON.parse(observed.json)))
    assert.equal(ordinary.stationCalls,2)
    assert.equal(ordinary.stationElements,count-1,'the ordinary cached path is materialized once')
    for(const result of [unobserved,observed]){
      assert.equal(result.stationCalls,0);assert.equal(result.stationElements,0)
      assert.deepEqual(result.canvasGeometry,ordinary.canvasGeometry);assert.deepEqual(JSON.parse(result.json),JSON.parse(ordinary.json))
    }
    assert.deepEqual(observed.calls,unobserved.calls)
    assert.deepEqual(observed.outside,unobserved.outside)
    assert.ok(observed.demand.sourceObservation?.inspections.every(row=>!row.onLinePath&&!row.tangentMotion&&!row.curveSideInputs))
    console.log(JSON.stringify({count,ordinaryStationCalls:ordinary.stationCalls,ordinaryStationElements:ordinary.stationElements,privateStationCalls:observed.stationCalls,privateStationElements:observed.stationElements,native:observed.demand.counts.dispatches,unobservedWireBytes:unobserved.wireBytes,observedWireBytes:observed.wireBytes}))
  }
})


test('opaque-worker complex path SHA-256 agrees with independent Node digest and padding boundaries',()=>{
  assert.equal(demandPathSha256(new TextEncoder().encode('abc')),'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  for(const length of [0,1,3,55,56,63,64,65,127,128,129,1024,100000,1048576]){
    const bytes=Uint8Array.from({length},(_,i)=>(i*31+17)%256)
    assert.equal(demandPathSha256(bytes),createHash('sha256').update(bytes).digest('hex'))
  }
})

test('joined result data witness hashes once per visible observed generation and never demands hidden path projection',async()=>{
  for(const count of [4,200]){
    const text=`import {polyline,join,onLine} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
  const rail=polyline([${Array.from({length:count},(_,i)=>`point(${i},0)`).join(',')}])
  const path=join([rail,segment(point(${count-1},0),point(${count+3},0))])
  const station=onLine(path,2)
  return {drawing:{path,station}}
}})
export const view=canvas({draw:()=>Drawing({})})`
    const files={'Hand.ts':text},pattern=await fixture('Hand.ts',true,files,true)
    const observed=await run(pattern,true,true),unobserved=await run(await fixture('Hand.ts',true,files),true,true)
    const hidden=await run(await fixture('Hand.ts',true,{'Hand.ts':text.replace('drawing:{path,station}','drawing:{station}')},true),true,true)
    const ordinary=await run(await fixture('Hand.ts',false,files),true,true)
    for(const result of [observed,unobserved,hidden,ordinary])assert.equal(result.status,'success',result.diagnostic)
    assert.ok(observed.demand&&pattern.selective&&validDemand(pattern.selective,observed.demand,'test',observed.canvasGeometry,JSON.parse(observed.json)))
    assert.equal(observed.digestCalls,1);assert.ok(observed.digestBytes>0)
    for(const result of [unobserved,hidden,ordinary])assert.equal(result.digestCalls,0)
    assert.deepEqual(observed.calls,unobserved.calls)
    // The hidden source has a different Part definition ID but identical authored calls.
    const work=(result:typeof observed)=>result.calls.map(({site,op,native})=>({site,op,native}))
    assert.deepEqual(work(observed),work(hidden))
    assert.deepEqual(observed.canvasGeometry,ordinary.canvasGeometry)
    assert.equal(observed.stationCalls,0);assert.equal(hidden.stationCalls,0)
    assert.ok(!hidden.demand?.sourceObservation?.pathDataDigest)
    console.log(JSON.stringify({count,digestCalls:observed.digestCalls,digestBytes:observed.digestBytes,digestMs:observed.digestMs,native:observed.demand.counts.dispatches,observedWire:observed.wireBytes,baseWire:unobserved.wireBytes,hiddenDigestCalls:hidden.digestCalls}))
  }
})

test('private offset and endpoint observation keeps actual native work, hidden projections and untouched branches cold',async()=>{
  const files={'Hand.ts':`import {offsetLine,extendTrim,reverse,onLine} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
  const base=point(0,0),tip=offset(base,40,0),alt=point(20,20),unused=point(70,80)
  const cut=point(20,0),alternative=point(19,0),upper=point(40,20),initial=segment(base,tip)
  const line=extendTrim(initial,'end',cut)
  const seam=offsetLine([line],2,{side:'left'})
  const flipped=reverse(seam)
  const station=onLine(flipped,1)
  return {drawing:{base,tip,alt,line,cut,alternative,upper,flipped,station}}
}})
export const view=canvas({draw:()=>Drawing({})})`}
  const plan=await fixture('Hand.ts',true,files,true)
  const observed=await run(plan,true,true),unobserved=await run(await fixture('Hand.ts',true,files),true,true)
  const hidden=await run(await fixture('Hand.ts',true,{'Hand.ts':files['Hand.ts'].replace('alt,line,cut,alternative,upper,flipped,station','alt,cut,alternative,upper,station')},true),true,true)
  const ordinary=await run(await fixture('Hand.ts',false,files),true,true)
  for(const result of [observed,unobserved,hidden,ordinary])assert.equal(result.status,'success',result.diagnostic)
  assert.ok(observed.demand&&plan.selective&&validDemand(plan.selective,observed.demand,'test',observed.canvasGeometry,JSON.parse(observed.json)))
  assert.deepEqual(observed.calls,unobserved.calls)
  assert.deepEqual(observed.canvasGeometry,ordinary.canvasGeometry)
  assert.equal(observed.digestCalls,1);assert.equal(hidden.digestCalls,0)
  assert.equal(observed.stationCalls,0);assert.equal(hidden.stationCalls,0)
  assert.equal(observed.demand.counts.dispatches,hidden.demand!.counts.dispatches)
  const first=observed.calls.findIndex(c=>c.op==='offsetLine')
  console.log(JSON.stringify({native:observed.demand.counts.dispatches,beforeOffset:observed.calls.slice(0,first).flatMap(c=>c.native),digestCalls:observed.digestCalls,hiddenCalls:hidden.digestCalls,digestMs:observed.digestMs,wire:observed.wireBytes,baseWire:unobserved.wireBytes}))
})

test('private split path digest preserves every alias but includes a distinct native body once',async()=>{
  for(const aliases of [1,16]){
    const points=Array.from({length:200},(_,i)=>'point('+i+',0)').join(',')
    const drawing=Array.from({length:aliases},(_,i)=>'a'+i+':pair.near').join(',')
    const text='import {polyline,split} from "@nuinuicad/sdk"\n'+
      'const Drawing=definePart({draw:()=>{const rail=polyline(['+points+']);'+
      'const pair=split(rail,point(100.5,0));return {drawing:{'+drawing+'}}}})\n'+
      'export const view=canvas({draw:()=>Drawing({})})'
    const files={'Hand.ts':text},plan=await fixture('Hand.ts',true,files,true)
    const observed=await run(plan,true,true),unobserved=await run(await fixture('Hand.ts',true,files),true,true)
    assert.equal(observed.status,'success',observed.diagnostic);assert.equal(unobserved.status,'success',unobserved.diagnostic)
    assert.ok(observed.demand&&plan.selective&&validDemand(plan.selective,observed.demand,'test',observed.canvasGeometry,JSON.parse(observed.json)))
    assert.equal(observed.digestCalls,1)
    assert.deepEqual(observed.calls,unobserved.calls)
    assert.equal(observed.canvasGeometry.filter(row=>row.kind==='polyline').length,aliases)
    if(aliases>1){
      const modified=observed.canvasGeometry.map(row=>row.kind==='polyline'&&row.path.join('.')==='a1'?{...row,segments:row.segments.map((s,i)=>i?s:{...s,length:s.length+1})}:row)
      assert.equal(validDemand(plan.selective,observed.demand,'test',modified,JSON.parse(observed.json)),false)
      assert.ok(observed.digestBytes<30000,'alias names should not replicate 100 native primitives')
    }
    console.log(JSON.stringify({aliases,native:observed.demand.counts.dispatches,digestCalls:observed.digestCalls,digestBytes:observed.digestBytes,digestMs:observed.digestMs,wireBytes:observed.wireBytes}))
  }
})

test('private single transform observations retain exact values, options, endpoints and native interior data',async()=>{
  const files=hand(`
import {transform,mirrorMove,arc,bezier,polyline,join,offsetLine,split,onLine} from '@nuinuicad/sdk'
const Hand=definePart({draw:()=>{
 const base=point(0,0),dest=point(12,0),a=point(3,4)
 const moved=transform(a,{from:base,to:dest})
 const reflectedPoint=mirrorMove(a,base,dest)
 const edge=segment(base,a)
 const rotated=transform(edge,{from:base,to:dest,angle:90})
 const circle=arc(base,4)
 const reflected=mirrorMove(circle,base,dest)
 const curve=bezier(base,a,{startAngle:30,endAngle:10,startLength:2,endLength:2})
 const curveCopy=transform({source:curve,from:base,to:dest,scale:2,mirrorX:false})
 const poly=polyline([base,a,dest],{closed:true})
 const polyCopy=mirrorMove({source:poly,axisPoint1:base,axisPoint2:dest})
 const joined=join([edge,segment(a,dest)])
 const joinedCopy=transform(joined,{from:base,angle:30})
 const allowance=offsetLine([edge],2)
 const allowanceCopy=transform(allowance,{from:base,to:dest,mirrorX:true})
 const splitLine=split(edge,onLine(edge,.5))
 const half=transform(splitLine.near,{from:base,to:dest,angle:15})
 const alias=reflected
 const center=alias.center
 const cold=transform(point(99,0),{from:base,to:dest})
 return {drawing:{moved,reflectedPoint,rotated,reflected,curveCopy,polyCopy,joinedCopy,allowanceCopy,half,alias,center}}
}})
export const view=canvas({draw:()=>Hand({})})`)
  const baseline=await compare('Hand.ts',files),prepared=await fixture('Hand.ts',true,files,true),observed=await run(prepared)
  assert.equal(observed.status,'success',observed.diagnostic)
  assert.deepEqual(observed.calls,baseline.calls)
  assert.deepEqual(observed.canvasGeometry,baseline.canvasGeometry)
  assert.equal(observed.json,baseline.json)
  assert.ok(prepared.selective&&observed.demand?.sourceObservation)
  const plan=prepared.selective,receipt=observed.demand,packet=receipt.sourceObservation!,value=JSON.parse(observed.json)
  assert.ok(validDemand(plan,receipt,'test',observed.canvasGeometry,value))
  const outputs=observedSourceOutputs(receipt)!
  const point=outputs.find(row=>row.path.join('.')==='moved')!,center=outputs.find(row=>row.path.join('.')==='center')!
  assert.equal(point.resultKind,'point');assert.equal(point.member,undefined)
  const reflectedPoint=outputs.find(row=>row.path.join('.')==='reflectedPoint')!
  assert.equal(reflectedPoint.resultKind,'point')
  assert.equal(reflectedPoint.member,undefined)
  assert.equal(center.projection,'center')
  assert.ok(center.bindings?.some(binding=>binding.members.join('.')==='center'))
  assert.ok(center.bindings?.some(binding=>binding.members.length===0))
  const movedBinding=packet.bindings.find(row=>row.origin.site===point.site)!
  assert.equal(movedBinding.binding.members.length,0)
  assert.ok(!receipt.work.some(work=>work.aggregate||work.origin.projection!=='scalar'&&work.origin.member!==undefined))
  const half=outputs.find(row=>row.path.join('.')==='half')!
  assert.ok(receipt.inputs.some(use=>use.target.site===half.site&&use.role==='source'&&use.input?.projection==='near'))
  assert.equal(half.pathKind,'segment')
  const fail=(delta:Partial<typeof receipt>)=>assert.equal(validDemand(plan,{...receipt,...delta},'test',observed.canvasGeometry,value),false)
  const numeric=packet.inspections.find(row=>row.role==='angle'&&row.value.kind==='number'&&plan.calls.some(call=>call.id===row.target.site&&call.operation==='transform'))!
  assert.ok(numeric)
  fail({sourceObservation:{...packet,inspections:packet.inspections.map(row=>row===numeric?{...row,value:{kind:'number',value:999}}:row)}})
  fail({sourceObservation:{...packet,inspections:packet.inspections.filter(row=>row!==numeric)}})
  const choice=packet.inspections.find(row=>row.role==='mirrorX'&&row.value.kind==='boolean')!
  assert.ok(choice)
  if(choice.value.kind!=='boolean')throw Error('Expected actual mirror option')
  const mirrorValue=choice.value.value
  fail({sourceObservation:{...packet,inspections:packet.inspections.map(row=>row===choice?{...row,value:{kind:'boolean',value:!mirrorValue}}:row)}})
  const moveWork=receipt.work.find(row=>row.site===point.site)!
  fail({work:receipt.work.map(row=>row===moveWork?{...row,constructionNumbers:[{role:'angle',value:0}]}:row)})
  const arc=observed.canvasGeometry.find(row=>row.kind==='arc')!
  assert.ok(arc&&arc.kind==='arc')
  assert.equal(validDemand(plan,receipt,'test',observed.canvasGeometry.map(row=>row===arc?{...row,radius:arc.radius+1}:row),value),false)
  const curve=observed.canvasGeometry.find(row=>row.kind==='bezier')!
  assert.ok(curve&&curve.kind==='bezier')
  // Alter only a native interior control; endpoints and summaries remain.
  const changed=structuredClone(observed.canvasGeometry),body=changed.find(row=>row.kind==='bezier')!
  if(body.kind!=='bezier')throw Error('Expected Bezier')
  const segment=body.segments[0]!
  const control=Object.keys(segment).find(key=>key!=='start'&&key!=='end'&&typeof (segment as unknown as Record<string,unknown>)[key]==='object')
  assert.ok(control,JSON.stringify(segment))
  const record=segment as unknown as Record<string,{x:number;y:number}>
  record[control]!.x+=1
  assert.equal(validDemand(plan,receipt,'test',changed,value),false)
  // Proven aggregate now has its own member roster, never a fake single target.
  const aggregate=hand(files['Hand.ts'].replace('transform(a,{from:base,to:dest})','transform({a},{from:base,to:dest})').replace('drawing:{moved,','drawing:{moved:moved.a,'))
  assert.equal((await run(await fixture('Hand.ts',true,aggregate,true))).status,'success')
  assert.ok((await fixture('Hand.ts',true,aggregate)).selective)
  const coldAggregate=hand(files['Hand.ts'].replace('transform(point(99,0),{from:base,to:dest})','transform({a,base},{from:base,to:dest})'))
  const coldObserved=await run(await fixture('Hand.ts',true,coldAggregate,true))
  assert.equal(coldObserved.status,'success');assert.ok(!coldObserved.demand?.work.some(row=>row.aggregate))
  assert.ok((await fixture('Hand.ts',true,coldAggregate)).selective)
})

test('private Source and Style/Layer share actual selective native occurrences without presentation Work',async()=>{
  const files=hand(`
import {layer,inLayer,style,defaultLayer} from '@nuinuicad/sdk'
const Piece=definePart({draw:({base}:{base:Point})=>{
 const cut=layer("cut"),empty=layer("empty")
 const tip=offset(base,5,3),edge=segment(base,tip)
 const outline={edge}
 style(outline,{widthPx:2})
 const guide=style(segment(tip,offset(tip,0,5)),{color:'#123456'})
 return {drawing:{outline:inLayer(outline,cut),guide:inLayer(guide,defaultLayer)},refs:{tip,edge}}
}})
const Drawing=definePart({draw:()=>{
 const base=point(0,0),cold=Piece({base}),left=Piece({base:offset(base,10,0)}),right=Piece({base:offset(base,20,0)})
 const outside=layer("outside"),connector=segment(left.edge.start,cold.tip)
 return {drawing:{left,right:inLayer(right,outside),connector}}
}})
export const view=canvas({draw:()=>Drawing({})})`)
  const prepared=await fixture('Hand.ts',true,files,true),result=await run(prepared)
  assert.equal(result.status,'success',result.diagnostic)
  const ordinary=await run(await fixture('Hand.ts',false,files)),selected=await run(await fixture('Hand.ts',true,files))
  assert.equal(ordinary.status,'success',ordinary.diagnostic);assert.equal(selected.status,'success',selected.diagnostic)
  assert.deepEqual(result.calls,selected.calls);assert.deepEqual(result.canvasGeometry,ordinary.canvasGeometry)
  assert.equal(result.json,ordinary.json)
  const plan=prepared.selective!,receipt=result.demand!,packet=receipt.sourceObservation!
  assert.ok(receipt.presentation&&packet)
  assert.ok(validDemand(plan,receipt,'test',result.canvasGeometry,JSON.parse(result.json)))
  assert.ok(plan.styleRevision)
  assert.ok(!receipt.work.some(row=>['style','layer','inLayer'].includes(plan.calls.find(c=>c.id===row.site)!.operation)))
  const outputs=observedSourceOutputs(receipt)!,left=outputs.find(o=>o.path.join('.')==='left.outline.edge')!,right=outputs.find(o=>o.path.join('.')==='right.outline.edge')!
  assert.equal(left.site,right.site);assert.notEqual(left.instance,right.instance)
  assert.ok(left.bindings?.some(binding=>binding.members.join('.')==='edge'))
  const recordPath=plan.sourceRecordPaths?.find(row=>row.members.join('.')==='edge')
  assert.ok(recordPath,JSON.stringify(plan.sourceRecordPaths))
  assert.ok(left.bindings?.some(binding=>binding.binding===recordPath.binding&&binding.members.join('.')==='edge'))
  const guide=outputs.find(o=>o.path.join('.')==='left.guide')!
  assert.ok(guide.bindings?.some(binding=>!binding.members.length&&plan.sourceAliases?.some(alias=>alias.binding===binding.binding&&alias.site===guide.site)))
  assert.equal(receipt.counts.layerDeclarations,5)
  assert.equal(result.calls.filter(c=>c.op==='segment').length,5)
  assert.equal(ordinary.calls.filter(c=>c.op==='segment').length,7)
  const altered=structuredClone(receipt)
  const alias=altered.sourceObservation!.bindings.find(b=>b.origin.site===left.site&&b.origin.instance===left.instance)!
  altered.sourceObservation={...altered.sourceObservation!,bindings:altered.sourceObservation!.bindings.filter(b=>b!==alias)}
  assert.equal(validDemand(plan,altered,'test',result.canvasGeometry,JSON.parse(result.json)),false)
})

test('forwarded presentation observes only the exact demanded static record member alias',async()=>{
  const source=`
import {style} from '@nuinuicad/sdk'
const Hand=definePart({draw:()=>{
 const a=point(0,0),b=point(10,0),line=segment(a,b)
 const rec={visible:line,cold:point(1/0,0)}
 const s=style(rec.visible,{widthPx:3})
 return {drawing:{s}}
}})
export const view=canvas({draw:()=>Hand({})})`
  const files=hand(source),pattern=await fixture('Hand.ts',true,files,true),result=await run(pattern)
  assert.equal(result.status,'success',result.diagnostic)
  const plan=pattern.selective!,receipt=result.demand!,value=JSON.parse(result.json)
  assert.ok(validDemand(plan,receipt,'test',result.canvasGeometry,value))
  assert.equal(receipt.work.length,3)
  const visible=observedSourceOutputs(receipt)!.find(row=>row.path.join('.')==='s')!
  const aliases=plan.sourceAliases!.filter(row=>row.site===visible.site)
  const forwarded=aliases.find(row=>row.fieldSlots?.length)
  assert.ok(forwarded);assert.ok(visible.bindings?.some(row=>row.binding===forwarded.binding&&!row.members.length))
  const record=plan.sourceRecordPaths!.find(row=>row.members.join('.')==='visible')!
  assert.ok(visible.bindings?.some(row=>row.binding===record.binding&&row.members.join('.')==='visible'))
  assert.ok(!receipt.sourceObservation!.bindings.some(row=>row.binding.members.includes('cold')))
  const altered=structuredClone(receipt)
  altered.reads=altered.reads.filter(row=>row.slot!==forwarded.fieldSlots!.at(-1))
  assert.equal(validDemand(plan,altered,'test',result.canvasGeometry,value),false)
  const baseline=hand(source.replace('point(1/0,0)','point(99,0)'))
  const ordinary=await run(await fixture('Hand.ts',false,baseline)),privateRun=await run(await fixture('Hand.ts',true,baseline,true))
  assert.equal(ordinary.status,'success');assert.equal(privateRun.status,'success')
  assert.deepEqual(ordinary.canvasGeometry,privateRun.canvasGeometry);assert.equal(ordinary.json,privateRun.json)
  assert.equal(privateRun.calls.length+1,ordinary.calls.length)
  const failure=await run(await fixture('Hand.ts',false,files))
  assert.equal(failure.status,'error')
})


test('multifile private previews demand the precise imported constructions and match independent whole geometry',async()=>{
  const snapshot=multifileSnapshot()
  const expected={
    'Face.ts':{'Face.ts':3},
    'BodyFront.ts':{'BodyFront.ts':4,'Face.ts':1},
    'Hand.ts':{'BodyFront.ts':2,'Face.ts':1,'Hand.ts':2},
    'Assembly.ts':{'Assembly.ts':2,'Face.ts':4,'BodyFront.ts':8,'Hand.ts':2},
  }
  for(const file of multifileNames){
    const entry={file,exportName:'view'},authority={...inspectPatternIdentity(snapshot,entry),trusted:true}
    const privatePattern=await preparePattern(snapshot,entry,authority,{canvasPreview:true,selective:true,selectiveObserveSource:true})
    const ordinaryPattern=await preparePattern(snapshot,entry,authority,{canvasPreview:true})
    const selected=await run(privatePattern),ordinary=await run(ordinaryPattern)
    assert.equal(selected.status,'success',selected.diagnostic)
    assert.equal(ordinary.status,'success',ordinary.diagnostic)
    assert.deepEqual(selected.canvasGeometry,ordinary.canvasGeometry)
    assert.equal(selected.json,ordinary.json)
    assert.ok(privatePattern.selective&&selected.demand?.sourceObservation)
    assert.equal(privatePattern.sourceSites,undefined)
    assert.ok(validDemand(privatePattern.selective,selected.demand,'test',selected.canvasGeometry,JSON.parse(selected.json)))
    const calls=selected.calls.reduce<Record<string,number>>((counts,call)=>{
      const source=call.site.split(':')[0]!
      assert.equal(call.native.length,1)
      counts[source]=(counts[source]??0)+1
      return counts
    },{})
    assert.deepEqual(calls,expected[file],file)
    assert.equal(selected.demand.counts.constructions,selected.calls.length)
    assert.equal(selected.demand.counts.dispatches,selected.calls.length)
    assert.deepEqual(selected.outside,[])
    const coldSource=snapshot.files.find(f=>f.path==='Face.ts')!.text
    assert.ok(!selected.calls.some(c=>c.site==='Face.ts:'+coldSource.indexOf('point(97,98)')))
    if(file==='Hand.ts'){
      assert.equal(selected.canvasGeometry.length,4)
      assert.ok(!selected.demand.sourceObservation.bindings.some(row=>row.binding.members.includes('eye')||row.binding.members.includes('allowance')||row.binding.members.includes('outline')))
    }
    console.log('multifile trace',file,JSON.stringify(calls),'eager',ordinary.calls.length,'rows',selected.canvasGeometry.length)
  }
})

test('cold probe terminal reads only the exact target closure in the native Worker',async()=>{
  const {prepareColdComputedProbe,verifyColdComputedProbe,retireColdComputedProbe}=await import('../src/compiler.ts')
  const {decodeColdProbeReceipt}=await import('@nuinuicad/sdk/development')
  const {validColdProbe}=await import('../src/demand-receipt.ts')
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
  const snapshot={projectId:'cold-probe',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const entry={file:'entry.ts',exportName:'view'},authority={...inspectPatternIdentity(snapshot,entry),trusted:true}
  const normal=await preparePattern(snapshot,entry,authority,{canvasPreview:true,selective:true,selectiveObserveSource:true})
  const visible=await run(normal)
  assert.deepEqual(visible.canvasGeometry,[{path:['visible'],kind:'point',point:{x:90,y:90}}])
  const ordinaryText=text.replace('point(1/0,0)','point(99,99)').replace('drawing:{visible}','drawing:{visible,base,hidden}')
  const ordinarySnapshot={...snapshot,revision:'ordinary',files:[{path:'entry.ts',text:ordinaryText}]}
  const ordinary=await run(await preparePattern(ordinarySnapshot,entry,{...inspectPatternIdentity(ordinarySnapshot,entry),trusted:true},{canvasPreview:true}))
  assert.equal(ordinary.status,'success',ordinary.diagnostic)
  const execute=async(probe:Awaited<ReturnType<typeof prepareColdComputedProbe>>,override:Record<string,unknown>={})=>{
    const bundle=probe.bundle.replace('function traceSourceCall(site, fn, args) {',
      `$& if(partFunctions.has(fn))return actualCall(site,fn,args);const old=active;active={site,op:fn.name,native:[]};calls.push(active);try{return actualCall(site,fn,args)}finally{active=old}}\nfunction actualCall(site,fn,args){`)
      .replace('const output = wasm.nui_geometry_run()','(active?.native??outside).push(op); $&')
    assert.ok(bundle.includes('calls.push(active)')&&bundle.includes('(active?.native??outside).push(op)'))
    const worker=new Worker(`const {parentPort}=require('node:worker_threads'),calls=[],outside=[];let active;globalThis.self={origin:'null',addEventListener(_,start){parentPort.once('message',data=>start({data,ports:[{close(){},postMessage(reply){parentPort.postMessage({...reply,calls,outside})}}]}))}};${bundle}`,{eval:true,execArgv:[]})
    const timer=setTimeout(()=>void worker.terminate(),10000)
    try{return await new Promise<{status:string;diagnostic?:string;coldProbeWire?:unknown;calls:{op:string;native:string[]}[];outside:string[]}>((resolve,reject)=>{
      worker.once('error',reject).once('message',resolve).once('exit',()=>reject(Error('Worker exited')))
      worker.postMessage({wasm,exportName:'view',requestId:probe.id,publication:probe.id,...override})
    })}finally{clearTimeout(timer);await worker.terminate()}
  }
  for(const [name,expected,ops] of [['base=point',{x:5,y:0},['point']],['hidden=offset',{x:10,y:2},['point','offset']]] as const){
    const probe=await prepareColdComputedProbe(normal.selective!,snapshot,entry,authority,'entry.ts',text.indexOf(name),wasm)
    const reply=await execute(probe)
    assert.equal(reply.status,'cold-probe',reply.diagnostic)
    assert.deepEqual(reply.outside,[])
    assert.deepEqual(reply.calls.map(c=>[c.op,c.native]),ops.map(op=>[op,[op]]))
    assert.ok(!('canvasGeometry' in reply)&&!('demandWire' in reply)&&!('json' in reply))
    const receipt=decodeColdProbeReceipt(reply.coldProbeWire)
    const oracle=ordinary.canvasGeometry.find(g=>g.path[0]===name.split('=')[0])
    assert.deepEqual(oracle,{path:[name.split('=')[0]],kind:'point',point:expected})
    assert.deepEqual(validColdProbe(probe.plan,probe.target,receipt,probe.id)?.geometry,{...oracle,path:[]})
    const raw={status:reply.status,requestId:probe.id,coldProbeWire:reply.coldProbeWire}
    const verify=()=>verifyColdComputedProbe(probe,normal.selective!,snapshot,entry,authority,'entry.ts',text.indexOf(name),wasm,raw)
    assert.deepEqual(verify()?.geometry,{...oracle,path:[]})
    assert.equal(verify(),undefined,'one-shot verifier rejects replay')
    assert.throws(()=>decodeDemandReceipt(reply.coldProbeWire))
    assert.throws(()=>decodeColdProbeReceipt(encodeDemandReceipt(visible.demand!)))
    assert.equal(validColdProbe(probe.plan,probe.target,receipt,'other'),undefined)
    const wrong=await execute(probe,{publication:'wrong'})
    assert.equal(wrong.status,'error');assert.deepEqual(wrong.calls,[])
    const changedWasm=Uint8Array.from(wasm);changedWasm[0]=changedWasm[0]!^1
    const wrongWasm=await execute(probe,{wasm:changedWasm})
    assert.equal(wrongWasm.status,'error');assert.deepEqual(wrongWasm.calls,[])
    const forged={...receipt,computed:{...receipt.computed,geometry:{path:[],kind:'point' as const,point:{x:999,y:999}}}}
    assert.equal(validColdProbe(probe.plan,probe.target,forged,probe.id),undefined)
    if(name==='hidden=offset'){
      assert.ok(receipt.reads.some((r,i)=>receipt.reads.slice(0,i).some(old=>old.cell===r.cell)))
      const missingRead={...receipt,reads:receipt.reads.slice(0,-1)}
      assert.equal(validColdProbe(probe.plan,probe.target,missingRead,probe.id),undefined)
      const forgedConsumer=structuredClone(receipt);forgedConsumer.work[0]!.consumer=receipt.reads[0]!.cell
      assert.equal(validColdProbe(probe.plan,probe.target,forgedConsumer,probe.id),undefined)
    }
  }
  const selected=text.indexOf('hidden=offset'),prepare=()=>prepareColdComputedProbe(normal.selective!,snapshot,entry,authority,'entry.ts',selected,wasm)
  const old=await prepare(),oldReply=await execute(old),newer=await prepare()
  const accept=(probe:Awaited<ReturnType<typeof prepare>>,reply:Awaited<ReturnType<typeof execute>>,next=snapshot)=>verifyColdComputedProbe(probe,normal.selective!,next,entry,authority,'entry.ts',selected,wasm,{status:reply.status,requestId:probe.id,coldProbeWire:reply.coldProbeWire})
  assert.equal(accept(old,oldReply),undefined,'superseded request cannot publish late')
  const newerReply=await execute(newer);assert.ok(accept(newer,newerReply))
  const retired=await prepare(),retiredReply=await execute(retired);retireColdComputedProbe(normal.selective!)
  assert.equal(accept(retired,retiredReply),undefined)
  const stale=await prepare(),staleReply=await execute(stale)
  assert.equal(accept(stale,staleReply,{...snapshot,revision:'2'}),undefined)
  const poison=await prepareColdComputedProbe(normal.selective!,snapshot,entry,authority,'entry.ts',text.indexOf('poison=point'),wasm)
  const invalid=await execute(poison);assert.equal(invalid.status,'error');assert.deepEqual(invalid.calls.flatMap(c=>c.native),[])
  assert.ok(!('coldProbeWire' in invalid))

})

test('sequential named members share canonical literal demand, exact original slots and actual occurrence identity',async()=>{
  const sequential=`import type {Named} from '@nuinuicad/sdk'
  type Paths=Named<Path>
  const Hand=definePart({draw:()=>{
    const anchors:Named<Point>={}
    const cutting={} as Paths
    const nested={marks:{} as Named<Point>}
    anchors.base=point(0,0)
    const corner=offset(anchors.base,5,7)
    cutting.sideLine=segment(anchors.base,corner)
    const tip=offset(cutting.sideLine.end,2,3)
    cutting.upperLine=segment(cutting.sideLine.end,tip)
    nested.marks.twin=point(0,0)
    cutting.cold=segment(point(88,0),point(89,0))
    return {drawing:{cutting,nested},refs:{cutting,nested,anchors}}
  }})
  const Drawing=definePart({draw:()=>{
    const first=Hand({}),second=Hand({})
    return {drawing:{first:first.cutting.upperLine,second:second.cutting.upperLine}}
  }})
  export const view=canvas({draw:()=>Drawing({})})`
  const literal=`const Hand=definePart({draw:()=>{
    const base=point(0,0)
    const corner=offset(base,5,7)
    const sideLine=segment(base,corner)
    const tip=offset(sideLine.end,2,3)
    const upperLine=segment(sideLine.end,tip)
    const twin=point(0,0)
    const cold=segment(point(88,0),point(89,0))
    const cutting={sideLine,upperLine,cold}
    const nested={marks:{twin}}
    const anchors={base}
    return {drawing:{cutting,nested},refs:{cutting,nested,anchors}}
  }})
  const Drawing=definePart({draw:()=>{
    const first=Hand({}),second=Hand({})
    return {drawing:{first:first.cutting.upperLine,second:second.cutting.upperLine}}
  }})
  export const view=canvas({draw:()=>Drawing({})})`
  const files={'Hand.ts':sequential},prepared=await fixture('Hand.ts',true,files,true)
  const observed=await run(prepared),baseline=await run(await fixture('Hand.ts',true,{'Hand.ts':literal},true)),eager=await run(await fixture('Hand.ts',false,files))
  for(const result of [observed,baseline,eager])assert.equal(result.status,'success',result.diagnostic)
  assert.deepEqual(observed.canvasGeometry,baseline.canvasGeometry)
  assert.deepEqual(observed.canvasGeometry,eager.canvasGeometry)
  assert.equal(observed.json,baseline.json)
  assert.equal(observed.calls.length,10);assert.equal(eager.calls.length,18)
  assert.deepEqual(observed.calls.map(c=>c.op),['point','offset','segment','offset','segment','point','offset','segment','offset','segment'])
  assert.equal(new Set(observed.calls.filter(c=>c.op==='segment').map(c=>c.instance)).size,2)
  assert.deepEqual(observed.outside,[])
  const plan=prepared.selective,receipt=observed.demand
  assert.ok(plan&&receipt&&receipt.sourceObservation&&validDemand(plan,receipt,'test',observed.canvasGeometry,JSON.parse(observed.json)))
  assert.equal(prepared.sourceSites,undefined)
  assert.deepEqual(plan.sourceUniquePaths,[],'sequential proof grants no current write topology')
  const text=fixtureHeader+sequential,member=(name:string)=>plan.sequentialMembers!.find(m=>m.members.join('.')===name)!
  const side=member('sideLine'),upper=member('upperLine'),cold=member('cold'),twin=member('marks.twin')
  assert.equal(text.slice(side.key.start,side.key.end),'sideLine')
  assert.equal(text.slice(side.initializer.start,side.initializer.end),'segment(anchors.base,corner)')
  assert.equal(text.slice(upper.key.start,upper.key.end),'upperLine')
  assert.deepEqual(upper.reads.map(r=>text.slice(r.range.start,r.range.end)),['upperLine','upperLine'])
  assert.equal(text.slice(twin.key.start,twin.key.end),'twin')
  assert.deepEqual(side.reads.map(r=>text.slice(r.range.start,r.range.end)),['sideLine','sideLine'])
  assert.equal(receipt.reads.filter(r=>r.slot===side.slot).length>=2,true)
  assert.equal(receipt.reads.filter(r=>r.slot===upper.slot).length,2)
  assert.equal(receipt.reads.some(r=>r.slot===cold.slot||r.slot===twin.slot),false)
  const published=plan.sourcePublicPaths!.find(p=>p.members.join('.')==='cutting.upperLine')!
  assert.equal(published.site,'Hand.ts:'+upper.initializer.start)
  assert.ok(published.fieldSlots.includes(upper.slot))
  // Two same-coordinate paths remain two actual, distinct Part occurrences.
  const full=receipt.outputs.filter(row=>row.projection==='result'&&row.site===published.site)
  assert.equal(full.length,2);assert.notEqual(full[0]!.instance,full[1]!.instance)
  const bindings=receipt.sourceObservation.bindings.filter(row=>row.binding.members.join('.')==='cutting.upperLine')
  assert.equal(bindings.length,2)
  assert.notEqual(bindings[0]!.origin.instance,bindings[1]!.origin.instance)
  assert.equal(validDemand(plan,{...receipt,sourceObservation:{...receipt.sourceObservation,bindings:receipt.sourceObservation.bindings.map(row=>row===bindings[0]?{...row,origin:bindings[1]!.origin}:row)}},'test',observed.canvasGeometry,JSON.parse(observed.json)),false)
  const stale=await fixture('Hand.ts',true,{'Hand.ts':sequential.replace('cutting.upperLine=','cutting.upperLine = ')},true)
  assert.equal(validDemand(stale.selective!,receipt,'test',observed.canvasGeometry,JSON.parse(observed.json)),false)
  for(const observe of [false,true])await assert.rejects(fixture('Hand.ts',true,{'Hand.ts':sequential.replace('first.cutting.upperLine','first.cutting.missing')},observe),/Unsupported selective/)
  const bad=sequential.replace('point(88,0)','point(1/0,0)')
  const coldPrepared=await fixture('Hand.ts',true,{'Hand.ts':bad},true),coldResult=await run(coldPrepared)
  assert.equal(coldResult.status,'success',coldResult.diagnostic)
  assert.equal(coldResult.calls.length,10)
  assert.deepEqual(coldResult.canvasGeometry,observed.canvasGeometry)
  assert.equal((await run(await fixture('Hand.ts',false,{'Hand.ts':bad}))).status,'error')
})

test('sequential whole named box uses authored order and genuine mixed Point/Path members without duplicated work',async()=>{
  const source=`type Box={ [name:string]:Point|Path|Box }
  const Hand=definePart({draw:()=>{
    const cutting:Box={}
    cutting.base=point(0,0)
    const hidden=offset(cutting.base,5,7)
    cutting.sideLine=segment(cutting.base,hidden)
    cutting.twin=point(0,0)
    cutting.nested={}
    cutting.nested.tip=offset(cutting.twin,2,3)
    return {drawing:{cutting},refs:{cutting}}
  }})
  export const view=canvas({draw:()=>Hand({})})`
  const pattern=await fixture('Hand.ts',true,{'Hand.ts':source},true),result=await run(pattern)
  const eager=await run(await fixture('Hand.ts',false,{'Hand.ts':source}))
  assert.equal(result.status,'success',result.diagnostic);assert.equal(eager.status,'success',eager.diagnostic)
  assert.deepEqual(result.canvasGeometry,eager.canvasGeometry)
  assert.deepEqual(result.calls.map(c=>c.op),['point','offset','segment','point','offset'])
  assert.ok(pattern.selective&&result.demand&&validDemand(pattern.selective,result.demand,'test',result.canvasGeometry,JSON.parse(result.json)))
  assert.deepEqual(result.canvasGeometry.map(row=>row.path.join('.')),['cutting.base','cutting.sideLine','cutting.sideLine.start','cutting.sideLine.end','cutting.twin','cutting.nested.tip'])
  assert.ok(pattern.selective.sequentialMembers?.some(row=>row.members.join('.')==='nested.tip'&&row.kind==='point'))
  const a=result.demand.outputs[0]!,b=result.demand.outputs[4]!
  assert.notEqual(a.site,b.site)
})

test('sequential named member proof refuses dynamic or ambiguous mutation, escape and premature reads',async()=>{
  const prefix=`const Hand=definePart({draw:()=>{
    const cutting:Record<string,Path>={}
    const a=point(0,0),b=point(1,0)
    cutting.sideLine=segment(a,b)
  `
  const suffix=`return {drawing:{cutting},refs:{cutting}} }})
  export const view=canvas({draw:()=>Hand({})})`
  for(const extra of [
    'cutting.sideLine=segment(b,a);',
    'const name="later";cutting[name]=segment(a,b);',
    'const alias=cutting;alias.other=segment(a,b);',
    'if (true) cutting.other=segment(a,b);',
    'for (let i=0;i<1;i++) cutting.other=segment(a,b);',
    'delete cutting.sideLine;',
    'const before=cutting.later;cutting.later=segment(a,b);',
    'const missing=cutting.never;',
    'cutting.__proto__=segment(a,b);',
    'const identity=(x:Record<string,Path>)=>x;const escape=identity(cutting);',
    'const strings:Record<string,string>={};strings.value="unsupported";',
    'type Fake<T>=Record<string,T>;const fake={} as Fake<Path>;fake.value=segment(a,b);',
    'const fake={} as unknown as Record<string,Path>;fake.value=segment(a,b);',
    'const nonempty={x:segment(a,b)} as Record<string,Path>;nonempty.y=segment(a,b);'
  ])await assert.rejects(fixture('Hand.ts',true,{'Hand.ts':prefix+extra+suffix},true),/Unsupported selective|Unsupported sequential/)
})

test('Named numeric data is needed-only outside selected drawing; mixed selected paths fail explicitly',async()=>{
  const part=`import type {Named} from '@nuinuicad/sdk'
const Body=definePart({draw:()=>{
  const values:Named<number>={}
  const anchors:Named<Point>={}
  const geometry:Named<Path>={}
  const mixed:Named<Point|Path|number>={}
  values.base=3
  values.width=values.base+7
  values.cold=1/0
  anchors.base=point(0,0)
  geometry.line=segment(anchors.base,point(values.width,values.base))
  mixed.tip=point(77,77)
  mixed.width=values.width
  return {drawing:{geometry},refs:{geometry,values,width:values.width,mixed}}
}})`
  const entry=(drawing:string)=>`
const Drawing=definePart({draw:()=>{
  const body=Body({})
  return {drawing:{${drawing}}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const selected=part+entry('line:body.geometry.line,marker:point(body.width,body.values.base??0)')
  const prepared=await fixture('Hand.ts',true,{'Hand.ts':selected},true),r=await run(prepared)
  assert.equal(r.status,'success',r.diagnostic)
  const plan=prepared.selective!,receipt=r.demand!
  const value=JSON.parse(r.json)
  assert.ok(plan.strictNamedDrawing&&validDemand(plan,receipt,'test',r.canvasGeometry,value))
  assert.equal(validDemand(plan,receipt,'test',r.canvasGeometry,{...value,unexpected:12}),false,'a forged successful receipt cannot conceal a scalar drawing leaf')
  assert.equal(validDemand(plan,receipt,'test',r.canvasGeometry,{...value,nested:{unexpected:12}}),false)
  assert.deepEqual(r.calls.map(c=>c.op),['point','point','segment','point'])
  assert.deepEqual(r.canvasGeometry.filter(row=>row.kind==='segment'),[{kind:'segment',path:['line'],start:{x:0,y:0},end:{x:10,y:3}}])
  assert.deepEqual(r.canvasGeometry.find(row=>row.path.join('.')==='marker'),{kind:'point',path:['marker'],point:{x:10,y:3}})
  const numeric=plan.sequentialMembers!.filter(m=>m.kind==='number')
  const width=numeric.find(row=>row.members.join('.')==='width'&&
    (fixtureHeader+selected).slice(row.initializer.start,row.initializer.end)==='values.base+7')!
  const cold=numeric.find(row=>row.members.join('.')==='cold')!
  assert.ok(receipt.reads.some(row=>row.slot===width.slot))
  assert.equal(receipt.reads.some(row=>row.slot===cold.slot),false)
  assert.ok(receipt.sourceObservation!.inspections.some(row=>row.role==='x'&&row.value.kind==='number'&&row.value.value===10))
  const oracle=await run(await fixture('Hand.ts',false,{'Hand.ts':selected.replace('values.cold=1/0','values.cold=123')}))
  assert.equal(oracle.status,'success',oracle.diagnostic);assert.deepEqual(oracle.canvasGeometry,r.canvasGeometry)
  assert.equal((await run(await fixture('Hand.ts',false,{'Hand.ts':selected}))).status,'error')
  // A valid data field is not a drawable. Neither an entire mixed record
  // nor a direct selected data leaf may silently disappear from the result.
  for(const [drawing,path] of [
    ['mixed:body.mixed',['mixed','width']],
    ['nested:{mixed:body.mixed}',['nested','mixed','width']],
    ['literal:{width:body.width,line:body.geometry.line}',['literal','width']],
    ['width:body.values.width',['width']]
  ] as const){
    for(const observe of [false,true]){
      const failed=await run(await fixture('Hand.ts',true,{'Hand.ts':part+entry(drawing)},observe))
      assert.equal(failed.status,'error')
      assert.equal(failed.diagnostic,'Non-drawable selected member: '+JSON.stringify(path))
      assert.equal(failed.demand,undefined)
      assert.equal(failed.calls.some(call=>call.site.startsWith('Hand.ts:'+(fixtureHeader+part+entry(drawing)).indexOf('point(0,0)'))),false)
    }
  }
  // A required *invalid* scalar is not rescued by selective execution.
  const required=await run(await fixture('Hand.ts',true,{'Hand.ts':selected.replace('values.width=values.base+7','values.width=1/0')},true))
  assert.equal(required.status,'error');assert.equal(required.demand,undefined)
})

test('strict selected explicit drawing matches eager and private literal/sequential forms without forcing unselected data',async()=>{
  const root=(scalar:string)=>`
const Drawing=definePart({draw:()=>({
  drawing:{line:segment(point(0,0),point(10,0)),nested:{data:{bad:${scalar}}}}
})})
export const view=canvas({draw:()=>Drawing({})})`
  for(const scalar of ['12','false','"text"','null']){
    for(const selective of [false,true]){
      const result=await run(await fixture('Hand.ts',selective,{'Hand.ts':root(scalar)},selective))
      assert.equal(result.status,'error')
      assert.equal(result.diagnostic,'Non-drawable selected member: '+JSON.stringify(['nested','data','bad']))
      assert.equal(result.demand,undefined)
    }
  }
  const omitted=await run(await fixture('Hand.ts',false,{'Hand.ts':root('undefined')}))
  assert.equal(omitted.status,'error')
  assert.equal(omitted.diagnostic,'Non-drawable selected member: '+JSON.stringify(['nested','data','bad']))
  // The existing private compiler does not admit the ambient undefined
  // identifier. Keep that earlier rejection rather than broaden syntax.
  await assert.rejects(()=>fixture('Hand.ts',true,{'Hand.ts':root('undefined')},true),/Unsupported selective Canvas expression/)
  const sequential=`
import type {Named} from '@nuinuicad/sdk'
const Body=definePart({draw:()=>{
  const data:Named<number>={},cutting:Named<Path>={}
  data.width=12
  cutting.side=segment(point(0,0),point(10,0))
  return {drawing:{nested:{data,cutting}},refs:{width:data.width}}
}})
const Drawing=definePart({draw:()=>{
  const child=Body({})
  return {drawing:{child}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  for(const selective of [false,true]){
    const result=await run(await fixture('Hand.ts',selective,{'Hand.ts':sequential},selective))
    assert.equal(result.status,'error')
    assert.equal(result.diagnostic,'Non-drawable selected member: '+JSON.stringify(['child','nested','data','width']))
    assert.equal(result.demand,undefined)
  }
  const unselected=sequential.replace('return {drawing:{child}}','return {drawing:{selected:point(child.width,0)}}')
  const ordinary=await run(await fixture('Hand.ts',false,{'Hand.ts':unselected}))
  const plan=await fixture('Hand.ts',true,{'Hand.ts':unselected},true),selected=await run(plan)
  assert.equal(ordinary.status,'success',ordinary.diagnostic)
  assert.equal(selected.status,'success',selected.diagnostic)
  assert.deepEqual(selected.canvasGeometry,ordinary.canvasGeometry)
  assert.deepEqual(selected.calls.map(call=>call.op),['point'],'the invalid unselected child drawing must stay completely cold')
  assert.ok(validDemand(plan.selective!,selected.demand!,'test',selected.canvasGeometry,JSON.parse(selected.json)))
})

test('strict selected explicit drawing retains certified Layer publication and rejects fake scalar metadata',async()=>{
  const text=`
import {layer,defaultLayer,inLayer} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
  const cut=layer('cut')
  return {drawing:{shape:inLayer(point(2,3),cut),layers:{cut,base:defaultLayer}}}
}})
export const view=canvas({draw:()=>Drawing({})})`
  const ordinary=await run(await fixture('Hand.ts',false,{'Hand.ts':text}))
  const plan=await fixture('Hand.ts',true,{'Hand.ts':text},true),selected=await run(plan)
  assert.equal(ordinary.status,'success',ordinary.diagnostic)
  assert.equal(selected.status,'success',selected.diagnostic)
  assert.deepEqual(selected.canvasGeometry,ordinary.canvasGeometry)
  let published:readonly {id:string;path:readonly string[]}[]|undefined
  assert.ok(validDemand(plan.selective!,selected.demand!,'test',selected.canvasGeometry,JSON.parse(selected.json),undefined,layer=>{published=layer.layers?.published}))
  assert.deepEqual(published?.map(row=>row.path.join('.')).sort(),['layers.base','layers.cut'])
  const bad=text.replace('layers:{cut,base:defaultLayer}','layers:{fake:{name:"cut"}}')
  for(const selective of [false,true]){
    const result=await run(await fixture('Hand.ts',selective,{'Hand.ts':bad},selective))
    assert.equal(result.status,'error')
    assert.equal(result.diagnostic,'Non-drawable selected member: '+JSON.stringify(['layers','fake','name']))
  }
})

test('ordinary local Named final capture adds no native geometry dispatch over the eager literal equivalent',async()=>{
  const sequential=`import type {Named} from '@nuinuicad/sdk'
const Draw=definePart({draw:()=>{
 const box={lines:{} as Named<Path>,data:{} as Named<number>}
 box.data.width=10
 const base=point(0,0),tip=point(box.data.width,0)
 box.lines.side=segment(base,tip)
 box.lines.upper=segment(box.lines.side.end,offset(tip,0,5))
 return {drawing:{box:box.lines}}
}})
export const view=canvas({draw:()=>Draw({})})`
  const literal=`
const Draw=definePart({draw:()=>{
 const width=10
 const base=point(0,0),tip=point(width,0)
 const side=segment(base,tip)
 const upper=segment(side.end,offset(tip,0,5))
 const box={side,upper}
 return {drawing:{box}}
}})
export const view=canvas({draw:()=>Draw({})})`
  const actual=await run(await fixture('Hand.ts',false,{'Hand.ts':sequential}))
  const oracle=await run(await fixture('Hand.ts',false,{'Hand.ts':literal}))
  assert.equal(actual.status,'success',actual.diagnostic);assert.equal(oracle.status,'success',oracle.diagnostic)
  assert.deepEqual(actual.canvasGeometry,oracle.canvasGeometry)
  assert.deepEqual(actual.calls.map(row=>[row.op,row.native]),oracle.calls.map(row=>[row.op,row.native]))
  assert.deepEqual(actual.calls.map(row=>row.op),['point','point','segment','offset','segment'])
  assert.deepEqual(actual.outside,oracle.outside)
})

test('ordinary finite Named bulk publication reuses the exact eager native dispatch and child instances',async()=>{
  const source=(finite:boolean)=>`import type {Named} from '@nuinuicad/sdk'
const Piece=definePart({draw:()=>{
 const side=segment(point(0,0),point(40,0))
 const upper=segment(side.end,point(40,30))
 const privateMark=segment(point(0,0),point(40,0))
 const cutting={side,upper}${finite?' satisfies Named<Path>':''}
 return {drawing:{cutting,privateMark},refs:{cutting}}
}})
const Draw=definePart({draw:()=>{
 const first=Piece({}),second=Piece({}),hidden=Piece({})
 const alias=second
 const guide=offset(alias.cutting.upper.end,2,3)
 return {drawing:{first,second,guide}}
}})
export const view=canvas({draw:()=>Draw({})})`
  const actual=await run(await fixture('Hand.ts',false,{'Hand.ts':source(true)}))
  const oracle=await run(await fixture('Hand.ts',false,{'Hand.ts':source(false)}))
  assert.equal(actual.status,'success',actual.diagnostic);assert.equal(oracle.status,'success',oracle.diagnostic)
  assert.deepEqual(actual.canvasGeometry,oracle.canvasGeometry)
  assert.deepEqual(actual.calls.map(row=>[row.op,row.native]),oracle.calls.map(row=>[row.op,row.native]))
  assert.deepEqual(actual.outside,oracle.outside)
  assert.equal(actual.calls.filter(row=>row.op==='segment').length,9)
  assert.equal(actual.calls.filter(row=>row.op==='point').length,15)
  assert.equal(actual.calls.filter(row=>row.op==='offset').length,1)
  assert.equal(new Set(actual.calls.filter(row=>row.op==='segment').map(row=>row.instance)).size,3)
})
