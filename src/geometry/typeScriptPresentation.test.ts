import {describe,expect,it} from 'vitest'
import type {CanvasGeometry} from '@nuinuicad/sdk/development'
import {drawingStyleProjection,type ReturnedParts} from '../../packages/pattern-runtime/src/returned-parts'
import {projectTypeScriptPresentation,projectTypeScriptStyleProjection} from './typeScriptPresentation'
const frame=(site:string)=>({site,instance:site,definition:1,ordinal:0})
const geometry:CanvasGeometry[]=[
  {kind:'segment',path:['front','line'],start:{x:0,y:0},end:{x:1,y:0}},
  {kind:'segment',path:['back','line'],start:{x:0,y:0},end:{x:1,y:0}},
  {kind:'segment',path:['plain'],start:{x:0,y:0},end:{x:1,y:0}}
]
const tree:ReturnedParts={parts:[{path:[],parent:-1,object:0,frames:[frame('root')],start:0,end:3},
  {path:['front'],parent:0,object:1,frames:[frame('part')],start:0,end:1},
  {path:['back'],parent:0,object:1,frames:[frame('part')],start:1,end:2}],bodies:geometry.map((g,i)=>({path:g.path,owner:i===2?0:i+1,object:2})),styles:[
    {site:'inner',ownerPath:['front'],path:['front','line'],order:0,properties:{color:'#FF0000',widthPx:0,fill:'#AAAAAA',fillOpacity:0.4},members:[0]},
    {site:'inner',ownerPath:['back'],path:['back','line'],order:0,properties:{color:'#FF0000',widthPx:0,fill:'#AAAAAA',fillOpacity:0.4},members:[1]},
    {site:'outer',ownerPath:[],path:['back'],order:0,properties:{color:'accent',fill:'none'},members:[1]}
  ]}
const id=(...parts:string[])=>JSON.stringify(parts)
describe('TypeScript current-publication style projection',()=>{
  it('preserves exact aliases, per-property inner and caller precedence and explicit none',()=>{
    const actual=projectTypeScriptPresentation(tree,geometry)!
    expect(actual.strokes.get(id('front','line'))).toEqual({widthPx:0,style:'solid',color:{kind:'fixed',hex:'#ff0000'}})
    expect(actual.strokes.get(id('back','line'))).toEqual({widthPx:0,style:'solid',color:{kind:'themeRole',role:'accent'}})
    expect(actual.strokes.get(id('plain'))).toBeUndefined()
    expect(actual.resolutions.get(id('front','line'))?.fill.value).toEqual({kind:'fixed',hex:'#aaaaaa'})
    expect(actual.resolutions.get(id('back','line'))?.fill.value).toEqual({kind:'none'})
    expect(actual.resolutions.get(id('back','line'))?.fillOpacity.value).toBe(0.4)
    expect(projectTypeScriptStyleProjection(drawingStyleProjection(tree),geometry)).toEqual(actual)
  })
  it('does not accept Style visibility or invalid values or an unrelated occurrence',()=>{
    for(const properties of [{visible:false},{widthPx:-1},{color:'#bad'},{fillOpacity:2}]){
      expect(()=>projectTypeScriptPresentation({...tree,styles:[{...tree.styles![0]!,properties:properties as unknown as Record<string,string|number>}]},geometry)).toThrow('Invalid Style')
    }
    expect(()=>projectTypeScriptPresentation(tree,geometry.slice(1))).toThrow('Style body')
    expect(()=>projectTypeScriptPresentation({...tree,styles:[{...tree.styles![0]!,members:[1]}]},geometry)).toThrow('Invalid Style')
    expect(()=>projectTypeScriptPresentation({...tree,styles:[{...tree.styles![0]!,members:[3]}]},geometry)).toThrow('Invalid Style')
    expect(projectTypeScriptPresentation({...tree,styles:[]},geometry)).toBeUndefined()
  })
})
