import { transform,mirrorMove,corner,polyline,edge as connect,extendTrim,type Segment,type Arc,type Bezier,type Polyline } from '../src/index.ts'
import { join, reverse, type ExtractedPath, type JoinedPath, offsetLine, type OffsetPath, bezier, point, polar, offset, between, segment, polarLine, arc, through, onLine, distance, angle, spreadAngle, lineDistance, lineAngle, pathDistance, tangentAngle, intersection, commonTangent, tangentOffset, bezierExtremePoint, bezierBulgePoint, extract, split } from '@nuinuicad/sdk'
import type { BezierOptions, Point, Path, Named } from '@nuinuicad/sdk'
import { definePart } from '@nuinuicad/sdk'
import { Hand } from '../examples/hand.ts'
import { DartMixed, drawMeasuredHandPositional } from '../examples/argumentForms.ts'
type Assert<T extends true> = T
type Equal<A, B> = [A, B] extends [B, A] ? true : false
type IsNumber<T> = 0 extends (1 & T) ? false : [T, number] extends [number, T] ? true : false
// These compile only, never run. Removing expect-error must yield exactly the
// diagnostic lines verified by hand.test.ts.
export function checkTypes() {
  const a = point({ x: 0, y: 0 })
  const b = point({ x: 12, y: 0 })
  const edge = segment({ start: a, end: b })
  const poly=polyline([a,b])
  const moved=transform(edge,{from:a,to:b,angle:90,scale:2,mirrorX:true})
  const reflected=mirrorMove({source:edge,axisPoint1:a,axisPoint2:b})
  const copied=transform({source:a,from:b})
  const reflectedPoint=mirrorMove(a,a,b)
  const refined=transform(edge as Segment & {extra:true},{from:a})
  const refinedPoint=mirrorMove(a as Point & {extra:true},a,b)
  type Results=Assert<Equal<[typeof moved,typeof reflected,typeof copied,typeof reflectedPoint,typeof refined,typeof refinedPoint],
    [Segment,Segment,Point,Point,Segment,Point]>>
  const results:Results=true
  void [results,moved,reflected,copied,reflectedPoint,refined,refinedPoint]
  const batch=transform([a,edge,a] as const,{from:a})
  const mirroredBatch=mirrorMove({source:[edge,a] as const,axisPoint1:a,axisPoint2:b})
  const exactBatch:Assert<Equal<typeof batch,readonly [Point,Segment,Point]>>=true
  const exactMirrorBatch:Assert<Equal<typeof mirroredBatch,readonly [Segment,Point]>>=true
  void [batch,mirroredBatch,exactBatch,exactMirrorBatch]
  const named=transform({left:{a,edge},list:[edge,a] as const},{from:a})
  const namedMirror=mirrorMove({source:{point:a,path:edge},axisPoint1:a,axisPoint2:b})
  const exactNamed:Assert<Equal<typeof named,Readonly<{left:Readonly<{a:Point;edge:Segment}>;list:readonly [Segment,Point]}>>>=true
  const exactNamedMirror:Assert<Equal<typeof namedMirror,Readonly<{point:Point;path:Segment}>>>=true
  void [named,namedMirror,exactNamed,exactNamedMirror]
  const polylines=[transform(poly,{from:a}),transform({source:poly,from:b}),
    mirrorMove(poly,a,b),mirrorMove({source:poly,axisPoint1:a,axisPoint2:b})] as const
  const exactPolylines:Assert<Equal<typeof polylines,readonly [Polyline,Polyline,Polyline,Polyline]>>=true
  void [polylines,exactPolylines]
  const circle=arc(a,2)
  const arcs=[transform(circle,{from:a}),transform({source:circle,from:b}),
    mirrorMove(circle,a,b),mirrorMove({source:circle,axisPoint1:a,axisPoint2:b})] as const
  const exactArcs:Assert<Equal<typeof arcs,readonly [Arc,Arc,Arc,Arc]>>=true
  void [arcs,exactArcs]
  const joined=join([edge])
  const joins=[transform(joined,{from:a}),transform({source:joined,from:b}),
    mirrorMove(joined,a,b),mirrorMove({source:joined,axisPoint1:a,axisPoint2:b})] as const
  const exactJoins:Assert<Equal<typeof joins,readonly [JoinedPath,JoinedPath,JoinedPath,JoinedPath]>>=true
  void [joins,exactJoins]
  const retained=offsetLine([edge],1)
  const offsets=[transform(retained,{from:a}),transform({source:retained,from:b}),
    mirrorMove(retained,a,b),mirrorMove({source:retained,axisPoint1:a,axisPoint2:b})] as const
  const exactOffsets:Assert<Equal<typeof offsets,readonly [OffsetPath,OffsetPath,OffsetPath,OffsetPath]>>=true
  void [offsets,exactOffsets]
  const cubic=bezier(a,b,{startAngle:0,startLength:1,endAngle:180,endLength:1})
  const curves=[transform(cubic,{from:a}),transform({source:cubic,from:b}),
    mirrorMove(cubic,a,b),mirrorMove({source:cubic,axisPoint1:a,axisPoint2:b})] as const
  const exactCurves:Assert<Equal<typeof curves,readonly [Bezier,Bezier,Bezier,Bezier]>>=true
  void [curves,exactCurves]
  // @ts-expect-error origin is required
  transform({source:a,angle:90})
  // @ts-expect-error mirrorX is boolean
  transform(edge,{from:a,mirrorX:1})
  // @ts-expect-error axis points must be Points
  mirrorMove(a,b,edge)
  // @ts-expect-error explicit undefined is not omission
  transform(a,{from:b,to:undefined})
  const rounded=corner(edge,'end',poly,'start',2)
  const lineTrim:Segment=rounded.first
  const sampled:OffsetPath=corner({line1:poly,line2:edge,endpoint1:'start',endpoint2:'end',radius:1}).first
  const fillet:Arc=corner(poly,edge,{endpoint1:'end',endpoint2:'start',radius:1}).arc
  void [lineTrim,sampled,fillet]
  // @ts-expect-error sampled trims are not polylines
  const wrong:Segment=rounded.second
  void wrong
  // @ts-expect-error immutable result
  rounded.first=edge
  // @ts-expect-error radius is required
  corner(edge,poly,{endpoint1:'end',endpoint2:'start'})
  // @ts-expect-error invalid endpoint
  corner(edge,'left',poly,'start',1)
  const connected:Polyline=connect(poly,'end',edge,'start').first
  const trimmed:Polyline=extendTrim(poly,'end',a)
  void connected;void trimmed
  // @ts-expect-error Point is not an endpoint path
  extendTrim(a,'end',a)
  // @ts-expect-error Point cannot be the second edge path
  connect(poly,'end',a,'start')
  const h = Hand({ notch: a, width: 12 })
  const numericLength: Assert<IsNumber<typeof h.curve.length>> = true
  const numericX: Assert<IsNumber<typeof h.curve.start.x>> = true
  const origin = point(0, 0)
  const positionalOffset = offset(origin, 2, 3)
  const positionalPolar = polar(origin, 90, 4)
  const namedOffset = offset({ from: origin, dx: 2, dy: 3 })
  const namedPolar = polar({ from: origin, angle: 90, distance: 4 })
  const positional = segment(positionalOffset, positionalPolar)
  const options = { startAngle: 45, startLength: 3, endAngle: 90, endLength: 2 }
  const mixed = bezier(a, positional.end, options)
  const namedCurve = bezier({ end: b, start: a, ...options })
  const formTypes: [Assert<Equal<typeof origin, typeof a>>,
    Assert<Equal<typeof positionalOffset, typeof namedOffset>>,
    Assert<Equal<typeof positionalPolar, typeof namedPolar>>,
    Assert<Equal<typeof positional, typeof edge>>,
    Assert<Equal<typeof mixed, typeof namedCurve>>] = [true, true, true, true, true]
  const dart = DartMixed({ origin, width: 5 })
  const shortHand = drawMeasuredHandPositional({ x: 0, y: 0, width: 5 })
  const shortLength: Assert<IsNumber<typeof shortHand.distance>> = true
  const dartLength: Assert<IsNumber<typeof dart.length>> = true
  const curveLength: Assert<IsNumber<typeof mixed.length>> = true
  // @ts-expect-error insufficient positional point arguments
  point(1)
  // @ts-expect-error too many positional point arguments
  point(1, 2, 3)
  // @ts-expect-error mixed named point and extra positional argument
  point({ x: 1, y: 2 }, 3)
  // @ts-expect-error insufficient positional offset arguments
  offset(a, 1)
  // @ts-expect-error wrong positional geometry type
  offset(edge, 0, 0)
  // @ts-expect-error wrong positional angle type
  polar(a, '90', 5)
  // @ts-expect-error too many segment arguments
  segment(a, b, origin)
  // @ts-expect-error unknown named key
  segment({ start: a, end: b, extra: 1 })
  // @ts-expect-error missing required mixed handle parameter
  bezier(a, b, { startAngle: 0, startLength: 3, endAngle: 90 })
  // @ts-expect-error duplicate positional endpoint in mixed options
  bezier(a, b, { ...options, start: a })
  const duplicated = { ...options, end: b }
  // @ts-expect-error duplicate positional endpoint via options variable
  bezier(a, b, duplicated)
  // @ts-expect-error misspelled/unknown options key
  bezier(a, b, { ...options, typo: 5 })
  const extraOptions = { ...options, typo: 5 }
  // @ts-expect-error unknown mixed option via variable
  bezier(a, b, extraOptions)
  // @ts-expect-error invalid mixed intermediates type
  bezier(a, b, { ...options, intermediates: null })
  // @ts-expect-error misspelled distance
  polar({ from: a, angle: 90, distence: 4 })
  // @ts-expect-error wrong number type
  polar({ from: a, angle: '90', distance: 4 })
  // @ts-expect-error missing required width
  Hand({ notch: a })
  // @ts-expect-error wrong kind
  Hand({ notch: edge, width: 4 })
  // @ts-expect-error unconstructed structural point
  offset({ from: { x: 1, y: 2 }, dx: 0, dy: 0 })
  // @ts-expect-error missing end length
  bezier({ start: a, startAngle: 0, startLength: 2, end: b, endAngle: 180 })
  // @ts-expect-error wrong knot point kind
  bezier({ start: a, startAngle: 0, startLength: 2, end: b, endAngle: 180, endLength: 2, intermediates: [{ point: edge, angle: 90, incoming: 1, outgoing: 1 }] })
  // @ts-expect-error point must be immutable
  h.upper.x = 1
  // @ts-expect-error path measured length must be immutable
  h.curve.length = 5
  // @ts-expect-error unreturned name is not inferred
  void h.unknown
  return { numericLength, numericX, shortLength, dartLength, curveLength, formTypes, mixed, dart, shortHand, namedOffset, namedPolar, namedCurve }
}

// Every possible member matters, not just keys common to the union.
export function checkUnionOptions(a: Point, b: Point,
  invalid: (BezierOptions & { start: Point }) | (BezierOptions & { typo: number }),
  duplicateEndpoints: (BezierOptions & { start: Point }) | (BezierOptions & { end: Point }),
  maybeInvalid: BezierOptions | (BezierOptions & { typo: number }),
  valid: BezierOptions | (BezierOptions & { intermediates: [] })
) {
  // @ts-expect-error all branches include a forbidden mixed option
  bezier(a, b, invalid)
  // @ts-expect-error duplicate start or end in every possible member
  bezier(a, b, duplicateEndpoints)
  // @ts-expect-error a possible branch includes a known extra mixed option
  bezier(a, b, maybeInvalid)
  return bezier(a, b, valid)
}

// An annotated intersection must preserve the same forbidden-key evidence
// as an inferred literal, including optional properties.
export function checkIntersectionOptions(a: Point, b: Point,
  duplicate: BezierOptions & { start: Point },
  maybeDuplicate: BezierOptions & { end?: Point },
  extra: BezierOptions & { typo: number },
  valid: BezierOptions & { intermediates: [] }
) {
  // @ts-expect-error annotated intersection still contains a duplicate endpoint
  bezier(a, b, duplicate)
  // @ts-expect-error optional duplicate endpoint is not an allowed option
  bezier(a, b, maybeDuplicate)
  // @ts-expect-error annotated intersection still contains an unknown key
  bezier(a, b, extra)
  return bezier(a, b, valid)
}

// Arc construction has the same role/type boundaries as earlier SDK calls.
export function checkArcOptions(a:Point,b:Point,c:Point){
  const good=arc({center:a,radius:4})
  const mixed=arc(a,4,{startAngle:0,endAngle:90,direction:'clockwise'})
  const fromThree=through(a,b,c,{endAngle:80})
  const badArcOption={startAngle:0,radius:9}
  const badThroughOption={endAngle:90,direction:'clockwise' as const}
  // @ts-expect-error radius must be a number
  arc({center:a,radius:'4'})
  // @ts-expect-error invalid direction choice
  arc(a,4,{direction:'sideways'})
  // @ts-expect-error mixed options cannot repeat the positional radius
  arc(a,4,badArcOption)
  // @ts-expect-error through has no direction argument
  through(a,b,c,{direction:'clockwise'})
  // @ts-expect-error mixed through option variables cannot contain a direction
  through(a,b,c,badThroughOption)
  // @ts-expect-error through requires three actual points
  through(a,b,good)
  return {good,mixed,fromThree}
}

export function checkOnLineOptions(a: Point, b: Point) {
  const line = segment(a, b)
  const station = onLine(line, 3)
  // @ts-expect-error distance and ratio are mutually exclusive
  onLine({path:line,distance:3,ratio:.5})
  // @ts-expect-error path is required
  onLine({distance:3})
  // @ts-expect-error a point is not a path
  onLine(a,3)
  // @ts-expect-error the endpoint domain is start/end
  onLine(line,3,'clockwise')
  // @ts-expect-error mixed options must not contain another path
  onLine(line,{distance:3,path:line})
  return station
}

export function checkMeasurementOptions(a: Point, b: Point) {
  const path=segment(a,b)
  const d: Assert<IsNumber<ReturnType<typeof distance>>> = true
  const t: Assert<IsNumber<ReturnType<typeof tangentAngle>>> = true
  // @ts-expect-error distance requires two points
  distance(a)
  // @ts-expect-error path is not a Point
  angle(path,b)
  // @ts-expect-error missing point2
  pathDistance({path,point1:a})
  // @ts-expect-error point cannot be used as a path
  tangentAngle(a,b)
  // @ts-expect-error invalid tangent point
  tangentAngle({path,point:path})
  // @ts-expect-error unconstructed point
  distance({point1:a,point2:{x:0,y:0}})
  return {d,t,result:pathDistance(path,a,b)}
}

export function checkGeometryIntersectionOptions(a: Point,b: Point,c: Point) {
  const first=segment(a,b),second=segment(b,c)
  const good=intersection(first,second,{index:0,extensions:true})
  // @ts-expect-error a Point is not a Path
  intersection(a,second)
  // @ts-expect-error missing second path
  intersection({line1:first})
  // @ts-expect-error index is numeric
  intersection(first,second,{index:'0'})
  // @ts-expect-error extensions is boolean
  intersection({line1:first,line2:second,extensions:1})
  // @ts-expect-error options cannot duplicate the positional path
  intersection(first,second,{index:0,line1:first})
  return good
}

export function commonTangentTypes(first:ReturnType<typeof arc>,second:ReturnType<typeof arc>){
  const valid=commonTangent(first,second,'external','left')
  commonTangent({first,second,kind:'internal',side:'right'})
  commonTangent(first,second,{kind:'external',side:'left'})
  // @ts-expect-error kind and side required
  commonTangent(first,second)
  // @ts-expect-error missing side
  commonTangent({first,second,kind:'external'})
  // @ts-expect-error invalid kind
  commonTangent(first,second,'outside','left')
  // @ts-expect-error invalid side
  commonTangent(first,second,{kind:'internal',side:'up'})
  // @ts-expect-error duplicate path
  commonTangent(first,second,{kind:'internal',side:'right',first})
  return valid
}

export function tangentOffsetTypes(line:ReturnType<typeof arc>,base:Point){
  const good=tangentOffset(line,base,3)
  tangentOffset(line,base,3,90)
  tangentOffset(line,base,{distance:3,curveSide:'convex'})
  tangentOffset({line,base,distance:3,angle:90})
  // @ts-expect-error distance required
  tangentOffset(line,base)
  // @ts-expect-error exclusive modes
  tangentOffset({line,base,distance:3,angle:90,curveSide:'convex'})
  // @ts-expect-error choice domain
  tangentOffset(line,base,{distance:3,curveSide:'outside'})
  // @ts-expect-error duplicate geometry role
  tangentOffset(line,base,{distance:3,line})
  // @ts-expect-error distance numeric
  tangentOffset(line,base,'3')
  return good
}

export function bezierFeatureTypes(source:ReturnType<typeof bezier>){
  const good=bezierExtremePoint(source,90)
  bezierExtremePoint({source,direction:90,segmentIndex:1})
  bezierExtremePoint(source,{direction:90,segmentIndex:1})
  bezierBulgePoint(source)
  bezierBulgePoint({source,segmentIndex:0})
  bezierBulgePoint(source,{segmentIndex:0})
  // @ts-expect-error direction required
  bezierExtremePoint(source)
  // @ts-expect-error direction numeric
  bezierExtremePoint(source,'up')
  // @ts-expect-error index numeric
  bezierBulgePoint(source,{segmentIndex:'0'})
  // @ts-expect-error options cannot duplicate source
  bezierExtremePoint(source,{direction:0,source})
  // @ts-expect-error bulge has no direction parameter
  bezierBulgePoint(source,{direction:90})
  return good
}

export function extractTypes(source:ReturnType<typeof bezier>,cut:Point){
  const root=offsetLine([source],3)
  const direct:ExtractedPath=extract(root,'start',cut)
  const interval:ExtractedPath=extract({source:join([root]),left:cut,right:'start'})
  const back:JoinedPath=reverse(interval)
  const station:number=direct.extractionStations.left.segmentIndex
  const length:number=pathDistance(back,back.start,back.end)
  void station;void length
  const good=extract(source,'start',cut)
  extract({source,left:cut,right:'end'})
  extract(source,cut,cut)
  // @ts-expect-error bounds limited to literal endpoint or Point
  extract(source,'left','end')
  // @ts-expect-error missing right boundary
  extract({source,left:cut})
  // @ts-expect-error native point required
  extract(source,{x:1,y:1},'end')
  // @ts-expect-error source must be a Path
  extract(cut,'start','end')
  return good
}

export function splitTypes(curve:ReturnType<typeof bezier>,cut:Point){
  const halves=split(curve,cut)
  const near:ReturnType<typeof bezier>=halves.near
  split({source:curve,at:cut})
  // @ts-expect-error at must be a genuine Point
  split(curve,{x:0,y:0})
  // @ts-expect-error cut required
  split({source:curve})
  // @ts-expect-error split result is not a Path
  split(halves,cut)
  // @ts-expect-error concrete Bezier cannot be assigned to Segment
  const segmentOnly:ReturnType<typeof segment>=halves.far
  return {near,segmentOnly}
}

const nativeOffset:OffsetPath=offsetLine([segment(point(0,0),point(10,0))],3,{side:'left',closed:false})
const nativeOffsetNamed:OffsetPath=offsetLine({sources:[nativeOffset],distance:2,suppressTrimWarnings:true})
const nativeOffsetPair=split(nativeOffset,point(5,3))
const concreteNear:OffsetPath=nativeOffsetPair.near
const concreteFar:OffsetPath=split({source:nativeOffset,at:point(5,3)}).far
void concreteNear.warnings;void concreteFar.closed
// @ts-expect-error concrete offset half is not a Bezier
const offsetNotBezier:ReturnType<typeof bezier>=nativeOffsetPair.far
void offsetNotBezier

void nativeOffsetNamed
// @ts-expect-error whole path source list is not a point
offsetLine([point(0,0)],3)
// @ts-expect-error directed side is explicit
offsetLine([nativeOffset],3,{side:'outside'})
// @ts-expect-error numeric physical offset required
offsetLine({sources:[nativeOffset],distance:'3'})
// @ts-expect-error boolean suppression policy
offsetLine([nativeOffset],3,{suppressTrimWarnings:1})
// @ts-expect-error unknown named option cannot hide in positional options
offsetLine([nativeOffset],3,{side:'right',extra:2})

export function betweenTypes(a:Point,b:Point){
  const result:Point=between(a,b,{ratio:.5})
  between({start:a,end:b,distance:10})
  // @ts-expect-error placement selection must be explicit
  between(a,b,.5)
  // @ts-expect-error ratio and distance are mutually exclusive
  between(a,b,{ratio:.5,distance:3})
  // @ts-expect-error one placement is required
  between({start:a,end:b})
  // @ts-expect-error unbranded point not accepted
  between({start:{x:1,y:1},end:b,ratio:.5})
  // @ts-expect-error unrelated option rejected
  between(a,b,{ratio:.5,extra:3})
  return result
}

export function polarLineTypes(a:Point){
  const line:ReturnType<typeof segment>=polarLine(a,30,12)
  polarLine({start:a,angle:30,length:12})
  // @ts-expect-error angle is numeric
  polarLine(a,'30',12)
  // @ts-expect-error start requires a genuine Point
  polarLine({start:{x:0,y:1},angle:30,length:12})
  // @ts-expect-error signed length is required
  polarLine({start:a,angle:30})
  return line
}

export function lineDistanceTypes(a:Point,b:Point){
  const line=segment(a,b)
  const value:number=lineDistance(a,line)
  lineDistance({point:a,line})
  // @ts-expect-error arc is not a strict Segment
  lineDistance(a,arc(a,10))
  // @ts-expect-error line input cannot be a point
  lineDistance(a,b)
  // @ts-expect-error genuine point is required
  lineDistance({point:{x:0,y:0},line})
  return value
}

export function lineAngleTypes(a:Point,b:Point){
  const line=segment(a,b),curve=arc(a,10)
  const value:number=lineAngle(line,'start',curve,'end')
  lineAngle({line1:curve,endpoint1:'start',line2:line,endpoint2:'end'})
  // @ts-expect-error explicit endpoint selection required
  lineAngle(line,curve)
  // @ts-expect-error Point is not Path
  lineAngle(a,'start',curve,'end')
  // @ts-expect-error no arbitrary string selector
  lineAngle(line,'center',curve,'end')
  return value
}

export function spreadAngleTypes(){
  const positional:number=spreadAngle(50,50)
  const named:number=spreadAngle({length:50,spread:50})
  // @ts-expect-error radius must be numeric
  spreadAngle('50',50)
  // @ts-expect-error missing chord
  spreadAngle({length:50})
  // @ts-expect-error extra option
  spreadAngle({length:50,spread:50,angle:60})
  return [positional,named]
}

// A transparent standard Record alias does not widen constructor/literal
// inference or promise finite index keys to stock TypeScript.
export function checkNamedTypes() {
  const a=point(0,0),b=point(10,0),target=point(5,0)
  const cutting:Named<Path>={}
  cutting.side=segment(a,b)
  const anchors:Named<Point>={}
  anchors.base=a
  const dimensions:Named<number>={}
  dimensions.width=12
  const mixed:Named<Point|Path>={}
  mixed.base=a
  mixed.side=cutting.side
  const nested={cutting:{} as Named<Path>,anchors:{} as Named<Point>,dimensions:{} as Named<number>}
  nested.cutting.side=cutting.side
  nested.anchors.base=a
  nested.dimensions.width=dimensions.width
  // @ts-expect-error homogeneous Path box rejects Point
  cutting.bad=a
  // @ts-expect-error homogeneous Point box rejects Path
  anchors.bad=cutting.side
  // @ts-expect-error numeric data box rejects geometry
  dimensions.bad=cutting.side
  // @ts-expect-error explicit geometry union rejects numeric data
  mixed.bad=dimensions.width
  const sequential=extendTrim(cutting.side,'end',target)
  const exactSequential:Assert<Equal<typeof sequential,Segment>>=true
  const precise={side:segment(a,b)} satisfies Named<Path>
  const exact:Assert<Equal<typeof precise.side,Segment>>=true
  const refined=extendTrim(precise.side,'end',target)
  const segments:Named<Segment>={}
  segments.side=segment(a,b)
  const narrow=extendTrim(segments.side,'end',target)
  const Piece=definePart({draw:()=>{
    const box:Named<Path>={}
    box.side=segment(a,b)
    const inferred={side:segment(a,b)} satisfies Named<Path>
    return {drawing:{box,inferred},refs:{box,inferred}}
  }})
  const part=Piece({})
  const external=part.box.side
  const typo:Path|undefined=part.box.typo
  // @ts-expect-error finite external index keys are not inferred
  const notOptional:Path=external
  // The public record remains open-keyed, but the discriminated Path union
  // permits endpoint operations after proving the member exists.
  if(external){
    const broad=extendTrim(external,'end',target)
    const exactBroad:Assert<Equal<typeof broad,Path>>=true
    void [broad,exactBroad]
  }
  if(external?.kind==='segment'){
    const kindGuard=extendTrim(external,'end',target)
    const exactKind:Assert<Equal<typeof kindGuard,Segment>>=true
    void [kindGuard,exactKind]
  }
  const exactPublic:Assert<Equal<typeof part.inferred.side,Segment>>=true
  const publicTrim=extendTrim(part.inferred.side,'end',target)
  void [exact,sequential,exactSequential,refined,narrow,nested,typo,notOptional,exactPublic,publicTrim]
}
