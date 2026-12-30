import { authorized } from './contracts.ts'
import type { ExecutionAuthority, ExecutionResult, ExecutionTransport, PreparedPattern, TransportFactory } from './contracts.ts'
export type { ExecutionAuthority, ExecutionIdentity, ExecutionResult, PreparedPattern, TransportFactory, ExecutionTransport } from './contracts.ts'

// Host-owned lifecycle. The transport is replaceable; this development
// browser adapter starts a fresh isolation session for each requested run.
// Future caching can preserve a session without changing revision authority.
export class PatternSession {
  private sequence = 0
  private active: ExecutionTransport | undefined
  private latest: ExecutionResult | undefined

  constructor(private readonly authority: () => ExecutionAuthority, private readonly factory: TransportFactory,
    private readonly timeoutMs: number) {
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new Error('Invalid execution deadline')
  }

  get result(): ExecutionResult | undefined { return this.latest }

  private canRun(pattern: PreparedPattern): boolean {
    try { return authorized(this.authority(), pattern) }
    catch { return false } // authority is unavailable: fail closed
  }

  stop(): void {
    this.sequence++
    this.latest = undefined
    const previous = this.active
    this.active = undefined
    previous?.dispose()
  }

  async run(pattern: PreparedPattern, wasm: Uint8Array, input: unknown): Promise<ExecutionResult> {
    this.stop()
    const sequence = this.sequence
    if (!this.canRun(pattern)) return { status: 'error', diagnostic: 'Execution not authorized for this project, revision, entry and dependency set' }
    let transport: ExecutionTransport | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      transport = this.factory()
      this.active = transport
      const timeout = new Promise<ExecutionResult>(resolve => {
        timer = setTimeout(() => {
          resolve({ status: 'error', diagnostic: 'Pattern execution timed out' })
          transport?.dispose()
        }, this.timeoutMs)
      })
      const result = await Promise.race([timeout, transport.run(pattern.bundle, wasm, pattern.entry.exportName, input)])
      if (sequence !== this.sequence || !this.canRun(pattern)) return { status: 'cancelled' }
      this.latest = result
      return result
    } catch (error) {
      if (sequence !== this.sequence || !this.canRun(pattern)) return { status: 'cancelled' }
      const result = { status: 'error', diagnostic: String(error instanceof Error ? error.message : error) } as const
      this.latest = result
      return result
    } finally {
      if (timer !== undefined) clearTimeout(timer)
      transport?.dispose()
      if (this.active === transport) this.active = undefined
    }
  }
}
