import type { CanvasGeometry, CanvasPosition } from '@nuinuicad/sdk/development'

const isRecord=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value)
const point=(value:unknown):value is CanvasPosition=>isRecord(value)&&typeof value.x==='number'&&Number.isFinite(value.x)&&typeof value.y==='number'&&Number.isFinite(value.y)
const samePoint=(a:unknown,b:CanvasPosition)=>point(a)&&a.x===b.x&&a.y===b.y
function atPath(value:unknown,path:readonly string[]):unknown {
  for(const key of path){
    if(!value||typeof value!=='object'||!Object.hasOwn(value,key))return undefined
    value=(value as Record<string,unknown>)[key]
  }
  return value
}
// Validate the data plane, including the relation to the actually serialized
// selected result. Geometry alone is never permission to edit Source.
export function validCanvasGeometry(value:unknown,raw:unknown):raw is readonly CanvasGeometry[] {
  if(!Array.isArray(raw)||raw.length>10000)return false
  let totalSegments=0,totalPathChars=0
  const seen=new Set<string>()
  for(const row of raw){
    if(!isRecord(row)||!Array.isArray(row.path)||row.path.length>1024||row.path.some(k=>typeof k!=='string'))return false
    const path=row.path as string[]
    totalPathChars+=path.reduce((sum,k)=>sum+k.length,0)
    const id=JSON.stringify(path)
    if(totalPathChars>2*1024*1024||seen.has(id))return false
    seen.add(id)
    const selected=atPath(value,path)
    if(!isRecord(selected))return false
    if('measurement' in row&&(!Object.hasOwn(row,'measurement')||row.measurement===undefined||row.kind!=='offsetLine'&&row.kind!=='joinedPath'))return false
    if('offsetDerived' in row&&(!Object.hasOwn(row,'offsetDerived')||row.kind!=='joinedPath'||row.offsetDerived!==true))return false
    if(row.kind==='point'){
      if(!point(row.point)||!samePoint(selected,row.point))return false
    }else if(row.kind==='segment'){
      if(selected.kind!=='segment'||!point(row.start)||!point(row.end)||!samePoint(selected.start,row.start)||!samePoint(selected.end,row.end))return false
    }else if(row.kind==='arc'){
      const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)
      if(selected.kind!=='arc'||!point(row.center)||!point(row.start)||!point(row.end)||!samePoint(selected.center,row.center)
        ||!samePoint(selected.start,row.start)||!samePoint(selected.end,row.end)||!finite(row.radius)||row.radius<=0||selected.radius!==row.radius
        ||!finite(row.startAngleDeg)||!finite(row.endAngleDeg)||!finite(row.sweepAngleDeg)||Math.abs(row.sweepAngleDeg)>360||selected.sweepAngleDeg!==row.sweepAngleDeg
        ||selected.direction!=='clockwise'&&selected.direction!=='counterclockwise'||row.sweepAngleDeg>0&&selected.direction!=='counterclockwise'||row.sweepAngleDeg<0&&selected.direction!=='clockwise'
        ||!finite(row.startTangentAngleDeg)||!finite(row.endTangentAngleDeg)||!finite(row.length)||row.length<0||selected.length!==row.length
        ||!finite(row.presentationStartAngleDeg)||row.presentationStartAngleDeg<0||row.presentationStartAngleDeg>360
        ||selected.startRadiusAngleDeg!==undefined&&selected.startRadiusAngleDeg!==row.presentationStartAngleDeg)return false
    }else if(row.kind==='polyline'){
      const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)
      if(selected.kind!=='polyline'||typeof row.reverseSum!=='boolean'||typeof row.closed!=='boolean'||selected.closed!==row.closed||!point(row.start)||!point(row.end)||!samePoint(selected.start,row.start)||!samePoint(selected.end,row.end)
        ||!finite(row.length)||row.length<0||selected.length!==row.length||!Array.isArray(row.segments)||!row.segments.length
        ||(row.startTangentAngleDeg!==null&&!finite(row.startTangentAngleDeg))||(row.endTangentAngleDeg!==null&&!finite(row.endTangentAngleDeg))
        ||(selected.startAngleDeg??null)!==row.startTangentAngleDeg||(selected.endAngleDeg??null)!==row.endTangentAngleDeg)return false
      totalSegments+=row.segments.length
      if(totalSegments>10000)return false
      let previous:CanvasPosition=row.start,totalLength=0
      for(const segment of row.segments){
        if(!isRecord(segment)||!point(segment.start)||!point(segment.end)||!samePoint(segment.start,previous)||!finite(segment.length)||segment.length<0)return false
        previous=segment.end;totalLength+=segment.length
      }
      if((row.reverseSum?row.segments.reduceRight((sum:number,s:{length:number})=>sum+s.length,0):totalLength)!==row.length)return false
      // Native decides whether a closing edge exists. This is only a
      // transport consistency check: Rust f64::hypot and JS Math.hypot
      // may round the same sub-nanometre gap on opposite sides of epsilon.
      const nativeClosureEpsilon=1e-9
      const transportTolerance=nativeClosureEpsilon*(1+8*Number.EPSILON)
      if(row.closed?(!samePoint(row.start,row.end)||Math.hypot(previous.x-row.start.x,previous.y-row.start.y)>transportTolerance):!samePoint(previous,row.end))return false
    }else if(row.kind==='joinedPath'||row.kind==='offsetLine'){
      if('reference' in row||'source' in row||'extractionStations' in row)return false
      const offset=row.kind==='offsetLine'
      const preserveGaps=offset||row.offsetDerived===true
      const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)
      if(selected.kind!==row.kind||typeof row.reverseSum!=='boolean'||typeof row.closed!=='boolean'||selected.closed!==row.closed||!point(row.start)||!point(row.end)||!samePoint(selected.start,row.start)||!samePoint(selected.end,row.end)
        ||!finite(row.length)||row.length<0||selected.length!==row.length||!Array.isArray(row.segments)||!row.segments.length
        ||(row.startTangentAngleDeg!==null&&!finite(row.startTangentAngleDeg))||(row.endTangentAngleDeg!==null&&!finite(row.endTangentAngleDeg))
        ||(selected.startAngleDeg??null)!==row.startTangentAngleDeg||(selected.endAngleDeg??null)!==row.endTangentAngleDeg)return false
      totalSegments+=row.segments.length;if(totalSegments>10000)return false
      const near=(a:CanvasPosition,b:CanvasPosition)=>Math.hypot(a.x-b.x,a.y-b.y)<=1e-9*(1+8*Number.EPSILON)
      // Transport consistency only: native exact geometry remains authoritative.
      // Account for the small binary64 difference between Rust hypot/radians
      // and JS, without allowing a nonzero primitive to claim zero length.
      const agrees=(a:number,b:number)=>finite(b)&&(a===b||a>0&&b>0&&Math.abs(a-b)<=Math.max(Number.MIN_VALUE*8,Math.max(a,b)*Number.EPSILON*8))
      let previous:CanvasPosition=row.start,totalLength=0
      for(const [i,segment] of row.segments.entries()){
        if(!isRecord(segment)||!point(segment.start)||!point(segment.end)||!(i===0?samePoint(segment.start,previous):preserveGaps||near(segment.start,previous))||!finite(segment.length)||segment.length<0)return false
        if(segment.kind==='bezier'){if(!point(segment.control1)||!point(segment.control2))return false}
        else if(segment.kind==='arc'){
          if(!point(segment.center)||!finite(segment.radius)||segment.radius<=0||!finite(segment.startAngleDeg)||segment.startAngleDeg<0||segment.startAngleDeg>360||!finite(segment.sweepAngleDeg)||Math.abs(segment.sweepAngleDeg)>360||!agrees(segment.length,segment.radius*Math.abs(segment.sweepAngleDeg*(Math.PI/180))))return false
        }else if(segment.kind!=='line'||!agrees(segment.length,Math.hypot(segment.end.x-segment.start.x,segment.end.y-segment.start.y)))return false
        previous=segment.end;totalLength+=segment.length
      }
      if(!samePoint(previous,row.end)||!offset&&row.closed&&!near(row.start,row.end))return false
      if(row.measurement!==undefined){
        // Native split, extract and reverse can preserve primitive lengths
        // separately from the 32-sample public measurement.
        // This is a data-plane consistency check only: no reference token or
        // source authority crosses the Canvas transport.
        const m=row.measurement
        if(!preserveGaps||row.closed||!isRecord(m)||Object.keys(m).length!==2||!Object.hasOwn(m,'contributions')||!Object.hasOwn(m,'reverseSum')||m.reverseSum!==row.reverseSum||
          !Array.isArray(m.contributions)||m.contributions.length!==row.segments.length)return false
        const contributions=m.contributions
        for(let i=0;i<contributions.length;i++){
          if(!Object.hasOwn(contributions,i))return false
          const n=contributions[i],segment=row.segments[i]
          if(!finite(n)||n<0||segment.kind!=='bezier'&&!agrees(segment.length,n)||segment.kind==='bezier'&&((segment.length===0)!==(n===0)))return false
        }
        const sum=row.reverseSum?contributions.reduceRight((a,b)=>a+b,0):contributions.reduce((a,b)=>a+b,0)
        if(sum!==row.length)return false
      }else{
        if(preserveGaps&&row.reverseSum&&totalLength===row.length)return false
        if((row.reverseSum?row.segments.reduceRight((sum:number,s:{length:number})=>sum+s.length,0):totalLength)!==row.length)return false
      }
    }else if(row.kind==='bezier'){
      if(selected.kind!=='bezier'||!Array.isArray(row.segments)||row.segments.length===0)return false
      totalSegments+=row.segments.length
      if(totalSegments>10000)return false
      let previous:CanvasPosition|undefined
      for(const segment of row.segments){
        if(!isRecord(segment)||!point(segment.start)||!point(segment.control1)||!point(segment.control2)||!point(segment.end))return false
        if(previous?!samePoint(segment.start,previous):!samePoint(selected.start,segment.start))return false
        previous=segment.end
      }
      if(!previous||!samePoint(selected.end,previous))return false
    }else return false
  }
  return true
}

// Exact deterministic geometry data from two independently evaluated Canvas results.
export const sameCanvasGeometry=(a:readonly CanvasGeometry[],b:readonly CanvasGeometry[])=>JSON.stringify(a)===JSON.stringify(b)

/** Exclude only the direct Point projections of an actually emitted path. */
export function canvasBodyKeys(geometry:readonly CanvasGeometry[]){
  const key=(path:readonly string[])=>JSON.stringify(path)
  const drawnPaths = new Set(geometry.filter(item=>item.kind!=='point').map(item=>key(item.path)))
  const result = new Set(geometry.map(item=>key(item.path)))
  for(const item of geometry){
    if(item.kind!=='point'||item.path.length<2)continue
    const role=item.path.at(-1)
    if((role==='start'||role==='end'||role==='center')&&drawnPaths.has(key(item.path.slice(0,-1))))result.delete(key(item.path))
  }
  return result
}
