import type {CanvasGeometry,SourceOutput,SourceUse,SourceInvocation} from '@nuinuicad/sdk/development'
import {authorized,type ExecutionIdentity} from './contracts.ts'
import {indexCallsAfterEdits} from './reference-pick.ts'
import type {ArgumentEdit,SourceSites} from './source-sites.ts'

export type CoordinatePointEvidence=Readonly<{
  outputs:readonly SourceOutput[];uses:readonly SourceUse[];geometry:readonly CanvasGeometry[]
}>
export type CoordinateCreationScope=Readonly<{
  before:ExecutionIdentity;after:ExecutionIdentity;root:string;start:number;end:number
  name:string;x:number;y:number;edits:readonly ArgumentEdit[]
}>

const key=(item:{path:readonly string[]})=>JSON.stringify(item.path)
export function completeCoordinateEvidence(evidence:CoordinatePointEvidence){
  if(!Array.isArray(evidence.outputs)||!Array.isArray(evidence.geometry)||!Array.isArray(evidence.uses))return false
  const outputs=new Set(evidence.outputs.map(key)),paths=new Set(evidence.geometry.map(key))
  return outputs.size===evidence.outputs.length&&paths.size===evidence.geometry.length&&evidence.geometry.every(g=>outputs.has(key(g)))
}

// A Part instance embeds the source site, which moves when inserting before
// the preview. Validate each instance in its own source coordinates.
export function validCoordinateOwner(invocation:SourceInvocation,root:string){
  let parent='entry'
  for(const [index,frame] of invocation.frames.entries()){
    if(index===0&&(frame.site!==root||frame.ordinal!==0))return false
    const component=frame.definition+':'+frame.site
    if(frame.instance!==parent+'/'+component.length+':'+component+'#'+frame.ordinal)return false
    parent=frame.instance
  }
  return invocation.instance===parent
}

// Shared exact source/occurrence/geometry correspondence for a single
// addition. This routine grants no authority. Ordinary preparation keeps
// its compiler receipt; private use requires two live admitted Sessions.
export function coordinateCorrespondence(scope:CoordinateCreationScope,before:SourceSites,after:SourceSites){
  if(!before.bindings||!after.bindings||!authorized({...scope.before,trusted:true},before.identity)||!authorized({...scope.after,trusted:true},after.identity))return
  const lookup=indexCallsAfterEdits(after,scope.edits),mapped=new Map(before.calls.map(call=>[call.id,lookup(call)]))
  const root=mapped.get(scope.root),calls=after.calls.filter(c=>c.file===scope.before.entry.file&&c.operation==='point'
    &&c.call.start===scope.start&&c.call.end===scope.end)
  if(!root||calls.length!==1)return
  const site=calls[0]!.id
  const matches=(old:SourceInvocation,next:SourceInvocation)=>validCoordinateOwner(old,scope.root)&&validCoordinateOwner(next,root)
    &&old.resultKind===next.resultKind&&old.pathKind===next.pathKind&&old.splitId===next.splitId
    &&mapped.get(old.site)===next.site&&old.member===next.member&&old.ordinal===next.ordinal&&old.projection===next.projection
    &&old.frames.length===next.frames.length&&old.frames.every((frame,i)=>{
      const actual=next.frames[i]!
      return mapped.get(frame.site)===actual.site&&frame.ordinal===actual.ordinal&&frame.definition===actual.definition
    })
  return {root,site,mapped,matches}
}

export function verifyCoordinateCorrespondence(scope:CoordinateCreationScope,before:SourceSites,after:SourceSites,accepted:CoordinatePointEvidence,
  actual:CoordinatePointEvidence,equal:(a:unknown,b:unknown)=>boolean):SourceOutput|undefined{
  const proof=coordinateCorrespondence(scope,before,after)
  if(!proof||!completeCoordinateEvidence(accepted)||!completeCoordinateEvidence(actual)||actual.geometry.length!==accepted.geometry.length+1
    ||actual.outputs.length!==accepted.outputs.length+1||actual.uses.length!==accepted.uses.length)return
  const outputs=new Map(actual.outputs.map(o=>[key(o),o])),geometry=new Map(actual.geometry.map(g=>[key(g),g]))
  const path=JSON.stringify([scope.name]),added=outputs.get(path),point=geometry.get(path)
  if(!added||added.site!==proof.site||added.projection!=='result'||added.ordinal!==0
    ||added.member!==undefined||added.splitId!==undefined||added.pathKind!==undefined
    ||added.frames.length!==1||!validCoordinateOwner(added,proof.root)
    ||point?.kind!=='point'||!Object.is(point.point.x,scope.x)||!Object.is(point.point.y,scope.y))return
  const matches=(old:SourceInvocation,next:SourceInvocation)=>proof.matches(old,next)&&
    (!next.frames.length||next.frames[0]!.definition===added.frames[0]!.definition)
  for(const old of accepted.outputs){
    const next=outputs.get(key(old))
    if(!next||next===added||!matches(old,next))return
  }
  for(const old of accepted.geometry)if(!equal(old,geometry.get(key(old))))return
  for(const [i,{target,input,...rest}] of accepted.uses.entries()){
    const {target:next,input:operand,...details}=actual.uses[i]!
    if(!matches(target,next)||!equal(rest,details)||(input?!operand||!matches(input,operand):operand!==undefined))return
  }
  return added
}
