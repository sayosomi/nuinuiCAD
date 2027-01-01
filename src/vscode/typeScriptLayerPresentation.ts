import {resolveCanvasLayerRows,type CanvasLayerPresentation,type CanvasLayerRow,type CanvasLayerViewOverride} from '../model/canvasLayerPresentation'
import {projectTypeScriptLayers} from '../geometry/typeScriptLayer'
import {defaultEffectiveDrawableLayer} from '@nuinuicad/nui-language'
import type {ReturnedParts} from '../../packages/pattern-runtime/src/returned-parts'

// The normal Layer data and formal selectors share one canonical membership.
// This view-only adapter reuses the existing row/group/reset projection;
// no author setting or geometry computation is stored here.
export function typeScriptLayerPresentation(tree:ReturnedParts,viewOverrides?:ReadonlyMap<string,CanvasLayerViewOverride>):CanvasLayerPresentation{
  const projection=projectTypeScriptLayers(tree),defaultLayer=defaultEffectiveDrawableLayer()
  const used=new Set([...projection.membership.values()].map(m=>m.layerIdentity))
  const published=new Set(tree.layers?.published.map(p=>p.id)??[])
  const ownerPaths=new Map<string,readonly string[]>()
  for(const part of tree.parts){
    const frame=part.frames.at(-1)
    if(frame&&!ownerPaths.has(frame.instance))ownerPaths.set(frame.instance,part.path)
  }
  const rows:CanvasLayerRow[]=[{id:defaultLayer.layerIdentity,name:defaultLayer.layerName,label:defaultLayer.layerName,isDefault:true,sourceVisible:true,effectiveSourceVisible:true,sourceReadOnly:true}]
  for(const definition of tree.layers?.definitions??[]){
    if(definition.id===defaultLayer.layerIdentity||!used.has(definition.id)&&!published.has(definition.id))continue
    const instance=definition.frames.at(-1)?.instance,path=instance?ownerPaths.get(instance):undefined
    rows.push({id:definition.id,name:definition.name,label:path?.length?path.join('.')+'.'+definition.name:definition.name,
      isDefault:false,sourceVisible:true,effectiveSourceVisible:true,sourceReadOnly:true})
  }
  return {...resolveCanvasLayerRows(rows,new Map(),viewOverrides,()=>false),
    layerIdByElementId:new Map([...projection.membership].map(([body,member])=>[body,member.layerIdentity])),
    unmappedModuleDrawableIds:new Set()}
}
