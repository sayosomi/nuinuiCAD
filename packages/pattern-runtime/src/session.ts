import { completeScalarRosters, matchingScalarLedgers, validScalarUse } from './scalar-invocation.ts'
import { validSourceProjection, sourceMatchesPathKind, sourceProducesScalar, validInvocationProjection } from './source-operation.ts'
import { authorized } from './contracts.ts'
import { validCanvasGeometry } from './canvas-geometry.ts'
import { validInspectionSites, validBindingInspectionSites } from './source-inspection.ts'
import type { SourceSites } from './source-sites.ts'
import type { SourceOutput, BindingReference, SourceUse, SourceInspection, BindingInspection } from '@nuinuicad/sdk/development'
import { snapshotWasm, sameWasm } from './artifact.ts'
import type { ExecutionAuthority, ExecutionIdentity, ExecutionResult, ExecutionTransport, PreparedPattern, TransportFactory } from './contracts.ts'
export type { ExecutionAuthority, ExecutionIdentity, ExecutionResult, PreparedPattern, TransportFactory, ExecutionTransport } from './contracts.ts'

// Host-owned lifecycle. The transport is replaceable; this development
// browser adapter starts a fresh isolation session for each requested run.
// Future caching can preserve a session without changing revision authority.
export class PatternSession {
  private sequence = 0
  private active: ExecutionTransport | undefined
  private retained: {transport:ExecutionTransport;identity:ExecutionIdentity;bundle:string;wasm:Uint8Array;transientCanvas:boolean}|undefined
  private runningIdentity: ExecutionIdentity | undefined
  private latest: { identity: ExecutionIdentity; result: ExecutionResult; sourceSites?: SourceSites } | undefined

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
    if (this.runningIdentity && !this.canRun(this.runningIdentity)
      || this.latest && !this.canRun(this.latest.identity)
      || this.retained && !this.canRun(this.retained.identity)) this.stop()
  }

  stop(): void {
    this.sequence++
    this.latest = undefined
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
    const bundle=pattern.bundle
    const preview=pattern.canvasPreview===true,transientCanvas=pattern.dragTarget!==undefined
    const reusable=pattern.reusable===true&&!preview
    if(transientCanvas&&(!reusable||sites)){
      this.stop();return {status:'error',diagnostic:'Invalid transient Canvas authority'}
    }
    const identity: ExecutionIdentity = Object.freeze({
      projectId: pattern.projectId, revision: pattern.revision, sourceFingerprint: pattern.sourceFingerprint,
      entry: Object.freeze({ ...pattern.entry }),
      dependencies: Object.freeze(pattern.dependencies.map(d => Object.freeze({ ...d }))),
    })
    const retained=this.retained
    const reuse=!!(reusable&&!this.active&&retained&&this.canRun(identity)
      &&authorized({...retained.identity,trusted:true},identity)&&retained.bundle===bundle&&retained.transientCanvas===transientCanvas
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
      transport = reuse ? retained!.transport : this.factory()
      this.active = transport
      const timeout = new Promise<ExecutionResult>(resolve => {
        timer = setTimeout(() => {
          resolve({ status: 'error', diagnostic: 'Pattern execution timed out' })
          transport?.dispose()
        }, this.timeoutMs)
      })
      let result = await Promise.race([timeout, transport.run(bundle, artifact, identity.entry.exportName, input,reusable,transientCanvas)])
      if (sequence !== this.sequence || !this.canRun(identity)) return { status: 'cancelled' }
      if(result.status==='success'&&(preview||transientCanvas?!validCanvasGeometry(result.value,result.canvasGeometry):result.canvasGeometry!==undefined)){
        const failure={status:'error',diagnostic:'Invalid or missing Canvas geometry for selected preview'} as const
        this.latest={identity,result:failure};return failure
      }
      if(transientCanvas&&result.status==='success'&&(result.sourceOutputs!==undefined||result.sourceUses!==undefined||result.sourceInspections!==undefined||result.bindingInspections!==undefined||result.reuseFallback||!result.trace)){
        const failure={status:'error',diagnostic:'Invalid transient Canvas result'} as const;this.latest={identity,result:failure};return failure
      }
      if(result.status==='success'&&result.sourceInspections!==undefined&&(!preview||!sites||!validInspectionSites(sites,result.sourceInspections))){
        const safe={...result};delete safe.sourceInspections;result=safe
      }
      if(result.status==='success'&&result.bindingInspections!==undefined&&(!preview||!sites||!validBindingInspectionSites(sites,result.bindingInspections))){
        const safe={...result};delete safe.bindingInspections;result=safe
      }
      if(result.status==='success'&&sites){
        if(!authorized({...identity,trusted:true},sites.identity)||result.sourceUses!==undefined&&(!preview||!validUses(sites,result.sourceUses))||!validOutputs(sites,result.value,result.sourceOutputs,result.sourceUses,preview)){
          // The geometry result is still useful, but it carries no edit authority.
          const ordinary={status:'success',value:result.value,...(result.canvasGeometry?{canvasGeometry:result.canvasGeometry}:{})} as const
          this.latest={identity,result:ordinary}
          return ordinary
        }
        if(preview&&result.sourceUses&&!matchingReverseInspections(sites,result.sourceUses,result.sourceInspections,result.bindingInspections)){
          const safe={...result};delete safe.sourceInspections;delete safe.bindingInspections;result=safe
        }
        if(preview&&!matchingScalarLedgers(result.sourceUses,result.sourceInspections)){
          const safe={...result};if(safe.sourceUses)safe.sourceUses=safe.sourceUses.filter(use=>use.target.projection!=='scalar');if(safe.sourceInspections)safe.sourceInspections=safe.sourceInspections.filter(item=>item.target.projection!=='scalar');result=safe
        }
        this.latest={identity,result,sourceSites:sites}
      }else if(result.status==='success'&&(result.sourceOutputs!==undefined||result.sourceUses!==undefined)){
        const ordinary={status:'success',value:result.value,...(result.canvasGeometry?{canvasGeometry:result.canvasGeometry}:{})} as const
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

const occurrenceKey=(o:SourceUse['target'])=>JSON.stringify([o.site,o.instance,o.ordinal,o.projection,o.frames.map(f=>[f.site,f.instance,f.definition,f.ordinal])])
function matchingReverseInspections(sites:SourceSites,uses:readonly SourceUse[],inspections:readonly SourceInspection[]|undefined,bindings:readonly BindingInspection[]|undefined):boolean{
  const calls=new Map(sites.calls.map(c=>[c.id,c.operation]))
  const kinds=new Map(uses.filter(u=>u.pathKinds).map(u=>[occurrenceKey(u.target),u.pathKinds!]))
  for(const item of inspections??[]){
    if(calls.get(item.target.site)!=='reverse')continue
    const recorded=kinds.get(occurrenceKey(item.target))
    if(item.value.kind!=='path'||!recorded||item.target.pathKind!==recorded.result||item.value.pathKind!==(item.role==='path'?recorded.input:recorded.result))return false
  }
  for(const item of bindings??[]){
    if(item.value.kind!=='path'||!item.geometry||calls.get(item.geometry.site)!=='reverse')continue
    if(item.geometry.pathKind!==item.value.pathKind||kinds.get(occurrenceKey(item.geometry))?.result!==item.value.pathKind)return false
  }
  return true
}
function validOutputs(sites: SourceSites,value:unknown,outputs:readonly SourceOutput[]|undefined,uses:readonly SourceUse[]|undefined,preview:boolean):boolean {
  if(!Array.isArray(outputs)||outputs.length>10000)return false
  const calls=new Map(sites.calls.map(c=>[c.id,c]))
  const bindings=new Set(sites.bindings?.filter(b=>b.inspection!=='number').map(b=>b.id)??[])
  const seen=new Set<string>()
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
        ||!Array.isArray(b.members)||b.members.length>16||b.members.some((m:unknown)=>typeof m!=='string')))return false
    }
    if(!validSourceProjection(call.operation,output.projection))return false
    const path=JSON.stringify(output.path)
    if(seen.has(path))return false
    seen.add(path)
    let selected=value
    for(const key of output.path){
      if(!selected||typeof selected!=='object'||!Object.hasOwn(selected,key))return false
      selected=(selected as Record<string,unknown>)[key]
    }
    if(!selected||typeof selected!=='object')return false
    if(call.operation==='reverse'){
      const kind=output.pathKind
      if(!sourceMatchesPathKind('reverse',kind))return false
      if(preview&&reverseKinds.get(occurrenceKey({...output,projection:'result'}))!==kind)return false
      if(output.projection==='result'&&(selected as Record<string,unknown>).kind!==kind)return false
      if(output.projection!=='result'&&(!Number.isFinite((selected as Record<string,unknown>).x)||!Number.isFinite((selected as Record<string,unknown>).y)))return false
    }else if(output.pathKind!==undefined)return false
  }
  return true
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
      &&(call.operation==='reverse'?sourceMatchesPathKind('reverse',occurrence.pathKind):occurrence.pathKind===undefined)
  }
  const seen=new Set<string>()
  const reverseKinds=new Map<string,NonNullable<SourceUse['pathKinds']>>()
  for(const use of uses){
    if(!use||typeof use.role!=='string'||!verify(use.target,true)||use.input!==undefined&&!verify(use.input))return false
    const operation=calls.get(use.target.site)?.operation
    if(operation&&sourceProducesScalar(operation)){
      if(!validScalarUse(use,operation,use.input?calls.get(use.input.site)?.operation:undefined))return false
    }else if(operation==='reverse'){
      const kinds=use.pathKinds
      if(use.role!=='path'||!kinds||Object.keys(kinds).length!==2||!sourceMatchesPathKind('reverse',kinds.input)||kinds.input!==kinds.result||use.target.pathKind!==kinds.result||use.input&&use.input.projection!=='result')return false
      const occurrence=occurrenceKey(use.target)
      if(reverseKinds.has(occurrence))return false
      reverseKinds.set(occurrence,kinds)
    }else if(use.pathKinds!==undefined)return false
    const role=calls.get(use.target.site)?.arguments.find(a=>a.role===use.role&&a.referenceKind)
    // Opaque grouped arguments or unmatched roles carry no edit authority.
    if(!role)continue
    const key=JSON.stringify([use.target.instance,use.target.site,use.target.ordinal,use.role])
    if(seen.has(key))return false
    seen.add(key)
  }
  for(const use of uses){
    if(use.target.projection==='scalar'&&use.input&&calls.get(use.input.site)?.operation==='reverse'&&reverseKinds.get(occurrenceKey({...use.input,projection:'result'}))?.result!==use.input.pathKind)return false
    if(!use.pathKinds||!use.input)continue
    const producer=calls.get(use.input.site)?.operation
    if(!producer||!sourceMatchesPathKind(producer,use.pathKinds.input))return false
    if(producer==='reverse'&&(use.input.pathKind!==use.pathKinds.input||reverseKinds.get(occurrenceKey(use.input))?.result!==use.pathKinds.input))return false
  }
  return completeScalarRosters(sites,uses,false)
}
