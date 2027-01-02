import type { CanvasGeometry } from '@nuinuicad/sdk/development'

/** A serialized Path contains its own point projections. They are genuine
 * drawing/hit/reference rows, but not independent authored point captions.
 * The exact typed parent path (not a printed suffix or coincident coordinate)
 * owns the direct child slot. A separately returned alias has its own path.
 * This is also available on retained/paint-only geometry without Source read
 * authority; no geometry evaluation or Source identity is changed. */
export function structuralPathPointIds(geometry:readonly CanvasGeometry[]):ReadonlySet<string>{
  const paths=new Map<string,CanvasGeometry>()
  for(const item of geometry)if(item.kind!=='point')paths.set(JSON.stringify(item.path),item)
  const result=new Set<string>()
  for(const item of geometry){
    if(item.kind!=='point'||item.path.length===0)continue
    const role=item.path.at(-1),parent=paths.get(JSON.stringify(item.path.slice(0,-1)))
    if(!parent||parent.kind==='point')continue
    const endpoint=role==='center'?(parent.kind==='arc'?parent.center:undefined)
      :role==='start'?(parent.kind==='bezier'?parent.segments[0]?.start:parent.start)
      :role==='end'?(parent.kind==='bezier'?parent.segments.at(-1)?.end:parent.end):undefined
    // The direct projection must also agree with the actual geometry row.
    // Never suppress an unproven point (including a malformed child row).
    if(endpoint&&Object.is(endpoint.x,item.point.x)&&Object.is(endpoint.y,item.point.y))
      result.add(JSON.stringify(item.path))
  }
  return result
}
