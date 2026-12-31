import { describe, expect, it } from 'vitest'
import type { CanvasGeometry } from '@nuinuicad/sdk/development'
import { typeScriptBezierHandleId, typeScriptBezierHandles } from './typeScriptBezierHandles'
const p=(x:number,y:number)=>({x,y})
const curve:CanvasGeometry={kind:'bezier',path:['piece','edge'],segments:[
  {start:p(0,0),control1:p(3,1),control2:p(7,3),end:p(10,0)},
  {start:p(10,0),control1:p(7,3),control2:p(18,2),end:p(20,0)}
]}
describe('actual selected Bezier controls',()=>{
  it('retains distinct incoming/outgoing handles even when coincident',()=>{
    const size={width:100,height:100},viewport={zoom:2,panX:0,panY:0}
    const chosen=typeScriptBezierHandleId(curve.path,'intermediates[0].incoming')
    const handles=typeScriptBezierHandles([curve],new Set([JSON.stringify(curve.path)]),size,viewport,new Set([chosen]),chosen,true)
    expect(handles.map(h=>h.handle)).toEqual(['startLength','intermediates[0].incoming','intermediates[0].outgoing','endLength'])
    expect(handles[1]?.control).toEqual(handles[2]?.control)
    expect(handles[1]?.id).not.toEqual(handles[2]?.id)
    expect(handles[1]).toMatchObject({draggable:true,highlighted:true,anchor:{x:70,y:50}})
    expect(handles[2]).toMatchObject({draggable:false,highlighted:false})
    expect(typeScriptBezierHandles([curve],new Set(),size,viewport,new Set([chosen]))).toEqual([])
    expect(typeScriptBezierHandles([curve],new Set(),size,viewport,new Set([chosen]),undefined,true).map(h=>h.handle)).toEqual(['intermediates[0].incoming'])
  })
})
