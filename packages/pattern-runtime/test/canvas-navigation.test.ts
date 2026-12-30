import assert from 'node:assert/strict'
import { test } from 'vitest'
import { createCanvasNavigation, canvasSourceLocation } from '../src/canvas-navigation.ts'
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
