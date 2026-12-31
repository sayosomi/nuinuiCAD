import type { captureParts } from './capture-parts.ts'
import assert from 'node:assert/strict'
import { inspectPatternIdentity, preparePattern } from '../src/compiler.ts'
import type { PreparedPattern, WorkerReply } from '../src/contracts.ts'
import { acceptReturnedParts, containsReturnedBody, visibleReturnedBodies } from '../src/returned-parts.ts'
import { createCanvasNavigation } from '../src/canvas-navigation.ts'
import { PatternSession } from '../src/session.ts'

export async function checkReturnedParts(run:(pattern:PreparedPattern,matching?:boolean)=>ReturnType<typeof captureParts>){
  const snapshot={projectId:'returned',revision:'1',dependencies:[],files:[{path:'entry.ts',text:`
import {canvas,definePart,point,segment,arc,group} from '@nuinuicad/sdk'
const Leaf=definePart((_:object)=>({dot:point(1,1)}))
const Empty=definePart((_:object)=>({}))
const Branch=definePart(({input}:{input:ReturnType<typeof point>})=>{
  const child=Leaf({})
  const flat=Leaf({})
  Leaf({})
  const helper=point(99,99)
  const outline=group([flat.dot,helper,group([input,flat.dot])])
  return {outline,input,child,again:child,flat:flat.dot,empty:Empty({})}
})
const Root=definePart((_:object)=>{
  const input=point(1,1),branches=[]
  for(let i=0;i<3;i++)if(i!==1)branches.push(Branch({input}))
  const line=segment(input,point(8,1))
  const combined=group(branches.map(branch=>branch.outline))
  return {combined,branches,input,line,endpoint:line.end,circle:arc(input,4),'branches.0.child':branches[0]!.child}
})
export const view=canvas({draw:()=>Root({})})
`}]}
  const entry={file:'entry.ts',exportName:'view'}
  const authority={...inspectPatternIdentity(snapshot,entry),trusted:true}
  const pattern=await preparePattern(snapshot,entry,authority,{canvasPreview:true})
  const {result,tree,receipt,publication}=await run(pattern)
  assert.equal(result.status,'success')
  assert.ok(tree&&publication&&result.canvasGeometry&&result.sourceOutputs)
  assert.ok(!('returnedParts' in result))
  const different=await run(pattern,false)
  assert.equal(different.result.status,'success')
  if(different.result.status!=='success')throw Error('Expected useful geometry')
  assert.equal(different.tree,undefined)
  assert.equal(different.receipt,undefined)
  assert.deepEqual(different.result.canvasGeometry,result.canvasGeometry)
  const {parts,bodies}=tree
  assert.deepEqual(parts.map(p=>[p.parent,p.start,p.end]),[
    [-1,0,13],[0,0,4],[1,1,2],[1,2,3],[1,4,4],[0,4,8],[5,5,6],[5,6,7],[5,8,8],[0,12,13]
  ])
  assert.deepEqual(bodies.map(b=>b.path),[...['0','1'].flatMap(i=>[
    ['branches',i,'input'],['branches',i,'child','dot'],['branches',i,'again','dot'],['branches',i,'flat']
  ]),['input'],['line'],['endpoint'],['circle'],['branches.0.child','dot']])
  assert.deepEqual(bodies.map(b=>b.owner),[1,2,3,1,5,6,7,5,0,0,0,0,9])
  assert.equal(parts[2]!.object,parts[9]!.object)
  assert.deepEqual(parts[2]!.frames,parts[9]!.frames)
  assert.equal(containsReturnedBody(tree,1,12),false)
  assert.equal(parts[2]!.object,parts[3]!.object)
  assert.deepEqual(parts[2]!.frames,parts[3]!.frames)
  assert.notEqual(parts[2]!.object,parts[6]!.object)
  assert.equal(parts[1]!.frames.at(-1)!.site,parts[5]!.frames.at(-1)!.site)
  assert.deepEqual([parts[1],parts[5]].map(p=>p!.frames.at(-1)!.ordinal),[0,1])
  assert.equal(bodies[0]!.object,bodies[8]!.object)
  assert.equal(bodies[1]!.object,bodies[2]!.object)
  assert.notEqual(bodies[1]!.object,bodies[3]!.object)
  assert.equal(containsReturnedBody(tree,1,2),true)
  assert.equal(containsReturnedBody(tree,2,2),false)
  assert.equal(containsReturnedBody(tree,0,8),false)
  const sites=pattern.sourceSites!,geometry=result.canvasGeometry
  const shown=new Map(geometry.filter(g=>g.kind!=='point').map(g=>[JSON.stringify(g.path),g.path]))
  assert.deepEqual(visibleReturnedBodies(tree,shown).map(b=>b.path),[['line'],['circle']])
  assert.equal(containsReturnedBody(tree,1,0),true)
  assert.ok(geometry.some(g=>g.path.join('.')==='circle.center'))
  const navigation=createCanvasNavigation(sites,result.sourceOutputs,geometry.map(g=>g.path))
  assert.equal(navigation.owningInstance(bodies[0]!.path),undefined)
  assert.deepEqual(navigation.owningInstance(bodies[1]!.path)?.paths,[bodies[1]!.path,bodies[2]!.path,bodies[12]!.path])
  assert.deepEqual(navigation.owningInstance(bodies[3]!.path)?.paths,[bodies[3]!.path])
  const wire=receipt as {rows:[string[],number,number,string|{ordinal:number}[]][];census:string}
  const accept=(raw:unknown,g=geometry)=>acceptReturnedParts(raw,publication,sites,result.value,g)
  assert.deepEqual(accept(wire),tree)
  assert.equal(acceptReturnedParts(wire,publication,{...sites,calls:sites.calls.filter(c=>c.id!==parts[2]!.frames.at(-1)!.site)},result.value,geometry),undefined)
  assert.equal(accept(undefined),undefined)
  assert.equal(accept(wire,geometry.slice(1)),undefined)
  assert.equal(accept(wire,[...geometry,geometry[0]!]),undefined)
  assert.equal(accept({...wire,extra:true}),undefined)
  for(const mutate of [
    (w:typeof wire)=>w.rows.pop(),
    (w:typeof wire)=>w.rows.push(w.rows[1]!),
    (w:typeof wire)=>{w.rows[2]![1]=0},
    (w:typeof wire)=>{w.rows[3]![2]=0},
    (w:typeof wire)=>{const frames=w.rows[1]![3];if(typeof frames!=='string')frames.at(-1)!.ordinal++},
    (w:typeof wire)=>{w.census='x'.repeat(1024*1024+1)}
  ]){
    const bad=structuredClone(wire)
    mutate(bad)
    assert.equal(accept(bad),undefined)
  }
  // Parent labels are not an authority. The actual manifest does not
  // repeat the parent integers; nearest real structural ancestor wins.
  const sibling=structuredClone(wire)
  sibling.rows[2]![1]=0
  assert.equal(accept(sibling),undefined)
  const omitted=structuredClone(wire)
  omitted.rows=omitted.rows.filter((row,i)=>i===0||typeof row[3]==='string')
  for(const row of omitted.rows.slice(1))row[1]=0
  assert.equal(accept(omitted),undefined)
  const alias=structuredClone(wire)
  const first=alias.rows.find(row=>JSON.stringify(row[0])===JSON.stringify(['input']))!
  const last=alias.rows.find(row=>JSON.stringify(row[0])===JSON.stringify(['line','end']))!
  assert.ok(first&&last&&first[2]!==last[2])
  last[2]=first[2]
  const m=JSON.parse(alias.census) as [string,unknown[][],[string[],number,string][]]
  m[2].find(row=>JSON.stringify(row[0])===JSON.stringify(last[0]))![1]=first[2]
  alias.census=JSON.stringify(m)
  assert.equal(accept(alias),undefined)

  // Even identical source, geometry, frames and a current challenge cannot
  // let a generic transport mint the private Worker receipt. An exact old
  // reply, copied reply, or coherent substitute is not a new publication.
  for(const fault of ['replay','substitute','coherent','missing']){
    const session=new PatternSession(()=>authority,()=>({
      async run(...args):Promise<WorkerReply>{
        const challenge=args[6]!
        assert.equal(Object.hasOwn(challenge,'capture'),false)
        const current=structuredClone(wire)
        const sealed=JSON.parse(current.census) as unknown[]
        sealed[0]=challenge.id
        current.census=JSON.stringify(sealed)
        if(fault==='coherent')return {...result,returnedParts:current} as WorkerReply
        return fault==='substitute'?{...result}:result
      },dispose(){}
    }),5000)
    const reply=await session.run(pattern,new Uint8Array([1]),{})
    assert.equal(reply.status,'success')
    assert.equal(session.returnedParts(reply),undefined,fault)
    assert.ok(session.sourceOccurrence(['input']))
    assert.deepEqual(reply.canvasGeometry,result.canvasGeometry)
    session.stop()
  }

  // A real SDK Point can lack construction evidence. The emitted body
  // remains structural, without gaining a Source target. Conversely an
  // untraced Part cannot be silently treated as an ordinary object.
  for(const indirect of [false,true]){
    const partial={...snapshot,revision:indirect?'indirect':'direct',files:[{path:'entry.ts',text:`
import {canvas,definePart,point} from '@nuinuicad/sdk'
const Leaf=definePart((_:object)=>({dot:Reflect.apply(point,undefined,[1,1])}))
const Root=definePart((_:object)=>({marker:point(1,1),leaf:${indirect?'Reflect.apply(Leaf,undefined,[{}])':'Leaf({})'}}))
export const view=canvas({draw:()=>Root({})})
`}]}
    const probe=await run(await preparePattern(partial,entry,{...inspectPatternIdentity(partial,entry),trusted:true},{canvasPreview:true}))
    assert.equal(probe.result.status,'success')
    assert.deepEqual(probe.result.sourceOutputs?.map(o=>o.path),[['marker']])
    assert.deepEqual(probe.result.canvasGeometry?.map(g=>g.path),[['marker'],['leaf','dot']])
    if(indirect)assert.equal(probe.tree,undefined)
    else assert.deepEqual(probe.tree?.bodies.map(body=>body.owner),[0,1])
  }

  // A single empty object emitted many times overflows only membership.
  // The valid geometry and current source table must still be admitted.
  const large={...snapshot,revision:'2',files:[{path:'entry.ts',text:`
import {canvas,definePart,point} from '@nuinuicad/sdk'
const Empty=definePart((_:object)=>({}))
const Root=definePart((_:object)=>({marker:point(2,3),copies:Array(10001).fill(Empty({}))}))
export const view=canvas({draw:()=>Root({})})
`}]}
  const overflow=await run(await preparePattern(large,entry,{...inspectPatternIdentity(large,entry),trusted:true},{canvasPreview:true}))
  assert.equal(overflow.tree,undefined)
  assert.equal(overflow.receipt,undefined)
  assert.equal(overflow.result.status,'success')
  assert.deepEqual(overflow.result.canvasGeometry?.map(g=>g.path),[['marker']])
  assert.deepEqual(overflow.result.sourceOutputs?.map(o=>o.path),[['marker']])
}
