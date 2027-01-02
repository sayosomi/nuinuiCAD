import type {ColdProbePreparation} from '../src/cold-probe-contract.ts'
import type {ExecutionResult} from '../src/contracts.ts'
import { captureParts } from './capture-parts.ts'
// Trusted test fixture, loaded in the host page, never in the author's Worker.
import { BrowserWorkerTransport,prepareColdProbeRequest } from '../src/browser.ts'
import { PatternSession, claimSelectiveDraftPredecessor, retireSelectiveDraftPredecessor } from '../src/session.ts'
import {createPartRangeResolver} from '../../../src/vscode/typeScriptCanvasBelonging.ts'
import {TypeScriptSelectiveCartesianDrag} from '../../../src/vscode/typeScriptNumericDrag.ts'
import type {CanvasGeometry,NumericDragValues} from '@nuinuicad/sdk/development'
import type { ArgumentEdit } from '../src/source-sites.ts'
import type { SelectiveCartesianValue } from '../src/selective-motion.ts'
import {observedMotionNumber} from '../src/contracts.ts'
import type { ExecutionAuthority, PreparedPattern, PrivateDraftScope } from '../src/contracts.ts'

// CDP serializing each byte as a JS number is very expensive. This is
// exclusively test-harness delivery; the product still receives a new
// owned Uint8Array with the original bytes for every actual invocation.
type FixtureArtifact = readonly number[] | string
function decodeFixtureArtifact(wasm:FixtureArtifact):Uint8Array<ArrayBuffer> {
  return typeof wasm==='string'?Uint8Array.from(atob(wasm),char=>char.charCodeAt(0)):Uint8Array.from(wasm)
}
let authority: ExecutionAuthority
let session: PatternSession
let transports: BrowserWorkerTransport[] = []
const coldHolds=new Map<number,{ready:boolean;release?:()=>void}>()
const coldSessions=new Map<number,{session:PatternSession;expected:ExecutionResult;traffic:BrowserWorkerTransport[]}>()
function reset(next: ExecutionAuthority, timeoutMs: number) {
  session?.stop()
  for(const row of coldSessions.values())row.session.stop();coldSessions.clear();for(const hold of coldHolds.values())hold.release?.();coldHolds.clear()
  authority = next
  transports = []
  session = new PatternSession(() => authority, () => {
    const transport = new BrowserWorkerTransport(document)
    transports.push(transport)
    return transport
  }, timeoutMs)
}
const host = {
  coldSetup:async(slot:number,pattern:PreparedPattern,wasm:FixtureArtifact,forged=false)=>{
    coldSessions.get(slot)?.session.stop()
    const traffic:BrowserWorkerTransport[]=[]
    const current=new PatternSession(()=>authority,()=>{
      const transport=new class extends BrowserWorkerTransport{
        override async runColdProbe(request:import('../src/cold-probe-contract.ts').ColdProbeRequest){
          const actual=await super.runColdProbe(request)
          const hold=coldHolds.get(slot)
          if(hold&&!hold.ready){hold.ready=true;await new Promise<void>(resolve=>{hold.release=resolve})}
          return forged?structuredClone(actual):actual // forged clone loses custody
        }
      }(document)
      traffic.push(transport);return transport
    },5000)
    const expected=await current.run(pattern,decodeFixtureArtifact(wasm),{})
    coldSessions.set(slot,{session:current,expected,traffic});return expected
  },
  coldOracle:async(pattern:PreparedPattern,wasm:FixtureArtifact,oracleAuthority:ExecutionAuthority)=>{
    const independent=new PatternSession(()=>oracleAuthority,()=>new BrowserWorkerTransport(document),5000)
    try{return await independent.run(pattern,decodeFixtureArtifact(wasm),{})}finally{independent.stop()}
  },
  coldHold:(slot:number)=>{coldHolds.set(slot,{ready:false})},
  coldHeld:(slot:number)=>coldHolds.get(slot)?.ready===true,
  coldRelease:(slot:number)=>{const hold=coldHolds.get(slot);coldHolds.delete(slot);hold?.release?.()},
  coldWrongKind:async(prepared:ColdProbePreparation,ordinary:PreparedPattern,wasm:FixtureArtifact)=>{
    const transport=new BrowserWorkerTransport(document)
    try{return await transport.runColdProbe(prepareColdProbeRequest({...prepared,bundle:ordinary.bundle},decodeFixtureArtifact(wasm)))}finally{transport.dispose()}
  },
  coldIssue:(slot:number,file:string,offset:number)=>{
    const row=coldSessions.get(slot)!;return row.session.issueColdComputedProbe(row.expected,file,offset)
  },
  coldRun:async(slot:number,prepared:ColdProbePreparation,wasm:FixtureArtifact,file:string,offset:number)=>{
    const row=coldSessions.get(slot)!,before=row.session.selectiveReadContext(row.expected)
    const result=await row.session.runColdComputedProbe(row.expected,prepared,decodeFixtureArtifact(wasm),file,offset)
    return {result,current:row.session.result===row.expected,overlay:row.session.coldComputedProbe(row.expected),readUnchanged:JSON.stringify(before)===JSON.stringify(row.session.selectiveReadContext(row.expected)),ordinaryReveals:row.session.computedReveals(row.expected),traffic:row.traffic.map(t=>t.traffic)}
  },
  coldCancel:(slot:number)=>coldSessions.get(slot)!.session.cancelColdComputedProbe(),
  coldRetire:(slot:number,intent:import('../src/cold-probe-contract.ts').ColdProbeIntent)=>coldSessions.get(slot)!.session.retireColdComputedProbe(intent),
  coldClose:(slot:number)=>coldSessions.get(slot)!.session.stop(),
  coldState:(slot:number)=>{
    const row=coldSessions.get(slot)!;return {current:row.session.result===row.expected,overlay:row.session.coldComputedProbe(row.expected),traffic:row.traffic.map(t=>t.traffic)}
  },
  coldChangeAuthority:(next:ExecutionAuthority)=>{authority=next},
  selectivePolarTarget:async(pattern:PreparedPattern,wasm:FixtureArtifact,path:readonly string[])=>{
    const actual=await session.run(pattern,decodeFixtureArtifact(wasm),{})
    const evidence=session.selectivePolarEvidence(actual,path)
    const roster=session.selectivePolarRoster(actual)
    const wrongPath=session.selectivePolarEvidence(actual,['not-present'])
    const clone=session.selectivePolarEvidence(structuredClone(actual),path)
    const signedZero=evidence&&Object.is(evidence.original.angle,-0)
    authority={...authority,trusted:false}
    const revoked=session.selectivePolarEvidence(actual,path)
    return {actual,evidence,roster,wrongPath,clone,signedZero,revoked}
  },
  selectiveBetweenTarget:async(pattern:PreparedPattern,wasm:FixtureArtifact,path:readonly string[])=>{
    const actual=await session.run(pattern,decodeFixtureArtifact(wasm),{})
    const evidence=session.selectiveBetweenEvidence(actual,path),roster=session.selectiveBetweenRoster(actual)
    const clone=session.selectiveBetweenEvidence(structuredClone(actual),path),signedZero=evidence&&Object.is(evidence.original.station,-0)
    authority={...authority,trusted:false}
    const revoked=session.selectiveBetweenEvidence(actual,path)
    return {actual,evidence,roster,clone,signedZero,revoked}
  },
  selectivePolarFrames:async(before:PreparedPattern,motion:PreparedPattern,after:PreparedPattern,ordinary:readonly PreparedPattern[],wasm:FixtureArtifact,edits:readonly ArgumentEdit[],vectors:readonly (readonly (number|'-0')[])[])=>{
    const make=(pattern:PreparedPattern)=>new PatternSession(()=>({...pattern.selective?.identity??pattern,trusted:true}),()=>new BrowserWorkerTransport(document),5000)
    const base=make(before),transient=make(motion),candidate=make(after),oracle=ordinary.map(make),artifact=decodeFixtureArtifact(wasm)
    try{
      const initial=await base.run(before,artifact,{})
      const verify=(frame:import('../src/contracts.ts').ExecutionResult,next:import('../src/contracts.ts').ExecutionResult,changes:readonly ArgumentEdit[])=>{
        const plan=motion.selective?.motion
        if(plan?.wrapped){const selected=base.selectiveReadContext(initial)?.outputs.find(o=>JSON.stringify(o.path)===JSON.stringify(plan.path));return !!selected&&base.verifySelectiveWrappedEdit(initial,transient,frame,candidate,next,changes,selected,plan.operands.map((o,i)=>({role:o.role,original:observedMotionNumber(o.original),value:observedMotionNumber(vectors.at(-1)![i]!)})))}
        return plan?.between?base.verifySelectiveBetweenEdit(initial,transient,frame,candidate,next,changes):base.verifySelectivePolarEdit(initial,transient,frame,candidate,next,changes)
      }
      const absent=await transient.run(motion,artifact,{values:vectors[0]})
      const wrongArtifact=artifact.slice();wrongArtifact[wrongArtifact.length-1]=wrongArtifact[wrongArtifact.length-1]!^1
      const alteredArtifact=await transient.run(motion,wrongArtifact,{values:vectors[0]},{motionPredecessor:{session:base,result:initial}})
      const frames=[]
      for(let i=0;i<vectors.length;i++){
        const result=await transient.run(motion,artifact,{values:vectors[i]},{motionPredecessor:{session:base,result:initial}})
        const independent=await oracle[i]!.run(ordinary[i]!,artifact,{})
        frames.push({result,independent,read:transient.selectiveReadContext(result),target:motion.selective?.motion?.between?transient.selectiveBetweenEvidence(result,motion.selective!.motion!.path):transient.selectivePolarEvidence(result,motion.selective!.motion!.path)})
      }
      const final=await candidate.run(after,artifact,{})
      const last=frames.at(-1)!.result
      const verified=verify(last,final,edits)
      const plan=motion.selective?.motion,selected=plan&&base.selectiveReadContext(initial)?.outputs.find(o=>JSON.stringify(o.path)===JSON.stringify(plan.path))
      const genericWrapperAccepted=!!(plan?.wrapped&&selected&&base.verifySelectiveCartesianEdit(initial,candidate,final,edits,selected,plan.operands.map((o,i)=>({role:o.role,original:observedMotionNumber(o.original),value:observedMotionNumber(vectors.at(-1)![i]!)}))))
      const wrongValue=verify(last,final,edits.map((edit,i)=>i?edit:{...edit,newText:'999'}))
      const missing=verify(last,final,edits.slice(1))
      const earlier=verify(frames[0]!.result,final,edits)
      base.stop()
      const retired=verify(last,final,edits)
      const stale=await transient.run(motion,artifact,{values:vectors[0]},{motionPredecessor:{session:base,result:initial}})
      return {initial,absent,alteredArtifact,frames,final,verified,genericWrapperAccepted,wrongValue,missing,earlier,retired,stale}
    }finally{base.stop();transient.stop();candidate.stop();oracle.forEach(s=>s.stop())}
  },
  fixtureArtifactProof: async (encoded:string)=>{
    const first=decodeFixtureArtifact(encoded),second=decodeFixtureArtifact(encoded)
    const digest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',second))].map(byte=>byte.toString(16).padStart(2,'0')).join('')
    const magic=second[0]
    first[0]=magic===255?0:255
    return {byteLength:second.byteLength,digest,independent:first[0]!==second[0]&&second[0]===magic}
  },
  parts: async (pattern:PreparedPattern,wasm:FixtureArtifact,matching=true)=>{
    const actual=new BrowserWorkerTransport(document)
    return captureParts(pattern,decodeFixtureArtifact(wasm),matching?actual:{
      run(...args){args[0]+='\n// Different compiled artifact';return actual.run(...args)},
      dispose:()=>actual.dispose()
    })
  },
  reset,
  authority: (next: ExecutionAuthority) => { authority = next }, // delayed notification control
  notifyAuthority: (next: ExecutionAuthority) => { authority = next; session.authorityChanged() },
  run: (pattern: PreparedPattern, wasm: FixtureArtifact, input: unknown, freshSource=false) => session.run(pattern, decodeFixtureArtifact(wasm), input,{freshSource}),
  retireForPresentationRevision:()=>session.retireForPresentationRevision(),
  retireWithAuthority:(next:ExecutionAuthority)=>{authority=next;session.retireForPresentationRevision()},
  fresh: async (pattern: PreparedPattern, wasm: FixtureArtifact, input: unknown) => {
    const independent=new PatternSession(()=>authority,()=>new BrowserWorkerTransport(document),5000)
    try{return await independent.run(pattern,decodeFixtureArtifact(wasm),input)}
    finally{independent.stop()}
  },
  runMutatingArtifact: (pattern: PreparedPattern, wasm: number[], input:unknown, lastByte:number) => {
    const caller=Uint8Array.from(wasm)
    const pending=session.run(pattern,caller,input)
    caller[caller.length-1]=lastByte
    return pending
  },
  directArtifactMutation: async (pattern:PreparedPattern,wasm:number[],input:unknown)=>{
    const isolated=new BrowserWorkerTransport(document)
    try{
      const bytes=Uint8Array.from(wasm), caller=bytes.slice()
      const pending=isolated.run(pattern.bundle,caller,pattern.entry.exportName,input,true)
      caller[0]=255 // invalid magic, but the already admitted bytes are valid
      const first=await pending
      const second=await isolated.run(pattern.bundle,bytes,pattern.entry.exportName,input,true)
      return {first,second,traffic:isolated.traffic}
    }finally{isolated.dispose()}
  },
  // This is a trusted test harness, not a second authored execution entry.
  // The supplied bundle imports the real SDK development initialization to
  // observe private native lifetime without exposing handles to pattern code.
  nativeReferenceProbe: async (bundle:string,wasm:FixtureArtifact,inputs:unknown[])=>{
    const transport=new BrowserWorkerTransport(document)
    try{
      const values=[]
      for(const input of inputs)values.push(await transport.run(bundle,decodeFixtureArtifact(wasm),'probe',input,true))
      return {values,traffic:transport.traffic}
    }finally{transport.dispose()}
  },
  selectiveCustodyProbe: async(pattern:PreparedPattern,wasm:FixtureArtifact,clone:boolean)=>{
    const actual=new BrowserWorkerTransport(document)
    let blocked=0,frozen=false
    const independent=new PatternSession(()=>authority,()=>({
      async run(...args:Parameters<BrowserWorkerTransport['run']>){
        const reply=await actual.run(...args)
        if(reply.status!=='success'||!reply.demand)throw Error('Expected actual private reply')
        const point=reply.canvasGeometry?.find(row=>row.kind==='point')
        if(point?.kind!=='point')throw Error('Expected actual point')
        if(!Object.is(point.point.y,0))throw Error('Expected positive zero witness')
        frozen=Object.isFrozen(reply)&&Object.isFrozen(point.point)&&Object.isFrozen(reply.value)
        for(const mutate of [()=>Object.defineProperty(point.point,'y',{value:-0}),()=>Object.defineProperty(reply,'hidden',{value:1}),()=>Object.defineProperty(reply,'canvasGeometry',{value:undefined})]){
          try{mutate()}catch{blocked++}
        }
        return clone?{...reply}:reply
      },dispose:()=>actual.dispose()
    }),10000)
    try{return {result:await independent.run(pattern,decodeFixtureArtifact(wasm),{}),blocked,frozen}}
    finally{independent.stop()}
  },
  selectiveDraftProbe:async(before:PreparedPattern,after:PreparedPattern,wasm:FixtureArtifact,scope:PrivateDraftScope,edit:ArgumentEdit,write:ArgumentEdit,mode:'valid'|'wrongSelection'|'wrongScope'|'wrongWrite'|'forged'|'revoked'|'wrongCandidate')=>{
    const make=(pattern:PreparedPattern)=>new PatternSession(()=>({...pattern.selective!.identity,trusted:true}),()=>new BrowserWorkerTransport(document),5000)
    const a=make(before),b=make(after),artifact=decodeFixtureArtifact(wasm)
    try{
      const first=await a.run(before,artifact,{})
      const selected=a.selectiveReadContext(first)?.outputs.find(o=>o.path.join('.')===(mode==='wrongSelection'?'doubleOrigin':'origin'))
      if(first.status!=='success'||!selected)throw Error(JSON.stringify(first))
      const token=a.retainSelectiveDraftPredecessor(first,scope)
      if(!token)throw Error('Expected actual predecessor token')
      const duplicate=a.retainSelectiveDraftPredecessor(first,scope)
      a.stop()
      const retired=a.selectiveReadContext(first)===undefined
      const next=await b.run(after,artifact,{})
      if(next.status!=='success')throw Error(JSON.stringify(next))
      const fake={kind:'selectiveDraftPredecessor'} as const
      const scopeForAttempt=mode==='wrongScope'?{...scope,version:scope.version+1}:scope
      const attemptedToken=mode==='forged'?fake:token
      const candidate={...after.selective!.identity,trusted:true}
      const claim=claimSelectiveDraftPredecessor(attemptedToken,scopeForAttempt,17,mode==='wrongCandidate'?{...candidate,sourceFingerprint:candidate.sourceFingerprint+'unrelated'}:candidate)
      const duplicateClaim=claimSelectiveDraftPredecessor(attemptedToken,scopeForAttempt,18,candidate)
      if(mode==='revoked')retireSelectiveDraftPredecessor(token)
      const attempt=claim&&b.verifySelectiveDraftPick(attemptedToken,scopeForAttempt,17,next,edit,
        mode==='wrongWrite'?{...write,newText:'tip'}:write,selected)
      const reclaim=claimSelectiveDraftPredecessor(token,scope,19,candidate)
      const replay=reclaim&&b.verifySelectiveDraftPick(token,scope,19,next,edit,write,selected)
      return {attempt,replay,duplicateClaim,duplicate:!!duplicate,retired,counts:[first.demand?.counts.constructions,next.demand?.counts.constructions]}
    }finally{a.stop();b.stop()}
  },
  styledCartesianFrames:async(before:PreparedPattern,motion:PreparedPattern,wasm:FixtureArtifact,vectors:readonly unknown[],altered?:PreparedPattern)=>{
    const current={...before.selective!.identity,trusted:true}
    const make=()=>new PatternSession(()=>current,()=>new BrowserWorkerTransport(document),5000)
    const base=make(),transient=make(),artifact=decodeFixtureArtifact(wasm)
    try{
      const initial=await base.run(before,artifact,{})
      const style=base.selectivePresentation(initial),layers=base.selectiveLayerPresentation(initial),owners=base.selectiveLayerOwners(initial)
      const absent=await transient.run(motion,artifact,{values:[0,4]})
      const frames=[]
      for(const values of vectors){
        const result=await transient.run(motion,artifact,{values},{motionPredecessor:{session:base,result:initial}})
        frames.push({result,nav:transient.selectiveReadContext(result),style:transient.selectivePresentation(result),layers:transient.selectiveLayerPresentation(result),owners:transient.selectiveLayerOwners(result)})
      }
      const wrongPresentation=altered?await transient.run(altered,artifact,{values:[0,4]},{motionPredecessor:{session:base,result:initial}}):undefined
      const forged=await transient.run(motion,artifact,{values:[0,4]},{motionPredecessor:{session:base,result:structuredClone(initial)}})
      const pending=transient.run(motion,artifact,{values:[0,4]},{motionPredecessor:{session:base,result:initial}})
      base.stop()
      const staleDuring=await pending
      const stale=await transient.run(motion,artifact,{values:[0,4]},{motionPredecessor:{session:base,result:initial}})
      return {initial,style,layers,owners,absent,frames,wrongPresentation,forged,stale,staleDuring}
    }finally{base.stop();transient.stop()}
  },
  styledPaintOnlyMotion:async(before:PreparedPattern,painted:PreparedPattern,motion:PreparedPattern,wasm:FixtureArtifact)=>{
    let current={...before.selective!.identity,trusted:true}
    const make=()=>new PatternSession(()=>current,()=>new BrowserWorkerTransport(document),5000)
    const base=make(),transient=make(),artifact=decodeFixtureArtifact(wasm)
    try{
      const initial=await base.run(before,artifact,{})
      current={...painted.selective!.identity,trusted:true};base.authorityChanged()
      const paint=await base.run(painted,artifact,{})
      const rejected=await transient.run(motion,artifact,{values:[0,4]},{motionPredecessor:{session:base,result:paint}})
      return {initial,paint,rejected,read:base.selectiveReadContext(paint)}
    }finally{base.stop();transient.stop()}
  },
  selectiveCartesianTransition:async(before:PreparedPattern,after:PreparedPattern,motion:PreparedPattern,wasm:FixtureArtifact,edits:readonly ArgumentEdit[],operands:readonly SelectiveCartesianValue[])=>{
    const make=(pattern:PreparedPattern)=>new PatternSession(()=>({...pattern.selective!.identity,trusted:true}),()=>new BrowserWorkerTransport(document),5000)
    const a=make(before),b=make(after),transient=make(motion),artifact=decodeFixtureArtifact(wasm)
    try{
      const first=await a.run(before,artifact,{}),last=await b.run(after,artifact,{})
      const live=await transient.run(motion,artifact,{values:operands.map(o=>Object.is(o.value,-0)?'-0':o.value)},{...(motion.selective?.motion?.presentation?{motionPredecessor:{session:a,result:first}}:{})})
      const selected=a.selectiveReadContext(first)?.outputs.find(o=>JSON.stringify(o.path)===JSON.stringify(motion.selective!.motion!.path))
      if(!selected||first.status!=='success'||last.status!=='success'||live.status!=='success')throw Error(JSON.stringify({first,last,live}))
      const verified=a.verifySelectiveCartesianEdit(first,b,last,edits,selected,operands)
      const wrongValue=a.verifySelectiveCartesianEdit(first,b,last,edits,selected,operands.map((o,i)=>i?o:{...o,value:o.value+1}))
      const missingEdits=a.verifySelectiveCartesianEdit(first,b,last,edits.slice(1),selected,operands)
      const wrongRoles=a.verifySelectiveCartesianEdit(first,b,last,edits,selected,operands.slice().reverse())
      const transientRejected=!a.verifySelectiveCartesianEdit(first,transient,live,edits,selected,operands)
      return {verified,wrongValue,missingEdits,wrongRoles,transientRejected,first:first.canvasGeometry,last:last.canvasGeometry,live:live.canvasGeometry,counts:live.demand?.counts.constructions}
    }finally{a.stop();b.stop();transient.stop()}
  },
  selectiveFinalAdoption:async(pattern:PreparedPattern,motion:PreparedPattern,wasm:FixtureArtifact,next:ExecutionAuthority)=>{
    reset(next,5000)
    let candidateAuthority=next
    const make=()=>new PatternSession(()=>candidateAuthority,()=>new BrowserWorkerTransport(document),5000)
    const candidate=make(),transient=new PatternSession(()=>({...motion.selective!.identity,trusted:true}),()=>new BrowserWorkerTransport(document),5000)
    try{
      const artifact=decodeFixtureArtifact(wasm)
      const result=await candidate.run(pattern,artifact,{})
      const wrong=await transient.run(motion,artifact,{values:[7]})
      const rejectsTransient=!session.adoptSelectivePreview(transient,wrong)
      const rejectsClone=!session.adoptSelectivePreview(candidate,structuredClone(result))
      const rejectsSelf=!candidate.adoptSelectivePreview(candidate,result)
      authority={...next,trusted:false}
      const rejectsUntrusted=!session.adoptSelectivePreview(candidate,result)
      authority={...next,revision:'different'}
      const rejectsWrongRevision=!session.adoptSelectivePreview(candidate,result)
      authority=next
      const accepted=session.adoptSelectivePreview(candidate,result)
      const evidence=session.selectiveReadContext(result)
      const consumed=candidate.result===undefined&&!session.adoptSelectivePreview(candidate,result)
      authority={...next,trusted:false}
      const revoked=session.result===undefined&&!session.selectiveReadContext(result)
      const replacement=await candidate.run(pattern,artifact,{})
      candidateAuthority={...next,trusted:false}
      authority=next
      const rejectsRevokedCandidate=!session.adoptSelectivePreview(candidate,replacement)
      return {status:result.status,rejectsTransient,rejectsClone,rejectsSelf,rejectsUntrusted,rejectsWrongRevision,accepted,hasRead:!!evidence,consumed,revoked,rejectsRevokedCandidate}
    }finally{candidate.stop();transient.stop();session.stop()}
  },
  selectiveMotionSamples:async(pattern:PreparedPattern,baseline:PreparedPattern,wasm:FixtureArtifact,values:readonly number[],next:ExecutionAuthority)=>{
    reset(next,5000)
    // Decode CDP's test-only artifact once, as the real gesture controller
    // retains its own Uint8Array throughout a gesture.
    const artifact=decodeFixtureArtifact(wasm)
    const separate=()=>new PatternSession(()=>authority,()=>new BrowserWorkerTransport(document),5000)
    const independent=separate()
    let base
    try{base=await independent.run(baseline,artifact,{})}finally{independent.stop()}
    const retained=[],fresh=[]
    for(const value of values){
      const start=performance.now(),result=await session.run(pattern,artifact,{values:[value]})
      retained.push({ms:performance.now()-start,result})
      const worker=separate(),other=performance.now()
      try{const result=await worker.run(pattern,artifact,{values:[value]});fresh.push({ms:performance.now()-other,result})}
      finally{worker.stop()}
    }
    return {base,retained,fresh,stats:host.stats()}
  },
  // Actual private Worker through the product controller, but a withheld
  // second admission creates a deterministic supersession/cancel witness.
  selectiveMotionBurst:async(pattern:PreparedPattern,wasm:FixtureArtifact,geometry:readonly CanvasGeometry[],original:NumericDragValues,cancel:boolean)=>{
    const local:BrowserWorkerTransport[]=[]
    const privateSession=new PatternSession(()=>authority,()=>{const worker=new BrowserWorkerTransport(document);local.push(worker);return worker},5000)
    let runs=0,started!:()=>void,unhold!:()=>void,finished!:()=>void,done!:(value:unknown)=>void
    const secondStarted=new Promise<void>(r=>started=r),held=new Promise<void>(r=>unhold=r),secondFinished=new Promise<void>(r=>finished=r)
    const completion=new Promise<unknown>(r=>done=r)
    const frames:unknown[]=[]
    const runner=new TypeScriptSelectiveCartesianDrag({
      async run(...args){
        const invocation=++runs
        if(invocation===2)started()
        const result=await privateSession.run(...args)
        if(invocation===2){await held;finished()}
        return result
      },
      stop:()=>privateSession.stop()
    },pattern,decodeFixtureArtifact(wasm),geometry,original,{
      frame:frame=>frames.push({values:frame.values,geometry:frame.geometry,selectiveNativeCalls:frame.selectiveNativeCalls}),
      complete:frame=>done({values:frame.values,geometry:frame.geometry,selectiveNativeCalls:frame.selectiveNativeCalls}),
      failed:diagnostic=>done({diagnostic})
    })
    const role=pattern.selective?.motion?.operands[0]?.role==='x'||pattern.selective?.motion?.operands[0]?.role==='dx'?'dx':'dy'
    const at=(delta:number)=>({...original,[role]:original[role]+delta})
    runner.start();runner.update(at(1))
    await Promise.race([secondStarted,completion.then(value=>{throw Error('Motion did not start: '+JSON.stringify(value))})])
    runner.update(at(2));runner.update(at(3))
    if(cancel){runner.cancel();unhold();await secondFinished;await Promise.resolve()
      return {frames,runs,traffic:local.map(t=>t.traffic),active:document.querySelectorAll('iframe').length}}
    runner.release();unhold()
    const final=await completion
    return {frames,final,runs,traffic:local.map(t=>t.traffic),active:document.querySelectorAll('iframe').length}
  },
  occurrence: (path:readonly string[],evaluation?:number) => session.sourceOccurrence(path,evaluation),
  selectiveNavigation: (query:Parameters<PatternSession['selectiveSourceNavigation']>[1])=>session.result&&session.selectiveSourceNavigation(session.result,query),
  selectivePresentation:()=>session.result&&session.selectivePresentation(session.result),
  selectiveLayerPresentation:()=>session.result&&session.selectiveLayerPresentation(session.result),
  selectiveLayerOwners:()=>session.result&&session.selectiveLayerOwners(session.result),
  selectiveRangeChoices:(path:readonly string[], hidden:readonly (readonly string[])[]=[])=>{
    const current=session.result
    if(current?.status!=='success'||!current.canvasGeometry)return
    const membership=session.selectiveRangeMembership(current),read=session.selectiveReadContext(current)
    if(!membership||!read)return
    const excluded=new Set(hidden.map(p=>JSON.stringify(p)))
    const visible=new Set(current.canvasGeometry.filter(g=>!excluded.has(JSON.stringify(g.path))).map(g=>JSON.stringify(g.path)))
    const ranges=createPartRangeResolver(membership,current.canvasGeometry)
    const choices=ranges.resolve({paths:[path]},visible)??[]
    const group=choices.find(choice=>choice.range.group!==undefined)
    return {choices:choices.map(choice=>({path:choice.path,paths:choice.paths})),selection:group&&{paths:group.paths}}
  },
  selectivePartRangeSequence:(path:readonly string[])=>{
    const current=session.result
    if(current?.status!=='success'||!current.canvasGeometry)return
    const membership=session.selectiveRangeMembership(current)
    if(!membership||!session.hasCurrentSelectiveRead(current))return
    const visible=new Set(current.canvasGeometry.map(g=>JSON.stringify(g.path)))
    const ranges=createPartRangeResolver(membership,current.canvasGeometry)
    const first=ranges.resolve({paths:[path]},visible)
    if(first?.length!==1)return
    const initial=first[0]!
    const next=ranges.resolve({paths:initial.paths,range:initial.range},visible)
    return {first:{path:initial.path,paths:initial.paths},next:next?.map(row=>({path:row.path,paths:row.paths}))}
  },
  selectiveCreationWitness:async (before:PreparedPattern,after:PreparedPattern,scope:import('../src/coordinate-point-evidence.ts').CoordinateCreationScope,wasm:FixtureArtifact)=>{
    const oldAuthority:ExecutionAuthority={...before,trusted:true}
    let staleAuthority=oldAuthority
    const nextAuthority:ExecutionAuthority={...after,trusted:true}
    const prior=new PatternSession(()=>oldAuthority,()=>new BrowserWorkerTransport(document),5000)
    const candidate=new PatternSession(()=>nextAuthority,()=>new BrowserWorkerTransport(document),5000)
    const stale=new PatternSession(()=>staleAuthority,()=>new BrowserWorkerTransport(document),5000)
    try{
      const original=await prior.run(before,decodeFixtureArtifact(wasm),{})
      const updated=await candidate.run(after,decodeFixtureArtifact(wasm),{})
      const oldAgain=await stale.run(before,decodeFixtureArtifact(wasm),{})
      const wrong=prior.verifySelectivePointCreation(original,candidate,updated,{...scope,x:scope.x+1})
      const copied=prior.verifySelectivePointCreation(structuredClone(original),candidate,updated,scope)
      const same=prior.verifySelectivePointCreation(original,prior,original,scope)
      // Stale predecessor cannot consume a candidate before a real current
      // pair succeeds. Restore only test authority after explicitly retiring
      // a separate session; its old result remains retired.
      staleAuthority={...oldAuthority,revision:'retired'};stale.authorityChanged()
      staleAuthority=oldAuthority
      const retired=stale.verifySelectivePointCreation(oldAgain,candidate,updated,scope)
      const verified=prior.verifySelectivePointCreation(original,candidate,updated,scope)
      const repeated=prior.verifySelectivePointCreation(original,candidate,updated,scope)
      return {original,updated,wrong,copied,same,verified,repeated,retired,ordinary:candidate.returnedParts(updated),ordinarySource:candidate.sourceOccurrence([scope.name])}
    }finally{prior.stop();candidate.stop();stale.stop()}
  },
  selectiveRanges:()=>session.result&&session.selectiveRangeMembership(session.result),
  membership:()=>session.result&&session.returnedParts(session.result),
  computedReveals:()=>session.result&&session.computedReveals(session.result),
  stop: () => session.stop(),
  stats: () => ({ latest: session.result, traffic: transports.map(t => t.traffic), frames: document.querySelectorAll('iframe').length }),
}
declare global { interface Window { patternTest: typeof host } }
window.patternTest = host
