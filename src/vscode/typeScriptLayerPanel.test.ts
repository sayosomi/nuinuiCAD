import {describe,expect,it,vi} from 'vitest'
import type {ReturnedParts} from '../../packages/pattern-runtime/src/returned-parts'
import type {SourceSites} from '../../packages/pattern-runtime/src/source-sites'
import {acceptTypeScriptLayerView,changeTypeScriptLayerView,type TypeScriptLayerViewAction,type TypeScriptLayerViewFrame} from './typeScriptLayerView'
import {typeScriptLayerPanelProps,paintLayerNavigationTargets,type PaintLayerNavigationIntent} from './typeScriptLayerPanel'

const tree:ReturnedParts={
 parts:[{path:[],parent:-1,object:0,frames:[{site:'root',instance:'root',definition:1,ordinal:0}],start:0,end:2}],
 bodies:[{path:['a'],owner:0,object:1},{path:['b'],owner:0,object:2}],
 layers:{definitions:[{id:'one',name:'cut',frames:[{site:'root',instance:'root',definition:1,ordinal:0}]},{id:'two',name:'cut',frames:[{site:'root',instance:'root',definition:1,ordinal:0}]}],published:[],
   applications:[
    {site:'a',ownerPath:[],path:['a'],order:0,kind:'body',layer:'one',members:[0]},
    {site:'b',ownerPath:[],path:['b'],order:1,kind:'body',layer:'two',members:[1]}
   ]}
}
describe('shared TypeScript panel adapter',()=>{
 it('uses current accepted view only and rejects the prior projection and a later generation',()=>{
  let current=acceptTypeScriptLayerView(undefined,'entry',1,tree)
  let eligible=true
  const focusCanvas=vi.fn(),navigate=vi.fn()
  const change=vi.fn((frame:TypeScriptLayerViewFrame,action:TypeScriptLayerViewAction)=>{
    current=changeTypeScriptLayerView(frame,frame.presentation,action)
  })
  const bind=()=>typeScriptLayerPanelProps(current,12,{current:()=>current,canOperate:()=>eligible,change,navigate,focusCanvas})
  const first=bind()
  expect(first.viewOnly).toBe(true)
  expect(first.sourceEditsDisabled).toBe(false)
  first.onToggle('one')
  expect(current.presentation.hiddenLayerIds).toEqual(new Set(['one']))
  first.onToggle('two')
  expect(change).toHaveBeenCalledTimes(1)
  first.onMouseToggleComplete?.({} as HTMLInputElement)
  expect(focusCanvas).toHaveBeenCalledTimes(1)
  const second=bind()
  second.onNamedToggle?.('cut')
  expect(current.presentation.hiddenLayerIds.size).toBe(0)
  current=acceptTypeScriptLayerView(current,'entry',2,tree)
  second.onMouseToggleComplete?.({} as HTMLInputElement)
  expect(focusCanvas).toHaveBeenCalledTimes(1)
  second.onNamedToggle?.('cut')
  expect(change).toHaveBeenCalledTimes(2)
  eligible=false
  const blocked=bind()
  expect(blocked.sourceEditsDisabled).toBe(true)
  blocked.onToggle('one')
  expect(change).toHaveBeenCalledTimes(2)
  expect(navigate).not.toHaveBeenCalled()
 })
 it('does not use an unrecognised row, or a row with no compiler source target, as navigation authority',()=>{
  const frame=acceptTypeScriptLayerView(undefined,'entry',1,tree)
  const navigate=vi.fn()
  const props=typeScriptLayerPanelProps(frame,0,{current:()=>frame,canOperate:()=>true,change:vi.fn(),navigate,focusCanvas:vi.fn()})
  const real=frame.presentation.layers.find(row=>row.id==='one')!
  props.onLayerDefinition?.(real)
  props.onLayerAssignment?.({...real,assignmentSites:['forged']})
  props.onLayerDefinition?.({...real,definition:{documentId:'entry.ts',statementId:'forged',nameRange:{from:1,to:2}}})
  expect(navigate).not.toHaveBeenCalled()
 })
 it('passes only current certified group definition and assignment targets, with duplicate source sites collapsed',()=>{
  const span={start:10,end:20}
  const common={file:'piece.ts',fileHash:'hash',call:span,calleeEnd:14,argsStart:15,arguments:[]}
  const sites:SourceSites={
   identity:{projectId:'project',revision:'1',sourceFingerprint:'hash',entry:{file:'entry.ts',exportName:'view'},dependencies:[]},
   helpers:[],
   calls:[
    {...common,id:'def',operation:'layer',layerDeclaration:{name:'cut'}},
    {...common,id:'a',operation:'inLayer',presentation:{part:span,owner:span,path:['a'],kind:'body',mode:'inline'}},
    {...common,id:'b',operation:'inLayer',presentation:{part:span,owner:span,path:['b'],kind:'body',mode:'inline'}}
   ]
  }
  const certified:ReturnedParts={...tree,layers:{...tree.layers!,definitions:tree.layers!.definitions.map(d=>({...d,site:'def'}))}}
  let current=acceptTypeScriptLayerView(undefined,'entry',1,certified,sites)
  const navigate=vi.fn()
  const props=typeScriptLayerPanelProps(current,0,{current:()=>current,canOperate:()=>true,change:vi.fn(),navigate,focusCanvas:vi.fn()})
  const group=current.presentation.namedGroups!.find(g=>g.name==='cut')!
  props.onLayerDefinition?.(group)
  expect(navigate).toHaveBeenLastCalledWith(current,'definition',[{kind:'call',site:'def'}])
  props.onLayerAssignment?.(group)
  expect(navigate).toHaveBeenLastCalledWith(current,'assignment',[{kind:'call',site:'a'},{kind:'call',site:'b'}])
  current=acceptTypeScriptLayerView(current,'entry',2,certified,sites)
  props.onLayerDefinition?.(group)
  expect(navigate).toHaveBeenCalledTimes(2)
 })
 it('paint-only row and group carry intent but need exact current fresh owner roster for source locations',()=>{
  const span={start:10,end:20},common={file:'piece.ts',fileHash:'hash',call:span,calleeEnd:14,argsStart:15,arguments:[]}
  const sites:SourceSites={identity:{projectId:'project',revision:'2',sourceFingerprint:'fresh',entry:{file:'entry.ts',exportName:'view'},dependencies:[]},helpers:[],calls:[
    {...common,id:'def',operation:'layer',layerDeclaration:{name:'cut'}},
    {...common,id:'a',operation:'inLayer',presentation:{part:span,owner:span,path:['a'],kind:'body',mode:'inline'}},
    {...common,id:'b',operation:'inLayer',presentation:{part:span,owner:span,path:['b'],kind:'body',mode:'inline'}}
  ]}
  const certified:ReturnedParts={...tree,layers:{...tree.layers!,definitions:tree.layers!.definitions.map(d=>({...d,site:'def'}))}}
  let current=acceptTypeScriptLayerView(undefined,'entry',1,certified),intent:PaintLayerNavigationIntent|undefined
  const navigate=vi.fn(),paintNavigate=vi.fn((_frame:TypeScriptLayerViewFrame,request:PaintLayerNavigationIntent)=>{intent=request})
  const props=typeScriptLayerPanelProps(current,0,{current:()=>current,canOperate:()=>true,change:vi.fn(),navigate,paintNavigate,focusCanvas:vi.fn()})
  const group=current.presentation.namedGroups!.find(g=>g.name==='cut')!
  expect(props.canRequestLayerNavigation?.(group,'definition')).toBe(true)
  props.onLayerDefinition?.(group)
  expect(navigate).not.toHaveBeenCalled()
  expect(intent?.rows).toEqual(['one','two'])
  expect(paintLayerNavigationTargets(current,intent!)).toEqual([])
  current=acceptTypeScriptLayerView(current,'entry',2,certified,sites)
  expect(paintLayerNavigationTargets(current,intent!)).toEqual([{kind:'call',site:'def'}])
  const hidden=changeTypeScriptLayerView(current,current.presentation,{target:'row',key:'one',action:'toggle'})
  expect(paintLayerNavigationTargets(hidden,intent!)).toEqual([])
  expect(paintLayerNavigationTargets(current,{...intent!,rows:['one']})).toEqual([])
  expect(paintLayerNavigationTargets(current,{...intent!,name:'other'})).toEqual([])
  const row=current.presentation.layers.find(r=>r.id==='one')!
  expect(paintLayerNavigationTargets(current,{...intent!,kind:'assignment',rows:[row.id],name:undefined} as PaintLayerNavigationIntent)).toEqual([{kind:'call',site:'a'}])

 })
})
