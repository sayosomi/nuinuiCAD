import type {ComponentProps} from 'react'
import type {CanvasLayerPanel} from '../components/CanvasLayerPanel'
import type {CanvasLayerRow,CanvasNamedLayerGroup} from '../model/canvasLayerPresentation'
import type {CanvasSourceTarget} from '../../packages/pattern-runtime/src/canvas-navigation'
import {typeScriptLayerSourceTargets} from './typeScriptLayerPresentation'
import type {TypeScriptLayerViewAction,TypeScriptLayerViewFrame} from './typeScriptLayerView'

type PanelProps=ComponentProps<typeof CanvasLayerPanel>
type NavigationKind='definition'|'assignment'
export type PaintLayerNavigationIntent=Readonly<{kind:NavigationKind;rows:readonly string[];name?:string;viewKey:string}>
export function paintLayerViewKey(frame:TypeScriptLayerViewFrame){
  return JSON.stringify([frame.presentation.layers.map(row=>row.id),[...(frame.presentation.viewOverrides??new Map())],[...frame.presentation.hiddenLayerIds]])
}
export function paintLayerNavigationTargets(frame:TypeScriptLayerViewFrame,intent:PaintLayerNavigationIntent):readonly CanvasSourceTarget[]{
  if(!frame.sites||paintLayerViewKey(frame)!==intent.viewKey)return []
  const target=intent.name!==undefined?frame.presentation.namedGroups?.find(group=>group.name===intent.name):frame.presentation.layers.find(row=>row.id===intent.rows[0])
  if(!target||JSON.stringify(('rows' in target?target.rows:[target]).map(row=>row.id))!==JSON.stringify(intent.rows))return []
  return typeScriptLayerSourceTargets(target,intent.kind)
}

/**
 * Bridge the shared panel into the TS Canvas's accepted-frame owner. Do not
 * create a second panel or retain navigation targets as source authority.
 * The owner supplies the exact current frame and blocks gestures while a
 * preview/pick/drag or edit transaction is provisional.
 */
export function typeScriptLayerPanelProps(frame:TypeScriptLayerViewFrame,topInset:number,actions:Readonly<{
  current:()=>TypeScriptLayerViewFrame|undefined
  canOperate:()=>boolean
  change:(frame:TypeScriptLayerViewFrame,action:TypeScriptLayerViewAction)=>void
  navigate:(frame:TypeScriptLayerViewFrame,kind:NavigationKind,targets:readonly CanvasSourceTarget[])=>void
  paintNavigate?:(frame:TypeScriptLayerViewFrame,intent:PaintLayerNavigationIntent)=>void
  focusCanvas:()=>void
}>):PanelProps{
  const live=()=>actions.current()===frame&&actions.canOperate()
  const change=(target:'row'|'name',key:string,action:'toggle'|'reset')=>{
    if(live())actions.change(frame,{target,key,action})
  }
  const intentFor=(target:CanvasLayerRow|CanvasNamedLayerGroup,kind:NavigationKind):PaintLayerNavigationIntent|undefined=>{
    if(!actions.paintNavigate||frame.sites||!live())return
    const rows=('rows' in target?target.rows:[target]).map(row=>row.id)
    const layers=frame.projection.layers
    if(!layers||!rows.some(id=>kind==='definition'?layers.definitions.some(row=>row.id===id&&!!row.site):layers.applications.some(row=>row.layer===id)))return
    return {kind,rows,...('rows' in target?{name:target.name}:{}),viewKey:paintLayerViewKey(frame)}
  }
  const navigate=(target:CanvasLayerRow|CanvasNamedLayerGroup,kind:NavigationKind)=>{
    if(!live())return
    const {layers,namedGroups}=frame.presentation
    if('rows' in target ? !namedGroups?.includes(target) : !layers.includes(target))return
    const targets=typeScriptLayerSourceTargets(target,kind)
    if(targets.length)actions.navigate(frame,kind,targets)
    else{const intent=intentFor(target,kind);if(intent)actions.paintNavigate?.(frame,intent)}
  }
  const {layers,namedGroups,hiddenLayerIds}=frame.presentation
  return {
    layers,...(namedGroups?{namedGroups}:{}),hiddenLayerIds,topInset,
    sourceEdits:true,viewOnly:true,sourceEditsDisabled:!live(),
    onToggle:id=>change('row',id,'toggle'),
    onResetToModuleDefault:id=>change('row',id,'reset'),
    onNamedToggle:name=>change('name',name,'toggle'),
    onNamedReset:name=>change('name',name,'reset'),
    ...(actions.paintNavigate&&!frame.sites?{canRequestLayerNavigation:(target:CanvasLayerRow|CanvasNamedLayerGroup,kind:NavigationKind)=>!!intentFor(target,kind)}:{}),
    ...(live()?{onLayerDefinition:(target:CanvasLayerRow|CanvasNamedLayerGroup)=>navigate(target,'definition'),
      onLayerAssignment:(target:CanvasLayerRow|CanvasNamedLayerGroup)=>navigate(target,'assignment')}:{}),
    // A real, completed primary mouse toggle may replace its projection
    // synchronously. The focus action belongs to the same accepted generation,
    // not the exact previous projection; keyboard toggles never call this.
    onMouseToggleComplete:()=>{
      const current=actions.current()
      if(current?.entry===frame.entry&&current.generation===frame.generation&&actions.canOperate())actions.focusCanvas()
    }
  }
}
