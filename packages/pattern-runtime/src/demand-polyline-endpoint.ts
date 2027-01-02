import type {DemandReceipt,InspectionValue} from '@nuinuicad/sdk/development'

type Point=Readonly<{x:number;y:number}>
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
  if(!check(witness.source,source)||!check(witness.result,result)||result.length<=1e-9)return false
  const a=endpoint.value==='start'?[...witness.source].reverse():witness.source
  const b=endpoint.value==='start'?[...witness.result].reverse():witness.result
  const end=b.at(-1)!
  if(distance(end,target.point)>.00100001||!equal(a[0]!,b[0]!))return false
  const stations=new Set<string>()
  for(let i=1;i<a.length;i++){
    const first=a[i-1]!,last=a[i]!,length=distance(first,last)
    if(length<=1e-9){if(!sameCoordinate(first,last))return false;continue}
    const dx=(last.x-first.x)/length,dy=(last.y-first.y)/length
    const along=(end.x-first.x)*dx+(end.y-first.y)*dy
    if(along < -1e-9||along > length+1e-9||Math.abs((end.x-first.x)*dy-(end.y-first.y)*dx)>1e-7)continue
    const vertex=along<=1e-9?i-1:along>=length-1e-9?i:undefined
    if(vertex===undefined)stations.add('segment:'+i)
    else {
      let index=vertex
      while(index+1<a.length&&sameCoordinate(a[index]!,a[index+1]!))index++
      stations.add('vertex:'+index)
    }
  }
  if(stations.size>1)return false
  // A trim preserves the entire retained vertex prefix, optionally ending
  // within its next finite segment. An extension replaces the terminal equal
  // run only; no synthetic intermediate bend or reversed segment is admitted.
  let prefix=0
  while(prefix<Math.min(a.length,b.length)&&equal(a[prefix]!,b[prefix]!))prefix++
  if(prefix===b.length)return stations.size===1
  if(!prefix)return false
  const anchor=a[prefix-1]!,next=a[prefix]
  if(!next)return false
  const len=distance(anchor,next)
  if(len<=1e-9)return false
  const dx=(next.x-anchor.x)/len,dy=(next.y-anchor.y)/len
  const along=(end.x-anchor.x)*dx+(end.y-anchor.y)*dy
  if(Math.abs((end.x-anchor.x)*dy-(end.y-anchor.y)*dx)>1e-7)return false
  if(prefix===b.length-1&&along>0&&along<len+1e-9)return stations.size===1
  return stations.size===0&&along>len&&b.length===a.length&&a.slice(prefix).every(p=>sameCoordinate(p,next))&&b.slice(prefix).every(p=>equal(p,end))
}
