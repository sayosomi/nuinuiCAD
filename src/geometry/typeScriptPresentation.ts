import {resolveOccurrenceStyles,effectiveDrawingModifierResolutionsByRuntime,effectiveDrawingModifierStrokeByRuntime,type OccurrenceStyleApplication} from '@nuinuicad/nui-language'
import type {CanvasGeometry} from '@nuinuicad/sdk/development'
import {drawingStyleProjection,type ReturnedParts,type DrawingStyleProjection} from '../../packages/pattern-runtime/src/returned-parts'

// Shared current-publication drawing presentation. Consumers may choose
// their own visibility and output encoders; the effective attributes and
// exact concrete membership are resolved exactly once here.
export function projectTypeScriptPresentation(tree:ReturnedParts,geometry:readonly CanvasGeometry[]){
  if(!tree.styles?.length)return undefined
  return projectTypeScriptStyleProjection(drawingStyleProjection(tree),geometry)
}
export function projectTypeScriptStyleProjection(tree:DrawingStyleProjection,geometry:readonly CanvasGeometry[]){
  const styles=tree.styles
  if(!styles.length)return undefined
  const byPath=new Map(geometry.map(item=>[JSON.stringify(item.path),item]))
  const definitions=[],applications=new Map<number,OccurrenceStyleApplication[]>()
  for(const row of styles){
    const id=JSON.stringify([row.ownerPath,row.site,row.order])
    definitions.push({id,name:row.site,properties:row.properties})
    for(const member of row.members){
      if(!Number.isSafeInteger(member)||member<0||member>=tree.bodies.length)throw Error('Invalid Style properties or occurrence')
      const values=applications.get(member)??[]
      values.push({site:row.site,style:id,instancePath:row.ownerPath,order:row.order});applications.set(member,values)
    }
  }
  const bodies=tree.bodies.map((body,index)=>{
    const id=JSON.stringify(body.path),item=byPath.get(id)
    if(!item)throw Error('Style body does not match the current drawing')
    return {id,type:item.kind==='segment'?'line':item.kind==='arc'?'arcLine':item.kind,instancePath:body.instancePath,applications:applications.get(index)??[]}
  })
  const runtime=resolveOccurrenceStyles(bodies,definitions)
  if(!runtime)throw Error('Invalid Style properties or occurrence')
  return {resolutions:effectiveDrawingModifierResolutionsByRuntime(runtime),strokes:effectiveDrawingModifierStrokeByRuntime(runtime)}
}
export type TypeScriptDrawingPresentation=NonNullable<ReturnType<typeof projectTypeScriptPresentation>>
