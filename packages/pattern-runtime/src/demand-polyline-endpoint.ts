import type {DemandReceipt,InspectionValue} from '@nuinuicad/sdk/development'

type Point=Readonly<{x:number;y:number}>
// Membership bounds match the canonical endpoint_move/primitives.rs native
// station contract. This verifies the witness; it never constructs geometry.
const stationEpsilon=1e-9,targetTolerance=.001,projectionTolerance=1e-7
type Contour=NonNullable<DemandReceipt['work'][number]['endpointPolylineContours']>[number]
const equal=(a:Point,b:Point)=>Object.is(a.x,b.x)&&Object.is(a.y,b.y)
const sameCoordinate=(a:Point,b:Point)=>a.x===b.x&&a.y===b.y
const distance=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y)
const plain=(o:unknown,keys:string[]):boolean=>!!o&&typeof o==='object'&&(Object.getPrototypeOf(o)===Object.prototype||Object.getPrototypeOf(o)===null)&&Reflect.ownKeys(o).length===keys.length&&keys.every(key=>{const d=Object.getOwnPropertyDescriptor(o,key);return !!d&&'value' in d&&d.enumerable})
function points(value:unknown):value is readonly Point[]{
  if(!Array.isArray(value)||Object.getPrototypeOf(value)!==Array.prototype||value.length<2||value.length>32768||Reflect.ownKeys(value).length!==value.length+1)return false
  for(let i=0;i<value.length;i++){
    const descriptor=Object.getOwnPropertyDescriptor(value,String(i))
    if(!descriptor?.enumerable||!('value' in descriptor)||!plain(descriptor.value,['x','y'])||!Number.isFinite(descriptor.value.x)||!Number.isFinite(descriptor.value.y))return false
  }
  return true
}
export function endpointPolylineRoster(value:unknown,expected:readonly string[]):value is readonly Contour[]{
  if(!Array.isArray(value)||Object.getPrototypeOf(value)!==Array.prototype||value.length!==expected.length||Reflect.ownKeys(value).length!==value.length+1)return false
  for(let i=0;i<expected.length;i++){
    const descriptor=Object.getOwnPropertyDescriptor(value,String(i))
    if(!descriptor?.enumerable||!('value' in descriptor)||!plain(descriptor.value,['projection','source','result']))return false
    const row=descriptor.value
    if(row.projection!==expected[i]||!points(row.source)||!points(row.result))return false
  }
  return true
}
export function samePolylineVertices(a:readonly Point[],b:readonly Point[]):boolean{
  return a.length===b.length&&a.every((p,i)=>equal(p,b[i]!))
}
// Validate a native endpoint certificate's publicly observable contour, not
// rerun its intersection solver. The retained prefix must be identical and
// exactly one terminal station changes; the native producer owns the result.
export function endpointPolylineMatches(witness:Contour,source:InspectionValue|undefined,result:InspectionValue|undefined,endpoint:InspectionValue|undefined,target:InspectionValue|undefined):boolean{
  if(source?.kind!=='path'||source.pathKind!=='polyline'||result?.kind!=='path'||result.pathKind!=='polyline'||endpoint?.kind!=='choice'||!['start','end'].includes(endpoint.value as string)||target?.kind!=='point')return false
  const check=(vertices:readonly Point[],summary:typeof source)=>equal(vertices[0]!,summary.start)&&equal(vertices.at(-1)!,summary.end)
    &&Math.abs(vertices.slice(1).reduce((total,p,i)=>total+distance(vertices[i]!,p),0)-summary.length)<=Math.max(1e-8,Math.abs(summary.length)*1e-12)
  if(!check(witness.source,source)||!check(witness.result,result)||result.length<=stationEpsilon)return false
  const a=endpoint.value==='start'?[...witness.source].reverse():witness.source
  const b=endpoint.value==='start'?[...witness.result].reverse():witness.result
  const end=b.at(-1)!
  if(distance(end,target.point)>targetTolerance+1e-8||!equal(a[0]!,b[0]!))return false
  // The actual target, rather than the reported result endpoint, determines
  // whether the native's bounded station certificate can be unambiguous.
  // A result projected onto one segment must not conceal a second finite
  // station (including the native tolerance) or its terminal outward ray.
  const stations=new Map<string,{kind:'vertex'|'segment';index:number;point:Point}>()
  let terminal:{index:number;dx:number;dy:number}|undefined
  const t=target.point
  for(let i=1;i<a.length;i++){
    const first=a[i-1]!,last=a[i]!,length=distance(first,last)
    if(!Number.isFinite(length))return false
    if(length<=stationEpsilon){if(!sameCoordinate(first,last))return false;continue}
    const dx=(last.x-first.x)/length,dy=(last.y-first.y)/length
    terminal={index:i,dx,dy}
    const along=(t.x-first.x)*dx+(t.y-first.y)*dy
    if(along < -stationEpsilon||along > length+stationEpsilon||Math.abs((t.x-first.x)*dy-(t.y-first.y)*dx)>targetTolerance)continue
    const vertex=along<=stationEpsilon?i-1:along>=length-stationEpsilon?i:undefined
    if(vertex===undefined)stations.set('segment:'+i,{kind:'segment',index:i,point:{x:first.x+along*dx,y:first.y+along*dy}})
    else {
      let index=vertex
      while(index+1<a.length&&sameCoordinate(a[index]!,a[index+1]!))index++
      stations.set('vertex:'+index,{kind:'vertex',index,point:a[index]!})
    }
    if(stations.size>1)return false
  }
  if(!terminal)return false
  const anchorEnd=a.at(-1)!,tx=t.x-anchorEnd.x,ty=t.y-anchorEnd.y
  const forward=tx*terminal.dx+ty*terminal.dy
  const outward=Number.isFinite(forward)&&forward>stationEpsilon&&Math.abs(tx*terminal.dy-ty*terminal.dx)<=targetTolerance
  if(stations.size?outward:!outward)return false
  // A trim preserves the entire retained vertex prefix, optionally ending
  // within its next finite segment. An extension replaces the terminal equal
  // run only; no synthetic intermediate bend or reversed segment is admitted.
  let prefix=0
  while(prefix<Math.min(a.length,b.length)&&equal(a[prefix]!,b[prefix]!))prefix++
  const station=stations.values().next().value
  // The canonical native vertex hit retains the complete adjacent equal
  // run, including signed-zero variants; coordinate/length alone cannot
  // distinguish a forged prefix shortened by one repeated vertex.
  if(station?.kind==='vertex')return b.length===station.index+1&&prefix===b.length
  if(station?.kind==='segment'&&(prefix!==station.index||b.length!==station.index+1))return false
  if(prefix===b.length)return false
  if(!prefix)return false
  const anchor=a[prefix-1]!,next=a[prefix]
  if(!next)return false
  const len=distance(anchor,next)
  if(len<=stationEpsilon)return false
  const dx=(next.x-anchor.x)/len,dy=(next.y-anchor.y)/len
  const along=(end.x-anchor.x)*dx+(end.y-anchor.y)*dy
  if(Math.abs((end.x-anchor.x)*dy-(end.y-anchor.y)*dx)>projectionTolerance)return false
  if(station?.kind==='segment')return along>0&&along<len+stationEpsilon&&distance(end,station.point)<=projectionTolerance
  return prefix===terminal.index&&along>len&&distance(end,{x:anchorEnd.x+forward*terminal.dx,y:anchorEnd.y+forward*terminal.dy})<=projectionTolerance&&b.length===a.length&&a.slice(prefix).every(p=>sameCoordinate(p,next))&&b.slice(prefix).every(p=>equal(p,end))
}
