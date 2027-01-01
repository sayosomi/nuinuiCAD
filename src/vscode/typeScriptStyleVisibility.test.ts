import {describe,expect,it} from 'vitest'
import type {CanvasGeometry} from '@nuinuicad/sdk/development'
import type {ReturnedParts} from '../../packages/pattern-runtime/src/returned-parts'
import {projectTypeScriptPresentation} from '../geometry/typeScriptPresentation'
import {styleVisibleGeometry,typeScriptRevealShape} from './typeScriptStyleVisibility'
import {createCanvasRanges} from './typeScriptCanvasRange'
import {canvasSelection} from './typeScriptCanvasSelection'
import {typeScriptLayerPresentation} from './typeScriptLayerPresentation'
import {projectTypeScriptLayers} from '../geometry/typeScriptLayer'

const geometry:CanvasGeometry[]=[
  {kind:'segment',path:['part','edge'],start:{x:0,y:0},end:{x:10,y:0}},
  {kind:'point',path:['part','edge','start'],point:{x:0,y:0}},
  {kind:'point',path:['part','edge','end'],point:{x:10,y:0}},
  {kind:'point',path:['part','alias'],point:{x:0,y:0}},
  {kind:'point',path:['part','guide'],point:{x:9,y:10}}
]
const root={site:'root',instance:'root',definition:1,ordinal:0}
const child={site:'part',instance:'part',definition:2,ordinal:0}
const tree:ReturnedParts={
 parts:[{path:[],parent:-1,object:0,frames:[root],start:0,end:3},
  {path:['part'],parent:0,object:1,frames:[root,child],start:0,end:3}],
 bodies:[{path:geometry[0]!.path,owner:1,object:2},{path:geometry[3]!.path,owner:1,object:3},{path:geometry[4]!.path,owner:1,object:4}],
 styles:[{site:'hide',ownerPath:['part'],path:['part','edge'],order:0,properties:{visible:false,color:'#ff0000'},members:[0]},
  {site:'guide',ownerPath:['part'],path:['part','guide'],order:1,properties:{visible:false},members:[2]},
  {site:'show',ownerPath:[],path:['part','guide'],order:0,properties:{visible:true},members:[2]}]
}
describe('TypeScript Style visibility is presentation only',()=>{
 it('hides the body and its own projections, not coincident independent alias; an explicit caller may restore visibility',()=>{
  const presentation=projectTypeScriptPresentation(tree,geometry)!
  const shown=styleVisibleGeometry(geometry,presentation)
  expect(shown.map(g=>g.path.join('.'))).toEqual(['part.alias','part.guide'])
  expect(geometry).toHaveLength(5)
  expect(tree.bodies).toHaveLength(3)
  expect(presentation.resolutions.get(JSON.stringify(['part','edge']))?.visible.value).toBe(false)
  expect(presentation.resolutions.get(JSON.stringify(['part','guide']))?.visible.value).toBe(true)
  const ranges=createCanvasRanges(tree,geometry,site=>site==='part',new Set(shown.map(g=>JSON.stringify(g.path))))
  const choices=ranges.next(canvasSelection([['part','alias']]),true)!
  expect(choices[0]?.paths).toEqual([['part','alias'],['part','guide']])
  expect(ranges.next(canvasSelection([['part','edge']]),true)).toBeUndefined()
 })
 it('composes Layer visibility with Style, preserves formal membership and keeps coincident aliases independent',()=>{
  const layered:ReturnedParts={...tree,layers:{
    definitions:[{id:'cut',name:'cut',frames:[root,child]}],
    published:[],
    applications:[
      {site:'edge-layer',ownerPath:['part'],path:['part','edge'],order:0,kind:'body',layer:'cut',members:[0]},
      {site:'guide-layer',ownerPath:['part'],path:['part','guide'],order:1,kind:'body',layer:'cut',members:[2]}
    ]
  }}
  const off=typeScriptLayerPresentation(layered,new Map([['cut',{rowId:'cut',sourceVisible:true,visible:false}]]))
  const styles=projectTypeScriptPresentation(layered,geometry)
  expect(styleVisibleGeometry(geometry,undefined,off).map(g=>g.path.join('.'))).toEqual(['part.alias'])
  expect(styleVisibleGeometry(geometry,styles,off).map(g=>g.path.join('.'))).toEqual(['part.alias'])
  expect(styleVisibleGeometry(geometry,styles,typeScriptLayerPresentation(layered)).map(g=>g.path.join('.'))).toEqual(['part.alias','part.guide'])
  const formal=projectTypeScriptLayers(layered).select([{kind:'name',value:'cut'}])
  expect(formal).toEqual([JSON.stringify(['part','edge']),JSON.stringify(['part','guide'])])
  expect(geometry).toHaveLength(5)
  expect(layered.bodies).toHaveLength(3)
 })
 it('projects exact immutable hidden path and point for the shared read-only overlay',()=>{
  expect(typeScriptRevealShape(geometry[0]!)).toEqual({kind:'path',segments:[{kind:'line',start:{x:0,y:0},end:{x:10,y:0}}],displayName:'part.edge'})
  expect(typeScriptRevealShape(geometry[1]!)).toEqual({kind:'point',point:{x:0,y:0},displayName:'part.edge.start'})
  expect(styleVisibleGeometry(geometry,undefined)).toBe(geometry)
 })
})
