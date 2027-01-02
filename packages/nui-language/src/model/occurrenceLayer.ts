import {defaultEffectiveDrawableLayer,resolveOccurrenceLayer,type EffectiveDrawableLayer,type SourceLayerAssignment} from './effectiveOccurrenceLayer'
import {lastPresentationAttribute,orderPresentationContributions} from './presentationContributionOrder'

export type OccurrenceLayerDefinition=Readonly<EffectiveDrawableLayer>
export type OccurrenceLayerApplication=Readonly<{site:string;layer:string;instancePath:readonly string[];order:number}>
export type OccurrenceLayerBody=Readonly<{id:string;instancePath:readonly string[];applications:readonly OccurrenceLayerApplication[]}>

/** The occurrence roster is already verified. Layer assignment is an ordered
 * presentation contribution, never construction, visibility, or edit proof. */
export function resolveOccurrenceLayers(bodies:readonly OccurrenceLayerBody[],definitions:readonly OccurrenceLayerDefinition[]):ReadonlyMap<string,EffectiveDrawableLayer>|undefined{
  const known=new Map<string,EffectiveDrawableLayer>()
  const builtin=defaultEffectiveDrawableLayer()
  known.set(builtin.layerIdentity,builtin)
  for(const def of definitions){
    if(!def.layerIdentity||!def.layerName)return
    if(def.layerIdentity===builtin.layerIdentity){
      if(def.layerName!==builtin.layerName||def.layerDocumentId!==undefined||def.ownerInstancePath!==undefined)return
      continue
    }
    if(known.has(def.layerIdentity)||def.layerName===builtin.layerName)return
    known.set(def.layerIdentity,def)
  }
  const result=new Map<string,EffectiveDrawableLayer>()
  for(const body of bodies){
    if(!body.id||result.has(body.id))return
    const ordered=[...body.applications],sites=new Set<string>(),orders=new Set<string>()
    for(const row of ordered){
      const scope=JSON.stringify(row.instancePath),key=JSON.stringify([scope,row.site]),order=JSON.stringify([scope,row.order])
      if(!row.site||!known.has(row.layer)||!Number.isSafeInteger(row.order)||row.order<0||sites.has(key)||orders.has(order))return
      sites.add(key);orders.add(order)
    }
    if(!orderPresentationContributions(ordered,body.instancePath,c=>c.instancePath,c=>c.order))return
    const winner=lastPresentationAttribute(ordered,c=>known.get(c.layer))
    const assignment:SourceLayerAssignment|undefined=winner?{...winner,explicit:true}:undefined
    result.set(body.id,resolveOccurrenceLayer(assignment,[],builtin))
  }
  return result
}

export type OccurrenceLayerSelector=Readonly<{kind:'identity'|'name';value:string}>
/** Formal target selection consumes canonical effective membership. It has
 * no argument for transient Canvas view overrides or Style paint. */
export function selectOccurrenceLayerBodies(members:ReadonlyMap<string,EffectiveDrawableLayer>,selectors:readonly OccurrenceLayerSelector[]):readonly string[]{
  const identities=new Set(selectors.filter(s=>s.kind==='identity').map(s=>s.value))
  const names=new Set(selectors.filter(s=>s.kind==='name').map(s=>s.value))
  return [...members].filter(([,member])=>identities.has(member.layerIdentity)||names.has(member.layerName)).map(([body])=>body)
}
