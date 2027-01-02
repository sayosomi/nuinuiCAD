import { readFileSync } from 'node:fs'
import { inspectPatternIdentity, preparePattern } from '../src/compiler.ts'

export const fixtureHeader = "import {canvas,definePart,point,offset,segment,type Point,type Path} from '@nuinuicad/sdk'\n"
export const modules = {
  'Face.ts': `
export const Face=definePart({draw:({base,expression}:{base:Point,expression:Point})=>{
  const eye=point(8,9)
  const neck=offset(base,2,0)
  return {drawing:{eye,neck},refs:{neck}}
}})
export const view=canvas({draw:()=>Face({base:point(1,0),expression:point(90,0)})})`,
  'BodyFront.ts': `
import {Face as Head} from './Face.ts'
export const Body=definePart({draw:(input:{size:number,show:boolean})=>{
  const face=Head({base:point(input.size,0),expression:point(90,0)})
  const joint=offset(face.neck,3,0)
  const outline=segment(face.neck,joint)
  const allowance=offset(joint,0,5)
  const seam={joint,bad:point(88,0)}
  return {drawing:{face:input.show?face:{},outline,allowance},refs:{seam,alias:seam}}
}})
export const view=canvas({draw:()=>Body({size:1,show:false})})`,
  'Hand.ts': `
import {Body} from './BodyFront.ts'
export const Hand=definePart({draw:({start:a,again,extra}:{start:Point,again:Point,extra:Point})=>{
  const end=offset(a,4,0)
  return {drawing:{line:segment(again,end)}}
}})
export const view=canvas({draw:()=>{
  const size=2-1
  const body=Body({size,show:false})
  return Hand({start:body.seam.joint,again:body.alias.joint,extra:point(91,0)})
}})`,
  'Assembly.ts': `
import {Hand} from './Hand.ts'
import {Body} from './BodyFront.ts'
const Assembly=definePart({draw:()=>{
  const body=Body({size:1,show:true})
  const hand=Hand({start:body.seam.joint,again:body.alias.joint,extra:point(91,0)})
  return {drawing:{body,hand}}
}})
export const view=canvas({draw:()=>Assembly({})})`,
}

export function fixture(file:keyof typeof modules, selective=true, files:Readonly<Record<string,string>>=modules,selectiveObserveSource=false) {
  const snapshot={projectId:'demand',revision:'1',dependencies:[],files:Object.entries(files).map(([path,text])=>({path,text:fixtureHeader+text}))}
  const entry={file,exportName:'view'}
  const options={canvasPreview:true,selective,selectiveObserveSource}
  return preparePattern(snapshot,entry,{...inspectPatternIdentity(snapshot,entry),trusted:true},options)
}

export const stationModules={...modules,
  'Face.ts':modules['Face.ts'].replace('return {drawing:{eye,neck},refs:{neck}}',
      'const otherSeam=segment(eye,neck)\n  return {drawing:{eye,neck,otherSeam},refs:{neck,otherSeam}}'),
  'BodyFront.ts':`
import {Face} from './Face.ts'
import {between,bezier,onLine,pathDistance} from '@nuinuicad/sdk'
export const Body=definePart({draw:({neck,seamPath}:{neck:Point,seamPath:Path})=>{
  const end=offset(neck,8,0)
  const knots=[{point:between(neck,end,{ratio:0.5}),angle:0,incoming:1,outgoing:1}]
  const outline=bezier(neck,end,{startAngle:45,endAngle:-45,startLength:1,endLength:1,intermediates:knots})
  const span=pathDistance(outline,outline.start,outline.end)
  const joint=onLine(outline,(span+outline.length)/4)
  const corner=segment(seamPath.start,outline.end)
  const drawnNotch=segment(joint,offset(joint,0,1))
  const allowance=offset(joint,0,5)
  const seam={joint,bad:point(88,0)}
  return {drawing:{outline,allowance,corner,drawnNotch},refs:{outline,seam,alias:seam}}
}})
export const view=canvas({draw:()=>{
  const face=Face({base:point(1,0),expression:point(90,0)})
  return Body({neck:face.neck,seamPath:face.otherSeam})
}})`,
  'Hand.ts':modules['Hand.ts'].replace("import {Body} from './BodyFront.ts'", "import {Body} from './BodyFront.ts'\nimport {Face} from './Face.ts'")
      .replace('extra}:{start:Point,again:Point,extra:Point}', 'extra,upper}:{start:Point,again:Point,extra:Point,upper:Path}')
      .replace('const body=Body({size,show:false})', 'const face=Face({base:point(size,0),expression:point(90,0)})\n  const body=Body({neck:face.neck,seamPath:face.otherSeam})')
      .replace('extra:point(91,0)', 'extra:point(91,0),upper:body.outline'),
  'Assembly.ts':modules['Assembly.ts'].replace("import {Body} from './BodyFront.ts'", "import {Body} from './BodyFront.ts'\nimport {Face} from './Face.ts'")
      .replace('const body=Body({size:1,show:true})','const face=Face({base:point(1,0),expression:point(90,0)})\n  const body=Body({neck:face.neck,seamPath:face.otherSeam})')
      .replace('extra:point(91,0)','extra:point(91,0),upper:body.outline')
      .replace('drawing:{body,hand}','drawing:{face,body,hand}'),
}

export const allowanceModules={...modules,
  'BodyFront.ts':`
import {offsetLine,extendTrim} from '@nuinuicad/sdk'
export const Body=definePart({draw:()=>{
  const base=segment(point(0,0),point(10,0))
  const unused=extendTrim(base,'end',point(8,0))
  const seam=offsetLine([base],2)
  return {drawing:{unused,seam},refs:{seam,alias:seam}}
}})`,
  'Hand.ts':`
import {Body} from './BodyFront.ts'
import {extract,reverse,onLine,pathDistance,spreadAngle} from '@nuinuicad/sdk'
const Hand=definePart({draw:({path,end}:{path:Path,end:Point})=>{
  const section=reverse(extract(path,'start',end))
  const station=onLine(section,pathDistance(section,section.start,section.end)/2)
  const notch=offset(station,0,spreadAngle(10,10)/60)
  return {drawing:{section,station,notch}}
}})
export const view=canvas({draw:()=>{
  const body=Body({})
  return Hand({path:body.alias,end:body.seam.end})
}})`,
}

// Static distinct Part call sites, no loop or dynamic topology. Each Unit
// performs four native constructions and yields six geometry transport rows.
export const scaleDemandModules=(count:number)=>({'Hand.ts':`const Unit=definePart({draw:({x}:{x:number})=>{const a=point(x,0);const b=offset(a,1,2);const c=offset(a,2,3);const line=segment(b,c);return {drawing:{a,b,c,line}}}})\nconst Drawing=definePart({draw:()=>({drawing:{${Array.from({length:count},(_,i)=>`u${i}:Unit({x:${i*4}})`).join(',')}}})})\nexport const view=canvas({draw:()=>Drawing({})})`})

export const scaleIndependentDemandModules=(count:number)=>({'Hand.ts':`const Unit=definePart({draw:({x}:{x:number})=>{const a=point(x,0);const b=offset(a,1,2);const c=offset(a,2,3);const line=segment(b,c);return {drawing:{a,b,c,line}}}})\nconst Body=definePart({draw:()=>{const joint=point(0,0);const unused={${Array.from({length:count},(_,i)=>`u${i}:Unit({x:${i*4}})`).join(',')}};return {drawing:{joint,unused},refs:{joint}}}})\nconst Hand=definePart({draw:({start}:{start:Point})=>{const end=offset(start,4,0);return {drawing:{line:segment(start,end)}}}})\nexport const view=canvas({draw:()=>{const body=Body({});return Hand({start:body.joint})}})`})


// Shared with the synthetic native Host scenario; source stays split and
// each file owns its own canvas export. Do not prefix or rewrite these files.
export const multifileNames=['Face.ts','BodyFront.ts','Hand.ts','Assembly.ts'] as const
export const multifileSnapshot=(revision='1')=>({
  projectId:'selective-multifile',revision,dependencies:[],
  files:multifileNames.map(path=>({path,text:readFileSync(new URL('../../../test/fixtures/selective-multifile/'+path,import.meta.url),'utf8')}))
})
