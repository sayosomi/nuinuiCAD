import assert from 'node:assert/strict'
import { test } from 'vitest'
import { createCanvasNavigation, canvasSourceLocation, nestedInstanceFrame } from '../src/canvas-navigation.ts'
import type { SourceSites, CallSite } from '../src/source-sites.ts'
import type { SourceOutput } from '@nuinuicad/sdk/development'
const call=(id:string,file:string,start:number,end:number,operation:string,definition?:CallSite['definition']):CallSite=>({id,file,fileHash:'hash',call:{start,end},operation,calleeEnd:start+1,argsStart:start+2,arguments:[],...(definition?{definition}:{})})
const line=call('line','piece.ts',20,40,'segment')
const a=call('a','main.ts',10,20,'part',{file:'piece.ts',range:{start:1,end:6}})
const b=call('b','main.ts',30,40,'part',a.definition)
const many=call('many','main.ts',50,60,'part',a.definition)
const sites={calls:[line,a,b,many],helpers:[],identity:{projectId:'p',revision:'1',sourceFingerprint:'sha',entry:{file:'main.ts',exportName:'view'},dependencies:[]}} satisfies SourceSites
const receipt=(site:string,instance:string,path:string[],projection:SourceOutput['projection']='result'):SourceOutput=>({site:line.id,instance,ordinal:0,projection,path,frames:[{site,instance,definition:1,ordinal:0}]})
const outputs=[receipt('a','a1',['a','line']),receipt('a','a1',['a','line','start'],'start'),receipt('b','b1',['b','line']),receipt('many','m1',['arr','0','line']),receipt('many','m2',['arr','1','line'])]
test('unique invocation groups visible members; repeated calls and definition are not guessed',()=>{
 const nav=createCanvasNavigation(sites,outputs,outputs.map(o=>o.path))
 assert.deepEqual(nav.fromSource('main.ts',12),{paths:[['a','line'],['a','line','start']],target:{site:'a',kind:'call'}})
 assert.deepEqual(nav.fromSource('main.ts',32)?.paths,[['b','line']])
 assert.equal(nav.fromSource('piece.ts',22),undefined)
 assert.equal(nav.fromSource('piece.ts',2),undefined)
 assert.equal(nav.fromSource('main.ts',52),undefined)
 const selected=nav.fromCanvas(['arr','1','line'])!
 assert.deepEqual(nav.fromSource('main.ts',52,selected)?.paths,[['arr','1','line']])
 assert.deepEqual(nav.fromSource('piece.ts',22,selected)?.paths,[['arr','1','line']])
 assert.deepEqual(nav.fromSource('piece.ts',2,selected)?.paths,[['arr','1','line']])
 assert.deepEqual(canvasSourceLocation(sites,selected.target),{file:'piece.ts',range:{start:20,end:40}})
 assert.deepEqual(canvasSourceLocation(sites,{site:'b',kind:'call'}),{file:'main.ts',range:{start:30,end:40}})
})
test('only painted paths, actual current receipts and valid source ranges can be navigated',()=>{
 const nav=createCanvasNavigation(sites,outputs,[['b','line']])
 assert.equal(nav.fromCanvas(['a','line']),undefined)
 assert.equal(nav.fromSource('main.ts',12),undefined)
 assert.deepEqual(nav.fromSource('piece.ts',40)?.paths,[['b','line']])
 assert.equal(nav.fromSource('piece.ts',41),undefined)
 assert.equal(nav.fromSource('other.ts',22),undefined)
 assert.deepEqual(nav.fromSource('piece.ts',22)?.paths,[['b','line']])
 assert.equal(canvasSourceLocation(sites,{site:'foreign',kind:'call'}),undefined)
})

test('active caret prefers inside over terminal; an exact selected round-trip range preserves the current receipt',()=>{
 const outer=call('outer','piece.ts',10,50,'segment')
 const other={...receipt('b','b1',['outer']),site:'outer'}
 const nav=createCanvasNavigation({...sites,calls:[...sites.calls,outer]},[outputs[2]!,other],[['b','line'],['outer']])
 assert.deepEqual(nav.fromSource('piece.ts',40)?.paths,[['outer']])
 const current=nav.fromCanvas(['b','line'])!
 assert.deepEqual(nav.fromSource('piece.ts',40,current,{start:20,end:40})?.paths,[['b','line']])
 assert.deepEqual(nav.fromSource('piece.ts',40,current,{start:21,end:40})?.paths,[['outer']])
})

test('projection priority never erases a different visible ordinal of the same call and frame',()=>{
 const whole=receipt('a','a1',['whole'])
 const start=receipt('a','a1',['whole','start'],'start')
 const endpoint={...receipt('a','a1',['endpoint'],'start'),ordinal:1}
 const nav=createCanvasNavigation(sites,[whole,start,endpoint],[whole.path,start.path,endpoint.path])
 assert.equal(nav.fromSource('piece.ts',22),undefined)
 const exact=nav.fromCanvas(['endpoint'])!
 assert.deepEqual(nav.fromSource('piece.ts',22,exact)?.paths,[['endpoint']])
 assert.deepEqual(createCanvasNavigation(sites,[whole,start],[whole.path,start.path]).fromSource('piece.ts',22)?.paths,[['whole']])
})

test('actual direct alias receipt reveals only the exact pair object at a coincident endpoint',()=>{
 const site={...line,id:'edge',operation:'edge'}
 const first={...receipt('a','a1',['pair','first','end'],'end'),site:'edge',projection:'first.end' as const,splitId:1,pathKind:'segment' as const}
 const exact={...receipt('a','a1',['pair','intersection']),site:'edge',projection:'intersection' as const,splitId:5}
 const binding={binding:'witness',instance:'a1',ordinal:0,count:1,totalCount:1,frames:exact.frames,members:[]}
 const withBinding={...exact,bindings:[binding]}
 const alias={...withBinding,path:['witness']}
 const table={...sites,calls:[site],bindings:[{id:'witness',file:'main.ts',fileHash:'hash',name:{start:100,end:107},initializer:{start:110,end:127},arrayLiteral:false,inspection:'point' as const,directReference:true as const}]}
 const rows=[first,withBinding,alias]
 const inspection={...binding,geometry:exact,value:{kind:'point' as const,point:{x:6,y:0}}}
 const visible=rows.map(o=>o.path)
 const nav=createCanvasNavigation(table,rows,visible,[inspection])
 assert.equal(createCanvasNavigation(table,rows,visible).fromSource('main.ts',116),undefined)
 const duplicate={...alias,bindings:[binding,binding]}
 assert.equal(createCanvasNavigation(table,[withBinding,duplicate],visible,[inspection]).fromSource('main.ts',116),undefined)
 const wrongFrame={...inspection,frames:inspection.frames.map(f=>({...f,ordinal:1}))}
 assert.equal(createCanvasNavigation(table,rows,visible,[wrongFrame]).fromSource('main.ts',116),undefined)
 assert.deepEqual(nav.fromSource('main.ts',116)?.paths,[['pair','intersection'],['witness']])
 assert.deepEqual(nav.fromSource('main.ts',102)?.paths,[['pair','intersection'],['witness']])
 assert.equal(createCanvasNavigation({...table,bindings:table.bindings.map(({directReference,...b})=>{assert.equal(directReference,true);return b})},rows,visible,[inspection]).fromSource('main.ts',116),undefined)
 const repeated=[0,1].map(ordinal=>({...exact,ordinal,splitId:5+ordinal,path:['pairs',String(ordinal),'intersection'],
   bindings:[{...binding,ordinal,count:2,totalCount:2}]}))
 const ledger=repeated.map(geometry=>({...inspection,ordinal:geometry.ordinal,geometry}))
 const paths=repeated.map(o=>o.path)
 const both=createCanvasNavigation(table,repeated,paths,ledger)
 assert.equal(both.fromSource('main.ts',116),undefined)
 assert.deepEqual(both.fromSource('main.ts',116,both.fromCanvas(paths[1]!))?.paths,[paths[1]])
 assert.deepEqual(createCanvasNavigation(table,repeated,[paths[0]!],ledger).fromSource('main.ts',116)?.paths,[paths[0]])
 const partial=[repeated[0]!,{...repeated[1]!,bindings:[]}]
 assert.equal(createCanvasNavigation(table,partial,paths,ledger).fromSource('main.ts',116),undefined)
 const foreign={...alias,splitId:99}
 assert.equal(createCanvasNavigation(table,[first,withBinding,foreign],visible,[inspection]).fromSource('main.ts',116),undefined)
})

test('Select Instance uses the nearest actual nested frame and full ancestry',()=>{
 const rootCall=call('root','main.ts',70,80,'part',a.definition)
 const table={...sites,calls:[...sites.calls,rootCall]}
 const rootFrame={site:'root',instance:'root1',definition:1,ordinal:0}
 const inner={site:'a',instance:'child1',definition:2,ordinal:0}
 const other={...inner,instance:'child2',ordinal:1}
 const first={...receipt('a','child1',['first','mark']),frames:[rootFrame,inner]}
 const sibling={...receipt('a','child1',['first','line']),frames:[rootFrame,inner]}
 const repeated={...receipt('a','child2',['second','mark']),frames:[rootFrame,other]}
 const distinctParent={...receipt('a','child1',['third','mark']),frames:[{...rootFrame,instance:'root2'},inner]}
 const root={...receipt('root','root1',['base']),frames:[rootFrame]}
 const rows=[first,sibling,repeated,distinctParent,root]
 const nav=createCanvasNavigation(table,rows,rows.map(o=>o.path))
 let ownerChecks=0
 assert.deepEqual(nestedInstanceFrame(first,site=>{ownerChecks++;return site==='a'}),inner)
 assert.equal(ownerChecks,1,'availability names only the selected concrete frame, not a membership roster')
 assert.equal(nestedInstanceFrame(root,()=>{throw Error('root cannot require membership')}),undefined)
 assert.deepEqual(nav.owningInstance(first.path),{paths:[first.path,sibling.path],target:{site:'a',kind:'call'}})
 assert.deepEqual(nav.owningInstance(repeated.path)?.paths,[repeated.path])
 assert.deepEqual(nav.owningInstance(distinctParent.path)?.paths,[distinctParent.path])
 assert.equal(nav.owningInstance(root.path),undefined)
 assert.equal(nav.owningInstance(['missing']),undefined)
})


test('a checked direct construction binding name navigates only actual current result occurrences',()=>{
 const table:SourceSites={...sites,bindings:[{id:'direct',file:'piece.ts',fileHash:'hash',name:{start:12,end:17},initializer:{start:20,end:40},arrayLiteral:false,computed:{site:'line',kind:'path',name:'edge'}}]}
 const whole=receipt('a','a1',['edge'])
 const endpoint=receipt('a','a1',['edge','start'],'start')
 const repeated={...whole,instance:'b1',frames:[{site:'b',instance:'b1',definition:1,ordinal:0}],path:['other']}
 const nav=createCanvasNavigation(table,[whole,endpoint],[whole.path,endpoint.path])
 assert.deepEqual(nav.fromSource('piece.ts',15)?.paths,[whole.path])
 assert.deepEqual(nav.fromSource('piece.ts',17)?.paths,[whole.path])
 const alias={...whole,path:['alias']}
 assert.deepEqual(createCanvasNavigation(table,[whole,alias],[whole.path,alias.path]).fromSource('piece.ts',15)?.paths,[whole.path,alias.path])

 assert.equal(createCanvasNavigation(table,[endpoint],[endpoint.path]).fromSource('piece.ts',15),undefined)
 const both=createCanvasNavigation(table,[whole,repeated],[whole.path,repeated.path])
 assert.equal(both.fromSource('piece.ts',15),undefined)
 assert.deepEqual(both.fromSource('piece.ts',15,both.fromCanvas(repeated.path))?.paths,[repeated.path])
 assert.equal(createCanvasNavigation({...table,bindings:table.bindings!.map(b=>({...b,fileHash:'stale'}))},[whole],[whole.path]).fromSource('piece.ts',15),undefined)
 assert.equal(createCanvasNavigation({...table,bindings:table.bindings!.map(b=>({...b,initializer:{start:21,end:40}}))},[whole],[whole.path]).fromSource('piece.ts',15),undefined)
 const wrongPartBinding={...table,bindings:[{...table.bindings![0]!,file:'main.ts',name:{start:2,end:7},initializer:{start:10,end:20},computed:{site:'a',kind:'point' as const,name:'fake'}}]}
 assert.equal(createCanvasNavigation(wrongPartBinding,[whole],[whole.path]).fromSource('main.ts',5),undefined)

})
