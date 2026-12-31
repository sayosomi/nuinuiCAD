import type { SourceUse, SourceInspection } from '@nuinuicad/sdk/development'
import { isTransform, sourceReferenceKind, sourcePathKind } from './source-operation.ts'
import { resultReceiptKey } from './scalar-invocation.ts'
import type { CallSite, SourceSites } from './source-sites.ts'

// Only geometry has use receipts. Optional settings belong to inspections
// when actually consumed, even for an opaque options expression.
export function completeTransformRosters(sites:SourceSites,items:readonly (SourceUse|SourceInspection)[],inspection:boolean):boolean{
  if(!sites.calls.some(c=>isTransform(c.operation)))return true
  const calls=new Map(sites.calls.map(c=>[c.id,c.operation]))
  const groups=new Map<string,{roles:Set<string>;kind:string;required:string[]}>()
  for(const item of items){
    const {target,role}=item,op=calls.get(target.site)
    if(!op||!isTransform(op))continue
    const kind=sourceReferenceKind(op,target)
    if(!kind||target.projection!=='result')return false
    const required=op==='transform'?['source','from']:['source','axisPoint1','axisPoint2']
    const key=resultReceiptKey(target),result=target.pathKind??kind
    const group=groups.get(key)??{roles:new Set<string>(),kind:result,required}
    if(group.kind!==result||group.roles.has(role))return false
    group.roles.add(role)
    groups.set(key,group)
    const expected=role==='source'||inspection&&role==='result'?kind
      :required.includes(role)||op==='transform'&&role==='to'?'point'
      :inspection&&op==='transform'?(role==='mirrorX'?'boolean':role==='angle'||role==='scale'?'number':undefined):undefined
    if(!expected)return false
    if(inspection!==('value' in item))return false
    if('value' in item){
      if(item.value.kind!==expected||item.value.kind==='path'&&item.value.pathKind!==target.pathKind)return false
    }else{
      const kinds=item.pathKinds
      if(expected==='path'){
        if(!kinds||kinds.input!==result||kinds.result!==result)return false
      }else if(kinds!==undefined)return false
      if(item.input&&sourceReferenceKind(calls.get(item.input.site)??'',item.input)!==expected)return false
    }
  }
  return [...groups.values()].every(g=>g.required.every(role=>g.roles.has(role))&&(!inspection||g.roles.has('result')))
}

// Editing requires a closed set of authored operands and a concrete
// category. Opaque options and mixed generic calls remain traceable only.
export function transformReferenceReady(sites:SourceSites,call:CallSite,uses:readonly SourceUse[]):boolean{
  const source=call.arguments.find(a=>a.role==='source')?.referenceKind
  const roles=call.operation==='transform'?['source','from']:['source','axisPoint1','axisPoint2']
  if(call.operation==='transform'&&call.arguments.some(a=>a.role==='to'))roles.push('to')
  if(!source||!roles.every(role=>call.arguments.some(a=>a.role===role&&a.referenceKind===(role==='source'?source:'point'))))return false
  const roster=uses.filter(u=>u.target.site===call.id)
  if(!roster.length||!completeTransformRosters(sites,roster,false))return false
  const count=roster.filter(u=>u.role==='source').length
  if(roster.length!==count*roles.length)return false
  const producers=new Map(sites.calls.map(c=>[c.id,c.operation]))
  return roster.every(({input,target,role,invocationCount})=>{
    if(!input||!roles.includes(role)||invocationCount!==count
      ||sourceReferenceKind(call.operation,target)!==source)return false
    if(role!=='source'||source==='point')return true
    const producer=producers.get(input.site)
    return !!producer&&(sourcePathKind(producer)??input.pathKind)===target.pathKind
  })
}
