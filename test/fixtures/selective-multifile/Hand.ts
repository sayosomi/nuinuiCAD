import {canvas,definePart,offset,segment,type Point} from '@nuinuicad/sdk'
import {Body} from './BodyFront.ts'

export const Hand=definePart({draw:({start}:{start:Point})=>{
  const tip=offset(start,4,0)
  return {drawing:{tip,line:segment(start,tip)},refs:{tip}}
}})
export const view=canvas({draw:()=>{
  const body=Body({size:1})
  return Hand({start:body.seam.joint})
}})
