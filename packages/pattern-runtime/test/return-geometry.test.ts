// @vitest-environment node
import assert from 'node:assert/strict'
import { test } from 'vitest'
import { inspectReturnGeometry, mayAddReturnGeometry, proposeReturnGeometry } from '../src/compiler.ts'
import type { PatternSnapshot } from '../src/compiler.ts'

const setup=(text:string)=>({snapshot:{projectId:'return-helper',revision:'1',files:[{path:'part.ts',text}],dependencies:[]} satisfies PatternSnapshot,offset:text.indexOf('return {')+2})
const apply=(text:string,edits:NonNullable<ReturnType<typeof proposeReturnGeometry>>)=>[...edits].reverse().reduce((source,edit)=>source.slice(0,edit.range.start)+edit.newText+source.slice(edit.range.end),text)
const candidateFixture=`import {definePart,point,segment} from '@nuinuicad/sdk'
const Demo=definePart(()=>{
  const a=point(0,0), b=point(10,10)
  const line=segment(a,b)
  const other=point(4,5)
  const n=10, invalid=point('bad',0)
  return {a, alias: other}
  const later=point(2,4)
})`
// Each proposal constructs an independent TypeScript Program. Keep cold
// candidate discovery, successful editing and refusal witnesses under separate
// normal per-case deadlines rather than one cumulative compiler workload.
test('actual SDK local const candidates exclude returned, aliased, numeric, unresolved and later values',()=>{
  const text=candidateFixture,{snapshot,offset}=setup(text)
  assert.equal(mayAddReturnGeometry(text,offset),true)
  assert.deepEqual(inspectReturnGeometry(snapshot,'part.ts',offset),[{name:'b',kind:'point'},{name:'line',kind:'path'}])
})
test('actual SDK local candidate selection appends only selected geometry in source order',()=>{
  const text=candidateFixture,{snapshot,offset}=setup(text)
  const edits=proposeReturnGeometry(snapshot,'part.ts',offset,['line','b'])
  assert.ok(edits)
  assert.equal(apply(text,edits),text.replace('return {a, alias: other}','return {a, alias: other, b, line}'))
})
test.each([{names:['a']},{names:['b','b']},{names:['later']}])('actual SDK local candidate selection refuses $names',({names})=>{
  const {snapshot,offset}=setup(candidateFixture)
  assert.equal(proposeReturnGeometry(snapshot,'part.ts',offset,names),undefined)
})
test('multiline and CRLF retain existing inline and trailing comments, indentation and existing comma style',()=>{
  const text=`import {definePart,point} from '@nuinuicad/sdk'
const demo=definePart(()=>{
  const a=point(0,0), b=point(1,1)
  return {
    a // retained trailing comment
  }
})`.replaceAll('\n','\r\n')
  const {snapshot,offset}=setup(text)
  const edits=proposeReturnGeometry(snapshot,'part.ts',offset,['b'])
  assert.ok(edits)
  assert.equal(apply(text,edits),text.replace('a // retained trailing comment\r\n','a, // retained trailing comment\r\n    b\r\n'))
})
test('only actual SDK callback and local proven geometry containers, including array and parts',()=>{
  const text=`import {definePart as part,point,segment} from '@nuinuicad/sdk'
const Piece=part(()=>({tip:point(0,0)}))
const Builder=part(()=>{
  const a=point(0,0), b=point(1,2)
  const pieces=[Piece({}),Piece({})]
  const p=Piece({}), mixed=[point(1,5),'not geometry'], fake={x:0,y:0}
  return {a}
})
function fakeReturn(){const a=point(1,1); return {}} `
  const {snapshot,offset}=setup(text)
  assert.deepEqual(inspectReturnGeometry(snapshot,'part.ts',offset),[{name:'b',kind:'point'},{name:'pieces',kind:'array'},{name:'p',kind:'part'}])
  assert.equal(inspectReturnGeometry(snapshot,'part.ts',text.lastIndexOf('return {')+2),undefined)
})
test('complex and explicit incompatible return shapes fail without a partial edit',()=>{
  const spread=`import {definePart,point} from '@nuinuicad/sdk'; const X=definePart(()=>{const a=point(0,0),b=point(1,1); return {...{a}}})`
  const a=setup(spread)
  assert.equal(inspectReturnGeometry(a.snapshot,'part.ts',a.offset),undefined)
  const annotated=`import {definePart,point,type Point} from '@nuinuicad/sdk'; const X=definePart((): {a:Point}=>{const a=point(0,0),b=point(1,1); return {a}})`
  const b=setup(annotated)
  assert.deepEqual(inspectReturnGeometry(b.snapshot,'part.ts',b.offset),[{name:'b',kind:'point'}])
  assert.equal(proposeReturnGeometry(b.snapshot,'part.ts',b.offset,['b']),undefined)
})

test('inline block comment remains intact when adding a missing field',()=>{
  const text=`import {definePart,point} from '@nuinuicad/sdk'; const X=definePart(()=>{const a=point(0,0),b=point(1,1); return { a /* note */ }})`
  const {snapshot,offset}=setup(text),edits=proposeReturnGeometry(snapshot,'part.ts',offset,['b'])
  assert.ok(edits)
  assert.equal(apply(text,edits),text.replace('a /* note */ }','a, /* note */ b }'))
})

// Each source expression is an independent compiler snapshot and proposal.
// Keep the normal per-case deadline rather than accumulating ten compiler
// programs under one deadline in a busy CI shard.
test.each(['a','alias2','a as Point','a!','(a)'])('canonical immutable aliases cannot duplicate already returned geometry or each other: %s',expression=>{
  const text=`import {definePart,point,type Point} from '@nuinuicad/sdk'
const Demo=definePart(()=>{const a=point(0,0),alias=a,alias2=alias,b=point(1,1),same=b; return {chosen:${expression}}})`
  const {snapshot,offset}=setup(text)
  assert.deepEqual(inspectReturnGeometry(snapshot,'part.ts',offset),[{name:'b',kind:'point'}])
  assert.equal(proposeReturnGeometry(snapshot,'part.ts',offset,['b','same']),undefined)
})

test('aliases do not launder invalid or late producers and assertions are not authority',()=>{
  const text=`import {definePart,point,type Point} from '@nuinuicad/sdk'
const Demo=definePart(()=>{const invalid=point('bad',0),alias=invalid; const early=later,later=point(1,1),hop=early;
const fake=undefined as unknown as Point, valid=point(2,2); return {}})`
  const {snapshot,offset}=setup(text)
  assert.deepEqual(inspectReturnGeometry(snapshot,'part.ts',offset),[{name:'later',kind:'point'},{name:'valid',kind:'point'}])
  assert.equal(proposeReturnGeometry(snapshot,'part.ts',offset,['alias']),undefined)
})

test('passive context excludes ordinary TypeScript and refuses multiple callback returns',()=>{
  const ordinary='const f=()=>({value:1})'
  assert.equal(mayAddReturnGeometry(ordinary,ordinary.indexOf('value')),false)
  const text=`import {definePart,point} from '@nuinuicad/sdk'
const Demo=definePart(()=>{const a=point(0,0),b=point(1,1); return {a}; return {a}})`
  const {snapshot}=setup(text),offset=text.lastIndexOf('return {')+2
  assert.equal(mayAddReturnGeometry(text,offset),false)
  assert.equal(inspectReturnGeometry(snapshot,'part.ts',offset),undefined)
})

test('returned assertion alias excludes its origin while unsafe alias itself is never offered',()=>{
  const text=`import {definePart,point,type Point} from '@nuinuicad/sdk'
const Demo=definePart(()=>{const a=point(0,0),alias=a as Point,b=point(1,1),same=b satisfies Point; return {alias}})`
  const {snapshot,offset}=setup(text)
  assert.deepEqual(inspectReturnGeometry(snapshot,'part.ts',offset),[{name:'b',kind:'point'}])
})

const invalidOriginFixture=`import {definePart,point,segment,type Point} from '@nuinuicad/sdk'
const Demo=definePart(()=>{const invalid=point('bad',0), fake=undefined as unknown as Point;
const invalidArray=[invalid],fakeArray=[fake],badLine=segment(invalid,point(1,1));
const early=later,later=point(1,2),badLine2=segment(early,later);
const a=point(0,0),goodLine=segment(a,later),goodArray=[a,later],same={a}.a,other=(()=>a)();return {a}})`
test('invalid origins cannot regain eligibility via arrays or SDK construction operands',()=>{
  const {snapshot,offset}=setup(invalidOriginFixture)
  assert.deepEqual(inspectReturnGeometry(snapshot,'part.ts',offset),[{name:'later',kind:'point'},{name:'goodLine',kind:'path'},{name:'goodArray',kind:'array'}])
})
test.each(['invalidArray','fakeArray','badLine','badLine2','same','other'])('invalid origins cannot regain eligibility via arrays or SDK construction operands: refuses %s',name=>{
  const {snapshot,offset}=setup(invalidOriginFixture)
  assert.equal(proposeReturnGeometry(snapshot,'part.ts',offset,[name]),undefined)
})

test('passive imported name shadowed by ordinary function parameter is not a CAD return',()=>{
  const text=`import {definePart} from '@nuinuicad/sdk'
function other(definePart:(f:()=>object)=>object){return definePart(()=>{return {}})}`
  const offset=text.lastIndexOf('return {')+2
  assert.equal(mayAddReturnGeometry(text,offset),false)
  assert.equal(inspectReturnGeometry(setup(text).snapshot,'part.ts',offset),undefined)
})

const outsideCandidateFixture=`import {definePart,point,segment,type Point} from '@nuinuicad/sdk'
const invalidGlobal=point('bad',0), validGlobal=point(0,1)
const Broken=definePart(()=>{const invalid=point('bad',0);return {invalid}})
const Demo=definePart(({base}:{base:Point})=>{
  let invalid=point('bad',0);const {bad}={bad:point('bad',0)}
  const line=segment(invalid,base),line2=segment(bad,base),line3=segment(invalidGlobal,base),p=Broken({})
  const good=segment(validGlobal,base);return {}
})`
test('invalid outside-candidate declarations cannot launder typed geometry through a local construction',()=>{
  const {snapshot}=setup(outsideCandidateFixture),offset=outsideCandidateFixture.lastIndexOf('return {}')+2
  assert.deepEqual(inspectReturnGeometry(snapshot,'part.ts',offset),[{name:'good',kind:'path'}])
})
test.each(['line','line2','line3','p'])('invalid outside-candidate declarations cannot launder typed geometry through a local construction: refuses %s',name=>{
  const {snapshot}=setup(outsideCandidateFixture),offset=outsideCandidateFixture.lastIndexOf('return {}')+2
  assert.equal(proposeReturnGeometry(snapshot,'part.ts',offset,[name]),undefined)
})

const contextFixture=`import {definePart,point} from '@nuinuicad/sdk'
const Part=definePart(()=>{
  const a=point(0,0), b=point(1,1)

  return {a}   // comment
})`
const contextLine=contextFixture.indexOf('  return'),contextEnd=contextFixture.indexOf('// comment')
const validContextOffsets=[contextLine,contextLine+1,contextLine+2,contextFixture.indexOf('return {a}')+7,contextEnd]
const invalidContextOffsets=[contextLine-1,contextLine-2,contextEnd+1,contextFixture.indexOf('const a')]
test('return context includes same-line indentation and trailing whitespace without claiming neighboring statements or comments',()=>{
  for(const offset of validContextOffsets)assert.equal(mayAddReturnGeometry(contextFixture,offset),true)
  for(const offset of invalidContextOffsets)assert.equal(mayAddReturnGeometry(contextFixture,offset),false)
})
test.each(validContextOffsets)('return context exact candidate and proposal at offset %i',offset=>{
  const text=contextFixture,{snapshot}=setup(text)
  assert.deepEqual(inspectReturnGeometry(snapshot,'part.ts',offset),[{name:'b',kind:'point'}])
  const edits=proposeReturnGeometry(snapshot,'part.ts',offset,['b'])
  assert.ok(edits)
  assert.equal(apply(text,edits),text.replace('return {a}','return {a, b}'))
})
test.each(invalidContextOffsets)('return context rejects exact candidate at offset %i',offset=>{
  const {snapshot}=setup(contextFixture)
  assert.equal(inspectReturnGeometry(snapshot,'part.ts',offset),undefined)
})

test('explicit inline draw return authoring edits drawing only, leaving refs and comments intact',()=>{
  const text=`import {definePart as part,point,segment} from '@nuinuicad/sdk'
const Draw=part({draw:()=>{
  const a=point(0,0),b=point(1,2),alias=b
  const line=segment(a,b)
  const pieces=[point(3,4),point(5,6)]
  return {drawing:{a /* drawing */},refs:{a,b /* public */}}
}})`
  const {snapshot}=setup(text),offset=text.indexOf('a /* drawing */'),ref=text.indexOf('b /* public */')
  assert.equal(mayAddReturnGeometry(text,offset),true)
  assert.equal(mayAddReturnGeometry(text,ref),false)
  assert.equal(inspectReturnGeometry(snapshot,'part.ts',ref),undefined)
  assert.deepEqual(inspectReturnGeometry(snapshot,'part.ts',offset),[{name:'b',kind:'point'},{name:'line',kind:'path'},{name:'pieces',kind:'array'}])
  const edits=proposeReturnGeometry(snapshot,'part.ts',offset,['pieces','b'])
  assert.ok(edits)
  assert.equal(apply(text,edits),text.replace('a /* drawing */','a, /* drawing */ b, pieces '))
  assert.equal(proposeReturnGeometry(snapshot,'part.ts',offset,['b','alias']),undefined)
})

test.each([
  'part({draw:()=>{const a=point(0,0);return {drawing:{...{a}},refs:{}}}})',
  'part({draw:()=>{const a=point(0,0);return {drawing:{a},...{refs:{a}}}}})',
  'part({draw:()=>{const a=point(0,0);return {drawing:{a},drawing:{a}}}})',
  'part({draw:()=>{const a=point(0,0),drawing={a};return {drawing}}})',
  'part({draw:()=>{const a=point(0,0);return {drawing:{a}}},...{}})',
])('explicit draw return authoring rejects unsupported shape %s',expression=>{
  const text=`import {definePart as part,point} from '@nuinuicad/sdk';const Draw=${expression}`
  const {snapshot}=setup(text),offset=text.lastIndexOf('{a}')+1
  assert.equal(proposeReturnGeometry(snapshot,'part.ts',offset,['a']),undefined)
})

test('explicit draw helper accepts closed named record/array and refuses duplicate leaves, mutation and unknown shapes',()=>{
  const text=`import {definePart,point,segment} from '@nuinuicad/sdk'
const Draw=definePart({draw:()=>{
  const a=point(0,0),b=point(1,2),line=segment(a,b),c=point(3,4)
  const box={b,nested:{line}},items=[{c},{line}]
  const overlaps={a,c},mixed={a,n:3},moved={a:b}
  moved.a=c
  return {drawing:{a},refs:{a}}
}})`
  const {snapshot}=setup(text),offset=text.indexOf('drawing:{a}')+'drawing:{'.length
  const candidates=inspectReturnGeometry(snapshot,'part.ts',offset)
  assert.ok(candidates)
  assert.ok(candidates.some(row=>row.name==='box'&&row.kind==='record'))
  assert.ok(candidates.some(row=>row.name==='items'&&row.kind==='array'))
  assert.ok(!candidates.some(row=>['overlaps','mixed','moved'].includes(row.name)))
  assert.equal(proposeReturnGeometry(snapshot,'part.ts',offset,['box','items']),undefined)
  assert.equal(proposeReturnGeometry(snapshot,'part.ts',offset,['box','b']),undefined)
  const edits=proposeReturnGeometry(snapshot,'part.ts',offset,['box'])
  assert.ok(edits)
  assert.equal(apply(text,edits),text.replace('drawing:{a}','drawing:{a, box}'))
})
