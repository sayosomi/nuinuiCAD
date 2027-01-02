// The #3848 public alias is exactly Record<string,T>. This fixture uses that
// same type before the independently staged Named export is integrated.
import { definePart, point, segment, arc, polyline, extendTrim, type Path } from '@nuinuicad/sdk'
export type Named<T> = Record<string,T>
export const PublishedPathBox = definePart({draw:()=>{
  const a=point(0,0),b=point(10,0)
  const cutting:Named<Path>={}
  cutting.side=segment(a,b)
  const shortened=extendTrim(cutting.side,'end',point(5,0))
  cutting.curve=arc(b,5)
  cutting.outline=polyline([a,b,point(10,10)])
  return {drawing:{cutting,shortened},refs:{cutting,shortened}}
}})
