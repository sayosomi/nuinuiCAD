import {validTarget} from './source-inspection.ts'
import {observedSourceOutputs,observedCenterPaths,type PrivateCenterPath} from './demand-source-observation.ts'
import { completeBetweenUses, completeFixedConstructionUses } from './fixed-construction-invocation.ts'
import { completeOffsetRosters } from './offset-invocation.ts'
import { completeConstructionUseRosters, directConstructionBindingValidator } from './split-invocation.ts'
import { transformReferenceReady } from './transform-invocation.ts'
import { isTransform, sourcePathKind, isEndpointOperation, sourceReferenceKind, sourceProducesScalar, scalarOperandAcceptsProducer } from './source-operation.ts'
import type { BindingReference, SourceInvocation, SourceOccurrence, SourceOutput, SourceUse } from '@nuinuicad/sdk/development'
import { completeScalarRosters } from './scalar-invocation.ts'
import type { ArgumentEdit, ArgumentSite, CallSite, SourceSites, ExistingDraftChange } from './source-sites.ts'

import { sameReferenceOccurrence, sameSourceFrame, exactOccurrenceKey } from './source-occurrence.ts'
export { sameReferenceOccurrence } from './source-occurrence.ts'

const equalPath=(a:readonly string[],b:readonly string[])=>a.length===b.length&&a.every((v,i)=>v===b[i])

type ReferenceKindResolver=(origin:SourceOccurrence)=>ArgumentSite['referenceKind']
type CenterPathResolver=(origin:SourceInvocation)=>PrivateCenterPath['projection']|undefined
type ProposalKinds=Readonly<{before:ReferenceKindResolver;after:ReferenceKindResolver;beforeCenter?:CenterPathResolver;afterCenter?:CenterPathResolver}>
function centerPathResolver(table:SourceSites,paths:readonly PrivateCenterPath[]):CenterPathResolver|undefined{
  if(!Array.isArray(paths)||paths.length>10000)return
  const calls=new Map(table.calls.map(call=>[call.id,call.operation])),map=new Map<string,PrivateCenterPath['projection']>()
  for(const row of paths){
    if(!row?.origin||!privateGeneratedCenter(calls.get(row.origin.site),row.origin)||row.origin.splitId===undefined||row.origin.member===undefined)return
    const base={...row.origin};delete base.splitId;delete base.member
    if(!validTarget(base))return
    const operation=calls.get(row.origin.site)
    if(operation==='split'?!['near.center','far.center'].includes(row.projection):operation==='edge'?!['first.center','second.center'].includes(row.projection):true)return
    const key=exactOccurrenceKey(row.origin)
    if(map.has(key))return
    map.set(key,row.projection)
  }
  return origin=>origin.projection==='center'?map.get(exactOccurrenceKey(origin)):undefined
}
function privateGeneratedCenter(operation:string|undefined,origin:SourceOccurrence):boolean{
  if(origin.projection!=='center'||origin.pathKind!=='arc')return false
  if(operation==='split'||operation==='edge')return Number.isSafeInteger(origin.member)&&Number.isSafeInteger(origin.splitId)&&origin.member!==origin.splitId
  return ['extendTrim','reverse'].includes(operation??'')&&origin.splitId===undefined&&origin.member===undefined
}
// Candidate expressions come from an already detached private observation;
// ordinary direct-construction ownership still has its original boundary.
export function privatePairCenterBinding(table:SourceSites,binding:BindingReference,kind:ReferenceKindResolver|undefined):boolean{
  if(!kind||binding.members.length!==2||!['near','far','first','second'].includes(binding.members[0]!)||binding.members[1]!=='center')return false
  const declared=table.bindings?.find(row=>row.id===binding.binding)
  return !!declared&&table.calls.some(call=>['split','edge'].includes(call.operation)&&call.file===declared.file&&call.call.start===declared.initializer.start&&call.call.end===declared.initializer.end)
}

// This private read plan may offer a candidate expression, never authorize
// the edit. The actual old/new admitted Worker receipts prove the occurrence
// and generated center during selective proposal verification.
export function privateReferenceCandidateKind(table:SourceSites,plan:import('./contracts.ts').SelectivePlan|undefined):ReferenceKindResolver|undefined{
  if(!plan?.sourceObservationSites||plan.sourceObservationSites!==table)return
  const calls=new Map(table.calls.map(call=>[call.id,call.operation]))
  return origin=>{
    const operation=calls.get(origin.site)
    if(!operation)return
    if(privateGeneratedCenter(operation,origin))return 'point'
    return sourceReferenceKind(operation,origin)
  }
}
// Called only on the detached session read projection or a live admitted
// receipt. Index only the special generated-center occurrences, not every
// geometry row, and retain exact identity for hidden consumed Points.
export function privateObservedReferenceKind(table:SourceSites,outputs:readonly SourceOutput[],uses:readonly SourceUse[],bindings:readonly import('@nuinuicad/sdk/development').BindingInspection[]=[]):ReferenceKindResolver{
  const calls=new Map(table.calls.map(call=>[call.id,call.operation]))
  const observed=new Set<string>()
  const add=(origin:SourceOccurrence|undefined)=>{
    if(origin&&privateGeneratedCenter(calls.get(origin.site),origin))observed.add(exactOccurrenceKey(origin))
  }
  for(const output of outputs)add(output)
  for(const use of uses)add(use.input)
  for(const binding of bindings)add(binding.geometry)
  return origin=>{
    const operation=calls.get(origin.site),ordinary=operation&&sourceReferenceKind(operation,origin)
    if(ordinary)return ordinary
    return origin.projection==='center'&&observed.has(exactOccurrenceKey(origin))?'point':undefined
  }
}
export function referenceKind(table:SourceSites,output:SourceOutput,kind?:ReferenceKindResolver):ArgumentSite['referenceKind']{
  if(kind)return kind(output)
  const operation=table.calls.find(c=>c.id===output.site)?.operation
  return operation?sourceReferenceKind(operation,output):undefined
}

export function endpointReferenceReady(table:SourceSites,target:CallSite,role:string,uses:readonly SourceUse[]):boolean{
  const roster=uses.filter(u=>u.target.site===target.id)
  return roster.some(u=>u.role===role)&&roster.every(u=>!!u.input)&&completeConstructionUseRosters(table,uses)
}

// Transport only the accepted target slots and the full producer census of
// selectable pair/endpoint results. The selected producer may be a different
// call site from the edited argument; all its execution lanes must travel
// together so directConstructionBindingValidator can prove the binding.
export function referencePickUseRoster(table:Pick<SourceSites,'calls'>,uses:readonly SourceUse[],
  target:string,role:string,candidates:readonly Pick<SourceOutput,'site'>[]):readonly SourceUse[]{
  const candidateSites=new Set(candidates.map(candidate=>candidate.site))
  const completeSites=new Set<string>()
  for(const call of table.calls){
    if(candidateSites.has(call.id)&&(call.operation==='split'||isEndpointOperation(call.operation)))completeSites.add(call.id)
    if(call.id===target&&(call.operation==='offsetLine'||call.operation==='between'||isEndpointOperation(call.operation)||isTransform(call.operation)))completeSites.add(target)
  }
  return uses.filter(use=>completeSites.has(use.target.site)||use.target.site===target&&
    (use.target.projection==='scalar'||use.target.projection==='near'||use.role===role))
}

// A real source binding may appear in a different lexical invocation from
// the edited construction. The compiler proves lexical names separately;
// this half proves that the recorded binding exists in the actual target's
// frame. Repeated declarations within one frame are not silently collapsed.
export function applicableReferenceBindings(table:SourceSites,target:CallSite,role:string,
  selected:SourceOutput,uses:readonly SourceUse[],kind?:ReferenceKindResolver):readonly BindingReference[]{
  const argument=target.arguments.find(a=>a.role===role)
  if(!argument?.referenceKind||referenceKind(table,selected,kind)!==argument.referenceKind)return []
  if(table.pendingPicks?.some(p=>p.site===target.id)){
    const valid=directConstructionBindingValidator(table,uses,true)
    return (selected.bindings??[]).filter(b=>!b.members.length&&b.count===1&&b.totalCount===1&&valid(selected,b))
  }
  if(isTransform(target.operation)){
    if(!transformReferenceReady(table,target,uses))return []
    if(role==='source'&&argument.referenceKind==='path'){
      const kind=sourcePathKind(table.calls.find(c=>c.id===selected.site)?.operation??'')??selected.pathKind
      if(uses.some(u=>u.target.site===target.id&&u.target.pathKind!==kind))return []
    }
  }
  if(isEndpointOperation(target.operation)&&(!endpointReferenceReady(table,target,role,uses)
    ||target.operation!=='corner'&&argument.referenceKind==='path'&&(selected.pathKind==='polyline'||table.calls.find(c=>c.id===selected.site)?.operation==='polyline')
    ||(target.operation==='edge'||target.operation==='corner')&&uses.some(u=>u.target.site===target.id&&u.role!==role&&u.input&&sameReferenceOccurrence(selected,u.input))))return []
  if(sourceProducesScalar(target.operation)&&!scalarOperandAcceptsProducer(target.operation,role,table.calls.find(c=>c.id===selected.site)?.operation??'',selected))return []
  const slots=uses.filter(use=>use.target.site===target.id&&use.role===role)
  if(!slots.length||slots.some(use=>!use.input)||sourceProducesScalar(target.operation)&&!completeScalarRosters(table,uses,false)||target.operation==='split'&&!completeConstructionUseRosters(table,uses)||target.operation==='offsetLine'&&!completeOffsetRosters(table,uses,false)||target.operation==='between'&&!completeFixedConstructionUses(table,uses,'between',kind)||target.operation==='polarLine'&&!completeFixedConstructionUses(table,uses,'polarLine',kind))return []
  const validConstructionBinding=directConstructionBindingValidator(table,uses,true)
  return (selected.bindings??[]).filter(binding=>(validConstructionBinding(selected,binding)||kind?.(selected)==='point'&&privatePairCenterBinding(table,binding,kind))&&binding.count===1&&slots.every(({target:use})=>
    binding.frames.length<=use.frames.length&&binding.frames.every((frame,i)=>sameSourceFrame(frame,use.frames[i]!))))
}

// Map source IDs through precisely the one proposed edit, not rendered
// coordinate equality or a second parser. Reject loss of an occurrence or
// change of its source role. Repeated frames retain their actual ordinal.
export function siteAfterEdits(before:SourceSites,after:SourceSites,edits:readonly ArgumentEdit[],site:string):string|undefined{
  const old=before.calls.find(c=>c.id===site)
  if(!old)return undefined
  const range=movedCall(old,edits)
  if(!range)return
  const {start,end}=range
  const matches=after.calls.filter(c=>c.file===old.file&&c.operation===old.operation&&c.call.start===start&&c.call.end===end)
  return matches.length===1?matches[0]!.id:undefined
}

// Roster verification maps every authored call through the same edit set.
export function indexCallsAfterEdits(after:SourceSites,edits:readonly ArgumentEdit[]){
  const key=(call:CallSite,range=call.call)=>JSON.stringify([call.file,call.operation,range.start,range.end])
  const index=new Map<string,string|undefined>()
  for(const call of after.calls){
    const id=key(call)
    index.set(id,index.has(id)?undefined:call.id)
  }
  return (old:CallSite)=>{
    const range=movedCall(old,edits)
    return range&&index.get(key(old,range))
  }
}

function movedCall(old:CallSite,edits:readonly ArgumentEdit[]){
  const local=edits.filter(e=>e.file===old.file).sort((a,b)=>a.range.start-b.range.start)
  function move(position:number,endBoundary=false){
    let delta=0
    for(const edit of local){
      // A call ending at a pure insertion boundary did not grow; a
      // following call starting at that same boundary has moved.
      if(position<edit.range.start||(endBoundary&&position===edit.range.start&&edit.range.start===edit.range.end))break
      if(position<edit.range.end)return undefined
      delta+=edit.newText.length-edit.oldText.length
    }
    return position+delta
  }
  const start=move(old.call.start),end=move(old.call.end,true)
  if(start===undefined||end===undefined)return undefined
  return {start,end}
}
export function correspondsEdits(before:SourceSites,after:SourceSites,edits:readonly ArgumentEdit[],old:SourceInvocation,next:SourceInvocation){
  return siteAfterEdits(before,after,edits,old.site)===next.site&&old.member===next.member&&old.ordinal===next.ordinal&&old.projection===next.projection
    &&(!isTransform(before.calls.find(c=>c.id===old.site)?.operation??'')||old.resultKind===next.resultKind&&old.pathKind===next.pathKind)
    &&old.frames.length===next.frames.length&&old.frames.every((frame,i)=>{
      const actual=next.frames[i]!
      return siteAfterEdits(before,after,edits,frame.site)===actual.site&&frame.ordinal===actual.ordinal&&frame.definition===actual.definition
    })
}
const corresponds=(before:SourceSites,after:SourceSites,edit:ArgumentEdit,old:SourceInvocation,next:SourceInvocation)=>
  correspondsEdits(before,after,[edit],old,next)
function verifyExistingRole(before:SourceSites,after:SourceSites,edits:readonly ArgumentEdit[],target:CallSite,role:string,
  selected:SourceOutput,oldUses:readonly SourceUse[],newOutputs:readonly SourceOutput[],newUses:readonly SourceUse[],kinds?:ProposalKinds):boolean{
  const correspondence=(old:SourceInvocation,next:SourceInvocation)=>{
    const oldCenter=kinds?.beforeCenter?.(old),newCenter=kinds?.afterCenter?.(next)
    if(oldCenter!==undefined||newCenter!==undefined){
      if(!oldCenter||oldCenter!==newCenter||old.projection!=='center'||next.projection!=='center'||old.pathKind!=='arc'||next.pathKind!=='arc')return false
      const a={...old},b={...next};delete a.member;delete b.member
      return correspondsEdits(before,after,edits,a,b)
    }
    return correspondsEdits(before,after,edits,old,next)
  }
  if(sourceProducesScalar(target.operation)&&(!completeScalarRosters(before,oldUses,false)||!completeScalarRosters(after,newUses,false)))return false
  if((target.operation==='split'||isEndpointOperation(target.operation))&&(!completeConstructionUseRosters(before,oldUses)||!completeConstructionUseRosters(after,newUses)))return false
  if(target.operation==='polarLine'&&(!completeFixedConstructionUses(before,oldUses,'polarLine',kinds?.before)||!completeFixedConstructionUses(after,newUses,'polarLine',kinds?.after)))return false
  const site=siteAfterEdits(before,after,edits,target.id)
  if(!site||!after.calls.find(c=>c.id===site)?.arguments.some(a=>a.role===role&&a.referenceKind))return false
  if(isTransform(target.operation)){
    const next=after.calls.find(c=>c.id===site)!
    if(!transformReferenceReady(before,target,oldUses)||!transformReferenceReady(after,next,newUses)
      ||target.arguments.find(a=>a.role===role)?.referenceKind!==referenceKind(before,selected))return false
  }
  if(isTransform(target.operation)||target.operation==='offsetLine'||target.operation==='between'||isEndpointOperation(target.operation)){
    if(target.operation==='offsetLine'&&(!completeOffsetRosters(before,oldUses,false)||!completeOffsetRosters(after,newUses,false))||target.operation==='between'&&(!completeFixedConstructionUses(before,oldUses,'between',kinds?.before)||!completeFixedConstructionUses(after,newUses,'between',kinds?.after)))return false
    const oldRoster=oldUses.filter(use=>use.target.site===target.id)
    const nextRoster=newUses.filter(use=>use.target.site===site)
    if(oldRoster.length!==nextRoster.length||isEndpointOperation(target.operation)&&[...oldRoster,...nextRoster].some(u=>!u.input))return false
    const editedRoles=new Set(target.arguments.filter(a=>edits.some(edit=>edit.file===target.file&&edit.range.start===a.value.start&&edit.range.end===a.value.end)).map(a=>a.role))
    if(!editedRoles.has(role))return false
    const seen=new Set<SourceUse>()
    for(const old of oldRoster){
      const matched=nextRoster.filter(next=>next.role===old.role&&correspondence(old.target,next.target))
      if(matched.length!==1||seen.has(matched[0]!))return false
      const next=matched[0]!
      seen.add(next)
      if(!editedRoles.has(old.role)&&(!old.input!==!next.input||old.input&&next.input&&!correspondence(old.input,next.input)))return false
    }
  }
  if(newOutputs.filter(output=>equalPath(output.path,selected.path)&&correspondence(selected,output)).length!==1)return false
  const oldSlots=oldUses.filter(use=>use.target.site===target.id&&use.role===role)
  const nextSlots=newUses.filter(use=>use.target.site===site&&use.role===role)
  const matched=new Set<SourceUse>()
  return oldSlots.length>0&&oldSlots.length===nextSlots.length&&oldSlots.every(old=>{
    if(!old.input)return false
    const matches=nextSlots.filter(next=>correspondence(old.target,next.target))
    if(matches.length!==1||matched.has(matches[0]!)||!matches[0]!.input
      ||!correspondence(selected,matches[0]!.input!)||!newOutputs.some(o=>equalPath(o.path,selected.path)&&sameReferenceOccurrence(o,matches[0]!.input!)))return false
    matched.add(matches[0]!);return true
  })
}

// The complete proposal must actually consume the selected SDK value, not
// a different object at the same coordinates. If the old target executed
// several times, all those occurrences must still consume the selected
// value. A relative loop binding with multiple distinct values is a
// separate proof, never presumed here.
export function verifyReferenceProposal(before:SourceSites,after:SourceSites,edit:ArgumentEdit,target:CallSite,role:string,
  selected:SourceOutput,oldUses:readonly SourceUse[],newOutputs:readonly SourceOutput[],newUses:readonly SourceUse[]):boolean{
  if(before.identity.projectId!==after.identity.projectId||before.identity.entry.file!==after.identity.entry.file
    ||before.identity.entry.exportName!==after.identity.entry.exportName
    ||JSON.stringify(before.identity.dependencies)!==JSON.stringify(after.identity.dependencies))return false
  if(before.pendingPicks?.some(p=>p.site===target.id)){
    const old=target.arguments.find(a=>a.role===role),id=siteAfterEdits(before,after,[edit],target.id)
    const next=after.calls.find(c=>c.id===id),slot=next?.arguments.find(a=>a.role===role)
    if(!old?.referenceKind||old.referenceKind!==referenceKind(before,selected)||edit.file!==target.file
      ||edit.range.start!==old.value.start||edit.range.end!==old.value.end||!next||!slot||slot.marker
      ||slot.kind!=='reference'||slot.referenceKind!==old.referenceKind)return false
    const pending=after.pendingPicks?.find(p=>p.site===next.id)
    if(pending){
      const matching=newOutputs.filter(o=>equalPath(o.path,selected.path)&&correspondsEdits(before,after,[edit],selected,o))
      if(matching.length!==1)return false
      // The operation still cannot run. Require the actual value observed
      // at this exact operand by the proposed Worker's binding trace.
      const binding=pending.operands.find(o=>o.role===role)?.binding
      return !!binding&&matching[0]!.bindings?.filter(b=>b.binding===binding&&!b.members.length&&b.totalCount===1&&b.count===1).length===1
    }
    return verifyNewConsumption(before,after,edit,next,[{role,selected}],newOutputs,newUses)
  }
  return verifyExistingRole(before,after,[edit],target,role,selected,oldUses,newOutputs,newUses)
}

// The actual private Worker receipt proves only demanded invocations. A
// separately compiler-proved upper bound is mandatory on *both* revisions
// before a selective Pick proposal can even be considered. The caller must
// supply current, admitted private publications, never generic replies.
export function verifySelectiveReferenceProposal(before:import('./contracts.ts').SelectivePlan,after:import('./contracts.ts').SelectivePlan,
  oldReceipt:import('@nuinuicad/sdk/development').DemandReceipt,newReceipt:import('@nuinuicad/sdk/development').DemandReceipt,
  edit:ArgumentEdit,target:CallSite,role:string,selected:SourceOutput):boolean{
  const beforeSites=before.sourceObservationSites,afterSites=after.sourceObservationSites
  if(!beforeSites||!afterSites||!oldReceipt.sourceObservation||!newReceipt.sourceObservation
    ||oldReceipt.identity!==JSON.stringify(before.identity)||newReceipt.identity!==JSON.stringify(after.identity))return false
  const nextSite=siteAfterEdits(beforeSites,afterSites,[edit],target.id)
  const owned=(plan:import('./contracts.ts').SelectivePlan,receipt:import('@nuinuicad/sdk/development').DemandReceipt,site:string)=>{
    const path=plan.sourceUniquePaths?.find(row=>row.site===site)
    const slots=receipt.inputs.filter(use=>use.target.site===site&&use.role===role)
    return !!path&&slots.length===1&&JSON.stringify(slots[0]!.target.frames.map(frame=>frame.site))===JSON.stringify(path.frames)
  }
  if(!nextSite||!owned(before,oldReceipt,target.id)||!owned(after,newReceipt,nextSite))return false
  const oldOutputs=observedSourceOutputs(oldReceipt),newOutputs=observedSourceOutputs(newReceipt)
  if(!oldOutputs||!newOutputs||oldOutputs.filter(output=>equalPath(output.path,selected.path)&&sameReferenceOccurrence(output,selected)).length!==1)return false
  if(beforeSites.identity.projectId!==afterSites.identity.projectId||beforeSites.identity.entry.file!==afterSites.identity.entry.file
    ||beforeSites.identity.entry.exportName!==afterSites.identity.entry.exportName||JSON.stringify(beforeSites.identity.dependencies)!==JSON.stringify(afterSites.identity.dependencies)
    ||beforeSites.pendingPicks?.some(p=>p.site===target.id))return false
  const beforeCenter=centerPathResolver(beforeSites,observedCenterPaths(oldReceipt)),afterCenter=centerPathResolver(afterSites,observedCenterPaths(newReceipt))
  if(!beforeCenter||!afterCenter)return false
  return verifyExistingRole(beforeSites,afterSites,[edit],target,role,selected,oldReceipt.inputs,newOutputs,newReceipt.inputs,
    {before:privateObservedReferenceKind(beforeSites,oldOutputs,oldReceipt.inputs,oldReceipt.sourceObservation.bindingInspections),after:privateObservedReferenceKind(afterSites,newOutputs,newReceipt.inputs,newReceipt.sourceObservation.bindingInspections),beforeCenter,afterCenter})
}

// Host-side replay of the exact private complete proposal transport. It
// supplements (never replaces) the two live Worker session verification;
// the caller must first check the authenticated private proof and fingerprint.
export function verifyPrivateReferenceTransportProposal(before:import('./contracts.ts').SelectivePlan,after:import('./contracts.ts').SelectivePlan,
  edit:ArgumentEdit,target:CallSite,role:string,selected:SourceOutput,oldUses:readonly SourceUse[],newOutputs:readonly SourceOutput[],newUses:readonly SourceUse[],oldCenters:readonly PrivateCenterPath[]=[],newCenters:readonly PrivateCenterPath[]=[]):boolean{
  const beforeSites=before.sourceObservationSites,afterSites=after.sourceObservationSites
  if(!beforeSites||!afterSites||beforeSites.identity.projectId!==afterSites.identity.projectId||beforeSites.identity.entry.file!==afterSites.identity.entry.file
    ||beforeSites.identity.entry.exportName!==afterSites.identity.entry.exportName||JSON.stringify(beforeSites.identity.dependencies)!==JSON.stringify(afterSites.identity.dependencies)
    ||beforeSites.pendingPicks?.some(p=>p.site===target.id))return false
  const beforeCenter=centerPathResolver(beforeSites,oldCenters),afterCenter=centerPathResolver(afterSites,newCenters)
  if(!beforeCenter||!afterCenter)return false
  const needs=(output:SourceInvocation)=>output.projection==='center'&&output.splitId!==undefined
  if([selected,...oldUses.flatMap(use=>use.input?[use.input]:[])].some(origin=>needs(origin)&&!beforeCenter(origin))
    ||[...newOutputs,...newUses.flatMap(use=>use.input?[use.input]:[])].some(origin=>needs(origin)&&!afterCenter(origin)))return false
  return verifyExistingRole(beforeSites,afterSites,[edit],target,role,selected,oldUses,newOutputs,newUses,
    {before:privateObservedReferenceKind(beforeSites,[selected],oldUses),after:privateObservedReferenceKind(afterSites,newOutputs,newUses),beforeCenter,afterCenter})
}

export type ReferenceDraftHole=Readonly<{target:CallSite;argument:ArgumentSite;cursor:number;whitespace:string}>

// A retained display is eligible only when exactly one previously verified
// reference value has become an empty draft slot. All other files and all
// other source text must be byte-identical. No general stale-graph fallback.
export function referenceDraftHole(table:SourceSites,before:ReadonlyMap<string,string>,current:ReadonlyMap<string,string>,
  file:string,cursor:number):ReferenceDraftHole|undefined{
  const old=before.get(file),next=current.get(file)
  if(old===undefined||next===undefined||old===next||before.size!==current.size
    ||!Number.isSafeInteger(cursor)||[...before].some(([path,text])=>path!==file&&current.get(path)!==text))return undefined
  const matches:ReferenceDraftHole[]=[]
  for(const target of table.calls){
    if(target.file!==file)continue
    for(const argument of target.arguments){
      if(!argument.referenceKind||argument.kind!=='reference')continue
      const {start,end}=argument.value
      const prefix=old.slice(0,start),suffix=old.slice(end)
      if(next.length<prefix.length+suffix.length||!next.startsWith(prefix)||!next.endsWith(suffix))continue
      const whitespace=next.slice(start,next.length-suffix.length)
      if(!/^\s*$/u.test(whitespace)||cursor<start||cursor>start+whitespace.length)continue
      matches.push({target,argument,cursor,whitespace})
    }
  }
  return matches.length===1?matches[0]:undefined
}

export type FreshReferenceChoice=Readonly<{role:string;selected:SourceOutput}>
// A newly inserted call has no predecessor target roster. The complete
// real Worker must provide a unique new site and an actual consuming slot
// for every pick, and all actual invocations must consume that same
// predecessor geometry. Never accept partially typed synthetic arguments.
export function verifyFreshReferenceProposal(before:SourceSites,after:SourceSites,insertion:ArgumentEdit,
  call:Readonly<{start:number;end:number}>,operation:string,choices:readonly FreshReferenceChoice[],
  newOutputs:readonly SourceOutput[],newUses:readonly SourceUse[]):boolean{
  if(before.identity.projectId!==after.identity.projectId||before.identity.entry.file!==after.identity.entry.file
    ||before.identity.entry.exportName!==after.identity.entry.exportName
    ||JSON.stringify(before.identity.dependencies)!==JSON.stringify(after.identity.dependencies)
    ||insertion.range.start!==insertion.range.end||insertion.oldText!==''||!choices.length
    ||call.start<insertion.range.start||call.end>insertion.range.start+insertion.newText.length
    ||new Set(choices.map(c=>c.role)).size!==choices.length)return false
  const targets=after.calls.filter(c=>c.file===insertion.file&&c.operation===operation&&c.call.start===call.start&&c.call.end===call.end)
  if(targets.length!==1)return false
  return verifyNewConsumption(before,after,insertion,targets[0]!,choices,newOutputs,newUses)
}

// A completed marker and a freshly inserted call both execute for the first
// time. Require the same complete operation receipts in either case.
function verifyNewConsumption(before:SourceSites,after:SourceSites,insertion:ArgumentEdit,target:CallSite,
  choices:readonly FreshReferenceChoice[],newOutputs:readonly SourceOutput[],newUses:readonly SourceUse[]):boolean{
  const operation=target.operation
  if(sourceProducesScalar(target.operation)&&!completeScalarRosters(after,newUses,false)||(target.operation==='split'||isEndpointOperation(target.operation))&&!completeConstructionUseRosters(after,newUses)||target.operation==='offsetLine'&&!completeOffsetRosters(after,newUses,false)||target.operation==='between'&&!completeBetweenUses(after,newUses)||target.operation==='polarLine'&&!completeFixedConstructionUses(after,newUses,'polarLine'))return false
  if(isTransform(operation)&&!transformReferenceReady(after,target,newUses))return false
  if(isEndpointOperation(operation)&&newUses.some(u=>u.target.site===target.id&&!u.input))return false
  return choices.every(({role,selected})=>{
    if(!target.arguments.some(a=>a.role===role&&a.kind==='reference'&&a.referenceKind===referenceKind(before,selected)))return false
    if(newOutputs.filter(output=>equalPath(output.path,selected.path)&&corresponds(before,after,insertion,selected,output)).length!==1)return false
    const slots=newUses.filter(use=>use.target.site===target.id&&use.role===role)
    return slots.length>0&&slots.every(slot=>!!slot.input&&corresponds(before,after,insertion,selected,slot.input)&&newOutputs.some(o=>equalPath(o.path,selected.path)&&sameReferenceOccurrence(o,slot.input!)))
  })
}


// All erased slots were owned by this old executed call. Every picked
// role retains its own actual predecessor roster through the one
// complete proposal, now mapped through all exact disjoint value edits.
export type ExistingReferenceChoice=Readonly<FreshReferenceChoice & {uses:readonly SourceUse[]}>
export function verifyExistingReferenceProposal(before:SourceSites,after:SourceSites,target:CallSite,
  changes:readonly ExistingDraftChange[],choices:readonly ExistingReferenceChoice[],
  newOutputs:readonly SourceOutput[],newUses:readonly SourceUse[]):boolean{
  if(before.identity.projectId!==after.identity.projectId||before.identity.entry.file!==after.identity.entry.file
    ||before.identity.entry.exportName!==after.identity.entry.exportName
    ||JSON.stringify(before.identity.dependencies)!==JSON.stringify(after.identity.dependencies)
    ||changes.length<2||changes.length!==choices.length||new Set(changes.map(c=>c.role)).size!==changes.length
    ||new Set(choices.map(c=>c.role)).size!==choices.length)return false
  const actual=before.calls.find(c=>c.id===target.id)
  if(!actual)return false
  const sorted=[...changes].sort((a,b)=>a.edit.range.start-b.edit.range.start)
  if(sorted.some(({role,edit},i)=>{
    const arg=actual.arguments.find(a=>a.role===role&&a.kind==='reference'&&a.referenceKind&&!a.shorthand)
    return !arg||edit.file!==actual.file||arg.value.start!==edit.range.start||arg.value.end!==edit.range.end
      ||!edit.newText.trim()||i>0&&sorted[i-1]!.edit.range.end>edit.range.start||!choices.some(c=>c.role===role)
  }))return false
  return choices.every(c=>verifyExistingRole(before,after,sorted.map(c=>c.edit),actual,c.role,c.selected,c.uses,newOutputs,newUses))
}
