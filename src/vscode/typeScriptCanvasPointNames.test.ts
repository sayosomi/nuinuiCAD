import { expect,it } from 'vitest'
import type { CanvasGeometry } from '@nuinuicad/sdk/development'
import { structuralPathPointIds } from './typeScriptCanvasPointNames'

const start={x:3,y:4},end={x:8,y:4},center={x:5,y:1}
const cubic={start,end,control1:{x:4,y:6},control2:{x:7,y:6}}
const line={kind:'line' as const,start,end,length:5}
const common={start,end,closed:false,length:5,reverseSum:false,startTangentAngleDeg:0,endTangentAngleDeg:180}
const pathRows:CanvasGeometry[]=[
  {kind:'segment',path:['right','edge'],start,end},
  {kind:'bezier',path:['curves','curve'],segments:[cubic]},
  {kind:'arc',path:['circles','arc'],...common,center,radius:4,startAngleDeg:0,endAngleDeg:90,sweepAngleDeg:90,presentationStartAngleDeg:0,startTangentAngleDeg:90,endTangentAngleDeg:180},
  {kind:'polyline',path:['paths','polyline'],...common,segments:[line]},
  {kind:'joinedPath',path:['paths','join'],...common,segments:[line]},
  {kind:'offsetLine',path:['paths','offset'],...common,segments:[line]}
]
const point=(path:readonly string[],position=start):CanvasGeometry=>({kind:'point',path,point:position})
it('only admits direct structural child projections of each actual Path kind as nonpersistent point names',()=>{
  const projected:CanvasGeometry[]=[
    ...pathRows.flatMap(row=>[point([...row.path,'start']),point([...row.path,'end'],end)]),
    point(['circles','arc','center'],center)
  ]
  const named=[
    point(['right','Anchor']),point(['right','end'],end),point(['independent','start']),
    point(['record','center'],center),point(['aliasOfEdgeEnd'],end),point(['array','0','end'],end),
    point(['right','edge','nested','start']),point(['outside.center'],center),
    point(['right','edge','center'],center),point(['malformed','start'],{x:999,y:999})
  ]
  const malformed:CanvasGeometry={kind:'segment',path:['malformed'],start,end}
  // Order is not evidence; a later declared parent must still own its child.
  const geometry=[...named,...projected,...pathRows,malformed]
  const before=JSON.stringify(geometry)
  expect(structuralPathPointIds(geometry)).toEqual(new Set(projected.map(p=>JSON.stringify(p.path))))
  expect(JSON.stringify(geometry)).toBe(before)
  // A retained/projected frame with a new point position is reclassified from
  // its own actual parent, without needing navigation or Source authority.
  const moved=geometry.map(p=>p.path.join('.')==='right.edge'&&p.kind==='segment'
    ?{...p,start:{x:22,y:5}}:p.path.join('.')==='right.edge.start'&&p.kind==='point'?{...p,point:{x:22,y:5}}:p)
  expect(structuralPathPointIds(moved)).toEqual(structuralPathPointIds(geometry))
})
