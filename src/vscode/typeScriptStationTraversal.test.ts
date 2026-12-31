import {describe,expect,it} from 'vitest'
import type {StationGeometry} from '@nuinuicad/sdk/development'
import {typeScriptStationTraversal} from './typeScriptStationTraversal'
import {RelativePathStationGesture} from '../model/relativePathStationGesture'

const at=(x:number,y:number)=>({x,y})
describe('certified consumed-path adapter',()=>{
  it('retains reversed orientation and full oblique magnitude on a hidden segment',()=>{
    const geometry:StationGeometry={kind:'segment',path:[],start:at(0,0),end:at(10,0)}
    const traversal=typeScriptStationTraversal(geometry,'end',10)!
    const drag=new RelativePathStationGesture()
    expect(drag.admit(traversal,.2,10)).toBe(true)
    expect(drag.record({x:-3,y:4})).toBe(true)
    expect(drag.value).toBe(.7)
  })
  it('uses the exact directed arc tangent rather than nearest point',()=>{
    const geometry:StationGeometry={kind:'arc',path:[],center:at(0,0),start:at(10,0),end:at(0,10),radius:10,
      startAngleDeg:0,endAngleDeg:90,sweepAngleDeg:90,startTangentAngleDeg:90,endTangentAngleDeg:180,length:5*Math.PI,presentationStartAngleDeg:0}
    const traversal=typeScriptStationTraversal(geometry,'start',geometry.length)!
    const drag=new RelativePathStationGesture()
    expect(drag.admit(traversal,0)).toBe(true)
    expect(drag.record({x:3,y:4})).toBe(true)
    expect(drag.value).toBe(5)
    const reverse=typeScriptStationTraversal(geometry,'end',geometry.length)!
    expect(reverse.directionsAt(0)?.outgoing?.x).toBeCloseTo(1)
  })
  it('rejects disconnected traversals without joining or snapping them',()=>{
    const geometry:StationGeometry={kind:'joinedPath',path:[],start:at(0,0),end:at(30,0),closed:false,length:20,reverseSum:false,
      startTangentAngleDeg:0,endTangentAngleDeg:0,segments:[{kind:'line',start:at(0,0),end:at(10,0),length:10},
        {kind:'line',start:at(20,0),end:at(30,0),length:10}]}
    expect(typeScriptStationTraversal(geometry,'start',20)).toBeNull()
  })
})
