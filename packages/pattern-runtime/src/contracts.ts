import type { SourceSites, Span } from './source-sites.ts'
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
// Exact existing-argument deletion, never a current execution authority.
export type PrivateDraftScope=Readonly<{prior:ExecutionIdentity;draft:ExecutionIdentity;predecessor:number;generation:number;version:number;
  file:string;site:string;role:string;hole:import('./source-sites.ts').Span;holeText:string;removed:string}>
// Polar uses the same transient evaluation but requires explicit ordinary
// inspection evidence. Legacy Cartesian consumers only see dragTarget.
export type SelectiveSourcePublicPath=Readonly<{definition:import('./source-sites.ts').Definition;members:readonly string[];fieldSlots:readonly string[];site:string;projection:import('./source-operation.ts').PrivateSourceProjection;aggregatePath?:readonly string[]}>
export type SelectiveSourceRecordPath=Readonly<{binding:string;members:readonly string[];fieldSlots:readonly string[];site:string;projection:import('./source-operation.ts').PrivateSourceProjection;aggregatePath?:readonly string[]}>
// Original checked member names, independent of the geometry RHS site. This
// private compiler evidence is not ordinary navigation or author edit authority.
export type SequentialSourceMember=Readonly<{file:string;binding:import('./source-sites.ts').Span;members:readonly string[];
  key:import('./source-sites.ts').Span;initializer:import('./source-sites.ts').Span;slot:string;kind:'point'|'path'|'number'|'record';
  reads:readonly Readonly<{file:string;range:import('./source-sites.ts').Span}>[]}>
export type SelectiveSourceAlias=Readonly<{binding:string;site:string;projection:import('./source-operation.ts').PrivateSourceProjection;aggregatePath?:readonly string[];fieldSlots?:readonly string[]}>
// Separate private transient lanes for bounded 1–2 canonical numeric
// literals in one demanded construction. They never grant author edits.
export type SelectiveMotionRole='x'|'y'|'dx'|'dy'|'angle'|'distance'|'ratio'
export type SelectiveMotionRequest=Readonly<{site:string;roles:readonly SelectiveMotionRole[];path:readonly string[]}>
export type SelectiveMotionOperand=Readonly<{role:SelectiveMotionRole;range:import('./source-sites.ts').Span;original:number|'-0';wrapper?:Readonly<{argument:import('./source-sites.ts').Span;call:import('./source-sites.ts').Span}>}>
export type SelectiveMotionPlan=Omit<SelectiveMotionRequest,'roles'>&Readonly<{file:string;operands:readonly SelectiveMotionOperand[];frames:readonly string[];presentation?:true;polar?:true;between?:true;wrapped?:true}>
export type MotionNumber=number|'-0'
export const cartesianRole=(role:SelectiveMotionRole):'dx'|'dy'=>{
  if(role==='angle'||role==='distance'||role==='ratio')throw Error('Non-Cartesian motion role')
  return role==='x'||role==='dx'?'dx':'dy'
}
export const motionNumber=(value:number):MotionNumber=>Object.is(value,-0)?'-0':value
export const observedMotionNumber=(value:MotionNumber)=>value==='-0'?-0:value
// Snapshot an exact own-data vector. No getters, hidden slots, custom
// prototype methods, extra keys or sparse indexes can supply role/value
// authority. Use only copied data after validation.
function ownMotionVector(input:unknown,count:number):unknown[]|undefined{
  try{
    if(count<1||count>2||!Array.isArray(input)||Object.getPrototypeOf(input)!==Array.prototype||
      input.length!==count||Reflect.ownKeys(input).length!==count+1)return
    const items:unknown[]=[]
    for(let i=0;i<count;i++){
      const item=Object.getOwnPropertyDescriptor(input,String(i))
      if(!item||!('value' in item)||!item.enumerable)return
      items.push(item.value)
    }
    return items
  }catch{return undefined}
}
export function selectiveMotionRoles(input:unknown,operation?:string):SelectiveMotionRole[]|undefined{
  let items:unknown[]|undefined
  try{if(!Array.isArray(input))return;items=ownMotionVector(input,input.length)}catch{return}
  if(!items)return
  if(operation==='between')return items.length===1&&(items[0]==='distance'||items[0]==='ratio')?items as SelectiveMotionRole[]:undefined
  const roster=operation==='polar'?['angle','distance']:operation==='point'?['x','y']:operation==='offset'?['dx','dy']:items[0]==='x'||items[0]==='y'?['x','y']:['dx','dy']
  if(!items.every((role,i)=>typeof role==='string'&&roster.includes(role)&&(i===0||roster.indexOf(items[i-1] as string)<roster.indexOf(role))))return
  return items as SelectiveMotionRole[]
}
export function canonicalMotionRoles(roles:unknown,operation?:string):boolean{return !!selectiveMotionRoles(roles,operation)}
export function selectiveMotionValues(input:unknown,count:number):number[]|undefined{
  try{
    if(!input||typeof input!=='object'||Object.getPrototypeOf(input)!==Object.prototype||Reflect.ownKeys(input).length!==1)return
    const field=Object.getOwnPropertyDescriptor(input,'values')
    if(!field||!('value' in field)||!field.enumerable)return
    const vector=ownMotionVector(field.value,count)
    if(!vector)return
    const values:number[]=[]
    for(const value of vector){
      if(value!=='-0'&&(typeof value!=='number'||!Number.isFinite(value)||Object.is(value,-0)))return
      values.push(value==='-0'?-0:value)
    }
    return values
  }catch{return undefined}
}
// Private checked count of a local dense literal array, separate from
// ordinary binding sites where TypeScript can mutate arrays.
export type SelectiveArrayLength = Readonly<{binding:string;count:number;access:Span;receiver:Span;producer:Span;reads:readonly Span[]}>
// Checked authored options for the private contour witness only. Values
// are compiler-owned, with explicit source occurrence for each Point.
export type SelectiveContourPoint=Readonly<{site:string;x:MotionNumber;y:MotionNumber}>
export type SelectiveContourTransform=Readonly<{
  sourceSite:string
}&({kind:'move';from:SelectiveContourPoint;to?:SelectiveContourPoint;angle?:MotionNumber;scale?:MotionNumber;mirrorX?:boolean}|
    {kind:'reflect';axisPoint1:SelectiveContourPoint;axisPoint2:SelectiveContourPoint})>
export type SelectiveContourGrounding=Readonly<
  {kind:'polyline';points:readonly SelectiveContourPoint[]}|
  {kind:'reverse';sourceSite:string}|
  {kind:'endpoint';sourceSite:string;target:SelectiveContourPoint;endpoint:'start'|'end'}>
export type SelectivePlan = Readonly<{
  identity:ExecutionIdentity
  calls:readonly (Pick<SourceSites['calls'][number],'id'|'operation'|'definition'>&{transformRoles?:import('./demand-operands.ts').DemandRoles;aggregateSource?:readonly import('@nuinuicad/sdk/development').AggregateSourceLeaf[];aggregateOptions?:import('./demand-operands.ts').DemandRoles;transformLocalSources?:Readonly<Record<string,string>>;contourTransform?:SelectiveContourTransform;contourGrounding?:SelectiveContourGrounding})[]
  slots:readonly string[]
  presentationSites?:import('./returned-parts.ts').ReturnedPartSites
  // Independent normal private plain-Part membership, never presentation or motion authority.
  partRanges?:true
  // Private incomplete Source observation; never ordinary Source authority.
  sourceObservationSites?:SourceSites
  sourcePublicPaths?:readonly SelectiveSourcePublicPath[]
  sourceAliases?:readonly SelectiveSourceAlias[]
  sourceRecordPaths?:readonly SelectiveSourceRecordPath[]
  sourceArrayLengths?:readonly SelectiveArrayLength[]
  sequentialMembers?:readonly SequentialSourceMember[]
  strictNamedDrawing?:true
  sourceGroups?:readonly import('./demand-group-proof.ts').SelectiveGroupProof[]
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
