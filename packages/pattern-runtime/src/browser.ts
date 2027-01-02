import type {ColdProbeRequest,ColdProbePreparation,ColdProbeReply} from './cold-probe-contract.ts'
import { validOffsetWarnings } from './contracts.ts'
import { isPairProjection } from './source-operation.ts'
import type { ExecutionTransport, PartPublication, WorkerReply } from './contracts.ts'
import { validCanvasGeometry } from './canvas-geometry.ts'
import { snapshotWasm, sameWasm } from './artifact.ts'
import { validSourceInspections, validBindingInspections, validSpreadAngleCensus, validOffsetInvocationCensus } from './source-inspection.ts'
import type { PartTrace, SourceOutput, SourceUse, DemandReceipt } from '@nuinuicad/sdk/development'
import {decodeDemandReceipt} from '@nuinuicad/sdk/development'
import {SAVED_LAYER_RESEARCH_TERMINAL, takeSavedLayerResearchRequest, captureSavedLayerResearchReply, type SavedLayerResearchRequest,type SavedLayerResearchReply,type DetachedRequest,type TerminalError} from './saved-layer-research-terminal.ts'

const MAX_RESULT_CHARS = 2 * 1024 * 1024
const MAX_INPUT_CHARS = 512 * 1024
const MAX_BUNDLE_CHARS = 8 * 1024 * 1024
const FRAME_BOOTSTRAP = `
addEventListener('message', function receive(event) {
  if (event.source !== parent || event.ports.length !== 1) return;
  removeEventListener('message', receive);
  const host = event.ports[0];
  let worker, url, channel, finished = false, currentRequestId = event.data.requestId;
  function finish(reply) {
    if (finished) return;
    finished = true;
    host.postMessage(reply);
    if (worker) worker.terminate();
    if (channel) channel.port1.close();
    if (url) URL.revokeObjectURL(url);
    host.close();
  }
  try {
    const { bundle, wasm, exportName, input, maxResultChars, persistent } = event.data;
    url = URL.createObjectURL(new Blob([bundle], { type: 'text/javascript' }));
    worker = new Worker(url); // classic bundle of native TS/ES modules
    channel = new MessageChannel();
    // Ignore normal global worker messages; only the one private relay port
    // can return the data for this run. There are no host command handlers.
    channel.port1.onmessage = message => {
      if (persistent && message.data?.status === 'success') host.postMessage(message.data);
      else finish(message.data);
    };
    if (persistent) host.onmessage = message => { currentRequestId=message.data.requestId; channel.port1.postMessage(message.data); };
    worker.onerror = () => finish({ status: 'error', requestId: currentRequestId, diagnostic: 'Isolated Worker failed to start or run' });
    worker.postMessage({ publication:event.data.publication, wasm, exportName, input, maxResultChars, requestId: currentRequestId }, [channel.port2]);
  } catch (error) {
    finish({ status: 'error', requestId: currentRequestId, diagnostic: String(error instanceof Error ? error.message : error) });
  }
});
`

function frameDocument(parentNonce?:string): string {
  if(parentNonce!==undefined&&!/^[a-zA-Z0-9_-]{16,128}$/.test(parentNonce))throw new Error('Invalid trusted host CSP nonce')
  const nonce = parentNonce ?? [...crypto.getRandomValues(new Uint8Array(16))].map(n => n.toString(16).padStart(2, '0')).join('')
  // Opaque-origin document, without allow-same-origin, network, navigation,
  // form, download or parent DOM access. Blob Worker inherits this policy.
  // This is not an isolation claim for arbitrary Node or VS Code hosts.
  const csp = "default-src 'none'; script-src 'nonce-" + nonce + "' blob: 'wasm-unsafe-eval'; worker-src blob:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'"
  return '<!doctype html><meta http-equiv="Content-Security-Policy" content="' + csp + '">'
    + '<script nonce="' + nonce + '">' + FRAME_BOOTSTRAP + '</script>'
}

function validTrace(value:unknown):value is readonly PartTrace[]{
  return Array.isArray(value)&&value.length<=1024&&value.every((t:unknown)=>{
    if(!t||typeof t!=='object')return false
    const r=t as Record<string,unknown>
    const ids=(v:unknown)=>Array.isArray(v)&&v.length<=1024&&v.every(x=>typeof x==='string'&&x.length<=16384)
    return typeof r.instance==='string'&&r.instance.length<=16384&&typeof r.definition==='number'&&Number.isSafeInteger(r.definition)
      &&(r.status==='evaluated'||r.status==='reused')&&ids(r.children)&&ids(r.inputs)
  })
}

function validSourceFrames(value:unknown):boolean{
  return Array.isArray(value)&&value.length<=128&&value.every((frame:unknown)=>{
    if(!frame||typeof frame!=='object')return false
    const f=frame as Record<string,unknown>
    return typeof f.instance==='string'&&f.instance.length<=16384&&typeof f.site==='string'&&f.site.length<=16384
      &&Number.isSafeInteger(f.definition)&&Number.isSafeInteger(f.ordinal)&&typeof f.ordinal==='number'&&f.ordinal>=0
  })
}
function validBindingReferences(value:unknown):boolean{
  return Array.isArray(value)&&value.length<=10000&&value.every((item:unknown)=>{
    if(!item||typeof item!=='object')return false
    const b=item as Record<string,unknown>
    return typeof b.binding==='string'&&b.binding.length<=16384&&typeof b.instance==='string'&&b.instance.length<=16384
      &&typeof b.ordinal==='number'&&Number.isSafeInteger(b.ordinal)&&b.ordinal>=0
      &&typeof b.count==='number'&&Number.isSafeInteger(b.count)&&b.count>b.ordinal
      &&typeof b.totalCount==='number'&&Number.isSafeInteger(b.totalCount)&&b.totalCount>=b.count
      &&validSourceFrames(b.frames)&&Array.isArray(b.members)&&b.members.length<=16&&b.members.every(k=>typeof k==='string'&&k.length<=16384)
  })
}

const validPathKind=(v:unknown)=>v==='segment'||v==='bezier'||v==='arc'||v==='polyline'||v==='joinedPath'||v==='offsetLine'
function validOccurrence(value:unknown,scalarAllowed=false):boolean{
  if(!value||typeof value!=='object')return false
  const r=value as Record<string,unknown>
  return typeof r.instance==='string'&&r.instance.length<=16384&&typeof r.site==='string'&&r.site.length<=16384
    &&Number.isSafeInteger(r.ordinal)&&typeof r.ordinal==='number'&&r.ordinal>=0
    &&(r.projection==='result'||r.projection==='start'||r.projection==='end'||r.projection==='center'||isPairProjection(r.projection)||scalarAllowed&&r.projection==='scalar'&&r.pathKind===undefined)&&validSourceFrames(r.frames)&&(r.pathKind===undefined||validPathKind(r.pathKind))
    &&(r.resultKind===undefined||r.resultKind==='point'&&r.projection==='result'&&r.pathKind===undefined)
    &&(isPairProjection(r.projection)?typeof r.splitId==='number'&&Number.isSafeInteger(r.splitId)&&r.splitId>=0:r.splitId===undefined)
}
function validSourceOutputs(value:unknown):value is readonly SourceOutput[]{
  return Array.isArray(value)&&value.length<=10000&&value.every((item:unknown)=>{
    if(!item||typeof item!=='object'||!validOccurrence(item))return false
    const r=item as Record<string,unknown>
    return (r.bindings===undefined||validBindingReferences(r.bindings))
      &&Array.isArray(r.path)&&r.path.length<=1024&&r.path.every(x=>typeof x==='string')
  })
}
function validSourceUses(value:unknown):value is readonly SourceUse[]{
  return Array.isArray(value)&&value.length<=10000&&value.every((item:unknown)=>{
    if(!item||typeof item!=='object')return false
    const r=item as Record<string,unknown>
    const kinds=r.pathKinds
    return typeof r.role==='string'&&r.role.length<=16384&&validOccurrence(r.target,true)&&(r.input===undefined||validOccurrence(r.input))
      &&(kinds===undefined||!!kinds&&typeof kinds==='object'&&Object.keys(kinds).length===2&&validPathKind((kinds as Record<string,unknown>).input)&&validPathKind((kinds as Record<string,unknown>).result))
  })
}

// The current session registers the admitted request before allowing it to
// travel to the transport. The actual private Worker response alone can
// publish membership for that exact request and original reply object.
const partRequests=new WeakMap<PartPublication,{bundle:string;wasm:Uint8Array;exportName:string;inputJson:string}>()
const demandReceipts=new WeakMap<WorkerReply,{publication:PartPublication;demand:DemandReceipt}>()
function freezeDemandReply(reply:WorkerReply,demand:DemandReceipt){
  // The codec already froze the shared demand graph. Seal the exact remaining
  // actual reply too, without JSON equality (which loses signed zero and own
  // undefined fields). No caller may alter the object after private custody.
  const open:object[]=[reply],seen=new WeakSet<object>([demand])
  while(open.length){
    const value=open.pop()!
    if(seen.has(value))continue
    seen.add(value)
    if(!Array.isArray(value)&&Object.getPrototypeOf(value)!==Object.prototype&&Object.getPrototypeOf(value)!==null)throw Error('Invalid selective reply record')
    for(const key of Reflect.ownKeys(value)){
      if(Array.isArray(value)&&key==='length')continue
      const slot=Object.getOwnPropertyDescriptor(value,key)
      if(typeof key!=='string'||!slot?.enumerable||!('value' in slot))throw Error('Invalid selective reply data')
      if(slot.value&&typeof slot.value==='object'&&!seen.has(slot.value))open.push(slot.value)
    }
    Object.freeze(value)
  }
}
export function consumeDemandReceipt(reply:WorkerReply,publication:PartPublication){
  const pinned=demandReceipts.get(reply)
  demandReceipts.delete(reply)
  if(!pinned||pinned.publication!==publication||reply.status!=='success')return false
  return Object.isFrozen(reply)&&reply.demand===pinned.demand
}
const returnedPartReceipts=new WeakMap<WorkerReply,{publication:PartPublication;receipt:string}>()
const computedBindingReceipts=new WeakMap<WorkerReply,{publication:PartPublication;receipt:string}>()
export function preparePartPublication(bundle:string,wasm:Uint8Array,exportName:string,input:unknown):{publication:PartPublication;input:unknown}|undefined{
  const id=globalThis.crypto?.randomUUID?.()
  if(!id)return
  const inputJson=JSON.stringify(input)
  if(typeof inputJson!=='string'||inputJson.length>MAX_INPUT_CHARS)return
  const publication=Object.freeze({id})
  partRequests.set(publication,{bundle,wasm:snapshotWasm(wasm),exportName,inputJson})
  return {publication,input:JSON.parse(inputJson)}
}
function currentPartRequest(publication:PartPublication|undefined,bundle:string,wasm:Uint8Array,exportName:string,inputJson:string):PartPublication|undefined{
  if(!publication)return
  const current=partRequests.get(publication)
  if(!current)return
  partRequests.delete(publication)
  return current.bundle===bundle&&current.exportName===exportName&&current.inputJson===inputJson&&sameWasm(current.wasm,wasm)?publication:undefined
}
export function readReturnedPartReceipt(reply:WorkerReply,publication:PartPublication,consume=true):unknown{
  const received=returnedPartReceipts.get(reply)
  if(!received||received.publication!==publication)return
  if(consume)returnedPartReceipts.delete(reply)
  try{return JSON.parse(received.receipt)}catch{return undefined}
}

export function readComputedBindingReceipt(reply:WorkerReply,publication:PartPublication):unknown{
  const received=computedBindingReceipts.get(reply)
  if(!received||received.publication!==publication)return
  computedBindingReceipts.delete(reply)
  try{return JSON.parse(received.receipt)}catch{return undefined}
}

const coldRequests=new WeakMap<ColdProbeRequest,{bundle:string;wasm:Uint8Array;entry:string}>()
const coldReplies=new WeakMap<ColdProbeReply,ColdProbeRequest>()
export function prepareColdProbeRequest(prepared:ColdProbePreparation,wasm:Uint8Array):ColdProbeRequest{
  const request=Object.freeze({id:prepared.id})
  coldRequests.set(request,{bundle:prepared.bundle,wasm:snapshotWasm(wasm),entry:prepared.plan.identity.entry.exportName})
  return request
}
export function consumeColdProbeReply(reply:ColdProbeReply,request:ColdProbeRequest){
  const actual=coldReplies.get(reply);coldReplies.delete(reply)
  return actual===request&&reply.status==='cold-probe'&&Object.isFrozen(reply)
}

export class BrowserWorkerTransport implements ExecutionTransport {
  private frame: HTMLIFrameElement | undefined
  private port: MessagePort | undefined
  private pendingPort: MessagePort | undefined
  private settle: ((reply: WorkerReply) => void) | undefined
  private detachedCancel:(()=>void)|undefined
  private started = false
  private persistent = false
  private transientCanvas=false
  private freshSelectiveMotion=false
  private pendingPublication:PartPublication|undefined
  private pendingSentAt:number|undefined
  private initialized: {bundle:string;exportName:string;wasm:Uint8Array}|undefined
  private requests = 0
  private responses = 0
  private pendingId: number | undefined

  get traffic(): Readonly<{ requests: number; responses: number }> {
    return { requests: this.requests, responses: this.responses }
  }

  constructor(private readonly owner: Document, private readonly parentNonce?:string) {}

  runColdProbe(request:ColdProbeRequest):Promise<ColdProbeReply>{
    const expected=coldRequests.get(request);coldRequests.delete(request)
    return this.runDetached(request.id,expected,'cold probe',raw=>{
      if(raw.status!=='cold-probe'||Object.keys(raw).length!==3||typeof raw.coldProbeWire!=='string'||raw.coldProbeWire.length>MAX_RESULT_CHARS)return
      const reply=Object.freeze({status:'cold-probe' as const,requestId:request.id,coldProbeWire:raw.coldProbeWire})
      coldReplies.set(reply,request);return reply
    })
  }

  [SAVED_LAYER_RESEARCH_TERMINAL](request:SavedLayerResearchRequest):Promise<SavedLayerResearchReply>{
    return this.runDetached(request.id,takeSavedLayerResearchRequest(request),'saved Layer research',raw=>captureSavedLayerResearchReply(raw,request,MAX_RESULT_CHARS))
  }

  // Common one-shot opaque-frame lifecycle. The caller chooses the terminal
  // decoder before dispatch; no received status grants a different lane.
  private runDetached<T>(id:string,expected:DetachedRequest|undefined,label:string,accept:(raw:Record<string,unknown>)=>T|undefined):Promise<T|TerminalError>{
    const error=(diagnostic:string):TerminalError=>({status:'error',diagnostic})
    if(this.started||!expected||!id||!expected.bundle||expected.bundle.length>MAX_BUNDLE_CHARS)return Promise.resolve(error('Invalid '+label+' transport request'))
    this.started=true
    return new Promise(resolve=>{
      const finish=(reply:T|TerminalError)=>{
        if(!this.detachedCancel)return
        this.detachedCancel=undefined
        this.finish(error(label==='cold probe'?'Cold probe terminal retired':label+' terminal retired'))
        resolve(reply)
      }
      this.detachedCancel=()=>finish(error(label==='cold probe'?'Cold probe cancelled':label+' cancelled'))
      const frame=this.owner.createElement('iframe');this.frame=frame;frame.hidden=true
      frame.setAttribute('sandbox','allow-scripts');frame.referrerPolicy='no-referrer'
      const channel=new MessageChannel();this.port=channel.port1;this.pendingPort=channel.port2
      channel.port1.onmessage=event=>{
        this.responses++
        if(!this.detachedCancel)return
        const raw=event.data
        if(!raw||typeof raw!=='object'||raw.requestId!==id)return
        let reply:T|undefined
        try{reply=accept(raw)}catch{/* invalid detached response */}
        finish(reply??error('Invalid isolated '+label+' response'))
      }
      frame.onload=()=>{
        if(this.frame!==frame)return;frame.onload=null
        try{
          if(!frame.contentWindow)throw Error('Sandbox frame did not initialize')
          this.requests++
          frame.contentWindow.postMessage({bundle:expected.bundle,wasm:expected.wasm,exportName:expected.entry,publication:id,requestId:id,persistent:false},'*',[channel.port2])
          this.pendingPort=undefined
        }catch(cause){finish(error(String(cause instanceof Error?cause.message:cause)))}
      }
      try{frame.srcdoc=frameDocument(this.parentNonce);if(!this.owner.body)throw Error(label==='cold probe'?'Cold probe host has no body':label+' host has no body');this.owner.body.appendChild(frame)}catch(cause){finish(error(String(cause instanceof Error?cause.message:cause)))}
    })
  }

  run(bundle: string, wasm: Uint8Array, exportName: string, input: unknown, persistent=false,transientCanvas=false,publication?:PartPublication,freshSelectiveMotion?:true): Promise<WorkerReply> {
    if(freshSelectiveMotion&&(!persistent||transientCanvas||!publication))return Promise.resolve({status:'error',diagnostic:'Invalid selective motion transport mode'})
    if(transientCanvas&&!persistent)return Promise.resolve({status:'error',diagnostic:'Transient Canvas requires reuse'})
    if (!bundle || bundle.length > MAX_BUNDLE_CHARS) return Promise.resolve({ status: 'error', diagnostic: 'Worker bundle exceeds development limit' })
    let artifact:Uint8Array
    try{artifact=snapshotWasm(wasm)}
    catch(error){return Promise.resolve({status:'error',diagnostic:String(error instanceof Error?error.message:error)})}
    let inputJson: string | undefined
    try { inputJson = JSON.stringify(input) } catch { /* rejected below */ }
    if (typeof inputJson !== 'string' || inputJson.length > MAX_INPUT_CHARS) {
      return Promise.resolve({ status: 'error', diagnostic: 'Input is not bounded JSON data' })
    }
    // JSON drops the sign of zero. Preserve it for exact numeric drag operands
    // across both the cold and retained structured-clone messages.
    const payload=JSON.parse(inputJson)
    if(transientCanvas&&input&&typeof input==='object'&&'station' in input&&payload?.station===0&&Object.is(input.station,-0))payload.station=-0
    if(transientCanvas&&input&&typeof input==='object'&&'angle' in input&&payload){
      if(payload.angle===0&&Object.is(input.angle,-0))payload.angle=-0
      if('length' in input&&payload.length===0&&Object.is(input.length,-0))payload.length=-0
    }
    if(transientCanvas&&input&&typeof input==='object'&&'distance' in input&&payload?.distance===0&&Object.is(input.distance,-0))payload.distance=-0
    publication=currentPartRequest(publication,bundle,artifact,exportName,inputJson)
    if(freshSelectiveMotion&&!publication)return Promise.resolve({status:'error',diagnostic:'Missing fresh selective publication'})
    if (this.started) {
      const initial=this.initialized
      if (!persistent || !this.persistent || this.transientCanvas!==transientCanvas || this.freshSelectiveMotion!==!!freshSelectiveMotion || !this.frame || !this.port || this.settle || !initial
        || initial.bundle!==bundle || initial.exportName!==exportName
        || !sameWasm(initial.wasm,artifact)) {
        return Promise.resolve({ status: 'error', diagnostic: 'Isolation session is not reusable for this request' })
      }
      return new Promise(resolve=>{
        this.settle=resolve
        try {
          this.pendingId=++this.requests
          this.pendingPublication=publication
          this.pendingSentAt=this.freshSelectiveMotion?Date.now():undefined
          this.port!.postMessage({input:payload,maxResultChars:MAX_RESULT_CHARS,requestId:this.pendingId,...(this.freshSelectiveMotion?{publication:publication!.id}:{})})
        } catch(error) {
          this.finish({status:'error',diagnostic:String(error instanceof Error?error.message:error)})
        }
      })
    }
    this.started=true
    this.persistent=persistent
    this.transientCanvas=transientCanvas
    this.freshSelectiveMotion=!!freshSelectiveMotion
    if(persistent)this.initialized={bundle,exportName,wasm:artifact}
    return new Promise<WorkerReply>(resolve => {
      this.settle = resolve
      const frame = this.owner.createElement('iframe')
      this.frame = frame
      frame.hidden = true
      frame.setAttribute('sandbox', 'allow-scripts')
      frame.referrerPolicy = 'no-referrer'
      const channel = new MessageChannel()
      this.port = channel.port1
      this.pendingPort = channel.port2
      channel.port1.onmessage = event => {
        this.responses++
        const receivedAt=this.freshSelectiveMotion?Date.now():0
        const message: unknown = event.data
        if (message && typeof message === 'object' && 'status' in message && 'requestId' in message && message.requestId === this.pendingId && this.settle) {
          if (message.status === 'success' && 'json' in message
            && typeof message.json === 'string' && message.json.length <= MAX_RESULT_CHARS) {
            try {
              const receivedPublication=this.pendingPublication
              const value: unknown = JSON.parse(message.json)
              let reply: WorkerReply={status:'success',value}
              if('sourceOutputs' in message&&message.sourceOutputs!==undefined){
                if(!validSourceOutputs(message.sourceOutputs)||this.persistent)throw new Error('Invalid source outputs')
                if('pairPaths' in message&&message.pairPaths!==undefined){
                  if(!Array.isArray(message.pairPaths)||message.pairPaths.length>10000||!message.pairPaths.every(item=>typeof item==='string'))throw new Error('Invalid pair paths')
                  reply={...reply,pairPaths:message.pairPaths}
                }
                reply={...reply,sourceOutputs:message.sourceOutputs}
              }
              if('sourceUses' in message&&message.sourceUses!==undefined){
                if(this.persistent||!validSourceUses(message.sourceUses))throw new Error('Invalid source uses')
                reply={...reply,sourceUses:message.sourceUses}
              }
              if('sourceInspections' in message&&message.sourceInspections!==undefined){
                if(this.persistent)throw new Error('Invalid transient inspection receipt')
                if(validSourceInspections(message.sourceInspections))reply={...reply,sourceInspections:message.sourceInspections}
              }
              if('bindingInspections' in message&&message.bindingInspections!==undefined){
                if(this.persistent)throw new Error('Invalid transient binding inspection receipt')
                if(validBindingInspections(message.bindingInspections))reply={...reply,bindingInspections:message.bindingInspections}
              }
              if('spreadAngleInvocations' in message&&message.spreadAngleInvocations!==undefined){
                if(this.persistent)throw new Error('Invalid transient spread angle census')
                if(validSpreadAngleCensus(message.spreadAngleInvocations))reply={...reply,spreadAngleInvocations:message.spreadAngleInvocations}
              }
              if('offsetInvocations' in message&&message.offsetInvocations!==undefined){
                if(this.persistent)throw new Error('Invalid transient offset invocation census')
                if(validOffsetInvocationCensus(message.offsetInvocations))reply={...reply,offsetInvocations:message.offsetInvocations}
              }
              if('betweenInvocations' in message&&message.betweenInvocations!==undefined){
                if(this.persistent)throw new Error('Invalid transient between invocation census')
                if(validOffsetInvocationCensus(message.betweenInvocations))reply={...reply,betweenInvocations:message.betweenInvocations}
              }
              if('endpointInvocations' in message&&message.endpointInvocations!==undefined){
                if(this.persistent)throw new Error('Invalid transient endpoint invocation census')
                if(validOffsetInvocationCensus(message.endpointInvocations,true))reply={...reply,endpointInvocations:message.endpointInvocations}
              }
              if('polarLineInvocations' in message&&message.polarLineInvocations!==undefined){
                if(this.persistent)throw new Error('Invalid transient polar line invocation census')
                if(validOffsetInvocationCensus(message.polarLineInvocations))reply={...reply,polarLineInvocations:message.polarLineInvocations}
              }
              if('offsetWarnings' in message&&message.offsetWarnings!==undefined){
                if(this.persistent||!validOffsetWarnings(message.offsetWarnings))throw new Error('Invalid offset warnings')
                reply={...reply,offsetWarnings:message.offsetWarnings}
              }
              if('bezierEvidence' in message&&message.bezierEvidence!==undefined){
                const evidence=message.bezierEvidence as import('@nuinuicad/sdk/development').BezierEvidence
                if(!this.transientCanvas||!evidence?.anchor||Object.keys(evidence).length!==3||Object.keys(evidence.anchor).length!==2
                  ||![evidence.anchor.x,evidence.anchor.y,evidence.angle,evidence.length].every(Number.isFinite))throw Error('Invalid bezier evidence')
                reply={...reply,bezierEvidence:evidence}
              }
              if('consumed' in message&&message.consumed!==undefined){
                if(!this.transientCanvas||typeof message.consumed!=='number'||!Number.isFinite(message.consumed))throw Error('Invalid Step evidence')
                reply={...reply,consumed:message.consumed}
              }
              if('stepOperands' in message&&message.stepOperands!==undefined){
                if(!this.transientCanvas||!Array.isArray(message.stepOperands)||![2,4,5,8].includes(message.stepOperands.length)
                  ||!message.stepOperands.every(n=>typeof n==='number'&&Number.isFinite(n)))throw Error('Invalid Step operands')
                reply={...reply,stepOperands:message.stepOperands}
              }
              if('polarEvidence' in message&&message.polarEvidence!==undefined){
                const evidence=message.polarEvidence as import('@nuinuicad/sdk/development').PolarEvidence
                if(!this.transientCanvas||!evidence?.from||Object.keys(evidence).length!==3||Object.keys(evidence.from).length!==2
                  ||![evidence.from.x,evidence.from.y,evidence.angle,evidence.distance].every(Number.isFinite))throw Error('Invalid polar evidence')
                reply={...reply,polarEvidence:evidence}
              }
              if('canvasGeometry' in message&&message.canvasGeometry!==undefined){
                if(this.persistent&&!this.transientCanvas&&!this.freshSelectiveMotion||!validCanvasGeometry(value,message.canvasGeometry))throw new Error('Invalid Canvas geometry')
                reply={...reply,canvasGeometry:message.canvasGeometry}
                if('demand' in message&&message.demand!==undefined)throw Error('Expected compact selective publication')
                if('demandWire' in message&&message.demandWire!==undefined){
                  if(!receivedPublication||this.persistent&&!this.freshSelectiveMotion)throw Error('Invalid selective publication')
                  const demand=decodeDemandReceipt(message.demandWire)
                  reply={...reply,demand}
                  // Diagnostic timestamps are not used as edit or geometry
                  // evidence. They only separate actual isolation transport
                  // latency from work in the experimental motion lane.
                  if(this.freshSelectiveMotion&&this.pendingSentAt!==undefined&&'motionWorkerTiming' in message&&message.motionWorkerTiming&&typeof message.motionWorkerTiming==='object'){
                    const t=message.motionWorkerTiming as {startedAt:number;completedAt:number}
                    if(Number.isFinite(t.startedAt)&&Number.isFinite(t.completedAt)&&t.startedAt>=this.pendingSentAt&&t.completedAt>=t.startedAt&&receivedAt>=t.completedAt)
                      reply={...reply,selectiveMotionTiming:{sentAt:this.pendingSentAt,workerStartedAt:t.startedAt,workerCompletedAt:t.completedAt,receivedAt}}
                  }
                  freezeDemandReply(reply,demand)
                  demandReceipts.set(reply,{publication:receivedPublication,demand})
                }
                if(receivedPublication&&!this.persistent&&'computedBindings' in message){
                  try{
                    const receipt=JSON.stringify(message.computedBindings)
                    if(receipt&&receipt.length<=MAX_RESULT_CHARS)computedBindingReceipts.set(reply,{publication:receivedPublication,receipt})
                  }catch{/* Read-only computed geometry remains optional. */}
                }
                if(receivedPublication&&!this.persistent&&'returnedParts' in message){
                  // The actual private channel owns this receipt; pin its
                  // original identity and bytes before exposing the reply.
                  try{
                    const receipt=JSON.stringify(message.returnedParts)
                    if(receipt&&receipt.length<=2*1024*1024)returnedPartReceipts.set(reply,{publication:receivedPublication,receipt})
                  }catch{/* Membership alone is optional. */}
                }
              }
              if(this.persistent){
                if(this.freshSelectiveMotion){
                  if(!receivedPublication||!reply.demand||reply.demand.id!==receivedPublication.id||!reply.canvasGeometry||
                    ('trace' in message&&message.trace!==undefined)||('reuseFallback' in message&&message.reuseFallback!==undefined)||
                    ('returnedParts' in message&&message.returnedParts!==undefined)||('computedBindings' in message&&message.computedBindings!==undefined))throw Error('Invalid fresh selective motion result')
                }else{
                  if(!('trace' in message)||!validTrace(message.trace)||!('reuseFallback' in message)||typeof message.reuseFallback!=='boolean')throw new Error('Invalid part trace')
                  if(this.transientCanvas&&(reply.canvasGeometry===undefined||message.reuseFallback))throw new Error('Invalid transient Canvas result')
                  reply={...reply,trace:message.trace,reuseFallback:message.reuseFallback}
                }
                const settle=this.settle
                this.settle=undefined
                this.pendingId=undefined
                this.pendingPublication=undefined
                this.pendingSentAt=undefined
                settle?.(reply)
              }else this.finish(reply)
              return
            } catch { /* reject malformed result */ }
          }
          if (message.status === 'error' && 'diagnostic' in message && typeof message.diagnostic === 'string') {
            this.finish({ status: 'error', diagnostic: message.diagnostic.slice(0, 4096) })
            return
          }
        }
        // A late or duplicate response is not evidence for this request.
        if (!message || typeof message!=='object' || !('requestId' in message) || message.requestId!==this.pendingId || !this.settle) return
        this.finish({ status: 'error', diagnostic: 'Invalid isolated Worker response' })
      }
      frame.onload = () => {
        if (this.frame !== frame) return
        frame.onload = null
        try {
          if (!frame.contentWindow) throw new Error('Sandbox frame did not initialize')
          this.pendingId=++this.requests
          this.pendingPublication=publication
          this.pendingSentAt=this.freshSelectiveMotion?Date.now():undefined
          frame.contentWindow.postMessage({ publication:publication?.id, bundle, wasm:artifact, exportName, input: payload,
            maxResultChars: MAX_RESULT_CHARS, persistent, requestId:this.pendingId }, '*', [channel.port2])
          this.pendingPort = undefined
        } catch (error) {
          channel.port2.close()
          this.finish({ status: 'error', diagnostic: String(error instanceof Error ? error.message : error) })
        }
      }
      try {
        frame.srcdoc = frameDocument(this.parentNonce)
        if (!this.owner.body) throw new Error('Execution host does not have a document body')
        this.owner.body.appendChild(frame)
      } catch (error) {
        channel.port2.close()
        this.finish({ status: 'error', diagnostic: String(error instanceof Error ? error.message : error) })
      }
    })
  }

  dispose(): void {
    if(this.detachedCancel){this.detachedCancel();return}
    // Removing the isolated frame tears down its Worker. No execution falls
    // back to a less-restricted host on timeout, cancellation or startup error.
    this.finish({ status: 'error', diagnostic: 'Isolation session disposed' })
  }

  private finish(reply: WorkerReply) {
    const settle = this.settle
    this.settle = undefined
    this.pendingId=undefined
    this.pendingPublication=undefined
    this.pendingSentAt=undefined
    this.initialized = undefined
    this.port?.close()
    this.port = undefined
    this.pendingPort?.close()
    this.pendingPort = undefined
    this.frame?.remove()
    this.frame = undefined
    settle?.(reply)
  }
}
