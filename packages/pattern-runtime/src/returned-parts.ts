import type { CanvasGeometry, SourceOutput } from '@nuinuicad/sdk/development'
import { canvasBodyKeys } from './canvas-geometry.ts'
import type { SourceSites } from './source-sites.ts'

type Path=readonly string[]
type Part={path:Path;parent:number;object:number;frames:SourceOutput['frames'];start:number;end:number}
type Body=Readonly<{path:Path;owner:number;object:number}>
export type ReturnedParts=Readonly<{parts:readonly Readonly<Part>[];bodies:readonly Body[]}>

// Each emitted subtree occupies a contiguous half-open interval. Visibility
// never changes canonical offsets. Index zero anchors the drawing only.
export function containsReturnedBody(tree:ReturnedParts,part:number,body:number){
  const range=tree.parts[part]
  return part>0&&!!range&&Number.isInteger(body)&&range.start<=body&&body<range.end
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

// The private Worker channel supplies a bounded snapshot independent of the
// mutable rows. Never derive Part calls from the geometry construction ledger.
export function acceptReturnedParts(raw:unknown,publication:string,sites:SourceSites,value:unknown,geometry:readonly CanvasGeometry[]):ReturnedParts|undefined{
  try{
    if(!publication||!exact(raw,['rows','census'])||typeof raw.census!=='string'||raw.census.length>1024*1024
      ||!list(raw.rows,10000)||!raw.rows.length)return
    const snapshot:unknown=JSON.parse(raw.census)
    if(!list(snapshot,2)||snapshot[0]!==publication||!matchesSnapshot(raw.rows,snapshot[1]))return
    const calls=new Set(sites.calls.filter(c=>c.operation==='part').map(c=>c.id))
    const canonical=canvasBodyKeys(geometry)
    const seen=new Set<string>(),objects=new Map<number,string>(),instances=new Map<string,number>()
    const parts:Part[]=[],bodies:Body[]=[],open:number[]=[]
    let cursor=0
    for(const row of raw.rows){
      if(!list(row,4)||row.length!==4)return
      const [keys,parent,object,evidence]=row
      if(!list(keys,1024)||!keys.every((key):key is string=>typeof key==='string')||!index(object)||object>objects.size)return
      const path=Object.freeze(keys.slice()),key=JSON.stringify(path)
      if(seen.has(key))return
      seen.add(key)
      if(!parts.length){
        if(parent!==-1||path.length||typeof evidence==='string')return
      }else{
        if(!index(parent)||!path.length)return
        while(open.length&&open.at(-1)!==parent)parts[open.pop()!]!.end=bodies.length
        if(!open.length)return
      }
      const signature=JSON.stringify(evidence)
      if(objects.has(object)&&objects.get(object)!==signature)return
      objects.set(object,signature)
      if(typeof evidence==='string'){
        const item=geometry[cursor++]
        if(!item||item.kind!==evidence||JSON.stringify(item.path)!==key)return
        if(canonical.has(key))bodies.push(Object.freeze({path,owner:parent,object}))
      }else{
        let target=value
        for(const name of path){
          if(!target||typeof target!=='object'||!Object.hasOwn(target,name))return
          target=(target as Record<string,unknown>)[name]
        }
        if(!target||typeof target!=='object'||Array.isArray(target))return
        const frames=readFrames(evidence,calls)
        if(!frames)return
        const instance=frames.at(-1)!.instance
        if(instances.has(instance)&&instances.get(instance)!==object)return
        instances.set(instance,object)
        open.push(parts.length)
        parts.push({path,parent,object,frames,start:bodies.length,end:bodies.length})
      }
    }
    if(cursor!==geometry.length||bodies.length!==canonical.size)return
    for(const id of open)parts[id]!.end=bodies.length
    for(const part of parts)Object.freeze(part)
    return Object.freeze({parts:Object.freeze(parts),bodies:Object.freeze(bodies)})
  }catch{return undefined}
}
