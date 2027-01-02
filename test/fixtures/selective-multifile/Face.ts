import {canvas,definePart,point,offset,type Point} from '@nuinuicad/sdk'

export const Face=definePart({draw:({base}:{base:Point})=>{
  const neck=offset(base,2,0)
  const eye=point(8,9)
  const cold=point(97,98)
  return {drawing:{neck,eye},refs:{neck}}
}})
export const view=canvas({draw:()=>Face({base:point(1,0)})})
