import type { CanvasGeometry } from '@nuinuicad/sdk/development'
import { returnedTargetIndex, type CanvasRangeMembership } from '../../packages/pattern-runtime/src/returned-parts'

type Path=readonly string[]
const key=(path:Path)=>JSON.stringify(path)
export type LogicalRange=Readonly<{tree:CanvasRangeMembership}&({part:number;group?:never}|{group:number;part?:never})>
export type PartRangeSelection=Readonly<{paths:readonly Path[];range?:LogicalRange;instanceSite?:string}>
type RangeResult=Readonly<{range:LogicalRange;path:Path;paths:readonly Path[]}>

/** Preserve ordinary captions; qualify concrete paths only when needed. */
export function logicalRangeChoiceLabels(choices:readonly Pick<RangeResult,'range'|'path'>[]){
  const kind=(choice:Pick<RangeResult,'range'|'path'>)=>choice.range.group===undefined?'Part':'Group'
  const captions=choices.map(choice=>kind(choice)+' · '+choice.path.join('.'))
  const counts=new Map<string,number>()
  for(const caption of captions)counts.set(caption,(counts.get(caption)??0)+1)
  const qualify=new Set(choices.flatMap((choice,i)=>(counts.get(captions[i]!)??0)>1?[kind(choice)]:[]))
  return choices.map((choice,i)=>qualify.has(kind(choice))?kind(choice)+' · '+JSON.stringify(choice.path):captions[i]!)
}


// One immutable current publication owns the structural body index. It is
// never derived from a label, geometry coordinates or construction ancestry.
export function createPartRangeResolver(tree:CanvasRangeMembership,geometry:readonly CanvasGeometry[]){
  const bodyByPath=returnedTargetIndex(tree).bodyByKey
  const projections=new Map<string,string>()
  for(const item of geometry){
    const id=key(item.path)
    if(bodyByPath(id)!==undefined||item.kind!=='point'||item.path.length<2)continue
    const role=item.path.at(-1),parent=key(item.path.slice(0,-1))
    if((role==='start'||role==='end'||role==='center')&&bodyByPath(parent)!==undefined)projections.set(id,parent)
  }
  const visiblePaths=(part:number,visible:ReadonlySet<string>)=>{
    const interval=tree.parts[part]
    return interval?tree.bodies.slice(interval.start,interval.end).filter(body=>visible.has(key(body.path))).map(body=>body.path):[]
  }
  const sameMemberSet=(a:readonly Path[],b:ReadonlySet<number>)=>a.length===b.size&&a.every(path=>b.has(bodyByPath(key(path))??-1))
  function selectedBodies(selection:PartRangeSelection,visible:ReadonlySet<string>){
    const ids=new Set<number>()
    for(const path of selection.paths){
      const id=key(path)
      if(!visible.has(id))return
      const body=bodyByPath(id)??bodyByPath(projections.get(id)??'')
      if(body===undefined||!visible.has(key(tree.bodies[body]!.path)))return
      ids.add(body)
    }
    return ids.size?ids:undefined
  }
  // Aliases share a handle. Use its first returned path as the caption and
  // index each concrete membership once, independently of display settings.
  const groups=new Map<number,{path:Path;members:Set<number>}>()
  const containing=new Map<number,number[]>()
  let indexed=false
  function indexGroups(){
    if(indexed||!tree.groups)return
    indexed=true
    for(const {id,path} of tree.groups.aliases){
      const ordinals=tree.groups.members[id]
      if(!ordinals?.length||groups.has(id))continue
      const members=new Set(ordinals)
      groups.set(id,{path,members})
      for(const body of members){
        const ids=containing.get(body)??[]
        ids.push(id)
        containing.set(body,ids)
      }
    }
  }
  function groupPaths(members:Set<number>,visible:ReadonlySet<string>){
    return Array.from(members,i=>tree.bodies[i]!.path).filter(path=>visible.has(key(path)))
  }
  function resolve(selection:PartRangeSelection,visible:ReadonlySet<string>):readonly RangeResult[]|undefined{
    const selected=selectedBodies(selection,visible)
    if(!selected)return
    indexGroups()
    let canonical=selected
    let repeatedPart:number|undefined
    const prior=selection.range
    if(prior){
      if(prior.tree!==tree)return
      if(prior.group!==undefined){
        const group=groups.get(prior.group)
        if(!group||!sameMemberSet(groupPaths(group.members,visible),selected))return
        canonical=group.members
      }else{
        if(prior.part<=0||!sameMemberSet(visiblePaths(prior.part,visible),selected))return
        repeatedPart=prior.part
      }
    }else if(selection.instanceSite){
      // Existing concrete instance may have been selected by construction
      // frames. Treat it as a logical range only if exactly one actual
      // returned occurrence and its visible canonical members agree.
      const matches=tree.parts.flatMap((p,i)=>i>0&&p.frames.at(-1)?.site===selection.instanceSite&&sameMemberSet(visiblePaths(i,visible),selected)?[i]:[])
      if(matches.length!==1)return
      repeatedPart=matches[0]
    }
    const repeat=!!prior||repeatedPart!==undefined
    let first=Infinity,last=-1,count=canonical.size
    const interval=repeatedPart===undefined?undefined:tree.parts[repeatedPart]
    if(interval){
      first=interval.start;last=interval.end-1;count=interval.end-interval.start
    }else for(const body of canonical){first=Math.min(first,body);last=Math.max(last,body)}
    if(last<first)return
    const candidates:RangeResult[]=[]
    let part=tree.bodies[first]?.owner??0
    while(part>0){
      const range=tree.parts[part]!
      if(range.start<=first&&last<range.end&&(!repeat||range.end-range.start>count)){
        candidates.push({range:{tree,part},path:range.path,paths:visiblePaths(part,visible)})
        break
      }
      part=range.parent
    }
    candidatesLoop:for(const group of containing.get(first)??[]){
      const {path,members}=groups.get(group)!
      if(members.size<count||(repeat&&members.size===count))continue
      if(interval){
        for(let i=first;i<=last;i++)if(!members.has(i))continue candidatesLoop
      }else{
        for(const body of canonical)if(!members.has(body))continue candidatesLoop
      }
      candidates.push({range:{tree,group},path,get paths(){return groupPaths(members,visible)}})
    }
    return candidates.length?candidates:undefined
  }
  return {resolve,visiblePaths}
}
