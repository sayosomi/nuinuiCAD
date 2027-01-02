import { createDemand } from './demand.ts'
import { namedTargetMembers, normalizeNamedTarget } from './named-target.ts'
import type { CornerArguments, InspectionValue } from './part-reuse.ts'
import { discardPacket, bindNativePath, bindNativePaths, bindPathCustody, bindOrdinaryPathCertificate, ordinaryPathCertificate, discardUnownedOrdinaryCertificate, requireNativePathStore, discardUnownedNativePath, nativeOffsetRetention, nativeRequiredRetention, nativePathReference, construct, finite, objectRecord, requireGeometryWasm, sameNativeValue } from './binding.ts'
import { type StationGeometry, expressionStepActive, stationDragActive, tangentDragActive, recordPathInspections, rememberStationGeometry, beginCollectionSource, sourceRecordingActive, partDrawings, explicitDrawingContainers, groups, bezierDragActive, polarDragActive, recordNumericDragPoint, allocatePartDefinition, evaluateReusablePart, markPartValue, recordSourceGeometry, recordOffsetWarnings, recordGeometryInvocation, recordPairGeometry, recordSelectiveCenter, recordPresentationApplication, rememberPresentationSnapshot, transientPresentationActive, recordSourceBinding, recordSourceUses, sourceCaptureActive, sourceInspectionActive, recordSourceInspections, recordOperandSourceInspections, recordScalarInvocation, spreadAngleCaptureActive, bindingInspectionActive, recordBindingInspection, recordComputedGeometryProducer, layerHandles, recordLayerDeclaration, captureLayerOperand, recordLayerApplication } from './part-reuse.ts'

const pointKind: unique symbol = Symbol('point')
const partKind: unique symbol = Symbol('part')
const canvasKind: unique symbol = Symbol('canvas')
export type Point = Readonly<{ x: number; y: number; [pointKind]: true }>
// Placeholder calls are recognized by the Canvas compiler. A normal
// execution must never treat an unfinished reference as real geometry.
export const pick = Object.freeze({
  point(): Point { throw new Error('Unassigned point reference. Select pick.point() on Canvas.') },
  path(): Path { throw new Error('Unassigned path reference. Select pick.path() on Canvas.') }
})
type PathBase<K extends string> = Readonly<{
  start: Point
  end: Point
  length: number
  // Measured directions from the native tangent convention. A degenerate
  // segment has no direction, not a fabricated zero.
  startAngleDeg: number | undefined
  endAngleDeg: number | undefined
  kind: K
}>
export type Segment = PathBase<'segment'>
export type Bezier = PathBase<'bezier'>
export type Polyline = PathBase<'polyline'> & Readonly<{closed:boolean}>
export type PolylineOptions = Readonly<{closed?:boolean}>
export type PolylineInput = Readonly<{points:readonly Point[]}> & PolylineOptions
export type JoinedPath = PathBase<'joinedPath'> & Readonly<{closed:boolean}>
export type OffsetPath = PathBase<'offsetLine'> & Readonly<{closed:boolean;warnings:readonly string[]}>
export type Path = Segment | Bezier | Arc | Polyline | JoinedPath | OffsetPath
// Ordered typed Source choices. The SDK types and editor share this owner.
const pathEndpoints = Object.freeze(['start','end'] as const)
const offsetSides = Object.freeze(['right','left'] as const)
const curveSides = Object.freeze(['convex','concave'] as const)
const tangentKinds = Object.freeze(['external','internal'] as const)
const tangentSides = Object.freeze(['left','right'] as const)
const arcDirections = Object.freeze(['counterclockwise','clockwise'] as const)
const lineTypes = Object.freeze(['solid','dashed','dotted'] as const)
const themeColors = Object.freeze(['foreground','muted','accent','info','warning','error'] as const)
const fillColors = Object.freeze([...themeColors,'none'] as const)
const booleanChoices = Object.freeze([false,true] as const)
export const finiteStepChoices = Object.freeze({pathEndpoints,offsetSides,curveSides,tangentKinds,tangentSides,arcDirections,lineTypes,themeColors,fillColors,booleanChoices})
export type OffsetLineOptions = Readonly<{side?:typeof offsetSides[number];closed?:boolean;suppressTrimWarnings?:boolean}>
export type OffsetLineInput = Readonly<{sources:readonly Path[];distance:number}> & OffsetLineOptions
export type JoinOptions = Readonly<{closed?:boolean}>
export type JoinInput = Readonly<{paths:readonly Path[]}> & JoinOptions
export type PathEndpoint = typeof pathEndpoints[number]
type SplitKind<P extends Path> = P extends Segment ? Segment : P extends Bezier ? Bezier : P extends Arc ? Arc : P extends Polyline ? Polyline : P extends JoinedPath ? JoinedPath : P extends OffsetPath ? OffsetPath : Path
export type SplitResult<P extends Path=Path> = Readonly<{near:SplitKind<P>;far:SplitKind<P>}>
export type SplitInput<P extends Path=Path> = Readonly<{source:P;at:Point}>
export type ExtractBoundary = Point | PathEndpoint
export type ExtractStation = Readonly<{segmentIndex:number;t:number}>
export type ExtractionStations = Readonly<{left:ExtractStation;right:ExtractStation}>
export type ExtractedPath = JoinedPath & Readonly<{extractionStations:ExtractionStations}>
export type ExtractInput<L extends ExtractBoundary=ExtractBoundary,R extends ExtractBoundary=ExtractBoundary> = Readonly<{source:Path;left:L;right:R}>
export type OnLineOptions = Readonly<{from?:PathEndpoint} & ({distance:number;ratio?:never}|{ratio:number;distance?:never})>
export type OnLineInput = Readonly<{path:Path}> & OnLineOptions
export type IntersectionOptions = Readonly<{index?:number;extensions?:boolean}>
export type IntersectionInput = Readonly<{line1:Path;line2:Path}> & IntersectionOptions
export type BezierFeatureOptions = Readonly<{segmentIndex?:number}>
export type BezierExtremeOptions = Readonly<{direction:number}> & BezierFeatureOptions
export type BezierExtremeInput = Readonly<{source:Path}> & BezierExtremeOptions
export type BezierBulgeInput = Readonly<{source:Path}> & BezierFeatureOptions
export type CurveSide = typeof curveSides[number]
export type TangentOffsetOptions = Readonly<{distance:number} & ({angle?:number;curveSide?:never}|{curveSide:CurveSide;angle?:never})>
export type TangentOffsetInput = Readonly<{line:Path;base:Point}> & TangentOffsetOptions
export type TangentKind = typeof tangentKinds[number]
export type TangentSide = typeof tangentSides[number]
export type CommonTangentOptions = Readonly<{kind:TangentKind;side:TangentSide}>
export type CommonTangentInput = Readonly<{first:Path;second:Path}> & CommonTangentOptions
export type ArcDirection = typeof arcDirections[number]
export type Arc = PathBase<'arc'> & Readonly<{
  center:Point;radius:number;sweepAngleDeg:number;direction:ArcDirection
  startRadiusAngleDeg:number|undefined;endRadiusAngleDeg:number|undefined
}>
export type ArcOptions = Readonly<{startAngle?:number;endAngle?:number;direction?:ArcDirection}>
export type ArcInput = Readonly<{center:Point;radius:number}> & ArcOptions
export type ThroughOptions = Readonly<{startAngle?:number;endAngle?:number}>
export type ThroughInput = Readonly<{point1:Point;point2:Point;point3:Point}> & ThroughOptions

export type PointInput = Readonly<{
  /** Horizontal coordinate in mm, positive right. */
  x: number
  /** Vertical coordinate in mm, positive up. */
  y: number
}>
export type OffsetInput = Readonly<{
  /** Reference point to move from. */
  from: Point
  /** Horizontal displacement in mm, positive right. */
  dx: number
  /** Vertical displacement in mm, positive up. */
  dy: number
}>
export type PolarInput = Readonly<{
  /** Reference point to move from. */
  from: Point
  /** Direction in degrees: 0 right (+X), 90 up (+Y), increasing counterclockwise. */
  angle: number
  /** Signed displacement in mm along the angle. */
  distance: number
}>
/** Choose either a signed distance in mm from start towards end or a ratio along that vector. */
export type BetweenOptions = Readonly<{distance:number;ratio?:never}|{ratio:number;distance?:never}>
export type BetweenInput = Readonly<{start:Point;end:Point}> & BetweenOptions
export type PolarLineInput = Readonly<{
  /** Starting Point. */
  start:Point
  /** Direction in Y-up degrees. */
  angle:number
  /** Signed distance in mm along the angle. */
  length:number
}>
export type SegmentInput = Readonly<{
  /** Starting endpoint. */
  start: Point
  /** Ending endpoint. */
  end: Point
}>
export type Knot = Readonly<{
  /** Intermediate point on the curve, in traversal order. */
  point: Point
  /** Forward tangent angle in Y-up degrees, counterclockwise from +X. */
  angle: number
  /** Incoming handle length in mm, opposite the forward angle for positive length. */
  incoming: number
  /** Outgoing handle length in mm, along the forward angle for positive length. */
  outgoing: number
}>
export type BezierInput = Readonly<{
  /** Starting endpoint. */
  start: Point
  /** Forward tangent direction at the start in Y-up degrees, counterclockwise from +X. */
  startAngle: number
  /** Start handle length in mm, along startAngle for positive length. */
  startLength: number
  /** Optional intermediate knots, ordered from start to end. Omit for one cubic. */
  intermediates?: readonly Knot[]
  /** Ending endpoint. */
  end: Point
  /** Forward tangent direction at the end in Y-up degrees. A positive end handle points 180 degrees opposite this angle. */
  endAngle: number
  /** End handle length in mm (negative reverses the handle direction). */
  endLength: number
}>
/** Handle parameters for a Bezier whose endpoints are positional arguments. */
export type BezierOptions = Omit<BezierInput, 'start' | 'end'>
// Keep extra keys (including duplicate endpoints on a variable) out of the
// mixed call without exposing never-valued endpoint suggestions to the editor.
// keyof a union contains only its common keys; inspect each member so an
// invalid key cannot disappear behind a value typed as a union.
type MemberKeys<T> = T extends unknown ? keyof T : never
// Infer O solely from the actual argument, then check its keys. Otherwise
// the base options constituent of an intersection can win inference. Keep
// the base options in the check for contextual completion and documentation.
type CheckedBezierOptions<O extends BezierOptions> = O & NoInfer<BezierOptions & Record<Exclude<MemberKeys<O>, keyof BezierOptions>, never>>
type CheckedAngularOptions<O, Base> = O & NoInfer<Base & Record<Exclude<MemberKeys<O>, keyof Base>, never>>
export type Part<O extends object> = Readonly<O> & Readonly<{ [partKind]: true }>

const points = new WeakSet<object>()
const paths = new WeakSet<object>()
function makePoint(x: unknown, y: unknown): Point {
  const p = Object.freeze({ x: finite(x, 'x'), y: finite(y, 'y'), [pointKind]: true as const })
  points.add(p)
  return markPartValue(p)
}
type ConsumedInput={role:string;value:Point|Path|number|boolean|ArcDirection|PathEndpoint|TangentKind|TangentSide|CurveSide}
const tangentDirections=new WeakMap<object,number>()
const polarInputs=new WeakMap<object,import('./part-reuse.ts').PolarEvidence>()
const consumedInputs=new WeakMap<object,readonly ConsumedInput[]>()
const endpointPolylineInputs=new WeakMap<object,readonly Path[]>()
function captureInputs():ConsumedInput[]|undefined{return sourceCaptureActive()||sourceInspectionActive()?[]:undefined}
function retainInputs<T extends object>(result:T,inputs:ConsumedInput[]|undefined):T{
  if(inputs?.length)consumedInputs.set(result,inputs)
  return result
}
function measuredNumber(value:unknown,role:string,inputs?:ConsumedInput[],label=role):number{
  const number=finite(value,label)
  if(inputs&&(sourceInspectionActive()||expressionStepActive()||bezierDragActive()||stationDragActive()||tangentDragActive()))inputs.push({role,value:number})
  return number
}
function inspectionPoint(point:Point):{x:number;y:number}{return {x:point.x,y:point.y}}
function inspectionValue(value:Point|Path|number|boolean|ArcDirection|PathEndpoint|TangentKind|TangentSide|CurveSide):InspectionValue{
  if(typeof value==='string')return {kind:'choice',value}
  if(typeof value==='number')return {kind:'number',value}
  if(typeof value==='boolean')return {kind:'boolean',value}
  if(points.has(value))return {kind:'point',point:inspectionPoint(value as Point)}
  const path=value as Path
  const arc=path.kind==='arc'?path as Arc:undefined
  return {kind:'path',pathKind:path.kind,start:inspectionPoint(path.start),end:inspectionPoint(path.end),length:path.length,
    ...(path.startAngleDeg===undefined?{}:{startAngleDeg:path.startAngleDeg}),
    ...(path.endAngleDeg===undefined?{}:{endAngleDeg:path.endAngleDeg}),
    ...(arc?{center:inspectionPoint(arc.center),radius:arc.radius,sweepAngleDeg:arc.sweepAngleDeg,
      direction:arc.direction,...(arc.startRadiusAngleDeg===undefined?{}:{startRadiusAngleDeg:arc.startRadiusAngleDeg}),
      ...(arc.endRadiusAngleDeg===undefined?{}:{endRadiusAngleDeg:arc.endRadiusAngleDeg})}:{})}
}
function tuple(p: unknown,inputs?:ConsumedInput[],role?:string): [number, number] {
  if (typeof p !== 'object' || p === null || !points.has(p)) {
    throw new TypeError('Expected a constructed Point')
  }
  const point = p as Point
  if(inputs&&role)inputs.push({role,value:point})
  return [point.x, point.y]
}
function pointFromPair(value: unknown): Point {
  if (!Array.isArray(value) || value.length !== 2) throw new Error('Invalid WASM coordinate pair')
  return makePoint(value[0], value[1])
}
function pointResult(value: unknown): Point {
  return pointFromPair(objectRecord(value, ['point']).point)
}
function direction(value: unknown): number | undefined {
  return value === null ? undefined : finite(value, 'tangent direction')
}
function pathResult<K extends Segment['kind']|Bezier['kind']>(kind: K, value: Record<string, unknown>) {
  const path = Object.freeze({
    kind,
    start: pointFromPair(value.start),
    end: pointFromPair(value.end),
    length: finite(value.length, 'length'),
    startAngleDeg: direction(value.startTangentAngle),
    endAngleDeg: direction(value.endTangentAngle),
  })
  paths.add(path)
  return markPartValue(path)
}

// Named and positional calls have one canonical SDK input per construction.
// Positional role order is explicit here and matches the published overload.
function namedOrPositional(input: unknown, rest: readonly unknown[], keys: readonly string[]): Record<string, unknown> {
  if (rest.length === 0) return objectRecord(input, keys)
  if (rest.length !== keys.length - 1) throw new TypeError(`Expected one named object or ${keys.length} positional arguments`)
  const record: Record<string, unknown> = {}
  for (let i = 0; i < keys.length; i++) record[keys[i]!] = i === 0 ? input : rest[i - 1]
  return record
}

/** Author-supplied Source Step metadata; ordinary TypeScript evaluation
 * returns the original number (including signed zero) without clamping. */
export type NumericOptions = Readonly<
  { step: number; min?: number; max?: number } |
  { step?: number; min: number; max?: number } |
  { step?: number; min?: number; max: number }
>
export function numeric(value:number,options:NumericOptions):number{void options;return value}

/** Create a coordinate point in the Y-up drafting plane.
 * @param x Horizontal coordinate in mm, positive right.
 * @param y Vertical coordinate in mm, positive up.
 */
export function point(x: number, y: number): Point
/** Create a coordinate point with named x/y coordinates in mm, Y-up.
 * @param input Horizontal x and vertical y coordinates in mm.
 */
export function point(input: PointInput): Point
export function point(input: unknown, ...rest: unknown[]): Point {
  const o = namedOrPositional(input, rest, ['x', 'y'])
  const inputs=expressionStepActive()?[]:captureInputs()
  return retainInputs(pointResult(construct('point', { x: measuredNumber(o.x,'x',inputs), y: measuredNumber(o.y,'y',inputs) })),inputs)
}
/** Construct a point offset from another point.
 * @param from Reference point to move from.
 * @param dx Horizontal displacement in mm, positive right.
 * @param dy Vertical displacement in mm, positive up.
 */
export function offset(from: Point, dx: number, dy: number): Point
/** Construct a point from named reference and displacements in mm, Y-up.
 * @param input Reference point and horizontal/vertical displacements in mm.
 */
export function offset(input: OffsetInput): Point
export function offset(input: unknown, ...rest: unknown[]): Point {
  const o = namedOrPositional(input, rest, ['from', 'dx', 'dy'])
  const inputs=expressionStepActive()?[]:captureInputs()
  return retainInputs(pointResult(construct('offset', { from: tuple(o.from,inputs,'from'), dx: measuredNumber(o.dx,'dx',inputs), dy: measuredNumber(o.dy,'dy',inputs) })),inputs)
}
/** Construct a point from an angle and signed distance.
 * @param from Reference point to move from.
 * @param angle Direction in degrees: 0 right, 90 up, increasing counterclockwise from +X.
 * @param distance Signed displacement in mm along the angle.
 */
export function polar(from: Point, angle: number, distance: number): Point
/** Construct a point using named reference, Y-up angle in degrees and distance in mm.
 * @param input Reference point, direction and signed displacement.
 */
export function polar(input: PolarInput): Point
export function polar(input: unknown, ...rest: unknown[]): Point {
  const o = namedOrPositional(input, rest, ['from', 'angle', 'distance'])
  const inputs=expressionStepActive()?[]:captureInputs()
  const from=tuple(o.from,inputs,'from'),angle=measuredNumber(o.angle,'angle',inputs),distance=measuredNumber(o.distance,'distance',inputs)
  const result=pointResult(construct('polar',{from,angle,distance}))
  if(polarDragActive())polarInputs.set(result,{from:{x:from[0],y:from[1]},angle,distance})
  return retainInputs(result,inputs)
}
function betweenArguments(input:unknown,rest:readonly unknown[]){
  const named=rest.length===0
  if(!named&&rest.length!==2)throw new TypeError('Expected two Points and between options or one named object')
  const o=named?objectRecord(input,['start','end'],['distance','ratio']):objectRecord(rest[1],[],['distance','ratio'])
  const distance=Object.hasOwn(o,'distance'),ratio=Object.hasOwn(o,'ratio')
  if(distance===ratio)throw new TypeError('Specify exactly one of distance or ratio')
  const kind=distance?'distance' as const:'ratio' as const
  return {start:named?o.start:input,end:named?o.end:rest[0],kind,value:o[kind]}
}
/** Construct a point by signed distance or ratio from start towards end. */
export function between<O extends object & BetweenOptions>(start:Point,end:Point,options:CheckedAngularOptions<O,BetweenOptions>):Point
export function between(input:BetweenInput):Point
export function between(input:unknown,...rest:unknown[]):Point {
  const args=betweenArguments(input,rest)
  const inputs=stationDragActive()?[]:captureInputs()
  const start=tuple(args.start,inputs,'start'),end=tuple(args.end,inputs,'end')
  const value=measuredNumber(args.value,args.kind,inputs)
  return retainInputs(pointResult(construct('between',{start,end,placement:{kind:args.kind,value}})),inputs)
}
// Keep the actual authored constructor receipt without a native allocation
// on the ordinary drawing path. The first operation needing native custody
// replays that exact construction and proves its existing canonical output.
type LazySplitOrigin=Readonly<{source:Path;at:readonly number[];near:WeakRef<Path>;far:WeakRef<Path>}>
type DirectOrdinaryOrigin = Readonly<{kind:'primitive';construction:object;owners?:readonly Path[]}|{kind:'bezier';operation:object}|{kind:'join';paths:readonly Path[];closed:boolean}|
  {kind:'reverse';source:Path}|{kind:'extract';source:Path;left:object;right:object}|{kind:'split';pair:LazySplitOrigin}>
// Preserve the certified contour when display primitives or public tangent
// angles cannot reproduce every native field exactly.
const exactOrdinaryContours=new WeakMap<Path,object>()
function certifiedContour(path:Path):object{
  return exactOrdinaryContours.get(path)??canonicalPath(path)
}
const directOrdinaryOrigins=new WeakMap<Path,DirectOrdinaryOrigin>()
function recordDirectOrdinaryOrigin<P extends Path>(path:P,origin:DirectOrdinaryOrigin):P{
  directOrdinaryOrigins.set(path,origin)
  return path
}
export function ensureOrdinaryPathCertificate(path:Path):object{
  const existing=ordinaryPathCertificate(path)
  if(existing)return existing
  const origin=directOrdinaryOrigins.get(path)
  if(!origin)throw Error('Native ordinary path provenance unavailable')
  requireNativePathStore()
  if(origin.kind==='split'){certifyLazySplit(origin.pair);return ordinaryPathCertificate(path)!}
  let dual=false
  let result:unknown,verify:(certificate:unknown,canonical:object)=>unknown
  if(origin.kind==='primitive'){
    result=construct('certifiedPrimitive',{construction:origin.construction})
    verify=(certificate,path)=>construct('verifyCertifiedPrimitive',{construction:origin.construction,certificate,path})
  }else if(origin.kind==='bezier'){
    result=construct('bezierProcess',{operation:origin.operation})
    verify=(certificate,path)=>construct('bezierVerify',{operation:origin.operation,certificate,path})
  }else if(origin.kind==='reverse'||origin.kind==='extract'){
    const derived=ordinaryOperation(origin.source,origin.kind,origin.kind==='extract'?{left:origin.left,right:origin.right}:{})
    dual=origin.source.kind==='joinedPath'
    result=construct(derived.process,{operation:derived.operation,...(dual?{legacy:[canonicalPath(origin.source)]}:{})})
    verify=(certificate,canonical)=>{
      const stations=origin.kind==='extract'?{extractionStations:(path as ExtractedPath).extractionStations}:{}
      return construct(derived.verify,dual?
        {operation:derived.operation,...result as object,legacy:{path:canonical,...stations}}:
        {operation:derived.operation,certificate,path:canonical,...stations})
    }
  }else if(origin.paths.some(p=>p.kind==='joinedPath'||ordinaryPathCertificate(p))){
    const operation={kind:'join',paths:origin.paths.map(p=>(p.kind==='joinedPath'||ordinaryPathCertificate(p))?ordinaryOperand(p):{path:canonicalPath(p)}),closed:origin.closed}
    dual=true
    result=construct('ordinaryDerive',{operation,legacy:origin.paths.map(canonicalPath)})
    verify=(_certificate,path)=>construct('ordinaryVerifyDerived',{operation,...result as object,legacy:{path}})
  }else{
    const values=origin.paths.map(canonicalPath),closed=origin.closed
    result=construct('join',{paths:values,closed,certificate:'ordinary'})
    verify=(certificate,path)=>construct('ordinaryVerifyJoin',{paths:values,closed,certificate,path})
  }
  const certificate=result&&typeof result==='object'?(result as Record<string,unknown>).certificate:undefined
  try{
    const receipt=objectRecord(result,['path','certificate'],origin.kind==='extract'?['extractionStations']:[])
    objectRecord(verify(certificate,canonicalPath(path)),[])
    bindOrdinaryPathCertificate(path,certificate)
    if(dual)exactOrdinaryContours.set(path,receipt.path as object)
    directOrdinaryOrigins.delete(path)
    return ordinaryPathCertificate(path)!
  }catch(error){
    try{discardUnownedOrdinaryCertificate(certificate)}catch{/* Preserve exact receipt failure. */}
    throw error
  }
}
const pathFields = ['start', 'end', 'length', 'startAngle', 'endAngle', 'startTangentAngle', 'endTangentAngle'] as const
/** Construct a straight segment from start to end, measured in mm.
 * @param start Starting endpoint.
 * @param end Ending endpoint.
 */
export function segment(start: Point, end: Point): Segment
/** Construct a straight segment using named endpoints, measured in mm.
 * @param input Starting and ending endpoints.
 */
export function segment(input: SegmentInput): Segment
export function segment(input: unknown, ...rest: unknown[]): Segment {
  const o = namedOrPositional(input, rest, ['start', 'end'])
  const inputs=captureInputs()
  const args={start:tuple(o.start,inputs,'start'),end:tuple(o.end,inputs,'end')}
  return retainInputs(recordDirectOrdinaryOrigin(pathResult('segment',objectRecord(construct('segment',args),pathFields)),{kind:'primitive',construction:{op:'segment',...args}}),inputs)
}

/** Construct a straight segment from a Point, Y-up angle and signed length. */
export function polarLine(start:Point,angle:number,length:number):Segment
export function polarLine(input:PolarLineInput):Segment
export function polarLine(input:unknown,...rest:unknown[]):Segment{
  const o=namedOrPositional(input,rest,['start','angle','length'])
  const inputs=captureInputs()
  const args={start:tuple(o.start,inputs,'start'),angle:measuredNumber(o.angle,'angle',inputs),length:measuredNumber(o.length,'length',inputs)}
  return retainInputs(recordDirectOrdinaryOrigin(pathResult('segment',objectRecord(construct('polarLine',args),pathFields)),{kind:'primitive',construction:{op:'polarLine',...args}}),inputs)
}

type Cubic = Readonly<{ start: Point; control1: Point; control2: Point; end: Point }>
type BezierEvidence = Readonly<{ joins: readonly Point[]; segments: readonly Cubic[] }>
const bezierEvidence = new WeakMap<Bezier, BezierEvidence>()
function objectPoint(value: unknown): Point {
  const o = objectRecord(value, ['x', 'y'])
  return makePoint(o.x, o.y)
}

/** Construct a cubic or multi-knot Bezier with positional endpoints and named handle options.
 * @param start Starting endpoint.
 * @param end Ending endpoint.
 * @param options Forward handle angles in Y-up degrees, handle lengths in mm and optional intermediate knots.
 */
export function bezier<O extends BezierOptions>(start: Point, end: Point, options: CheckedBezierOptions<O>): Bezier
/** Construct a cubic or multi-knot Bezier with all inputs named.
 * @param input Endpoints, forward handle angles in Y-up degrees, handle lengths in mm, optional intermediate knots.
 */
export function bezier(input: BezierInput): Bezier
export function bezier(input: unknown, ...rest: unknown[]): Bezier {
  const named = rest.length === 0
  if (!named && rest.length !== 2) throw new TypeError('Expected one named object or start, end, and options')
  const handleKeys = ['startAngle', 'startLength', 'endAngle', 'endLength']
  const o = named
    ? objectRecord(input, ['start', 'startAngle', 'startLength', 'end', 'endAngle', 'endLength'], ['intermediates'])
    : objectRecord(rest[1], handleKeys, ['intermediates'])
  const knots = Object.hasOwn(o, 'intermediates') ? o.intermediates : []
  if (!Array.isArray(knots)) throw new TypeError('Expected an array of intermediate knots')
  const inputs=bezierDragActive()?[]:captureInputs()
  const intermediates = Array.from(knots, (k: unknown,index) => {
    const knot = objectRecord(k, ['point', 'angle', 'incoming', 'outgoing'])
    return { point: tuple(knot.point,inputs,'intermediates['+index+'].point'), angle: measuredNumber(knot.angle,'intermediates['+index+'].angle',inputs,'angle'),
      incoming: measuredNumber(knot.incoming,'intermediates['+index+'].incoming',inputs,'incoming'), outgoing: measuredNumber(knot.outgoing,'intermediates['+index+'].outgoing',inputs,'outgoing') }
  })
  const args = {
    start: tuple(named ? o.start : input,inputs,'start'), startAngle: measuredNumber(o.startAngle,'startAngle',inputs), startLength: measuredNumber(o.startLength,'startLength',inputs),
    intermediates, end: tuple(named ? o.end : rest[0],inputs,'end'), endAngle: measuredNumber(o.endAngle,'endAngle',inputs), endLength: measuredNumber(o.endLength,'endLength',inputs),
  }
  const result=construct('bezier',args)
  return retainInputs(recordDirectOrdinaryOrigin(bezierResult(result,intermediates.length),{kind:'bezier',operation:{kind:'construct',...args}}),inputs)
}
function bezierResult(value:unknown,joinCount?:number):Bezier{
  const result=objectRecord(value,[...pathFields,'joins','segments','publicStartAngle','publicEndAngle'])
  if (!Array.isArray(result.joins) || !Array.isArray(result.segments)) throw new Error('Invalid WASM Bezier result')
  const joins = Object.freeze(result.joins.map(pointFromPair))
  const segments = Object.freeze(result.segments.map((s: unknown) => {
    const c = objectRecord(s, ['start', 'control1', 'control2', 'end'])
    return Object.freeze({ start: objectPoint(c.start), control1: objectPoint(c.control1),
      control2: objectPoint(c.control2), end: objectPoint(c.end) })
  }))
  if ((joinCount!==undefined&&joins.length!==joinCount) || segments.length !== joins.length + 1) {
    throw new Error('Invalid WASM Bezier topology')
  }
  const curve = pathResult('bezier', {...result,startTangentAngle:result.publicStartAngle,endTangentAngle:result.publicEndAngle})
  bezierEvidence.set(curve, Object.freeze({ joins, segments }))
  return curve
}

// Only the development entry re-exports test evidence, not drafting code.
export function inspectBezierEvidence(curve: Bezier): BezierEvidence {
  const evidence = bezierEvidence.get(curve)
  if (!evidence) throw new TypeError('Expected a constructed Bezier')
  return evidence
}

// Exact, identity-owned Rust arc data. The public measurements expose
// interior endpoint directions; raw radial angles belong to the carrier.
type ArcEvidence=Readonly<{kind:'arcLine';center:Point;start:Point;end:Point;radius:number;startAngleDeg:number;endAngleDeg:number;
  startTangentAngleDeg:number;endTangentAngleDeg:number;sweepAngleDeg:number;length:number}>
const arcEvidence=new WeakMap<Arc,ArcEvidence>()
const arcPresentationStart=new WeakMap<Arc,number>()
function arcDirection(value:unknown):ArcDirection{
  if(value!=='clockwise'&&value!=='counterclockwise')throw new TypeError('Expected clockwise or counterclockwise')
  return value
}
function arcResult(value:unknown,authoredCenter?:Point):Arc{
  const result=objectRecord(value,['path','direction','startAngleDeg','endAngleDeg','startRadiusAngleDeg','endRadiusAngleDeg','presentationStartAngleDeg'])
  const raw=objectRecord(result.path,['kind','center','start','end','radius','startAngleDeg','endAngleDeg','startTangentAngleDeg','endTangentAngleDeg','sweepAngleDeg','length'])
  if(raw.kind!=='arcLine')throw Error('Invalid WASM arc kind')
  const actualCenter=objectPoint(raw.center),start=objectPoint(raw.start),end=objectPoint(raw.end)
  if(authoredCenter&&(authoredCenter.x!==actualCenter.x||authoredCenter.y!==actualCenter.y))throw Error('WASM arc center changed')
  const center=authoredCenter??actualCenter,radius=finite(raw.radius,'radius'),length=finite(raw.length,'length'),sweepAngleDeg=finite(raw.sweepAngleDeg,'sweep angle')
  if(radius<=0||length<0||Math.abs(sweepAngleDeg)>360)throw Error('Invalid WASM arc measurement')
  const directionValue=arcDirection(result.direction)
  if(sweepAngleDeg>0&&directionValue!=='counterclockwise'||sweepAngleDeg<0&&directionValue!=='clockwise')throw Error('Inconsistent WASM arc direction')
  const arc:Arc=Object.freeze({kind:'arc',center,start,end,radius,length,sweepAngleDeg,direction:directionValue,
    startAngleDeg:direction(result.startAngleDeg),endAngleDeg:direction(result.endAngleDeg),
    startRadiusAngleDeg:direction(result.startRadiusAngleDeg),endRadiusAngleDeg:direction(result.endRadiusAngleDeg)})
  const presentationStart=finite(result.presentationStartAngleDeg,'arc presentation start angle')
  if(presentationStart<0||presentationStart>360||arc.startRadiusAngleDeg!==undefined&&arc.startRadiusAngleDeg!==presentationStart)throw Error('Invalid WASM arc presentation direction')
  paths.add(arc)
  arcPresentationStart.set(arc,presentationStart)
  arcEvidence.set(arc,Object.freeze({kind:'arcLine',center,start,end,radius,length,sweepAngleDeg,
    startAngleDeg:finite(raw.startAngleDeg,'raw start angle'),endAngleDeg:finite(raw.endAngleDeg,'raw end angle'),
    startTangentAngleDeg:finite(raw.startTangentAngleDeg,'raw start tangent'),endTangentAngleDeg:finite(raw.endTangentAngleDeg,'raw end tangent')}))
  return markPartValue(arc)
}
export function inspectArcEvidence(arc:Arc):ArcEvidence{
  const evidence=arcEvidence.get(arc)
  if(!evidence)throw new TypeError('Expected a constructed Arc')
  return evidence
}
function positionalOrNamedOptions(rest:readonly unknown[],allowed:readonly string[]):Record<string,unknown>{
  if(!rest.length||rest.length===1&&rest[0]===undefined)return {}
  if(rest.length===1&&typeof rest[0]==='object'&&rest[0]!==null)return objectRecord(rest[0],[],allowed)
  if(rest.length>allowed.length)throw new TypeError('Too many optional arguments')
  return Object.fromEntries(rest.map((value,i)=>[allowed[i]!,value]))
}
function arcAngles(o:Record<string,unknown>,inputs?:ConsumedInput[]){
  const start=Object.hasOwn(o,'startAngle')?o.startAngle:undefined,end=Object.hasOwn(o,'endAngle')?o.endAngle:undefined
  const startAngle=measuredNumber(start===undefined?0:start,'startAngle',inputs)
  const endAngle=measuredNumber(end===undefined?90:end,'endAngle',inputs)
  return {startAngle,endAngle}
}
/** Construct a directed circle arc. Angles locate radii in Y-up degrees. */
export function arc(input:ArcInput):Arc
/** Construct a directed arc with positional center/radius and optional named radial angles in degrees.
 * @param center Circle center point.
 * @param radius Radius in mm, strictly positive.
 * @param options Radial angles in Y-up degrees and directed sweep.
 */
export function arc<O extends ArcOptions>(center:Point,radius:number,options?:CheckedAngularOptions<O,ArcOptions>):Arc
/** Construct a directed arc using radial angles in degrees.
 * @param center Circle center.
 * @param radius Radius in mm, strictly positive.
 * @param startAngle Starting radius direction, degrees.
 * @param endAngle Ending radius direction, degrees (default 90).
 * @param direction Traversal direction (default counterclockwise).
 */
export function arc(center:Point,radius:number,startAngle:number,endAngle?:number,direction?:ArcDirection):Arc
export function arc(input:unknown,...rest:unknown[]):Arc{
  const named=rest.length===0
  const o=named?objectRecord(input,['center','radius'],['startAngle','endAngle','direction']):positionalOrNamedOptions(rest.slice(1),['startAngle','endAngle','direction'])
  const inputs=captureInputs(),centerValue=named?o.center:input,center=tuple(centerValue,inputs,'center'),radius=measuredNumber(named?o.radius:rest[0],'radius',inputs)
  const angles=arcAngles(o,inputs),choice=Object.hasOwn(o,'direction')?o.direction:undefined,directionValue=arcDirection(choice===undefined?'counterclockwise':choice)
  if(inputs&&sourceInspectionActive())inputs.push({role:'direction',value:directionValue})
  const args={center,radius,...angles,direction:directionValue}
  return retainInputs(recordDirectOrdinaryOrigin(arcResult(construct('arc',args),centerValue as Point),{kind:'primitive',construction:{op:'arc',...args}}),inputs)
}
/** Construct a counterclockwise arc on the circle defined by three points. Angles select its endpoints. */
export function through(input:ThroughInput):Arc
/** Construct a circle through three points; optional named radius angles select the arc.
 * @param point1 First circle point.
 * @param point2 Second circle point.
 * @param point3 Third circle point.
 * @param options Start/end radius angles in degrees.
 */
export function through<O extends ThroughOptions>(point1:Point,point2:Point,point3:Point,options?:CheckedAngularOptions<O,ThroughOptions>):Arc
export function through(point1:Point,point2:Point,point3:Point,startAngle:number,endAngle?:number):Arc
export function through(input:unknown,...rest:unknown[]):Arc{
  if(rest.length===1)throw new TypeError('Expected three points')
  const named=rest.length===0
  const o=named?objectRecord(input,['point1','point2','point3'],['startAngle','endAngle']):positionalOrNamedOptions(rest.slice(2),['startAngle','endAngle'])
  const inputs=captureInputs(),point1=tuple(named?o.point1:input,inputs,'point1'),point2=tuple(named?o.point2:rest[0],inputs,'point2'),point3=tuple(named?o.point3:rest[1],inputs,'point3')
  const args={point1,point2,point3,...arcAngles(o,inputs)}
  return retainInputs(recordDirectOrdinaryOrigin(arcResult(construct('through',args)),{kind:'primitive',construction:{op:'through',...args}}),inputs)
}

type PolylineSegment=Readonly<{start:Point;end:Point;length:number}>
const polylineEvidence=new WeakMap<Polyline,readonly PolylineSegment[]>()
const polylineReverseSum=new WeakMap<Polyline,boolean>()
function polylineResult(value:unknown,reverseSum=false):Polyline{
  const raw=objectRecord(objectRecord(value,['path']).path,['kind','segments','closed','start','end','length','startTangentAngleDeg','endTangentAngleDeg'])
  if(raw.kind!=='polyline'||typeof raw.closed!=='boolean'||!Array.isArray(raw.segments)||!raw.segments.length)throw Error('Invalid WASM polyline')
  const start=objectPoint(raw.start),end=objectPoint(raw.end),length=finite(raw.length,'length')
  const same=(a:Point,b:Point)=>a.x===b.x&&a.y===b.y
  let previous=start
  const segments=Object.freeze(Array.from(raw.segments,(value:unknown)=>{
    const s=objectRecord(value,['start','end','length']),a=objectPoint(s.start),b=objectPoint(s.end),n=finite(s.length,'segment length')
    if(n<0||!same(a,previous))throw Error('Invalid WASM polyline segment')
    previous=b
    return Object.freeze({start:a,end:b,length:n})
  }))
  if(length<0||(!raw.closed&&!same(previous,end))||(raw.closed&&!same(start,end)))throw Error('Invalid WASM polyline endpoints')
  const polyline:Polyline=Object.freeze({kind:'polyline',closed:raw.closed,start,end,length,startAngleDeg:direction(raw.startTangentAngleDeg),endAngleDeg:direction(raw.endTangentAngleDeg)})
  paths.add(polyline);polylineEvidence.set(polyline,segments);polylineReverseSum.set(polyline,reverseSum)
  return markPartValue(polyline)
}
/** Construct an open or closed straight-sided path in point traversal order. */
export function polyline(input:PolylineInput):Polyline
/** Construct a straight-sided path. Closed paths require at least three points. */
export function polyline(points:readonly Point[],closed?:boolean):Polyline
/** Construct a straight-sided path with named options. */
export function polyline<O extends object & PolylineOptions>(points:readonly Point[],options:CheckedAngularOptions<O,PolylineOptions>):Polyline
export function polyline(input:unknown,...rest:unknown[]):Polyline{
  if(rest.length>1)throw new TypeError('Too many polyline arguments')
  const named=!Array.isArray(input)
  if(named&&rest.length)throw new TypeError('Expected a named polyline object or points array')
  const o=named?objectRecord(input,['points'],['closed']):rest.length&&typeof rest[0]==='object'&&rest[0]!==null?objectRecord(rest[0],[],['closed']):{closed:rest[0]}
  const list=named?o.points:input
  const closed=Object.hasOwn(o,'closed')?o.closed:undefined
  if(closed!==undefined&&typeof closed!=='boolean')throw new TypeError('closed must be boolean')
  if(!Array.isArray(list))throw new TypeError('Expected a points array')
  const inputs=captureInputs()
  const points=Array.from({length:list.length},(_,i)=>{
    if(!Object.hasOwn(list,i))throw new TypeError('Expected a dense points array')
    return tuple(list[i],inputs,'points['+i+']')
  })
  const args={points,closed:closed??false}
  if(inputs&&sourceInspectionActive())inputs.push({role:'closed',value:args.closed})
  const result=recordDirectOrdinaryOrigin(polylineResult(construct('polyline',args)),{kind:'primitive',construction:{op:'polyline',...args}})
  if(!result.closed){
    demand.rememberOpenPolylineContour(result)
    if(demand.privateContourCallAllowed())demand.rememberGroundedOpenPolyline(result)
  }
  return retainInputs(result,inputs)
}

type JoinedPrimitive = Readonly<{kind:'line';start:Point;end:Point;length:number}
  | {kind:'bezier';start:Point;end:Point;control1:Point;control2:Point;length:number}
  | {kind:'arc';start:Point;end:Point;center:Point;radius:number;startAngleDeg:number;sweepAngleDeg:number;length:number}>
type NativeMeasurement = Readonly<{contributions:readonly number[];reverseSum:boolean}>
// Boundary consistency only; native supplies all authoritative lengths.
const nativeLengthAgrees=(a:number,b:number)=>Number.isFinite(b)&&(a===b||a>0&&b>0&&Math.abs(a-b)<=Math.max(Number.MIN_VALUE*8,Math.max(a,b)*Number.EPSILON*8))
const exactPoint=(a:Point,b:Point)=>a.x===b.x&&a.y===b.y
type JoinedEvidence = Readonly<{segments:readonly JoinedPrimitive[];reverseSum:boolean;offsetDerived?:true;measurement?:NativeMeasurement}>
const joinedEvidence=new WeakMap<JoinedPath|OffsetPath,JoinedEvidence>()
const exactRetainedPaths=new WeakSet<Path>()
function isOffsetJoin(path:Path):boolean{
  return path.kind==='joinedPath'&&joinedEvidence.get(path as JoinedPath)?.offsetDerived===true
}
function joinedPathResult(value:unknown):JoinedPath
function joinedPathResult(value:unknown,stations:ExtractionStations):ExtractedPath
function joinedPathResult(value:unknown,stations?:ExtractionStations):JoinedPath{
  return segmentedPathResult(value,'joinedPath',stations) as JoinedPath
}
function ownNativeReference(value:unknown):unknown {
  return value!==null&&typeof value==='object'&&Object.hasOwn(value,'reference')?(value as {reference:unknown}).reference:undefined
}
function discardResultReference(value:unknown):void {
  try{discardUnownedNativePath(ownNativeReference(value))}catch{/* validation failure remains authoritative; never revoke a live owner */}
}
type SegmentedMode='ordinary'|'derived'|'pair'|'certifiedOrdinary'|'verifiedOffsetEndpoint'|'verifiedExactOffset'|'verifiedMeasuredOffset'
  | {operation:'join';closed:boolean}
  | {operation:'split';closed:false}
  | {operation:'reverse';closed:boolean;reverseOf:JoinedPath}
  | {operation:'extract';closed:false;reference:object;segmentCount:number}
  | {operation:'endpoint';closed:false}
  | {operation:'exact';closed:boolean;measured:boolean}
function segmentedPathResult(value:unknown,kind:'joinedPath'|'offsetLine',stations?:ExtractionStations,mode:SegmentedMode='ordinary',deferCustody=false,exactClosed=false):JoinedPath|OffsetPath{
  const offsetDerived=typeof mode==='object'
  const verifiedExact=mode==='certifiedOrdinary'||mode==='verifiedOffsetEndpoint'||mode==='verifiedExactOffset'||mode==='verifiedMeasuredOffset'||offsetDerived&&(mode.operation==='endpoint'||mode.operation==='exact')
  const pair=mode==='pair'||(offsetDerived&&mode.operation==='split')
  const reverseOf=offsetDerived&&mode.operation==='reverse'?mode.reverseOf:undefined
  const priorMeasurement=reverseOf?joinedEvidence.get(reverseOf)?.measurement:undefined
  const extractSource=offsetDerived&&mode.operation==='extract'?mode:undefined
  const measured=!!extractSource||pair||mode==='derived'||mode==='verifiedOffsetEndpoint'||mode==='verifiedMeasuredOffset'||offsetDerived&&(mode.operation==='endpoint'||mode.operation==='exact'&&mode.measured)||priorMeasurement!==undefined
  try{
    const result=kind==='offsetLine'?objectRecord(value,['path','warnings'],['reference','measurement']):
      objectRecord(value,offsetDerived?['path','offsetDerived','reference',...(measured?['measurement']:[]),...(extractSource||verifiedExact&&stations?['extractionStations']:[])]:['path'])
    if(offsetDerived&&(kind!=='joinedPath'||result.offsetDerived!==true||result.reference===undefined))throw Error('Invalid native offset join receipt')
    if(extractSource){
      const bounds=objectRecord(result.extractionStations,['left','right'])
      stations=Object.freeze({left:extractStation(bounds.left,extractSource.segmentCount),right:extractStation(bounds.right,extractSource.segmentCount)})
    }
    const warnings:readonly string[]|undefined=kind==='offsetLine'?
      (()=>{if(!Array.isArray(result.warnings)||result.warnings.some(w=>typeof w!=='string'||w.length>4096))throw Error('Invalid offset warnings');return Object.freeze([...result.warnings] as string[])})():undefined
    const raw=objectRecord(result.path,['kind','segments','closed','start','end','length','startTangentAngleDeg','endTangentAngleDeg'])
    if(raw.kind!==kind||typeof raw.closed!=='boolean'||!Array.isArray(raw.segments)||!raw.segments.length)throw Error('Invalid WASM joined path')
    const start=objectPoint(raw.start),end=objectPoint(raw.end),length=finite(raw.length,'length')
    const segments=Object.freeze(Array.from(raw.segments,(value:unknown):JoinedPrimitive=>{
      const field=value as Record<string,unknown>
      const kind=field?.kind,base=['kind','start','end','length']
      const raw=objectRecord(value,kind==='line'?base:kind==='arc'?[...base,'center','radius','startAngleDeg','sweepAngleDeg']:[...base,'control1','control2'])
      const a=objectPoint(raw.start),b=objectPoint(raw.end),n=finite(raw.length,'segment length')
      if(n<0)throw Error('Invalid WASM joined segment length')
      if(kind==='line'){
        if(offsetDerived&&!nativeLengthAgrees(n,Math.hypot(b.x-a.x,b.y-a.y)))throw Error('Inconsistent native joined line length')
        return Object.freeze({kind,start:a,end:b,length:n})
      }
      if(kind==='bezier')return Object.freeze({kind,start:a,end:b,length:n,control1:objectPoint(raw.control1),control2:objectPoint(raw.control2)})
      if(kind==='arc'){
        const radius=finite(raw.radius,'radius'),sweepAngleDeg=finite(raw.sweepAngleDeg,'sweep angle')
        const startAngleDeg=finite(raw.startAngleDeg,'start angle')
        if(radius<=0||Math.abs(sweepAngleDeg)>360||!verifiedExact&&(startAngleDeg<(extractSource?-360:0)||startAngleDeg>(extractSource?720:360)))throw Error('Invalid WASM joined arc')
        if(offsetDerived&&!nativeLengthAgrees(n,radius*Math.abs(sweepAngleDeg*(Math.PI/180))))throw Error('Inconsistent native joined arc length')
        return Object.freeze({kind,start:a,end:b,length:n,center:objectPoint(raw.center),radius,sweepAngleDeg,startAngleDeg})
      }
      throw Error('Invalid WASM joined primitive')
    }))
    let measurement:NativeMeasurement|undefined
    if(result.measurement!==undefined){
      if(!measured||result.reference===undefined||raw.closed&&!exactClosed)throw Error('Invalid native derived offset measurement')
      const m=objectRecord(result.measurement,['contributions','reverseSum'])
      if(typeof m.reverseSum!=='boolean'||!Array.isArray(m.contributions)||m.contributions.length!==segments.length)throw Error('Invalid native derived offset contribution roster')
      if(pair&&m.reverseSum!==false)throw Error('Invalid native split contribution order')
      const contributions=Object.freeze(Array.from(m.contributions,(value:unknown,i)=>{
        const n=finite(value,'native contribution'),segment=segments[i]!
        if(n<0||segment.kind!=='bezier'&&!nativeLengthAgrees(segment.length,n)||segment.kind==='bezier'&&((segment.length===0)!==(n===0)))
          throw Error('Invalid native derived offset contribution')
        return n
      }))
      if((m.reverseSum?contributions.reduceRight((sum,n)=>sum+n,0):contributions.reduce((sum,n)=>sum+n,0))!==length)throw Error('Invalid native derived offset total')
      if(priorMeasurement&&(m.reverseSum===priorMeasurement.reverseSum||contributions.length!==priorMeasurement.contributions.length||
        contributions.some((n,i)=>n!==priorMeasurement.contributions[contributions.length-1-i])))throw Error('Invalid native joined contribution reversal')
      measurement=Object.freeze({contributions,reverseSum:m.reverseSum})
    }
    if(measured&&!measurement)throw Error('Missing native derived offset measurement')
    const reverseSum=measurement?.reverseSum??(segments.reduce((total,s)=>total+s.length,0)!==length)
    if(length<0||!verifiedExact&&!measurement&&reverseSum&&segments.reduceRight((total,s)=>total+s.length,0)!==length)throw Error('Invalid WASM joined total length')
    if(offsetDerived){
      const first=segments[0]!.start,last=segments.at(-1)!.end
      if(raw.closed!==mode.closed||!exactPoint(start,first)||!exactPoint(end,last)||
        raw.closed&&!exactClosed&&Math.hypot(start.x-end.x,start.y-end.y)>1e-9*(1+8*Number.EPSILON)||
        (reverseOf?length!==reverseOf.length:!verifiedExact&&!extractSource&&reverseSum))throw Error('Inconsistent native offset join result')
      // Retained native geometry is the authority, including the exact
      // primitive order, all measurements and deliberate internal gaps.
      // This is a local WASM evidence comparison, not a second evaluator.
      if(!verifiedExact)objectRecord(construct('nativePathVerifyOffsetJoined',{reference:result.reference,path:raw,...(measurement?{measurement}:{}),
        ...(extractSource?{source:extractSource.reference,extractionStations:stations}:{})}),[])
      if(reverseOf){
        const old=joinedEvidence.get(reverseOf)!.segments
        if(old.length!==segments.length||!segments.every((s,i)=>{
          const prior=old[old.length-i-1]!
          if(s.kind!==prior.kind||s.length!==prior.length||!exactPoint(s.start,prior.end)||!exactPoint(s.end,prior.start))return false
          if(s.kind==='bezier'&&prior.kind==='bezier')return exactPoint(s.control1,prior.control2)&&exactPoint(s.control2,prior.control1)
          if(s.kind==='arc'&&prior.kind==='arc')return exactPoint(s.center,prior.center)&&s.radius===prior.radius&&s.sweepAngleDeg===-prior.sweepAngleDeg
          return s.kind==='line'&&prior.kind==='line'
        }))throw Error('Inconsistent native offset join reversal')
      }
    }
    const base={closed:raw.closed,start,end,length,startAngleDeg:direction(raw.startTangentAngleDeg),endAngleDeg:direction(raw.endTangentAngleDeg)}
    const joined:JoinedPath|OffsetPath=Object.freeze(kind==='offsetLine'?{...base,kind,warnings:warnings!}:{...base,kind,...(stations?{extractionStations:stations}:{})})
    paths.add(joined);joinedEvidence.set(joined,{segments,reverseSum,...(offsetDerived?{offsetDerived:true as const}:{}),...(measurement?{measurement}:{})})
    if(!pair&&!deferCustody&&result.reference!==undefined)bindNativePath(joined,result.reference)
    return markPartValue(joined)
  }catch(error){if(!pair&&!deferCustody)discardResultReference(value);throw error}
}
function exactRetainedReceipt(value:unknown):{path:unknown;reference:unknown;measurement?:unknown}{
  const raw=objectRecord(value,['path','reference'],['warnings','offsetDerived','measurement','extractionStations'])
  return {path:raw.path,reference:raw.reference,...(raw.measurement===undefined?{}:{measurement:raw.measurement})}
}
function decodeExactRetained(value:unknown,kind:'offsetLine'|'joinedPath',closed:boolean,stations?:ExtractionStations):OffsetPath|JoinedPath{
  const receipt=exactRetainedReceipt(value)
  const measured=receipt.measurement!==undefined
  const mode=kind==='offsetLine'?(measured?'verifiedMeasuredOffset':'verifiedExactOffset'):
    {operation:'exact' as const,closed,measured}
  const result=segmentedPathResult(value,kind,stations,mode,true,closed)
  if(result.closed!==closed)throw Error('Inconsistent exact path closure')
  exactRetainedPaths.add(result)
  return result
}
type PendingPathCustody={owner:Path;kind:'ordinary'|'retained';value:unknown}
function verifiedExactRetained<T extends {kind:string}>(operation:T,value:unknown,kind:'offsetLine'|'joinedPath',closed:boolean,pending?:PendingPathCustody[]):OffsetPath|JoinedPath{
  try{
    const receipt=exactRetainedReceipt(value)
    objectRecord(construct('nativePathVerifyExact',{operation,outputs:[receipt]}),[])
    const result=decodeExactRetained(value,kind,closed)
    if(operation.kind==='transform'&&(receipt.measurement===undefined||result.kind==='offsetLine'&&result.warnings.length))
      throw Error('Invalid native transform result')
    if(pending)pending.push({owner:result,kind:'retained',value:receipt.reference})
    else bindNativePath(result,receipt.reference)
    return result
  }catch(error){discardResultReference(value);throw error}
}
const needsExactInput=(path:Path)=>!!ordinaryPathCertificate(path)||exactRetainedPaths.has(path)
function exactPathCarrier(path:Path):object{
  if(path.kind==='joinedPath'&&!isOffsetJoin(path)&&!ordinaryPathCertificate(path))return ordinaryOperand(path)
  return nativePathCarrier(path)
}
function offsetLineArguments(input:unknown,rest:unknown[]){
  const named=!Array.isArray(input)
  if(named&&rest.length||!named&&(rest.length<1||rest.length>2))throw new TypeError('Expected a named offsetLine object or sources, distance and options')
  const options=['side','closed','suppressTrimWarnings']
  const o=named?objectRecord(input,['sources','distance'],options):rest.length===2&&rest[1]!==undefined?objectRecord(rest[1],[],options):{}
  return {sources:named?o.sources:input,distance:named?o.distance:rest[0],options:o}
}
function offsetLineChoices(o:Record<string,unknown>){
  const side=o.side===undefined?'right':o.side,closed=o.closed===undefined?false:o.closed,suppressTrimWarnings=o.suppressTrimWarnings===undefined?false:o.suppressTrimWarnings
  if(side!=='right'&&side!=='left'||typeof closed!=='boolean'||typeof suppressTrimWarnings!=='boolean')throw new TypeError('Invalid offsetLine options')
  return {side,closed,suppressTrimWarnings} as const
}
/** Offset ordered paths by signed millimeters in their directed side. */
export function offsetLine(input:OffsetLineInput):OffsetPath
export function offsetLine(sources:readonly Path[],distance:number):OffsetPath
export function offsetLine<O extends object & OffsetLineOptions>(sources:readonly Path[],distance:number,options:CheckedAngularOptions<O,OffsetLineOptions>):OffsetPath
export function offsetLine(input:unknown,...rest:unknown[]):OffsetPath{
  const args=offsetLineArguments(input,rest)
  const inputs=captureInputs(),{sources}=args,distance=measuredNumber(args.distance,'distance',inputs)
  const {side,closed,suppressTrimWarnings}=offsetLineChoices(args.options)
  if(inputs&&sourceInspectionActive())inputs.push({role:'side',value:side},{role:'closed',value:closed},{role:'suppressTrimWarnings',value:suppressTrimWarnings})
  if(!Array.isArray(sources)||!sources.length)throw new TypeError('Expected a nonempty sources array')
  const sourcePaths=Array.from({length:sources.length},(_,i)=>{
    if(!Object.hasOwn(sources,i))throw new TypeError('Expected a dense sources array')
    return consumePath(sources[i],inputs,'sources['+i+']')
  })
  const exact=sourcePaths.some(needsExactInput),values=sourcePaths.map(exact?exactPathCarrier:nativePathCarrier)
  const optionsArgs={sources:values,distance,side,closed,suppressTrimWarnings}
  const raw=construct('offsetLine',{...optionsArgs,...(exact?{exact:true,...nativeRequiredRetention()}:nativeOffsetRetention())})
  const result=(exact?verifiedExactRetained({kind:'offsetLine',...optionsArgs},raw,'offsetLine',closed):segmentedPathResult(raw,'offsetLine')) as OffsetPath
  recordOffsetWarnings(result.warnings)
  return retainInputs(result,inputs)
}
/** Join existing paths in authored order; reverse individual paths when needed. */
export function join(input:JoinInput):JoinedPath
export function join(paths:readonly Path[],closed?:boolean):JoinedPath
export function join<O extends object & JoinOptions>(paths:readonly Path[],options:CheckedAngularOptions<O,JoinOptions>):JoinedPath
export function join(input:unknown,...rest:unknown[]):JoinedPath{
  const {list,closed}=joinArguments(input,rest)
  if(!Array.isArray(list))throw new TypeError('Expected a non-empty paths array')
  const count=list.length
  if(!count)throw new TypeError('Expected a non-empty paths array')
  const inputs=captureInputs()
  let offsetDerived=false
  const captured=Array.from({length:count},(_,i)=>{
    const value=list[i]
    if(!Object.hasOwn(list,i)||!value||typeof value!=='object'||!paths.has(value))throw new TypeError('Expected a dense array of constructed Paths')
    const path=value as Path
    offsetDerived ||= path.kind==='offsetLine'||isOffsetJoin(path)
    inputs?.push({role:'paths['+i+']',value:path})
    return path
  })
  if(inputs&&sourceInspectionActive())inputs.push({role:'closed',value:closed})
  if(!offsetDerived&&captured.some(p=>ordinaryPathCertificate(p))){
    const operation={kind:'join',paths:captured.map(p=>p.kind==='joinedPath'||ordinaryPathCertificate(p)?ordinaryOperand(p):{path:canonicalPath(p)}),closed:closed??false}
    let raw:unknown
    try{
      raw=construct('ordinaryDerive',{operation})
      const receipt=objectRecord(raw,['path','certificate'])
      objectRecord(construct('ordinaryVerifyDerived',{operation,...receipt}),[])
      const joined=segmentedPathResult({path:receipt.path},'joinedPath',undefined,'certifiedOrdinary') as JoinedPath
      bindOrdinaryPathCertificate(joined,receipt.certificate)
      return retainInputs(joined,inputs)
    }catch(error){try{if(raw&&typeof raw==='object')discardUnownedOrdinaryCertificate((raw as Record<string,unknown>).certificate)}catch{/* keep original failure */}throw error}
  }
  if(offsetDerived&&captured.some(needsExactInput)){
    const paths=captured.map(exactPathCarrier),operation={kind:'join',paths,closed:closed??false}
    const raw=construct('join',{paths,closed:closed??false,exact:true,...nativeRequiredRetention()})
    return retainInputs(verifiedExactRetained(operation,raw,'joinedPath',closed??false) as JoinedPath,inputs)
  }
  const raw=construct('join',{paths:captured.map(nativePathCarrier),closed:closed??false,...(offsetDerived?nativeRequiredRetention():{})})
  const joined=segmentedPathResult(raw,'joinedPath',undefined,offsetDerived?{operation:'join',closed:closed??false}:'ordinary') as JoinedPath
  if(!offsetDerived)recordDirectOrdinaryOrigin(joined,{kind:'join',paths:Object.freeze(captured),closed:closed??false})
  return retainInputs(joined,inputs)
}
function joinArguments(input:unknown,rest:readonly unknown[]){
  if(rest.length>1)throw new TypeError('Too many join arguments')
  const named=!Array.isArray(input)
  if(named&&rest.length)throw new TypeError('Expected a named join object or paths array')
  const o=named?objectRecord(input,['paths'],['closed']):rest.length&&typeof rest[0]==='object'&&rest[0]!==null?objectRecord(rest[0],[],['closed']):{closed:rest[0]}
  const list=named?o.paths:input,closed=Object.hasOwn(o,'closed')?o.closed:undefined
  if(closed!==undefined&&typeof closed!=='boolean')throw new TypeError('closed must be boolean')
  return {list,closed:closed??false}
}
// Reuse the actual Rust-produced coordinates/control points and lengths.
// The carrier never contains legacy document identities or recalculated
// author geometry. The exact decimal wire preserves each binary64 value.
function nativePathCarrier(path:Path):object{
  const reference=nativePathReference(path)
  if(reference)return reference
  if(isOffsetJoin(path)||path.kind==='offsetLine'&&joinedEvidence.get(path as OffsetPath)?.measurement)throw Error('Native derived offset reference unavailable')
  const certificate=ordinaryPathCertificate(path)
  return certificate?{path:certifiedContour(path),certificate}:canonicalPath(path)
}
function measurementPath(path:Path):object{
  const certificate=ordinaryPathCertificate(path)
  return certificate?{path:certifiedContour(path),certificate}:{path:nativePathCarrier(path)}
}
function canonicalPath(path:Path):object{
  const measured={startTangentAngleDeg:path.startAngleDeg??null,endTangentAngleDeg:path.endAngleDeg??null}
  if(path.kind==='segment')return {kind:'line',start:inspectionPoint(path.start),end:inspectionPoint(path.end),length:path.length,
    startAngleDeg:path.startAngleDeg??null,endAngleDeg:path.endAngleDeg??null,...measured}
  if(path.kind==='bezier')return {kind:'bezierCurve',length:path.length,segments:inspectBezierEvidence(path as Bezier).segments.map(s=>({start:inspectionPoint(s.start),control1:inspectionPoint(s.control1),control2:inspectionPoint(s.control2),end:inspectionPoint(s.end)}))}
  if(path.kind==='arc'){
    const a=inspectArcEvidence(path as Arc)
    return {...a,center:inspectionPoint(a.center),start:inspectionPoint(a.start),end:inspectionPoint(a.end)}
  }
  if(path.kind==='polyline'){
    const p=path as Polyline
    return {kind:'polyline',start:inspectionPoint(p.start),end:inspectionPoint(p.end),closed:p.closed,length:p.length,...measured,
      segments:polylineEvidence.get(p)!.map(s=>({start:inspectionPoint(s.start),end:inspectionPoint(s.end),length:s.length}))}
  }
  if(path.kind==='joinedPath'||path.kind==='offsetLine'){
    const joined=path as JoinedPath|OffsetPath,s=joinedEvidence.get(joined)!
    return {kind:path.kind,start:inspectionPoint(path.start),end:inspectionPoint(path.end),closed:joined.closed,length:path.length,...measured,
      segments:s.segments.map(primitive=>({...primitive,start:inspectionPoint(primitive.start),end:inspectionPoint(primitive.end),
        ...(primitive.kind==='arc'?{center:inspectionPoint(primitive.center)}:primitive.kind==='bezier'?{control1:inspectionPoint(primitive.control1),control2:inspectionPoint(primitive.control2)}:{})}))}
  }
  throw new TypeError('Expected a constructed Path')
}
export type EndpointPath = Segment|Arc|Bezier|Polyline|JoinedPath|OffsetPath
export type ExtendTrimOptions=Readonly<{endpoint:PathEndpoint;target:Point}>
export type ExtendTrimInput<P extends EndpointPath=EndpointPath>=Readonly<{source:P}>&ExtendTrimOptions
export type EdgeOptions=Readonly<{endpoint1:PathEndpoint;endpoint2:PathEndpoint;intersectionIndex?:number}>
export type EdgeInput<A extends EndpointPath=EndpointPath,B extends EndpointPath=EndpointPath>=Readonly<{line1:A;line2:B}>&EdgeOptions
export type EdgeResult<A extends EndpointPath=EndpointPath,B extends EndpointPath=EndpointPath>=Readonly<{first:SplitKind<A>;second:SplitKind<B>;intersection:Point}>
function ordinaryOperand(path:Path):{path:object;certificate:object}{
  const certificate=ensureOrdinaryPathCertificate(path)
  return {path:certifiedContour(path),certificate}
}
function ordinaryOperation(source:Path,kind:'reverse'|'split'|'extract'|'transform',args:object){
  const bezier=source.kind==='bezier'&&kind!=='extract'
  const operand=ordinaryOperand(source)
  return {operation:{kind,source:operand,...args},process:bezier?'bezierProcess':'ordinaryDerive',verify:bezier?'bezierVerify':'ordinaryVerifyDerived'}
}
function discardOrdinaryPeer(value:unknown):void{
  try{if(value&&typeof value==='object')discardUnownedOrdinaryCertificate((value as Record<string,unknown>).certificate)}catch{/* preserve the original failure */}
}
function certifyLazySplit(pair:LazySplitOrigin):void{
  const derived=ordinaryOperation(pair.source,'split',{at:pair.at})
  const dual=pair.source.kind==='joinedPath'
  const result=construct(derived.process,{operation:derived.operation,...(dual?{legacy:[canonicalPath(pair.source)]}:{})})
  const peer=(side:'near'|'far')=>result&&typeof result==='object'?(result as Record<string,unknown>)[side]:undefined
  try{
    objectRecord(result,['near','far'])
    const owners=[] as {owner:Path;kind:'ordinary';value:unknown;contour:object}[]
    for(const side of ['near','far'] as const){
      const raw=objectRecord(peer(side),['path','certificate']),owner=pair[side].deref()
      if(owner){
        const proof=dual?{...raw,legacy:{path:canonicalPath(owner)}}:{path:canonicalPath(owner),certificate:raw.certificate}
        objectRecord(construct(derived.verify,{operation:derived.operation,...proof,side}),[])
        owners.push({owner,kind:'ordinary',value:raw.certificate,contour:raw.path as object})
      }
    }
    bindPathCustody(owners)
    for(const {owner,contour} of owners){
      if(dual)exactOrdinaryContours.set(owner,contour)
      directOrdinaryOrigins.delete(owner)
    }
    // The unpublished sibling can already have been collected; do not
    // extend its lifetime or repeat the native split later.
    for(const side of ['near','far'] as const)if(!pair[side].deref())discardOrdinaryPeer(peer(side))
  }catch(error){discardOrdinaryPeer(peer('near'));discardOrdinaryPeer(peer('far'));throw error}
}
function certifiedOrdinarySplit(path:Path,at:readonly number[]):SplitResult{
  const derived=ordinaryOperation(path,'split',{at})
  const result=construct(derived.process,{operation:derived.operation})
  const peer=(side:'near'|'far')=>result&&typeof result==='object'?(result as Record<string,unknown>)[side]:undefined
  try{
    objectRecord(result,['near','far'])
    const owners=(['near','far'] as const).map(side=>{
      const raw=objectRecord(peer(side),['path','certificate'])
      objectRecord(construct(derived.verify,{operation:derived.operation,...raw,side}),[])
      return {owner:decodeOrdinaryDerived(raw,path),kind:'ordinary' as const,value:raw.certificate}
    })
    bindPathCustody(owners)
    const pair=Object.freeze({near:owners[0]!.owner,far:owners[1]!.owner});splitPairs.add(pair)
    return pair
  }catch(error){discardOrdinaryPeer(peer('near'));discardOrdinaryPeer(peer('far'));throw error}
}
const isRetainedPath=(path:Path)=>path.kind==='offsetLine'||isOffsetJoin(path)
// Raw reversal canonicalizes radial angles and does not issue a reference.
// Keep its actual parent alive until a reference-only consumer needs proof.
// Matching custody does not change the path's ordinary dispatch semantics.
const rawOffsetParents=new WeakMap<Path,Path>()
function requiredPathReference(path:Path):object|undefined{
  const chain:Path[]=[]
  let root=path
  while(rawOffsetParents.has(root)){
    chain.push(root)
    root=rawOffsetParents.get(root)!
  }
  let source=nativePathReference(root)
  if(!source)return undefined
  for(const owner of chain.reverse()){
    const raw=construct('reverse',{path:source,exact:true})
    try{
      const receipt=objectRecord(raw,['path','warnings','reference'])
      const operation={kind:'reverse',path:source}
      objectRecord(construct('nativePathVerifyExact',{operation,outputs:[exactRetainedReceipt(raw)]}),[])
      if(!sameNativeValue(receipt.path,canonicalPath(owner))||!sameNativeValue(receipt.warnings,(owner as OffsetPath).warnings))
        throw Error('Native exact reversal differs from published offset geometry')
      bindNativePath(owner,receipt.reference)
      rawOffsetParents.delete(owner)
      source=nativePathReference(owner)!
    }catch(error){discardResultReference(raw);throw error}
  }
  return source
}
function endpointOperand(path:Path,issueReversal=false):object{
  if(isRetainedPath(path)){
    const reference=issueReversal?requiredPathReference(path):nativePathReference(path)
    if(!reference)throw Error('Native offset endpoint reference unavailable')
    return reference
  }
  return ordinaryOperand(path)
}
function checkedEndpoint(value:unknown):PathEndpoint{
  if(value!=='start'&&value!=='end')throw new TypeError('Expected start or end endpoint')
  return value
}
function decodeOrdinaryDerived(value:unknown,source:Path,reversed=false):Path{
  if(source.kind!=='polyline')return decodeOrdinaryEndpoint(value,source.kind)
  const raw=objectRecord(value,['path','certificate'])
  const owner=polylineResult(construct('ordinaryPresentation',raw),reversed&&!polylineReverseSum.get(source as Polyline))
  if(!sameNativeValue(canonicalPath(owner),raw.path))throw Error('Invalid native polyline contour')
  return owner
}
function decodeOrdinaryEndpoint(value:unknown,kind:Path['kind']):EndpointPath{
  const raw=objectRecord(value,['path','certificate'])
  const presentation=construct('ordinaryPresentation',{path:raw.path,certificate:raw.certificate})
  let owner:EndpointPath
  switch(kind){
    case 'segment':{
      const view=objectRecord(presentation,pathFields)
      owner=pathResult('segment',view)
      // Corner recalculates line angles but preserves the source tangents.
      const contour={...canonicalPath(owner),startAngleDeg:view.startAngle,endAngleDeg:view.endAngle}
      if(!sameNativeValue(contour,raw.path))throw Error('Invalid native line contour')
      if(!Object.is(view.startAngle,view.startTangentAngle)||!Object.is(view.endAngle,view.endTangentAngle))
        exactOrdinaryContours.set(owner,contour)
      return owner
    }
    case 'polyline':owner=polylineResult(presentation);break
    case 'arc':owner=arcResult(presentation);break
    case 'bezier':owner=bezierResult(presentation);break
    case 'joinedPath':owner=segmentedPathResult(presentation,'joinedPath',undefined,'certifiedOrdinary');break
    default:throw Error('Invalid ordinary endpoint result kind')
  }
  if(!sameNativeValue(canonicalPath(owner),raw.path))throw Error('Invalid native ordinary contour')
  return owner
}
function retainedEndpointReceipt(value:unknown,source:Path):{path:unknown;reference:unknown;measurement:unknown}{
  const raw=source.kind==='offsetLine'?objectRecord(value,['path','reference','measurement','warnings']):objectRecord(value,['path','reference','measurement','offsetDerived'])
  return {path:raw.path,reference:raw.reference,measurement:raw.measurement}
}
function decodeRetainedEndpoint(value:unknown,source:Path):EndpointPath{
  return source.kind==='offsetLine'
    ?segmentedPathResult(value,'offsetLine',undefined,'verifiedOffsetEndpoint',true)
    :segmentedPathResult(value,'joinedPath',undefined,{operation:'endpoint',closed:false},true)
}
function discardEndpointResult(value:unknown,source:Path):void{
  if(!value||typeof value!=='object')return
  try{
    if(isRetainedPath(source))discardUnownedNativePath(ownNativeReference(value))
    else discardUnownedOrdinaryCertificate((value as Record<string,unknown>).certificate)
  }catch{/* Original verification failure remains authoritative; never revoke a live owner. */}
}
// Only an actual retained source vertex interval can promote an endpoint
// result into an exact prerequisite without a separate native station
// witness. Do not infer an exact new projected/extended endpoint.
function exactRetainedPolyline(source:Polyline,result:Polyline,endpoint:PathEndpoint){
  const input=polylineEvidence.get(source),output=polylineEvidence.get(result)
  if(!input||!output||output.length>input.length)return false
  const shift=endpoint==='start'?input.length-output.length:0
  return output.every((edge,i)=>{
    const prior=input[i+shift]!
    return Object.is(edge.start.x,prior.start.x)&&Object.is(edge.start.y,prior.start.y)&&
      Object.is(edge.end.x,prior.end.x)&&Object.is(edge.end.y,prior.end.y)
  })
}
function requirePrivateEndpointContour(path:Path){
  if(path.kind==='polyline'&&!path.closed&&demand.privateDemandActive()&&sourceInspectionActive()&&!demand.hasOpenPolylineContour(path))
    throw Error('Unsupported private polyline endpoint: complete input contour proof unavailable')
}
function endpointArguments(input:unknown,rest:unknown[]){
  return rest.length===1?{source:input,...objectRecord(rest[0],['endpoint','target'])}:namedOrPositional(input,rest,['source','endpoint','target'])
}
/** Extend or trim one endpoint to a native intersection or target point. */
export function extendTrim<P extends EndpointPath>(source:P,endpoint:PathEndpoint,target:Point):SplitKind<P>
export function extendTrim<P extends EndpointPath>(source:P,options:ExtendTrimOptions):SplitKind<P>
export function extendTrim<P extends EndpointPath>(input:ExtendTrimInput<P>):SplitKind<P>
export function extendTrim(input:unknown,...rest:unknown[]):Path{
  const o=endpointArguments(input,rest),inputs=captureInputs()
  const source=consumePath(o.source,inputs,'source'),endpoint=checkedEndpoint(o.endpoint),target=tuple(o.target,inputs,'target')
  if(inputs&&sourceInspectionActive())inputs.push({role:'endpoint',value:endpoint})
  requirePrivateEndpointContour(source)
  if(demand.hasTransformedOpenPolyline(source)&&!demand.privateContourCallAllowed())
    throw Error('Unsupported private polyline endpoint: complete input contour proof unavailable')
  const operand=endpointOperand(source,true)
  let raw:unknown
  try{
    if(isRetainedPath(source)){
      raw=construct('extendTrim',{source:operand,endpoint,target})
      const receipt=retainedEndpointReceipt(raw,source)
      objectRecord(construct('nativePathVerifyEndpoint',{source:operand,endpoint,target,...receipt}),[])
      const result=decodeRetainedEndpoint(raw,source)
      bindPathCustody([{owner:result,kind:'retained',value:receipt.reference}])
      exactRetainedPaths.add(result)
      return retainInputs(result,inputs)
    }
    const operation={kind:'extendTrim',source:operand,endpoint,target}
    if(source.kind==='bezier'){
      raw=construct('bezierProcess',{operation})
      const receipt=objectRecord(raw,['path','certificate'])
      objectRecord(construct('bezierVerify',{operation,...receipt}),[])
    }else if(source.kind==='joinedPath'){
      const previous=operand as {path:object;certificate:object}
      raw=construct('ordinaryExtendTrim',{...previous,endpoint,target})
      const receipt=objectRecord(raw,['path','certificate'])
      objectRecord(construct('ordinaryVerifyEndpoint',{source:previous.certificate,endpoint,target,...receipt}),[])
    }else{
      raw=construct('ordinaryDerive',{operation})
      const receipt=objectRecord(raw,['path','certificate'])
      objectRecord(construct('ordinaryVerifyDerived',{operation,...receipt}),[])
    }
    const result=decodeOrdinaryEndpoint(raw,source.kind)
    bindOrdinaryPathCertificate(result,objectRecord(raw,['path','certificate']).certificate)
    if(source.kind==='polyline'&&demand.privateDemandActive()&&sourceInspectionActive()){
      endpointPolylineInputs.set(result,[source])
      const transformed=demand.hasTransformedOpenPolyline(source)
      const grounded=result.kind==='polyline'&&demand.privateContourCallAllowed()&&demand.hasGroundedOpenPolyline(source)&&exactRetainedPolyline(source,result,endpoint)
      if(!transformed||grounded)demand.rememberOpenPolylineContour(result)
      if(grounded)demand.rememberGroundedOpenPolyline(result,transformed)
    }
    return retainInputs(result,inputs)
  }catch(error){discardEndpointResult(raw,source);throw error}
}
function edgeArguments(input:unknown,rest:unknown[]){
  const named=rest.length===0
  if(!named&&rest.length!==2&&rest.length!==3&&rest.length!==4)throw new TypeError('Expected two paths, two endpoints and optional intersection index')
  return named?objectRecord(input,['line1','endpoint1','line2','endpoint2'],['intersectionIndex']):rest.length===2?{line1:input,line2:rest[0],...objectRecord(rest[1],['endpoint1','endpoint2'],['intersectionIndex'])}:{line1:input,endpoint1:rest[0],line2:rest[1],endpoint2:rest[2],intersectionIndex:rest[3]}
}
/** Connect two distinct path endpoints to a selected native intersection. */
export function edge<A extends EndpointPath,B extends EndpointPath>(line1:A,endpoint1:PathEndpoint,line2:B,endpoint2:PathEndpoint,intersectionIndex?:number):EdgeResult<A,B>
export function edge<A extends EndpointPath,B extends EndpointPath>(line1:A,line2:B,options:EdgeOptions):EdgeResult<A,B>
export function edge<A extends EndpointPath,B extends EndpointPath>(input:EdgeInput<A,B>):EdgeResult<A,B>
export function edge(input:unknown,...rest:unknown[]):EdgeResult{
  const o=edgeArguments(input,rest)
  const inputs=captureInputs(),line1=consumePath(o.line1,inputs,'line1'),line2=consumePath(o.line2,inputs,'line2')
  if(line1===line2)throw new TypeError('Edge requires distinct Paths')
  const endpoint1=checkedEndpoint(o.endpoint1),endpoint2=checkedEndpoint(o.endpoint2),intersectionIndex=measuredNumber(o.intersectionIndex??0,'intersectionIndex',inputs)
  if(!Number.isSafeInteger(intersectionIndex)||intersectionIndex<0)throw new TypeError('Expected a non-negative intersection index')
  if(inputs&&sourceInspectionActive())inputs.push({role:'endpoint1',value:endpoint1},{role:'endpoint2',value:endpoint2})
  requirePrivateEndpointContour(line1);requirePrivateEndpointContour(line2)
  if(demand.hasTransformedOpenPolyline(line1)||demand.hasTransformedOpenPolyline(line2))
    throw Error('Unsupported private polyline endpoint: complete input contour proof unavailable')
  const operation={sources:[endpointOperand(line1),endpointOperand(line2)],endpoints:[endpoint1,endpoint2],intersectionIndex}
  let raw:unknown
  const source=[line1,line2] as const
  const peer=(i:number)=>raw&&typeof raw==='object'&&Array.isArray((raw as {outputs?:unknown}).outputs)?(raw as {outputs:unknown[]}).outputs[i]:undefined
  try{
    raw=construct('retainedEdge',{operation})
    const result=objectRecord(raw,['target','outputs'])
    if(!Array.isArray(result.outputs)||result.outputs.length!==2)throw Error('Invalid native edge pair')
    const receipts=source.map((path,i)=>isRetainedPath(path)?retainedEndpointReceipt(peer(i),path):objectRecord(peer(i),['path','certificate']))
    objectRecord(construct('verifyRetainedEdge',{operation,target:result.target,outputs:receipts}),[])
    const owners=source.map((path,i)=>isRetainedPath(path)?decodeRetainedEndpoint(peer(i),path):decodeOrdinaryEndpoint(peer(i),path.kind))
    const intersection=pointFromPair(result.target)
    bindPathCustody(owners.map((owner,i)=>isRetainedPath(source[i]!)?
      {owner,kind:'retained',value:(receipts[i] as {reference:unknown}).reference}:
      {owner,kind:'ordinary',value:(receipts[i] as {certificate:unknown}).certificate}))
    for(let i=0;i<owners.length;i++)if(isRetainedPath(source[i]!))exactRetainedPaths.add(owners[i]!)
    const pair=Object.freeze({first:owners[0]!,second:owners[1]!,intersection})
    edgePairs.add(pair)
    if(source.some(path=>path.kind==='polyline')&&demand.privateDemandActive()&&sourceInspectionActive()){
      endpointPolylineInputs.set(pair,source)
      for(const owner of owners)if(owner.kind==='polyline'&&!owner.closed)demand.rememberOpenPolylineContour(owner)
    }
    return retainInputs(pair,inputs)
  }catch(error){discardEndpointResult(peer(0),line1);discardEndpointResult(peer(1),line2);throw error}
}
export type CornerOptions=EdgeOptions & Readonly<{radius:number}>
export type CornerInput<A extends Path=Path,B extends Path=Path>=Readonly<{line1:A;line2:B}>&CornerOptions
export type CornerTrim<P extends Path>=P extends Segment?Segment:OffsetPath
export type CornerResult<A extends Path=Path,B extends Path=Path>=Readonly<{first:CornerTrim<A>;second:CornerTrim<B>;arc:Arc}>

function cornerOperand(path:Path):object{
  return path.kind==='polyline'?ordinaryOperand(path):endpointOperand(path)
}
function decodeCornerTrim(value:unknown,source:Path){
  if(source.kind!=='segment'){
    const raw=objectRecord(value,['path','reference','measurement','warnings'])
    const owner=segmentedPathResult(raw,'offsetLine',undefined,'verifiedMeasuredOffset',true)
    if(owner.kind!=='offsetLine')throw Error('Invalid sampled corner trim')
    return {owner,kind:'retained' as const,value:raw.reference}
  }
  const raw=objectRecord(value,['path','certificate'])
  const owner=decodeOrdinaryEndpoint(raw,'segment')
  if(owner.kind!=='segment')throw Error('Invalid straight corner trim')
  return {owner,kind:'ordinary' as const,value:raw.certificate}
}
/** Trim two paths and construct the directed arc from the first tangent to the second. Radius is in mm. */
export function corner<A extends Path,B extends Path>(line1:A,endpoint1:PathEndpoint,line2:B,endpoint2:PathEndpoint,radius:number,intersectionIndex?:number):CornerResult<A,B>
export function corner<A extends Path,B extends Path>(line1:A,line2:B,options:CornerOptions):CornerResult<A,B>
export function corner<A extends Path,B extends Path>(input:CornerInput<A,B>):CornerResult<A,B>
export function corner(input:unknown,...rest:unknown[]):CornerResult{
  let o:Record<string,unknown>
  if(!rest.length)o=objectRecord(input,['line1','endpoint1','line2','endpoint2','radius'],['intersectionIndex'])
  else if(rest.length===2)o={line1:input,line2:rest[0],...objectRecord(rest[1],['endpoint1','endpoint2','radius'],['intersectionIndex'])}
  else if(rest.length===4||rest.length===5)o={line1:input,endpoint1:rest[0],line2:rest[1],endpoint2:rest[2],radius:rest[3],intersectionIndex:rest[4]}
  else throw new TypeError('Expected two paths, two endpoints, radius and optional intersection index')
  const inputs=captureInputs(),line1=consumePath(o.line1,inputs,'line1'),line2=consumePath(o.line2,inputs,'line2')
  if(line1===line2)throw new TypeError('Corner requires distinct Paths')
  const endpoint1=checkedEndpoint(o.endpoint1),endpoint2=checkedEndpoint(o.endpoint2)
  const radius=measuredNumber(o.radius,'radius',inputs)
  if(radius<=0)throw new TypeError('Expected a positive corner radius')
  const index=Object.hasOwn(o,'intersectionIndex')?o.intersectionIndex:undefined
  const intersectionIndex=measuredNumber(index===undefined?0:index,'intersectionIndex',inputs)
  if(!Number.isSafeInteger(intersectionIndex)||intersectionIndex<0)throw new TypeError('Expected a non-negative intersection index')
  if(inputs&&sourceInspectionActive())inputs.push({role:'endpoint1',value:endpoint1},{role:'endpoint2',value:endpoint2})
  const operation={sources:[cornerOperand(line1),cornerOperand(line2)],endpoints:[endpoint1,endpoint2],radius,intersectionIndex}
  const packet=construct('retainedCorner',{operation})
  try{
    const {outputs}=objectRecord(packet,['outputs'])
    if(!Array.isArray(outputs)||outputs.length!==3)throw Error('Invalid native corner packet')
    objectRecord(construct('verifyRetainedCorner',{operation,outputs}),[])
    const first=decodeCornerTrim(outputs[0],line1)
    const second=decodeCornerTrim(outputs[1],line2)
    const receipt=objectRecord(outputs[2],['path','certificate'])
    const arc=decodeOrdinaryEndpoint(receipt,'arc')
    if(arc.kind!=='arc')throw Error('Invalid corner arc')
    const members=[first,second,{owner:arc,kind:'ordinary' as const,value:receipt.certificate}]
    bindPathCustody(members)
    for(const member of members)if(member.kind==='retained')exactRetainedPaths.add(member.owner)
    const triple=Object.freeze({first:first.owner,second:second.owner,arc})
    if(inputs)cornerResults.set(triple,{endpoint1,endpoint2,radius,intersectionIndex})
    return retainInputs(triple,inputs)
  }catch(error){discardPacket(packet);throw error}
}
/** Split at a native interior point, retaining the concrete path kind. Neither input is mutated. */
const cornerResults=new WeakMap<object,CornerArguments>()
const edgePairs=new WeakSet<object>()
const splitPairs=new WeakSet<object>()
export function split<P extends Path>(source:P,at:Point):SplitResult<P>
export function split<P extends Path>(input:SplitInput<P>):SplitResult<P>
export function split(input:unknown,...rest:unknown[]):SplitResult {
  const o=namedOrPositional(input,rest,['source','at'])
  const source=o.source,inputs=captureInputs()
  const carrier=nativePathInput(source,inputs,'source'),at=tuple(o.at,inputs,'at')
  const path=source as Path
  const retained=path.kind==='offsetLine'||isOffsetJoin(path)
  if(!retained&&ordinaryPathCertificate(path))return retainInputs(certifiedOrdinarySplit(path,at),inputs)
  if(retained&&exactRetainedPaths.has(path)){
    const source=nativePathReference(path)
    if(!source)throw Error('Native exact split reference unavailable')
    const result=construct('split',{source,at,exact:true,...nativeRequiredRetention()})
    const peer=(side:'near'|'far')=>result&&typeof result==='object'?(result as Record<string,unknown>)[side]:undefined
    try{
      const raw=objectRecord(result,['near','far','station'])
      const station=extractStation(raw.station),receipts=[exactRetainedReceipt(raw.near),exactRetainedReceipt(raw.far)]
      objectRecord(construct('nativePathVerifyExact',{operation:{kind:'split',source,at,station},outputs:receipts}),[])
      const kind=path.kind==='offsetLine'?'offsetLine':'joinedPath'
      const near=decodeExactRetained(raw.near,kind,false),far=decodeExactRetained(raw.far,kind,false)
      bindNativePaths([{owner:near,value:receipts[0]!.reference},{owner:far,value:receipts[1]!.reference}])
      const pair=Object.freeze({near,far});splitPairs.add(pair)
      return retainInputs(pair,inputs)
    }catch(error){discardResultReference(peer('near'));discardResultReference(peer('far'));throw error}
  }
  const result=construct('split',{source:carrier,at,...(retained?nativeRequiredRetention():{})})
  if(retained){
    // Full roster validation is inside the cleanup boundary. Even an invalid
    // outer envelope can still have two actual allocated, unpublished peers.
    const ownPeer=(name:'near'|'far')=>result!==null&&typeof result==='object'&&Object.hasOwn(result,name)?(result as Record<string,unknown>)[name]:undefined
    try{
      const raw=objectRecord(result,['near','far'])
      const half=(value:unknown)=>path.kind==='offsetLine'?segmentedPathResult(value,'offsetLine',undefined,'pair'):
        segmentedPathResult(value,'joinedPath',undefined,{operation:'split',closed:false})
      const near=half(raw.near),far=half(raw.far)
      if(path.kind==='joinedPath'&&(!exactPoint(near.start,path.start)||!exactPoint(near.end,far.start)||!exactPoint(far.end,path.end)))
        throw Error('Inconsistent native joined split endpoints')
      bindNativePaths([{owner:near,value:ownNativeReference(raw.near)},{owner:far,value:ownNativeReference(raw.far)}])
      const pair=Object.freeze({near,far});splitPairs.add(pair)
      return retainInputs(pair,inputs)
    }catch(error){
      // Independently discard any supplied unpublished peer, including when
      // the other peer or its envelope is malformed. Live owners stay intact.
      discardResultReference(ownPeer('near'));discardResultReference(ownPeer('far'))
      throw error
    }
  }
  const raw=objectRecord(result,['near','far'])
  const shape=(value:unknown):Path=>{
    // Keep the runtime defensive offset rejection even though the preceding
    // retained branch now narrows the declared union for ordinary callers.
    switch(path.kind as Path['kind']){
      case 'segment':return pathResult('segment',objectRecord(value,pathFields))
      case 'arc':return arcResult(value,(path as Arc).center)
      case 'bezier':return bezierResult(value)
      case 'polyline':return polylineResult(value)
      case 'joinedPath':return joinedPathResult(value)
      case 'offsetLine':throw Error('Invalid ordinary split path')
    }
  }
  const pair=Object.freeze({near:shape(raw.near),far:shape(raw.far)})
  const origin:LazySplitOrigin={source:path,at,near:new WeakRef(pair.near),far:new WeakRef(pair.far)}
  recordDirectOrdinaryOrigin(pair.near,{kind:'split',pair:origin})
  recordDirectOrdinaryOrigin(pair.far,{kind:'split',pair:origin})
  splitPairs.add(pair)
  return retainInputs(pair,inputs)
}
function nativeExtractBoundary(value:unknown,inputs:ConsumedInput[]|undefined,role:string):object{
  if(value==='start'||value==='end'){
    if(inputs&&sourceInspectionActive())inputs.push({role,value})
    return {kind:value}
  }
  return {kind:'point',value:tuple(value,inputs,role)}
}
function extractStation(value:unknown,segmentCount=Infinity):ExtractStation{
  const raw=objectRecord(value,['segmentIndex','t']),segmentIndex=finite(raw.segmentIndex,'segmentIndex'),t=finite(raw.t,'station')
  if(!Number.isSafeInteger(segmentIndex)||segmentIndex<0||segmentIndex>=segmentCount||t<0||t>1)throw Error('Invalid WASM extraction station')
  return Object.freeze({segmentIndex,t})
}
/** Non-destructively retain the directed interval between two unique source stations. */
export function extract<L extends ExtractBoundary,R extends ExtractBoundary>(source:Path,left:L,right:R):ExtractedPath
export function extract<L extends ExtractBoundary,R extends ExtractBoundary>(input:ExtractInput<L,R>):ExtractedPath
export function extract(input:unknown,...rest:unknown[]):ExtractedPath{
  const o=namedOrPositional(input,rest,['source','left','right'])
  const inputs=captureInputs()
  const path=consumePath(o.source,inputs,'source')
  const retained=path.kind==='offsetLine'||isOffsetJoin(path)
  const source=retained?requiredPathReference(path):nativePathCarrier(path)
  if(!source)throw Error('Native offset extraction reference unavailable')
  const left=nativeExtractBoundary(o.left,inputs,'left'),right=nativeExtractBoundary(o.right,inputs,'right')
  if(!retained&&ordinaryPathCertificate(path)){
    const derived=ordinaryOperation(path,'extract',{left,right})
    let raw:unknown
    try{
      raw=construct(derived.process,{operation:derived.operation})
      const receipt=objectRecord(raw,['path','certificate','extractionStations'])
      objectRecord(construct(derived.verify,{operation:derived.operation,...receipt}),[])
      const stations=objectRecord(receipt.extractionStations,['left','right'])
      const extracted=segmentedPathResult({path:receipt.path},'joinedPath',Object.freeze({left:extractStation(stations.left),right:extractStation(stations.right)}),'certifiedOrdinary') as ExtractedPath
      bindOrdinaryPathCertificate(extracted,receipt.certificate)
      return retainInputs(extracted,inputs)
    }catch(error){discardOrdinaryPeer(raw);throw error}
  }
  if(retained){
    const segmentCount=joinedEvidence.get(path as JoinedPath|OffsetPath)!.segments.length
    const receipt=construct('extract',{source,left,right,...nativeRequiredRetention()})
    if(exactRetainedPaths.has(path)){
      try{
        const raw=objectRecord(receipt,['path','reference','measurement','offsetDerived','extractionStations'])
        const bounds=objectRecord(raw.extractionStations,['left','right'])
        const stations=Object.freeze({left:extractStation(bounds.left,segmentCount),right:extractStation(bounds.right,segmentCount)})
        objectRecord(construct('nativePathVerifyOffsetJoined',{reference:raw.reference,path:raw.path,measurement:raw.measurement,source,extractionStations:stations}),[])
        const extracted=decodeExactRetained(receipt,'joinedPath',false,stations) as ExtractedPath
        bindNativePath(extracted,raw.reference)
        return retainInputs(extracted,inputs)
      }catch(error){discardResultReference(receipt);throw error}
    }
    return retainInputs(segmentedPathResult(receipt,'joinedPath',undefined,{operation:'extract',closed:false,reference:source,segmentCount}) as ExtractedPath,inputs)
  }
  const result=objectRecord(construct('extract',{source,left,right}),['path','extractionStations'])
  const stations=objectRecord(result.extractionStations,['left','right'])
  return retainInputs(recordDirectOrdinaryOrigin(joinedPathResult({path:result.path},Object.freeze({left:extractStation(stations.left),right:extractStation(stations.right)})),{kind:'extract',source:path,left,right}),inputs)
}
function onLinePlacement(raw:Record<string,unknown>):{from:PathEndpoint;kind:'distance'|'ratio';amount:unknown}{
  const endpoint=Object.hasOwn(raw,'from')?raw.from:undefined,from=endpoint===undefined?'start':endpoint
  if(from!=='start'&&from!=='end')throw new TypeError('from must be start or end')
  const distance=Object.hasOwn(raw,'distance'),ratio=Object.hasOwn(raw,'ratio')
  if(distance===ratio)throw new TypeError('Specify exactly one of distance or ratio')
  const kind=distance?'distance' as const:'ratio' as const
  return {from,kind,amount:raw[kind]}
}
function onLineRaw(input:unknown,rest:readonly unknown[]){
  const positional=rest.length>0
  let raw:Record<string,unknown>
  if(!positional)raw=objectRecord(input,['path'],['distance','ratio','from'])
  else if(typeof rest[0]==='number'){
    if(rest.length>2)throw new TypeError('Too many onLine arguments')
    raw={path:input,distance:rest[0],from:rest[1]}
  }else{
    if(rest.length!==1)throw new TypeError('Expected a path and onLine options')
    const options=objectRecord(rest[0],[],['distance','ratio','from'])
    raw={path:input,...(Object.hasOwn(options,'distance')?{distance:options.distance}:{}),...(Object.hasOwn(options,'ratio')?{ratio:options.ratio}:{}),...(Object.hasOwn(options,'from')?{from:options.from}:{})}
  }
  return raw
}
/** Place a point a signed distance in mm along a measured path. */
export function onLine(path:Path,distance:number,from?:PathEndpoint):Point
/** Place a point by signed distance or length ratio from a chosen endpoint. */
export function onLine<O extends object & OnLineOptions>(path:Path,options:CheckedAngularOptions<O,OnLineOptions>):Point
export function onLine(input:OnLineInput):Point
export function onLine(input:unknown,...rest:unknown[]):Point{
  const raw=onLineRaw(input,rest)
  const value=raw.path
  if(!value||typeof value!=='object'||!paths.has(value))throw new TypeError('Expected a constructed Path')
  const path=value as Path,{from,kind,amount}=onLinePlacement(raw)
  const inputs=stationDragActive()?[]:captureInputs()
  inputs?.push({role:'path',value:path})
  if(inputs&&(sourceInspectionActive()||stationDragActive()))inputs.push({role:'from',value:from})
  const number=measuredNumber(amount,kind,inputs)
  return retainInputs(pointResult(construct('onLine',{...measurementPath(path),from,placement:{kind,value:number}})),inputs)
}
/** Two constructed points in the Y-up drafting plane. */
export type PointMeasurementInput = Readonly<{point1:Point;point2:Point}>
export type LineDistanceInput = Readonly<{point:Point;line:Segment}>
export type LineAngleInput = Readonly<{line1:Path;endpoint1:PathEndpoint;line2:Path;endpoint2:PathEndpoint}>
export type PathDistanceInput = PointMeasurementInput & Readonly<{path:Path}>
export type TangentAngleInput = Readonly<{path:Path;point:Point}>
function scalarResult(value:unknown):number {
  return finite(objectRecord(value,['value']).value,'measurement')
}
function consumePath(value:unknown,inputs:ConsumedInput[]|undefined,role:string):Path {
  if(!value||typeof value!=='object'||!paths.has(value))throw new TypeError('Expected a constructed Path')
  if(inputs)inputs.push({role,value:value as Path})
  return value as Path
}
function nativePathInput(value:unknown,inputs?:ConsumedInput[],role='path'):object {
  return nativePathCarrier(consumePath(value,inputs,role))
}
type MeasurementOperation='spreadAngle'|'distance'|'angle'|'lineDistance'|'lineAngle'|'pathDistance'|'tangentAngle'
type MeasurementTrace={operation:MeasurementOperation;angle?:Readonly<{length:number;spread:number;result:number}>;inputs?:readonly ConsumedInput[]}
let measurementTrace:MeasurementTrace|undefined
function measure(operation:MeasurementOperation,input:unknown,rest:readonly unknown[],roles:readonly string[]):number{
  const capture=measurementTrace?.operation===operation?measurementTrace:undefined
  const inputs:ConsumedInput[]|undefined=capture?[]:undefined
  const o=namedOrPositional(input,rest,roles)
  const args:Record<string,unknown>={}
  for(const role of roles){
    if(role==='line'){
      const value=o[role]
      if(!value||typeof value!=='object'||!paths.has(value)||(value as Path).kind!=='segment')throw new TypeError('lineDistance requires a constructed Segment')
      args[role]=nativePathInput(value,inputs,role)
    }else if(role==='endpoint1'||role==='endpoint2'){
      const value=o[role]
      if(value!=='start'&&value!=='end')throw new TypeError('Expected start or end endpoint')
      args[role]=value
      if(inputs)inputs.push({role,value})
    }else if(role==='path'){Object.assign(args,measurementPath(consumePath(o[role],inputs,role)))}
    else args[role]=role==='line1'||role==='line2'?nativePathInput(o[role],inputs,role):tuple(o[role],inputs,role)
  }
  const value=scalarResult(construct(operation,args))
  // A named getter may call this operation recursively. Only the successful
  // outer invocation publishes its own local operands; no argument reread.
  if(capture)capture.inputs=inputs!
  return value
}
/** Select a native intersection by zero-based traversal order; extensions are off by default. */
export function intersection(input:IntersectionInput):Point
export function intersection<O extends IntersectionOptions>(line1:Path,line2:Path,options?:CheckedAngularOptions<O,IntersectionOptions>):Point
export function intersection(line1:Path,line2:Path,index:number,extensions?:boolean):Point
export function intersection(input:unknown,...rest:unknown[]):Point{
  const args=intersectionArguments(input,rest),inputs=captureInputs()
  const line1=nativePathInput(args.first,inputs,'line1'),line2=nativePathInput(args.second,inputs,'line2')
  if(args.first===args.second)throw new TypeError('Cannot intersect the same constructed Path twice')
  const index=intersectionIndex(args.options,inputs),extensions=intersectionExtensions(args.options)
  if(inputs&&sourceInspectionActive())inputs.push({role:'extensions',value:extensions})
  return retainInputs(pointResult(construct('intersection',{line1,line2,index,extensions})),inputs)
}
function intersectionArguments(input:unknown,rest:readonly unknown[]){
  const named=rest.length===0
  const o=named?objectRecord(input,['line1','line2'],['index','extensions']):positionalOrNamedOptions(rest.slice(1),['index','extensions'])
  return {first:named?o.line1:input,second:named?o.line2:rest[0],options:o}
}
function intersectionIndex(o:Record<string,unknown>,inputs?:ConsumedInput[]):number{
  const indexValue=Object.hasOwn(o,'index')?o.index:undefined,index=measuredNumber(indexValue===undefined?0:indexValue,'index',inputs)
  if(!Number.isSafeInteger(index)||index<0)throw new TypeError('Intersection index must be a non-negative safe integer')
  return index
}
function intersectionExtensions(o:Record<string,unknown>):boolean{
  const extensionValue=Object.hasOwn(o,'extensions')?o.extensions:undefined,extensions=extensionValue===undefined?false:extensionValue
  if(typeof extensions!=='boolean')throw new TypeError('extensions must be boolean')
  return extensions
}
function featureSegmentIndex(o:Record<string,unknown>,inputs?:ConsumedInput[]):number{
  const raw=Object.hasOwn(o,'segmentIndex')?o.segmentIndex:undefined
  const index=measuredNumber(raw===undefined?0:raw,'segmentIndex',inputs)
  if(!Number.isSafeInteger(index)||index<0)throw new TypeError('segmentIndex must be a non-negative safe integer')
  return index
}
/** Maximum projection of a selected cubic in the specified Y-up direction (degrees). */
export function bezierExtremePoint(input:BezierExtremeInput):Point
export function bezierExtremePoint(source:Path,direction:number,segmentIndex?:number):Point
export function bezierExtremePoint<O extends BezierExtremeOptions>(source:Path,options:CheckedAngularOptions<O,BezierExtremeOptions>):Point
export function bezierExtremePoint(input:unknown,...rest:unknown[]):Point{
  const args=bezierExtremeArguments(input,rest),inputs=captureInputs()
  const source=nativePathInput(args.source,inputs,'source')
  const direction=measuredNumber(args.options.direction,'direction',inputs),segmentIndex=featureSegmentIndex(args.options,inputs)
  return retainInputs(pointResult(construct('bezierExtremePoint',{source,direction,segmentIndex})),inputs)
}
function bezierExtremeArguments(input:unknown,rest:readonly unknown[]){
  const named=rest.length===0
  if(rest.length>2)throw new TypeError('Too many Bezier feature arguments')
  const o=named?objectRecord(input,['source','direction'],['segmentIndex']):
    rest.length===1&&typeof rest[0]==='object'&&rest[0]!==null?objectRecord(rest[0],['direction'],['segmentIndex']):
      {direction:rest[0],segmentIndex:rest[1]}
  return {source:named?o.source:input,options:o}
}
/** Maximum unsigned deviation of the selected cubic from its endpoint chord. */
export function bezierBulgePoint(input:BezierBulgeInput):Point
export function bezierBulgePoint(source:Path,segmentIndex?:number):Point
export function bezierBulgePoint<O extends BezierFeatureOptions>(source:Path,options:CheckedAngularOptions<O,BezierFeatureOptions>):Point
export function bezierBulgePoint(input:unknown,...rest:unknown[]):Point{
  const args=bezierBulgeArguments(input,rest),inputs=captureInputs()
  const source=nativePathInput(args.source,inputs,'source'),segmentIndex=featureSegmentIndex(args.options,inputs)
  return retainInputs(pointResult(construct('bezierBulgePoint',{source,segmentIndex})),inputs)
}
function bezierBulgeArguments(input:unknown,rest:readonly unknown[]){
  // A real constructed Path passed alone selects the default segment.
  const named=rest.length===0&&!(typeof input==='object'&&input!==null&&paths.has(input))
  const o=named?objectRecord(input,['source'],['segmentIndex']):positionalOrNamedOptions(rest,['segmentIndex'])
  return {source:named?o.source:input,options:o}
}
function tangentOffsetArguments(input:unknown,rest:readonly unknown[]){
  const named=rest.length===0
  if(!named&&(rest.length<2||rest.length>3))throw new TypeError('Expected named inputs or line, base, and distance/options')
  const o=named?objectRecord(input,['line','base','distance'],['angle','curveSide']):
    rest.length===2&&typeof rest[1]==='object'&&rest[1]!==null?objectRecord(rest[1],['distance'],['angle','curveSide']):
      {distance:rest[1],angle:rest[2]}
  return {line:named?o.line:input,base:named?o.base:rest[0],options:o}
}
function tangentOffsetMode(o:Record<string,unknown>):{kind:'curveSide';side:CurveSide}|{kind:'angle';angle:unknown}{
  const angle=Object.hasOwn(o,'angle')?o.angle:undefined,curveSide=Object.hasOwn(o,'curveSide')?o.curveSide:undefined
  if(curveSide!==undefined&&angle!==undefined)throw new TypeError('Specify either angle or curveSide, not both')
  if(curveSide!==undefined){
    if(curveSide!=='convex'&&curveSide!=='concave')throw new TypeError('curveSide must be convex or concave')
    return {kind:'curveSide',side:curveSide}
  }
  return {kind:'angle',angle:angle===undefined?0:angle}
}
/** Offset from a path at a base point, using relative tangent angle or cubic curvature side. */
export function tangentOffset(input:TangentOffsetInput):Point
export function tangentOffset(line:Path,base:Point,distance:number,angle?:number):Point
export function tangentOffset<O extends TangentOffsetOptions>(line:Path,base:Point,options:CheckedAngularOptions<O,TangentOffsetOptions>):Point
export function tangentOffset(input:unknown,...rest:unknown[]):Point{
  const args=tangentOffsetArguments(input,rest)
  const inputs=tangentDragActive()?[]:captureInputs()
  const line=nativePathInput(args.line,inputs,'line'),base=tuple(args.base,inputs,'base')
  const distance=measuredNumber(args.options.distance,'distance',inputs)
  const placement=tangentOffsetMode(args.options)
  let mode:object
  if(placement.kind==='curveSide'){
    if(inputs&&(sourceInspectionActive()||tangentDragActive()))inputs.push({role:'curveSide',value:placement.side})
    mode=placement
  }else mode={kind:'angle',angle:measuredNumber(placement.angle,'angle',inputs)}
  if(placement.kind==='angle'&&(sourceInspectionActive()&&!demand.privateDemandActive()||tangentDragActive())){
    const receipt=objectRecord(construct('tangentOffset',{line,base,distance,mode:{...mode,includeTangent:true}}),['point','tangentAngleDeg'])
    const result=pointFromPair(receipt.point)
    tangentDirections.set(result,finite(receipt.tangentAngleDeg,'native tangent'))
    return retainInputs(result,inputs)
  }
  return retainInputs(pointResult(construct('tangentOffset',{line,base,distance,mode})),inputs)
}
/** Select a common tangent to the underlying circles of two arcs. Both choices are required. */
export function commonTangent(input:CommonTangentInput):Segment
export function commonTangent(first:Path,second:Path,kind:TangentKind,side:TangentSide):Segment
export function commonTangent<O extends CommonTangentOptions>(first:Path,second:Path,options:CheckedAngularOptions<O,CommonTangentOptions>):Segment
export function commonTangent(input:unknown,...rest:unknown[]):Segment{
  const args=commonTangentArguments(input,rest),inputs=captureInputs()
  const first=consumePath(args.first,inputs,'first'),second=consumePath(args.second,inputs,'second')
  const {kind,side}=commonTangentChoices(args.options)
  if(inputs&&sourceInspectionActive())inputs.push({role:'kind',value:kind},{role:'side',value:side})
  const operands={first:nativePathCarrier(first),second:nativePathCarrier(second),kind,side}
  const result=pathResult('segment',objectRecord(construct('commonTangent',operands),pathFields))
  // Certified arc carriers borrow their owners' native tokens until lazy issuance.
  return retainInputs(recordDirectOrdinaryOrigin(result,{kind:'primitive',construction:{op:'commonTangent',...operands},owners:[first,second]}),inputs)
}
function commonTangentArguments(input:unknown,rest:readonly unknown[]){
  const o=rest.length===2?objectRecord(rest[1],['kind','side']):namedOrPositional(input,rest,['first','second','kind','side'])
  return {first:rest.length===2?input:o.first,second:rest.length===2?rest[0]:o.second,options:o}
}
function commonTangentChoices(o:Record<string,unknown>):{kind:TangentKind;side:TangentSide}{
  const kind=o.kind,side=o.side
  if(kind!=='external'&&kind!=='internal')throw new TypeError('kind must be external or internal')
  if(side!=='left'&&side!=='right')throw new TypeError('side must be left or right')
  return {kind,side}
}
/** Euclidean distance between two points in mm. */
export function distance(point1:Point,point2:Point):number
export function distance(input:PointMeasurementInput):number
export function distance(input:unknown,...rest:unknown[]):number {
  return measure('distance',input,rest,['point1','point2'])
}
/** Direction from point1 to point2 in Y-up degrees, counterclockwise from +X. Coincident points give zero. */
export function angle(point1:Point,point2:Point):number
export function angle(input:PointMeasurementInput):number
export function angle(input:unknown,...rest:unknown[]):number {
  return measure('angle',input,rest,['point1','point2'])
}
/** Central angle in degrees for radius length and chord spread, in millimetres. */
export type SpreadAngleInput=Readonly<{length:number;spread:number}>
export function spreadAngle(length:number,spread:number):number
export function spreadAngle(input:SpreadAngleInput):number
export function spreadAngle(input:unknown,...rest:unknown[]):number{
  const o=namedOrPositional(input,rest,['length','spread'])
  const capture=measurementTrace?.operation==='spreadAngle'?measurementTrace:undefined
  const length=finite(o.length,'length'),spread=finite(o.spread,'spread')
  const result=scalarResult(construct('spreadAngle',{length,spread}))
  if(capture){
    capture.angle={length,spread,result}
    capture.inputs=[{role:'length',value:length},{role:'spread',value:spread}]
  }
  return result
}
/** Distance in mm along the path between two uniquely located points (shorter route on a closed path). */
/** Perpendicular distance in mm to an infinite strict line (Segment), not its finite extent. */
export function lineDistance(point:Point,line:Segment):number
export function lineDistance(input:LineDistanceInput):number
export function lineDistance(input:unknown,...rest:unknown[]):number{
  return measure('lineDistance',input,rest,['point','line'])
}
/** Smaller directionless angle (0–90 degrees) between explicitly selected path endpoint tangents. */
export function lineAngle(line1:Path,endpoint1:PathEndpoint,line2:Path,endpoint2:PathEndpoint):number
export function lineAngle(input:LineAngleInput):number
export function lineAngle(input:unknown,...rest:unknown[]):number{
  return measure('lineAngle',input,rest,['line1','endpoint1','line2','endpoint2'])
}
export function pathDistance(path:Path,point1:Point,point2:Point):number
export function pathDistance(input:PathDistanceInput):number
export function pathDistance(input:unknown,...rest:unknown[]):number {
  return measure('pathDistance',input,rest,['path','point1','point2'])
}
/** Forward tangent at a uniquely located point on the path, in Y-up degrees. */
export function tangentAngle(path:Path,point:Point):number
export function tangentAngle(input:TangentAngleInput):number
export function tangentAngle(input:unknown,...rest:unknown[]):number {
  return measure('tangentAngle',input,rest,['path','point'])
}
type TransformSource = Point | Segment | Arc | Bezier | Polyline | JoinedPath | OffsetPath
type TransformLeafResult<S extends TransformSource> = S extends Point ? Point : S extends Arc ? Arc : S extends Bezier ? Bezier : S extends Polyline ? Polyline : S extends JoinedPath ? JoinedPath : S extends OffsetPath ? OffsetPath : Segment
type TransformCollection = readonly TransformTarget[]
type TransformRecord = Readonly<{[name:string]:TransformTarget;[partKind]?:never}>
type TransformTarget = TransformSource | Group | Part<object> | TransformCollection | TransformRecord
type TransformResult<S> = TransformTarget extends S ? S
  : S extends Group ? Group
  : S extends Part<object> ? {readonly [K in keyof S]: TransformResult<S[K]>}
  : S extends TransformSource ? TransformLeafResult<S>
  : S extends object ? {readonly [K in keyof S]: TransformResult<S[K]>}
  : S
export type TransformOptions = Readonly<{from:Point;to?:Point;angle?:number;scale?:number;mirrorX?:boolean}>
export type TransformInput<S extends TransformTarget=TransformTarget> = Readonly<{source:S}> & TransformOptions
export type MirrorMoveInput<S extends TransformTarget=TransformTarget> = Readonly<{source:S;axisPoint1:Point;axisPoint2:Point}>

const transformedCollections=new WeakMap<object,(site:string)=>void>()
const transformedGeometryRecords=new WeakSet<object>()
const sdkBindingContainers=new WeakSet<object>()
type SelectionField = object | number | string | boolean | null | undefined
type CollectionShape =
  | {kind:'group';members:readonly GroupMember[];owner:object|undefined}
  | {kind:'fields';array:boolean;entries:[string,SelectionField][];identity:object|undefined}

function transformCollection(source:object,transform:object,options:ConsumedInput[]|undefined):TransformTarget{
  const selected=new Set<TransformSource>()
  // Postorder snapshots retain direct edges. Resolve ownership only after
  // capture, since a forwarded Group can precede its Part in the selection.
  const shapes=new Map<object,CollectionShape>()
  const derived=new Map<object,object>()
  const visiting=new Set<object>()
  // A plain container with scalar descendants may also be selected outside
  // its Part. Recheck that boundary even on a memoized visit.
  const requiresPart=new Set<object>()
  let hasGroup=false

  function captureGroup(root:Group){
    // Group edges are already immutable and acyclic. Keep deep shared DAGs
    // off the call stack, visiting members in authored order.
    const stack=[{handle:root,index:0}]
    while(stack.length){
      const frame=stack[stack.length-1]!
      const {members,invocation}=groups.get(frame.handle)!
      if(frame.index===members.length){
        shapes.set(frame.handle,{kind:'group',members,owner:invocation})
        stack.pop()
        continue
      }
      const member=members[frame.index++]!
      if(groups.has(member)){
        if(!shapes.has(member))stack.push({handle:member as Group,index:0})
      }else selected.add(member as TransformSource)
    }
    hasGroup=true
  }

  function capture(value:object,insidePart:boolean){
    if(points.has(value)||paths.has(value)){
      selected.add(value as TransformSource)
      return
    }
    if(visiting.has(value))throw new TypeError('Expected an acyclic geometry collection')
    if(shapes.has(value)){
      if(!insidePart&&requiresPart.has(value))throw new TypeError('Expected a geometry collection member')
      return
    }
    if(groups.has(value))return captureGroup(value as Group)
    const owner=partResults.get(value)
    const identity=owner&&Object.freeze({})
    if(owner&&identity)derived.set(owner,identity)
    const fields=partDrawings.get(value)??value
    const array=Array.isArray(fields)
    if(Object.getPrototypeOf(fields)!==(array?Array.prototype:Object.prototype))
      throw new TypeError('Expected an array or named geometry record')
    const keys=Reflect.ownKeys(fields)
    if(array&&keys.length!==fields.length+1)throw new TypeError('Expected a dense geometry array')
    const names=array?Array.from({length:fields.length},(_,i)=>String(i)):keys
    const entries:[string,SelectionField][]=[]
    visiting.add(value)
    const metadata=insidePart||!!owner
    for(const name of names){
      if(owner&&name===partKind)continue
      if(typeof name!=='string')throw new TypeError('Expected named geometry fields')
      // Never invoke an accessor while determining the native target roster.
      const descriptor=Object.getOwnPropertyDescriptor(fields,name)
      if(!descriptor||!('value' in descriptor)||!descriptor.enumerable)throw new TypeError('Expected a geometry field: '+name)
      const field=descriptor.value
      if(field!==null&&typeof field==='object'){
        capture(field,metadata)
        if(!owner&&requiresPart.has(field))requiresPart.add(value)
      }else{
        if(!metadata||!(field==null||['number','string','boolean'].includes(typeof field)))
          throw new TypeError('Expected a geometry collection member')
        if(!owner)requiresPart.add(value)
      }
      entries.push([name,field])
    }
    // Whole-Part transforms include public geometry even when it is not drawn.
    // Do not add those refs to the private drawing record.
    if(fields!==value)for(const name of Object.keys(value)){
      const ref=Object.getOwnPropertyDescriptor(value,name)!.value
      if(ref!==null&&typeof ref==='object')capture(ref,true)
    }
    visiting.delete(value)
    shapes.set(value,{kind:'fields',array,entries,identity})
  }
  capture(source,false)
  if(!selected.size&&!hasGroup&&!derived.size)throw new TypeError('Expected a nonempty geometry collection')
  const projections=new Map<Point,{path:TransformSource;role:'start'|'end'|'center'}>()
  for(const candidate of selected){
    if(!paths.has(candidate))continue
    const path=candidate as Path
    const entries:[Point,'start'|'end'|'center'][]=[[path.start,'start'],[path.end,'end']]
    if(path.kind==='arc')entries.push([(path as Arc).center,'center'])
    for(const [point,role] of entries){
      if(!selected.has(point))continue
      // Multiple native owners of a single selected projection require
      // the later derived-container correspondence contract. Never guess
      // a projection by comparing coincident coordinates.
      if(projections.has(point))throw new TypeError('Selected Point belongs to multiple path projections')
      projections.set(point,{path:candidate,role})
    }
  }
  const values=withTransformCustody(transform,prepare=>{
    const copies=new Map<object,object>()
    // Projected Points use their actual transformed path owner regardless
    // of whether the Point or the path arrived first in the authored array.
    for(const target of selected)if(paths.has(target))copies.set(target,prepare(target))
    for(const target of selected)if(points.has(target)){
      const projection=projections.get(target as Point)
      if(!projection)copies.set(target,prepare(target))
      else{
        const owner=copies.get(projection.path) as Path
        copies.set(target,projection.role==='center'?(owner as Arc).center:owner[projection.role])
      }
    }
    function resolve(field:SelectionField){
      return field!==null&&typeof field==='object'?copies.get(field)!:field
    }
    for(const [original,shape] of shapes){
      if(shape.kind==='group'){
        const owner=(shape.owner&&derived.get(shape.owner))??activeInvocation
        copies.set(original,registerGroup(shape.members.map(member=>copies.get(member) as GroupMember),owner))
      }else if(shape.array){
        const array=Object.freeze(shape.entries.map(([,member])=>resolve(member)))
        if(explicitDrawingContainers.has(original))explicitDrawingContainers.add(array)
        copies.set(original,array)
      }else{
        const fields=Object.fromEntries(shape.entries.map(([name,member])=>[name,resolve(member)]))
        if(explicitDrawingContainers.has(original))explicitDrawingContainers.add(fields)
        if(shape.identity&&partDrawings.has(original)){
          const refs=Object.fromEntries(Object.keys(original).map(name=>[name,resolve(Object.getOwnPropertyDescriptor(original,name)!.value)]))
          copies.set(original,registerPart(refs,shape.identity,fields))
        }else copies.set(original,shape.identity?registerPart(fields,shape.identity):Object.freeze(fields))
      }
    }
    const result=copies.get(source)!
    // Reuse the actual capture roster: TypeScript's structural type can
    // hide a Part/Group brand, but the native transform cannot.
    if(!hasGroup&&!derived.size&&!Array.isArray(result)&&selected.size)transformedGeometryRecords.add(result)
    if(sourceRecordingActive()){
      for(const [original,shape] of shapes)if(shape.kind==='fields')sdkBindingContainers.add(copies.get(original)!)
      transformedCollections.set(result,site=>{
        const call=beginCollectionSource(site,selected.size===0)
        if(!call)return
        for(const [original,shape] of shapes){
          if(shape.kind==='fields'&&shape.identity)call.part(original,copies.get(original)!)
        }
        for(const original of selected){
          // Explicit path projections already share the path's receipt.
          if(projections.has(original as Point))continue
          const output=copies.get(original) as TransformSource
          const coordinate=call.geometry()
          if(!coordinate)break
          const path=paths.has(output)?output as Path:undefined
          if(path)recordSourceGeometry(coordinate,path,[path.start,path.end],path.kind==='arc'?(path as Arc).center:undefined,path.kind)
          else recordSourceGeometry(coordinate,output,undefined,undefined,'point')
          if(coordinate.member===0)recordGeometryInvocation(output,'transform')
          if(options){
            const inputs:ConsumedInput[]=[{role:'source',value:original}]
            if(coordinate.member===0)inputs.push(...options)
            recordConsumedInputs(output,inputs,true)
          }
        }
      })
    }
    return result as TransformTarget
  })
  return values
}

function applyTransform(source:unknown,transform:object,inputs:ConsumedInput[]|undefined):TransformTarget{
  if(source&&typeof source==='object'&&!points.has(source)&&!paths.has(source))return transformCollection(source,transform,inputs)
  const result=withTransformCustody(transform,prepare=>prepare(source))
  if(demand.privateContourCallAllowed()&&paths.has(result)&&(result as Path).kind==='polyline'&&!(result as Polyline).closed&&source&&typeof source==='object'&&demand.hasGroundedOpenPolyline(source)){
    demand.rememberOpenPolylineContour(result)
    demand.rememberGroundedOpenPolyline(result,true)
  }
  // Successful native construction has checked the exact branded source.
  inputs?.unshift({role:'source',value:source as TransformSource})
  return retainInputs(result,inputs)
}

// Internal synchronous scope. Only verified outputs enter the packet.
// Lazy source certificates belong to their inputs even if preparation fails.
export function withTransformCustody<T>(transform:object,build:(prepare:(source:unknown)=>TransformSource)=>T):T{
  const pending:PendingPathCustody[]=[]
  try{
    const result=build(source=>prepareTransform(source,transform,pending))
    if(pending.length)bindPathCustody(pending)
    return result
  }catch(error){
    for(const {kind,value} of pending)
      discardPacket(kind==='ordinary'?{certificate:value}:{reference:value})
    throw error
  }
}

function prepareTransform(source:unknown,transform:object,pending:PendingPathCustody[]):TransformSource{
  if(!source||typeof source!=='object')throw new TypeError('Expected a constructed Point, Segment, Arc, Bezier, Polyline, JoinedPath or OffsetPath')
  if(points.has(source))return pointResult(construct('transformPoint',{source:tuple(source),transform}))
  const path=source as Path
  if(!paths.has(source)||(path.kind!=='segment'&&path.kind!=='arc'&&path.kind!=='bezier'&&path.kind!=='polyline'&&path.kind!=='joinedPath'&&path.kind!=='offsetLine'))throw new TypeError('Expected a constructed Point, Segment, Arc, Bezier, Polyline, JoinedPath or OffsetPath')
  if(path.kind==='offsetLine'||path.kind==='joinedPath'&&isOffsetJoin(path)){
    const reference=nativePathReference(path)
    if(!reference&&(path.kind!=='offsetLine'||exactRetainedPaths.has(path)||joinedEvidence.get(path as OffsetPath)?.measurement))
      throw Error('Transform requires a live native path reference')
    requireNativePathStore()
    const request={path:reference??canonicalPath(path),transform}
    return verifiedExactRetained({kind:'transform',...request},construct('nativePathTransform',request),path.kind,(path as JoinedPath|OffsetPath).closed,pending)
  }
  const {operation,process,verify}=ordinaryOperation(path,'transform',{transform})
  const raw=construct(process,{operation})
  try{
    const receipt=objectRecord(raw,['path','certificate'])
    objectRecord(construct(verify,{operation,...receipt}),[])
    const result=decodeOrdinaryDerived(receipt,path) as Segment|Arc|Bezier|Polyline|JoinedPath
    pending.push({owner:result,kind:'ordinary',value:receipt.certificate})
    return result
  }catch(error){discardPacket(raw);throw error}
}

/** Translate, optionally mirror X, scale and rotate in Y-up degrees around the destination.
 * Part scalar fields retain their original values. Read measurements from
 * the transformed geometry for updated lengths and angles. */
export function transform<S extends TransformTarget>(source:S,options:TransformOptions):TransformResult<S>
export function transform<S extends TransformTarget>(input:TransformInput<S>):TransformResult<S>
export function transform(input:unknown,...rest:unknown[]):unknown{
  if(rest.length>1)throw new TypeError('Too many transform arguments')
  const options=objectRecord(rest.length?rest[0]:input,rest.length?['from']:['source','from'],['to','angle','scale','mirrorX'])
  const inputs=captureInputs(),from=tuple(options.from,inputs,'from')
  const to=Object.hasOwn(options,'to')?tuple(options.to,inputs,'to'):from
  const angle=Object.hasOwn(options,'angle')?measuredNumber(options.angle,'angle',inputs):0
  const scale=Object.hasOwn(options,'scale')?measuredNumber(options.scale,'scale',inputs):1
  const suppliedMirror=Object.hasOwn(options,'mirrorX'),mirrorX=suppliedMirror?options.mirrorX:false
  if(scale<=0)throw new RangeError('Transform scale must be positive')
  if(typeof mirrorX!=='boolean')throw new TypeError('Expected boolean mirrorX')
  if(suppliedMirror&&sourceInspectionActive())inputs?.push({role:'mirrorX',value:mirrorX})
  return applyTransform(rest.length?input:options.source,{kind:'move',from,to,angle,scale,mirrorX},inputs)
}

/** Reflect across the infinite line through two distinct points. */
export function mirrorMove<S extends TransformTarget>(source:S,axisPoint1:Point,axisPoint2:Point):TransformResult<S>
export function mirrorMove<S extends TransformTarget>(input:MirrorMoveInput<S>):TransformResult<S>
export function mirrorMove(input:unknown,...rest:unknown[]):unknown{
  const args=namedOrPositional(input,rest,['source','axisPoint1','axisPoint2'])
  const inputs=captureInputs()
  return applyTransform(args.source,{kind:'reflect',axisPoint1:tuple(args.axisPoint1,inputs,'axisPoint1'),axisPoint2:tuple(args.axisPoint2,inputs,'axisPoint2')},inputs)
}

function rememberReversedPolylineContour(source:Path,result:Path){
  if(result.kind!=='polyline'||result.closed||!demand.hasOpenPolylineContour(source))return
  const transformed=demand.hasTransformedOpenPolyline(source),grounded=demand.privateContourCallAllowed()&&demand.hasGroundedOpenPolyline(source)
  if(transformed&&!grounded)return
  demand.rememberOpenPolylineContour(result)
  if(grounded)demand.rememberGroundedOpenPolyline(result,transformed)
}

export type ReverseInput = Readonly<{path:Path}>
/** Reverse traversal direction without recreating the original geometry. */
export function reverse(path:Segment):Segment
export function reverse(path:Bezier):Bezier
export function reverse(path:Arc):Arc
export function reverse(path:Polyline):Polyline
export function reverse(path:JoinedPath):JoinedPath
export function reverse(path:OffsetPath):OffsetPath
export function reverse(path:Path):Path
export function reverse(input:Readonly<{path:Segment}>):Segment
export function reverse(input:Readonly<{path:Bezier}>):Bezier
export function reverse(input:Readonly<{path:Arc}>):Arc
export function reverse(input:Readonly<{path:Polyline}>):Polyline
export function reverse(input:Readonly<{path:JoinedPath}>):JoinedPath
export function reverse(input:Readonly<{path:OffsetPath}>):OffsetPath
export function reverse(input:ReverseInput):Path
export function reverse(input:unknown,...rest:unknown[]):Path{
  if(rest.length)throw new TypeError('Too many reverse arguments')
  if(!input||typeof input!=='object')throw new TypeError('Expected a constructed Path')
  const pathValue=paths.has(input)?input:Object.hasOwn(input,'path')?objectRecord(input,['path']).path:undefined
  if(typeof pathValue!=='object'||pathValue===null||!paths.has(pathValue))throw new TypeError('Expected a constructed Path')
  const path=pathValue as Path
  const inputs=captureInputs()
  inputs?.push({role:'path',value:path})
  if(ordinaryPathCertificate(path)){
    const derived=ordinaryOperation(path,'reverse',{})
    let raw:unknown
    try{
      raw=construct(derived.process,{operation:derived.operation})
      const receipt=objectRecord(raw,['path','certificate'])
      objectRecord(construct(derived.verify,{operation:derived.operation,...receipt}),[])
      const result=decodeOrdinaryDerived(raw,path,true)
      bindOrdinaryPathCertificate(result,receipt.certificate)
      rememberReversedPolylineContour(path,result)
      return retainInputs(result,inputs)
    }catch(error){discardOrdinaryPeer(raw);throw error}
  }
  if(isRetainedPath(path)&&exactRetainedPaths.has(path)){
    const source=nativePathReference(path)
    if(!source)throw Error('Native exact reverse reference unavailable')
    const kind=path.kind==='offsetLine'?'offsetLine':'joinedPath'
    const raw=construct('reverse',{path:source,exact:true})
    return retainInputs(verifiedExactRetained({kind:'reverse',path:source},raw,kind,(path as JoinedPath|OffsetPath).closed),inputs)
  }
  const raw=construct('reverse',{path:nativePathCarrier(path),...(path.kind==='arc'?{direction:(path as Arc).direction}:{})})
  let result:Path
  switch(path.kind){
    case 'segment': result=pathResult('segment',objectRecord(raw,pathFields));break
    case 'bezier': result=bezierResult(raw);break
    case 'arc': result=arcResult(raw,(path as Arc).center);break
    case 'polyline': result=polylineResult(raw,!polylineReverseSum.get(path as Polyline));break
    case 'joinedPath':{
      const joined=path as JoinedPath
      result=segmentedPathResult(raw,'joinedPath',undefined,isOffsetJoin(joined)?{operation:'reverse',closed:joined.closed,reverseOf:joined}:'ordinary')
      break
    }
    case 'offsetLine':
      result=segmentedPathResult(raw,'offsetLine',undefined,joinedEvidence.get(path as OffsetPath)?.measurement?'derived':'ordinary')
      if(!nativePathReference(result)&&(nativePathReference(path)||rawOffsetParents.has(path)))rawOffsetParents.set(result,path)
      break
  }
  if(!isRetainedPath(path))recordDirectOrdinaryOrigin(result,{kind:'reverse',source:path})
  rememberReversedPolylineContour(path,result)
  return retainInputs(result,inputs)
}

export type CanvasPosition = Readonly<{ x:number; y:number }>
export type CanvasCubic = Readonly<{start:CanvasPosition;control1:CanvasPosition;control2:CanvasPosition;end:CanvasPosition}>
export type CanvasJoinedPrimitive=Readonly<({kind:'line'}|{kind:'bezier';control1:CanvasPosition;control2:CanvasPosition}|{kind:'arc';center:CanvasPosition;radius:number;startAngleDeg:number;sweepAngleDeg:number}) & {start:CanvasPosition;end:CanvasPosition;length:number}>
export type CanvasGeometry = Readonly<{path:readonly string[]} & (
  {kind:'point';point:CanvasPosition} |
  {kind:'segment';start:CanvasPosition;end:CanvasPosition} |
  {kind:'bezier';segments:readonly CanvasCubic[]} |
  {kind:'polyline';start:CanvasPosition;end:CanvasPosition;segments:readonly Readonly<{start:CanvasPosition;end:CanvasPosition;length:number}>[];closed:boolean;length:number;reverseSum:boolean;startTangentAngleDeg:number|null;endTangentAngleDeg:number|null} |
  {kind:'joinedPath';offsetDerived?:true;measurement?:NativeMeasurement;start:CanvasPosition;end:CanvasPosition;segments:readonly CanvasJoinedPrimitive[];closed:boolean;length:number;reverseSum:boolean;startTangentAngleDeg:number|null;endTangentAngleDeg:number|null} |
  {kind:'offsetLine';start:CanvasPosition;end:CanvasPosition;segments:readonly CanvasJoinedPrimitive[];closed:boolean;length:number;reverseSum:boolean;measurement?:NativeMeasurement;startTangentAngleDeg:number|null;endTangentAngleDeg:number|null} |
  {kind:'arc';center:CanvasPosition;start:CanvasPosition;end:CanvasPosition;radius:number;startAngleDeg:number;endAngleDeg:number;sweepAngleDeg:number;startTangentAngleDeg:number;endTangentAngleDeg:number;length:number;presentationStartAngleDeg:number}
)>
const position = (p:Point):CanvasPosition => ({x:p.x,y:p.y})
// Exact geometry from genuine SDK identities, not shape matching or a second
// evaluation. Paths are from the serialization that the Worker actually emits.
export function canvasGeometry(value:object,path:readonly string[]):CanvasGeometry|undefined {
  return geometryEvidence(value,path,false)
}
function geometryEvidence(value:object,path:readonly string[],canonical:boolean):CanvasGeometry|undefined {
  if(points.has(value))return {kind:'point',path,point:position(value as Point)}
  if(!paths.has(value))return undefined
  const item=value as Path
  if(item.kind==='segment')return {kind:'segment',path,start:position(item.start),end:position(item.end)}
  if(item.kind==='arc'){const a=inspectArcEvidence(item as Arc);return {kind:'arc',path,center:position(a.center),start:position(a.start),end:position(a.end),radius:a.radius,startAngleDeg:a.startAngleDeg,endAngleDeg:a.endAngleDeg,sweepAngleDeg:a.sweepAngleDeg,startTangentAngleDeg:a.startTangentAngleDeg,endTangentAngleDeg:a.endTangentAngleDeg,length:a.length,presentationStartAngleDeg:arcPresentationStart.get(item as Arc)!}}
  if(item.kind==='polyline'){const polyline=item as Polyline;return {kind:'polyline',path,start:position(item.start),end:position(item.end),closed:polyline.closed,length:item.length,reverseSum:polylineReverseSum.get(polyline)??false,startTangentAngleDeg:item.startAngleDeg??null,endTangentAngleDeg:item.endAngleDeg??null,segments:polylineEvidence.get(polyline)!.map(s=>({start:position(s.start),end:position(s.end),length:s.length}))}}
  if(item.kind==='joinedPath'||item.kind==='offsetLine'){
    const joined=item as JoinedPath|OffsetPath,e=joinedEvidence.get(joined)!
    const segments=e.segments.map((s):CanvasJoinedPrimitive=>{
      const base={start:position(s.start),end:position(s.end),length:s.length}
      if(s.kind==='arc'){
        // Legacy reverse intervals may cross the seam by one turn. Keep
        // custody and physical endpoints exact; rotate only the display angle.
        let startAngleDeg=s.startAngleDeg
        if(!canonical&&e.offsetDerived&&Object.hasOwn(joined,'extractionStations')){
          if(startAngleDeg<0)startAngleDeg+=360
          else if(startAngleDeg>360)startAngleDeg-=360
        }
        return {...base,kind:'arc',center:position(s.center),radius:s.radius,startAngleDeg,sweepAngleDeg:s.sweepAngleDeg}
      }
      return s.kind==='bezier'?{...base,kind:'bezier',control1:position(s.control1),control2:position(s.control2)}:{...base,kind:'line'}
    })
    return {kind:item.kind,path,start:position(joined.start),end:position(joined.end),closed:joined.closed,length:joined.length,
      startTangentAngleDeg:joined.startAngleDeg??null,endTangentAngleDeg:joined.endAngleDeg??null,segments,reverseSum:e.reverseSum,...(e.offsetDerived?{offsetDerived:true as const}:{}),...(e.measurement?{measurement:e.measurement}:{})}
  }
  return {kind:'bezier',path,segments:inspectBezierEvidence(item as Bezier).segments.map(c=>({
    start:position(c.start),control1:position(c.control1),control2:position(c.control2),end:position(c.end)
  }))}
}

const tracedPart = Symbol()
const partFunctions = new WeakSet<object>()
const partResults = new WeakMap<object, object>()
let activeInvocation: object | undefined

declare const layerKind:unique symbol
export type Layer=Readonly<{[layerKind]:true}>
function makeLayer(name:string,builtin=false):Layer{
  const handle:Layer=Object.freeze(Object.create(null))
  layerHandles.set(handle,Object.freeze({name,builtin}))
  return markPartValue(handle)
}
export const defaultLayer=makeLayer('default',true)
/** One actual named declaration; initial visibility is Canvas view state. */
export function layer(name:string):Layer{
  if(typeof name!=='string'||!name.trim()||name.length>16384||name==='default')throw new TypeError('Expected a non-default Layer name')
  return makeLayer(name)
}
/** Transparent assignment; the checked Canvas compiler owns occurrence identity. */
export function inLayer<T extends object>(target:T,handle:Layer):T{
  if(!handle||typeof handle!=='object'||!layerHandles.has(handle))throw new TypeError('Expected a Layer handle')
  if(transientPresentationActive())return target
  throw new TypeError('Layer requires a certified drawing occurrence')
}

declare const groupKind: unique symbol
export type Group = Readonly<{ [groupKind]: true }>
type GroupMember = Point | Path | Group
type NamedTargetRecord = Readonly<{ [name: string]: GroupMember | NamedTargetRecord }> & { readonly [partKind]?: never }
// Membership lives outside the enumerable drawing result.
const groupPrototype = Object.freeze(Object.create(null))
let constructedGroup=false

/** Collect actual SDK values without adding any drawing occurrences. */
export function group(members: readonly (GroupMember | NamedTargetRecord)[] | NamedTargetRecord): Group {
  const target = normalizeNamedTarget(members,
    (value): value is GroupMember => !!value && typeof value === 'object' && (points.has(value) || paths.has(value) || groups.has(value)),
    value => partResults.has(value)||layerHandles.has(value))
  return registerGroup(namedTargetMembers(target),activeInvocation)
}

function registerGroup(snapshot: GroupMember[], invocation: object | undefined): Group {
  const handle: Group = Object.freeze(Object.create(groupPrototype))
  groups.set(handle, { members: Object.freeze(snapshot), invocation })
  constructedGroup=true
  return markPartValue(handle)
}

// Execution-local identity only. Forwarding a Group preserves its original owner.
export function constructionInvocation(value: Group | Part<object>): object | undefined {
  return partResults.get(value) ?? groups.get(value as Group)?.invocation
}

// Keep direct edges until expansion. Visit each shared subgraph only once,
// in first-occurrence order, without recursion through deep authored nesting.
export function expandGroup(handle: Group): readonly (Point | Path)[] {
  if (!groups.has(handle)) throw new TypeError('Expected a constructed Group')
  const targets = new Set<Point | Path>()
  for (const { target } of groupLeaves(handle)) targets.add(target)
  return Object.freeze([...targets])
}

function* groupLeaves(handle: Group) {
  const pending: { member: GroupMember; owner: object | undefined }[] = [{ member: handle, owner: undefined }]
  const seen = new Set<Group>()
  while (pending.length) {
    const { member, owner } = pending.pop()!
    const nested = groups.get(member)
    if (!nested) {
      yield { target: member as Point | Path, owner }
      continue
    }
    if (seen.has(member as Group)) continue
    seen.add(member as Group)
    for (let i = nested.members.length - 1; i >= 0; i--) pending.push({ member: nested.members[i]!, owner: nested.invocation })
  }
}

type GroupBody = Readonly<{ value: Point | Path; path: CanvasGeometry['path'] }>
type GroupObservation = Readonly<{ value: object; path: CanvasGeometry['path'] }>

/** Exclude only the direct Point projections of an actually emitted path. */
export function canvasBodyKeys(geometry:readonly CanvasGeometry[]){
  const key=(path:readonly string[])=>JSON.stringify(path)
  const drawnPaths = new Set(geometry.filter(item=>item.kind!=='point').map(item=>key(item.path)))
  const result = new Set(geometry.map(item=>key(item.path)))
  for(const item of geometry){
    if(item.kind!=='point'||item.path.length<2)continue
    const role=item.path.at(-1)
    if((role==='start'||role==='end'||role==='center')&&drawnPaths.has(key(item.path.slice(0,-1))))result.delete(key(item.path))
  }
  return result
}

// Join one serialization's observations to its canonical canvasBodyKeys.
// A forwarded handle keeps its construction identity. Every returned alias
// has its own path, even when several paths name the same drawing object.
function indexReturnedGroups(
  observations: readonly GroupObservation[],
  bodyKeys: ReadonlySet<string>,
) {
  const bodies = new Map<Point | Path, GroupBody[]>()
  // Serialization visits parents first. Share the enclosing Part chain across
  // bodies, including when one invocation appears at several result paths.
  type Scope = { owner: object; depth: number; parent: Scope | undefined }
  let scope: Scope | undefined
  const locations = new Map<GroupBody, { scope: Scope | undefined; ordinal: number }>()
  const returned = new Set<object>()
  const occurrences: { group: Group; path: CanvasGeometry['path'] }[] = []
  for (const { value, path } of observations) {
    while (scope && scope.depth >= path.length) scope = scope.parent
    const owner = partResults.get(value)
    if (owner) {
      returned.add(owner)
      scope = { owner, depth: path.length, parent: scope }
    }
    if (groups.has(value)) occurrences.push({ group: value as Group, path })
    else if ((points.has(value) || paths.has(value)) && bodyKeys.has(JSON.stringify(path))) {
      const target = value as Point | Path
      const aliases = bodies.get(target) ?? []
      const body = { value: target, path }
      locations.set(body, { scope, ordinal: locations.size })
      aliases.push(body)
      bodies.set(target, aliases)
    }
  }

  function project(group: Group, scoped: boolean) {
    const selected = new Set<GroupBody>()
    for (const { target, owner } of groupLeaves(group)) {
      const aliases = bodies.get(target)
      if (!aliases) continue
      // No observed origin to disambiguate a forwarded leaf. Hold the
      // entire projection instead of silently returning partial membership.
      if (scoped && owner && !returned.has(owner)) return undefined
      if (scoped && !owner && aliases.length > 1) return undefined
      for (const body of aliases) {
        if (scoped && owner) {
          let current = locations.get(body)!.scope
          while (current && current.owner !== owner) current = current.parent
          if (!current) continue
        }
        selected.add(body)
      }
    }
    return selected
  }
  return { occurrences, project, ordinal: (body: GroupBody) => locations.get(body)!.ordinal }
}

// Evaluation-local. Ordinals index the filtered drawing roster in observation
// order. Resolve requested groups once when preparing Canvas relationships.
export function compactGroupIndex(observations: readonly GroupObservation[], bodyKeys: ReadonlySet<string>) {
  const { occurrences, project, ordinal } = indexReturnedGroups(observations, bodyKeys)
  const ids = new Map<Group, number>()
  const handles: Group[] = []
  const aliases = occurrences.map(({ group, path }) => {
    if (!ids.has(group)) {
      ids.set(group, handles.length)
      handles.push(group)
    }
    return Object.freeze({ path: Object.freeze([...path]), id: ids.get(group)! })
  })
  const cache = new Map<number, readonly number[] | undefined>()
  function members(id: number) {
    const handle = handles[id]
    if (!handle) return undefined
    if (!cache.has(id)) {
      const selected = project(handle, true)
      cache.set(id, selected && Object.freeze(Array.from(selected, ordinal)))
    }
    return cache.get(id)
  }
  return Object.freeze({ aliases: Object.freeze(aliases), members })
}

// Record only objects relevant to invocation scope and drawing membership.
// Avoid indexing the roster at all when no Group was returned.
export function canvasGroupCapture() {
  // Group-free Canvas evaluations need no extra membership observation list.
  if(!constructedGroup)return undefined
  const observations: GroupObservation[] = []
  let aliases = 0
  function observe(value: object, path: CanvasGeometry['path']) {
    if (aliases > 10000) return
    if (groups.has(value)) aliases++
    else if (!partResults.has(value) && !points.has(value) && !paths.has(value)) return
    observations.push({ value, path })
  }
  function finish(geometry: readonly CanvasGeometry[], returned: object, stringify: typeof JSON.stringify) {
    if (!aliases || aliases > 10000) return
    const index = compactGroupIndex(observations, canvasBodyKeys(geometry))
    const members: (readonly number[] | null)[] = []
    const relation = { aliases: index.aliases, members }
    // Reserve the structural receipt first, then charge each distinct row once.
    let remaining = 2 * 1024 * 1024 - stringify({ ...returned, groups: relation }).length
    for (const { id } of index.aliases) {
      if (remaining < 0) return
      if (id < members.length) continue
      const row = index.members(id) ?? null
      remaining -= stringify(row).length + (id ? 1 : 0)
      members.push(row)
    }
    return remaining >= 0 ? relation : undefined
  }
  return { observe, finish }
}

export function returnedGroupOccurrences(observations: readonly GroupObservation[], bodyKeys: ReadonlySet<string>) {
  const { occurrences, project } = indexReturnedGroups(observations, bodyKeys)
  const global = new Map<Group, readonly GroupBody[]>()
  const concrete = new Map<Group, readonly GroupBody[] | undefined>()
  return occurrences.map(({ group, path }) => ({
    group, path,
    get members() {
      if (!global.has(group)) global.set(group, Object.freeze([...project(group, false)!]))
      return global.get(group)!
    },
    get concreteMembers() {
      if (!concrete.has(group)) {
        const selected = project(group, true)
        concrete.set(group, selected && Object.freeze([...selected]))
      }
      return concrete.get(group)
    },
  }))
}

type NamedFields = { readonly [partKind]?:never; readonly [pointKind]?:never; readonly [groupKind]?:never;readonly [layerKind]?:never }
type PublicRefs = NamedFields & { readonly [name:string]: Point | Path | Layer | number | PublicRefs }
type ReadonlyRefs<R> = R extends Point | Path | Layer | number ? R : {readonly [K in keyof R]:ReadonlyRefs<R[K]>}
type ExplicitResult<R extends PublicRefs> = { drawing: NamedFields & Readonly<Record<string,unknown>>; refs?: R }

function namedPartRecord(value:unknown): asserts value is Record<string,unknown> {
  if(!value||typeof value!=='object'||Object.getPrototypeOf(value)!==Object.prototype
    ||points.has(value)||paths.has(value)||groups.has(value)||partResults.has(value)||layerHandles.has(value))
    throw new TypeError('Expected a named Part record')
}

// Snapshot public containers only. Geometry is always the actual SDK object.
// Remapping an existing Part never adds a leaf to the transform selection.
function referenceRecord(root:object){
  const seen=new Map<object,object>()
  const active=new Set<object>()
  let budget=100_000
  function visit(value:object,depth=0):object{
    if(depth>128||--budget<0)throw new TypeError('Part refs limit exceeded')
    if(active.has(value))throw new TypeError('Cyclic Part refs')
    const prior=seen.get(value)
    if(prior)return prior
    if(value!==root)namedPartRecord(value)
    active.add(value)
    const fields:Record<string,unknown>={}
    for(const name of Reflect.ownKeys(value)){
      if(--budget<0)throw new TypeError('Part refs limit exceeded')
      const slot=Object.getOwnPropertyDescriptor(value,name)
      if(typeof name!=='string'||name==='__proto__'||!slot?.enumerable||!('value' in slot))
        throw new TypeError('Expected named Part refs')
      const field=slot.value
      if(field&&typeof field==='object'){
        fields[name]=points.has(field)||paths.has(field)||layerHandles.has(field)?field:visit(field,depth+1)
      }else fields[name]=finite(field,'Part ref')
    }
    active.delete(value)
    seen.set(value,fields)
    if(value!==root&&sourceRecordingActive())sdkBindingContainers.add(fields)
    return Object.freeze(fields)
  }
  return visit(root)
}

// Explicit mode admits only owned data descriptors. Keep underlying geometry,
// Part and Group identities; snapshot the authored container graph once.
function explicitPartFields(value:unknown,required:readonly string[],optional:readonly string[]=[]){
  namedPartRecord(value)
  const fields:Record<string,unknown>={}
  for(const key of Reflect.ownKeys(value)){
    const slot=Object.getOwnPropertyDescriptor(value,key)
    if(typeof key!=='string'||(!required.includes(key)&&!optional.includes(key))||!slot?.enumerable||!('value' in slot))
      throw new TypeError('Expected explicit Part data fields')
    fields[key]=slot.value
  }
  for(const key of required)if(!Object.hasOwn(fields,key))throw new TypeError('Missing Part field: '+key)
  return fields
}
function privateDrawingRecord(root:object){
  const seen=new Map<object,object>(),active=new Set<object>()
  let budget=100_000
  function visit(value:unknown,depth:number):unknown{
    if(depth>128||--budget<0)throw new TypeError('Part drawing limit exceeded')
    if(value===null||value===undefined||typeof value==='string'||typeof value==='boolean'||typeof value==='number'&&Number.isFinite(value))return value
    if(typeof value!=='object')throw new TypeError('Expected Part drawing data')
    if(points.has(value)||paths.has(value)||groups.has(value)||partResults.has(value)||cornerResults.has(value)||edgePairs.has(value)||splitPairs.has(value)||layerHandles.has(value))return value
    if(active.has(value))throw new TypeError('Cyclic Part drawing')
    const prior=seen.get(value);if(prior)return prior
    const array=Array.isArray(value)
    if(!array)namedPartRecord(value)
    if(array&&(Object.getPrototypeOf(value)!==Array.prototype||Reflect.ownKeys(value).length!==value.length+1))throw new TypeError('Expected dense Part drawing array')
    const fields:Record<string,unknown>={}
    active.add(value)
    const keys=array?Array.from({length:value.length},(_,i)=>String(i)):Reflect.ownKeys(value)
    if(keys.length>budget)throw new TypeError('Part drawing limit exceeded')
    for(const key of keys){
      const slot=Object.getOwnPropertyDescriptor(value,key)
      if(typeof key!=='string'||key==='__proto__'||!slot?.enumerable||!('value' in slot))throw new TypeError('Expected Part drawing data fields')
      fields[key]=visit(slot.value,depth+1)
    }
    active.delete(value)
    const snapshot=Object.freeze(array?Object.values(fields):fields)
    explicitDrawingContainers.add(snapshot)
    seen.set(value,snapshot)
    rememberPresentationSnapshot(snapshot,value)
    return snapshot
  }
  return visit(root,0) as object
}

function registerPart<O extends object>(result: O, identity: object, drawing?:object): Part<O> {
  const value = Object.freeze({ ...result, [partKind]: true as const })
  partResults.set(value, identity)
  rememberPresentationSnapshot(value,result)
  if(drawing){
    explicitDrawingContainers.add(drawing)
    partDrawings.set(value,Object.freeze(drawing))
  }
  return value
}

export const demand=createDemand({
  capture(){
    const owner=activeInvocation
    return function invoke<T>(read:()=>T){
      const previous=activeInvocation
      activeInvocation=owner
      try{return read()}finally{activeInvocation=previous}
    }
  },
  geometry:value=>points.has(value)||paths.has(value),
  pairBindingParts(value){
    if(splitPairs.has(value)){
      const pair=value as SplitResult
      return [['near',pair.near],['far',pair.far]] as const
    }
    if(edgePairs.has(value)){
      const pair=value as EdgeResult
      return [['first',pair.first],['second',pair.second],['intersection',pair.intersection]] as const
    }
    if(cornerResults.has(value)){
      const pair=value as CornerResult
      return [['first',pair.first],['second',pair.second],['arc',pair.arc]] as const
    }
  },
  pathParts(value){
    if(!paths.has(value))return
    const path=value as Path
    return [['start',path.start],['end',path.end],...(path.kind==='arc'?[['center',(path as Arc).center] as const]:[])] as const
  },
  layer:value=>layerHandles.has(value),
  group:value=>groups.has(value),
  // Observe the materialized author arguments before construction records
  // consumed uses. This never constructs or forces a deferred value.
  endpointPolylineContours(fn,value){
    if(!value||typeof value!=='object'||(fn!==extendTrim&&fn!==edge))return
    const inputs=endpointPolylineInputs.get(value)
    endpointPolylineInputs.delete(value)
    const vertices=(path:Polyline)=>{
      const edges=polylineEvidence.get(path)!
      return [inspectionPoint(edges[0]!.start),...edges.map(edge=>inspectionPoint(edge.end))]
    }
    const row=(projection:'result'|'first'|'second',index:number,result:unknown)=>{
      if(!result||typeof result!=='object'||!paths.has(result)||(result as Path).kind!=='polyline')return
      const source=inputs?.[index] as Polyline|undefined
      if(!source||source.kind!=='polyline'||source.closed||(result as Polyline).closed)throw Error('Missing open polyline endpoint evidence')
      return {projection,source:vertices(source),result:vertices(result as Polyline)}
    }
    const rows=fn===extendTrim?[row('result',0,value)]:[row('first',0,(value as EdgeResult).first),row('second',1,(value as EdgeResult).second)]
    const contours=rows.filter(candidate=>candidate!==undefined)
    return contours.length?contours:undefined
  },
  transformPolylineTerminal(fn,value){
    if((fn!==transform&&fn!==mirrorMove)||!value||typeof value!=='object'||!paths.has(value)||(value as Path).kind!=='polyline')return
    const path=value as Polyline
    return {closed:path.closed,end:inspectionPoint(polylineEvidence.get(path)!.at(-1)!.end)}
  },
  reversePolylineSeam(fn,values,value){
    if(fn!==reverse||!value||typeof value!=='object'||!paths.has(value)||(value as Path).kind!=='polyline')return
    const supplied=values[0]
    if(!supplied||typeof supplied!=='object')throw Error('Missing reverse source')
    const path=paths.has(supplied)?supplied:Object.getOwnPropertyDescriptor(supplied,'path')?.value
    if(!path||!paths.has(path)||path.kind!=='polyline')throw Error('Missing reverse polyline source')
    const result=value as Polyline
    return {closed:result.closed,sourceEnd:inspectionPoint(polylineEvidence.get(path as Polyline)!.at(-1)!.end),resultEnd:inspectionPoint(polylineEvidence.get(result)!.at(-1)!.end)}
  },
  extractionStations(fn,value){
    if(fn===extract&&value&&typeof value==='object'&&paths.has(value))return (value as ExtractedPath).extractionStations
  },
  constructionInputs(fn,values){
    if(fn===transform){
      // Same actual materialized option record as the native constructor.
      // Only supplied roles appear in the ordinary inspection ledger.
      const options=objectRecord(values.length===1?values[0]:values[1],values.length===1?['source','from']:['from'],['to','angle','scale','mirrorX'])
      const numbers=(['angle','scale'] as const).flatMap(role=>Object.hasOwn(options,role)?[{role,value:finite(options[role],role)}]:[])
      const suppliedMirror=Object.hasOwn(options,'mirrorX')
      if(suppliedMirror&&typeof options.mirrorX!=='boolean')throw Error('Invalid selective mirror choice')
      return {numbers,...(suppliedMirror?{choices:[{role:'mirrorX',value:options.mirrorX as boolean}]}:{})}
    }
    if(fn===extract){
      const args=namedOrPositional(values[0],values.slice(1),['source','left','right'])
      const choices=(['left','right'] as const).flatMap(role=>args[role]==='start'||args[role]==='end'?[{role,value:args[role]}]:[])
      return {numbers:[],...(choices.length?{choices}:{})}
    }
    if(fn===edge){const args=edgeArguments(values[0],values.slice(1));return {numbers:[{role:'intersectionIndex',value:finite(args.intersectionIndex??0,'intersectionIndex')}],choices:[{role:'endpoint1',value:checkedEndpoint(args.endpoint1)},{role:'endpoint2',value:checkedEndpoint(args.endpoint2)}]}}
    if(fn===extendTrim){const args=endpointArguments(values[0],values.slice(1));return {numbers:[],choices:[{role:'endpoint',value:checkedEndpoint(args.endpoint)}]}}
    if(fn===offsetLine){const args=offsetLineArguments(values[0],values.slice(1)),distance=finite(args.distance,'distance'),{side,closed,suppressTrimWarnings}=offsetLineChoices(args.options);return {numbers:[{role:'distance',value:distance}],choices:[{role:'side',value:side},{role:'closed',value:closed},{role:'suppressTrimWarnings',value:suppressTrimWarnings}]}}
    if(fn===join){const args=joinArguments(values[0],values.slice(1));return {numbers:[],choices:[{role:'closed',value:args.closed}]}}
    if(fn===intersection){const args=intersectionArguments(values[0],values.slice(1));return {numbers:[{role:'index',value:intersectionIndex(args.options)}],choices:[{role:'extensions',value:intersectionExtensions(args.options)}]}}
    if(fn===bezierExtremePoint){const args=bezierExtremeArguments(values[0],values.slice(1));return {numbers:[{role:'direction',value:finite(args.options.direction,'direction')},{role:'segmentIndex',value:featureSegmentIndex(args.options)}]}}
    if(fn===bezierBulgePoint){const args=bezierBulgeArguments(values[0],values.slice(1));return {numbers:[{role:'segmentIndex',value:featureSegmentIndex(args.options)}]}}
    if(fn===commonTangent){const args=commonTangentArguments(values[0],values.slice(1)),{kind,side}=commonTangentChoices(args.options);return {numbers:[],choices:[{role:'kind',value:kind},{role:'side',value:side}]}}
    if(fn===tangentOffset){
      const args=tangentOffsetArguments(values[0],values.slice(1)),distance={role:'distance',value:finite(args.options.distance,'distance')},placement=tangentOffsetMode(args.options)
      return placement.kind==='angle'?{numbers:[distance,{role:'angle',value:finite(placement.angle,'angle')}]}:{numbers:[distance],choices:[{role:'curveSide',value:placement.side}]}
    }
    if(fn===onLine){const args=onLinePlacement(onLineRaw(values[0],values.slice(1)));return {numbers:[{role:args.kind,value:finite(args.amount,args.kind)}],choices:[{role:'from',value:args.from}]}}
    if(fn===between){const args=betweenArguments(values[0],values.slice(1));return {numbers:[{role:args.kind,value:finite(args.value,args.kind)}]}}
    if(fn===polar||fn===polarLine){
      const role=fn===polar?'distance':'length',args=namedOrPositional(values[0],values.slice(1),[fn===polar?'from':'start','angle',role])
      return {numbers:[{role:'angle',value:finite(args.angle,'angle')},{role,value:finite(args[role],role)}]}
    }
  },
  scalarSelectors(fn,values){
    if(fn!==lineAngle)return
    const args=namedOrPositional(values[0],values.slice(1),['line1','endpoint1','line2','endpoint2'])
    const {endpoint1,endpoint2}=args
    if((endpoint1!=='start'&&endpoint1!=='end')||(endpoint2!=='start'&&endpoint2!=='end'))throw Error('Missing selective line angle selectors')
    return {endpoint1,endpoint2}
  },
  transformOperands(fn,values){
    if(fn===transform){
      const options=objectRecord(values.length===1?values[0]:values[1],values.length===1?['source','from']:['from'],['to','angle','scale','mirrorX'])
      return [values.length===1?options.source:values[0],options.from,...(Object.hasOwn(options,'to')?[options.to]:[])]
    }
    if(fn===mirrorMove){
      const args=namedOrPositional(values[0],values.slice(1),['source','axisPoint1','axisPoint2'])
      return [args.source,args.axisPoint1,args.axisPoint2]
    }
  },
  pair(value,fn){
    function centers(...members:Path[]){
      const result:Point[]=[]
      for(const member of members){
        if(member.kind!=='arc')continue
        const {center}=member as Arc
        const origin=directOrdinaryOrigins.get(member)
        if(origin?.kind==='split'||origin?.kind==='reverse'){
          // A raw split or reversal preserves the existing Point and its actual producer.
          const source=origin.kind==='split'?origin.pair.source:origin.source
          if(center!==(source as Arc).center)throw Error('Changed shared center')
          continue
        }
        recordSelectiveCenter(member,center)
        result.push(center)
      }
      return result
    }
    if(fn===extendTrim||fn===reverse)centers(value as Path)
    const path=(p:Path)=>[p,p.start,p.end]
    if(splitPairs.has(value)){
      const {near,far}=value as SplitResult
      return [...path(near),...path(far),...centers(near,far)]
    }
    if(edgePairs.has(value)){
      const {first,second,intersection}=value as EdgeResult
      return [...path(first),...path(second),intersection,...centers(first,second)]
    }
    if(cornerResults.has(value)){
      const {first,second,arc}=value as CornerResult
      return [...path(first),...path(second),...path(arc),arc.center]
    }
  },
  drawing:privateDrawingRecord,
  presentation:tracePresentationCall,
  trace:traceSourceCall,
})

/** A reusable presentation value; it is not geometry or evaluation input. */
export type Style=Readonly<{visible?:boolean;widthPx?:number;lineType?:typeof lineTypes[number];color?:string;fill?:string;fillOpacity?:number;background?:string}>
/** The checked Canvas compiler supplies the authored occurrence of this
 * transparent application. Raw object identity cannot select between aliases. */
export function style<T extends object>(target:T,properties:Style):T {
  if(transientPresentationActive()){styleValue(properties);return target}
  throw new TypeError('Style requires a certified drawing occurrence')
}
function styleValue(input:unknown):Readonly<Record<string,string|number|boolean>>{
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.getPrototypeOf(input)!==Object.prototype&&Object.getPrototypeOf(input)!==null)
    throw new TypeError('Expected named Style properties')
  const snapshot:Record<string,string|number|boolean>={}
  for(const name of Reflect.ownKeys(input)){
    const slot=Object.getOwnPropertyDescriptor(input,name)
    if(typeof name!=='string'||name==='__proto__'||name==='constructor'||name==='prototype'||!slot?.enumerable||!('value' in slot))throw new TypeError('Expected Style data properties')
    if(slot.value===undefined)continue
    if(typeof slot.value!=='string'&&typeof slot.value!=='number'&&(name!=='visible'||typeof slot.value!=='boolean')||typeof slot.value==='number'&&!Number.isFinite(slot.value))throw new TypeError('Expected Style string, finite number or visibility boolean')
    snapshot[name]=slot.value
  }
  return Object.freeze(snapshot)
}

const applySourceFunction=Reflect.apply
export function definePart<I extends object, O extends object>(draw: (input: I) => O): (input: I) => Part<O>
export function definePart<I extends object, R extends PublicRefs = Record<never,never>>(options:{draw:(input:I)=>ExplicitResult<R>}):(input:I)=>Part<ReadonlyRefs<R>>
export function definePart<I extends object>(definitionOrDraw: ((input:I)=>object) | {draw:(input:I)=>object}) {
  const explicit=typeof definitionOrDraw!=='function'
  const draw=explicit?explicitPartFields(definitionOrDraw,['draw']).draw:definitionOrDraw
  if (typeof draw !== 'function') throw new TypeError('Expected a part definition function')
  const definition = allocatePartDefinition()
  const part = (input: I, site: string | undefined = undefined, token?:symbol) => {
    requireGeometryWasm()
    if (typeof input !== 'object' || input === null || Array.isArray(input)) throw new TypeError('Expected named part input')
    return evaluateReusablePart(definition, site, input, () => {
      const parent = activeInvocation
      activeInvocation = Object.freeze({})
      try {
        const result = draw(input)
        if (typeof result !== 'object' || result === null || Array.isArray(result)) throw new TypeError('Expected named part result')
        if(!explicit)return registerPart(result, activeInvocation)
        const deferred=demand.register(result,()=>registerPart({},activeInvocation!))
        if(deferred)return deferred
        const output=explicitPartFields(result,['drawing'],['refs'])
        const drawing=output.drawing
        namedPartRecord(drawing)
        const refs=Object.hasOwn(output,'refs')?output.refs:{}
        namedPartRecord(refs)
        return registerPart(referenceRecord(refs),activeInvocation,privateDrawingRecord(drawing))
      } finally {
        activeInvocation = parent
      }
    },token===tracedPart)
  }
  partFunctions.add(part)
  return part
}

// Canvas declarations are lazy, opaque SDK identities. Reading or importing
// one does not execute its draw callback. Only the trusted selected Worker
// entry invokes it; author code cannot obtain an execution capability from it.
export type CanvasView = Readonly<{ [canvasKind]: true }>
const canvasDraws = new WeakMap<object, () => Part<object>>()
export function canvas(input: Readonly<{ draw: () => Part<object> }>): CanvasView {
  const { draw } = objectRecord(input, ['draw'])
  if (typeof draw !== 'function') throw new TypeError('Expected a Canvas draw callback')
  const view = Object.freeze({ [canvasKind]: true as const })
  canvasDraws.set(view, draw as () => Part<object>)
  return view
}
export function runCanvas(view: unknown): Part<object> {
  const draw = view && typeof view === 'object' ? canvasDraws.get(view) : undefined
  if (!draw) throw new TypeError('Expected an explicitly declared Canvas preview')
  const result = draw()
  if (!result || typeof result !== 'object' || !partResults.has(result)) throw new TypeError('Canvas draw must return a constructed Part')
  return result
}

// Only the compiler-injected development entry can call this wrapper. Both
// callee and arguments have already evaluated. Runtime identity is checked
// against the actual SDK functions before recording a geometry occurrence.
export function tracePresentationCall(site:string,fn:(...args:never[])=>unknown,args:never[],presentation:{path:readonly string[];kind:'body'|'part'|'group'|'record';transformRecord?:true}|null):unknown{
  if(fn!==style&&fn!==inLayer)throw new TypeError('Expected an SDK presentation application')
  const target:unknown=args[0]
  if(!presentation||args.length!==2||!target||typeof target!=='object'||layerHandles.has(target))throw new TypeError(fn===style?'Style requires a certified drawing occurrence':'Layer requires a certified drawing occurrence')
  const kind=points.has(target)||paths.has(target)?'body':partResults.has(target)?'part':groups.has(target)?'group':
    Object.getPrototypeOf(target)===Object.prototype||Object.getPrototypeOf(target)===null?'record':undefined
  if(!kind||kind!==presentation.kind||presentation.transformRecord&&(kind!=='record'||!transformedGeometryRecords.has(target)))throw new TypeError('Expected the certified named drawing target')
  if(fn===style)recordPresentationApplication(site,presentation.path,target,kind,styleValue(args[1]))
  else {const handle:unknown=args[1];if(!handle||typeof handle!=='object'||!layerHandles.has(handle))throw new TypeError('Expected a Layer handle');captureLayerOperand(site,handle);recordLayerApplication(site,presentation.path,target,kind,handle)}
  return target
}

export function traceSourceCall(site:string, fn: (...args:never[])=>unknown, args:never[]): unknown {
  if(partFunctions.has(fn)&&args.length===1)return fn(args[0]!,site as never,tracedPart as never)
  if(fn===layer){const value=applySourceFunction(fn,undefined,args) as Layer;recordLayerDeclaration(site,value);return value}
  const operation=fn===spreadAngle?'spreadAngle':fn===distance?'distance':fn===angle?'angle':fn===lineDistance?'lineDistance':fn===lineAngle?'lineAngle':fn===pathDistance?'pathDistance':fn===tangentAngle?'tangentAngle':undefined
  if(operation&&(sourceCaptureActive()||sourceInspectionActive()||operation==='spreadAngle'&&spreadAngleCaptureActive())){
    const previous=measurementTrace,trace:MeasurementTrace={operation}
    measurementTrace=trace
    try{
      const value=applySourceFunction(fn,undefined,args) as number
      if(!trace.inputs)throw Error('Missing native measurement operands')
      const references=operation==='spreadAngle'
        ?trace.inputs.map(input=>{
          if(typeof input.value!=='number')throw Error('Missing numeric operand')
          return {role:input.role,numeric:{operand:input.value,result:value}}
        })
        :trace.inputs.filter((input):input is {role:string;value:Point|Path}=>typeof input.value==='object')
      recordScalarInvocation(site,references,sourceInspectionActive()?[...trace.inputs.map(input=>({role:input.role,value:inspectionValue(input.value)})),{role:'result',value:inspectionValue(value)}]:[],trace.angle)
      return value
    }finally{measurementTrace=previous}
  }
  const value=applySourceFunction(fn,undefined,args)
  if(fn===edge||fn===corner){
    const pair=value as EdgeResult|CornerResult
    const extra=fn===corner?{kind:'corner' as const,arc:(pair as CornerResult).arc}
      :{kind:'edge' as const,intersection:(pair as EdgeResult).intersection}
    recordPairGeometry(site,pair.first,pair.second,extra)
    recordGeometryInvocation(pair.first,'endpoint')
    const inputs=consumedInputs.get(pair)
    if(inputs){
      for(const [role,path] of [['line1',pair.first],['line2',pair.second]] as const){
        const operand=inputs.find(i=>i.role===role)!.value as Path
        const cornerArguments=role==='line1'?cornerResults.get(pair):undefined
        recordSourceUses(path,[{role,value:operand,pathKinds:{input:operand.kind,result:path.kind},...(cornerArguments?{cornerArguments}:{})}])
        if(sourceInspectionActive()){
          const rows=inputs.filter(i=>role==='line1'?i.role!=='line2'&&i.role!=='endpoint2':i.role==='line2'||i.role==='endpoint2')
          recordSourceInspections(path,[...rows.map(i=>({role:i.role,value:inspectionValue(i.value)})),{role:'result',value:inspectionValue(path)}],[path.start,path.end],operand)
        }
      }
      if(sourceInspectionActive()){
        if(extra.kind==='corner'){
          const {arc}=extra
          recordSourceInspections(arc,[{role:'result',value:inspectionValue(arc)}],[arc.start,arc.end,arc.center])
        }
        else recordSourceInspections(extra.intersection,[{role:'result',value:inspectionValue(extra.intersection)}])
      }
      consumedInputs.delete(pair)
    }
    return value
  }
  if(fn===split){
    const pair=value as SplitResult
    recordPairGeometry(site,pair.near,pair.far)
    const inputs=consumedInputs.get(pair)
    if(inputs){
      const references=inputs.filter((input):input is {role:string;value:Point|Path}=>typeof input.value==='object')
      recordSourceUses(pair.near,references.map(r=>r.role==='source'?{...r,pathKinds:{input:(r.value as Path).kind,result:pair.near.kind}}:r))
      if(sourceInspectionActive()){
        recordSourceInspections(pair.near,[...inputs.map(input=>({role:input.role,value:inspectionValue(input.value)})),{role:'result',value:inspectionValue(pair.near)}],[pair.near.start,pair.near.end])
        recordSourceInspections(pair.far,[{role:'result',value:inspectionValue(pair.far)}],[pair.far.start,pair.far.end])
      }
      consumedInputs.delete(pair)
    }
    return value
  }
  const transformed=fn===transform||fn===mirrorMove
  if(transformed&&typeof value==='object'&&value!==null){
    const record=transformedCollections.get(value)
    if(!points.has(value)&&!paths.has(value)){
      transformedCollections.delete(value)
      record?.(site)
      return value
    }
  }
  if(transformed&&typeof value==='object'&&value!==null&&points.has(value)){
    recordSourceGeometry(site,value,undefined,undefined,'point')
  }else if(fn===point||fn===offset||fn===polar||fn===between||fn===onLine||fn===tangentOffset||fn===bezierExtremePoint||fn===bezierBulgePoint||fn===intersection){
    recordSourceGeometry(site,value as Point)
  }else if(transformed||fn===offsetLine||fn===extract||fn===commonTangent||fn===segment||fn===polarLine||fn===bezier||fn===arc||fn===through||fn===polyline||fn===join||fn===reverse||fn===extendTrim){
    const path=value as Path
    const center=fn===through||transformed&&path.kind==='arc'?(path as Arc).center:undefined
    recordSourceGeometry(site,path,[path.start,path.end],center,transformed||fn===reverse||fn===extendTrim?path.kind:undefined)
    if(fn===extendTrim)recordGeometryInvocation(path,'endpoint')
    if(fn===offsetLine||fn===polarLine)recordGeometryInvocation(path,fn===offsetLine?'offset':'polarLine')
  }else return value
  if(transformed)recordGeometryInvocation(value as TransformSource,'transform')
  if(fn===between)recordGeometryInvocation(value as Point,'between')
  if(typeof value==='object'&&value!==null){
    recordComputedGeometryProducer(site,value,geometryEvidence)
    const inputs=consumedInputs.get(value)
    if(inputs){
      recordConsumedInputs(value,inputs,transformed,fn)
      consumedInputs.delete(value)
    }
  }
  return value
}

function recordConsumedInputs(value:object,inputs:readonly ConsumedInput[],transformed:boolean,operation?:(...args:never[])=>unknown){
  const references=inputs.filter((input):input is {role:string;value:Point|Path}=>typeof input.value==='object')
  if(references.length)recordSourceUses(value,references.map(r=>{
    if(operation===reverse||operation===extendTrim&&r.role==='source'||transformed&&r.role==='source'&&paths.has(value))
      return {...r,pathKinds:{input:(r.value as Path).kind,result:(value as Path).kind}}
    return r
  }))
  if(sourceInspectionActive()){
    const rows=[...inputs.map(input=>({role:input.role,value:inspectionValue(input.value)})),{role:'result',value:inspectionValue(value as Point|Path)}]
    if((operation===onLine||operation===tangentOffset)&&!demand.privateDemandActive()){
      const path=references[0]!.value as Path
      recordPathInspections(value,rows,path,()=>stationPath(path),operation===onLine?undefined:
        {base:references[1]!.value as Point,...(tangentDirections.has(value)?{tangentAngleDeg:tangentDirections.get(value)!}:{})})
    }else if(operation===offsetLine||operation===between||operation===polarLine)recordOperandSourceInspections(value,rows,references,operation===offsetLine?'offsetSources':operation===between?'betweenSources':'polarLineSources')
    else if(operation===extendTrim)recordOperandSourceInspections(value,rows,references,'endpointSources')
    else recordSourceInspections(value,rows)
  }
}

// Share exact ordered evidence for repeated uses of the same immutable SDK path.
const stationPaths=new WeakMap<Path,StationGeometry>()
function stationPath(path:Path):StationGeometry{
  const saved=stationPaths.get(path)
  if(saved)return saved
  const geometry=geometryEvidence(path,[],true)
  if(!geometry||geometry.kind==='point')throw Error('Expected a path')
  stationPaths.set(path,geometry)
  rememberStationGeometry(geometry)
  return geometry
}

// The certified transient variant records the actual branded SDK point
// returned by its exact offset call. It must later be emitted at the
// selected serialized path; equal coordinates are not identity proof.
export function captureNumericDragPoint<T extends Point|Bezier>(site:string,result:T):T{
  if(bezierDragActive()){
    if(!bezierEvidence.has(result as Bezier))throw Error('Expected an SDK Bezier')
    recordNumericDragPoint(site,result,undefined,consumedInputs.get(result),undefined,undefined,bezierEvidence.get(result as Bezier)!.segments)
    consumedInputs.delete(result)
    return result
  }
  if(!points.has(result))throw Error('Numeric drag result is not an SDK Point')
  if(tangentDragActive()){
    const inputs=consumedInputs.get(result)
    if(!inputs||inputs.length!==4||!tangentDirections.has(result)&&!inputs.some(input=>input.role==='curveSide'))throw Error('Missing tangent operands')
    recordNumericDragPoint(site,result,undefined,inputs,stationPath(inputs[0]!.value as Path),tangentDirections.get(result))
    consumedInputs.delete(result)
  }else if(stationDragActive()){
    const inputs=consumedInputs.get(result)
    if(!inputs||inputs.length!==3)throw Error('Missing station operands')
    const first=inputs[0]!.value as Path|Point
    const geometry:StationGeometry=paths.has(first)?stationPath(first as Path):
      {kind:'segment',path:[],start:position(first as Point),end:position(inputs[1]!.value as Point)}
    recordNumericDragPoint(site,result,undefined,inputs,geometry)
    consumedInputs.delete(result)
  }else recordNumericDragPoint(site,result,polarInputs.get(result),consumedInputs.get(result))
  return result
}

// Capture only the actual values of compiler-marked const declarations.
// Array literals are known ordinary arrays; other arrays and arbitrary
// author objects (including proxies/accessors) are never traversed.
// Only a checked literal shape from the compiler can register a named
// author container. Retain the exact own data values, never a generic object
// traversal or inferred geometry equality. A changed branch invalidates the
// entire binding before any member receipt is emitted.
export type SourceRecordShape=readonly Readonly<{key:string;kind:'point'|'path'|'number'|'record';members?:SourceRecordShape}>[]
const bindingRecords=new WeakMap<object,readonly Readonly<{key:string;value:object|number;record:boolean}>[]>()
function captureBindingRecord(root:object,shape:SourceRecordShape){
  const pending=new Map<object,readonly Readonly<{key:string;value:object|number;record:boolean}>[]>()
  let count=0
  function capture(value:object,fields:SourceRecordShape,depth:number):boolean{
    if(depth>16||++count>1024||pending.has(value)||bindingPrototype(value)!==Object.prototype)return false
    const keys=bindingOwnKeys(value)
    if(keys.length!==fields.length)return false
    const rows:{key:string;value:object|number;record:boolean}[]=[]
    pending.set(value,rows)
    for(const field of fields){
      if(++count>1024||!keys.includes(field.key)||['__proto__','constructor','prototype','toJSON'].includes(field.key))return false
      const slot=bindingDescriptor(value,field.key)
      if(!slot?.enumerable||!('value' in slot))return false
      if(field.kind==='number'){
        if(typeof slot.value!=='number')return false
        rows.push({key:field.key,value:slot.value,record:false});continue
      }
      if(!slot.value||typeof slot.value!=='object')return false
      const member=slot.value as object
      if(field.kind==='record'){
        if(!field.members||!capture(member,field.members,depth+1))return false
      }else if(field.kind==='point'?!points.has(member):!paths.has(member))return false
      rows.push({key:field.key,value:member,record:field.kind==='record'})
    }
    return true
  }
  if(!capture(root,shape,0))return false
  for(const [value,rows] of pending)bindingRecords.set(value,rows)
  return true
}
function validBindingRecord(root:object){
  let count=0
  function check(value:object,depth:number):boolean{
    const rows=bindingRecords.get(value)
    if(depth>16||!rows||++count>1024||bindingPrototype(value)!==Object.prototype||bindingOwnKeys(value).length!==rows.length)return false
    return rows.every(row=>{
      const slot=bindingDescriptor(value,row.key)
      return ++count<=1024&&!!slot?.enumerable&&'value' in slot&&Object.is(slot.value,row.value)&&(!row.record||typeof row.value==='object'&&check(row.value,depth+1))
    })
  }
  return check(root,0)
}
const bindingArrays=new WeakSet<object>()
const bindingKeys=Object.keys
const bindingDescriptor=Object.getOwnPropertyDescriptor
const bindingPrototype=Object.getPrototypeOf
const bindingOwnKeys=Reflect.ownKeys
export function traceSourceBinding<T>(binding:string,literalArray:boolean,value:T,inspection?:'number'|'point'|'path',recordShape?:SourceRecordShape):T{
  if(inspection!=='number'&&typeof value==='object'&&value!==null){
    if(literalArray)bindingArrays.add(value)
    if(recordShape&&captureBindingRecord(value,recordShape))recordSourceBinding(binding,value)
    else if(points.has(value)||paths.has(value)||partResults.has(value)||cornerResults.has(value)||edgePairs.has(value)||splitPairs.has(value)||bindingArrays.has(value)||sdkBindingContainers.has(value))recordSourceBinding(binding,value)
  }
  if(inspection&&bindingInspectionActive()){
    if(inspection==='number'&&typeof value==='number'&&Number.isFinite(value))recordBindingInspection(binding,inspectionValue(value))
    else if(typeof value==='object'&&value!==null&&(inspection==='point'&&points.has(value)||inspection==='path'&&paths.has(value)))recordBindingInspection(binding,inspectionValue(value as unknown as Point|Path),value)
    else recordBindingInspection(binding,{kind:'unavailable'})
  }
  return value
}
export function sourceBindingLeaves(value:object,visit:(object:object,members:readonly string[])=>void):void{
  let count=0
  const seen=new Set<object>()
  function walk(object:object,members:readonly string[],verifiedLiteral=false){
    if(++count>1024||members.length>16||seen.has(object))return
    if(points.has(object)){visit(object,members);return}
    if(paths.has(object)){
      const path=object as Path
      visit(path,members);visit(path.start,[...members,'start']);visit(path.end,[...members,'end']);
      if(path.kind==='arc')visit((path as Arc).center,[...members,'center']);return
    }
    if(cornerResults.has(object)){
      const triple=object as CornerResult
      for(const member of ['first','second','arc'] as const)walk(triple[member],[...members,member])
      return
    }
    if(splitPairs.has(object)||edgePairs.has(object)){
      const pair=object as SplitResult|EdgeResult
      if('intersection' in pair)visit(pair.intersection,[...members,'intersection'])
      const paths='first' in pair?[['first',pair.first],['second',pair.second]] as const:[['near',pair.near],['far',pair.far]] as const
      for(const [half,path] of paths){
        visit(path,[...members,half]);visit(path.start,[...members,half,'start']);visit(path.end,[...members,half,'end'])
      }
      return
    }
    const literal=bindingRecords.get(object)
    if(literal){
      if(!verifiedLiteral&&!validBindingRecord(object))return
      seen.add(object)
      for(const row of literal)if(typeof row.value==='object')walk(row.value,[...members,row.key],row.record)
      seen.delete(object)
      return
    }
    const container=sdkBindingContainers.has(object)
    const array=bindingArrays.has(object)||container&&Array.isArray(object)
    if(!array&&!partResults.has(object)&&!container)return
    seen.add(object)
    // A literal array may have been extended or made sparse. Do not
    // enumerate an unbounded array merely to collect optional edit evidence.
    const keys=array?undefined:bindingKeys(object)
    const length=Math.min(array?(object as readonly unknown[]).length:keys!.length,1024)
    for(let i=0;i<length;i++){
      const key=array?String(i):keys![i]!
      const descriptor=bindingDescriptor(object,key)
      if(descriptor&&'value' in descriptor&&typeof descriptor.value==='object'&&descriptor.value!==null)walk(descriptor.value,[...members,key])
      if(count>1024)break
    }
    seen.delete(object)
  }
  walk(value,[])
}

// The receiver of this compiler-marked call is an actual array literal.
// Preserve ordinary member lookup and argument evaluation order, and record
// the result as a traversable array only when the real intrinsic map and
// original constructor/species are still in use. No arbitrary proxy or
// custom returned array receives member authority.
const originalArray=Array
const originalMap=Array.prototype.map
const originalSpecies=Object.getOwnPropertyDescriptor(Array,Symbol.species)?.get
export function traceSourceArrayMap(binding:string,receiver:unknown[],args:()=>[unknown]):unknown{
  const fn=receiver.map
  const values=args()
  const ordinary=fn===originalMap&&bindingDescriptor(originalArray.prototype,'constructor')?.value===originalArray
    &&bindingDescriptor(originalArray,Symbol.species)?.get===originalSpecies
  const result=applySourceFunction(fn,receiver,values)
  return traceSourceBinding(binding,ordinary,result)
}
