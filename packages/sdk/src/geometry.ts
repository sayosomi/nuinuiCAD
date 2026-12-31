import type { InspectionValue } from './part-reuse.ts'
import { bindNativePath, bindNativePaths, bindOrdinaryPathCertificate, ordinaryPathCertificate, discardUnownedOrdinaryCertificate, requireNativePathStore, discardUnownedNativePath, nativeOffsetRetention, nativeRequiredRetention, nativePathReference, construct, finite, objectRecord, requireGeometryWasm } from './binding.ts'
import { recordNumericDragPoint, allocatePartDefinition, evaluateReusablePart, markPartValue, recordSourceGeometry, recordOffsetWarnings, recordGeometryInvocation, recordSplitGeometry, recordSourceBinding, recordSourceUses, sourceCaptureActive, sourceInspectionActive, recordSourceInspections, recordOperandSourceInspections, recordScalarInvocation, bindingInspectionActive, recordBindingInspection } from './part-reuse.ts'

const pointKind: unique symbol = Symbol('point')
const partKind: unique symbol = Symbol('part')
const canvasKind: unique symbol = Symbol('canvas')
export type Point = Readonly<{ x: number; y: number; [pointKind]: true }>
export type Path = Readonly<{
  start: Point
  end: Point
  length: number
  // Measured directions from the native tangent convention. A degenerate
  // segment has no direction, not a fabricated zero.
  startAngleDeg: number | undefined
  endAngleDeg: number | undefined
  kind: 'segment' | 'bezier' | 'arc' | 'polyline' | 'joinedPath' | 'offsetLine'
}>
export type Segment = Path & Readonly<{ kind: 'segment' }>
export type Bezier = Path & Readonly<{ kind: 'bezier' }>
export type Polyline = Path & Readonly<{kind:'polyline';closed:boolean}>
export type PolylineOptions = Readonly<{closed?:boolean}>
export type PolylineInput = Readonly<{points:readonly Point[]}> & PolylineOptions
export type JoinedPath = Path & Readonly<{kind:'joinedPath';closed:boolean}>
export type OffsetPath = Path & Readonly<{kind:'offsetLine';closed:boolean;warnings:readonly string[]}>
export type OffsetLineOptions = Readonly<{side?:'right'|'left';closed?:boolean;suppressTrimWarnings?:boolean}>
export type OffsetLineInput = Readonly<{sources:readonly Path[];distance:number}> & OffsetLineOptions
export type JoinOptions = Readonly<{closed?:boolean}>
export type JoinInput = Readonly<{paths:readonly Path[]}> & JoinOptions
export type PathEndpoint = 'start' | 'end'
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
export type CurveSide = 'convex' | 'concave'
export type TangentOffsetOptions = Readonly<{distance:number} & ({angle?:number;curveSide?:never}|{curveSide:CurveSide;angle?:never})>
export type TangentOffsetInput = Readonly<{line:Path;base:Point}> & TangentOffsetOptions
export type TangentKind = 'external' | 'internal'
export type TangentSide = 'left' | 'right'
export type CommonTangentOptions = Readonly<{kind:TangentKind;side:TangentSide}>
export type CommonTangentInput = Readonly<{first:Path;second:Path}> & CommonTangentOptions
export type ArcDirection = 'counterclockwise' | 'clockwise'
export type Arc = Path & Readonly<{
  kind:'arc';center:Point;radius:number;sweepAngleDeg:number;direction:ArcDirection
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
const consumedInputs=new WeakMap<object,readonly ConsumedInput[]>()
function captureInputs():ConsumedInput[]|undefined{return sourceCaptureActive()||sourceInspectionActive()?[]:undefined}
function retainInputs<T extends object>(result:T,inputs:ConsumedInput[]|undefined):T{
  if(inputs?.length)consumedInputs.set(result,inputs)
  return result
}
function measuredNumber(value:unknown,role:string,inputs?:ConsumedInput[],label=role):number{
  const number=finite(value,label)
  if(inputs&&sourceInspectionActive())inputs.push({role,value:number})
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
function pathResult<K extends Path['kind']>(kind: K, value: Record<string, unknown>) {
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
  const inputs=captureInputs()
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
  const inputs=captureInputs()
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
  const inputs=captureInputs()
  return retainInputs(pointResult(construct('polar', { from: tuple(o.from,inputs,'from'), angle: measuredNumber(o.angle,'angle',inputs), distance: measuredNumber(o.distance,'distance',inputs) })),inputs)
}
/** Construct a point by signed distance or ratio from start towards end. */
export function between<O extends object & BetweenOptions>(start:Point,end:Point,options:CheckedAngularOptions<O,BetweenOptions>):Point
export function between(input:BetweenInput):Point
export function between(input:unknown,...rest:unknown[]):Point {
  const named=rest.length===0
  if(!named&&rest.length!==2)throw new TypeError('Expected two Points and between options or one named object')
  const o=named?objectRecord(input,['start','end'],['distance','ratio']):objectRecord(rest[1],[],['distance','ratio'])
  const distance=Object.hasOwn(o,'distance'),ratio=Object.hasOwn(o,'ratio')
  if(distance===ratio)throw new TypeError('Specify exactly one of distance or ratio')
  const inputs=captureInputs(),kind=distance?'distance':'ratio'
  const start=tuple(named?o.start:input,inputs,'start'),end=tuple(named?o.end:rest[0],inputs,'end')
  const value=measuredNumber(o[kind],kind,inputs)
  return retainInputs(pointResult(construct('between',{start,end,placement:{kind,value}})),inputs)
}
// Keep the actual authored constructor receipt without a native allocation
// on the ordinary drawing path. The first operation needing native custody
// replays that exact construction and proves its existing canonical output.
type DirectOrdinaryOrigin = Readonly<{kind:'primitive';construction:object}|{kind:'bezier';operation:object}>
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
  const result=origin.kind==='primitive'
    ?construct('certifiedPrimitive',{construction:origin.construction})
    :construct('bezierProcess',{operation:origin.operation})
  let certificate:unknown
  try{
    const issued=objectRecord(result,['path','certificate'])
    certificate=issued.certificate
    const canonical=canonicalPath(path)
    objectRecord(origin.kind==='primitive'
      ?construct('verifyCertifiedPrimitive',{construction:origin.construction,certificate,path:canonical})
      :construct('bezierVerify',{operation:origin.operation,certificate,path:canonical}),[])
    bindOrdinaryPathCertificate(path,certificate)
    directOrdinaryOrigins.delete(path)
    return ordinaryPathCertificate(path)!
  }catch(error){
    discardUnownedOrdinaryCertificate(certificate)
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
  const inputs=captureInputs()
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
  return retainInputs(polylineResult(construct('polyline',{points,closed:closed??false})),inputs)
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
type SegmentedMode='ordinary'|'derived'|'pair'
  | {operation:'join';closed:boolean}
  | {operation:'split';closed:false}
  | {operation:'reverse';closed:boolean;reverseOf:JoinedPath}
  | {operation:'extract';closed:false;reference:object;segmentCount:number}
function segmentedPathResult(value:unknown,kind:'joinedPath'|'offsetLine',stations?:ExtractionStations,mode:SegmentedMode='ordinary'):JoinedPath|OffsetPath{
  const offsetDerived=typeof mode==='object'
  const pair=mode==='pair'||(offsetDerived&&mode.operation==='split')
  const reverseOf=offsetDerived&&mode.operation==='reverse'?mode.reverseOf:undefined
  const priorMeasurement=reverseOf?joinedEvidence.get(reverseOf)?.measurement:undefined
  const extractSource=offsetDerived&&mode.operation==='extract'?mode:undefined
  const measured=!!extractSource||pair||mode==='derived'||priorMeasurement!==undefined
  try{
    const result=kind==='offsetLine'?objectRecord(value,['path','warnings'],['reference','measurement']):
      objectRecord(value,offsetDerived?['path','offsetDerived','reference',...(measured?['measurement']:[]),...(extractSource?['extractionStations']:[])]:['path'])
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
        if(radius<=0||Math.abs(sweepAngleDeg)>360||startAngleDeg<(extractSource?-360:0)||startAngleDeg>(extractSource?720:360))throw Error('Invalid WASM joined arc')
        if(offsetDerived&&!nativeLengthAgrees(n,radius*Math.abs(sweepAngleDeg*(Math.PI/180))))throw Error('Inconsistent native joined arc length')
        return Object.freeze({kind,start:a,end:b,length:n,center:objectPoint(raw.center),radius,sweepAngleDeg,startAngleDeg})
      }
      throw Error('Invalid WASM joined primitive')
    }))
    let measurement:NativeMeasurement|undefined
    if(result.measurement!==undefined){
      if(!measured||result.reference===undefined||raw.closed)throw Error('Invalid native derived offset measurement')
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
    if(length<0||!measurement&&reverseSum&&segments.reduceRight((total,s)=>total+s.length,0)!==length)throw Error('Invalid WASM joined total length')
    if(offsetDerived){
      const first=segments[0]!.start,last=segments.at(-1)!.end
      if(raw.closed!==mode.closed||!exactPoint(start,first)||!exactPoint(end,last)||
        raw.closed&&Math.hypot(start.x-end.x,start.y-end.y)>1e-9*(1+8*Number.EPSILON)||
        (reverseOf?length!==reverseOf.length:!extractSource&&reverseSum))throw Error('Inconsistent native offset join result')
      // Retained native geometry is the authority, including the exact
      // primitive order, all measurements and deliberate internal gaps.
      // This is a local WASM evidence comparison, not a second evaluator.
      objectRecord(construct('nativePathVerifyOffsetJoined',{reference:result.reference,path:raw,...(measurement?{measurement}:{}),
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
    if(!pair&&result.reference!==undefined)bindNativePath(joined,result.reference)
    return markPartValue(joined)
  }catch(error){if(!pair)discardResultReference(value);throw error}
}
/** Offset ordered paths by signed millimeters in their directed side. */
export function offsetLine(input:OffsetLineInput):OffsetPath
export function offsetLine(sources:readonly Path[],distance:number):OffsetPath
export function offsetLine<O extends object & OffsetLineOptions>(sources:readonly Path[],distance:number,options:CheckedAngularOptions<O,OffsetLineOptions>):OffsetPath
export function offsetLine(input:unknown,...rest:unknown[]):OffsetPath{
  const named=!Array.isArray(input)
  if(named&&rest.length||!named&&(rest.length<1||rest.length>2))throw new TypeError('Expected a named offsetLine object or sources, distance and options')
  const options=['side','closed','suppressTrimWarnings']
  const o=named?objectRecord(input,['sources','distance'],options):rest.length===2&&rest[1]!==undefined?objectRecord(rest[1],[],options):{}
  const inputs=captureInputs(),sources=named?o.sources:input,distance=measuredNumber(named?o.distance:rest[0],'distance',inputs)
  const side=o.side===undefined?'right':o.side,closed=o.closed===undefined?false:o.closed,suppressTrimWarnings=o.suppressTrimWarnings===undefined?false:o.suppressTrimWarnings
  if(side!=='right'&&side!=='left'||typeof closed!=='boolean'||typeof suppressTrimWarnings!=='boolean')throw new TypeError('Invalid offsetLine options')
  if(inputs&&sourceInspectionActive())inputs.push({role:'side',value:side},{role:'closed',value:closed},{role:'suppressTrimWarnings',value:suppressTrimWarnings})
  if(!Array.isArray(sources)||!sources.length)throw new TypeError('Expected a nonempty sources array')
  const values=Array.from({length:sources.length},(_,i)=>{
    if(!Object.hasOwn(sources,i))throw new TypeError('Expected a dense sources array')
    return nativePathInput(sources[i],inputs,'sources['+i+']')
  })
  const result=segmentedPathResult(construct('offsetLine',{sources:values,distance,side,closed,suppressTrimWarnings,...nativeOffsetRetention()}),'offsetLine') as OffsetPath
  recordOffsetWarnings(result.warnings)
  return retainInputs(result,inputs)
}
/** Join existing paths in authored order; reverse individual paths when needed. */
export function join(input:JoinInput):JoinedPath
export function join(paths:readonly Path[],closed?:boolean):JoinedPath
export function join<O extends object & JoinOptions>(paths:readonly Path[],options:CheckedAngularOptions<O,JoinOptions>):JoinedPath
export function join(input:unknown,...rest:unknown[]):JoinedPath{
  if(rest.length>1)throw new TypeError('Too many join arguments')
  const named=!Array.isArray(input)
  if(named&&rest.length)throw new TypeError('Expected a named join object or paths array')
  const o=named?objectRecord(input,['paths'],['closed']):rest.length&&typeof rest[0]==='object'&&rest[0]!==null?objectRecord(rest[0],[],['closed']):{closed:rest[0]}
  const list=named?o.paths:input,closed=Object.hasOwn(o,'closed')?o.closed:undefined
  if(closed!==undefined&&typeof closed!=='boolean')throw new TypeError('closed must be boolean')
  if(!Array.isArray(list)||!list.length)throw new TypeError('Expected a non-empty paths array')
  const inputs=captureInputs()
  let offsetDerived=false
  const values=Array.from({length:list.length},(_,i)=>{
    const value=list[i]
    if(!Object.hasOwn(list,i)||!value||typeof value!=='object'||!paths.has(value))throw new TypeError('Expected a dense array of constructed Paths')
    const path=value as Path
    offsetDerived ||= path.kind==='offsetLine'||isOffsetJoin(path)
    inputs?.push({role:'paths['+i+']',value:path})
    return nativePathCarrier(path)
  })
  const raw=construct('join',{paths:values,closed:closed??false,...(offsetDerived?nativeRequiredRetention():{})})
  return retainInputs(segmentedPathResult(raw,'joinedPath',undefined,offsetDerived?{operation:'join',closed:closed??false}:'ordinary') as JoinedPath,inputs)
}
// Reuse the actual Rust-produced coordinates/control points and lengths.
// The carrier never contains legacy document identities or recalculated
// author geometry. The exact decimal wire preserves each binary64 value.
function nativePathCarrier(path:Path):object{
  const reference=nativePathReference(path)
  if(reference)return reference
  if(isOffsetJoin(path)||path.kind==='offsetLine'&&joinedEvidence.get(path as OffsetPath)?.measurement)throw Error('Native derived offset reference unavailable')
  return canonicalPath(path)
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
/** Split at a native interior point, retaining the concrete path kind. Neither input is mutated. */
const splitPairs=new WeakSet<object>()
export function split<P extends Path>(source:P,at:Point):SplitResult<P>
export function split<P extends Path>(input:SplitInput<P>):SplitResult<P>
export function split(input:unknown,...rest:unknown[]):SplitResult {
  const o=namedOrPositional(input,rest,['source','at'])
  const source=o.source,inputs=captureInputs()
  const carrier=nativePathInput(source,inputs,'source'),at=tuple(o.at,inputs,'at')
  const path=source as Path
  const retained=path.kind==='offsetLine'||isOffsetJoin(path)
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
    switch(path.kind){
      case 'segment':return pathResult('segment',objectRecord(value,pathFields))
      case 'arc':return arcResult(value,(path as Arc).center)
      case 'bezier':return bezierResult(value)
      case 'polyline':return polylineResult(value)
      case 'joinedPath':return joinedPathResult(value)
      case 'offsetLine':throw Error('Invalid ordinary split path')
    }
  }
  const pair=Object.freeze({near:shape(raw.near),far:shape(raw.far)})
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
  const source=retained?nativePathReference(path):nativePathCarrier(path)
  if(!source)throw Error('Native offset extraction reference unavailable')
  const left=nativeExtractBoundary(o.left,inputs,'left'),right=nativeExtractBoundary(o.right,inputs,'right')
  if(retained){
    const segmentCount=joinedEvidence.get(path as JoinedPath|OffsetPath)!.segments.length
    const receipt=construct('extract',{source,left,right,...nativeRequiredRetention()})
    return retainInputs(segmentedPathResult(receipt,'joinedPath',undefined,{operation:'extract',closed:false,reference:source,segmentCount}) as ExtractedPath,inputs)
  }
  const result=objectRecord(construct('extract',{source,left,right}),['path','extractionStations'])
  const stations=objectRecord(result.extractionStations,['left','right'])
  return retainInputs(joinedPathResult({path:result.path},Object.freeze({left:extractStation(stations.left),right:extractStation(stations.right)})),inputs)
}
/** Place a point a signed distance in mm along a measured path. */
export function onLine(path:Path,distance:number,from?:PathEndpoint):Point
/** Place a point by signed distance or length ratio from a chosen endpoint. */
export function onLine<O extends object & OnLineOptions>(path:Path,options:CheckedAngularOptions<O,OnLineOptions>):Point
export function onLine(input:OnLineInput):Point
export function onLine(input:unknown,...rest:unknown[]):Point{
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
  const value=raw.path
  if(!value||typeof value!=='object'||!paths.has(value))throw new TypeError('Expected a constructed Path')
  const path=value as Path,endpoint=Object.hasOwn(raw,'from')?raw.from:undefined,from=endpoint===undefined?'start':endpoint
  if(from!=='start'&&from!=='end')throw new TypeError('from must be start or end')
  const distance=Object.hasOwn(raw,'distance'),ratio=Object.hasOwn(raw,'ratio')
  if(distance===ratio)throw new TypeError('Specify exactly one of distance or ratio')
  const inputs=captureInputs()
  inputs?.push({role:'path',value:path})
  if(inputs&&sourceInspectionActive())inputs.push({role:'from',value:from})
  const kind=distance?'distance':'ratio'
  const amount=measuredNumber(raw[kind],kind,inputs)
  return retainInputs(pointResult(construct('onLine',{path:nativePathCarrier(path),from,placement:{kind,value:amount}})),inputs)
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
type MeasurementOperation='distance'|'angle'|'lineDistance'|'lineAngle'|'pathDistance'|'tangentAngle'
type MeasurementTrace={operation:MeasurementOperation;inputs?:readonly ConsumedInput[]}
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
    }else args[role]=role==='path'||role==='line1'||role==='line2'?nativePathInput(o[role],inputs,role):tuple(o[role],inputs,role)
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
  const named=rest.length===0
  const o=named?objectRecord(input,['line1','line2'],['index','extensions']):positionalOrNamedOptions(rest.slice(1),['index','extensions'])
  const inputs=captureInputs(),first=named?o.line1:input,second=named?o.line2:rest[0]
  const line1=nativePathInput(first,inputs,'line1'),line2=nativePathInput(second,inputs,'line2')
  if(first===second)throw new TypeError('Cannot intersect the same constructed Path twice')
  const indexValue=Object.hasOwn(o,'index')?o.index:undefined,index=measuredNumber(indexValue===undefined?0:indexValue,'index',inputs)
  if(!Number.isSafeInteger(index)||index<0)throw new TypeError('Intersection index must be a non-negative safe integer')
  const extensionValue=Object.hasOwn(o,'extensions')?o.extensions:undefined,extensions=extensionValue===undefined?false:extensionValue
  if(typeof extensions!=='boolean')throw new TypeError('extensions must be boolean')
  if(inputs&&sourceInspectionActive())inputs.push({role:'extensions',value:extensions})
  return retainInputs(pointResult(construct('intersection',{line1,line2,index,extensions})),inputs)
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
  const named=rest.length===0
  if(rest.length>2)throw new TypeError('Too many Bezier feature arguments')
  const o=named?objectRecord(input,['source','direction'],['segmentIndex']):
    rest.length===1&&typeof rest[0]==='object'&&rest[0]!==null?objectRecord(rest[0],['direction'],['segmentIndex']):
      {direction:rest[0],segmentIndex:rest[1]}
  const inputs=captureInputs()
  const source=nativePathInput(named?o.source:input,inputs,'source')
  const direction=measuredNumber(o.direction,'direction',inputs),segmentIndex=featureSegmentIndex(o,inputs)
  return retainInputs(pointResult(construct('bezierExtremePoint',{source,direction,segmentIndex})),inputs)
}
/** Maximum unsigned deviation of the selected cubic from its endpoint chord. */
export function bezierBulgePoint(input:BezierBulgeInput):Point
export function bezierBulgePoint(source:Path,segmentIndex?:number):Point
export function bezierBulgePoint<O extends BezierFeatureOptions>(source:Path,options:CheckedAngularOptions<O,BezierFeatureOptions>):Point
export function bezierBulgePoint(input:unknown,...rest:unknown[]):Point{
  // A real constructed Path passed alone selects the default segment.
  const named=rest.length===0&&!(typeof input==='object'&&input!==null&&paths.has(input))
  const o=named?objectRecord(input,['source'],['segmentIndex']):positionalOrNamedOptions(rest,['segmentIndex'])
  const inputs=captureInputs()
  const source=nativePathInput(named?o.source:input,inputs,'source'),segmentIndex=featureSegmentIndex(o,inputs)
  return retainInputs(pointResult(construct('bezierBulgePoint',{source,segmentIndex})),inputs)
}
/** Offset from a path at a base point, using relative tangent angle or cubic curvature side. */
export function tangentOffset(input:TangentOffsetInput):Point
export function tangentOffset(line:Path,base:Point,distance:number,angle?:number):Point
export function tangentOffset<O extends TangentOffsetOptions>(line:Path,base:Point,options:CheckedAngularOptions<O,TangentOffsetOptions>):Point
export function tangentOffset(input:unknown,...rest:unknown[]):Point{
  const named=rest.length===0
  if(!named&&(rest.length<2||rest.length>3))throw new TypeError('Expected named inputs or line, base, and distance/options')
  const o=named?objectRecord(input,['line','base','distance'],['angle','curveSide']):
    rest.length===2&&typeof rest[1]==='object'&&rest[1]!==null?objectRecord(rest[1],['distance'],['angle','curveSide']):
      {distance:rest[1],angle:rest[2]}
  const inputs=captureInputs()
  const line=nativePathInput(named?o.line:input,inputs,'line'),base=tuple(named?o.base:rest[0],inputs,'base')
  const distance=measuredNumber(o.distance,'distance',inputs)
  const angle=Object.hasOwn(o,'angle')?o.angle:undefined,curveSide=Object.hasOwn(o,'curveSide')?o.curveSide:undefined
  if(curveSide!==undefined&&angle!==undefined)throw new TypeError('Specify either angle or curveSide, not both')
  let mode:object
  if(curveSide!==undefined){
    if(curveSide!=='convex'&&curveSide!=='concave')throw new TypeError('curveSide must be convex or concave')
    if(inputs&&sourceInspectionActive())inputs.push({role:'curveSide',value:curveSide})
    mode={kind:'curveSide',side:curveSide}
  }else mode={kind:'angle',angle:measuredNumber(angle===undefined?0:angle,'angle',inputs)}
  return retainInputs(pointResult(construct('tangentOffset',{line,base,distance,mode})),inputs)
}
/** Select a common tangent to the underlying circles of two arcs. Both choices are required. */
export function commonTangent(input:CommonTangentInput):Segment
export function commonTangent(first:Path,second:Path,kind:TangentKind,side:TangentSide):Segment
export function commonTangent<O extends CommonTangentOptions>(first:Path,second:Path,options:CheckedAngularOptions<O,CommonTangentOptions>):Segment
export function commonTangent(input:unknown,...rest:unknown[]):Segment{
  const o=rest.length===2?objectRecord(rest[1],['kind','side']):namedOrPositional(input,rest,['first','second','kind','side'])
  const inputs=captureInputs()
  const first=nativePathInput(rest.length===2?input:o.first,inputs,'first'),second=nativePathInput(rest.length===2?rest[0]:o.second,inputs,'second')
  const kind=o.kind,side=o.side
  if(kind!=='external'&&kind!=='internal')throw new TypeError('kind must be external or internal')
  if(side!=='left'&&side!=='right')throw new TypeError('side must be left or right')
  if(inputs&&sourceInspectionActive())inputs.push({role:'kind',value:kind},{role:'side',value:side})
  return retainInputs(pathResult('segment',objectRecord(construct('commonTangent',{first,second,kind,side}),pathFields)),inputs)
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
    case 'offsetLine':result=segmentedPathResult(raw,'offsetLine',undefined,joinedEvidence.get(path as OffsetPath)?.measurement?'derived':'ordinary');break
  }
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
        if(e.offsetDerived&&Object.hasOwn(joined,'extractionStations')){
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

const partFunctions = new WeakSet<object>()
const partResults = new WeakSet<object>()
const applySourceFunction=Reflect.apply
export function definePart<I extends object, O extends object>(draw: (input: I) => O): (input: I) => Part<O> {
  if (typeof draw !== 'function') throw new TypeError('Expected a part definition function')
  const definition = allocatePartDefinition()
  const part = (input: I, site: string | undefined = undefined) => {
    requireGeometryWasm()
    if (typeof input !== 'object' || input === null || Array.isArray(input)) throw new TypeError('Expected named part input')
    return evaluateReusablePart(definition, site, input, () => {
      const result = draw(input)
      if (typeof result !== 'object' || result === null || Array.isArray(result)) throw new TypeError('Expected named part result')
      const value = Object.freeze({ ...result, [partKind]: true as const })
      partResults.add(value)
      return value
    })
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
export function traceSourceCall(site:string, fn: (...args:never[])=>unknown, args:never[]): unknown {
  if(partFunctions.has(fn)&&args.length===1)return fn(args[0]!,site as never)
  const operation=fn===distance?'distance':fn===angle?'angle':fn===lineDistance?'lineDistance':fn===lineAngle?'lineAngle':fn===pathDistance?'pathDistance':fn===tangentAngle?'tangentAngle':undefined
  if(operation&&(sourceCaptureActive()||sourceInspectionActive())){
    const previous=measurementTrace,trace:MeasurementTrace={operation}
    measurementTrace=trace
    try{
      const value=applySourceFunction(fn,undefined,args) as number
      if(!trace.inputs)throw Error('Missing native measurement operands')
      const references=trace.inputs.filter((input):input is {role:string;value:Point|Path}=>typeof input.value==='object')
      recordScalarInvocation(site,references,sourceInspectionActive()?[...trace.inputs.map(input=>({role:input.role,value:inspectionValue(input.value)})),{role:'result',value:inspectionValue(value)}]:[])
      return value
    }finally{measurementTrace=previous}
  }
  const value=applySourceFunction(fn,undefined,args)
  if(fn===split){
    const pair=value as SplitResult
    recordSplitGeometry(site,pair.near,pair.far)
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
  if(fn===point||fn===offset||fn===polar||fn===between||fn===onLine||fn===tangentOffset||fn===bezierExtremePoint||fn===bezierBulgePoint||fn===intersection)recordSourceGeometry(site,value as Point)
  else if(fn===offsetLine||fn===extract||fn===commonTangent||fn===segment||fn===polarLine||fn===bezier||fn===arc||fn===through||fn===polyline||fn===join||fn===reverse){
    const path=value as Path
    recordSourceGeometry(site,path,[path.start,path.end],fn===through?(path as Arc).center:undefined,fn===reverse?path.kind:undefined)
    if(fn===offsetLine||fn===polarLine)recordGeometryInvocation(path,fn===offsetLine?'offset':'polarLine')
  }
  if(fn===between)recordGeometryInvocation(value as Point,'between')
  if((fn===point||fn===offset||fn===polar||fn===between||fn===onLine||fn===tangentOffset||fn===bezierExtremePoint||fn===bezierBulgePoint||fn===intersection||fn===offsetLine||fn===extract||fn===commonTangent||fn===segment||fn===polarLine||fn===bezier||fn===arc||fn===through||fn===polyline||fn===join||fn===reverse)&&typeof value==='object'&&value!==null){
    const inputs=consumedInputs.get(value)
    if(inputs){
      const references=inputs.filter((input):input is {role:string;value:Point|Path}=>typeof input.value==='object')
      if(references.length)recordSourceUses(value,fn===reverse?references.map(r=>({...r,pathKinds:{input:(r.value as Path).kind,result:(value as Path).kind}})):references)
      if(sourceInspectionActive()){
        const rows=[...inputs.map(input=>({role:input.role,value:inspectionValue(input.value)})),{role:'result',value:inspectionValue(value as Point|Path)}]
        if(fn===offsetLine||fn===between||fn===polarLine)recordOperandSourceInspections(value,rows,references,fn===offsetLine?'offsetSources':fn===between?'betweenSources':'polarLineSources')
        else recordSourceInspections(value,rows)
      }
      consumedInputs.delete(value)
    }
  }
  return value
}

// The certified transient variant records the actual branded SDK point
// returned by its exact offset call. It must later be emitted at the
// selected serialized path; equal coordinates are not identity proof.
export function captureNumericDragPoint(site:string,result:Point):Point{
  if(!points.has(result))throw Error('Numeric drag result is not an SDK Point')
  recordNumericDragPoint(site,result)
  return result
}

// Capture only the actual values of compiler-marked const declarations.
// Array literals are known ordinary arrays; other arrays and arbitrary
// author objects (including proxies/accessors) are never traversed.
const bindingArrays=new WeakSet<object>()
const bindingKeys=Object.keys
const bindingDescriptor=Object.getOwnPropertyDescriptor
export function traceSourceBinding<T>(binding:string,literalArray:boolean,value:T,inspection?:'number'|'point'|'path'):T{
  if(inspection!=='number'&&typeof value==='object'&&value!==null){
    if(literalArray)bindingArrays.add(value)
    if(points.has(value)||paths.has(value)||partResults.has(value)||splitPairs.has(value)||bindingArrays.has(value))recordSourceBinding(binding,value)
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
  function walk(object:object,members:readonly string[]){
    if(++count>1024||members.length>16||seen.has(object))return
    if(points.has(object)){visit(object,members);return}
    if(paths.has(object)){
      const path=object as Path
      visit(path,members);visit(path.start,[...members,'start']);visit(path.end,[...members,'end']);
      if(path.kind==='arc')visit((path as Arc).center,[...members,'center']);return
    }
    if(splitPairs.has(object)){
      const pair=object as SplitResult
      for(const [half,path] of [['near',pair.near],['far',pair.far]] as const){
        visit(path,[...members,half]);visit(path.start,[...members,half,'start']);visit(path.end,[...members,half,'end'])
      }
      return
    }
    const array=bindingArrays.has(object)
    if(!array&&!partResults.has(object))return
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
