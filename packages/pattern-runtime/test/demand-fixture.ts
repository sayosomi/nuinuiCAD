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

export function fixture(file:keyof typeof modules, selective=true, files=modules) {
  const snapshot={projectId:'demand',revision:'1',dependencies:[],files:Object.entries(files).map(([path,text])=>({path,text:fixtureHeader+text}))}
  const entry={file,exportName:'view'}
  const options={canvasPreview:true,selective}
  return preparePattern(snapshot,entry,{...inspectPatternIdentity(snapshot,entry),trusted:true},options)
}
