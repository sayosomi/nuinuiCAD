import type {DemandReceipt,SourceOutput} from '@nuinuicad/sdk/development'
import type {SelectivePlan} from './contracts.ts'
import type {ReturnedParts} from './returned-parts.ts'
import {canvasValueAtPath} from './canvas-geometry.ts'

const key=(path:readonly string[])=>JSON.stringify(path)

// Validate the actual SDK Group capture against an independent static
// membership/alias plan and this demand's concrete native output roster.
// Only an emitted Part occurrence may publish a Group; never infer members
// from names, coordinates or a claimed Group row alone.
export function validSelectiveGroups(plan:SelectivePlan,receipt:DemandReceipt,tree:ReturnedParts,value:unknown){
  try{return verify(plan,receipt,tree,value)}catch{return false}
}
function verify(plan:SelectivePlan,receipt:DemandReceipt,tree:ReturnedParts,value:unknown){
  const proofs=plan.sourceGroups
  if(!proofs?.length)return tree.groups===undefined
  if(!plan.sourceObservationSites||proofs.length>1024)return false
  const groups=tree.groups
  const calls=new Map(plan.calls.map(call=>[call.id,call]))
  const definitions=new Map<string,typeof proofs[number][]>()
  const proofCalls=new Set<string>()
  for(const proof of proofs){
    if(!proof||typeof proof.call!=='string'||proofCalls.has(proof.call)||!Array.isArray(proof.paths)||!proof.paths.length||proof.paths.length>4096||
      proof.paths.some(path=>!Array.isArray(path)||!path.length||path.length>16||path.some(segment=>typeof segment!=='string'||!segment||segment.length>1024))||
      !Array.isArray(proof.sites)||!proof.sites.length||proof.sites.length>4096||new Set(proof.sites).size!==proof.sites.length||
      proof.sites.some(site=>!['point','offset','segment'].includes(calls.get(site)?.operation??'')))return false
    proofCalls.add(proof.call)
    const def=JSON.stringify(proof.definition),rows=definitions.get(def)??[]
    rows.push(proof);definitions.set(def,rows)
  }
  const outputByPath=new Map<string,SourceOutput>(receipt.outputs.map(output=>[key(output.path),output]))
  const aliases=new Map<string,string>(),members=new Set<string>()
  // Actual scopes share native identity even when the same Part is emitted
  // at several returned aliases. Separate same-coordinate Parts don't.
  const groupsByProducer=new Map<string,Set<string>>()
  const expectedSites=new Map<string,Set<string>>()
  for(const part of tree.parts){
    const frame=part.frames.at(-1)
    if(!frame)return false
    const rows=definitions.get(JSON.stringify(calls.get(frame.site)?.definition))
    if(!rows)continue
    for(const proof of rows){
      const group=JSON.stringify([frame.instance,proof.call])
      for(const path of proof.paths){
        const full=[...part.path,...path],id=key(full)
        const handle=canvasValueAtPath(value,full)
        if(aliases.size>=10000||aliases.has(id)||outputByPath.has(id)||!handle||typeof handle!=='object'||Array.isArray(handle)||Object.keys(handle).length)return false
        aliases.set(id,group)
      }
      if(!members.has(group)){
        members.add(group)
        expectedSites.set(group,new Set(proof.sites))
        for(const site of proof.sites){
          const producer=JSON.stringify([frame.instance,site]),matches=groupsByProducer.get(producer)??new Set<string>()
          matches.add(group);groupsByProducer.set(producer,matches)
        }
      }
    }
  }
  if(!aliases.size)return groups===undefined
  if(!groups||groups.aliases.length!==aliases.size||groups.members.length!==members.size)return false
  const ids=new Map<string,number>(),identified=new Set<number>()
  for(const alias of groups.aliases){
    const id=key(alias.path),group=aliases.get(id)
    if(!group)return false
    aliases.delete(id)
    const prior=ids.get(group)
    if(prior===undefined){if(identified.has(alias.id))return false;identified.add(alias.id);ids.set(group,alias.id)}
    else if(prior!==alias.id)return false
  }
  if(aliases.size)return false
  // Compare against the provided bounded canonical member rows as we go.
  // A forged omission cannot make the verifier build an unbounded Cartesian
  // product of Group and body occurrences.
  const remaining=new Map<string,Set<number>>()
  for(const [group,id] of ids){
    const actual=groups.members[id]
    if(!actual?.length)return false
    remaining.set(group,new Set(actual))
  }
  for(const [index,body] of tree.bodies.entries()){
    const output=outputByPath.get(key(body.path))
    if(!output||output.projection!=='result')continue
    for(let parent=body.owner;parent>=0;parent=tree.parts[parent]!.parent){
      const instance=tree.parts[parent]!.frames.at(-1)!.instance
      if(output.instance!==instance)continue
      for(const group of groupsByProducer.get(JSON.stringify([instance,output.site]))??[]){
        if(!remaining.get(group)!.delete(index))return false
        expectedSites.get(group)!.delete(output.site)
      }
      break
    }
  }
  for(const [group,rows] of remaining)if(rows.size||expectedSites.get(group)?.size)return false
  return true
}
