import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { point,segment,transform,mirrorMove,reverse,split,pathDistance,onLine,corner,arc,through,polyline,join,offsetLine,bezier,extract,extendTrim,edge } from '../src/index.ts'
import { initializeGeometryWasm,inspectBezierEvidence,canvasGeometry,ordinaryPathCertificateStats,nativePathReferenceStats,disposeNativePathReferences } from '../src/development.ts'
import { withTransformCustody } from '../src/geometry.ts'
import { construct,nativePathReference,ordinaryPathCertificate,discardPacket } from '../src/binding.ts'

const artifact=process.env.NUI_GEOMETRY_WASM
if(!artifact)throw Error('Expected actual geometry WASM')
initializeGeometryWasm(new WebAssembly.Module(readFileSync(artifact)))
const near=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-10,`${a} vs ${b}`)
const xy=(p:{x:number;y:number},x:number,y:number)=>{near(p.x,x);near(p.y,y)}
const from=point(2,3),to=point(10,-5),a=point(5,7),b=point(7,4),zero=point(0,0)
const line=segment(a,b),opts={from,to,mirrorX:true,angle:90,scale:1.5}
const moved=transform(line,opts)
xy(moved.start,4,-9.5);xy(moved.end,8.5,-12.5)
near(moved.length,Math.sqrt(13)*1.5)
near(moved.startAngleDeg!,360-Math.atan2(3,4.5)*180/Math.PI)
near(moved.endAngleDeg!,moved.startAngleDeg!-180)
assert.deepEqual(transform({source:a,...opts}),moved.start)
assert.deepEqual(transform(b,opts),moved.end)
const pivoted=transform({source:line,from,angle:90,scale:1.5,mirrorX:true})
xy(pivoted.start,-4,-1.5);xy(pivoted.end,.5,-4.5)
const reflected=mirrorMove(line,from,a)
xy(reflected.start,5,7);xy(reflected.end,1.56,8.08)
xy(mirrorMove({source:b,axisPoint1:from,axisPoint2:a}),1.56,8.08)
xy(mirrorMove(point(1,2),zero,point(3,4)),1.64,1.52)
// Relative (-1,-1) mirrors to (1,-1), scales by 1.5, then rotates 90° around destination.
xy(transform(point(1,2),{...opts,to:point(10,20)}),11.5,21.5)
xy(transform(a,{from,angle:-90}),6,0)
const identity=transform(line,{from})
assert.notEqual(identity,line);assert.notEqual(identity.start,line.start)
assert.ok(Object.isFrozen(identity)&&Object.isFrozen(identity.end))
const fresh=transform(a,{from})
assert.notEqual(fresh,a);assert.ok(Object.isFrozen(fresh));xy(fresh,5,7)
const twice=mirrorMove({source:reflected,axisPoint1:from,axisPoint2:a})
xy(twice.end,7,4)
const middle=onLine(moved,{ratio:.5})
xy(middle,6.25,-11)
near(pathDistance(moved,moved.start,moved.end),moved.length)
near(split(moved,middle).near.length,moved.length/2)
xy(reverse(moved).start,8.5,-12.5)

// The native corner has different stored and public start angles.
const slant=corner(segment(zero,point(100,1)),'end',segment(point(100,1),point(100,100)),'start',10).first
const shifted=transform(slant,{from:zero,to:a})
xy(shifted.end,slant.end.x+5,slant.end.y+7)
near(transform(reverse(shifted),{from:a,scale:2}).length,slant.length*2)
// Materialized clockwise major arc, with radial and tangent angles kept distinct.
const original=arc(point(-4,8),7,350,120,'clockwise')
const before=structuredClone(original)
const rotated=transform({source:original,...opts})
assert.equal(rotated.kind,'arc')
xy(rotated.center,2.5,4)
xy(rotated.start,4.3233058655027685,-6.340481406628184)
xy(rotated.end,-6.593266739736606,9.25)
near(rotated.radius,10.5);near(rotated.length,42.14970143566306)
assert.equal(rotated.direction,'counterclockwise');assert.equal(rotated.sweepAngleDeg,230)
near(rotated.startRadiusAngleDeg!,280);near(rotated.endRadiusAngleDeg!,150)
near(rotated.startAngleDeg!,10);near(rotated.endAngleDeg!,60)
const flipped=mirrorMove(original,from,a)
xy(flipped.center,8.48,-1.36)
xy(flipped.start,5.3828610501743,4.917557672014853)
xy(flipped.end,15.279690713431428,-3.022590208582498)
near(flipped.radius,7);near(flipped.length,28.099800957108705)
assert.equal(flipped.sweepAngleDeg,230);assert.equal(flipped.direction,'counterclockwise')
const copy=transform(original,{from:zero})
assert.notEqual(copy,original);assert.ok(Object.isFrozen(copy))
for(const key of ['center','start','end'] as const){
  assert.notEqual(copy[key],original[key]);assert.ok(Object.isFrozen(copy[key]))
  xy(copy[key],original[key].x,original[key].y)
}
assert.equal(copy.direction,'clockwise');assert.equal(copy.sweepAngleDeg,-230)
near(pathDistance(rotated,rotated.start,rotated.end),rotated.length)
near(split(rotated,onLine(rotated,{ratio:.5})).near.length,rotated.length/2)
const undo=mirrorMove({source:flipped,axisPoint1:from,axisPoint2:a})
xy(undo.start,original.start.x,original.start.y);assert.equal(undo.sweepAngleDeg,-230)
const circle=arc(zero,2,0,360,'clockwise')
assert.equal(transform(circle,{from:zero,angle:35}).sweepAngleDeg,-360)
assert.equal(mirrorMove(circle,zero,a).sweepAngleDeg,360)
const quarter=through(point(2,0),point(0,2),point(-2,0),0,90)
const backwards=transform(reverse(quarter),{from:zero,angle:90,scale:2})
xy(backwards.start,-4,0);xy(backwards.end,0,4)
assert.equal(backwards.sweepAngleDeg,-90)
assert.equal(transform(quarter,{from:zero,mirrorX:true}).sweepAngleDeg,-90)
assert.ok(transform(quarter,{from:zero,scale:5.000001e-10}).radius>1e-9)
near(transform(quarter,{from:zero,scale:1e140}).radius/1e140,2)
for(const scale of [0,-1,NaN,Infinity,5e-10,1e-12,Number.MAX_VALUE]){
  assert.throws(()=>transform(quarter,{from:zero,scale}))
}
const zeroSweep=arc(zero,2,0,0,'clockwise')
const movedZero=transform(zeroSweep,{from:zero,to:point(3,4),angle:90})
xy(movedZero.start,3,6);xy(movedZero.end,3,6);near(movedZero.length,0)
assert.equal(movedZero.direction,'clockwise');assert.equal(movedZero.startAngleDeg,undefined)
assert.equal(mirrorMove(zeroSweep,zero,a).direction,'counterclockwise')
assert.throws(()=>mirrorMove(original,zero,point(0,0)))
assert.throws(()=>mirrorMove(original,zero,point(1e155,0)),/axis metric/)
assert.throws(()=>transform(original,{from:point(1e20,0)}),/precision/)
assert.throws(()=>transform(original,{from:zero,to:point(1e16,0)}))
// At this magnitude the scaled vertical radius remains 5, but the horizontal
// end rounds to a distance of 4. Pivot distances and arc length still agree.
const farQuarter=arc(point(1e16,0),4,90,0,'clockwise')
assert.throws(()=>transform(farQuarter,{from:zero,scale:1.25}),/arc radius loses precision/)
near(transform(farQuarter,{from:zero,scale:2}).radius,8)
assert.deepEqual(structuredClone(original),before)
assert.deepEqual(transform(original,opts),rotated)

// Materialized native move and symmetricMove. Intermediate parameters stay
// authored even though the actual controls move and scale.
const curve=bezier(a,b,{startAngle:150,startLength:4,endAngle:-160,endLength:2,
  intermediates:[{point:point(3,-2),angle:-80,incoming:2,outgoing:5}]})
const pristine=structuredClone(inspectBezierEvidence(curve))
const scaled=transform(curve,opts)
const mirrored=mirrorMove({source:curve,axisPoint1:from,axisPoint2:a})
function checkCurve(child:typeof curve,coordinates:number[],length:number,start:number,end:number){
  assert.equal(child.kind,'bezier');assert.notEqual(child,curve);assert.ok(Object.isFrozen(child))
  const {segments,joins}=inspectBezierEvidence(child)
  assert.equal(segments.length,2);assert.equal(joins.length,1)
  const [first,last]=[segments[0]!,segments[1]!]
  assert.deepEqual(first.start,child.start);assert.deepEqual(last.end,child.end)
  assert.deepEqual(first.end,joins[0]);assert.deepEqual(last.start,joins[0])
  for(const [i,p] of [first.start,first.control1,first.control2,first.end,last.control1,last.control2,last.end].entries()){
    xy(p,coordinates[2*i]!,coordinates[2*i+1]!)
  }
  near(child.length,length);near(child.startAngleDeg!,start);near(child.endAngleDeg!,end)
}
checkCurve(scaled,[4,-9.5,1,-4.303847577293366,14.545576740963376,-5.97905546699921,
  17.5,-6.5,24.88605814759156,-7.802361332501979,7.473939570022994,-15.319077862357727,8.5,-12.5],
  31.80078346643392,120,250)
checkCurve(mirrored,[5,7,7.889948452238571,4.234462449467756,-1.0919261347230798,2.77808784056633,
  -3.08,2.56,-8.050184663192303,2.014780398584174,1.690450807545176,10.075741112171318,1.56,8.08],
  21.200522310955954,316.260204708312,86.260204708312)
near(mirrorMove(curve,a,from).length,mirrored.length)
xy(mirrorMove(mirrored,a,from).end,7,4)
assert.deepEqual(inspectBezierEvidence(transform({source:reverse(curve),...opts})),inspectBezierEvidence(reverse(scaled)))
const straight={startAngle:0,startLength:3,endAngle:0,endLength:3}
const single=transform(bezier(zero,point(10,0),straight),{from:zero,scale:2})
const cut=point(10,0),halves=split(single,cut)
near(halves.near.length,10);near(halves.far.length,10)
near(extract(single,'start',cut).length,10)
const extended=extendTrim(single,'end',point(24,0))
xy(inspectBezierEvidence(extended).segments[0]!.control2,18,0)
const connected=edge(single,'end',segment(point(24,2),point(24,4)),'start')
near(connected.first.length,24);near(connected.second.length,4)
xy(inspectBezierEvidence(connected.first).segments[0]!.control2,18,0)
const loop=bezier(zero,zero,{...straight,startLength:0})
assert.ok(transform(loop,{from:zero,scale:2}).length>0)
const collapsed=bezier(zero,zero,{...straight,startLength:0,endLength:0})
assert.throws(()=>transform(collapsed,{from:zero}))
assert.throws(()=>mirrorMove(collapsed,from,a))
for(const scale of [1e-15,Number.MAX_VALUE])assert.throws(()=>transform(curve,{from,scale}))
assert.throws(()=>transform(curve,{from:point(1e20,0)}),/precision/)
// The scaled total and endpoints agree, but a 4 mm handle rounds away from 5 mm.
const large=bezier(point(1e16,0),point(1e16+64,0),{...straight,startLength:4,endLength:0})
assert.throws(()=>transform(large,{from:zero,scale:1.25}),/control distance/)
assert.deepEqual(structuredClone(inspectBezierEvidence(curve)),pristine)
assert.deepEqual(inspectBezierEvidence(transform(curve,opts)),inspectBezierEvidence(scaled))

const samplePoly=polyline([a,b,b,point(3,-2)],true)
const polyEvidence=(v:ReturnType<typeof polyline>)=>{const g=canvasGeometry(v,[])!;assert.equal(g.kind,'polyline');if(g.kind!=='polyline')throw Error();return g}
const oldPoly=structuredClone(polyEvidence(samplePoly))
const movedPoly=transform(samplePoly,opts),movedPolyGeometry=polyEvidence(movedPoly)
assert.equal(movedPoly.closed,true);near(movedPoly.length,samplePoly.length*1.5)
assert.equal(movedPolyGeometry.segments.length,4)
near(movedPolyGeometry.segments[1]!.length,0)
for(let i=0;i<oldPoly.segments.length;i++){
  const source=oldPoly.segments[i]!,actual=movedPolyGeometry.segments[i]!
  const expected=transform(point(source.start.x,source.start.y),opts)
  xy(actual.start,expected.x,expected.y)
  near(actual.length,source.length*1.5)
}
assert.deepEqual(movedPoly,transform({source:samplePoly,...opts}))
const reflectedPoly=mirrorMove(samplePoly,from,a)
assert.equal(reflectedPoly.closed,true);near(reflectedPoly.length,samplePoly.length)
const twicePoly=mirrorMove(reflectedPoly,a,from);near(twicePoly.length,samplePoly.length)
for(let i=0;i<oldPoly.segments.length;i++){
  const actual=polyEvidence(twicePoly).segments[i]!,source=oldPoly.segments[i]!
  xy(actual.start,source.start.x,source.start.y);xy(actual.end,source.end.x,source.end.y)
}
assert.equal(polyEvidence(transform(reverse(samplePoly),{from:zero,scale:2})).reverseSum,false)
const openPoly=polyline([zero,point(2,0),point(4,0)])
const movedOpen=transform(openPoly,{from:zero,to:point(3,4),angle:90})
xy(movedOpen.start,3,4);xy(movedOpen.end,3,8);near(movedOpen.length,4)
const polyHalves=split(movedOpen,point(3,5));near(polyHalves.near.length+polyHalves.far.length,4)
const zeroPoly=transform(polyline([a,a,a],true),{from:zero,to:point(1,2)})
assert.equal(zeroPoly.closed,true);near(zeroPoly.length,0);assert.equal(zeroPoly.startAngleDeg,undefined)
assert.ok(polyEvidence(zeroPoly).segments.every(s=>s.length===0))
assert.throws(()=>transform(openPoly,{from:point(1e20,0)}),/precision/)
assert.throws(()=>transform(openPoly,{from:zero,to:point(1e20,0)}),/precision/)
// A closed legacy polyline may omit a tiny authored closing segment. The
// native transform keeps that roster when scaling the seam past constructor
// epsilon; this is not a new raw closed-path admission.
const nearClosed=polyline([zero,point(10,0),point(0,8e-10)],true)
const scaledClosed=transform(nearClosed,{from:zero,scale:2})
assert.equal(scaledClosed.closed,true);near(scaledClosed.length,40)
assert.equal(polyEvidence(scaledClosed).segments.length,2)
xy(polyEvidence(scaledClosed).segments[1]!.end,0,1.6e-9)
near(transform(scaledClosed,{from:zero,scale:2}).length,80)
near(reverse(scaledClosed).length,40)
assert.deepEqual(polyEvidence(samplePoly),oldPoly)

// Materialized nested line, two cubics and quarter arc.
const bend=bezier(point(10,0),point(20,10),{startAngle:90,startLength:4,endAngle:-160,endLength:2,
  intermediates:[{point:point(13,7),angle:-80,incoming:2,outgoing:5}]})
const mixed=join([join([segment(zero,bend.start),bend]),arc(point(20,20),10,270,0,'counterclockwise')])
const joinedView=(v:typeof mixed)=>{
  const g=canvasGeometry(v,[])
  if(g?.kind!=='joinedPath')throw Error('Expected joined geometry')
  return g
}
const beforeJoin=structuredClone(joinedView(mixed))
near(mixed.length,44.70608063775012)
const scaledJoin=transform({source:mixed,...opts})
const reflectedJoin=mirrorMove(mixed,from,a)
near(scaledJoin.length,67.05912095662516);near(reflectedJoin.length,44.70608063775011)
near(scaledJoin.startAngleDeg!,270);near(scaledJoin.endAngleDeg!,0)
near(reflectedJoin.startAngleDeg!,106.26020470831196);near(reflectedJoin.endAngleDeg!,196.26020470831196)
for(const child of [scaledJoin,reflectedJoin]){
  const view=joinedView(child)
  assert.deepEqual(view.segments.map(s=>s.kind),['line','bezier','bezier','arc'])
  assert.equal(view.reverseSum,false)
  const last=view.segments[3]!
  assert.ok(last.kind==='arc');near(last.sweepAngleDeg,-90)
  const roundTrip=joinedView(reverse(reverse(child)))
  assert.deepEqual(roundTrip.segments.slice(0,3),view.segments.slice(0,3))
  near(roundTrip.length,view.length);assert.deepEqual(roundTrip.end,view.end)
  near(transform(reverse(child),{from:zero}).length,child.length)
}
const controls=joinedView(scaledJoin).segments
const c1=controls[1]!,c2=controls[2]!
assert.ok(c1.kind==='bezier'&&c2.kind==='bezier')
xy(c1.control1,8.5,-17);xy(c1.control2,1.0455767409633747,-20.97905546699921)
xy(c2.control1,11.386058147591559,-22.80236133250198);xy(c2.control2,-1.5260604299770062,-34.81907786235773)
assert.deepEqual(joinedView(transform(mixed,opts)),joinedView(scaledJoin))
assert.deepEqual(joinedView(mirrorMove({source:mixed,axisPoint1:from,axisPoint2:a})),joinedView(reflectedJoin))
const seamJoin=join([segment(zero,cut),segment(cut,point(0,8e-10))],true)
const scaledSeam=transform(seamJoin,{from:zero,scale:2})
assert.equal(scaledSeam.closed,true);near(scaledSeam.length,40)
assert.equal(joinedView(scaledSeam).segments.length,2)
xy(scaledSeam.end,0,1.6e-9);xy(reverse(scaledSeam).start,0,1.6e-9)
xy(transform(scaledSeam,{from:zero,scale:2}).end,0,3.2e-9)
const straightJoin=transform(join([segment(zero,cut)]),{from:zero,scale:2})
near(pathDistance(straightJoin,zero,cut),10)
xy(onLine(straightJoin,{ratio:.25}),5,0)
const pieces=split(straightJoin,cut)
for(const piece of [pieces.near,pieces.far])near(transform(piece,{from:zero,scale:2}).length,20)
const section=extract(straightJoin,'start',cut)
assert.ok(Object.hasOwn(section,'extractionStations'))
const freshJoin=transform(section,{from:zero})
assert.ok(!Object.hasOwn(freshJoin,'extractionStations'));near(freshJoin.length,10)
const vertical=segment(point(20,0),point(20,10))
const trimmed=corner(straightJoin,'end',vertical,'start',2).first
assert.equal(trimmed.kind,'offsetLine');near(trimmed.length,18)
near(edge(straightJoin,'end',segment(point(24,2),point(24,4)),'start').first.length,24)
assert.throws(()=>transform(mixed,{from:zero,scale:1e-15}))
// The canonical segmented owner can reject collapse before the boundary guard.
assert.throws(()=>transform(mixed,{from:point(1e20,0)}),/precision|Cannot transform segmented path/)
assert.throws(()=>transform(join([large]),{from:zero,scale:1.25}),/precision/)
assert.deepEqual(joinedView(mixed),beforeJoin)
// Materialized move and symmetricMove on the legacy offsetLine and joinedPath.
const asymmetric=bezier(zero,point(100,0),{startAngle:0,startLength:65,endAngle:45,endLength:65})
const warned=offsetLine([asymmetric],30,{side:'left'})
const warnings=[...warned.warnings]
assert.equal(warnings.length,1)
assert.deepEqual(transform(warned,opts).warnings,[])
assert.deepEqual(warned.warnings,warnings)
const rawOffset=offsetLine([asymmetric],3)
const snapshot=structuredClone(canvasGeometry(rawOffset,[]))
near(rawOffset.length,113.21845370992855)
const identityOffset=transform(rawOffset,{from:zero})
near(identityOffset.length,113.22419557661999)
assert.deepEqual(identityOffset.warnings,[])
const measuredOffset=transform({source:rawOffset,...opts})
near(measuredOffset.length,169.83629336493)
near(mirrorMove(rawOffset,from,a).length,113.22419557661996)
const contributions=[88.77687032188604,30.101595552462676,50.957827490581266]
for(const [value,reverseSum] of [[measuredOffset,false],[reverse(measuredOffset),true],[reverse(reverse(measuredOffset)),false]] as const){
  const view=canvasGeometry(value,[])
  assert.ok(view?.kind==='offsetLine')
  assert.deepEqual(view.measurement,{contributions:reverseSum?[...contributions].reverse():contributions,reverseSum})
  assert.equal(value.length,measuredOffset.length)
}
xy(onLine(measuredOffset,contributions[0]!),44.352259927812995,-85.64477355443216)
xy(onLine(measuredOffset,contributions[1]!+contributions[2]!,'end'),44.352259927812995,-85.64477355443216)
near(transform(reverse(measuredOffset),{from:zero}).length,measuredOffset.length)
const offsetJoin=join([rawOffset,segment(rawOffset.end,point(114.12132034355965,4.878679656440357))])
near(offsetJoin.length,127.11089769937836)
const movedJoined=transform(offsetJoin,opts)
near(movedJoined.length,190.67495934910468)
assert.equal(joinedView(movedJoined).offsetDerived,true)
near(mirrorMove({source:offsetJoin,axisPoint1:from,axisPoint2:a}).length,127.11663956606975)
const mixedOffset=offsetLine([arc(zero,10,0,90,'counterclockwise'),
  bezier(point(0,10),point(50,60),{startAngle:30,startLength:20,endAngle:60,endLength:20})],3)
near(mixedOffset.length,79.26070908420937)
near(transform(mixedOffset,{from:zero}).length,79.2623585568357)
const rectangle=offsetLine([polyline([zero,point(50,0),point(50,30),point(0,30)],true)],3,{closed:true})
near(rectangle.length,184)
const closedOffset=transform(rectangle,opts)
for(const value of [closedOffset,reverse(closedOffset),reverse(reverse(closedOffset))]){
  assert.equal(value.closed,true);near(value.length,276)
  assert.throws(()=>split(value,value.start))
}
const flatOffset=offsetLine([segment(point(0,1),point(10,1))],1)
const longOffset=transform(flatOffset,{from:zero,scale:2})
xy(onLine(longOffset,{ratio:.25}),5,0)
near(pathDistance(longOffset,zero,cut),10)
near(transform(split(longOffset,cut).near,{from:zero}).length,10)
const extractedOffset=extract(longOffset,'start',cut)
assert.ok(!Object.hasOwn(transform(extractedOffset,{from:zero}),'extractionStations'))
near(corner(longOffset,'end',vertical,'start',2).first.length,18)
near(edge(longOffset,'end',segment(point(24,2),point(24,4)),'start').first.length,24)
const retainedSeam=transform(join([flatOffset,segment(cut,point(0,8e-10))],true),{from:zero,scale:2})
assert.equal(retainedSeam.closed,true)
xy(reverse(retainedSeam).start,0,1.6e-9)
// Ordinary reversals have no retained owner. Reverse twice to recover the
// original traversal for direct comparison with the materialized legacy move.
const rawBackwards=reverse(rawOffset),unowned=reverse(rawBackwards)
const originalView=structuredClone(canvasGeometry(unowned,[]))
for(const source of [rawBackwards,unowned])assert.equal(nativePathReference(source),undefined)
near(unowned.length,113.21845370992855)
const rawMoved=transform({source:unowned,...opts})
assert.ok(nativePathReference(rawMoved))
assert.deepEqual(canvasGeometry(rawMoved,[]),canvasGeometry(measuredOffset,[]))
near(transform(rawBackwards,opts).length,169.83629336493)
near(mirrorMove({source:rawBackwards,axisPoint1:from,axisPoint2:a}).length,113.22419557661996)
assert.deepEqual(canvasGeometry(unowned,[]),originalView)
for(const source of [rawBackwards,unowned])assert.equal(nativePathReference(source),undefined)
// A trimmed mixed arc has a legitimately nonradial endpoint. Reversing
// makes it the new start; legacy move remeasures at that actual start.
const rawMixed=reverse(mixedOffset),rawMixedView=structuredClone(canvasGeometry(rawMixed,[]))
assert.equal(nativePathReference(rawMixed),undefined)
const rawMixedIdentity=transform(rawMixed,{from:zero})
const rawMixedScaled=transform(rawMixed,opts)
const rawMixedReflected=mirrorMove(rawMixed,from,a)
assert.ok(nativePathReference(rawMixedIdentity))
assert.deepEqual(rawMixedIdentity.start,mixedOffset.end)
assert.deepEqual(rawMixedIdentity.end,mixedOffset.start)
near(rawMixedScaled.length,rawMixedIdentity.length*1.5)
near(rawMixedReflected.length,rawMixedIdentity.length)
assert.deepEqual(canvasGeometry(rawMixed,[]),rawMixedView)
assert.equal(nativePathReference(rawMixed),undefined)
const rawClosed=reverse(rectangle)
assert.equal(nativePathReference(rawClosed),undefined)
for(const source of [rawClosed,reverse(rawClosed)]){
  const moved=transform(source,opts)
  assert.equal(moved.closed,true)
  near(reverse(moved).length,276)
  near(mirrorMove(source,from,a).length,184)
}
const rawFlat=reverse(flatOffset)
const backwardsLong=transform(rawFlat,{from:zero,scale:2})
xy(onLine(backwardsLong,{ratio:.25}),15,0)
xy(reverse(backwardsLong).start,0,0)
near(split(backwardsLong,cut).near.length,10)
near(extract(backwardsLong,'start',cut).length,10)
assert.throws(()=>transform(rawOffset,{from:zero,to:point(1e20,0)}))
// Use real native precision loss after successful preparations. The failing
// arc is already certified, while the fresh segment acquires a reusable input.
{
  const counts=()=>[(ordinaryPathCertificateStats() as {entries:number}).entries,
    (nativePathReferenceStats() as {entries:number}).entries] as const
  const lazy=segment(zero,point(8,0))
  const retained=nativePathReference(longOffset),arcCertificate=ordinaryPathCertificate(farQuarter)
  assert.ok(retained&&arcCertificate)
  assert.equal(ordinaryPathCertificate(lazy),undefined)
  const [ordinary,refs]=counts()
  const scale={kind:'move',from:[0,0],to:[0,0],angle:0,scale:1.25,mirrorX:false}
  assert.throws(()=>withTransformCustody(scale,prepare=>{
    prepare(lazy)
    assert.deepEqual(counts(),[ordinary+2,refs])
    prepare(farQuarter)
  }),/arc radius loses precision/)
  const input=ordinaryPathCertificate(lazy)
  assert.ok(input)
  assert.deepEqual(counts(),[ordinary+1,refs])
  const baseline=[ordinaryPathCertificateStats(),nativePathReferenceStats()]
  for(let i=0;i<3;i++){
    assert.throws(()=>withTransformCustody(scale,prepare=>{
      prepare(longOffset)
      prepare(lazy)
      assert.deepEqual(counts(),[ordinary+2,refs+1])
      prepare(farQuarter)
    }),/arc radius loses precision/)
    assert.deepEqual([ordinaryPathCertificateStats(),nativePathReferenceStats()],baseline)
    assert.equal(ordinaryPathCertificate(lazy),input)
    assert.equal(ordinaryPathCertificate(farQuarter),arcCertificate)
    assert.equal(nativePathReference(longOffset),retained)
  }
  near(transform(lazy,{from:zero,scale:2}).length,16)
  near(transform(longOffset,{from:zero,scale:2}).length,40)
  near(transform(farQuarter,{from:zero,scale:2}).radius,8)

  const sources=[a,line,original,curve,openPoly,mixed,measuredOffset,movedJoined] as const
  const expected=sources.map(source=>transform(source,opts))
  const [certified,live]=counts()
  const results=withTransformCustody({...opts,kind:'move',from:[2,3],to:[10,-5]},prepare=>{
    const values=sources.map(prepare)
    for(const value of values){
      assert.equal(ordinaryPathCertificate(value),undefined)
      assert.equal(nativePathReference(value),undefined)
    }
    return values
  })
  assert.deepEqual(results,expected)
  assert.deepEqual(counts(),[certified+5,live+2])
  results.forEach((value,i)=>{
    assert.notEqual(value,expected[i])
    assert.notEqual(value,sources[i])
    assert.equal(!!ordinaryPathCertificate(value),!!ordinaryPathCertificate(expected[i]!))
    assert.equal(!!nativePathReference(value),!!nativePathReference(expected[i]!))
    assert.deepEqual(mirrorMove(value,from,a),mirrorMove(expected[i]!,from,a))
  })
}
// A collection transforms each actual geometry at most once. Distinct
// equal-valued Points remain distinct drawing occurrences.
{
  const inputs=[a,line,a,curve,line] as const
  const result=transform(inputs,opts)
  assert.equal(result.length,5)
  assert.equal(result[0],result[2])
  assert.equal(result[1],result[4])
  assert.deepEqual(result,inputs.map(value=>transform(value,opts)))
  assert.ok(Object.isFrozen(result))
  assert.notEqual(result[0],a)
  assert.notEqual(result[1],line)
  xy(a,5,7)
  xy(line.end,7,4)
  const equalPoint=point(a.x,a.y)
  const distinct=transform({source:[a,equalPoint,a] as const,...opts})
  assert.deepEqual(distinct[0],distinct[1])
  assert.notEqual(distinct[0],distinct[1])
  assert.equal(distinct[0],distinct[2])
  const reflected=mirrorMove({source:inputs,axisPoint1:from,axisPoint2:a})
  assert.equal(reflected[0],reflected[2])
  assert.equal(reflected[1],reflected[4])
  assert.deepEqual(reflected,inputs.map(value=>mirrorMove(value,from,a)))
  const again=transform(inputs,opts)
  assert.notEqual(again[0],result[0])
  assert.equal(again[0],again[2])
  // Selecting an actual path endpoint or center preserves that projection.
  const leftFirst=transform([line.start,line,line.start] as const,opts)
  assert.equal(leftFirst[0],leftFirst[1].start)
  assert.equal(leftFirst[0],leftFirst[2])
  const pathFirst=transform([line,line.end] as const,opts)
  assert.equal(pathFirst[0].end,pathFirst[1])
  const centerFirst=mirrorMove([original.center,original] as const,from,a)
  assert.equal(centerFirst[0],centerFirst[1].center)
  const baseline=[ordinaryPathCertificateStats(),nativePathReferenceStats()]
  assert.throws(()=>transform([longOffset,line,farQuarter] as const,{from:zero,scale:1.25}),/arc radius loses precision/)
  assert.deepEqual([ordinaryPathCertificateStats(),nativePathReferenceStats()],baseline)
  near(transform(longOffset,{from:zero,scale:2}).length,40)
}
// An authored named selection preserves nested structure and aliases.
{
  const piece={a,edge:line,tip:line.end}
  const repeated=[piece,curve,a] as const
  const input={left:piece,right:piece,items:repeated,again:repeated,equal:point(a.x,a.y)}
  const result=transform(input,opts)
  assert.deepEqual(Object.keys(result),Object.keys(input))
  assert.equal(result.left,result.right)
  assert.equal(result.items,result.again)
  assert.equal(result.items[0],result.left)
  assert.equal(result.items[2],result.left.a)
  assert.equal(result.left.tip,result.left.edge.end)
  assert.notEqual(result.equal,result.left.a)
  assert.deepEqual(result.equal,result.left.a)
  assert.deepEqual(result.left.edge,transform(line,opts))
  assert.deepEqual(result.items[1],transform(curve,opts))
  assert.ok(Object.isFrozen(result)&&Object.isFrozen(result.left)&&Object.isFrozen(result.items))
  assert.equal(input.left,piece)
  assert.equal(input.left.edge,line)
  xy(input.left.a,5,7)
  const reflected=mirrorMove({source:input,axisPoint1:from,axisPoint2:a})
  assert.equal(reflected.left,reflected.right)
  assert.equal(reflected.items[2],reflected.left.a)
  assert.equal(reflected.left.tip,reflected.left.edge.end)
  assert.deepEqual(reflected.left.edge,mirrorMove(line,from,a))
}
for(const field of ['contributions','closed','warnings']){
  const parse=JSON.parse,before=nativePathReferenceStats()
  let changed=false
  JSON.parse=(text,reviver)=>{
    const response=parse(text,reviver),g=response?.geometry
    if(!changed&&g?.measurement){
      changed=true
      if(field==='contributions')g.measurement.contributions.reverse()
      else if(field==='closed')g.path.closed=true
      else g.warnings=['unexpected']
    }
    return response
  }
  try{assert.throws(()=>transform(field==='warnings'?unowned:rawOffset,opts))}finally{JSON.parse=parse}
  assert.ok(changed);assert.deepEqual(nativePathReferenceStats(),before)
}
assert.deepEqual(canvasGeometry(rawOffset,[]),snapshot)

const unchecked=transform as (...args:unknown[])=>unknown
for(const invalid of [{...a},{...line},{...original},{...samplePoly},{...mixed},{...rawOffset},{...unowned},
  {...curve}]){
  assert.throws(()=>unchecked(invalid,{from}))
  assert.throws(()=>Reflect.apply(mirrorMove,null,[invalid,from,a]))
}
for(const options of [{from:{...from}},{from,to:null},{from,to:undefined},{from,angle:NaN},{from,scale:Infinity},
  {from,scale:0},{from,scale:-1},{from,mirrorX:1},{from,other:1},{from,scale:1e-12}]){
  assert.throws(()=>unchecked(line,options))
}
assert.throws(()=>mirrorMove(line,from,from))
assert.throws(()=>mirrorMove(a,zero,point(1e-9,0)))
xy(mirrorMove(a,zero,point(2e-9,0)),5,-7)
// The legacy metric squares the axis; an infinite denominator could otherwise
// publish a finite but wrong reflection. The direct SDK rejects that domain.
xy(mirrorMove(point(1,2),zero,point(1e150,0)),1,-2)
assert.throws(()=>mirrorMove(point(1,2),zero,point(1e155,0)),/axis metric/)
assert.throws(()=>mirrorMove(line,zero,point(1e155,0)),/axis metric/)
assert.throws(()=>mirrorMove(a,point(-Number.MAX_VALUE,0),point(Number.MAX_VALUE,0)),/axis metric/)
// Check finite cancellation, not just overflow. Exact identity cannot move
// the input or change the length at a large unrepresentable pivot.
for(const pivot of [1e16,1e20]){
  assert.throws(()=>transform(point(1,2),{from:point(pivot,0)}),/precision/)
  assert.throws(()=>transform(segment(point(1,2),point(3,4)),{from:point(pivot,0)}),/precision/)
}
assert.throws(()=>transform(point(1,2),{from:zero,to:point(1e16,0)}),/precision/)
xy(transform(point(1,2),{from:point(1000000,0)}),1,2)


assert.throws(()=>transform(point(Number.MAX_VALUE,0),{from:zero,scale:2}))
assert.throws(()=>transform(segment(point(-1,0),point(1,0)),{from:zero,scale:Number.MAX_VALUE}))

const stats=()=>ordinaryPathCertificateStats()
const stable=stats()
type Receipt={path:object;certificate:{instance:string;ordinarySlot:string;generation:string}}
const issue=()=>construct('certifiedPrimitive',{construction:{op:'segment',start:[-0,0],end:[3,4]}}) as Receipt
const source=issue(),other=issue()
const poly=construct('certifiedPrimitive',{construction:{op:'polyline',points:[[0,0],[3,4]],closed:false}}) as Receipt
const move={kind:'move',from:[0,0],to:[0,0],angle:0,scale:1,mirrorX:false}
const issueCurve=()=>construct('bezierProcess',{operation:{kind:'construct',start:[0,0],end:[64,0],
  startAngle:0,startLength:1,endAngle:0,endLength:0,intermediates:[]}}) as Receipt
const input=issueCurve(),sameShape=issueCurve()
const curveOp={kind:'transform',source:input,transform:move}
const processCurve=(operation:object)=>construct('bezierProcess',{operation}) as Receipt
const child=processCurve(curveOp)
const proof={operation:curveOp,...child}
const altered=structuredClone(input.path) as {segments:{control1:{x:number}}[]}
altered.segments[0]!.control1.x=2
const held=stats()
for(const invalid of [{path:input.path},source,{...input,certificate:source.certificate},
  {...input,path:altered},{...input,path:{...input.path,length:63}},
  {...input,certificate:{...input.certificate,instance:'f'.repeat(32)}}]){
  assert.throws(()=>processCurve({...curveOp,source:invalid}))
}
for(const invalid of [{side:'near'},{path:altered},{path:{...child.path,length:63}},
  {operation:{...curveOp,source:sameShape}},{operation:{...curveOp,transform:{...move,angle:360}}},
  {operation:{kind:'reverse',source:input}},{certificate:input.certificate}]){
  assert.throws(()=>construct('bezierVerify',{...proof,...invalid}))
}
// Translation loses only the first control. Both endpoints remain representable.
assert.throws(()=>processCurve({...curveOp,transform:{...move,to:[1e16,0]}}),/precision/)
assert.deepEqual(stats(),held)
construct('bezierVerify',proof)
discardPacket(input)
assert.throws(()=>processCurve(curveOp))
assert.throws(()=>construct('bezierVerify',proof))
discardPacket(child);discardPacket(sameShape)
const operation={kind:'transform',source,transform:move}
const derive=(operation:object)=>construct('ordinaryDerive',{operation}) as Receipt
const receipt=derive(operation)
const verify=(operation:object)=>construct('ordinaryVerifyDerived',{operation,...receipt})
verify(operation)
const arcSource=construct('certifiedPrimitive',{construction:{op:'arc',center:[-4,8],radius:7,startAngle:350,endAngle:120,direction:'clockwise'}}) as Receipt
for(const invalid of [{path:arcSource.path},{...arcSource,certificate:source.certificate},
  {...arcSource,path:{...arcSource.path,sweepAngleDeg:130}}]){
  assert.throws(()=>derive({...operation,source:invalid}))
}
const arcOperation={...operation,source:arcSource}
const arcReceipt=derive(arcOperation)
assert.throws(()=>construct('ordinaryVerifyDerived',{operation:arcOperation,...arcReceipt,path:{...arcReceipt.path,radius:8}}))
construct('ordinaryVerifyDerived',{operation:arcOperation,...arcReceipt})
discardPacket(arcReceipt);discardPacket(arcSource)
const polyOperation={...operation,source:poly}
const polyReceipt=derive(polyOperation)
construct('ordinaryVerifyDerived',{operation:polyOperation,...polyReceipt})
assert.throws(()=>derive({...operation,source:{path:poly.path}}))
discardPacket(polyReceipt);discardPacket(poly)
for(const certificate of [{...source.certificate,instance:'f'.repeat(32)},{...source.certificate,generation:'0'}]){
  assert.throws(()=>derive({...operation,source:{...source,certificate}}))
  assert.throws(()=>construct('ordinaryVerifyDerived',{operation,...receipt,certificate}))
}
assert.throws(()=>construct('ordinaryVerifyDerived',{operation,...receipt,path:{...receipt.path,length:6}}))
assert.throws(()=>verify({...operation,source:other}))
assert.throws(()=>verify({...operation,transform:{...move,angle:-0}}))
assert.throws(()=>derive({...operation,source:{path:source.path}}))
assert.throws(()=>derive({...operation,source:{...source,path:{...source.path,length:99}}}))
for(const transform of [{...move,scale:0},{...move,mirrorX:1},{...move,angle:'Infinity'},{...move,extra:true},
  {kind:'reflect',axisPoint1:[0,0],axisPoint2:[0,0]}]){
  assert.throws(()=>derive({...operation,transform}))
  assert.throws(()=>construct('transformPoint',{source:[1,2],transform}))
}
assert.deepEqual(construct('transformPoint',{source:[1,2],transform:{...move,to:[10,20]}}),{point:[11,22]})
discardPacket(source)
const replacement=issue()
assert.throws(()=>verify(operation))
assert.throws(()=>derive(operation))
for(const value of [replacement,other,receipt])discardPacket(value)
assert.deepEqual(stats(),stable)

// Substitute the parsed packet while the binding retains its independent native copy.
for(const mutate of [
  (r:Receipt)=>{r.certificate.instance='0'.repeat(32)},
  (r:Receipt)=>{r.certificate.generation='0'},
  (r:Receipt)=>{r.certificate=ordinaryPathCertificate(line) as Receipt['certificate']},
  (r:Receipt)=>{r.path={...r.path,length:-1}},
  (r:Receipt)=>{Reflect.deleteProperty(r,'certificate')},
]){
  const parse=JSON.parse
  let changed=false
  JSON.parse=(text,reviver)=>{
    const response=parse(text,reviver)
    if(!changed&&response?.geometry?.certificate){changed=true;mutate(response.geometry)}
    return response
  }
  try{assert.throws(()=>transform(line,opts),/Invalid native ordinary response/)}finally{JSON.parse=parse}
  assert.ok(changed);assert.deepEqual(stats(),stable)
  xy(onLine(line,{ratio:.5}),6,5.5)
}
// Failure after issuance must also reclaim the unpublished certificate.
for(const target of [line,curve])for(const phase of ['proof','presentation']){
  const parse=JSON.parse
  let changed=false
  JSON.parse=(text,reviver)=>{
    const response=parse(text,reviver),g=response?.geometry
    if(!changed&&g&&(phase==='proof'?Object.keys(g).length===0:'startTangentAngle' in g)){
      changed=true
      g.unexpected=true
    }
    return response
  }
  try{assert.throws(()=>transform(target,opts),/Invalid native ordinary response/)}finally{JSON.parse=parse}
  assert.ok(changed);assert.deepEqual(stats(),stable)
}
xy(line.start,5,7);xy(line.end,7,4)
assert.deepEqual(transform(line,opts),moved)
assert.deepEqual(inspectBezierEvidence(transform(curve,opts)),inspectBezierEvidence(scaled))
disposeNativePathReferences()
assert.throws(()=>transform(measuredOffset,opts),/disposed/)
assert.throws(()=>transform(rawOffset,opts),/disposed/)
assert.throws(()=>transform(rawFlat,opts),/retention unavailable/)
console.log('PASS native transforms')
