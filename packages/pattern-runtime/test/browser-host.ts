import { captureParts } from './capture-parts.ts'
// Trusted test fixture, loaded in the host page, never in the author's Worker.
import { BrowserWorkerTransport } from '../src/browser.ts'
import { PatternSession } from '../src/session.ts'
import type { ExecutionAuthority, PreparedPattern } from '../src/contracts.ts'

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
function reset(next: ExecutionAuthority, timeoutMs: number) {
  session?.stop()
  authority = next
  transports = []
  session = new PatternSession(() => authority, () => {
    const transport = new BrowserWorkerTransport(document)
    transports.push(transport)
    return transport
  }, timeoutMs)
}
const host = {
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
  run: (pattern: PreparedPattern, wasm: FixtureArtifact, input: unknown) => session.run(pattern, decodeFixtureArtifact(wasm), input),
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
  occurrence: (path:readonly string[],evaluation?:number) => session.sourceOccurrence(path,evaluation),
  selectiveNavigation: (query:Parameters<PatternSession['selectiveSourceNavigation']>[1])=>session.result&&session.selectiveSourceNavigation(session.result,query),
  selectivePresentation:()=>session.result&&session.selectivePresentation(session.result),
  selectiveLayerPresentation:()=>session.result&&session.selectiveLayerPresentation(session.result),
  membership:()=>session.result&&session.returnedParts(session.result),
  computedReveals:()=>session.result&&session.computedReveals(session.result),
  stop: () => session.stop(),
  stats: () => ({ latest: session.result, traffic: transports.map(t => t.traffic), frames: document.querySelectorAll('iframe').length }),
}
declare global { interface Window { patternTest: typeof host } }
window.patternTest = host
