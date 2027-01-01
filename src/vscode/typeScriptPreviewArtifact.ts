import {MAX_WASM_BYTES,sameWasm,snapshotWasm} from '../../packages/pattern-runtime/src/artifact'
// Ordinary Canvas preview transfers only the immutable packaged geometry
// bytes. This receipt never carries Source, geometry, or execution authority.
export type PreviewArtifactKey=Readonly<{documentId:string;sha256:string}>
export type PreviewArtifactPayload=Readonly<{key:PreviewArtifactKey;seed?:readonly number[]}>
export type PreviewArtifactRequest=Readonly<{generation:number;sourceFingerprint:string}>
const validDocument=(id:unknown):id is string=>typeof id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u.test(id)
const validDigest=(hash:unknown):hash is string=>typeof hash==='string'&&/^[0-9a-f]{64}$/u.test(hash)
const matchesKey=(a:PreviewArtifactKey|undefined,b:PreviewArtifactKey|undefined)=>!!a&&!!b&&a.documentId===b.documentId&&a.sha256===b.sha256
const matchesRequest=(a:PreviewArtifactRequest|undefined,b:PreviewArtifactRequest)=>!!a&&a.generation===b.generation&&a.sourceFingerprint===b.sourceFingerprint

// One sender per panel and exact loaded runtime artifact. Only the host's
// already-admitted ordinary display can confirm the corresponding delivery.
export class PreviewArtifactSender {
  private documentId:string|undefined
  private seen=new Set<string>()
  private confirmed=false
  private pending:{request:PreviewArtifactRequest;key:PreviewArtifactKey;seeded:boolean}|undefined
  private readonly wasm:readonly number[]
  constructor(private readonly sha256:string,wasm:readonly number[]){
    if(!validDigest(sha256))throw Error('Invalid packaged Canvas artifact identity')
    this.wasm=Object.isFrozen(wasm)?wasm:Object.freeze([...wasm])
  }
  ready(documentId:unknown):boolean{
    if(!validDocument(documentId)||this.seen.has(documentId))return false
    this.seen.add(documentId);this.documentId=documentId;this.confirmed=false;this.pending=undefined
    return true
  }
  invalidate(){this.pending=undefined}
  retire(){this.pending=undefined;this.confirmed=false}
  offer(request:PreviewArtifactRequest):PreviewArtifactPayload|undefined{
    if(!this.documentId)return
    const key=Object.freeze({documentId:this.documentId,sha256:this.sha256})
    const seeded=!this.confirmed
    this.pending={request:{...request},key,seeded}
    return {key,...(seeded?{seed:this.wasm}:{})}
  }
  admits(request:PreviewArtifactRequest,key:PreviewArtifactKey|undefined):boolean{
    return matchesRequest(this.pending?.request,request)&&matchesKey(this.pending?.key,key)
  }
  confirm(request:PreviewArtifactRequest,key:PreviewArtifactKey|undefined):boolean{
    if(!this.admits(request,key))return false
    this.confirmed=true;this.pending=undefined
    return true
  }
  missing(request:PreviewArtifactRequest,key:PreviewArtifactKey):PreviewArtifactPayload|undefined{
    const pending=this.pending
    if(!pending||pending.seeded||!matchesRequest(pending.request,request)||!matchesKey(pending.key,key))return
    // Nothing was executed on the missing-byte path. Seed once for the
    // exact same still-admitted request; duplicate missing receipts cannot
    // cause another transfer or another evaluation.
    pending.seeded=true;this.confirmed=false
    return {key:pending.key,seed:this.wasm}
  }
  rejected(request:PreviewArtifactRequest,key:PreviewArtifactKey):boolean{
    if(!matchesRequest(this.pending?.request,request)||!matchesKey(this.pending?.key,key))return false
    this.retire();return true
  }
}

export type ResolvedPreviewArtifact=Readonly<{key:PreviewArtifactKey;bytes:Uint8Array}>
type Resolution=Readonly<{kind:'resolved';artifact:ResolvedPreviewArtifact}>|Readonly<{kind:'missing'|'obsolete'}>|Readonly<{kind:'invalid';reason:string}>
type Digest=(bytes:Uint8Array)=>Promise<string>
const sha256Bytes:Digest=async bytes=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',Uint8Array.from(bytes)))].map(b=>b.toString(16).padStart(2,'0')).join('')

// One receiver per webview document. Seed bytes are private and are not
// eligible for reference messages until that exact resolution becomes an
// actually accepted normal display. Invalidation retires only proposals,
// not the immutable data; a new document/permission retirement loses it.
export class PreviewArtifactReceiver {
  private runtimeDigest:string|undefined
  private accepted:{key:PreviewArtifactKey;bytes:Uint8Array}|undefined
  private proposals=new WeakMap<ResolvedPreviewArtifact,{key:PreviewArtifactKey;bytes:Uint8Array}>()
  private sequence=0
  constructor(readonly documentId:string,private readonly digest:Digest=sha256Bytes){
    if(!validDocument(documentId))throw Error('Invalid Canvas webview document identity')
  }
  invalidate(){this.sequence++;this.proposals=new WeakMap()}
  retire(){this.invalidate();this.accepted=undefined}
  async resolve(payload:PreviewArtifactPayload):Promise<Resolution>{
    const sequence=this.sequence,key=payload?.key
    if(!key||key.documentId!==this.documentId||!validDigest(key.sha256)||(this.runtimeDigest!==undefined&&this.runtimeDigest!==key.sha256))return {kind:'invalid',reason:'artifact identity'}
    const pinned=Object.freeze({documentId:key.documentId,sha256:key.sha256})
    let bytes:Uint8Array
    if(payload.seed!==undefined){
      const seed=payload.seed
      if(!Array.isArray(seed)||!seed.length||seed.length>MAX_WASM_BYTES)return {kind:'invalid',reason:'artifact size'}
      for(const n of seed)if(!Number.isInteger(n)||n<0||n>255)return {kind:'invalid',reason:'artifact byte value'}
      bytes=Uint8Array.from(seed)
      try{if(await this.digest(bytes)!==pinned.sha256)return {kind:'invalid',reason:'artifact digest mismatch'}}catch{return {kind:'invalid',reason:'artifact digest unavailable'}}
    }else{
      if(!matchesKey(this.accepted?.key,pinned))return {kind:'missing'}
      bytes=this.accepted!.bytes
    }
    if(sequence!==this.sequence)return {kind:'obsolete'}
    // A panel's loaded runtime artifact is immutable for this document.
    // Loss discards bytes but never permits a different digest in its place.
    if(this.runtimeDigest!==undefined&&this.runtimeDigest!==pinned.sha256)return {kind:'invalid',reason:'artifact identity changed'}
    this.runtimeDigest=pinned.sha256
    const artifact=Object.freeze({key:pinned,bytes:snapshotWasm(bytes)})
    this.proposals.set(artifact,{key:pinned,bytes})
    return {kind:'resolved',artifact}
  }
  accept(artifact:ResolvedPreviewArtifact):PreviewArtifactKey|undefined{
    const proposal=this.proposals.get(artifact)
    if(!proposal)return
    // PatternSession itself snapshots the Worker input. Retained bytes are
    // independently private; a mutation of the caller's copy cannot seed
    // another generation with different data.
    if(!sameWasm(artifact.bytes,proposal.bytes))return
    this.accepted=proposal;this.invalidate();return proposal.key
  }
}
