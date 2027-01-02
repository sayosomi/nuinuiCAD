// Trusted browser-side research coordinator. Neither this result nor the
// detached receipt is ordinary Canvas data, physical-input custody or output
// permission. The current saved compiler seal is independently supplied.
import { BrowserWorkerTransport } from '../src/browser.ts'
import { SAVED_LAYER_RESEARCH_TERMINAL,prepareSavedLayerResearchRequest,consumeSavedLayerResearchReply } from '../src/saved-layer-research-terminal.ts'
import {snapshotWasm} from '../src/artifact.ts'
import {captureFormalPreparation,formalPreparationSeal} from '../src/formal-preparation-seal.ts'
import {validResearchSelectedLayerWork} from '../src/demand-receipt.ts'
import {sameReferenceOccurrence,sameSourceFrame} from '../src/source-occurrence.ts'
import {reconcileSelectedLayer} from './formal-layer-selected-research.ts'
import type {demand,CanvasGeometry} from '@nuinuicad/sdk/development'
import type {SavedLayerExecutable,SavedLayerAuthority} from './formal-layer-saved-executable-research.ts'

type Metadata=ReturnType<typeof demand.researchLayerIntents>
type Evidence=ReturnType<typeof demand.researchSelectedLayerProjection>['evidence']
type Proof=Readonly<{sourceSeal:string;artifactHash:string;metadata:Metadata;evidence:Evidence;geometry:Extract<CanvasGeometry,{kind:'segment'}>}>
const same=(a:unknown,b:unknown)=>captureFormalPreparation(a).canonical===captureFormalPreparation(b).canonical
const required:(condition:unknown,reason:string)=>asserts condition=(condition,reason)=>{if(!condition)throw Error('Unproved saved Layer terminal: '+reason)}
const point=(p:{x:number;y:number},q:{x:number;y:number})=>Object.is(p.x,q.x)&&Object.is(p.y,q.y)
function verify(executable:SavedLayerExecutable,raw:unknown):Proof{
  const proof=raw as Proof,{plan,id,artifactHash,sourceSeal}=executable
  required(proof&&proof.sourceSeal===sourceSeal&&proof.artifactHash===artifactHash&&Object.keys(proof).length===5,'saved source/artifact identity')
  const {metadata,evidence,geometry}=proof,expected=plan.selection,identity=JSON.stringify(plan.executionIdentity)
  const decision=reconcileSelectedLayer(plan.witness,metadata,plan.selector??{kind:'default'},plan.rootSite,id,identity)
  required(plan.selector!==undefined||metadata.declarations.length===0,'named Layer omission')
  required(same(decision.path,expected.path)&&same(decision.publicPath,expected.publicPath)&&
    same(decision.sites,[expected.site,...expected.points.map(row=>row.site)]),'independent selected cell decision')
  const sites=[...expected.points.map(row=>row.site),expected.site]
  required(validResearchSelectedLayerWork(plan.plan,evidence,id,sites)&&evidence.identity===identity&&evidence.root===metadata.owner.instance&&
    evidence.frames.length===1&&sameSourceFrame(evidence.frames[0]!,metadata.owner)&&evidence.excludedExecutions===0&&
    evidence.counts.constructions===3&&evidence.counts.attempts===3&&evidence.counts.dispatches===3&&evidence.counts.disposals===0&&
    (evidence.counts.layerDeclarations??0)===metadata.declarations.length&&same(evidence.path,expected.path),'canonical actual native work')
  const leaf=metadata.leaves.find(row=>same(row.path,expected.path)),descriptor=metadata.descriptors.find(row=>row.path.every((key,i)=>expected.path[i]===key))
  required(leaf?.sourceCell&&descriptor,'actual selected descriptor')
  // Account for every post-metadata read, including the structural target
  // cell and exact two Point dependencies, in the same registered owner.
  const registered=metadata.registered!,bySlot=(slot:string)=>registered.filter(row=>row.slot===slot&&row.instance===metadata.owner.instance)
  const pointCells=expected.points.map(row=>bySlot(row.slot))
  required(pointCells.every(rows=>rows.length===1),'exact Point cells')
  const cells=pointCells.map(rows=>rows[0]!.cell),instance=metadata.owner.instance
  const row=(cell:number,consumer:number)=>{const info=registered.find(item=>item.cell===cell);required(info,'registered selected read');return {slot:info.slot,instance,consumer,cell}}
  const selectedReads=[
    row(descriptor.target.cell,0),...(leaf.cell.cell===descriptor.target.cell?[]:[row(leaf.cell.cell,0)]),
    row(leaf.sourceCell.cell,leaf.cell.cell),...cells.map(cell=>row(cell,leaf.sourceCell!.cell))
  ]
  required(same(evidence.reads.slice(0,metadata.reads.length),metadata.reads)&&same(evidence.reads.slice(metadata.reads.length),selectedReads),'exact selected read closure')
  const work=evidence.work
  required(same(work.map(row=>row.site),sites)&&work[0]!.consumer===cells[0]&&work[1]!.consumer===cells[1]&&work[2]!.consumer===leaf.sourceCell.cell,'actual producer/memo identity')
  const origin=work[2]!.origin
  required(sameReferenceOccurrence(evidence.origin,origin)&&plan.plan.calls.find(call=>call.id===origin.site)?.operation==='segment'&&origin.projection==='result'&&
    evidence.inputs.length===2&&expected.points.every((p,i)=>{
      const use=evidence.inputs.find(row=>row.role===p.role)
      return use?.input&&sameReferenceOccurrence(use.target,origin)&&sameReferenceOccurrence(use.input,work[i]!.origin)
    }),'actual segment Point operand roles')
  const {application,operand}=evidence
  required(application.site===descriptor.site&&same(application.path,descriptor.path)&&application.kind===descriptor.kind&&application.order===0&&
    evidence.authoredOrder===descriptor.order&&sameSourceFrame(application.owner,metadata.owner)&&application.properties.layer===decision.handleId&&
    operand.site===descriptor.site&&operand.instance===instance&&operand.id===decision.handleId,'actual concrete Layer application')
  required(geometry?.kind==='segment'&&same(geometry.path,expected.path)&&point(geometry.start,expected.points[0]!)&&point(geometry.end,expected.points[1]!),'actual geometry agrees with checked Point literals')
  return proof
}
type Result=Readonly<{status:'selected-layer-research';proof:Proof;exportEligible:false}|{status:'error';diagnostic:string;exportEligible:false}|{status:'cancelled';exportEligible:false}>
// A displayed trusted research coordinator can spend a saved executable
// once, even if a second session object is accidentally constructed. No
// reusable browser or publication authority grows from an accepted result.
const claimed=new WeakMap<Document,Set<string>>()
export class SavedLayerResearchSession{
  private started=false
  constructor(private readonly owner:Document){}
  async run(executable:SavedLayerExecutable,current:()=>SavedLayerAuthority|undefined|PromiseLike<SavedLayerAuthority|undefined>,wasm:Uint8Array,signal?:AbortSignal,observeTransport?:(traffic:()=>Readonly<{requests:number;responses:number}>)=>void):Promise<Result>{
    const cancelled={status:'cancelled' as const,exportEligible:false as const}
    if(this.started||signal?.aborted)return cancelled
    this.started=true
    const error=(diagnostic:string):Result=>({status:'error',diagnostic,exportEligible:false})
    let retired=false
    let bytes:Uint8Array
    try{
      bytes=snapshotWasm(wasm)
      const captured=captureFormalPreparation(executable)
      executable=captured.owned
      if(executable.kind!=='saved-layer-research-executable'||executable.exportEligible!==false||executable.plan.kind!=='saved-layer-research'||executable.plan.exportEligible!==false)throw Error('Invalid research terminal')
    }catch{return error('Invalid saved Layer research handoff')}
    const authorized=async()=>{
      if(retired||signal?.aborted)return false
      let timer:ReturnType<typeof setTimeout>|undefined
      try{
        const exact=await Promise.race([Promise.resolve().then(current),new Promise<undefined>(resolve=>{timer=setTimeout(()=>resolve(undefined),10000)})])
        if(!retired&&!signal?.aborted&&exact&&exact.kind==='saved-layer-research-authority'&&exact.id===executable.id&&exact.seal===executable.seal)return true
      }catch{/* unavailable authority */}
      finally{clearTimeout(timer)}
      retired=true;return false
    }
    if(!await authorized())return cancelled
    const spent=claimed.get(this.owner)??new Set<string>()
    if(spent.has(executable.id)||spent.size>=1024)return cancelled
    spent.add(executable.id);claimed.set(this.owner,spent)
    const {seal,...payload}=executable
    try{
      const source=await formalPreparationSeal(captureFormalPreparation(executable.plan).canonical)
      const artifact=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes.buffer as ArrayBuffer)),b=>b.toString(16).padStart(2,'0')).join('')
      if(source!==executable.sourceSeal||artifact!==executable.artifactHash||seal!==await formalPreparationSeal(captureFormalPreparation(payload).canonical))return error('Invalid saved Layer research seal')
    }catch{return error('Invalid saved Layer research artifact')}
    if(!await authorized())return cancelled
    const transport=new BrowserWorkerTransport(this.owner),request=prepareSavedLayerResearchRequest(executable.id,executable.bundle,bytes,executable.plan.executionIdentity.entry.exportName)
    const abort=()=>{retired=true;transport.dispose()}
    signal?.addEventListener('abort',abort,{once:true})
    const timer=setTimeout(abort,10000)
    try{
      const pending=transport[SAVED_LAYER_RESEARCH_TERMINAL](request)
      // Test coordinator observes read-only real dispatch counters, not the port or receipt.
      observeTransport?.(()=>transport.traffic)
      const reply=await pending
      if(!await authorized())return cancelled
      if(reply.status==='error')return error(reply.diagnostic)
      if(!consumeSavedLayerResearchReply(reply,request))return error('Unproved actual saved Layer terminal')
      const proof=verify(executable,reply.proof)
      if(!await authorized())return cancelled
      return {status:'selected-layer-research',proof,exportEligible:false}
    }catch(cause){return error(String(cause instanceof Error?cause.message:cause))}
    finally{retired=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);transport.dispose()}
  }
}
