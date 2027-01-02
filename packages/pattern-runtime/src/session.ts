import {demandPathSha256,decodeColdProbeReceipt,createPolylineContourWitness} from '@nuinuicad/sdk/development'
import type {ColdProbeIntent,ColdProbePreparation,ColdProbeReply} from './cold-probe-contract.ts'
import {privateBetweenEvidence,privateBetweenRoster,validPrivateBetweenPlan,validPrivateBetweenFrame,verifyPrivateBetweenProposal} from './between-motion-evidence.ts'
import {privatePolarEvidence,privatePolarRoster,validPrivatePolarFrame,validPrivatePolarPlan,verifyPrivatePolarProposal} from './polar-motion-evidence.ts'
import {acceptComputedReveals,acceptPrivateComputedReveals,type ComputedReveal} from './computed-reveal.ts'
import { endpointStepOperands, tangentStepOperands, stationStepOperands } from '@nuinuicad/sdk/development'
import { sameReferenceOccurrence, invocationOccurrenceKey as occurrenceKey } from './source-occurrence.ts'
import { sameBezierFrame } from './bezier-drag.ts'
import { acceptReturnedParts, matchesReturnedFiniteNamed, type ReturnedParts,type CanvasRangeMembership, type DrawingStyleProjection, type DrawingLayerProjection, type DrawingLayerOwners } from './returned-parts.ts'
import {verifySelectiveCreation} from './selective-point-creation.ts'
import type {CoordinateCreationScope} from './coordinate-point-evidence.ts'
import { validDemand,validColdProbe } from './demand-receipt.ts'
import {validSelectiveMotionFrame,verifySelectiveCartesianProposal,sameCartesianPresentationAfterEdits,type SelectiveCartesianValue} from './selective-motion.ts'
import { BrowserWorkerTransport,consumeColdProbeReply,prepareColdProbeRequest,consumeDemandReceipt, preparePartPublication, readReturnedPartReceipt, readComputedBindingReceipt } from './browser.ts'
import { completeTransformRosters } from './transform-invocation.ts'
import { completeBetweenUses, completeFixedConstructionUses, matchingFixedConstructionLedgers } from './fixed-construction-invocation.ts'
import { matchingConstructionLedgers } from './construction-ledger.ts'
import { completeOffsetRosters, validOffsetUse, matchingOffsetLedgers } from './offset-invocation.ts'
import { completeConstructionUseRosters, directConstructionBindingValidator } from './split-invocation.ts'
import { completeScalarRosters, matchingSpreadAngles, matchingScalarLedgers, validScalarUse,sameSummary } from './scalar-invocation.ts'
import { isTransform, validResultKind, isEndpointOperation, validSourceProjection, sourceMatchesPathKind, sourceProducesScalar, validInvocationProjection, sourceReferenceKind, hasDynamicPathKind, operandProjection, isResultProjection, isPairProjection, privateDemandCartesianMotionGraph } from './source-operation.ts'
import { authorized, validOffsetWarnings, selectiveMotionValues, motionNumber, observedMotionNumber } from './contracts.ts'
import { validCanvasGeometry } from './canvas-geometry.ts'
import { validInspectionSites, validBindingInspectionSites, validSpreadAngleCensus, validOffsetInvocationCensus } from './source-inspection.ts'
import { literalRecordMemberKind,localNamedBindingValidator } from './source-record-shape.ts'
import type { SourceSites, ArgumentEdit, CallSite } from './source-sites.ts'
import {verifySelectiveReferenceProposal} from './reference-pick.ts'
import type {SelectivePlan,PrivateDraftScope} from './contracts.ts'
import {canvasSourceLocation,createCanvasNavigation} from './canvas-navigation.ts'
import {observedSourceOutputs,observedCenterPaths,type PrivateCenterPath} from './demand-source-observation.ts'
import type { CanvasNavigationSelection } from './canvas-navigation.ts'
import type { CanvasGeometry, SourceOutput, BindingReference, SourceUse, SourceInspection, BindingInspection } from '@nuinuicad/sdk/development'
import { snapshotWasm, sameWasm } from './artifact.ts'
import {compatibleStyleProjection,reviseStyleGeometry,reviseStyleProjection,reviseStyleLayerProjection,reviseStyleLayerOwners,sameStyleScope,verifyStyleRevision} from './style-revision-cache.ts'
import type {StyleRevisionCertificate} from './style-revision.ts'
import type { ExecutionAuthority, ExecutionIdentity, ExecutionResult, ExecutionTransport, PreparedPattern, TransportFactory } from './contracts.ts'
export type { ExecutionAuthority, ExecutionIdentity, ExecutionResult, PreparedPattern, TransportFactory, ExecutionTransport } from './contracts.ts'

type SelectiveReadNavigation={sites:SourceSites;outputs:readonly SourceOutput[];uses:readonly SourceUse[];inspections:readonly BindingInspection[];sourceInspections:readonly SourceInspection[];centerPaths:readonly PrivateCenterPath[];index?:ReturnType<typeof createCanvasNavigation>}
type SelectiveNavigationQuery=Readonly<{path:readonly string[]}|{file:string;offset:number;previous?:Readonly<{evaluation:number;selection:CanvasNavigationSelection}>}>

// Detached custody is deliberately not a PatternSession, navigation result,
// or reusable execution receipt. Only an actual admitted predecessor can
// mint it, and a completed verification consumes it once.
export type SelectiveDraftPredecessor=Readonly<{kind:'selectiveDraftPredecessor'}>
const draftPredecessorIssuances=new WeakSet<ExecutionResult>()
const draftPredecessors=new WeakMap<SelectiveDraftPredecessor,{scope:PrivateDraftScope;plan:SelectivePlan;receipt:import('@nuinuicad/sdk/development').DemandReceipt;claim?:{request:number;candidate:ExecutionIdentity}}>()
export function retireSelectiveDraftPredecessor(token:SelectiveDraftPredecessor|undefined){if(token)draftPredecessors.delete(token)}
export function claimSelectiveDraftPredecessor(token:SelectiveDraftPredecessor,scope:PrivateDraftScope,request:number,candidate:ExecutionAuthority){
  const retained=draftPredecessors.get(token)
  if(!retained||retained.claim!==undefined||!Number.isSafeInteger(request)||!sameDraftScope(retained.scope,scope)||
    !candidate.trusted||candidate.projectId!==scope.draft.projectId||candidate.entry.file!==scope.draft.entry.file||
    candidate.entry.exportName!==scope.draft.entry.exportName||candidate.dependencies.length||
    candidate.revision===scope.prior.revision||candidate.revision===scope.draft.revision)return false
  retained.claim={request,candidate:structuredClone(candidate)}
  return true
}
function sameDraftScope(a:PrivateDraftScope,b:PrivateDraftScope){
  return authorized({...a.prior,trusted:true},b.prior)&&authorized({...a.draft,trusted:true},b.draft)
    &&a.predecessor===b.predecessor&&a.generation===b.generation&&a.version===b.version&&a.file===b.file&&a.site===b.site
    &&a.role===b.role&&a.hole.start===b.hole.start&&a.hole.end===b.hole.end&&a.holeText===b.holeText&&a.removed===b.removed
}

type PaintSnapshot={identity:ExecutionIdentity;geometrySource:ExecutionIdentity;wasm:Uint8Array;inputJson:string;plan:StyleRevisionCertificate;value:unknown;geometry:readonly CanvasGeometry[];frames:readonly SourceOutput['frames'][number][];warnings?:readonly string[];presentation:DrawingStyleProjection;layerPlan:boolean;privateSource:boolean;layers?:DrawingLayerProjection;layerOwners?:DrawingLayerOwners}|undefined
// Opaque native geometry custody, independent of the disposable publication/
// transport. Only the session module can store verified snapshots here.
export class StylePaintCustody {}
const paintSnapshots=new WeakMap<StylePaintCustody,NonNullable<PaintSnapshot>>()
// Host-owned lifecycle. The transport is replaceable; this development
// browser adapter starts a fresh isolation session for each requested run.
// Future caching can preserve a session without changing revision authority.
const verifiedPrivateCreations=new WeakSet<ExecutionResult>()
export class PatternSession {
  private sequence = 0
  private active: ExecutionTransport | undefined
  private retained: {transport:ExecutionTransport;identity:ExecutionIdentity;bundle:string;wasm:Uint8Array;transientCanvas:boolean;freshSelectiveMotion?:true}|undefined
  private runningIdentity: ExecutionIdentity | undefined
  // Immutable module only, no accepted geometry, author code, or live
  // verifier state survives a publication. Artifact changes replace it.
  private contourModule:{artifact:Uint8Array;module:WebAssembly.Module}|undefined
  private get paintCache(){return paintSnapshots.get(this.paintCustody)}
  private set paintCache(value:PaintSnapshot){if(value)paintSnapshots.set(this.paintCustody,value);else paintSnapshots.delete(this.paintCustody)}
  private latest: { identity: ExecutionIdentity; result: ExecutionResult; membership?:ReturnedParts; selectiveRanges?:CanvasRangeMembership; selectivePresentation?:DrawingStyleProjection; selectiveLayers?:DrawingLayerProjection; selectiveLayerOwners?:DrawingLayerOwners; sourceSites?: SourceSites; selectiveReadNavigation?:SelectiveReadNavigation; selectivePlan?:SelectivePlan; privateArtifact?:Uint8Array; privateBundle?:string; directMotion?:Readonly<{plan:SelectivePlan;predecessor:PatternSession;result:ExecutionResult;values:readonly number[]}>; computed?:readonly ComputedReveal[] } | undefined

  private coldActive:{transport:BrowserWorkerTransport;sequence:number;intent:ColdProbeIntent}|undefined
  private coldAccepted:{expected:ExecutionResult;computed:ComputedReveal;intent:ColdProbeIntent}|undefined
  private coldIntent:ColdProbeIntent|undefined
  private coldPredecessor:string|undefined
  private coldGeneration=0

  // Separate ephemeral operation: ordinary current drawing and all Source
  // and edit/Pick authorities remain exactly the accepted predecessor.
  cancelColdComputedProbe(){
    const active=this.coldActive;this.coldActive=undefined;this.coldAccepted=undefined;this.coldIntent=undefined
    active?.transport.dispose()
  }
  retireColdComputedProbe(intent:ColdProbeIntent){
    const current=this.coldIntent??this.coldActive?.intent??this.coldAccepted?.intent
    if(!current||current.id!==intent.id||current.predecessor!==intent.predecessor||current.generation!==intent.generation||current.file!==intent.file||current.offset!==intent.offset)return false
    this.cancelColdComputedProbe();return true
  }
  coldComputedProbe(expected:ExecutionResult){
    this.authorityChanged()
    return this.latest?.result===expected&&this.coldAccepted?.expected===expected?structuredClone(this.coldAccepted.computed):undefined
  }
  issueColdComputedProbe(expected:ExecutionResult,file:string,offset:number):ColdProbeIntent|undefined{
    this.authorityChanged()
    const prior=this.latest,plan=prior?.selectivePlan
    if(prior?.result!==expected||!prior.selectiveReadNavigation||!prior.privateBundle||!plan||plan.motion||expected.status!=='success'||!expected.demand||!Number.isSafeInteger(offset))return
    const hits=plan.sourceObservationSites?.bindings?.filter(row=>row.file===file&&row.computed&&'site' in row.computed&&row.computed.kind==='point'&&offset>=row.name.start&&offset<=row.name.end)
    if(hits?.length!==1)return
    const candidate=hits[0]!.computed!
    if(!('site' in candidate)||expected.demand.work.some(row=>row.site===candidate.site))return
    const predecessor=this.coldPredecessor??globalThis.crypto?.randomUUID?.(),id=globalThis.crypto?.randomUUID?.()
    if(!predecessor||!id)return
    this.cancelColdComputedProbe();this.coldPredecessor=predecessor
    const intent=Object.freeze({id,predecessor,generation:++this.coldGeneration,file,offset})
    this.coldIntent=intent
    return intent
  }
  async runColdComputedProbe(expected:ExecutionResult,prepared:ColdProbePreparation,wasm:Uint8Array,file:string,offset:number):Promise<{computed:ComputedReveal;reply:Extract<ColdProbeReply,{status:'cold-probe'}>}|undefined>{
    this.authorityChanged()
    const intent=this.coldIntent
    if(!prepared.intent||!intent||JSON.stringify(prepared.intent)!==JSON.stringify(intent)||prepared.id!==intent.id)return
    this.coldIntent=undefined // a matching intent is one attempt, even if invalid
    const prior=this.latest,plan=prior?.selectivePlan,artifact=prior?.privateArtifact,bundle=prior?.privateBundle
    if(prior?.result!==expected||!prior.selectiveReadNavigation||!plan||!artifact||!bundle||expected.status!=='success'||!expected.demand||plan.motion||
      intent.file!==file||intent.offset!==offset||prepared.file!==file||prepared.offset!==offset||prepared.target.file!==file||
      !Number.isSafeInteger(offset)||JSON.stringify(prepared.plan)!==JSON.stringify(plan)||expected.demand.work.some(row=>row.site===prepared.target.site))return
    const binding=plan.sourceObservationSites?.bindings?.find(row=>row.id===prepared.target.binding)
    if(!binding||binding.file!==file||offset<binding.name.start||offset>binding.name.end||!binding.computed||!('site' in binding.computed)||binding.computed.site!==prepared.target.site)return
    let captured:ColdProbePreparation,bytes:Uint8Array
    try{
      captured=structuredClone(prepared);bytes=snapshotWasm(wasm)
      const hash=(s:string)=>demandPathSha256(new TextEncoder().encode(s))
      if(!sameWasm(bytes,artifact)||demandPathSha256(bytes)!==captured.wasmHash||hash(bundle)!==captured.predecessorBundleHash||hash(captured.bundle)!==captured.bundleHash)return
    }catch{return}
    let transport:ExecutionTransport
    try{transport=(this.coldFactory??this.factory)()}catch{return}
    if(!(transport instanceof BrowserWorkerTransport)){transport.dispose();return}
    const pending={transport,sequence:this.sequence,intent};this.coldActive=pending
    const request=prepareColdProbeRequest(captured,bytes)
    const timer=setTimeout(()=>transport.dispose(),this.timeoutMs)
    try{
      const reply=await transport.runColdProbe(request)
      this.authorityChanged()
      if(this.coldActive!==pending||this.sequence!==pending.sequence||this.latest!==prior||reply.status!=='cold-probe'||!consumeColdProbeReply(reply,request))return
      const computed=validColdProbe(plan,captured.target,decodeColdProbeReceipt(reply.coldProbeWire),captured.id)
      if(!computed)return
      this.coldAccepted={expected,computed,intent}
      return {computed:structuredClone(computed),reply}
    }catch{return}
    finally{clearTimeout(timer);if(this.coldActive===pending)this.coldActive=undefined;transport.dispose()}
  }

  constructor(private readonly authority: () => ExecutionAuthority, private readonly factory: TransportFactory,
    private readonly timeoutMs: number,private readonly paintCustody=new StylePaintCustody(),private readonly coldFactory?:TransportFactory) {
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new Error('Invalid execution deadline')
  }

  get result(): ExecutionResult | undefined {
    // The host may revise permission or source after a request completed.
    // Retire an observed stale result, not just an in-flight response.
    this.authorityChanged()
    return this.latest?.result
  }

  computedReveals(expected:ExecutionResult){
    this.authorityChanged()
    return this.latest?.result===expected?this.latest.computed:undefined
  }

  returnedParts(expected:ExecutionResult) {
    this.authorityChanged()
    return this.latest?.result===expected?this.latest.membership:undefined
  }

  // A private Group/Part range projection is read-only and available only
  // on the exact current result. It never supplies returnedParts authority.
  selectiveRangeMembership(expected:ExecutionResult){
    this.authorityChanged()
    return this.latest?.result===expected?this.latest.selectiveRanges:undefined
  }

  // Only the current structurally checked selective drawing's presentation
  // projection; validate effective attributes with the shared paint adapter;
  // never publish returnedParts or source sites through this lane.
  selectivePresentation(expected:ExecutionResult){
    this.authorityChanged()
    return this.latest?.result===expected?this.latest.selectivePresentation:undefined
  }
  // Read-only Layer occurrence projection; no edit/source authority.
  selectiveLayerPresentation(expected:ExecutionResult){
    this.authorityChanged()
    return this.latest?.result===expected?this.latest.selectiveLayers:undefined
  }

  selectiveLayerOwners(expected:ExecutionResult){
    this.authorityChanged()
    return this.latest?.result===expected?this.latest.selectiveLayerOwners:undefined
  }

  // Check custody without cloning the full current private read roster.
  hasCurrentSelectiveRead(expected:ExecutionResult){
    this.authorityChanged()
    return this.latest?.result===expected&&!!this.latest.selectiveReadNavigation
  }

  // Read-only projection for the normal Canvas read/selection adapters.
  // Do not assign it to latest.sourceSites or use it as write authority.
  selectiveReadContext(expected:ExecutionResult){
    this.authorityChanged()
    const latest=this.latest,read=latest?.result===expected?latest.selectiveReadNavigation:undefined
    return read?structuredClone({sites:read.sites,outputs:read.outputs,uses:read.uses,inspections:read.sourceInspections,bindingInspections:read.inspections,centerPaths:read.centerPaths}):undefined
  }

  // A current private drawing may describe a unique direct polar target.
  // The detached evidence is not a write permit or motion-program authority.
  selectivePolarEvidence(expected:ExecutionResult,path:readonly string[]){
    this.authorityChanged()
    const current=this.latest
    if(current?.result!==expected||!current.selectivePlan||!current.selectiveReadNavigation||expected.status!=='success'||!expected.demand||!expected.canvasGeometry)return
    const evidence=privatePolarEvidence(current.selectivePlan,expected.demand,expected.canvasGeometry,path)
    return evidence?structuredClone(evidence):undefined
  }

  selectivePolarRoster(expected:ExecutionResult){
    this.authorityChanged()
    const current=this.latest
    if(current?.result!==expected||!current.selectivePlan||!current.selectiveReadNavigation||expected.status!=='success'||!expected.demand||!expected.canvasGeometry)return []
    return structuredClone(privatePolarRoster(current.selectivePlan,expected.demand,expected.canvasGeometry))
  }

  selectiveBetweenEvidence(expected:ExecutionResult,path:readonly string[]){
    this.authorityChanged()
    const current=this.latest
    if(current?.result!==expected||!current.selectivePlan||!current.selectiveReadNavigation||expected.status!=='success'||!expected.demand||!expected.canvasGeometry)return
    const evidence=privateBetweenEvidence(current.selectivePlan,expected.demand,expected.canvasGeometry,path)
    return evidence?structuredClone(evidence):undefined
  }
  selectiveBetweenRoster(expected:ExecutionResult){
    this.authorityChanged()
    const current=this.latest
    if(current?.result!==expected||!current.selectivePlan||!current.selectiveReadNavigation||expected.status!=='success'||!expected.demand||!expected.canvasGeometry)return []
    return structuredClone(privateBetweenRoster(current.selectivePlan,expected.demand,expected.canvasGeometry))
  }

  // Complete reference replacement requires two live, separately admitted
  // actual private Worker publications. Raw receipts cannot grant this proof.
  verifySelectivePick(expected:ExecutionResult, candidate:PatternSession, next:ExecutionResult, edit:ArgumentEdit, target:CallSite, role:string, selected:SourceOutput){
    this.authorityChanged()
    candidate.authorityChanged()
    const before=this.latest,after=candidate.latest
    if(candidate===this||before?.result!==expected||after?.result!==next||
      !before.selectiveReadNavigation||!after.selectiveReadNavigation||!before.selectivePlan||!after.selectivePlan||
      expected.status!=='success'||next.status!=='success'||!expected.demand||!next.demand)return false
    const currentTarget=before.selectiveReadNavigation.sites.calls.find(call=>call.id===target.id)
    return !!currentTarget&&verifySelectiveReferenceProposal(before.selectivePlan,after.selectivePlan,expected.demand,next.demand,edit,currentTarget,role,selected)
  }

  // Two live, independently admitted private publications only. No raw
  // receipt, cached paint, prior generation or ordinary source result
  // can produce a creation proof. Successful candidate use is one-shot.
  verifySelectivePointCreation(expected:ExecutionResult,candidate:PatternSession,next:ExecutionResult,scope:CoordinateCreationScope){
    this.authorityChanged();candidate.authorityChanged()
    const before=this.latest,after=candidate.latest
    if(candidate===this||before?.result!==expected||after?.result!==next||!before.selectiveReadNavigation||!after.selectiveReadNavigation||
      !before.selectivePlan||!after.selectivePlan||expected.status!=='success'||next.status!=='success'||!expected.demand||!next.demand||
      !expected.canvasGeometry||!next.canvasGeometry||verifiedPrivateCreations.has(next))return
    const verified=verifySelectiveCreation(scope,before.selectivePlan,after.selectivePlan,expected.demand,next.demand,expected.canvasGeometry,next.canvasGeometry)
    if(verified)verifiedPrivateCreations.add(next)
    return verified
  }

  retainSelectiveDraftPredecessor(expected:ExecutionResult,scope:PrivateDraftScope):SelectiveDraftPredecessor|undefined{
    this.authorityChanged()
    const prior=this.latest,plan=prior?.selectivePlan,receipt=expected.status==='success'?expected.demand:undefined
    if(!plan||!receipt||prior?.result!==expected||!prior.selectiveReadNavigation||plan.motion||draftPredecessorIssuances.has(expected)||
      !authorized({...scope.prior,trusted:true},plan.identity)||scope.prior.projectId!==scope.draft.projectId||
      scope.prior.entry.file!==scope.draft.entry.file||scope.prior.entry.exportName!==scope.draft.entry.exportName||
      scope.prior.dependencies.length||scope.draft.dependencies.length||scope.prior.sourceFingerprint===scope.draft.sourceFingerprint||
      !Number.isSafeInteger(scope.predecessor)||scope.generation!==scope.predecessor+1||!Number.isSafeInteger(scope.version)||
      scope.prior.revision!==String(scope.predecessor)||scope.draft.revision!==String(scope.generation))return
    const target=prior.selectiveReadNavigation.sites.calls.find(call=>call.id===scope.site&&call.file===scope.file)
    const argument=target?.arguments.find(arg=>arg.role===scope.role)
    const unique=plan.sourceUniquePaths?.find(row=>row.site===scope.site)
    const consumed=receipt.inputs.filter(use=>use.target.site===scope.site&&use.role===scope.role)
    if(!target||!argument?.referenceKind||argument.kind!=='reference'||argument.shorthand||!unique||consumed.length!==1||!consumed[0]!.input||
      JSON.stringify(consumed[0]!.target.frames.map(frame=>frame.site))!==JSON.stringify(unique.frames)||
      scope.hole.start!==argument.value.start||!Number.isSafeInteger(scope.hole.end)||scope.hole.end<scope.hole.start||
      scope.holeText.length!==scope.hole.end-scope.hole.start||!/^\s*$/u.test(scope.holeText)||scope.removed.length!==argument.value.end-argument.value.start)return
    const token=Object.freeze({kind:'selectiveDraftPredecessor' as const})
    draftPredecessorIssuances.add(expected)
    draftPredecessors.set(token,{scope:structuredClone(scope),plan,receipt})
    return token
  }

  verifySelectiveDraftPick(token:SelectiveDraftPredecessor,scope:PrivateDraftScope,request:number,next:ExecutionResult,edit:ArgumentEdit,write:ArgumentEdit,selected:SourceOutput){
    const before=draftPredecessors.get(token)
    retireSelectiveDraftPredecessor(token)
    this.authorityChanged()
    const after=this.latest
    if(!before||before.claim?.request!==request||!sameDraftScope(before.scope,scope)||after?.result!==next||!authorized({...before.claim.candidate,trusted:true},after.identity)||!after.selectiveReadNavigation||!after.selectivePlan||
      next.status!=='success'||!next.demand||after.selectivePlan.motion||
      after.identity.projectId!==scope.draft.projectId||after.identity.entry.file!==scope.draft.entry.file||
      after.identity.entry.exportName!==scope.draft.entry.exportName||after.identity.dependencies.length)return false
    const target=before.plan.sourceObservationSites?.calls.find(call=>call.id===scope.site&&call.file===scope.file)
    const argument=target?.arguments.find(arg=>arg.role===scope.role)
    const offset=write.range.start-scope.hole.start
    if(!target||!argument||edit.file!==scope.file||edit.range.start!==argument.value.start||edit.range.end!==argument.value.end||edit.oldText!==scope.removed||
      write.file!==scope.file||write.range.start!==write.range.end||!Number.isSafeInteger(write.range.start)||offset<0||offset>scope.holeText.length||
      write.oldText!==''||!write.newText.length||edit.newText!==scope.holeText.slice(0,offset)+write.newText+scope.holeText.slice(offset))return false
    return verifySelectiveReferenceProposal(before.plan,after.selectivePlan,before.receipt,next.demand,edit,target,scope.role,selected)
  }

  verifySelectiveCartesianEdit(expected:ExecutionResult,candidate:PatternSession,next:ExecutionResult,edits:readonly ArgumentEdit[],selected:SourceOutput,operands:readonly SelectiveCartesianValue[]){
    this.authorityChanged()
    candidate.authorityChanged()
    const before=this.latest,after=candidate.latest
    if(candidate===this||before?.result!==expected||after?.result!==next||!before.selectivePlan||!after.selectivePlan||
      !before.selectiveReadNavigation||!after.selectiveReadNavigation||expected.status!=='success'||next.status!=='success'||
      !expected.demand||!next.demand||!expected.canvasGeometry||!next.canvasGeometry)return false
    return verifySelectiveCartesianProposal(before.selectivePlan,after.selectivePlan,expected.demand,next.demand,edits,selected,operands,expected.canvasGeometry,next.canvasGeometry)&&
      sameCartesianPresentationAfterEdits(before.selectivePlan,after.selectivePlan,expected.demand,next.demand,edits,
        {...(before.selectivePresentation?{style:before.selectivePresentation}:{}),...(before.selectiveLayers?{layers:before.selectiveLayers}:{}),...(before.selectiveLayerOwners?{owners:before.selectiveLayerOwners}:{})},
        {...(after.selectivePresentation?{style:after.selectivePresentation}:{}),...(after.selectiveLayers?{layers:after.selectiveLayers}:{}),...(after.selectiveLayerOwners?{owners:after.selectiveLayerOwners}:{})})
  }

  // Final proposal requires the same live predecessor and actual last
  // transient native frame plus an independently admitted fresh source run.
  // This is verification only; no Host edit or adoption grant is emitted.
  verifySelectivePolarEdit(expected:ExecutionResult,transient:PatternSession,frame:ExecutionResult,candidate:PatternSession,next:ExecutionResult,edits:readonly ArgumentEdit[]){
    return this.verifyDirectMotionEdit('polar',expected,transient,frame,candidate,next,edits)
  }
  verifySelectiveBetweenEdit(expected:ExecutionResult,transient:PatternSession,frame:ExecutionResult,candidate:PatternSession,next:ExecutionResult,edits:readonly ArgumentEdit[]){
    return this.verifyDirectMotionEdit('between',expected,transient,frame,candidate,next,edits)
  }
  verifySelectiveWrappedEdit(expected:ExecutionResult,transient:PatternSession,frame:ExecutionResult,candidate:PatternSession,next:ExecutionResult,edits:readonly ArgumentEdit[],selected:SourceOutput,operands:readonly SelectiveCartesianValue[]){
    return this.verifyDirectMotionEdit('wrapped',expected,transient,frame,candidate,next,edits,selected,operands)
  }
  private verifyDirectMotionEdit(operation:'polar'|'between'|'wrapped',expected:ExecutionResult,transient:PatternSession,frame:ExecutionResult,candidate:PatternSession,next:ExecutionResult,edits:readonly ArgumentEdit[],selected?:SourceOutput,operands?:readonly SelectiveCartesianValue[]){
    this.authorityChanged();transient.authorityChanged();candidate.authorityChanged()
    const before=this.latest,moving=transient.latest,after=candidate.latest,proof=moving?.directMotion
    if(this===transient||this===candidate||transient===candidate||before?.result!==expected||moving?.result!==frame||after?.result!==next||
      !before.selectivePlan||!after.selectivePlan||!before.selectiveReadNavigation||!after.selectiveReadNavigation||!before.privateArtifact||!moving.privateArtifact||!after.privateArtifact||!sameWasm(before.privateArtifact,moving.privateArtifact)||!sameWasm(before.privateArtifact,after.privateArtifact)||!proof||operation==='polar'&&!proof.plan.motion?.polar||operation==='between'&&!proof.plan.motion?.between||operation==='wrapped'&&!proof.plan.motion?.wrapped||proof.predecessor!==this||proof.result!==expected||
      expected.status!=='success'||frame.status!=='success'||next.status!=='success'||!expected.demand||!frame.demand||!next.demand||!expected.canvasGeometry||!frame.canvasGeometry||!next.canvasGeometry)return false
    if(operation==='wrapped'){
      const motion=proof.plan.motion
      return !!motion?.wrapped&&!!selected&&!!operands&&operands.length===motion.operands.length&&operands.every((o,i)=>o.role===motion.operands[i]!.role&&Object.is(o.original,observedMotionNumber(motion.operands[i]!.original))&&Object.is(o.value,proof.values[i]))&&
        !before.selectivePlan.presentationSites&&!after.selectivePlan.presentationSites&&sameSummary(frame.canvasGeometry,next.canvasGeometry)&&validSelectiveMotionFrame(proof.plan,frame.demand,proof.values,frame.canvasGeometry)&&
        verifySelectiveCartesianProposal(before.selectivePlan,after.selectivePlan,expected.demand,next.demand,edits,selected,operands,expected.canvasGeometry,next.canvasGeometry,true)
    }
    return (operation==='polar'?verifyPrivatePolarProposal:verifyPrivateBetweenProposal)(before.selectivePlan,proof.plan,after.selectivePlan,expected.demand,frame.demand,next.demand,expected.canvasGeometry,frame.canvasGeometry,next.canvasGeometry,proof.values,edits)
  }

  // Transfer an already admitted *normal private selective* source result
  // from a completed isolated proof session to the new current session.
  // The host must first establish the exact native transaction and revision.
  // A transient motion result has neither source navigation nor this plan.
  // The candidate is consumed, not replayed or reconstructed from a receipt.
  adoptSelectivePreview(candidate:PatternSession,expected:ExecutionResult):boolean{
    candidate.authorityChanged()
    const next=candidate.latest
    if(candidate===this||candidate.active||candidate.retained||!next||next.result!==expected||
      !next.selectiveReadNavigation||!next.selectivePlan||next.selectivePlan.motion||
      expected.status!=='success'||!expected.demand||!this.canRun(next.identity))return false
    this.stop()
    if(!this.canRun(next.identity))return false
    candidate.stop()
    this.latest=next
    return true
  }

  // This adapter returns only a navigation destination/selection. It cannot
  // expose ordinary Source sites, author edits or Pick proposal authority.
  // The index is built once, lazily, for the current admitted private result.
  selectiveSourceNavigation(expected:ExecutionResult,query:SelectiveNavigationQuery){
    this.authorityChanged()
    const latest=this.latest,read=latest?.result===expected?latest.selectiveReadNavigation:undefined
    if(!read)return undefined
    const index=read.index??=createCanvasNavigation(read.sites,read.outputs,read.outputs.map(output=>output.path),read.inspections)
    const selection='path' in query?index.fromCanvas(query.path):index.fromSource(query.file,query.offset,query.previous?.evaluation===this.sequence?query.previous.selection:undefined)
    const location=selection&&canvasSourceLocation(read.sites,selection.target)
    return selection&&location?structuredClone({selection,location,evaluation:this.sequence}):undefined
  }

  // The selection resolves only against the admitted current evaluation.
  // The output path identifies the actual serialized occurrence even when
  // the same source object is displayed at multiple paths.
  sourceOccurrence(path:readonly string[],expectedEvaluation?:number) {
    this.authorityChanged()
    if(expectedEvaluation!==undefined&&expectedEvaluation!==this.sequence)return undefined
    const latest=this.latest
    if(!latest?.sourceSites||latest.result.status!=='success')return undefined
    const occurrence=latest.result.sourceOutputs?.find(output=>output.path.length===path.length
      &&output.path.every((key,i)=>key===path[i]))
    const site=occurrence&&latest.sourceSites.calls.find(call=>call.id===occurrence.site)
    return occurrence&&site ? structuredClone({identity:latest.identity,occurrence,site,evaluation:this.sequence}) : undefined
  }

  private canRun(pattern: ExecutionIdentity): boolean {
    try { return authorized(this.authority(), pattern) }
    catch { return false } // authority is unavailable: fail closed
  }

  // The trusted host calls this when its source/entry/trust/dependency state
  // changes. The read and completed-response gates also requalify the receipt
  // independently, so a delayed event cannot publish an obsolete result.
  authorityChanged(): void {
    const cache=this.paintCache
    let preserve:boolean
    try{preserve=!!cache&&!this.active&&!this.runningIdentity&&sameStyleScope(this.authority(),cache.identity)}catch{preserve=false}
    if (this.runningIdentity && !this.canRun(this.runningIdentity)
      || this.latest && !this.canRun(this.latest.identity)
      || this.retained && !this.canRun(this.retained.identity)) {
      this.stop()
      // The old result is retired, but a private geometry snapshot can
      // survive only a still-trusted same-project source revision. It grants
      // no current publication until a new compiler equivalence certificate.
      if(preserve)this.paintCache=cache
    }else if(!preserve)this.paintCache=undefined
  }

  retireForPresentationRevision():void{
    let cache=!this.active&&!this.runningIdentity&&!this.retained?this.paintCache:undefined
    try{if(cache&&!sameStyleScope(this.authority(),cache.identity))cache=undefined}catch{cache=undefined}
    this.stop()
    if(cache)this.paintCache=cache
  }

  stop(): void {
    this.cancelColdComputedProbe();this.coldPredecessor=undefined
    this.sequence++
    this.latest = undefined
    this.paintCache = undefined
    this.runningIdentity = undefined
    const previous = this.active
    this.active = undefined
    const retained=this.retained
    this.retained=undefined
    previous?.dispose()
    if(retained&&retained.transport!==previous)retained.transport.dispose()
  }

  async run(pattern: PreparedPattern, wasm: Uint8Array, input: unknown,options?:Readonly<{freshSource?:boolean;motionPredecessor?:Readonly<{session:PatternSession;result:ExecutionResult}>}>): Promise<ExecutionResult> {
    // Capture the exact admitted request synchronously. A caller can mutate
    // the buffer while the iframe is loading; none of that changes this run.
    let artifact:Uint8Array
    try{artifact=snapshotWasm(wasm)}
    catch(error){
      this.stop()
      return {status:'error',diagnostic:String(error instanceof Error?error.message:error)}
    }
    const sites=pattern.sourceSites?structuredClone(pattern.sourceSites):undefined
    const selective=pattern.selective?structuredClone(pattern.selective):undefined
    const bundle=pattern.bundle
    const targets=[pattern.curveSideStepTarget,pattern.tangentDragTarget,pattern.stationDragTarget,pattern.dragTarget,pattern.polarDragTarget,pattern.bezierDragTarget].filter(t=>t!==undefined)
    const preview=pattern.canvasPreview===true,transientCanvas=targets.length>0
    const freshSelectiveMotion=selective?.motion?true as const:undefined
    const motionValues=freshSelectiveMotion?selectiveMotionValues(input,selective?.motion?.operands?.length??0):undefined
    if(freshSelectiveMotion&&motionValues===undefined){this.stop();return {status:'error',diagnostic:'Invalid selective motion input'}}
    const reusable=pattern.reusable===true&&!preview||!!freshSelectiveMotion
    if(transientCanvas&&(!reusable||sites||targets.length!==1)){
      this.stop();return {status:'error',diagnostic:'Invalid transient Canvas authority'}
    }
    const identity: ExecutionIdentity = Object.freeze({
      projectId: pattern.projectId, revision: pattern.revision, sourceFingerprint: pattern.sourceFingerprint,
      entry: Object.freeze({ ...pattern.entry }),
      dependencies: Object.freeze(pattern.dependencies.map(d => Object.freeze({ ...d }))),
    })
    const retained=this.retained
    const cachedPaint=selective?.styleRevision&&!options?.freshSource?this.paintCache:undefined
    const layerPlan=selective?.layerPresentation===true
    const layerSites=layerPlan||selective?.sourceObservationSites?selective?.presentationSites:undefined
    const certifiedLayers=!!selective?.presentationSites?.layerPublications?.length||selective?.presentationSites?.calls.some(call=>call.operation==='layer'||call.operation==='inLayer')
    const motionPredecessor=options?.motionPredecessor,requiresMotionPresentation=!!selective?.motion?.presentation
    // A transient styled frame has no presentation/navigation authority of
    // its own. It may be drawn against the accepted projection only when
    // the exact normal private predecessor is still live at this revision.
    const predecessor=()=>{
      if(!motionPredecessor||motionPredecessor.session===this)return
      const owner=motionPredecessor.session
      owner.authorityChanged()
      const prior=owner.latest,plan=prior?.selectivePlan
      if(!prior||prior.result!==motionPredecessor.result||prior.result.status!=='success'||!prior.selectiveReadNavigation||!plan?.sourceObservationSites||plan.motion||
        !plan.presentationSites||!prior.selectivePresentation||!authorized({...identity,trusted:true},prior.identity)||
        !prior.selectiveLayers||!prior.selectiveLayerOwners||!!plan.layerPresentation!==layerPlan)return
      return prior
    }
    const directPredecessor=()=>{
      if(!selective?.motion||[selective.motion.polar,selective.motion.between,selective.motion.wrapped].filter(Boolean).length!==1||!motionPredecessor||motionPredecessor.session===this)return
      const owner=motionPredecessor.session
      owner.authorityChanged()
      const prior=owner.latest,plan=prior?.selectivePlan
      if(!prior||prior.result!==motionPredecessor.result||prior.result.status!=='success'||!prior.result.demand||!prior.result.canvasGeometry||!prior.selectiveReadNavigation||!plan||!prior.privateArtifact||!sameWasm(prior.privateArtifact,artifact)||
        !authorized({...identity,trusted:true},prior.identity)||JSON.stringify(plan.sourceObservationSites)!==JSON.stringify(selective.sourceObservationSites)||
        JSON.stringify(plan.sourceUniquePaths)!==JSON.stringify(selective.sourceUniquePaths))return
      return {plan,receipt:prior.result.demand,geometry:prior.result.canvasGeometry}
    }
    const direct=directPredecessor()
    const priorPolar=selective?.motion?.polar&&direct?privatePolarEvidence(direct.plan,direct.receipt,direct.geometry,selective.motion.path):undefined
    const priorBetween=selective?.motion?.between&&direct?privateBetweenEvidence(direct.plan,direct.receipt,direct.geometry,selective.motion.path):undefined
    const priorWrapped=selective?.motion?.wrapped&&direct&&!direct.plan.presentationSites&&validSelectiveMotionFrame(selective,direct.receipt,selective.motion.operands.map(o=>observedMotionNumber(o.original)),direct.geometry)
    const priorPresentation=requiresMotionPresentation?predecessor():undefined
    const priorPlan=priorPresentation?.selectivePlan
    const presentationScope=!!priorPlan?.sourceObservationSites&&!!priorPresentation?.selectivePresentation&&
      !priorPlan.sourceGroups?.length&&privateDemandCartesianMotionGraph(priorPlan.sourceObservationSites,!!priorPlan.styleRevision)&&
      (!priorPlan.styleRevision||compatibleStyleProjection(priorPresentation.selectivePresentation,priorPlan.styleRevision))&&
      JSON.stringify(priorPlan.presentationSites)===JSON.stringify(selective?.presentationSites)&&
      JSON.stringify(priorPlan.sourceObservationSites)===JSON.stringify(selective?.sourceObservationSites)
    if(selective&&(!preview||sites||pattern.reusable||transientCanvas||certifiedLayers&&!layerPlan||layerPlan&&!layerSites||
      selective.sourceGroups?.length&&(!selective.sourceObservationSites||!selective.presentationSites||freshSelectiveMotion||!!selective.styleRevision)||
      freshSelectiveMotion&&(!selective.sourceObservationSites||!selective.sourceUniquePaths||!!selective.styleRevision||
        requiresMotionPresentation!==!!selective.presentationSites||requiresMotionPresentation&&!presentationScope||selective.motion?.polar&&(!priorPolar||!validPrivatePolarPlan(selective,priorPolar))||selective.motion?.between&&(!priorBetween||!validPrivateBetweenPlan(selective,priorBetween))||selective.motion?.wrapped&&!priorWrapped)||
      !authorized({...identity,trusted:true},selective.identity))){
      this.stop();return {status:'error',diagnostic:'Invalid selective Canvas authority'}
    }
    const reuse=!!(reusable&&!this.active&&retained&&this.canRun(identity)
      &&authorized({...retained.identity,trusted:true},identity)&&retained.bundle===bundle&&retained.transientCanvas===transientCanvas&&retained.freshSelectiveMotion===freshSelectiveMotion
      &&sameWasm(retained.wasm,artifact))
    if(!reuse)this.stop()
    else{this.cancelColdComputedProbe();this.coldPredecessor=undefined;this.sequence++;this.latest=undefined;this.retained=undefined}
    const sequence=this.sequence
    if(!this.canRun(identity))return {status:'error',diagnostic:'Execution not authorized for this project, revision, entry and dependency set'}
    if(reuse)artifact=retained!.wasm
    this.runningIdentity = identity
    let transport: ExecutionTransport | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    let keep=false
    try {
      const stylePlan=selective?.styleRevision
      const inputJson=stylePlan?JSON.stringify(input):undefined
      const styleInput=freshSelectiveMotion?{values:motionValues!.map(motionNumber)}:typeof inputJson==='string'?JSON.parse(inputJson) as unknown:input
      if(stylePlan&&cachedPaint&&cachedPaint.layerPlan===layerPlan&&cachedPaint.privateSource===!!selective?.sourceObservationSites&&typeof inputJson==='string'&&cachedPaint.inputJson===inputJson
        &&sameStyleScope(this.authority(),cachedPaint.identity)&&sameWasm(cachedPaint.wasm,artifact)
        &&cachedPaint.plan.geometryKey===stylePlan.geometryKey&&await verifyStyleRevision(stylePlan,identity,bundle,layerSites)){
        if(sequence!==this.sequence||!this.canRun(identity))return {status:'cancelled'}
        const presentation=reviseStyleProjection(cachedPaint.presentation,cachedPaint.plan,stylePlan)
        const revised=reviseStyleGeometry(cachedPaint.geometry,cachedPaint.frames,cachedPaint.plan,stylePlan)
        const layers=revised&&cachedPaint.layers?reviseStyleLayerProjection(cachedPaint.layers,cachedPaint.frames,revised):undefined
        const owners=revised&&cachedPaint.layerOwners?reviseStyleLayerOwners(cachedPaint.layerOwners,revised):undefined
        if(presentation&&revised&&(!cachedPaint.layers||layers)&&(!cachedPaint.layerOwners||owners)){
          const result={status:'success' as const,value:structuredClone(cachedPaint.value),canvasGeometry:structuredClone(revised.geometry),
            presentationReuse:Object.freeze({geometrySource:cachedPaint.geometrySource,identity,nativeDispatches:0 as const}),...(cachedPaint.warnings?{offsetWarnings:[...cachedPaint.warnings]}:{})}
          this.paintCache={...cachedPaint,identity,plan:stylePlan,geometry:revised.geometry,frames:revised.frames,presentation:structuredClone(presentation),...(layers?{layers:structuredClone(layers)}:{}),...(owners?{layerOwners:structuredClone(owners)}:{})}
          this.latest={identity,result,selectivePresentation:presentation,...(layers?{selectiveLayers:layers}:{}),...(owners?{selectiveLayerOwners:owners}:{})}
          return result
        }
      }
      if(sequence!==this.sequence||!this.canRun(identity))return {status:'cancelled'}
      transport = reuse ? retained!.transport : this.factory()
      this.active = transport
      const timeout = new Promise<ExecutionResult>(resolve => {
        timer = setTimeout(() => {
          resolve({ status: 'error', diagnostic: 'Pattern execution timed out' })
          transport?.dispose()
        }, this.timeoutMs)
      })
      const prepared=preview&&(sites||selective)?preparePartPublication(bundle,artifact,identity.entry.exportName,styleInput):undefined
      const publication=prepared?.publication
      if(selective&&!publication)return {status:'error',diagnostic:'Selective publication unavailable'}
      const id=publication?.id
      let result = await Promise.race([timeout, transport.run(bundle, artifact, identity.entry.exportName, prepared?prepared.input:input,reusable,transientCanvas,publication,freshSelectiveMotion)])
      if (sequence !== this.sequence || !this.canRun(identity)) return { status: 'cancelled' }
      if(result.status==='success'&&result.presentationReuse!==undefined)throw Error('Invalid transport presentation-reuse claim')
      const receipt=publication&&result.status==='success'?readReturnedPartReceipt(result,publication):undefined
      const computedReceipt=publication&&result.status==='success'?readComputedBindingReceipt(result,publication):undefined
      if(result.status==='success'&&result.offsetWarnings!==undefined&&(!preview||!validOffsetWarnings(result.offsetWarnings))){
        const failure={status:'error',diagnostic:'Invalid offset warning receipt'} as const
        this.latest={identity,result:failure};return failure
      }
      if(result.status==='success'){
        const tangent=pattern.tangentDragTarget,bezier=pattern.bezierDragTarget
        const step=tangent?.stepProof?.expressionStep??bezier?.stepProof?.expressionStep??pattern.dragTarget?.expressionStep??pattern.polarDragTarget?.stepProof?.expressionStep??pattern.stationDragTarget?.stepProof?.expressionStep,operands=result.stepOperands
        const station=pattern.stationDragTarget,polar=pattern.polarDragTarget
        const index=step?.operation==='offset'||polar?2:0
        const selected=index+(step?.literal.role==='dy'||step?.literal.role==='distance'?1:0)
        if(step?(!Number.isFinite(result.consumed)||!Array.isArray(operands)||operands.length!==(step.operation==='point'?2:station||bezier?8:tangent?5:4)
          ||tangent&&tangentStepOperands(tangent.base,tangent.tangentAngleDeg,
            step.literal.role==='angle'?result.consumed!:tangent.original.angle,
            step.literal.role==='distance'?result.consumed!:tangent.original.distance).some((n,i)=>!Object.is(n,operands[i]))
          ||bezier&&endpointStepOperands({...bezier.operands,[step.literal.sourceRole]:result.consumed!}).some((n,i)=>!Object.is(n,operands[i]))
          ||station&&stationStepOperands(result.consumed!,station,station.geometry).some((n,i)=>!Object.is(n,operands[i]))
          ||polar&&(!Object.is(operands[0],polar.from.x)||!Object.is(operands[1],polar.from.y)
            ||!Object.is(operands[2],result.polarEvidence?.angle)||!Object.is(operands[3],result.polarEvidence?.distance))
          ||!operands.every(Number.isFinite)||!tangent&&!bezier&&!Object.is(operands[selected],result.consumed)):
          result.consumed!==undefined||operands!==undefined)return {status:'error',diagnostic:'Invalid Step argument evidence'}
      }
      if(result.status==='success'&&(pattern.polarDragTarget||result.polarEvidence)){
        const target=pattern.polarDragTarget,evidence=result.polarEvidence
        const motion=input as Partial<import('@nuinuicad/sdk/development').PolarDragValues>
        if(!target||!evidence||!Object.is(evidence.from.x,target.from.x)||!Object.is(evidence.from.y,target.from.y)
          ||(target.stepProof?.expressionStep.literal.role==='angle'?!Object.is(evidence.angle,result.consumed):evidence.angle!==motion?.angle)
          ||(target.stepProof?.expressionStep.literal.role==='distance'?!Object.is(evidence.distance,result.consumed):evidence.distance!==motion?.distance)
          ||!target.angle&&!Object.is(evidence.angle,target.original.angle)||!target.distance&&!Object.is(evidence.distance,target.original.distance))
          return {status:'error',diagnostic:'Invalid polar motion evidence'}
      }
      if(result.status==='success'&&(preview||transientCanvas?!validCanvasGeometry(result.value,result.canvasGeometry):result.canvasGeometry!==undefined)){
        const failure={status:'error',diagnostic:'Invalid or missing Canvas geometry for selected preview'} as const
        this.latest={identity,result:failure};return failure
      }
      if(result.status==='success'&&(selective||result.demand)){
        let presentation:DrawingStyleProjection|undefined,layers:DrawingLayerProjection|undefined,layerOwners:DrawingLayerOwners|undefined,ranges:CanvasRangeMembership|undefined
        const contourWitness=createPolylineContourWitness(()=>{
          if(sequence!==this.sequence||!this.canRun(identity))throw Error('Retired polyline contour verification')
          if(!this.contourModule||!sameWasm(this.contourModule.artifact,artifact))
            this.contourModule={artifact,module:new WebAssembly.Module(Uint8Array.from(artifact))}
          return this.contourModule.module
        })
        if(!selective||!publication||!result.demand||!result.canvasGeometry||!consumeDemandReceipt(result,publication)
          ||!validDemand(selective,result.demand,publication.id,result.canvasGeometry,result.value,p=>{presentation=p},(p,owners)=>{layers=p;layerOwners=owners},p=>{ranges=p},(points,spec)=>{
            if(sequence!==this.sequence||!this.canRun(identity))throw Error('Retired polyline contour verification')
            return contourWitness(points,spec)
          }))
          return {status:'error',diagnostic:'Invalid selective Canvas receipt'}
        if(freshSelectiveMotion){
          if(motionValues===undefined||(selective.motion?.polar?
            !priorPolar||!directPredecessor()||!validPrivatePolarFrame(selective,result.demand,result.canvasGeometry,motionValues,priorPolar):selective.motion?.between?
            !priorBetween||!directPredecessor()||!validPrivateBetweenFrame(selective,result.demand,result.canvasGeometry,motionValues,priorBetween):
            selective.motion?.wrapped&&(!priorWrapped||!directPredecessor())||!validSelectiveMotionFrame(selective,result.demand,motionValues,result.canvasGeometry)))return {status:'error',diagnostic:'Invalid selective motion consumption'}
          if(requiresMotionPresentation&&(!priorPresentation||predecessor()!==priorPresentation||
            JSON.stringify(presentation)!==JSON.stringify(priorPresentation.selectivePresentation)||
            JSON.stringify(layers)!==JSON.stringify(priorPresentation.selectiveLayers)||
            JSON.stringify(layerOwners)!==JSON.stringify(priorPresentation.selectiveLayerOwners)))
            return {status:'error',diagnostic:'Selective motion presentation changed or predecessor retired'}
          // Motion never grants ordinary Source sites, read navigation or
          // Pick proof authority. Only a fresh final source run can do so.
          this.latest={identity,result,...((selective.motion?.polar||selective.motion?.between||selective.motion?.wrapped)&&motionPredecessor?{privateArtifact:artifact,directMotion:{plan:selective,predecessor:motionPredecessor.session,result:motionPredecessor.result,values:motionValues}}:{})}
          this.retained={transport,identity,bundle,wasm:artifact,transientCanvas,freshSelectiveMotion}
          keep=true
          return result
        }
        if(presentation&&stylePlan&&typeof inputJson==='string'&&compatibleStyleProjection(presentation,stylePlan)&&await verifyStyleRevision(stylePlan,identity,bundle,layerSites)){
          if(sequence!==this.sequence||!this.canRun(identity))return {status:'cancelled'}
          this.paintCache={identity,geometrySource:identity,wasm:artifact,inputJson,plan:stylePlan,value:structuredClone(result.value),geometry:structuredClone(result.canvasGeometry),frames:structuredClone(result.demand.frames),...(result.offsetWarnings?{warnings:[...result.offsetWarnings]}:{}),presentation:structuredClone(presentation),layerPlan,privateSource:!!selective?.sourceObservationSites,...(layers?{layers:structuredClone(layers)}:{}),...(layerOwners?{layerOwners:structuredClone(layerOwners)}:{})}
        }
        if(sequence!==this.sequence||!this.canRun(identity))return {status:'cancelled'}
        // The authenticated private receipt has already been deeply frozen.
        // Keep shared rows; make a single detached projection at the read boundary.
        const observation=result.demand.sourceObservation
        const navigation=selective.sourceObservationSites&&observation?{sites:selective.sourceObservationSites,outputs:observedSourceOutputs(result.demand)!,uses:result.demand.inputs,inspections:observation.bindingInspections,sourceInspections:observation.inspections,centerPaths:observedCenterPaths(result.demand)}:undefined
        const computed=navigation?acceptPrivateComputedReveals(computedReceipt,selective,result.demand):undefined
        this.latest={identity,result,...(ranges?{selectiveRanges:ranges}:{}),...(presentation?{selectivePresentation:presentation}:{}),...(layers&&layerOwners?{selectiveLayers:layers,selectiveLayerOwners:layerOwners}:{}),...(navigation?{selectiveReadNavigation:navigation,selectivePlan:selective,privateArtifact:artifact,privateBundle:bundle}:{}),...(computed?{computed}:{})}
        return result
      }
      if(result.status==='success'&&(pattern.bezierDragTarget||result.bezierEvidence)){
        const target=pattern.bezierDragTarget,evidence=result.bezierEvidence
        const motion=input as Partial<import('@nuinuicad/sdk/development').BezierDragValues>
        if(!target||!evidence||!Object.is(evidence.anchor.x,target.anchor.x)||!Object.is(evidence.anchor.y,target.anchor.y)
          ||!Object.is(evidence.angle,target.stepProof?.expressionStep.literal.role==='angle'?result.consumed:motion?.angle)
          ||!Object.is(evidence.length,target.stepProof?.expressionStep.literal.role==='length'?result.consumed:motion?.length)
          ||!target.angle&&!Object.is(evidence.angle,target.original.angle)||!target.length&&!Object.is(evidence.length,target.original.length)
          ||!sameBezierFrame(target,evidence,result.canvasGeometry??[]))
          return {status:'error',diagnostic:'Invalid Bezier motion evidence'}
      }
      if(transientCanvas&&result.status==='success'&&(result.pairPaths!==undefined||result.sourceOutputs!==undefined||result.sourceUses!==undefined||result.sourceInspections!==undefined||result.bindingInspections!==undefined||result.offsetInvocations!==undefined||result.betweenInvocations!==undefined||result.polarLineInvocations!==undefined||result.endpointInvocations!==undefined||result.spreadAngleInvocations!==undefined||result.reuseFallback||!result.trace)){
        const failure={status:'error',diagnostic:'Invalid transient Canvas result'} as const;this.latest={identity,result:failure};return failure
      }
      if(result.status==='success'&&preview&&sites&&(result.spreadAngleInvocations!==undefined||sites.calls.some(c=>c.operation==='spreadAngle'))){
        // Reconcile before general roster validation so a faulty angle
        // receipt cannot revoke unrelated measurement or geometry authority.
        const calls=new Map(sites.calls.map(call=>[call.id,call]))
        const angle=(item:Pick<SourceUse,'target'>)=>calls.get(item?.target?.site)?.operation==='spreadAngle'
        const census=result.spreadAngleInvocations
        if(!validSpreadAngleCensus(census)||!census.every(item=>angle(item)&&item.target.frames.every(frame=>calls.get(frame.site)?.operation==='part'))
          ||!matchingSpreadAngles(census,result.sourceUses?.filter(angle)??[],result.sourceInspections?.filter(angle)??[])){
          const safe={...result}
          delete safe.spreadAngleInvocations
          if(safe.sourceUses)safe.sourceUses=safe.sourceUses.filter(item=>!angle(item))
          if(safe.sourceInspections)safe.sourceInspections=safe.sourceInspections.filter(item=>!angle(item))
          result=safe
        }
      }
      if(result.status==='success'&&result.sourceInspections!==undefined&&(!preview||!sites||!validInspectionSites(sites,result.sourceInspections))){
        const safe={...result};delete safe.sourceInspections;result=safe
      }
      if(result.status==='success'&&result.bindingInspections!==undefined&&(!preview||!sites||!validBindingInspectionSites(sites,result.bindingInspections))){
        const safe={...result};delete safe.bindingInspections;result=safe
      }
      if(result.status==='success'&&sites){
        const styled=preview&&sites.calls.some(call=>call.operation==='style'||call.operation==='inLayer'||call.operation==='layer')
        if(!authorized({...identity,trusted:true},sites.identity)||result.sourceUses!==undefined&&(!preview||!validUses(sites,result.sourceUses))||!validOutputs(sites,result.value,result.sourceOutputs,result.sourceUses,preview,result.pairPaths,result.canvasGeometry,result.sourceInspections)||preview&&(!matchingConstructionLedgers(sites,result.endpointInvocations,result.value,result.sourceOutputs,result.sourceUses,result.sourceInspections,result.bindingInspections)||(result.offsetInvocations!==undefined&&!validOffsetInvocationCensus(result.offsetInvocations))||!matchingOffsetLedgers(sites,result.value,result.sourceOutputs,result.sourceUses,result.sourceInspections,result.bindingInspections,result.offsetInvocations)||(result.betweenInvocations!==undefined&&!validOffsetInvocationCensus(result.betweenInvocations))||!matchingFixedConstructionLedgers(sites,result.value,result.sourceOutputs,result.sourceUses,result.sourceInspections,result.bindingInspections,result.betweenInvocations,'between')||(result.polarLineInvocations!==undefined&&!validOffsetInvocationCensus(result.polarLineInvocations))||!matchingFixedConstructionLedgers(sites,result.value,result.sourceOutputs,result.sourceUses,result.sourceInspections,result.bindingInspections,result.polarLineInvocations,'polarLine'))){
          if(styled)throw Error('Style occurrence proof unavailable')
          // The geometry result is still useful, but it carries no edit authority.
          const ordinary={status:'success',value:result.value,...(result.canvasGeometry?{canvasGeometry:result.canvasGeometry}:{}),...(result.offsetWarnings?{offsetWarnings:result.offsetWarnings}:{})} as const
          this.latest={identity,result:ordinary}
          return ordinary
        }
        if(preview&&result.sourceUses&&!matchingDynamicPathInspections(sites,result.sourceUses,result.sourceInspections,result.bindingInspections)){
          const safe={...result};delete safe.sourceInspections;delete safe.bindingInspections;result=safe
        }
        if(preview&&!matchingScalarLedgers(result.sourceUses,result.sourceInspections)){
          const safe={...result};if(safe.sourceUses)safe.sourceUses=safe.sourceUses.filter(use=>use.target.projection!=='scalar');if(safe.sourceInspections)safe.sourceInspections=safe.sourceInspections.filter(item=>item.target.projection!=='scalar');result=safe
        }
        const membership=id&&result.canvasGeometry
          ?acceptReturnedParts(receipt,id,sites,result.value,result.canvasGeometry):undefined
        if(styled&&!membership)throw Error('Style occurrence proof unavailable')
        if(!matchesReturnedFiniteNamed(sites,result.sourceOutputs,membership)){
          // The independently admitted body/presentation roster is still
          // current. Strip Source reference/edit authority only; preserve
          // actual geometry and validated presentation on this result.
          const ordinary={status:'success',value:result.value,...(result.canvasGeometry?{canvasGeometry:result.canvasGeometry}:{}),...(result.offsetWarnings?{offsetWarnings:result.offsetWarnings}:{})} as const
          this.latest={identity,result:ordinary,...(membership?{membership}:{})}
          return ordinary
        }
        const computed=preview&&!transientCanvas?acceptComputedReveals(computedReceipt,sites,result.sourceInspections,result.sourceOutputs,result.bindingInspections):undefined
        this.latest={identity,result,sourceSites:sites,...(membership?{membership}:{}),...(computed?.length?{computed}:{})}
      }else if(result.status==='success'&&(result.pairPaths!==undefined||result.sourceOutputs!==undefined||result.sourceUses!==undefined)){
        const ordinary={status:'success',value:result.value,...(result.canvasGeometry?{canvasGeometry:result.canvasGeometry}:{}),...(result.offsetWarnings?{offsetWarnings:result.offsetWarnings}:{})} as const
        this.latest={identity,result:ordinary}
        return ordinary
      }else this.latest = { identity, result }
      if(reusable&&result.status==='success'&&!result.reuseFallback){
        this.retained={transport,identity,bundle,wasm:artifact,transientCanvas}
        keep=true
      }
      return result
    } catch (error) {
      if (sequence !== this.sequence || !this.canRun(identity)) return { status: 'cancelled' }
      const result = { status: 'error', diagnostic: String(error instanceof Error ? error.message : error) } as const
      this.latest = { identity, result }
      return result
    } finally {
      if (timer !== undefined) clearTimeout(timer)
      if(!keep)transport?.dispose()
      if (sequence === this.sequence) {
        if (this.active === transport) this.active = undefined
        this.runningIdentity = undefined
      }
    }
  }
}

function matchingDynamicPathInspections(sites:SourceSites,uses:readonly SourceUse[],inspections:readonly SourceInspection[]|undefined,bindings:readonly BindingInspection[]|undefined):boolean{
  const calls=new Map(sites.calls.map(c=>[c.id,c.operation]))
  const tangentUses=new Map(uses.filter(u=>calls.get(u.target.site)==='tangentOffset').map(u=>[occurrenceKey(u.target)+u.role,u.input]))
  const paths=new Map(uses.filter(u=>u.role==='path'&&calls.get(u.target.site)==='onLine').map(u=>[occurrenceKey(u.target),u.input]))
  const kinds=new Map(uses.filter(u=>u.pathKinds).map(u=>[occurrenceKey(u.target),u.pathKinds!]))
  for(const item of inspections??[]){
    const operation=calls.get(item.target.site)
    const tangent=item.tangentMotion??item.curveSideInputs
    if(tangent){
      const key=occurrenceKey(item.target),line=tangentUses.get(key+'line'),base=tangentUses.get(key+'base')
      if(!line||!base||!sameReferenceOccurrence(line,tangent.line)||!sameReferenceOccurrence(base,tangent.base))return false
    }
    if(operation==='onLine'&&item.role==='result'){
      const key=occurrenceKey(item.target),input=paths.get(key)
      // Optional exact station geometry has its own bounded receipt lane.
      // Missing it excludes direct station manipulation, not ordinary
      // inspection. If present, it must match the actual consumed Path.
      if(!paths.has(key)||item.onLineSource!==undefined&&(!input||!sameReferenceOccurrence(input,item.onLineSource)))return false
    }
    if(!operation||!hasDynamicPathKind(operation)||isEndpointOperation(operation)||isTransform(operation))continue
    const recorded=kinds.get(occurrenceKey({...item.target,projection:operandProjection(item.target.projection)}))
    if(!recorded||item.target.pathKind!==recorded.result)return false
    if(operation==='split'&&item.role==='at'){if(item.value.kind!=='point')return false;continue}
    if(item.value.kind!=='path'||item.value.pathKind!==(item.role==='path'||item.role==='source'?recorded.input:recorded.result))return false
  }
  for(const item of bindings??[]){
    if(!item.geometry)continue
    const operation=calls.get(item.geometry.site)
    if(!operation||!hasDynamicPathKind(operation)||isEndpointOperation(operation)||isTransform(operation))continue
    const kind=kinds.get(occurrenceKey({...item.geometry,projection:operandProjection(item.geometry.projection)}))?.result
    if(!kind||kind!==item.geometry.pathKind||item.value.kind==='path'&&item.value.pathKind!==kind)return false
  }
  return true
}
function validOutputs(sites: SourceSites,value:unknown,outputs:readonly SourceOutput[]|undefined,uses:readonly SourceUse[]|undefined,preview:boolean,serializedPairs?:readonly string[],geometry?:readonly CanvasGeometry[],inspections?:readonly SourceInspection[]):boolean {
  if(serializedPairs===undefined&&sites.calls.some(call=>call.operation==='corner'||call.operation==='edge'||call.operation==='split'))return false
  const pairPaths=serializedPairs??[]
  if(!Array.isArray(pairPaths)||pairPaths.length>10000)return false
  // validCanvasGeometry already proved unique paths against the JSON value.
  // Consume each displayed pair occurrence exactly once, including aliases.
  const displayed=new Map<string,string>()
  if(preview)for(const row of geometry??[]){
    if(!('pairOccurrence' in row))continue
    if(typeof row.pairOccurrence!=='string')return false
    displayed.set(JSON.stringify(row.path),row.pairOccurrence)
  }
  let pairIndex=0
  if(!Array.isArray(outputs)||outputs.length>10000)return false
  const calls=new Map(sites.calls.map(c=>[c.id,c]))
  const bindings=new Map(sites.bindings?.filter(b=>b.inspection!=='number').map(b=>[b.id,b])??[])
  const seen=new Set<string>()
  const validConstructionBinding=directConstructionBindingValidator(sites,uses,preview)
  const validNamedBinding=localNamedBindingValidator(sites,inspections,true)
  const reverseKinds=new Map(uses?.filter(u=>u.pathKinds).map(u=>[occurrenceKey(u.target),u.pathKinds!.result])??[])
  for(const output of outputs){
    const call=calls.get(output.site)
    if(!call||call.operation==='part'||typeof output.instance!=='string'||!Number.isSafeInteger(output.ordinal)
      ||output.ordinal<0||!Array.isArray(output.path)||!output.path.every((key:unknown)=>typeof key==='string'))return false
    if(!Array.isArray(output.frames)||output.frames.length>128
      ||output.instance!==(output.frames.at(-1)?.instance??'entry')
      ||output.frames.some((frame:SourceOutput['frames'][number],index:number)=>
        frame.site==='selected-entry'?index!==0||!sites.entryDefinition
          :calls.get(frame.site)?.operation!=='part'||!calls.get(frame.site)?.definition))return false
    if(output.bindings!==undefined){
      if(!Array.isArray(output.bindings)||output.bindings.length>10000||output.bindings.some((b:BindingReference)=>
        !b||typeof b!=='object'||!bindings.has(b.binding)||!Number.isSafeInteger(b.ordinal)||b.ordinal<0||!Number.isSafeInteger(b.count)||b.count<=b.ordinal||!Number.isSafeInteger(b.totalCount)||b.totalCount<b.count||!Array.isArray(b.frames)||b.frames.length>128
        ||b.instance!==(b.frames.at(-1)?.instance??'entry')
        ||b.frames.some((frame:SourceOutput['frames'][number],index:number)=>frame.site==='selected-entry'?index!==0||!sites.entryDefinition
          :calls.get(frame.site)?.operation!=='part'||!calls.get(frame.site)?.definition)
        ||!Array.isArray(b.members)||b.members.length>16||b.members.some((m:unknown)=>typeof m!=='string')||!validConstructionBinding(output,b)||!validNamedBinding(output,b)
        ||bindings.get(b.binding)?.recordLiteral!==undefined&&literalRecordMemberKind(bindings.get(b.binding)!.recordLiteral!,b.members)!==sourceReferenceKind(call.operation,output)))return false
    }
    if(!validSourceProjection(call.operation,output.projection)||(isPairProjection(output.projection)?!Number.isSafeInteger(output.splitId)||output.splitId!<0:output.splitId!==undefined))return false
    if(output.splitId!==undefined&&pairPaths[pairIndex++]!==JSON.stringify([output.path,output.splitId,output.site,output.instance,output.ordinal,output.projection]))return false
    const path=JSON.stringify(output.path)
    if(preview&&output.splitId!==undefined){
      if(displayed.get(path)!==JSON.stringify([output.splitId,output.site,output.instance,output.ordinal,output.projection,output.pathKind]))return false
      displayed.delete(path)
    }
    if(seen.has(path))return false
    seen.add(path)
    let selected=value
    for(const key of output.path){
      if(!selected||typeof selected!=='object'||!Object.hasOwn(selected,key))return false
      selected=(selected as Record<string,unknown>)[key]
    }
    if(!selected||typeof selected!=='object')return false
    if(!validResultKind(call.operation,output))return false
    if(output.resultKind==='point'){
      const point=selected as Record<string,unknown>
      if(!Number.isFinite(point.x)||!Number.isFinite(point.y)||Object.keys(point).length!==2)return false
    }else if(hasDynamicPathKind(call.operation)&&output.projection!=='intersection'){
      const kind=output.pathKind
      if(!sourceMatchesPathKind('reverse',kind))return false
      if(preview&&(call.operation==='corner'&&operandProjection(output.projection)==='arc'?'arc':reverseKinds.get(occurrenceKey({...output,projection:operandProjection(output.projection)})))!==kind)return false
      if(isResultProjection(output.projection)&&(selected as Record<string,unknown>).kind!==kind)return false
      if(!isResultProjection(output.projection)&&(!Number.isFinite((selected as Record<string,unknown>).x)||!Number.isFinite((selected as Record<string,unknown>).y)))return false
    }else if(output.pathKind!==undefined)return false
  }
  return displayed.size===0&&pairIndex===pairPaths.length
}

function validUses(sites:SourceSites,uses:readonly SourceUse[]):boolean{
  if(!Array.isArray(uses)||uses.length>10000)return false
  const calls=new Map(sites.calls.map(c=>[c.id,c]))
  const verify=(occurrence:SourceUse['target'],target=false)=>{
    const call=occurrence&&calls.get(occurrence.site)
    return !!call&&call.operation!=='part'&&Number.isSafeInteger(occurrence.ordinal)&&occurrence.ordinal>=0
      &&Array.isArray(occurrence.frames)&&occurrence.frames.length<=128
      &&occurrence.instance===(occurrence.frames.at(-1)?.instance??'entry')
      &&occurrence.frames.every((frame:SourceOutput['frames'][number])=>calls.get(frame.site)?.operation==='part')
      &&(target?validInvocationProjection(call.operation,occurrence.projection):validSourceProjection(call.operation,occurrence.projection))
      &&(isPairProjection(occurrence.projection)?Number.isSafeInteger(occurrence.splitId)&&occurrence.splitId!>=0:occurrence.splitId===undefined)
      &&validResultKind(call.operation,occurrence)
  }
  const seen=new Set<string>()
  const reverseKinds=new Map<string,NonNullable<SourceUse['pathKinds']>>()
  for(const use of uses){
    if(!use||typeof use.role!=='string'||!verify(use.target,true)||use.input!==undefined&&!verify(use.input))return false
    const operation=calls.get(use.target.site)?.operation
    if(operation!=='spreadAngle'&&Object.hasOwn(use,'numeric'))return false
    if(operation&&sourceProducesScalar(operation)){
      if(!validScalarUse(use,operation,use.input?calls.get(use.input.site)?.operation:undefined))return false
    }else if(operation==='offsetLine'){
      if(!validOffsetUse(use,use.input?calls.get(use.input.site)?.operation:undefined))return false
    }else if(operation&&(operation==='split'||isEndpointOperation(operation)||isTransform(operation))){
      if(use.pathKinds)reverseKinds.set(occurrenceKey(use.target),use.pathKinds)
    }else if(operation==='reverse'){
      const kinds=use.pathKinds
      if(use.role!=='path'||!kinds||Object.keys(kinds).length!==2||!sourceMatchesPathKind('reverse',kinds.input)||kinds.input!==kinds.result||use.target.pathKind!==kinds.result||use.input&&sourceReferenceKind(calls.get(use.input.site)?.operation??'',use.input)!=='path')return false
      const occurrence=occurrenceKey(use.target)
      if(reverseKinds.has(occurrence))return false
      reverseKinds.set(occurrence,kinds)
    }else if(use.pathKinds!==undefined)return false
    const role=calls.get(use.target.site)?.arguments.find(a=>a.role===use.role&&a.referenceKind)
    // Opaque grouped arguments or unmatched roles carry no edit authority.
    if(!role)continue
    const key=JSON.stringify([use.target.instance,use.target.site,use.target.ordinal,use.target.member,use.role])
    if(seen.has(key))return false
    seen.add(key)
  }
  if(!completeConstructionUseRosters(sites,uses)||!completeTransformRosters(sites,uses,false))return false
  const inputKind=(input:NonNullable<SourceUse['input']>)=>calls.get(input.site)?.operation==='corner'&&operandProjection(input.projection)==='arc'
    ?'arc':reverseKinds.get(occurrenceKey({...input,projection:operandProjection(input.projection)}))?.result
  for(const use of uses){
    if(use.input&&hasDynamicPathKind(calls.get(use.input.site)?.operation??'')&&inputKind(use.input)!==use.input.pathKind)return false
    if(!use.pathKinds||!use.input)continue
    const producer=calls.get(use.input.site)?.operation
    if(!producer||!sourceMatchesPathKind(producer,use.pathKinds.input))return false
    if(hasDynamicPathKind(producer)&&(use.input.pathKind!==use.pathKinds.input||inputKind(use.input)!==use.pathKinds.input))return false
  }
  return completeScalarRosters(sites,uses,false)&&completeOffsetRosters(sites,uses,false)&&completeBetweenUses(sites,uses)&&completeFixedConstructionUses(sites,uses,'polarLine')
}
