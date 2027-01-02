import type {CanvasGeometry,DemandReceipt} from '@nuinuicad/sdk/development'
import type {SourceSites} from './source-sites.ts'
import type {SelectivePlan} from './contracts.ts'
import {acceptReturnedParts,canvasRangeMembership,type CanvasRangeMembership,type ReturnedPartSites} from './returned-parts.ts'
import {sameSourceFrame} from './source-occurrence.ts'

const plain=new Set(['part','point','offset','segment'])
// This first separate read-only lane covers plain nested explicit Parts.
// Presentation, transformed membership and transient motion stay separate.
export function plainPartRangeScope(sites:SourceSites){
  const parts=sites.calls.filter(call=>call.operation==='part')
  return parts.length>1&&parts.every(call=>call.explicitPart)&&sites.calls.every(call=>plain.has(call.operation))
}

// The ordinary structural verifier and the independent actual demanded
// emitted Part census share exactly the same occurrence/path contract.
export function admittedDemandPartTree(packet:NonNullable<DemandReceipt['presentation']>,receipt:DemandReceipt,sites:ReturnedPartSites,
  id:string,value:unknown,geometry:readonly CanvasGeometry[],frames:ReadonlyMap<string,DemandReceipt['frames'][number]>){
  if(!Array.isArray(packet.parts)||!value)return
  const tree=acceptReturnedParts(packet.returned,id,sites,value,geometry)
  if(!tree||tree.parts.length!==packet.parts.length||tree.parts[0]?.path.length!==0||tree.parts[0]?.frames.at(-1)?.instance!==receipt.root)return
  if(tree.parts.some((part,index)=>{
    const captured=packet.parts[index],frame=part.frames.at(-1),actual=frame&&frames.get(frame.instance)
    return !captured?.frame||!frame||!actual||!sameSourceFrame(frame,actual)||!sameSourceFrame(frame,captured.frame)||
      JSON.stringify(part.path)!==JSON.stringify(captured.path)||part.derived!==undefined||
      part.frames.some(f=>{const exact=frames.get(f.instance);return !exact||!sameSourceFrame(f,exact)})
  }))return
  return tree
}

export function privatePlainPartRanges(plan:SelectivePlan,receipt:DemandReceipt,id:string,geometry:readonly CanvasGeometry[],
  value:unknown,frames:ReadonlyMap<string,DemandReceipt['frames'][number]>):CanvasRangeMembership|undefined{
  try{
    const sites=plan.sourceObservationSites,packet=receipt.partRanges
    if(plan.partRanges!==true||!sites||!packet||plan.motion||plan.presentationSites||plan.sourceGroups||plan.layerPresentation||
      !plainPartRangeScope(sites)||receipt.presentation||receipt.aggregateOutputs)return
    const tree=admittedDemandPartTree(packet,receipt,sites,id,value,geometry,frames)
    if(!tree||tree.groups||tree.styles||tree.layers||['groups','style','layer'].some(field=>Object.hasOwn(packet.returned as object,field)))return
    return canvasRangeMembership(tree)
  }catch{return}
}
