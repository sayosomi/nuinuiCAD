import {acceptComputedReveals,type ComputedReveal} from './computed-reveal.ts'
import { endpointStepOperands, tangentStepOperands, stationStepOperands } from '@nuinuicad/sdk/development'
import { sameReferenceOccurrence } from './source-occurrence.ts'
import { sameBezierFrame } from './bezier-drag.ts'
import { acceptReturnedParts, type ReturnedParts, type DrawingStyleProjection, type DrawingLayerProjection } from './returned-parts.ts'
import { validDemand } from './demand-receipt.ts'
import {validSelectiveMotionFrame,verifySelectiveCartesianProposal,type SelectiveCartesianValue} from './selective-motion.ts'
import { consumeDemandReceipt, preparePartPublication, readReturnedPartReceipt, readComputedBindingReceipt } from './browser.ts'
import { completeTransformRosters } from './transform-invocation.ts'
import { completeBetweenUses, completeFixedConstructionUses, matchingFixedConstructionLedgers } from './fixed-construction-invocation.ts'
import { completeOffsetRosters, validOffsetUse, matchingOffsetLedgers } from './offset-invocation.ts'
import { matchingCornerBindings, completeConstructionUseRosters, matchesPairObject, directConstructionBindingValidator } from './split-invocation.ts'
import { completeScalarRosters, matchingSpreadAngles, matchingScalarLedgers, validScalarUse, projectedSummary, sameSummary, resultReceiptKey } from './scalar-invocation.ts'
import { isTransform, validResultKind, isEndpointOperation, validSourceProjection, sourceMatchesPathKind, sourceProducesScalar, validInvocationProjection, sourceReferenceKind, hasDynamicPathKind, operandProjection, isResultProjection, isPairProjection } from './source-operation.ts'
import { authorized, validOffsetWarnings, selectiveMotionValues, motionNumber } from './contracts.ts'
import { validCanvasGeometry } from './canvas-geometry.ts'
import { validInspectionSites, validBindingInspectionSites, validSpreadAngleCensus, validOffsetInvocationCensus } from './source-inspection.ts'
import { literalRecordMemberKind } from './source-record-shape.ts'
import type { SourceSites, ArgumentEdit, CallSite } from './source-sites.ts'
import {verifySelectiveReferenceProposal} from './reference-pick.ts'
import type {SelectivePlan} from './contracts.ts'
import {canvasSourceLocation,createCanvasNavigation} from './canvas-navigation.ts'
import {observedSourceOutputs} from './demand-source-observation.ts'
import type { CanvasNavigationSelection } from './canvas-navigation.ts'
import type { CanvasGeometry, SourceOutput, BindingReference, SourceUse, SourceInspection, BindingInspection, InspectionValue } from '@nuinuicad/sdk/development'
import { snapshotWasm, sameWasm } from './artifact.ts'
import {compatibleStyleProjection,reviseStyleGeometry,reviseStyleProjection,reviseStyleLayerProjection,sameStyleScope,verifyStyleRevision} from './style-revision-cache.ts'
import type {StyleRevisionCertificate} from './style-revision.ts'
import type { ExecutionAuthority, ExecutionIdentity, ExecutionResult, ExecutionTransport, PreparedPattern, TransportFactory } from './contracts.ts'
export type { ExecutionAuthority, ExecutionIdentity, ExecutionResult, PreparedPattern, TransportFactory, ExecutionTransport } from './contracts.ts'

type SelectiveReadNavigation={sites:SourceSites;outputs:readonly SourceOutput[];uses:readonly SourceUse[];inspections:readonly BindingInspection[];sourceInspections:readonly SourceInspection[];index?:ReturnType<typeof createCanvasNavigation>}
type SelectiveNavigationQuery=Readonly<{path:readonly string[]}|{file:string;offset:number;previous?:Readonly<{evaluation:number;selection:CanvasNavigationSelection}>}>

// Host-owned lifecycle. The transport is replaceable; this development
// browser adapter starts a fresh isolation session for each requested run.
// Future caching can preserve a session without changing revision authority.
export class PatternSession {
  private sequence = 0
  private active: ExecutionTransport | undefined
  private retained: {transport:ExecutionTransport;identity:ExecutionIdentity;bundle:string;wasm:Uint8Array;transientCanvas:boolean;freshSelectiveMotion?:true}|undefined
  private runningIdentity: ExecutionIdentity | undefined
  private paintCache:{identity:ExecutionIdentity;geometrySource:ExecutionIdentity;wasm:Uint8Array;inputJson:string;plan:StyleRevisionCertificate;value:unknown;geometry:readonly CanvasGeometry[];frames:readonly SourceOutput['frames'][number][];warnings?:readonly string[];presentation:DrawingStyleProjection;layerPlan:boolean;layers?:DrawingLayerProjection}|undefined
  private latest: { identity: ExecutionIdentity; result: ExecutionResult; membership?:ReturnedParts; selectivePresentation?:DrawingStyleProjection; selectiveLayers?:DrawingLayerProjection; sourceSites?: SourceSites; selectiveReadNavigation?:SelectiveReadNavigation; selectivePlan?:SelectivePlan; computed?:readonly ComputedReveal[] } | undefined

  constructor(private readonly authority: () => ExecutionAuthority, private readonly factory: TransportFactory,
    private readonly timeoutMs: number) {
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

  // Read-only projection for the normal Canvas read/selection adapters.
  // Do not assign it to latest.sourceSites or use it as write authority.
  selectiveReadContext(expected:ExecutionResult){
    this.authorityChanged()
    const latest=this.latest,read=latest?.result===expected?latest.selectiveReadNavigation:undefined
    return read?structuredClone({sites:read.sites,outputs:read.outputs,uses:read.uses,inspections:read.sourceInspections,bindingInspections:read.inspections}):undefined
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

  verifySelectiveCartesianEdit(expected:ExecutionResult,candidate:PatternSession,next:ExecutionResult,edits:readonly ArgumentEdit[],selected:SourceOutput,operands:readonly SelectiveCartesianValue[]){
    this.authorityChanged()
    candidate.authorityChanged()
    const before=this.latest,after=candidate.latest
    if(candidate===this||before?.result!==expected||after?.result!==next||!before.selectivePlan||!after.selectivePlan||
      !before.selectiveReadNavigation||!after.selectiveReadNavigation||expected.status!=='success'||next.status!=='success'||
      !expected.demand||!next.demand||!expected.canvasGeometry||!next.canvasGeometry)return false
    return verifySelectiveCartesianProposal(before.selectivePlan,after.selectivePlan,expected.demand,next.demand,edits,selected,operands,expected.canvasGeometry,next.canvasGeometry)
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

  stop(): void {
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

  async run(pattern: PreparedPattern, wasm: Uint8Array, input: unknown): Promise<ExecutionResult> {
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
    const cachedPaint=selective?.styleRevision?this.paintCache:undefined
    const layerPlan=selective?.layerPresentation===true
    const layerSites=layerPlan?selective?.presentationSites:undefined
    const certifiedLayers=!!selective?.presentationSites?.layerPublications?.length||selective?.presentationSites?.calls.some(call=>call.operation==='layer'||call.operation==='inLayer')
    if(selective&&(!preview||sites||pattern.reusable||transientCanvas||certifiedLayers&&!layerPlan||layerPlan&&!layerSites||freshSelectiveMotion&&(!selective.sourceObservationSites||!selective.sourceUniquePaths||!!selective.styleRevision||layerPlan||!!selective.presentationSites)||!authorized({...identity,trusted:true},selective.identity))){
      this.stop();return {status:'error',diagnostic:'Invalid selective Canvas authority'}
    }
    const reuse=!!(reusable&&!this.active&&retained&&this.canRun(identity)
      &&authorized({...retained.identity,trusted:true},identity)&&retained.bundle===bundle&&retained.transientCanvas===transientCanvas&&retained.freshSelectiveMotion===freshSelectiveMotion
      &&sameWasm(retained.wasm,artifact))
    if(!reuse)this.stop()
    else{this.sequence++;this.latest=undefined;this.retained=undefined}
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
      if(stylePlan&&cachedPaint&&cachedPaint.layerPlan===layerPlan&&typeof inputJson==='string'&&cachedPaint.inputJson===inputJson
        &&sameStyleScope(this.authority(),cachedPaint.identity)&&sameWasm(cachedPaint.wasm,artifact)
        &&cachedPaint.plan.geometryKey===stylePlan.geometryKey&&await verifyStyleRevision(stylePlan,identity,bundle,layerSites)){
        if(sequence!==this.sequence||!this.canRun(identity))return {status:'cancelled'}
        const presentation=reviseStyleProjection(cachedPaint.presentation,cachedPaint.plan,stylePlan)
        const revised=reviseStyleGeometry(cachedPaint.geometry,cachedPaint.frames,cachedPaint.plan,stylePlan)
        const layers=revised&&cachedPaint.layers?reviseStyleLayerProjection(cachedPaint.layers,cachedPaint.frames,revised):undefined
        if(presentation&&revised&&(!cachedPaint.layers||layers)){
          const result={status:'success' as const,value:structuredClone(cachedPaint.value),canvasGeometry:structuredClone(revised.geometry),
            presentationReuse:Object.freeze({geometrySource:cachedPaint.geometrySource,identity,nativeDispatches:0 as const}),...(cachedPaint.warnings?{offsetWarnings:[...cachedPaint.warnings]}:{})}
          this.paintCache={...cachedPaint,identity,plan:stylePlan,geometry:revised.geometry,frames:revised.frames,presentation:structuredClone(presentation),...(layers?{layers:structuredClone(layers)}:{})}
          this.latest={identity,result,selectivePresentation:presentation,...(layers?{selectiveLayers:layers}:{})}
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
        let presentation:DrawingStyleProjection|undefined,layers:DrawingLayerProjection|undefined
        if(!selective||!publication||!result.demand||!result.canvasGeometry||!consumeDemandReceipt(result,publication)
          ||!validDemand(selective,result.demand,publication.id,result.canvasGeometry,result.value,p=>{presentation=p},p=>{layers=p}))
          return {status:'error',diagnostic:'Invalid selective Canvas receipt'}
        if(freshSelectiveMotion){
          if(motionValues===undefined||!validSelectiveMotionFrame(selective,result.demand,motionValues,result.canvasGeometry))return {status:'error',diagnostic:'Invalid selective motion consumption'}
          // Motion never grants ordinary Source sites, read navigation or
          // Pick proof authority. Only a fresh final source run can do so.
          this.latest={identity,result}
          this.retained={transport,identity,bundle,wasm:artifact,transientCanvas,freshSelectiveMotion}
          keep=true
          return result
        }
        if(presentation&&stylePlan&&typeof inputJson==='string'&&compatibleStyleProjection(presentation,stylePlan)&&await verifyStyleRevision(stylePlan,identity,bundle,layerSites)){
          if(sequence!==this.sequence||!this.canRun(identity))return {status:'cancelled'}
          this.paintCache={identity,geometrySource:identity,wasm:artifact,inputJson,plan:stylePlan,value:structuredClone(result.value),geometry:structuredClone(result.canvasGeometry),frames:structuredClone(result.demand.frames),...(result.offsetWarnings?{warnings:[...result.offsetWarnings]}:{}),presentation:structuredClone(presentation),layerPlan,...(layers?{layers:structuredClone(layers)}:{})}
        }
        if(sequence!==this.sequence||!this.canRun(identity))return {status:'cancelled'}
        // The authenticated private receipt has already been deeply frozen.
        // Keep shared rows; make a single detached projection at the read boundary.
        const observation=result.demand.sourceObservation
        const navigation=selective.sourceObservationSites&&observation?{sites:selective.sourceObservationSites,outputs:observedSourceOutputs(result.demand)!,uses:result.demand.inputs,inspections:observation.bindingInspections,sourceInspections:observation.inspections}:undefined
        this.latest={identity,result,...(presentation?{selectivePresentation:presentation}:{}),...(layers?{selectiveLayers:layers}:{}),...(navigation?{selectiveReadNavigation:navigation,selectivePlan:selective}:{})}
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
        if(!authorized({...identity,trusted:true},sites.identity)||result.sourceUses!==undefined&&(!preview||!validUses(sites,result.sourceUses))||!validOutputs(sites,result.value,result.sourceOutputs,result.sourceUses,preview,result.pairPaths,result.canvasGeometry)||preview&&(!matchingConstructionLedgers(sites,result.endpointInvocations,result.value,result.sourceOutputs,result.sourceUses,result.sourceInspections,result.bindingInspections)||(result.offsetInvocations!==undefined&&!validOffsetInvocationCensus(result.offsetInvocations))||!matchingOffsetLedgers(sites,result.value,result.sourceOutputs,result.sourceUses,result.sourceInspections,result.bindingInspections,result.offsetInvocations)||(result.betweenInvocations!==undefined&&!validOffsetInvocationCensus(result.betweenInvocations))||!matchingFixedConstructionLedgers(sites,result.value,result.sourceOutputs,result.sourceUses,result.sourceInspections,result.bindingInspections,result.betweenInvocations,'between')||(result.polarLineInvocations!==undefined&&!validOffsetInvocationCensus(result.polarLineInvocations))||!matchingFixedConstructionLedgers(sites,result.value,result.sourceOutputs,result.sourceUses,result.sourceInspections,result.bindingInspections,result.polarLineInvocations,'polarLine'))){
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

const occurrenceKey=(o:Pick<SourceUse['target'],'site'|'instance'|'ordinal'|'frames'|'member'>&{projection:string})=>JSON.stringify([o.site,o.instance,o.ordinal,o.member,o.projection,o.frames.map(f=>[f.site,f.instance,f.definition,f.ordinal])])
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
// Pair authority needs both actual result summaries, both consumed operands,
// and the same invocation coordinate. A missing sibling is not an editable
// single-result call. A sibling need not be returned/rendered by the author.
function matchingConstructionLedgers(sites:SourceSites,census:readonly NonNullable<SourceUse['input']>[]|undefined,value:unknown,outputs:readonly SourceOutput[]|undefined,uses:readonly SourceUse[]|undefined,inspections:readonly SourceInspection[]|undefined,bindings:readonly BindingInspection[]|undefined):boolean{
  const operations=new Map(sites.calls.filter(c=>c.operation==='split'||isEndpointOperation(c.operation)||isTransform(c.operation)).map(c=>[c.id,c.operation]))
  const ids=new Set(operations.keys())
  const needsCensus=[...operations.values()].some(isEndpointOperation)
  if(needsCensus&&!census||census&&!validOffsetInvocationCensus(census,true))return false
  const anchor=(o:SourceUse['target'])=>occurrenceKey({...o,projection:'result'})
  const declared=new Map((census??[]).map(o=>[anchor(o),o]))
  if(declared.size!==(census?.length??0))return false
  if(!ids.size)return !declared.size
  const rows=(inspections??[]).filter(i=>ids.has(i.target.site))
  const groups=new Map<string,SourceUse[]>()
  for(const use of uses??[])if(ids.has(use.target.site)){
    const key=anchor(use.target),group=groups.get(key)??[]
    group.push(use);groups.set(key,group)
  }
  const byInvocation=new Map<string,SourceInspection[]>()
  for(const row of rows){
    const key=anchor(row.target),group=byInvocation.get(key)??[]
    group.push(row);byInvocation.set(key,group)
  }
  if(groups.size!==byInvocation.size)return false
  const producers=new Map((inspections??[]).filter(r=>isResultProjection(r.target.projection)&&r.role==='result').map(r=>[resultReceiptKey(r.target),r.value]))
  const exactResults=new Map(rows.filter(r=>r.role==='result').map(r=>[resultReceiptKey(r.target),r]))
  const exactObject=(o:SourceUse['target'])=>{
    const result=exactResults.get(resultReceiptKey(o)),operation=operations.get(o.site)!
    if(operation==='extendTrim'||isTransform(operation))
      return !!result&&result.target.pathKind===o.pathKind&&result.target.resultKind===o.resultKind
    return matchesPairObject(o,result)
  }
  for(const use of uses??[]){
    if(ids.has(use.target.site)&&!exactObject(use.target))return false
    if(use.input&&ids.has(use.input.site)&&!exactObject(use.input))return false
  }
  for(const [key,operands] of groups){
    const group=byInvocation.get(key),op=operations.get(operands[0]!.target.site)
    if(!group||!op)return false
    if(isTransform(op)){
      if(operands.length!==group.filter(r=>r.role!=='result'&&(r.value.kind==='point'||r.value.kind==='path')).length)return false
    }else if(operands.length!==2||group.length!==(op==='corner'?9:op==='edge'?8:4))return false
    if(isEndpointOperation(op)){
      const primary=operands.find(u=>u.role===(op==='edge'||op==='corner'?'line1':'source'))
      if(!primary||!sameSummary(primary.target,declared.get(key)))return false
      if(op==='corner'){
        const args=primary.cornerArguments
        if(!args)return false
        for(const role of ['endpoint1','endpoint2','radius','intersectionIndex'] as const){
          const value=group.find(row=>row.role===role)?.value
          if(!value||!('value' in value)||value.value!==args[role])return false
        }
      }
      declared.delete(key)
    }
    for(const use of operands){
      const row=group.find(r=>r.role===use.role),v=row?.value
      if(!row||!v||!sameSummary(row.target,use.target))return false
      if(isTransform(op)&&(row.emptyOrdinals||use.emptyOrdinals)){
        if(!row.emptyOrdinals||row.emptyOrdinals.length!==use.emptyOrdinals?.length
          ||row.emptyOrdinals.some((ordinal,i)=>ordinal!==use.emptyOrdinals![i]))return false
      }
      if(op==='corner'&&(v.kind!=='path'||v.pathKind!==use.pathKinds?.input))return false
      if(isEndpointOperation(op)){
        const origin=exactResults.get(resultReceiptKey(use.target))?.endpointSources?.[use.role==='target'?1:0]
        if(origin===undefined||!sameSummary(origin,use.input??null))return false
      }
      if(use.input){
        const expected=projectedSummary(producers.get(resultReceiptKey(use.input)),use.input.projection)
        if(!expected||!sameSummary(expected,v))return false
      }
    }
  }
  if(declared.size)return false
  // Validate each displayed actual construction occurrence against its specific
  // producer summary; never infer a sibling from an equal cut coordinate.
  const summary=(o:SourceOutput|NonNullable<BindingInspection['geometry']>)=>projectedSummary(producers.get(resultReceiptKey(o)),o.projection)
  const comparable=(expected:InspectionValue,actual:unknown):boolean=>{
    if(!actual||typeof actual!=='object')return false
    const record=actual as Record<string,unknown>
    if(expected.kind==='point')return sameSummary(expected.point,actual,true)
    if(expected.kind!=='path'||record.kind!==expected.pathKind)return false
    // Path representation may include additional concrete geometry fields.
    return Object.entries(expected).every(([key,v])=>key==='kind'||key==='pathKind'||sameSummary(v,record[key],true))
  }
  for(const output of outputs??[])if(ids.has(output.site)){
    const expected=summary(output)
    if(!groups.has(anchor(output))||!expected||!exactObject(output))return false
    let actual=value
    for(const key of output.path){if(!actual||typeof actual!=='object'||!Object.hasOwn(actual,key))return false;actual=(actual as Record<string,unknown>)[key]}
    if(!comparable(expected,actual))return false
  }
  for(const binding of bindings??[])if(binding.geometry&&ids.has(binding.geometry.site)){
    const expected=summary(binding.geometry)
    if(!expected||!groups.has(anchor(binding.geometry))||!exactObject(binding.geometry)||!sameSummary(expected,binding.value))return false
  }
  return ![...operations.values()].includes('corner')||matchingCornerBindings(sites,operations,outputs??[],bindings??[])
}
function validOutputs(sites: SourceSites,value:unknown,outputs:readonly SourceOutput[]|undefined,uses:readonly SourceUse[]|undefined,preview:boolean,serializedPairs?:readonly string[],geometry?:readonly CanvasGeometry[]):boolean {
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
        ||!Array.isArray(b.members)||b.members.length>16||b.members.some((m:unknown)=>typeof m!=='string')||!validConstructionBinding(output,b)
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
