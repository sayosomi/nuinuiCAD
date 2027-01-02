import type {CanvasGeometry,DemandReceipt,SourceOutput} from '@nuinuicad/sdk/development'
import type {ExecutionIdentity,SelectivePlan} from './contracts.ts'
import {authorized} from './contracts.ts'
import {coordinateCorrespondence,verifyCoordinateCorrespondence,type CoordinateCreationScope} from './coordinate-point-evidence.ts'
import {observedSourceOutputs} from './demand-source-observation.ts'
import {sameSummary} from './scalar-invocation.ts'
import {sameReferenceOccurrence} from './source-occurrence.ts'

const operations=new Set(['part','point','offset','segment'])
// No presentation cache, Group/Layer metadata, transient motion or
// broad native operations can enter this first private creation scope.
export function privateCreationPlan(plan:SelectivePlan){
  return !!plan.sourceObservationSites&&!plan.strictNamedDrawing&&!plan.sequentialMembers?.length&&!plan.motion&&!plan.presentationSites&&!plan.sourceGroups?.length&&!plan.styleRevision&&
    !!plan.sourceUniquePaths&&plan.calls.every(call=>operations.has(call.operation))
}
function matchingIdentity(expected:ExecutionIdentity,actual:ExecutionIdentity){
  return authorized({...expected,trusted:true},actual)
}

// Two admitted private Worker receipts are necessary. This function checks
// their exact correspondence but does not mint a publication or a write.
export function verifySelectiveCreation(scope:CoordinateCreationScope,before:SelectivePlan,after:SelectivePlan,old:DemandReceipt,next:DemandReceipt,
  oldGeometry:readonly CanvasGeometry[],nextGeometry:readonly CanvasGeometry[]):SourceOutput|undefined{
  if(!privateCreationPlan(before)||!privateCreationPlan(after)||!matchingIdentity(scope.before,before.identity)||!matchingIdentity(scope.after,after.identity)||
    scope.before.projectId!==scope.after.projectId||!sameSummary(scope.before.entry,scope.after.entry)||scope.before.dependencies.length||scope.after.dependencies.length||
    scope.before.sourceFingerprint===scope.after.sourceFingerprint||old.identity!==JSON.stringify(before.identity)||next.identity!==JSON.stringify(after.identity)||
    !old.sourceObservation||!next.sourceObservation||old.presentation||next.presentation||old.angles.length||next.angles.length||old.pairPaths.length||next.pairPaths.length||
    old.aggregateOutputs||next.aggregateOutputs)return
  const oldSites=before.sourceObservationSites!,newSites=after.sourceObservationSites!
  const proof=coordinateCorrespondence(scope,oldSites,newSites)
  if(!proof||newSites.calls.length!==oldSites.calls.length+1||proof.mapped.size!==oldSites.calls.length||
    new Set(proof.mapped.values()).size!==oldSites.calls.length||[...proof.mapped.values()].some(site=>!site||site===proof.site))return
  const root=(table:typeof oldSites,id:string)=>table.calls.find(call=>call.id===id&&call.operation==='part'&&call.explicitPart)
  if(!root(oldSites,scope.root)||!root(newSites,proof.root))return
  const unique=after.sourceUniquePaths!.find(row=>row.site===proof.site)
  if(!unique||unique.frames.length!==1||unique.frames[0]!==proof.root)return
  // All old native work must still exist with exactly the same consumed
  // geometry, native operation order and scalar role values. The only new
  // actual work is the one literal point, never an undrawn/cold dependency.
  const {constructions,attempts,dispatches,...oldOther}=old.counts,
    {constructions:addedConstructions,attempts:addedAttempts,dispatches:addedDispatches,...newOther}=next.counts
  if(addedConstructions!==constructions+1||addedAttempts!==attempts+1||addedDispatches!==dispatches+1||!sameSummary(oldOther,newOther)||
    old.work.length+1!==next.work.length||old.frames.length!==next.frames.length||old.branches.length!==next.branches.length)return
  if(old.frames.some((frame,i)=>{const actual=next.frames[i]!
    return proof.mapped.get(frame.site)!==actual.site||frame.ordinal!==actual.ordinal||frame.definition!==actual.definition}))return
  const newWork=next.work.at(-1)
  if(!newWork||newWork.site!==proof.site||newWork.instance!==next.root||newWork.inputCount!==0||newWork.operands.length||
    !sameSummary(newWork.native,['point'])||newWork.constructionNumbers!==undefined||newWork.constructionChoices!==undefined)return
  for(const [i,work] of old.work.entries()){
    const actual=next.work[i]!
    if(!proof.matches(work.origin,actual.origin)||!sameSummary(work.native,actual.native)||work.inputCount!==actual.inputCount||
      !sameSummary(work.constructionNumbers,actual.constructionNumbers)||!sameSummary(work.constructionChoices,actual.constructionChoices))return
  }
  // Compare the exact old consumed/returned inspection rows as well, not
  // just visible coordinates. All actual receipts were admitted separately
  // against their own current compiled demand graph.
  const previous=old.sourceObservation.inspections,current=next.sourceObservation.inspections
  const existing=current.filter(row=>row.target.site!==proof.site),added=current.filter(row=>row.target.site===proof.site)
  if(previous.length!==existing.length||added.length!==3)return
  for(const [role,value] of [['x',scope.x],['y',scope.y]] as const){
    const inspection=added.find(row=>row.role===role)
    if(!inspection||inspection.value.kind!=='number'||!Object.is(inspection.value.value,value)||!sameReferenceOccurrence(inspection.target,newWork.origin))return
  }
  if(old.branches.some((branch,i)=>branch.taken!==next.branches[i]!.taken))return
  for(const [i,{target,...rest}] of previous.entries()){
    const {target:actual,...details}=existing[i]!
    if(!proof.matches(target,actual)||!sameSummary(rest,details))return
  }
  const oldOutputs=observedSourceOutputs(old),newOutputs=observedSourceOutputs(next)
  if(!oldOutputs||!newOutputs)return
  const verified=verifyCoordinateCorrespondence(scope,oldSites,newSites,{outputs:oldOutputs,uses:old.inputs,geometry:oldGeometry},
    {outputs:newOutputs,uses:next.inputs,geometry:nextGeometry},sameSummary)
  return verified&&sameReferenceOccurrence(verified,newWork.origin)?verified:undefined
}
