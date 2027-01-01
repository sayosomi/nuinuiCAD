import {canvasSourceLocation,type CanvasSourceTarget} from '../../packages/pattern-runtime/src/canvas-navigation'
import type {SourceSites} from '../../packages/pattern-runtime/src/source-sites'

export type TypeScriptLayerNavigationKind='definition'|'assignment'

/** Only compiler-owned locations are eligible. The Extension Host still
 * owns current entry/generation, source identity, file and focus checks.
 * No layer navigation target can authorize source edits or geometry picks. */
export function typeScriptLayerNavigationLocations(sites:SourceSites,kind:unknown,raw:unknown){
  if(kind!=='definition'&&kind!=='assignment'||!Array.isArray(raw)||!raw.length||raw.length>10000)return
  const calls=new Map(sites.calls.map(call=>[call.id,call]))
  const seen=new Set<string>(),locations=[]
  for(const item of raw){
    if(!item||typeof item!=='object'||Array.isArray(item)||Object.keys(item).length!==2||item.kind!=='call'||typeof item.site!=='string'||seen.has(item.site))return
    const call=calls.get(item.site)
    if(!call||(kind==='definition'?(call.operation!=='layer'||!call.layerDeclaration):(call.operation!=='inLayer'||!call.presentation)))return
    const target:CanvasSourceTarget={kind:'call',site:item.site}
    const location=canvasSourceLocation(sites,target)
    if(!location||location.range.start<0||location.range.end<=location.range.start)return
    seen.add(item.site)
    locations.push(Object.freeze({site:item.site,...location}))
  }
  return Object.freeze(locations)
}
