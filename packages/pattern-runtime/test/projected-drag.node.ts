import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { Worker } from 'node:worker_threads'
import { selectedExpressionStep, selectedNumericDragLiteral, inspectPatternIdentity, inspectNumericDragRoster, planNumericDragEdits, preparePattern, verifyNumericDragProposal } from '../src/compiler.ts'
import { PatternSession } from '../src/session.ts'
import {numericWrapperProofFor,numericWrapperGraphCurrent} from '../src/source-sites.ts'
import {proveReusableCanvasParts} from '../src/reuse-proof.ts'
import type { PreparedPattern, WorkerReply } from '../src/contracts.ts'

const wasm=readFileSync(process.env.NUI_GEOMETRY_WASM!)
const entry={file:'entry.ts',exportName:'view'}
// Run only these fixed fixtures in a Node Worker with the browser message
// interface. Exercise the compiler's actual bundled bootstrap and native SDK.
async function evaluate(bundle:string,input:object={},motion?:object,intermediate:readonly object[]=[]){
  const worker=new Worker(`
    const {parentPort,workerData}=require('node:worker_threads')
    globalThis.self={origin:'null',addEventListener(_,receive){
      receive({ports:[parentPort],data:workerData})
    }};
    ${bundle}`,{eval:true,workerData:{wasm,input,exportName:'view',maxResultChars:1000000}})
  const deadline=setTimeout(()=>void worker.terminate(),10000)
  try{
    const receive=()=>new Promise<WorkerReply & {json:string}>((resolve,reject)=>{
      const exit=(code:number)=>reject(Error('Worker exited before reply '+code))
      worker.once('message',reply=>{
        worker.off('error',reject)
        worker.off('exit',exit)
        resolve(reply)
      })
      worker.once('error',reject)
      worker.once('exit',exit)
    })
    let reply=await receive()
    for(const values of motion?[...intermediate,motion]:[]){
      if(reply.status!=='success')break
      const moved=receive()
      worker.postMessage({input:values,maxResultChars:1000000})
      reply=await moved
    }
    if(reply.status!=='success')assert.fail(reply.diagnostic)
    return {...reply,value:JSON.parse(reply.json) as unknown}
  }finally{clearTimeout(deadline);await worker.terminate()}
}

async function admit(pattern:PreparedPattern,reply:WorkerReply,input:object={}){
  const session=new PatternSession(()=>({...pattern,trusted:true}),()=>({run:async()=>reply,dispose(){}}),5000)
  try{
    const result=await session.run(pattern,wasm,input)
    if(result.status!=='success')assert.fail(JSON.stringify(result))
    return result
  }finally{session.stop()}
}

test('actual wrapped Cartesian drag preserves full argument/options and moves only canonical inner values',async()=>{
  for(const variant of [
    {imports:"import {numeric as n} from '@nuinuicad/sdk'\n",callee:'n',files:[]},
    {imports:"import * as CAD from '@nuinuicad/sdk'\nconst n=CAD.numeric\n",callee:'n',files:[]},
    {imports:"import {n} from './numeric-provider.ts'\n",callee:'n',files:[{path:'numeric-provider.ts',text:"export {numeric as n} from '@nuinuicad/sdk'"}]},
    {imports:"import * as CAD from '@nuinuicad/sdk'\n",callee:'CAD.numeric',files:[]}
  ]){
    const x=variant.callee+'((/* keep */3), {step:2,min:0,max:5})',y=variant.callee+'(-4, {min:-5,max:0})'
    const text=variant.imports+`import {canvas,definePart,point,offset} from '@nuinuicad/sdk'
const Root=definePart(()=>{const base=point(10,20);const tip=offset({from:base,dx:${x},dy:${y}});return {tip}})
export const view=canvas({draw:()=>Root({})})`
    const snapshot=(text:string,revision:string)=>({projectId:'numeric-drag',revision,dependencies:[],files:[{path:entry.file,text},...variant.files]})
    const source=snapshot(text,'1'),authority={...inspectPatternIdentity(source,entry),trusted:true}
    const normal=await preparePattern(source,entry,authority,{canvasPreview:true}),before=await admit(normal,await evaluate(normal.bundle))
    const sites=normal.sourceSites,selected=before.sourceOutputs?.[0]
    assert.ok(sites&&selected)
    const proof=numericWrapperProofFor(sites,normal)
    const sources=new Map(source.files.map(file=>[file.path,file.text]))
    assert.ok(proof&&numericWrapperGraphCurrent(proof,sources,entry))
    assert.ok(proveReusableCanvasParts(sources,entry,()=>proof))
    assert.equal(proveReusableCanvasParts(sources,entry,()=>({kind:'numericWrapperProof'})),undefined)
    assert.equal(numericWrapperGraphCurrent(proof,new Map(sources).set('unused.ts','export const changed=1'),entry),false)
    assert.equal(numericWrapperGraphCurrent(proof,sources,{...entry,exportName:'other'}),false)
    const oldPoint=before.canvasGeometry?.find(g=>g.path.join('.')==='tip')
    assert.deepEqual(oldPoint?.kind==='point'?oldPoint.point:undefined,{x:13,y:16})
    const targetCall=sites.calls.find(call=>call.operation==='offset')!,argument=targetCall.arguments.find(a=>a.role==='dx')!
    assert.equal(text.slice(argument.value.start,argument.value.end),x)
    assert.equal(argument.kind,'expression')
    assert.equal(argument.numericMetadata?.value.text,'3')
    const inner=argument.numericMetadata!.value.range,options=argument.numericMetadata!.optionLiterals.max!.range
    assert.equal(selectedNumericDragLiteral(sites,entry.file,text,inner)?.literal.text,'3')
    assert.equal(selectedNumericDragLiteral(sites,entry.file,text,options),undefined)
    assert.equal(selectedNumericDragLiteral(sites,entry.file,text,argument.value),undefined)
    assert.deepEqual(inspectNumericDragRoster(sites,source,entry,authority,before.sourceOutputs!),[['tip']])
    const drag=await preparePattern(source,entry,authority,{numericDrag:{sites,selected}}),target=drag.dragTarget
    assert.ok(target&&drag.reusable)
    assert.deepEqual(target.original,{dx:3,dy:-4})
    assert.deepEqual(target.writable,['dx','dy'])
    assert.ok(target.dx?.wrapper&&target.dy?.wrapper)
    const changed={dx:12,dy:8} // deliberate outside both Source Step ranges
    const moved=await evaluate(drag.bundle,target.original,changed)
    const edits=planNumericDragEdits(target,text,changed)!
    assert.deepEqual(edits.map(edit=>[edit.oldText,edit.newText]),[['3','12'],['-4','8']])
    const next=text.replace('/* keep */3','/* keep */12').replace('(-4, {min:-5,max:0})','(8, {min:-5,max:0})')
    const proposed=snapshot(next,'2'),fresh=await preparePattern(proposed,entry,{...inspectPatternIdentity(proposed,entry),trusted:true},{canvasPreview:true})
    const after=await admit(fresh,await evaluate(fresh.bundle))
    assert.deepEqual(moved.canvasGeometry,after.canvasGeometry)
    const newPoint=after.canvasGeometry?.find(g=>g.path.join('.')==='tip')
    assert.deepEqual(newPoint?.kind==='point'?newPoint.point:undefined,{x:22,y:28})
    assert.ok(fresh.sourceSites&&after.sourceOutputs)
    assert.ok(verifyNumericDragProposal(sites,fresh.sourceSites,target,selected,edits,next,changed,after.sourceOutputs))
    // Identical actual geometric result is insufficient if any wrapper
    // option is changed or a projected table loses compiler custody.
    const tampered=next.replace('max:5','max:6')
    const bad=snapshot(tampered,'3'),badPattern=await preparePattern(bad,entry,{...inspectPatternIdentity(bad,entry),trusted:true},{canvasPreview:true})
    const badResult=await admit(badPattern,await evaluate(badPattern.bundle))
    assert.deepEqual(badResult.canvasGeometry,after.canvasGeometry)
    assert.equal(verifyNumericDragProposal(sites,badPattern.sourceSites!,target,selected,edits,tampered,changed,badResult.sourceOutputs!),false)
    assert.equal(verifyNumericDragProposal(sites,structuredClone(fresh.sourceSites),target,selected,edits,next,changed,after.sourceOutputs),false)
  }
})
test('actual wrapped polar, station, tangent and Bezier edits ignore Source Step bounds only in drag',async()=>{
  for(const variant of [
    {call:'polar(A,n(30,{max:40}),n(5,{max:6}))',next:'polar(A,n(90,{max:40}),n(10,{max:6}))',motion:{angle:90,distance:10}},
    {call:'between(A,B,{ratio:n(0.25,{max:0.3})})',next:'between(A,B,{ratio:n(0.75,{max:0.3})})',motion:{station:0.75}},
    {call:'onLine(line,{distance:n(2,{max:3})})',next:'onLine(line,{distance:n(8,{max:3})})',motion:{station:8}},
    {call:'tangentOffset(line,A,n(3,{max:4}))',next:'tangentOffset(line,A,n(8,{max:4}))',motion:{distance:8,angle:0}},
    {call:'bezier(A,B,{startAngle:90,startLength:n(4,{max:5}),endAngle:270,endLength:3})',next:'bezier(A,B,{startAngle:90,startLength:n(8,{max:5}),endAngle:270,endLength:3})',motion:{angle:90,length:8},bezier:true}
  ]){
    const text=`import {canvas,definePart,point,segment,polar,between,onLine,tangentOffset,bezier,numeric as n} from '@nuinuicad/sdk'
const Root=definePart(()=>{const A=point(0,0),B=point(20,0),line=segment(A,B);const tip=${variant.call};return {tip}})
export const view=canvas({draw:()=>Root({})})`
    const snapshot=(text:string,revision:string)=>({projectId:'numeric-curves',revision,dependencies:[],files:[{path:entry.file,text}]})
    const source=snapshot(text,'1'),authority={...inspectPatternIdentity(source,entry),trusted:true}
    const normal=await preparePattern(source,entry,authority,{canvasPreview:true}),before=await admit(normal,await evaluate(normal.bundle))
    const sites=normal.sourceSites,selected=before.sourceOutputs?.find(o=>o.path.join('.')==='tip'&&o.projection==='result'),inspections=before.sourceInspections
    assert.ok(sites&&selected&&inspections&&before.canvasGeometry&&before.sourceOutputs)
    const drag=await preparePattern(source,entry,authority,{numericDrag:{sites,selected,inspections,
      ...(variant.bezier?{bezier:{handle:'startLength' as const,geometry:before.canvasGeometry,outputs:before.sourceOutputs}}:{})}})
    const target=drag.polarDragTarget??drag.stationDragTarget??drag.tangentDragTarget??drag.bezierDragTarget
    assert.ok(target,variant.call)
    const moved=await evaluate(drag.bundle,target.original,variant.motion)
    const edits=planNumericDragEdits(target,text,variant.motion)
    assert.ok(edits?.length,variant.call)
    const next=text.replace(variant.call,variant.next)
    const proposal=snapshot(next,'2'),fresh=await preparePattern(proposal,entry,{...inspectPatternIdentity(proposal,entry),trusted:true},{canvasPreview:true})
    const after=await admit(fresh,await evaluate(fresh.bundle))
    assert.ok(fresh.sourceSites&&after.sourceOutputs&&after.sourceInspections&&after.canvasGeometry&&moved.canvasGeometry)
    assert.deepEqual(moved.canvasGeometry,after.canvasGeometry,variant.call)
    assert.ok(verifyNumericDragProposal(sites,fresh.sourceSites,target,selected,edits,next,variant.motion,after.sourceOutputs,after.sourceInspections,
      variant.bezier?{geometry:after.canvasGeometry,motion:moved.canvasGeometry}:undefined),variant.call)
  }
})

test('ordinary retained Part uses the same actual SDK literal wrapper without clamping or extra work',async()=>{
  const text=`import {definePart,point,numeric as n} from '@nuinuicad/sdk'
const width=n(3,{max:1})
const Part=definePart(()=>({tip:point(width,n(4,{step:2,max:2}))}))
export function view(){return Part({})}`
  const source={projectId:'numeric-retained',revision:'1',files:[{path:entry.file,text}],dependencies:[]}
  const authority={...inspectPatternIdentity(source,entry),trusted:true}
  const retained=await preparePattern(source,entry,authority),fresh=await preparePattern(source,entry,authority,{forceFresh:true})
  assert.ok(retained.reusable)
  assert.ok(!fresh.reusable)
  const actual=await evaluate(retained.bundle,{},{}),reference=await evaluate(fresh.bundle)
  assert.deepEqual(actual.value,reference.value)
  assert.deepEqual(actual.value,{tip:{x:3,y:4}})
  assert.ok(actual.trace?.some(part=>part.status==='reused'))
})

test('dynamic or unrelated wrapper-looking calls cannot acquire drag authority',async()=>{
  for(const {declaration,call} of [
    {declaration:"const fake=(value:number,_options:object)=>value",call:'fake(3,{step:1})'},
    {declaration:"const options={step:1}",call:'numeric(3,options)'},
    {declaration:'',call:'numeric(3,{step:0})'},
    {declaration:'',call:'numeric(3+1,{step:1})'}
  ]){
    const text=`import {canvas,definePart,point,numeric} from '@nuinuicad/sdk'
${declaration}
const Root=definePart(()=>({tip:point(${call},2+3)}))
export const view=canvas({draw:()=>Root({})})`
    const s={projectId:'numeric-negative',revision:'1',dependencies:[],files:[{path:entry.file,text}]},authority={...inspectPatternIdentity(s,entry),trusted:true}
    const normal=await preparePattern(s,entry,authority,{canvasPreview:true}),before=await admit(normal,await evaluate(normal.bundle))
    assert.ok(normal.sourceSites&&before.sourceOutputs?.[0])
    assert.deepEqual(inspectNumericDragRoster(normal.sourceSites,s,entry,authority,before.sourceOutputs!),[])
    await assert.rejects(preparePattern(s,entry,authority,{numericDrag:{sites:normal.sourceSites,selected:before.sourceOutputs![0]!}}))
  }
})

for(const [call,x] of [
  ['between(line.end,line.start,{ratio:0.25})',5],
  ['between(halves.far.end,halves.near.start,{ratio:0.25})',5],
  ["onLine(halves.near,{ratio:0.25,from:'end'})",2],
  ['onLine(halves.far,{ratio:0.25})',17],
  ['tangentOffset(line,line.start,3)',5],
  ['tangentOffset(halves.far,halves.far.start,3)',13],
  ["tangentOffset({line:pieces.near,base:pieces.near.end,distance:3,curveSide:'convex'})",undefined],
  ["tangentOffset({line:curve,base:curve.start,distance:3,curveSide:'convex'})",undefined],
] as const)test(call,{timeout:30000},async()=>{
  const split=call.includes('halves')||call.includes('pieces')
  const text=`import {canvas,definePart,point,segment,${split?'split,':''}between,onLine,tangentOffset,bezier} from '@nuinuicad/sdk'
const Root=definePart(()=>{
  const line=segment(point(0,0),point(20,0))
  ${call.includes('halves')?'const halves=split(line,point(8,0))':''}
  const curve=bezier(point(0,0),point(10,0),{startAngle:90,startLength:10,endAngle:270,endLength:10})
  ${call.includes('pieces')?'const pieces=split(curve,point(5,7.5))':''}
  const tip=${call}
  return {tip}
})
export const view=canvas({draw:()=>Root({})})`
  const snapshot=(text:string,revision:string)=>({projectId:'3634',revision,dependencies:[],files:[{path:entry.file,text}]})
  const current=snapshot(text,'1'),auth={...inspectPatternIdentity(current,entry),trusted:true}
  const ordinary=await preparePattern(current,entry,auth,{canvasPreview:true})
  const raw=await evaluate(ordinary.bundle)
  const before=await admit(ordinary,raw)
  const sites=ordinary.sourceSites,inspections=before.sourceInspections,selected=before.sourceOutputs?.[0]
  assert.ok(sites&&inspections&&selected)
  assert.deepEqual(selected.path,['tip'])
  const curveSideStep=call.includes('curveSide')
  const eligible=(rows:typeof inspections)=>inspectNumericDragRoster(sites,current,entry,auth,before.sourceOutputs!,rows).length
  assert.equal(eligible(inspections),curveSideStep?0:1)
  const prepared=await preparePattern(current,entry,auth,{numericDrag:{sites,selected,inspections,...(curveSideStep?{curveSideStep:true}:{})}})
  const target=prepared.stationDragTarget??prepared.tangentDragTarget??prepared.curveSideStepTarget
  assert.ok(target)
  assert.equal(target.producers.length,1)
  const motion='station' in target?{station:0.75}:'curveSide' in target?{distance:5}:{distance:5,angle:0}
  const moved=await evaluate(prepared.bundle,target.original,motion)
  const edits=planNumericDragEdits(target,text,motion)
  assert.ok(edits&&edits.length===1)
  const next=text.replace(call,call.replace(/0\.25|3/u,'station' in target?'0.75':'5'))
  const proposal=snapshot(next,'2')
  const fresh=await preparePattern(proposal,entry,{...inspectPatternIdentity(proposal,entry),trusted:true},{canvasPreview:true})
  const after=await admit(fresh,await evaluate(fresh.bundle))
  assert.ok(after.sourceInspections&&after.sourceOutputs&&fresh.sourceSites)
  assert.deepEqual(moved.canvasGeometry,after.canvasGeometry)
  const tip=moved.canvasGeometry?.[0]
  assert.ok(tip?.kind==='point')
  if(x!==undefined)assert.deepEqual(tip.point,{x,y:0})
  else{
    const expected=call.includes('pieces')?{x:5,y:12.5}:{x:-5,y:0}
    assert.ok(Math.hypot(tip.point.x-expected.x,tip.point.y-expected.y)<1e-9)
  }
  const verify=(rows:typeof inspections)=>verifyNumericDragProposal(sites,fresh.sourceSites!,target,selected,edits,next,motion,after.sourceOutputs!,rows)
  assert.ok(verify(after.sourceInspections))
  assert.ok(!verify(inspections))
  assert.equal(planNumericDragEdits(target,text.replace('20,0','21,0'),motion),undefined)

  const producer=target.producers[0]!.id
  const corrupt=(rows:typeof inspections)=>rows.map(row=>row.target.site===producer&&row.role==='result'
    ?{...row,target:{...row.target,frames:row.target.frames.map(f=>({...f,definition:f.definition+1}))}}:row)
  assert.ok(!verify(corrupt(after.sourceInspections)))
  if(curveSideStep){
    await assert.rejects(preparePattern(current,entry,auth,{numericDrag:{sites,selected,inspections:corrupt(inspections),curveSideStep:true}}),/not certified/)
  }else{
    assert.equal(eligible(corrupt(inspections)),0)
    assert.equal(eligible([...inspections,...inspections.filter(row=>row.target.site===producer)]),0)
    assert.equal(eligible(inspections.filter(row=>row.target.site!==producer)),0)
  }
  if(call.startsWith('between(line')){
    const changed=(rows:typeof inspections)=>rows.map(row=>row.target.site===producer&&row.role==='result'&&row.value.kind==='path'
      ?{...row,value:{...row.value,end:{x:21,y:0}}}:row)
    assert.equal(eligible(changed(inspections)),0)
    assert.ok(!verify(changed(after.sourceInspections)))
    const repeated=snapshot(text.replace('const Root=', 'const Edge=definePart(()=>({line:segment(point(0,0),point(20,0))}))\nconst Root=')
      .replace('const line=segment(point(0,0),point(20,0))','const line=Edge({}).line, other=Edge({}).line'),'3')
    const authority={...inspectPatternIdentity(repeated,entry),trusted:true}
    const pattern=await preparePattern(repeated,entry,authority,{canvasPreview:true})
    const result=await admit(pattern,await evaluate(pattern.bundle))
    assert.ok(pattern.sourceSites&&result.sourceInspections&&result.sourceOutputs?.length===1)
    assert.deepEqual(inspectNumericDragRoster(pattern.sourceSites,repeated,entry,authority,result.sourceOutputs,result.sourceInspections),[])
    const swap=(rows:typeof inspections)=>rows.map(row=>row.betweenSources?{...row,betweenSources:[...row.betweenSources].reverse()}:row)
    assert.equal(eligible(swap(inspections)),0)
    assert.ok(!verify(swap(after.sourceInspections)))
  }
  if(call.startsWith('onLine')){
    const incomplete=(rows:typeof inspections)=>rows.filter(row=>row.target.projection===target.origins[0]!.projection||row.target.site!==producer)
    assert.equal(eligible(incomplete(inspections)),0)
    assert.ok(!verify(incomplete(after.sourceInspections)))
    const wrong=(rows:typeof inspections)=>rows.map(row=>row.onLineSource?{...row,onLineSource:{...row.onLineSource,
      projection:row.onLineSource.projection==='near'?'far' as const:'near' as const}}:row)
    assert.equal(eligible(wrong(inspections)),0)
    assert.ok(!verify(wrong(after.sourceInspections)))
  }
  if(call.startsWith('tangentOffset(halves')){
    // The cut points have equal coordinates but different SDK identities.
    const substitute=(rows:typeof inspections,replaceId:boolean)=>{
      const near=rows.find(r=>r.target.projection==='near'&&r.role==='result')!
      return rows.map(row=>row.tangentMotion?{...row,tangentMotion:{...row.tangentMotion,base:{
        ...row.tangentMotion.base,projection:'near.end' as const,...(replaceId?{splitId:near.splitEndpoints!.end}:{})
      }}}:row)
    }
    assert.equal(eligible(substitute(inspections,false)),0)
    assert.ok(!verify(substitute(after.sourceInspections,false)))
    assert.ok(!verify(substitute(after.sourceInspections,true)))
    const forged=substitute(inspections,true)
    const refused=await admit(ordinary,{...raw,sourceInspections:forged})
    assert.equal(refused.sourceInspections,undefined)
    // Even bypassing the session's independent use ledger, the actual
    // transient evaluation must reject capture of the other cut point.
    const changed=await preparePattern(current,entry,auth,{numericDrag:{sites,selected,inspections:forged}})
    await assert.rejects(evaluate(changed.bundle,target.original),/Tangent construction changed/)
  }
})

for(const [call,side,next] of [
  ["tangentOffset({line,base:line.start,distance:3*5,curveSide:/* keep */'convex'})",'convex','concave'],
  ['tangentOffset(line,line.start,{curveSide:/* keep */"concave",distance:3*5})','concave','convex'],
] as const)test('choice Step '+call,{timeout:30000},async()=>{
  const text=`import {canvas,definePart,point,bezier,tangentOffset} from '@nuinuicad/sdk'
const Root=definePart(()=>{
  const line=bezier(point(0,0),point(10,0),{startAngle:90,startLength:10,endAngle:270,endLength:10})
  const tip=${call}
  return {tip}
})
export const view=canvas({draw:()=>Root({})})`
  const snapshot=(text:string,revision:string)=>({projectId:'3634',revision,dependencies:[],files:[{path:entry.file,text}]})
  const current=snapshot(text,'1'),auth={...inspectPatternIdentity(current,entry),trusted:true}
  const ordinary=await preparePattern(current,entry,auth,{canvasPreview:true})
  const before=await admit(ordinary,await evaluate(ordinary.bundle))
  const sites=ordinary.sourceSites,inspections=before.sourceInspections,selected=before.sourceOutputs?.[0]
  assert.ok(sites&&inspections&&selected)
  assert.deepEqual(inspectNumericDragRoster(sites,current,entry,auth,before.sourceOutputs!,inspections),[])
  const request={sites,selected,inspections,curveSideStep:'choice' as const}
  const prepared=await preparePattern(current,entry,auth,{numericDrag:request})
  const target=prepared.curveSideStepTarget
  assert.ok(target&&'choice' in target)
  assert.deepEqual(target.original,{distance:15,curveSide:side})
  const motion={distance:15,curveSide:next}
  assert.deepEqual(planNumericDragEdits(target,text,target.original),[])
  assert.equal(planNumericDragEdits(target,text+' ',motion),undefined)
  assert.equal(planNumericDragEdits(target,text,{...motion,distance:16}),undefined)
  await assert.rejects(evaluate(prepared.bundle,target.original,{...motion,distance:16}),/Invalid numeric drag input|fixed operand changed/)
  await assert.rejects(evaluate(prepared.bundle,target.original,{...motion,curveSide:'other'}),/Invalid curve-side Step/)
  const moved=await evaluate(prepared.bundle,target.original,motion)
  const edits=planNumericDragEdits(target,text,motion),start=text.indexOf(side)-1,end=start+side.length+2
  assert.ok(edits)
  assert.deepEqual(edits,[{file:entry.file,range:{start,end},oldText:text.slice(start,end),newText:text.slice(start,end).replace(side,next)}])
  const changed=text.replace(side,next),proposal=snapshot(changed,'2')
  const fresh=await preparePattern(proposal,entry,{...inspectPatternIdentity(proposal,entry),trusted:true},{canvasPreview:true})
  const after=await admit(fresh,await evaluate(fresh.bundle))
  assert.ok(after.sourceInspections&&after.sourceOutputs&&fresh.sourceSites)
  assert.deepEqual(moved.canvasGeometry,after.canvasGeometry)
  const tip=moved.canvasGeometry?.[0]
  assert.ok(tip?.kind==='point'&&Math.abs(tip.point.x-(next==='convex'?-15:15))<1e-9)
  const verify=(rows:typeof inspections)=>verifyNumericDragProposal(sites,fresh.sourceSites!,target,selected,edits,changed,motion,after.sourceOutputs!,rows)
  assert.ok(verify(after.sourceInspections))
  assert.ok(!verify(inspections))
  assert.ok(!verify(after.sourceInspections.map(r=>r.role==='curveSide'?{...r,value:{kind:'choice',value:side}}:r)))
  assert.ok(!verify(after.sourceInspections.map(r=>r.curveSideInputs?{...r,curveSideInputs:{...r.curveSideInputs,base:r.curveSideInputs.line}}:r)))
})

for(const reversed of [false,true])test('choice Step on an extracted cubic path '+(reversed?'reversed':'forward'),{timeout:30000},async()=>{
  const text=`import {canvas,definePart,point,bezier,extract,reverse,tangentOffset} from '@nuinuicad/sdk'
const Root=definePart(()=>{
  const curve=bezier(point(0,0),point(8,0),{startAngle:90,startLength:4,endAngle:270,endLength:4})
  ${reversed?'const clipped=extract(curve,point(1.25,2.25),point(6.75,2.25))\n  const line=reverse(clipped)':'const line=extract(curve,point(1.25,2.25),point(6.75,2.25))'}
  const base=point(4,3)
  const tip=tangentOffset({line,base,distance:1,curveSide:'convex'})
  return {tip}
})
export const view=canvas({draw:()=>Root({})})`
  const snapshot=(text:string,revision:string)=>({projectId:'3634-extracted-curve-side',revision,dependencies:[],files:[{path:entry.file,text}]})
  const current=snapshot(text,'1'),auth={...inspectPatternIdentity(current,entry),trusted:true}
  const ordinary=await preparePattern(current,entry,auth,{canvasPreview:true})
  const before=await admit(ordinary,await evaluate(ordinary.bundle))
  const sites=ordinary.sourceSites,inspections=before.sourceInspections,selected=before.sourceOutputs?.[0]
  assert.ok(sites&&inspections&&selected)
  const original=before.canvasGeometry?.[0]
  assert.ok(original?.kind==='point'&&Math.abs(original.point.x-4)<1e-8&&Math.abs(original.point.y-4)<1e-8)
  const prepared=await preparePattern(current,entry,auth,{numericDrag:{sites,selected,inspections,curveSideStep:'choice'}})
  const target=prepared.curveSideStepTarget
  assert.ok(target&&'choice' in target)
  assert.deepEqual(target.original,{distance:1,curveSide:'convex'})
  const motion={distance:1,curveSide:'concave' as const}
  const moved=await evaluate(prepared.bundle,target.original,motion)
  const tip=moved.canvasGeometry?.[0]
  assert.ok(tip?.kind==='point'&&Math.abs(tip.point.x-4)<1e-8&&Math.abs(tip.point.y-2)<1e-8)
  const edits=planNumericDragEdits(target,text,motion)
  assert.ok(edits&&edits.length===1&&edits[0]!.oldText==="'convex'"&&edits[0]!.newText==="'concave'")
  const changed=text.replace("'convex'","'concave'"),proposal=snapshot(changed,'2')
  const fresh=await preparePattern(proposal,entry,{...inspectPatternIdentity(proposal,entry),trusted:true},{canvasPreview:true})
  const after=await admit(fresh,await evaluate(fresh.bundle))
  assert.ok(after.sourceInspections&&after.sourceOutputs&&fresh.sourceSites)
  assert.deepEqual(moved.canvasGeometry,after.canvasGeometry)
  assert.ok(verifyNumericDragProposal(sites,fresh.sourceSites,target,selected,edits,changed,motion,after.sourceOutputs,after.sourceInspections))
})

const expressionSource=(formula:string,offset=false)=>`import {canvas,definePart,point,offset} from '@nuinuicad/sdk'
const Root=definePart(()=>{
  const tip=${offset?'offset(point(5,0),'+formula+',0)':'point({x:'+formula+',y:0})'}
  return {tip}
})
export const view=canvas({draw:()=>Root({})})`
function expressionSnapshot(text:string,revision='1'){
  const snapshot={projectId:'3634',revision,dependencies:[],files:[{path:entry.file,text}]}
  return {snapshot,authority:{...inspectPatternIdentity(snapshot,entry),trusted:true}}
}

for(const [formula,leaf,replacement,dx,expected,offset=false] of [
  ['1 + 2','2','3',3,4],
  ['3 * (/*keep*/ 2)','2','3',3,9,true],
  ['10 - 2','2','3',3,7],
  ['2 * -1','-1','0',0,0],
  ['1-0','0','(-1)',-1,2],
  ['(-0) + 2','-0','-1',-1,1],
  ['-1 * 1','1','0',0,-0],
  ['2 * 2','2','66',66,132],
] as const)test('expression Step '+formula,async()=>{
  const text=expressionSource(formula,offset),{snapshot,authority}=expressionSnapshot(text)
  const normal=await preparePattern(snapshot,entry,authority,{canvasPreview:true})
  const before=await admit(normal,await evaluate(normal.bundle))
  const sites=normal.sourceSites,selected=before.sourceOutputs?.[0]
  assert.ok(sites&&selected)
  const start=text.indexOf(formula)+formula.lastIndexOf(leaf),end=start+leaf.length
  const step=selectedExpressionStep(sites,entry.file,text,{start,end})
  assert.ok(step)
  for(const caret of [start,end])assert.deepEqual(selectedExpressionStep(sites,entry.file,text,{start:caret,end:caret}),step)
  assert.equal(selectedExpressionStep(sites,entry.file,text+' ',{start,end}),undefined)
  assert.equal(selectedExpressionStep(sites,entry.file,text,step.argument),undefined)
  const numericDrag={sites,selected,expressionStep:step}
  if(formula==='1 + 2'){
    await assert.rejects(preparePattern(snapshot,entry,authority,{numericDrag:{...numericDrag,expressionStep:{...step,fileHash:'stale'}}}))
    const pointer=await preparePattern(snapshot,entry,authority,{numericDrag:{sites,selected}})
    assert.deepEqual(pointer.dragTarget?.writable,['dy'])
  }
  const prepared=await preparePattern(snapshot,entry,authority,{numericDrag})
  const target=prepared.dragTarget
  assert.ok(target?.expressionStep)
  assert.ok(Object.is(target.original.dx,Number(leaf)))
  const motion={dx,dy:0},moved=await evaluate(prepared.bundle,target.original,motion,dx===66?Array.from({length:63},(_,i)=>({dx:i+3,dy:0})):[])
  assert.ok(Object.is(moved.consumed,expected))
  const tip=moved.canvasGeometry?.[0]
  assert.ok(tip?.kind==='point'&&tip.point.x===expected+(offset?5:0))
  assert.deepEqual(planNumericDragEdits(target,text,target.original),[])
  const edits=planNumericDragEdits(target,text,motion)
  assert.ok(edits)
  assert.deepEqual(edits,[{file:entry.file,range:{start,end},oldText:leaf,newText:replacement}])
  const changed=text.slice(0,start)+replacement+text.slice(end)
  const proposal=expressionSnapshot(changed,'2')
  const fresh=await preparePattern(proposal.snapshot,entry,proposal.authority,{canvasPreview:true})
  const after=await admit(fresh,await evaluate(fresh.bundle))
  const {sourceOutputs:outputs,sourceInspections:rows,canvasGeometry:geometry}=after
  assert.ok(outputs&&rows&&geometry&&moved.canvasGeometry&&fresh.sourceSites)
  assert.deepEqual(geometry,moved.canvasGeometry)
  const verify=(consumed:number,inputs=rows,results=outputs,frame=geometry)=>verifyNumericDragProposal(sites,fresh.sourceSites!,target,selected,edits,changed,motion,results,inputs,{consumed,stepOperands:moved.stepOperands!,geometry:frame,motion:moved.canvasGeometry!})
  assert.ok(verify(expected))
  const fixedRole=offset?'dy':'y'
  assert.ok(!verify(expected,rows.map(row=>row.role===fixedRole?{...row,value:{kind:'number',value:99}}:row)))
  if(offset)assert.ok(!verify(expected,rows.map(row=>row.role==='from'?{...row,value:{kind:'point',point:{x:100,y:0}}}:row)))
  assert.ok(!verify(expected+1))
  assert.ok(!verify(expected,rows.map(row=>({...row,target:{...row.target,instance:'other'}}))))
  assert.ok(!verify(expected,rows.map(row=>row.role===step.literal.sourceRole?{...row,value:{kind:'number',value:expected+1}}:row)))
  assert.ok(!verify(expected,rows,outputs.map(output=>({...output,instance:'wrong'}))))
  assert.ok(!verify(expected,[]))
  assert.ok(!verify(expected,[...rows,...rows]))
  assert.ok(!verify(expected,rows,[...outputs,...outputs]))
  assert.ok(!verify(expected,rows,outputs,[]))
})

test('expression Step holds dynamic arguments and invalidates nonfinite motion',async()=>{
  const formula='10 / 1',text=expressionSource(formula),{snapshot,authority}=expressionSnapshot(text)
  const normal=await preparePattern(snapshot,entry,authority,{canvasPreview:true})
  const sites=normal.sourceSites,selected=(await evaluate(normal.bundle)).sourceOutputs?.[0]
  assert.ok(sites&&selected)
  const start=text.indexOf(formula)+5
  const expressionStep=selectedExpressionStep(sites,entry.file,text,{start,end:start+1})
  assert.ok(expressionStep)
  const drag=await preparePattern(snapshot,entry,authority,{numericDrag:{sites,selected,expressionStep}})
  await assert.rejects(evaluate(drag.bundle,drag.dragTarget!.original,{dx:0,dy:0}),/finite|number/i)
  for(const operand of ['mutable + 2','getValue() + 2','obj.x + 2','i++ + 2','flag ? 1 : 2','1 ** 2','1 + 12']){
    const source=expressionSource(operand).replace('const tip=', 'let mutable=1,i=1; const getValue=()=>1,obj={x:1},flag=true; const tip='),pos=source.indexOf(operand)+operand.length-1
    const next=expressionSnapshot(source)
    const pattern=await preparePattern(next.snapshot,entry,next.authority,{canvasPreview:true})
    assert.equal(selectedExpressionStep(pattern.sourceSites!,entry.file,source,{start:pos,end:pos+1}),undefined,operand)
  }
})

test('expression Step rejects a shared result and invalid dependent geometry',async()=>{
  for(const shared of [true,false]){
    const text=expressionSource('1 - 2').replace('point,offset','point,offset,arc')
      .replace('return {tip}',shared?'return {tip,also:tip}':'return {tip,line:arc(point(0,0),-tip.x)}')
    const {snapshot,authority}=expressionSnapshot(text)
    const normal=await preparePattern(snapshot,entry,authority,{canvasPreview:true})
    const sites=normal.sourceSites,selected=(await evaluate(normal.bundle)).sourceOutputs?.find(o=>o.path[0]==='tip')
    assert.ok(sites&&selected)
    const start=text.indexOf('1 - 2')+4
    const expressionStep=selectedExpressionStep(sites,entry.file,text,{start,end:start+1})
    assert.ok(expressionStep)
    const drag=await preparePattern(snapshot,entry,authority,{numericDrag:{sites,selected,expressionStep}})
    await assert.rejects(evaluate(drag.bundle,drag.dragTarget!.original,{dx:0,dy:0}),shared?/Ambiguous numeric drag output/:/radius|positive/i)
  }
})

for(const [call,formula,token,role,expected] of [
  ['polar(A,10 + 5,20)','10 + 5','5','angle',16],
  ['polar({from:A,angle:10 + 5,distance:2 + 3})','2 + 3','3','distance',6],
  ['polar(A,15,2 + 3)','2 + 3','3','distance',6],
  ['onLine(L,{distance:2 + 3})','2 + 3','3','distance',6],
  ['between(A,B,{ratio:(1 + 1) / 10})','1 + 1','1','ratio',0.3],
  ["onLine(L,{ratio:(1 + 1) / 10,from:'end'})",'1 + 1','1','ratio',0.3],
  ['between(A,B,{distance:10 + -2 * 2})','10 + -2','-2','distance',8],
  ['onLine(L,{distance:-1 * (1 + -2)})','1 + -2','-2','distance',-0],
  ['polar(A,15,-1 * (1 + -2))','1 + -2','-2','distance',-0],
  ['between(L.start,L.end,{distance:10 / (2 + 2)})','2 + 2','2','distance',2],
  ["onLine(L,4 + 3,'end')",'4 + 3','3','distance',8],
] as const)test('non-Cartesian expression Step selects exact leaf '+call,async()=>{
  const text=`import {canvas,definePart,point,segment,polar,onLine,between} from '@nuinuicad/sdk'
const Sibling=definePart(()=>({mark:point(30,4)}))
const Root=definePart(()=>{
  const A=point(0,0), B=point(20,0), L=segment(A,B)
  const tip=${call}
  return {tip,downstream:segment(tip,B),sibling:Sibling({})}
})
export const view=canvas({draw:()=>Root({})})`
  const {snapshot,authority}=expressionSnapshot(text)
  const normal=await preparePattern(snapshot,entry,authority,{canvasPreview:true})
  const accepted=await admit(normal,await evaluate(normal.bundle))
  const sites=normal.sourceSites,selected=accepted.sourceOutputs?.find(o=>o.path[0]==='tip')
  assert.ok(sites&&selected)
  const start=text.indexOf(formula)+formula.lastIndexOf(token),end=start+token.length
  const step=selectedExpressionStep(sites,entry.file,text,{start,end})
  assert.ok(step)
  assert.equal(step.literal.sourceRole,role)
  assert.deepEqual(step.literal.range,{start,end})
  assert.deepEqual(selectedExpressionStep(sites,entry.file,text,{start,end:start}),step)
  const {sourceUses:uses,sourceInspections:inspections,sourceOutputs:outputs,canvasGeometry:geometry}=accepted
  assert.ok(uses&&inspections&&outputs&&geometry)
  const stepFrame={uses,outputs,geometry}
  const numericDrag={sites,selected,expressionStep:step,inspections,stepFrame}
  const prepared=await preparePattern(snapshot,entry,authority,{numericDrag})
  const target=prepared.polarDragTarget??prepared.stationDragTarget
  assert.ok(target?.stepProof)
  assert.deepEqual(planNumericDragEdits(target,text,target.original),[])
  const value=Number(token)+1,motion={...target.original,[step.literal.role]:value}
  const moved=await evaluate(prepared.bundle,target.original,motion,[{...target.original,[step.literal.role]:value+1}])
  assert.equal(moved.reuseFallback,false)
  assert.ok(moved.trace?.some(t=>t.status==='reused'))
  assert.equal(moved.consumed,expected)
  assert.ok(moved.stepOperands)
  await admit(prepared,moved,motion)
  const altered=moved.stepOperands.map((v,i)=>i===1?v+1:v)
  await assert.rejects(admit(prepared,{...moved,stepOperands:altered},motion),/Invalid Step/)
  assert.equal(planNumericDragEdits(target,text+' ',motion),undefined)
  assert.equal(planNumericDragEdits(target,text,{...motion,[step.literal.role]:Infinity}),undefined)
  if(token.startsWith('-'))assert.equal(selectedExpressionStep(sites,entry.file,text,{start:start+1,end}),undefined)
  assert.equal(selectedExpressionStep(sites,entry.file,text,{start:start-1,end}),undefined)
  const edits=planNumericDragEdits(target,text,motion)
  assert.deepEqual(edits,[{file:entry.file,range:{start,end},oldText:token,newText:String(value)}])
  const changed=text.slice(0,start)+value+text.slice(end)
  const proposal=expressionSnapshot(changed,'2')
  const fresh=await preparePattern(proposal.snapshot,entry,proposal.authority,{canvasPreview:true})
  const after=await admit(fresh,await evaluate(fresh.bundle))
  assert.ok(fresh.sourceSites&&after.sourceOutputs&&after.sourceInspections&&after.canvasGeometry&&moved.canvasGeometry)
  assert.deepEqual(moved.canvasGeometry,after.canvasGeometry)
  assert.notDeepEqual(moved.canvasGeometry,geometry)
  const frames={uses:after.sourceUses,geometry:after.canvasGeometry,motion:moved.canvasGeometry,consumed:Number(expected),stepOperands:moved.stepOperands}
  const verify=(proof=frames,rows=after.sourceInspections)=>verifyNumericDragProposal(sites,fresh.sourceSites!,target,selected,edits,changed,motion,after.sourceOutputs!,rows,proof)
  assert.ok(verify())
  assert.ok(!verify({...frames,consumed:value}))
  assert.ok(!verify({...frames,stepOperands:[expected]}))
  assert.ok(!verify({...frames,motion:geometry}))
  assert.ok(!verify({...frames,uses:frames.uses?.map(u=>u.input?{...u,input:{...u.input,site:'wrong'}}:u)}))
  assert.ok(!verify(frames,[]))
  assert.ok(!verify({...frames,uses:[]}))
  assert.ok(!verify({...frames,stepOperands:altered}))
  assert.ok(!verify({...frames,motion:moved.canvasGeometry.slice(0,1)}))
  assert.ok(!verify(frames,after.sourceInspections.map(row=>row.onLinePath?{...row,onLineSource:{...row.onLineSource!,site:'fake'}}:
    row.betweenSources?{...row,betweenSources:[...row.betweenSources].reverse()}:
    row.role==='from'&&row.value.kind==='point'?{...row,value:{kind:'point',point:{x:1,y:0}}}:row)))
  if(Object.is(expected,-0))assert.ok(!verify({...frames,consumed:0}))
  if(role==='angle'){
    await assert.rejects(preparePattern(snapshot,entry,authority,{numericDrag:{...numericDrag,expressionStep:{...step,fileHash:'stale'}}}))
    await assert.rejects(preparePattern(snapshot,entry,authority,{numericDrag:{...numericDrag,expressionStep:{...step,literal:{...step.literal,value:100}}}}))
    await assert.rejects(evaluate(prepared.bundle,target.original,{...motion,distance:21}),/Invalid numeric drag input/)
    const pointer=await preparePattern(snapshot,entry,authority,{numericDrag:{sites,selected,inspections}})
    assert.deepEqual(pointer.polarDragTarget?.writable,['distance'])
  }
  await assert.rejects(preparePattern(snapshot,entry,authority,{numericDrag:{...numericDrag,stepFrame:{...stepFrame,outputs:[...outputs,selected]}}}))
})

for(const call of ['polar(A,0,1 + 2)','between(A,B,{distance:1 + 2})','onLine(L,{distance:1 + 2})',
  'tangentOffset(L,A,1 + 2,90)','bezier(A,B,{startAngle:90,startLength:1 + 2,endAngle:270,endLength:3})']){
  test('non-Cartesian Step rejects a substituted coincident producer '+call,async()=>{
    const text=`import {canvas,definePart,point,segment,polar,onLine,between,tangentOffset,bezier} from '@nuinuicad/sdk'
const Root=definePart(()=>{
  const A=point(0,0), B=point(20,0), C=point(0,0)
  const L=segment(A,B), M=segment(C,B)
  const tip=${call}
  return {tip,other:${call.startsWith('onLine')?'M':'C'}}
})
export const view=canvas({draw:()=>Root({})})`
    const {snapshot,authority}=expressionSnapshot(text)
    const normal=await preparePattern(snapshot,entry,authority,{canvasPreview:true})
    const {sourceOutputs:outputs,sourceUses:uses,sourceInspections:rows,canvasGeometry:geometry}=await admit(normal,await evaluate(normal.bundle))
    const sites=normal.sourceSites,selected=outputs?.find(o=>o.path[0]==='tip'),other=outputs?.find(o=>o.path[0]==='other'&&o.projection==='result')
    assert.ok(sites&&selected&&other&&outputs&&uses&&rows&&geometry)
    const start=text.indexOf('1 + 2'),expressionStep=selectedExpressionStep(sites,entry.file,text,{start,end:start+1})
    assert.ok(expressionStep)
    const replacement=rows.find(r=>r.role==='result'&&r.target.site===other.site)!.target
    assert.ok(replacement.projection==='result')
    const origin={...replacement,projection:'result' as const}
    const inspections=rows.map(row=>row.tangentMotion?{...row,tangentMotion:{...row.tangentMotion,base:origin}}:row.onLineSource?{...row,onLineSource:origin}:
      row.betweenSources?{...row,betweenSources:[origin,row.betweenSources[1]!]}:row)
    const changed=uses.map(u=>u.target.site===selected.site&&u.role!=='end'&&u.role!=='line'?{...u,input:origin}:u)
    const numericDrag={sites,selected,expressionStep,inspections,stepFrame:{outputs,uses:changed,geometry},
      ...(expressionStep.handle?{bezier:{handle:expressionStep.handle,geometry,outputs}}:{})}
    const prepared=await preparePattern(snapshot,entry,authority,{numericDrag})
    const target=prepared.polarDragTarget??prepared.stationDragTarget??prepared.tangentDragTarget??prepared.bezierDragTarget
    assert.ok(target)
    await assert.rejects(evaluate(prepared.bundle,target.original),/origin changed|Station construction changed|Tangent construction changed|Bezier anchor changed/)
  })
}

test('non-Cartesian Step rejects dynamic arithmetic and nonfinite intermediate motion',async()=>{
  for(const formula of ['2 + A.x','2 ** 3','1 / (2 / 1)','2 + 1e999','2 + 3','2 + 4']){
    const text=expressionSource('0').replace('point,offset','point,offset,polar')
      .replace('const tip=point({x:0,y:0})','const A=point(0,0), tip=polar(A,0,'+formula+')')
    const source=formula==='2 + 3'?text+'\nconst invalid:string=1':formula==='2 + 4'?text.replace('polar(A,0,','polar(A,A.x,'):text
    const {snapshot,authority}=expressionSnapshot(source)
    const normal=await preparePattern(snapshot,entry,authority,{canvasPreview:true})
    const sites=normal.sourceSites,start=source.indexOf(formula)+(formula.includes('/')?9:0)
    assert.ok(sites)
    const expressionStep=selectedExpressionStep(sites,entry.file,source,{start,end:start+1})
    if(!formula.includes('/')){assert.equal(expressionStep,undefined);continue}
    const {sourceOutputs:outputs,sourceUses:uses,sourceInspections:inspections,canvasGeometry:geometry}=await admit(normal,await evaluate(normal.bundle))
    const selected=outputs?.[0]
    assert.ok(expressionStep&&outputs&&selected&&uses&&inspections&&geometry)
    const prepared=await preparePattern(snapshot,entry,authority,{numericDrag:{sites,selected,expressionStep,inspections,stepFrame:{outputs,uses,geometry}}})
    await assert.rejects(evaluate(prepared.bundle,prepared.polarDragTarget!.original,{angle:0,distance:0}),/Step operand must be a finite number/)
  }
})

for(const [call,formula,token,role,expected] of [
  ['tangentOffset({line:L,base:A,angle:89 + 1,distance:10})','89 + 1','1','angle',91],
  ['tangentOffset({line:L,base:A,angle:90,distance:2 + 3})','2 + 3','3','distance',6],
  ['bezier(A,B,{startAngle:89 + 1,startLength:2,endAngle:270,endLength:3})','89 + 1','1','startAngle',91],
  ['bezier(A,B,{startAngle:90,startLength:2 + 3,endAngle:270,endLength:3})','2 + 3','3','startLength',6],
  ['bezier(A,B,{startAngle:90,startLength:2,endAngle:269 + 1,endLength:3})','269 + 1','1','endAngle',271],
  ['bezier(A,B,{startAngle:90,startLength:2,endAngle:270,endLength:2 + 3})','2 + 3','3','endLength',6],
  ['tangentOffset(L,L.start,2 * 5,90 + -0)','90 + -0','-0','angle',91],
  ['bezier(A,B,{startAngle:180 / 2,startLength:5 + -0,endAngle:3 * 90,endLength:4 - 1})','5 + -0','-0','startLength',6],
] as const)test('tangent or Bezier expression Step selects exact leaf '+call,async()=>{
  const text=`import {canvas,definePart,point,segment,tangentOffset,bezier,onLine} from '@nuinuicad/sdk'
const Sibling=definePart(()=>({mark:point(30,4)}))
const Root=definePart(()=>{
  const A=point(0,0), B=point(20,0), L=segment(A,B)
  const tip=${call}
  return {tip,downstream:${call.startsWith('bezier')?'onLine(tip,{ratio:0.4})':'segment(tip,B)'},sibling:Sibling({})}
})
export const view=canvas({draw:()=>Root({})})`
  const {snapshot,authority}=expressionSnapshot(text)
  const normal=await preparePattern(snapshot,entry,authority,{canvasPreview:true})
  const accepted=await admit(normal,await evaluate(normal.bundle))
  const sites=normal.sourceSites,selected=accepted.sourceOutputs?.find(o=>o.path[0]==='tip')
  assert.ok(sites&&selected)
  const start=text.indexOf(formula)+formula.lastIndexOf(token),end=start+token.length
  const step=selectedExpressionStep(sites,entry.file,text,{start,end})
  assert.ok(step)
  assert.equal(step.literal.sourceRole,role)
  assert.deepEqual(step.literal.range,{start,end})
  assert.deepEqual(selectedExpressionStep(sites,entry.file,text,{start:end,end}),step)
  assert.equal(selectedExpressionStep(sites,entry.file,text,{start:start-1,end}),undefined)
  const {sourceUses:uses,sourceInspections:inspections,sourceOutputs:outputs,canvasGeometry:geometry}=accepted
  assert.ok(uses&&inspections&&outputs&&geometry)
  const stepFrame={uses,outputs,geometry}
  const pointerRequest={sites,selected,inspections,...(step.handle?{bezier:{handle:step.handle,geometry,outputs}}:{})}
  const numericDrag={...pointerRequest,stepFrame,expressionStep:step}
  const prepared=await preparePattern(snapshot,entry,authority,{numericDrag})
  const target=prepared.tangentDragTarget??prepared.bezierDragTarget
  assert.ok(target?.stepProof)
  if(token==='-0'){
    assert.ok(Object.is(step.literal.role==='angle'?target.original.angle:'length' in target.original?target.original.length:undefined,-0))
    await assert.rejects(preparePattern(snapshot,entry,authority,{numericDrag:pointerRequest}),/not certified/)
  }else{
    const pointer=await preparePattern(snapshot,entry,authority,{numericDrag:pointerRequest})
    assert.equal((pointer.tangentDragTarget??pointer.bezierDragTarget)?.writable.some(key=>key===step.literal.role),false)
  }
  const leaf=Number(token)+1,motion={...target.original,[step.literal.role]:leaf}
  const moved=await evaluate(prepared.bundle,target.original,motion,[{...motion,[step.literal.role]:leaf+1}])
  assert.equal(moved.reuseFallback,false)
  assert.ok(moved.trace?.some(t=>t.status==='reused'))
  assert.equal(moved.consumed,expected)
  assert.ok(moved.stepOperands&&moved.canvasGeometry)
  const baseline={startAngle:90,startLength:2,endAngle:270,endLength:3}
  const endpoint={...baseline,[role]:expected}
  assert.deepEqual(moved.stepOperands,step.handle
    ?[0,0,20,0,endpoint.startAngle,endpoint.startLength,endpoint.endAngle,endpoint.endLength]
    :[0,0,0,role==='angle'?expected:90,role==='distance'?expected:10])
  await admit(prepared,moved,motion)
  const altered=moved.stepOperands.map((v,i)=>i===1?v+1:v)
  await assert.rejects(admit(prepared,{...moved,stepOperands:altered},motion),/Invalid Step/)
  assert.equal(planNumericDragEdits(target,text+' ',motion),undefined)
  const edits=planNumericDragEdits(target,text,motion)
  assert.deepEqual(edits,[{file:entry.file,range:{start,end},oldText:token,newText:String(leaf)}])
  const changed=text.slice(0,start)+leaf+text.slice(end)
  const proposal=expressionSnapshot(changed,'2')
  const fresh=await preparePattern(proposal.snapshot,entry,proposal.authority,{canvasPreview:true})
  const after=await admit(fresh,await evaluate(fresh.bundle))
  assert.ok(fresh.sourceSites&&after.sourceOutputs&&after.sourceInspections&&after.canvasGeometry)
  assert.deepEqual(moved.canvasGeometry,after.canvasGeometry)
  assert.notDeepEqual(moved.canvasGeometry.find(g=>g.path[0]==='downstream'),geometry.find(g=>g.path[0]==='downstream'))
  const frames={uses:after.sourceUses,geometry:after.canvasGeometry,motion:moved.canvasGeometry,consumed:Number(expected),stepOperands:moved.stepOperands}
  const verify=(proof=frames)=>verifyNumericDragProposal(sites,fresh.sourceSites!,target,selected,edits,changed,motion,after.sourceOutputs!,after.sourceInspections,proof)
  assert.ok(verify())
  assert.ok(!verify({...frames,consumed:leaf}))
  assert.ok(!verify({...frames,stepOperands:altered}))
  assert.ok(!verify({...frames,motion:geometry}))
  assert.ok(!verify({...frames,uses:[]}))
  await assert.rejects(preparePattern(snapshot,entry,authority,{numericDrag:{...numericDrag,expressionStep:{...step,fileHash:'stale'}}}))
  await assert.rejects(preparePattern(snapshot,entry,authority,{numericDrag:{...numericDrag,stepFrame:{...stepFrame,outputs:[...outputs,selected]}}}))
})

for(const call of [
  'tangentOffset(L,A,1 + 2,A.x)',
  'tangentOffset({line:curve,base:curve.start,distance:1 + 2,curveSide:"convex"})',
  'bezier(A,B,{startAngle:1 + 2,startLength:2,endAngle:B.x,endLength:3})',
  'bezier(A,B,{startAngle:1 + 2,startLength:2,endAngle:270,endLength:3,intermediates:[{point:C,angle:45,incoming:1,outgoing:2}]})',
])test('endpoint Step excludes unsupported operands '+call,async()=>{
  const text=`import {canvas,definePart,point,segment,tangentOffset,bezier} from '@nuinuicad/sdk'
const Root=definePart(()=>{
  const A=point(0,0), B=point(20,0), L=segment(A,B), C=point(10,4)
  const curve=bezier(A,B,{startAngle:90,startLength:2,endAngle:270,endLength:3})
  return {tip:${call}}
})
export const view=canvas({draw:()=>Root({})})`
  const {snapshot,authority}=expressionSnapshot(text)
  const {sourceSites}=await preparePattern(snapshot,entry,authority,{canvasPreview:true})
  assert.ok(sourceSites&&!sourceSites.hasAuthorDiagnostics)
  const start=text.indexOf('1 + 2')
  assert.equal(selectedExpressionStep(sourceSites,entry.file,text,{start,end:start+1}),undefined)
})

for(const call of [
  'tangentOffset(halves.near,A,1 + 2,90)',
  'bezier(halves.near.start,B,{startAngle:90,startLength:1 + 2,endAngle:270,endLength:3})',
  'tangentOffset(L,A,1 / (2 / 1),90)',
  'bezier(A,B,{startAngle:90,startLength:1 / (2 / 1),endAngle:270,endLength:3})',
])test('endpoint Step rejects split origins or nonfinite intermediates '+call,async()=>{
  const text=`import {canvas,definePart,point,segment,tangentOffset,bezier,split} from '@nuinuicad/sdk'
const Root=definePart(()=>{
  const A=point(0,0), B=point(20,0), L=segment(A,B)
  const halves=split(L,point(8,0))
  return {tip:${call}}
})
export const view=canvas({draw:()=>Root({})})`
  const {snapshot,authority}=expressionSnapshot(text)
  const normal=await preparePattern(snapshot,entry,authority,{canvasPreview:true})
  const {sourceOutputs:outputs,sourceUses:uses,sourceInspections:inspections,canvasGeometry:geometry}=await admit(normal,await evaluate(normal.bundle))
  const selected=outputs?.[0],sites=normal.sourceSites
  assert.ok(selected&&sites&&outputs&&uses&&inspections&&geometry)
  const start=call.includes('halves')?text.indexOf('1 + 2'):text.indexOf('2 / 1')+4
  const step=selectedExpressionStep(sites,entry.file,text,{start,end:start+1})
  assert.ok(step)
  const numericDrag={sites,selected,inspections,expressionStep:step,stepFrame:{uses,outputs,geometry},
    ...(step.handle?{bezier:{handle:step.handle,geometry,outputs}}:{})}
  if(call.includes('halves')){
    await assert.rejects(preparePattern(snapshot,entry,authority,{numericDrag}),/not certified/)
    return
  }
  const prepared=await preparePattern(snapshot,entry,authority,{numericDrag})
  const target=prepared.tangentDragTarget??prepared.bezierDragTarget
  assert.ok(target)
  await assert.rejects(evaluate(prepared.bundle,target.original,{...target.original,[step.literal.role]:0}),/Step operand must be a finite number/)
})

for(const call of [
  'tangentOffset(L,A,2 + 3,90)',
  'bezier(A,B,{startAngle:90,startLength:2 + 3,endAngle:270,endLength:3})',
])test('expression Step refuses shared outputs '+call,async()=>{
  const text=`import {canvas,definePart,point,segment,tangentOffset,bezier} from '@nuinuicad/sdk'
const Root=definePart(()=>{
  const A=point(0,0), B=point(20,0), L=segment(A,B)
  const tip=${call}
  return {tip,other:tip}
})
export const view=canvas({draw:()=>Root({})})`
  const {snapshot,authority}=expressionSnapshot(text)
  const normal=await preparePattern(snapshot,entry,authority,{canvasPreview:true})
  const {sourceOutputs:outputs,sourceUses:uses,sourceInspections:inspections,canvasGeometry:geometry}=await admit(normal,await evaluate(normal.bundle))
  const selected=outputs?.[0],sites=normal.sourceSites,start=text.indexOf('2 + 3')
  assert.ok(selected&&sites&&outputs&&uses&&inspections&&geometry)
  assert.equal(outputs.filter(o=>o.site===selected.site&&o.projection==='result').length,2)
  const step=selectedExpressionStep(sites,entry.file,text,{start,end:start+1})
  assert.ok(step)
  const numericDrag={sites,selected,inspections,expressionStep:step,stepFrame:{uses,outputs,geometry},
    ...(step.handle?{bezier:{handle:step.handle,geometry,outputs}}:{})}
  await assert.rejects(preparePattern(snapshot,entry,authority,{numericDrag}),/not certified/)
})
