import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {canvas,definePart,group,point,segment,transform,type Path,type Point} from '@nuinuicad/sdk'
import {initializeGeometryWasm,beginSourceEvaluation,endSourceEvaluation,runCanvas,runReusableEvaluation,serializeSourceResult,canvasGeometry} from '@nuinuicad/sdk/development'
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
assert.equal(moved.guide,root.guide)
const Legacy=definePart(()=>({drawing:point(2,3),refs:point(4,5)}))
const legacy=Legacy({});assert.deepEqual(legacy.drawing.x,2);assert.deepEqual(legacy.refs.y,5)
beginSourceEvaluation()
try{
 const paths:string[]=[]
 serializeSourceResult(runCanvas(canvas({draw:()=>root})),JSON.stringify,(value,path)=>{
  if(path.join('.')==='outline.top')assert.equal(value,root.top)
  const g=canvasGeometry(value,path);if(g)paths.push(path.join('.'));return g?.kind
 })
 assert.deepEqual(paths.filter(p=>!p.endsWith('.start')&&!p.endsWith('.end')),['outline.top','outline.side'])
 const projected=serializeSourceResult(runCanvas(canvas({draw:()=>empty})),JSON.stringify)
 assert.deepEqual(JSON.parse(projected.json!),{hidden:{x:7,y:2}})
}finally{endSourceEvaluation()}
console.log('PASS native explicit Part reference projection')
