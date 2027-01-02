import {canvas,definePart,point,offset,segment} from '@nuinuicad/sdk'
import {Face} from './Face.ts'

export const Body=definePart({draw:({size}:{size:number})=>{
  const face=Face({base:point(size,0)})
  const joint=offset(face.neck,3,0)
  const outline=segment(face.neck,joint)
  const allowance=offset(joint,0,5)
  return {drawing:{joint,outline,allowance},refs:{seam:{joint}}}
}})
export const view=canvas({draw:()=>Body({size:1})})
