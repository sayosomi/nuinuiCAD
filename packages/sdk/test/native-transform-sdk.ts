import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { point,segment,transform,mirrorMove,reverse,split,pathDistance,onLine,corner,arc,through,polyline,join,offsetLine,bezier } from '../src/index.ts'
import { initializeGeometryWasm,ordinaryPathCertificateStats,disposeNativePathReferences } from '../src/development.ts'
import { construct,ordinaryPathCertificate,discardPacket } from '../src/binding.ts'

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

const unchecked=transform as (...args:unknown[])=>unknown
for(const invalid of [{...a},{...line},{...original},polyline([a,b]),join([line]),offsetLine([line],1),
  bezier(a,b,{startAngle:0,startLength:1,endAngle:180,endLength:1})]){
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
const poly=construct('certifiedPrimitive',{construction:{op:'polyline',points:[[0,0],[3,4]],closed:false}})
const move={kind:'move',from:[0,0],to:[0,0],angle:0,scale:1,mirrorX:false}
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
assert.throws(()=>derive({...operation,source:poly}))
discardPacket(poly)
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
for(const phase of ['proof','presentation']){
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
  try{assert.throws(()=>transform(line,opts),/Invalid native ordinary response/)}finally{JSON.parse=parse}
  assert.ok(changed);assert.deepEqual(stats(),stable)
}
xy(line.start,5,7);xy(line.end,7,4)
assert.deepEqual(transform(line,opts),moved)
disposeNativePathReferences()
console.log('PASS native transforms')
