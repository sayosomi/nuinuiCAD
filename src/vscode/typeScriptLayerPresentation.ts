import {resolveCanvasLayerRows,type CanvasLayerPresentation,type CanvasLayerRow,type CanvasNamedLayerGroup,type CanvasLayerViewOverride} from '../model/canvasLayerPresentation'
import {projectTypeScriptLayerProjection} from '../geometry/typeScriptLayer'
import {defaultEffectiveDrawableLayer} from '@nuinuicad/nui-language'
import {drawingLayerProjection,drawingLayerOwners,type ReturnedParts,type DrawingLayerProjection,type DrawingLayerOwners} from '../../packages/pattern-runtime/src/returned-parts'
import type {SourceSites} from '../../packages/pattern-runtime/src/source-sites'
import type {CanvasSourceTarget} from '../../packages/pattern-runtime/src/canvas-navigation'

// The normal Layer data and formal selectors share one canonical membership.
// This view-only adapter reuses the existing row/group/reset projection;
// no author setting or geometry computation is stored here.
export function typeScriptLayerPresentation(tree:ReturnedParts,viewOverrides?:ReadonlyMap<string,CanvasLayerViewOverride>,entryFile?:string,sites?:Pick<SourceSites,"calls">):CanvasLayerPresentation{
  return typeScriptLayerProjectionPresentation(drawingLayerProjection(tree),drawingLayerOwners(tree),viewOverrides,entryFile,sites)
}
export function typeScriptLayerProjectionPresentation(tree:DrawingLayerProjection,owners:DrawingLayerOwners,viewOverrides?:ReadonlyMap<string,CanvasLayerViewOverride>,entryFile?:string,sites?:Pick<SourceSites,"calls">):CanvasLayerPresentation{
  const projection=projectTypeScriptLayerProjection(tree),defaultLayer=defaultEffectiveDrawableLayer()
  const used=new Set([...projection.membership.values()].map(m=>m.layerIdentity))
  const published=new Set(tree.layers?.published.map(p=>p.id)??[])
  const ownerPaths=new Map(owners.map(owner=>[owner.instance,owner.path]))
  const calls=new Map(sites?.calls.map(call=>[call.id,call]))
  const assignmentSites=new Map<string,Set<string>>()
  for(const application of tree.layers?.applications??[]){
    const proof=calls.get(application.site)
    if(proof?.operation!=='inLayer'||!proof.presentation)continue
    const entries=assignmentSites.get(application.layer)??new Set<string>();entries.add(proof.id);assignmentSites.set(application.layer,entries)
  }
  const assignmentsFor=(id:string)=>{
    const entries=assignmentSites.get(id)
    return entries?.size?{assignmentSites:Object.freeze([...entries])}:{}
  }
  const rows:CanvasLayerRow[]=[{id:defaultLayer.layerIdentity,name:defaultLayer.layerName,label:defaultLayer.layerName,isDefault:true,sourceVisible:true,effectiveSourceVisible:true,sourceReadOnly:true,viewOnlyTarget:true,...assignmentsFor(defaultLayer.layerIdentity)}]
  for(const definition of tree.layers?.definitions??[]){
    if(definition.id===defaultLayer.layerIdentity)continue
    const instance=definition.frames.at(-1)?.instance,path=instance?ownerPaths.get(instance):undefined
    // Legacy root declarations remain available even with no members.
    // Do not leak unused imported or calculation-only Part declarations.
    const rootDeclaration=path?.length===0||!instance&&!!entryFile&&definition.site?.slice(0,definition.site.lastIndexOf(':'))===entryFile
    if(!rootDeclaration&&!used.has(definition.id)&&!published.has(definition.id))continue
    const call=definition.site?calls.get(definition.site):undefined
    const range=call?.arguments.find(argument=>argument.role==='name')?.value??call?.call
    const sourceDefinition=call?.operation==='layer'&&call.layerDeclaration?.name===definition.name&&range
      ?{definition:{documentId:call.file,statementId:call.id,nameRange:{from:range.start,to:range.end}}}:{}
    rows.push({id:definition.id,name:definition.name,label:path?.length?path.join('.')+'.'+definition.name:definition.name,
      isDefault:false,sourceVisible:true,effectiveSourceVisible:true,sourceReadOnly:true,viewOnlyTarget:true,...sourceDefinition,...assignmentsFor(definition.id)})
  }
  return {...resolveCanvasLayerRows(rows,new Map(),viewOverrides,()=>true),
    layerIdByElementId:new Map([...projection.membership].map(([body,member])=>[body,member.layerIdentity])),
    unmappedModuleDrawableIds:new Set()}
}


// Named groups can contain distinct concrete instances defined by the same
// Source site. Deduplicate that navigation destination, never the Layer IDs.
export function typeScriptLayerSourceTargets(target:CanvasLayerRow|CanvasNamedLayerGroup,kind:'definition'|'assignment'):readonly CanvasSourceTarget[]{
  const sites=new Set(('rows' in target?target.rows:[target]).flatMap(row=>kind==='definition'
    ?row.definition?[row.definition.statementId]:[]:row.assignmentSites??[]))
  return [...sites].map(site=>({site,kind:'call'}))
}
