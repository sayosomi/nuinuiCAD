import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {canvas,definePart,group,point,segment,type Point} from '@nuinuicad/sdk'
import {initializeGeometryWasm,beginSourceEvaluation,endSourceEvaluation,runCanvas,serializeSourceResult,canvasGeometry} from '@nuinuicad/sdk/development'
const file=process.env.NUI_GEOMETRY_WASM
if(!file)throw Error('Expected locked geometry WASM')
initializeGeometryWasm(new WebAssembly.Module(readFileSync(file)))
const Body=definePart({draw:({base}:{base:Point})=>{
  const helper=point(99,99),joint=point(base.x+10,base.y),top=segment(base,joint)
  const drawing={outline:{top,side:segment(joint,point(joint.x,joint.y+8))}}
  const selection=group([drawing,{helper}])
  return {drawing:{...drawing,selection},refs:{joint,top}}
}})
const root=Body({base:point(0,0)})
assert.deepEqual(Object.keys(root).sort(),['joint','top'])
assert.equal((root as unknown as Record<string,unknown>).outline,undefined)
assert.equal((root as unknown as Record<string,unknown>).drawing,undefined)
assert.equal((root as unknown as Record<string,unknown>).helper,undefined)
assert.equal(root.top.end,root.joint)
const Legacy=definePart(()=>({drawing:point(2,3),refs:point(4,5)}))
const legacy=Legacy({});assert.deepEqual(legacy.drawing.x,2);assert.deepEqual(legacy.refs.y,5)
beginSourceEvaluation()
try{
 const paths:string[]=[]
 serializeSourceResult(runCanvas(canvas({draw:()=>root})),JSON.stringify,(value,path)=>{
  const g=canvasGeometry(value,path);if(g)paths.push(path.join('.'));return g?.kind
 })
 assert.deepEqual(paths.filter(p=>!p.endsWith('.start')&&!p.endsWith('.end')),['outline.top','outline.side'])
}finally{endSourceEvaluation()}
console.log('PASS native explicit Part reference projection')
