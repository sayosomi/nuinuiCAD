import { beginSourceEvaluation,endSourceEvaluation,traceSourceCall,traceSourceBinding,serializeSourceResult,sourceBindingLeaves } from '../src/development.ts'
import { setImmediate as nextJob } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { point,segment,polyline,bezier,arc,join,offsetLine,reverse,split,extract,onLine,corner,edge,extendTrim,intersection } from '../src/index.ts'
import { initializeGeometryWasm,inspectArcEvidence,ordinaryPathCertificateStats,nativePathReferenceStats,sweepNativePathReferences,disposeNativePathReferences,canvasGeometry } from '../src/development.ts'
import { ordinaryPathCertificate,nativePathReference,requireNativePathStore } from '../src/binding.ts'

const artifact=process.env.NUI_GEOMETRY_WASM
if(!artifact)throw Error('Expected actual WASM')
initializeGeometryWasm(new WebAssembly.Module(readFileSync(artifact)))
requireNativePathStore()
const stats=()=>[ordinaryPathCertificateStats(),nativePathReferenceStats()]
const near=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-9,`${a} vs ${b}`)
async function collect(expected:number[]){
  if(!globalThis.gc)throw Error('Expected explicit GC')
  const counts=()=>stats().map(value=>(value as {entries:number}).entries)
  for(let i=0;i<30&&counts().some((n,i)=>n!==expected[i]);i++){
    await nextJob();globalThis.gc();await nextJob();sweepNativePathReferences()
  }
  assert.deepEqual(counts(),expected)
}
async function lifetime(){
  const line=segment(point(0,0),point(0,80))
  const result=corner(polyline([point(-100,0),point(0,0)]),'end',line,'start',10)
  await collect([3,1])
  near(onLine(result.first,{ratio:.5}).x,-55)
  near(onLine(result.arc,{ratio:.5}).x,-10+Math.sqrt(50))
  near(onLine(result.second,{ratio:.5}).y,45)
  const descendant=reverse(result.first)
  return {line,descendant}
}
async function survivingOwners(){
  const {line,descendant}=await lifetime()
  await collect([1,1])
  near(onLine(line,{ratio:.5}).y,40)
  near(onLine(descendant,{ratio:.5}).x,-55)
}
await survivingOwners()
await collect([0,0])
const p=point(-100,0),q=point(0,0),r=point(0,80),m=point(-40,0)
const a=segment(p,q),b=segment(q,r)
const before=stats()
const poly=polyline([p,m,q]),vertical=polyline([q,point(0,40),r])
const derived=[reverse(reverse(poly)),split(poly,point(-60,0)).far,extract(poly,point(-60,0),'end')]
assert.deepEqual(stats(),before)
const options={endpoint1:'end',endpoint2:'start',radius:10} as const
const right=corner(a,b,options)
assert.deepEqual(right,corner({line1:a,line2:b,...options}))
assert.deepEqual(right,corner(a,'end',b,'start',10,0))
assert.ok(Object.isFrozen(right)&&Object.values(right).every(Object.isFrozen))
assert.deepEqual(right.first.end,right.arc.start)
assert.deepEqual(right.second.start,right.arc.end)
near(right.first.length,90);near(right.second.length,70);near(right.arc.length,5*Math.PI)
near(right.arc.center.x,-10);near(right.arc.center.y,10)
near(right.arc.sweepAngleDeg,90)
assert.equal(right.arc.direction,'counterclockwise')
near(corner(b,'start',a,'end',10).arc.sweepAngleDeg,-90)
const raw=inspectArcEvidence(right.arc)
assert.deepEqual([raw.startAngleDeg,raw.endAngleDeg,raw.startTangentAngleDeg,raw.endTangentAngleDeg],[270,0,0,270])
assert.deepEqual([right.arc.startAngleDeg,right.arc.endAngleDeg,right.arc.startRadiusAngleDeg],[0,270,270])
near(right.arc.endRadiusAngleDeg!,0)
assert.deepEqual([right.first.startAngleDeg,right.first.endAngleDeg,right.second.startAngleDeg,right.second.endAngleDeg],[0,180,90,270])
const presentation=canvasGeometry(right.arc,[])
assert.ok(presentation?.kind==='arc')
assert.equal(presentation.presentationStartAngleDeg,270)
near(onLine(right.arc,{ratio:.5}).x,-10+Math.sqrt(50))
// Observe the actual native packet independently of the SDK owner decoder.
function observed<T>(run:()=>T){
  const parse=JSON.parse
  let first:Record<string,unknown>|undefined
  JSON.parse=(text,reviver)=>{
    const response=parse(text,reviver)
    if(response?.geometry?.outputs)first=response.geometry.outputs[0].path
    return response
  }
  try{
    const result=run()
    assert.ok(first)
    return {result,first}
  }finally{JSON.parse=parse}
}
const oblique=segment(point(0,0),point(100,1))
const {result:slant,first:line}=observed(()=>corner(oblique,'end',segment(point(100,1),point(100,100)),'start',10))
assert.notEqual(line.startAngleDeg,line.startTangentAngleDeg)
assert.equal(slant.first.startAngleDeg,line.startTangentAngleDeg)
assert.equal(slant.first.endAngleDeg,line.endTangentAngleDeg)
assert.equal(slant.first.startAngleDeg,oblique.startAngleDeg)
near(reverse(slant.first).length,slant.first.length)
const off=offsetLine([a],2),guide=segment(point(0,-2),r),offJoin=join([off])
const curve=bezier(p,q,{startAngle:0,startLength:30,endAngle:180,endLength:30})
const circular=arc(point(0,100),100,180,270,'counterclockwise')
for(const source of [poly,...derived,curve,circular,join([a]),off,offJoin]){
  const {result,first}=observed(()=>corner(source,'end',source===off||source===offJoin?guide:b,'start',1))
  const view=canvasGeometry(result.first,[])
  assert.ok(view?.kind==='offsetLine')
  assert.deepEqual(view.segments,first.segments)
  assert.equal(view.length,first.length)
  assert.equal(view.startTangentAngleDeg,first.startTangentAngleDeg)
  assert.equal(view.endTangentAngleDeg,first.endTangentAngleDeg)
  assert.deepEqual(view.measurement,{contributions:view.segments.map(s=>s.length),reverseSum:false})
  assert.equal(result.first.kind,'offsetLine')
  assert.equal(result.first.closed,false)
  assert.deepEqual(result.first.warnings,[])
  assert.deepEqual(result.first.end,result.arc.start)
  assert.ok(nativePathReference(result.first)&&ordinaryPathCertificate(result.second)&&ordinaryPathCertificate(result.arc))
  near(reverse(result.first).length,result.first.length)
}
for(const source of [reverse(reverse(poly)),split(poly,point(-60,0)).far,extract(poly,point(-60,0),'end')]){
  assert.equal(corner(source,b,options).first.kind,'offsetLine')
}
const swapped=corner(b,'start',poly,'end',10)
assert.equal(swapped.first.kind,'segment')
assert.equal(swapped.second.kind,'offsetLine')
assert.ok(nativePathReference(swapped.second))
const both=corner(poly,vertical,options)
near(both.first.length,90);near(both.second.length,70)
near(split(both.first,m).near.length,60)
near(extract(both.first,m,'end').length,30)
near(join([both.first,both.arc,both.second]).length,160+5*Math.PI)
near(offsetLine([both.first],1).length,90)
near(extendTrim(both.first,'end',point(-20,0)).length,80)
near(corner(both.first,b,options).first.length,90)
near(intersection(both.first,segment(point(-25,-1),point(-25,1))).x,-25)
const u=polyline([q,point(100,0),point(100,40),point(0,40)])
const cross=segment(point(50,-10),point(50,50))
assert.throws(()=>corner(u,'end',cross,'start',1))
const indexed=corner(u,'end',cross,'start',1,1)
near(indexed.arc.center.x,49);near(indexed.arc.center.y,39)
// A coherent but substituted raw path must not become its own authority.
const substitute=JSON.parse
let replaced=false
JSON.parse=(text,reviver)=>{
  const response=substitute(text,reviver)
  const path=response?.geometry?.path
  if(path?.kind==='polyline'){
    path.start.x=-101
    path.segments[0].start.x=-101
    path.segments[0].length++
    path.length++
    replaced=true
  }
  return response
}
const forged=(()=>{try{return polyline([p,m,q])}finally{JSON.parse=substitute}})()
assert.ok(replaced)
const stable=stats()
assert.throws(()=>corner(forged,b,options))
assert.equal(ordinaryPathCertificate(forged),undefined)
assert.deepEqual(stats(),stable)
for(const invalid of [-1,0,Infinity,NaN])assert.throws(()=>corner(a,'end',b,'start',invalid),/radius/)
for(const invalid of [-1,.5,Infinity,NaN,Number.MAX_SAFE_INTEGER+1,null])assert.throws(()=>corner(a,'end',b,'start',1,invalid as number),/index/i)
assert.throws(()=>corner(a,a,options),/distinct/)
assert.throws(()=>corner({...a},b,options),/Path/)
assert.throws(()=>corner(a,b,{...options,extra:true} as typeof options))
assert.throws(()=>corner(a,'end',b,'start',80))
assert.throws(()=>corner(a,'end',b,'start',1,3))
assert.throws(()=>edge(poly as unknown as typeof a,'end',b,'start'),/Polyline/)
assert.throws(()=>extendTrim(poly as unknown as typeof a,'end',m),/Polyline/)
assert.deepEqual(stats(),stable)

// Corrupt the ordinary JS parse while the independent native read still owns
// the original packet. Even a substituted live token must survive cleanup.
type Packet={outputs?:{reference?:unknown;certificate?:unknown;warnings?:string[];measurement?:{contributions:number[]}}[];direction?:string;start?:number[]}
function corrupt(change:(packet:Packet)=>boolean,run:()=>unknown=()=>corner(poly,b,options)){
  const parse=JSON.parse
  let changed=false
  JSON.parse=(text,reviver)=>{
    const response=parse(text,reviver)
    if(!changed&&response?.ok)changed=change(response.geometry)
    return response
  }
  try{assert.throws(run,/Invalid native ordinary response/)}finally{JSON.parse=parse}
  assert.ok(changed)
  assert.deepEqual(stats(),stable)
}
corrupt(g=>{if(!g.outputs)return false;g.outputs.reverse();return true})
corrupt(g=>{if(!g.outputs)return false;g.outputs[0]!.reference=nativePathReference(both.first);return true})
corrupt(g=>{if(!g.outputs)return false;delete g.outputs[2]!.certificate;return true})
corrupt(g=>{if(!g.outputs)return false;g.outputs[0]!.warnings!.push('extra');return true})
corrupt(g=>{if(!g.outputs)return false;g.outputs[0]!.measurement!.contributions[0]=0;return true})
corrupt(g=>{if(Object.keys(g).length)return false;Object.assign(g,{invalid:true});return true})
for(const index of [1,2]){
  let count=0
  corrupt(g=>{if(!g.start||++count!==index)return false;g.start[0]=1;return true},()=>corner(a,b,options))
}
corrupt(g=>{if(!g.direction)return false;g.direction='clockwise';return true})
near(onLine(both.first,{ratio:.5}).x,-55)
beginSourceEvaluation(true)
try{
  const read:string[]=[]
  const operands={
    get line1(){read.push('line1');return poly},
    get line2(){read.push('line2');return b},
    get radius(){read.push('radius');return 10},
    endpoint1:'end',endpoint2:'start'
  }
  const triple=traceSourceBinding('rounded',false,traceSourceCall('corner',corner,[operands] as never[]) as ReturnType<typeof corner>)
  const center=traceSourceBinding('center',false,triple.arc.center,'point')
  const evidence=serializeSourceResult({triple,center,copy:{...center}},JSON.stringify,undefined,sourceBindingLeaves)
  assert.deepEqual(read,['line1','line2','radius'])
  assert.equal(evidence.inspections!.length,9)
  assert.equal(evidence.endpointInvocations!.length,1)
  assert.equal(new Set(evidence.outputs.map(o=>o.splitId)).size,10)
  assert.deepEqual(evidence.uses.map(u=>u.pathKinds),[{input:'polyline',result:'offsetLine'},{input:'segment',result:'segment'}])
  assert.ok(!evidence.outputs.some(o=>o.path[0]==='copy'))
  const alias=evidence.outputs.find(o=>o.path[0]==='center')!
  assert.equal(alias.splitId,evidence.bindingInspections![0]!.geometry!.splitId)
  assert.deepEqual(alias.bindings!.map(b=>b.members),[['arc','center'],[]])
  // Ordinary Source must still allocate only the two triples, even when
  // the native split creates distinct centers at identical coordinates.
  const cut=onLine(triple.arc,{ratio:.5})
  const divide=()=>traceSourceCall('divide',split,[triple.arc,cut] as never[]) as {near:typeof triple.arc;far:typeof triple.arc}
  const one=divide(),two=divide()
  assert.notEqual(one.near.center,one.far.center)
  assert.notEqual(one.near.center,triple.arc.center)
  assert.deepEqual(one.near.center,one.far.center)
  const ordinary=serializeSourceResult({one,two},JSON.stringify)
  assert.deepEqual(ordinary.outputs.map(o=>o.splitId),[10,11,12,13,14,15,16,17,18,19,20,21])
  assert.ok(!ordinary.outputs.some(o=>o.path.at(-1)==='center'))
}finally{endSourceEvaluation()}
disposeNativePathReferences()
assert.deepEqual(stats(),before)
console.log('PASS SDK corner mixed custody and immutable results')
