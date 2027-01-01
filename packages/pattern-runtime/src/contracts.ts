import type { SourceSites } from './source-sites.ts'
import type { CertifiedCurveSideStepTarget, CertifiedTangentDragTarget, CertifiedStationDragTarget, CertifiedDragTarget, CertifiedPolarDragTarget, CertifiedBezierDragTarget } from './drag-target.ts'
import type { PolarEvidence, BezierEvidence, PartTrace, SpreadAngleInvocation, SourceOutput, SourceUse, SourceInspection, SourceOccurrence, BindingInspection, CanvasGeometry } from '@nuinuicad/sdk/development'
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
// Polar uses the same transient evaluation but requires explicit ordinary
// inspection evidence. Legacy Cartesian consumers only see dragTarget.
export type SelectiveSourcePublicPath=Readonly<{definition:import('./source-sites.ts').Definition;members:readonly string[];fieldSlots:readonly string[];site:string;projection:'result'|'start'|'end'}>
// A separate private transient lane: one compiler-certified numeric literal
// in a demanded Cartesian point. It is never an ordinary author edit permit.
export type SelectiveMotionRequest=Readonly<{site:string;role:'x'|'y'|'dx'|'dy';path:readonly string[]}>
export type SelectiveMotionPlan=SelectiveMotionRequest&Readonly<{file:string;range:import('./source-sites.ts').Span;original:number|'-0';frames:readonly string[]}>
export function selectiveMotionValue(input:unknown):number|undefined{
  try{
    if(!input||typeof input!=='object'||Object.getPrototypeOf(input)!==Object.prototype||Reflect.ownKeys(input).length!==1)return undefined
    const field=Object.getOwnPropertyDescriptor(input,'value')
    if(!field||!('value' in field)||!field.enumerable)return undefined
    return field.value==='-0'?-0:typeof field.value==='number'&&Number.isFinite(field.value)&&!Object.is(field.value,-0)?field.value:undefined
  }catch{return undefined}
}
export type SelectivePlan = Readonly<{
  identity:ExecutionIdentity
  calls:readonly (Pick<SourceSites['calls'][number],'id'|'operation'|'definition'>&{transformRoles?:import('./demand-operands.ts').DemandRoles;aggregateSource?:readonly import('@nuinuicad/sdk/development').AggregateSourceLeaf[];aggregateOptions?:import('./demand-operands.ts').DemandRoles;transformLocalSources?:Readonly<Record<string,string>>})[]
  slots:readonly string[]
  presentationSites?:import('./returned-parts.ts').ReturnedPartSites
  // Private incomplete Source observation; never ordinary Source authority.
  sourceObservationSites?:SourceSites
  sourcePublicPaths?:readonly SelectiveSourcePublicPath[]
  sourceUniquePaths?:readonly Readonly<{site:string;frames:readonly string[]}>[]
  motion?:SelectiveMotionPlan
  layerPresentation?:true
  styleRevision?:import('./style-revision.ts').StyleRevisionCertificate
}>
export type PreparedPattern = Readonly<ExecutionIdentity & { bundle: string; selective?:SelectivePlan; reusable?: true; sourceSites?: SourceSites; canvasPreview?: true; curveSideStepTarget?:CertifiedCurveSideStepTarget; tangentDragTarget?:CertifiedTangentDragTarget; stationDragTarget?:CertifiedStationDragTarget; dragTarget?:CertifiedDragTarget; polarDragTarget?:CertifiedPolarDragTarget; bezierDragTarget?:CertifiedBezierDragTarget }>
export type SelectiveMotionTiming=Readonly<{sentAt:number;workerStartedAt:number;workerCompletedAt:number;receivedAt:number}>
export type WorkerReply = Readonly<{ status: 'success'; value: unknown; selectiveMotionTiming?:SelectiveMotionTiming; presentationReuse?:Readonly<{geometrySource:ExecutionIdentity;identity:ExecutionIdentity;nativeDispatches:0}>; demand?:import('@nuinuicad/sdk/development').DemandReceipt; consumed?:number; stepOperands?:readonly number[]; polarEvidence?:PolarEvidence; bezierEvidence?:BezierEvidence; trace?: readonly PartTrace[]; reuseFallback?: boolean; pairPaths?:readonly string[]; sourceOutputs?: readonly SourceOutput[]; sourceUses?: readonly SourceUse[]; sourceInspections?: readonly SourceInspection[]; bindingInspections?: readonly BindingInspection[]; offsetWarnings?: readonly string[]; offsetInvocations?: readonly SourceOccurrence[]; betweenInvocations?: readonly SourceOccurrence[]; endpointInvocations?: readonly SourceOccurrence[]; spreadAngleInvocations?: readonly SpreadAngleInvocation[]; polarLineInvocations?: readonly SourceOccurrence[]; canvasGeometry?: readonly CanvasGeometry[] } | { status: 'error'; diagnostic: string }>
export type ExecutionResult = Readonly<WorkerReply | { status: 'cancelled' }>
// Only the generation travels to the Worker. Generic transports cannot mint
// a returned-Part receipt; actual private browser channel owns that custody.
export type PartPublication=Readonly<{id:string}>
export interface ExecutionTransport {
  run(bundle: string, wasm: Uint8Array, exportName: string, input: unknown, persistent?: boolean,transientCanvas?:boolean,publication?:PartPublication,freshSelectiveMotion?:true): Promise<WorkerReply>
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
