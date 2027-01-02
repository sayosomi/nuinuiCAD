import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {canvas,definePart,group,point,segment,transform,mirrorMove,defaultLayer,type Path,type Point,type Named,type Part} from '@nuinuicad/sdk'
import {initializeGeometryWasm,beginSourceEvaluation,endSourceEvaluation,runCanvas,runReusableEvaluation,serializeSourceResult,canvasGeometry,traceSourceCall,traceSourceBinding,sourceBindingLeaves,type SourceRecordShape} from '@nuinuicad/sdk/development'
const file=process.env.NUI_GEOMETRY_WASM
if(!file)throw Error('Expected locked geometry WASM')
initializeGeometryWasm(new WebAssembly.Module(readFileSync(file)))
const Body=definePart({draw:({base}:{base:Point})=>{
  const helper=point(99,99),joint=point(base.x+10,base.y),top=segment(base,joint)
  const drawing={outline:{top,side:segment(joint,point(joint.x,joint.y+8))}}
  const selection=group([drawing,{helper}])
  const seam={edge:top,length:top.length}
  return {drawing:{...drawing,selection},refs:{joint:top.end,top,seam,alias:seam,guide:point(57,42)}}
}})
const root=Body({base:point(0,0)})
assert.deepEqual(Object.keys(root).sort(),['alias','guide','joint','seam','top'])
assert.equal((root as unknown as Record<string,unknown>).outline,undefined)
assert.equal((root as unknown as Record<string,unknown>).drawing,undefined)
assert.equal((root as unknown as Record<string,unknown>).helper,undefined)
assert.equal(root.top.end,root.joint)
const edge:Path=root.seam.edge
const length:number=root.seam.length
assert.equal(edge,root.top)
assert.equal(length,10)
assert.equal(root.seam,root.alias)
assert.ok(Object.isFrozen(root.seam))
const empty=definePart({draw:()=>({drawing:{hidden:point(7,2)}})})({})
assert.deepEqual(Object.keys(empty),[])
assert.equal(Reflect.get(empty,'hidden'),undefined)
assert.equal(JSON.stringify(empty),'{}')
assert.throws(()=>runCanvas(canvas({draw:()=>({...root})})),/constructed Part/)
assert.equal(runReusableEvaluation(()=>Body({base:point(0,0)})).fallback,true)
function checkTypes(){
  // @ts-expect-error private helper
  void root.helper
  // @ts-expect-error nested records are immutable
  root.seam.length=0
  // @ts-expect-error an array is not a named drawing
  definePart({draw:()=>({drawing:[edge]})})
  // @ts-expect-error a Group cannot expose its private members
  definePart({draw:()=>({drawing:{},refs:{bad:group([])}})})
  // @ts-expect-error private drawing
  void root.drawing
  // @ts-expect-error private member
  void root.outline
  // @ts-expect-error no implicit public names
  void empty.hidden
  // @ts-expect-error explicit drawing is required
  definePart({draw:()=>({refs:{edge}})})
  // @ts-expect-error only supported reference leaves
  definePart({draw:()=>({drawing:{},refs:{bad:'text'}})})
}
void checkTypes
const cycle:Record<string,unknown>={}
cycle.self=cycle
for(const output of [{drawing:{},refs:cycle},{drawing:{},refs:{get invalid(){throw Error('unexpected getter')}}},
  {}, {drawing:[]}, {drawing:root}, {drawing:{},refs:null},
  {drawing:{},refs:{bad:group([])}},{drawing:{},refs:{bad:'text'}},{drawing:{},refs:root}]){
  assert.throws(()=>definePart({draw:()=>output as never})({}),TypeError)
}
const moved=transform(root,{from:point(0,0),to:point(3,5)})
assert.equal(moved.joint,moved.top.end)
assert.equal(moved.seam.edge,moved.top)
assert.equal(moved.alias,moved.seam)
assert.equal(moved.joint.x,13)
assert.notEqual(moved.guide,root.guide)
assert.deepEqual([moved.guide.x,moved.guide.y],[60,47])
assert.deepEqual([root.guide.x,root.guide.y],[57,42])
const mirrored=mirrorMove(root,point(0,0),point(0,1))
assert.deepEqual([mirrored.guide.x,mirrored.guide.y],[-57,42])
assert.equal(mirrored.joint,mirrored.top.end)
const PublicOnly=definePart({draw:()=>{const anchor=point(1,3);return {drawing:{},refs:{nested:{anchor}}}}})
const originalPublic=PublicOnly({})
const movedPublic=transform({piece:originalPublic,alias:originalPublic.nested},{from:point(0,0),to:point(4,0)})
assert.equal(movedPublic.piece.nested,movedPublic.alias)
assert.equal(movedPublic.alias.anchor.x,5)
assert.equal(transform(root.top,{from:point(0,0),to:point(3,5)}).start.x,3)
let getterReads=0
const getter={get edge(){getterReads++;return point(0,0)}}
for(const produce of [()=>({drawing:getter}),()=>({drawing:{nested:getter}}),()=>({get drawing(){getterReads++;return {}}}),()=>({drawing:{},get refs(){getterReads++;return {}}})])
  assert.throws(()=>definePart({draw:produce})({}),TypeError)
assert.equal(getterReads,0)
const original={edge:root.top}
const snapshot=definePart({draw:()=>({drawing:{outline:original},refs:{edge:root.top}})})({})
original.edge=moved.top
const Legacy=definePart(()=>({drawing:point(2,3),refs:point(4,5)}))
const legacy=Legacy({});assert.deepEqual(legacy.drawing.x,2);assert.deepEqual(legacy.refs.y,5)
beginSourceEvaluation()
try{
 const paths:string[]=[]
 serializeSourceResult(runCanvas(canvas({draw:()=>root})),JSON.stringify,(value,path)=>{
  if(path.join('.')==='outline.top')assert.equal(value,root.top)
  const g=canvasGeometry(value,path);if(g)paths.push(path.join('.'));return g?.kind
 },undefined,undefined,true)
 assert.deepEqual(paths.filter(p=>!p.endsWith('.start')&&!p.endsWith('.end')),['outline.top','outline.side'])
 const projected=serializeSourceResult(runCanvas(canvas({draw:()=>empty})),JSON.stringify,undefined,undefined,undefined,true)
 assert.deepEqual(JSON.parse(projected.json!),{hidden:{x:7,y:2}})
 assert.equal(serializeSourceResult(empty,JSON.stringify).json,JSON.stringify(empty))
 assert.equal(serializeSourceResult(root,JSON.stringify).json,JSON.stringify(root))
 let observed:unknown
 serializeSourceResult(runCanvas(canvas({draw:()=>snapshot})),JSON.stringify,(value,path)=>{if(path.join('.')==='outline.edge')observed=value},undefined,undefined,true)
 assert.equal(observed,root.top)
}finally{endSourceEvaluation()}
// A standalone consumer still uses ordinary objects and standard eager TS.
// Named<T> is no runtime factory, and only the explicit drawing is serialized.
const NamedPiece=definePart({draw:()=>{
  const dimensions:Named<number>={}
  const cutting:Named<Path>={}
  const mixed:Named<Point|Path>={}
  dimensions.width=10
  mixed.base=point(0,0)
  cutting.side=segment(mixed.base,point(dimensions.width,5))
  mixed.side=cutting.side
  return {drawing:{cutting},refs:{cutting,mixed,dimensions}}
}})
const named=NamedPiece({})
assert.ok(named.cutting.side&&named.mixed.side===named.cutting.side)
assert.equal(named.dimensions.width,10)
assert.equal(named.cutting.side.length,Math.hypot(10,5))
beginSourceEvaluation()
try{
 const result=serializeSourceResult(runCanvas(canvas({draw:()=>named})),JSON.stringify,undefined,undefined,undefined,true)
 assert.deepEqual(Object.keys(JSON.parse(result.json!)),['cutting'])
 assert.deepEqual(Object.keys(JSON.parse(result.json!).cutting),['side'])
 assert.equal(JSON.parse(result.json!).cutting.side.end.x,10)
}finally{endSourceEvaluation()}
// Only the actual explicit drawing is strict. Eager Part construction and
// public data reads stay ordinary until a Canvas selects the drawing.
function projected(draw:()=>Part<object>){
  beginSourceEvaluation()
  try{
    const result=serializeSourceResult(runCanvas(canvas({draw})),JSON.stringify,undefined,undefined,undefined,true)
    return JSON.parse(result.json!)
  }finally{endSourceEvaluation()}
}
const mixedDrawing=definePart({draw:()=>{
  const box:Named<Path|number>={}
  box.line=segment(point(0,0),point(10,0));box.width=12
  return {drawing:{nested:{box}},refs:{width:12}}
}})
const mixedPart=mixedDrawing({})
assert.equal(mixedPart.width,12)
function nonDrawable(path:readonly string[]){return (error:unknown)=>error instanceof Error&&error.message==='Non-drawable selected member: '+JSON.stringify(path)}
assert.throws(()=>projected(()=>mixedPart),nonDrawable(['nested','box','width']))
const translatedMixed=transform(mixedPart,{from:point(0,0),to:point(2,3)})
const mirroredMixed=mirrorMove(mixedPart,point(0,0),point(0,1))
for(const changed of [translatedMixed,mirroredMixed]){
  assert.equal(changed.width,12)
  assert.throws(()=>projected(()=>changed),nonDrawable(['nested','box','width']))
}
for(const scalar of [12,'text',false,null,undefined]){
  const Literal=definePart({draw:()=>({drawing:{nested:{data:[point(0,0),scalar]}}})})
  assert.throws(()=>projected(()=>Literal({})),nonDrawable(['nested','data','1']))
}
const Unselected=definePart({draw:()=>{
  const child=mixedDrawing({})
  return {drawing:{selected:point(child.width,0)}}
}})
assert.deepEqual(projected(()=>Unselected({})),{selected:{x:12,y:0}})
const LegacyScalar=definePart(()=>({measure:12,line:segment(point(0,0),point(1,0))}))
const legacyScalar=projected(()=>LegacyScalar({}))
assert.equal(legacyScalar.measure,12)
const LegacyInsideExplicit=definePart({draw:()=>({drawing:{legacy:LegacyScalar({})}})})
assert.deepEqual(projected(()=>LegacyInsideExplicit({})),{legacy:legacyScalar})
const Metadata=definePart({draw:()=>({drawing:{shape:point(1,2),layers:{published:defaultLayer}},refs:{selectedLayer:defaultLayer}})})
const metadata=Metadata({})
assert.equal(metadata.selectedLayer,defaultLayer)
assert.deepEqual(projected(()=>metadata).layers,{published:{}})
const Fake=definePart({draw:()=>({drawing:{shape:point(1,2),fake:{name:'default'}}})})
assert.throws(()=>projected(()=>Fake({})),nonDrawable(['fake','name']))
console.log('PASS native explicit Part reference projection')

// A checked final Named record captures geometry identity and exact own
// nongeometry data descriptors. Numeric fields cannot emit geometry and
// an altered branch cannot keep the original member's binding authority.
const namedShape:SourceRecordShape=[
  {key:'edge',kind:'path'},
  {key:'data',kind:'record',members:[{key:'width',kind:'number'}]},
  {key:'empty',kind:'record',members:[]}
]
for(const change of ['none','signed-zero','accessor','extra'] as const){
  beginSourceEvaluation(true)
  try{
    const shape=traceSourceCall('edge',segment,[point(0,0),point(10,0)] as never[]) as Path
    const namedRecord={edge:shape,data:{width:-0},empty:{}}
    assert.equal(traceSourceBinding('named',false,namedRecord,undefined,namedShape),namedRecord)
    if(change==='signed-zero')namedRecord.data.width=0
    if(change==='accessor')Object.defineProperty(namedRecord.data,'width',{enumerable:true,get(){throw Error('must not read getter')}})
    if(change==='extra')Object.defineProperty(namedRecord.empty,'surprise',{value:2,enumerable:true})
    const result=serializeSourceResult({edge:shape},JSON.stringify,undefined,sourceBindingLeaves)
    const output=result.outputs.find(row=>row.path.join('.')==='edge')!
    assert.ok(output)
    assert.deepEqual(output.bindings?.filter(row=>row.binding==='named').map(row=>row.members)??[],change==='none'?[['edge']]:[])
    assert.ok(result.outputs.every(row=>!row.path.includes('data')))
  }finally{endSourceEvaluation()}
}
