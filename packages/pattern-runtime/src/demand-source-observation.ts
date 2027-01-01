import type {BindingReference,DemandReceipt,SourceOutput} from '@nuinuicad/sdk/development'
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
