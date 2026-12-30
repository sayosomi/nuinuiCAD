import { authorized } from './contracts.ts'
import { snapshotWasm, sameWasm } from './artifact.ts'
import type { ExecutionAuthority, ExecutionIdentity, ExecutionResult, ExecutionTransport, PreparedPattern, TransportFactory } from './contracts.ts'
export type { ExecutionAuthority, ExecutionIdentity, ExecutionResult, PreparedPattern, TransportFactory, ExecutionTransport } from './contracts.ts'

// Host-owned lifecycle. The transport is replaceable; this development
// browser adapter starts a fresh isolation session for each requested run.
// Future caching can preserve a session without changing revision authority.
export class PatternSession {
  private sequence = 0
  private active: ExecutionTransport | undefined
  private retained: {transport:ExecutionTransport;identity:ExecutionIdentity;bundle:string;wasm:Uint8Array}|undefined
  private runningIdentity: ExecutionIdentity | undefined
  private latest: { identity: ExecutionIdentity; result: ExecutionResult } | undefined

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
    const bundle=pattern.bundle
    const reusable=pattern.reusable===true
    const identity: ExecutionIdentity = Object.freeze({
      projectId: pattern.projectId, revision: pattern.revision, sourceFingerprint: pattern.sourceFingerprint,
      entry: Object.freeze({ ...pattern.entry }),
      dependencies: Object.freeze(pattern.dependencies.map(d => Object.freeze({ ...d }))),
    })
    const retained=this.retained
    const reuse=!!(reusable&&!this.active&&retained&&this.canRun(identity)
      &&authorized({...retained.identity,trusted:true},identity)&&retained.bundle===bundle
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
      const result = await Promise.race([timeout, transport.run(bundle, artifact, identity.entry.exportName, input,reusable)])
      if (sequence !== this.sequence || !this.canRun(identity)) return { status: 'cancelled' }
      this.latest = { identity, result }
      if(reusable&&result.status==='success'&&!result.reuseFallback){
        this.retained={transport,identity,bundle,wasm:artifact}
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
