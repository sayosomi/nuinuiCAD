import {describe,expect,it} from 'vitest'
import {projectTypeScriptLayers,projectTypeScriptLayerProjection} from './typeScriptLayer'
import {typeScriptLayerPresentation,typeScriptLayerSourceTargets} from '../vscode/typeScriptLayerPresentation'
import {canvasLayerVisibleElementIds,changeCanvasLayerViewOverrides} from '../model/canvasLayerPresentation'
import {drawingLayerProjection,type ReturnedParts} from '../../packages/pattern-runtime/src/returned-parts'

describe('shared TS concrete Layer membership',()=>{
  it('uses current body roster, exact named Layer instance and later caller override',()=>{
    const frames=(side:string)=>[{site:'entry.ts:'+side,instance:side,definition:1,ordinal:0}]
    const tree:ReturnedParts={
      parts:[{path:[],parent:-1,object:0,frames:frames('root'),start:0,end:4},
        {path:['left'],parent:0,object:1,frames:frames('left'),start:0,end:2},
        {path:['right'],parent:0,object:2,frames:frames('right'),start:2,end:4}],
      bodies:[{path:['left','cutting','top'],owner:1,object:3},{path:['left','guide'],owner:1,object:4},
        {path:['right','cutting','top'],owner:2,object:5},{path:['right','guide'],owner:2,object:6}],
      layers:{
        definitions:[{id:'left-cut',name:'cut',site:'piece.ts:1',frames:frames('left')},{id:'right-cut',name:'cut',site:'piece.ts:1',frames:frames('right')},{id:'outer',name:'outer',frames:frames('root')},{id:'empty',name:'empty',frames:frames('root')},{id:'module-empty',name:'module-empty',site:'entry.ts:1',frames:[]},{id:'import-empty',name:'import-empty',site:'unused.ts:1',frames:[]},{id:'child-empty',name:'child-empty',frames:frames('left')}],
        published:[{id:'left-cut',path:['left','layers','cut']},{id:'right-cut',path:['right','layers','cut']}],
        applications:[
          {site:'cut',ownerPath:['left'],path:['left','cutting'],order:0,kind:'record',layer:'left-cut',members:[0]},
          {site:'cut',ownerPath:['right'],path:['right','cutting'],order:0,kind:'record',layer:'right-cut',members:[2]},
          {site:'outer',ownerPath:[],path:['right'],order:0,kind:'part',layer:'outer',members:[2,3]}
        ]
      }
    }
    const projected=projectTypeScriptLayers(tree)
    expect(projectTypeScriptLayerProjection(drawingLayerProjection(tree)).membership).toEqual(projected.membership)
    const select=(kind:'identity'|'name',value:string)=>projected.select([{kind,value}]).map(key=>JSON.parse(key).join('.'))
    expect(select('identity','left-cut')).toEqual(['left.cutting.top'])
    expect(select('identity','right-cut')).toEqual([])
    expect(select('name','cut')).toEqual(['left.cutting.top'])
    expect(select('name','outer')).toEqual(['right.cutting.top','right.guide'])
    expect(select('name','default')).toEqual(['left.guide'])
    expect(projected.membership.size).toBe(tree.bodies.length)
    expect(projected.select([{kind:'identity',value:'left-cut'},{kind:'name',value:'cut'}])).toHaveLength(1)
    // A caller view toggle is not an argument to output selection.
    const all=new Set(projected.membership.keys())
    const initial=typeScriptLayerPresentation(tree,undefined,'entry.ts')
    expect(initial.layers.map(row=>row.id)).toEqual(['source-layer:builtin:default','left-cut','right-cut','outer','empty','module-empty'])
    expect(select('name','empty')).toEqual([])
    expect(select('name','module-empty')).toEqual([])
    expect(initial.hiddenLayerIds.size).toBe(0)
    expect(initial.layers.every(row=>row.viewOnlyTarget&&!row.sourceTarget&&row.sourceReadOnly)).toBe(true)
    const named=initial.namedGroups!.find(group=>group.name==='cut')!
    expect(named.editableName).toBe(true)
    const empty=new Map()
    const off=changeCanvasLayerViewOverrides(empty,named.rows,false)
    expect(off.size).toBe(2)
    expect(changeCanvasLayerViewOverrides(off,named.rows,false)).toBe(off)
    expect(changeCanvasLayerViewOverrides(off,named.rows).size).toBe(0)
    expect(empty.size).toBe(0)
    const span={start:1,end:10},base={file:'piece.ts',fileHash:'test',call:span,calleeEnd:5,argsStart:6,arguments:[]}
    const nav=typeScriptLayerPresentation(tree,undefined,'entry.ts',{calls:[
      {...base,id:'piece.ts:1',operation:'layer',layerDeclaration:{name:'cut',part:span}},
      {...base,id:'cut',operation:'inLayer',presentation:{part:span,owner:span,path:['cutting'],kind:'record',mode:'inline'}},
      {...base,id:'outer',operation:'segment'} // unrelated operation cannot be a valid Layer assignment
    ]})
    const group=nav.namedGroups!.find(group=>group.name==='cut')!
    expect(group.rows).toHaveLength(2)
    expect(typeScriptLayerSourceTargets(group,'definition')).toEqual([{site:'piece.ts:1',kind:'call'}])
    expect(typeScriptLayerSourceTargets(group,'assignment')).toEqual([{site:'cut',kind:'call'}])
    expect(typeScriptLayerSourceTargets(nav.namedGroups!.find(group=>group.name==='outer')!,'assignment')).toEqual([])
    expect(group.rows[0]?.definition?.documentId).toBe('piece.ts')
    expect(initial.namedGroups?.find(g=>g.name==='cut')?.state).toBe('on')
    const overrides=new Map([['left-cut',{rowId:'left-cut',sourceVisible:true,visible:false}],['outer',{rowId:'outer',sourceVisible:true,visible:false}]])
    const view=typeScriptLayerPresentation(tree,overrides)
    expect(view.namedGroups?.find(g=>g.name==='cut')?.state).toBe('mixed')
    expect([...canvasLayerVisibleElementIds(all,view)]).toEqual([JSON.stringify(['left','guide'])])
    expect(select('name','outer')).toHaveLength(2)
    expect(select('name','cut')).toHaveLength(1)
    expect(typeScriptLayerPresentation(tree,new Map()).hiddenLayerIds.size).toBe(0)
  })
})
