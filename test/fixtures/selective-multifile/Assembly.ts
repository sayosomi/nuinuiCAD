import {canvas,definePart,point,segment} from '@nuinuicad/sdk'
import {Face} from './Face.ts'
import {Body} from './BodyFront.ts'
import {Hand} from './Hand.ts'

const Assembly=definePart({draw:()=>{
  const face=Face({base:point(1,0)})
  const left=Body({size:1})
  const right=Body({size:1})
  const hand=Hand({start:left.seam.joint})
  const connector=segment(right.seam.joint,hand.tip)
  return {drawing:{face,left,right,hand,connector}}
}})
export const view=canvas({draw:()=>Assembly({})})
