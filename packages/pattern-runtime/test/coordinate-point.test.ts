// @vitest-environment node
import assert from 'node:assert/strict'
import { test } from 'vitest'
import { inspectPatternIdentity, planCoordinatePointCreation, prepareCoordinatePointCreation, preparePattern, type CoordinatePointInsertionAnchor } from '../src/compiler.ts'

const entry={file:'entry.ts',exportName:'view'}
const empty={outputs:[],geometry:[],uses:[]}
async function fixture(text:string){
  const snapshot={projectId:'C53',revision:'3',files:[{path:entry.file,text}],dependencies:[]}
  const authority={...inspectPatternIdentity(snapshot,entry),trusted:true}
  const {sourceSites}=await preparePattern(snapshot,entry,authority,{canvasPreview:true})
  assert.ok(sourceSites)
  return (x=12.125,y=-8,approved=authority,anchor?:CoordinatePointInsertionAnchor)=>planCoordinatePointCreation(sourceSites,snapshot,entry,approved,empty,x,y,anchor)
}

test('C53 preserves CRLF, tabs, comments, alias and semicolons across one declaration and explicit shorthand',async()=>{
  const text=[
    "import {canvas,definePart,point as make} from '@nuinuicad/sdk';",
    'const Root=definePart(()=>{',
    '\tconst P1 = make(1, 1); // keep',
    '\treturn {',
    '\t\t" P ": P1, // alias',
    '\t\t"P2": P1 // keep',
    '\t};',
    '});',
    'export const view=canvas({draw:()=>Root({})});',
  ].join('\r\n')
  const plan=await fixture(text),result=plan()
  assert.ok(result)
  const expected=text.replace('return {','const P3 = make(12.125, -8);\r\n\treturn {')
    .replace('P1 // keep\r\n\t};','P1, // keep\r\n\t\tP3\r\n\t};')
  assert.equal(result.snapshot.files[0]!.text,expected)
  assert.equal(result.edits.reduceRight((s,e)=>{
    assert.equal(s.slice(e.range.start,e.range.end),e.oldText)
    return s.slice(0,e.range.start)+e.newText+s.slice(e.range.end)
  },text),expected)
  assert.equal(plan(Infinity),undefined)
  assert.equal(plan(1,NaN),undefined)
  const stale={...result.before.identity,trusted:true,revision:'4'}
  assert.equal(plan(1,2,stale),undefined)
  assert.equal(plan(1,2,{...result.before.identity,trusted:false}),undefined)
})

test('C53 appends only a direct namespace property on expression returns',async()=>{
  const text=`import * as cad from '@nuinuicad/sdk'
const Root=cad.definePart(()=>({ a: cad.point(2,3) /* end */ }))
export const view=cad.canvas({draw(){return Root({})}})`
  const plan=await fixture(text)
  assert.equal(plan()?.snapshot.files[0]!.text,text.replace(' /* end */ }',', /* end */ P1: cad.point(12.125, -8) }'))
})

test.each([
  ['computed','()=>({["a"]:point(1,2)})'],
  ['spread','()=>({...{a:point(1,2)}})'],
  ['indirect','()=>{const r={a:point(1,2)};return r}'],
  ['shadow','()=>{const point=()=>1;return {a:point()}}'],
  ['multiple returns','()=>{if(true)return {};return {}}'],
  ['repeat','()=>({})','const second=Root({})'],
  ['conditional owner','()=>({})','','true?Root({}):Root({})'],
  ['type-only import','()=>({})','','Root({})','type point'],
])('C53 refuses %s',async(_,callback,other='',draw='Root({})',binding='point')=>{
  const plan=await fixture(`import {canvas,definePart,${binding}} from '@nuinuicad/sdk'
const Root=definePart(${callback})
${other}
export const view=canvas({draw:()=>${draw}})`)
  assert.equal(plan(),undefined)
})

test('C53 refuses a root Part exported to another source or Canvas',async()=>{
  const direct=`import {canvas,definePart,point} from '@nuinuicad/sdk'
export const Root=definePart(()=>({}))
export const view=canvas({draw:()=>Root({})})`
  assert.equal((await fixture(direct))(),undefined)
  const alias=direct.replace('export const Root','const Root')+'\nexport {Root as shared}'
  assert.equal((await fixture(alias))(),undefined)
})


test('C53 exact source caret at blank statement boundary advances after the inserted declaration',async()=>{
  const text=[
    "import {canvas,definePart,point} from '@nuinuicad/sdk';",
    'const Root=definePart(()=>{',
    '\tconst a = point(1, 2);',
    '\t',
    '\tconst b = point(a.x + 1, a.y);',
    '\treturn {a, b};',
    '});',
    'export const view=canvas({draw:()=>Root({})});',
  ].join('\r\n')
  const offset=text.indexOf('\r\n\t\r\n')+3,make=await fixture(text)
  const first=make(3,4,undefined,{file:entry.file,offset})
  assert.ok(first?.nextAnchor)
  const after=first.snapshot.files[0]!.text
  assert.ok(after.includes('const a = point(1, 2);\r\n\tconst P1 = point(3, 4);\r\n\t\r\n\tconst b'))
  assert.equal(after.slice(first.nextAnchor.offset-1,first.nextAnchor.offset+2),'\t\r\n')
  const again=(await fixture(after))(5,6,undefined,first.nextAnchor)
  assert.ok(again?.nextAnchor)
  assert.ok(again.snapshot.files[0]!.text.includes('const P1 = point(3, 4);\r\n\tconst P2 = point(5, 6);\r\n\t\r\n\tconst b'))
  assert.equal(again.snapshot.files[0]!.text.slice(again.nextAnchor.offset-1,again.nextAnchor.offset+2),'\t\r\n')
  for(const invalid of [{file:'different.ts',offset},{file:entry.file,offset:-1},{file:entry.file,offset:Infinity},{file:entry.file,offset:text.length+1}]){
    assert.equal(make(3,4,undefined,invalid),undefined)
  }
})

test.each(['associated','\n\n  const b','a.x + 1','import'])('C53 caret at %s cannot split an existing statement; fallback is before return',async(marker)=>{
  const text=`import {canvas,definePart,point} from '@nuinuicad/sdk'
const Root=definePart(()=>{
  const a = point(1, 2)
  // associated with b

  const b = point(a.x + 1, a.y)
  return {a, b}
})
export const view=canvas({draw:()=>Root({})})`
  const make=await fixture(text)
  const offset=text.indexOf(marker)+(marker==='\n\n  const b'?1:marker==='a.x + 1'?3:0)
  const result=make(3,4,undefined,{file:entry.file,offset})
  assert.ok(result)
  const changed=result.snapshot.files[0]!.text
  assert.ok(changed.includes('// associated with b\n\n  const b = point(a.x + 1, a.y)\n  const P1 = point(3, 4)\n  return'))
  assert.equal(changed.slice(result.nextAnchor!.offset,result.nextAnchor!.offset+6),'return')
})

test('C53 compiler-issued point proposal matches ordinary preparation and retires reused predecessor custody',async()=>{
  const text=`import {canvas,definePart,point,segment} from '@nuinuicad/sdk'
import {width} from './width.ts'
const Root=definePart(()=>{
  const a=point(Math.round(width),0)
  const b=point(10,5)
  const edge=segment(a,b)
  return {a,b,edge}
})
export const view=canvas({draw:()=>Root({})})
const Other=definePart(()=>({other:point(100,100)}))
export const other=canvas({draw:()=>Other({})})`
  const snapshot={projectId:'C53-prepare',revision:'1',files:[{path:entry.file,text},{path:'width.ts',text:'export const width=4.2'}],dependencies:[]}
  const auth=(candidate:typeof snapshot)=>({...inspectPatternIdentity(candidate,entry),trusted:true})
  const authority=auth(snapshot),initial=await preparePattern(snapshot,entry,authority,{canvasPreview:true})
  const first=planCoordinatePointCreation(initial.sourceSites!,snapshot,entry,authority,empty,1,2,undefined,'2')
  assert.ok(first)
  const nextAuthority={...inspectPatternIdentity(first.snapshot,entry),trusted:true}
  await assert.rejects(prepareCoordinatePointCreation({...first},entry,nextAuthority),/stale/)
  await assert.rejects(prepareCoordinatePointCreation(first,entry,{...nextAuthority,revision:'9'}),/not authorized/)
  const mutableBefore=first.before as {identity:typeof first.before.identity}
  const originalIdentity=mutableBefore.identity,other={...entry,exportName:'other'}
  mutableBefore.identity=inspectPatternIdentity(snapshot,other)
  await assert.rejects(prepareCoordinatePointCreation(first,other,{...inspectPatternIdentity(first.snapshot,other),trusted:true}),/stale/)
  for(const changed of [{...originalIdentity,projectId:'foreign'},{...originalIdentity,dependencies:[{name:'foreign',version:'1',fingerprint:'foreign'}]}]){
    mutableBefore.identity=changed
    await assert.rejects(prepareCoordinatePointCreation(first,entry,nextAuthority),/stale/)
  }
  mutableBefore.identity=originalIdentity
  const mutableSnapshot=first.snapshot as {projectId:string}
  mutableSnapshot.projectId='foreign'
  await assert.rejects(prepareCoordinatePointCreation(first,entry,{...inspectPatternIdentity(first.snapshot,entry),trusted:true}),/stale/)
  mutableSnapshot.projectId=snapshot.projectId
  const firstPrepared=await prepareCoordinatePointCreation(first,entry,nextAuthority)
  const firstFresh=await preparePattern(first.snapshot,entry,nextAuthority,{canvasPreview:true})
  assert.deepEqual(firstPrepared,firstFresh)
  const second=planCoordinatePointCreation(firstPrepared.sourceSites!,first.snapshot,entry,nextAuthority,empty,3,4,undefined,'3',first)
  assert.ok(second)
  const finalAuthority={...inspectPatternIdentity(second.snapshot,entry),trusted:true}
  const secondPrepared=await prepareCoordinatePointCreation(second,entry,finalAuthority)
  assert.deepEqual(secondPrepared,await preparePattern(second.snapshot,entry,finalAuthority,{canvasPreview:true}))
  await assert.rejects(prepareCoordinatePointCreation(first,entry,nextAuthority),/stale/)
})

test('explicit draw coordinate creation uses the same exact root authoring proof and leaves refs untouched',async()=>{
  const text=`import {canvas,definePart,point as pt} from '@nuinuicad/sdk'
const Root=definePart({draw:()=>{
  const a=pt(1,2), b=pt(3,4)
  return {drawing:{a},refs:{a,b}}
}})
export const view=canvas({draw:()=>Root({})})`
  const plan=await fixture(text),candidate=plan(5,6)
  assert.ok(candidate)
  assert.equal(candidate.snapshot.files[0]!.text,text.replace('return {drawing:{a}', 'const P1 = pt(5, 6)\n  return {drawing:{a, P1}'))
})

test('explicit draw concise coordinate creation appends only a named drawing field',async()=>{
  const text=`import {canvas,definePart,point} from '@nuinuicad/sdk'
const Root=definePart({draw:()=>({drawing:{a:point(1,2)},refs:{}})})
export const view=canvas({draw:()=>Root({})})`
  const plan=await fixture(text)
  assert.equal(plan(5,6)?.snapshot.files[0]!.text,text.replace('drawing:{a:point(1,2)}','drawing:{a:point(1,2), P1: point(5, 6)}'))
})

test.each([
  '({drawing:{...{a:point(1,2)}},refs:{}})',
  '({drawing:{a:point(1,2)},refs:{},...{}})',
  '{const a=point(1,2),drawing={a};return {drawing}}',
  '{const a=point(1,2),cut=group([a]);return {drawing:{a,cut}}}',
  '{const a=style(point(1,2),{visible:false});return {drawing:{a}}}',
])('explicit draw coordinate creation refuses unsupported envelope or metadata %s',async body=>{
  const text=`import {canvas,definePart,point,group,style} from '@nuinuicad/sdk'
const Root=definePart({draw:()=>${body}})
export const view=canvas({draw:()=>Root({})})`
  assert.equal((await fixture(text))(),undefined)
})

test('explicit draw duplicate drawing key never admits an ordinary compiler program',async()=>{
  const text=`import {canvas,definePart,point} from '@nuinuicad/sdk'
const Root=definePart({draw:()=>({drawing:{a:point(1,2)},refs:{},drawing:{}})})
export const view=canvas({draw:()=>Root({})})`
  await assert.rejects(fixture(text),/Duplicate key/)
})
