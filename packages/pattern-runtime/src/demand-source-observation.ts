import type {BindingReference,DemandReceipt,SourceOutput,SourceOccurrence} from '@nuinuicad/sdk/development'
import {exactOccurrenceKey} from './source-occurrence.ts'

// Presentation of an already validated private demanded receipt. The base
// output roster is the single path/occurrence owner; attach its actual
// observed bindings without repeating the entire output packet on the wire.
// This is not a validator and does not grant source/edit authority.
export function observedSourceOutputs(receipt:DemandReceipt):readonly SourceOutput[]|undefined {
  const packet=receipt.sourceObservation
  if(!packet)return
  const byOrigin=new Map<string,BindingReference[]>()
  for(const row of packet.bindings){
    const key=exactOccurrenceKey(row.origin),group=byOrigin.get(key)??[]
    group.push(row.binding);byOrigin.set(key,group)
  }
  return receipt.outputs.map(output=>{
    const bindings=byOrigin.get(exactOccurrenceKey(output))
    return bindings?.length?{...output,bindings}:output
  })
}


// Generated pair-center numeric IDs are allocation-local. After a private
// receipt is admitted, expose the actual parent member's stable projection
// separately; the center itself retains its exact native occurrence.
export type PrivateCenterPath=Readonly<{origin:SourceOccurrence;projection:'near.center'|'far.center'|'first.center'|'second.center'}>
export function observedCenterPaths(receipt:DemandReceipt):readonly PrivateCenterPath[]{
  const rows:PrivateCenterPath[]=[]
  for(const work of receipt.work){
    const members=work.members
    if(!members)continue
    for(const origin of members){
      if(origin.projection!=='center'||origin.splitId===undefined||origin.member===undefined)continue
      const owner=members.find(member=>member.splitId===origin.member&&member.pathKind==='arc')
      if(owner&&(owner.projection==='near'||owner.projection==='far'||owner.projection==='first'||owner.projection==='second'))rows.push({origin,projection:owner.projection+'.center' as PrivateCenterPath['projection']})
    }
  }
  return rows
}
