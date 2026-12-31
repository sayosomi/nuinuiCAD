import type { CanvasGeometry } from '@nuinuicad/sdk/development'
import type { ReturnedParts } from '../../packages/pattern-runtime/src/returned-parts'

type Path=readonly string[]
const key=(path:Path)=>JSON.stringify(path)
export type PartRange=Readonly<{tree:ReturnedParts;part:number}>
export type PartRangeSelection=Readonly<{paths:readonly Path[];range?:PartRange;instanceSite?:string}>
type RangeResult=Readonly<{range:PartRange;paths:readonly Path[]}>

// One immutable current publication owns the structural body index. It is
// never derived from a label, geometry coordinates or construction ancestry.
export function createPartRangeResolver(tree:ReturnedParts,geometry:readonly CanvasGeometry[]){
  const bodyByPath=new Map(tree.bodies.map((body,index)=>[key(body.path),index]))
  const projections=new Map<string,string>()
  for(const item of geometry){
    const id=key(item.path)
    if(bodyByPath.has(id)||item.kind!=='point'||item.path.length<2)continue
    const role=item.path.at(-1),parent=key(item.path.slice(0,-1))
    if((role==='start'||role==='end'||role==='center')&&bodyByPath.has(parent))projections.set(id,parent)
  }
  const visiblePaths=(part:number,visible:ReadonlySet<string>)=>{
    const interval=tree.parts[part]
    return interval?tree.bodies.slice(interval.start,interval.end).filter(body=>visible.has(key(body.path))).map(body=>body.path):[]
  }
  const sameMemberSet=(a:readonly Path[],b:ReadonlySet<number>)=>a.length===b.size&&a.every(path=>b.has(bodyByPath.get(key(path))??-1))
  function selectedBodies(selection:PartRangeSelection,visible:ReadonlySet<string>){
    const ids=new Set<number>()
    for(const path of selection.paths){
      const id=key(path)
      if(!visible.has(id))return
      const body=bodyByPath.get(id)??bodyByPath.get(projections.get(id)??'')
      if(body===undefined||!visible.has(key(tree.bodies[body]!.path)))return
      ids.add(body)
    }
    return ids.size?ids:undefined
  }
  function resolve(selection:PartRangeSelection,visible:ReadonlySet<string>):RangeResult|undefined{
    const selected=selectedBodies(selection,visible)
    if(!selected)return
    let repeatedPart:number|undefined
    if(selection.range){
      if(selection.range.tree!==tree||selection.range.part<=0||!tree.parts[selection.range.part]||!sameMemberSet(visiblePaths(selection.range.part,visible),selected))return
      repeatedPart=selection.range.part
    }else if(selection.instanceSite){
      // Existing concrete instance may have been selected by construction
      // frames. Treat it as a logical range only if exactly one actual
      // returned occurrence and its visible canonical members agree.
      const matches=tree.parts.flatMap((p,i)=>i>0&&p.frames.at(-1)?.site===selection.instanceSite&&sameMemberSet(visiblePaths(i,visible),selected)?[i]:[])
      if(matches.length!==1)return
      repeatedPart=matches[0]
    }
    let first=Infinity,last=-1,count=selected.size
    if(repeatedPart!==undefined){
      const range=tree.parts[repeatedPart]!
      first=range.start;last=range.end-1;count=range.end-range.start
    }else for(const body of selected){first=Math.min(first,body);last=Math.max(last,body)}
    if(last<first)return
    let part=tree.bodies[first]?.owner??0
    while(part>0){
      const range=tree.parts[part]!
      if(range.start<=first&&last<range.end&&(repeatedPart===undefined||range.end-range.start>count)){
        const paths=visiblePaths(part,visible)
        return paths.length?{range:{tree,part},paths}:undefined
      }
      part=range.parent
    }
    return undefined
  }
  return {resolve,visiblePaths}
}
