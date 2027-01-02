import { authorized } from './contracts.ts'
import type { ExecutionAuthority, ExecutionIdentity, ExecutionResult, TransportFactory } from './contracts.ts'
import { PatternSession } from './session.ts'
import { snapshotWasm } from './artifact.ts'
import {captureFormalPreparation,formalPreparationSeal} from './formal-preparation-seal.ts'
import type { PreparedFormalComputation, FormalComputationAuthority, FormalOutputDeclaration } from './formal-output.ts'
import {sameFormalLayout} from './formal-layout.ts'
import type {FormalLayoutInputs} from './formal-layout.ts'
import {formalLayoutInputs} from './formal-layout-evidence.ts'

export type FormalDrawingResult =
  | Readonly<{status:'drawing-computed';declaration:FormalOutputDeclaration;identity:ExecutionIdentity;drawing:Extract<ExecutionResult,{status:'success'}>;exportEligible:false}>
  | Readonly<{status:'error';diagnostic:string;exportEligible:false}>
  | Readonly<{status:'cancelled';exportEligible:false}>

// A public structural result is not physical-input custody. Only a result
// actually admitted here for a certified Layout can have this private lease.
const formalPhysicalInputs=new WeakMap<FormalDrawingResult,{inputs:FormalLayoutInputs;current:()=>boolean}>()

/** One-use synchronous projection into the host-neutral physical owner.
 * The root output coordinator owns physical computation, never this runtime.
 * No result (including a callback return) means export eligibility. */
export function withFormalLayoutInputs<T>(result:FormalDrawingResult,project:(inputs:FormalLayoutInputs)=>T):T|undefined{
  const owned=formalPhysicalInputs.get(result)
  if(!owned)return
  formalPhysicalInputs.delete(result)
  if(!owned.current())return
  const physical=project(owned.inputs)
  return owned.current()?physical:undefined
}

// Internal execution adapter. The trusted host owns the current saved graph
// authority and must requalify it again before accepting this result. This is
// expressly a required *drawing* computation, not physical-plan validity or
// a formal export permit. A normal Canvas result cannot satisfy this API.
export async function runFormalDrawing(prepared:PreparedFormalComputation,current:()=>FormalComputationAuthority|undefined,
  factory:TransportFactory,wasm:Uint8Array,timeoutMs:number,signal?:AbortSignal):Promise<FormalDrawingResult>{
  const cancelled={status:'cancelled' as const,exportEligible:false as const}
  const error=(diagnostic:string)=>({status:'error' as const,diagnostic,exportEligible:false as const})
  // Own the complete handoff synchronously before the asynchronous digest.
  // The input object is not trusted compiler custody after serialization.
  if(signal?.aborted)return cancelled
  // Match the existing PatternSession artifact contract at this earlier
  // async handoff: the caller cannot change executable bytes while the
  // private preparation digest is pending.
  let artifact:Uint8Array
  try{artifact=snapshotWasm(wasm)}catch(cause){return error(cause instanceof Error?cause.message:String(cause))}
  let seal:string,artifactFingerprint:string|undefined
  try{
    const captured=captureFormalPreparation(prepared)
    prepared=captured.owned
    seal=await formalPreparationSeal(captured.canonical)
    if(prepared.layoutProof){
      const hash=await globalThis.crypto.subtle.digest('SHA-256',artifact.buffer as ArrayBuffer)
      artifactFingerprint=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')
    }
  }catch{return error('Invalid formal preparation handoff')}
  if(!prepared||prepared.kind!=='formal-computation'||!prepared.declaration||prepared.declaration.kind!=='formal-output'||!prepared.declaration.root||
    !prepared.identity||!prepared.identity.entry||!prepared.execution||prepared.exportEligible!==false||
    !prepared.execution.selective||prepared.execution.reusable||prepared.execution.sourceSites||
    !prepared.execution.canvasPreview||prepared.execution.selective.motion||!!prepared.declaration.layout!==!!prepared.layoutProof)
    return error('Unproven formal drawing computation')
  const execution=prepared.execution,identity=prepared.identity
  if(identity.projectId!==execution.projectId||identity.revision!==execution.revision||
    identity.entry.file!==prepared.declaration.root.file||identity.entry.exportName!==prepared.declaration.root.exportName)
    return error('Formal output identity mismatch')
  let layoutRetired=false
  const authority=():ExecutionAuthority=>{
    try{
      const exact=!layoutRetired&&!signal?.aborted&&current()
      if(exact&&exact.kind==='formal-computation-authority'&&exact.declaration.kind==='formal-output'&&
        exact.preparationSeal===seal&&exact.declaration.id===prepared.declaration.id&&exact.declaration.root.file===prepared.declaration.root.file&&
        exact.declaration.root.exportName===prepared.declaration.root.exportName&&sameFormalLayout(exact.declaration.layout,prepared.declaration.layout)&&
        authorized({...exact.identity,trusted:exact.execution.trusted},identity)&&authorized(exact.execution,execution))
        return exact.execution
    }catch{/* unavailable current host authority */}
    if(prepared.layoutProof)layoutRetired=true
    return {...execution,trusted:false}
  }
  if(!authority().trusted)return cancelled
  const session=new PatternSession(authority,factory,timeoutMs)
  const abort=()=>session.stop()
  signal?.addEventListener('abort',abort,{once:true})
  try{
    const result=await session.run(execution,artifact,{})
    if(signal?.aborted||!authority().trusted||result.status==='cancelled')return cancelled
    if(result.status==='error')return error(result.diagnostic)
    // PatternSession has consumed the exact demand receipt and proved the
    // complete selected drawing. No generic transport or old result grants
    // this status. Layout and physical plan remain the later owner.
    if(session.result!==result||!result.demand||!result.canvasGeometry||result.presentationReuse)
      return error('Formal required drawing proof unavailable')
    const accepted={status:'drawing-computed' as const,declaration:prepared.declaration,identity,drawing:result,exportEligible:false as const}
    if(prepared.layoutProof){
      let inputs:FormalLayoutInputs
      try{
        if(!artifactFingerprint)return error('Missing formal Layout artifact identity')
        inputs=formalLayoutInputs(prepared.declaration,identity,prepared.layoutProof,result,seal,artifactFingerprint)
      }
      catch(cause){return error(cause instanceof Error?cause.message:String(cause))}
      if(!authority().trusted)return cancelled
      formalPhysicalInputs.set(accepted,{inputs,current:()=>authority().trusted})
    }
    return accepted
  }finally{
    signal?.removeEventListener('abort',abort)
    session.stop()
  }
}
