import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { commonTangent,point,segment,polarLine,arc,bezier,polyline,join,offsetLine,extendTrim,edge,reverse,split,extract,onLine,pathDistance,tangentAngle,lineDistance } from '@nuinuicad/sdk'
import { beginSourceEvaluation,endSourceEvaluation,traceSourceCall,serializeSourceResult,initializeGeometryWasm,ensureOrdinaryPathCertificate,ordinaryPathCertificateStats,nativePathReferenceStats,canvasGeometry } from '@nuinuicad/sdk/development'
const artifact=process.env.NUI_GEOMETRY_WASM
if(!artifact)throw Error('Expected actual WASM')
initializeGeometryWasm(new WebAssembly.Module(readFileSync(artifact)))
const p=point(0,0),q=point(10,0),source=segment(p,q)
const length=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-7,[a,b].join(' vs '))
const moved=extendTrim(source,'end',point(8,0))
assert.equal(extendTrim(source,{endpoint:'end',target:point(8,0)}).length,8)
assert.equal(moved.kind,'segment');assert.equal(source.length,10);assert.equal(moved.length,8)
assert.deepEqual(onLine(moved,{ratio:.5}),point(4,0))
assert.equal(lineDistance(point(2,3),moved),3)
const polar=polarLine(p,0,10)
assert.equal(extendTrim({source:polar,endpoint:'start',target:point(2,0)}).length,8)
const circ=arc(p,10,{startAngle:0,endAngle:90,direction:'counterclockwise'})
const half=extendTrim(circ,'end',point(Math.sqrt(50),Math.sqrt(50)))
assert.equal(half.kind,'arc');length(half.length,Math.PI*2.5)
assert.equal(half.direction,'counterclockwise');length(half.endRadiusAngleDeg!,45)
const curve=bezier(p,q,{startAngle:0,startLength:3,endAngle:0,endLength:3})
const extended=extendTrim(curve,'end',point(12,0))
assert.equal(extended.kind,'bezier');length(extended.length,12);length(curve.length,10)
const joined=join([source,segment(q,point(20,0))])
const j=extendTrim(joined,'start',point(2,0))
assert.equal(j.kind,'joinedPath');length(j.length,18);assert.deepEqual(onLine(j,{distance:4}),point(6,0))
const off=offsetLine([source],2)
const shorter=extendTrim(off,'end',point(8,-2))
assert.equal(shorter.kind,'offsetLine');length(shorter.length,8);assert.deepEqual(onLine(shorter,{ratio:.5}),point(4,-2))
const guide=segment(point(6,-4),point(6,12))
const e=edge(off,'end',guide,'start')
assert.equal(edge(off,guide,{endpoint1:'end',endpoint2:'start'}).first.length,6)
assert.equal(e.first.kind,'offsetLine');assert.equal(e.second.kind,'segment');assert.deepEqual(e.intersection,point(6,-2))
length(e.first.length,6);length(e.second.length,14)
assert.deepEqual(onLine(e.second,{distance:2}),point(6,0))
const a=edge({line1:circ,endpoint1:'end',line2:guide,endpoint2:'start',intersectionIndex:0})
assert.equal(a.first.kind,'arc');assert.deepEqual(a.intersection,point(6,8))
assert.equal(a.second.kind,'segment')
const rawLine=segment(point(0,0),point(10,0))
const rawReverse=reverse(rawLine)
const afterRawReverse=extendTrim(rawReverse,'end',point(2,0))
assert.deepEqual(afterRawReverse.start,point(10,0));length(afterRawReverse.length,8)
const rawSplit=split(segment(point(0,0),point(10,0)),point(4,0))
const afterSplit=extendTrim(rawSplit.far,'end',point(8,0))
length(afterSplit.length,4)
const afterOtherSplit=edge(rawSplit.near,'end',segment(point(2,-4),point(2,8)),'start')
length(afterOtherSplit.first.length,2)
const reversedCertified=reverse(moved)
assert.deepEqual(reversedCertified.start,point(8,0));length(reversedCertified.length,8)
const certifiedSplit=split(reversedCertified,point(4,0))
length(certifiedSplit.near.length,4);length(certifiedSplit.far.length,4)
assert.deepEqual(onLine(certifiedSplit.near,{ratio:.5}),point(6,0))
const rawArc=reverse(arc(p,10,{startAngle:350,endAngle:40,direction:'counterclockwise'}))
const arcNext=extendTrim(rawArc,'end',point(10,0))
assert.equal(arcNext.kind,'arc');length(arcNext.length,10*40*Math.PI/180)
const rawCurve=reverse(bezier(p,q,{startAngle:0,startLength:3,endAngle:0,endLength:3}))
const curveNext=extendTrim(rawCurve,'start',point(12,0))
length(curveNext.length,12.9375)
const rawExtract=extract(segment(p,q),point(2,0),point(8,0))
const extractNext=extendTrim(rawExtract,'start',point(3,0))
length(extractNext.length,5)
const certifiedExtract=extract(moved,point(2,0),point(6,0))
length(certifiedExtract.length,4);length(extendTrim(certifiedExtract,'end',point(7,0)).length,5)
const offFromCertified=offsetLine([j],1)
assert.equal(offFromCertified.kind,'offsetLine')
assert.deepEqual(onLine(offFromCertified,{distance:4}),point(6,-1))
const retainedReversed=reverse(e.first)
assert.deepEqual(retainedReversed.start,point(6,-2));assert.deepEqual(retainedReversed.end,point(0,-2))
const retainedSplit=split(retainedReversed,point(3,-2))
length(retainedSplit.near.length,3);length(retainedSplit.far.length,3)
const retainedJoined=join([retainedSplit.near,retainedSplit.far])
length(retainedJoined.length,6);assert.deepEqual(onLine(retainedJoined,{distance:2}),point(4,-2))
const retainedExtract=extract(retainedJoined,point(5,-2),point(1,-2))
length(retainedExtract.length,4);assert.deepEqual(onLine(retainedExtract,{ratio:.5}),point(3,-2))
const retainedAgain=edge(retainedExtract,'end',segment(point(2,-5),point(2,10)),'start')
assert.deepEqual(retainedAgain.intersection,point(2,-2));length(retainedAgain.first.length,3)
assert.throws(()=>edge(source,'start',source,'end'),/distinct/)
assert.throws(()=>extendTrim(source,'end',p),/zero/i)
for(const item of [moved,half,extended,j,shorter,e.first,e.second,a.first]){
  assert.ok(!JSON.stringify(item).includes('ordinarySlot')&&!JSON.stringify(canvasGeometry(item,['test'])).includes('nativeRef'))
}
const circleAt=(x:number)=>arc(point(x,0),5,{startAngle:0,endAngle:180,direction:'counterclockwise'})
const tangent=commonTangent(circleAt(0),circleAt(20),'external','left')
length(tangent.length,20)
length(extendTrim(tangent,'end',point(15,5)).length,15)
const touch=edge(commonTangent(circleAt(0),circleAt(20),'external','left'),'end',segment(point(12,0),point(12,10)),'start')
length(touch.first.length,12);assert.deepEqual(touch.intersection,point(12,5))
beginSourceEvaluation(true)
try{
  const original=traceSourceCall('original',segment,[p,q] as never[]) as typeof source
  const replacement=traceSourceCall('replacement',extendTrim,[source,'end',point(18,0)] as never[]) as typeof source
  let reads=0
  const authored=[original]
  Object.defineProperty(authored,0,{get:()=>++reads===1?original:replacement})
  Object.defineProperty(authored,Symbol.iterator,{value:()=>[replacement].values()})
  const result=traceSourceCall('joined',join,[authored] as never[]) as typeof joined
  assert.equal(reads,1);length(result.length,10);assert.deepEqual(result.end,q)
  const serialized=serializeSourceResult(result,JSON.stringify)
  const use=serialized.uses.find(u=>u.target.site==='joined'&&u.role==='paths[0]')
  assert.equal(use?.input?.site,'original')
  length(extendTrim(result,'start',point(2,0)).length,8)
  assert.equal(reads,1)
  let certifiedReads=0
  const certified=[replacement]
  Object.defineProperty(certified,0,{get:()=>++certifiedReads===1?replacement:original})
  const second=traceSourceCall('certifiedJoin',join,[certified] as never[]) as typeof joined
  assert.equal(certifiedReads,1);length(second.length,18);assert.deepEqual(second.end,point(18,0))
  const secondUse=serializeSourceResult(second,JSON.stringify).uses.find(u=>u.target.site==='certifiedJoin'&&u.role==='paths[0]')
  assert.equal(secondUse?.input?.site,'replacement')
}finally{endSourceEvaluation()}

// Each branch starts raw. Capture display geometry before the first custody
// request, including the normalized start of the reversed arc.
for(const [start,end,dir] of [[350,400,'counterclockwise'],[10,-40,'clockwise']] as const){
  const fresh=()=>join([arc(p,10,start,end,dir)])
  const raw=fresh(),cut=split(raw,onLine(raw,{ratio:.5}))
  const outputs=[reverse(fresh()),extract(fresh(),'end','start'),cut.near,cut.far,
    join([reverse(fresh())]),reverse(join([reverse(fresh())]))]
  const before=structuredClone(outputs.map(o=>canvasGeometry(o,[])))
  for(const [i,output] of outputs.entries()){
    ensureOrdinaryPathCertificate(output)
    assert.deepEqual(canvasGeometry(output,[]),before[i])
    const mid=onLine(output,{ratio:.5})
    length(pathDistance(output,output.start,mid),output.length/2)
    assert.ok(Number.isFinite(tangentAngle(output,mid)))
    length(extendTrim(output,'end',mid).length,output.length/2)
    const again=reverse(reverse(output))
    length(pathDistance(again,again.start,again.end),output.length)
    assert.deepEqual(canvasGeometry(output,[]),before[i])
  }
  const hit=edge(outputs[0]!,'end',segment(point(5,0),point(12,0)),'start')
  length(hit.intersection.x,10)
  length(hit.first.length,10*40*Math.PI/180)
}

// Corrupt the actual response after native execution. Both stores must
// remain unchanged even if a sibling has already decoded successfully.
type Packet={
  start?:number[];end:number[];length:number;direction?:string;startAngleDeg:number;endTangentAngle:number
  path?:{sweepAngleDeg:number};joins?:unknown[];segments:{control1:{x:number}}[]
  near?:{certificate?:unknown};far?:{path:{segments:{startAngleDeg:number}[]}}
}
function corrupt(run:()=>unknown,change:(g:Packet)=>boolean){
  const parse=JSON.parse,ordinary=ordinaryPathCertificateStats(),retained=nativePathReferenceStats()
  let changed=false
  JSON.parse=(text,reviver)=>{
    const response=parse(text,reviver)
    if(!changed&&response?.ok)changed=change(response.geometry)
    return response
  }
  try{assert.throws(run,/Invalid native ordinary response/)}finally{JSON.parse=parse}
  assert.ok(changed)
  assert.deepEqual(ordinaryPathCertificateStats(),ordinary)
  assert.deepEqual(nativePathReferenceStats(),retained)
}
const trim=()=>extendTrim(source,'end',point(8,0))
// The same trusted decoder must cover the proof response itself, not
// just the presentation: a modified verification success cannot grant custody.
corrupt(trim,g=>{if(g&&Object.keys(g).length===0){Object.assign(g,{unverified:true});return true}return false})
corrupt(trim,g=>{if(g.start&&g.length===8){g.length=7;return true}return false})
corrupt(trim,g=>{if(g.start){g.start[1]=-0;return true}return false})
corrupt(()=>extendTrim(circ,'end',point(-10,0)),g=>{
  if(g.direction&&g.path?.sweepAngleDeg===180){g.startAngleDeg=42;return true}return false
})
corrupt(()=>extendTrim(curve,'end',point(12,0)),g=>{
  if(g.joins){g.segments[0]!.control1.x++;return true}return false
})
corrupt(()=>edge(off,'end',guide,'start'),g=>{if(g.start){g.end[0]=99;return true}return false})
let presentations=0
corrupt(()=>split(source,point(4,0)),g=>{
  if(g.start&&++presentations===2){g.endTangentAngle=1;return true}return false
})
const rawJoinedArc=join([arc(p,10,350,400,'counterclockwise')])
const lazy=split(rawJoinedArc,onLine(rawJoinedArc,{ratio:.5}))
ensureOrdinaryPathCertificate(rawJoinedArc)
corrupt(()=>ensureOrdinaryPathCertificate(lazy.near),g=>{
  if(g.far){g.far.path.segments[0]!.startAngleDeg++;return true}return false
})
corrupt(()=>ensureOrdinaryPathCertificate(lazy.far),g=>{
  if(g.near){delete g.near.certificate;return true}return false
})
ensureOrdinaryPathCertificate(lazy.near)
ensureOrdinaryPathCertificate(lazy.far)
// A raw sibling can itself have been corrupted long before custody.
// The valid near half must remain unbound if the far replay fails.
const parent=join([arc(p,10,350,400,'counterclockwise')])
const at=onLine(parent,{ratio:.5})
const parse=JSON.parse
let intercepted=false
JSON.parse=(text,reviver)=>{
  const response=parse(text,reviver)
  const far=response?.geometry?.far
  if(far?.path?.kind==='joinedPath'){
    far.path.segments[0].center.y=-0
    intercepted=true
  }
  return response
}
const broken=(()=>{try{return split(parent,at)}finally{JSON.parse=parse}})()
assert.ok(intercepted)
ensureOrdinaryPathCertificate(parent)
const live=ordinaryPathCertificateStats()
for(const half of [broken.near,broken.far]){
  assert.throws(()=>ensureOrdinaryPathCertificate(half),/Invalid or retired/)
  assert.deepEqual(ordinaryPathCertificateStats(),live)
}

const path=polyline([point(0,0),point(10,0),point(10,10)])
const endExtended=extendTrim(path,'end',point(10,15))
const startExtended=extendTrim(path,'start',point(-5,0))
const endTrimmed=extendTrim(path,'end',point(5,0))
const startTrimmed=extendTrim(path,'start',point(10,5))
for(const result of [endExtended,startExtended,endTrimmed,startTrimmed])assert.equal(result.kind,'polyline')
assert.equal(endExtended.length,25);assert.equal(startExtended.length,25)
assert.equal(extendTrim(path,'end',point(10,6)).length,16)
assert.equal(extendTrim(path,'end',point(10,14)).length,24)
const lShapeEdge=edge(path,'end',segment(point(4,6),point(14,6)),'start')
assert.deepEqual(lShapeEdge.intersection,point(10,6))
assert.equal(lShapeEdge.first.length,16);assert.equal(lShapeEdge.second.length,4)
assert.equal(lShapeEdge.first.kind,'polyline')
assert.deepEqual(onLine(lShapeEdge.first,{distance:10}),point(10,0))
assert.equal(endTrimmed.length,5);assert.equal(startTrimmed.length,5)
assert.deepEqual(endExtended.end,point(10,15));assert.deepEqual(startExtended.start,point(-5,0))
assert.deepEqual(endTrimmed.start,path.start);assert.deepEqual(startTrimmed.end,path.end)
assert.deepEqual(onLine(endExtended,{distance:10}),point(10,0))
assert.equal(path.length,20);assert.deepEqual(path.end,point(10,10));assert.ok(Object.isFrozen(path)&&Object.isFrozen(endExtended))
assert.deepEqual(extendTrim(reverse(path),'start',point(10,15)).start,point(10,15))
assert.equal(extendTrim(split(endExtended,point(10,5)).far,'end',point(10,17)).length,12)
const mixed=edge(path,'end',segment(point(0,15),point(20,15)),'start')
assert.deepEqual(mixed.intersection,point(10,15));assert.equal(mixed.first.kind,'polyline');assert.equal(mixed.first.length,25);assert.equal(mixed.second.length,10)
const peer=polyline([point(0,15),point(20,15),point(20,20)])
const bothPoly=edge(path,'end',peer,'start')
assert.equal(bothPoly.first.kind,'polyline');assert.equal(bothPoly.second.kind,'polyline')
assert.equal(bothPoly.first.length,25);assert.equal(bothPoly.second.length,15)
const repeated=polyline([point(0,0),point(10,0),point(10,0),point(10,10),point(10,10)])
assert.equal(extendTrim(repeated,'end',point(10,15)).length,25)
assert.equal(extendTrim(repeated,'end',point(10,0)).length,10)
assert.equal(extendTrim(repeated,'start',point(10,0)).length,10)
assert.throws(()=>extendTrim(polyline([point(0,0),point(0,0)]),'end',point(1,0)),/zero/i)
const closedEndpointPoly=polyline([point(0,0),point(10,0),point(10,10)],true)
assert.throws(()=>extendTrim(closedEndpointPoly,'end',point(5,0)),/closed/i)
assert.throws(()=>edge(closedEndpointPoly,'end',segment(point(3,-5),point(3,20)),'start'))
assert.throws(()=>extendTrim(path,'end',point(0,0)),/zero/i)
assert.throws(()=>extendTrim(path,'start',point(15,0)),/outward/i)
assert.throws(()=>extendTrim(path,'end',point(11,15)),/outward/i)
const crossing=polyline([point(0,0),point(10,10),point(0,10),point(10,0)])
assert.throws(()=>extendTrim(crossing,'end',point(5,5)),/ambiguous/i)
const rayCrossing=polyline([point(0,0),point(10,0),point(10,10),point(5,10),point(5,5)])
assert.throws(()=>extendTrim(rayCrossing,'end',point(5,0)),/ambiguous/i)
assert.throws(()=>edge(path,'end',segment(point(10,2),point(10,8)),'start'))
assert.throws(()=>edge(path,'end',peer,'start',99))
assert.equal(path.length,20);assert.equal(peer.length,25)

const cubicGuide=bezier(point(5,-5),point(5,5),{startAngle:90,startLength:3,endAngle:90,endLength:3})
const cubicEdge=edge(path,'end',cubicGuide,'start')
assert.deepEqual(cubicEdge.intersection,point(5,0));length(cubicEdge.first.length,5);length(cubicEdge.second.length,5)
const arcGuide=arc(point(10,5),5,{startAngle:180,endAngle:0,direction:'counterclockwise'})
const arcEdge=edge(path,'end',arcGuide,'start')
length(arcEdge.intersection.x,10);length(arcEdge.intersection.y,0)
length(arcEdge.first.length,10);length(arcEdge.second.length,Math.PI*2.5)
const uShape=polyline([point(0,0),point(10,0),point(10,10),point(0,10)])
const crossingGuide=segment(point(5,-2),point(5,12))
const intersections=[edge(uShape,'end',crossingGuide,'start',0),edge(uShape,'end',crossingGuide,'start',1)]
assert.deepEqual(intersections.map(x=>[x.intersection.x,x.intersection.y]),[[5,0],[5,10]])
assert.deepEqual(intersections.map(x=>x.first.length),[5,25])
const terminalGuide=segment(point(4,6),point(10,6))
ensureOrdinaryPathCertificate(path);ensureOrdinaryPathCertificate(terminalGuide)
const beforeFailedEdge=ordinaryPathCertificateStats()
assert.throws(()=>edge(path,'end',terminalGuide,'start'),/zero/i)
assert.deepEqual(ordinaryPathCertificateStats(),beforeFailedEdge)
assert.equal(path.length,20);assert.equal(terminalGuide.length,6)
const contour=canvasGeometry(lShapeEdge.first,['edited'])
assert.equal(contour?.kind,'polyline')
if(contour?.kind!=='polyline')throw Error('Expected physical polyline contour')
assert.deepEqual(contour.segments.map(s=>[s.start,s.end,s.length]),[
  [{x:0,y:0},{x:10,y:0},10],[{x:10,y:0},{x:10,y:6},6]
])
assert.equal(contour.closed,false)
assert.equal(contour.startTangentAngleDeg,0);assert.equal(contour.endTangentAngleDeg,270)
assert.equal(extendTrim(extract(path,'start',point(10,5)),'end',point(10,7)).length,17)
console.log('PASS typed SDK endpoint operations through actual native custody including open polyline')
