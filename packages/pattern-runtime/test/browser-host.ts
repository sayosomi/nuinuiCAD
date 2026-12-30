// Trusted test fixture, loaded in the host page, never in the author's Worker.
import { BrowserWorkerTransport } from '../src/browser.ts'
import { PatternSession } from '../src/session.ts'
import type { ExecutionAuthority, PreparedPattern } from '../src/contracts.ts'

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
  reset,
  authority: (next: ExecutionAuthority) => { authority = next }, // delayed notification control
  notifyAuthority: (next: ExecutionAuthority) => { authority = next; session.authorityChanged() },
  run: (pattern: PreparedPattern, wasm: number[], input: unknown) => session.run(pattern, Uint8Array.from(wasm), input),
  fresh: async (pattern: PreparedPattern, wasm: number[], input: unknown) => {
    const independent=new PatternSession(()=>authority,()=>new BrowserWorkerTransport(document),5000)
    try{return await independent.run(pattern,Uint8Array.from(wasm),input)}
    finally{independent.stop()}
  },
  stop: () => session.stop(),
  stats: () => ({ latest: session.result, traffic: transports.map(t => t.traffic), frames: document.querySelectorAll('iframe').length }),
}
declare global { interface Window { patternTest: typeof host } }
window.patternTest = host
