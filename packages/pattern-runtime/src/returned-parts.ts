import type { CanvasGeometry, SourceOutput } from '@nuinuicad/sdk/development'
import { canvasBodyKeys } from './canvas-geometry.ts'
import type { SourceSites } from './source-sites.ts'
import {sameSourceFrame} from './source-occurrence.ts'
export type ReturnedPartSites=Readonly<{calls:readonly Pick<SourceSites['calls'][number],'id'|'operation'|'definition'|'file'|'call'|'presentation'|'layerDeclaration'|'layerOperand'>[];identity?:SourceSites['identity'];rootLayerSites?:SourceSites['rootLayerSites'];layerPublications?:SourceSites['layerPublications']}>

type Path=readonly string[]
type Producer=Pick<SourceOutput,'site'|'instance'|'ordinal'|'frames'>&{readonly member:number}
type Part={derived?:Readonly<{original:SourceOutput['frames'];steps:readonly Producer[]}>;path:Path;parent:number;object:number;frames:SourceOutput['frames'];start:number;end:number}
type Body=Readonly<{path:Path;owner:number;object:number}>
type Groups=Readonly<{
  aliases:readonly Readonly<{path:Path;id:number}>[]
  // null holds an unresolved invocation. [] is a resolved empty selection.
  members:readonly (readonly number[]|null)[]
}>
export type ReturnedStyleApplication=Readonly<{site:string;ownerPath:Path;path:Path;order:number;properties:Readonly<Record<string,string|number|boolean>>;members:readonly number[]}>
export type ReturnedLayerDefinition=Readonly<{id:string;name:string;site?:string;frames:SourceOutput['frames']}>
export type ReturnedLayerApplication=Readonly<{site:string;ownerPath:Path;path:Path;order:number;kind:'body'|'part'|'group'|'record';layer:string;members:readonly number[]}>
export type ReturnedLayers=Readonly<{definitions:readonly ReturnedLayerDefinition[];published:readonly Readonly<{id:string;path:Path}>[];applications:readonly ReturnedLayerApplication[]}>
export type ReturnedParts=Readonly<{parts:readonly Readonly<Part>[];bodies:readonly Body[];groups?:Groups;styles?:readonly ReturnedStyleApplication[];layers?:ReturnedLayers}>
// The selection adapter needs only immutable scoped member indices. This
// projection deliberately excludes object IDs, source/write authority and
// presentation, and may be obtained independently from current demand.
export type CanvasRangeMembership=Readonly<{
  parts:readonly Readonly<Pick<Part,'path'|'parent'|'frames'|'start'|'end'>>[]
  bodies:readonly Readonly<Pick<Body,'path'|'owner'>>[]
  groups?:Groups
}>
export function canvasRangeMembership(tree:ReturnedParts):CanvasRangeMembership{
  return Object.freeze({
    parts:Object.freeze(tree.parts.map(({path,parent,frames,start,end})=>Object.freeze({path,parent,frames,start,end}))),
    bodies:Object.freeze(tree.bodies.map(({path,owner})=>Object.freeze({path,owner}))),
    ...(tree.groups?{groups:tree.groups}:{})
  })
}
// Presentation consumers need only named drawing body membership and
// concrete owner paths, never author-edit/returned-Part authority.
export type DrawingBodyMembership=readonly Readonly<{path:Path;instancePath:Path}>[]
export type DrawingLayerOwners=readonly Readonly<{instance:string;path:Path}>[]
// Earliest actual emitted occurrence of a Part owns its Layer label. This
// projection deliberately carries no Part range, object or write authority.
export function drawingLayerOwners(tree:ReturnedParts):DrawingLayerOwners{
  const seen=new Set<string>(),owners:{instance:string;path:Path}[]=[]
  for(const part of tree.parts){
    const frame=part.frames.at(-1)
    if(frame&&!seen.has(frame.instance)){seen.add(frame.instance);owners.push(Object.freeze({instance:frame.instance,path:Object.freeze([...part.path])}))}
  }
  return Object.freeze(owners)
}
export type DrawingLayerProjection=Readonly<{bodies:DrawingBodyMembership;layers?:ReturnedLayers}>
export function drawingLayerProjection(tree:ReturnedParts):DrawingLayerProjection{
  return Object.freeze({bodies:Object.freeze(tree.bodies.map(body=>{
    const owner=tree.parts[body.owner]
    if(!owner)throw Error('Layer body does not match the current drawing')
    return Object.freeze({path:body.path,instancePath:owner.path})
  })),...(tree.layers?{layers:tree.layers}:{})})
}
export type DrawingStyleProjection=Readonly<{bodies:DrawingBodyMembership;styles:readonly ReturnedStyleApplication[]}>
export function drawingStyleProjection(tree:ReturnedParts):DrawingStyleProjection{
  const styles=tree.styles??Object.freeze([])
  if(!styles.length)return Object.freeze({bodies:Object.freeze([]),styles})
  return Object.freeze({bodies:Object.freeze(tree.bodies.map(body=>{
    const owner=tree.parts[body.owner]
    if(!owner)throw Error('Style body does not match the current drawing')
    return Object.freeze({path:body.path,instancePath:owner.path})
  })),styles})
}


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
export function returnedTargetIndex(tree:CanvasRangeMembership){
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

/** New finite-public custody requires exact actual returned body membership.
 * A structural drawing path and its owner come from the independently
 * admitted returned Part roster, not from the SourceOutput's own frame.
 * Other ordinary Source receipt lanes retain their pre-existing policy. */
export function matchesReturnedFiniteNamed(sites:SourceSites,outputs:readonly SourceOutput[]|undefined,tree:ReturnedParts|undefined){
  const finite=new Map((sites.bindings??[]).flatMap(binding=>binding.finiteNamed?[[binding.id,{
    members:new Map(binding.finiteNamed.members.filter(row=>row.producer).map(row=>[JSON.stringify(row.members),row])),
    drawing:new Map(binding.finiteNamed.drawing.map(row=>[JSON.stringify(row.members),row.paths]))
  }] as const]:[]))
  if(!finite.size)return true
  const paths=tree&&returnedTargetIndex(tree)
  for(const output of outputs??[])for(const binding of output.bindings??[]){
    const proof=finite.get(binding.binding)
    if(!proof)continue
    if(!tree||!paths)return false
    // Exact primary body first; automatically projected endpoint has the
    // same canonical body immediately above its actual endpoint key.
    let member=proof.members.get(JSON.stringify(binding.members))
    let projection:string|undefined
    if(!member){
      const endpoint=binding.members.at(-1)
      if(endpoint!=='start'&&endpoint!=='end')return false
      member=proof.members.get(JSON.stringify(binding.members.slice(0,-1)))
      if(member?.kind!=='path'||member.producer?.projection!=='result')return false
      projection=endpoint
    }
    const bodyPath=projection&&output.path.at(-1)===projection?output.path.slice(0,-1):output.path
    const index=paths.bodyByPath(bodyPath),body=index===undefined?undefined:tree.bodies[index],owner=body&&tree.parts[body.owner]
    if(!owner||owner.derived||owner.frames.length!==output.frames.length||!owner.frames.every((frame,i)=>sameSourceFrame(frame,output.frames[i]!)))return false
    const drawing=proof.drawing.get(JSON.stringify(member.members))
    if(!drawing||!drawing.some(keys=>{
      const expected=[...owner.path,...keys,...(projection?[projection]:[])]
      return expected.length===output.path.length&&expected.every((key,i)=>output.path[i]===key)
    }))return false
  }
  return true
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

// Every admitted application in an ordinary successfully returned Part is
// unconditional: a direct return slot, unique top-level const forwarding,
// or top-level statement, with one final return. Independently require its
// census row for each actual defining Part instance; aliases are projected
// later. Neither a matching filename nor equal geometry proves ownership.
function mandatoryReturnedStyles(tree:ReturnedParts,sites:ReturnedPartSites,operation:'style'|'inLayer'='style'){
  const calls=new Map(sites.calls.map(call=>[call.id,call]))
  const partKey=(file:string,range:{start:number;end:number})=>JSON.stringify([file,range.start,range.end])
  const byDefinition=new Map<string,ReturnedPartSites['calls'][number][]>()
  for(const call of sites.calls){
    if(call.operation!==operation||!call.presentation)continue
    const id=partKey(call.file,call.presentation.part),group=byDefinition.get(id)??[]
    group.push(call);byDefinition.set(id,group)
  }
  for(const group of byDefinition.values())group.sort((a,b)=>a.call.start<b.call.start&&a.call.end>=b.call.end?1:b.call.start<a.call.start&&b.call.end>=a.call.end?-1:a.call.start-b.call.start)
  const required=new Map<string,Readonly<{site:string;order:number}>>()
  const definitionFor=(frame:SourceOutput['frames'][number]|undefined)=>{
    const definition=frame&&calls.get(frame.site)?.definition
    return definition&&partKey(definition.file,definition.range)
  }
  for(const part of tree.parts){
    if(part.derived){
      const original=definitionFor(part.derived.original.at(-1))
      if(original&&byDefinition.has(original))return
      continue
    }
    const frame=part.frames.at(-1),id=definitionFor(frame)
    if(!frame||!id)continue
    for(const [order,call] of (byDefinition.get(id)??[]).entries()){
      const key=JSON.stringify([frame.instance,call.id]);required.set(key,{site:call.id,order})
    }
  }
  return {required,calls,definitionFor,byDefinition}
}

// Style execution and returned membership are separate ledgers. Project each
// actually invoked application onto every emitted alias of its concrete Part,
// and check the runtime row against that compiler-proved path and roster.
function readReturnedStyles(raw:unknown,tree:ReturnedParts,sites:ReturnedPartSites,value:unknown,operation:'style'|'inLayer'='style'):readonly (ReturnedStyleApplication&{kind?:'body'|'part'|'group'|'record'})[]|undefined{
  if(!exact(raw,['rows','census'])||!list(raw.rows,10000)||!list(raw.census,10000))return
  const mandatory=mandatoryReturnedStyles(tree,sites,operation)
  if(!mandatory)return
  const {calls,required,byDefinition}=mandatory
  const bodies=returnedTargetIndex(tree),parts=new Map(tree.parts.map(p=>[JSON.stringify(p.path),p]))
  // Only the geometry-only transformed-record lane needs this independent
  // descendant check. The sorted exact path index avoids scanning every
  // returned Part for every paint application.
  let sortedPartKeys:string[]|undefined
  function hasNestedPart(path:Path){
    const partKeys=sortedPartKeys??=[...parts.keys()].sort()
    if(!path.length)return partKeys.length>1||partKeys[0]!=='[]'
    const prefix=JSON.stringify(path).slice(0,-1)+','
    let lo=0,hi=partKeys.length
    while(lo<hi){const mid=(lo+hi)>>>1;if(partKeys[mid]!<prefix)lo=mid+1;else hi=mid}
    return !!partKeys[lo]?.startsWith(prefix)
  }
  const byInstance=new Map<string,Part[]>()
  for(const part of tree.parts){
    const instance=part.frames.at(-1)?.instance
    if(instance&&!part.derived){const group=byInstance.get(instance)??[];group.push(part);byInstance.set(instance,group)}
  }
  const expected=new Map<string,{application:ReturnedStyleApplication&{kind?:'body'|'part'|'group'|'record'};wire:unknown}>(),seen=new Set<string>(),orders=new Map<string,number>()
  const pathKey=(site:string,path:Path,order:number)=>JSON.stringify([site,path,order])
  const interval=(start:number,end:number)=>Array.from({length:end-start},(_,i)=>start+i)
  function members(kind:unknown,path:Path,owner:Part):readonly number[]|undefined{
    const key=JSON.stringify(path)
    if(kind==='body'){const body=bodies.bodyByPath(path);return body===undefined?undefined:[body]}
    if(kind==='part'){const part=parts.get(key);return part&&interval(part.start,part.end)}
    if(kind==='group'){
      const aliases=tree.groups?.aliases.filter(alias=>JSON.stringify(alias.path)===key)
      if(aliases?.length!==1)return
      const group=tree.groups?.members[aliases[0]!.id];return group??undefined
    }
    if(kind!=='record')return
    // A nested Group may select bodies outside this record. Until an exact
    // union contract is admitted, reject instead of silently styling only
    // one part of a mixed record/Group target. Direct Group remains valid.
    if(tree.groups?.aliases.some(alias=>alias.path.length>path.length&&path.every((segment,i)=>alias.path[i]===segment)))return
    if(key===JSON.stringify(owner.path))return interval(owner.start,owner.end)
    const range=bodies.recordRange(path)
    if(range)return interval(range.start,range.end)
    if(bodies.bodyByPath(path)!==undefined||parts.has(key)||tree.groups?.aliases.some(a=>JSON.stringify(a.path)===key))return
    let target=value
    for(const segment of path){
      if(!target||typeof target!=='object'||!Object.hasOwn(target,segment))return
      target=(target as Record<string,unknown>)[segment]
    }
    // A certified, emitted record with no drawing members is a valid empty
    // selection, not an excuse to apply a Style to some other object.
    if(target&&typeof target==='object'&&!Array.isArray(target))return []
  }
  let weight=0
  for(const entry of raw.census){
    if(!exact(entry,['site','owner','kind','properties','order'])||typeof entry.site!=='string'||!index(entry.order)
      ||!exact(entry.owner,['instance','site','definition','ordinal'])||typeof entry.owner.instance!=='string'||typeof entry.owner.site!=='string'
      ||!index(entry.owner.definition)||!entry.owner.definition||!index(entry.owner.ordinal))return
    const call=calls.get(entry.site),ownerCall=calls.get(entry.owner.site)
    if(call?.operation!==operation||!call.presentation||ownerCall?.operation!=='part'||ownerCall.definition?.file!==call.file
      ||call.call.start<call.presentation.owner.start||call.call.end>call.presentation.owner.end)return
    const {instance}=entry.owner
    const definition=ownerCall.definition
    if(!definition||definition.range.start!==call.presentation.part.start||definition.range.end!==call.presentation.part.end)return
    const definitionKey=JSON.stringify([definition.file,definition.range.start,definition.range.end])
    const ordered=byDefinition.get(definitionKey)
    if(ordered?.[entry.order]?.id!==entry.site)return
    const unique=JSON.stringify([instance,entry.site])
    const expectedCall=required.get(unique)
    if(seen.has(unique)||entry.order!==(orders.get(instance)??0)||expectedCall&&expectedCall.order!==entry.order)return
    required.delete(unique)
    seen.add(unique);orders.set(instance,entry.order+1)
    if(!entry.properties||typeof entry.properties!=='object'||Array.isArray(entry.properties))return
    const properties:Record<string,string|number|boolean>={}
    for(const key of Object.keys(entry.properties)){
      const field=(entry.properties as Record<string,unknown>)[key]
      if(key==='__proto__'||key==='constructor'||key==='prototype'||typeof field!=='string'&&(typeof field!=='number'||!Number.isFinite(field))&&(key!=='visible'||typeof field!=='boolean'))return
      properties[key]=field
    }
    if(operation==='inLayer'&&(!exact(properties,['layer'])||typeof properties.layer!=='string'))return
    Object.freeze(properties)
    if(entry.kind!==call.presentation.kind)return
    for(const part of byInstance.get(instance)??[]){
      if(!matchesSnapshot(entry.owner,part.frames.at(-1)))return
      const path=Object.freeze([...part.path,...call.presentation.path]),resolved=members(entry.kind,path,part)
      if(!resolved||path.length>1024||expected.size>=10000)return
      if(call.presentation.transformRecord&&(entry.kind!=='record'||hasNestedPart(path)))return
      // A scoped application must not escape the actual returned occurrence.
      if(resolved.some(i=>i<part.start||i>=part.end))return
      weight+=resolved.length+JSON.stringify(properties).length+JSON.stringify(path).length
      if(weight>2*1024*1024)return
      const key=pathKey(entry.site,part.path,entry.order)
      if(expected.has(key))return
      expected.set(key,{application:Object.freeze({site:entry.site,ownerPath:part.path,path,order:entry.order,properties,members:Object.freeze([...resolved]),...(operation==='inLayer'?{kind:call.presentation.kind}:{})}),
        wire:{...entry,ownerPath:part.path,path}})
    }
  }
  if(required.size||expected.size!==raw.rows.length)return
  const result:(ReturnedStyleApplication&{kind?:'body'|'part'|'group'|'record'})[]=[]
  for(const row of raw.rows){
    if(!exact(row,['site','owner','ownerPath','path','kind','properties','order'])||typeof row.site!=='string'||!index(row.order)||!list(row.ownerPath,1024)||!row.ownerPath.every((k):k is string=>typeof k==='string'))return
    const key=pathKey(row.site,row.ownerPath,row.order),item=expected.get(key)
    if(!item||!matchesSnapshot(row,item.wire))return
    expected.delete(key);result.push(item.application)
  }
  return Object.freeze(result)
}

const DEFAULT_LAYER='source-layer:builtin:default'
function mandatoryLayerDeclarations(tree:ReturnedParts,sites:ReturnedPartSites):Set<string>|undefined{
  const calls=new Map(sites.calls.map(c=>[c.id,c])),declarationsByPart=new Map<string,string[]>()
  for(const call of sites.calls){
    const proof=call.layerDeclaration
    if(call.operation!=='layer'||!proof?.part)continue
    const id=JSON.stringify([call.file,proof.part.start,proof.part.end]),rows=declarationsByPart.get(id)??[]
    rows.push(call.id);declarationsByPart.set(id,rows)
  }
  const required=new Set<string>()
  for(const site of sites.rootLayerSites??[]){
    const call=calls.get(site)
    if(call?.operation!=='layer'||!call.layerDeclaration||call.layerDeclaration.part)return
    required.add(JSON.stringify(['entry',site]))
  }
  for(const call of sites.calls)if(call.operation==='layer'&&call.layerDeclaration&&!call.layerDeclaration.part&&call.file===sites.identity?.entry.file)required.add(JSON.stringify(['entry',call.id]))
  for(const part of tree.parts){
    const frame=(part.derived?.original??part.frames).at(-1),owner=frame&&calls.get(frame.site)?.definition
    if(!frame||!owner)continue
    for(const declaration of declarationsByPart.get(JSON.stringify([owner.file,owner.range.start,owner.range.end]))??[]){
      if(part.derived)return
      required.add(JSON.stringify([frame.instance,declaration]))
    }
  }
  return required
}
function mandatoryLayerPublications(tree:ReturnedParts,sites:ReturnedPartSites):Map<string,string>|undefined{
  const required=new Map<string,string>(),calls=new Map(sites.calls.map(call=>[call.id,call]))
  const byPart=new Map<string,NonNullable<ReturnedPartSites['layerPublications']>[number][]>()
  for(const publication of sites.layerPublications??[]){
    const key=JSON.stringify([publication.file,publication.part.start,publication.part.end]),group=byPart.get(key)??[]
    group.push(publication);byPart.set(key,group)
  }
  for(const part of tree.parts){
    const frame=(part.derived?.original??part.frames).at(-1),owner=frame&&calls.get(frame.site)?.definition
    if(!frame||!owner)continue
    for(const publication of byPart.get(JSON.stringify([owner.file,owner.range.start,owner.range.end]))??[]){
      if(part.derived)return
      const path=JSON.stringify([...part.path,...publication.path]),proof=publication.handle
      const id='builtin' in proof?DEFAULT_LAYER:JSON.stringify([proof.site,proof.scope==='root'?'entry':frame.instance,0])
      if(required.has(path))return
      required.set(path,id)
    }
  }
  return required
}
/** Selective publication admits only the independently source-certified
 * concrete drawing handles, not additional dynamic serializer observations
 * that ordinary full evaluation may safely render. */
export function exactSelectiveLayerPublications(tree:ReturnedParts,sites:ReturnedPartSites):boolean{
  const expected=mandatoryLayerPublications(tree,sites)
  if(!expected)return false
  for(const row of tree.layers?.published??[]){
    const path=JSON.stringify(row.path)
    if(expected.get(path)!==row.id)return false
    expected.delete(path)
  }
  return expected.size===0
}

function readReturnedLayers(raw:unknown,tree:ReturnedParts,sites:ReturnedPartSites,value:unknown,independent:unknown):ReturnedLayers|undefined{
  if(!exact(raw,['declarations','published','publishedCensus','applications'])||!list(raw.declarations,10000)||!list(raw.published,10000)||!matchesSnapshot(raw.published,raw.publishedCensus))return
  if(!exact(independent,['declarations','published','operands'])||!list(independent.declarations,10000)||!list(independent.operands,10000)||!matchesSnapshot(raw.published,independent.published))return
  const calls=new Map(sites.calls.map(c=>[c.id,c])),partSites=new Set(sites.calls.filter(c=>c.operation==='part').map(c=>c.id))
  const definitions:ReturnedLayerDefinition[]=[Object.freeze({id:DEFAULT_LAYER,name:'default',frames:Object.freeze([])})],ids=new Set([DEFAULT_LAYER])
  const seenDeclaration=new Set<string>()
  for(const row of raw.declarations){
    if(!exact(row,['id','name','site','instance','ordinal','frames'])||typeof row.id!=='string'||typeof row.name!=='string'||typeof row.site!=='string'||row.ordinal!==0||ids.has(row.id))return
    const call=calls.get(row.site),proof=call?.layerDeclaration
    if(call?.operation!=='layer'||!proof||proof.name!==row.name)return
    const frames=Array.isArray(row.frames)&&!row.frames.length?Object.freeze([]):readFrames(row.frames,partSites)
    if(!frames||row.instance!==(frames.at(-1)?.instance??'entry')||row.id!==JSON.stringify([row.site,row.instance,row.ordinal]))return
    const owner=frames.at(-1),ownerDefinition=owner&&calls.get(owner.site)?.definition
    if(proof.part?(!ownerDefinition||ownerDefinition.file!==call.file||ownerDefinition.range.start!==proof.part.start||ownerDefinition.range.end!==proof.part.end):!!owner)return
    const key=JSON.stringify([row.instance,row.site])
    if(seenDeclaration.has(key))return
    seenDeclaration.add(key);ids.add(row.id);definitions.push(Object.freeze({id:row.id,name:row.name,site:row.site,frames}))
  }
  // Each actual emitted Part must retain all source-certified direct Layer
  // declarations. The declaration's defining frame, never a same name, owns it.
  if(!matchesSnapshot(definitions.slice(1).map(d=>d.id),independent.declarations))return
  const required=mandatoryLayerDeclarations(tree,sites)
  if(!required||[...required].some(key=>!seenDeclaration.has(key)))return
  const requiredPublications=mandatoryLayerPublications(tree,sites)
  if(!requiredPublications)return
  const published:ReturnedLayers['published'][number][]=[],publishedPaths=new Set<string>(),bodyKeys=new Set(tree.bodies.map(b=>JSON.stringify(b.path)))
  for(const row of raw.published){
    if(!exact(row,['id','path'])||typeof row.id!=='string'||!ids.has(row.id)||!list(row.path,1024)||!row.path.every((p):p is string=>typeof p==='string'))return
    const key=JSON.stringify(row.path)
    if(publishedPaths.has(key)||bodyKeys.has(key)||requiredPublications.has(key)&&requiredPublications.get(key)!==row.id)return
    requiredPublications.delete(key)
    let target=value
    for(const segment of row.path){
      if(!target||typeof target!=='object'||!Object.hasOwn(target,segment))return
      target=(target as Record<string,unknown>)[segment]
    }
    if(!target||typeof target!=='object'||Array.isArray(target)||Object.keys(target).length)return
    publishedPaths.add(key);published.push(Object.freeze({id:row.id,path:Object.freeze([...row.path])}))
  }
  if(requiredPublications.size)return
  if(!exact(raw.applications,['rows','census'])||!list(raw.applications.census,10000)||raw.applications.census.length!==independent.operands.length)return
  const operandByCall=new Map<string,unknown>()
  for(const item of raw.applications.census){
    if(!exact(item,['site','owner','kind','properties','order'])||!exact(item.owner,['instance','site','definition','ordinal']))return
    const key=JSON.stringify([item.site,item.owner.instance])
    if(operandByCall.has(key))return
    operandByCall.set(key,item)
  }
  for(const operand of independent.operands){
    if(!exact(operand,['site','instance','id'])||typeof operand.site!=='string'||typeof operand.instance!=='string'||typeof operand.id!=='string'||!ids.has(operand.id))return
    const key=JSON.stringify([operand.site,operand.instance]),item=operandByCall.get(key)
    if(!exact(item,['site','owner','kind','properties','order'])||!exact(item.properties,['layer'])||item.properties.layer!==operand.id)return
    operandByCall.delete(key)
    const proof=calls.get(operand.site)?.layerOperand
    if(proof&&operand.id!==('builtin' in proof?DEFAULT_LAYER:JSON.stringify([proof.site,proof.scope==='root'?'entry':operand.instance,0])))return
  }
  if(operandByCall.size)return
  const witnessed=readReturnedStyles(raw.applications,tree,sites,value,'inLayer')
  if(!witnessed)return
  const applications:ReturnedLayerApplication[]=[]
  for(const row of witnessed){
    const id=row.properties.layer
    if(typeof id!=='string'||!ids.has(id)||!row.kind)return
    applications.push(Object.freeze({site:row.site,ownerPath:row.ownerPath,path:row.path,order:row.order,kind:row.kind,layer:id,members:row.members}))
  }
  return Object.freeze({definitions:Object.freeze(definitions),published:Object.freeze(published),applications:Object.freeze(applications)})
}

// The actual private Worker channel supplies separate emitted Part and body
// observations, independent of derived parent labels. Never derive Part calls
// from geometry construction origin. This parser does not grant authority.
export function acceptReturnedParts(raw:unknown,publication:string,sites:ReturnedPartSites,value:unknown,geometry:readonly CanvasGeometry[]):ReturnedParts|undefined{
  try{
    if(!publication||!raw||typeof raw!=='object'||!exact(raw,['rows','census',...['groups','style','layer'].filter(k=>Object.hasOwn(raw,k))])||typeof raw.census!=='string'||raw.census.length>(raw.layer===undefined?1024:4096)*1024
      ||!list(raw.rows,10000)||!raw.rows.length)return
    const snapshot:unknown=JSON.parse(raw.census)
    if(!list(snapshot,4)||snapshot.length!==(raw.layer===undefined?3:4)||snapshot[0]!==publication||!list(snapshot[1],10000)||!list(snapshot[2],10000))return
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
    const tree={parts:Object.freeze(parts),bodies:Object.freeze(bodies),...(groups?{groups}:{})}
    if(raw.style===undefined&&sites.calls.some(call=>call.operation==='style'&&call.presentation)){
      const mandatory=mandatoryReturnedStyles(tree,sites)
      if(!mandatory||mandatory.required.size)return
    }
    const styles=raw.style===undefined?undefined:readReturnedStyles(raw.style,tree,sites,value)
    if(raw.style!==undefined&&!styles)return
    const layers=raw.layer===undefined?undefined:readReturnedLayers(raw.layer,tree,sites,value,snapshot[3])
    if(raw.layer!==undefined&&!layers)return
    if(raw.layer===undefined){
      const required=mandatoryLayerDeclarations(tree,sites)
      const publications=mandatoryLayerPublications(tree,sites)
      if(!required||required.size||!publications||publications.size)return
      if(sites.calls.some(c=>c.operation==='inLayer'&&c.presentation)){
        const mandatory=mandatoryReturnedStyles(tree,sites,'inLayer')
        // Undefined is a rejected/unproved census, not an empty one.
        // In particular a derived Part cannot omit a builtin-only assignment.
        if(!mandatory||mandatory.required.size)return
      }
    }
    return Object.freeze({...tree,...(styles?{styles}:{}),...(layers?{layers}:{})})
  }catch{return undefined}
}
