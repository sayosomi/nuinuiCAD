import type { CanvasGeometry, SourceOutput } from '@nuinuicad/sdk/development'
import { canvasBodyKeys } from './canvas-geometry.ts'
import type { SourceSites } from './source-sites.ts'

type Path=readonly string[]
type Producer=Pick<SourceOutput,'site'|'instance'|'ordinal'|'frames'>&{readonly member:number}
type Part={derived?:Readonly<{original:SourceOutput['frames'];steps:readonly Producer[]}>;path:Path;parent:number;object:number;frames:SourceOutput['frames'];start:number;end:number}
type Body=Readonly<{path:Path;owner:number;object:number}>
type Groups=Readonly<{
  aliases:readonly Readonly<{path:Path;id:number}>[]
  // null holds an unresolved invocation. [] is a resolved empty selection.
  members:readonly (readonly number[]|null)[]
}>
export type ReturnedParts=Readonly<{parts:readonly Readonly<Part>[];bodies:readonly Body[];groups?:Groups}>

// Each emitted subtree occupies a contiguous half-open interval. Visibility
// never changes canonical offsets. Index zero anchors the drawing only.
export function containsReturnedBody(tree:ReturnedParts,part:number,body:number){
  const range=tree.parts[part]
  return part>0&&!!range&&Number.isInteger(body)&&range.start<=body&&body<range.end
}

// One canonical body roster is shared by Canvas selection, presentation and
// output membership. These lookups project an already verified structural
// path; they do not prove that an authored expression selected that path.
// In particular, never infer a named target from shared geometry identity.
export function returnedTargetIndex(tree:ReturnedParts){
  const key=(path:Path)=>JSON.stringify(path)
  const bodies=new Map(tree.bodies.map((body,index)=>[key(body.path),index]))
  type RangeNode={start:number;end:number;invalid:boolean;children:Map<string,RangeNode>}
  let namedRanges:Map<string,RangeNode>|undefined
  let partPaths:Set<string>|undefined,groupPaths:Set<string>|undefined
  function recordRange(path:Path):Readonly<{start:number;end:number}>|undefined{
    if(!path.length)return
    const name=key(path)
    // A body, Part and Group are distinct target kinds, even if a name is
    // also an ancestor of emitted automatic point projections.
    partPaths??=new Set(tree.parts.map(part=>key(part.path)))
    groupPaths??=new Set(tree.groups?.aliases.map(group=>key(group.path)))
    if(bodies.has(name)||partPaths.has(name)||groupPaths.has(name))return
    if(!namedRanges){
      // Only needed for record applications; ordinary Canvas selection
      // and Part/Group-only clients do not build another prefix index.
      // Depth-first serialization gives exact contiguous body intervals.
      namedRanges=new Map()
      for(const [i,body] of tree.bodies.entries()){
        let children=namedRanges
        for(let n=0;n<body.path.length-1;n++){
          const part=body.path[n]!,prior=children.get(part)
          const node:RangeNode=prior??{start:i,end:i,invalid:false,children:new Map()}
          if(node.end!==i)node.invalid=true
          node.end=i+1
          if(!prior)children.set(part,node)
          children=node.children
        }
      }
    }
    let children=namedRanges,interval:RangeNode|undefined
    for(const part of path){interval=children.get(part);if(!interval||interval.invalid)return;children=interval.children}
    return interval&&Object.freeze({start:interval.start,end:interval.end})
  }
  return Object.freeze({bodyByPath:(path:Path)=>bodies.get(key(path)),bodyByKey:(id:string)=>bodies.get(id),recordRange})
}

// Resolve visibility only on demand against the Host's exact output keys.
// The frozen canonical roster (including hidden Points) remains unchanged.
export function visibleReturnedBodies(tree:ReturnedParts,visible:ReadonlyMap<string,Path>){
  return tree.bodies.filter(body=>{
    const key=JSON.stringify(body.path)
    return JSON.stringify(visible.get(key))===key
  })
}

function exact(value:unknown,keys:string[]):value is Record<string,unknown>{
  return !!value&&typeof value==='object'&&!Array.isArray(value)
    &&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key))
}
function list(value:unknown,max:number):value is unknown[]{
  return Array.isArray(value)&&value.length<=max&&Object.keys(value).length===value.length
    &&Array.from(value).every(item=>item!==undefined)
}
function index(value:unknown):value is number{
  return typeof value==='number'&&Number.isSafeInteger(value)&&value>=0
}

function readFrames(raw:unknown,sites:Set<string>){
  if(!list(raw,128)||!raw.length)return
  let instance='entry'
  const frames=[]
  for(const item of raw){
    if(!exact(item,['instance','site','definition','ordinal']))return
    const {site,definition,ordinal}=item
    if(typeof site!=='string'||!sites.has(site)||!index(definition)||!definition||!index(ordinal))return
    const component=definition+':'+site
    instance+='/'+component.length+':'+component+'#'+ordinal
    if(instance.length>16384||item.instance!==instance)return
    frames.push(Object.freeze({instance,site,definition,ordinal}))
  }
  return Object.freeze(frames)
}

function readOrigin(raw:unknown,calls:Set<string>,transforms:Set<string>){
  if(Array.isArray(raw)){
    const frames=readFrames(raw,calls)
    if(frames)return {frames,instance:frames.at(-1)!.instance}
    return
  }
  if(!exact(raw,['frames','derived'])||!list(raw.derived,128)||!raw.derived.length)return
  const original=readFrames(raw.frames,calls)
  if(!original)return
  const steps:Producer[]=[]
  for(const item of raw.derived){
    if(!list(item,131)||item.length<3)return
    const [site,ordinal,member,...enclosing]=item
    const frames=enclosing.length?readFrames(enclosing,calls):Object.freeze([])
    if(!frames||typeof site!=='string'||!transforms.has(site)||!index(ordinal)||!index(member))return
    const instance=frames.at(-1)?.instance??'entry'
    steps.push(Object.freeze({site,instance,ordinal,member,frames}))
  }
  const last=steps.at(-1)!
  return {frames:last.frames,instance:JSON.stringify([last.instance,last.site,last.ordinal,last.member]),
    derived:Object.freeze({original,steps:Object.freeze(steps)})}
}

function readGroups(raw:unknown,count:number):Groups|undefined{
  if(!exact(raw,['aliases','members'])||!list(raw.aliases,10000)||!raw.aliases.length
    ||!list(raw.members,raw.aliases.length))return
  const aliases=[]
  let next=0
  for(const alias of raw.aliases){
    if(!exact(alias,['path','id'])||!index(alias.id)||alias.id>next
      ||!list(alias.path,1024)||!alias.path.length||!alias.path.every(k=>typeof k==='string'))return
    if(alias.id===next)next++
    aliases.push(Object.freeze({path:Object.freeze(alias.path.slice()),id:alias.id}))
  }
  if(next!==raw.members.length)return
  const members=[]
  for(const row of raw.members){
    if(row===null){members.push(null);continue}
    if(!list(row,count)||!row.every(index)||row.some(i=>i>=count)||new Set(row).size!==row.length)return
    members.push(Object.freeze([...row].sort((a,b)=>a-b)))
  }
  return Object.freeze({aliases:Object.freeze(aliases),members:Object.freeze(members)})
}

// Bound comparison by the sealed data, including for malformed rows with
// cycles, sparse arrays or repeated references to a large nested object.
function matchesSnapshot(actual:unknown,expected:unknown,depth=0):boolean{
  if(actual===expected)return true
  if(depth>=5||!expected||typeof expected!=='object'||!actual||typeof actual!=='object')return false
  if(Array.isArray(expected)!==Array.isArray(actual)
    ||Array.isArray(expected)&&expected.length!==(actual as unknown[]).length)return false
  const entries=Object.entries(expected)
  return Object.keys(actual).length===entries.length&&entries.every(([key,value])=>
    Object.hasOwn(actual,key)&&matchesSnapshot((actual as Record<string,unknown>)[key],value,depth+1))
}

// The actual private Worker channel supplies separate emitted Part and body
// observations, independent of derived parent labels. Never derive Part calls
// from geometry construction origin. This parser does not grant authority.
export function acceptReturnedParts(raw:unknown,publication:string,sites:SourceSites,value:unknown,geometry:readonly CanvasGeometry[]):ReturnedParts|undefined{
  try{
    if(!publication||!(exact(raw,['rows','census'])||exact(raw,['rows','census','groups']))||typeof raw.census!=='string'||raw.census.length>1024*1024
      ||!list(raw.rows,10000)||!raw.rows.length)return
    const snapshot:unknown=JSON.parse(raw.census)
    if(!list(snapshot,3)||snapshot[0]!==publication||!list(snapshot[1],10000)||!list(snapshot[2],10000))return
    const partCensus=snapshot[1],bodyCensus=snapshot[2]
    if(partCensus.length+bodyCensus.length!==raw.rows.length)return
    let partCursor=0,bodyCursor=0
    const calls=new Set(sites.calls.filter(c=>c.operation==='part').map(c=>c.id))
    const transforms=new Set(sites.calls.filter(c=>c.operation==='transform'||c.operation==='mirrorMove').map(c=>c.id))
    const canonical=canvasBodyKeys(geometry)
    const seen=new Set<string>(),objects=new Map<number,string>(),instances=new Map<string,number>()
    const geometryObjects=new Map<number,CanvasGeometry>()
    const ancestor=(a:Path,b:Path)=>a.length<b.length&&a.every((key,i)=>b[i]===key)
    const aliasSignature=(item:CanvasGeometry)=>{const copy:Record<string,unknown>={...item};delete copy.path;return JSON.stringify(copy)}
    const parts:Part[]=[],bodies:Body[]=[],open:number[]=[]
    let cursor=0
    for(const row of raw.rows){
      if(!list(row,4)||row.length!==4)return
      const [keys,parent,object,evidence]=row
      if(!list(keys,1024)||!keys.every((key):key is string=>typeof key==='string')||!index(object)||object>objects.size)return
      const path=Object.freeze(keys.slice()),key=JSON.stringify(path)
      if(seen.has(key))return
      seen.add(key)
      const manifest=typeof evidence==='string'?bodyCensus[bodyCursor++]:partCensus[partCursor++]
      if(!matchesSnapshot([keys,object,evidence],manifest))return
      if(!parts.length){
        if(parent!==-1||path.length||typeof evidence==='string')return
      }else{
        if(!index(parent)||!path.length)return
        // Close completed actual structural subtrees and check the nearest
        // remaining exact ancestor, not a claimed ordinal or dotted prefix.
        while(open.length&&!ancestor(parts[open.at(-1)!]!.path,path))parts[open.pop()!]!.end=bodies.length
        if(!open.length||open.at(-1)!==parent)return
      }
      const signature=JSON.stringify(evidence)
      if(objects.has(object)&&objects.get(object)!==signature)return
      objects.set(object,signature)
      if(typeof evidence==='string'){
        const item=geometry[cursor++]
        if(!item||item.kind!==evidence||JSON.stringify(item.path)!==key)return
        const earlier=geometryObjects.get(object)
        if(earlier&&aliasSignature(earlier)!==aliasSignature(item))return
        if(!earlier)geometryObjects.set(object,item)
        if(canonical.has(key))bodies.push(Object.freeze({path,owner:parent,object}))
      }else{
        let target=value
        for(const name of path){
          if(!target||typeof target!=='object'||!Object.hasOwn(target,name))return
          target=(target as Record<string,unknown>)[name]
        }
        if(!target||typeof target!=='object'||Array.isArray(target))return
        const origin=readOrigin(evidence,calls,transforms)
        if(!origin)return
        const {frames,instance}=origin
        if(instances.has(instance)&&instances.get(instance)!==object)return
        instances.set(instance,object)
        open.push(parts.length)
        parts.push({path,parent,object,frames,...(origin.derived?{derived:origin.derived}:{}),start:bodies.length,end:bodies.length})
      }
    }
    if(partCursor!==partCensus.length||bodyCursor!==bodyCensus.length||cursor!==geometry.length||bodies.length!==canonical.size)return
    for(const id of open)parts[id]!.end=bodies.length
    for(const part of parts)Object.freeze(part)
    const groups=readGroups(raw.groups,bodies.length)
    return Object.freeze({parts:Object.freeze(parts),bodies:Object.freeze(bodies),...(groups?{groups}:{})})
  }catch{return undefined}
}
