import { definePart, point, segment, arc, polyline, extendTrim, type Path, type Named } from '@nuinuicad/sdk'
export const PublishedPathBox = definePart({draw:()=>{
  const a=point(0,0),b=point(10,0)
  const cutting:Named<Path>={}
  cutting.side=segment(a,b)
  const shortened=extendTrim(cutting.side,'end',point(5,0))
  cutting.curve=arc(b,5)
  cutting.outline=polyline([a,b,point(10,10)])
  return {drawing:{cutting,shortened},refs:{cutting,shortened}}
}})
