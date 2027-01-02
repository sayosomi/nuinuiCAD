import assert from 'node:assert/strict'
import test from 'node:test'
import ts from 'typescript'
import { readFileSync } from 'node:fs'
import { analyzeCanvasSourceSites, analyzeSourceSites, incompleteArgument } from '../src/source-sites.ts'
import { inspectNamedObjectMemberEdit, proposeNamedObjectMemberEdit, inspectNamedObjectAddition, proposeNamedObjectAddition, namedObjectContextSpans, sourceRosterContextSpans, inspectNamedMember, sequentialMemberAt, type SequentialMemberDiscovery, selectedCurveSideStepLiteral, selectedTangentDragLiteral, inspectPatternIdentity, inspectCanvasEntries, preparePattern, collectCanvasSources } from '../src/compiler.ts'
import type { Span } from '../src/source-sites.ts'

const sdk = new Map(['binding.ts','geometry.ts','index.ts','development.ts','part-reuse.ts','demand.ts','demand-wire.ts','demand-path-data.ts','named-target.ts'].map(name =>
  [name, readFileSync(new URL('../../sdk/src/' + name, import.meta.url), 'utf8')]))
const main = `
import { point, segment as edge, bezier, polar } from '@nuinuicad/sdk'
import { start } from './origin.ts'
const end = point(/*X*/-12, 4)
const positional = edge(start, /*P*/end)
const named = edge({ /*K*/end: /*N*/end, start })
const short = edge({ start, /*S*/end })
const b = bezier(start, end, {
  startAngle: /*A*/0, startLength: 4,
  intermediates: [{ point: start, angle: /*I*/90, incoming: 3, outgoing: 2 }],
  endAngle: 180, endLength: 5
})
const expression = polar(start, 90, /*E*/2 + 3)
const opts = { start, end }
const opaque = edge(opts)
const expanded = edge({ ...opts })
function unrelated() {
  const edge = (a: number, b: number) => a + b
  return edge(1, 2)
}
`
const origin = `import {point} from '@nuinuicad/sdk'; export const start = point(0, 0)`
function inspect(text = main, revision = '1') {
  const files = [{path:'entry.ts',text},{path:'origin.ts',text:origin}]
  const identity = inspectPatternIdentity({projectId:'source-test',revision,files,dependencies:[]},{file:'entry.ts',exportName:'view'})
  return analyzeSourceSites(identity, new Map(files.map(f=>[f.path,f.text])), sdk)
}
const after = (marker: string, text: string): Span => {
  const start = main.indexOf('/*'+marker+'*/') + marker.length + 4
  return {start,end:start+text.length}
}
test('actual SDK overloads map exact role and source range through aliases and shadowing', () => {
  const result = inspect()
  const calls = result.calls.filter(c=>c.file==='entry.ts')
  assert.deepEqual(calls.map(c=>c.operation), ['point','segment','segment','segment','bezier','polar','segment','segment'])
  const [p,pos,named,short,b,expression,opaque,expanded] = calls
  assert.deepEqual(p!.arguments[0]!.value,after('X','-12'))
  assert.equal(p!.arguments[0]!.kind,'literal')
  assert.deepEqual(pos!.arguments[1]!.value,after('P','end'))
  assert.equal(pos!.arguments[1]!.role,'end')
  assert.equal(pos!.arguments[0]!.definition?.file,'origin.ts')
  const n=named!.arguments[0]!
  assert.equal(n.role,'end')
  assert.deepEqual(n.key,after('K','end'))
  assert.deepEqual(n.value,after('N','end'))
  const s=short!.arguments[1]!
  assert.equal(s.role,'end')
  assert.equal(s.shorthand,true)
  assert.deepEqual(s.key,s.value)
  assert.deepEqual(s.value,after('S','end'))
  assert.deepEqual(b!.arguments.find(x=>x.role==='startAngle')?.value,after('A','0'))
  assert.deepEqual(b!.arguments.find(x=>x.role==='intermediates[0].angle')?.value,after('I','90'))
  const e=expression!.arguments.find(x=>x.role==='distance')!
  assert.deepEqual(e.value,after('E','2 + 3'))
  assert.equal(e.kind,'expression')
  assert.equal(opaque!.arguments[0]!.role,'input')
  assert.equal(opaque!.arguments[0]!.kind,'expression')
  assert.equal(opaque!.arguments[0]!.definition?.file,'entry.ts')
  assert.equal(expanded!.arguments[0]!.kind,'expression')
  assert.notEqual(inspect(main+'\n// change','2').identity.sourceFingerprint,result.identity.sourceFingerprint)
})

test('ordinary typed impostors and stale source cannot create editable occurrences', () => {
  const text = main + `
import * as cad from '@nuinuicad/sdk'
const typedImpostor: typeof cad.point = () => start
const wrong = typedImpostor(1, 2)
const fake: typeof cad = { ...cad, point: typedImpostor }
const other = fake.point(1, 2)
const real = cad.point(5, 6)
const alias = cad.point
const alsoReal = alias(7, 8)
`
  const result=inspect(text)
  const names=result.calls.filter(c=>c.file==='entry.ts').map(c=>text.slice(c.call.start,c.call.end))
  assert.ok(!names.includes('typedImpostor(1, 2)'))
  assert.ok(!names.includes('fake.point(1, 2)'))
  assert.ok(names.includes('cad.point(5, 6)'))
  assert.ok(names.includes('alias(7, 8)'))
})

test('minimal literal, reference and shorthand patches; stale and computed refuse', async () => {
  const {planArgumentEdit}=await import('../src/source-sites.ts')
  const table=inspect()
  const sources=new Map([['entry.ts',main],['origin.ts',origin]])
  const calls=table.calls.filter(c=>c.file==='entry.ts')
  const patch=planArgumentEdit(table,table.identity,sources,sdk,calls[0]!.id,'x','-20')!
  assert.deepEqual(patch,{file:'entry.ts',range:after('X','-12'),oldText:'-12',newText:'-20'})
  const shorthand=planArgumentEdit(table,table.identity,sources,sdk,calls[3]!.id,'end','start')!
  assert.deepEqual(shorthand,{file:'entry.ts',range:after('S','end'),oldText:'end',newText:'end: start'})
  assert.equal(planArgumentEdit(table,table.identity,sources,sdk,calls[1]!.id,'end','5'),undefined)
  assert.equal(planArgumentEdit(table,table.identity,sources,sdk,calls[5]!.id,'distance','12'),undefined)
  assert.equal(planArgumentEdit(table,table.identity,new Map(sources).set('entry.ts',main+'\n'),sdk,calls[0]!.id,'x','2'),undefined)
  assert.equal(planArgumentEdit(table,inspect(main,'2').identity,sources,sdk,calls[0]!.id,'x','2'),undefined)
})

test('incomplete argument slot derives unique role from actual SDK overload candidates', async () => {
  const {incompleteArgument}=await import('../src/source-sites.ts')
  const text="import {point,polar} from '@nuinuicad/sdk'; const p=point(0,0); polar(p, )"
  const pos=text.lastIndexOf(')')
  assert.deepEqual(incompleteArgument(new Map([['entry.ts',text]]),sdk,'entry.ts',pos),
    {role:'angle',type:'number',kind:'missing',value:{start:pos,end:pos}})
  const invalid=text.replace('polar(p, )','polar("x", )')
  assert.equal(incompleteArgument(new Map([['entry.ts',invalid]]),sdk,'entry.ts',invalid.lastIndexOf(')')),undefined)
})

test('draft insertion and snippet span use exact current source, real type and unique role', async () => {
  const {inspectDraftArgument,planDraftEdit,planSourceEdit}=await import('../src/compiler.ts')
  const {selectedArgument}=await import('../src/source-sites.ts')
  const text="import {point,polar} from '@nuinuicad/sdk'; const p=point(0,0); polar(p, )"
  const entry={file:'entry.ts',exportName:'view'}
  const snapshot={projectId:'source-test',revision:'draft',files:[{path:'entry.ts',text}],dependencies:[]}
  const auth={...inspectPatternIdentity(snapshot,entry),trusted:true}
  const cursor=text.lastIndexOf(')')
  const draft=inspectDraftArgument(snapshot,entry,'entry.ts',cursor)!
  assert.equal(draft.argument.role,'angle')
  assert.deepEqual(planDraftEdit(draft.identity,snapshot,entry,auth,'entry.ts',cursor,'90'),
    {file:'entry.ts',range:{start:cursor,end:cursor},oldText:'',newText:'90'})
  assert.equal(planDraftEdit(draft.identity,snapshot,entry,auth,'entry.ts',cursor,'p'),undefined)
  assert.equal(planDraftEdit(draft.identity,{...snapshot,revision:'later'},entry,{...auth,revision:'later'},'entry.ts',cursor,'90'),undefined)
  const comment=text.replace('polar(p, )','polar(p, /* note */ )')
  assert.equal(incompleteArgument(new Map([['entry.ts',comment]]),sdk,'entry.ts',comment.lastIndexOf(')')),undefined)
  const table=inspect()
  const selected=selectedArgument(table,table.identity,'entry.ts',after('S','end'))
  assert.equal(selected?.argument.role,'end')
  assert.equal(selectedArgument(table,table.identity,'entry.ts',{start:after('S','end').start,end:after('S','end').end-1}),undefined)
  const selectedSnapshot={projectId:'source-test',revision:'1',files:[{path:'entry.ts',text:main},{path:'origin.ts',text:origin}],dependencies:[]}
  const current={...inspectPatternIdentity(selectedSnapshot,entry),trusted:true}
  assert.equal(planSourceEdit(table,selectedSnapshot,entry,{...current,trusted:false},selected!.call.id,'end','start'),undefined)
  assert.equal(planSourceEdit(table,selectedSnapshot,entry,current,selected!.call.id,'end','start')?.newText,'end: start')
})

test('same-name local bindings and internal comments retain exact definitions without destructive replacement',()=>{
  const text=main+`
function one(){const end=point(2,3);return edge(start,end)}
function two(){const end=point(2,3);return edge(start,end)}
const signed=point(-/* keep */12,4)
const fromMember=edge(start,positional.end)
`
  const calls=inspect(text).calls.filter(c=>c.file==='entry.ts')
  const exact=calls.filter(c=>text.slice(c.call.start,c.call.end)==='edge(start,end)')
  assert.equal(exact.length,2)
  assert.notDeepEqual(exact[0]!.arguments[1]!.definition,exact[1]!.arguments[1]!.definition)
  const signed=calls.find(c=>text.slice(c.call.start,c.call.end)==='point(-/* keep */12,4)')!
  assert.equal(signed.arguments[0]!.kind,'expression')
  const member=calls.find(c=>text.slice(c.call.start,c.call.end)==='edge(start,positional.end)')!
  assert.equal(member.arguments[1]!.kind,'reference')
  const def=member.arguments[1]!.definition!
  assert.equal(text.slice(def.range.start,def.range.end),'positional')
})

test('draft patch refuses a type-compatible reference that is not initialized at the use site', async()=>{
  const {inspectDraftArgument,planDraftEdit}=await import('../src/compiler.ts')
  const entry={file:'entry.ts',exportName:'view'}
  const text="import {point,polar} from '@nuinuicad/sdk'; const p=point(0,0); polar(p, ); const later=42"
  const snapshot={projectId:'source-test',revision:'tdz',files:[{path:'entry.ts',text}],dependencies:[]}
  const authority={...inspectPatternIdentity(snapshot,entry),trusted:true}
  const cursor=text.lastIndexOf(')')
  const draft=inspectDraftArgument(snapshot,entry,'entry.ts',cursor)!
  assert.equal(draft.argument.role,'angle')
  assert.equal(planDraftEdit(draft.identity,snapshot,entry,authority,'entry.ts',cursor,'later'),undefined)
  assert.equal(planDraftEdit(draft.identity,snapshot,entry,authority,'entry.ts',cursor,'90')?.newText,'90')
  const completeText="import {point} from '@nuinuicad/sdk'; export function view(){const q=point(1, ); const later=42; return q}"
  const complete={...snapshot,files:[{path:'entry.ts',text:completeText}]}
  const completeAuth={...inspectPatternIdentity(complete,entry),trusted:true}
  const completeCursor=completeText.indexOf('); const later')
  const completeDraft=inspectDraftArgument(complete,entry,'entry.ts',completeCursor)!
  assert.equal(completeDraft.argument.role,'y')
  assert.equal(planDraftEdit(completeDraft.identity,complete,entry,completeAuth,'entry.ts',completeCursor,'later'),undefined)
  assert.equal(planDraftEdit(completeDraft.identity,complete,entry,completeAuth,'entry.ts',completeCursor,'42')?.newText,'42')
  const uninitialized=text.replace('const p=point(0,0); polar(p, );','polar(p, ); const p=point(0,0);')
  assert.equal(incompleteArgument(new Map([['entry.ts',uninitialized]]),sdk,'entry.ts',uninitialized.indexOf('); const p')),undefined)
})

test('compiler-injected helper does not collide with an escaped author identifier', async()=>{
  const {preparePattern}=await import('../src/compiler.ts')
  const text=String.raw`import {point} from '@nuinuicad/sdk'
const __nuiTraceSource\u0043all=point(0,0)
export function view(){return {p:__nuiTraceSource\u0043all}}`
  const snapshot={projectId:'source-test',revision:'escaped',files:[{path:'entry.ts',text}],dependencies:[]}
  const entry={file:'entry.ts',exportName:'view'},authority={...inspectPatternIdentity(snapshot,entry),trusted:true}
  const prepared=await preparePattern(snapshot,entry,authority,{sourceIdentity:true})
  assert.ok(prepared.sourceSites?.calls.length)
  assert.equal(prepared.sourceSites.helpers[0]?.name,'__nuiTraceSourceCall_')
})

test('source identity preserves valid leading hashbang and directive prologue', async()=>{
  const {preparePattern}=await import('../src/compiler.ts')
  const text="#!/usr/bin/env node\n'use strict';\nimport {point} from '@nuinuicad/sdk'\nexport function view(){return point(1,2)}"
  const snapshot={projectId:'source-test',revision:'hashbang',files:[{path:'entry.ts',text}],dependencies:[]}
  const entry={file:'entry.ts',exportName:'view'},authority={...inspectPatternIdentity(snapshot,entry),trusted:true}
  assert.ok((await preparePattern(snapshot,entry,authority,{forceFresh:true})).bundle)
  const prepared=await preparePattern(snapshot,entry,authority,{sourceIdentity:true})
  assert.equal(prepared.sourceSites?.calls.length,1)
})

test('unimported script globals and ambient-only declarations cannot authorize edits',async()=>{
  const {preparePattern,planSourceEdit,inspectDraftArgument,planDraftEdit}=await import('../src/compiler.ts')
  const entry={file:'entry.ts',exportName:'view'}
  const text="import {point} from '@nuinuicad/sdk'; declare const ambient:number; export function view(){return point(1,2)}"
  const snapshot={projectId:'source-test',revision:'globals',files:[{path:'entry.ts',text},{path:'unrelated.ts',text:'const unimported=7'}],dependencies:[]}
  const authority={...inspectPatternIdentity(snapshot,entry),trusted:true}
  const prepared=await preparePattern(snapshot,entry,authority,{sourceIdentity:true})
  const table=prepared.sourceSites!,site=table.calls[0]!.id
  assert.equal(planSourceEdit(table,snapshot,entry,authority,site,'y','unimported'),undefined)
  assert.equal(planSourceEdit(table,snapshot,entry,authority,site,'y','ambient'),undefined)
  assert.equal(planSourceEdit(table,snapshot,entry,authority,site,'y','7')?.newText,'7')
  const draftText=text.replace('point(1,2)','point(1, )')
  const draft={...snapshot,files:[{path:'entry.ts',text:draftText},snapshot.files[1]!]}
  const draftAuthority={...inspectPatternIdentity(draft,entry),trusted:true}
  const cursor=draftText.lastIndexOf(')')
  const gap=inspectDraftArgument(draft,entry,'entry.ts',cursor)!
  assert.equal(gap.argument.role,'y')
  assert.equal(planDraftEdit(gap.identity,draft,entry,draftAuthority,'entry.ts',cursor,'ambient'),undefined)
  assert.equal(planDraftEdit(gap.identity,draft,entry,draftAuthority,'entry.ts',cursor,'unimported'),undefined)
  assert.equal(planDraftEdit(gap.identity,draft,entry,draftAuthority,'entry.ts',cursor,'7')?.newText,'7')
})

test('ambient member augmentation never grants a source edit, reachable or not',async()=>{
  const {preparePattern,planSourceEdit,inspectDraftArgument,planDraftEdit}=await import('../src/compiler.ts')
  const entry={file:'entry.ts',exportName:'view'}
  for(const imported of [false,true]){
    const text=(imported?"import './ambient.ts'; ":'')+"import {point} from '@nuinuicad/sdk'; const actual={present:7}; export function view(){return point(1,2)}"
    const ambient='export {}; declare global { interface Object { absent:number; nested:{x:number} } }'
    const snapshot={projectId:'source-test',revision:String(imported),files:[{path:'entry.ts',text},{path:'ambient.ts',text:ambient}],dependencies:[]}
    const authority={...inspectPatternIdentity(snapshot,entry),trusted:true}
    const prepared=await preparePattern(snapshot,entry,authority,{sourceIdentity:true})
    const table=prepared.sourceSites!,site=table.calls[0]!.id
    assert.equal(planSourceEdit(table,snapshot,entry,authority,site,'y','actual.absent'),undefined)
    assert.equal(planSourceEdit(table,snapshot,entry,authority,site,'y','actual.nested.x'),undefined)
    assert.equal(planSourceEdit(table,snapshot,entry,authority,site,'y','actual.present')?.newText,'actual.present')
    const draftText=text.replace('point(1,2)','point(1, )')
    const draft={...snapshot,files:[{path:'entry.ts',text:draftText},snapshot.files[1]!]}
    const draftAuthority={...inspectPatternIdentity(draft,entry),trusted:true}
    const cursor=draftText.lastIndexOf(')')
    const gap=inspectDraftArgument(draft,entry,'entry.ts',cursor)!
    assert.equal(planDraftEdit(gap.identity,draft,entry,draftAuthority,'entry.ts',cursor,'actual.absent'),undefined)
    assert.equal(planDraftEdit(gap.identity,draft,entry,draftAuthority,'entry.ts',cursor,'actual.nested.x'),undefined)
    assert.equal(planDraftEdit(gap.identity,draft,entry,draftAuthority,'entry.ts',cursor,'actual.present')?.newText,'actual.present')
  }
})


test('Canvas discovery uses actual SDK binding and named local declarations without executing code',async()=>{
  const file='entry.ts'
  const snapshot={projectId:'canvas',revision:'1',dependencies:[],files:[{path:file,text:`
import {canvas as preview, definePart, point} from '@nuinuicad/sdk'
import * as cad from '@nuinuicad/sdk'
const Piece=definePart((_:object)=>({p:point(1,2)}))
export const first=preview({draw:()=>Piece({})})
const later=cad.canvas({draw:()=>Piece({})}); export {later as 二番}
export const ordinary=Piece
export function nonPreview(){return Piece({})}
const fake:typeof preview=()=>{throw Error('not executed')}
export const impostor=fake({draw:()=>Piece({})})
export default later
throw Error('inspection must not execute')`}]}
  assert.deepEqual(inspectCanvasEntries(snapshot,file),['first','二番'].sort())
  const invalid={file,exportName:'impostor'}
  await assert.rejects(preparePattern(snapshot,invalid,{...inspectPatternIdentity(snapshot,invalid),trusted:true},{canvasPreview:true}),/not an explicit Canvas preview/)
})


test('Canvas local source collection is confined to the selected literal import graph',()=>{
  const reads:string[]=[]
  const files:Record<string,string>={
    'entry.ts':`import { canvas } from '@nuinuicad/sdk';export {A} from './inner/a.ts';import type {B} from './b.ts'`,
    'inner/a.ts':`import '../entry.ts';export const A=1`, 'b.ts':'export type B=number',
    'unrelated.ts':'throw Error("must not be read")',
  }
  const read=(file:string)=>{reads.push(file);if(!Object.hasOwn(files,file))throw Error('unexpected read');return files[file]!}
  assert.deepEqual(collectCanvasSources('entry.ts',read).map(f=>f.path).sort(),['b.ts','entry.ts','inner/a.ts'])
  assert.deepEqual(reads.sort(),['b.ts','entry.ts','inner/a.ts'])
  for(const text of [`import '../private.ts'`,`import 'unapproved-package'`,`const target='./b.ts';import(target)`]){
    files['entry.ts']=text;reads.length=0;assert.throws(()=>collectCanvasSources('entry.ts',read));assert.deepEqual(reads,['entry.ts'])
  }
})

test('reference pick derives the exact SDK reference slot from a caret or Tab selection', async () => {
  const {referencePickArgument}=await import('../src/source-sites.ts')
  const table=inspect()
  for(const [marker,value,role] of [['P','end','end'],['N','end','end'],['S','end','end']] as const){
    const selection=after(marker,value)
    for(const cursor of [selection.start,selection.start+1,selection.end]){
      const match=referencePickArgument(table,table.identity,'entry.ts',{start:cursor,end:cursor})
      assert.equal(match?.argument.role,role)
      assert.deepEqual(match?.argument.value,selection)
    }
    assert.deepEqual(referencePickArgument(table,table.identity,'entry.ts',selection)?.argument.value,selection)
    assert.equal(referencePickArgument(table,table.identity,'entry.ts',{start:selection.start,end:selection.end-1}),undefined)
  }
  for(const marker of ['X','A','I','E','K']){
    const selection=after(marker,marker==='X'?'-12':marker==='I'?'90':marker==='K'?'end':'0')
    assert.equal(referencePickArgument(table,table.identity,'entry.ts',{start:selection.start,end:selection.start}),undefined)
  }
  assert.equal(referencePickArgument(table,inspect(main,'2').identity,'entry.ts',after('P','end')),undefined)
  const knot=table.calls.find(c=>c.operation==='bezier')!.arguments.find(a=>a.role==='intermediates[0].point')!
  assert.equal(referencePickArgument(table,table.identity,'entry.ts',knot.value)?.argument.role,'intermediates[0].point')
})

test('runtime binding IDs resolve accessible lexical aliases, not rendered labels or shadowed names',async()=>{
  const {analyzeCanvasSourceSites,scopedReferenceExpressions}=await import('../src/source-sites.ts')
  const source=`
import {canvas,definePart,point,segment} from '@nuinuicad/sdk'
import {external as imported} from './external.ts'
import * as ns from './external.ts'
const a=point(0,0)
const Part=definePart((_:object)=>{const secret=point(5,5);return {handNotch:secret}})
const front=Part({})
const list=[a,front.handNotch]
const Drawing=definePart((_:object)=>{
  const a=point(1,1)
  return {line:segment(a,/*TARGET*/imported)}
})
export const view=canvas({draw:()=>Drawing({})})
`
  const other="import {point} from '@nuinuicad/sdk'; export const external=point(2,2)"
  const files=[{path:'entry.ts',text:source},{path:'external.ts',text:other}]
  const sources=new Map(files.map(f=>[f.path,f.text]))
  const identity=inspectPatternIdentity({projectId:'x',revision:'1',files,dependencies:[]},{file:'entry.ts',exportName:'view'})
  const table=analyzeCanvasSourceSites(identity,sources,sdk)
  const ids=(name:string)=>table.bindings!.filter(b=>(sources.get(b.file)??'').slice(b.name.start,b.name.end)===name).map(b=>b.id)
  const [globalA,localA]=ids('a')
  const selected=[{binding:globalA!,members:[]},{binding:localA!,members:[]},{binding:ids('secret')[0]!,members:[]},
    {binding:ids('front')[0]!,members:['handNotch']},{binding:ids('list')[0]!,members:['1']},
    {binding:ids('external')[0]!,members:[]},{binding:'bogus',members:[]}]
  const cursor=source.indexOf('/*TARGET*/')+'/*TARGET*/'.length
  const candidates=scopedReferenceExpressions(table,identity,sources,sdk,'entry.ts',cursor,selected)
  assert.deepEqual(candidates.map(c=>c.expression).sort(),['a','front.handNotch','imported','list[1]!','ns.external'])
  assert.equal(candidates.find(c=>c.expression==='a')!.binding,localA)
  assert.deepEqual(scopedReferenceExpressions(table,{...identity,revision:'2'},sources,sdk,'entry.ts',cursor,selected),[])
})

test('shared reference roster excludes own and later same-execution lexical initializers', async()=>{
  const {analyzeCanvasSourceSites,scopedReferenceExpressions,prepareScopedReferenceExpressions}=await import('../src/source-sites.ts')
  const source=`import {canvas,definePart,point,segment} from '@nuinuicad/sdk'
const Drawing=definePart((_:object)=>{
  const prior=point(0,0)
  const own=segment(prior,/*TARGET*/prior)
  const later=point(1,1)
  return {prior,own,later,outer}
})
const outer=point(2,2)
export const view=canvas({draw:()=>Drawing({})})
`
  const files=[{path:'entry.ts',text:source}],sources=new Map(files.map(f=>[f.path,f.text]))
  const identity=inspectPatternIdentity({projectId:'scope-roster',revision:'1',files,dependencies:[]},{file:'entry.ts',exportName:'view'})
  const table=analyzeCanvasSourceSites(identity,sources,sdk)
  const receipt=(name:string,members:string[]=[])=>({binding:table.bindings!.find(b=>source.slice(b.name.start,b.name.end)===name)!.id,members})
  const receipts=[receipt('prior'),receipt('own',['end']),receipt('later'),receipt('outer')]
  const anchor=source.indexOf('/*TARGET*/')+'/*TARGET*/'.length
  const single=scopedReferenceExpressions(table,identity,sources,sdk,'entry.ts',anchor,receipts)
  assert.deepEqual(single.map(c=>c.expression).sort(),['outer','prior'])
  const batch=prepareScopedReferenceExpressions(table,identity,sources,sdk,'entry.ts',anchor)!
  assert.deepEqual(receipts.flatMap(r=>batch([r])),single)
  assert.equal(single.find(c=>c.expression==='outer')?.sequentialInitialization,false,'different executions retain the actual runtime proof')
})

test('draft retains only an exact prior reference hole with unchanged other files',async()=>{
  const {referenceDraftHole}=await import('../src/reference-pick.ts')
  const sites=inspect()
  const before=new Map([['entry.ts',main],['origin.ts',origin]])
  for(const marker of ['P','N','S']){
    const range=after(marker,'end')
    const text=main.slice(0,range.start)+'  '+main.slice(range.end)
    const current=new Map(before).set('entry.ts',text)
    const hole=referenceDraftHole(sites,before,current,'entry.ts',range.start+1)
    assert.equal(hole?.argument.role,'end')
    assert.deepEqual(hole?.argument.value,range)
    assert.equal(hole?.whitespace,'  ')
    assert.equal(referenceDraftHole(sites,before,new Map(current).set('origin.ts',origin+'\n'),'entry.ts',range.start+1),undefined)
    assert.equal(referenceDraftHole(sites,before,new Map(current).set('entry.ts',text+'\n'),'entry.ts',range.start+1),undefined)
  }
})

test('fresh snippet holes use only actual SDK role, exact inserted statement and compiler-only completion', async()=>{
  const {freshReferenceDraft}=await import('../src/source-sites.ts')
  const before=`import {canvas,definePart,point,segment,bezier} from '@nuinuicad/sdk'
const Piece=definePart((_:object)=>{
  const a=point(0,0),b=point(2,2)
  return {a,b}
})
export const view=canvas({draw:()=>Piece({})})
`
  const pos=before.indexOf('  return {a,b}')
  const old=new Map([['entry.ts',before]])
  const inspect=(snippet:string,anchor:string,other='')=>{
    const marker=snippet.indexOf(anchor)
    const body=snippet.replace(anchor,'')
    const text=before.slice(0,pos)+body+before.slice(pos)+other
    const files=[{path:'entry.ts',text}]
    const identity=inspectPatternIdentity({projectId:'draft',revision:'1',files,dependencies:[]},{file:'entry.ts',exportName:'view'})
    return freshReferenceDraft(old,new Map([['entry.ts',text]]),identity,sdk,'entry.ts',{start:pos+marker,end:pos+marker})
  }
  const positional=inspect('  const line=segment( @, )\n','@')
  assert.equal(positional?.selected.role,'start')
  assert.deepEqual(positional?.holes.map(h=>h.role),['start','end'])
  // A native Tab placeholder may occupy only part of the whitespace
  // between tokens; trivia either side is not part of its selection.
  const spaced='  const line=segment(  ,  )\n'
  const spacedText=before.slice(0,pos)+spaced+before.slice(pos)
  const spacedIdentity=inspectPatternIdentity({projectId:'draft',revision:'spaced',dependencies:[],files:[{path:'entry.ts',text:spacedText}]},{file:'entry.ts',exportName:'view'})
  const whitespace=pos+spaced.indexOf('segment(')+'segment('.length
  const inspectSpan=(start:number,end:number)=>freshReferenceDraft(old,new Map([['entry.ts',spacedText]]),spacedIdentity,sdk,'entry.ts',{start,end})
  assert.equal(inspectSpan(whitespace+1,whitespace+2)?.selected.role,'start')
  assert.equal(inspectSpan(whitespace,whitespace+3),undefined,'selection crossing comma cannot be a blank role')
  const named=inspect('  const line=segment({start: a, end: @})\n','@')
  assert.equal(named?.selected.role,'end')
  assert.equal(inspect('  const line=segment(a, /* keep */ @)\n','@')?.selected.role,'end')
  assert.equal(inspect('  const line=segment({start:a,end: /* keep */ @})\n','@')?.selected.role,'end')
  const mixed=inspect('  const c=bezier(a, @, {startAngle:0,startLength:1,endAngle:0,endLength:1})\n','@')
  assert.equal(mixed?.selected.role,'end')
  const knot=inspect('  const c=bezier(a,b,{startAngle:0,startLength:1,intermediates:[{point: @,angle:0,incoming:1,outgoing:1}],endAngle:0,endLength:1})\n','@')
  assert.equal(knot?.selected.role,'intermediates[0].point')
  assert.equal(inspect('  const line=segment(@)\n','@'),undefined)
  assert.equal(inspect('  const line=segment(a, @)\n','@','// unrelated edit'),undefined)
  assert.equal(inspect('  const line=segment({start:a,end: @,unexpected:b})\n','@'),undefined)
  const withComment=before.replace('  return {a,b}','  // note\n  return {a,b}')
  const commentEnd=withComment.indexOf('// note')+'// n'.length
  const commentInsert='\n  const line=segment(a, )\n'
  const changed=withComment.slice(0,commentEnd)+commentInsert+withComment.slice(commentEnd)
  const current=inspectPatternIdentity({projectId:'draft',revision:'2',dependencies:[],files:[{path:'entry.ts',text:changed}]},{file:'entry.ts',exportName:'view'})
  const caret=changed.indexOf('segment(a, )')+'segment(a, '.length
  assert.equal(freshReferenceDraft(new Map([['entry.ts',withComment]]),new Map([['entry.ts',changed]]),current,sdk,'entry.ts',{start:caret,end:caret}),undefined,'insertion inside an existing comment is not a statement-boundary proof')
})

test('multiple erased prior values must reconstruct one exact executed SDK call',async()=>{
  const {inspectExistingReferenceDraft}=await import('../src/compiler.ts')
  const entry={file:'entry.ts',exportName:'view'}
  const text=`import {canvas,definePart,point,segment} from '@nuinuicad/sdk'
const Piece=definePart((_:object)=>{
  const a=point(0,0), b=point(10,10)
  const positional=segment(a, /* keep */ b)
  const named=segment({start:a,end: /* retain */ b})
  return {a,b,positional,named}
})
export const view=canvas({draw:()=>Piece({})})
`
  const prior={projectId:'existing',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]}
  const authority={...inspectPatternIdentity(prior,entry),trusted:true}
  const table=(await preparePattern(prior,entry,authority,{canvasPreview:true})).sourceSites!
  const inspect=(source:string,marker:string)=>{
    const current={...prior,revision:'2',files:[{path:'entry.ts',text:source}]}
    const at=source.indexOf(marker)+marker.length
    return inspectExistingReferenceDraft(table,prior,current,entry,{...inspectPatternIdentity(current,entry),trusted:true},'entry.ts',{start:at,end:at})
  }
  const positional=text.replace('segment(a, /* keep */ b)','segment( , /* keep */ )')
  const pick=inspect(positional,'segment( ')
  assert.equal(pick?.selected.role,'start')
  assert.deepEqual(pick?.holes.map(h=>h.role),['start','end'])
  assert.equal(inspect(positional,'/* keep */ ')?.selected.role,'end')
  const named=text.replace('segment({start:a,end: /* retain */ b})','segment({start: ,end: /* retain */ })')
  assert.equal(inspect(named,'/* retain */ ')?.selected.role,'end')
  assert.equal(inspect(positional.replace('const named','const altered'),'segment( '),undefined)
  assert.equal(inspect(positional.replace('/* keep */','/* changed */'),'segment( '),undefined)
  assert.equal(inspect(text.replace('segment(a, /* keep */ b)','segment( , /* keep */ c)'),'segment( '),undefined)
})

test('polyline admits actual typed literal point slots, not a dynamic list or spread',()=>{
  const source=`import {point,polyline} from '@nuinuicad/sdk'
const a=point(0,0),b=point(3,0),c=point(3,4)
const list=[a,b,c]
const one=polyline({points:[a,b,c]})
const two=polyline([a,b,c],true)
const three=polyline([a,b,c],{closed:true})
const four=polyline(list)
const five=polyline({points:[a,...list]})
`
  const calls=inspect(source).calls.filter(c=>c.operation==='polyline')
  assert.equal(calls.length,5)
  for(const call of calls.slice(0,3)){
    const slots=call.arguments.filter(a=>a.referenceKind==='point')
    assert.deepEqual(slots.map(a=>a.role),['points[0]','points[1]','points[2]'])
    assert.deepEqual(slots.map(a=>source.slice(a.value.start,a.value.end)),['a','b','c'])
  }
  for(const call of calls.slice(3))assert.equal(call.arguments.some(a=>a.referenceKind),false)
})

test('join uses actual typed literal Path slots; dynamic and spread lists remain opaque',()=>{
  const text=`import {point,segment,join} from '@nuinuicad/sdk'
const a=segment(point(0,0),point(1,0)),b=segment(point(1,0),point(1,1))
const paths=[a,b]
const one=join({paths:[a,b]}),two=join([a,b],false),three=join([a,b],{closed:false})
const dynamic=join(paths),spread=join([...paths])
`
  const calls=inspect(text).calls.filter(c=>c.operation==='join')
  assert.equal(calls.length,5)
  for(const call of calls.slice(0,3))assert.deepEqual(call.arguments.filter(a=>a.referenceKind).map(a=>[a.role,a.referenceKind]),[['paths[0]','path'],['paths[1]','path']])
  for(const call of calls.slice(3))assert.equal(call.arguments.some(a=>a.referenceKind),false)
})

test('onLine actual positional, named and mixed Path roles and numeric placement',()=>{
  const text=`import {point,segment,onLine} from '@nuinuicad/sdk'
const edge=segment(point(0,0),point(10,0))
const a=onLine(edge,3,'end'), b=onLine({path:edge,ratio:.5}), c=onLine(edge,{distance:4,from:'start'})
`
  const calls=inspect(text).calls.filter(c=>c.operation==='onLine')
  assert.equal(calls.length,3)
  for(const [i,call] of calls.entries()){
    assert.equal(call.arguments.find(a=>a.role==='path')?.referenceKind,'path')
    assert.equal(call.arguments.find(a=>a.role===(i===1?'ratio':'distance'))?.type,'number')
  }
})

test('scalar occupied roles and incomplete scalar drafts use genuine typed sites', async()=>{
  const {freshReferenceDraft}=await import('../src/source-sites.ts')
  const {referenceDraftHole}=await import('../src/reference-pick.ts')
  const before=`import {canvas,definePart,point,segment,pathDistance,distance,angle,tangentAngle,onLine} from '@nuinuicad/sdk'
const Piece=definePart(()=>{
const a=point(0,0),b=point(3,0),edge=segment(a,b)
const m=pathDistance(edge,a,b), n=distance({point1:a,point2:b})
const t=tangentAngle(edge,a), d=angle(a,b)
return {edge}
})
export const view=canvas({draw:()=>Piece({})})
`
  const sites=inspect(before)
  for(const [operation,expected] of [['pathDistance',[['path','path'],['point1','point'],['point2','point']]],['distance',[['point1','point'],['point2','point']]],['tangentAngle',[['path','path'],['point','point']]],['angle',[['point1','point'],['point2','point']]]] as const){
    const call=sites.calls.find(c=>c.operation===operation)!
    assert.deepEqual(call.arguments.filter(arg=>arg.referenceKind).map(arg=>[arg.role,arg.referenceKind]),expected)
  }
  const old=new Map([['entry.ts',before]])
  const erased=before.replace('pathDistance(edge,a,b)','pathDistance( ,a,b)')
  const slot=erased.indexOf('pathDistance( ')+'pathDistance('.length
  assert.equal(referenceDraftHole(sites,old,new Map([['entry.ts',erased]]),'entry.ts',slot)?.argument.role,'path')
  const insert=(marked:string)=>{
    const offset=marked.includes('@')?marked.indexOf('@'):marked.indexOf(')')
    const expression=marked.replace('@','')
    const inserted=before.replace('return {edge}', 'const extra='+expression+'\nreturn {edge}')
    const cursor=inserted.indexOf(expression)+offset
    const identity=inspectPatternIdentity({projectId:'scalar-draft',revision:'1',dependencies:[],files:[{path:'entry.ts',text:inserted}]},{file:'entry.ts',exportName:'view'})
    return {draft:freshReferenceDraft(old,new Map([['entry.ts',inserted]]),identity,sdk,'entry.ts',{start:cursor,end:cursor}),incomplete:incompleteArgument(new Map([['entry.ts',inserted]]),sdk,'entry.ts',cursor)}
  }
  assert.equal(insert('segment(a, )').draft?.selected.role,'end')
  assert.equal(insert('distance(a, )').draft?.selected.role,'point2')
  assert.equal(insert('distance(a, )').incomplete?.role,'point2')
  assert.equal(insert('pathDistance( ,a,b)').draft,undefined,'cursor is not at the earlier Path hole')
  for(const expression of ['onLine( @,3)','onLine({path: @,ratio:.25})','onLine( @,{distance:4})','pathDistance( @,a,b)','tangentAngle( @,a)']){
    assert.equal(insert(expression).draft?.selected.referenceKind,'path',expression)
    assert.equal(insert(expression).draft?.selected.role,'path',expression)
  }
  assert.deepEqual(insert('pathDistance( @,a, )').draft?.holes.map(h=>[h.role,h.referenceKind]),[['path','path'],['point2','point']])
})

test('intersection uses exact positional, named and mixed Path roles and typed options',()=>{
  const text=`import {point,segment,intersection} from '@nuinuicad/sdk'
const a=segment(point(0,0),point(10,0)),b=segment(point(5,-5),point(5,5))
const p=intersection(a,b,0,true),q=intersection({line1:a,line2:b,index:0,extensions:false}),r=intersection(a,b,{index:0,extensions:true})
`
  const calls=inspect(text).calls.filter(c=>c.operation==='intersection')
  assert.equal(calls.length,3)
  for(const c of calls){
    assert.deepEqual(c.arguments.filter(a=>a.referenceKind).map(a=>[a.role,a.referenceKind]),[['line1','path'],['line2','path']])
    assert.match(c.arguments.find(a=>a.role==='index')?.type??'',/^number(?: \| undefined)?$/)
    assert.match(c.arguments.find(a=>a.role==='extensions')?.type??'',/^(?:boolean(?: \| undefined)?|true|false)$/)
  }
})

test('common tangent has two typed path slots for every argument form',()=>{
  const calls=inspect(`import {point,arc,commonTangent} from '@nuinuicad/sdk'
const a=arc(point(0,0),5),b=arc(point(20,0),5)
const x=commonTangent(a,b,'external','left'),y=commonTangent({first:a,second:b,kind:'internal',side:'right'}),z=commonTangent(a,b,{kind:'external',side:'left'})
`).calls.filter(c=>c.operation==='commonTangent')
  assert.equal(calls.length,3)
  for(const c of calls){
    assert.deepEqual(c.arguments.filter(a=>a.referenceKind).map(a=>[a.role,a.referenceKind]),[['first','path'],['second','path']])
    assert.ok(c.arguments.some(a=>a.role==='kind'))
    assert.ok(c.arguments.some(a=>a.role==='side'))
  }
})

test('tangent offset has independent Path and Point roles and exclusive typed mode slots',()=>{
  const calls=inspect(`import {point,segment,tangentOffset} from '@nuinuicad/sdk'
const a=point(0,0),b=point(10,0),line=segment(a,b)
const x=tangentOffset(line,a,3,90),y=tangentOffset({line,base:a,distance:3,curveSide:'convex'}),z=tangentOffset(line,a,{distance:4,angle:45})
`).calls.filter(c=>c.operation==='tangentOffset')
  assert.equal(calls.length,3)
  for(const c of calls){
    assert.deepEqual(c.arguments.filter(a=>a.referenceKind).map(a=>[a.role,a.referenceKind]),[['line','path'],['base','point']])
    assert.equal(c.arguments.find(a=>a.role==='distance')?.type,'number')
    assert.equal(c.arguments.some(a=>a.role==='angle'),c!==calls[1])
    assert.equal(c.arguments.some(a=>a.role==='curveSide'),c===calls[1])
  }
})

test('Bezier feature point forms preserve exact source, direction and segmentIndex slots',()=>{
  const calls=inspect(`import {point,bezier,bezierExtremePoint,bezierBulgePoint} from '@nuinuicad/sdk'
const c=bezier(point(0,0),point(10,0),{startAngle:90,startLength:10,endAngle:270,endLength:10})
const a=bezierExtremePoint(c,90,0),b=bezierExtremePoint({source:c,direction:90,segmentIndex:0}),d=bezierExtremePoint(c,{direction:90,segmentIndex:0})
const e=bezierBulgePoint(c),f=bezierBulgePoint({source:c,segmentIndex:0}),g=bezierBulgePoint(c,{segmentIndex:0})
`).calls.filter(c=>c.operation==='bezierExtremePoint'||c.operation==='bezierBulgePoint')
  assert.equal(calls.length,6)
  for(const c of calls){
    assert.deepEqual(c.arguments.filter(a=>a.referenceKind).map(a=>[a.role,a.referenceKind]),[['source','path']])
    assert.equal(c.arguments.some(a=>a.role==='direction'),c.operation==='bezierExtremePoint')
  }
  assert.equal(calls[0]?.arguments.find(a=>a.role==='segmentIndex')?.type,'number')
})

test('extract preserves typed Point boundaries separately from symbolic endpoints',()=>{
  const calls=inspect(`import {point,segment,extract} from '@nuinuicad/sdk'
const a=point(0,0),b=point(10,0),cut=point(5,0),line=segment(a,b)
const x=extract(line,'start',cut),y=extract({source:line,left:cut,right:'end'}),z=extract(line,a,b)
`).calls.filter(c=>c.operation==='extract')
  assert.equal(calls.length,3)
  assert.deepEqual(calls.map(c=>c.arguments.filter(a=>a.referenceKind).map(a=>[a.role,a.referenceKind])),[[['source','path'],['right','point']],[['source','path'],['left','point']],[['source','path'],['left','point'],['right','point']]])
})

test('offsetLine maps typed ordered source slots in three forms; opaque lists have no individual edit authority',()=>{
  const calls=inspect(`import {point,segment,offsetLine} from '@nuinuicad/sdk'
const a=segment(point(0,0),point(1,0)),b=segment(point(1,0),point(1,1))
const paths=[a,b]
const one=offsetLine({sources:[a,b],distance:1,side:'left'})
const two=offsetLine([a,b],1), three=offsetLine([a,b],1,{closed:false,suppressTrimWarnings:true})
const dynamic=offsetLine(paths,1),spread=offsetLine([...paths],1)
`).calls.filter(c=>c.operation==='offsetLine')
  assert.equal(calls.length,5)
  for(const call of calls.slice(0,3)){
    assert.deepEqual(call.arguments.filter(a=>a.referenceKind).map(a=>[a.role,a.referenceKind]),[['sources[0]','path'],['sources[1]','path']])
    assert.equal(call.arguments.find(a=>a.role==='distance')?.type,'number')
  }
  for(const call of calls.slice(3))assert.equal(call.arguments.some(a=>a.referenceKind),false)
})

test('between preserves the Point inputs and exclusive placement slots',()=>{
  const calls=inspect(`import {point,between} from '@nuinuicad/sdk'
const a=point(0,0),b=point(8,6)
const x=between(a,b,{ratio:.5}),y=between({start:a,end:b,distance:7})
`).calls.filter(c=>c.operation==='between')
  assert.equal(calls.length,2)
  for(const c of calls)assert.deepEqual(c.arguments.filter(a=>a.referenceKind).map(a=>[a.role,a.referenceKind]),[['start','point'],['end','point']])
  assert.equal(calls[0]!.arguments.find(a=>a.role==='ratio')?.type,'number')
  assert.equal(calls[1]!.arguments.find(a=>a.role==='distance')?.type,'number')
})

test('polarLine preserves one Point input and explicit angle and length slots',()=>{
  const calls=inspect(`import {point,polarLine} from '@nuinuicad/sdk'
const a=point(0,0)
const x=polarLine(a,30,12),y=polarLine({start:a,angle:90,length:-4})
`).calls.filter(c=>c.operation==='polarLine')
  assert.equal(calls.length,2)
  for(const c of calls){
    assert.deepEqual(c.arguments.filter(a=>a.referenceKind).map(a=>[a.role,a.referenceKind]),[['start','point']])
    for(const role of ['angle','length'])assert.equal(c.arguments.find(a=>a.role===role)?.type,'number')
  }
})

test('lineDistance maps an actual Point and strict Segment source role in both argument forms',()=>{
  const calls=inspect(`import {point,segment,lineDistance} from '@nuinuicad/sdk'
const a=point(0,0),b=point(10,3),line=segment(a,b)
const x=lineDistance(a,line),y=lineDistance({point:b,line})
`).calls.filter(c=>c.operation==='lineDistance')
  assert.equal(calls.length,2)
  for(const c of calls)assert.deepEqual(c.arguments.filter(a=>a.referenceKind).map(a=>[a.role,a.referenceKind]),[['point','point'],['line','path']])
})

test('lineAngle retains two separate path operand roles and explicit endpoints',()=>{
  const calls=inspect(`import {point,segment,arc,lineAngle} from '@nuinuicad/sdk'
const a=point(0,0),line=segment(a,point(10,0)),curve=arc(a,10)
const x=lineAngle(line,'start',curve,'end'),y=lineAngle({line1:curve,endpoint1:'start',line2:line,endpoint2:'end'})
`).calls.filter(c=>c.operation==='lineAngle')
  assert.equal(calls.length,2)
  for(const c of calls){
    assert.deepEqual(c.arguments.filter(a=>a.referenceKind).map(a=>[a.role,a.referenceKind]),[['line1','path'],['line2','path']])
    assert.deepEqual(c.arguments.map(a=>a.role),['line1','endpoint1','line2','endpoint2'])
  }
})

test('spreadAngle numeric slots inspect by invocation, never by geometry or numeric equality',async()=>{
  const {inspectSourceEvaluation,validInspectionSites}=await import('../src/source-inspection.ts')
  const {matchingScalarLedgers,completeScalarRosters,validScalarUse}=await import('../src/scalar-invocation.ts')
  const {referencePickArgument}=await import('../src/source-sites.ts')
  const sites=inspect(`import {spreadAngle} from '@nuinuicad/sdk'
const radius=50
const a=spreadAngle(radius,25)
const b=spreadAngle({spread:25,length:radius})`)
  assert.equal(sites.calls.length,2)
  for(const call of sites.calls){
    assert.deepEqual(call.arguments.map(a=>a.role).sort(),['length','spread'])
    const target={site:call.id,instance:'entry',ordinal:0,frames:[],projection:'scalar' as const}
    const result=28.95502437185985
    const uses=['length','spread'].map(role=>({target,role,numeric:{operand:role==='length'?50:25,result}}))
    const receipts=[...uses.map(u=>({target,role:u.role,value:{kind:'number' as const,value:u.numeric.operand}})),{target,role:'result',value:{kind:'number' as const,value:result}}]
    assert.ok(completeScalarRosters(sites,uses,false)&&validInspectionSites(sites,receipts)&&matchingScalarLedgers(uses,receipts))
    for(const arg of call.arguments){
      assert.equal(arg.type,'number')
      assert.equal(referencePickArgument(sites,sites.identity,call.file,arg.value),undefined)
      const copy=arg.role==='length'?'50':'25'
      assert.deepEqual(inspectSourceEvaluation(sites,receipts,{file:call.file,offset:arg.value.start,...arg.value},[]),
        {status:'ok',rows:[{role:arg.role,unit:'mm',value:copy,copy}]})
    }
    const first=uses[0]!,second=uses[1]!
    assert.ok(validScalarUse(first,call.operation,undefined))
    assert.equal(validScalarUse({...first,input:{...target,projection:'result'}},call.operation,'point'),false)
    assert.equal(validScalarUse({...first,pathKinds:{input:'segment',result:'segment'}},call.operation,undefined),false)
    assert.equal(validScalarUse({target,role:first.role},call.operation,undefined),false)
    assert.equal(completeScalarRosters(sites,[first],false),false)
    assert.equal(completeScalarRosters(sites,[...uses,first],false),false)
    assert.equal(completeScalarRosters(sites,[first,{...second,numeric:{operand:101,result}}],false),false)
    assert.equal(matchingScalarLedgers([first],receipts),false)
    assert.equal(matchingScalarLedgers(uses.map(u=>({...u,role:u.role==='length'?'spread':'length'})),receipts),false)
    assert.equal(matchingScalarLedgers(uses.map(u=>({...u,target:{...target,ordinal:1}})),receipts),false)
    for(const [role,value] of [['length',0],['spread',-1],['spread',101],['result',181],['result',NaN]] as const)
      assert.equal(validInspectionSites(sites,receipts.map(r=>r.role===role?{...r,value:{kind:'number',value}}:r)),false)
    assert.equal(matchingScalarLedgers(uses,receipts.map(r=>r.role==='result'?{...r,value:{kind:'number',value:30}}:r)),false)
  }
})

test('transform draft roles require static source evidence and preserve typed axes',async()=>{
  const {freshReferenceDraft,planArgumentEdit}=await import('../src/source-sites.ts')
  const before=`import {point,segment,arc,canvas,definePart,transform as move,mirrorMove} from '@nuinuicad/sdk'
const Drawing=definePart(()=>{
  const a=point(0,0),b=point(2,3),line=segment(a,b),circle=arc(a,2,{startAngle:0,endAngle:90})
  const result=move(circle,{from:a})
  const radius=result.radius
  return {line,radius}
})
export const view=canvas({draw:()=>Drawing({})})`
  const old=new Map([['entry.ts',before]])
  const sites=inspect(before),call=sites.calls.find(c=>c.operation==='transform')!
  const files=new Map(old).set('origin.ts',origin)
  assert.equal(planArgumentEdit(sites,sites.identity,files,sdk,call.id,'source','line'),undefined)
  const insert=(marked:string)=>{
    const raw=before.replace('  return','  const added='+marked+'\n  return')
    const start=raw.lastIndexOf('@'),text=raw.slice(0,start)+raw.slice(start+1)
    const identity=inspectPatternIdentity({projectId:'moves',revision:'1',dependencies:[],files:[{path:'entry.ts',text}]},{file:'entry.ts',exportName:'view'})
    return freshReferenceDraft(old,new Map([['entry.ts',text]]),identity,sdk,'entry.ts',{start,end:start})
  }
  assert.equal(insert('move( @,{from:a})'),undefined)
  assert.equal(insert('move<typeof line>( @,{from:a})')?.selected.referenceKind,'path')
  assert.equal(insert('mirrorMove<typeof a>({source: @,axisPoint1:a,axisPoint2:b})')?.selected.referenceKind,'point')
  assert.deepEqual(insert('mirrorMove(line, @, )')?.holes.map(a=>a.role),['axisPoint1','axisPoint2'])
  assert.equal(insert('move({source:line,from:a,to: @})')?.selected.role,'to')
})

test('transform inspection selects authored keys and values and requires the complete current roster',async()=>{
  const {completeTransformRosters}=await import('../src/transform-invocation.ts')
  const {inspectSourceEvaluation,validInspectionSites}=await import('../src/source-inspection.ts')
  const text=`import {point,transform} from '@nuinuicad/sdk'
const pivot=point(0,0),angle=15
const moved=transform(pivot,{from:pivot,angle,scale:1+1,mirrorX:true})
const fixed=transform({source:pivot,from:pivot})`
  const sites=inspect(text),[call,fixed]=sites.calls.filter(c=>c.operation==='transform')
  assert.ok(call&&fixed)
  const target={site:call.id,instance:'entry',ordinal:0,frames:[],projection:'result',resultKind:'point'} as const
  const geometry={kind:'point',point:{x:0,y:0}} as const
  const base=['source','from','result'].map(role=>({target,role,value:geometry}))
  const settings=[
    {target,role:'angle',value:{kind:'number',value:15}},
    {target,role:'scale',value:{kind:'number',value:2}},
    {target,role:'mirrorX',value:{kind:'boolean',value:true}},
  ] as const
  const rows=[...base,...settings]
  for(const {role,value} of settings){
    const arg:import('../src/source-sites.ts').ArgumentSite=call.arguments.find(a=>a.role===role)!
    for(const span of [arg.key!,arg.value]){
      const copy=String(value.value)
      assert.deepEqual(inspectSourceEvaluation(sites,rows,{file:call.file,offset:span.start,...span},[]),
        {status:'ok',rows:[{role,value:copy,copy,unit:role==='angle'?'deg':'none'}]})
    }
    assert.equal(validInspectionSites(sites,rows.filter(row=>row.role!==role)),false)
  }
  assert.equal(validInspectionSites(sites,rows.map(row=>({...row,target:{...target,site:fixed.id}}))),false)
  assert.equal(validInspectionSites(sites,base.map(row=>({...row,target:{...target,site:fixed.id}}))),true)
  const missingKind={site:call.id,instance:'entry',ordinal:0,frames:[],projection:'result'} as const
  assert.equal(validInspectionSites(sites,rows.map(row=>({...row,target:missingKind}))),false)
  const uses=[0,1].flatMap(ordinal=>['source','from'].map(role=>({target:{...target,ordinal},role,invocationCount:2})))
  assert.ok(completeTransformRosters(sites,uses,false))
  assert.equal(completeTransformRosters(sites,uses.slice(0,2),false),false)
  assert.equal(completeTransformRosters(sites,uses.map(use=>({...use,invocationCount:1})),false),false)
})

test('tangent Step selection requires an authored angle-mode numeric literal',()=>{
  const text=`import {point,segment,tangentOffset} from '@nuinuicad/sdk'
const a=point(0,0),line=segment(a,point(0,10))
const x=tangentOffset(line,a,-0),y=tangentOffset({line,base:a,distance:3,curveSide:'convex'})
const z=tangentOffset(line,a,{distance:4*2,angle:+45})`
  const table=inspect(text)
  const select=(token:string)=>selectedTangentDragLiteral(table,'entry.ts',text,{start:text.indexOf(token),end:text.indexOf(token)+token.length})
  assert.equal(select('-0')?.literal.value,-0)
  assert.equal(select('+45')?.literal.role,'angle')
  assert.equal(select('4*2'),undefined)
  assert.equal(select('3'),undefined)
})

test('curveSide choice supports both forms while numeric Step requires named literals',()=>{
  const text=`import {point,bezier,tangentOffset} from '@nuinuicad/sdk'
const base=point(5,7.5),line=bezier(point(0,0),point(10,0),{startAngle:90,startLength:10,endAngle:270,endLength:10})
const side="convex",distance=11
const a=tangentOffset({line,base,distance:-0,curveSide:"concave"})
const b=tangentOffset(line,base,{distance:12,curveSide:'convex'})
const c=tangentOffset({line,base,distance:13,curveSide:side})
const d=tangentOffset({line,base,distance,curveSide:'convex'})
const e=tangentOffset({line,base,distance:14,angle:0})`
  const table=inspect(text)
  const select=(token:string,source=text)=>{
    const start=text.indexOf(token,token==='distance'?text.indexOf('const d='):0)
    assert.ok(start>=0)
    return selectedCurveSideStepLiteral(table,'entry.ts',source,{start,end:start+token.length})
  }
  assert.equal(select('-0')?.literal.value,-0)
  assert.equal(select('"concave"')?.literal.value,'concave')
  assert.equal(select("'convex'")?.literal.role,'curveSide')
  for(const token of ['12','13','14','concave','distance'])assert.equal(select(token),undefined)
  assert.equal(select('-0',text+' '),undefined)
})

test('nested record authority recognizes loop targets and only direct SDK group selection wrappers',()=>{
  const check=(use:string)=>{
    const text=`import {canvas,point,segment,group} from '@nuinuicad/sdk'
function draw(){
 const a=point(0,0),b=point(2,0),other=segment(a,b)
 const cutting={outline:{top:segment(a,b)}}
 ${use}
 return {cutting}
}
export const view=canvas({draw})`
    const files=[{path:'entry.ts',text}]
    const identity=inspectPatternIdentity({projectId:'nested-record-test',revision:'1',files,dependencies:[]},{file:'entry.ts',exportName:'view'})
    const table=analyzeCanvasSourceSites(identity,new Map(files.map(f=>[f.path,f.text])),sdk)
    return table.bindings?.find(binding=>text.slice(binding.name.start,binding.name.end)==='cutting')?.recordLiteral
  }
  for(const use of ['group(cutting)','group([cutting])','group([{inside:cutting}])','group({inside:cutting})']){
    assert.ok(check(use),use)
  }
  for(const use of [
    'for(cutting.outline.top of [other]){}',
    'for([cutting.outline.top] of [[other]]){}',
    'for({top:cutting.outline.top} of [{top:other}]){}',
    'for(cutting.outline.top in {}){}',
    'const alias=[cutting];group(alias)',
    'group([{...{},inside:cutting}])',
    'group([{["inside"]:cutting}])',
    'group([{get unrelated(){return other},inside:cutting}])',
  ])assert.equal(check(use),undefined,use)
})

test('Pick markers require the resolved SDK receiver, exact argument kind and independent uses',()=>{
  const text=`import {canvas,definePart,point,segment,pick as slot} from '@nuinuicad/sdk'
const Piece=definePart(()=>{
  const a=point(0,0)
  const pick={point:()=>a}
  const fake=segment(a,pick.point())
  const note='slot.point()' // slot.point()
  const waiting=segment({start:a,end:slot.point()})
  const linked=segment(waiting.end,a)
  return {a,fake,waiting,linked}
})
export const view=canvas({draw:()=>Piece({})})`
  const snapshot=(source:string)=>({projectId:'markers',revision:'1',files:[{path:'entry.ts',text:source}],dependencies:[]})
  const inspect=(source:string)=>{
    const identity=inspectPatternIdentity(snapshot(source),{file:'entry.ts',exportName:'view'})
    return analyzeCanvasSourceSites(identity,new Map([['entry.ts',source]]),sdk)
  }
  const ranges=(source:string)=>{
    const spans:Span[]=[]
    inspectCanvasEntries(snapshot(source),'entry.ts',args=>spans.push(...args.map(a=>a.value)))
    return spans
  }
  const start=text.lastIndexOf('slot.point()')
  assert.deepEqual(ranges(text),[{start,end:start+'slot.point()'.length}])
  const table=inspect(text)
  assert.equal(table.hasAuthorDiagnostics,undefined)
  assert.deepEqual(table.pendingPicks?.map(p=>text.slice(p.range.start,p.range.end)),
    ['segment({start:a,end:slot.point()})','segment(waiting.end,a)','waiting','linked'])
  assert.deepEqual(ranges(text.replace('end:slot.point()', 'end:slot.path()')),[])
  assert.deepEqual(ranges(text.replace('end:slot.point()', 'end:slot.point(/* keep */)')),[])
  assert.equal(inspect(text.replace('end:slot.point()', 'end:pick.point()')).pendingPicks,undefined)
  for(const escape of ['if(waiting) throw Error()', 'const read=()=>waiting.end', 'const value=String(waiting)']){
    assert.throws(()=>inspect(text.replace('return {a',escape+'\n  return {a')),/Pick marker/)
  }
  assert.ok(inspect(text.replace('const note=', 'const note:number=')).hasAuthorDiagnostics)
})

function markerTable(body:string,tail='export const view=canvas({draw:()=>Piece({})})'){
  const text=`import {canvas,definePart,point,segment,bezier,between,pick} from '@nuinuicad/sdk'
const Piece=definePart(()=>{
  const a=point(0,0), b=point(20,0)
  ${body}
})
${tail}`
  return checkedMarkerTable(text)
}
function checkedMarkerTable(text:string){
  const files=[{path:'entry.ts',text}]
  const identity=inspectPatternIdentity({projectId:'pick',revision:'1',files,dependencies:[]},{file:'entry.ts',exportName:'view'})
  return analyzeCanvasSourceSites(identity,new Map([['entry.ts',text]]),sdk)
}

test('a prepared Pick checks the exact replacement, role and current authority before returning a write',async()=>{
  const {prepareReferencePick}=await import('../src/compiler.ts')
  const entry={file:'entry.ts',exportName:'view'}
  const text=`import {canvas,definePart,point,segment,pick} from '@nuinuicad/sdk'
const Piece=definePart(()=>{
  const a=point(0,0),b=point(2,0),path=segment(a,b)
  const edge=segment(a,/*keep*/pick.point())
  return {a,b,path,edge}
})
export const view=canvas({draw:()=>Piece({})})`
  const source=(text:string,revision='1')=>({projectId:'pick',revision,dependencies:[],files:[{path:entry.file,text}]})
  const table=checkedMarkerTable(text)
  const site=table.calls.find(c=>c.arguments.some(a=>a.marker))!
  const current={...table.identity,trusted:true}
  const prepare=(name:string,authority=current,role='end')=>
    prepareReferencePick(table,source(text),entry,authority,site.id,role,name,'2')
  assert.equal(await prepare('b',{...current,trusted:false}),undefined)
  assert.equal(await prepare('b',{...current,revision:'old'}),undefined)
  assert.equal(await prepare('b',current,'missing'),undefined)
  assert.equal(await prepare('path'),undefined)
  const result=await prepare('b')
  assert.ok(result)
  const start=text.indexOf('pick.point()')
  assert.deepEqual(result.edit,{file:entry.file,range:{start,end:start+12},oldText:'pick.point()',newText:'b'})
  const changed=source(text.replace('pick.point()','b'),'2')
  const identity=inspectPatternIdentity(changed,entry)
  assert.deepEqual(result.authority,{...identity,trusted:true})
  assert.deepEqual(result.pattern.sourceSites?.identity,identity)
  assert.equal(result.pattern.sourceSites?.pendingPicks,undefined)
})

test('pending Pick never exposes a missing public member to another part or alias',()=>{
  const body='const edge=segment(a,pick.point()); return {a,b,edge}'
  const parent=`const Outer=definePart(()=>{
    const piece=Piece({})
    const flag=point(piece.edge?.end.x ?? 999,3)
    const next=segment(flag,pick.point())
    return {piece,flag,next}
  })
  export const view=canvas({draw:()=>Outer({})})`
  assert.throws(()=>markerTable(body,parent),/Pick marker/)
  assert.throws(()=>markerTable(body,'const Alias=Piece; '+parent.replace('piece=Piece','piece=Alias')),/Pick marker/)
  assert.throws(()=>markerTable(body,'const publicPart={Piece}; '+parent.replace('piece=Piece','piece=publicPart.Piece')),/Pick marker/)
  assert.throws(()=>markerTable(body,'export {Piece}; export const view=canvas({draw:()=>Piece({})})'),/Pick marker/)
  assert.ok(markerTable(body,'export const view=canvas({draw:()=>{return Piece({})}})').pendingPicks)
})

test('pending Pick refuses observable property reads before dropping an initializer',()=>{
  for(const read of ['left.p', "left['p']", '(left as {p:typeof a}).p']){
    assert.throws(()=>markerTable(`let x=0
      const left={get p(){x++;return a}}
      const c=segment(${read},pick.point())
      const m=point(x,0)
      return {a,b,c,m}`),/Pick marker/)
  }
  assert.throws(()=>markerTable('let x=0; const opts={get ratio(){x++;return .5}}; const m=between(a,pick.point(),opts); return {a,b,m}'),/Pick marker/)
  assert.throws(()=>markerTable('const opts={ratio:.5}; const alias=opts; const m=between(a,pick.point(),opts); return {a,b,m}'),/Pick marker/)
  assert.ok(markerTable('const s=segment(a,b); const e=segment(s.end,pick.point()); return {a,b,s,e}').pendingPicks)
})

test('pending Pick keeps a mixed endpoint addressable without exposing variable option fields',async()=>{
  const {referencePickArgument}=await import('../src/source-sites.ts')
  for(const [op,opts] of [['bezier','{startAngle:0,startLength:2,endAngle:0,endLength:2}'],['between','{ratio:.5}']] as const){
    const table=markerTable(`const opts=${opts}; const c=${op}(a,pick.point(),opts); return {a,b,c}`)
    assert.equal(table.hasAuthorDiagnostics,undefined)
    const call=table.calls.find(c=>c.operation===op)!
    const endpoint=call.arguments.find(a=>a.marker)!
    const {start,end}=endpoint.value
    for(const pos of [start,start+2,end]){
      assert.equal(referencePickArgument(table,table.identity,'entry.ts',{start:pos,end:pos})?.argument.role,'end')
    }
    assert.equal(referencePickArgument(table,table.identity,'entry.ts',{start,end})?.argument.role,'end')
    const options=call.arguments.find(a=>a.role==='options')!
    assert.equal(options.kind,'expression')
    assert.equal(referencePickArgument(table,table.identity,'entry.ts',options.value),undefined)
    assert.deepEqual(call.arguments.map(a=>a.role),['start','end','options'])
  }
})

test('pending Pick cannot reveal fallback geometry through the returned record or any enclosing record',()=>{
  for(const record of [
    '{a,b,edge,get flag(){return this.edge?.end ?? fallback}}',
    '{a,b,...prior,edge}',
    '{a,b,nested:{...prior,edge}}',
    '{a,b,nested:{edge},get flag(){return this.nested.edge?.end ?? fallback}}',
    '{a,b,[key]:prior.edge,edge}',
    '{a,b,"edge":prior.edge,edge}',
    '{a,b,__proto__:prior,edge}',
  ]){
    assert.throws(()=>markerTable(`const fallback=point(999,3),prior={edge:segment(a,fallback)},key='edge' as string
      const edge=segment(a,pick.point()),next=segment(b,pick.point())
      return ${record}`),/Pick marker/,record)
  }
  assert.ok(markerTable('const edge=segment(a,pick.point()); return {a,b,nested:{edge,kept:b}}').pendingPicks)
})

test('pending Pick requires a proven Canvas-only consumer even through namespaces and indexed access',()=>{
  const declarations=`import {canvas,definePart,point,segment,pick} from '@nuinuicad/sdk'
  namespace N {
    export const Part=definePart(()=>{
      const a=point(0,0),b=point(20,0)
      const edge=segment(a,pick.point())
      return {a,b,edge}
    })
  }`
  for(const access of ['N["Part"]','N.Part','({Part:N.Part}).Part']){
    assert.throws(()=>checkedMarkerTable(declarations+`
    const Outer=definePart(()=>{
      const piece=${access}({})
      const flag=point(piece.edge?.end.x ?? 999,3)
      const next=segment(flag,pick.point())
      return {piece,flag,next}
    })
    export const view=canvas({draw:()=>Outer({})})`),/Pick marker/)
  }
  assert.throws(()=>markerTable('const edge=segment(a,pick.point()); return {a,b,edge}',
    'const Empty=definePart(()=>({})); export const view=canvas({draw:()=>Empty({})})'),/Pick marker/)
})

test('pending Pick checks implicit SDK reads inside a nested call, including aliases and mutation',()=>{
  for(const setup of [
    'const coords={get x(){count++;return 0}, y:0}',
    'const raw={get x(){count++;return 0}, y:0}; const coords=raw',
    "const coords={x:0,y:0}; Object.defineProperty(coords,'x',{get(){count++;return 0}})",
  ]){
    assert.throws(()=>markerTable(`let count=0; ${setup}
      const c=segment(point(coords),pick.point())
      const m=point(count,0)
      return {a,b,c,m}`),/Pick marker/)
  }
  assert.ok(markerTable('const coords={x:0,y:0}; const c=segment(point(coords),pick.point()); return {a,b,c}').pendingPicks)
})

test('pending Pick accepts immutable intermediate points in data options and refuses accessors in the same record',()=>{
  const make=(knot:string)=>markerTable(`const k=point(10,5)
    const opts={startAngle:0,startLength:2,endAngle:0,endLength:2,
      intermediates:[{${knot},angle:0,incoming:1,outgoing:1}]}
    const c=bezier(a,pick.point(),opts)
    return {a,b,k,c}`)
  const table=make('point:k')
  assert.equal(table.hasAuthorDiagnostics,undefined)
  const args=table.calls.find(c=>c.operation==='bezier')!.arguments
  assert.deepEqual(args.map(a=>a.role),['start','end','options'])
  assert.equal(args[1]!.marker,true)
  assert.throws(()=>make('get point(){return k}'),/Pick marker/)
})

test('direct aggregate transform compiler roster preserves authored leaf paths, aliases and actual path projections',async()=>{
  const ts=(await import('typescript')).default
  const {createProgram,analyzeProgramSites}=await import('../src/source-sites.ts')
  const {proveDirectAggregateSource}=await import('../src/demand-aggregate-proof.ts')
  function proof(source:string,op='transform'){
    const text=`import {canvas,definePart,point,segment,transform,mirrorMove} from '@nuinuicad/sdk'
const Drawing=definePart({draw:()=>{
 const a=point(1,2),b=point(5,2),edge=segment(a,b),equal=point(1,2),alias=edge
 const box={edge,start:edge.start,alias,points:[a,a,equal]}
 const moved=${source}
 return {drawing:{moved}}
}})
export const view=canvas({draw:()=>Drawing({})})`
    const files=[{path:'entry.ts',text}],identity=inspectPatternIdentity({projectId:'aggregate-proof',revision:'1',files,dependencies:[]},{file:'entry.ts',exportName:'view'})
    const program=createProgram(new Map(files.map(f=>[f.path,f.text])),sdk,'entry.ts'),sites=analyzeProgramSites(identity,program,true)
    const file=program.getSourceFile('/author/entry.ts')!,transform=sites.calls.find(c=>c.operation===op)!
    const argument=transform?.arguments.find(a=>a.role==='source')
    if(!argument)return
    let node:import('typescript').CallExpression|undefined,operand:import('typescript').Expression|undefined
    function visit(n:import('typescript').Node){
      if(ts.isCallExpression(n)&&n.getStart(file)===transform.call.start)node=n
      if(ts.isExpression(n)&&n.getStart(file)===argument!.value.start&&n.end===argument!.value.end)operand=n
      ts.forEachChild(n,visit)
    }
    visit(file)
    assert.ok(node&&operand)
    const roster=proveDirectAggregateSource(program.getTypeChecker(),node,operand,new Map(sites.calls.map(c=>[c.call.start,c])))
    return {roster,sites}
  }
  const a=proof('transform(box,{from:a,to:b})')!
  assert.ok(a.roster)
  const [pA,pB,path,pEqual]=a.sites.calls
  assert.deepEqual(a.roster.map(row=>[row.path.join('.'),row.kind,row.site,row.projection]),[
    ['edge','path',path!.id,'result'],['start','point',path!.id,'start'],['alias','path',path!.id,'result'],
    ['points.0','point',pA!.id,'result'],['points.1','point',pA!.id,'result'],['points.2','point',pEqual!.id,'result']
  ])
  assert.notEqual(pA!.id,pEqual!.id,'equal coordinates do not imply equal source identities')
  const b=proof('mirrorMove([edge,edge.end,a],a,b)','mirrorMove')!
  assert.deepEqual(b.roster?.map(x=>[x.path.join('.'),x.projection,x.kind]),[['0','result','path'],['1','end','point'],['2','result','point']])
  const named=proof('transform({source:box,from:a,to:b})')!
  assert.deepEqual(named.roster?.map(x=>[x.path,x.projection]),a.roster.map(x=>[x.path,x.projection]))
  for(const source of ['transform({...box},{from:a})','transform({["edge"]:edge},{from:a})','transform({"0":edge,a},{from:a})','transform({edge,empty:[]},{from:a})','transform([a,,b],{from:a})','transform(a,{from:b})']){
    assert.equal(proof(source)?.roster,undefined,source)
  }
  assert.ok(pB)
})

test('ordinary preparation derives exact Canvas entries and markers from its own Program without changing executable proof',async()=>{
  const text=`import {canvas,definePart,point,segment,pick as slot} from '@nuinuicad/sdk'
import {x} from './part.ts'
const Part=definePart(()=>{
  const a=point(x,2)
  const shadow={point:()=>a}
  const ordinary=segment(a,shadow.point())
  const draft=segment(a,slot.point())
  return {a,ordinary,draft}
})
export const view=canvas({draw:()=>Part({})})
export const alternate=canvas({draw:()=>Part({})})`
  const entry={file:'entry.ts',exportName:'view'}
  const snapshot={projectId:'shared-entry',revision:'one',files:[{path:'entry.ts',text},{path:'part.ts',text:'export const x=9'}],dependencies:[]}
  const identity=inspectPatternIdentity(snapshot,entry),authority={...identity,trusted:true}
  let markers:readonly import('../src/source-sites.ts').ArgumentSite[]=[]
  const entries=inspectCanvasEntries(snapshot,entry.file,args=>{markers=args})
  const seen:import('../src/compiler.ts').CanvasSourceDiscovery[]=[]
  const fresh=await preparePattern(snapshot,entry,authority,{canvasPreview:true})
  const shared=await preparePattern(snapshot,entry,authority,{canvasPreview:true,onCanvasDiscovery:data=>seen.push(data)})
  assert.deepEqual(shared,fresh)
  assert.deepEqual(seen,[{file:entry.file,sourceFingerprint:identity.sourceFingerprint,entries,markers}])
  assert.deepEqual(entries,['alternate','view'])
  assert.equal(markers.length,1)
  assert.equal(text.slice(markers[0]!.value.start,markers[0]!.value.end),'slot.point()')
  const changed={...snapshot,revision:'two',files:snapshot.files.map(f=>f.path===entry.file?{...f,text:text.replace('export const alternate','const alternate')}:f)}
  const changedIdentity=inspectPatternIdentity(changed,entry)
  await preparePattern(changed,entry,{...changedIdentity,trusted:true},{canvasPreview:true,onCanvasDiscovery:data=>seen.push(data)})
  assert.notEqual(seen[1]!.sourceFingerprint,seen[0]!.sourceFingerprint)
  assert.deepEqual(seen[1]!.entries,['view'])
  const missing={...changed,revision:'three',files:changed.files.map(f=>f.path===entry.file?{...f,text:f.text.replace('export const view','const view')}:f)}
  await assert.rejects(()=>preparePattern(missing,entry,{...inspectPatternIdentity(missing,entry),trusted:true},{canvasPreview:true,onCanvasDiscovery:data=>seen.push(data)}),/not an explicit Canvas/)
  assert.equal(seen.length,2,'invalid entry does not publish a shared discovery result')
})

const header=`import {canvas,definePart,point,segment,type Path,type Point,type Named} from '@nuinuicad/sdk'
const Draw=definePart({draw:()=>{
 const box:Named<Path>={}, other:Named<Path>={}
 const nested={anchors:{} as Named<Point>}
 nested.anchors.base=point(0,0)
 box.side=segment(nested.anchors.base,point(10,0))
 other.decoy=segment(point(0,0),point(10,0))
`
const footer=`
 box.future=segment(point(0,1),point(10,1))
 return {drawing:{box,other},refs:{box,nested}}
}})
export const view=canvas({draw:()=>Draw({})})`
function snapshot(text:string){
  return {projectId:'named-source',revision:'test',dependencies:[],files:[{path:'entry.ts',text}]}
}
function query(body:string,marker:string){
  const text=header+body+footer
  const offset=text.indexOf(marker)+marker.length
  assert.ok(offset>=marker.length)
  return {text,query:inspectNamedMember(snapshot(text),'entry.ts',offset)}
}
function names(result:ReturnType<typeof inspectNamedMember>){return result?.candidates.map(row=>row.name)}

test('actual checked named source query distinguishes identical boxes and preceding keys at exact ranges',()=>{
  const {text,query:result}=query(' const selected=box.side\n','selected=box.side')
  assert.ok(result)
  assert.equal(result.status,'initialized')
  assert.deepEqual(names(result),['side'])
  assert.equal(text.slice(result.range.start,result.range.end),'side')
  assert.equal(text.slice(result.binding.start,result.binding.end),'box')
  assert.equal(result.definition?.start,text.indexOf('box.side=')+'box.'.length)
  assert.deepEqual(result.members,[])
  const nested=query(' const selected=nested.anchors.base\n','selected=nested.anchors.base')
  assert.equal(nested.query?.status,'initialized')
  assert.deepEqual(nested.query?.members,['anchors'])
  assert.deepEqual(names(nested.query),['base'])
  assert.equal(nested.query?.definition?.start,nested.text.indexOf('nested.anchors.base=')+'nested.anchors.'.length)
  const other=query(' const selected=other.decoy\n','selected=other.decoy')
  assert.deepEqual(names(other.query),['decoy'])
  assert.equal(other.query?.definition?.start,other.text.indexOf('other.decoy=')+'other.'.length)
  const values=query(' const data:Named<number>={};data.width=12;const selected=data.width\n','selected=data.width')
  assert.equal(values.query?.status,'initialized')
  assert.deepEqual(values.query?.candidates.map(row=>[row.name,row.kind]),[['width','number']])
  const lhs=query('','box.side')
  assert.equal(lhs.query?.status,'definition')
  assert.deepEqual(names(lhs.query),[])
})

test('incomplete member and typo query does not authorize an executable read or a later declaration',async()=>{
  const empty=query(' const selected=(box.)\n','selected=(box.')
  assert.equal(empty.query?.status,'incomplete')
  assert.deepEqual(names(empty.query),['side'])
  assert.equal(empty.query?.range.start,empty.query?.range.end)
  const partial=query(' const selected=box.si\n','selected=box.si')
  assert.equal(partial.query?.status,'unknown')
  assert.deepEqual(names(partial.query),['side'])
  assert.equal(partial.query?.definition,undefined)
  const future=query(' const selected=box.future\n','selected=box.future')
  assert.equal(future.query?.status,'not-initialized')
  assert.deepEqual(names(future.query),['side'])
  assert.equal(future.query?.definition,undefined)
  const entry={file:'entry.ts',exportName:'view'}
  const valid=snapshot(query(' const selected=box.side\n','selected=box.side').text)
  const compiled=await preparePattern(valid,entry,{...inspectPatternIdentity(valid,entry),trusted:true},{canvasPreview:true,selective:true,selectiveObserveSource:true})
  assert.equal(compiled.sourceSites,undefined)
  assert.deepEqual(compiled.selective?.sourceUniquePaths,[])
  assert.ok(compiled.selective?.sequentialMembers?.some(row=>row.members.join('.')==='side'))
  for(const {text} of [partial,future]){
    const current=snapshot(text)
    await assert.rejects(preparePattern(current,entry,{...inspectPatternIdentity(current,entry),trusted:true},{canvasPreview:true,selective:true,selectiveObserveSource:true}),/Unsupported sequential|Unsupported selective/)
  }
})

test('named source query never takes ordinary TS members or unsafe record ownership',()=>{
  const escaped=query(' const alias=nested.anchors\n','alias=nested.anchors')
  assert.equal(escaped.query,undefined)
  const ordinary=query(' const selected=box.side.end\n','selected=box.side.end')
  assert.equal(ordinary.query,undefined)
  const untyped=header.replace('box:Named<Path>','box:Record<string,any>')+' const selected=box.side\n'+footer
  assert.equal(inspectNamedMember(snapshot(untyped),'entry.ts',untyped.indexOf('selected=box.side')+'selected=box.side'.length),undefined)
  for(const extra of [' const alias=box\n',' box.side=other.decoy\n',' box["later"]=other.decoy\n',' delete box.side\n']){
    const {query:result}=query(extra+' const selected=box.side\n','selected=box.side')
    assert.equal(result,undefined,extra)
  }
  const earlyReturn=query(' return {drawing:{box}}\n const selected=box.side\n','selected=box.side')
  assert.equal(earlyReturn.query,undefined)
  const fake=header.replace('const Draw=definePart','const fake=(options:unknown)=>options;const Draw=fake')+' const selected=box.side\n'+footer
  assert.equal(inspectNamedMember(snapshot(fake),'entry.ts',fake.indexOf('selected=box.side')+'selected=box.side'.length),undefined)
  const text='const box:Record<string,number>={};box.side=12;const selected=box.side'
  assert.equal(inspectNamedMember(snapshot(text),'entry.ts',text.length),undefined)
})

test('stock TypeScript index signature does not provide finite-key completion or navigation',()=>{
  const file='/entry.ts',text='type Named<T>=Record<string,T>; const box:Named<number>={};box.side=12;const other:Named<number>={};other.side=18;const use=box.side;const typo=box.sdie;box.'
  const options:ts.CompilerOptions={target:ts.ScriptTarget.ES2023,strict:true,noUncheckedIndexedAccess:true}
  const service=ts.createLanguageService({
    getCompilationSettings:()=>options,getScriptFileNames:()=>[file],getScriptVersion:()=> '1',
    getScriptSnapshot:path=>{const source=path===file?text:ts.sys.readFile(path);return source===undefined?undefined:ts.ScriptSnapshot.fromString(source)},
    getCurrentDirectory:()=> '/',getDefaultLibFileName:config=>ts.getDefaultLibFilePath(config),fileExists:ts.sys.fileExists,readFile:ts.sys.readFile
  })
  try{
    const offset=text.indexOf('use=box.side')+'use=box.'.length
    assert.deepEqual(service.getSemanticDiagnostics(file),[])
    assert.deepEqual(service.getCompletionsAtPosition(file,text.length,{})?.entries,[])
    assert.equal(service.getRenameInfo(file,offset,{}).canRename,false)
    assert.deepEqual(service.getDefinitionAtPosition(file,offset),[])
    assert.equal(service.getReferencesAtPosition(file,offset),undefined)
  }finally{service.dispose()}
})

test('ordinary availability and Canvas discovery share the checked Named UI roster, not a second Program',async()=>{
  const text=header+' const selected=box.side\n'+footer
  const current=snapshot(text),entry={file:'entry.ts',exportName:'view'}
  let independent:SequentialMemberDiscovery|undefined,fromCanvas:SequentialMemberDiscovery|undefined
  assert.deepEqual(inspectCanvasEntries(current,entry.file,undefined,members=>{independent=members}),['view'])
  await preparePattern(current,entry,{...inspectPatternIdentity(current,entry),trusted:true},{canvasPreview:true,onCanvasDiscovery:data=>{fromCanvas=data.namedMembers}})
  assert.ok(independent)
  assert.deepEqual(fromCanvas,independent)
  assert.deepEqual(independent.diagnostics,[])
  const selected=text.indexOf('selected=box.side')+'selected=box.'.length
  assert.deepEqual(sequentialMemberAt(independent,selected),inspectNamedMember(current,entry.file,selected))
  // A stock TypeScript declared property is not shadowed by this provider.
  const existingProperty=text.indexOf('nested.anchors.base=')+'nested.'.length
  assert.equal(sequentialMemberAt(independent,existingProperty),undefined)
  // All reads of the same record share their fields rather than copying
  // an entire named-box roster for each member access.
  const rows=independent.rows.filter(row=>text.slice(row.binding.start,row.binding.end)==='box')
  assert.ok(rows.length>=3)
  assert.ok(rows.every(row=>row.fields===rows[0]!.fields))
})

test('derived Named diagnostics admit only one exact unresolved direct read; incomplete dots remain unmarked',()=>{
  for(const [body,marker,status,message] of [
    [' const selected=box.sdie\n','selected=box.sdie','unknown','Unknown named member: sdie'],
    [' const selected=box.future\n','selected=box.future','not-initialized','Named member is not initialized yet: future'],
    [' const selected=(box.)\n','selected=(box.','incomplete',undefined],
  ] as const){
    const text=header+body+footer,current=snapshot(text)
    let discovered:SequentialMemberDiscovery|undefined
    inspectCanvasEntries(current,'entry.ts',undefined,members=>{discovered=members})
    assert.ok(discovered)
    const selected=sequentialMemberAt(discovered,text.indexOf(marker)+marker.length)
    assert.equal(selected?.status,status)
    assert.deepEqual(names(selected),['side'])
    assert.deepEqual(discovered.diagnostics,message?[{range:selected!.range,message}]:[])
  }
  const twoUnknown=header+' const first=box.sdie;const second=box.bogus\n'+footer
  let refused:SequentialMemberDiscovery|undefined
  inspectCanvasEntries(snapshot(twoUnknown),'entry.ts',undefined,members=>{refused=members})
  assert.equal(refused,undefined)
})

test('Named UI roster requires actual checked initializer and write compatibility, not just geometry kind',()=>{
  const wrongWrite=header.replace('box:Named<Path>','box:Named<number>')+' const selected=box.side\n'+footer
  const wrongLiteral=header.replace('box:Named<Path>={}','box:Named<Path>={hidden:12}')+' const selected=box.side\n'+footer
  const wrongNested=header.replace('anchors:{} as Named<Point>','anchors:{} as Named<number>')+' const selected=box.side\n'+footer
  for(const text of [wrongWrite,wrongLiteral,wrongNested]){
    const current=snapshot(text)
    assert.equal(inspectNamedMember(current,'entry.ts',text.indexOf('selected=box.side')+'selected=box.side'.length),undefined)
    let discovered:SequentialMemberDiscovery|undefined
    inspectCanvasEntries(current,'entry.ts',undefined,members=>{discovered=members})
    assert.equal(discovered,undefined,'incompatible typed initialization must not earn a Named roster')
  }
  const valid=header.replace('const Draw=','type Shapes=Named<Point|Path>\nconst Draw=').replace('box:Named<Path>','box:Shapes')+
    ' const unrelated:string=12\n box.marker=point(2,3)\n const selected=(box.)\n'+footer
  const result=inspectNamedMember(snapshot(valid),'entry.ts',valid.indexOf('selected=(box.')+'selected=(box.'.length)
  assert.equal(result?.status,'incomplete')
  assert.deepEqual(result?.candidates.map(row=>[row.name,row.kind]),[['side','path'],['marker','point']])
})

test('ordinary local Named complete binding capture is after final proved write; unsafe and private routes grant none',async()=>{
  const source=`import {canvas,definePart,point,segment,offset,type Named,type Path} from '@nuinuicad/sdk'
const Draw=definePart({draw:()=>{
 const box:Named<Path>={}
 box.side=segment(point(0,0),point(10,0)); // preserve
 const first=offset(box.side.end,1,2)
 box.upper=segment(box.side.end,point(10,5))
 return {drawing:{box,first}}
}})
export const view=canvas({draw:()=>Draw({})})`
  const prepare=async(text:string,selective=false)=>{
    const current=snapshot(text),entry={file:'entry.ts',exportName:'view'}
    return preparePattern(current,entry,{...inspectPatternIdentity(current,entry),trusted:true},{canvasPreview:true,...(selective?{selective:true,selectiveObserveSource:true}:{})})
  }
  const ordinary=await prepare(source)
  const root=ordinary.sourceSites!.bindings!.find(row=>row.sequential)!
  assert.equal(source.slice(root.initializer.start,root.initializer.end),'{}')
  assert.equal(root.sequential!.captureAt,source.indexOf('box.upper=segment(box.side.end,point(10,5))')+'box.upper=segment(box.side.end,point(10,5))'.length)
  assert.equal(root.sequential!.members.find(row=>row.members.join('.')==='side')?.producer?.site,'entry.ts:'+source.indexOf('segment(point(0,0),point(10,0))'))
  const first=ordinary.sourceSites!.calls.find(call=>call.operation==='offset')!
  assert.equal(first.arguments[0]?.definition?.range.start,source.indexOf('box.side=')+'box.'.length)
  assert.equal((await prepare(source,true)).selective?.sourceObservationSites?.bindings?.some(row=>row.sequential),false)
  const unsafe=[
    source.replace('const first=','box.side=segment(point(0,0),point(10,0));const first='),
    source.replace('const first=','const escape=box;const first='),
    source.replace('const first=','const premature=box.upper;const first='),
    source.replace('const first=','const unknown=box.sdie;const first='),
    source.replace('box.side=segment(','box.side=segment?.('),
    source.replace('box.side=segment(point(0,0),point(10,0))','box.side=segment(point(0,0),point(10,0),true)'),
  ]
  for(const text of unsafe){
    const pattern=await prepare(text)
    assert.equal(pattern.sourceSites!.bindings!.some(row=>row.sequential),false)
    assert.equal(pattern.sourceSites!.calls.find(call=>call.operation==='offset')?.arguments[0]?.definition,undefined)
  }
  const pending=source.replace('import {canvas,definePart,point,segment,offset','import {canvas,definePart,point,segment,offset,pick')
    .replace('segment(point(0,0),point(10,0))','segment(pick.point(),point(10,0))')
  await assert.rejects(prepare(pending),/unsupported Pick marker location/)
})

test('ordinary finite Named bulk publication has exact source and caller proof only for stable checked literals',async()=>{
 const source=`import {canvas,definePart,point,segment,offset,type Named,type Path} from '@nuinuicad/sdk'
const Piece=definePart({draw:()=>{
 const side=segment(point(0,0),point(40,0)),upper=segment(side.end,point(40,30))
 const cutting={side,upper} satisfies Named<Path>
 return {drawing:{cutting},refs:{outline:{cutting}}}
}})
const Draw=definePart({draw:()=>{
 const first=Piece({}),second=Piece({})
 const alias=second
 const guide=offset(alias.outline.cutting.upper.end,2,3)
 return {drawing:{first,second,guide}}
}})
export const view=canvas({draw:()=>Draw({})})`
 const prepare=async(text:string)=>{
   const current=snapshot(text),entry={file:'entry.ts',exportName:'view'}
   return preparePattern(current,entry,{...inspectPatternIdentity(current,entry),trusted:true},{canvasPreview:true})
 }
 const ordinary=await prepare(source),table=ordinary.sourceSites!
 const alias=table.bindings!.find(b=>source.slice(b.name.start,b.name.end)==='alias')!
 const finite=table.bindings!.find(b=>source.slice(b.name.start,b.name.end)==='cutting')!
 assert.ok(finite.recordLiteral&&finite.finiteNamed&&!finite.sequential)
 assert.deepEqual(finite.finiteNamed.members.map(m=>[m.members.join('.'),m.producer?.site]),[
   ['side','entry.ts:'+source.indexOf('segment(point(0,0),point(40,0))')],['upper','entry.ts:'+source.indexOf('segment(side.end,point(40,30))')]
 ])
 const member=alias.publicNamed!.part.members.find(m=>m.members.join('.')==='outline.cutting.upper')!
 assert.equal(source.slice(member.definition.range.start,member.definition.range.end),'upper')
 assert.equal(member.origin.site,'entry.ts:'+source.indexOf('segment(side.end,point(40,30))'))
 assert.equal(member.localMembers.join('.'),'upper')
 assert.equal(alias.publicNamed!.callerSite,'entry.ts:'+source.indexOf('Piece({})',source.indexOf('second=')))
 assert.equal(alias.publicNamed!.reads.some(row=>row.members.join('.')==='outline.cutting.upper.end'),true)
 assert.deepEqual(table.calls.find(c=>c.operation==='offset')?.arguments[0]?.definition,member.definition)
 for(const text of [
   source.replace('const alias=second','let alias=second'),
   source.replace('const alias=second','const alias=({other:second}).other'),
   source.replace('const alias=second','const alias=([second])[0]!'),
 ]){
   const result=await prepare(text)
   assert.equal(result.sourceSites!.bindings!.find(row=>text.slice(row.name.start,row.name.end)==='alias')?.publicNamed,undefined)
 }
 for(const text of [
   source.replace('return {drawing:{cutting},refs:', 'cutting.upper=side;return {drawing:{cutting},refs:'),
   source.replace('return {drawing:{cutting},refs:', 'if(Math.random()>0) return {drawing:{cutting},refs:{outline:{cutting:{side:upper,upper:side}}}};return {drawing:{cutting},refs:'),
   source.replace('satisfies Named<Path>','as Named<Path>'),
   source.replace('return {drawing:{cutting},refs:{outline:{cutting}}}','return {drawing:{cutting},refs:{outline:{other:cutting}}}'),
   source.replace('type Named,type Path','type Path').replace('const Piece=', 'type Named<T>=Record<string,T>;const Piece='),
 ]){
   const result=await prepare(text)
   const proof=result.sourceSites!.bindings!.find(row=>text.slice(row.name.start,row.name.end)==='alias')?.publicNamed
   assert.equal(proof?.part.members.some(member=>member.members.join('.')==='outline.cutting.upper')??false,false)
 }
})

test('Named object addition shares checked return roster and exact source selection without a partial or duplicate add',()=>{
  const text=`import {canvas,definePart,point,segment,type Named,type Path,type Point} from '@nuinuicad/sdk'
const Draw=definePart({draw:()=>{
 const base=point(0,0)
 const side=segment(base,point(40,0))
 const alias=side
 const upper=segment(side.end,point(40,30))
 const cutting={} satisfies Named<Path>
 const marks={} satisfies Named<Point>
 const other={upper} satisfies Named<Path>
 const late=segment(base,point(2,3))
 return {drawing:{cutting,marks,other,late},refs:{cutting,other}}
}})
export const view=canvas({draw:()=>Draw({})})`
  const current=snapshot(text),file='entry.ts'
  const caret=(at:number)=>({start:at,end:at})
  const at=(fragment:string)=>text.indexOf(fragment)
  const cursor=caret(at('const side'))
  const source=inspectNamedObjectAddition(current,file,[cursor])!
  assert.equal(source.route,'source')
  assert.deepEqual(source.targets.map(row=>[row.name,row.selected]),[['cutting',['side']],['other',['side']]])
  assert.deepEqual(source.targets.map(row=>[row.scopeName,row.preferenceKey]),[['Draw',JSON.stringify(['Draw','cutting'])],['Draw',JSON.stringify(['Draw','other'])]])
  const selected=[caret(at('side=segment')+2),caret(at('upper=segment')+2)]
  const multi=inspectNamedObjectAddition(current,file,selected)!
  assert.deepEqual(multi.targets.map(row=>[row.name,row.selected]),[['cutting',['side','upper']]])
  const object=inspectNamedObjectAddition(current,file,[caret(at('const cutting'))])!
  assert.equal(object.route,'object')
  assert.deepEqual(object.targets[0]?.candidates.map(row=>row.name),['side','upper'])
  const id=multi.targets[0]!.id
  assert.equal(proposeNamedObjectAddition(current,file,selected,id,['side']),undefined,'no partial source selection')
  assert.equal(proposeNamedObjectAddition(current,file,selected,id,['side','side']),undefined,'no duplicate source selection')
  assert.equal(proposeNamedObjectAddition(snapshot(text+'// changed dependency snapshot\n'),file,selected,id,['side','upper'],multi),undefined,'retained Program is not authority for changed bytes')
  assert.equal(proposeNamedObjectAddition(current,file,[cursor],id,['side'],multi),undefined,'retained Program is not authority for changed selection')
  assert.equal(proposeNamedObjectAddition(current,file,selected,id,['side','upper'],structuredClone(multi)),undefined,'only the issued checked inspection may retain Program')
  const edits=proposeNamedObjectAddition(current,file,selected,id,['upper','side'],multi)!
  assert.ok(edits.length)
  const patched=[...edits].reverse().reduce((value,edit)=>value.slice(0,edit.range.start)+edit.newText+value.slice(edit.range.end),text)
  assert.equal(patched,text.replace('cutting={} satisfies','cutting={ side, upper } satisfies'))
  assert.equal(inspectNamedObjectAddition(snapshot(patched),file,[caret(patched.indexOf('const cutting'))]),undefined,'existing members are not reoffered')
  assert.equal(inspectNamedObjectAddition(current,file,[caret(at('const alias'))]),undefined,'alias is not silently rewritten to original')
  assert.equal(inspectNamedObjectAddition(current,file,[caret(at('const late'))]),undefined,'a later declaration cannot be added before initialization')
  let refusal:import('../src/source-sites.ts').NamedObjectAdditionRefusal|undefined
  assert.equal(inspectNamedObjectAddition(current,file,[cursor,caret(at('const base'))],value=>{refusal=value}),undefined,'mixed Point and Path selection is not partially admitted')
  assert.deepEqual(refusal,{kind:'incompatible',name:'base',objectName:'cutting'})
  const shifted='// earlier comment\n'+text
  const shiftedTarget=inspectNamedObjectAddition(snapshot(shifted),file,[caret(shifted.indexOf('const side'))])!.targets[1]!
  assert.notEqual(shiftedTarget.id,source.targets[1]!.id)
  assert.equal(shiftedTarget.preferenceKey,source.targets[1]!.preferenceKey,'current checked scope, not previous offset')
  const otherPart=text.replace('const Draw=','const Second=').replace('()=>Draw({})','()=>Second({})')
  assert.notEqual(inspectNamedObjectAddition(snapshot(otherPart),file,[caret(otherPart.indexOf('const side'))])!.targets[1]!.preferenceKey,source.targets[1]!.preferenceKey)
  const nested=text.replace('const Draw=','function make(){const Draw=').replace('export const view=canvas({draw:()=>Draw({})})','return Draw}\nexport const view=canvas({draw:()=>make()({})})')
  const nestedTarget=inspectNamedObjectAddition(snapshot(nested),file,[caret(nested.indexOf('const side'))])?.targets.find(row=>row.name==='cutting')
  assert.ok(nestedTarget,'nested local authoring roster stays available')
  assert.equal(nestedTarget.preferenceKey,undefined,'no sticky name across unproved nested scopes')
  assert.ok(namedObjectContextSpans(text).some(span=>span.start<=cursor.start&&cursor.start<=span.end))
})

test('Named object addition preserves original trivia, rejects wrong owner/type/mutation and retains source-only scope',()=>{
  const text=`import {canvas,definePart,point,segment,type Named,type Path} from '@nuinuicad/sdk'
const Draw=definePart({draw:()=>{
 const side=segment(point(0,0),point(40,0))
 const upper=segment(side.end,point(40,30))
 const cutting={
   side, // preserve existing
 } satisfies Named<Path>
 return {drawing:{cutting},refs:{cutting}}
}})
export const view=canvas({draw:()=>Draw({})})`.replaceAll('\n','\r\n')
  const current=snapshot(text),file='entry.ts',at=text.indexOf('side, //'),selection=[{start:at,end:at}]
  const target=inspectNamedObjectAddition(current,file,selection)?.targets[0]
  assert.ok(target)
  assert.equal(target.name,'cutting')
  assert.deepEqual(target.candidates.map(c=>c.name),['upper'])
  const edits=proposeNamedObjectAddition(current,file,selection,target.id,['upper'])!
  const patched=[...edits].reverse().reduce((value,edit)=>value.slice(0,edit.range.start)+edit.newText+value.slice(edit.range.end),text)
  assert.equal(patched,text.replace('   side, // preserve existing\r\n','   side, // preserve existing\r\n   upper,\r\n'))
  for(const variant of [
    text.replace('satisfies Named<Path>','as Named<Path>'),
    text.replace('type Named,type Path','type Path').replace('const Draw=','type Named<T>=Record<string,T>;const Draw='),
    text.replace('return {drawing:{cutting}', 'cutting.side=upper;return {drawing:{cutting}'),
    text.replace('side, // preserve existing','...{side}, // preserve existing'),
    text.replace('side, // preserve existing','side:someUnknown, // preserve existing'),
    text.replace('side, // preserve existing','side:point(0,0), // preserve existing'),
  ]){
    const at=variant.indexOf('const cutting')
    assert.equal(inspectNamedObjectAddition(snapshot(variant),file,[{start:at,end:at}]),undefined)
  }
})


test('Named object addition never trims an outer or cross-Part Source selection to a valid local declaration',()=>{
  const text=`import {canvas,definePart,point,segment,type Named,type Path} from '@nuinuicad/sdk'
const Prior=definePart({draw:()=>{
 const foreign=segment(point(5,5),point(10,10))
 return {drawing:{foreign}}
}})
const Draw=definePart({draw:()=>{
 const side=segment(point(0,0),point(40,0))
 const upper=segment(point(0,10),point(40,10))
 const cutting={} satisfies Named<Path>
 return {drawing:{cutting},refs:{cutting}}
}})
export const view=canvas({draw:()=>Draw({})})`
  const current=snapshot(text),file='entry.ts',start=text.indexOf(' const side'),end=text.indexOf(' const upper')
  const valid=inspectNamedObjectAddition(current,file,[{start,end}])
  assert.deepEqual(valid?.targets.map(target=>target.selected),[['side']])
  for(const outside of [0,text.indexOf(' const foreign'),text.indexOf('const Draw=')]){
    assert.equal(inspectNamedObjectAddition(current,file,[{start:outside,end}]),undefined)
    assert.equal(proposeNamedObjectAddition(current,file,[{start:outside,end}],valid!.targets[0]!.id,['side']),undefined)
  }
  assert.equal(inspectNamedObjectAddition(current,file,[{start,end},{start:text.indexOf('foreign=segment'),end:text.indexOf('foreign=segment')}]),undefined)
})


function membershipFixture(members:string,returned='return {drawing:{cutting},refs:{base}}'){
  return `import {canvas,definePart,point,segment,type Named,type Path} from '@nuinuicad/sdk'
const Draw=definePart({draw:()=>{
 const base=point(0,0)
 const side=segment(base,point(10,0))
 const upper=segment(base,point(0,10))
 const lower=segment(base,point(0,-10))
 const extra=segment(base,point(20,10))
 const cutting={${members}} satisfies Named<Path>
 ${returned}
}})
export const view=canvas({draw:()=>Draw({})})`
}
function membership(text:string){
  const file='entry.ts',current=snapshot(text),start=text.indexOf('const cutting'),selection={start,end:start}
  const inspection=inspectNamedObjectMemberEdit(current,file,selection)
  const propose=(selected:string[])=>inspection&&proposeNamedObjectMemberEdit(current,file,selection,selected,inspection)
  const patch=(selected:string[])=>{const edits=propose(selected);return edits?.reduceRight((value,edit)=>value.slice(0,edit.range.start)+edit.newText+value.slice(edit.range.end),text)}
  return {current,file,selection,inspection,propose,patch}
}
test('Named membership offers selected and unselected rows, preserves declarations and rejects stale authority',()=>{
  const text=membershipFixture('side, top: upper, lower')
  const edit=membership(text)
  const spans=sourceRosterContextSpans(text)
  assert.ok(spans.members.some(span=>span.start<=edit.selection.start&&span.end>=edit.selection.end))
  assert.equal(spans.members.some(span=>span.start<=text.indexOf('const side')&&span.end>=text.indexOf('const side')),false)
  assert.deepEqual(edit.inspection?.rows.map(row=>[row.name,row.selected,row.sourceName]),[['side',true,'side'],['top',true,'upper'],['lower',true,'lower'],['extra',false,undefined]])
  assert.deepEqual(edit.propose(['side','top','lower']),[])
  assert.equal(edit.patch(['top','extra']),text.replace('{side, top: upper, lower}','{top: upper, extra}'))
  assert.equal(edit.propose(['side','side']),undefined)
  assert.equal(edit.propose(['unknown']),undefined)
  assert.equal(proposeNamedObjectMemberEdit(snapshot(text+'\n'),edit.file,edit.selection,['top'],edit.inspection!),undefined)
  assert.equal(proposeNamedObjectMemberEdit(edit.current,edit.file,edit.selection,['top'],structuredClone(edit.inspection!)),undefined)
})
test('Named membership preserves exact retained property text and trailing style for removal runs',()=>{
  for(const [members,keep,expected] of [
    ['side, upper, lower',['upper'],'upper'],
    ['side, upper, lower,',['side'],'side, '],
    ['side, upper, lower',['side','lower'],'side, lower'],
    ['side, upper, lower',[],''],
    ['side, upper, lower,',[],''],
  ] as const){
    const text=membershipFixture(members)
    assert.equal(membership(text).patch([...keep]),membershipFixture(expected),members+' -> '+keep)
  }
  const text=membershipFixture('\n   side,\n   upper,\n   lower,\n ').replaceAll('\n','\r\n')
  const patched=membership(text).patch(['side','lower','extra'])
  assert.ok(patched)
  assert.ok(patched.includes('side,\r\n   lower,\r\n   extra,\r\n'))
  assert.equal(patched.replaceAll('\r\n','').includes('\n'),false)
})
test('Named membership locks public, inline and comment-adjacent rows and rejects local broken reference',()=>{
  for(const body of ['return {drawing:{cutting},refs:{cutting}}','return {cutting}','const refs={base};return {drawing:{cutting},refs}']){
    const edit=membership(membershipFixture('side, upper',body).replace('const Draw=','export const Draw='))
    assert.deepEqual(edit.inspection?.rows.filter(row=>row.selected).map(row=>row.locked),['public','public'])
    assert.equal(edit.propose(['upper']),undefined)
    if(body!=='return {cutting}')assert.ok(edit.propose(['side','upper','extra']),body)
  }
  const comments=membership(membershipFixture('side, /* keep */ upper, lower'))
  assert.equal(comments.inspection?.rows.find(row=>row.name==='side')?.locked,'comment')
  assert.equal(comments.propose(['upper','lower']),undefined)
  const inline=membership(membershipFixture('side, direct: segment(base, point(5,2))'))
  assert.equal(inline.inspection?.rows.find(row=>row.name==='direct')?.locked,'binding')
  assert.equal(inline.propose(['side']),undefined)
  const referenced=membership(membershipFixture('side, upper','const n=cutting.side.length;return {drawing:{cutting},refs:{base,n}}'))
  assert.ok(referenced.inspection,'the reference is admitted; semantic recheck must block its removal')
  assert.equal(referenced.propose(['upper']),undefined)
  const dynamic=membership(membershipFixture('side, upper','const keys=Object.keys(cutting);return {drawing:{cutting},refs:{base}}'))
  assert.equal(dynamic.inspection,undefined)
})


test('Named membership rejects unsafe existing property keys and preserves full-replacement trailing comma style',()=>{
  for(const key of ['__proto__','constructor','prototype','toJSON','valueOf','toString','hasOwnProperty']){
    for(const property of [key,JSON.stringify(key)]){
      const text=membershipFixture(property+': side, upper')
      const checked=membership(text)
      assert.equal(checked.inspection,undefined,property)
      assert.equal(inspectNamedObjectAddition(checked.current,checked.file,[checked.selection]),undefined,property)
    }
  }
  const inline=membershipFixture('side, upper,')
  assert.equal(membership(inline).patch(['extra']),membershipFixture(' extra, '))
  const multiline=membershipFixture('\n       side,\n       upper,\n ').replaceAll('\n','\r\n')
  const patched=membership(multiline).patch(['extra'])
  assert.ok(patched)
  assert.ok(patched.includes('       extra,\r\n '),'original member indent and trailing comma preserved')
  assert.equal(patched.replaceAll('\r\n','').includes('\n'),false)
})


test('Named public membership may remove an unused key only from a nonexported Canvas-only Part',()=>{
  const text=membershipFixture('side, upper','return {drawing:{cutting},refs:{cutting}}')
  const edit=membership(text)
  assert.deepEqual(edit.inspection?.rows.filter(row=>row.selected).map(row=>row.locked),[undefined,undefined])
  assert.equal(edit.patch(['upper']),text.replace('{side, upper}','{upper}'))
  const alternate=text.replace('draw:()=>Draw({})','draw:()=>{return Draw({})}')
  assert.ok(membership(alternate).propose(['upper']))
  assert.ok(membership(text+'\nfunction unrelated(Draw:number){return Draw};const other={Draw:1}').propose(['upper']))
  const imported=text.replace('const Draw=',"import {anchor} from './base.ts'\nconst Draw=").replace('const base=point(0,0)','const base=anchor')
  const input={...snapshot(imported),files:[{path:'entry.ts',text:imported},{path:'base.ts',text:"import {point} from '@nuinuicad/sdk'; export const anchor=point(0,0)"}]}
  const start=imported.indexOf('const cutting'),selection={start,end:start},inspection=inspectNamedObjectMemberEdit(input,'entry.ts',selection)
  assert.ok(inspection)
  const proposed=proposeNamedObjectMemberEdit(input,'entry.ts',selection,['upper'],inspection)
  assert.ok(proposed?.length)
  assert.equal(proposed[0]?.newText,'{upper}')
  assert.equal(proposeNamedObjectMemberEdit({...input,files:[input.files[0]!,{path:'base.ts',text:input.files[1]!.text+'\n'}]},'entry.ts',selection,['upper'],inspection),undefined)

  for(const variant of [
    text.replace('const Draw=','export const Draw='),
    text+'\nexport {Draw as Alias}',
    text+'\nexport default Draw',
    text+'\nexport type Exposed=typeof Draw',
    text+'\nconst alias=Draw',
    text+'\nconst escaped={Draw}',
    text+'\nconst dynamic=eval("1")',
    text+"\nimport {unresolved} from './missing.ts'",
    text+'\nconst materialized=Draw({})',
    text.replace('draw:()=>Draw({})','draw:()=>{const result=Draw({});return result}'),
    text.replace('draw:()=>Draw({})','draw:()=>true?Draw({}):Draw({})'),
    text.replace('return {drawing:{cutting},refs:{cutting}}','const n=cutting.side.length;return {drawing:{cutting},refs:{cutting,n}}')
  ]){
    const unsafe=membership(variant)
    assert.ok(unsafe.inspection,variant)
    assert.equal(unsafe.propose(['upper']),undefined,variant)
  }
})

test('Named membership must not remove through unproven identity-returning presentation aliases',()=>{
  const base=membershipFixture('side, upper','const styled=style(cutting,{color:"accent"});return {drawing:{styled},refs:{styled}}')
    .replace('canvas,definePart,point,segment,','canvas,definePart,point,segment,style,').replace('const Draw=','export const Draw=')
  const edit=membership(base)
  assert.equal(edit.inspection,undefined,'an exported presentation alias can publish the same record')
  assert.equal(edit.propose(['upper']),undefined)
  const local=base.replace('export const Draw=','const Draw=').replace('return {drawing:{styled},refs:{styled}}','const count=Object.keys(styled).length;return {drawing:{styled},refs:{count}}')
  assert.equal(membership(local).inspection,undefined,'dynamic reads through the returned identity cannot be proved')
  assert.equal(membership(local).propose(['upper']),undefined)
})
