// Internal detached research terminal, not an ordinary WorkerReply or a
// public package entry. The trusted coordinator owns the checked saved
// declaration and independently verifies this actual detached proof.
import {snapshotWasm} from './artifact.ts'
import {captureFormalPreparation} from './formal-preparation-seal.ts'
export const SAVED_LAYER_RESEARCH_TERMINAL=Symbol('saved Layer research terminal')
export type SavedLayerResearchRequest=Readonly<{id:string}>
export type TerminalError=Readonly<{status:'error';diagnostic:string}>
export type SavedLayerResearchReply=Readonly<{status:'saved-layer-research';requestId:string;proof:unknown}>|TerminalError
export type DetachedRequest=Readonly<{bundle:string;wasm:Uint8Array;entry:string}>
const requests=new WeakMap<SavedLayerResearchRequest,DetachedRequest>()
const replies=new WeakMap<SavedLayerResearchReply,SavedLayerResearchRequest>()
export function prepareSavedLayerResearchRequest(id:string,bundle:string,wasm:Uint8Array,entry:string):SavedLayerResearchRequest{
  const request=Object.freeze({id})
  requests.set(request,{bundle,wasm:snapshotWasm(wasm),entry})
  return request
}
export function takeSavedLayerResearchRequest(request:SavedLayerResearchRequest){
  const expected=requests.get(request);requests.delete(request);return expected
}
export function captureSavedLayerResearchReply(raw:Record<string,unknown>,request:SavedLayerResearchRequest,maxChars:number):SavedLayerResearchReply|undefined{
  if(raw.status==='error'&&raw.requestId===request.id&&Object.keys(raw).length===3&&typeof raw.diagnostic==='string'&&raw.diagnostic.length<=4096)return {status:'error',diagnostic:raw.diagnostic}
  if(raw.status!=='saved-layer-research'||raw.requestId!==request.id||Object.keys(raw).length!==3||!Object.hasOwn(raw,'proof'))return
  // Preserve signed zero and own fields in the bounded detached proof.
  const captured=captureFormalPreparation(raw.proof)
  if(captured.canonical.length>maxChars)return
  const reply=Object.freeze({status:'saved-layer-research' as const,requestId:request.id,proof:captured.owned})
  replies.set(reply,request);return reply
}
export function consumeSavedLayerResearchReply(reply:SavedLayerResearchReply,request:SavedLayerResearchRequest){
  const actual=replies.get(reply);replies.delete(reply)
  return actual===request&&reply.status==='saved-layer-research'&&Object.isFrozen(reply)
}
