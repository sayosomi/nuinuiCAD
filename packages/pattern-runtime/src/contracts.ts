import type { SourceSites } from './source-sites.ts'
import type { CertifiedDragTarget } from './drag-target.ts'
import type { PartTrace, SpreadAngleInvocation, SourceOutput, SourceUse, SourceInspection, SourceOccurrence, BindingInspection, CanvasGeometry } from '@nuinuicad/sdk/development'
// The host owns these snapshots and receipts. The author runs in a separate
// isolated execution environment and cannot provide its own authority.
export type Entry = Readonly<{ file: string; exportName: string }>
export type DependencyIdentity = Readonly<{ name: string; version: string; fingerprint: string }>
export type ExecutionIdentity = Readonly<{
  projectId: string
  revision: string
  sourceFingerprint: string
  entry: Entry
  dependencies: readonly DependencyIdentity[]
}>
export type ExecutionAuthority = Readonly<ExecutionIdentity & { trusted: boolean }>
export type PreparedPattern = Readonly<ExecutionIdentity & { bundle: string; reusable?: true; sourceSites?: SourceSites; canvasPreview?: true; dragTarget?:CertifiedDragTarget }>
export type WorkerReply = Readonly<{ status: 'success'; value: unknown; trace?: readonly PartTrace[]; reuseFallback?: boolean; pairPaths?:readonly string[]; sourceOutputs?: readonly SourceOutput[]; sourceUses?: readonly SourceUse[]; sourceInspections?: readonly SourceInspection[]; bindingInspections?: readonly BindingInspection[]; offsetWarnings?: readonly string[]; offsetInvocations?: readonly SourceOccurrence[]; betweenInvocations?: readonly SourceOccurrence[]; endpointInvocations?: readonly SourceOccurrence[]; spreadAngleInvocations?: readonly SpreadAngleInvocation[]; polarLineInvocations?: readonly SourceOccurrence[]; canvasGeometry?: readonly CanvasGeometry[] } | { status: 'error'; diagnostic: string }>
export type ExecutionResult = Readonly<WorkerReply | { status: 'cancelled' }>
// This one-run sink stays on the trusted side of the Worker boundary. Only
// its generation travels to the Worker. No receipt on a replayed result can
// independently grant membership authority.
export type PartPublication=Readonly<{id:string;capture:(reply:WorkerReply,receipt:unknown)=>void}>
export interface ExecutionTransport {
  run(bundle: string, wasm: Uint8Array, exportName: string, input: unknown, persistent?: boolean,transientCanvas?:boolean,publication?:PartPublication): Promise<WorkerReply>
  dispose(): void
}
export type TransportFactory = () => ExecutionTransport

function sameDependencies(a: readonly DependencyIdentity[], b: readonly DependencyIdentity[]) {
  if (a.length !== b.length) return false
  const approved = new Map(a.map(d => [d.name, d]))
  return approved.size === a.length && new Set(b.map(d => d.name)).size === b.length
    && b.every(d => {
      const old = approved.get(d.name)
      return old?.version === d.version && old.fingerprint === d.fingerprint
    })
}
export function authorized(authority: ExecutionAuthority, identity: ExecutionIdentity): boolean {
  return authority.trusted && authority.projectId === identity.projectId && authority.revision === identity.revision
    && authority.sourceFingerprint === identity.sourceFingerprint
    && authority.entry.file === identity.entry.file && authority.entry.exportName === identity.entry.exportName
    && sameDependencies(authority.dependencies, identity.dependencies)
}

export function validOffsetWarnings(warnings:unknown):warnings is readonly string[]{
  if(!Array.isArray(warnings)||warnings.length>10000)return false
  let chars=0
  return Array.from(warnings).every(w=>typeof w==='string'&&w.length<=4096&&(chars+=w.length)<=2*1024*1024)
}
