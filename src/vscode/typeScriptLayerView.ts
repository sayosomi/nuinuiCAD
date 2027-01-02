import {drawingLayerProjection,drawingLayerOwners,type ReturnedParts,type DrawingLayerProjection,type DrawingLayerOwners} from '../../packages/pattern-runtime/src/returned-parts'
import type {SourceSites} from '../../packages/pattern-runtime/src/source-sites'
import {changeCanvasLayerViewOverrides,type CanvasLayerPresentation} from '../model/canvasLayerPresentation'
import {typeScriptLayerProjectionPresentation} from './typeScriptLayerPresentation'

/** Accepted canonical drawing and its independent transient view settings.
 * Do not reuse these settings across Canvas entries or publish a draft
 * as a new accepted frame. The registered host owns the admission gate. */
export type TypeScriptLayerViewFrame=Readonly<{
  entry:string;entryFile?:string;generation:number;tree?:ReturnedParts;projection:DrawingLayerProjection;owners:DrawingLayerOwners;sites?:SourceSites
  presentation:CanvasLayerPresentation
}>
export type TypeScriptLayerViewAction=Readonly<{
  target:'row'|'name';key:string;action:'toggle'|'reset'
}>

export function acceptTypeScriptLayerView(previous:TypeScriptLayerViewFrame|undefined,entry:string,generation:number,tree:ReturnedParts,sites?:SourceSites):TypeScriptLayerViewFrame{
  return acceptTypeScriptLayerProjectionView(previous,entry,generation,drawingLayerProjection(tree),drawingLayerOwners(tree),sites,tree)
}
export function acceptTypeScriptLayerProjectionView(previous:TypeScriptLayerViewFrame|undefined,entry:string,generation:number,projection:DrawingLayerProjection,owners:DrawingLayerOwners,sites?:SourceSites,tree?:ReturnedParts,entryFile?:string):TypeScriptLayerViewFrame{
  const overrides=previous?.entry===entry?previous.presentation.viewOverrides:undefined
  return Object.freeze({entry,generation,...(entryFile?{entryFile}:{}),projection,owners,...(tree?{tree}:{}),...(sites?{sites}:{}),
    presentation:typeScriptLayerProjectionPresentation(projection,owners,overrides??new Map(),sites?.identity.entry.file??entryFile,sites)})
}

// A retained React callback cannot operate on a replacement publication
// or an earlier projection within the same publication.
export function changeTypeScriptLayerView(frame:TypeScriptLayerViewFrame,expected:CanvasLayerPresentation,action:TypeScriptLayerViewAction):TypeScriptLayerViewFrame{
  if(frame.presentation!==expected)return frame
  const row=action.target==='row'?expected.layers.find(row=>row.id===action.key&&row.viewOnlyTarget):undefined
  const group=action.target==='name'?expected.namedGroups?.find(group=>group.name===action.key&&group.editableName):undefined
  const rows=row?[row]:group?.rows.filter(row=>row.viewOnlyTarget)??[]
  if(!rows.length)return frame
  const visible=action.action==='reset'?undefined:row?typeof row.viewVisible==='boolean'?!row.viewVisible:undefined:group!.state!=='on'
  if(action.action==='toggle'&&visible===undefined)return frame
  const current=expected.viewOverrides??new Map()
  const next=changeCanvasLayerViewOverrides(current,rows,visible)
  if(next===current)return frame
  return Object.freeze({...frame,presentation:typeScriptLayerProjectionPresentation(frame.projection,frame.owners,next,frame.sites?.identity.entry.file??frame.entryFile,frame.sites)})
}
