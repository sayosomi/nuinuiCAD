import {describe,expect,it} from 'vitest'
import {drawingLayerProjection,drawingLayerOwners,type ReturnedParts} from '../../packages/pattern-runtime/src/returned-parts'
import {acceptTypeScriptLayerView,acceptTypeScriptLayerProjectionView,changeTypeScriptLayerView} from './typeScriptLayerView'

const frames=(id:string)=>[{site:id,instance:id,definition:1,ordinal:0}]
const tree:ReturnedParts={
 parts:[{path:[],parent:-1,object:0,frames:frames('root'),start:0,end:2}],
 bodies:[{path:['a'],owner:0,object:1},{path:['b'],owner:0,object:2}],
 layers:{
  definitions:[{id:'one',name:'cut',frames:frames('root')},{id:'two',name:'cut',frames:frames('root')}],
  published:[],
  applications:[
   {site:'a',ownerPath:[],path:['a'],order:0,kind:'body',layer:'one',members:[0]},
   {site:'b',ownerPath:[],path:['b'],order:1,kind:'body',layer:'two',members:[1]}
  ]
 }
}
describe('TypeScript Layer view frame',()=>{
 it('individual and group operations follow the current projection and never change formal data',()=>{
  let frame=acceptTypeScriptLayerView(undefined,'entry',1,tree)
  const old=frame.presentation
  const change=(target:'row'|'name',key:string,action:'toggle'|'reset')=>frame=changeTypeScriptLayerView(frame,frame.presentation,{target,key,action})
  change('row','one','toggle')
  expect(frame.presentation.hiddenLayerIds).toEqual(new Set(['one']))
  expect(frame.presentation.namedGroups?.[0]?.state).toBe('mixed')
  expect(changeTypeScriptLayerView(frame,old,{target:'row',key:'two',action:'toggle'})).toBe(frame)
  expect(changeTypeScriptLayerView(frame,frame.presentation,{target:'row',key:'unknown',action:'toggle'})).toBe(frame)
  change('name','cut','toggle');expect(frame.presentation.hiddenLayerIds.size).toBe(0)
  change('name','cut','toggle');expect(frame.presentation.hiddenLayerIds).toEqual(new Set(['one','two']))
  change('row','one','reset');expect(frame.presentation.hiddenLayerIds).toEqual(new Set(['two']))
  change('name','cut','reset');expect(frame.presentation.hiddenLayerIds.size).toBe(0)
  expect(frame.tree).toBe(tree)
 })
 it('private admitted projection keeps the same labels, groups and overrides without a range/Part tree',()=>{
  const ordinary=acceptTypeScriptLayerView(undefined,'entry',1,tree)
  const privateFrame=acceptTypeScriptLayerProjectionView(undefined,'entry',1,drawingLayerProjection(tree),drawingLayerOwners(tree))
  expect(privateFrame.tree).toBeUndefined()
  expect(privateFrame.presentation).toEqual(ordinary.presentation)
  const changed=changeTypeScriptLayerView(privateFrame,privateFrame.presentation,{target:'name',key:'cut',action:'toggle'})
  expect(changed.presentation.hiddenLayerIds).toEqual(new Set(['one','two']))
  expect(changed.tree).toBeUndefined()
  expect(changed.projection).toBe(privateFrame.projection)
  expect(changed.owners).toBe(privateFrame.owners)
 })
 it('retains exact row overrides only through the same entry and declines obsolete publications',()=>{
  const first=acceptTypeScriptLayerView(undefined,'entry',1,tree)
  const hidden=changeTypeScriptLayerView(first,first.presentation,{target:'row',key:'one',action:'toggle'})
  const next=acceptTypeScriptLayerView(hidden,'entry',2,tree)
  expect(next.presentation.hiddenLayerIds).toEqual(new Set(['one']))
  expect(changeTypeScriptLayerView(next,hidden.presentation,{target:'row',key:'one',action:'toggle'})).toBe(next)
  const replaced:ReturnedParts={...tree,layers:{...tree.layers!,definitions:tree.layers!.definitions.filter(row=>row.id!=='one'),applications:tree.layers!.applications.filter(row=>row.layer!=='one')}}
  expect(acceptTypeScriptLayerView(next,'entry',3,replaced).presentation.viewOverrides?.size).toBe(0)
  expect(acceptTypeScriptLayerView(hidden,'another',2,tree).presentation.hiddenLayerIds.size).toBe(0)
 })
})
