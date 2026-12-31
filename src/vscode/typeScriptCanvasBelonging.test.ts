import {describe,expect,it} from 'vitest'
import {createCanvasRanges} from './typeScriptCanvasRange'
import {canvasSelection} from './typeScriptCanvasSelection'
import {createPartRangeResolver} from './typeScriptCanvasBelonging'
import type {ReturnedParts} from '../../packages/pattern-runtime/src/returned-parts'
import type {CanvasGeometry} from '@nuinuicad/sdk/development'
const key=(path:readonly string[])=>JSON.stringify(path)
const frame=(site:string)=>({site,instance:site,definition:1,ordinal:0})
const tree:ReturnedParts={parts:[
  {path:[],parent:-1,object:0,frames:[frame('root')],start:0,end:5},
  {path:['outer'],parent:0,object:1,frames:[frame('outer')],start:0,end:4},
  {path:['outer','only'],parent:1,object:2,frames:[frame('only')],start:0,end:2},
  {path:['outer','only','leaf'],parent:2,object:3,frames:[frame('leaf')],start:0,end:2},
  {path:['outer','other'],parent:1,object:3,frames:[frame('leaf')],start:2,end:4},
],bodies:[
  {path:['outer','only','leaf','edge'],owner:3,object:4},
  {path:['outer','only','leaf','point'],owner:3,object:5},
  {path:['outer','other','edge'],owner:4,object:4},
  {path:['outer','other','point'],owner:4,object:5},
  {path:['outside'],owner:0,object:6},
]}
const geometry:CanvasGeometry[]=tree.bodies.flatMap<CanvasGeometry>(body=>body.path.at(-1)==='edge'?[{kind:'segment',path:body.path,start:{x:1,y:2},end:{x:3,y:4}},{kind:'point',path:[...body.path,'end'],point:{x:3,y:4}}]:[{kind:'point',path:body.path,point:{x:1,y:2}}])
const all=new Set(geometry.map(g=>key(g.path)))
const resolver=createPartRangeResolver(tree,geometry)
const path=tree.bodies.map(b=>b.path)
describe('returned structural Part selection',()=>{
  it('selects the nearest actual Part and ascends only to a strictly larger canonical range',()=>{
    const first=resolver.resolve({paths:[path[0]!]},all)!
    expect(first.range.part).toBe(3);expect(first.paths).toEqual(path.slice(0,2))
    const next=resolver.resolve(first,all)!
    expect(next.range.part).toBe(1);expect(next.paths).toEqual(path.slice(0,4))
    expect(resolver.resolve(next,all)).toBeUndefined()
    expect(resolver.resolve({paths:[path[0]!,path[1]!]},all)?.range.part).toBe(3)
  })
  it('resolves emitted aliases by structural occurrence, not shared object identity',()=>{
    expect(resolver.resolve({paths:[path[2]!]},all)?.range.part).toBe(4)
    expect(resolver.resolve({paths:[path[0]!,path[2]!]},all)?.range.part).toBe(1)
    expect(resolver.resolve({paths:[path[0]!,path[4]!]},all)).toBeUndefined()
  })
  it('uses actual synthetic endpoint owner without inventing a new canonical body',()=>{
    expect(resolver.resolve({paths:[[...path[0]!,'end']]},all)?.paths).toEqual(path.slice(0,2))
    expect(resolver.resolve({paths:[['outer.only.leaf','edge']]},all)).toBeUndefined()
  })
  it('keeps hidden bodies in the canonical containment but selects visible bodies only',()=>{
    const visible=new Set(all);visible.delete(key(path[1]!));visible.delete(key(path[3]!))
    const first=resolver.resolve({paths:[path[0]!]},visible)!
    expect(first.paths).toEqual([path[0]])
    expect(resolver.resolve(first,visible)?.paths).toEqual([path[0],path[2]])
    expect(resolver.resolve({paths:[path[1]!]},visible)).toBeUndefined()
  })
  it('requires current concrete instance and current logical range identity',()=>{
    expect(resolver.resolve({paths:path.slice(0,2),instanceSite:'leaf'},all)?.range.part).toBe(1)
    expect(resolver.resolve({paths:[path[0]!,path[2]!],instanceSite:'leaf'},all)).toBeUndefined()
    expect(resolver.resolve({paths:path.slice(0,2),range:{tree:{...tree},part:3}},all)).toBeUndefined()
    expect(resolver.resolve({paths:[path[4]!],range:{tree,part:3}},all)).toBeUndefined()
  })
})

describe('accepted Canvas range projection',()=>{
  it('reuses eligibility, measures only the committed curve and keeps fixed world bounds',()=>{
    let reads=0
    const curve:CanvasGeometry={kind:'bezier',path:path[0]!,get segments(){
      reads++
      return [{start:{x:0,y:0},control1:{x:0,y:12},control2:{x:8,y:12},end:{x:8,y:0}}]
    }}
    const ranges=createCanvasRanges(tree,[curve,...geometry.slice(1)],()=>false)
    const ordinary=canvasSelection([path[0]!])
    const next=ranges.next(ordinary,false)!
    expect(ranges.next(ordinary,false)).toBe(next)
    expect(reads).toBe(0)
    const selected=ranges.select(next)!
    expect(selected.paths).toEqual([path[0]])
    expect(selected.single).toBeNull()
    expect(selected.range?.bounds).toEqual({minX:0,minY:0,maxX:8,maxY:9})
    expect(ranges.next(selected,false)?.range.part).toBe(1)
    expect(ranges.next(selected,false)?.range.part).toBe(1)
    expect(reads).toBe(1)
    expect(ranges.select(next)).toBeUndefined()
    expect(ranges.next(ordinary,true)?.paths).toEqual(path.slice(0,2))
  })
  it('refuses a partial frame when another selected body lacks a curve extent',()=>{
    const ranges=createCanvasRanges(tree,[{kind:'bezier',path:path[0]!,segments:[]},...geometry.slice(1)],()=>false)
    const next=ranges.next(canvasSelection([path[1]!]),true)!
    expect(next.paths).toEqual(path.slice(0,2))
    expect(ranges.select(next)).toBeUndefined()
  })
  it('ascends only a matched instance and rejects foreign logical subjects',()=>{
    const ranges=createCanvasRanges(tree,geometry,site=>site==='leaf')
    const instance=canvasSelection({paths:path.slice(0,2),target:{kind:'call',site:'leaf'}})
    expect(ranges.next(instance,true)?.range.part).toBe(1)
    expect(ranges.next(canvasSelection(instance.paths),true)?.range.part).toBe(3)
    const mismatch=canvasSelection({paths:[path[0]!],target:{kind:'call',site:'leaf'}})
    expect(ranges.next(mismatch,true)).toBeUndefined()
    const selected=ranges.select(ranges.next(canvasSelection(instance.paths),true)!)!
    expect(createCanvasRanges({...tree},geometry,()=>false).next(selected,true)).toBeUndefined()
  })
})
