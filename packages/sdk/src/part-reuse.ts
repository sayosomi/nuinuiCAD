import type { CanvasCubic, CanvasGeometry, Group, Path, Point } from './geometry.ts'

// Only the SDK serializer and geometry owner can reach private drawing records.
export const partDrawings = new WeakMap<object, object>()
// Explicit drawing snapshots only. These containers are not public refs or
// geometry metadata. Validation occurs at the actual selected projection.
export const explicitDrawingContainers = new WeakSet<object>()
export function nonDrawableSelectedMember(path:readonly string[]):never{
  throw Error('Non-drawable selected member: '+JSON.stringify(path))
}

export const layerHandles=new WeakMap<object,Readonly<{name:string;builtin:boolean}>>()
const DEFAULT_LAYER_ID='source-layer:builtin:default'
type LayerDeclaration=Readonly<{id:string;name:string;site:string;instance:string;ordinal:number;frames:readonly SourceFrame[]}>
type LayerRecording={declarations:Map<object,LayerDeclaration>;applications:PresentationRecording;publishedCensus:unknown[];operands:Readonly<{site:string;instance:string;id:string}>[];publishedChars:number;operandChars:number;chars:number}

export const groups = new WeakMap<object, Readonly<{
  members: readonly (Point | Path | Group)[]
  invocation: object | undefined
}>>()

// Transactional, same-bundle Worker-local reuse. Enabled exclusively by the
// certified host bootstrap. The ordinary definePart path never consults a
// cache. No geometry arithmetic or source interpretation lives here.
type Status = 'evaluated' | 'reused'
export type SourceFrame = Readonly<{ instance:string; site:string; definition:number; ordinal:number }>
type SourceCoordinate = Readonly<{member?:number;instance:string;site:string;ordinal:number;frames:readonly SourceFrame[]}>
export type SourceProjection='result'|'start'|'end'|'center'|'near'|'far'|'near.start'|'near.end'|'far.start'|'far.end'|'first'|'second'|'intersection'|'first.start'|'first.end'|'second.start'|'second.end'|'arc'|'arc.start'|'arc.end'|'arc.center'
export type SourceOccurrence = Readonly<SourceCoordinate & {projection:SourceProjection;resultKind?:'point';pathKind?:SourcePathKind;splitId?:number}>
export type SourceInvocation = SourceOccurrence | Readonly<SourceCoordinate & {projection:'scalar';resultKind?:never;pathKind?:never;splitId?:never}>
export type BindingReference = Readonly<{binding:string;members:readonly string[];instance:string;ordinal:number;count:number;totalCount:number;frames:readonly SourceFrame[]}>
export type SourcePathKind='segment'|'bezier'|'arc'|'polyline'|'joinedPath'|'offsetLine'
export type CornerArguments=Readonly<{endpoint1:'start'|'end';endpoint2:'start'|'end';radius:number;intersectionIndex:number}>
export type SpreadAngleInvocation=Readonly<{
  target:Extract<SourceInvocation,{projection:'scalar'}>
  length:number;spread:number;result:number
}>
type NumericUse={role:string;numeric:Readonly<{operand:number;result:number}>;value?:never;pathKinds?:never;cornerArguments?:never}
export type SourceUse = Readonly<{emptyOrdinals?:readonly number[];target:SourceInvocation;numeric?:NumericUse['numeric'];cornerArguments?:CornerArguments;role:string;invocationCount?:number;input?:SourceOccurrence;pathKinds?:Readonly<{input:SourcePathKind;result:SourcePathKind}>}>
export type InspectionPoint = Readonly<{x:number;y:number}>
export type InspectionValue = Readonly<
  {kind:'number';value:number} | {kind:'boolean';value:boolean} | {kind:'choice';value:'clockwise'|'counterclockwise'|'start'|'end'|'external'|'internal'|'left'|'right'|'convex'|'concave'} | {kind:'point';point:InspectionPoint} |
  {kind:'path';pathKind:SourcePathKind;start:InspectionPoint;end:InspectionPoint;length:number;startAngleDeg?:number;endAngleDeg?:number;center?:InspectionPoint;radius?:number;sweepAngleDeg?:number;direction?:'clockwise'|'counterclockwise';startRadiusAngleDeg?:number;endRadiusAngleDeg?:number}
>
export type SourceInspection = Readonly<{curveSideInputs?:Readonly<{geometry:StationGeometry;line:SourceOccurrence;base:SourceOccurrence}>;tangentMotion?:Readonly<{geometry:StationGeometry;line:SourceOccurrence;base:SourceOccurrence;tangentAngleDeg:number}>;onLinePath?:StationGeometry;onLineSource?:SourceOccurrence;emptyOrdinals?:readonly number[];target:SourceInvocation;role:string;value:InspectionValue;splitEndpoints?:Readonly<{start:number;end:number;center?:number}>;offsetSources?:readonly (SourceOccurrence|null)[];betweenSources?:readonly (SourceOccurrence|null)[];endpointSources?:readonly (SourceOccurrence|null)[];polarLineSources?:readonly (SourceOccurrence|null)[]}>
export type BindingInspection = Readonly<{binding:string;instance:string;ordinal:number;frames:readonly SourceFrame[];value:InspectionValue|{kind:'unavailable'};geometry?:SourceOccurrence}>
export type SourceOutput = Readonly<SourceOccurrence & { path:readonly string[];bindings?:readonly BindingReference[] }>
type CapturedBinding = Omit<BindingReference,'members'|'count'|'totalCount'> & {value:object}
export type ComputedBindingCandidate=Readonly<{binding:string;kind:'point'|'path'} & ({site:string}|{alias:true})>
export type ComputedBindingReveal=Readonly<{
  binding:string;instance:string;ordinal:number;frames:readonly SourceFrame[]
  bindingCount:1;callCount:1;origin:SourceOccurrence;valueJson:string;geometry:CanvasGeometry;producerGeometry:CanvasGeometry
}>
type ComputedBindingCapture=Readonly<{
  // Private Source capture may have real publication custody without
  // requesting returned drawing membership traversal.
  publication?:string
  candidates:readonly ComputedBindingCandidate[]
  geometry:(value:object,path:readonly string[])=>CanvasGeometry|undefined
}>

type ReturnedCall = { frame:SourceFrame; caller:ReturnedCall|undefined }
type DerivedOrigin = {producer:SourceCoordinate;input:ReturnedCall|DerivedOrigin}
type PresentationKind='body'|'part'|'group'|'record'
type PresentationApplication=Readonly<{site:string;owner:SourceFrame;path:readonly string[];kind:PresentationKind;properties:Readonly<Record<string,string|number|boolean>>;order:number;target:object}>
type PresentationRecording={byInstance:Map<string,PresentationApplication[]>;targets:WeakSet<object>;snapshots:WeakMap<object,object>;count:number}
type SourceRecording = { layer?:LayerRecording;computedSites?:ReadonlySet<string>;computedWitnesses?:WeakMap<object,{origin:SourceOccurrence;geometry:(value:object,path:readonly string[],canonical:boolean)=>CanvasGeometry|undefined}>;presentation?:PresentationRecording; station:MotionBudget; tangent:MotionBudget; curveSide:MotionBudget; emptyTransforms:Map<string,number[]>; partCount:number; returned:WeakMap<object,ReturnedCall|DerivedOrigin|null>; receipts: WeakMap<object,SourceOccurrence>; calls:Map<string,number>; disabled:boolean; recorded:number;collectionExtra:number;splitObjects:number;offsetWarnings:string[];warningChars:number;spreadAngles:{values:SpreadAngleInvocation[];chars:number;overflow:boolean};invocationCensuses:Record<'offset'|'between'|'polarLine'|'endpoint'|'transform',{values:SourceOccurrence[];chars:number;overflow:boolean}>;bindings:CapturedBinding[];bindingCalls:Map<string,number>;bindingOverflow:boolean;uses:SourceUse[];usesOverflow:boolean;usesChars:number;inspections:SourceInspection[];inspectionsOverflow:boolean;inspectionChars:number;bindingInspections:BindingInspection[];bindingInspectionCalls:Map<string,number>;bindingInspectionChars:number;bindingInspectionsOverflow:boolean;bindingMode:boolean }

// Trusted development-only drag contract: original source sites and
// unique call-site chain, never the ordinary source-recording frame string.
type Target<V> = Readonly<{site:string;path:readonly string[];outputPath:readonly string[];writable:readonly (keyof V)[];original:V}>
export type NumericDragTarget = Target<NumericDragValues> & {operation:'point'|'offset'}
export type PolarDragValues = Readonly<{angle:number;distance:number}>
export type PolarEvidence = PolarDragValues & {from:InspectionPoint}
export type PolarDragTarget = Target<PolarDragValues> & {operation:'polar';from:InspectionPoint}
export type BezierDragValues = Readonly<{angle:number;length:number}>
export type BezierEvidence = BezierDragValues & {anchor:InspectionPoint}
export type BezierHandle = 'startLength'|'endLength'|`intermediates[${number}].${'incoming'|'outgoing'}`
export type BezierDragTarget = Target<BezierDragValues> & {
  operation:'bezier';handle:BezierHandle;angleRole:string;anchorRole:string
  operands:Readonly<Record<string,number|InspectionPoint>>
}
export function bezierDragActive(){return transaction?.drag?.target.operation==='bezier'}
export type StationGeometry=Exclude<CanvasGeometry,{kind:'point'}>
type MotionBudget={paths:WeakSet<StationGeometry>;chars:number}
export type TangentDragTarget=Target<PolarDragValues> & {
  operation:'tangentOffset';base:InspectionPoint;tangentAngleDeg:number
  geometry:StationGeometry;origins:readonly SourceOccurrence[]
}
export type CurveSideStepValues=Readonly<{distance:number;curveSide?:'convex'|'concave'}>
export type CurveSideStepTarget=Target<CurveSideStepValues> & Pick<TangentDragTarget,'operation'|'base'|'geometry'|'origins'> & {
  curveSide:'convex'|'concave'
}
export function tangentDragActive(){return transaction?.drag?.target.operation==='tangentOffset'}
export type StationDragValues=Readonly<{station:number}>
export type StationDragTarget=Target<StationDragValues> & {
  operation:'between'|'onLine';mode:'distance'|'ratio';from:'start'|'end';length:number
  geometry:StationGeometry;origins:readonly SourceOccurrence[]
}
// The path key and ordered producer identities are checked independently.
export function stationStepOperands(amount:number,target:Pick<StationDragTarget,'length'|'mode'|'from'>,geometry:StationGeometry){
  const start=geometry.kind==='bezier'?geometry.segments[0]!.start:geometry.start
  const end=geometry.kind==='bezier'?geometry.segments.at(-1)!.end:geometry.end
  return [amount,target.length,Number(target.from==='end'),Number(target.mode==='ratio'),start.x,start.y,end.x,end.y]
}
export function tangentStepOperands(base:InspectionPoint,direction:number,angle:number,distance:number){
  return [base.x,base.y,direction,angle,distance]
}
export function endpointStepOperands(operands:BezierDragTarget['operands']){
  const {start,end,startAngle,startLength,endAngle,endLength}=operands
  if(!start||typeof start==='number'||!end||typeof end==='number'||typeof startAngle!=='number'||typeof startLength!=='number'
    ||typeof endAngle!=='number'||typeof endLength!=='number')throw Error('Missing endpoint operands')
  return [start.x,start.y,end.x,end.y,startAngle,startLength,endAngle,endLength]
}
export function stationDragActive(){return transaction?.drag?.target.operation==='between'||transaction?.drag?.target.operation==='onLine'}
// A fixed producer may be retained in an independent, reused Part.
const stationProducers=new WeakMap<object,string>()
export function captureStationProducer<T extends object>(site:string,value:T):T{
  stationProducers.set(value,site)
  return value
}
export function stationGeometryKey(value:StationGeometry){
  return JSON.stringify(value,(_,v)=>Object.is(v,-0)?'-0':v)
}
// Only the SDK-owned immutable-path capture opts into this cache. General
// compiler and transport receipt comparisons always re-read their objects.
const ownedStationKeys=new WeakMap<StationGeometry,string>()
export function rememberStationGeometry(geometry:StationGeometry):void{
  ownedStationKeys.set(geometry,stationGeometryKey(geometry))
}
const ownedStationGeometryKey=(geometry:StationGeometry)=>ownedStationKeys.get(geometry)??stationGeometryKey(geometry)
type PathTransaction<T>=Omit<T,'geometry'|'origins'> & {geometryKey:string;producerSites:readonly string[]}
type DragTarget = (PathTransaction<CurveSideStepTarget> | PathTransaction<StationDragTarget> | PathTransaction<TangentDragTarget> | NumericDragTarget | PolarDragTarget | (BezierDragTarget & {producerSites?:readonly string[];segments?:readonly CanvasCubic[]})) & {expressionRole?:string;baseline?:number;resultX?:number;resultY?:number;origin?:string}
type Role = 'curveSide' | keyof StationDragValues | keyof NumericDragValues | keyof PolarDragValues | keyof BezierDragValues
export function expressionStepActive(){
  const target=transaction?.drag?.target
  return !!target&&'expressionRole' in target
}
export function polarDragActive(){return transaction?.drag?.target.operation==='polar'}
export type NumericDragValues = Readonly<{dx:number;dy:number}>
export type PartTrace = Readonly<{ instance: string; definition: number; status: Status; children: readonly string[]; inputs: readonly string[] }>
type Receipt = { instance: string; version: number; ordinal: number }
type CacheEntry = { definition: number; key: string; value: object; weight: number; borrowedSlots: readonly {index:number;value:object}[]; children: readonly string[]; inputs: readonly string[] }
type Frame = { returnedCall?:ReturnedCall; dragFrame?:Readonly<{site:string;ordinal:number}>; instance: string; definition: number; key: string; version: number; children: string[]; inputs: string[]; ordinal: number; sourceKnown?:boolean; sourceFrame?:SourceFrame }
const provenance = new WeakMap<object, Receipt>()
const symbols = new Map<symbol, number>()
let saved = new Map<string, CacheEntry>()
type DragTransaction = {target:DragTarget;values:Partial<Record<Exclude<Role,'curveSide'>,number>> & {curveSide?:NonNullable<CurveSideStepValues['curveSide']>};hits:Set<Role>;result?:object;consumed?:number;stepOperands?:readonly number[];polar?:PolarEvidence;bezier?:BezierEvidence}
let transaction: { drag?:DragTransaction; next: Map<string, CacheEntry>; trace: PartTrace[]; stack: Frame[]; calls: Map<string, number>; weight: number; source?:SourceRecording; freshDefinitions?:number } | undefined
let definitionCounter = 0
let receiptCounter = 0
class ReuseUnavailable extends Error {}
const MAX_ENTRIES = 1024
const MAX_KEY = 1024 * 1024
const MAX_CACHE_WEIGHT = 8 * 1024 * 1024

export function allocatePartDefinition(): number {
  // Only a compiler-owned fresh author activation creates all definitions
  // inside this source transaction. Ordinary/reusable module identities keep
  // their existing lifetime-wide numbering.
  return transaction?.freshDefinitions!==undefined?++transaction.freshDefinitions:++definitionCounter
}

function symbolKey(symbol: symbol) {
  let id = symbols.get(symbol)
  if (id === undefined) { id = symbols.size; symbols.set(symbol,id) }
  return id
}

// Key all data, including producer receipts (not merely equal coordinates)
// and SDK brands. No identity-observing author expressions are certified.
type InputSlots = { first: Map<object, number>; order: object[]; hasGroup: boolean }
function keyFor(value: unknown, inputs: Set<string>, slots: InputSlots, visiting = new Set<object>(), budget = {nodes: 0, chars: 0}): unknown {
  if (++budget.nodes > 10000 || visiting.size > 128) throw new ReuseUnavailable('Part input proof exceeds development limit')
  if (value === null) return ['null']
  if (value === undefined) return ['undefined']
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new ReuseUnavailable('Unproven nonfinite part input')
    return ['number',Object.is(value,-0)?'-0':value]
  }
  if(typeof value==='string'){budget.chars+=value.length;if(budget.chars>MAX_KEY)throw new ReuseUnavailable('Part input proof exceeds development limit')}
  if (typeof value === 'string' || typeof value === 'boolean') return [typeof value,value]
  if (typeof value !== 'object') throw new ReuseUnavailable('Unproven non-data part input')
  if (partDrawings.has(value)) throw new ReuseUnavailable('Private Part drawing outside reuse proof')
  if (visiting.has(value)) throw new ReuseUnavailable('Cyclic data in part input')
  const first = slots.first.get(value)
  if (first === undefined) slots.first.set(value, slots.order.length)
  slots.order.push(value)
  visiting.add(value)
  try {
    const group = groups.get(value)
    const prototype = Object.getPrototypeOf(value)
    if (!group && prototype !== Object.prototype && prototype !== Array.prototype && prototype !== null) throw new ReuseUnavailable('Unproven part input prototype')
    const receipt=provenance.get(value)
    if(receipt)inputs.add(receipt.instance)
    const producer = receipt ? [receipt.instance, receipt.version, receipt.ordinal] : null
    const visit = (child: unknown): unknown => keyFor(child, inputs, slots, visiting, budget)
    if (group) {
      slots.hasGroup = true
      if (first !== undefined) return ['groupRef', first]
      return ['group', producer, group.members.map(visit)]
    }
    const fields=Reflect.ownKeys(value).map(key=>{
      if(typeof key==='string'){budget.chars+=key.length;if(budget.chars>MAX_KEY)throw new ReuseUnavailable('Part input proof exceeds development limit')}
      const descriptor=Object.getOwnPropertyDescriptor(value,key)
      if(!descriptor || !('value' in descriptor))throw new ReuseUnavailable('Unproven part input accessor')
      return [typeof key==='symbol'?['symbol',symbolKey(key)]:['field',key],visit(descriptor.value)]
    })
    return [Array.isArray(value)?'array':'record',producer,fields]
  } finally { visiting.delete(value) }
}

function currentFrame() { return transaction?.stack.at(-1) }
export function markPartValue<T extends object>(value: T): T {
  const frame=currentFrame()
  if(frame && !transaction?.source && !provenance.has(value)) provenance.set(value,{instance:frame.instance,version:frame.version,ordinal:frame.ordinal++})
  return value
}

function freezeData(value: unknown, visiting=new Set<object>(), budget={nodes:0,chars:0}, onDataObject?: (value: object)=>void, seenGroups = new Set<object>()): void {
  if (++budget.nodes>10000||visiting.size>128)throw new ReuseUnavailable('Part result proof exceeds development limit')
  if(typeof value==='string'){budget.chars+=value.length;if(budget.chars>MAX_KEY)throw new ReuseUnavailable('Part result proof exceeds development limit')}
  if(value===null||value===undefined||typeof value==='string'||typeof value==='boolean'||typeof value==='number'&&Number.isFinite(value))return
  if(typeof value!=='object'||visiting.has(value))throw new ReuseUnavailable('Unproven part result data')
  if(partDrawings.has(value))throw new ReuseUnavailable('Private Part drawing outside reuse proof')
  visiting.add(value)
  try{
    const group = groups.get(value)
    if (group) {
      // Frozen SDK handles retain hidden members, including borrowed inputs.
      if (seenGroups.has(value)) return
      seenGroups.add(value)
      for (const member of group.members) freezeData(member, visiting, budget, onDataObject, seenGroups)
      onDataObject?.(value)
      return
    }
    const proto=Object.getPrototypeOf(value)
    if(proto!==Object.prototype&&proto!==Array.prototype&&proto!==null)throw new ReuseUnavailable('Unproven part result prototype')
    for(const key of Reflect.ownKeys(value)){
      if(typeof key==='string'){budget.chars+=key.length;if(budget.chars>MAX_KEY)throw new ReuseUnavailable('Part result proof exceeds development limit')}
      const descriptor=Object.getOwnPropertyDescriptor(value,key)
      if(!descriptor||!('value' in descriptor))throw new ReuseUnavailable('Unproven part result accessor')
      freezeData(descriptor.value,visiting,budget,onDataObject,seenGroups)
    }
    Object.freeze(value)
    onDataObject?.(value)
  } finally{visiting.delete(value)}
}

export function beginPartEvaluation(): void {
  if(transaction)throw new Error('A part evaluation is already active')
  transaction={next:new Map(),trace:[],stack:[],calls:new Map(),weight:0}
}

export function finishPartEvaluation(success: boolean): readonly PartTrace[] {
  const pending=transaction
  transaction=undefined
  if(!pending)return []
  // Only the current successful graph survives; removed branch entries and
  // all partial/error data are retired. Keep a bounded cache.
  saved=success&&pending.next.size<=MAX_ENTRIES?pending.next:new Map()
  return pending.trace
}

function remember(instance:string,entry:CacheEntry,pending:NonNullable<typeof transaction>){
  if(pending.next.size>=MAX_ENTRIES||instance.length>16384||pending.weight+entry.weight>MAX_CACHE_WEIGHT){
    throw new ReuseUnavailable('Part graph exceeds development proof limit')
  }
  pending.weight+=entry.weight
  pending.next.set(instance,entry)
}

function copySubtree(instance: string, pending: NonNullable<typeof transaction>) {
  const entry=saved.get(instance)
  if(!entry)throw new Error('Incomplete part reuse receipt')
  remember(instance,entry,pending)
  pending.trace.push({instance,definition:entry.definition,status:'reused',children:entry.children,inputs:entry.inputs})
  for(const child of entry.children)copySubtree(child,pending)
}

export function evaluateReusablePart<O extends object>(definition: number, site: string | undefined, input: object, draw:()=>O, trustedSite=false): O {
  const pending=transaction
  if(!pending||pending.source?.disabled)return draw()
  // Certificate guarantees direct calls have a compiler-assigned site;
  // the explicitly selected part may itself be the root callable.
  if(!pending.source&&site===undefined&&(pending.stack.length>0||pending.drag))throw new Error('Unproven part occurrence')
  const parent=currentFrame()
  const component=pending.source ? definition+':'+(site??'unresolved') : JSON.stringify([definition,site??'selected-entry'])
  const coordinate=(parent?.instance??'entry')+'/'+component.length+':'+component
  const ordinal=pending.calls.get(coordinate)??0
  pending.calls.set(coordinate,ordinal+1)
  const instance=coordinate+'#'+ordinal
  if(instance.length>16384||pending.stack.length>128||pending.source&&pending.calls.size>10000){
    if(pending.source){pending.source.disabled=true;return draw()}
    throw new ReuseUnavailable('Part graph exceeds development proof limit')
  }
  parent?.children.push(instance)
  if(pending.source){
    const frame:Frame={instance,definition,key:'',version:0,children:[],inputs:[],ordinal:0,sourceKnown:site!==undefined&&parent?.sourceKnown!==false,...(site?{sourceFrame:{instance,site,definition,ordinal}}:{})}
    const source=pending.source
    if(source.bindingMode&&trustedSite&&frame.sourceFrame&&(!parent||parent.returnedCall))
      frame.returnedCall={frame:frame.sourceFrame,caller:parent?.returnedCall}
    pending.stack.push(frame)
    try{
      const result=draw()
      if(source.bindingMode&&++source.partCount<=10000)source.returned.set(result,frame.returnedCall??null)
      return result
    }finally{pending.stack.pop()}
  }
  const inputs=new Set<string>()
  const slots: InputSlots = { first: new Map(), order: [], hasGroup: false }
  const data = keyFor(input, inputs, slots)
  // Membership distinguishes repeated objects from equal-coordinate siblings,
  // including aliases between a direct input and a nested Group member.
  const key = JSON.stringify(slots.hasGroup ? [data, slots.order.map(item => slots.first.get(item))] : data)
  if(key.length>MAX_KEY)throw new ReuseUnavailable('Part input exceeds reuse proof limit')
  if(pending.stack.some(frame=>frame.definition===definition&&frame.key===key))throw new Error('Part dependency cycle')
  const cached=saved.get(instance)
  // A cached ancestor can hide the literal altogether. Bypass every
  // prefix of the unique target's call-site chain, not all parts with
  // the same definition, input, or equal coordinates. Other consumers
  // retain the existing dependency/borrowed-input checks.
  const drag=pending.drag
  const dirty=!!(drag&&site!==undefined&&ordinal===0&&pending.stack.length<drag.target.path.length
    &&pending.stack.every((frame,i)=>frame.dragFrame?.site===drag.target.path[i]&&frame.dragFrame?.ordinal===0)
    &&site===drag.target.path[pending.stack.length])
  // A structurally equal input does not make an old borrowed output alias
  // the current object. Reuse only when every retained borrowed input slot
  // still denotes that exact object; otherwise draw again with current data.
  // Matching the set of objects is insufficient when equal-valued slots swap.
  if(!dirty&&cached?.definition===definition&&cached.key===key
    &&cached.borrowedSlots.every(slot=>slots.order[slot.index]===slot.value)){
    copySubtree(instance,pending)
    return cached.value as O
  }
  const frame:Frame={instance,definition,key,version:++receiptCounter,children:[],inputs:[...inputs],ordinal:0,...(drag&&site!==undefined?{dragFrame:{site,ordinal}}:{})}
  pending.stack.push(frame)
  try{
    const value=draw()
    const budget={nodes:0,chars:0}
    const borrowed=new WeakSet<object>()
    freezeData(value,new Set(),budget,object=>{
      // New nested data produced by this part carries its receipt too.
      // Do not label borrowed input objects or overwrite child producers.
      if(slots.first.has(object))borrowed.add(object)
      else markPartValue(object)
    })
    const borrowedSlots=slots.order.flatMap((object,index)=>borrowed.has(object)?[{index,value:object}]:[])
    const weight=key.length*2+budget.chars*2+budget.nodes*32+instance.length*2+borrowedSlots.length*32
    remember(instance,{definition,key,value,weight,borrowedSlots,children:frame.children,inputs:frame.inputs},pending)
    pending.trace.push({instance,definition,status:'evaluated',children:frame.children,inputs:frame.inputs})
    return value
  }finally{pending.stack.pop()}
}

export function runReusableEvaluation<T>(draw:()=>T): {value:T;trace:readonly PartTrace[];fallback:boolean} {
  beginPartEvaluation()
  try {
    const value=draw()
    // Entry output participates in the proof too. A callable then/toJSON or
    // inherited/accessor behavior cannot be treated as cached plain values.
    freezeData(value)
    return {value,trace:finishPartEvaluation(true),fallback:false}
  }catch(error){
    finishPartEvaluation(false)
    if(error instanceof ReuseUnavailable)return {value:draw(),trace:[],fallback:true}
    throw error
  }
}

// Trusted transient literal wrapper, imported only by the specially
// certified drag artifact. The actual call chain, original value, role
// and exactly-once execution must all agree; no normal source receipt
// can be fabricated by this geometry-only session.
export function readNumericDragLiteral(site:string,role:Role,original:number|string):number|string{
  const pending=transaction,drag=pending?.drag
  if(!pending||!drag||site!==drag.target.site||!drag.target.writable.some(key=>key===role)||drag.hits.has(role)
    ||!Object.is(original,(drag.target.original as DragTransaction['values'])[role])||pending.stack.length!==drag.target.path.length
    ||!pending.stack.every((frame,i)=>frame.dragFrame?.site===drag.target.path[i]&&frame.dragFrame?.ordinal===0)){
    throw new Error('Numeric drag target could not be proved')
  }
  drag.hits.add(role)
  return drag.values[role]!
}
export function recordNumericDragPoint(site:string,point:object,polar?:PolarEvidence,inputs?:readonly {role:string;value:unknown}[],geometry?:StationGeometry,tangentAngleDeg?:number,segments?:readonly CanvasCubic[]):void{
  const drag=transaction?.drag
  if(!drag||drag.result||site!==drag.target.site||drag.hits.size!==drag.target.writable.length)throw Error('Numeric drag result could not be proved')
  if('expressionRole' in drag.target){
    const role=drag.target.expressionRole
    const actual=inputs?.filter(input=>input.role===role)
    const consumed=actual?.[0]?.value
    if(actual?.length!==1||typeof consumed!=='number'||!Number.isFinite(consumed))throw Error('Missing Step argument')
    drag.consumed=consumed
    const target=drag.target
    if(target.operation==='bezier'){
      if(!inputs||segments?.length!==1||target.segments?.length!==1)throw Error('Bezier Step topology changed')
      if(!saved.size&&(!Object.is(consumed,target.baseline)
        ||(['start','control1','control2','end'] as const).some(key=>{
          const actual=segments[0]![key],expected=target.segments![0]![key]
          return actual.x!==expected.x||actual.y!==expected.y
        })))throw Error('Bezier Step baseline changed')
      for(const [index,key] of ['start','end'].entries()){
        const anchor=inputs.find(i=>i.role===key)?.value
        if(!anchor||typeof anchor!=='object'||!target.producerSites?.[index]||stationProducers.get(anchor)!==target.producerSites[index])
          throw Error('Bezier anchor changed')
      }
      drag.stepOperands=endpointStepOperands(Object.fromEntries(inputs.map(i=>[i.role,i.value as number|Point])))
    }else if(target.operation==='polar'||target.operation==='tangentOffset'||'mode' in target){
      if(!saved.size&&(!Object.is(consumed,target.baseline)||(point as Point).x!==target.resultX||(point as Point).y!==target.resultY))
        throw Error('Step baseline changed')
      if('mode' in target){
        if(!geometry||role!==target.mode)throw Error('Station Step role changed')
        drag.stepOperands=stationStepOperands(consumed,target,geometry)
      }else if(target.operation==='polar'){
        const from=inputs?.find(i=>i.role==='from')?.value
        if(!polar||!from||typeof from!=='object'||!target.origin||stationProducers.get(from)!==target.origin
          ||role!=='angle'&&role!=='distance')throw Error('Polar Step origin changed')
        drag.stepOperands=[polar.from.x,polar.from.y,polar.angle,polar.distance]
      }
    }else{
      const roles=drag.target.operation==='point'?['x','y']:['from','dx','dy']
      if(inputs?.length!==roles.length||roles.some(r=>inputs.filter(i=>i.role===r).length!==1))throw Error('Incomplete Step arguments')
      const get=(role:string)=>inputs.find(input=>input.role===role)?.value
      const values=roles.flatMap(r=>{
        const v=get(r)
        if(r==='from'&&v&&typeof v==='object'&&'x' in v&&'y' in v)return [v.x,v.y]
        return [v]
      })
      if(!values.every((v):v is number=>typeof v==='number'&&Number.isFinite(v)))throw Error('Invalid Step arguments')
      drag.stepOperands=values
    }
  }
  if(drag.target.operation==='tangentOffset'){
    const target=drag.target
    const get=(role:string)=>inputs?.find(input=>input.role===role)?.value
    const line=get('line'),base=get('base') as Point
    if(!geometry||inputs?.length!==4||!line||typeof line!=='object'||!base
      ||stationProducers.get(line)!==target.producerSites[0]||stationProducers.get(base)!==target.producerSites[1]
      ||!Object.is(base.x,target.base.x)||!Object.is(base.y,target.base.y)
      ||!Object.is(get('distance'),target.expressionRole==='distance'?drag.consumed:drag.values.distance)||ownedStationGeometryKey(geometry)!==target.geometryKey
      ||('curveSide' in target
        ?get('curveSide')!==(drag.values.curveSide??target.curveSide)||tangentAngleDeg!==undefined
        :!Object.is(get('angle'),target.expressionRole==='angle'?drag.consumed:drag.values.angle)||!Object.is(tangentAngleDeg,target.tangentAngleDeg)))
      throw Error('Tangent construction changed')
    if(target.expressionRole){
      const angle=get('angle'),distance=get('distance')
      if(typeof angle!=='number'||typeof distance!=='number'||tangentAngleDeg===undefined)throw Error('Missing tangent Step arguments')
      drag.stepOperands=tangentStepOperands(base,tangentAngleDeg,angle,distance)
    }
  }
  if('mode' in drag.target){
    const target=drag.target
    const get=(role:string)=>inputs?.find(input=>input.role===role)?.value
    const refs=target.operation==='onLine'?[get('path')]:[get('start'),get('end')]
    if(!geometry||inputs?.length!==3||!Object.is(get(target.mode),drag.consumed??drag.values.station)
      ||(target.operation==='onLine'?get('from')!==target.from:(get('from')!==undefined||target.from!=='start'))
      ||refs.some((v,i)=>!v||typeof v!=='object'||stationProducers.get(v)!==target.producerSites[i])
      ||target.operation==='onLine'&&!Object.is((refs[0] as Path).length,target.length)
      ||ownedStationGeometryKey(geometry)!==target.geometryKey)throw Error('Station construction changed')
  }
  if(drag.target.operation==='polar'){
    if(!polar||!Object.is(polar.from.x,drag.target.from.x)||!Object.is(polar.from.y,drag.target.from.y)
      ||!Object.is(polar.angle,drag.target.expressionRole==='angle'?drag.consumed:drag.values.angle)
      ||!Object.is(polar.distance,drag.target.expressionRole==='distance'?drag.consumed:drag.values.distance))throw Error('Polar construction changed')
    drag.polar=polar
  }
  if(drag.target.operation==='bezier'){
    const target=drag.target
    if(!inputs||inputs.length!==Object.keys(target.operands).length)throw Error('Bezier topology changed')
    for(const {role,value} of inputs){
      const expected=role===target.expressionRole?drag.consumed:role===target.angleRole?drag.values.angle:role===target.handle?drag.values.length:target.operands[role]
      if(typeof expected==='number'? !Object.is(value,expected)
        : !expected||!Object.is((value as Point).x,expected.x)||!Object.is((value as Point).y,expected.y))throw Error('Bezier construction changed')
    }
    const anchor=inputs.find(i=>i.role===target.anchorRole)!.value as Point
    drag.bezier={anchor:{x:anchor.x,y:anchor.y},angle:inputs.find(i=>i.role===target.angleRole)!.value as number,
      length:inputs.find(i=>i.role===target.handle)!.value as number}
  }
  drag.result=point
}
export function runNumericDragEvaluation<T>(target:DragTarget,input:unknown,draw:()=>T){
  const value=input&&typeof input==='object'&&!Array.isArray(input)?input as Record<string,unknown>:undefined
  const roles:readonly Role[]='curveSide' in target?target.original.curveSide?['distance','curveSide']:['distance']:'mode' in target?['station']:target.operation==='bezier'?['angle','length']:target.operation==='polar'||target.operation==='tangentOffset'?['angle','distance']:['dx','dy']
  if(!value||Object.keys(value).length!==roles.length||!target.path.length||target.path.length>128
    ||!target.writable.length||target.writable.length>2||new Set<Role>(target.writable).size!==target.writable.length
    ||target.writable.some(role=>!roles.includes(role)))throw Error('Invalid numeric drag input')
  const values:DragTransaction['values']={}
  for(const role of roles){
    if(role==='curveSide'){
      const next=value.curveSide
      if(!('curveSide' in target)||target.original.curveSide!==target.curveSide||target.writable.length!==1||target.writable[0]!=='curveSide'
        ||!Object.hasOwn(value,role)||(next!=='convex'&&next!=='concave')||!saved.size&&next!==target.curveSide)
        throw Error('Invalid curve-side Step')
      values.curveSide=next
      continue
    }
    const next=value[role],original=(target.original as DragTransaction['values'])[role]
    if(!Object.hasOwn(value,role)||typeof next!=='number'||!Number.isFinite(next)||original===undefined||!Number.isFinite(original)
      ||!target.writable.some(key=>key===role)&&(original!==next||(target.operation==='point'||target.operation==='offset')&&original!==0))throw Error('Invalid numeric drag input')
    const exact=target.operation==='bezier'||'geometryKey' in target||target.operation==='polar'&&'expressionRole' in target
    if(exact&&(!saved.size||!target.writable.some(key=>key===role))&&!Object.is(original,next))
      throw Error('Drag baseline or fixed operand changed')
    if(!saved.size&&next!==original)throw Error('Numeric drag baseline must be evaluated first')
    // Restore signed zero after JSON transport.
    values[role]=!exact&&next===original?original:next
  }
  beginPartEvaluation()
  const drag:DragTransaction={target,values,hits:new Set()}
  transaction!.drag=drag
  try{
    const result=draw()
    freezeData(result)
    if(drag.hits.size!==drag.target.writable.length||!drag.result)throw Error('Numeric drag target was not uniquely consumed')
    return {value:result,trace:finishPartEvaluation(true),fallback:false as const,targetObject:drag.result,consumed:drag.consumed,stepOperands:drag.stepOperands,polar:drag.polar,bezier:drag.bezier}
  }catch(error){
    // Unlike ordinary reuse, a transient drag must NEVER fall back to
    // a second/full evaluation. The caller retires the session.
    finishPartEvaluation(false);throw error
  }
}

// Source recording is an explicit fresh evaluation mode of the same part
// transaction. It never keys, freezes, or replays author values for caching.
export function beginSourceEvaluation(bindingMode=false,computedSites:readonly string[]=[],freshAuthorActivation=false) {
  beginPartEvaluation()
  if(freshAuthorActivation)transaction!.freshDefinitions=0
  transaction!.source={...(computedSites.length?{computedSites:new Set(computedSites),computedWitnesses:new WeakMap()}:{}),curveSide:{paths:new WeakSet(),chars:0},station:{paths:new WeakSet(),chars:0},tangent:{paths:new WeakSet(),chars:0},emptyTransforms:new Map(),partCount:0,returned:new WeakMap(),receipts:new WeakMap(),calls:new Map(),disabled:false,recorded:0,collectionExtra:0,splitObjects:0,offsetWarnings:[],warningChars:0,spreadAngles:{values:[],chars:0,overflow:false},invocationCensuses:{transform:{values:[],chars:0,overflow:false},offset:{values:[],chars:0,overflow:false},between:{values:[],chars:0,overflow:false},endpoint:{values:[],chars:0,overflow:false},polarLine:{values:[],chars:0,overflow:false}},bindings:[],bindingCalls:new Map(),bindingOverflow:false,uses:[],usesOverflow:false,usesChars:0,inspections:[],inspectionsOverflow:false,inspectionChars:0,bindingInspections:[],bindingInspectionCalls:new Map(),bindingInspectionChars:0,bindingInspectionsOverflow:false,bindingMode}
}
export function endSourceEvaluation() {
  finishPartEvaluation(false)
}
function allocateSourceCoordinate(site:string):SourceCoordinate|undefined {
  const source=transaction?.source
  if(!source||source.disabled||currentFrame()?.sourceKnown===false)return
  if(++source.recorded>10000){source.disabled=true;return}
  const instance=currentFrame()?.instance??'entry'
  const coordinate=instance.length+':'+instance+site
  const ordinal=source.calls.get(coordinate)??0
  source.calls.set(coordinate,ordinal+1)
  const frames:SourceFrame[]=[]
  for(let i=0;i<transaction!.stack.length;i++){
    const frame=transaction!.stack[i]!.sourceFrame
    if(frame)frames[frames.length]=frame
  }
  return {instance,site,ordinal,frames}
}
// Style applications are separate from geometry and Source allocation. A
// numeric preview uses the same geometry without adding a presentation row.
export const transientPresentationActive=()=>!!transaction?.drag
function occurrenceApplication(recorder:PresentationRecording,site:string,owner:SourceFrame,path:readonly string[],target:object,kind:PresentationKind,properties:Readonly<Record<string,string|number|boolean>>){
  if(++recorder.count>10000)throw new Error('Presentation application limit exceeded')
  const rows=recorder.byInstance.get(owner.instance)??[]
  rows.push({site,owner,path,kind,properties,order:rows.length,target});recorder.byInstance.set(owner.instance,rows)
  recorder.targets.add(target)
}
const newPresentationRecording=():PresentationRecording=>({byInstance:new Map(),targets:new WeakSet(),snapshots:new WeakMap(),count:0})
const newLayerRecording=():LayerRecording=>({declarations:new Map(),applications:newPresentationRecording(),publishedCensus:[],operands:[],publishedChars:0,operandChars:0,chars:0})
export function recordPresentationApplication(site:string,path:readonly string[],target:object,kind:PresentationKind,properties:Readonly<Record<string,string|number|boolean>>){
  const source=transaction?.source
  if(!source?.bindingMode)return
  const owner=currentFrame()?.sourceFrame
  if(!owner||source.disabled||path.length>1024)throw new Error('Style occurrence is not certified')
  occurrenceApplication(source.presentation??=newPresentationRecording(),site,owner,path,target,kind,properties)
}
export function recordLayerDeclaration(site:string,value:object){
  const source=transaction?.source
  if(!source?.bindingMode)return
  const info=layerHandles.get(value),coordinate=allocateSourceCoordinate(site)
  if(!coordinate||!info||info.builtin)throw Error('Layer declaration is not certified')
  const layers=source.layer??=newLayerRecording()
  const id=JSON.stringify([site,coordinate.instance,coordinate.ordinal])
  const row={id,name:info.name,...coordinate}
  layers.chars+=JSON.stringify(row).length
  if(layers.declarations.size>=10000||layers.chars>1024*1024||layers.declarations.has(value))throw Error('Layer declaration limit exceeded')
  layers.declarations.set(value,row)
}
// Independent actual serializer observer of the genuine Layer handle.
export function captureLayerPublication(value:object,path:readonly string[]){
  const source=transaction?.source,info=layerHandles.get(value)
  if(!source?.bindingMode||!info)return
  const layers=source.layer??=newLayerRecording(),id=info.builtin?DEFAULT_LAYER_ID:layers.declarations.get(value)?.id
  if(!id)throw Error('Published Layer lacks declaration')
  const row={id,path:[...path]}
  layers.publishedChars+=JSON.stringify(row).length
  if(layers.publishedCensus.length>=10000||layers.publishedChars>1024*1024)throw Error('Layer publication limit exceeded')
  layers.publishedCensus.push(row)
}
// Separate capture at the actual argument boundary, before assigning the
// target occurrence. Same-named handles are never interchangeable.
function actualLayerOperand(site:string,handle:object){
  const source=transaction?.source
  if(!source?.bindingMode)return
  const owner=currentFrame()?.sourceFrame,info=layerHandles.get(handle)
  if(!owner||!info||source.disabled)throw Error('Layer operand is not certified')
  const layers=source.layer??=newLayerRecording(),id=info.builtin?DEFAULT_LAYER_ID:layers.declarations.get(handle)?.id
  if(!id)throw Error('Layer operand has no current declaration')
  return {layers,row:{site,instance:owner.instance,id}}
}
export function captureLayerOperand(site:string,handle:object){
  const actual=actualLayerOperand(site,handle)
  if(!actual)return
  const {layers,row}=actual
  layers.operandChars+=JSON.stringify(row).length
  if(layers.operands.length>=10000||layers.operandChars>1024*1024)throw Error('Layer operand limit exceeded')
  layers.operands.push(row)
}
// Same actual Layer handle/owner authentication, separate from the ordinary
// concrete ledger. No presentation occurrence is claimed here.
export function researchDeferredLayerOperand(site:string,handle:object){
  const actual=actualLayerOperand(site,handle)
  if(!actual)throw Error('Missing research deferred Layer operand')
  return actual.row
}
// Isolated research terminal only. Actual declaration and argument ledgers
// are not ordinary concrete application receipts or drawing publications.
export function researchDeferredLayerLedger(){
  const source=transaction?.source,layers=source?.layer
  if(!source?.bindingMode||source.disabled)throw Error('Missing research Layer ledger')
  return {declarations:[...(layers?.declarations.values()??[])],concreteOperands:[...(layers?.operands??[])],
    concreteApplications:layers?.applications.count??0,publications:layers?.publishedCensus.length??0}
}
export function recordLayerApplication(site:string,path:readonly string[],target:object,kind:PresentationKind,handle:object){
  const source=transaction?.source
  if(!source?.bindingMode)return
  const owner=currentFrame()?.sourceFrame,info=layerHandles.get(handle)
  if(!owner||!info||source.disabled||path.length>1024)throw Error('Layer application is not certified')
  const layers=source.layer??=newLayerRecording(),id=info.builtin?DEFAULT_LAYER_ID:layers.declarations.get(handle)?.id
  if(!id)throw Error('Layer handle has no current declaration')
  occurrenceApplication(layers.applications,site,owner,path,target,kind,Object.freeze({layer:id}))
}
// Actual recorded concrete application, observed without manufacturing a
// returned Part or ordinary drawing receipt. The exact target object must be
// the one just supplied to the canonical application owner.
export function researchSelectedLayerApplication(site:string,target:object,leaf:object){
  const source=transaction?.source,owner=currentFrame()?.sourceFrame
  if(!source?.bindingMode||source.disabled||!owner)throw Error('Missing research selected Layer owner')
  const rows=source.layer?.applications.byInstance.get(owner.instance)?.filter(row=>row.site===site)??[]
  const origin=source.receipts.get(leaf)
  if(rows.length!==1||rows[0]!.target!==target||!origin)throw Error('Missing actual selected Layer application')
  const {target:_target,...row}=rows[0]!
  void _target
  return {application:row,origin,inputs:[...source.uses]}
}
export function rememberPresentationSnapshot(snapshot:object,original:object){
  const source=transaction?.source
  for(const capture of [source?.presentation,source?.layer?.applications])if(capture?.targets.has(original))capture.snapshots.set(snapshot,original)
}

export function sourceRecordingActive(){return !!transaction?.source&&!transaction.source.disabled}

const transformLane=({instance,site}:SourceCoordinate)=>instance.length+':'+instance+site

// A zero-member call has no geometry receipt. Carry its ordinal once per
// ledger on the first actual source in the same site and frame.
function includeEmptyTransforms(source:SourceRecording,rows:(SourceUse|SourceInspection)[],totals?:Map<string,number>){
  if(!source.emptyTransforms.size)return
  const pending=new Map(source.emptyTransforms)
  for(const [index,row] of rows.entries()){
    if(row.role!=='source'||row.target.member!==undefined&&row.target.member!==0)continue
    const key=transformLane(row.target),emptyOrdinals=pending.get(key)
    if(!emptyOrdinals)continue
    pending.delete(key)
    rows[index]={...row,emptyOrdinals}
    const site=row.target.site
    if(totals)totals.set(site,(totals.get(site)??0)+emptyOrdinals.length)
  }
}

// Allocate once per author call. Member ordinals belong to this coordinate,
// including members reachable only through a nondrawing Group.
export function beginCollectionSource(site:string,empty:boolean){
  const source=transaction?.source,coordinate=allocateSourceCoordinate(site)
  if(!source||!coordinate)return
  if(empty&&source.bindingMode){
    const key=transformLane(coordinate)
    const ordinals=source.emptyTransforms.get(key)??[]
    ordinals.push(coordinate.ordinal)
    source.emptyTransforms.set(key,ordinals)
  }
  let geometry=0,parts=0
  return {
    geometry(){
      if(source.disabled)return undefined
      // The call already reserves its first geometry receipt. Additional
      // distinct members share the same cumulative recording budget.
      if(geometry>0){source.collectionExtra++;if(++source.recorded>10000){source.disabled=true;return undefined}}
      return {...coordinate,member:geometry++}
    },
    part(original:object,result:object){
      if(!source.bindingMode||++source.partCount>10000)return
      const input=source.returned.get(original)
      source.returned.set(result,input?{producer:{...coordinate,member:parts++},input}:null)
    }
  }
}
export function recordSourceGeometry(site:string|SourceCoordinate, value:object, endpoints?:readonly [object,object],generatedCenter?:object,kind?:SourcePathKind|'point') {
  const source=transaction?.source,coordinate=typeof site==='string'?allocateSourceCoordinate(site):site
  if(!source||!coordinate)return
  const kindEvidence=kind==='point'?{resultKind:kind} as const:kind?{pathKind:kind}:{}
  source.receipts.set(value,{...coordinate,projection:'result',...kindEvidence})
  if(endpoints){
    source.receipts.set(endpoints[0],{...coordinate,projection:'start',...kindEvidence})
    source.receipts.set(endpoints[1],{...coordinate,projection:'end',...kindEvidence})
  }
  if(generatedCenter)source.receipts.set(generatedCenter,{...coordinate,projection:'center',...kindEvidence})
}

// The actual constructor owns independent read-only shape custody. Defer
// materializing its existing immutable native evidence until serialization
// establishes that this bound object is not emitted (no extra native calls).
export function recordComputedGeometryProducer(site:string,value:object,geometry:(value:object,path:readonly string[],canonical:boolean)=>CanvasGeometry|undefined){
  const source=transaction?.source
  if(!source?.computedSites?.has(site)||source.disabled)return
  const origin=source.receipts.get(value)
  if(origin?.site===site&&origin.projection==='result')source.computedWitnesses?.set(value,{origin,geometry})
}

// Allocate one coordinate and a contiguous object range for one call.
// The two path triples precede the edge point or corner arc and its points.
// Even coincident tangent endpoints are independently owned.
export function recordPairGeometry(site:string,first:{start:object;end:object;kind:SourcePathKind},second:{start:object;end:object;kind:SourcePathKind},extra?:{kind:'edge';intersection:object}|{kind:'corner';arc:{kind:'arc';start:object;end:object;center:object}}):void{
  const source=transaction?.source,coordinate=allocateSourceCoordinate(site)
  if(!source||!coordinate)return
  for(const [projection,path] of (extra?[['first',first],['second',second]] as const:[['near',first],['far',second]] as const)){
    const evidence={...coordinate,pathKind:path.kind}
    source.receipts.set(path,{...evidence,projection,splitId:source.splitObjects++})
    source.receipts.set(path.start,{...evidence,projection:`${projection}.start`,splitId:source.splitObjects++})
    source.receipts.set(path.end,{...evidence,projection:`${projection}.end`,splitId:source.splitObjects++})
  }
  if(extra?.kind==='corner'){
    const {arc}=extra
    const evidence={...coordinate,pathKind:arc.kind}
    source.receipts.set(arc,{...evidence,projection:'arc',splitId:source.splitObjects++})
    for(const key of ['start','end','center'] as const)
      source.receipts.set(arc[key],{...evidence,projection:`arc.${key}`,splitId:source.splitObjects++})
  }else if(extra)source.receipts.set(extra.intersection,{...coordinate,projection:'intersection',splitId:source.splitObjects++})
}

// Collect actual native warnings, including offsets not returned by the
// selected Canvas. Source receipt overflow must not silently erase warnings.
export function recordOffsetWarnings(warnings:readonly string[]):void{
  const source=transaction?.source
  if(!source?.bindingMode)return
  for(const warning of warnings){
    source.warningChars+=warning.length
    if(source.offsetWarnings.length>=10000||source.warningChars>2*1024*1024)throw Error('Offset warnings exceed preview limit')
    source.offsetWarnings.push(warning)
  }
}
// Independent census anchored when the actual offset result is recorded,
// including calls not returned or bound by the authored Canvas.
export function recordGeometryInvocation(result:object,kind:'offset'|'between'|'polarLine'|'endpoint'|'transform'):void{
  const source=transaction?.source
  if(!source?.bindingMode)return
  const census=source.invocationCensuses[kind]
  if(census.overflow)return
  const origin=source.receipts.get(result)
  if(!origin){census.overflow=true;census.values=[];return}
  census.chars+=origin.site.length+origin.instance.length+origin.frames.reduce((n,f)=>n+f.site.length+f.instance.length,0)+128
  if(census.values.length>=10000||census.chars>2*1024*1024){
    census.overflow=true;census.values=[];return
  }
  census.values.push(origin)
}
export function spreadAngleCaptureActive():boolean{
  const source=transaction?.source
  return !!source?.bindingMode&&!source.disabled&&!source.spreadAngles.overflow
}
export function sourceCaptureActive():boolean {
  const source=transaction?.source
  return !!source&&source.bindingMode&&!source.disabled&&!source.usesOverflow
}
export function sourceInspectionActive():boolean {
  const source=transaction?.source
  return !!source&&source.bindingMode&&!source.disabled&&!source.inspectionsOverflow
}
export function recordSourceInspections(result:object,values:readonly {role:string;value:InspectionValue}[],endpoints?:readonly [object,object,object?],operand?:object):void{
  const source=transaction?.source
  if(!source||!sourceInspectionActive())return
  const target=source.receipts.get(result)
  if(endpoints){
    const start=source.receipts.get(endpoints[0])?.splitId,end=source.receipts.get(endpoints[1])?.splitId
    const center=endpoints[2]&&source.receipts.get(endpoints[2])?.splitId
    if(start===undefined||end===undefined||endpoints[2]&&center===undefined||target?.splitId===undefined){source.inspectionsOverflow=true;source.inspections=[];return}
    appendSourceInspections(target,values.map(v=>v.role==='result'?{...v,...(operand?{endpointSources:[source.receipts.get(operand)??null]}:{}),splitEndpoints:{start,end,...(center===undefined?{}:{center})}}:v))
  }else appendSourceInspections(target,values)
}
// Record the actual ordered input census independently of the use rows.
// Untraceable genuine paths remain null and retain their actual slot.
export function recordOperandSourceInspections(result:object,values:readonly {role:string;value:InspectionValue}[],inputs:readonly {role:string;value:object}[],kind:'offsetSources'|'betweenSources'|'polarLineSources'|'endpointSources'):void{
  const source=transaction?.source
  if(!source||!sourceInspectionActive())return
  if(!inputs.length||inputs.length>10000){source.inspectionsOverflow=true;source.inspections=[];return}
  const origins=inputs.map(input=>source.receipts.get(input.value)??null)
  appendSourceInspections(source.receipts.get(result),values.map(row=>row.role==='result'?{...row,[kind]:origins}:row))
}
export function recordPathInspections(result:object,values:readonly {role:string;value:InspectionValue}[],path:Path,geometryFor:()=>StationGeometry,tangent?:{base:Point;tangentAngleDeg?:number}){
  const source=transaction?.source
  if(!source)return
  const origin=source.receipts.get(path)
  const base=tangent&&source.receipts.get(tangent.base)
  const budget=!tangent?source.station:tangent.tangentAngleDeg===undefined?source.curveSide:source.tangent
  let evidence:StationGeometry|undefined
  if(origin&&(!tangent||base)&&budget.chars<2*1024*1024){
    const geometry=geometryFor(),alreadyCounted=budget.paths.has(geometry)
    const chars=origin.site.length+origin.instance.length+128+origin.frames.reduce((sum,f)=>sum+f.site.length+f.instance.length,0)
      +(base?base.site.length+base.instance.length+128+base.frames.reduce((sum,f)=>sum+f.site.length+f.instance.length,0):0)
      +(alreadyCounted?0:ownedStationGeometryKey(geometry).length)
    // Optional drag evidence has its own bound. Exhausting it must not
    // erase the ordinary source inspection/measurement ledger.
    if(budget.chars+chars<=2*1024*1024&&(!('segments' in geometry)||geometry.segments.length<=10000)){
      budget.chars+=chars
      budget.paths.add(geometry)
      evidence=geometry
    }else if(budget.chars+chars>2*1024*1024)budget.chars=2*1024*1024
  }
  appendSourceInspections(source.receipts.get(result),values.map(row=>origin&&evidence&&row.role==='result'?
    tangent&&base?tangent.tangentAngleDeg===undefined?{...row,curveSideInputs:{geometry:evidence,line:origin,base}}
      :{...row,tangentMotion:{geometry:evidence,line:origin,base,tangentAngleDeg:tangent.tangentAngleDeg}}
      :{...row,onLineSource:origin,onLinePath:evidence}:row))
}
function appendSourceInspections(target:SourceInvocation|undefined,values:readonly Omit<SourceInspection,'target'>[]):void{
  const source=transaction?.source
  if(!source||!sourceInspectionActive())return
  if(!target){source.inspectionsOverflow=true;source.inspections=[];return}
  const targetChars=target.site.length+target.instance.length+target.frames.reduce((n,f)=>n+f.site.length+f.instance.length,0)
  for(const {role,value,curveSideInputs,tangentMotion,onLinePath,onLineSource,splitEndpoints,offsetSources,betweenSources,endpointSources,polarLineSources} of values){
    // The trusted caller constructs bounded, primitive geometry summaries.
    // Keep the independent inspection ledger all-or-nothing.
    source.inspectionChars+=targetChars+role.length+128+((offsetSources??betweenSources??endpointSources??polarLineSources)?.reduce((n,o)=>n+(o?o.site.length+o.instance.length+o.frames.reduce((m,f)=>m+f.site.length+f.instance.length,0)+128:4),0)??0)
    if(source.inspections.length>=10000||source.inspectionChars>2*1024*1024){source.inspectionsOverflow=true;source.inspections=[];return}
    source.inspections.push({target,role,value,...(curveSideInputs?{curveSideInputs}:{}),...(tangentMotion?{tangentMotion}:{}),...(onLinePath&&onLineSource?{onLinePath,onLineSource}:{}),...(splitEndpoints?{splitEndpoints}:{}),...(offsetSources?{offsetSources}:{}),...(betweenSources?{betweenSources}:{}),...(endpointSources?{endpointSources}:{}),...(polarLineSources?{polarLineSources}:{})})
  }
}
export function bindingInspectionActive():boolean{
  const source=transaction?.source
  return !!source&&source.bindingMode&&!source.disabled&&!source.bindingInspectionsOverflow
}
export function recordBindingInspection(binding:string,value:BindingInspection['value'],geometry?:object):void{
  const source=transaction?.source
  if(!source||!bindingInspectionActive())return
  if(currentFrame()?.sourceKnown===false){source.bindingInspectionsOverflow=true;source.bindingInspections=[];return}
  const instance=currentFrame()?.instance??'entry'
  const key=instance.length+':'+instance+binding,ordinal=source.bindingInspectionCalls.get(key)??0
  source.bindingInspectionCalls.set(key,ordinal+1)
  const frames:SourceFrame[]=[]
  for(const frame of transaction!.stack)if(frame.sourceFrame)frames.push(frame.sourceFrame)
  const origin=geometry?source.receipts.get(geometry):undefined
  const frameChars=(f:readonly SourceFrame[])=>f.reduce((n,x)=>n+x.site.length+x.instance.length,0)
  source.bindingInspectionChars+=binding.length+instance.length+frameChars(frames)+128+(origin?origin.site.length+origin.instance.length+frameChars(origin.frames):0)
  if(source.bindingInspections.length>=10000||source.bindingInspectionChars>2*1024*1024){
    source.bindingInspectionsOverflow=true;source.bindingInspections=[];source.bindingInspectionCalls.clear();return
  }
  // A nonfinite/unbranded execution still owns its actual ordinal. Never
  // mistake another valid execution for this unavailable declaration.
  source.bindingInspections.push({binding,instance,ordinal,frames,value,...(origin?{geometry:origin}:{})})
}
type CapturedUse={role:string;value:object;pathKinds?:SourceUse['pathKinds'];cornerArguments?:CornerArguments}
export function recordSourceUses(result:object,inputs:readonly CapturedUse[]):void{
  appendSourceUses(transaction?.source?.receipts.get(result),inputs)
}
function appendSourceUses(target:SourceInvocation|undefined,inputs:readonly (CapturedUse|NumericUse)[]):void{
  const source=transaction?.source
  if(!source||source.usesOverflow)return
  // A traced construction whose parent occurrence was not identifiable
  // must not silently disappear from the proof's execution census.
  if(!target){source.usesOverflow=true;source.uses=[];return}
  for(const item of inputs){
    const {role,value,pathKinds,cornerArguments}=item
    const input=value?source.receipts.get(value):undefined
    const size=(o:SourceInvocation)=>o.site.length+o.instance.length+o.frames.reduce((n,f)=>n+f.site.length+f.instance.length,0)
    source.usesChars+=role.length+(value?0:64)+(cornerArguments?128:0)+(input?size(input):0)+size(target)+(pathKinds?pathKinds.input.length+pathKinds.result.length:0)
    if(source.uses.length>=10000||source.usesChars>2*1024*1024){source.usesOverflow=true;source.uses=[];return}
    source.uses.push({target,role,...('numeric' in item?{numeric:item.numeric}:{}),...(cornerArguments?{cornerArguments}:{}),...(input?{input}:{}),...(pathKinds?{pathKinds}:{})})
  }
}
// Scalar calls have a genuine invocation coordinate, but never a geometry
// receipt or an entry keyed by the returned number. Both ledgers use the
// same allocated coordinate and actual consumed operand identities.
export function recordScalarInvocation(site:string,inputs:readonly ({role:string;value:object}|NumericUse)[],values:readonly {role:string;value:InspectionValue}[],angle?:Omit<SpreadAngleInvocation,'target'>):void{
  const coordinate=allocateSourceCoordinate(site)
  const target=coordinate?{...coordinate,projection:'scalar' as const}:undefined
  if(angle&&spreadAngleCaptureActive()){
    const census=transaction!.source!.spreadAngles
    if(target)census.chars+=target.site.length+target.instance.length+target.frames.reduce((n,f)=>n+f.site.length+f.instance.length+96,0)+256
    if(!target||census.values.length>=10000||census.chars>2*1024*1024){
      census.overflow=true;census.values=[]
    }else{
      // Copy frames too so structured clone cannot alias either ledger.
      const frames=Object.freeze(target.frames.map(frame=>Object.freeze({...frame})))
      census.values.push(Object.freeze({target:Object.freeze({...target,frames}),...angle}))
    }
  }
  if(sourceCaptureActive())appendSourceUses(target,inputs)
  if(sourceInspectionActive())appendSourceInspections(target,values)
}
// Const initializers are evaluated exactly once by the normal author
// execution. Record the value identity and actual lexical part frame only.
export function recordSourceBinding(binding:string,value:object):void {
  const source=transaction?.source
  if(!source||source.disabled||source.bindingOverflow||currentFrame()?.sourceKnown===false)return
  if(source.bindings.length>=10000){source.bindingOverflow=true;source.bindings=[];return}
  const instance=currentFrame()?.instance??'entry'
  const key=instance.length+':'+instance+binding
  const ordinal=source.bindingCalls.get(key)??0
  source.bindingCalls.set(key,ordinal+1)
  const frames:SourceFrame[]=[]
  for(const frame of transaction!.stack)if(frame.sourceFrame)frames.push(frame.sourceFrame)
  source.bindings.push({binding,instance,ordinal,frames,value})
}
type BindingLeaves=(value:object,visit:(object:object,members:readonly string[])=>void)=>void
// Observed counts are actual completed binding executions, not a static
// census of all possible invocation owners. This packet alone grants no edit.
export type SourceBindingObservation=Readonly<{origin:SourceOccurrence;binding:BindingReference}>
type BindingObservationCapture={rows:SourceBindingObservation[];chars:number;overflow:boolean}
function bindingIndex(source:SourceRecording,leaves:BindingLeaves|undefined,observations?:BindingObservationCapture){
  if(!leaves||source.bindingOverflow)return undefined
  const index=new WeakMap<object,BindingReference[]>()
  const totals=new Map<string,number>()
  for(const binding of source.bindings)totals.set(binding.binding,(totals.get(binding.binding)??0)+1)
  let count=0,chars=0
  for(const {value,...binding} of source.bindings){
    leaves(value,(object,members)=>{
      if(source.bindingOverflow)return
      chars+=binding.binding.length+binding.instance.length+binding.frames.reduce((n,f)=>n+f.instance.length+f.site.length,0)+members.reduce((n,m)=>n+m.length,0)
      if(++count>10000||chars>2*1024*1024){source.bindingOverflow=true;return}
      const list=index.get(object)??[]
      const reference={...binding,count:source.bindingCalls.get(binding.instance.length+':'+binding.instance+binding.binding)!,totalCount:totals.get(binding.binding)!,members}
      list.push(reference);index.set(object,list)
      if(observations&&!observations.overflow){
        const origin=source.receipts.get(object)
        if(origin){
          // Charge each copied reference and occurrence separately of drawing
          // output aliases. In particular, non-rendered consumed inputs count.
          observations.chars+=reference.binding.length+reference.instance.length+reference.frames.reduce((n,f)=>n+f.instance.length+f.site.length+64,0)
            +reference.members.reduce((n,key)=>n+key.length+16,0)+origin.site.length+origin.instance.length+origin.frames.reduce((n,f)=>n+f.instance.length+f.site.length+64,0)+256
          if(observations.rows.length>=10000||observations.chars>2*1024*1024){observations.overflow=true;observations.rows=[]}
          else observations.rows.push({origin, binding:reference})
        }
      }
    })
    if(source.bindingOverflow)return undefined
  }
  return index
}

// Observe only values that the normal JSON conversion actually emits.
// Do not traverse getters or read arbitrary properties separately. The
// path describes the serialized selection, not an inferred authored slot.
function serializeObservedObjects(value:unknown,stringify:typeof JSON.stringify,observe:(value:unknown,path:readonly string[],holder:object)=>boolean,canvasProjection:boolean):string|undefined{
  const paths=new WeakMap<object,readonly string[]>()
  let first=true
  return stringify(value,function(this:object,key:string,current:unknown){
    const parent=paths.get(this)
    const path:string[]|undefined=first||parent?[]:undefined
    if(path&&parent){for(let i=0;i<parent.length;i++)path[i]=parent[i]!;path[parent.length]=key}
    first=false
    if(canvasProjection&&explicitDrawingContainers.has(this)&&(current===null||typeof current!=='object')){
      if(!path)throw Error('Missing selected drawing member path')
      return nonDrawableSelectedMember(path)
    }
    const observed=path&&observe(current,path,this)
    if(current===null||typeof current!=='object')return current
    const drawing=canvasProjection?partDrawings.get(current):undefined
    // JSON walks the drawing, but receipts and parentage belong to the Part.
    if(path&&observed)paths.set(drawing??current,path)
    return drawing??current
  })
}
export function serializeTransientGeometry(value:unknown,stringify:typeof JSON.stringify,observe:(object:object,path:readonly string[])=>void,
  expectedPath:readonly string[],target:object,unique=false):string|undefined{
  let matched=0
  const json=serializeObservedObjects(value,stringify,(current,path)=>{
    if(path.length>1024)throw Error('Canvas result exceeds path limit')
    if(current!==null&&typeof current==='object'){
      if(path.length===expectedPath.length&&path.every((key,i)=>key===expectedPath[i])){
        if(current!==target)throw Error('Numeric drag output path has a different object')
        matched++
      }
      else if(unique&&current===target)throw Error('Ambiguous numeric drag output')
      observe(current,path);return true
    }
    return false
  },true)
  if(matched!==1)throw Error('Numeric drag output path was not emitted')
  return json
}
// Only the development Worker observes this identity, while the transaction
// still owns the actual displayed object. Never read it from authored fields.
export function canvasPairOccurrence(value:object,stringify:typeof JSON.stringify):string|undefined {
  const receipt=transaction?.source?.receipts.get(value)
  if(receipt?.splitId===undefined)return undefined
  return stringify([receipt.splitId,receipt.site,receipt.instance,receipt.ordinal,receipt.projection,receipt.pathKind])
}

// Resolve only emitted concrete Part occurrences and the compiler's exact
// named structural slot; matching the actual target object is independent
// of the path. Explicit Part drawing snapshots retain a targeted origin.
function presentationTraversal(source:PresentationRecording,stringify:typeof JSON.stringify){
  const pending=new Map<string,{row:PresentationApplication;ownerPath:readonly string[];path:readonly string[]}[]>()
  const rows:unknown[]=[],census:unknown[]=[]
  let count=0,chars=0
  // Census comes from execution, independently of returned aliases.
  for(const list of source.byInstance.values())for(const row of list){
    const item={site:row.site,owner:row.owner,kind:row.kind,properties:row.properties,order:row.order}
    chars+=stringify(item).length
    if(chars>1024*1024)throw new Error('Style receipt limit exceeded')
    census.push(item)
  }
  return {
    visit(current:object,path:readonly string[],call:ReturnedCall|DerivedOrigin|null|undefined){
      if(call&&'producer' in call){
        let original:ReturnedCall|DerivedOrigin=call
        while('producer' in original)original=original.input
        if(source.byInstance.has(original.frame.instance))throw new Error('Style on transformed Part is not yet certified')
      }
      if(call&&'frame' in call){
        for(const row of source.byInstance.get(call.frame.instance)??[]){
          const absolute=[...path,...row.path],key=stringify(absolute)
          if(++count>10000||absolute.length>1024)throw new Error('Style projection limit exceeded')
          const group=pending.get(key)??[]
          group.push({row,ownerPath:path,path:absolute});pending.set(key,group)
        }
      }
      const key=stringify(path),group=pending.get(key)
      if(!group)return
      pending.delete(key)
      const drawing=partDrawings.get(current)
      for(const {row,ownerPath,path:absolute} of group){
        if(current!==row.target&&source.snapshots.get(current)!==row.target&&drawing!==row.target&&(!drawing||source.snapshots.get(drawing)!==row.target))throw new Error('Style target does not match its drawing occurrence')
        const result={site:row.site,owner:row.owner,ownerPath,path:absolute,kind:row.kind,properties:row.properties,order:row.order}
        chars+=stringify(result).length
        if(chars>2*1024*1024)throw new Error('Style receipt limit exceeded')
        rows.push(result)
      }
    },
    finish(){
      if(pending.size)throw new Error('Style target was not emitted')
      return {rows,census}
    }
  }
}

// The JSON holder is the actual parent occurrence. A later alias visits
// the same object again only after the previous subtree has finished.
function returnedTraversal(source:SourceRecording,stringify:typeof JSON.stringify,root:unknown,publication:string){
  const owners:{value:object;owner:number}[]=[]
  const objects=new WeakMap<object,number>()
  // The manifest records actual emitted objects and call frames, not the
  // derived parent labels. The Host independently resolves path ancestry.
  const rows:unknown[]=[],partCensus:string[]=[],bodyCensus:string[]=[]
  const prefix='['+stringify(publication)+',['
  const presentation=source.presentation&&presentationTraversal(source.presentation,stringify)
  let layer=source.layer,layerApplications=layer&&presentationTraversal(layer.applications,stringify)
  const publishedLayers:unknown[]=[]
  let layerChars=0
  let parts=0,nextObject=0,chars=prefix.length+6,overflow=false
  function record(current:object,holder:object,path:readonly string[],kind:string|void){
    if(overflow)return
    const container=owners[path.length-1]
    if(path.length&&container?.value!==holder&&(!container||partDrawings.get(container.value)!==holder)){overflow=true;return}
    const parent=container?.owner??-1
    let call=source.returned.get(current)
    presentation?.visit(current,path,call)
    layerApplications?.visit(current,path,call)
    const layerInfo=layerHandles.get(current)
    if(layerInfo){
      if(!layer&&layerInfo.builtin){layer=source.layer??=newLayerRecording();layerApplications=presentationTraversal(layer.applications,stringify)}
      const id=layerInfo.builtin?DEFAULT_LAYER_ID:layer?.declarations.get(current)?.id
      if(!id)throw Error('Published Layer lacks declaration')
      const row={id,path};layerChars+=stringify(row).length
      if(publishedLayers.length>=10000||layerChars>1024*1024)throw Error('Layer publication limit exceeded')
      publishedLayers.push(row)
    }
    if(call===null||(!path.length&&(current!==root||!call))){overflow=true;return}
    owners[path.length]={value:current,owner:call?parts++:parent}
    if(!call&&!kind)return
    let id=objects.get(current)
    if(id===undefined){id=nextObject++;objects.set(current,id)}
    const frames:SourceFrame[]=[]
    const derived:SourceCoordinate[]=[]
    while(call&&'producer' in call){
      if(derived.length>=128){overflow=true;return}
      derived.push(call.producer)
      call=call.input
    }
    for(let node=call;node;node=node.caller){
      if(frames.length>=128){overflow=true;return}
      frames.push(node.frame)
    }
    frames.reverse()
    // Flatten each step alongside its real enclosing frames so the
    // manifest keeps the same nesting bound as constructed Part rows.
    const evidence=kind||(derived.length?{frames,derived:derived.reverse().map(
      ({site,ordinal,member,frames})=>[site,ordinal,member,...frames]
    )}:frames)
    const observation=stringify([path,id,evidence])
    const row=[path,parent,id,evidence]
    chars+=observation.length+stringify(row).length+2
    if(rows.length>=10000||chars>1024*1024){overflow=true;return}
    if(kind)bodyCensus.push(observation)
    else partCensus.push(observation)
    rows.push(row)
  }
  return {
    visit(current:object,holder:object,path:readonly string[],kind:string|void){
      try{record(current,holder,path,kind)}catch{overflow=true}
    },
    finish(){
      if(overflow||source.partCount>10000){if(presentation||layer)throw new Error('Presentation occurrence proof unavailable');return}
      const style=presentation?.finish(),layers=layer&&layerApplications?{declarations:[...layer.declarations.values()],published:publishedLayers,publishedCensus:layer.publishedCensus,applications:layerApplications.finish()}:undefined
      try{return {rows,census:prefix+partCensus.join(',')+'],['+bodyCensus.join(',')+']'+(layer?','+stringify({declarations:[...layer.declarations.values()].map(d=>d.id),published:layer.publishedCensus,operands:layer.operands}):'')+']',...(style?{style}:{}),...(layers?{layer:layers}:{})}}catch{if(presentation||layer)throw new Error('Presentation occurrence proof unavailable');return}
    }
  }
}
// Calculation-only geometry stays outside the emitted output and Source
// authority. This first lane proves exactly one binding execution and one
// actual direct construction execution, with independent SDK rosters.
function computedBindingReveals(source:SourceRecording,emitted:WeakSet<object>,capture:ComputedBindingCapture,stringify:typeof JSON.stringify):readonly ComputedBindingReveal[]|undefined{
  if(source.disabled||source.bindingOverflow||!source.bindingMode||capture.candidates.length>10000)return
  const candidates=new Map(capture.candidates.map(c=>[c.binding,c])), counts=new Map<string,number>(), calls=new Map<string,number>()
  if(candidates.size!==capture.candidates.length)return
  const sites=new Set<string>()
  for(const row of source.bindings){
    const candidate=candidates.get(row.binding)
    if(!candidate)continue
    counts.set(row.binding,(counts.get(row.binding)??0)+1)
    const origin=source.receipts.get(row.value)
    if('site' in candidate)sites.add(candidate.site)
    else if(origin)sites.add(origin.site)
  }
  for(const [key,count] of source.calls){
    const colon=key.indexOf(':'),site=key.slice(colon+1+Number(key.slice(0,colon)))
    if(sites.has(site))calls.set(site,(calls.get(site)??0)+count)
  }
  const rows:ComputedBindingReveal[]=[],shapeByIdentity=new WeakMap<object,{geometry:CanvasGeometry;producerGeometry:CanvasGeometry;valueJson:string}>()
  let chars=0,segments=0
  try{
    for(const captured of source.bindings){
      const candidate=candidates.get(captured.binding),origin=source.receipts.get(captured.value)
      if(!candidate||!origin||counts.get(captured.binding)!==1||calls.get(origin.site)!==1||captured.ordinal!==0
        ||source.bindingCalls.get(captured.instance.length+':'+captured.instance+captured.binding)!==1
        ||emitted.has(captured.value)||'site' in candidate&&origin.site!==candidate.site||origin.projection!=='result'
        ||origin.instance!==captured.instance||origin.ordinal!==0||origin.member!==undefined||origin.splitId!==undefined
        ||stringify(origin.frames)!==stringify(captured.frames))continue
      let shape=shapeByIdentity.get(captured.value)
      if(!shape){
        const producer=source.computedWitnesses?.get(captured.value)
        if(!producer||producer.origin!==origin)continue
        const producerGeometry=producer.geometry(captured.value,[],false),geometry=capture.geometry(captured.value,[]),valueJson=stringify(captured.value)
        if(!geometry||!producerGeometry||stringify(geometry)!==stringify(producerGeometry)||typeof valueJson!=='string')continue
        shape={geometry,producerGeometry,valueJson};shapeByIdentity.set(captured.value,shape)
      }
      const {geometry,producerGeometry,valueJson}=shape
      if((geometry.kind==='point')!==(candidate.kind==='point'))continue
      const row:ComputedBindingReveal={binding:captured.binding,instance:captured.instance,ordinal:captured.ordinal,frames:captured.frames,bindingCount:1,callCount:1,origin,valueJson,geometry,producerGeometry}
      chars+=stringify(row).length
      segments+='segments' in geometry?geometry.segments.length:1
      if(rows.length>=10000||chars>2*1024*1024||segments>10000)return
      rows.push(row)
    }
  }catch{return}
  return rows
}

// Target-only recording. No drawing traversal or projection is performed.
// The worker passes the actual single object read from the sealed memo.
export function captureColdComputedPoint(value:object,candidate:ComputedBindingCandidate,geometry:ComputedBindingCapture['geometry']){
  const source=transaction?.source
  if(!source||source.disabled||source.usesOverflow||source.inspectionsOverflow||candidate.kind!=='point'||!('site' in candidate))throw Error('Missing cold probe source recording')
  const matches=source.bindings.filter(row=>row.binding===candidate.binding)
  if(matches.length!==1||matches[0]!.value!==value)throw Error('Wrong cold probe binding identity')
  const result=computedBindingReveals(source,new WeakSet(),{candidates:[candidate],geometry},JSON.stringify)
  if(result?.length!==1)throw Error('Missing independent cold probe geometry')
  return {computed:result[0]!,inputs:source.uses.slice(),inspections:source.inspections.slice()}
}

export function serializeSourceResult(value:unknown,stringify:typeof JSON.stringify,observe?:(value:object,path:readonly string[])=>string|void,leaves?:BindingLeaves,publication?:string,canvasProjection=publication!==undefined,computed?:ComputedBindingCapture,captureObservedBindings=false): {observedBindings?:readonly SourceBindingObservation[];returned?:unknown;computedBindings?:readonly ComputedBindingReveal[];json:string|undefined;pairPaths:readonly string[];outputs:readonly SourceOutput[];uses:readonly SourceUse[];inspections?:readonly SourceInspection[];bindingInspections?:readonly BindingInspection[];offsetWarnings?:readonly string[];offsetInvocations?:readonly SourceOccurrence[];betweenInvocations?:readonly SourceOccurrence[];endpointInvocations?:readonly SourceOccurrence[];spreadAngleInvocations?:readonly SpreadAngleInvocation[];polarLineInvocations?:readonly SourceOccurrence[]} {
  const source=transaction?.source
  if(!source)throw new Error('Source evaluation is not active')
  const traversal=canvasProjection&&source.bindingMode&&observe&&publication?returnedTraversal(source,stringify,value,publication):undefined
  const observations:BindingObservationCapture|undefined=captureObservedBindings?{rows:[],chars:0,overflow:false}:undefined
  const indexed=bindingIndex(source,leaves,observations)
  const outputs:SourceOutput[]=[]
  const emitted=computed?new WeakSet<object>():undefined
  const pairPaths:string[]=[]
  let chars=0,outputBindingChars=0
  const json=serializeObservedObjects(value,stringify,(current,path,holder)=>{
    if(path.length>1024)source.disabled=true
    if((!source.disabled||observe)&&current!==null&&typeof current==='object'){
      if(observe){
        if(path.length>1024)throw new Error('Canvas result exceeds path limit')
        const kind=observe(current,path)
        if(kind)emitted?.add(current)
        traversal?.visit(current,holder,path,kind)
      }
      const receipt=source.disabled?undefined:source.receipts.get(current)
      if(receipt){
        chars+=receipt.instance.length+receipt.site.length+receipt.frames.reduce((n,frame)=>n+frame.instance.length+frame.site.length,0)+path.reduce((n,k)=>n+k.length,0)
        if(outputs.length>=10000||chars>2*1024*1024)source.disabled=true
        else {
          const bindings=captureObservedBindings?undefined:indexed?.get(current)
          // Count copied receipt bytes for each rendered alias independently.
          if(bindings)outputBindingChars+=bindings.reduce((n,b)=>n+b.binding.length+b.instance.length+b.frames.reduce((m,f)=>m+f.instance.length+f.site.length,0)+b.members.reduce((m,k)=>m+k.length,0),0)
          if(outputBindingChars>2*1024*1024)source.bindingOverflow=true
          // Snapshot the live object's occurrence at the JSON traversal boundary.
          // Keep aliases distinct and independent of mutable transport output records.
          if(receipt.splitId!==undefined)pairPaths.push(stringify([path,receipt.splitId,receipt.site,receipt.instance,receipt.ordinal,receipt.projection]))
          outputs.push({...receipt,path,...(bindings&&!source.bindingOverflow?{bindings}:{})})
        }
      }
      return true
    }
    return false
  },canvasProjection)
  // Proposal queries retain only the uses. Preserve the independently
  // counted site total so dropping the final instance cannot shorten proof.
  const totals=new Map<string,number>()
  for(const {site} of source.invocationCensuses.endpoint.values)totals.set(site,(totals.get(site)??0)+1)
  for(const {site} of source.invocationCensuses.transform.values)totals.set(site,(totals.get(site)??0)+1)
  includeEmptyTransforms(source,source.uses,totals)
  includeEmptyTransforms(source,source.inspections)
  const uses=totals.size?source.uses.map(use=>totals.has(use.target.site)?{...use,invocationCount:totals.get(use.target.site)!}:use):source.uses
  if((source.presentation||source.layer)&&(!traversal||source.disabled))throw new Error('Presentation occurrence proof unavailable')
  const computedBindings=computed&&emitted&&(publication||computed.publication)&&(!publication||!computed.publication||publication===computed.publication)?computedBindingReveals(source,emitted,computed,stringify):undefined
  return {json,...(observations&&indexed&&!source.disabled&&!source.bindingOverflow&&!observations.overflow?{observedBindings:observations.rows}:{}),...(computedBindings?.length?{computedBindings}:{}),returned:source.disabled?undefined:traversal?.finish(),...(spreadAngleCaptureActive()&&source.spreadAngles.values.length?{spreadAngleInvocations:source.spreadAngles.values.slice()}:{}),pairPaths:source.disabled?[]:pairPaths,...(source.bindingMode&&!source.disabled&&!source.invocationCensuses.endpoint.overflow?{endpointInvocations:source.invocationCensuses.endpoint.values}:{}),...(source.bindingMode&&!source.disabled&&!source.invocationCensuses.offset.overflow?{offsetInvocations:source.invocationCensuses.offset.values}:{}),...(source.bindingMode&&!source.disabled&&!source.invocationCensuses.between.overflow?{betweenInvocations:source.invocationCensuses.between.values}:{}),...(source.bindingMode&&!source.disabled&&!source.invocationCensuses.polarLine.overflow?{polarLineInvocations:source.invocationCensuses.polarLine.values}:{}),...(source.bindingMode&&source.offsetWarnings.length?{offsetWarnings:source.offsetWarnings}:{}),outputs:source.disabled?[]:source.bindingOverflow?outputs.map(output=>{const unbound={...output};delete unbound.bindings;return unbound}):outputs,uses:source.disabled||source.usesOverflow?[]:uses,...(source.bindingMode&&!source.disabled&&!source.inspectionsOverflow?{inspections:source.inspections}:{}),...(source.bindingMode&&!source.disabled&&!source.bindingInspectionsOverflow?{bindingInspections:source.bindingInspections}:{})}
}

// A deferred initializer belongs to the lexical producer, even after draw
// returned. Keep the real frame objects (including ReturnedCall ancestry)
// and share the transaction's counters. Never revive a retired generation.
export function captureSourceProducer(){
  const owner=transaction
  if(!owner?.source||owner.source.disabled)throw Error('Selective evaluation requires source recording')
  const frames=owner.stack.slice()
  return function restore<T>(read:()=>T):T{
    if(transaction!==owner||!sourceRecordingActive())throw Error('Stale selective producer')
    const previous=owner.stack
    owner.stack=frames.slice()
    try{return read()}finally{owner.stack=previous}
  }
}
// Only demand.call invokes this, after the ordinary path triples and extras.
// A pair center records its owning path ID as well as its own object ID.
// This combination is deliberately not an ordinary Source projection.
export function recordSelectiveCenter(path:object,center:object){
  const source=transaction!.source!
  const owner=source.receipts.get(path)
  if(owner?.pathKind!=='arc'||source.receipts.has(center))throw Error('Invalid selective arc center')
  const pair=owner.splitId!==undefined
  source.receipts.set(center,{...owner,projection:'center',...(pair?{member:owner.splitId!,splitId:source.splitObjects++}:{})})
}
export function selectiveUseCount(){
  return transaction!.source!.uses.length
}
// Pin the consumed range before serialization, including same-kind aliases
// and the side of a single Point extraction boundary.
export function selectiveOperands(first:number){
  return transaction!.source!.uses.slice(first).map(({role,input,cornerArguments})=>
    JSON.stringify([role,input?.instance,input?.site,input?.projection,input?.splitId,cornerArguments]))
}
export function selectiveOrigin(value:unknown,first:number){
  const source=transaction!.source!
  // A scalar has no object identity. Its first captured operand belongs
  // to this invocation only, after all deferred arguments were forced.
  if(typeof value==='number'){
    const target=source.uses[first]?.target
    return target?.projection==='scalar'?target:undefined
  }
  return value&&typeof value==='object'?source.receipts.get(value):undefined
}
export function selectiveInstance(){
  return currentFrame()?.instance??'entry'
}
export function selectiveFrame(value:object){
  const call=transaction?.source?.returned.get(value)
  if(!call||!('frame' in call))throw Error('Missing selective Part occurrence')
  return call.frame
}
export function selectiveCensus(){
  const source=transaction?.source
  if(!source||source.disabled||source.usesOverflow||source.spreadAngles.overflow)throw Error('Incomplete selective source census')
  // Each genuine Layer declaration reserves one source coordinate but
  // performs no native construction. Keep that independent metadata
  // census explicit; the demand owner checks both counts separately.
  const layerDeclarations=source.layer?.declarations.size??0
  return {constructions:source.recorded-layerDeclarations-source.collectionExtra,layerDeclarations,collectionExtra:source.collectionExtra,parts:source.partCount,angles:source.spreadAngles.values.slice()}
}
