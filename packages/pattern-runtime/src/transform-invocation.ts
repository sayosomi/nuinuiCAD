import type { SourceUse, SourceInspection } from '@nuinuicad/sdk/development'
import { isTransform, sourceReferenceKind, sourcePathKind } from './source-operation.ts'
import { resultReceiptKey } from './scalar-invocation.ts'
import type { CallSite, SourceSites } from './source-sites.ts'

function geometryRoles(call:CallSite){
  if(call.operation==='mirrorMove')return ['source','axisPoint1','axisPoint2']
  return call.arguments.some(a=>a.role==='to')?['source','from','to']:['source','from']
}

// Only geometry has use receipts. Optional settings belong to inspections
// when actually consumed, even for an opaque options expression.
export function completeTransformRosters(sites:SourceSites,items:readonly (SourceUse|SourceInspection)[],inspection:boolean):boolean{
  if(!sites.calls.some(c=>isTransform(c.operation)))return true
  const calls=new Map(sites.calls.map(c=>[c.id,c.operation]))
  const members=new Map<string,number>()
  const counts=new Map<string,number>()
  const lanes=new Map<string,Set<number>>()
  const groups=new Map<string,{roles:Set<string>;kind:string;required:string[]}>()
  const rosters=new Map<string,{required:string[];opaque:boolean}>()
  for(const call of sites.calls){
    if(!isTransform(call.operation))continue
    const required=geometryRoles(call)
    // A literal options object has a closed roster. A grouped expression
    // exposes only its consumed runtime roles, never inferred source spans.
    const opaque=!call.arguments.length||call.arguments.some(a=>a.role==='options'||a.role==='input')
    if(inspection&&!opaque&&call.operation==='transform'){
      for(const option of ['angle','scale','mirrorX']){
        if(call.arguments.some(a=>a.role===option))required.push(option)
      }
    }
    if(inspection)required.push('result')
    rosters.set(call.id,{required,opaque})
  }
  let emptyCount=0
  for(const item of items){
    const {target,role}=item,roster=rosters.get(target.site)
    if(item.emptyOrdinals!==undefined&&(!roster||role!=='source'||target.member!==undefined&&target.member!==0))return false
    if(!roster)continue
    const op=calls.get(target.site)!,{opaque}=roster
    // Shared options occur once on member zero. Later members have
    // only their actual source and result, never another author call.
    const secondary=target.member!==undefined&&target.member>0
    const required=secondary?(inspection?['source','result']:['source']):roster.required
    const kind=sourceReferenceKind(op,target)
    if(!kind||target.projection!=='result'||(secondary||!opaque)&&!required.includes(role))return false
    if(role==='source'&&target.member!==undefined){
      const key=JSON.stringify([target.site,target.instance,target.ordinal,target.frames])
      if(target.member!==(members.get(key)??0))return false
      members.set(key,target.member+1)
    }
    if(role==='source'&&!secondary){
      const lane=JSON.stringify([target.site,target.instance]),ordinals=lanes.get(lane)??new Set<number>()
      if(item.emptyOrdinals!==undefined){
        const empty=item.emptyOrdinals
        if(ordinals.size||!Array.isArray(empty)||!empty.length||(emptyCount+=empty.length)>10000)return false
        for(const ordinal of empty){
          if(!Number.isSafeInteger(ordinal)||ordinal<0||ordinals.has(ordinal))return false
          ordinals.add(ordinal)
        }
        counts.set(target.site,(counts.get(target.site)??0)+empty.length)
      }
      if(ordinals.has(target.ordinal)||!Number.isSafeInteger(target.ordinal)||target.ordinal<0)return false
      ordinals.add(target.ordinal);lanes.set(lane,ordinals)
      counts.set(target.site,(counts.get(target.site)??0)+1)
    }
    const key=resultReceiptKey(target),result=target.pathKind??kind
    const group=groups.get(key)??{roles:new Set<string>(),kind:result,required}
    if(group.kind!==result||group.roles.has(role))return false
    group.roles.add(role)
    groups.set(key,group)
    const expected=role==='source'||inspection&&role==='result'?kind
      :(op==='transform'?(role==='from'||role==='to'):required.includes(role))?'point'
      :inspection&&op==='transform'?(role==='mirrorX'?'boolean':role==='angle'||role==='scale'?'number':undefined):undefined
    if(!expected)return false
    if(inspection!==('value' in item))return false
    if('value' in item){
      if(item.value.kind!==expected||item.value.kind==='path'&&item.value.pathKind!==target.pathKind)return false
      if(role==='scale'&&item.value.kind==='number'&&item.value.value<=0)return false
    }else{
      const kinds=item.pathKinds
      if(expected==='path'){
        if(!kinds||kinds.input!==result||kinds.result!==result)return false
      }else if(kinds!==undefined)return false
      if(item.input&&sourceReferenceKind(calls.get(item.input.site)??'',item.input)!==expected)return false
    }
  }
  // Every geometry use carries the independent SDK site count. The
  // session pairs these groups with inspection groups by exact invocation.
  if(!inspection&&items.some(item=>counts.has(item.target.site)&&
    (!('invocationCount' in item)||item.invocationCount!==counts.get(item.target.site))))return false
  if([...lanes.values()].some(ordinals=>Math.max(...ordinals)!==ordinals.size-1))return false
  return [...groups.values()].every(g=>g.required.every(role=>g.roles.has(role)))
}

// Editing requires a closed set of authored operands and a concrete
// category. Opaque options and mixed generic calls remain traceable only.
export function transformReferenceReady(sites:SourceSites,call:CallSite,uses:readonly SourceUse[]):boolean{
  const source=call.arguments.find(a=>a.role==='source')?.referenceKind
  const roles=geometryRoles(call)
  if(!source||!roles.every(role=>call.arguments.some(a=>a.role===role&&a.referenceKind===(role==='source'?source:'point'))))return false
  const roster=uses.filter(u=>u.target.site===call.id)
  if(!roster.length||roster.some(u=>u.target.member!==undefined||u.emptyOrdinals!==undefined)||!completeTransformRosters(sites,roster,false))return false
  const count=roster.filter(u=>u.role==='source').length
  if(roster.length!==count*roles.length)return false
  const producers=new Map(sites.calls.map(c=>[c.id,c.operation]))
  return roster.every(({input,target,role})=>{
    if(!input||!roles.includes(role)
      ||sourceReferenceKind(call.operation,target)!==source)return false
    if(role!=='source'||source==='point')return true
    const producer=producers.get(input.site)
    return !!producer&&(sourcePathKind(producer)??input.pathKind)===target.pathKind
  })
}
