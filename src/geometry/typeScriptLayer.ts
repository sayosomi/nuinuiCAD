import {resolveOccurrenceLayers,selectOccurrenceLayerBodies, type OccurrenceLayerApplication,type OccurrenceLayerSelector} from '@nuinuicad/nui-language'
import {drawingLayerProjection,type ReturnedParts,type DrawingLayerProjection} from '../../packages/pattern-runtime/src/returned-parts'

/** Same exact validated body roster as Style; no drawable is added, copied,
 * or dropped when a Layer is applied. Formal selector and Canvas data use
 * this effective membership; transient view changes are separate. */
export function projectTypeScriptLayers(tree:ReturnedParts){
  return projectTypeScriptLayerProjection(drawingLayerProjection(tree))
}
export function projectTypeScriptLayerProjection(tree:DrawingLayerProjection){
  const definitions=(tree.layers?.definitions??[]).map(def=>({
    layerIdentity:def.id,layerName:def.name,...(def.frames.length?{ownerInstancePath:def.frames.map(f=>f.instance)}:{}),
  }))
  const applications=new Map<number,OccurrenceLayerApplication[]>()
  for(const row of tree.layers?.applications??[]){
    for(const member of row.members){
      if(!Number.isSafeInteger(member)||member<0||member>=tree.bodies.length)throw Error('Invalid Layer occurrence')
      const list=applications.get(member)??[]
      list.push({site:row.site,layer:row.layer,instancePath:row.ownerPath,order:row.order});applications.set(member,list)
    }
  }
  const bodies=tree.bodies.map((body,index)=>({id:JSON.stringify(body.path),instancePath:body.instancePath,applications:applications.get(index)??[]}))

  const membership=resolveOccurrenceLayers(bodies,definitions)
  if(!membership)throw Error('Invalid Layer membership or owner')
  return {definitions,membership,select:(selectors:readonly OccurrenceLayerSelector[])=>selectOccurrenceLayerBodies(membership,selectors)}
}
