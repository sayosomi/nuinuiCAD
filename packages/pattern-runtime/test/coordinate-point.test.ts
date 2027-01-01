// @vitest-environment node
import assert from 'node:assert/strict'
import { test } from 'vitest'
import { inspectPatternIdentity, planCoordinatePointCreation, preparePattern } from '../src/compiler.ts'

const entry={file:'entry.ts',exportName:'view'}
const empty={outputs:[],geometry:[],uses:[]}
async function fixture(text:string){
  const snapshot={projectId:'C53',revision:'3',files:[{path:entry.file,text}],dependencies:[]}
  const authority={...inspectPatternIdentity(snapshot,entry),trusted:true}
  const {sourceSites}=await preparePattern(snapshot,entry,authority,{canvasPreview:true})
  assert.ok(sourceSites)
  return (x=12.125,y=-8,approved=authority)=>planCoordinatePointCreation(sourceSites,snapshot,entry,approved,empty,x,y)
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
