import {describe,expect,it} from 'vitest'
import {createCanvasRanges} from './typeScriptCanvasRange'
import {canvasSelection} from './typeScriptCanvasSelection'
import {createPartRangeResolver,logicalRangeChoiceLabels} from './typeScriptCanvasBelonging'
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
    const first=resolver.resolve({paths:[path[0]!]},all)![0]!
    expect(first.range.part).toBe(3);expect(first.paths).toEqual(path.slice(0,2))
    const next=resolver.resolve(first,all)![0]!
    expect(next.range.part).toBe(1);expect(next.paths).toEqual(path.slice(0,4))
    expect(resolver.resolve(next,all)).toBeUndefined()
    expect(resolver.resolve({paths:[path[0]!,path[1]!]},all)?.[0]?.range.part).toBe(3)
  })
  it('resolves emitted aliases by structural occurrence, not shared object identity',()=>{
    expect(resolver.resolve({paths:[path[2]!]},all)?.[0]?.range.part).toBe(4)
    expect(resolver.resolve({paths:[path[0]!,path[2]!]},all)?.[0]?.range.part).toBe(1)
    expect(resolver.resolve({paths:[path[0]!,path[4]!]},all)).toBeUndefined()
  })
  it('uses actual synthetic endpoint owner without inventing a new canonical body',()=>{
    expect(resolver.resolve({paths:[[...path[0]!,'end']]},all)?.[0]?.paths).toEqual(path.slice(0,2))
    expect(resolver.resolve({paths:[['outer.only.leaf','edge']]},all)).toBeUndefined()
  })
  it('keeps hidden bodies in the canonical containment but selects visible bodies only',()=>{
    const visible=new Set(all);visible.delete(key(path[1]!));visible.delete(key(path[3]!))
    const first=resolver.resolve({paths:[path[0]!]},visible)![0]!
    expect(first.paths).toEqual([path[0]])
    expect(resolver.resolve(first,visible)?.[0]?.paths).toEqual([path[0],path[2]])
    expect(resolver.resolve({paths:[path[1]!]},visible)).toBeUndefined()
  })
  it('requires current concrete instance and current logical range identity',()=>{
    expect(resolver.resolve({paths:path.slice(0,2),instanceSite:'leaf'},all)?.[0]?.range.part).toBe(1)
    expect(resolver.resolve({paths:[path[0]!,path[2]!],instanceSite:'leaf'},all)).toBeUndefined()
    expect(resolver.resolve({paths:path.slice(0,2),range:{tree:{...tree},part:3}},all)).toBeUndefined()
    expect(resolver.resolve({paths:[path[4]!],range:{tree,part:3}},all)).toBeUndefined()
  })
})

describe('accepted Canvas range projection',()=>{
  it('qualifies only colliding candidate kinds by their actual structural paths',()=>{
    const scoped={...tree,groups:{aliases:[{path:['piece.outline'],id:0},{path:['piece','outline'],id:1}],members:[[0],[0]]}}
    const ranges=createCanvasRanges(scoped,geometry,()=>false)
    const choices=ranges.next(canvasSelection([path[0]!]),true)!
    expect(choices.map(c=>c.range.group)).toEqual([undefined,0,1])
    expect(logicalRangeChoiceLabels(choices)).toEqual(['Part · outer.only.leaf','Group · ["piece.outline"]','Group · ["piece","outline"]'])
  })

  it('uses complete sibling occurrences and hidden bodies for strict Group expansion',()=>{
    const scoped={...tree,groups:{
      aliases:[{path:['forward'],id:0},{path:['outer','only','outline'],id:0},
        {path:['otherOutline'],id:1},{path:['edges'],id:2},{path:['both'],id:3},
        {path:['held'],id:4},{path:['empty'],id:5},{path:['duplicate'],id:6}],
      members:[[0,1],[2,3],[0,2],[0,1,2,3],null,[],[0,1]]
    }}
    const ranges=createCanvasRanges(scoped,geometry,()=>false)
    const choices=ranges.next(canvasSelection([path[0]!]),false)!
    expect(choices.map(c=>c.path)).toEqual([['outer','only','leaf'],['forward'],['edges'],['both'],['duplicate']])
    const outline=ranges.select(choices[1]!)!
    expect(outline.paths).toEqual([path[0]])
    expect(outline.single).toBeNull()
    const larger=ranges.next(outline,false)!
    expect(larger.map(c=>c.path)).toEqual([['outer'],['both']])
    const both=ranges.select(larger[1]!)!
    expect(both.paths).toEqual([path[0],path[2]])
    expect(ranges.next(both,false)).toBeUndefined()
    expect(ranges.next(canvasSelection([path[0]!,path[2]!]),true)?.map(c=>c.path)).toEqual([['outer'],['edges'],['both']])
    const edges=ranges.next(canvasSelection([path[0]!,path[2]!]),false)![1]!
    const expanded=ranges.next(ranges.select(edges)!,false)!
    expect(expanded.map(c=>c.path)).toEqual([['outer'],['both']])
    expect(expanded[1]!.paths).toEqual(edges.paths)
    const part=ranges.next(canvasSelection([path[2]!]),false)![0]!
    expect(ranges.next(ranges.select(part)!,false)?.map(c=>c.path)).toEqual([['outer'],['both']])
    expect(ranges.next(canvasSelection([path[4]!]),true)).toBeUndefined()
  })

  it('reuses eligibility, measures only the committed curve and keeps fixed world bounds',()=>{
    let reads=0
    const curve:CanvasGeometry={kind:'bezier',path:path[0]!,get segments(){
      reads++
      return [{start:{x:0,y:0},control1:{x:0,y:12},control2:{x:8,y:12},end:{x:8,y:0}}]
    }}
    const ranges=createCanvasRanges(tree,[curve,...geometry.slice(1)],()=>false)
    const ordinary=canvasSelection([path[0]!])
    const next=ranges.next(ordinary,false)![0]!
    expect(ranges.next(ordinary,false)?.[0]).toBe(next)
    expect(reads).toBe(0)
    const selected=ranges.select(next)!
    expect(selected.paths).toEqual([path[0]])
    expect(selected.single).toBeNull()
    expect(selected.range?.bounds).toEqual({minX:0,minY:0,maxX:8,maxY:9})
    expect(ranges.next(selected,false)?.[0]?.range.part).toBe(1)
    expect(ranges.next(selected,false)?.[0]?.range.part).toBe(1)
    expect(reads).toBe(1)
    expect(ranges.select(next)).toBeUndefined()
    expect(ranges.next(ordinary,true)?.[0]?.paths).toEqual(path.slice(0,2))
  })
  it('refuses a partial frame when another selected body lacks a curve extent',()=>{
    const ranges=createCanvasRanges(tree,[{kind:'bezier',path:path[0]!,segments:[]},...geometry.slice(1)],()=>false)
    const next=ranges.next(canvasSelection([path[1]!]),true)![0]!
    expect(next.paths).toEqual(path.slice(0,2))
    expect(ranges.select(next)).toBeUndefined()
  })
  it('ascends only a matched instance and rejects foreign logical subjects',()=>{
    const ranges=createCanvasRanges(tree,geometry,site=>site==='leaf')
    const instance=canvasSelection({paths:path.slice(0,2),target:{kind:'call',site:'leaf'}})
    expect(ranges.next(instance,true)?.[0]?.range.part).toBe(1)
    expect(ranges.next(canvasSelection(instance.paths),true)?.[0]?.range.part).toBe(3)
    const mismatch=canvasSelection({paths:[path[0]!],target:{kind:'call',site:'leaf'}})
    expect(ranges.next(mismatch,true)).toBeUndefined()
    const selected=ranges.select(ranges.next(canvasSelection(instance.paths),true)![0]!)!
    expect(createCanvasRanges({...tree},geometry,()=>false).next(selected,true)).toBeUndefined()
  })
})

it('indexes named record ranges without conflating shared geometry aliases or dotted keys',async()=>{
  const {returnedTargetIndex}=await import('../../packages/pattern-runtime/src/returned-parts')
  const scoped:ReturnedParts={parts:[{...tree.parts[0]!,end:4}],bodies:[
    {path:['cutting','outline','top'],owner:0,object:4},
    {path:['cutting','outline','bottom'],owner:0,object:5},
    {path:['cutting.outline','top'],owner:0,object:4},
    {path:['seam','top'],owner:0,object:4}
  ],groups:{aliases:[{path:['group'],id:0}],members:[[0,3]]}}
  const index=returnedTargetIndex(scoped)
  expect(index.bodyByPath(['cutting','outline','top'])).toBe(0)
  expect(index.bodyByPath(['cutting.outline','top'])).toBe(2)
  expect(index.recordRange(['cutting'])).toEqual({start:0,end:2})
  expect(index.recordRange(['cutting','outline'])).toEqual({start:0,end:2})
  expect(index.recordRange(['cutting.outline'])).toEqual({start:2,end:3})
  expect(index.recordRange(['seam'])).toEqual({start:3,end:4})
  expect(index.recordRange(['cutting','outline','top'])).toBeUndefined()
  expect(index.recordRange(['group'])).toBeUndefined()
  expect(index.recordRange(['unemitted'])).toBeUndefined()
  const interleaved=returnedTargetIndex({...scoped,bodies:[scoped.bodies[0]!,scoped.bodies[2]!,scoped.bodies[1]!,scoped.bodies[3]!]})
  expect(interleaved.recordRange(['cutting'])).toBeUndefined()
  expect(interleaved.recordRange(['cutting','outline'])).toBeUndefined()
  const parts=returnedTargetIndex(tree)
  expect(parts.recordRange(['outer'])).toBeUndefined()
  expect(parts.recordRange(['outer','only','leaf'])).toBeUndefined()
})
